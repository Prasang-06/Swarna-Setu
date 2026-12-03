import fs from "node:fs";
import path from "node:path";
import { PrismaClient, Prisma } from "@prisma/client";

if (!process.env.DATABASE_URL) {
  for (const fileName of [".env.local", ".env"]) {
    const envPath = path.resolve(process.cwd(), fileName);
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (match) {
        const key = match[1];
        let val = match[2].trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
}

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding AURIVON foundation database...");

  // 1. Platform Permissions
  const platformPermissions = [
    { code: "platform.admin", description: "Full platform administrator access", scope: "platform" },
    { code: "platform.settings.manage", description: "Manage platform settings and maintenance states", scope: "platform" },
    { code: "shops.manage", description: "Review and manage shops platform-wide", scope: "platform" },
    { code: "shops.verify", description: "Perform verification checks on shops", scope: "platform" },
    { code: "catalogue.manage", description: "Moderate and manage category and catalogue listings", scope: "platform" },
    { code: "audit.read", description: "Read platform-wide audit logs", scope: "platform" },
    { code: "admin.users.manage", description: "Assign and manage platform administrative roles", scope: "platform" },
  ];

  for (const perm of platformPermissions) {
    await prisma.platformPermission.upsert({
      where: { code: perm.code },
      update: { description: perm.description, scope: perm.scope },
      create: perm,
    });
  }
  console.log("✓ Seeded platform permissions.");

  // 2. Platform Role Permissions
  const allPlatformPerms = await prisma.platformPermission.findMany();
  const permMap = new Map(allPlatformPerms.map((p) => [p.code, p.id]));

  const roleMappings: Record<string, string[]> = {
    super_admin: [
      "platform.admin",
      "platform.settings.manage",
      "shops.manage",
      "shops.verify",
      "catalogue.manage",
      "audit.read",
      "admin.users.manage",
    ],
    ops_admin: ["shops.manage", "catalogue.manage", "audit.read"],
    verification_admin: ["shops.verify", "shops.manage", "audit.read"],
    moderation_admin: ["catalogue.manage", "audit.read"],
    support_admin: ["audit.read"],
    finance_admin: ["audit.read"],
  };

  for (const [roleCode, permCodes] of Object.entries(roleMappings)) {
    for (const code of permCodes) {
      const permId = permMap.get(code);
      if (permId) {
        await prisma.platformRolePermission.upsert({
          where: {
            roleCode_permissionId: {
              roleCode,
              permissionId: permId,
            },
          },
          update: {},
          create: {
            roleCode,
            permissionId: permId,
          },
        });
      }
    }
  }
  console.log("✓ Seeded platform role permissions.");

  // 3. Shop Permissions
  const shopPermissions = [
    { code: "shop.profile.update", description: "Update shop profile and public information" },
    { code: "shop.profile.edit", description: "Edit storefront profile details, branding images, and weekly operating hours" },
    { code: "catalogue.read", description: "Read shop catalogue drafts and listings" },
    { code: "catalogue.create", description: "Create new draft products in shop catalogue" },
    { code: "catalogue.update", description: "Update existing shop catalogue items" },
    { code: "catalogue.archive", description: "Archive shop catalogue items" },
    { code: "catalogue.import", description: "Validate and commit bulk CSV catalogue imports for authorized showroom" },
    { code: "inventory.read", description: "Read shop inventory levels and availability" },
    { code: "inventory.update", description: "Update shop inventory levels and availability" },
    { code: "orders.read", description: "Read shop customer orders" },
    { code: "orders.update_status", description: "Update order workflow and fulfilment status" },
    { code: "orders.record_collection", description: "Confirm and record in-store collection" },
    { code: "quotations.read", description: "Read custom design enquiries and quotations" },
    { code: "quotations.manage", description: "Create and send quotations to customers" },
    { code: "pricing.read", description: "Read shop product pricing profiles and internal price breakdowns" },
    { code: "pricing.manage", description: "Configure product pricing profiles, making charges, and manual prices" },
    { code: "staff.read", description: "View shop staff memberships" },
    { code: "staff.manage", description: "Invite, update, and revoke staff memberships" },
    { code: "branches.manage", description: "Manage shop branch locations" },
    { code: "branch.manage", description: "Create, update, activate, deactivate, and configure physical showroom branches and collection counter instructions" },
    { code: "shop.kyc.read", description: "Read private showroom onboarding application and KYC documents" },
    { code: "shop.kyc.manage", description: "Edit onboarding drafts, upload KYC documents, and submit application" },
    { code: "reports.read", description: "View shop-scoped operational reports" },
    { code: "subscription.read", description: "View shop subscription and settlement status" },
  ];

  for (const perm of shopPermissions) {
    await prisma.shopPermission.upsert({
      where: { code: perm.code },
      update: { description: perm.description },
      create: perm,
    });
  }
  console.log("✓ Seeded shop permissions.");

  // 4. Portal Maintenance States
  const portals = [
    { portalCode: "customer", isMaintenance: false, message: "The marketplace is operational." },
    { portalCode: "jeweller", isMaintenance: false, message: "The jeweller portal is operational." },
    { portalCode: "admin", isMaintenance: false, message: "The admin console is operational." },
  ];

  for (const portal of portals) {
    await prisma.portalMaintenanceState.upsert({
      where: { portalCode: portal.portalCode },
      update: { isMaintenance: portal.isMaintenance, message: portal.message },
      create: portal,
    });
  }
  console.log("✓ Seeded portal maintenance states.");

  // 5. Hierarchical Jewellery Taxonomy (Category -> Subcategory -> Product Type)
  const rootCategories = [
    { name: "Necklaces", slug: "necklaces", sortOrder: 10 },
    { name: "Earrings", slug: "earrings", sortOrder: 20 },
    { name: "Rings", slug: "rings", sortOrder: 30 },
    { name: "Bangles", slug: "bangles", sortOrder: 40 },
    { name: "Bracelets", slug: "bracelets", sortOrder: 50 },
    { name: "Chains", slug: "chains", sortOrder: 60 },
    { name: "Pendants", slug: "pendants", sortOrder: 70 },
    { name: "Mangalsutras", slug: "mangalsutras", sortOrder: 80 },
    { name: "Anklets", slug: "anklets", sortOrder: 90 },
    { name: "Nose Jewellery", slug: "nose-jewellery", sortOrder: 100 },
    { name: "Bridal Sets", slug: "bridal-sets", sortOrder: 110 },
    { name: "Jewellery Sets", slug: "jewellery-sets", sortOrder: 120 },
    { name: "Men's Jewellery", slug: "mens-jewellery", sortOrder: 130 },
    { name: "Diamond Jewellery", slug: "diamond-jewellery", sortOrder: 140 },
    { name: "Silver Jewellery", slug: "silver-jewellery", sortOrder: 150 },
    { name: "Precious-Stone Jewellery", slug: "precious-stone-jewellery", sortOrder: 160 },
    { name: "Fashion & Contemporary Jewellery", slug: "fashion-contemporary-jewellery", sortOrder: 170 },
  ];

  const categoryBySlug = new Map<string, { id: string; slug: string }>();

  for (const cat of rootCategories) {
    const saved = await prisma.category.upsert({
      where: { slug: cat.slug },
      update: {
        name: cat.name,
        sortOrder: cat.sortOrder,
        parentId: null,
        taxonomyLevel: "category",
        isActive: true,
      },
      create: {
        name: cat.name,
        slug: cat.slug,
        sortOrder: cat.sortOrder,
        parentId: null,
        taxonomyLevel: "category",
        isActive: true,
      },
    });
    categoryBySlug.set(saved.slug, saved);
  }

  const subcategories = [
    { parentSlug: "necklaces", name: "Heritage Necklaces", slug: "heritage-necklaces", sortOrder: 10 },
    { parentSlug: "necklaces", name: "Daily Wear Necklaces", slug: "daily-wear-necklaces", sortOrder: 20 },
    { parentSlug: "earrings", name: "Traditional Earrings", slug: "traditional-earrings", sortOrder: 10 },
    { parentSlug: "earrings", name: "Studs & Drops", slug: "studs-and-drops", sortOrder: 20 },
    { parentSlug: "rings", name: "Engagement & Solitaire Rings", slug: "engagement-rings", sortOrder: 10 },
    { parentSlug: "rings", name: "Bands & Couple Rings", slug: "bands-and-couple-rings", sortOrder: 20 },
    { parentSlug: "bangles", name: "Traditional Bangles", slug: "traditional-bangles", sortOrder: 10 },
    { parentSlug: "bracelets", name: "Fine & Tennis Bracelets", slug: "fine-bracelets", sortOrder: 10 },
    { parentSlug: "chains", name: "Classic Gold Chains", slug: "classic-gold-chains", sortOrder: 10 },
    { parentSlug: "pendants", name: "Diamond & Stone Pendants", slug: "diamond-and-stone-pendants", sortOrder: 10 },
    { parentSlug: "mangalsutras", name: "Maharashtrian Mangalsutras", slug: "maharashtrian-mangalsutras", sortOrder: 10 },
    { parentSlug: "silver-jewellery", name: "925 Sterling Silver", slug: "sterling-silver-collection", sortOrder: 10 },
    { parentSlug: "precious-stone-jewellery", name: "Gemstone Heirlooms", slug: "gemstone-heirlooms", sortOrder: 10 },
    { parentSlug: "fashion-contemporary-jewellery", name: "Contemporary & Statement", slug: "contemporary-statement", sortOrder: 10 },
  ];

  for (const sub of subcategories) {
    const parent = categoryBySlug.get(sub.parentSlug);
    if (!parent) continue;
    const saved = await prisma.category.upsert({
      where: { slug: sub.slug },
      update: {
        name: sub.name,
        sortOrder: sub.sortOrder,
        parentId: parent.id,
        taxonomyLevel: "subcategory",
        isActive: true,
      },
      create: {
        name: sub.name,
        slug: sub.slug,
        sortOrder: sub.sortOrder,
        parentId: parent.id,
        taxonomyLevel: "subcategory",
        isActive: true,
      },
    });
    categoryBySlug.set(saved.slug, saved);
  }

  const productTypes = [
    { parentSlug: "heritage-necklaces", name: "Kolhapuri Saaj", slug: "kolhapuri-saaj", sortOrder: 10 },
    { parentSlug: "classic-gold-chains", name: "Gold Chain", slug: "gold-chain", sortOrder: 10 },
    { parentSlug: "studs-and-drops", name: "Diamond Studs", slug: "diamond-studs", sortOrder: 10 },
    { parentSlug: "traditional-earrings", name: "Gold Jhumka", slug: "gold-jhumka", sortOrder: 10 },
    { parentSlug: "engagement-rings", name: "Solitaire Ring", slug: "solitaire-ring", sortOrder: 10 },
    { parentSlug: "bands-and-couple-rings", name: "Couple Bands", slug: "couple-bands", sortOrder: 10 },
    { parentSlug: "traditional-bangles", name: "Gold Bangle", slug: "gold-bangle", sortOrder: 10 },
    { parentSlug: "fine-bracelets", name: "Diamond Tennis Bracelet", slug: "diamond-tennis-bracelet", sortOrder: 10 },
    { parentSlug: "diamond-and-stone-pendants", name: "Diamond Pendant", slug: "diamond-pendant", sortOrder: 10 },
    { parentSlug: "maharashtrian-mangalsutras", name: "Vati Mangalsutra", slug: "vati-mangalsutra", sortOrder: 10 },
    { parentSlug: "sterling-silver-collection", name: "925 Silver Jewellery", slug: "925-silver-jewellery", sortOrder: 10 },
    { parentSlug: "gemstone-heirlooms", name: "Emerald & Ruby Piece", slug: "emerald-and-ruby-piece", sortOrder: 10 },
    { parentSlug: "contemporary-statement", name: "Fashion Statement Piece", slug: "fashion-statement-piece", sortOrder: 10 },
  ];

  for (const pt of productTypes) {
    const parent = categoryBySlug.get(pt.parentSlug);
    if (!parent) continue;
    const saved = await prisma.category.upsert({
      where: { slug: pt.slug },
      update: {
        name: pt.name,
        sortOrder: pt.sortOrder,
        parentId: parent.id,
        taxonomyLevel: "product_type",
        isActive: true,
      },
      create: {
        name: pt.name,
        slug: pt.slug,
        sortOrder: pt.sortOrder,
        parentId: parent.id,
        taxonomyLevel: "product_type",
        isActive: true,
      },
    });
    categoryBySlug.set(saved.slug, saved);
  }
  console.log("✓ Seeded 3-level jewellery taxonomy hierarchy.");

  // 5b. Typed Jewellery Attribute Definitions, Options & Category Bindings
  type SeedAttrOption = { value: string; label: string; sortOrder: number };
  type SeedAttrDef = {
    code: string;
    label: string;
    attributeGroup: "material_metal" | "stones" | "physical" | "characteristics";
    dataType: "text" | "number" | "boolean" | "single_select" | "multi_select" | "measurement" | "date";
    isFilterable: boolean;
    isPublic: boolean;
    sortOrder: number;
    description?: string;
    unitOptions?: string[];
    defaultUnit?: string;
    validationRules?: Record<string, unknown>;
    pricingOverlapKey?: string;
    options?: SeedAttrOption[];
  };

  const attributeDefinitionsSeed: SeedAttrDef[] = [
    {
      code: "metal_type",
      label: "Metal Type",
      attributeGroup: "material_metal",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 10,
      pricingOverlapKey: "metal_type",
      options: [
        { value: "Gold", label: "Gold", sortOrder: 10 },
        { value: "Silver", label: "Silver", sortOrder: 20 },
        { value: "Platinum", label: "Platinum", sortOrder: 30 },
        { value: "Alloy / Fashion", label: "Brass / Fashion Base", sortOrder: 40 },
      ],
    },
    {
      code: "purity",
      label: "Purity / Karat",
      attributeGroup: "material_metal",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 20,
      pricingOverlapKey: "purity_code",
      options: [
        { value: "24K", label: "24K (999)", sortOrder: 10 },
        { value: "22K", label: "22K (916)", sortOrder: 20 },
        { value: "18K", label: "18K (750)", sortOrder: 30 },
        { value: "14K", label: "14K (585)", sortOrder: 40 },
        { value: "925", label: "925 Sterling Silver", sortOrder: 50 },
        { value: "950", label: "950 Platinum", sortOrder: 60 },
        { value: "Other", label: "Non-Precious / Fashion", sortOrder: 70 },
      ],
    },
    {
      code: "metal_colour",
      label: "Metal Colour",
      attributeGroup: "material_metal",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 30,
      pricingOverlapKey: "metal_finish",
      options: [
        { value: "Yellow", label: "Yellow", sortOrder: 10 },
        { value: "White", label: "White", sortOrder: 20 },
        { value: "Rose", label: "Rose", sortOrder: 30 },
        { value: "Two-Tone", label: "Two-Tone", sortOrder: 40 },
        { value: "Oxidised Silver", label: "Oxidised Silver", sortOrder: 50 },
      ],
    },
    {
      code: "finish",
      label: "Surface Finish",
      attributeGroup: "material_metal",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 40,
      options: [
        { value: "High Polish", label: "High Polish", sortOrder: 10 },
        { value: "Antique", label: "Antique / Geru", sortOrder: 20 },
        { value: "Matte", label: "Matte / Satin", sortOrder: 30 },
        { value: "Temple Hammered", label: "Temple Hammered", sortOrder: 40 },
        { value: "Rhodium Plated", label: "Rhodium Plated", sortOrder: 50 },
      ],
    },
    {
      code: "hallmark",
      label: "Hallmark & Assay Stamp",
      attributeGroup: "material_metal",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 50,
      options: [
        { value: "BIS 916", label: "BIS 916 (22K HUID)", sortOrder: 10 },
        { value: "BIS 750", label: "BIS 750 (18K HUID)", sortOrder: 20 },
        { value: "BIS 999", label: "BIS 999 (24K)", sortOrder: 30 },
        { value: "BIS 585", label: "BIS 585 (14K)", sortOrder: 40 },
        { value: "925 Sterling", label: "925 Sterling Stamp", sortOrder: 50 },
        { value: "IGI Certified", label: "IGI Certified", sortOrder: 60 },
        { value: "GIA Certified", label: "GIA Certified", sortOrder: 70 },
        { value: "Non-Hallmarked", label: "Non-Hallmarked / Fashion", sortOrder: 80 },
      ],
    },
    {
      code: "huid",
      label: "HUID Reference Code",
      attributeGroup: "material_metal",
      dataType: "text",
      isFilterable: false,
      isPublic: true,
      sortOrder: 60,
      description: "6-character alphanumeric BIS HUID stamp code",
      validationRules: { pattern: "^[A-Za-z0-9]{6}$", minLength: 6, maxLength: 6 },
    },
    {
      code: "hallmarked_certified",
      label: "BIS / Assayed Certified",
      attributeGroup: "material_metal",
      dataType: "boolean",
      isFilterable: true,
      isPublic: true,
      sortOrder: 70,
    },
    {
      code: "stone_type",
      label: "Primary Stone",
      attributeGroup: "stones",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 80,
      options: [
        { value: "None", label: "No Stone / Plain Metal", sortOrder: 10 },
        { value: "Natural Diamond", label: "Natural Diamond", sortOrder: 20 },
        { value: "Lab-Grown Diamond", label: "Lab-Grown Diamond", sortOrder: 30 },
        { value: "Emerald", label: "Emerald", sortOrder: 40 },
        { value: "Ruby", label: "Ruby", sortOrder: 50 },
        { value: "Blue Sapphire", label: "Blue Sapphire", sortOrder: 60 },
        { value: "Pearl", label: "Natural Pearl", sortOrder: 70 },
        { value: "Onyx", label: "Black Onyx Beads", sortOrder: 80 },
        { value: "Polki", label: "Uncut Polki", sortOrder: 90 },
        { value: "CZ / Semi-Precious", label: "CZ / Semi-Precious", sortOrder: 100 },
      ],
    },
    {
      code: "stone_weight",
      label: "Total Stone Weight",
      attributeGroup: "stones",
      dataType: "measurement",
      isFilterable: true,
      isPublic: true,
      sortOrder: 85,
      unitOptions: ["ct", "mg", "ratti"],
      defaultUnit: "ct",
      validationRules: { min: 0.01, max: 500 },
    },
    {
      code: "stone_clarity",
      label: "Diamond Clarity",
      attributeGroup: "stones",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 90,
      options: [
        { value: "FL/IF", label: "FL / IF", sortOrder: 10 },
        { value: "VVS1", label: "VVS1", sortOrder: 20 },
        { value: "VVS2", label: "VVS2", sortOrder: 30 },
        { value: "VS1", label: "VS1", sortOrder: 40 },
        { value: "VS2", label: "VS2", sortOrder: 50 },
        { value: "SI1", label: "SI1", sortOrder: 60 },
        { value: "NA", label: "Not Applicable", sortOrder: 70 },
      ],
    },
    {
      code: "stone_colour",
      label: "Diamond / Gem Colour Grade",
      attributeGroup: "stones",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 92,
      options: [
        { value: "D-F", label: "D-F (Colorless)", sortOrder: 10 },
        { value: "G-H", label: "G-H (Near Colorless)", sortOrder: 20 },
        { value: "I-J", label: "I-J", sortOrder: 30 },
        { value: "Pigeon Blood", label: "Pigeon Blood Red", sortOrder: 40 },
        { value: "Vivid Green", label: "Vivid Green", sortOrder: 50 },
        { value: "Natural Cream", label: "Natural Cream", sortOrder: 60 },
      ],
    },
    {
      code: "stone_certification",
      label: "Gemological Lab Certificate",
      attributeGroup: "stones",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 94,
      options: [
        { value: "GIA", label: "GIA", sortOrder: 10 },
        { value: "IGI", label: "IGI", sortOrder: 20 },
        { value: "SGL", label: "SGL", sortOrder: 30 },
        { value: "GII", label: "GII", sortOrder: 40 },
        { value: "In-House Assay", label: "In-House Assay", sortOrder: 50 },
        { value: "None", label: "None", sortOrder: 60 },
      ],
    },
    {
      code: "certified_natural_stones",
      label: "Natural Gemstones Verified",
      attributeGroup: "stones",
      dataType: "boolean",
      isFilterable: true,
      isPublic: true,
      sortOrder: 96,
    },
    {
      code: "setting_type",
      label: "Stone Setting Style",
      attributeGroup: "stones",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 98,
      options: [
        { value: "Cathedral Prong", label: "Cathedral Prong", sortOrder: 10 },
        { value: "Bezel", label: "Bezel", sortOrder: 20 },
        { value: "Pave", label: "Pavé", sortOrder: 30 },
        { value: "Channel", label: "Channel", sortOrder: 40 },
        { value: "Kundan / Jadau", label: "Kundan / Jadau", sortOrder: 50 },
        { value: "Bead Strung", label: "Bead Strung", sortOrder: 60 },
        { value: "Plain Craft", label: "Plain Craft (No Setting)", sortOrder: 70 },
      ],
    },
    {
      code: "ring_size",
      label: "Ring Size (Indian Standard)",
      attributeGroup: "physical",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 105,
      options: [
        { value: "8", label: "Size 8", sortOrder: 10 },
        { value: "10", label: "Size 10", sortOrder: 20 },
        { value: "12", label: "Size 12", sortOrder: 30 },
        { value: "14", label: "Size 14", sortOrder: 40 },
        { value: "16", label: "Size 16", sortOrder: 50 },
        { value: "18", label: "Size 18", sortOrder: 60 },
        { value: "20", label: "Size 20", sortOrder: 70 },
        { value: "22", label: "Size 22", sortOrder: 80 },
        { value: "Adjustable", label: "Adjustable", sortOrder: 90 },
      ],
    },
    {
      code: "bangle_size",
      label: "Bangle Size (Anna)",
      attributeGroup: "physical",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 108,
      options: [
        { value: "2-2", label: "2.2 Anna", sortOrder: 10 },
        { value: "2-4", label: "2.4 Anna", sortOrder: 20 },
        { value: "2-6", label: "2.6 Anna", sortOrder: 30 },
        { value: "2-8", label: "2.8 Anna", sortOrder: 40 },
        { value: "Free / Clasp", label: "Openable Screw Clasp", sortOrder: 50 },
      ],
    },
    {
      code: "chain_length",
      label: "Necklace / Chain Length",
      attributeGroup: "physical",
      dataType: "measurement",
      isFilterable: true,
      isPublic: true,
      sortOrder: 110,
      unitOptions: ["inches", "cm"],
      defaultUnit: "inches",
      validationRules: { min: 10, max: 100 },
    },
    {
      code: "dimensions",
      label: "Piece Width / Profile",
      attributeGroup: "physical",
      dataType: "measurement",
      isFilterable: false,
      isPublic: true,
      sortOrder: 115,
      unitOptions: ["mm", "cm"],
      defaultUnit: "mm",
      validationRules: { min: 1, max: 500 },
    },
    {
      code: "piece_count",
      label: "Piece Count in Set",
      attributeGroup: "physical",
      dataType: "number",
      isFilterable: true,
      isPublic: true,
      sortOrder: 120,
      validationRules: { min: 1, max: 25 },
    },
    {
      code: "is_resizable",
      label: "Resizable After Purchase",
      attributeGroup: "physical",
      dataType: "boolean",
      isFilterable: true,
      isPublic: true,
      sortOrder: 125,
    },
    {
      code: "occasion",
      label: "Occasion",
      attributeGroup: "characteristics",
      dataType: "multi_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 150,
      options: [
        { value: "Bridal", label: "Bridal", sortOrder: 10 },
        { value: "Festive", label: "Festive & Muhurat", sortOrder: 20 },
        { value: "Daily Wear", label: "Daily Wear", sortOrder: 30 },
        { value: "Office & Minimal", label: "Office & Minimal", sortOrder: 40 },
        { value: "Engagement", label: "Engagement & Proposal", sortOrder: 50 },
        { value: "Gifting", label: "Auspicious Gifting", sortOrder: 60 },
      ],
    },
    {
      code: "design_style",
      label: "Design Tradition / Motif",
      attributeGroup: "characteristics",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 160,
      options: [
        { value: "Maharashtrian Heritage", label: "Maharashtrian Heritage", sortOrder: 10 },
        { value: "Temple", label: "Temple", sortOrder: 20 },
        { value: "Solitaire Classic", label: "Solitaire Classic", sortOrder: 30 },
        { value: "Antique Filigree", label: "Antique Filigree", sortOrder: 40 },
        { value: "Minimalist Contemporary", label: "Minimalist Contemporary", sortOrder: 50 },
        { value: "Floral", label: "Floral", sortOrder: 60 },
      ],
    },
    {
      code: "gender_target",
      label: "Intended Wearer",
      attributeGroup: "characteristics",
      dataType: "single_select",
      isFilterable: true,
      isPublic: true,
      sortOrder: 170,
      options: [
        { value: "Women", label: "Women", sortOrder: 10 },
        { value: "Men", label: "Men", sortOrder: 20 },
        { value: "Unisex", label: "Unisex", sortOrder: 30 },
        { value: "Bridal Trousseau", label: "Bridal Trousseau", sortOrder: 40 },
      ],
    },
    {
      code: "craftsmanship_technique",
      label: "Craftsmanship Technique",
      attributeGroup: "characteristics",
      dataType: "single_select",
      isFilterable: false,
      isPublic: true,
      sortOrder: 180,
      options: [
        { value: "Handcrafted", label: "Handcrafted Goldsmith", sortOrder: 10 },
        { value: "Filigree", label: "Wire Filigree", sortOrder: 20 },
        { value: "Cast & Micro-Pave", label: "Cast & Micro-Pavé", sortOrder: 30 },
        { value: "Jadau", label: "Traditional Jadau", sortOrder: 40 },
        { value: "Machine Chain", label: "Precision Machine Link", sortOrder: 50 },
      ],
    },
    {
      code: "assay_certificate_date",
      label: "Assay / Certificate Issue Date",
      attributeGroup: "characteristics",
      dataType: "date",
      isFilterable: false,
      isPublic: true,
      sortOrder: 190,
    },
  ];

  const attrByCode = new Map<string, { id: string; code: string }>();
  for (const def of attributeDefinitionsSeed) {
    const savedDef = await prisma.attributeDefinition.upsert({
      where: { code: def.code },
      update: {
        label: def.label,
        attributeGroup: def.attributeGroup,
        dataType: def.dataType,
        isFilterable: def.isFilterable,
        isPublic: def.isPublic,
        isActive: true,
        sortOrder: def.sortOrder,
        description: def.description ?? null,
        unitOptions: (def.unitOptions ?? []) as Prisma.InputJsonValue,
        defaultUnit: def.defaultUnit ?? null,
        validationRules: (def.validationRules ?? {}) as Prisma.InputJsonValue,
        pricingOverlapKey: def.pricingOverlapKey ?? null,
      },
      create: {
        code: def.code,
        label: def.label,
        attributeGroup: def.attributeGroup,
        dataType: def.dataType,
        isFilterable: def.isFilterable,
        isPublic: def.isPublic,
        isActive: true,
        sortOrder: def.sortOrder,
        description: def.description ?? null,
        unitOptions: (def.unitOptions ?? []) as Prisma.InputJsonValue,
        defaultUnit: def.defaultUnit ?? null,
        validationRules: (def.validationRules ?? {}) as Prisma.InputJsonValue,
        pricingOverlapKey: def.pricingOverlapKey ?? null,
      },
    });
    attrByCode.set(savedDef.code, savedDef);

    if (def.options) {
      for (const opt of def.options) {
        await prisma.attributeOption.upsert({
          where: {
            attributeId_value: {
              attributeId: savedDef.id,
              value: opt.value,
            },
          },
          update: {
            label: opt.label,
            sortOrder: opt.sortOrder,
            isActive: true,
          },
          create: {
            attributeId: savedDef.id,
            value: opt.value,
            label: opt.label,
            sortOrder: opt.sortOrder,
            isActive: true,
          },
        });
      }
    }
  }

  type SeedBinding = {
    categorySlug: string;
    attributeCode: string;
    isRequired: boolean;
    inheritToChildren: boolean;
    displayOrder: number;
  };

  // Bind common metal/characteristic attributes with inheritToChildren=true, and override specific required fields cleanly
  const bindings: SeedBinding[] = [];
  const rootMetalOptionalSlugs = [
    "necklaces",
    "earrings",
    "rings",
    "bangles",
    "bracelets",
    "chains",
    "pendants",
    "mangalsutras",
    "anklets",
    "nose-jewellery",
    "bridal-sets",
    "jewellery-sets",
    "mens-jewellery",
    "diamond-jewellery",
    "silver-jewellery",
    "precious-stone-jewellery",
    "fashion-contemporary-jewellery",
  ];

  for (const slug of rootMetalOptionalSlugs) {
    bindings.push(
      { categorySlug: slug, attributeCode: "metal_type", isRequired: false, inheritToChildren: true, displayOrder: 10 },
      { categorySlug: slug, attributeCode: "purity", isRequired: false, inheritToChildren: true, displayOrder: 20 },
      { categorySlug: slug, attributeCode: "metal_colour", isRequired: false, inheritToChildren: true, displayOrder: 30 },
      { categorySlug: slug, attributeCode: "finish", isRequired: false, inheritToChildren: true, displayOrder: 40 },
      { categorySlug: slug, attributeCode: "hallmark", isRequired: false, inheritToChildren: true, displayOrder: 50 },
      { categorySlug: slug, attributeCode: "huid", isRequired: false, inheritToChildren: true, displayOrder: 60 },
      { categorySlug: slug, attributeCode: "hallmarked_certified", isRequired: false, inheritToChildren: true, displayOrder: 70 },
      { categorySlug: slug, attributeCode: "occasion", isRequired: false, inheritToChildren: true, displayOrder: 150 },
      { categorySlug: slug, attributeCode: "design_style", isRequired: false, inheritToChildren: true, displayOrder: 160 },
      { categorySlug: slug, attributeCode: "gender_target", isRequired: false, inheritToChildren: true, displayOrder: 170 },
      { categorySlug: slug, attributeCode: "craftsmanship_technique", isRequired: false, inheritToChildren: true, displayOrder: 180 },
      { categorySlug: slug, attributeCode: "assay_certificate_date", isRequired: false, inheritToChildren: true, displayOrder: 190 }
    );
  }

  // Inherited physical & stone defaults per pillar/root
  for (const slug of ["necklaces", "chains", "mangalsutras"]) {
    bindings.push({ categorySlug: slug, attributeCode: "chain_length", isRequired: false, inheritToChildren: true, displayOrder: 110 });
  }
  for (const slug of ["rings", "bands-and-couple-rings", "engagement-rings"]) {
    bindings.push(
      { categorySlug: slug, attributeCode: "ring_size", isRequired: false, inheritToChildren: true, displayOrder: 105 },
      { categorySlug: slug, attributeCode: "is_resizable", isRequired: false, inheritToChildren: true, displayOrder: 120 }
    );
  }
  bindings.push(
    { categorySlug: "bangles", attributeCode: "bangle_size", isRequired: false, inheritToChildren: true, displayOrder: 105 },
    { categorySlug: "bangles", attributeCode: "piece_count", isRequired: false, inheritToChildren: true, displayOrder: 125 },
    { categorySlug: "bridal-sets", attributeCode: "piece_count", isRequired: false, inheritToChildren: true, displayOrder: 125 },
    { categorySlug: "jewellery-sets", attributeCode: "piece_count", isRequired: false, inheritToChildren: true, displayOrder: 125 }
  );
  for (const slug of ["rings", "earrings", "bracelets", "pendants", "diamond-jewellery", "precious-stone-jewellery"]) {
    bindings.push(
      { categorySlug: slug, attributeCode: "stone_type", isRequired: false, inheritToChildren: true, displayOrder: 80 },
      { categorySlug: slug, attributeCode: "stone_weight", isRequired: false, inheritToChildren: true, displayOrder: 85 },
      { categorySlug: slug, attributeCode: "stone_clarity", isRequired: false, inheritToChildren: true, displayOrder: 90 },
      { categorySlug: slug, attributeCode: "stone_colour", isRequired: false, inheritToChildren: true, displayOrder: 92 },
      { categorySlug: slug, attributeCode: "stone_certification", isRequired: false, inheritToChildren: true, displayOrder: 94 },
      { categorySlug: slug, attributeCode: "certified_natural_stones", isRequired: false, inheritToChildren: true, displayOrder: 96 },
      { categorySlug: slug, attributeCode: "setting_type", isRequired: false, inheritToChildren: true, displayOrder: 98 },
      { categorySlug: slug, attributeCode: "dimensions", isRequired: false, inheritToChildren: true, displayOrder: 115 }
    );
  }

  // Child & Leaf Overrides demonstrating inheritance + specialization without affecting root MVP workflows
  bindings.push(
    { categorySlug: "kolhapuri-saaj", attributeCode: "purity", isRequired: true, inheritToChildren: false, displayOrder: 20 },
    { categorySlug: "kolhapuri-saaj", attributeCode: "finish", isRequired: true, inheritToChildren: false, displayOrder: 40 },
    { categorySlug: "kolhapuri-saaj", attributeCode: "stone_type", isRequired: false, inheritToChildren: false, displayOrder: 80 },
    { categorySlug: "kolhapuri-saaj", attributeCode: "design_style", isRequired: true, inheritToChildren: false, displayOrder: 160 },
    { categorySlug: "gold-chain", attributeCode: "purity", isRequired: true, inheritToChildren: false, displayOrder: 20 },
    { categorySlug: "gold-chain", attributeCode: "chain_length", isRequired: true, inheritToChildren: false, displayOrder: 110 },
    { categorySlug: "gold-bangle", attributeCode: "purity", isRequired: true, inheritToChildren: false, displayOrder: 20 },
    { categorySlug: "gold-bangle", attributeCode: "bangle_size", isRequired: true, inheritToChildren: false, displayOrder: 105 },
    { categorySlug: "vati-mangalsutra", attributeCode: "purity", isRequired: true, inheritToChildren: false, displayOrder: 20 },
    { categorySlug: "vati-mangalsutra", attributeCode: "stone_type", isRequired: false, inheritToChildren: false, displayOrder: 80 },
    { categorySlug: "vati-mangalsutra", attributeCode: "chain_length", isRequired: true, inheritToChildren: false, displayOrder: 110 },
    { categorySlug: "solitaire-ring", attributeCode: "purity", isRequired: true, inheritToChildren: false, displayOrder: 20 },
    { categorySlug: "solitaire-ring", attributeCode: "stone_type", isRequired: true, inheritToChildren: false, displayOrder: 80 },
    { categorySlug: "solitaire-ring", attributeCode: "stone_weight", isRequired: true, inheritToChildren: false, displayOrder: 85 },
    { categorySlug: "solitaire-ring", attributeCode: "ring_size", isRequired: true, inheritToChildren: false, displayOrder: 105 },
    { categorySlug: "diamond-studs", attributeCode: "purity", isRequired: true, inheritToChildren: false, displayOrder: 20 },
    { categorySlug: "diamond-studs", attributeCode: "stone_type", isRequired: true, inheritToChildren: false, displayOrder: 80 },
    { categorySlug: "diamond-studs", attributeCode: "stone_weight", isRequired: true, inheritToChildren: false, displayOrder: 85 },
    { categorySlug: "gold-jhumka", attributeCode: "purity", isRequired: true, inheritToChildren: false, displayOrder: 20 },
    { categorySlug: "couple-bands", attributeCode: "ring_size", isRequired: true, inheritToChildren: false, displayOrder: 105 },
    { categorySlug: "diamond-tennis-bracelet", attributeCode: "stone_type", isRequired: true, inheritToChildren: false, displayOrder: 80 },
    { categorySlug: "diamond-pendant", attributeCode: "stone_type", isRequired: true, inheritToChildren: false, displayOrder: 80 },
    { categorySlug: "925-silver-jewellery", attributeCode: "metal_type", isRequired: true, inheritToChildren: false, displayOrder: 10 },
    { categorySlug: "925-silver-jewellery", attributeCode: "purity", isRequired: true, inheritToChildren: false, displayOrder: 20 },
    { categorySlug: "emerald-and-ruby-piece", attributeCode: "stone_type", isRequired: true, inheritToChildren: false, displayOrder: 80 },
    { categorySlug: "emerald-and-ruby-piece", attributeCode: "stone_weight", isRequired: true, inheritToChildren: false, displayOrder: 85 },
    { categorySlug: "emerald-and-ruby-piece", attributeCode: "certified_natural_stones", isRequired: true, inheritToChildren: false, displayOrder: 96 },
    { categorySlug: "fashion-statement-piece", attributeCode: "metal_type", isRequired: true, inheritToChildren: false, displayOrder: 10 },
    { categorySlug: "fashion-statement-piece", attributeCode: "purity", isRequired: false, inheritToChildren: false, displayOrder: 20 }
  );

  for (const b of bindings) {
    const cat = categoryBySlug.get(b.categorySlug);
    const attr = attrByCode.get(b.attributeCode);
    if (!cat || !attr) continue;
    await prisma.categoryAttribute.upsert({
      where: {
        categoryId_attributeId: {
          categoryId: cat.id,
          attributeId: attr.id,
        },
      },
      update: {
        isRequired: b.isRequired,
        inheritToChildren: b.inheritToChildren,
        displayOrder: b.displayOrder,
        isActive: true,
      },
      create: {
        categoryId: cat.id,
        attributeId: attr.id,
        isRequired: b.isRequired,
        inheritToChildren: b.inheritToChildren,
        displayOrder: b.displayOrder,
        isActive: true,
      },
    });
  }
  console.log("✓ Seeded typed jewellery attributes, option lists, and hierarchical bindings.");

  // 6. Platform Settings Baseline
  const settings = [
    {
      key: "platform.info",
      value: { name: "AURIVON", defaultLocality: "Nagpur", defaultCurrency: "INR" },
      description: "Platform core metadata and default regional settings",
      isSecret: false,
    },
  ];

  for (const s of settings) {
    await prisma.platformSetting.upsert({
      where: { key: s.key },
      update: { value: s.value, description: s.description, isSecret: s.isSecret },
      create: s,
    });
  }

  await prisma.platformSetting.upsert({
    where: { key: "pricing.policy" },
    update: {},
    create: {
      key: "pricing.policy",
      value: {
        activeProviderCode: "none",
        providerLicenseConfirmed: false,
        rateSelectionSession: "LATEST",
        staleAfterHours: 36,
        weekendHolidayMaxCarryHours: 84,
        allowWeekendHolidayCarryForward: true,
        holidayDates: [],
        defaultCurrency: "INR",
        cityAdjustment: {
          enabled: false,
          cityName: "Nagpur",
          defaultAdjustmentPerGramInr: "0.00",
          policyStatus: "pending_founder_approval",
        },
        taxRule: {
          profileCode: "IN_GOLD_GST_DEFAULT",
          taxLabel: "GST (Configurable Reference)",
          taxRatePercent: "3.00",
          displayMode: "exclusive",
          taxAdvisorApproved: false,
        },
        wastagePolicy: {
          enabled: true,
          allowedTypes: ["none", "percentage", "per_gram"],
          defaultType: "none",
          maxPercentLimit: null,
        },
        quotationPolicy: {
          defaultValidityHours: 24,
          maxValidityHours: 168,
          allowManualAdjustment: true,
          requireAdjustmentReason: true,
          maxNegativeDeltaPercent: null,
          maxPositiveDeltaPercent: null,
          lockPricesOnIssue: true,
        },
        manualOverridePolicy: {
          allowSellerManualPrice: true,
          requireOverrideReason: true,
          maxDeltaFromCalculatedPercent: null,
        },
        supportedPurities: ["999", "916", "750", "585", "995"],
        supportedMetals: ["gold", "silver"],
      },
      description: "Configurable pricing engine, benchmark provider, tax, wastage, manual override, and quotation policies",
      isSecret: false,
    },
  });

  await prisma.platformSetting.upsert({
    where: { key: "onboarding.kyc_policy" },
    update: {},
    create: {
      key: "onboarding.kyc_policy",
      value: {
        bucketName: "private-kyc-documents",
        maxFileSizeBytes: 5 * 1024 * 1024,
        maxDocumentsPerShop: 12,
        allowedMimeTypes: ["application/pdf", "image/jpeg", "image/png", "image/webp"],
        mandatoryDocumentTypes: [],
        requireAdminVerificationForActivation: true,
        policyStatus: "pending_decision_01_13_23",
      },
      description: "Configurable jeweller onboarding & private KYC ingestion limits while Decisions 01, 13, and 23 remain open.",
      isSecret: false,
    },
  });

  await prisma.platformSetting.upsert({
    where: { key: "catalogue.inventory_policy" },
    update: {},
    create: {
      key: "catalogue.inventory_policy",
      value: {
        lowStockThresholdDefault: 2,
        requireModerationBeforePublish: false,
        requireCategoryForPublish: false,
        requireImageForPublish: false,
        allowPublicDisplayWhenOutOfStock: true,
        autoDeriveAvailabilityFromInventory: true,
        policyStatus: "pending_decision_04_05",
      },
      description:
        "Configurable catalogue publication gates, out-of-stock public visibility, and inventory availability derivation rules while Decisions 04 and 05 remain open.",
      isSecret: false,
    },
  });
  console.log("✓ Seeded platform settings.");

  // 7. Showrooms (Nagpur Heritage & Verified Ateliers)
  const shopsData = [
    {
      slug: "batukbhai-sons",
      displayName: "Batukbhai Sons Jewellers",
      legalName: "Batukbhai & Sons Jewellers Pvt Ltd",
      description: "Nagpur's premier luxury jewellery destination since 1968, renowned for bridal couture, authentic certified solitaire diamonds, and handcrafted Maharashtrian temple heirlooms.",
      contactEmail: "concierge@batukbhai.com",
      contactPhone: "+917122554433",
      address: "WHC Road, Dharampeth",
      locality: "Dharampeth, Nagpur",
      website: "https://batukbhai.example.com",
      verificationStatus: "verified",
      sellingStatus: "active",
    },
    {
      slug: "rokde-jewellers",
      displayName: "Rokde Jewellers",
      legalName: "Rokde Jewellers Landmark Pvt Ltd",
      description: "A heritage institution of Nagpur spanning three generations. Specialists in pure 22K/916 hallmarked bridal sets, antique polki, and traditional Vidarbha gold craftsmanship.",
      contactEmail: "customercare@rokdejewellers.com",
      contactPhone: "+917122728899",
      address: "Gandhi Gate, Mahal",
      locality: "Mahal, Nagpur",
      website: "https://rokde.example.com",
      verificationStatus: "verified",
      sellingStatus: "active",
    },
    {
      slug: "sarafa-ateliers",
      displayName: "Nagpur Sarafa Ateliers",
      legalName: "Sarafa Craft Guild LLP",
      description: "Artisan gold guild atelier awaiting verification for custom casting and handmade filigree bangles.",
      contactEmail: "info@sarafa-guild.example.com",
      contactPhone: "+917122445566",
      address: "Itwari Sarafa Bazaar",
      locality: "Itwari, Nagpur",
      website: null,
      verificationStatus: "under_review",
      sellingStatus: "pending",
    },
  ];

  const createdShops = [];
  for (const shop of shopsData) {
    const s = await prisma.shop.upsert({
      where: { slug: shop.slug },
      update: shop,
      create: shop,
    });
    createdShops.push(s);
  }

  // Seed baseline weekly operating hours ONLY for verified active seed showrooms with none saved yet
  const baselineWeeklySchedule = [
    { dayOfWeek: "monday", dayOrder: 1, isOpen: true, openTime: "10:30", closeTime: "20:30" },
    { dayOfWeek: "tuesday", dayOrder: 2, isOpen: true, openTime: "10:30", closeTime: "20:30" },
    { dayOfWeek: "wednesday", dayOrder: 3, isOpen: true, openTime: "10:30", closeTime: "20:30" },
    { dayOfWeek: "thursday", dayOrder: 4, isOpen: true, openTime: "10:30", closeTime: "20:30" },
    { dayOfWeek: "friday", dayOrder: 5, isOpen: true, openTime: "10:30", closeTime: "20:30" },
    { dayOfWeek: "saturday", dayOrder: 6, isOpen: true, openTime: "10:30", closeTime: "21:00" },
    { dayOfWeek: "sunday", dayOrder: 7, isOpen: false, openTime: null, closeTime: null },
  ];
  for (const s of createdShops) {
    if (s.sellingStatus === "active") {
      const existingCount = await prisma.shopOperatingHour.count({ where: { shopId: s.id } });
      if (existingCount === 0) {
        await prisma.shopOperatingHour.createMany({
          data: baselineWeeklySchedule.map((entry) => ({
            shopId: s.id,
            ...entry,
          })),
        });
      }

      const existingBranchCount = await prisma.shopBranch.count({ where: { shopId: s.id } });
      if (existingBranchCount === 0) {
        const isBatukbhai = s.slug === "batukbhai-sons";
        await prisma.shopBranch.create({
          data: {
            shopId: s.id,
            name: isBatukbhai ? "Dharampeth Flagship Counter" : "Mahal Heritage Counter",
            slug: isBatukbhai ? "dharampeth-flagship" : "mahal-heritage",
            address: s.address ?? (isBatukbhai ? "WHC Road, Dharampeth" : "Gandhi Gate, Mahal"),
            locality: isBatukbhai ? "Dharampeth" : "Mahal",
            city: "Nagpur",
            state: "Maharashtra",
            pincode: isBatukbhai ? "440010" : "440032",
            latitude: new Prisma.Decimal(isBatukbhai ? "21.142420" : "21.145800"),
            longitude: new Prisma.Decimal(isBatukbhai ? "79.059640" : "79.104500"),
            contactPhone: s.contactPhone ?? "+917122554433",
            collectionInstructions: isBatukbhai
              ? "Ground floor Bridal & Heritage Collection Desk. Present valid photo ID and formal quotation reference at reception."
              : "First floor Flagship Collection Counter near main atrium. Present valid photo ID at showroom desk.",
            isPrimary: true,
            status: "active",
          },
        });
      }
    }
  }
  console.log("✓ Seeded Nagpur showrooms.");

  // 8. Active Catalogue Products for Verified Showrooms
  const shopA = createdShops[0]; // Batukbhai
  const shopB = createdShops[1]; // Rokde

  const catSaaj = categoryBySlug.get("kolhapuri-saaj") ?? (await prisma.category.findUnique({ where: { slug: "necklaces" } }));
  const catSolitaireRing = categoryBySlug.get("solitaire-ring") ?? (await prisma.category.findUnique({ where: { slug: "rings" } }));
  const catVatiMangalsutra = categoryBySlug.get("vati-mangalsutra") ?? (await prisma.category.findUnique({ where: { slug: "mangalsutras" } }));
  const catGoldBangle = categoryBySlug.get("gold-bangle") ?? (await prisma.category.findUnique({ where: { slug: "bangles" } }));

  type SeedAttrVal = {
    code: string;
    valueText?: string;
    valueNumber?: number;
    valueBoolean?: boolean;
    valueJson?: Prisma.InputJsonValue;
    valueUnit?: string;
    valueDate?: Date;
  };

  const productsData: Array<{
    shopId: string;
    categoryId: string | undefined;
    title: string;
    slug: string;
    description: string;
    sku: string;
    grossWeight: Prisma.Decimal;
    netWeight: Prisma.Decimal;
    status: string;
    availabilityStatus: string;
    stockMode: string;
    trackInventory: boolean;
    initialSeedQuantity?: number;
    attributes: Prisma.InputJsonValue;
    typedValues: SeedAttrVal[];
    images: Array<{ storagePath: string; altText: string; isPrimary: boolean; sortOrder: number }>;
  }> = [
    {
      shopId: shopA.id,
      categoryId: catSaaj?.id,
      title: "22K Traditional Maharashtrian Kolhapuri Saaj",
      slug: "kolhapuri-saaj-batukbhai-01",
      description: "The pride of Maharashtra, handcrafted with 21 auspicious leaves, central taweez pendant, and pure 22K gold beads strung on sacred red thread.",
      sku: "BJS-SAAJ-001",
      grossWeight: new Prisma.Decimal(45.5),
      netWeight: new Prisma.Decimal(43.8),
      status: "active",
      availabilityStatus: "available",
      stockMode: "standard",
      trackInventory: true,
      initialSeedQuantity: 4,
      attributes: {
        metal_type: "Gold",
        purity: "22K",
        metal_colour: "Yellow",
        finish: "Antique",
        hallmark: "BIS 916",
        hallmarked_certified: true,
        stone_type: "Ruby",
        chain_length: { value: 18, unit: "inches" },
        occasion: ["Bridal", "Festive"],
        design_style: "Maharashtrian Heritage",
        gender_target: "Bridal Trousseau",
        craftsmanship_technique: "Handcrafted",
      },
      typedValues: [
        { code: "metal_type", valueText: "Gold" },
        { code: "purity", valueText: "22K" },
        { code: "metal_colour", valueText: "Yellow" },
        { code: "finish", valueText: "Antique" },
        { code: "hallmark", valueText: "BIS 916" },
        { code: "hallmarked_certified", valueBoolean: true },
        { code: "stone_type", valueText: "Ruby" },
        { code: "chain_length", valueNumber: 18, valueUnit: "inches" },
        { code: "occasion", valueJson: ["Bridal", "Festive"] },
        { code: "design_style", valueText: "Maharashtrian Heritage" },
        { code: "gender_target", valueText: "Bridal Trousseau" },
        { code: "craftsmanship_technique", valueText: "Handcrafted" },
      ],
      images: [
        {
          storagePath: "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=900&q=80",
          altText: "Kolhapuri Saaj gold necklace with intricate pendants",
          isPrimary: true,
          sortOrder: 0,
        },
      ],
    },
    {
      shopId: shopA.id,
      categoryId: catSolitaireRing?.id,
      title: "Certified Solitaire Diamond Engagement Ring",
      slug: "solitaire-engagement-ring-02",
      description: "1.2 Carat G-H VVS2 brilliant cut solitaire diamond set on an 18K white gold cathedral band. Certified hallmarked.",
      sku: "BJS-RNG-002",
      grossWeight: new Prisma.Decimal(4.8),
      netWeight: new Prisma.Decimal(4.56),
      status: "active",
      availabilityStatus: "available",
      stockMode: "standard",
      trackInventory: true,
      initialSeedQuantity: 3,
      attributes: {
        metal_type: "Gold",
        purity: "18K",
        metal_colour: "White",
        finish: "Rhodium Plated",
        hallmark: "BIS 750",
        hallmarked_certified: true,
        stone_type: "Natural Diamond",
        stone_weight: { value: 1.2, unit: "ct" },
        stone_clarity: "VVS2",
        stone_colour: "G-H",
        stone_certification: "IGI",
        certified_natural_stones: true,
        setting_type: "Cathedral Prong",
        ring_size: "12",
        is_resizable: true,
        occasion: ["Engagement", "Bridal"],
        design_style: "Solitaire Classic",
        gender_target: "Women",
      },
      typedValues: [
        { code: "metal_type", valueText: "Gold" },
        { code: "purity", valueText: "18K" },
        { code: "metal_colour", valueText: "White" },
        { code: "finish", valueText: "Rhodium Plated" },
        { code: "hallmark", valueText: "BIS 750" },
        { code: "hallmarked_certified", valueBoolean: true },
        { code: "stone_type", valueText: "Natural Diamond" },
        { code: "stone_weight", valueNumber: 1.2, valueUnit: "ct" },
        { code: "stone_clarity", valueText: "VVS2" },
        { code: "stone_colour", valueText: "G-H" },
        { code: "stone_certification", valueText: "IGI" },
        { code: "certified_natural_stones", valueBoolean: true },
        { code: "setting_type", valueText: "Cathedral Prong" },
        { code: "ring_size", valueText: "12" },
        { code: "is_resizable", valueBoolean: true },
        { code: "occasion", valueJson: ["Engagement", "Bridal"] },
        { code: "design_style", valueText: "Solitaire Classic" },
        { code: "gender_target", valueText: "Women" },
      ],
      images: [
        {
          storagePath: "https://images.unsplash.com/photo-1605100804763-247f67b3557e?auto=format&fit=crop&w=900&q=80",
          altText: "Solitaire diamond ring on white gold band",
          isPrimary: true,
          sortOrder: 0,
        },
      ],
    },
    {
      shopId: shopB.id,
      categoryId: catVatiMangalsutra?.id,
      title: "Auspicious Traditional Vati Mangalsutra 22K",
      slug: "traditional-vati-mangalsutra-03",
      description: "Traditional dual-cup Vati mangalsutra crafted in pure 22K yellow gold with natural black onyx bead strands and hand-engraved floral motifs.",
      sku: "ROK-MNG-003",
      grossWeight: new Prisma.Decimal(18.2),
      netWeight: new Prisma.Decimal(17.5),
      status: "active",
      availabilityStatus: "available",
      stockMode: "standard",
      trackInventory: true,
      initialSeedQuantity: 2,
      attributes: {
        metal_type: "Gold",
        purity: "22K",
        metal_colour: "Yellow",
        finish: "High Polish",
        hallmark: "BIS 916",
        hallmarked_certified: true,
        stone_type: "Onyx",
        chain_length: { value: 24, unit: "inches" },
        occasion: ["Daily Wear", "Bridal", "Festive"],
        design_style: "Maharashtrian Heritage",
        gender_target: "Women",
      },
      typedValues: [
        { code: "metal_type", valueText: "Gold" },
        { code: "purity", valueText: "22K" },
        { code: "metal_colour", valueText: "Yellow" },
        { code: "finish", valueText: "High Polish" },
        { code: "hallmark", valueText: "BIS 916" },
        { code: "hallmarked_certified", valueBoolean: true },
        { code: "stone_type", valueText: "Onyx" },
        { code: "chain_length", valueNumber: 24, valueUnit: "inches" },
        { code: "occasion", valueJson: ["Daily Wear", "Bridal", "Festive"] },
        { code: "design_style", valueText: "Maharashtrian Heritage" },
        { code: "gender_target", valueText: "Women" },
      ],
      images: [
        {
          storagePath: "https://images.unsplash.com/photo-1611591475871-34a946dfbfa2?auto=format&fit=crop&w=900&q=80",
          altText: "22K Gold traditional Vati Mangalsutra",
          isPrimary: true,
          sortOrder: 0,
        },
      ],
    },
    {
      shopId: shopB.id,
      categoryId: catGoldBangle?.id,
      title: "Handcrafted 22K Heritage Vaki Filigree Bangle Pair",
      slug: "heritage-vaki-bangle-pair-04",
      description: "Exquisite heirloom Kada pair with screw clasp and intricate filigree wire work. Handcrafted by heritage Nagpur goldsmiths.",
      sku: "ROK-BNG-004",
      grossWeight: new Prisma.Decimal(58.0),
      netWeight: new Prisma.Decimal(56.5),
      status: "active",
      availabilityStatus: "made_to_order",
      stockMode: "made_to_order",
      trackInventory: false,
      attributes: {
        metal_type: "Gold",
        purity: "22K",
        metal_colour: "Yellow",
        finish: "Temple Hammered",
        hallmark: "BIS 916",
        hallmarked_certified: true,
        bangle_size: "2-6",
        piece_count: 2,
        occasion: ["Bridal", "Festive"],
        design_style: "Antique Filigree",
        craftsmanship_technique: "Filigree",
        gender_target: "Women",
      },
      typedValues: [
        { code: "metal_type", valueText: "Gold" },
        { code: "purity", valueText: "22K" },
        { code: "metal_colour", valueText: "Yellow" },
        { code: "finish", valueText: "Temple Hammered" },
        { code: "hallmark", valueText: "BIS 916" },
        { code: "hallmarked_certified", valueBoolean: true },
        { code: "bangle_size", valueText: "2-6" },
        { code: "piece_count", valueNumber: 2 },
        { code: "occasion", valueJson: ["Bridal", "Festive"] },
        { code: "design_style", valueText: "Antique Filigree" },
        { code: "craftsmanship_technique", valueText: "Filigree" },
        { code: "gender_target", valueText: "Women" },
      ],
      images: [
        {
          storagePath: "https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&w=900&q=80",
          altText: "Pair of 22K gold filigree heritage bangles",
          isPrimary: true,
          sortOrder: 0,
        },
      ],
    },
  ];

  for (const p of productsData) {
    const { images, typedValues, initialSeedQuantity, ...productData } = p;
    const existing = await prisma.product.findFirst({
      where: { sku: productData.sku, shopId: productData.shopId },
    });

    let prodId: string;
    if (existing) {
      const updated = await prisma.product.update({
        where: { id: existing.id },
        data: {
          ...productData,
          publishedAt: existing.publishedAt ?? (productData.status === "active" ? new Date() : null),
        },
      });
      prodId = updated.id;
    } else {
      const created = await prisma.product.create({
        data: {
          ...productData,
          publishedAt: productData.status === "active" ? new Date() : null,
        },
      });
      prodId = created.id;
    }

    if (productData.trackInventory && initialSeedQuantity && initialSeedQuantity > 0) {
      const existingInvCount = await prisma.productInventory.count({
        where: { productId: prodId },
      });
      if (existingInvCount === 0) {
        const primaryBranch = await prisma.shopBranch.findFirst({
          where: { shopId: productData.shopId, status: "active" },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        });
        const inv = await prisma.productInventory.create({
          data: {
            shopId: productData.shopId,
            productId: prodId,
            branchId: primaryBranch?.id ?? null,
            quantityOnHand: initialSeedQuantity,
            quantityReserved: 0,
            lowStockThreshold: 2,
            binLocation: primaryBranch ? "VAULT-A1" : "SHOWROOM-POOL",
          },
        });
        await prisma.inventoryMovement.create({
          data: {
            shopId: productData.shopId,
            productId: prodId,
            inventoryItemId: inv.id,
            branchId: primaryBranch?.id ?? null,
            movementType: "initial_seed",
            quantityDelta: initialSeedQuantity,
            reservedDelta: 0,
            beforeOnHand: 0,
            afterOnHand: initialSeedQuantity,
            beforeReserved: 0,
            afterReserved: 0,
            reason: "Initial seeded flagship showroom stock",
            referenceCode: `SEED-${productData.sku}`,
          },
        });
      }
    }

    for (const tv of typedValues) {
      const attr = attrByCode.get(tv.code);
      if (!attr) continue;
      await prisma.productAttributeValue.upsert({
        where: {
          productId_attributeId: {
            productId: prodId,
            attributeId: attr.id,
          },
        },
        update: {
          valueText: tv.valueText ?? null,
          valueNumber: tv.valueNumber !== undefined ? new Prisma.Decimal(tv.valueNumber) : null,
          valueBoolean: tv.valueBoolean ?? null,
          valueJson: tv.valueJson ?? Prisma.JsonNull,
          valueUnit: tv.valueUnit ?? null,
          valueDate: tv.valueDate ?? null,
        },
        create: {
          productId: prodId,
          attributeId: attr.id,
          valueText: tv.valueText ?? null,
          valueNumber: tv.valueNumber !== undefined ? new Prisma.Decimal(tv.valueNumber) : null,
          valueBoolean: tv.valueBoolean ?? null,
          valueJson: tv.valueJson ?? Prisma.JsonNull,
          valueUnit: tv.valueUnit ?? null,
          valueDate: tv.valueDate ?? null,
        },
      });
    }

    // Attach primary images
    for (const img of images) {
      await prisma.productImage.deleteMany({ where: { productId: prodId } });
      await prisma.productImage.create({
        data: {
          productId: prodId,
          storagePath: img.storagePath,
          altText: img.altText,
          isPrimary: img.isPrimary,
          sortOrder: img.sortOrder,
        },
      });
    }

    // Seed default product pricing profile if missing (preserving any seller customizations)
    const existingProfile = await prisma.productPricingProfile.findUnique({
      where: { productId: prodId },
    });
    if (!existingProfile) {
      if (productData.sku === "BJS-SAAJ-001") {
        await prisma.productPricingProfile.create({
          data: {
            productId: prodId,
            shopId: productData.shopId,
            pricingMode: "dynamic_metal",
            metalType: "gold",
            purityCode: "916",
            metalFinishNote: "22K Yellow Gold (Antique finish)",
            netMetalWeight: new Prisma.Decimal("43.800"),
            makingChargeType: "percentage",
            makingChargeValue: new Prisma.Decimal("12.0000"),
            wastageType: "none",
            wastageValue: new Prisma.Decimal("0"),
            stoneValue: new Prisma.Decimal("12500.00"),
            otherCharges: new Prisma.Decimal("0.00"),
          },
        });
      } else if (productData.sku === "BJS-RNG-002") {
        await prisma.productPricingProfile.create({
          data: {
            productId: prodId,
            shopId: productData.shopId,
            pricingMode: "dynamic_metal",
            metalType: "gold",
            purityCode: "750",
            metalFinishNote: "18K White Gold Rhodium Finish (1.2ct VVS2 solitaire priced separately)",
            netMetalWeight: new Prisma.Decimal("4.560"),
            makingChargeType: "per_gram",
            makingChargeValue: new Prisma.Decimal("950.0000"),
            wastageType: "none",
            wastageValue: new Prisma.Decimal("0"),
            stoneValue: new Prisma.Decimal("245000.00"),
            otherCharges: new Prisma.Decimal("2500.00"),
            otherChargesLabel: "IGI Diamond Certification",
          },
        });
      } else if (productData.sku === "ROK-MNG-003") {
        await prisma.productPricingProfile.create({
          data: {
            productId: prodId,
            shopId: productData.shopId,
            pricingMode: "dynamic_metal",
            metalType: "gold",
            purityCode: "916",
            metalFinishNote: "22K Yellow Gold with Black Onyx Beads",
            netMetalWeight: new Prisma.Decimal("17.500"),
            makingChargeType: "percentage",
            makingChargeValue: new Prisma.Decimal("10.5000"),
            wastageType: "percentage",
            wastageValue: new Prisma.Decimal("2.0000"),
            stoneValue: new Prisma.Decimal("4200.00"),
            otherCharges: new Prisma.Decimal("0.00"),
          },
        });
      } else if (productData.sku === "ROK-BNG-004") {
        const manualProf = await prisma.productPricingProfile.create({
          data: {
            productId: prodId,
            shopId: productData.shopId,
            pricingMode: "manual_fixed",
            metalType: "gold",
            purityCode: "916",
            metalFinishNote: "22K Heritage Filigree Artisan Craft",
            netMetalWeight: new Prisma.Decimal("56.500"),
            makingChargeType: "flat",
            makingChargeValue: new Prisma.Decimal("52000.0000"),
            wastageType: "none",
            wastageValue: new Prisma.Decimal("0"),
            stoneValue: new Prisma.Decimal("0.00"),
            otherCharges: new Prisma.Decimal("0.00"),
            manualSellingPrice: new Prisma.Decimal("485000.00"),
            manualOverrideReason: "Showroom fixed heirloom piece allocation",
            manualSetAt: new Date(),
          },
        });
        await prisma.productPriceSnapshot.create({
          data: {
            productId: prodId,
            shopId: productData.shopId,
            pricingProfileId: manualProf.id,
            pricingMode: "manual_fixed",
            isManualPrice: true,
            isStaleRate: false,
            isManualRateSource: false,
            isRateUnavailable: true,
            currency: "INR",
            metalType: "gold",
            purityCode: "916",
            netMetalWeight: new Prisma.Decimal("56.500"),
            estimatedTotal: new Prisma.Decimal("485000.00"),
            manualSellingPrice: new Prisma.Decimal("485000.00"),
            breakdownJson: {
              pricingMode: "manual_fixed",
              isManualPrice: true,
              currency: "INR",
              manualSellingPrice: "485000.00",
              note: "Seller-fixed price (benchmark metal calculation pending active rate)",
            },
            isCurrent: true,
          },
        });
      }
    }
  }
  console.log("✓ Seeded active catalogue products & photography.");

  // 9. Initial Customer Enquiry
  const sampleProduct = await prisma.product.findFirst({ where: { shopId: shopA.id } });
  if (sampleProduct) {
    await prisma.enquiry.create({
      data: {
        referenceNumber: "ENQ-SEED-000001",
        shopId: shopA.id,
        productId: sampleProduct.id,
        customerName: "Ananya Deshmukh",
        customerEmail: "ananya.d@example.com",
        customerPhone: "+919822334455",
        message: "Greetings, is this Kolhapuri Saaj available for viewing at the Dharampeth showroom tomorrow afternoon?",
        enquiryType: "product_enquiry",
        status: "pending",
      },
    });
    console.log("✓ Seeded sample customer enquiry.");
  }

  console.log("Foundation & MVP database seeding complete!");
}

main()
  .catch((e) => {
    console.error("Seeding error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding SwarnaSetu / Aurivon foundation database...");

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
    { code: "catalogue.read", description: "Read shop catalogue drafts and listings" },
    { code: "catalogue.create", description: "Create new draft products in shop catalogue" },
    { code: "catalogue.update", description: "Update existing shop catalogue items" },
    { code: "catalogue.archive", description: "Archive shop catalogue items" },
    { code: "inventory.read", description: "Read shop inventory levels and availability" },
    { code: "inventory.update", description: "Update shop inventory levels and availability" },
    { code: "orders.read", description: "Read shop customer orders" },
    { code: "orders.update_status", description: "Update order workflow and fulfilment status" },
    { code: "orders.record_collection", description: "Confirm and record in-store collection" },
    { code: "quotations.read", description: "Read custom design enquiries and quotations" },
    { code: "quotations.manage", description: "Create and send quotations to customers" },
    { code: "staff.read", description: "View shop staff memberships" },
    { code: "staff.manage", description: "Invite, update, and revoke staff memberships" },
    { code: "branches.manage", description: "Manage shop branch locations" },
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

  // 5. Draft Top-Level Categories (Marked DRAFT / subject to Product Owner review)
  const categories = [
    { name: "Necklaces", slug: "necklaces", sortOrder: 10 },
    { name: "Earrings", slug: "earrings", sortOrder: 20 },
    { name: "Rings", slug: "rings", sortOrder: 30 },
    { name: "Bangles", slug: "bangles", sortOrder: 40 },
    { name: "Bracelets", slug: "bracelets", sortOrder: 50 },
    { name: "Chains", slug: "chains", sortOrder: 60 },
    { name: "Pendants", slug: "pendants", sortOrder: 70 },
    { name: "Mangalsutras", slug: "mangalsutras", sortOrder: 80 },
    { name: "Anklets", slug: "anklets", sortOrder: 90 },
    { name: "Nose Jewellery", "slug": "nose-jewellery", sortOrder: 100 },
    { name: "Bridal Sets", slug: "bridal-sets", sortOrder: 110 },
    { name: "Jewellery Sets", slug: "jewellery-sets", sortOrder: 120 },
    { name: "Men's Jewellery", slug: "mens-jewellery", sortOrder: 130 },
  ];

  for (const cat of categories) {
    await prisma.category.upsert({
      where: { slug: cat.slug },
      update: { name: cat.name, sortOrder: cat.sortOrder },
      create: cat,
    });
  }
  console.log("✓ Seeded draft categories.");

  // 6. Platform Settings Baseline
  const settings = [
    {
      key: "platform.info",
      value: { name: "Aurivon", defaultLocality: "Nagpur", defaultCurrency: "INR" },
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
  console.log("✓ Seeded platform settings.");

  console.log("Foundation database seeding complete!");
}

main()
  .catch((e) => {
    console.error("Seeding error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });


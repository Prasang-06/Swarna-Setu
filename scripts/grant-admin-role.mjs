#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const require = createRequire(path.join(projectRoot, "package.json"));
const { PrismaClient } = require("@prisma/client");

for (const envFile of [".env.local", ".env"]) {
  const fullPath = path.join(projectRoot, envFile);
  if (!fs.existsSync(fullPath)) continue;
  for (const line of fs.readFileSync(fullPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, "");
    }
  }
}

function getArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length && !process.argv[idx + 1].startsWith("--")) {
    return process.argv[idx + 1];
  }
  return null;
}

const email = (getArg("--email") || "").trim().toLowerCase();
const roleCode = (getArg("--role") || "super_admin").trim();
const reason = (getArg("--reason") || "").trim();
const confirm = process.argv.includes("--confirm");
const dryRun = process.argv.includes("--dry-run") || !confirm;

const ALLOWED_ROLES = new Set([
  "founder_ceo",
  "founder_cto",
  "super_admin",
  "platform.admin",
  "ops_admin",
  "verification_admin",
  "moderation_admin",
  "support_admin",
  "finance_admin",
]);

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !ALLOWED_ROLES.has(roleCode)) {
  console.error(
    "Usage: node scripts/grant-admin-role.mjs --email <user@domain> --role <founder_ceo|founder_cto|super_admin|...> --reason \"Founder operator provisioning\" [--dry-run] [--confirm]"
  );
  process.exit(1);
}

const db = new PrismaClient();

try {
  const authRows = await db.$queryRawUnsafe(
    `SELECT id, email FROM auth.users WHERE lower(email) = $1 LIMIT 1`,
    email
  );
  if (!Array.isArray(authRows) || authRows.length === 0) {
    throw new Error(`No account found in auth.users for email: ${email}. The user must sign in or register first.`);
  }
  const authUser = authRows[0];

  const profile = await db.profile.findUnique({ where: { id: authUser.id } });
  if (!profile) {
    throw new Error(`No public.profiles row found for UUID ${authUser.id}.`);
  }
  if (profile.accountStatus !== "active") {
    throw new Error(`Account ${email} (${profile.id}) has account_status='${profile.accountStatus}'. Only 'active' accounts may receive admin privileges.`);
  }

  const rolePerms = await db.platformRolePermission.findMany({
    where: { roleCode },
    include: { permission: { select: { code: true } } },
  });
  if (rolePerms.length === 0) {
    throw new Error(`Role code '${roleCode}' has zero permissions mapped in public.platform_role_permissions.`);
  }

  const existingAssignments = await db.platformRoleAssignment.findMany({
    where: { userId: profile.id },
  });

  console.log("=== AURIVON AUDITED ADMIN PROVISIONING ===");
  console.log("Target Email :", profile.email);
  console.log("Profile UUID :", profile.id);
  console.log("Status       :", profile.accountStatus);
  console.log("Target Role  :", roleCode);
  console.log("Permissions  :", rolePerms.map((r) => r.permission.code).join(", "));
  console.log(
    "Existing     :",
    existingAssignments.length
      ? existingAssignments.map((a) => `${a.roleCode}(revoked=${Boolean(a.revokedAt)})`).join(", ")
      : "None"
  );

  if (dryRun) {
    console.log("\n[DRY RUN] Zero database changes applied. Re-run with --confirm and --reason \"...\" to execute.");
    process.exit(0);
  }

  if (reason.length < 5) {
    throw new Error("A descriptive --reason (minimum 5 characters) is mandatory when passing --confirm.");
  }

  await db.$transaction(async (tx) => {
    await tx.platformRoleAssignment.upsert({
      where: {
        userId_roleCode: {
          userId: profile.id,
          roleCode,
        },
      },
      update: {
        revokedAt: null,
        assignedBy: null,
        assignedAt: new Date(),
      },
      create: {
        userId: profile.id,
        roleCode,
        assignedBy: null,
      },
    });

    await tx.auditLog.create({
      data: {
        actorRole: "cli_operator",
        action: "admin.role.provisioned_cli",
        entityType: "profile",
        entityId: profile.id,
        reason,
        afterState: {
          targetEmail: profile.email,
          roleCode,
          provisionedVia: "scripts/grant-admin-role.mjs",
        },
      },
    });
  });

  console.log(`\n[GRANTED] Assigned '${roleCode}' to ${profile.email} (${profile.id}) with audit log entry.`);
} finally {
  await db.$disconnect();
}

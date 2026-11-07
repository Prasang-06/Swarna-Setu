import { requireAdminSession } from "@/lib/auth/guards";
import AdminDashboardView from "./admin-dashboard-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Platform Administration Portal.
 * Enforces zero-trust role authorization: requires authenticated session
 * and active platform admin role.
 */
export default async function AdminPage() {
  await requireAdminSession("/admin");
  return <AdminDashboardView />;
}

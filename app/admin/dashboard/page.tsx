import { requireAdminSession } from "@/lib/auth/guards";
import AdminDashboardView from "../admin-dashboard-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Platform Administration Dashboard.
 * Enforces zero-trust role authorization: requires authenticated session
 * and active platform admin role.
 */
export default async function AdminDashboardPage() {
  await requireAdminSession("/admin/dashboard");
  return <AdminDashboardView />;
}

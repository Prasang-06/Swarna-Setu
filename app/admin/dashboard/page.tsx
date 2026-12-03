import { requireAdminSession } from "@/lib/auth/guards";
import { loadAdminDashboardWorkspace } from "@/lib/admin/workspace";
import AdminDashboardView from "../admin-dashboard-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Platform Administration Dashboard.
 * Enforces zero-trust role authorization: requires authenticated session
 * and active platform admin role.
 */
export default async function AdminDashboardPage() {
  const session = await requireAdminSession("/admin/dashboard");
  const workspaceProps = await loadAdminDashboardWorkspace(session);
  return <AdminDashboardView {...workspaceProps} />;
}

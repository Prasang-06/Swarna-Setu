import { requireAdminSession } from "@/lib/auth/guards";
import { loadAdminDashboardWorkspace } from "@/lib/admin/workspace";
import AdminDashboardView from "./admin-dashboard-view";

export const dynamic = "force-dynamic";

/**
 * Server-side protected entry point for Platform Administration Portal.
 * Enforces zero-trust role authorization: requires authenticated session
 * and active platform admin role.
 */
export default async function AdminPage() {
  const session = await requireAdminSession("/admin");
  const workspaceProps = await loadAdminDashboardWorkspace(session);
  return <AdminDashboardView {...workspaceProps} />;
}

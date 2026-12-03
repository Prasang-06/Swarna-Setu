import { getSessionSummaryAction } from "@/actions/auth";
import AcceptInviteView from "./accept-invite-view";

export const dynamic = "force-dynamic";

export default async function AcceptInvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const resolved = await searchParams;
  const initialToken = typeof resolved.token === "string" ? resolved.token.trim() : "";
  const sessionRes = await getSessionSummaryAction();
  const initialSession = sessionRes.success ? sessionRes.data : null;

  return (
    <AcceptInviteView
      initialToken={initialToken}
      initialSession={initialSession}
    />
  );
}


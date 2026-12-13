import { requirePageUser } from "../../../lib/supabase/server";
import { loadAdminUsers } from "../../../lib/admin-users";
import Panel from "../panel";
import UsersTable from "./users-table";

export const dynamic = "force-dynamic";
export const metadata = { title: "Użytkownicy · Panel i-sofa" };

export default async function UsersPage() {
  const user = await requirePageUser();
  const result = await loadAdminUsers(user);
  return <Panel user={user} section="users" status={result.status}>
    {result.status === "ok" && <UsersTable accounts={result.data} />}
  </Panel>;
}

import { requirePageSession } from "../../lib/supabase/server";
import { accountDisplay } from "../../lib/account-display";
import { missionOptions } from "../../lib/missions";
import PageHeader from "../page-header";
import SessionBoundary from "../session-boundary";
import MissionWorkspace from "./mission-workspace";

export const metadata = { title: "Misje · i-sofa" };
export const dynamic = "force-dynamic";

export default async function MissionsPage() {
  const { user } = await requirePageSession();
  return <SessionBoundary userId={user.id}><main className="history-shell">
    <PageHeader title="Misje" description="Wybierz zadanie i uzupełnij pola poniżej. Wynik zobaczysz pod formularzem." account={accountDisplay(user)} />
    <MissionWorkspace missions={missionOptions()} />
  </main></SessionBoundary>;
}

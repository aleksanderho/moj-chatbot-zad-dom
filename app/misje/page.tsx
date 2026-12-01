import { requirePageSession } from "../../lib/supabase/server";
import { accountDisplay } from "../../lib/account-display";
import { missionOptions } from "../../lib/missions";
import AccountMenu from "../account-menu";
import SessionBoundary from "../session-boundary";
import MissionWorkspace from "./mission-workspace";
import styles from "./missions.module.css";

export const metadata = { title: "Misje · i-sofa" };
export const dynamic = "force-dynamic";

export default async function MissionsPage() {
  const { user } = await requirePageSession();
  return <SessionBoundary userId={user.id}><main className={styles.shell}>
    <header className="app-header">
      <div className="brand"><span className="brand-mark" aria-hidden="true">i.</span><div><h1>Misje</h1><p>Wybierz zadanie i otrzymaj gotowy wynik.</p></div></div>
      <div className="header-actions"><a className="history-back" href="/">Wróć do czatu</a><AccountMenu account={accountDisplay(user)} /></div>
    </header>
    <MissionWorkspace missions={missionOptions()} />
  </main></SessionBoundary>;
}

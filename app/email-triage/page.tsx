import { requirePageSession } from "../../lib/supabase/server";
import { accountDisplay } from "../../lib/account-display";
import AccountMenu from "../account-menu";
import SessionBoundary from "../session-boundary";
import TriageForm from "./triage-form";
import styles from "./triage.module.css";

export const metadata = { title: "Triage maili · i-sofa" };
export const dynamic = "force-dynamic";

export default async function EmailTriagePage() {
  const { user } = await requirePageSession();
  return <SessionBoundary userId={user.id}>
    <main className={styles.shell}>
      <header className="app-header">
        <div className="brand"><span className="brand-mark" aria-hidden="true">i.</span><div><h1>Triage maili</h1><p>Od wiadomości do szkicu odpowiedzi.</p></div></div>
        <div className="header-actions"><a className="history-back" href="/">Wróć do czatu</a><AccountMenu account={accountDisplay(user)} /></div>
      </header>
      <TriageForm />
    </main>
  </SessionBoundary>;
}

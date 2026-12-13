import { requirePageSession } from "../../lib/supabase/server";
import { accountDisplay } from "../../lib/account-display";
import PageHeader from "../page-header";
import SessionBoundary from "../session-boundary";
import TriageForm from "./triage-form";

export const metadata = { title: "Sortowanie maili · i-sofa" };
export const dynamic = "force-dynamic";

export default async function EmailTriagePage() {
  const { user } = await requirePageSession();
  return <SessionBoundary userId={user.id}>
    <main className="history-shell">
      <PageHeader title="Sortowanie maili" description="Wklej wiadomości, aby uporządkować je według pilności i przygotować szkice odpowiedzi." account={accountDisplay(user)} />
      <TriageForm />
    </main>
  </SessionBoundary>;
}

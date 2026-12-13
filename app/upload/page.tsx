import { requirePageUser } from "../../lib/supabase/server";
import PageHeader from "../page-header";
import { accountDisplay } from "../../lib/account-display";
import SessionBoundary from "../session-boundary";
import UploadForm from "./upload-form";
import { authorizeAdmin } from "../../lib/admin";

export const metadata = { title: "Baza wiedzy · i-sofa" };
export const dynamic = "force-dynamic";
export default async function UploadPage() {
  const user = await requirePageUser();
  if (!await authorizeAdmin(user, "baza wiedzy")) return <SessionBoundary userId={user.id}>
    <main className="history-shell">
      <PageHeader title="Brak dostępu" description="Tylko administrator może zarządzać dokumentami. Wróć do czatu lub zaloguj się na konto administratora." account={accountDisplay(user)} />
    </main>
  </SessionBoundary>;
  return <SessionBoundary userId={user.id}><main className="history-shell upload-shell">
    <PageHeader title="Baza wiedzy" description="Dodaj opis mebla lub tkaniny, z którego doradca skorzysta podczas rozmowy." account={accountDisplay(user)} />
    <UploadForm />
  </main></SessionBoundary>;
}

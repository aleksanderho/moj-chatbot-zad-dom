import { requirePageUser } from "../../lib/supabase/server";
import AccountMenu from "../account-menu";
import { accountDisplay } from "../../lib/account-display";
import SessionBoundary from "../session-boundary";
import UploadForm from "./upload-form";
import { authorizeAdmin, adminDenied } from "../../lib/admin";

export const metadata = { title: "Baza wiedzy · i-sofa" };
export const dynamic = "force-dynamic";
export default async function UploadPage() {
  const user = await requirePageUser();
  if (!await authorizeAdmin(user, "baza wiedzy")) return <SessionBoundary userId={user.id}><main className="history-shell"><h1>Brak dostępu</h1><p>{adminDenied}</p><a href="/">Wróć do czatu</a></main></SessionBoundary>;
  return <SessionBoundary userId={user.id}><main className="history-shell upload-shell">
    <header className="app-header"><div className="brand"><span className="brand-mark" aria-hidden="true">i.</span><div><h1>Baza wiedzy</h1><p>Dodaj dokument do swojej bazy wiedzy.</p></div></div><div className="header-actions"><a className="history-back" href="/">Wróć do czatu</a><AccountMenu account={accountDisplay(user)} /></div></header>
    <UploadForm />
  </main></SessionBoundary>;
}

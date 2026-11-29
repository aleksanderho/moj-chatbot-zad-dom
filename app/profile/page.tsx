import { requirePageSession } from "../../lib/supabase/server";
import AccountMenu from "../account-menu";
import { accountDisplay } from "../../lib/account-display";
import SessionBoundary from "../session-boundary";
import { readProfileRecord } from "../../lib/user-profile";
import ProfileEditor from "./profile-editor";

export const metadata = { title: "Profil · i-sofa" };
export const dynamic = "force-dynamic";
export default async function ProfilePage() {
  const { user, supabase } = await requirePageSession();
  let profile;
  try { profile = await readProfileRecord(supabase); } catch { /* Pokaż błąd zamiast pustego profilu. */ }
  return <SessionBoundary userId={user.id}><main className="history-shell">
    <header className="app-header"><div className="brand"><span className="brand-mark" aria-hidden="true">i.</span><div><h1>Twój profil</h1><p>Informacje, które asystent pamięta o Tobie.</p></div></div><div className="header-actions"><a className="history-back" href="/">Wróć do czatu</a><AccountMenu account={accountDisplay(user)} /></div></header>
    {profile ? <ProfileEditor initialProfile={profile} /> : <p className="error" role="alert">Nie udało się wczytać profilu. <a href="/profile">Spróbuj ponownie</a>.</p>}
  </main></SessionBoundary>;
}

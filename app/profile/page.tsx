import { requirePageSession } from "../../lib/supabase/server";
import PageHeader from "../page-header";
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
    <PageHeader title="Twój profil" description="Tu możesz zmienić imię i informacje, które doradca pamięta z rozmów." account={accountDisplay(user)} />
    {profile ? <ProfileEditor initialProfile={profile} /> : <p className="error" role="alert">Nie udało się wczytać profilu. <a href="/profile">Spróbuj ponownie</a>.</p>}
  </main></SessionBoundary>;
}

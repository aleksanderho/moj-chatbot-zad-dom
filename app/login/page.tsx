import { redirect } from "next/navigation";
import { getPageUser } from "../../lib/supabase/server";
import LoginForm from "./login-form";
import { safeReturnTo } from "../../lib/auth-navigation";
import { loginErrorMessage } from "../../lib/auth-errors";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dostęp do konta · i-sofa" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string | string[]; mode?: string | string[] }> }) {
  const { error, next, mode } = await searchParams;
  const returnTo = safeReturnTo(next);
  const initialError = loginErrorMessage(error);
  if (!initialError && await getPageUser()) redirect(returnTo);
  return <main className="login-shell">
    <a className="login-brand" href="/" aria-label="i-sofa — strona główna"><span className="brand-mark" aria-hidden="true">i.</span><span>i-sofa</span></a>
    <div className="login-content">
      <p className="eyebrow">Twój doradca i-sofa</p>
      <h1>{mode === "signup" ? "Znajdź miejsce na wygodę." : "Wróć do rozmowy o Twoim wnętrzu."}</h1>
      <p className="login-intro">Zaloguj się lub załóż konto i porozmawiajmy o sofach, narożnikach, fotelach i tkaninach.</p>
      <LoginForm initialError={initialError} returnTo={returnTo} initialMode={mode === "signup" ? "signup" : "login"} />
    </div>
  </main>;
}

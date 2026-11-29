import { redirect } from "next/navigation";
import { getPageUser } from "../../lib/supabase/server";
import LoginForm from "./login-form";
import { safeReturnTo } from "../../lib/auth-navigation";
import { loginErrorMessage } from "../../lib/auth-errors";

export const dynamic = "force-dynamic";
export const metadata = { title: "Zaloguj się · i-sofa" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string | string[] }> }) {
  const { error, next } = await searchParams;
  const returnTo = safeReturnTo(next);
  const initialError = loginErrorMessage(error);
  if (!initialError && await getPageUser()) redirect(returnTo);
  return <main className="login-shell">
    <a className="login-brand" href="/login" aria-label="i-sofa — logowanie"><span className="brand-mark" aria-hidden="true">i.</span><span>i-sofa</span></a>
    <div className="login-content">
      <p className="eyebrow">Przestrzeń na rozmowę</p>
      <h1>Twój asystent, pod ręką.</h1>
      <p className="login-intro">Zaloguj się lub załóż konto, aby przejść do czatu.</p>
      <LoginForm initialError={initialError} returnTo={returnTo} />
    </div>
  </main>;
}

import { redirect } from "next/navigation";
import { getPageUser } from "../../lib/supabase/server";
import LoginForm from "./login-form";
import { safeReturnTo } from "../../lib/auth-navigation";
import { loginErrorMessage } from "../../lib/auth-errors";
import { SOFA_EXAMPLE_PATH } from "../../lib/welcome-example";
import IsofaLogo from "../isofa-logo";
import ThemeToggle from "../theme-toggle";
import Image from "next/image";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dostęp do konta · i-sofa" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string | string[]; mode?: string | string[] }> }) {
  const { error, next, mode } = await searchParams;
  const returnTo = safeReturnTo(next);
  const continueExample = returnTo === SOFA_EXAMPLE_PATH;
  const initialError = loginErrorMessage(error);
  if (!initialError && await getPageUser()) redirect(returnTo);
  return <main className="login-shell">
    <header className="login-header">
      <IsofaLogo className="login-brand" />
      <ThemeToggle />
    </header>
    <div className="login-panel">
      <div className="login-content">
        <p className="eyebrow">Twój doradca i-sofa</p>
        {continueExample ? <>
          <h1>Wybierzmy sofę do&nbsp;125&nbsp;cm.</h1>
          <p className="login-intro">Załóż konto lub zaloguj się, by dokończyć rozmowę. Nie musisz powtarzać pytania.</p>
        </> : <>
          <h1>Porozmawiajmy o Twoim wnętrzu</h1>
          <p className="login-intro">Zaloguj się lub załóż konto, aby wybrać mebel i wracać do swoich rozmów.</p>
        </>}
        <LoginForm initialError={initialError} returnTo={returnTo} initialMode={mode === "signup" ? "signup" : "login"} />
      </div>
      <Image className="login-photo" src="/isofa/advice-corner.webp" alt="" width={1440} height={1800} unoptimized />
    </div>
  </main>;
}

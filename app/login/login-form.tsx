"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createClient } from "../../lib/supabase/client";
import { authErrorMessage } from "../../lib/auth-errors";
import { safeReturnTo } from "../../lib/auth-navigation";

export default function LoginForm({ initialError, returnTo, initialMode = "login" }: { initialError: string; returnTo: string; initialMode?: "login" | "signup" }) {
  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [fieldError, setFieldError] = useState<"email" | "password" | null>(null);
  const lock = useRef(false);
  useEffect(() => {
    function restored(event: PageTransitionEvent) {
      if (event.persisted) { lock.current = false; setBusy(false); setGoogleBusy(false); }
    }
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get("email") ?? "").trim();
    const password = String(fields.get("password") ?? "");
    setError(""); setNotice(""); setFieldError(null);
    if (!email || !(form.elements.namedItem("email") as HTMLInputElement).validity.valid) {
      setFieldError("email"); setError("Podaj poprawny adres e-mail."); return;
    }
    if (password.length < 8) {
      setFieldError("password"); setError("Hasło jest za krótkie. Wpisz co najmniej 8 znaków."); return;
    }
    lock.current = true; setBusy(true);
    let navigating = false;
    try {
      const supabase = createClient();
      const destination = safeReturnTo(returnTo);
      const confirmationUrl = new URL("/login/confirm", window.location.origin);
      confirmationUrl.searchParams.set("next", destination);
      const { data, error: authError } = mode === "login"
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: confirmationUrl.toString() } });
      if (authError) { setError(authErrorMessage(authError)); return; }
      if (mode === "signup" && data.user?.identities?.length === 0) {
        setError("Konto z tym adresem e-mail już istnieje. Zaloguj się."); return;
      }
      if (data.session) {
        // A full navigation drops cached chat UI; the destination verifies the user on the server.
        navigating = true;
        window.location.replace(destination);
        return;
      }
      setNotice("Konto zostało utworzone. Potwierdź adres e-mail linkiem w wiadomości, aby przejść do czatu.");
    } catch { setError("Nie można połączyć się z logowaniem. Spróbuj ponownie za chwilę."); }
    finally { if (!navigating) { lock.current = false; setBusy(false); } }
  }

  return <>
    <form action="/auth/google" method="post" className="google-login" onSubmit={event => {
      if (lock.current) { event.preventDefault(); return; }
      lock.current = true; setBusy(true); setGoogleBusy(true); setError(""); setNotice("");
    }}>
      <input type="hidden" name="next" value={safeReturnTo(returnTo)} />
      <button className="secondary" type="submit" disabled={busy}>{googleBusy ? "Otwieram logowanie Google…" : "Zaloguj przez Google"}</button>
    </form>
    <p className="login-divider">lub użyj e-maila</p>
    <div className="login-tabs" role="tablist" aria-label="Dostęp do konta">
      {(["login", "signup"] as const).map(tab => <button key={tab} id={`auth-${tab}`} type="button" role="tab"
        aria-selected={mode === tab} aria-controls="auth-panel" tabIndex={mode === tab ? 0 : -1} disabled={busy}
        onClick={() => { setMode(tab); setError(""); setNotice(""); setFieldError(null); }}
        onKeyDown={event => {
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const next = event.key === "Home" ? "login" : event.key === "End" ? "signup" : mode === "login" ? "signup" : "login";
            setMode(next); setError(""); setNotice(""); setFieldError(null);
            document.getElementById(`auth-${next}`)?.focus();
          }
        }}>{tab === "login" ? "Zaloguj się" : "Załóż konto"}</button>)}
    </div>
    <div id="auth-panel" role="tabpanel" aria-labelledby={`auth-${mode}`}>
      <form className="login-form" onSubmit={submit} noValidate aria-busy={busy}>
        <label htmlFor="email">E-mail</label>
        <input id="email" name="email" type="email" autoComplete="email" autoCapitalize="none" required maxLength={254} disabled={busy}
          aria-invalid={fieldError === "email"} aria-describedby={fieldError === "email" ? "auth-error" : undefined} />
        <label htmlFor="password">Hasło</label>
        <input id="password" name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"}
          required minLength={8} disabled={busy} aria-invalid={fieldError === "password"} aria-describedby={`password-hint${fieldError === "password" ? " auth-error" : ""}`} />
        <p id="password-hint" className="login-hint">Co najmniej 8 znaków.</p>
        {error && <p id="auth-error" className="error" role="alert">{error}</p>}
        {notice && <p className="login-notice" role="status">{notice}</p>}
        <button className="login-submit" type="submit" disabled={busy}>
          {busy && !googleBusy ? mode === "login" ? "Loguję…" : "Tworzę konto…" : mode === "login" ? "Zaloguj się" : "Załóż konto"}
        </button>
      </form>
    </div>
  </>;
}

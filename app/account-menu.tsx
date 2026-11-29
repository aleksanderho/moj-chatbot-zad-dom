"use client";

import { useState } from "react";
import { createClient } from "../lib/supabase/client";
import { clearPrivateScreen } from "../lib/private-screen";
import type { AccountDisplay } from "../lib/account-display";

export default function AccountMenu({ account }: { account: AccountDisplay }) {
  const { email, name, avatarUrl } = account;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [avatarFailed, setAvatarFailed] = useState(false);
  async function logout() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const { error } = await createClient().auth.signOut({ scope: "local" });
      if (error) throw error;
      clearPrivateScreen();
      window.location.replace("/login");
    } catch { setError("Nie udało się wylogować. Spróbuj ponownie."); setBusy(false); }
  }
  return <div className="account-menu">
    {avatarUrl && !avatarFailed && <img className="account-avatar" src={avatarUrl} width={40} height={40} alt="" referrerPolicy="no-referrer" onError={() => setAvatarFailed(true)} />}
    <span className="account-identity">
      {name && <span className="account-name">{name}</span>}
      <span className="account-email" title={email}>{email}</span>
    </span>
    <button type="button" onClick={logout} disabled={busy}>{busy ? "Wylogowywanie…" : "Wyloguj"}</button>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}

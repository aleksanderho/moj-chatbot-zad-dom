"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createClient } from "../lib/supabase/client";
import { loginHref } from "../lib/auth-navigation";
import { clearPrivateScreenEvent } from "../lib/private-screen";

export default function SessionBoundary({ userId, children }: { userId: string; children: ReactNode }) {
  const [cleared, setCleared] = useState(false);
  const content = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let navigating = false;
    function clear() {
      // Hide synchronously, then unmount forms, conversation state and streams.
      if (content.current) content.current.hidden = true;
      flushSync(() => setCleared(true));
    }
    function leave(destination: string) {
      clear();
      if (!navigating) { navigating = true; window.location.replace(destination); }
    }
    function restored(event: PageTransitionEvent) {
      if (event.persisted) {
        clear();
        // A BFCache snapshot must never restore an authenticated screen directly.
        // Reloading verifies cookies on the server before displaying any data.
        window.location.reload();
      }
    }
    window.addEventListener(clearPrivateScreenEvent, clear);
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", restored);
    let unsubscribe = () => {};
    try {
      const { data: { subscription } } = createClient().auth.onAuthStateChange((event, session) => {
        // Browser events can only discard UI. Authorization remains on the server.
        if (event === "SIGNED_OUT") leave("/login");
        else if (event === "INITIAL_SESSION" && !session) leave(loginHref(window.location.pathname + window.location.search + window.location.hash));
        else if (session && session.user.id !== userId) {
          clear();
          if (!navigating) { navigating = true; window.location.reload(); }
        }
      });
      unsubscribe = () => subscription.unsubscribe();
    } catch {
      leave(loginHref(window.location.pathname + window.location.search + window.location.hash));
    }
    return () => {
      unsubscribe();
      window.removeEventListener(clearPrivateScreenEvent, clear);
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("pageshow", restored);
    };
  }, [userId]);

  return <>
    <div ref={content} hidden={cleared} data-private-screen>{cleared ? null : children}</div>
    {cleared && <div className="session-transition" role="status">Chwileczkę…</div>}
  </>;
}

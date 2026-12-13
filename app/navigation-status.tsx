"use client";

import { useLinkStatus } from "next/link";
import { useEffect, useState } from "react";

function Indicator() {
  return <span className="navigation-status" role="status">Wczytuję stronę…</span>;
}

export function LinkStatus() {
  return useLinkStatus().pending ? <Indicator /> : null;
}

// Most links intentionally load a new document to recheck the session.
// Observe them without intercepting navigation or changing server responses.
export default function NavigationStatus() {
  const [pending, setPending] = useState(false);
  useEffect(() => {
    function start(event: MouseEvent) {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey ||
          event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target || link.hasAttribute("download") || link.origin !== location.origin) return;
      if (link.pathname === location.pathname && link.search === location.search && link.hash) return;
      setPending(true);
    }
    const reset = () => setPending(false);
    function cancel(event: KeyboardEvent) {
      if (event.key === "Escape") reset();
    }
    document.addEventListener("click", start);
    window.addEventListener("pageshow", reset);
    window.addEventListener("keydown", cancel);
    return () => {
      document.removeEventListener("click", start);
      window.removeEventListener("pageshow", reset);
      window.removeEventListener("keydown", cancel);
    };
  }, []);
  return pending ? <Indicator /> : null;
}

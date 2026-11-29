"use client";

import { loginHref } from "./auth-navigation";

export const clearPrivateScreenEvent = "i-sofa:clear-private-screen";

export function clearPrivateScreen() {
  window.dispatchEvent(new Event(clearPrivateScreenEvent));
}

export function loginAfterSessionExpired() {
  const destination = loginHref(window.location.pathname + window.location.search + window.location.hash);
  clearPrivateScreen();
  window.location.replace(destination);
}

"use client";
import { useEffect } from "react";

// Decorative enhancement only: no API, storage, session or model calls.
export default function WelcomeMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-welcome]");
    const photo = root?.querySelector<HTMLImageElement>('[data-moment="picture-develops"] img');
    if (!photo || !("IntersectionObserver" in window)) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let animation: Animation | undefined;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      if (preference.matches) return;
      animation = photo.animate([
        { filter: "saturate(.2) contrast(.85)", transform: "scale(1.025)" },
        { filter: "saturate(1) contrast(1)", transform: "scale(1)" },
      ], { duration: 1600, easing: "cubic-bezier(.22,1,.36,1)" });
    }, { threshold: .2 });
    observer.observe(photo);
    const onPreference = () => { if (preference.matches) animation?.cancel(); };
    preference.addEventListener("change", onPreference);
    return () => { observer.disconnect(); animation?.cancel(); preference.removeEventListener("change", onPreference); };
  }, []);
  return null;
}

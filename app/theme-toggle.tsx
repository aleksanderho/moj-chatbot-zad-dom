"use client";

function toggleTheme() {
  const root = document.documentElement;
  const theme = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = theme;
  try {
    localStorage.setItem("isofa-theme", theme);
  } catch {
    // The control still works for this page when browser storage is blocked.
  }
}

export default function ThemeToggle() {
  return (
    <button className="theme-toggle" type="button" onClick={toggleTheme} title="Zmień motyw">
      <span className="to-dark">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20.7 14.5A9 9 0 0 1 9.5 3.3a9 9 0 1 0 11.2 11.2Z" />
        </svg>
        <span className="sr-only">Włącz ciemny motyw</span>
      </span>
      <span className="to-light">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </svg>
        <span className="sr-only">Włącz jasny motyw</span>
      </span>
    </button>
  );
}

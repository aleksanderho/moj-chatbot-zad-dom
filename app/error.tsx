"use client";

import ThemeToggle from "./theme-toggle";

export default function PageError({ retry }: { retry: () => void }) {
  return <main className="status-page">
    <ThemeToggle />
    <h1>Nie udało się wczytać strony</h1>
    <p role="alert">Sprawdź połączenie z internetem i spróbuj ponownie.</p>
    <button type="button" onClick={retry}>Spróbuj ponownie</button>
    <a href="/">Wróć na stronę główną</a>
  </main>;
}

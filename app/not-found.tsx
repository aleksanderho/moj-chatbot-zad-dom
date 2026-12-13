import ThemeToggle from "./theme-toggle";

export default function NotFound() {
  return <main className="status-page">
    <ThemeToggle />
    <h1>Nie znaleziono</h1>
    <p>Ta strona lub rozmowa jest niedostępna. Sprawdź adres lub zacznij od nowa.</p>
    <a className="history-new" href="/?new=1">Rozpocznij nową rozmowę</a>
  </main>;
}

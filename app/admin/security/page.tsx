import type { ReactNode } from "react";
import Link from "next/link";
import { requirePageUser } from "../../../lib/supabase/server";
import { loadSecurityDashboard } from "../../../lib/security-dashboard";
import { accountDisplay } from "../../../lib/account-display";
import AccountMenu from "../../account-menu";
import SessionBoundary from "../../session-boundary";
import DayPeriod from "./day-period";
import styles from "./security.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bezpieczeństwo · i-sofa" };
const polishTime = (value: string) => new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "medium" }).format(new Date(value));
const number = (value: number) => value.toLocaleString("pl-PL");
const who = (row: { user_email: string | null; user_id: string | null }) => row.user_email || row.user_id || "Osoba niezalogowana";

export default async function SecurityPage() {
  const user = await requirePageUser();
  const result = await loadSecurityDashboard(user);
  const wrap = (children: ReactNode) => user ? <SessionBoundary userId={user.id}>{children}</SessionBoundary> : children;
  if (result.status === "denied") return wrap(<main className={`history-shell ${styles.shell}`}><h1>Brak dostępu</h1><p>Panel jest dostępny wyłącznie dla administratora.</p><Link className="history-back" href="/">Wróć do czatu</Link></main>);
  return wrap(<main className={`history-shell ${styles.shell}`}>
    <header className="app-header">
      <div className="brand"><span className="brand-mark" aria-hidden="true">i.</span><div><h1>Bezpieczeństwo</h1><p>Użycie AI i zdarzenia bezpieczeństwa.</p></div></div>
      <div className="header-actions"><Link className="history-back" href="/">Wróć do czatu</Link><AccountMenu account={accountDisplay(user!)} /></div>
    </header>
    {result.status === "error" ? <p className="error" role="alert">Nie udało się wczytać panelu bezpieczeństwa. Spróbuj odświeżyć stronę.</p> : <>
      <DayPeriod key={result.data.generated_at} startsAt={result.data.starts_at} resetsAt={result.data.resets_at} generatedAt={result.data.generated_at} />
      <section className={styles.section} aria-labelledby="security-token-alerts">
        <h2 id="security-token-alerts">Zużycie co najmniej 80% limitu <span>{result.data.token_alerts.length}</span></h2>
        <p className={styles.description}>Dzienny limit na osobę: {number(result.data.daily_token_limit)} tokenów. Alert od {number(Math.ceil(result.data.daily_token_limit * 0.8))} tokenów; blokada kolejnego wywołania od 100%.</p>
        {!result.data.token_alerts.length ? <p className={styles.empty}>Nikt dziś nie osiągnął 80% dziennego limitu.</p> : <ul className={styles.alerts} aria-label="Alerty zużycia tokenów">{result.data.token_alerts.map(row => <li key={row.user_id}>
          <strong>{who(row)}</strong>
          <span className={styles.badge}>{row.total_tokens >= result.data.daily_token_limit ? "Limit wyczerpany" : "Zbliża się limit"}</span>
          <span>{number(row.total_tokens)} / {number(result.data.daily_token_limit)} tokenów ({Math.floor(row.total_tokens / result.data.daily_token_limit * 100)}%)</span>
          {row.unknown_usage > 0 && <small>Brak pełnych danych dla {number(row.unknown_usage)} wywołań; zużycie może być większe.</small>}
        </li>)}</ul>}
      </section>
      <section className={styles.section} aria-labelledby="security-alerts">
        <h2 id="security-alerts">Odmowy z powodu limitów <span>{result.data.alerts.length}</span></h2>
        {!result.data.alerts.length ? <p className={styles.empty}>Nie zarejestrowano dziś odmów z powodu limitów.</p> : <ul className={styles.alerts}>{result.data.alerts.map(row => <li key={`${row.user_id}:${row.kind}`}>
          <strong>{who(row)}</strong><span className={styles.badge}>{row.kind}</span><time dateTime={row.last_at}>{polishTime(row.last_at)}</time>
        </li>)}</ul>}
      </section>
      <section className={styles.section} aria-labelledby="security-ranking">
        <h2 id="security-ranking">Top użytkowników według tokenów</h2><p className={styles.description}>Do 20 osób z największym zużyciem dzisiaj. Tokeny wejściowe i wyjściowe łącznie.</p>
        {!result.data.ranking.length ? <p className={styles.empty}>Brak dzisiejszego użycia.</p> : <div className={styles.tableScroll} role="region" aria-label="Ranking zużycia tokenów" tabIndex={0}><table>
          <thead><tr><th scope="col">Użytkownik</th><th scope="col">Wejście</th><th scope="col">Wyjście</th><th scope="col">Razem</th></tr></thead>
          <tbody>{result.data.ranking.map(row => <tr key={row.user_id}><th scope="row">{who(row)}{row.unknown_usage > 0 && <small>Brak pełnych danych o tokenach dla {number(row.unknown_usage)} wywołań.</small>}</th><td>{number(row.input_tokens)}</td><td>{number(row.output_tokens)}</td><td><strong>{number(row.total_tokens)}</strong></td></tr>)}</tbody>
        </table></div>}
      </section>
      <section className={styles.section} aria-labelledby="security-logs">
        <h2 id="security-logs">Ostatnie zdarzenia</h2><p className={styles.description}>50 ostatnich wpisów. Bez treści wiadomości i dokumentów.</p>
        {!result.data.logs.length ? <p className={styles.empty}>Nie zarejestrowano zdarzeń bezpieczeństwa.</p> : <div className={styles.tableScroll} role="region" aria-label="Logi bezpieczeństwa" tabIndex={0}><table>
          <thead><tr><th scope="col">Czas polski</th><th scope="col">Użytkownik</th><th scope="col">Rodzaj</th><th scope="col">Powód</th></tr></thead>
          <tbody>{result.data.logs.map(row => <tr key={row.id}><td><time dateTime={row.created_at}>{polishTime(row.created_at)}</time></td><td>{who(row)}</td><td>{row.kind}</td><td>{row.reason}</td></tr>)}</tbody>
        </table></div>}
      </section>
    </>}
  </main>);
}

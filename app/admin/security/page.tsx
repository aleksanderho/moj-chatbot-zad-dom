import { requirePageUser } from "../../../lib/supabase/server";
import { loadSecurityDashboard } from "../../../lib/security-dashboard";
import Panel from "../panel";
import common from "../panel.module.css";
import DayPeriod from "./day-period";
import styles from "./security.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bezpieczeństwo · Panel i-sofa" };
const polishTime = (value: string) => new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "medium" }).format(new Date(value));
const number = (value: number) => value.toLocaleString("pl-PL");
const who = (row: { user_email: string | null; user_id: string | null }) => row.user_email || row.user_id || "Osoba niezalogowana";

export default async function SecurityPage() {
  const user = await requirePageUser();
  const result = await loadSecurityDashboard(user);
  return <Panel user={user} section="security" status={result.status}>
    {result.status === "ok" && <>
      <DayPeriod key={result.data.generated_at} startsAt={result.data.starts_at} resetsAt={result.data.resets_at} generatedAt={result.data.generated_at} />
      <section className={styles.section} aria-labelledby="security-token-alerts">
        <h2 id="security-token-alerts">Zużycie co najmniej 80% limitu <span>{result.data.token_alerts.length}</span></h2>
        <p className={styles.description}>Każda osoba ma {number(result.data.daily_token_limit)} tokenów dziennie. Alert pojawia się po zużyciu {number(Math.ceil(result.data.daily_token_limit * 0.8))} tokenów. Po wyczerpaniu limitu kolejne próby są blokowane.</p>
        {!result.data.token_alerts.length ? <p className={common.empty}>Nikt dziś nie osiągnął 80% dziennego limitu. Nie musisz nic robić.</p> : <ul className={styles.alerts} aria-label="Alerty zużycia tokenów">{result.data.token_alerts.map(row => <li key={row.user_id}>
          <strong>{who(row)}</strong>
          <span className={styles.badge} data-exhausted={row.total_tokens >= result.data.daily_token_limit}>{row.total_tokens >= result.data.daily_token_limit ? "Limit wyczerpany" : "Zbliża się limit"}</span>
          <span>{number(row.total_tokens)} / {number(result.data.daily_token_limit)} tokenów ({Math.floor(row.total_tokens / result.data.daily_token_limit * 100)}%)</span>
          {row.unknown_usage > 0 && <small>Liczba wywołań bez pełnych danych wynosi {number(row.unknown_usage)}. Zużycie może być większe.</small>}
        </li>)}</ul>}
      </section>
      <section className={styles.section} aria-labelledby="security-alerts">
        <h2 id="security-alerts">Odmowy z powodu limitów <span>{result.data.alerts.length}</span></h2>
        {!result.data.alerts.length ? <p className={common.empty}>Nie zarejestrowano dziś odmów z powodu limitów.</p> : <ul className={styles.alerts}>{result.data.alerts.map(row => <li key={`${row.user_id}:${row.kind}`}>
          <strong>{who(row)}</strong><span className={styles.badge}>{row.kind}</span><time dateTime={row.last_at}>{polishTime(row.last_at)}</time>
        </li>)}</ul>}
      </section>
      <section className={styles.section} aria-labelledby="security-ranking">
        <h2 id="security-ranking">Dzisiejsze zużycie tokenów</h2><p className={styles.description}>Lista obejmuje do 20 osób z największą sumą tokenów wejściowych i wyjściowych.</p>
        {!result.data.ranking.length ? <p className={common.empty}>Nie ma jeszcze danych z dzisiaj. Wróć po pierwszej rozmowie z doradcą.</p> : <div className={`${common.scroll} ${styles.ranking}`} role="region" aria-label="Ranking zużycia tokenów" tabIndex={0}><table>
          <thead><tr><th scope="col">Użytkownik</th><th scope="col">Wejście</th><th scope="col">Wyjście</th><th scope="col">Razem</th></tr></thead>
          <tbody>{result.data.ranking.map(row => <tr key={row.user_id}>
            <th scope="row">{who(row)}{row.unknown_usage > 0 && <small>Wywołania bez pełnych danych · {number(row.unknown_usage)}</small>}</th>
            <td><span aria-hidden="true">Wejście</span>{number(row.input_tokens)}</td>
            <td><span aria-hidden="true">Wyjście</span>{number(row.output_tokens)}</td>
            <td><span aria-hidden="true">Razem</span><strong>{number(row.total_tokens)}</strong></td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      <section className={styles.section} aria-labelledby="security-logs">
        <h2 id="security-logs">Ostatnie zdarzenia</h2><p className={styles.description}>50 ostatnich wpisów. Bez treści wiadomości i dokumentów.</p>
        {!result.data.logs.length ? <p className={common.empty}>Nie ma jeszcze zdarzeń. Tutaj pojawią się m.in. odmowy dostępu i przekroczenia limitów.</p> : <div className={`${common.scroll} ${styles.logs}`} role="region" aria-label="Logi bezpieczeństwa" tabIndex={0}><table>
          <thead><tr><th scope="col">Czas polski</th><th scope="col">Użytkownik</th><th scope="col">Rodzaj</th><th scope="col">Powód</th></tr></thead>
          <tbody>{result.data.logs.map(row => <tr key={row.id}>
            <td><time dateTime={row.created_at}>{polishTime(row.created_at)}</time></td>
            <td>{who(row)}</td><td>{row.kind}</td>
            <td>{row.reason}{row.target_user_id && <small>Konto docelowe · {row.target_email || row.target_user_id}</small>}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
    </>}
  </Panel>;
}

import Link from "next/link";
import { LinkStatus } from "../../navigation-status";
import { requirePageUser } from "../../../lib/supabase/server";
import { loadAdminDashboard } from "../../../lib/admin-dashboard";
import Panel from "../panel";
import common from "../panel.module.css";
import { metrics, dateLabel, valueLabel } from "./metrics";
import Charts from "./charts";
import styles from "./dashboard.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Przegląd · Panel i-sofa" };

function callsLabel(count: number) {
  const form = new Intl.PluralRules("pl-PL").select(count);
  const noun = form === "one" ? "wywołanie" : form === "few" ? "wywołania" : "wywołań";
  return `${count.toLocaleString("pl-PL")}\u00a0${noun}`;
}

export default async function DashboardPage({ searchParams }: {
  searchParams: Promise<{ days?: string | string[] }>;
}) {
  const user = await requirePageUser();
  const period = (await searchParams).days === "30" ? 30 : 7;
  const result = await loadAdminDashboard(user, period);
  if (result.status === "denied" || result.status === "error") {
    return <Panel user={user} section="dashboard" status={result.status} />;
  }
  const selector = <nav aria-label="Okres raportu" className={styles.period}>
    {[7, 30].map(n => <Link key={n} href={`/admin/dashboard?days=${n}`} prefetch={false}
      aria-current={period === n ? "true" : undefined} scroll={false}>{n} dni<LinkStatus /></Link>)}
  </nav>;
  if (result.status === "migration") return <Panel user={user} section="dashboard" status="ok">
    {selector}
    <p className="error" role="alert">Raport za 30 dni wymaga aktualizacji panelu. Wybierz 7 dni, aby zobaczyć dostępne dane.</p>
  </Panel>;
  const { days, total } = result.data;
  return <Panel user={user} section="dashboard" status="ok">
    <div className={styles.toolbar}>
      <p className={common.intro}>Ostatnie {period} dni · {dateLabel(days[0].date)} – {dateLabel(days[period - 1].date)} · czas polski</p>
      {selector}
    </div>
    {!total.users && !total.conversations && !total.tokens && !total.unknown && total.unpriced === 0 &&
      <p className={common.empty}>W tym okresie nie było nowych kont, rozmów ani zużycia tokenów. {period === 7 ? "Wybierz 30 dni, aby sprawdzić wcześniejsze dane." : "Wróć po kolejnej rozmowie z doradcą."}</p>}
    <section className={styles.metrics} aria-label={`Podsumowanie ostatnich ${period} dni`}>
      {metrics.map(({ key, title, source }) => <article key={key} className={styles.metric}>
        <h2>{title}</h2>
        <strong className={total[key] === null ? styles.missing : undefined}>{valueLabel(key, total[key])}</strong>
        {key === "tokens" && <div className={styles.breakdown}>
          <span>Wejściowe <b>{valueLabel(key, total.inputTokens)}</b></span>
          <span>Wyjściowe <b>{valueLabel(key, total.outputTokens)}</b></span>
        </div>}
        {key === "cost" && total.cost === null && <p className={styles.warning}>
          {total.unpriced === null ? "Liczba wywołań bez wyceny będzie dostępna po aktualizacji panelu."
            : total.unpriced ? <><b>{callsLabel(total.unpriced)}</b> bez wyceny</>
            : "Brak zarejestrowanego zużycia do wyceny."}
        </p>}
        <small title={`Źródło danych · ${source}`}><span>ostatnie {period} dni</span></small>
      </article>)}
    </section>
    {total.unknown > 0 && <p className={styles.method}>Dane o tokenach są niepełne dla {total.unknown.toLocaleString("pl-PL")} {total.unknown === 1 ? "wywołania" : "wywołań"}. Suma obejmuje tylko zgłoszone tokeny.</p>}
    <Charts days={days} />
    <p className={styles.method}>Koszt obejmuje tokeny wejściowe i wyjściowe według stawek modeli w OpenRouter. Pomija rabaty za pamięć podręczną i opłaty za dodatkowe usługi.
      {total.unpriced !== 0 && " Brak ceny modelu lub pełnych danych o tokenach uniemożliwia wycenę całego okresu."}</p>
    <details className={styles.details}>
      <summary>Dane dzienne w tabeli</summary>
      <p className={common.hint}>Przesuń tabelę w bok, aby porównać tokeny i koszty.</p>
      <div className={`${common.scroll} ${common.frozen}`} role="region" aria-label="Dane dzienne" tabIndex={0}>
        <table>
          <thead><tr>
            <th scope="col">Data</th><th scope="col">Nowi użytkownicy</th><th scope="col">Rozmowy</th>
            <th scope="col">Wejściowe</th><th scope="col">Wyjściowe</th><th scope="col">Tokeny razem</th>
            <th scope="col">Koszt w USD (szacunek)</th><th scope="col">Wywołania bez wyceny</th>
          </tr></thead>
          <tbody>{days.map(day => <tr key={day.date}>
            <th scope="row">{dateLabel(day.date)}</th>
            <td>{valueLabel("users", day.users)}</td><td>{valueLabel("conversations", day.conversations)}</td>
            <td>{valueLabel("tokens", day.inputTokens)}</td><td>{valueLabel("tokens", day.outputTokens)}</td>
            <td>{valueLabel("tokens", day.tokens)}{day.unknown > 0 && " (niepełne)"}</td>
            <td>{valueLabel("cost", day.cost)}</td><td>{valueLabel("unpriced", day.unpriced)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </Panel>;
}

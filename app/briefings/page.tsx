import { Fragment } from "react";
import { requirePageSession } from "../../lib/supabase/server";
import { isMorningBriefingSources, listBriefings, type Briefing } from "../../lib/briefings";
import { formatBriefingSources } from "../../lib/briefing-content";
import { formatBriefingTime } from "../../lib/briefing-time";
import { accountDisplay } from "../../lib/account-display";
import PageHeader from "../page-header";
import SessionBoundary from "../session-boundary";
import styles from "./briefings.module.css";

export const metadata = { title: "Historia briefingów · i-sofa" };
export const dynamic = "force-dynamic";

const triggerLabels = {
  cron: "Z harmonogramu",
  ręcznie: "Ręcznie",
  webhook: "Po zdarzeniu",
};

function Content({ briefing, text = briefing.content }: { briefing: Briefing; text?: string }) {
  const news = briefing.sources && !("event_id" in briefing.sources) ? briefing.sources.news : undefined;
  const links = new Set(news?.ok && Array.isArray(news.data?.articles) ? news.data.articles.map(article => article.link) : []);
  return <div className={styles.content}>{text.split("\n").map((line, index) => <Fragment key={index}>
    {links.has(line) && /^https?:\/\/[^\s]+$/.test(line) ? <a href={line} target="_blank" rel="noopener noreferrer">Otwórz wiadomość</a> : line}{"\n"}
  </Fragment>)}</div>;
}

export default async function BriefingsPage() {
  const { user } = await requirePageSession();
  let briefings: Briefing[] = [];
  let error = "";
  try { briefings = await listBriefings(); }
  catch { error = "Nie udało się wczytać briefingów. Odśwież listę za chwilę."; }
  return <SessionBoundary userId={user.id}><main className="history-shell">
    <PageHeader title="Historia briefingów" description="Poranne raporty i notatki o zdarzeniach widzą wszystkie zalogowane osoby." account={accountDisplay(user)} />
    <div className={styles.intro}>
      {error ? <p className="error" role="alert">{error}</p> : briefings.length === 0
        ? <p className="history-empty">Nie ma jeszcze zapisanych briefingów. Wróć po pierwszym porannym raporcie i odśwież listę.</p>
        : <p>{briefings.length === 20 && "Ostatnie 20 wpisów, od najnowszego. "}Wybierz wpis, aby przeczytać treść.</p>}
      <a className="history-back" href="/briefings">Odśwież listę</a>
    </div>
    {briefings.length > 0 && <ol className={styles.list} aria-label="Zapisane briefingi">
        {briefings.map(briefing => <li key={briefing.id}><article className={styles.entry}>
          <details className={styles.details}>
            <summary className={styles.summary}>
              <span className={styles.overview}>
                <time dateTime={briefing.created_at}>{formatBriefingTime(briefing.created_at)}</time>
                <span className={styles.meta}>
                  <span className={styles.trigger} aria-label={`Wyzwalacz: ${briefing.trigger_type}`}>{triggerLabels[briefing.trigger_type]}</span>
                  <span className={styles.status} data-status={briefing.status}>Status: {briefing.status}</span>
                </span>
              </span>
              <span className={styles.disclosure}>
                <span className={styles.show}>Rozwiń treść</span><span className={styles.hide}>Zwiń treść</span>
                <span className={styles.chevron} aria-hidden="true" />
              </span>
            </summary>
            <div className={styles.body}>
              {isMorningBriefingSources(briefing.sources) ? <>
                <section className={styles.section} aria-label={briefing.status === "błąd" ? "Przyczyna błędu" : "Podsumowanie modelu"}>
                  <h2>{briefing.status === "błąd" ? "Przyczyna błędu" : "Podsumowanie modelu"}</h2>
                  <Content briefing={briefing} />
                </section>
                {briefing.status === "częściowy" && <div className={styles.missing}>
                  <strong>Brakujące dane</strong>
                  <ul>{briefing.sources.missing.map(message => <li key={message}>{message}</li>)}</ul>
                </div>}
                <section className={styles.section} aria-label="Dane źródłowe">
                  <h2>Dane źródłowe</h2>
                  <Content briefing={briefing} text={formatBriefingSources(briefing.sources)} />
                </section>
              </> : <Content briefing={briefing} />}
            </div>
          </details>
        </article></li>)}
      </ol>}
  </main></SessionBoundary>;
}

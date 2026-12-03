import { Fragment } from "react";
import { requirePageSession } from "../../lib/supabase/server";
import { BriefingError, listBriefings, type Briefing } from "../../lib/briefings";
import { formatBriefingSources } from "../../lib/briefing-content";
import { accountDisplay } from "../../lib/account-display";
import AccountMenu from "../account-menu";
import SessionBoundary from "../session-boundary";
import styles from "./briefings.module.css";

export const metadata = { title: "Poranny briefing · i-sofa" };
export const dynamic = "force-dynamic";

function Content({ briefing, text = briefing.content }: { briefing: Briefing; text?: string }) {
  const news = briefing.sources?.news;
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
  catch (cause) { error = cause instanceof BriefingError ? cause.message : "Nie udało się wczytać briefingów. Spróbuj ponownie."; }
  return <SessionBoundary userId={user.id}><main className="history-shell">
    <header className="app-header">
      <div className="brand"><span className="brand-mark" aria-hidden="true">i.</span><div><h1>Poranny briefing</h1><p>Pogoda w Warszawie, waluty i wiadomości.</p></div></div>
      <div className="header-actions"><a className="history-back" href="/">Wróć do czatu</a><AccountMenu account={accountDisplay(user)} /></div>
    </header>
    <div className={styles.intro}><p>Wspólne briefingi dla wszystkich zalogowanych osób. Ostatnie 30 wpisów, od najnowszego.</p><a className="history-back" href="/briefings">Odśwież listę</a></div>
    {error ? <p className="error" role="alert">{error}</p> : briefings.length === 0 ? <p className="history-empty">Nie ma jeszcze zapisanych briefingów. Pierwszy pojawi się po uruchomieniu automatyzacji.</p>
      : <ol className={styles.list} aria-label="Zapisane briefingi">
        {briefings.map(briefing => <li key={briefing.id}><article className={styles.entry}>
          <h2><time dateTime={briefing.created_at}>{new Date(briefing.created_at).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "long", timeStyle: "short" })}</time></h2>
          <p className={styles.meta}>Status: {briefing.status} · Uruchomienie: {briefing.trigger_type}</p>
          {briefing.sources?.schemaVersion === 2 ? <>
            <section className={styles.section} aria-label={briefing.status === "błąd" ? "Przyczyna błędu" : "Podsumowanie modelu"}>
              <h3>{briefing.status === "błąd" ? "Przyczyna błędu" : "Podsumowanie modelu"}</h3>
              <Content briefing={briefing} />
            </section>
            {briefing.status === "częściowy" && <div className={styles.missing}><strong>Brakujące dane</strong><ul>{briefing.sources.missing.map(message => <li key={message}>{message}</li>)}</ul></div>}
            <section className={styles.section} aria-label="Dane źródłowe">
              <h3>Dane źródłowe</h3>
              <Content briefing={briefing} text={formatBriefingSources(briefing.sources)} />
            </section>
          </> : <Content briefing={briefing} />}
        </article></li>)}
      </ol>}
  </main></SessionBoundary>;
}

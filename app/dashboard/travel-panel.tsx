"use client";
import { loginAfterSessionExpired } from "../../lib/private-screen";

import { useEffect, useRef, useState, type FormEvent } from "react";

type Card = { id: string; title: string; value: string; details: string[]; sourceName: string; sourceUrl?: string; fetchedAt: string; ok: boolean; status: "OK" | "Brak danych" };
type Report = { location: { name: string; country: string }; dzien: string; cards: Card[]; summary: string; summaryByAI: boolean };
type Comparison = { reports: Report[]; dzien: string; recommendation: { city: string; explanation: string; evidence: { city: string; card: string; value: string }[] } | null; notice: string };

function TravelCards({ report }: { report: Report }) {
  const timestamp = (value: string) => new Date(value).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return <div className="trip-grid">
    {report.cards.map((card, index) => <article className={`trip-card ${card.ok ? "" : "trip-card-error"}`} key={card.id}>
      <div className="trip-card-heading"><span className="card-number">0{index + 1}</span><h3>{card.title}</h3><span className={`trip-status ${card.ok ? "status-ok" : ""}`}>{card.status}</span></div>
      <p className={`trip-value ${card.id === "wikipedia" ? "trip-description" : ""}`}>{card.value}</p>
      {card.details.length > 0 && <ul className="trip-details">{card.details.map((line, i) => <li key={i}>{line}</li>)}</ul>}
      <footer><span>{card.sourceUrl && /^https:\/\//.test(card.sourceUrl) ? <a href={card.sourceUrl} target="_blank" rel="noopener noreferrer">{card.sourceName} ↗</a> : card.sourceName}</span><time dateTime={card.fetchedAt}>{card.ok ? "Pobrano" : "Ostatnia próba"} {timestamp(card.fetchedAt)}</time></footer>
    </article>)}
  </div>;
}


export default function TravelPanel({ active }: { active: boolean }) {
  const [city, setCity] = useState("");
  const [secondCity, setSecondCity] = useState("");
  const [compare, setCompare] = useState(false);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [date, setDate] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = useRef<AbortController | null>(null);
  const lastQuery = useRef<{ miasto: string; dzien: string; drugieMiasto?: string } | null>(null);
  useEffect(() => () => current.current?.abort(), []);

  async function check(refresh = false) {
    if (busy) return;
    const query = refresh && lastQuery.current ? lastQuery.current : { miasto: city.trim(), dzien: date, ...(compare ? { drugieMiasto: secondCity.trim() } : {}) };
    if (!query.miasto || !query.dzien) return;
    if (compare && !query.drugieMiasto) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(true); setError("");
    try {
      const session = await fetch("/api/travel/session", { method: "POST", signal: controller.signal });
      if (session.status === 401) loginAfterSessionExpired();
      if (!session.ok) throw new Error("Nie udało się potwierdzić logowania. Odśwież stronę i spróbuj ponownie.");
      const response = await fetch("/api/travel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(query), signal: controller.signal });
      const body = await response.json();
      if (!response.ok) {
        const message = [400, 404, 429].includes(response.status) && typeof body?.error === "string"
          ? body.error
          : "Nie udało się pobrać danych o podróży. Spróbuj ponownie za chwilę.";
        throw new Error(message);
      }
      lastQuery.current = query;
      if ("reports" in body) { setComparison(body); setReport(null); }
      else { setReport(body); setComparison(null); }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setReport(null);
        setComparison(null);
        setError(failure instanceof Error && failure.name === "Error" ? failure.message : "Nie udało się pobrać danych o podróży. Sprawdź połączenie i spróbuj ponownie.");
      }
    } finally { if (current.current === controller) { current.current = null; setBusy(false); } }
  }

  function submit(event: FormEvent) { event.preventDefault(); void check(); }

  return (
    <section id="panel-travel" className="trip-panel" role="tabpanel" aria-labelledby="tab-travel" hidden={!active}>
      <div className="trip-intro">
        <h2>Plan podróży</h2>
        <p>{compare ? "Podaj dwa miasta i datę, aby porównać pogodę, kursy walut i lokalne święta." : "Wpisz miasto i wybierz datę, aby sprawdzić pogodę, kurs waluty i lokalne święta."}</p>
      </div>
      <div className="trip-mode" role="group" aria-label="Sposób planowania"><button type="button" aria-pressed={!compare} disabled={busy} onClick={() => { setCompare(false); setComparison(null); setReport(null); lastQuery.current = null; }}>Jedno miasto</button><button type="button" aria-pressed={compare} disabled={busy} onClick={() => { setCompare(true); setComparison(null); setReport(null); lastQuery.current = null; }}>Porównaj</button></div>
      <form className={`trip-form ${compare ? "compare-form" : ""}`} onSubmit={submit} aria-busy={busy}>
        <div><label htmlFor="destination">{compare ? "Pierwsze miasto" : "Dokąd jedziesz?"}</label><input id="destination" value={city} onChange={event => setCity(event.target.value)} placeholder="np. Rzym, Włochy" required minLength={2} maxLength={160} disabled={busy} /></div>
        {compare && <div><label htmlFor="second-destination">Drugie miasto</label><input id="second-destination" value={secondCity} onChange={event => setSecondCity(event.target.value)} placeholder="np. Berlin, Niemcy" required minLength={2} maxLength={160} disabled={busy} /></div>}
        <div><label htmlFor="travel-date">Kiedy?</label><input id="travel-date" type="date" min="1900-01-01" max="2099-12-31" value={date} onChange={event => setDate(event.target.value)} required disabled={busy} /></div>
        <button disabled={busy || !city.trim() || !date || (compare && !secondCity.trim())} type="submit">{busy ? "Sprawdzam…" : compare ? "Porównaj miasta" : "Sprawdź"}</button>
      </form>
      <p className="hint trip-hint">Prognoza pogody obejmuje najbliższe 16 dni. Kurs i czas dotyczą chwili sprawdzenia.</p>
      <div aria-live="polite">
        {busy && <p className="typing" role="status"><span aria-hidden="true" />Sprawdzam źródła i przygotowuję podsumowanie…</p>}
        {report && <div className="trip-results-heading"><div><p className="eyebrow">Twój kierunek</p><h2>{report.location.name}<span> · {report.location.country}</span></h2><p>{report.dzien}</p></div><button type="button" className="refresh-button" disabled={busy} onClick={() => { void check(true); }}>Odśwież</button></div>}
        {compare && comparison && <>
          <div className="trip-results-heading"><div><h2>Porównanie miast</h2><p>{comparison.dzien}</p></div><button type="button" className="refresh-button" disabled={busy} onClick={() => { void check(true); }}>Odśwież</button></div>
          {!busy && <div className="trip-comparison">
            {comparison.reports.map((cityReport, index) => <div className="comparison-city" key={index}>
              <h2>{cityReport.location.name}</h2>
              <p className="eyebrow">{cityReport.location.country} · {comparison.dzien}</p>
              <TravelCards report={cityReport} />
            </div>)}
          </div>}
          {!busy && <aside className="trip-summary">
            <p className="eyebrow">Rekomendacja doradcy</p>
            <h2>{comparison.recommendation?.city ?? "Nie udało się wskazać jednego miasta"}</h2>
            {comparison.recommendation && <><p>{comparison.recommendation.explanation}</p><ul className="comparison-evidence">{comparison.recommendation.evidence.map((item, index) => <li key={index}><strong>{item.city} · {item.card}:</strong> {item.value}</li>)}</ul></>}
            {comparison.notice && <p>{comparison.notice}</p>}
          </aside>}
        </>}
        {report && !busy && <TravelCards report={report} />}
        {report && !busy && <aside className="trip-summary">
          {report.summaryByAI && <p className="eyebrow">Wskazówki doradcy</p>}
          <h2>{report.summaryByAI ? "Co spakować i o czym pamiętać" : "Dostępne informacje"}</h2>
          <p>{report.summary}</p>
        </aside>}
        {error && !busy && <aside className="trip-summary"><h2>Podsumowanie niedostępne</h2><p className="error" role="alert">{error}</p></aside>}
      </div>
      <p className="trip-credit">Kody walut pochodzą z <a href="https://github.com/unicode-org/cldr-json" target="_blank" rel="noopener noreferrer">Unicode CLDR</a>. Święta regionalne mogą nie dotyczyć wybranego miasta.</p>
    </section>
  );
}

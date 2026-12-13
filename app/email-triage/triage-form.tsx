"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { loginAfterSessionExpired } from "../../lib/private-screen";
import { MAX_BATCH_LENGTH, triageResponseSchema, type TriageCard } from "./schema";
import styles from "./triage.module.css";
import { summarizeTriage } from "./results";

function Draft({ text }: { text: string }) {
  return <p className={styles.draft}>{text.split(/(\[DO UZUPEŁNIENIA: [^\]\n]+\])/g).map((part, index) =>
    part.startsWith("[DO UZUPEŁNIENIA:") ? <mark className={styles.missing} key={index}>{part}</mark> : part,
  )}</p>;
}

function ResultCard({ card }: { card: TriageCard }) {
  const [copyStatus, setCopyStatus] = useState("");
  async function copyDraft() {
    if (!card.ok) return;
    try {
      await navigator.clipboard.writeText(card.result.szkic);
      setCopyStatus("Skopiowano szkic.");
    } catch {
      setCopyStatus("Nie udało się skopiować. Zaznacz szkic i skopiuj go ręcznie.");
    }
  }
  return <li className={styles.card}>
    <article aria-labelledby={`email-${card.index}`}>
      <p className={styles.mailNumber}>Mail {card.index + 1}</p>
      {card.ok ? <>
        <h3 id={`email-${card.index}`}>{card.result.temat}</h3>
        <p className={styles.sender}><strong>Nadawca:</strong> {card.result.nadawca}</p>
        <dl className={styles.fields}>
          <div><dt>Kategoria</dt><dd>{card.result.kategoria}</dd></div>
          <div><dt>Priorytet</dt><dd><span className={styles.priority} data-priority={card.result.priorytet}>{card.result.priorytet}</span></dd></div>
        </dl>
        <p className={styles.reason}><strong>Uzasadnienie:</strong> {card.result.uzasadnienie}</p>
        <h4>Szkic odpowiedzi</h4>
        <Draft text={card.result.szkic} />
        {card.sources.length > 0 && <ul className={styles.sources} aria-label="Źródła szkicu">{card.sources.map(source => <li key={source.sourceId}>📎 Źródło: {source.title}</li>)}</ul>}
        {card.knowledgeWarning && <p className={styles.knowledgeWarning}>{card.knowledgeWarning}</p>}
        <div className={styles.copyRow}><button className="secondary" type="button" onClick={() => { void copyDraft(); }}>Kopiuj szkic</button><span role="status">{copyStatus}</span></div>
      </> : <>
        <h3 id={`email-${card.index}`}>Nie udało się przygotować wyniku</h3>
        <p className={styles.cardError}>{/model nie zwrócił|konfigurac|supabase/i.test(card.error)
          ? "Nie udało się przeanalizować tego maila. Spróbuj ponownie tylko z tą wiadomością."
          : card.error}</p>
      </>}
    </article>
  </li>;
}

export default function TriageForm() {
  const [text, setText] = useState("");
  const [results, setResults] = useState<TriageCard[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function sortEmails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current || !text.trim()) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError(""); setResults([]);
    try {
      const response = await fetch("/api/email-triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(65000)]),
      });
      if (response.status === 401) { loginAfterSessionExpired(); return; }
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        const message = [400, 429].includes(response.status) && typeof body?.error === "string"
          ? body.error
          : "Nie udało się posortować maili. Spróbuj ponownie za chwilę.";
        setError(message);
        return;
      }
      const parsed = triageResponseSchema.safeParse(body);
      if (!parsed.success) { setError("Wyniki sortowania są niepełne. Spróbuj ponownie."); return; }
      if (!controller.signal.aborted) setResults(parsed.data.results);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error && failure.name === "TimeoutError"
        ? "Sortowanie trwało zbyt długo. Spróbuj ponownie z mniejszą liczbą maili."
        : "Nie udało się pobrać wyników. Sprawdź połączenie i spróbuj ponownie.");
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  }

  const failures = results.filter(result => !result.ok).length;
  const summary = summarizeTriage(results);
  return <>
    <form className={styles.form} onSubmit={event => { void sortEmails(event); }}>
      <label htmlFor="triage-emails">Maile do posortowania</label>
      <p id="triage-help" className={styles.help}>Możesz wkleić do 10 maili po 20 000 znaków. Między wiadomościami wpisz w osobnym wierszu trzy myślniki <code>---</code>.</p>
      <textarea id="triage-emails" rows={9} value={text} onChange={event => setText(event.target.value)} disabled={busy} maxLength={MAX_BATCH_LENGTH} aria-describedby="triage-help" placeholder={"Od: Anna\nTemat: Wymiary sofy\nJak szeroka jest sofa po rozłożeniu?\n---\nOd: Piotr\nTemat: Tkanina na fotel\nCzy mogę zamówić próbki tkanin?"} />
      <div className={styles.actions}>
        <button type="submit" aria-busy={busy} disabled={busy || !text.trim()}>Posortuj</button>
        <p role="status">{busy ? "Agent sortuje…" : results.length ? `Gotowe. Poprawne wyniki: ${results.length - failures} z ${results.length}.${failures ? ` Błędy: ${failures}.` : ""}` : ""}</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <p className={styles.help}>Sprawdź szkice przed użyciem. Żaden mail nie zostanie wysłany.</p>
    </form>
    {results.length > 0 && <section className={styles.results} aria-labelledby="triage-results">
      <h2 id="triage-results">Wyniki sortowania</h2><p className={styles.help}>Od najwyższego priorytetu. Przy tym samym priorytecie zachowujemy kolejność maili.</p>
      <dl className={styles.summary} aria-label="Podsumowanie priorytetów">
        <div><dt>Wysoki</dt><dd>{summary.wysoki}</dd></div>
        <div><dt>Średni</dt><dd>{summary.średni}</dd></div>
        <div><dt>Niski</dt><dd>{summary.niski}</dd></div>
      </dl>
      {summary.błędy > 0 && <p className={styles.help}>Maile z błędem: {summary.błędy}. Są na końcu i nie mają przypisanego priorytetu.</p>}
      <ol className={styles.list}>{results.map(card => <ResultCard key={card.index} card={card} />)}</ol>
    </section>}
  </>;
}

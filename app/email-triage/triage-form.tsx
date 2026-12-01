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
        <div className={styles.copyRow}><button type="button" onClick={() => { void copyDraft(); }}>Kopiuj szkic</button><span role="status">{copyStatus}</span></div>
      </> : <>
        <h3 id={`email-${card.index}`}>Nie udało się przygotować wyniku</h3>
        <p className={styles.cardError}>{card.error}</p>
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
      if (!response.ok) throw new Error(typeof body?.error === "string" ? body.error : "Nie udało się posortować maili. Spróbuj ponownie.");
      const parsed = triageResponseSchema.safeParse(body);
      if (!parsed.success) throw new Error("Serwer zwrócił niekompletne wyniki. Spróbuj ponownie.");
      if (!controller.signal.aborted) setResults(parsed.data.results);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error && failure.name !== "TimeoutError" ? failure.message : "Przekroczono czas oczekiwania. Spróbuj ponownie z mniejszą liczbą maili.");
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  }

  const failures = results.filter(result => !result.ok).length;
  const summary = summarizeTriage(results);
  return <>
    <form className={styles.form} onSubmit={event => { void sortEmails(event); }} aria-busy={busy}>
      <label htmlFor="triage-emails">Maile do posortowania</label>
      <p id="triage-help" className={styles.help}>Wklej maksymalnie 10 maili. Rozdziel je linią zawierającą tylko <code>---</code>. Jeden mail może mieć do 20 000 znaków.</p>
      <textarea id="triage-emails" rows={12} value={text} onChange={event => setText(event.target.value)} disabled={busy} maxLength={MAX_BATCH_LENGTH} aria-describedby="triage-help" placeholder={"Od: Anna\nTemat: Pytanie o ofertę\nDzień dobry, proszę o informacje o sofie.\n---\nOd: Piotr\nTemat: Problem z logowaniem\nDzień dobry, nie mogę się zalogować."} />
      <div className={styles.actions}><button type="submit" disabled={busy || !text.trim()}>Posortuj</button><p role="status" aria-live="polite">{busy ? "Agent sortuje…" : results.length ? `Gotowe. Poprawne wyniki: ${results.length - failures} z ${results.length}.${failures ? ` Błędy: ${failures}.` : ""}` : ""}</p></div>
      {error && <p className="error" role="alert">{error}</p>}
      <p className={styles.notice}>Szkice są do przeczytania i sprawdzenia przez człowieka. Żaden mail nie zostanie wysłany.</p>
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

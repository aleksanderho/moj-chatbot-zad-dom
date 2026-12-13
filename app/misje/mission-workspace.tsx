"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { loginAfterSessionExpired } from "../../lib/private-screen";
import { missionFieldError, missionResultSchema, type MissionOption, type MissionResult } from "./schema";
import styles from "./missions.module.css";

export default function MissionWorkspace({ missions }: { missions: MissionOption[] }) {
  const [selectedId, setSelectedId] = useState(missions[0]?.id ?? "");
  const [input, setInput] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<MissionResult | null>(null);
  const request = useRef<AbortController | null>(null);
  const selected = missions.find(mission => mission.id === selectedId);
  useEffect(() => () => request.current?.abort(), []);
  const valid = selected?.fields.every(field => !missionFieldError(field, input[field.id] ?? ""));

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !valid || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetch("/api/misje", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ missionId: selected.id, input }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(65000)]),
      });
      if (response.status === 401) { loginAfterSessionExpired(); return; }
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        const message = [400, 408, 429].includes(response.status) && typeof body?.error === "string"
          ? body.error
          : "Nie udało się wykonać misji. Usługa jest chwilowo niedostępna. Spróbuj ponownie później.";
        setError(message);
        return;
      }
      const parsed = missionResultSchema.safeParse(body?.result);
      if (!parsed.success) { setError("Wynik misji jest niepełny. Spróbuj ponownie."); return; }
      if (!controller.signal.aborted) setResult(parsed.data);
    } catch {
      if (!controller.signal.aborted) setError("Nie udało się odebrać wyniku misji. Sprawdź połączenie lub spróbuj ponownie z węższym tematem.");
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  }

  if (!missions.length) {
    return <p className="history-empty">Nie ma teraz dostępnych misji. Wróć do czatu lub spróbuj ponownie za chwilę.</p>;
  }

  return <>
    <fieldset className={styles.choices} disabled={busy}>
      <legend>Wybierz misję</legend>
      {missions.map(mission => <div className={styles.choiceCard} key={mission.id}><label className={styles.choice}>
        <input type="radio" name="mission" value={mission.id} checked={selectedId === mission.id} onChange={() => { setSelectedId(mission.id); setInput({}); setError(""); setResult(null); }} />
        <span><strong>{mission.name}</strong><span>{mission.description}</span></span>
      </label>{mission.details && <details className={styles.details}>
        <summary>Cel, narzędzia i zasady wyniku</summary>
        <dl>
          <dt>Cel</dt><dd>{mission.details.goal}</dd>
          <dt>Dostępne narzędzia</dt><dd>{mission.details.tools}</dd>
          <dt>Format wyniku</dt><dd>{mission.details.output}</dd>
          <dt>Co sprawdzić przed użyciem wyniku</dt><dd>{mission.details.review}</dd>
        </dl>
      </details>}</div>)}
    </fieldset>
    {selected && <form className={styles.form} onSubmit={event => { void run(event); }}>
      {selected.fields.map(field => {
        const value = input[field.id] ?? "";
        const message = value || field.missingInputHint ? missionFieldError(field, value) : "";
        const invalid = Boolean(value && message);
        const props = {
          id: `mission-${field.id}`,
          value,
          onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            setInput(current => ({ ...current, [field.id]: event.target.value }));
          },
          maxLength: field.maxLength,
          required: true,
          disabled: busy,
          placeholder: field.placeholder,
          "aria-invalid": invalid,
          "aria-describedby": `help-${field.id} error-${field.id}`,
        };
        return <div className={styles.field} key={`${selected.id}-${field.id}`}>
          <label htmlFor={props.id}>{field.label}</label>
          {field.type === "textarea"
            ? <textarea {...props} minLength={field.minLength} rows={field.rows ?? 4} />
            : <input {...props} type={field.type} />}
          <span id={`help-${field.id}`} className={styles.hint}>
            {field.commaList ? `Od ${field.commaList.minItems} do ${field.commaList.maxItems} kryteriów, oddzielonych przecinkami. ` : ""}
            {field.minLength ? `Co najmniej ${field.minLength} znaków. ` : ""}
            {value.length} / {field.maxLength} znaków
          </span>
          <span id={`error-${field.id}`} className={invalid ? styles.invalid : styles.hint}>{message}</span>
        </div>;
      })}
      <div className={styles.actions}>
        <button type="submit" aria-busy={busy} disabled={busy || !valid}>Uruchom misję</button>
        <p role="status">{busy ? "Agent pracuje…" : result?.kind === "clarification" ? "Uzupełnij brakujące informacje." : result ? "Misja zakończona." : ""}</p>
      </div>
      <p className={styles.hint}>Misja może potrwać do minuty. Skopiuj wynik przed zamknięciem strony lub zmianą misji.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </form>}
    {result && <article className={styles.report} aria-label={`Wynik misji: ${result.name}`}>
      <h2>{result.name}</h2>
      {result.kind === "report" ? result.sections.map((section, index) => <section key={index} aria-labelledby={`result-${index}`}>
        <h3 id={`result-${index}`}>{section.title}</h3>
        {section.kind === "paragraph" ? <p>{section.items.join(" ")}</p> : <ul>{section.items.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul>}
      </section>) : result.kind === "clarification" ? <section aria-labelledby="clarification-title">
        <h3 id="clarification-title">Uzupełnij raport</h3>
        <p>{result.message}</p>
        <ul>{result.missing.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </section> : <>
        <p className={styles.tableHint}>Przesuń tabelę w bok, by zobaczyć kolejne firmy.</p>
        <div className={styles.tableScroll} role="region" aria-label="Tabela porównania firm" tabIndex={0}>
          <table className={styles.comparisonTable}>
            <caption>Porównanie według wybranych kryteriów</caption>
            <thead><tr><th scope="col">Kryterium</th>{result.companies.map((company, index) => <th scope="col" key={index}>{company}</th>)}</tr></thead>
            <tbody>{result.rows.map((row, index) => <tr key={index}><th scope="row">{row.criterion}</th>{row.values.map((value, column) => <td key={column} className={value === "brak danych" ? styles.missing : undefined}>{value}</td>)}</tr>)}</tbody>
          </table>
        </div>
        <section aria-labelledby="comparison-recommendation"><h3 id="comparison-recommendation">Rekomendacja</h3>
          <p><strong>{result.recommendation.company ?? "Uzupełnij dane przed wyborem"}</strong></p><p>{result.recommendation.reason}</p>
        </section>
      </>}
      {(result.kind === "comparison" || (result.kind === "report" && result.sourceMode === "web")) && <section aria-labelledby="mission-sources"><h3 id="mission-sources">Źródła</h3>
        {result.sources.length ? <ul className={styles.sources}>{result.sources.map(source => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a><span>{new URL(source.url).hostname}</span></li>)}</ul> : <p>Wyszukiwanie nie zwróciło żadnych źródeł. Doprecyzuj temat i spróbuj ponownie.</p>}
      </section>}
    </article>}
  </>;
}

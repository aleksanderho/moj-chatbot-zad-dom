"use client";

import { useState, useTransition } from "react";
import type { AdminAccount } from "../../../lib/admin-users";
import { changeAccount } from "./actions";
import common from "../panel.module.css";
import styles from "./users.module.css";

const pageSize = 25;
const time = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "short" });
const number = (value: number) => value.toLocaleString("pl-PL");
const date = (value: string) => <time dateTime={value}>{time.format(new Date(value))}</time>;
type SortKey = "tokens_week" | "tokens_today";

function TokenCell({ tokens, unknown }: { tokens: number; unknown: number }) {
  return <td>{number(tokens)}{unknown > 0 && <small>Niepełne dane ({number(unknown)})</small>}</td>;
}

export default function UsersTable({ accounts }: { accounts: AdminAccount[] }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: "tokens_week", descending: true });
  const [page, setPage] = useState(0);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string }>();
  const [pending, startTransition] = useTransition();
  const search = query.trim().toLowerCase();
  const matches = accounts.filter(account => !search || account.email?.toLowerCase().includes(search))
    .sort((a, b) => (a[sort.key] - b[sort.key]) * (sort.descending ? -1 : 1)
      || (a.email ?? a.id).localeCompare(b.email ?? b.id, "pl"));
  const pages = Math.ceil(matches.length / pageSize);
  const current = Math.min(page, Math.max(0, pages - 1));
  const rows = matches.slice(current * pageSize, (current + 1) * pageSize);

  function sortHeading(key: SortKey, title: string) {
    const active = sort.key === key;
    return <th scope="col" aria-sort={active ? sort.descending ? "descending" : "ascending" : undefined}>
      <button type="button" className={styles.sort} onClick={() => {
        setSort({ key, descending: active ? !sort.descending : true });
        setPage(0);
      }}>
        {title} <span aria-hidden="true">{active ? sort.descending ? "↓" : "↑" : "↕"}</span>
      </button>
    </th>;
  }

  function confirmChange(account: AdminAccount) {
    const label = account.email || account.id;
    const question = account.banned ? `Odblokować konto ${label}?` : `Zablokować konto ${label}? Ta osoba utraci dostęp do aplikacji.`;
    if (pending || account.protectedAccount || !window.confirm(question)) return;
    setFeedback(undefined);
    startTransition(async () => {
      try {
        const result = await changeAccount({ id: account.id, action: account.banned ? "unban" : "ban" });
        const message = result.message.replace(" w Supabase Auth", "").replace("Supabase Auth", "System");
        setFeedback({ ok: result.ok, message: `${label} · ${message}` });
      } catch {
        setFeedback({ ok: false, message: "Nie udało się potwierdzić zmiany. Odśwież stronę i sprawdź stan konta." });
      }
    });
  }

  return <>
    <p className={common.intro}>Wpisz fragment adresu e-mail, aby znaleźć konto. Wybierz nagłówek kolumny z tokenami, aby zmienić kolejność kont.</p>
    <div className={styles.toolbar}>
      <label>Szukaj po adresie e-mail
        <input type="search" autoComplete="off" placeholder="Wpisz adres lub jego część" value={query} onChange={event => {
          setQuery(event.target.value);
          setPage(0);
        }} />
      </label>
      <span aria-live="polite">Liczba kont · {number(matches.length)}{search && ` z ${number(accounts.length)}`}</span>
    </div>
    {pending && <p role="status">Trwa zmiana stanu konta…</p>}
    {feedback && <p role={feedback.ok ? "status" : "alert"} className={feedback.ok ? styles.success : "error"}>{feedback.message}</p>}
    {!rows.length ? <p className={common.empty} role="status">{search
      ? "Nie znaleziono kont z takim adresem. Sprawdź pisownię lub wyczyść pole wyszukiwania."
      : "Nie ma jeszcze kont. Wróć po pierwszej rejestracji."}</p> : <>
      <p className={common.hint}>Przesuń tabelę w bok, aby zobaczyć stan konta i działania.</p>
      <div className={`${common.scroll} ${common.frozen} ${styles.accounts}`} role="region" aria-label="Konta użytkowników" tabIndex={0}>
        <table>
          <thead><tr>
            <th scope="col">E-mail</th>
            <th scope="col">Założenie konta</th>
            <th scope="col">Ostatnie logowanie</th>
            <th scope="col">Rozmowy</th>
            {sortHeading("tokens_week", "Tokeny 7 dni")}
            {sortHeading("tokens_today", "Tokeny dziś")}
            <th scope="col">Zablokowane<br />próby</th>
            <th scope="col">Stan konta</th>
            <th scope="col">Działanie</th>
          </tr></thead>
          <tbody>
            {rows.map(account => <tr key={account.id}>
              <th scope="row">{account.email || account.id}{account.protectedAccount && <small>Administrator</small>}</th>
              <td>{date(account.createdAt)}</td>
              <td>{account.lastSignIn ? date(account.lastSignIn) : "Nigdy"}</td>
              <td>{number(account.conversations)}</td>
              <TokenCell tokens={account.tokens_week} unknown={account.unknown_week} />
              <TokenCell tokens={account.tokens_today} unknown={account.unknown_today} />
              <td>{number(account.blocked_attempts)}</td>
              <td><span className={account.banned ? styles.blocked : styles.active}>{account.banned ? "Zablokowane" : "Aktywne"}</span></td>
              <td><button className={styles.action} type="button" disabled={pending || account.protectedAccount}
                title={account.protectedAccount ? "Konto administratora jest chronione" : undefined}
                onClick={() => confirmChange(account)}>
                {account.banned ? "Odblokuj" : "Zablokuj"}
              </button></td>
            </tr>)}
          </tbody>
        </table>
      </div>
      {pages > 1 && <div className={styles.pagination}>
        <button type="button" disabled={!current} onClick={() => setPage(current - 1)}>Poprzednia</button>
        <span>{current + 1} z {pages}</span>
        <button type="button" disabled={current + 1 === pages} onClick={() => setPage(current + 1)}>Następna</button>
      </div>}
      <div className={styles.note}>
        <p>Rozmowy i zablokowane próby obejmują całą historię. Ostatnie 7 dni uwzględnia dzisiejsze zużycie. Wszystkie godziny podano w czasie polskim.</p>
        <p>Zablokowane próby obejmują odmowy dostępu, przekroczenia limitów i zadziałanie filtrów. Powtarzające się odmowy z powodu tego samego limitu w ciągu 10 minut liczą się raz.</p>
      </div>
    </>}
  </>;
}

import "server-only";
import type { ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import Link from "next/link";
import { LinkStatus } from "../navigation-status";
import { accountDisplay } from "../../lib/account-display";
import SessionBoundary from "../session-boundary";
import AccountMenu from "../account-menu";
import ThemeToggle from "../theme-toggle";
import { AdvisorBrand } from "../isofa-logo";
import styles from "./panel.module.css";

const sections = { dashboard: "Przegląd", users: "Użytkownicy", security: "Bezpieczeństwo" };

// Each page authenticates and authorizes before fetching. This shell only renders its result.
export default function Panel({ user, section, status, children }: {
  user: User;
  section: keyof typeof sections;
  status: "ok" | "denied" | "error";
  children?: ReactNode;
}) {
  return <SessionBoundary userId={user.id}>
    <div className={styles.page}>
      <a className={styles.skip} href="#panel-content">Przejdź do treści</a>
      <div className={styles.wrap}>
        <header className={styles.header}>
          <AdvisorBrand />
          <Link className={styles.back} href="/" prefetch={false}>Wróć do czatu<LinkStatus /></Link>
          <ThemeToggle />
          <AccountMenu account={accountDisplay(user)} />
        </header>
        {status !== "denied" && <nav className={styles.nav} aria-label="Panel administratora">
          {Object.entries(sections).map(([key, title]) =>
            <Link key={key} href={`/admin/${key}`} prefetch={false} aria-current={section === key ? "page" : undefined}>{title}<LinkStatus /></Link>)}
        </nav>}
        <main className={styles.content} id="panel-content">
          {status === "denied" ? <>
            <h1>Brak dostępu</h1>
            <p className={styles.intro}>Ten panel jest dostępny wyłącznie dla administratorów. Wróć do czatu lub zaloguj się na konto administratora.</p>
          </> : <>
            <h1>{sections[section]}</h1>
            {status === "error"
              ? <p className="error" role="alert">Nie udało się wczytać danych panelu. Odśwież stronę lub spróbuj ponownie za chwilę.</p>
              : children}
          </>}
        </main>
      </div>
    </div>
  </SessionBoundary>;
}

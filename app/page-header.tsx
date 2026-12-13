import type { AccountDisplay } from "../lib/account-display";
import AccountMenu from "./account-menu";
import IsofaLogo from "./isofa-logo";
import ThemeToggle from "./theme-toggle";

export default function PageHeader({ title, description, account }: {
  title: string;
  description: string;
  account: AccountDisplay;
}) {
  return <>
    <header className="app-header">
      <IsofaLogo />
      <a className="history-back" href="/">Wróć do czatu</a>
      <ThemeToggle />
      <AccountMenu account={account} />
    </header>
    <div className="page-intro">
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  </>;
}

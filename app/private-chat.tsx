"use client";

import dynamic from "next/dynamic";
import Loading from "./page-loading";
import type { AccountDisplay } from "../lib/account-display";

// Keep the chat SDK and session listeners out of the signed-out page's bundles.
const SessionBoundary = dynamic(() => import("./session-boundary"), { loading: Loading });
const ChatWorkspace = dynamic(() => import("./chat-workspace"), { loading: Loading });

export default function PrivateChat({ userId, account }: { userId: string; account: AccountDisplay }) {
  return <SessionBoundary userId={userId}><ChatWorkspace account={account} /></SessionBoundary>;
}

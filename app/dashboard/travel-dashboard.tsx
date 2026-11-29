"use client";

import ChatWorkspace from "../chat-workspace";

import type { AccountDisplay } from "../../lib/account-display";
export default function TravelDashboard({ account }: { account: AccountDisplay }) { return <ChatWorkspace account={account} initialMode="travel" />; }

"use client";

import { createBrowserClient } from "@supabase/ssr";
import { authConfig } from "./config";

export function createClient() {
  const config = authConfig();
  if (!config) throw new Error("Logowanie jest chwilowo niedostępne. Spróbuj później.");
  return createBrowserClient(config.url, config.key);
}

import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | undefined;

// Tylko serwer: baza wiedzy oraz wspólna tabela briefings.
// Najpierw sprawdź sesję człowieka albo sekret automatu z Authorization.
// Rozmowy, wiadomości i profile nadal korzystają z klienta zalogowanej osoby.
export function getSupabase(): SupabaseClient {
  if (client) return client;

  const url = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!url) throw new Error("Brak zmiennej SUPABASE_URL.");
  if (!secretKey) throw new Error("Brak zmiennej SUPABASE_SECRET_KEY.");

  client = createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  return client;
}

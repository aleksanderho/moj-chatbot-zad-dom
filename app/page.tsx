import ChatWorkspace from "./chat-workspace";
import { requirePageSession } from "../lib/supabase/server";
import SessionBoundary from "./session-boundary";
import { notFound } from "next/navigation";
import { z } from "zod";
import { accountDisplay } from "../lib/account-display";
export const dynamic = "force-dynamic";
export default async function Home({ searchParams }: { searchParams: Promise<{ conversation?: string | string[] }> }) {
  const { user, supabase } = await requirePageSession();
  const { conversation } = await searchParams;
  if (conversation !== undefined) {
    if (!z.string().uuid().safeParse(conversation).success) notFound();
    const { data, error } = await supabase.from("conversations").select("id").eq("id", conversation).maybeSingle();
    if (error) throw new Error("Nie udało się wczytać rozmowy.");
    if (!data) notFound();
  }
  return <SessionBoundary userId={user.id}><ChatWorkspace account={accountDisplay(user)} /></SessionBoundary>;
}

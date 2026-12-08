import ChatWorkspace from "./chat-workspace";
import { getPageSession } from "../lib/supabase/server";
import WelcomePage from "./landing/welcome-page";
import SessionBoundary from "./session-boundary";
import { notFound } from "next/navigation";
import { z } from "zod";
import { accountDisplay } from "../lib/account-display";
export const dynamic = "force-dynamic";
export default async function Home({ searchParams }: { searchParams: Promise<{ conversation?: string | string[] }> }) {
  const session = await getPageSession();
  // The public page never loads conversations, profiles, knowledge or models.
  if (!session) return <WelcomePage />;
  const { user, supabase } = session;
  const { conversation } = await searchParams;
  if (conversation !== undefined) {
    if (!z.string().uuid().safeParse(conversation).success) notFound();
    const { data, error } = await supabase.from("conversations").select("id").eq("id", conversation).maybeSingle();
    if (error) throw new Error("Nie udało się wczytać rozmowy.");
    if (!data) notFound();
  }
  return <SessionBoundary userId={user.id}><ChatWorkspace account={accountDisplay(user)} /></SessionBoundary>;
}

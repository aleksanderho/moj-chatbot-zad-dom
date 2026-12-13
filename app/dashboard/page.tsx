import TravelDashboard from "./travel-dashboard";
import { requirePageUser } from "../../lib/supabase/server";
import SessionBoundary from "../session-boundary";
import { accountDisplay } from "../../lib/account-display";

export const metadata = { title: "Misja podróży · i-sofa" };
export const dynamic = "force-dynamic";
export default async function DashboardPage() {
  const user = await requirePageUser();
  return <SessionBoundary userId={user.id}><TravelDashboard account={accountDisplay(user)} /></SessionBoundary>;
}

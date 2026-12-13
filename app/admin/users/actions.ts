"use server";

import { refresh } from "next/cache";
import { requirePageUser } from "../../../lib/supabase/server";
import { changeAccountStatus } from "../../../lib/admin-users";

export async function changeAccount(input: unknown) {
  const actor = await requirePageUser();
  const result = await changeAccountStatus(actor, input);
  // Reload Auth state even after a timeout, without guessing the outcome on the client.
  refresh();
  return result;
}

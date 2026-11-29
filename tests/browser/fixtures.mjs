import { test as base, expect } from "@playwright/test";
import { cookieName, issueSession, testUser } from "../auth-fixtures.mjs";
import { randomUUID } from "node:crypto";

const users = new WeakMap();
export async function signInContext(context, user = users.get(context) ?? { ...testUser, id: randomUUID() }) {
  users.set(context, user);
  await context.addCookies([{ name: cookieName, value: issueSession(undefined, user), url: "http://127.0.0.1:3217", sameSite: "Lax" }]);
}
export const test = base.extend({
  context: async ({ context }, use) => { await signInContext(context); await use(context); },
});
export { expect };

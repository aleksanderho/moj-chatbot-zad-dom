import { test, expect, signInContext } from "./fixtures.mjs";
import { otherUser } from "../auth-fixtures.mjs";
import { randomUUID } from "node:crypto";

test("dwa konta mają osobną historię i profil także przy tym samym dawnym chat_owner", async ({ page, context, browser }) => {
  const second = await browser.newContext({ baseURL: "http://127.0.0.1:3217" });
  const secondUser = { ...otherUser, id: randomUUID() };
  await signInContext(second, secondUser);
  for (const ctx of [context, second]) await ctx.addCookies([{ name: "chat_owner", value: "a".repeat(64), url: "http://127.0.0.1:3217" }]);
  try {
    await page.goto("/?new=1");
    await expect(page.getByRole("button", { name: "Nowa rozmowa", exact: true })).toBeEnabled();
    await page.getByLabel("Wiadomość klienta", { exact: true }).fill("Mam na imię Ola.");
    await page.getByRole("button", { name: "Wyślij", exact: true }).click();
    await expect(page.locator(".message.assistant")).toContainText("Zapamiętałem: imię — Ola.");
    await expect(page.getByRole("button", { name: "Nowa rozmowa", exact: true })).toBeEnabled();
    const id = new URL(page.url()).searchParams.get("conversation");
    expect(id).toBeTruthy();
    await page.getByLabel("Wiadomość klienta", { exact: true }).fill("Lubię pierogi.");
    await page.getByRole("button", { name: "Wyślij", exact: true }).click();
    await expect(page.locator(".message.assistant").last()).toContainText("Zapamiętałem: ulubione jedzenie — pierogi.");
    await expect(page.getByRole("button", { name: "Nowa rozmowa", exact: true })).toBeEnabled();
    await page.goto("/?new=1");
    await expect(page.getByRole("heading", { name: "Cześć, Ola!", exact: true })).toBeVisible();
    await page.goto("/profile");
    await expect(page.getByLabel("Imię", { exact: true })).toHaveValue("Ola");
    expect((await second.request.get(`/api/conversations?id=${id}`)).status()).toBe(404);
    expect((await second.request.delete(`/api/conversations?id=${id}`)).status()).toBe(404);
    expect((await (await second.request.get("/api/conversations?list=1")).json()).conversations).toEqual([]);
    expect((await (await second.request.get("/api/profile")).json()).profile).toEqual({ name: null, preferences: {} });
    const otherPage = await second.newPage();
    for (const suffix of ["", "&new=1"]) {
      await otherPage.goto(`/?conversation=${id}${suffix}`);
      await expect(otherPage.getByRole("heading", { name: "Nie znaleziono", exact: true })).toBeVisible();
      await expect(otherPage.locator(".message")).toHaveCount(0);
      await expect(otherPage.locator("body")).not.toContainText("pierogi");
    }
    await otherPage.goto("/profile");
    await otherPage.getByLabel("Imię", { exact: true }).fill("Jan");
    await otherPage.getByRole("button", { name: "Zapisz: Imię", exact: true }).click();
    await expect(otherPage.getByRole("status")).toHaveText("Zapisano zmianę.");
    await page.reload();
    await expect(page.getByLabel("Imię", { exact: true })).toHaveValue("Ola");
    await otherPage.goto("/history");
    await expect(otherPage.locator(".history-item")).toHaveCount(0);
    await page.goto("/history");
    await expect(page.locator(".history-title")).toHaveText(["Mam na imię Ola."]);
    // Switching accounts in the same browser must not reuse the old chat_owner.
    await signInContext(context, secondUser);
    await page.goto("/history");
    await expect(page.locator(".history-item")).toHaveCount(0);
    await page.goto("/profile");
    await expect(page.getByLabel("Imię", { exact: true })).toHaveValue("Jan");
    await expect(page.getByLabel("Ulubione jedzenie", { exact: true })).toHaveCount(0);
    await page.goto("/?new=1");
    await expect(page.getByRole("heading", { name: "Cześć, Jan!", exact: true })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Ola");
    await page.getByLabel("Wiadomość klienta", { exact: true }).fill("Sprawdź profil konta B.");
    await page.getByRole("button", { name: "Wyślij", exact: true }).click();
    await expect(page.locator(".message.assistant")).toContainText("Profil konta B: Jan; bez preferencji konta A.");
    await expect(page.getByRole("button", { name: "Nowa rozmowa", exact: true })).toBeEnabled();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Nie znaleziono", exact: true })).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("pierogi");
  } finally { await second.close(); }
});

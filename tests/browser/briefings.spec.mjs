import { test, expect, signInContext } from "./fixtures.mjs";
import { otherUser } from "../auth-fixtures.mjs";

test("briefingi: cron bez ciasteczek, logowanie strony, wspólne wyniki, odświeżanie i telefon", async ({ page, context }) => {
  await context.clearCookies();
  const denied = await context.request.get("/api/cron/morning", { headers: { "x-vercel-cron-schedule": "0 5 * * *" }, maxRedirects: 0 });
  expect(denied.status()).toBe(401);
  expect(denied.headers().location).toBeUndefined();
  expect(denied.headers()["cache-control"]).toContain("no-store");
  const login = await context.request.get("/briefings", { maxRedirects: 0 });
  expect(login.status()).toBe(307);
  expect(new URL(login.headers().location, login.url()).pathname).toBe("/login");
  await signInContext(context);
  await page.goto("/briefings");
  await expect(page.getByText("Nie ma jeszcze zapisanych briefingów.", { exact: false })).toBeVisible();

  await context.clearCookies();
  for (let i = 0; i < 2; i++) {
    const response = await context.request.get("/api/cron/morning", { headers: { authorization: "Bearer browser-cron-test", ...(i === 1 ? { "x-vercel-cron-schedule": "0 5 * * *" } : {}) }, maxRedirects: 0 });
    expect(response.status(), await response.text()).toBe(200);
    const { briefing } = await response.json();
    expect(briefing.trigger_type).toBe(i === 1 ? "cron" : "ręcznie");
    expect(briefing.sources.news.data.articles).toHaveLength(3);
  }
  const repeated = await context.request.get("/api/cron/morning", { headers: { authorization: "Bearer browser-cron-test", "x-vercel-cron-schedule": "0 5 * * *" } });
  expect(repeated.status()).toBe(200);
  expect((await repeated.json()).alreadyExists).toBe(true);
  await signInContext(context);
  await page.goto("/briefings");
  await expect(page.getByRole("heading", { name: "Poranny briefing", exact: true })).toBeVisible();
  await expect(page.locator("article")).toHaveCount(2);
  await expect(page.locator("article").first()).toContainText("Status: ok · Uruchomienie: cron");
  await expect(page.locator("article").nth(1)).toContainText("Uruchomienie: ręcznie");
  const first = page.locator("article").first();
  await expect(first.getByRole("heading", { level: 2 })).toContainText("Europe/Warsaw");
  await expect(first.getByRole("region", { name: "Dane źródłowe", exact: true })).toContainText("Początek briefingu:");
  await expect(first.getByRole("region", { name: "Podsumowanie modelu", exact: true })).not.toContainText("Pobrano:");
  await expect(first.getByRole("region", { name: "Dane źródłowe", exact: true })).toContainText("data publikacji: 2026-11-27");
  await expect(first.getByRole("region", { name: "Dane źródłowe", exact: true })).toContainText("Pobrano:");
  await expect(first.getByRole("region", { name: "Dane źródłowe", exact: true })).toContainText("Źródło: Open-Meteo");
  await expect(first.getByRole("region", { name: "Podsumowanie modelu", exact: true }).getByRole("link")).toHaveCount(0);
  await expect(page.locator("article").first().getByRole("link", { name: "Otwórz wiadomość" }).first()).toHaveAttribute("href", "https://news.google.com/rss/articles/test-0?oc=5&hl=pl");
  await page.getByRole("link", { name: "Odśwież listę" }).click();
  await expect(page.locator("article")).toHaveCount(2);
  const partial = await context.request.get("/api/cron/morning", { headers: { authorization: "Bearer browser-cron-test" } });
  expect(partial.status()).toBe(200);
  expect((await partial.json()).briefing.status).toBe("częściowy");
  const failed = await context.request.get("/api/cron/morning", { headers: { authorization: "Bearer browser-cron-test" } });
  expect(failed.status()).toBe(502);
  expect((await failed.json()).briefing.status).toBe("błąd");
  await page.getByRole("link", { name: "Odśwież listę" }).click();
  await expect(page.locator("article")).toHaveCount(5);
  await expect(page.locator("article").first()).toContainText("Status: błąd");
  await expect(page.locator("article").first().getByRole("region", { name: "Przyczyna błędu" })).toContainText("żadne źródło nie dostarczyło danych");
  await expect(page.locator("article").first().getByRole("region", { name: "Podsumowanie modelu" })).toHaveCount(0);
  await expect(page.locator("article").nth(1)).toContainText("Status: częściowy");
  await expect(page.locator("article").nth(1)).toContainText("Brakujące dane");
  await expect(page.locator("article").nth(1)).toContainText("Brak kursu EUR");
  await expect(page.locator("article").last()).toContainText("Starszy briefing w poprzednim formacie");
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/briefings-${width}.png`, fullPage: true });
  }
  await context.clearCookies();
  await signInContext(context, otherUser);
  await page.goto("/briefings");
  await expect(page.locator("article")).toHaveCount(5);
  await page.getByRole("link", { name: "Wróć do czatu" }).click();
  await expect(page.getByRole("link", { name: "Briefingi", exact: true })).toBeVisible();
});

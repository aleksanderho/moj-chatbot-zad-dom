import { test, expect, signInContext } from "./fixtures.mjs";
import { triageResult } from "../fixtures/email-triage-service.mjs";

test("triage wymaga sesji na stronie i w endpointzie", async ({ context }) => {
  await context.clearCookies();
  const page = await context.request.get("/email-triage", { maxRedirects: 0 });
  expect(page.status()).toBe(307);
  expect(new URL(page.headers().location, page.url()).pathname).toBe("/login");
  const response = await context.request.post("/api/email-triage", { data: { text: "Test bez ciasteczek" } });
  expect(response.status()).toBe(401);
  await signInContext(context);
  const tooMany = await context.request.post("/api/email-triage", { data: { text: Array(11).fill("Mail").join("\n---\n") } });
  expect(tooMany.status()).toBe(400);
});

test("triage: nawigacja, praca, wyniki, błąd jednej karty i kopiowanie", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/?new=1");
  await page.getByRole("link", { name: "Maile", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sortowanie maili" })).toBeVisible();
  const submit = page.getByRole("button", { name: "Posortuj", exact: true });
  await expect(submit).toBeDisabled();
  await page.getByLabel("Maile do posortowania").fill("Od: Anna\nTemat: Pierwszy mail\nPytanie o cenę.\n---\nAWARIA_TESTOWA\n---\nOd: Piotr\nTemat: Trzeci mail\nProśba o ofertę.");
  await submit.click();
  await expect(page.getByText("Agent sortuje…", { exact: true })).toBeVisible();
  await expect(submit).toBeDisabled();
  const cards = page.getByRole("article");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText("Pierwszy mail");
  await expect(cards.nth(2)).toContainText("Nie udało się przeanalizować tego maila");
  await expect(cards.nth(1)).toContainText("Trzeci mail");
  await expect(cards.nth(0)).toContainText("Zespół obsługi");
  await expect(page.getByText("Gotowe. Poprawne wyniki: 2 z 3. Błędy: 1.", { exact: true })).toBeVisible();
  await expect(submit).toBeEnabled();
  await expect(page.getByRole("button", { name: "Wyślij", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Kopiuj szkic", exact: true })).toHaveCount(2);
  await cards.nth(0).getByRole("button", { name: "Kopiuj szkic" }).click();
  await expect(cards.nth(0).getByRole("status")).toHaveText("Skopiowano szkic.");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.replace(/\r\n/g, "\n")).toBe(triageResult().szkic);
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/email-triage-${width}.png`, fullPage: true });
  }
  await page.getByLabel("Maile do posortowania").fill(Array(11).fill("mail").join("\n---\n"));
  await submit.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("od 1 do 10 maili");
  await expect(cards).toHaveCount(0);
});

test("wygaśnięcie sesji usuwa prywatny ekran i wraca do logowania", async ({ page, context }) => {
  await page.goto("/email-triage");
  await page.getByLabel("Maile do posortowania").fill("Prywatna treść maila");
  await context.clearCookies();
  await page.getByRole("button", { name: "Posortuj", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Femail-triage/);
  await expect(page.getByLabel("Maile do posortowania")).toHaveCount(0);
});

test("źródła, wyróżnione braki, stabilne priorytety i podsumowanie", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/email-triage");
  await page.getByLabel("Maile do posortowania").fill([
    "Temat: Oferta\nTRIAGE_CENA Jaka jest cena planu?",
    "Temat: Dostawa\nTRIAGE_BRAK Kiedy dostawa fotela?",
    "Temat: Blokada\nTRIAGE_PILNE Nie działa panel.",
    "Temat: Reklamacja\nTRIAGE_SREDNI Uszkodzona tapicerka.",
    "AWARIA_TESTOWA",
  ].join("\n---\n"));
  await page.getByRole("button", { name: "Posortuj", exact: true }).click();
  const cards = page.getByRole("article");
  await expect(cards).toHaveCount(5);
  for (const [index, title] of ["Blokada", "Dostawa", "Reklamacja", "Oferta"].entries()) {
    await expect(cards.nth(index).getByRole("heading", { level: 3 })).toHaveText(title);
  }
  await expect(cards.nth(0)).toContainText("Mail 3");
  await expect(cards.nth(1)).toContainText("Mail 2");
  await expect(page.getByLabel("Podsumowanie priorytetów")).toHaveText("Wysoki1Średni2Niski1");
  await expect(cards.nth(3).getByLabel("Źródła szkicu")).toHaveText("📎 Źródło: Cennik");
  await expect(cards.nth(1).getByLabel("Źródła szkicu")).toHaveCount(0);
  await expect(cards.nth(1).locator("mark")).toHaveText("[DO UZUPEŁNIENIA: termin dostawy fotela]");
  await cards.nth(1).getByRole("button", { name: "Kopiuj szkic" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("[DO UZUPEŁNIENIA: termin dostawy fotela]");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/email-triage-knowledge-${width}.png`, fullPage: true });
  }
});

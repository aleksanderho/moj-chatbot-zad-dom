import { test, expect, signInContext } from "./fixtures.mjs";

test("misje: strona prywatna, API 401 i limit tematu na serwerze", async ({ context }) => {
  await context.clearCookies();
  const response = await context.request.get("/misje", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(new URL(response.headers().location, response.url()).pathname).toBe("/login");
  expect((await context.request.post("/api/misje", { data: "bad json" })).status()).toBe(401);
  await signInContext(context);
  expect((await context.request.post("/api/misje", { data: { missionId: "raport", input: { temat: "x".repeat(201) } } })).status()).toBe(400);
});

test("misje: nawigacja, praca, poprawny układ i klikalne źródła", async ({ page }) => {
  await page.goto("/?new=1");
  await page.getByRole("link", { name: "Misje", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Misje", exact: true })).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(3);
  await expect(page.getByRole("radio").first()).toBeChecked();
  const button = page.getByRole("button", { name: "Uruchom misję", exact: true });
  await expect(button).toBeDisabled();
  await expect(page.getByLabel("Temat", { exact: true })).toHaveAttribute("maxlength", "200");
  await page.getByLabel("Temat", { exact: true }).fill("Oszczędzanie energii w domu");
  await button.click();
  await expect(page.getByRole("status")).toHaveText("Agent pracuje…");
  await expect(button).toBeDisabled();
  await expect(page.getByLabel("Temat", { exact: true })).toBeDisabled();
  const report = page.getByRole("article", { name: "Wynik misji: Raport" });
  await expect(report).toBeVisible();
  await expect(report.getByRole("heading", { level: 3 })).toHaveText(["Podsumowanie", "Najważniejsze informacje", "Wnioski", "Źródła"]);
  await expect(report.getByRole("region", { name: "Najważniejsze informacje", exact: true }).getByRole("listitem")).toHaveCount(4);
  await expect(report.getByRole("region", { name: "Wnioski", exact: true }).getByRole("listitem")).toHaveCount(2);
  await expect(report.getByRole("link", { name: "Przegląd rozwiązań" })).toHaveAttribute("href", "https://example.org/report");
  await expect(report.getByRole("link", { name: "Dane i przykłady" })).toHaveAttribute("href", "https://example.net/data");
  await expect(button).toBeEnabled();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/missions-${width}.png`, fullPage: true });
  }
});

test("błąd odblokowuje formularz, a pusty wynik nie tworzy źródeł", async ({ page }) => {
  await page.goto("/misje");
  const button = page.getByRole("button", { name: "Uruchom misję", exact: true });
  await page.getByLabel("Temat", { exact: true }).fill("AWARIA_TESTOWA");
  await button.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Nie udało się wykonać misji");
  await expect(button).toBeEnabled();
  await page.getByLabel("Temat", { exact: true }).fill("BRAK_TESTOWY");
  await button.click();
  const report = page.getByRole("article");
  await expect(report).toContainText("Wyszukiwanie nie zwróciło żadnych źródeł");
  await expect(report.getByRole("link")).toHaveCount(0);
  await expect(button).toBeEnabled();
});

test("wygaśnięcie sesji usuwa formularz misji", async ({ page, context }) => {
  await page.goto("/misje");
  await page.getByLabel("Temat", { exact: true }).fill("Mój temat");
  await context.clearCookies();
  await page.getByRole("button", { name: "Uruchom misję", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Fmisje/);
  await expect(page.getByLabel("Temat", { exact: true })).toHaveCount(0);
});

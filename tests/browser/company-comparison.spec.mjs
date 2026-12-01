import { test, expect } from "./fixtures.mjs";

async function fillComparison(page, third = "Gamma") {
  await page.goto("/misje");
  await page.getByRole("radio", { name: /Porównanie trzech firm/ }).check();
  for (const [index, company] of ["Alfa", "Beta", third].entries()) await page.getByLabel(`Firma lub produkt ${index + 1}`, { exact: true }).fill(company);
}

test("porównanie: formularz, walidacja kryteriów, tabela, rekomendacja i źródła", async ({ page }) => {
  await fillComparison(page);
  const button = page.getByRole("button", { name: "Uruchom misję", exact: true });
  const criteria = page.getByLabel("Kryteria", { exact: true });
  for (const value of ["cena", "a,b,c,d,e,f", "cena,,integracje", "cena,CENA"]) {
    await criteria.fill(value);
    await expect(button).toBeDisabled();
  }
  await criteria.fill("cena, integracje");
  await button.click();
  await expect(page.getByRole("status")).toHaveText("Agent pracuje…");
  await expect(button).toBeDisabled();
  await expect(criteria).toBeDisabled();
  await expect(page.getByRole("radio").first()).toBeDisabled();
  const table = page.getByRole("table");
  await expect(table).toBeVisible();
  await expect(table.getByRole("columnheader")).toHaveText(["Kryterium", "Alfa", "Beta", "Gamma"]);
  await expect(table.getByRole("rowheader")).toHaveText(["cena", "integracje"]);
  await expect(table.getByRole("cell")).toHaveCount(6);
  const recommendation = page.getByRole("region", { name: "Rekomendacja", exact: true });
  await expect(recommendation).toContainText("Alfa");
  await expect(recommendation).toContainText("Pierwsza firma najlepiej");
  await expect(page.getByRole("link", { name: "Źródło: Beta", exact: true })).toHaveAttribute("href", "https://example.org/Beta");
  await expect(button).toBeEnabled();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/comparison-${width}.png`, fullPage: true });
  }
  await page.getByRole("radio", { name: /^Raport / }).check();
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByLabel("Temat", { exact: true })).toBeVisible();
});

test("brak danych nie zmienia się w zero, a awaria odblokowuje formularz", async ({ page }) => {
  await fillComparison(page, "BRAK_TESTOWY");
  await page.getByLabel("Kryteria", { exact: true }).fill("cena, integracje");
  const button = page.getByRole("button", { name: "Uruchom misję", exact: true });
  await button.click();
  await expect(page.getByRole("cell", { name: "brak danych", exact: true })).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Rekomendacja", exact: true })).toContainText("Uzupełnij dane przed wyborem");
  await page.getByLabel("Firma lub produkt 3", { exact: true }).fill("AWARIA_TESTOWA");
  await button.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("chwilowo niedostępna");
  await expect(button).toBeEnabled();
  await expect(page.getByRole("table")).toHaveCount(0);
});

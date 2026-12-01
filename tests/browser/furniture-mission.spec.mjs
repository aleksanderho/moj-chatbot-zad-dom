import { test, expect } from "./fixtures.mjs";
import { furnitureUrl, furnitureTask, furnitureSearchSources } from "../fixtures/mission-service.mjs";

test("Ulepsz mebel: osobny link i opis, badanie strony, raport ze źródłami", async ({ page }) => {
  await page.goto("/misje");
  await page.getByRole("radio", { name: /^Ulepsz mebel / }).check();
  const details = page.locator("details");
  await page.getByText("Cel, narzędzia i zasady wyniku", { exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(details).toHaveAttribute("open");
  await expect(details).toContainText("Agent sam zbiera informacje");
  await expect(details.locator("dt")).toHaveText(["Cel", "Dostępne narzędzia", "Format wyniku", "Co sprawdzić przed użyciem wyniku"]);
  const url = page.getByLabel("Link do strony", { exact: true });
  const task = page.getByLabel("Co ma zrobić agent?", { exact: true });
  const button = page.getByRole("button", { name: "Uruchom misję", exact: true });
  await expect(url).toHaveAttribute("type", "url");
  await expect(task).toHaveAttribute("rows", "8");
  await expect(button).toBeDisabled();
  await url.fill(furnitureUrl);
  await task.fill(furnitureTask);
  await button.click();
  await expect(page.getByRole("status")).toHaveText("Agent pracuje…");
  await expect(button).toBeDisabled();
  await expect(task).toBeDisabled();
  await expect(url).toBeDisabled();
  const result = page.getByRole("article", { name: "Wynik misji: Ulepsz mebel" });
  await expect(result.getByRole("heading", { level: 3 })).toHaveText(["Bestseller", "Mocne strony i przewagi nad konkurencją", "Słabe strony i propozycje ulepszeń", "Źródła"]);
  await expect(result).toContainText("Nie można potwierdzić statusu bestsellera");
  await expect(result).toContainText("Propozycja ulepszenia");
  await expect(result).not.toContainText("Wklej raport");
  await expect(result.getByRole("link")).toHaveCount(1);
  await expect(result.getByRole("link")).toHaveAttribute("href", furnitureSearchSources[0].url);
  await expect(button).toBeEnabled();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/furniture-site-${width}.png`, fullPage: true });
  }
  await page.getByRole("radio", { name: /^Raport / }).check();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByLabel("Temat", { exact: true })).toBeVisible();
});

test("Ulepsz mebel: błąd wyszukiwania odblokowuje formularz i pozwala ponowić misję", async ({ page }) => {
  await page.goto("/misje");
  await page.getByRole("radio", { name: /^Ulepsz mebel / }).check();
  const task = page.getByLabel("Co ma zrobić agent?", { exact: true });
  const button = page.getByRole("button", { name: "Uruchom misję", exact: true });
  await page.getByLabel("Link do strony", { exact: true }).fill(furnitureUrl);
  await task.fill(`AWARIA_TESTOWA ${furnitureTask}`);
  await button.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("chwilowo niedostępna");
  await expect(button).toBeEnabled();
  await expect(task).toBeEnabled();
  await task.fill(furnitureTask);
  await button.click();
  await expect(page.getByRole("article")).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});

test("Ulepsz mebel: walidacja linku i zadania, brak wyników nie wymusza wklejania raportu", async ({ page }) => {
  let requests = 0;
  page.on("request", request => { if (new URL(request.url()).pathname === "/api/misje") requests++; });
  await page.goto("/misje");
  await page.getByRole("radio", { name: /^Ulepsz mebel / }).check();
  const url = page.getByLabel("Link do strony", { exact: true });
  const task = page.getByLabel("Co ma zrobić agent?", { exact: true });
  const button = page.getByRole("button", { name: "Uruchom misję", exact: true });
  await expect(page.locator("#error-url")).toContainText("Wklej link");
  await expect(page.locator("#error-opis")).toContainText("nie musisz wklejać raportu ani opinii");
  await task.fill("krótko");
  await expect(page.locator("#error-opis")).toContainText("co najmniej 10 znaków");
  await task.fill(furnitureTask);
  await url.fill("http://localhost");
  await expect(button).toBeDisabled();
  await expect(page.locator("#error-url")).toContainText("publicznej strony");
  expect(requests).toBe(0);
  await url.fill(furnitureUrl);
  await task.fill(`BRAK_TESTOWY ${furnitureTask}`);
  await button.click();
  const result = page.getByRole("article");
  await expect(result).toContainText("wyszukiwanie nie zwróciło dostępnych źródeł z podanej strony");
  await expect(result).not.toContainText("Uzupełnij raport");
  await expect(result.getByRole("link")).toHaveCount(0);
  await expect(result.getByRole("heading", { level: 3 })).toHaveCount(4);
  await expect(button).toBeEnabled();
  await expect(task).toBeEnabled();
  expect(requests).toBe(1);
});

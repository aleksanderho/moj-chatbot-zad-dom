import { test, expect } from "./fixtures.mjs";

test("menu jest dostępne w każdym trybie; klawiatura zachowuje szkic, a nowa rozmowa otwiera pusty czat", async ({ page }) => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Menu aplikacji" });
  const newConversation = page.getByRole("button", { name: "Nowa rozmowa", exact: true });
  await expect(newConversation).toBeEnabled();
  await page.getByLabel("Wiadomość klienta", { exact: true }).fill("Szkic zachowany między trybami");
  await page.getByRole("tab", { name: "Czat" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Analiza" })).toBeFocused();
  await expect(page.getByLabel("Wiadomość klienta do analizy")).toBeVisible();
  await expect(menu.getByRole("link")).toHaveText(["Meble i-sofa", "Historia", "Profil", "Baza wiedzy", "Panel", "Maile", "Misje", "Briefingi"]);
  await expect(menu.getByRole("link", { name: "Briefingi" })).toBeVisible();
  await expect(newConversation).toBeVisible();
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Podróż" })).toBeFocused();
  await expect(menu.getByRole("link", { name: "Historia" })).toBeVisible();
  await expect(newConversation).toBeVisible();
  await page.keyboard.press("Home");
  await expect(page.getByLabel("Wiadomość klienta", { exact: true })).toHaveValue("Szkic zachowany między trybami");

  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/workspace-navigation-${width}.png`, fullPage: true });
  }
  await page.getByRole("tab", { name: "Analiza" }).click();
  await newConversation.click();
  await expect(page).toHaveURL(/\/\?new=1$/);
  await expect(newConversation).toBeEnabled();
  await expect(page.getByRole("tab", { name: "Czat" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Wiadomość klienta", { exact: true })).toHaveValue("");
});

test("nowa rozmowa pozostaje zablokowana podczas wysyłania, również po zmianie trybu", async ({ page }) => {
  let release;
  const reply = new Promise(resolve => { release = resolve; });
  await page.route("**/api/agent", async route => {
    await reply;
    await route.fulfill({ status: 503, body: "Testowe zakończenie odpowiedzi" });
  });
  await page.goto("/");
  const newConversation = page.getByRole("button", { name: "Nowa rozmowa", exact: true });
  await expect(newConversation).toBeEnabled();
  await page.getByLabel("Wiadomość klienta", { exact: true }).fill("Wiadomość testowa");
  await page.getByRole("button", { name: "Wyślij", exact: true }).click();
  await expect(newConversation).toBeDisabled();
  await page.getByRole("tab", { name: "Analiza" }).click();
  await expect(newConversation).toBeVisible();
  await expect(newConversation).toBeDisabled();
  release();
  await expect(newConversation).toBeEnabled();
});

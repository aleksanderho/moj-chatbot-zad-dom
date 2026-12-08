import { test, expect } from "@playwright/test";
import { testSession, testUser } from "../auth-fixtures.mjs";
import { WELCOME_QUESTION } from "../../lib/welcome-example.ts";

test("strona powitalna nie uruchamia API, a przycisk otwiera rejestrację", async ({ page }) => {
  const apiRequests = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url());
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Meble do Twojego odpoczynku.");
  for (const category of ["Sofy i kanapy", "Narożniki", "Fotele"]) {
    await expect(page.getByRole("link", { name: category, exact: true }).first()).toBeVisible();
  }
  const start = page.getByRole("link", { name: "Porozmawiaj z doradcą", exact: true }).first();
  await expect(start).toBeVisible();
  await expect(start).toHaveAttribute("href", "/login?mode=signup&next=%2F%3Fnew%3D1");
  expect(apiRequests).toEqual([]);
  await start.click();
  expect(new URL(page.url()).searchParams.get("next")).toBe("/?new=1");
  await expect(page.getByRole("tab", { name: "Załóż konto", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Hasło", { exact: true })).toHaveAttribute("autocomplete", "new-password");
});

test("rejestracja wraca do pustego czatu, a przykład wysyła się dopiero po kliknięciu", async ({ page }) => {
  let agentRequests = 0;
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/agent" && request.method() === "POST") agentRequests++;
  });
  await page.route("https://auth-test.example.test/auth/v1/**", route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/user")) return route.fulfill({ json: testUser });
    if (url.pathname.endsWith("/signup")) {
      expect(new URL(url.searchParams.get("redirect_to")).searchParams.get("next")).toBe("/?new=1");
    }
    return route.fulfill({ json: testSession() });
  });
  await page.goto("/login?mode=signup&next=%2F%3Fnew%3D1");
  await page.getByLabel("E-mail", { exact: true }).fill(testUser.email);
  await page.getByLabel("Hasło", { exact: true }).fill("test-password-123");
  await page.getByRole("button", { name: "Załóż konto", exact: true }).click();
  await expect(page).toHaveURL(/\/\?new=1$/);
  const example = page.getByRole("button", { name: WELCOME_QUESTION, exact: true });
  await expect(example).toBeEnabled();
  expect(agentRequests).toBe(0);
  await example.click();
  await expect(page.locator(".message.user")).toContainText(WELCOME_QUESTION);
  await expect(page.locator(".message.assistant")).toContainText(`Odpowiedź: ${WELCOME_QUESTION}`);
  expect(agentRequests).toBe(1);
  await expect(example).toHaveCount(0);
});

test("parametr trybu nie pozwala ominąć bezpiecznego adresu powrotu", async ({ page }) => {
  await page.goto("/login?mode=signup&next=https%3A%2F%2Foutside.example");
  await expect(page.getByRole("tab", { name: "Załóż konto", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('form.google-login input[name="next"]')).toHaveValue("/");
});

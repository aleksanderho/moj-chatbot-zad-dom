import { test, expect } from "@playwright/test";
import { testSession, testUser, cookieName, issueSession } from "../auth-fixtures.mjs";

test("strona powitalna jest publiczna, pozostałe strony wymagają logowania, a API zwraca 401", async ({ page, request }) => {
  expect((await request.get("/", { maxRedirects: 0 })).status()).toBe(200);
  for (const path of ["/misje", "/dashboard", "/admin/security", "/history", "/profile", "/upload", "/nieistniejaca"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    const login = new URL(response.headers().location, response.url());
    expect(login.pathname).toBe("/login");
    expect(login.searchParams.get("next")).toBe(path);
  }
  for (const [path, method] of [["agent", "POST"], ["conversations", "GET"], ["conversations", "DELETE"], ["documents", "GET"], ["documents", "POST"], ["documents", "DELETE"], ["profile", "GET"], ["profile", "PATCH"], ["profile", "DELETE"], ["travel", "POST"], ["travel/session", "POST"]]) {
    const response = await request.fetch(`/api/${path}`, { method, maxRedirects: 0, ...(method === "GET" ? {} : { data: "bad json" }) });
    expect(response.status(), `${method} ${path}`).toBe(401);
  }
  await page.goto("/login");
  await expect(page.getByRole("tab", { name: "Zaloguj się" })).toBeVisible();
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/login-${width}.png`, fullPage: true });
  }
});

test("polskie błędy, rejestracja, e-mail w nagłówku, F5 i wylogowanie", async ({ page, context }) => {
  let mode = "invalid", calls = 0;
  await page.route("https://auth-test.example.test/auth/v1/**", async route => {
    calls++;
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/logout")) return route.fulfill({ status: 204 });
    if (url.pathname.endsWith("/user")) return route.fulfill({ json: testUser });
    const headers = { "x-supabase-api-version": "2024-01-01", "access-control-expose-headers": "x-supabase-api-version" };
    if (mode === "invalid") return route.fulfill({ status: 400, headers, json: { code: "invalid_credentials", message: "Invalid login credentials" } });
    if (mode === "exists") return route.fulfill({ status: 422, headers, json: { code: "user_already_exists", message: "User already registered" } });
    if (mode === "confirm") return route.fulfill({ json: { user: testUser, session: null } });
    return route.fulfill({ json: testSession() });
  });
  await page.goto("/login");
  await page.getByLabel("E-mail", { exact: true }).fill("ola@example.test");
  await page.getByLabel("Hasło", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Zaloguj się", exact: true }).click();
  await expect(page.locator("#auth-error")).toContainText("co najmniej 8 znaków");
  expect(calls).toBe(0);
  await page.getByLabel("Hasło", { exact: true }).fill("test-password-123");
  await page.getByRole("button", { name: "Zaloguj się", exact: true }).click();
  await expect(page.locator("#auth-error")).toContainText("Nieprawidłowy e-mail lub hasło");
  await page.getByRole("tab", { name: "Załóż konto" }).click();
  mode = "exists";
  await page.getByRole("button", { name: "Załóż konto", exact: true }).click();
  await expect(page.locator("#auth-error")).toContainText("już istnieje");
  mode = "confirm";
  await page.getByRole("button", { name: "Załóż konto", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Potwierdź adres e-mail");
  mode = "success";
  await page.getByRole("button", { name: "Załóż konto", exact: true }).click();
  await expect(page.locator(".account-email")).toHaveText(testUser.email);
  await page.reload();
  await expect(page.locator(".account-email")).toHaveText(testUser.email);
  await page.getByRole("button", { name: "Wyloguj", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await context.request.get("/api/conversations")).status()).toBe(401);
  await page.getByLabel("E-mail", { exact: true }).fill(testUser.email);
  await page.getByLabel("Hasło", { exact: true }).fill("test-password-123");
  await page.getByRole("button", { name: "Zaloguj się", exact: true }).click();
  await expect(page.locator(".account-email")).toHaveText(testUser.email);
});

test("proxy odświeża wygasły token i zachowuje ciasteczka przy przekierowaniu", async ({ context, page }) => {
  await context.addCookies([{ name: cookieName, value: issueSession(1), url: "http://127.0.0.1:3217", sameSite: "Lax" }]);
  await page.goto("/history");
  await expect(page.locator(".account-email")).toHaveText(testUser.email);
  const refreshed = (await context.cookies()).find(cookie => cookie.name === cookieName);
  expect(refreshed.value).not.toBe(issueSession(1));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Historia rozmów" })).toBeVisible();
});

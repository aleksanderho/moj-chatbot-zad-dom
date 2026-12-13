import { test, expect } from "@playwright/test";
import { testUser } from "../auth-fixtures.mjs";
import { signInContext } from "./fixtures.mjs";

test("Google: przycisk uruchamia serwerowy PKCE i wraca z sesją na wybraną stronę", async ({ page, context }) => {
  await page.route("https://lh3.googleusercontent.com/a/test-avatar", route => route.fulfill({
    contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="20" fill="tan"/></svg>',
  }));
  let authorize;
  await page.route("https://auth-test.example.test/auth/v1/authorize**", async route => {
    authorize = new URL(route.request().url());
    const callback = new URL(authorize.searchParams.get("redirect_to"));
    expect(authorize.searchParams.get("provider")).toBe("google");
    expect(authorize.searchParams.get("code_challenge_method")).toBe("s256");
    expect(authorize.searchParams.get("code_challenge")).toBeTruthy();
    expect(callback.origin).toBe("http://127.0.0.1:3217");
    expect(callback.pathname).toBe("/auth/callback");
    expect(callback.searchParams.get("next")).toBe("/history");
    callback.searchParams.set("code", "google-browser-code");
    await route.fulfill({ status: 302, headers: { location: callback.toString() } });
  });
  await page.goto("/login?next=%2Fhistory");
  await expect(page.getByRole("button", { name: "Zaloguj przez Google", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Zaloguj przez Google", exact: true }).click();
  await expect(page).toHaveURL("http://127.0.0.1:3217/history");
  await expect(page.locator(".account-email")).toHaveText("google@example.test");
  expect(authorize).toBeTruthy();
  expect((await context.request.get("/api/conversations?list=1")).status()).toBe(200);
  await page.reload();
  await expect(page.locator(".account-email")).toHaveText("google@example.test");
  for (const path of ["/", "/history", "/profile", "/dashboard", "/upload"]) {
    await page.goto(path);
    await expect(page.locator(".account-name")).toHaveText("Anna Testowa");
    await expect(page.locator("img.account-avatar")).toBeVisible();
    await expect(page.locator("img.account-avatar")).toHaveJSProperty("naturalWidth", 40);
  }
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await signInContext(context, testUser);
  await page.goto("/?new=1");
  await expect(page.locator(".account-name, .account-avatar")).toHaveCount(0);
  await expect(page.locator(".account-email")).toHaveText(testUser.email);
});

test("Google: anulowanie i nieprawidłowy callback pokazują polski komunikat", async ({ page, context }) => {
  await page.route("https://auth-test.example.test/auth/v1/authorize**", async route => {
    const callback = new URL(new URL(route.request().url()).searchParams.get("redirect_to"));
    callback.searchParams.set("error", "access_denied");
    callback.searchParams.set("error_description", "PRIVATE_PROVIDER_DETAIL");
    await route.fulfill({ status: 302, headers: { location: callback.toString() } });
  });
  await page.goto("/login?next=%2Fupload");
  await page.getByRole("button", { name: "Zaloguj przez Google", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Fupload&error=google$/);
  await expect(page.locator("#auth-error")).toContainText("Logowanie przez Google nie powiodło się lub zostało anulowane");
  await expect(page.locator("body")).not.toContainText("PRIVATE_PROVIDER_DETAIL");
  await expect(page.getByRole("button", { name: "Zaloguj się", exact: true })).toBeEnabled();
  expect((await context.request.get("/api/conversations")).status()).toBe(401);
  await page.goto("/auth/callback?code=bad&next=https%3A%2F%2Fevil.example");
  await expect(page).toHaveURL("http://127.0.0.1:3217/login?next=%2F&error=google");
  await expect(page.locator("#auth-error")).toContainText("Google");
});

test("Google: oczekiwanie blokuje wszystkie przyciski logowania", async ({ page }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route("**/auth/google", async route => {
    await pending;
    await route.fulfill({ status: 303, headers: { location: "/login?error=google" } });
  });
  await page.goto("/login");
  await page.getByRole("button", { name: "Zaloguj przez Google", exact: true }).click({ noWaitAfter: true });
  try {
    // Read the current document while its native form navigation is deliberately held.
    await expect.poll(() => page.evaluate(() => ({
      label: document.querySelector('.google-login button')?.textContent,
      disabled: [...document.querySelectorAll('.google-login button, .login-submit, .login-tabs button')].every(button => button.disabled),
    }))).toEqual({ label: "Otwieram logowanie Google…", disabled: true });
  } finally { release(); }
  await expect(page.locator("#auth-error")).toContainText("Google");
});

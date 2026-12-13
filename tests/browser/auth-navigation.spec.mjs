import { test, expect } from "@playwright/test";
import { signInContext } from "./fixtures.mjs";
import { testSession, testUser } from "../auth-fixtures.mjs";
import { randomUUID } from "node:crypto";

async function mockBrowserAuth(context, user = testUser) {
  await context.route("https://auth-test.example.test/auth/v1/**", route => {
    if (new URL(route.request().url()).pathname.endsWith("/logout")) return route.fulfill({ status: 204 });
    return route.fulfill({ json: user });
  });
}

async function expectPublicWelcome(page) {
  await expect(page).toHaveURL(url => url.pathname === "/");
  await expect(page.locator("[data-welcome] h1")).toHaveText("Znajdź mebel, który pasuje do Ciebie.");
  const start = page.getByRole("link", { name: "Zacznij za darmo", exact: true });
  await expect(start).toHaveCount(2);
  await expect(start.first()).toBeVisible();
  await expect(page.locator("[data-private-screen], .message, .history-item, .profile-editor, .account-email")).toHaveCount(0);
}

for (const action of ["Zaloguj się", "Załóż konto"]) {
  test(`${action}: przycisk czeka na odpowiedź, pojedyncze żądanie i powrót na /upload`, async ({ page }) => {
    let release, calls = 0;
    const reply = new Promise(resolve => { release = resolve; });
    await page.route("https://auth-test.example.test/auth/v1/**", async route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/user")) return route.fulfill({ json: testUser });
      calls++;
      if (action === "Załóż konto") {
        const callback = new URL(url.searchParams.get("redirect_to"));
        expect(callback.pathname).toBe("/login/confirm");
        expect(callback.searchParams.get("next")).toBe("/upload?source=link");
      }
      await reply;
      await route.fulfill({ json: testSession() });
    });
    await page.goto("/upload?source=link");
    expect(new URL(page.url()).searchParams.get("next")).toBe("/upload?source=link");
    await page.getByRole("tab", { name: action, exact: true }).click();
    await page.getByLabel("E-mail", { exact: true }).fill(testUser.email);
    await page.getByLabel("Hasło", { exact: true }).fill("test-password-123");
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(page.getByRole("button", { name: action === "Zaloguj się" ? "Loguję…" : "Tworzę konto…", exact: true })).toBeDisabled();
    await expect(page.getByLabel("Hasło", { exact: true })).toBeDisabled();
    // Even a second submit event cannot send another request while the first is pending.
    await page.locator("form.login-form").evaluate(form => form.requestSubmit());
    await expect.poll(() => calls).toBe(1);
    release();
    await expect(page).toHaveURL(/\/upload\?source=link$/);
    await expect(page.locator(".account-email")).toHaveText(testUser.email);
    expect(calls).toBe(1);
  });
}

test("zalogowana osoba nie może użyć /login jako przekierowania poza aplikację", async ({ context }) => {
  await signInContext(context, testUser);
  for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "/login"]) {
    const response = await context.request.get(`/login?${new URLSearchParams({ next })}`, { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(new URL(response.headers().location, response.url()).href).toBe("http://127.0.0.1:3217/");
  }
});

test("wylogowanie czyści czat, historię i profil we wszystkich kartach; Wstecz nie przywraca danych", async ({ page, context }) => {
  const user = { ...testUser, id: randomUUID() };
  await signInContext(context, user);
  await mockBrowserAuth(context, user);
  const secret = "Poufna rozmowa poprzedniej osoby";
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Nowa rozmowa", exact: true })).toBeEnabled();
  await page.getByLabel("Wiadomość klienta", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Wyślij", exact: true }).click();
  await expect(page.locator(".message.assistant")).toContainText(`Odpowiedź: ${secret}`);
  await expect(page).toHaveURL(/[?&]conversation=/);
  const chatUrl = page.url();
  await page.goto("/history");
  await expect(page.locator(".history-title")).toHaveText([secret]);
  await page.goto("/profile");
  await page.getByLabel("Imię", { exact: true }).fill("Poufny profil poprzedniej osoby");
  const chat = await context.newPage(), history = await context.newPage();
  await chat.goto(chatUrl);
  await expect(chat.locator(".message.assistant")).toContainText(secret);
  await history.goto("/history");
  await expect(history.locator(".history-title")).toHaveText([secret]);
  await page.getByRole("button", { name: "Wyloguj", exact: true }).click();
  for (const tab of [page, chat, history]) {
    await expect(tab).toHaveURL(/\/login$/);
    await expect(tab.locator(".message, .history-item, .profile-editor, .account-email")).toHaveCount(0);
  }
  for (const previousPath of ["/history", "/"]) {
    await page.goBack();
    if (previousPath === "/") {
      // The old chat URL is now allowed to resolve to the public welcome page.
      await expectPublicWelcome(page);
    } else {
      await expect(page).toHaveURL(/\/login\?next=/);
      expect(new URL(page.url()).searchParams.get("next")).toBe(previousPath);
      await expect(page.getByRole("tab", { name: "Zaloguj się", exact: true })).toBeVisible();
    }
    await expect(page.locator(".message, .history-item, .profile-editor, .account-email")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(secret);
  }
  expect((await context.request.get("/api/conversations")).status()).toBe(401);
});

for (const path of ["/", "/history", "/profile"]) {
  test(`${path}: zamrożony widok nie zachowuje danych; przywrócenie ponownie sprawdza sesję`, async ({ page, context }) => {
    await signInContext(context, testUser);
    await mockBrowserAuth(context);
    await page.goto(path);
    await expect(page.locator(".account-email")).toHaveText(testUser.email);
    // Exercise the BFCache lifecycle even on browser runs which evict no-store pages.
    await expect.poll(() => page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
      const view = document.querySelector("[data-private-screen]");
      return { hidden: view.hidden, children: view.childElementCount };
    })).toEqual({ hidden: true, children: 0 });
    await context.clearCookies();
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    if (path === "/") {
      await expectPublicWelcome(page);
    } else {
      await expect(page).toHaveURL(/\/login\?next=/);
      expect(new URL(page.url()).searchParams.get("next")).toBe(path);
      await expect(page.getByRole("tab", { name: "Zaloguj się", exact: true })).toBeVisible();
    }
    await expect(page.locator(".message, .history-item, .profile-editor, .account-email")).toHaveCount(0);
  });
}

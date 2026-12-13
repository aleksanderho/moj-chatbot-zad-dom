import { test, expect } from "@playwright/test";
import { testSession, testUser } from "../auth-fixtures.mjs";
import { SOFA_EXAMPLE_PATH, WELCOME_ANSWER, WELCOME_QUESTION } from "../../lib/welcome-example.ts";

async function expectLogo(container) {
  const logo = container.getByRole("img", { name: "i-sofa", exact: true });
  await expect(logo).toHaveAttribute("src", "/isofa/logo.webp");
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
}

test("strona powitalna nie uruchamia API, a przycisk otwiera rejestrację", async ({ page }) => {
  const apiRequests = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/api/")) apiRequests.push(request.url());
  });
  await page.goto("/");
  await expectLogo(page.locator("header"));
  await expectLogo(page.locator("footer"));
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText("Znajdź mebel, który pasuje do Ciebie.");
  expect(await page.locator("main > section").evaluateAll(sections => sections.map(section => section.id)))
    .toEqual(["start", "doradca", "mozliwosci", "jak-to-dziala", "dla-kogo", "pytania", "rozmowa"]);
  const hero = page.locator("#start");
  for (const text of ["Przykład", WELCOME_QUESTION, WELCOME_ANSWER]) {
    await expect(hero.getByText(text, { exact: true })).toBeVisible();
  }
  await expect(page.locator('#mozliwosci a[href="https://i-sofa.pl/collections/probki-tkanin"]')).toBeVisible();
  await expect(page.locator("#pytania details")).toHaveCount(4);
  await expect(page.locator("header").getByRole("link", { name: "Zaloguj się", exact: true }))
    .toHaveAttribute("href", "/login?next=%2F%3Fnew%3D1");
  const start = page.getByRole("link", { name: "Zacznij za darmo", exact: true });
  await expect(start).toHaveCount(2);
  for (const link of await start.all()) {
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "/login?mode=signup&next=%2F%3Fnew%3D1");
  }
  expect(apiRequests).toEqual([]);
  await start.first().click();
  await expectLogo(page.locator("main"));
  expect(new URL(page.url()).searchParams.get("next")).toBe("/?new=1");
  await expect(page.getByRole("tab", { name: "Załóż konto", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Hasło", { exact: true })).toHaveAttribute("autocomplete", "new-password");
});

test("próbki MAYA zmieniają kolor fotela i podpis po kliknięciu i użyciu strzałek", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const fabrics = page.locator("#mozliwosci fieldset");
  const photo = fabrics.getByRole("img");
  await fabrics.scrollIntoViewIfNeeded();
  await photo.evaluate(image => image.decode());
  const variants = [];
  const radios = fabrics.getByRole("radio");
  const caption = fabrics.locator("output");
  const names = ["MAYA 15, różowy", "MAYA 21, szary", "MAYA 06, musztardowy", "MAYA 07, zielony", "MAYA 09, granatowy"];
  await expect(radios).toHaveCount(names.length);
  await expect(caption).toBeVisible();
  async function expectSelected(index) {
    await expect(fabrics.getByRole("radio", { checked: true })).toHaveAccessibleName(names[index]);
    await expect(caption).toHaveText(names[index].replace(", ", " · "), { useInnerText: true });
  }
  await expectSelected(0);
  for (const [index, name] of names.entries()) {
    await expect(radios.nth(index)).toHaveAccessibleName(name);
    await fabrics.locator("label").nth(index).click();
    await expectSelected(index);
    // Sample just the photo. The caption and radio outline must not count as a change.
    const snapshot = await photo.screenshot();
    expect(variants.some(previous => previous.equals(snapshot))).toBe(false);
    variants.push(snapshot);
  }
  await page.keyboard.press("ArrowLeft");
  await expectSelected(3);
  await page.keyboard.press("ArrowRight");
  await expectSelected(4);
  await page.keyboard.press("ArrowRight");
  await expectSelected(0);
  expect((await photo.screenshot()).equals(variants[0])).toBe(true);
});

test("linki z instrukcji prowadzą do rejestracji i zapętlonej galerii inspiracji", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#jak-to-dziala");
  const steps = page.locator("#jak-to-dziala");
  await expect(steps.getByRole("link", { name: "Załóż konto", exact: true }))
    .toHaveAttribute("href", "/login?mode=signup&next=%2F%3Fnew%3D1");
  await expect(steps.getByRole("link", { name: "Zapytaj o sofę" }))
    .toHaveAttribute("href", `/login?mode=signup&next=${encodeURIComponent(SOFA_EXAMPLE_PATH)}`);
  await steps.getByRole("link", { name: "Zobacz inspiracje" }).click();
  await expect(page).toHaveURL(/#dla-kogo$/);

  const gallery = page.locator("#dla-kogo");
  const next = gallery.getByRole("button", { name: "Następne zdjęcie" });
  await expect(gallery.getByRole("radio")).toHaveCount(3);
  async function expectSlide(name, photo) {
    await expect(gallery.getByRole("radio", { checked: true })).toHaveAccessibleName(name);
    // The slides overlap. Include the opacity of each image's ancestors.
    await expect.poll(() => gallery.locator("figure img").evaluateAll(images => images
      .filter(image => image.naturalWidth && image.checkVisibility({ opacityProperty: true }))
      .map(image => image.getAttribute("src"))
    )).toEqual([`/isofa/advice-${photo}.webp`]);
  }
  await expectSlide("Sofa do kawalerki", "sofa");
  await gallery.getByRole("button", { name: "Poprzednie zdjęcie" }).click();
  await expectSlide("Krzesła do jadalni", "chairs");
  await next.click();
  await expectSlide("Sofa do kawalerki", "sofa");
  await next.press("Enter");
  await expectSlide("Narożnik dla gości", "corner");
  await gallery.getByRole("radio", { checked: true }).press("ArrowRight");
  await expectSlide("Krzesła do jadalni", "chairs");
  await gallery.getByText("Sofa do kawalerki", { exact: true }).click();
  await expectSlide("Sofa do kawalerki", "sofa");
});

test("otwarcie kolejnej odpowiedzi zamyka poprzednią", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#pytania");
  const questions = page.locator("#pytania details");
  const prompt = page.locator("#pytania").getByText("?", { exact: true });
  await expect(prompt).toBeVisible();
  await questions.first().locator("summary").click();
  await expect(questions.first()).toHaveJSProperty("open", true);
  await expect(prompt).toBeHidden();
  await questions.nth(1).locator("summary").press("Enter");
  await expect(questions.nth(1)).toHaveJSProperty("open", true);
  await expect(page.locator("#pytania details[open]")).toHaveCount(1);
  await questions.nth(1).locator("summary").press("Enter");
  await expect(prompt).toBeVisible();
});

test("logo sklepu jest widoczne również po kliknięciu Zaloguj się", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Zaloguj się" }).click();
  await expectLogo(page.locator("main"));
  await expect(page.getByRole("tab", { name: "Zaloguj się" })).toHaveAttribute("aria-selected", "true");
});

for (const signup of [true, false]) {
  test(`rozmowa o sofie wraca po ${signup ? "rejestracji" : "zalogowaniu"} i czeka na odpowiedź`, async ({ page }) => {
    const sent = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/agent" && request.method() === "POST") sent.push(request.postDataJSON());
    });
    await page.route("https://auth-test.example.test/auth/v1/**", route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/user")) return route.fulfill({ json: testUser });
      if (url.pathname.endsWith("/signup")) {
        expect(new URL(url.searchParams.get("redirect_to")).searchParams.get("next")).toBe(SOFA_EXAMPLE_PATH);
      }
      return route.fulfill({ json: testSession() });
    });
    if (signup) await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/");
    const link = page.getByRole("link", { name: "Znajdź sofę dla siebie" });
    await link.focus();
    await link.press("Enter");
    await expectLogo(page.locator("main"));
    await expect(page.locator("h1")).toContainText("125 cm");
    await expect(page.locator('form.google-login input[name="next"]')).toHaveValue(SOFA_EXAMPLE_PATH);
    await expect(page.getByRole("tab", { name: "Załóż konto" })).toHaveAttribute("aria-selected", "true");
    if (!signup) await page.getByRole("tab", { name: "Zaloguj się" }).click();
    await page.getByLabel("E-mail", { exact: true }).fill(testUser.email);
    await page.getByLabel("Hasło", { exact: true }).fill("test-password-123");
    await page.getByRole("button", { name: signup ? "Załóż konto" : "Zaloguj się", exact: true }).click();
    await expect(page).toHaveURL(SOFA_EXAMPLE_PATH);
    await expect(page.getByText(WELCOME_QUESTION, { exact: true })).toBeVisible();
    await expect(page.getByText(WELCOME_ANSWER, { exact: true })).toBeVisible();
    await expectLogo(page.locator("header"));
    await expect(page.getByRole("button", { name: "Nie, tylko do siedzenia" })).toBeInViewport({ ratio: 1 });
    expect(sent).toHaveLength(0);
    const answer = signup ? "Tak, z funkcją spania" : "Nie, wolę głębokie siedzisko.";
    if (signup) {
      await page.getByRole("button", { name: answer }).click();
    } else {
      await page.getByRole("textbox", { name: "Wiadomość klienta" }).fill(answer);
      await page.getByRole("button", { name: "Wyślij", exact: true }).click();
    }
    await expect(page.locator(".message.assistant")).toContainText(answer);
    expect(sent).toHaveLength(1);
    expect(sent[0].messages).toHaveLength(1);
    expect(sent[0].messages[0].parts[0].text).toContain(WELCOME_QUESTION);
    expect(sent[0].messages[0].parts[0].text).toContain(answer);
    await expect(page).toHaveURL(/\?conversation=/);
  });
}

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

import { chromium, test, expect } from "@playwright/test";

async function checkPng(request, path, width, height) {
  const response = await request.get(path, { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("image/png");
  const image = await response.body();
  expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([width, height]);
}

test("przezroczysta ikona karty, ikona Apple i obraz podglądu działają bez sesji", async ({ page, request }) => {
  await page.goto("/");
  const preview = new URL(await page.locator('meta[property="og:image"]').getAttribute("content"));
  expect(preview.pathname).toBe("/opengraph-image.png");
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (site) expect(preview.origin).toBe(new URL(site).origin);
  else if (process.env.VERCEL_PROJECT_PRODUCTION_URL)
    expect(preview.origin).toBe("https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL);
  await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute("content", "1200");
  await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute("content", "630");
  await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute("content", /Doradca i-sofa/);
  await checkPng(request, preview.pathname + preview.search, 1200, 630);
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  await checkPng(request, apple, 180, 180);
  const icon = await page.locator('link[rel="icon"]').getAttribute("href");
  expect(icon).toMatch(/^\/icon\.png/);
  await checkPng(request, icon, 1200, 1200);
  const alpha = await page.evaluate(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0, 16, 16);
    return [0, 8, 15].map(x => context.getImageData(x, 9, 1, 1).data[3]);
  }, icon);
  expect(alpha).toEqual([0, expect.any(Number), 0]);
  expect(alpha[1]).toBeGreaterThan(200);
});

test("manifest i ikony instalacyjne są dostępne bez logowania", async ({ page, request }) => {
  await page.goto("/");
  expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const response = await request.get(href, { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/manifest+json");
  const manifest = await response.json();
  expect(manifest).toMatchObject({
    name: "Doradca i-sofa", short_name: "i-sofa", start_url: "/", id: "/", scope: "/",
    display: "standalone", theme_color: "#3e5e70", background_color: "#ffffff",
  });
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", manifest.theme_color);
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(i => i.sizes === size + "x" + size && i.purpose === "any");
    expect(icon).toMatchObject({ type: "image/png" });
    await checkPng(request, icon.src, size, size);
  }
});

test("Chromium potwierdza możliwość instalacji PWA", async ({ baseURL, channel }) => {
  // The default incognito context cannot install apps. An empty path creates
  // a temporary profile, isolated from the user's browser, deleted on close.
  const context = await chromium.launchPersistentContext("", { baseURL, channel, headless: true });
  try {
    const page = await context.newPage();
    await page.goto("/");
    const cdp = await context.newCDPSession(page);
    await cdp.send("Page.enable");
    const { errors } = await cdp.send("Page.getAppManifest");
    expect(errors).toEqual([]);
    const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
    expect(installabilityErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("wybrany motyw działa od pierwszej klatki także na kolejnej stronie", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.addInitScript(() => {
    requestAnimationFrame(function firstFrame() {
      if (!document.body) return requestAnimationFrame(firstFrame);
      window.firstTheme = document.documentElement.dataset.theme;
    });
  });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await page.getByRole("button", { name: "Włącz ciemny motyw" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  for (const path of ["/", "/meble", "/login"]) {
    if (path !== "/") await page.goto(path);
    await expect.poll(() => page.evaluate(() => window.firstTheme)).toBe("dark");
    await expect(page.getByRole("button", { name: "Włącz jasny motyw" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.getByRole("button", { name: "Włącz jasny motyw" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.firstTheme)).toBe("light");
});

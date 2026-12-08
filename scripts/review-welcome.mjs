import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const origin = process.env.REVIEW_URL || 'http://127.0.0.1:3000/meble';
// Keep visual evidence separate from Playwright's automatically cleared results.
const out = '.taste-skill/isofa-review';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const results = [];
try {
  for (const [width, height] of [[1440,900],[1024,768],[820,1180],[768,1024],[390,844],[360,640],[320,640]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const calls = [], errors = [], failures = [];
    page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) calls.push(request.url()); });
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) failures.push({ path: new URL(response.url()).pathname, status: response.status() }); });
    await page.goto(origin);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1700);
    const cta = await page.getByRole('link', { name: 'Porozmawiaj z doradcą', exact: true }).first().boundingBox();
    // Load the lazy photographs before checking or taking full page screenshots.
    for (const section of await page.locator('main > section, footer').all()) {
      await section.scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
    }
    await page.evaluate(() => Promise.all([...document.images].filter(img => img.getClientRects().length > 0).map(img => img.decode())));
    const metrics = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      h1: document.querySelectorAll('h1').length,
      loadedImages: [...document.images].filter(img => img.getClientRects().length > 0).every(img => img.complete && img.naturalWidth > 0),
      manrope: document.fonts.check('16px Manrope', 'Łódź ąęśćńó'),
      escaped: [...document.querySelectorAll('main h1, main h2, main h3, main p, main a, main button, footer h2')].filter(el => {
        const r = el.getBoundingClientRect(); return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1);
      }).map(el => el.textContent.slice(0, 60)),
    }));
    await page.evaluate(() => scrollTo(0,0));
    await page.waitForTimeout(250);
    if ([1440,390,320].includes(width)) {
      await page.screenshot({ path: `${out}/${width}-hero.png` });
      await page.screenshot({ path: `${out}/${width}-full.png`, fullPage: true });
      if (width === 1440) {
        for (const id of ['meble', 'doradca', 'tkaniny']) await page.locator(`#${id}`).screenshot({ path: `${out}/${id}.png` });
      }
    }
    const row = { width, height, ...metrics, ctaAboveFold: Boolean(cta && cta.y + cta.height <= height), apiCalls: calls.length, errors, failures };
    results.push(row);
    console.log(JSON.stringify(row));
    assert.equal(row.overflow, false);
    assert.equal(row.h1, 1);
    assert.equal(row.loadedImages, true);
    assert.equal(row.manrope, true);
    assert.equal(row.ctaAboveFold, true);
    assert.deepEqual(row.escaped, []);
    assert.deepEqual(row.errors, []);
    assert.deepEqual(row.failures, []);
    assert.equal(row.apiCalls, 0);
    await page.close();
  }
  const reduced = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await reduced.goto(origin);
  await reduced.locator('#tkaniny').scrollIntoViewIfNeeded();
  const activeAnimations = await reduced.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
  assert.equal(activeAnimations, 0);
  results.push({ reducedMotion: { activeAnimations } });
  await reduced.close();
  const nojs = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  await nojs.goto(origin);
  const cta = nojs.getByRole('link', { name: 'Porozmawiaj z doradcą', exact: true }).first();
  await cta.click();
  assert.equal(new URL(nojs.url()).pathname, '/login');
  assert.equal(new URL(nojs.url()).searchParams.get('next'), '/?new=1');
  results.push({ noJavaScript: { navigationWorks: true } });
  await nojs.close();
  const keyboard = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await keyboard.goto(origin);
  await keyboard.keyboard.press('Tab');
  const focus = await keyboard.locator(':focus').innerText();
  assert.equal(focus, 'Przejdź do treści');
  results.push({ keyboard: { firstFocus: focus } });
  await keyboard.close();
  await writeFile(`${out}/checks.json`, JSON.stringify(results, null, 2));
  console.log('PASS: responsive layout, images, fonts, no public API calls, reduced motion, no-JS navigation and keyboard.');
} finally { await browser.close(); }

import { chromium, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { WELCOME_ANSWER, WELCOME_QUESTION } from '../lib/welcome-example.ts';

const origin = process.env.REVIEW_URL || 'http://127.0.0.1:3000/';
const startLink = page => page.getByRole('link', { name: 'Zacznij za darmo', exact: true }).first();
// Keep visual evidence separate from Playwright's automatically cleared results.
const out = '.taste-skill/doradca-review';

async function checkExample(page) {
  for (const text of ['Przykład', WELCOME_QUESTION, WELCOME_ANSWER]) {
    const message = page.locator('#start').getByText(text, { exact: true });
    await expect(message).toBeVisible();
    await expect.poll(() => message.evaluate(el =>
      [el, ...el.querySelectorAll('span')].every(node => getComputedStyle(node).opacity !== '0')
    )).toBe(true);
  }
}

// Give IntersectionObserver two frames to start the entrance effects.
const paint = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
));

async function waitForMotion(page) {
  await paint(page);
  await page.waitForFunction(() => !document.getAnimations().some(animation =>
    animation.timeline === document.timeline && animation.playState === 'running' &&
    animation.effect.getComputedTiming().endTime !== Infinity
  ), null, { timeout: 6500 });
}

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
    const cta = await startLink(page).boundingBox();
    const photo = page.locator('#start img[src="/isofa/sofa-125.webp"]');
    await photo.evaluate(image => image.decode());
    await expect(page.locator('#start figure figcaption').getByText('125 cm', { exact: true })).toBeVisible();
    const example = page.locator('#start figure[aria-label]');
    if (await example.evaluate(node => node.getBoundingClientRect().bottom > innerHeight)) {
      await example.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await expect(example).not.toHaveAttribute('data-waiting');
    }
    await waitForMotion(page);
    await checkExample(page);
    // Let every section enter the viewport before measuring the final layout.
    for (const section of await page.locator('main > section, footer').all()) {
      await section.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await paint(page);
    }
    await waitForMotion(page);
    const metrics = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > innerWidth,
      h1: document.querySelectorAll('h1').length,
      manrope: document.fonts.check('16px Manrope', 'Łódź ąęśćńó'),
      escaped: [...document.querySelectorAll('main h1, main h2, main h3, main p, main a, main button, summary, footer a')].filter(el => {
        const r = el.getBoundingClientRect(); return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1);
      }).map(el => el.textContent.slice(0, 60)),
    }));
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await waitForMotion(page);
    if (width > 900) {
      const image = await photo.boundingBox();
      const bubble = await example.boundingBox();
      assert.ok(bubble.y + bubble.height < image.y + image.height * .398, 'Dymek zasłania twarz na zdjęciu');
    }
    if ([1440,390,360,320].includes(width)) {
      await page.screenshot({ path: `${out}/${width}-hero.png` });
      await page.screenshot({ path: `${out}/${width}-full.png`, fullPage: true });
      if (width === 1440) {
        for (const section of await page.locator('main > section').all()) {
          await section.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await waitForMotion(page);
          await section.screenshot({ path: `${out}/${await section.getAttribute('id')}.png` });
        }
        const replay = page.getByRole('button', { name: 'Odtwórz przykład ponownie' });
        await replay.press('Enter');
        await expect.poll(() => page.locator('#start figure p span').evaluateAll(chars => {
          const opacity = chars.map(char => getComputedStyle(char).opacity);
          return opacity.includes('1') && opacity.includes('0');
        })).toBe(true);
        await waitForMotion(page);
        await checkExample(page);
      }
    }
    const row = { width, height, ...metrics, ctaAboveFold: Boolean(cta && cta.y + cta.height <= height), apiCalls: calls.length, errors, failures };
    results.push(row);
    console.log(JSON.stringify(row));
    assert.equal(row.overflow, false);
    assert.equal(row.h1, 1);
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
  await checkExample(reduced);
  await expect(reduced.getByRole('button', { name: 'Odtwórz przykład ponownie' })).toHaveCount(0);
  await reduced.locator('#pytania').scrollIntoViewIfNeeded();
  const activeAnimations = await reduced.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
  assert.equal(activeAnimations, 0);
  results.push({ reducedMotion: { activeAnimations } });
  await reduced.close();
  const nojs = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  await nojs.goto(origin);
  await checkExample(nojs);
  await startLink(nojs).click();
  assert.equal(new URL(nojs.url()).pathname, '/login');
  assert.equal(new URL(nojs.url()).searchParams.get('next'), '/?new=1');
  results.push({ noJavaScript: { exampleVisible: true, navigationWorks: true } });
  await nojs.close();
  const keyboard = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await keyboard.goto(origin);
  await keyboard.keyboard.press('Tab');
  const focus = await keyboard.locator(':focus').innerText();
  assert.equal(focus, 'Przejdź do treści');
  const fabrics = keyboard.locator('#mozliwosci fieldset');
  const radios = fabrics.getByRole('radio');
  const caption = fabrics.locator('output');
  const names = ['MAYA 15, różowy', 'MAYA 21, szary', 'MAYA 06, musztardowy', 'MAYA 07, zielony', 'MAYA 09, granatowy'];
  await expect(radios).toHaveCount(names.length);
  await expect(caption).toBeVisible();
  for (const [index, name] of names.entries()) {
    const radio = radios.nth(index);
    await expect(radio).toHaveAccessibleName(name);
    if (index === 1) await fabrics.locator('label').nth(index).click();
    if (index > 1) await radios.nth(index - 1).press('ArrowRight');
    await expect(radio).toBeChecked();
    await expect(caption).toHaveText(name.replace(', ', ' · '), { useInnerText: true });
  }
  const faq = keyboard.locator('#pytania details').first();
  await faq.locator('summary').press('Enter');
  await expect(faq).toHaveJSProperty('open', true);
  results.push({ keyboard: { firstFocus: focus, faqOpens: true, colourChanges: true, replayWorks: true } });
  await keyboard.close();
  await writeFile(`${out}/checks.json`, JSON.stringify(results, null, 2));
  console.log('PASS: responsive layout, example, fonts, no public API calls, reduced motion, no-JS navigation and keyboard.');
} finally { await browser.close(); }

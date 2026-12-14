#!/usr/bin/env node
/*
 * capture-baltistan.mjs: takes Baltistan Vista screenshots for the portfolio.
 *
 *   cd tools && npm install
 *   node capture-baltistan.mjs [baseUrl] [--headed]      (default baseUrl: http://localhost:3000)
 *
 * Point it at the live site, or at a local `npm run dev` of the Baltistan Vista project
 * started WITHOUT .env.local (it then runs on its own seed data, no Firebase).
 *
 * Safety: every Firebase / Google backend and analytics request is blocked in the browser,
 * and only public pages are opened (no sign-in, no bookings).
 *
 * Output: ../assets/baltistan-vista/<name>.webp (2880×1800) and <name>-1440.webp.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROUTES = [
  { path: '/', name: 'home', label: 'Home page' },
  { path: '/tours', name: 'tours', label: 'Tours & treks' },
  { path: '/tours/skardu-special-tour', name: 'tour', label: 'Tour details' },
  { path: '/book', name: 'book', label: 'Booking' },
];

const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith('--')) || 'http://localhost:3000').replace(/\/$/, '');
const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '..', 'assets', 'baltistan-vista');

const BLOCKED = /(firebaseio\.com|firebaseapp\.com|firebasestorage|firestore\.googleapis\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebaseinstallations\.googleapis\.com|google-analytics\.com|googletagmanager\.com)/i;
// hide the Next.js dev indicator and any toast
const CSS = 'nextjs-portal{display:none!important}[class*="toast" i]{display:none!important}';

const launchOpts = { headless: !args.includes('--headed') };
let browser;
try { browser = await chromium.launch(launchOpts); }
catch { browser = await chromium.launch({ ...launchOpts, channel: 'chrome' }); }

const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await context.route('**/*', (route) => (BLOCKED.test(route.request().url()) ? route.abort() : route.continue()));

const shots = {};
for (const r of ROUTES) {
  process.stdout.write(`Capturing ${r.label} (${r.path})… `);
  const page = await context.newPage();
  await page.goto(base + r.path, { waitUntil: 'load', timeout: 120000 });
  await page.addStyleTag({ content: CSS });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2500); // hero slider / fade-ins settle
  await page.evaluate(() => window.scrollTo(0, 0));
  shots[r.name] = await page.screenshot({ type: 'png' });
  await page.close();
  console.log('ok');
}

// encode WebP with Chromium's canvas (no extra dependency)
const tool = await context.newPage();
await tool.setContent('<!doctype html><html><body></body></html>');
fs.mkdirSync(outDir, { recursive: true });
for (const [name, buf] of Object.entries(shots)) {
  const out = await tool.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const enc = (w) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = Math.round(img.height * (w / img.width));
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/webp', 0.8).split(',')[1];
    };
    return { full: enc(img.width), half: enc(1440) };
  }, 'data:image/png;base64,' + buf.toString('base64'));
  fs.writeFileSync(path.join(outDir, name + '.webp'), Buffer.from(out.full, 'base64'));
  fs.writeFileSync(path.join(outDir, name + '-1440.webp'), Buffer.from(out.half, 'base64'));
  console.log('Saved baltistan-vista/' + name + '.webp + -1440.webp');
}

await browser.close();
console.log('\nDone. Files are in ' + outDir);

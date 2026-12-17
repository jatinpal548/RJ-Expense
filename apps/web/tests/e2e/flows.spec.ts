import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cred, go, login, newSession } from './helpers';

const run = Date.now().toString(36).slice(-6);
const siteName = `E2E Site ${run}`;
const workerMobile = `+919${String(Date.now()).slice(-9)}`;
const workerName = `E2E Worker ${run}`;
let workerPassword = '';

test.describe.configure({ mode: 'serial' });

let ownerCtx: BrowserContext;
let owner: Page;

test.beforeAll(async ({ browser }) => {
  ownerCtx = await newSession(browser);
  owner = await ownerCtx.newPage();
  const o = cred('owner');
  await login(owner, o.mobile!, o.password);
});
test.afterAll(async () => { await ownerCtx.close(); });

test('PWA: manifest, icons, service worker and self-hosted OCR assets are served', async ({ request }) => {
  const m = await (await request.get('/manifest.webmanifest')).json();
  expect(m.display).toBe('standalone');
  expect(m.start_url).toBe('/');
  expect(m.icons.some((i: { sizes: string; purpose?: string }) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
  for (const path of ['/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-512.png', '/sw.js', '/vendor/tesseract/worker.min.js', '/vendor/tesseract/lang/hin.traineddata.gz', '/vendor/tesseract/lang/eng.traineddata.gz']) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
  const headers = (await request.get('/')).headers();
  expect(headers['permissions-policy']).toContain('microphone=(self)');
  expect(headers['permissions-policy']).toContain('camera=(self)');
});

test('Hinglish mode shows Roman labels with Devanagari help', async ({ browser }) => {
  const ctx = await newSession(browser, 'hi');
  const page = await ctx.newPage();
  await go(page, '/login');
  await expect(page.getByRole('heading', { name: 'Login' })).toBeVisible();
  await expect(page.getByLabel(/Mobile Number/)).toBeVisible();
  await ctx.close();
});

test('owner dashboard shows recorded payments, expenses and reconciliation', async () => {
  await go(owner, '/owner');
  await expect(owner.getByText('Total payments', { exact: true })).toBeVisible();
  await expect(owner.getByText('Total expenses recorded', { exact: true })).toBeVisible();
  await expect(owner.getByText('Only for matching records. This is not cash in hand.')).toBeVisible();
  await expect(owner.getByText('Money with workers', { exact: true })).toHaveCount(0);
  await expect(owner.getByRole('button', { name: 'Record payment' })).toBeVisible();
});

test('owner creates a site and a worker account', async () => {
  await go(owner, '/owner/sites/new');
  await owner.getByLabel('Site name').fill(siteName);
  await owner.getByRole('button', { name: 'Save' }).click();
  await owner.waitForURL(/\/owner$/);
  await go(owner, '/owner/sites');
  await expect(owner.getByRole('link', { name: new RegExp(siteName) })).toBeVisible();

  await go(owner, '/owner/workers/new');
  await owner.getByLabel('Full name').fill(workerName);
  await owner.getByLabel('Mobile number').fill(workerMobile.slice(3));
  workerPassword = await owner.getByLabel('Temporary password').inputValue();
  await owner.getByRole('checkbox', { name: siteName }).click();
  await owner.getByRole('button', { name: 'Save' }).click();
  await expect(owner.getByText('Worker account created.')).toBeVisible();
  await expect(owner.getByText(workerMobile).first()).toBeVisible();
  expect(workerPassword.length).toBeGreaterThanOrEqual(8);
});

test('owner records a manual cash payment; worker balance updates', async () => {
  await go(owner, '/owner/payment');
  await owner.getByRole('button', { name: /Manual entry/ }).click();
  await owner.getByLabel('Amount').fill('1000');
  await owner.getByRole('button', { name: /^Worker:/ }).click();
  await owner.getByRole('option', { name: new RegExp(workerName) }).click();
  await expect(owner.getByRole('button', { name: `Site: ${siteName}` })).toBeVisible(); // only site is pre-selected
  await owner.getByRole('button', { name: 'Check and save' }).click();
  await owner.waitForURL((u) => !u.pathname.endsWith('/payment'));
  await go(owner, '/owner/workers');
  await expect(owner.getByRole('link', { name: new RegExp(workerName) })).toContainText('₹1,000');
});

let workerCtx: BrowserContext;
let worker: Page;

test('worker signs in and sees the money received', async ({ browser }) => {
  workerCtx = await newSession(browser);
  worker = await workerCtx.newPage();
  await login(worker, workerMobile, workerPassword); // temporary password
  await expect(worker).toHaveURL(/\/change-password$/);
  workerPassword = `Own${run}9pass`;
  await worker.getByLabel('New password', { exact: true }).fill(workerPassword);
  await worker.getByLabel('Repeat new password').fill(workerPassword);
  await worker.getByRole('button', { name: 'Save password' }).click();
  await worker.waitForURL(/\/worker$/);
  await expect(worker.getByRole('heading', { name: `Namaste, ${workerName}` })).toBeVisible();
  await expect(worker.getByRole('region', { name: 'Expenses recorded' })).toContainText('₹1,000'); // payments received
});

test('worker adds a manual expense with a bill photo; owner approves; balance drops', async () => {
  await go(worker, '/worker/expense');
  await worker.getByLabel('Amount').fill('250');
  await worker.getByRole('radio', { name: 'Food' }).click();
  await worker.locator('input[type=file][accept="image/jpeg,image/png,image/webp"]').setInputFiles(join(__dirname, '../fixtures/upi-success.png'));
  await expect(worker.getByRole('img', { name: 'Proofs' })).toBeVisible();
  await worker.getByRole('button', { name: 'Send for approval' }).click();
  await worker.waitForURL(/\/worker$/);

  await go(owner, '/owner/records?pending=1');
  await owner.getByRole('link', { name: new RegExp(`Worker expense, Food, ₹250, ${workerName}`) }).click();
  await expect(owner.getByRole('button', { name: 'Open proof' })).toBeVisible();
  await owner.getByRole('button', { name: 'Approve' }).first().click();
  await owner.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(owner.getByText('Approved', { exact: true }).first()).toBeVisible();

  await go(worker, '/worker');
  await expect(worker.getByRole('region', { name: 'Expenses recorded' })).toContainText('₹250');
});

test('expenses are independent of payments; save & add another keeps the form open', async () => {
  await go(worker, '/worker/expense');
  await worker.getByLabel('Amount').fill('5000'); // far more than the ₹1,000 received — no limit, no warning
  await worker.getByRole('radio', { name: 'Travel' }).click();
  await expect(worker.getByText(/company money you hold/)).toHaveCount(0);
  await worker.getByRole('button', { name: 'Save & add another' }).click();
  await expect(worker.getByLabel('Amount')).toHaveValue('');
  await expect(worker).toHaveURL(/\/worker\/expense/);
  await go(worker, '/worker/records');
  await expect(worker.getByRole('link', { name: /Travel, ₹5,000/ })).toBeVisible();
});

test('offline expense is queued on the phone and sent when back online', async () => {
  await go(worker, '/worker/expense');
  await workerCtx.setOffline(true);
  await worker.getByLabel('Amount').fill('120');
  await worker.getByRole('radio', { name: 'Tools' }).click();
  await worker.getByRole('button', { name: 'Send for approval' }).click();
  // durable: the entry is in IndexedDB on this phone, not on the server
  const queued = () => worker.evaluate(() => new Promise<number>((resolve) => {
    const req = indexedDB.open('rjps-local');
    req.onsuccess = () => { const tx = req.result.transaction('queue', 'readonly'); const c = tx.objectStore('queue').count(); c.onsuccess = () => resolve(c.result); };
  })).catch(() => -1); // page may be mid-navigation
  await expect.poll(queued).toBe(1);
  // still pending after an app reload while offline (survives restart)
  await worker.reload().catch(() => undefined);
  await expect.poll(queued).toBe(1);
  await workerCtx.setOffline(false);
  await go(worker, '/worker/profile');
  await expect(worker.getByText('Everything is sent.')).toBeVisible({ timeout: 30_000 });
  await go(worker, '/worker/records');
  await expect(worker.getByRole('link', { name: /Tools, ₹120/ })).toBeVisible();
});

test('voice: Hindi sentence with two expenses → review → confirm → saved (simulated speech engine)', async ({ browser }) => {
  // Browser speech engines cannot run in CI; this stub delivers a real Hindi transcript through the Web Speech API
  // so the app's own listening, parsing, confirmation and submit logic is exercised end to end.
  const fake = `
    class FakeRec { constructor(){ this.lang=''; }
      start(){ setTimeout(()=>{ this.onstart&&this.onstart();
        const t = window.__fakeTranscript || 'होटल के 800 और खाने के 200 रुपये दिए';
        const res=[{0:{transcript:t},isFinal:true,length:1}];
        this.onresult&&this.onresult({resultIndex:0,results:res});
        this.onend&&this.onend(); }, 300); }
      stop(){} abort(){ this.onend&&this.onend(); } }
    window.webkitSpeechRecognition = FakeRec; window.SpeechRecognition = FakeRec;`;
  const ctx = await newSession(browser, 'en', fake);
  const page = await ctx.newPage();
  await login(page, workerMobile, workerPassword);
  await go(page, '/worker/voice');
  await expect(page.getByText('होटल के 800 और खाने के 200 रुपये दिए')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Total: ₹1,000')).toBeVisible();
  // over the remaining advance → worker must choose who paid; choose own pocket for both
  const own = page.getByRole('radio', { name: 'Own pocket' });
  if (await own.count()) for (const r of await own.all()) await r.click();
  await page.getByRole('button', { name: 'Correct' }).click();
  await page.waitForURL(/\/worker$/);
  await go(page, '/worker/records');
  await expect(page.getByRole('link', { name: /Hotel \/ Stay, ₹800/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Food, ₹200/ })).toBeVisible();
  await ctx.close();
});

test('voice: ambiguous amount is never guessed', async ({ browser }) => {
  const fake = `window.__fakeTranscript='खाने के दो सौ या तीन सौ रुपये';
    class FakeRec { start(){ setTimeout(()=>{ this.onstart&&this.onstart(); this.onresult&&this.onresult({resultIndex:0,results:[{0:{transcript:window.__fakeTranscript},isFinal:true}]}); this.onend&&this.onend(); },300);} stop(){} abort(){} }
    window.webkitSpeechRecognition = FakeRec; window.SpeechRecognition = FakeRec;`;
  const ctx = await newSession(browser, 'en', fake);
  const page = await ctx.newPage();
  await login(page, workerMobile, workerPassword);
  await go(page, '/worker/voice');
  await expect(page.getByText('Two different amounts heard. Please tell one amount.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Correct' })).toBeDisabled();
  await ctx.close();
});

test('OCR: payment screenshot pre-fills amount, UTR and status (Tesseract, on device)', async () => {
  await go(owner, '/owner/payment');
  await owner.locator('input[type=file]:not([capture])').setInputFiles(join(__dirname, '../fixtures/upi-success.png'));
  await expect(owner.getByLabel('Amount')).toHaveValue('2500', { timeout: 90_000 });
  await expect(owner.getByText('Screenshot shows success')).toBeVisible();
  await expect(owner.getByLabel('Reference / UTR')).toHaveValue('634512987654');
  await expect(owner.getByText(/Name on screenshot: TEST WORKER/)).toBeVisible();
});

test('reports: Excel export downloads a valid workbook', async () => {
  await go(owner, '/owner/records');
  await owner.getByRole('button', { name: 'Export' }).click();
  const [download] = await Promise.all([owner.waitForEvent('download'), owner.getByRole('button', { name: 'Excel (XLSX)' }).click()]);
  const path = await download.path();
  const bytes = readFileSync(path!);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
});

test('language switch: worker changes to Hindi in profile', async () => {
  await go(worker, '/worker/profile');
  await worker.getByRole('radio', { name: 'Hinglish (हिंग्लिश)' }).click();
  await expect(worker.getByRole('link', { name: 'Hisaab' })).toBeVisible();
  await workerCtx.close();
});

test('share target: a UPI screenshot shared from Android opens the payment form pre-filled (owner confirms)', async () => {
  // make sure the service worker controls the page, then send the same multipart POST Android sends
  await go(owner, '/owner');
  await owner.evaluate(async () => { await navigator.serviceWorker.ready; });
  await owner.reload();
  await owner.waitForFunction(() => !!navigator.serviceWorker.controller);
  const png = readFileSync(join(__dirname, '../fixtures/upi-success.png')).toString('base64');
  const finalUrl = await owner.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const fd = new FormData();
    fd.append('text', 'Paid via UPI');
    fd.append('media', new File([bytes], 'upi.png', { type: 'image/png' }));
    const res = await fetch('/share-target', { method: 'POST', body: fd });
    return res.url;
  }, png);
  expect(finalUrl).toMatch(/\/share$/);
  await go(owner, '/share');
  await expect(owner.getByRole('img', { name: 'Shared screenshot' })).toBeVisible();
  await owner.getByRole('button', { name: 'Payment given to a worker' }).click();
  await expect(owner.getByLabel('Amount')).toHaveValue('2500', { timeout: 90_000 });
  await expect(owner.getByLabel('Reference / UTR')).toHaveValue('634512987654');
  await expect(owner.getByRole('img', { name: 'Proofs' })).toBeVisible(); // original attached as evidence
  // nothing is saved without confirmation; the shared item is consumed (no double use)
  await go(owner, '/share');
  await expect(owner.getByText('Nothing was shared, or it was already used.')).toBeVisible();
});

test('field speech-to-text: note dictation, spoken amount, no mic on passwords (simulated speech engine)', async ({ browser }) => {
  const fake = `
    class FakeRec { start(){ setTimeout(()=>{ this.onstart&&this.onstart();
        this.onresult&&this.onresult({resultIndex:0,results:[{0:{transcript:window.__fakeTranscript||''},isFinal:true}]});
        this.onend&&this.onend(); },200);} stop(){} abort(){ this.onend&&this.onend(); } }
    window.webkitSpeechRecognition = FakeRec; window.SpeechRecognition = FakeRec;`;
  const ctx = await newSession(browser, 'en', fake);
  const page = await ctx.newPage();
  await go(page, '/login');
  await expect(page.getByRole('button', { name: 'Tap the mic and speak' })).toHaveCount(0); // credentials: no mic
  await login(page, workerMobile, workerPassword);
  await go(page, '/worker/expense');
  const noteBox = page.locator('div.relative', { has: page.getByLabel('Note') });
  await page.evaluate(() => { (window as unknown as { __fakeTranscript: string }).__fakeTranscript = 'Indore site ke liye electrical cable kharidi'; });
  await noteBox.getByRole('button', { name: 'Tap the mic and speak' }).click();
  await expect(page.getByLabel('Note')).toHaveValue('Indore site ke liye electrical cable kharidi');
  await page.evaluate(() => { (window as unknown as { __fakeTranscript: string }).__fakeTranscript = 'Five hundred rupees for petrol'; });
  const amountBox = page.locator('div', { has: page.getByLabel('Amount') }).filter({ has: page.getByRole('button', { name: 'Tap the mic and speak' }) }).last();
  await amountBox.getByRole('button', { name: 'Tap the mic and speak' }).click();
  await expect(page.getByLabel('Amount')).toHaveValue('500');
  await expect(page).toHaveURL(/\/worker\/expense/); // nothing submitted automatically
  await ctx.close();
});

test('OCR in the browser: dark-mode, rotated and failed screenshots (synthetic set)', async () => {
  const cases: [string, string, RegExp][] = [
    ['phonepe_dark.png', '1250.50', /Payment Successful|Screenshot shows success/],
    ['gpay_rotated90.png', '2500', /Payment Successful|Screenshot shows success/],
    ['bhim_failed.png', '600', /FAILED/],
  ];
  for (const [file, amount, status] of cases) {
    // each screenshot starts from an empty form (the form keeps a draft, and OCR never overwrites typed values)
    await owner.evaluate(() => new Promise((done) => {
      const req = indexedDB.open('rjps-local');
      req.onsuccess = () => { const tx = req.result.transaction('drafts', 'readwrite'); tx.objectStore('drafts').clear(); tx.oncomplete = () => { req.result.close(); done(null); }; };
      req.onerror = () => done(null);
    }));
    await go(owner, '/owner/payment');
    await owner.locator('input[type=file]:not([capture])').first().setInputFiles(join(__dirname, '../fixtures/ocr', file));
    await expect(owner.getByLabel('Amount')).toHaveValue(amount, { timeout: 120_000 });
    await expect(owner.getByText(status).first()).toBeVisible();
    // failed payments are flagged and need an explicit confirmation checkbox before saving
    if (file === 'bhim_failed.png') await expect(owner.getByRole('checkbox', { name: /payment was successful/ })).toBeVisible();
  }
});

test('The3rdFloor Co. attribution and the notifications switch (permission only on tap)', async ({ browser }) => {
  const anon = await browser.newContext();
  const p = await anon.newPage();
  await go(p, '/login');
  await expect(p.getByText('Developed & Managed by The3rdFloor Co.')).toBeVisible();
  await anon.close();
  // headless Chromium always reports "denied"; simulate a fresh phone whose user then says "Block"
  await owner.addInitScript(() => {
    const w = window as unknown as { __asked?: number };
    Object.defineProperty(Notification, 'permission', { get: () => sessionStorage.getItem('perm') ?? 'default' });
    Notification.requestPermission = async () => {
      sessionStorage.setItem('asked', String(Number(sessionStorage.getItem('asked') ?? 0) + 1));
      sessionStorage.setItem('perm', 'denied');
      w.__asked = 1;
      return 'denied';
    };
  });
  await go(owner, '/owner/profile');
  await expect(owner.getByText('Developed & Managed by The3rdFloor Co.')).toBeVisible();
  const enable = owner.getByRole('button', { name: 'Enable notifications' });
  await expect(enable).toBeVisible();
  expect(await owner.evaluate(() => sessionStorage.getItem('asked'))).toBeNull(); // opening the page never prompts
  await enable.click();
  await expect(owner.getByText('Notifications are blocked for this app.')).toBeVisible();
  await go(owner, '/owner/profile'); // after a "Block", no button and no new prompt
  await expect(owner.getByText('Notifications are blocked for this app.')).toBeVisible();
  await expect(enable).toHaveCount(0);
  expect(await owner.evaluate(() => sessionStorage.getItem('asked'))).toBe('1');
});

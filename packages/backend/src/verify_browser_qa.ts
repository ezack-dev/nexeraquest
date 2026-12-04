import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createApp } from './app.js';
import { prisma } from './prisma.js';
import { ensureInitialSeed } from './seedCore.js';

process.env.NODE_ENV = 'test';

function resolveBrowserExecutable(): string {
  const candidates = [
    process.env.PLAYWRIGHT_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean) as string[];

  for (const exe of candidates) {
    if (fs.existsSync(exe)) {
      return exe;
    }
  }
  throw new Error('No local Chrome or Edge binary found for Playwright QA.');
}

async function assertNoHorizontalOverflow(page: import('playwright-core').Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth + 1,
    `${label}: horizontal overflow detected (scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth})`
  );
}

async function resetDbForQa() {
  await prisma.platformSettings.deleteMany();
  await prisma.auditEvent.deleteMany();
  await prisma.fraudCase.deleteMany();
  await prisma.trustEvent.deleteMany();
  await prisma.withdrawal.deleteMany();
  await prisma.ledgerEntry.deleteMany();
  await prisma.proof.deleteMany();
  await prisma.taskInstance.deleteMany();
  await prisma.campaign.deleteMany();
  await prisma.balanceAccount.deleteMany();
  await prisma.project.deleteMany();
  await prisma.user.deleteMany();
}

async function runBrowserQa() {
  const distIndex = path.resolve(process.cwd(), 'packages/client/dist/index.html');
  assert.ok(fs.existsSync(distIndex), `Client build missing at ${distIndex}. Run build first.`);

  const prevDemoAuth = process.env.ENABLE_DEMO_AUTH;
  const prevDemoSeed = process.env.ENABLE_DEMO_SEED;
  const prevPasscode = process.env.ADMIN_PASSCODE;
  const prevSessionSecret = process.env.SESSION_SECRET;
  const prevBotToken = process.env.TELEGRAM_BOT_TOKEN;

  process.env.ENABLE_DEMO_AUTH = 'true';
  process.env.ENABLE_DEMO_SEED = 'true';
  process.env.ADMIN_PASSCODE = 'qa_admin_passcode_99';
  process.env.SESSION_SECRET = 'qa_browser_session_secret';
  process.env.TELEGRAM_BOT_TOKEN = '';

  await resetDbForQa();
  await ensureInitialSeed();

  const app = createApp({ serveClient: true });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const executablePath = resolveBrowserExecutable();
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  const runtimeErrors: string[] = [];

  try {
    console.log(`\n🌐 Running Automated Playwright QA (${baseUrl}) using ${path.basename(executablePath)}\n`);

    // -------------------------------------------------------------------------
    // 1. Mobile Telegram Mini App Viewport (360 x 780)
    // -------------------------------------------------------------------------
    const mobileContext = await browser.newContext({
      viewport: { width: 360, height: 780 },
      isMobile: true,
    });
    const page = await mobileContext.newPage();
    page.on('pageerror', (err) => runtimeErrors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') runtimeErrors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 500) runtimeErrors.push(`HTTP ${res.status()} on ${res.url()}`);
    });

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Quest Board' }).waitFor();
    await assertNoHorizontalOverflow(page, 'Mobile Discover');

    // Navbar Wallet Pill navigates directly to Wallet tab
    await page.getByRole('button', { name: 'Open Treasury Wallet' }).click();
    await page.getByRole('heading', { name: 'Treasury Wallet' }).waitFor();
    await assertNoHorizontalOverflow(page, 'Mobile Wallet (via Navbar Pill)');

    // Check Profile tab & Verify Bio Code UI
    await page.getByRole('navigation', { name: 'Contributor navigation' }).getByRole('button', { name: 'Profile' }).click();
    await page.getByRole('heading', { name: 'Reputation Passport' }).waitFor();
    await page.locator('#profile-x-handle').fill('@qa_sample_user');
    await page.getByRole('button', { name: /Link X|Update/ }).click();
    await page.getByRole('button', { name: 'Verify Bio Code' }).waitFor();
    await assertNoHorizontalOverflow(page, 'Mobile Profile');

    // Switch to Admin preview account to exercise Sponsor Studio + Admin Ops
    await page.locator('header button[aria-haspopup="menu"]').click();
    await page.getByRole('menuitem', { name: /@admin_preview/ }).click();
    await page.getByRole('navigation', { name: 'Mobile workspace surface' }).waitFor();
    await assertNoHorizontalOverflow(page, 'Mobile Admin Navbar Dock');

    // Navigate to Sponsors surface
    await page.getByRole('navigation', { name: 'Mobile workspace surface' }).getByRole('button', { name: 'Sponsors' }).click();
    await page.getByRole('heading', { name: 'Sponsor Dashboard' }).waitFor();
    assert.equal(await page.locator('#project-selector').count(), 0, 'Sponsor dropdown should stay removed');
    await assertNoHorizontalOverflow(page, 'Mobile Sponsor Dashboard');

    // Launch manual campaign with preset banner, multi-category, and multi-proof
    await page.getByRole('button', { name: 'New Campaign' }).click();
    await page.getByRole('button', { name: 'Cyber Grid' }).click();
    await page.locator('#camp-sponsor-name').fill('QA Browser Protocol');
    await page.locator('#camp-title').fill('QA Automated Multi Quest');
    await page.locator('#camp-description').fill('Verify preset banners, multi-select, edit & delete end to end');
    await page.getByRole('group', { name: 'Select one or more campaign categories' }).getByRole('button', { name: 'Social (X)' }).click();
    await page.getByRole('group', { name: 'Select one or more verification methods' }).getByRole('button', { name: /Screenshot Proof/ }).click();
    await page.locator('#camp-instructions').fill('1. Complete task\n2. Verify or upload screenshot');
    await page.getByRole('button', { name: /Fund Escrow & Launch/ }).click();

    await page.getByRole('heading', { name: 'QA Automated Multi Quest' }).first().waitFor();

    // Edit newly created campaign
    const qaCard = page.locator('div.md\\:hidden > div', { hasText: 'QA Automated Multi Quest' }).first();
    await qaCard.getByRole('button', { name: 'Edit' }).click();
    await page.getByRole('heading', { name: 'Edit Campaign' }).waitFor();
    assert.equal(await page.locator('#camp-reward').isDisabled(), true, 'Escrow reward must be locked in edit mode');
    await page.locator('#camp-title').fill('QA Edited Multi Quest');
    await page.getByRole('button', { name: 'Save Campaign Changes' }).click();
    await page.getByRole('heading', { name: 'QA Edited Multi Quest' }).first().waitFor();

    // Verify in Discover tab & check multi-verification picker inside QuestModal
    await page.getByRole('navigation', { name: 'Mobile workspace surface' }).getByRole('button', { name: 'Quests' }).click();
    await page.getByRole('navigation', { name: 'Contributor navigation' }).getByRole('button', { name: 'Discover' }).click();
    const discoverCard = page.locator('button', { hasText: 'QA Edited Multi Quest' }).first();
    await discoverCard.waitFor();
    await discoverCard.click();
    await page.getByRole('button', { name: 'Start Quest' }).click();
    await page.getByText('Choose Verification Method').waitFor();
    await page.getByRole('button', { name: 'Screenshot Proof' }).click();
    await page.getByText('Upload Screenshot Proof').waitFor();
    await page.getByRole('button', { name: 'Close quest modal' }).click();

    // Delete campaign permanently from Sponsor Dashboard and confirm gone from Discover
    await page.getByRole('navigation', { name: 'Mobile workspace surface' }).getByRole('button', { name: 'Sponsors' }).click();
    const editedMobileCard = page.locator('div.md\\:hidden > div', { hasText: 'QA Edited Multi Quest' }).first();
    await editedMobileCard.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Confirm Delete' }).click();
    await editedMobileCard.waitFor({ state: 'detached' });
    await page.getByText(/removed/i).first().waitFor();
    assert.equal(await page.locator('h3', { hasText: 'QA Edited Multi Quest' }).count(), 0);

    // Check Admin Ops mobile tabs
    await page.getByRole('navigation', { name: 'Mobile workspace surface' }).getByRole('button', { name: 'Admin' }).click();
    await page.getByRole('heading', { name: 'Operations Console' }).waitFor();
    await assertNoHorizontalOverflow(page, 'Mobile Admin Console');

    console.log('✅ BROWSER-MOBILE (360x780): All pages, Wallet pill, Preset Banners, Multi-Select, Edit & Delete passed.');
    await mobileContext.close();

    // -------------------------------------------------------------------------
    // 2. Desktop Viewport (1280 x 800) - Container Alignment Verification
    // -------------------------------------------------------------------------
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const dPage = await desktopContext.newPage();
    dPage.on('pageerror', (err) => runtimeErrors.push(`desktop pageerror: ${err.message}`));

    await dPage.goto(baseUrl, { waitUntil: 'networkidle' });
    await dPage.locator('header button[aria-haspopup="menu"]').click();
    await dPage.getByRole('menuitem', { name: /@admin_preview/ }).click();

    for (const surfaceTest of [
      { navLabel: 'Quest App', heading: 'Quest Board' },
      { navLabel: 'Campaigns', heading: 'Sponsor Dashboard' },
      { navLabel: 'Admin Ops', heading: 'Operations Console' },
    ]) {
      await dPage.getByRole('navigation', { name: 'Workspace surface' }).getByRole('button', { name: surfaceTest.navLabel }).click();
      await dPage.getByRole('heading', { name: surfaceTest.heading }).waitFor();
      await assertNoHorizontalOverflow(dPage, `Desktop ${surfaceTest.heading}`);

      const headerBox = await dPage.locator('header > div').boundingBox();
      const mainBox = await dPage.locator('main > div').first().boundingBox();
      assert.ok(headerBox && mainBox, 'Missing layout boxes');
      assert.ok(
        Math.abs(headerBox.x - mainBox.x) <= 2,
        `${surfaceTest.heading} left edge misaligned: header=${headerBox.x}, main=${mainBox.x}`
      );
      assert.ok(
        Math.abs((headerBox.x + headerBox.width) - (mainBox.x + mainBox.width)) <= 2,
        `${surfaceTest.heading} right edge misaligned: headerRight=${headerBox.x + headerBox.width}, mainRight=${mainBox.x + mainBox.width}`
      );
    }

    assert.equal(runtimeErrors.length, 0, `Runtime browser errors detected:\n${runtimeErrors.join('\n')}`);
    console.log('✅ BROWSER-DESKTOP (1280x800): Unified max-w-6xl alignment & zero console errors passed.\n');
    await desktopContext.close();
  } finally {
    await browser.close();
    server.close();
    await resetDbForQa();
    await prisma.$disconnect();

    if (prevDemoAuth === undefined) delete process.env.ENABLE_DEMO_AUTH;
    else process.env.ENABLE_DEMO_AUTH = prevDemoAuth;
    if (prevDemoSeed === undefined) delete process.env.ENABLE_DEMO_SEED;
    else process.env.ENABLE_DEMO_SEED = prevDemoSeed;
    if (prevPasscode === undefined) delete process.env.ADMIN_PASSCODE;
    else process.env.ADMIN_PASSCODE = prevPasscode;
    if (prevSessionSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSessionSecret;
    if (prevBotToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prevBotToken;
  }
}

runBrowserQa().catch((err) => {
  console.error('❌ Browser QA failed:', err);
  process.exit(1);
});

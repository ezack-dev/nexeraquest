import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from './app.js';
import { prisma } from './prisma.js';
import { LedgerService } from './services/ledgerService.js';
import { TelegramBotService } from './services/telegramBot.js';
import { XVerificationService } from './services/xVerificationService.js';
import { ensureInitialSeed } from './seedCore.js';

process.env.NODE_ENV = 'test';

async function apiCall(
  baseUrl: string,
  path: string,
  method = 'GET',
  body?: any,
  token?: string
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

function buildTelegramInitData(botToken: string, userObj: any): string {
  const params = new URLSearchParams();
  params.set('auth_date', Math.floor(Date.now() / 1000).toString());
  params.set('query_id', 'AAHdF6IQAAAAAN0XohDhrOrc');
  params.set('user', JSON.stringify(userObj));

  const arr: string[] = [];
  params.sort();
  params.forEach((v, k) => arr.push(`${k}=${v}`));
  const dataCheckString = arr.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

async function resetDb() {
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

async function runTestPlan() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  console.log(`\n🧪 Starting Full Master Test Plan Verification on ${baseUrl}\n`);

  const origVerifyMembership = TelegramBotService.verifyChannelMembership;
  const origNotifyAdmins = TelegramBotService.notifyAdmins;
  const origVerifyBio = XVerificationService.verifyBioContainsCode;
  const prevPasscode = process.env.ADMIN_PASSCODE;
  const prevDemoSeed = process.env.ENABLE_DEMO_SEED;
  const prevToken = process.env.TELEGRAM_BOT_TOKEN;
  const prevAdminIds = process.env.ADMIN_TELEGRAM_IDS;
  const prevSessionSecret = process.env.SESSION_SECRET;

  try {
    await resetDb();

    // Verify ENABLE_DEMO_SEED !== 'true' leaves production databases completely empty
    process.env.ENABLE_DEMO_SEED = 'false';
    await ensureInitialSeed();
    assert.equal(await prisma.project.count(), 0);

    process.env.SESSION_SECRET = 'verify_test_plan_session_secret';
    process.env.ADMIN_TELEGRAM_IDS = '7314935431,6345453567,8085339222';
    process.env.ADMIN_PASSCODE = 'test_admin_secret_99';

    // =========================================================================
    // TEST SUITE 1: AUTHENTICATION, PHOTO SYNC & ADMIN ACCESS CONTROL
    // =========================================================================
    const testBotToken = '7777777777:AAFakeLiveTokenForHmacVerificationTest';
    process.env.TELEGRAM_BOT_TOKEN = testBotToken;

    const validInitData = buildTelegramInitData(testBotToken, {
      id: 444555666,
      username: 'hmac_user',
      first_name: 'Hmac',
      last_name: 'Verified',
      photo_url: 'https://t.me/i/userpic/320/hmac_user.jpg',
    });

    const authOk = await apiCall(baseUrl, '/api/auth/telegram', 'POST', { initData: validInitData });
    assert.equal(authOk.status, 200);
    assert.equal(authOk.data.user.username, 'hmac_user');
    assert.equal(authOk.data.user.photoUrl, 'https://t.me/i/userpic/320/hmac_user.jpg');
    assert.equal(authOk.data.user.isAdmin, false);
    assert.equal(authOk.data.user.trustScore, 50);

    // Re-login with updated Telegram display name & avatar URL (same username)
    const updatedInitData = buildTelegramInitData(testBotToken, {
      id: 444555666,
      username: 'hmac_user',
      first_name: 'HmacUpdated',
      last_name: '',
      photo_url: 'https://t.me/i/userpic/320/hmac_user_v2.jpg',
    });
    const authUpdated = await apiCall(baseUrl, '/api/auth/telegram', 'POST', { initData: updatedInitData });
    assert.equal(authUpdated.status, 200);
    assert.equal(authUpdated.data.user.firstName, 'HmacUpdated');
    assert.equal(authUpdated.data.user.lastName, '');
    assert.equal(authUpdated.data.user.photoUrl, 'https://t.me/i/userpic/320/hmac_user_v2.jpg');

    // Reject unsafe non-HTTPS photo_url scheme cleanly
    const unsafePhotoInitData = buildTelegramInitData(testBotToken, {
      id: 444555666,
      username: 'hmac_user',
      first_name: 'HmacUpdated',
      last_name: '',
      photo_url: 'http://insecure.example/avatar.png',
    });
    const authUnsafePhoto = await apiCall(baseUrl, '/api/auth/telegram', 'POST', { initData: unsafePhotoInitData });
    assert.equal(authUnsafePhoto.status, 200);
    assert.equal(authUnsafePhoto.data.user.photoUrl, null);

    const tamperedInitData = validInitData.replace('hmac_user', 'hacker_user');
    const authFail = await apiCall(baseUrl, '/api/auth/telegram', 'POST', { initData: tamperedInitData });
    assert.equal(authFail.status, 401);
    console.log('✅ AUTH-01: Telegram initData HMAC-SHA256, photo_url sync, and tampered signature (401) verified.');

    // Admin Telegram allowlist login + passcode fallback
    const adminInitData = buildTelegramInitData(testBotToken, {
      id: 7314935431,
      username: 'zack_admin',
      first_name: 'Zack',
    });
    const adminLoginRes = await apiCall(baseUrl, '/api/auth/telegram', 'POST', { initData: adminInitData });
    assert.equal(adminLoginRes.status, 200);
    assert.equal(adminLoginRes.data.user.isAdmin, true);
    const adminToken = adminLoginRes.data.sessionToken as string;
    assert.ok(adminToken);

    const passBad = await apiCall(baseUrl, '/api/auth/admin-login', 'POST', { passcode: 'wrong' });
    assert.equal(passBad.status, 401);
    const passOk = await apiCall(baseUrl, '/api/auth/admin-login', 'POST', { passcode: 'test_admin_secret_99' });
    assert.equal(passOk.status, 200);
    assert.equal(passOk.data.user.isAdmin, true);

    // AUTH-03: Browser Telegram Login Widget HMAC + Session Token Restore + /api/auth/config
    const widgetPayload: Record<string, any> = {
      id: 777888999,
      first_name: 'Widget',
      last_name: 'User',
      photo_url: 'https://t.me/i/userpic/320/widget_tg.jpg',
      username: 'widget_tg',
      auth_date: Math.floor(Date.now() / 1000),
    };
    const wCheckStr = ['auth_date', 'first_name', 'id', 'last_name', 'photo_url', 'username']
      .map((k) => `${k}=${widgetPayload[k]}`)
      .join('\n');
    const wSecret = crypto.createHash('sha256').update(testBotToken).digest();
    widgetPayload.hash = crypto.createHmac('sha256', wSecret).update(wCheckStr).digest('hex');

    const widgetOk = await apiCall(baseUrl, '/api/auth/telegram-widget', 'POST', { widgetData: widgetPayload });
    assert.equal(widgetOk.status, 200);
    assert.equal(widgetOk.data.user.username, 'widget_tg');
    assert.equal(widgetOk.data.user.photoUrl, 'https://t.me/i/userpic/320/widget_tg.jpg');
    assert.equal(widgetOk.data.authMode, 'telegram_widget');
    const widgetToken = widgetOk.data.sessionToken as string;
    assert.ok(widgetToken);

    const widgetTampered = await apiCall(baseUrl, '/api/auth/telegram-widget', 'POST', {
      widgetData: { ...widgetPayload, username: 'spoofed' },
    });
    assert.equal(widgetTampered.status, 401);

    const sessRestore = await apiCall(baseUrl, '/api/auth/session', 'POST', { sessionToken: widgetToken });
    assert.equal(sessRestore.status, 200);
    assert.equal(sessRestore.data.user.username, 'widget_tg');

    const profileCheck = await apiCall(baseUrl, `/api/user/profile/${widgetOk.data.user.id}`, 'GET', undefined, widgetToken);
    assert.equal(profileCheck.status, 200);
    assert.equal(profileCheck.data.user.photoUrl, 'https://t.me/i/userpic/320/widget_tg.jpg');

    const sessBad = await apiCall(baseUrl, '/api/auth/session', 'POST', { sessionToken: 'bad.token' });
    assert.equal(sessBad.status, 401);

    const cfgRes = await apiCall(baseUrl, '/api/auth/config');
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgRes.data.telegramAuthConfigured, true);
    assert.equal(cfgRes.data.adminPasscodeEnabled, true);
    console.log('✅ AUTH-03: Browser Telegram Login Widget, admin allowlist, admin passcode fallback & config verified.');

    process.env.TELEGRAM_BOT_TOKEN = prevToken || 'mock_bot_token_nexeraquest';

    // Onboard 4 test contributors with distinct tokens
    const userARes = await apiCall(baseUrl, '/api/auth/telegram', 'POST', {
      mockUser: { telegramId: '10001', username: 'user_alpha', firstName: 'Alpha' },
    });
    const userBRes = await apiCall(baseUrl, '/api/auth/telegram', 'POST', {
      mockUser: { telegramId: '10002', username: 'user_beta', firstName: 'Beta' },
      referralCode: userARes.data.user.referralCode,
    });
    const userCRes = await apiCall(baseUrl, '/api/auth/telegram', 'POST', {
      mockUser: { telegramId: '10003', username: 'user_gamma', firstName: 'Gamma' },
    });
    const userDRes = await apiCall(baseUrl, '/api/auth/telegram', 'POST', {
      mockUser: { telegramId: '10004', username: 'user_delta', firstName: 'Delta' },
    });

    const userA = userARes.data.user;
    const userAToken = userARes.data.sessionToken as string;
    const userB = userBRes.data.user;
    const userBToken = userBRes.data.sessionToken as string;
    const userC = userCRes.data.user;
    const userCToken = userCRes.data.sessionToken as string;
    const userD = userDRes.data.user;
    const userDToken = userDRes.data.sessionToken as string;
    assert.equal(userB.trustScore, 50);
    console.log('✅ AUTH-02: Contributor onboarding + referral attribution verified.');

    // Security Guard Verification (401 without token, 403 for non-admin / userId spoofing)
    const noTokenWd = await apiCall(baseUrl, '/api/user/withdraw', 'POST', {
      userId: userA.id,
      amount: 1,
      destinationAddress: 'EQBvW8Z5huBkMJYdn3PCDnHoKKUWaFVOTzn0_rum0LN3ERA2',
      network: 'TON',
    });
    assert.equal(noTokenWd.status, 401);

    const nonAdminProofs = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, userAToken);
    assert.equal(nonAdminProofs.status, 403);

    const nonAdminProj = await apiCall(baseUrl, '/api/campaigns/projects', 'POST', { name: 'Rogue' }, userAToken);
    assert.equal(nonAdminProj.status, 403);

    const spoofTaskStart = await apiCall(baseUrl, '/api/tasks/start', 'POST', { campaignId: 'x', userId: userA.id }, userBToken);
    assert.equal(spoofTaskStart.status, 403);

    const nonAdminSettings = await apiCall(
      baseUrl,
      '/api/admin/settings/referral',
      'PUT',
      { enabled: true, bonusAmount: 5 },
      userAToken
    );
    assert.equal(nonAdminSettings.status, 403);
    console.log('✅ AUTH-04: Endpoint auth guards (401 missing token, 403 non-admin & userId spoofing) verified.');

    // =========================================================================
    // TEST SUITE 2: ADMIN-ONLY SPONSOR & CAMPAIGN CREATION + ESCROW FUNDING (FIN-01)
    // =========================================================================
    const createProjRes = await apiCall(
      baseUrl,
      '/api/campaigns/projects',
      'POST',
      { name: 'VerifyChain Labs', telegramChannel: 'https://t.me/verifychain' },
      adminToken
    );
    assert.equal(createProjRes.status, 201);
    const project = createProjRes.data;

    const createCampRes = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        projectId: project.id,
        title: 'Join VerifyChain Telegram',
        description: 'Community growth campaign',
        category: 'COMMUNITY',
        taskType: 'TELEGRAM_JOIN',
        instructions: 'Join group and verify',
        externalUrl: 'https://t.me/verifychain',
        rewardPerAction: 0.50,
        targetSlots: 100,
        proofType: 'AUTOMATIC_MEMBERSHIP',
      },
      adminToken
    );
    assert.equal(createCampRes.status, 201);
    const camp1 = createCampRes.data;
    assert.equal(camp1.rewardPool, 50.0);
    assert.equal(camp1.platformFee, 10.0);
    assert.equal(camp1.totalCost, 60.0);
    assert.equal(camp1.status, 'PENDING_REVIEW');

    // Audit before funding: unfunded PENDING_REVIEW campaign must NOT break solvency!
    let auditRes = await apiCall(baseUrl, '/api/admin/ledger/audit', 'GET', undefined, adminToken);
    assert.equal(auditRes.data.isBalanced, true);

    // Fund escrow (FIN-01)
    const fundRes = await apiCall(
      baseUrl,
      `/api/campaigns/${camp1.id}/fund`,
      'POST',
      { depositRef: 'ESCROW_TX_001' },
      adminToken
    );
    assert.equal(fundRes.status, 200);
    assert.equal(fundRes.data.campaign.status, 'ACTIVE');

    auditRes = await apiCall(baseUrl, '/api/admin/ledger/audit', 'GET', undefined, adminToken);
    assert.equal(auditRes.data.totalDeposits, 50.0);
    assert.equal(auditRes.data.totalPlatformFees, 10.0);
    assert.equal(auditRes.data.totalCampaignEscrowLiability, 50.0);
    assert.equal(auditRes.data.isBalanced, true);
    console.log('✅ FIN-01: Admin sponsor setup, escrow pre-funding ($50 pool + $10 fee), & audit verified.');

    // =========================================================================
    // TEST SUITE 3: REAL TELEGRAM getChatMember VERIFICATION + FALLBACK REVIEW
    // =========================================================================
    const start1 = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: camp1.id, userId: userA.id },
      userAToken
    );
    assert.equal(start1.status, 201);
    const task1Id = start1.data.taskInstance.id;

    // Case A: Bot checks channel -> user has NOT joined yet -> rejected (400), $0 paid!
    TelegramBotService.verifyChannelMembership = async () => ({ checked: true, isMember: false });
    const verifyNotJoined = await apiCall(baseUrl, `/api/tasks/${task1Id}/verify`, 'POST', {}, userAToken);
    assert.equal(verifyNotJoined.status, 400);

    // Case B: Bot confirms membership via getChatMember -> verified & $0.50 credited!
    TelegramBotService.verifyChannelMembership = async () => ({ checked: true, isMember: true });
    const verify1 = await apiCall(baseUrl, `/api/tasks/${task1Id}/verify`, 'POST', {}, userAToken);
    assert.equal(verify1.status, 200);
    assert.equal(verify1.data.success, true);

    // Restore default mock/offline check for fallback test
    TelegramBotService.verifyChannelMembership = origVerifyMembership;

    // Duplicate API verify attempt -> rejected (FIN-02)
    const verifyDup = await apiCall(baseUrl, `/api/tasks/${task1Id}/verify`, 'POST', {}, userAToken);
    assert.equal(verifyDup.status, 400);

    // Duplicate ledger credit call -> blocked (FIN-02)
    await assert.rejects(
      () => LedgerService.recordRewardCredit(userA.id, camp1.id, task1Id, 0.50),
      /already been credited/
    );

    const balA1 = await apiCall(baseUrl, `/api/user/balance/${userA.id}`, 'GET', undefined, userAToken);
    const profA1 = await apiCall(baseUrl, `/api/user/profile/${userA.id}`, 'GET', undefined, userAToken);
    assert.equal(balA1.data.available, 0.50);
    assert.equal(profA1.data.user.trustScore, 52); // +2 (FRD-03)

    // Case C: If bot cannot inspect channel automatically, AUTOMATIC_MEMBERSHIP queues for Admin Review (zero fake payout)
    const startD_camp1 = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: camp1.id, userId: userD.id },
      userDToken
    );
    const verifyD_fallback = await apiCall(
      baseUrl,
      `/api/tasks/${startD_camp1.data.taskInstance.id}/verify`,
      'POST',
      {},
      userDToken
    );
    assert.equal(verifyD_fallback.status, 200);
    assert.equal(verifyD_fallback.data.status, 'PENDING');
    const balD_pending = await apiCall(baseUrl, `/api/user/balance/${userD.id}`, 'GET', undefined, userDToken);
    assert.equal(balD_pending.data.available, 0);

    // Clean up User D pending fallback proof via reject or leave for queue check -> let's reject it cleanly first? Wait: no, let's clear it by rejecting User D on camp1 so later pending queue assertions are exact!
    const fallbackPending = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    assert.equal(fallbackPending.data.length, 1);
    await apiCall(
      baseUrl,
      `/api/admin/proofs/${fallbackPending.data[0].id}/decision`,
      'POST',
      { decision: 'REJECT', reason: 'Not verified in channel' },
      adminToken
    );
    console.log('✅ FIN-02 / FIN-03 / FRD-03: getChatMember verify, non-member block, admin fallback, idempotency, and +2 Trust verified.');

    // =========================================================================
    // TEST SUITE 4: NO URL BYPASS, SLOT RESERVATION, DUPLICATE INTERCEPTION & ADMIN REVIEW
    // =========================================================================
    const linkCampRes = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        projectId: project.id,
        title: 'Retweet & Share Link',
        description: 'Social boost',
        category: 'SOCIAL',
        taskType: 'TWITTER_FOLLOW',
        instructions: 'Submit tweet link',
        rewardPerAction: 2.00,
        targetSlots: 2,
        proofType: 'LINK_SUBMISSION',
      },
      adminToken
    );
    await apiCall(baseUrl, `/api/campaigns/${linkCampRes.data.id}/fund`, 'POST', {}, adminToken);
    const linkCamp = linkCampRes.data;

    // User A submits valid X link -> must stay PENDING for Admin Review (Option B, zero auto-credit!)
    const startA_link = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: linkCamp.id, userId: userA.id },
      userAToken
    );
    const uniqueUrl = 'https://x.com/user_alpha/status/99999999999';
    const verifyA_link = await apiCall(
      baseUrl,
      `/api/tasks/${startA_link.data.taskInstance.id}/verify`,
      'POST',
      { payload: uniqueUrl },
      userAToken
    );
    assert.equal(verifyA_link.status, 200);
    assert.equal(verifyA_link.data.status, 'PENDING');
    const balA_beforeLinkApprove = await apiCall(baseUrl, `/api/user/balance/${userA.id}`, 'GET', undefined, userAToken);
    assert.equal(balA_beforeLinkApprove.data.available, 0.50); // Not credited yet!

    // User B tries to copy-paste User A's identical pending URL -> FRD-02 Duplicate Proof Interception!
    const startB_link = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: linkCamp.id, userId: userB.id },
      userBToken
    );
    const verifyB_dup = await apiCall(
      baseUrl,
      `/api/tasks/${startB_link.data.taskInstance.id}/verify`,
      'POST',
      { payload: uniqueUrl },
      userBToken
    );
    assert.equal(verifyB_dup.status, 400);
    assert.match(verifyB_dup.data.error, /Plagiarism\/Sybil attempt flagged/);

    const profB_afterDup = await apiCall(baseUrl, `/api/user/profile/${userB.id}`, 'GET', undefined, userBToken);
    assert.equal(profB_afterDup.data.user.trustScore, 30); // 50 - 20 = 30
    console.log('✅ FRD-02: No URL auto-approve bypass + duplicate pending proof intercepted (-20 Trust).');

    // Test Q2 Slot Reservation: User C submits 2nd pending proof (now 2/2 reserved on linkCamp)
    const startC_link = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: linkCamp.id, userId: userC.id },
      userCToken
    );
    const verifyC_link = await apiCall(
      baseUrl,
      `/api/tasks/${startC_link.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'https://x.com/user_gamma/status/77777777' },
      userCToken
    );
    assert.equal(verifyC_link.status, 200);
    assert.equal(verifyC_link.data.status, 'PENDING');

    // User D cannot start linkCamp while all 2 slots are reserved by SUBMITTED proofs
    const startD_full = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: linkCamp.id, userId: userD.id },
      userDToken
    );
    assert.equal(startD_full.status, 400);
    assert.match(startD_full.data.error, /filled or pending review/);

    // Admin rejects User C's pending proof -> frees slot immediately -> User D can start!
    const linkQueue = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    assert.equal(linkQueue.data.length, 2);
    const proofC = linkQueue.data.find((p: any) => p.taskInstance.userId === userC.id);
    const proofA_link = linkQueue.data.find((p: any) => p.taskInstance.userId === userA.id);
    assert.ok(proofC && proofA_link);

    await apiCall(
      baseUrl,
      `/api/admin/proofs/${proofC.id}/decision`,
      'POST',
      { decision: 'REJECT', reason: 'Broken link' },
      adminToken
    );

    const startD_freed = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: linkCamp.id, userId: userD.id },
      userDToken
    );
    assert.equal(startD_freed.status, 201);

    // Admin approves User A's link proof -> +$2.00 credited!
    const approveLinkRes = await apiCall(
      baseUrl,
      `/api/admin/proofs/${proofA_link.id}/decision`,
      'POST',
      { decision: 'APPROVE' },
      adminToken
    );
    assert.equal(approveLinkRes.status, 200);
    console.log('✅ SLOT-RES: SUBMITTED slot reservation, full-quest block (400), and reject slot release verified.');

    // Create a manual TEXT_RESPONSE campaign for Admin review queue & Trust Score freeze (FRD-04, FRD-05, ADM-02)
    const fbCampRes = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        projectId: project.id,
        title: 'Testnet Swap Feedback',
        description: 'Submit feedback',
        category: 'TESTING',
        taskType: 'FEEDBACK',
        instructions: 'Write feedback',
        rewardPerAction: 3.00,
        targetSlots: 5,
        proofType: 'TEXT_RESPONSE',
      },
      adminToken
    );
    await apiCall(baseUrl, `/api/campaigns/${fbCampRes.data.id}/fund`, 'POST', {}, adminToken);
    const fbCamp = fbCampRes.data;

    // User B submits low-quality text -> Admin rejects -> -10 Trust Score -> Trust = 20 -> FROZEN!
    const startB_fb = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: fbCamp.id, userId: userB.id },
      userBToken
    );
    const subB_fb = await apiCall(
      baseUrl,
      `/api/tasks/${startB_fb.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'good app ok' },
      userBToken
    );
    assert.equal(subB_fb.data.status, 'PENDING');

    const pendingProofs1 = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    assert.equal(pendingProofs1.data.length, 1);

    const rejectProofRes = await apiCall(
      baseUrl,
      `/api/admin/proofs/${pendingProofs1.data[0].id}/decision`,
      'POST',
      { decision: 'REJECT', reason: 'Low effort feedback' },
      adminToken
    );
    assert.equal(rejectProofRes.status, 200);

    const profB_frozen = await apiCall(baseUrl, `/api/user/profile/${userB.id}`, 'GET', undefined, userBToken);
    assert.equal(profB_frozen.data.user.trustScore, 20);
    assert.equal(profB_frozen.data.user.status, 'FROZEN');

    const startB_blocked = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: camp1.id, userId: userB.id },
      userBToken
    );
    assert.equal(startB_blocked.status, 403);

    const fraudList = await apiCall(baseUrl, '/api/admin/fraud/cases', 'GET', undefined, adminToken);
    const openFraud = fraudList.data.find((f: any) => f.subjectId === userB.id && f.status === 'OPEN');
    assert.ok(openFraud);

    const resolveFraud = await apiCall(
      baseUrl,
      `/api/admin/fraud/cases/${openFraud.id}/resolve`,
      'POST',
      { action: 'CLEARED', notes: 'Cleared after manual review' },
      adminToken
    );
    assert.equal(resolveFraud.status, 200);
    const profB_cleared = await apiCall(baseUrl, `/api/user/profile/${userB.id}`, 'GET', undefined, userBToken);
    assert.equal(profB_cleared.data.user.status, 'ACTIVE');
    console.log('✅ FRD-04 / FRD-05 / ADM-04: Proof rejection (-10), auto-freeze (<=20, 403 block), and admin clearance verified.');

    // User A submits manual feedback -> Admin approves -> +$3.00 credited!
    const startA_fb = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: fbCamp.id, userId: userA.id },
      userAToken
    );
    await apiCall(
      baseUrl,
      `/api/tasks/${startA_fb.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'Detailed UX review: Swap slippage calculation and TON Connect modal work reliably.' },
      userAToken
    );
    const pendingProofs2 = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    assert.equal(pendingProofs2.data.length, 1);
    const approveProofRes = await apiCall(
      baseUrl,
      `/api/admin/proofs/${pendingProofs2.data[0].id}/decision`,
      'POST',
      { decision: 'APPROVE' },
      adminToken
    );
    assert.equal(approveProofRes.status, 200);

    const approveAgain = await apiCall(
      baseUrl,
      `/api/admin/proofs/${pendingProofs2.data[0].id}/decision`,
      'POST',
      { decision: 'APPROVE' },
      adminToken
    );
    assert.equal(approveAgain.status, 400);
    console.log('✅ ADM-02: Manual proof approval settles reward and prevents duplicate decision.');

    // =========================================================================
    // TEST SUITE 5: WITHDRAWAL FLOW, REQUIRED TXHASH & REJECTION ROLLBACK
    // =========================================================================
    const balA_beforeWd = await apiCall(baseUrl, `/api/user/balance/${userA.id}`, 'GET', undefined, userAToken);
    assert.equal(balA_beforeWd.data.available, 5.5);

    const badTon = await apiCall(
      baseUrl,
      '/api/user/withdraw',
      'POST',
      { userId: userA.id, amount: 1.0, destinationAddress: 'abc', network: 'TON' },
      userAToken
    );
    assert.equal(badTon.status, 400);

    const badArb = await apiCall(
      baseUrl,
      '/api/user/withdraw',
      'POST',
      { userId: userA.id, amount: 1.0, destinationAddress: 'not_an_evm_address', network: 'ARBITRUM' },
      userAToken
    );
    assert.equal(badArb.status, 400);

    const wd1Res = await apiCall(
      baseUrl,
      '/api/user/withdraw',
      'POST',
      {
        userId: userA.id,
        amount: 2.0,
        destinationAddress: 'UQBvW8Z5huBkMJYdn3PCDnHoKKUWaFVOTzn0_rum0LN3ERA2',
        network: 'TON',
      },
      userAToken
    );
    assert.equal(wd1Res.status, 201);
    const wd1Id = wd1Res.data.withdrawal.id;

    const wd2Res = await apiCall(
      baseUrl,
      '/api/user/withdraw',
      'POST',
      {
        userId: userA.id,
        amount: 1.5,
        destinationAddress: 'EQBvW8Z5huBkMJYdn3PCDnHoKKUWaFVOTzn0_rum0LN3ERA2',
        network: 'TON',
      },
      userAToken
    );
    assert.equal(wd2Res.status, 201);
    const wd2Id = wd2Res.data.withdrawal.id;

    const wd1Reject = await apiCall(
      baseUrl,
      `/api/admin/withdrawals/${wd1Id}/reject`,
      'POST',
      { reason: 'Invalid TON destination format' },
      adminToken
    );
    assert.equal(wd1Reject.status, 200);

    // Authorizing withdrawal without txHash must fail with 400
    const wd2NoHash = await apiCall(
      baseUrl,
      `/api/admin/withdrawals/${wd2Id}/authorize`,
      'POST',
      {},
      adminToken
    );
    assert.equal(wd2NoHash.status, 400);

    const wd2Auth = await apiCall(
      baseUrl,
      `/api/admin/withdrawals/${wd2Id}/authorize`,
      'POST',
      { txHash: '0xTestOnChainSettledTxHash123' },
      adminToken
    );
    assert.equal(wd2Auth.status, 200);

    const balA_afterWd = await apiCall(baseUrl, `/api/user/balance/${userA.id}`, 'GET', undefined, userAToken);
    assert.equal(balA_afterWd.data.available, 4.0);
    assert.equal(balA_afterWd.data.pending, 0.0);
    assert.equal(balA_afterWd.data.withdrawn, 1.5);
    console.log('✅ FIN-04 / FIN-05 / FIN-06: Withdrawal hold, rejection rollback (+$2.00), & txHash enforcement verified.');

    // =========================================================================
    // TEST SUITE 6: VELOCITY LIMIT & CYCLIC REFERRALS (FRD-01, FRD-06)
    // =========================================================================
    const selfRef = await apiCall(
      baseUrl,
      '/api/auth/referral/bind',
      'POST',
      { userId: userA.id, referralCode: userA.referralCode },
      userAToken
    );
    assert.equal(selfRef.status, 400);

    const cyclicRef = await apiCall(
      baseUrl,
      '/api/auth/referral/bind',
      'POST',
      { userId: userA.id, referralCode: userB.referralCode },
      userAToken
    );
    assert.equal(cyclicRef.status, 400);
    assert.match(cyclicRef.data.error, /Cyclic or self-referral/);
    console.log('✅ FRD-06: Self-referral & cyclic referral loop (A -> B -> A) blocked.');

    const velUserRes = await apiCall(baseUrl, '/api/auth/telegram', 'POST', {
      mockUser: { telegramId: '999888777', username: 'velocity_bot', firstName: 'Bot' },
    });
    const velUserId = velUserRes.data.user.id;
    const velToken = velUserRes.data.sessionToken as string;

    const velCampIds: string[] = [];
    for (let i = 0; i < 9; i++) {
      const cRes = await apiCall(
        baseUrl,
        '/api/campaigns',
        'POST',
        {
          projectId: project.id,
          title: `Velocity Quest ${i + 1}`,
          description: 'Speed test',
          category: 'COMMUNITY',
          taskType: 'TELEGRAM_JOIN',
          instructions: 'Join',
          rewardPerAction: 0.10,
          targetSlots: 10,
          proofType: 'AUTOMATIC_MEMBERSHIP',
        },
        adminToken
      );
      await apiCall(baseUrl, `/api/campaigns/${cRes.data.id}/fund`, 'POST', {}, adminToken);
      velCampIds.push(cRes.data.id);
    }

    for (let i = 0; i < 8; i++) {
      const s = await apiCall(
        baseUrl,
        '/api/tasks/start',
        'POST',
        { campaignId: velCampIds[i], userId: velUserId },
        velToken
      );
      assert.equal(s.status, 201);
    }
    const ninthAttempt = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: velCampIds[8], userId: velUserId },
      velToken
    );
    assert.equal(ninthAttempt.status, 429);
    assert.match(ninthAttempt.data.error, /Velocity limit exceeded/);
    console.log('✅ FRD-01: Velocity rate limit triggered HTTP 429 on 9th task start within 10 minutes.');

    // =========================================================================
    // TEST SUITE 7: TELEMETRY, EXPORT, CLOSURE REFUND & FINAL AUDIT (PRJ-03, PRJ-04, FIN-07, FIN-08)
    // =========================================================================
    const telem = await apiCall(baseUrl, `/api/campaigns/${camp1.id}/telemetry`, 'GET', undefined, adminToken);
    assert.equal(telem.status, 200);
    assert.equal(telem.data.completedSlots, 1);
    assert.equal(telem.data.remainingSlots, 99);
    assert.equal(telem.data.spentBudget, 0.50);
    assert.equal(telem.data.remainingBudget, 49.50);

    const exported = await apiCall(baseUrl, `/api/campaigns/${camp1.id}/export`, 'GET', undefined, adminToken);
    assert.equal(exported.status, 200);
    assert.equal(exported.data.totalVerified, 1);
    assert.equal(exported.data.participants[0].username, '@user_alpha');

    const closeRes = await apiCall(baseUrl, `/api/campaigns/${camp1.id}/close`, 'POST', {}, adminToken);
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.data.refundAmount, 49.50);
    assert.equal(closeRes.data.campaign.status, 'CLOSED');
    console.log('✅ PRJ-03 / PRJ-04 / FIN-07: Telemetry, CSV export data, and $49.50 unclaimed escrow refund verified.');

    // =========================================================================
    // TEST SUITE 8: SCREENSHOT UPLOAD & AUTOMATIC REFERRAL BONUS (REF-01)
    // =========================================================================
    const shotCampRes = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        projectId: project.id,
        title: 'Upload Wallet Screenshot',
        description: 'Screenshot test',
        category: 'CREATIVE',
        taskType: 'CONTENT_SUBMIT',
        instructions: 'Upload PNG screenshot',
        rewardPerAction: 1.00,
        targetSlots: 5,
        proofType: 'SCREENSHOT_UPLOAD',
      },
      adminToken
    );
    await apiCall(baseUrl, `/api/campaigns/${shotCampRes.data.id}/fund`, 'POST', {}, adminToken);
    const shotCamp = shotCampRes.data;

    const startB_shot = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: shotCamp.id, userId: userB.id },
      userBToken
    );
    assert.equal(startB_shot.status, 201);

    // Invalid non-image payload on SCREENSHOT_UPLOAD -> rejected (400)
    const badShot = await apiCall(
      baseUrl,
      `/api/tasks/${startB_shot.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'plain text not an image' },
      userBToken
    );
    assert.equal(badShot.status, 400);

    // Valid PNG Data URL screenshot -> queued as PENDING
    const validPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const okShot = await apiCall(
      baseUrl,
      `/api/tasks/${startB_shot.data.taskInstance.id}/verify`,
      'POST',
      { payload: validPngDataUrl },
      userBToken
    );
    assert.equal(okShot.status, 200);
    assert.equal(okShot.data.status, 'PENDING');

    const pendingShotQueue = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    const shotProof = pendingShotQueue.data.find((p: any) => p.taskInstance.userId === userB.id);
    assert.ok(shotProof);

    // By default PlatformSettings.referralBonusEnabled === false (counted, zero bonus paid yet)
    const defaultCfg = await apiCall(baseUrl, '/api/auth/config');
    assert.equal(defaultCfg.data.referralBonusEnabled, false);

    // Admin approves User B's FIRST quest while referral rewards are OFF -> User B gets $1.00, User A stays at $4.00
    const approveShot = await apiCall(
      baseUrl,
      `/api/admin/proofs/${shotProof.id}/decision`,
      'POST',
      { decision: 'APPROVE' },
      adminToken
    );
    assert.equal(approveShot.status, 200);

    const balA_whileRefOff = await apiCall(baseUrl, `/api/user/balance/${userA.id}`, 'GET', undefined, userAToken);
    assert.equal(balA_whileRefOff.data.available, 4.0);

    // Admin enables referral rewards ($1.00) via Admin settings endpoint
    const enableRefRes = await apiCall(
      baseUrl,
      '/api/admin/settings/referral',
      'PUT',
      { enabled: true, bonusAmount: 1.0 },
      adminToken
    );
    assert.equal(enableRefRes.status, 200);
    assert.equal(enableRefRes.data.settings.referralBonusEnabled, true);

    // Onboard User E referred by User A -> User E completes 1st quest -> User A gets +$1.00 USDT!
    const userERes = await apiCall(baseUrl, '/api/auth/telegram', 'POST', {
      mockUser: { telegramId: '10005', username: 'user_epsilon', firstName: 'Epsilon' },
      referralCode: userA.referralCode,
    });
    const userE = userERes.data.user;
    const userEToken = userERes.data.sessionToken as string;

    const startE1 = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: shotCamp.id, userId: userE.id },
      userEToken
    );
    assert.equal(startE1.status, 201);
    await apiCall(
      baseUrl,
      `/api/tasks/${startE1.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'https://t.me/i/proof/user_e_1.png' },
      userEToken
    );
    const pendingE1 = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    const proofE1 = pendingE1.data.find((p: any) => p.taskInstanceId === startE1.data.taskInstance.id);
    assert.ok(proofE1);
    await apiCall(
      baseUrl,
      `/api/admin/proofs/${proofE1.id}/decision`,
      'POST',
      { decision: 'APPROVE' },
      adminToken
    );

    const balA_afterRef = await apiCall(baseUrl, `/api/user/balance/${userA.id}`, 'GET', undefined, userAToken);
    assert.equal(balA_afterRef.data.available, 5.0); // $4.00 + $1.00 after admin enabled referral rewards!

    // User E completes a 2nd quest -> referrer User A must NOT receive a 2nd referral bonus
    const startE2 = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: velCampIds[0], userId: userE.id },
      userEToken
    );
    assert.equal(startE2.status, 201);
    await apiCall(
      baseUrl,
      `/api/tasks/${startE2.data.taskInstance.id}/verify`,
      'POST',
      {},
      userEToken
    );
    const pendingE2 = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    const proofE2 = pendingE2.data.find((p: any) => p.taskInstanceId === startE2.data.taskInstance.id);
    assert.ok(proofE2);
    await apiCall(
      baseUrl,
      `/api/admin/proofs/${proofE2.id}/decision`,
      'POST',
      { decision: 'APPROVE' },
      adminToken
    );

    const balA_noDoubleRef = await apiCall(baseUrl, `/api/user/balance/${userA.id}`, 'GET', undefined, userAToken);
    assert.equal(balA_noDoubleRef.data.available, 5.0);
    const profA_refCount = await apiCall(baseUrl, `/api/user/profile/${userA.id}`, 'GET', undefined, userAToken);
    assert.equal(profA_refCount.data.stats.referralsCount, 2); // User B + User E both counted!
    console.log('✅ REF-01 / SHOT-01: Referral OFF-by-default tracking + Admin enable -> one-time +$1.00 bonus verified.');

    // =========================================================================
    // TEST SUITE 9: SECURITY, IDEMPOTENCY & CONCURRENCY REGRESSION CHECKS
    // =========================================================================
    // 1. Fail-closed Telegram initData & /session demo guard when ENABLE_DEMO_AUTH="false"
    const savedDemoAuth = process.env.ENABLE_DEMO_AUTH;
    const savedBotTok = process.env.TELEGRAM_BOT_TOKEN;
    try {
      process.env.ENABLE_DEMO_AUTH = 'false';
      process.env.TELEGRAM_BOT_TOKEN = 'mock_bot_token_nexeraquest';

      const forgedAdminInit = `user=${encodeURIComponent(JSON.stringify({ id: 7314935431, username: 'forged' }))}`;
      const forgedRes = await apiCall(baseUrl, '/api/auth/telegram', 'POST', { initData: forgedAdminInit });
      assert.equal(forgedRes.status, 401);

      const demoSessRes = await apiCall(baseUrl, '/api/auth/session', 'POST', { sessionToken: userAToken });
      assert.equal(demoSessRes.status, 401);
    } finally {
      if (savedDemoAuth === undefined) delete process.env.ENABLE_DEMO_AUTH;
      else process.env.ENABLE_DEMO_AUTH = savedDemoAuth;
      if (savedBotTok === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
      else process.env.TELEGRAM_BOT_TOKEN = savedBotTok;
    }

    // 2. Non-string payloads & Zod enum validation guards (400, never 500 or wrong else-branch)
    const badBindRes = await apiCall(baseUrl, '/api/auth/referral/bind', 'POST', { referralCode: 12345 }, userCToken);
    assert.equal(badBindRes.status, 400);

    const badVerifyPayload = await apiCall(baseUrl, `/api/tasks/${startE1.data.taskInstance.id}/verify`, 'POST', { payload: 123 }, userEToken);
    assert.equal(badVerifyPayload.status, 400);

    const badProofEnum = await apiCall(baseUrl, `/api/admin/proofs/${proofE2.id}/decision`, 'POST', { decision: 'TYPO' }, adminToken);
    assert.equal(badProofEnum.status, 400);

    const badCampReviewEnum = await apiCall(baseUrl, `/api/admin/campaigns/${fbCamp.id}/review`, 'POST', { action: 'TYPO' }, adminToken);
    assert.equal(badCampReviewEnum.status, 400);

    // 3. Campaign funding idempotency, negative budget rejection & filter safety
    const doubleFund = await apiCall(baseUrl, `/api/campaigns/${fbCamp.id}/fund`, 'POST', {}, adminToken);
    assert.equal(doubleFund.status, 400);

    const negCamp = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        projectId: project.id,
        title: 'Negative Budget Exploit',
        rewardPerAction: -5,
        targetSlots: 10,
      },
      adminToken
    );
    assert.equal(negCamp.status, 400);

    const nanFilterRes = await apiCall(baseUrl, '/api/campaigns?minReward=notanumber');
    assert.equal(nanFilterRes.status, 200);

    // 4. Unsupported payout network block + parallel withdrawal race check (no orphaned REQUESTED row)
    const unsupportedNetWd = await apiCall(
      baseUrl,
      '/api/user/withdraw',
      'POST',
      {
        amount: 1.0,
        destinationAddress: '0x1111111111111111111111111111111111111111',
        network: 'BSC',
      },
      userAToken
    );
    assert.equal(unsupportedNetWd.status, 400);

    const [raceWd1, raceWd2] = await Promise.all([
      apiCall(
        baseUrl,
        '/api/user/withdraw',
        'POST',
        {
          amount: 3.0,
          destinationAddress: 'UQBvW8Z5huBkMJYdn3PCDnHoKKUWaFVOTzn0_rum0LN3ERA2',
          network: 'TON',
        },
        userAToken
      ),
      apiCall(
        baseUrl,
        '/api/user/withdraw',
        'POST',
        {
          amount: 3.0,
          destinationAddress: 'UQBvW8Z5huBkMJYdn3PCDnHoKKUWaFVOTzn0_rum0LN3ERA2',
          network: 'TON',
        },
        userAToken
      ),
    ]);
    const raceStatuses = [raceWd1.status, raceWd2.status].sort();
    assert.deepEqual(raceStatuses, [201, 400]);

    const activeWdAfterRace = await prisma.withdrawal.findMany({
      where: { userId: userA.id, status: 'REQUESTED' },
    });
    assert.equal(activeWdAfterRace.length, 1);

    // Reject the winning withdrawal cleanly so User A's available balance returns to $5.00
    const rejectRaceWinner = await apiCall(
      baseUrl,
      `/api/admin/withdrawals/${activeWdAfterRace[0].id}/reject`,
      'POST',
      { reason: 'Race test reversal check' },
      adminToken
    );
    assert.equal(rejectRaceWinner.status, 200);
    const balA_postRace = await apiCall(baseUrl, `/api/user/balance/${userA.id}`, 'GET', undefined, userAToken);
    assert.equal(balA_postRace.data.available, 5.0);
    assert.equal(balA_postRace.data.pending, 0.0);
    console.log('✅ SEC-HARDEN: Fail-closed auth, Zod enums, duplicate funding block, & atomic withdrawal race verified.');

    // =========================================================================
    // TEST SUITE 10: LIFECYCLE CONTROLS, TOP-UP, LEADERBOARD, AUDIT & BOT DM
    // =========================================================================
    const pauseRes = await apiCall(baseUrl, `/api/campaigns/${fbCamp.id}/pause`, 'POST', {}, adminToken);
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.data.campaign.status, 'PAUSED');

    const publicFeedWhilePaused = await apiCall(baseUrl, '/api/campaigns?proofType=TEXT_RESPONSE');
    assert.equal(publicFeedWhilePaused.status, 200);
    assert.equal(publicFeedWhilePaused.data.some((c: any) => c.id === fbCamp.id), false);

    const pausedTaskStart = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: fbCamp.id, userId: userC.id },
      userCToken
    );
    assert.equal(pausedTaskStart.status, 400);

    const resumeRes = await apiCall(baseUrl, `/api/campaigns/${fbCamp.id}/resume`, 'POST', {}, adminToken);
    assert.equal(resumeRes.status, 200);
    assert.equal(resumeRes.data.campaign.status, 'ACTIVE');

    const topUpRes = await apiCall(
      baseUrl,
      `/api/campaigns/${fbCamp.id}/topup`,
      'POST',
      { additionalSlots: 10, depositRef: 'TOPUP_TX_10' },
      adminToken
    );
    assert.equal(topUpRes.status, 200);
    assert.equal(topUpRes.data.campaign.targetSlots, 15);
    assert.equal(topUpRes.data.campaign.rewardPool, 45.0);
    assert.equal(topUpRes.data.campaign.platformFee, 9.0);

    const sortedFeed = await apiCall(baseUrl, '/api/campaigns?proofType=TEXT_RESPONSE&sort=reward_desc');
    assert.equal(sortedFeed.status, 200);
    assert.equal(sortedFeed.data.some((c: any) => c.id === fbCamp.id), true);

    const lbRes = await apiCall(baseUrl, '/api/user/leaderboard');
    assert.equal(lbRes.status, 200);
    assert.ok(Array.isArray(lbRes.data) && lbRes.data.length > 0);
    assert.equal(lbRes.data[0].telegramId, undefined); // Sensitive ID must never leak in public leaderboard

    const origSendNotification = TelegramBotService.sendNotification;
    const sentMessages: Array<{ telegramId: string; message: string }> = [];
    TelegramBotService.sendNotification = async (telegramId: string, message: string) => {
      sentMessages.push({ telegramId, message });
    };
    try {
      const freezeUserRes = await apiCall(
        baseUrl,
        `/api/admin/users/${userD.id}/status`,
        'POST',
        { status: 'FROZEN', reason: 'Manual audit hold' },
        adminToken
      );
      assert.equal(freezeUserRes.status, 200);
      assert.equal(freezeUserRes.data.user.status, 'FROZEN');

      const reactivateUserRes = await apiCall(
        baseUrl,
        `/api/admin/users/${userD.id}/status`,
        'POST',
        { status: 'ACTIVE', reason: 'Cleared' },
        adminToken
      );
      assert.equal(reactivateUserRes.status, 200);
      assert.equal(reactivateUserRes.data.user.status, 'ACTIVE');
      assert.ok(sentMessages.some((m) => m.telegramId === '10004' && /Status Updated/i.test(m.message)));
    } finally {
      TelegramBotService.sendNotification = origSendNotification;
    }

    const adminUsersRes = await apiCall(baseUrl, '/api/admin/users?q=user_alpha', 'GET', undefined, adminToken);
    assert.equal(adminUsersRes.status, 200);
    assert.ok(adminUsersRes.data.some((u: any) => u.id === userA.id));

    const auditEventsRes = await apiCall(baseUrl, '/api/admin/audit-events?limit=20', 'GET', undefined, adminToken);
    assert.equal(auditEventsRes.status, 200);
    assert.ok(auditEventsRes.data.some((e: any) => e.action === 'CAMPAIGN_TOPPED_UP'));
    assert.ok(auditEventsRes.data.some((e: any) => e.action === 'USER_STATUS_UPDATED'));

    const ledgerEntriesRes = await apiCall(baseUrl, '/api/admin/ledger/entries?limit=50', 'GET', undefined, adminToken);
    assert.equal(ledgerEntriesRes.status, 200);
    assert.ok(Array.isArray(ledgerEntriesRes.data) && ledgerEntriesRes.data.length > 0);
    console.log('✅ IMP-ALL: Campaign pause/resume/top-up, filters, leaderboard, user directory, audit logs & notifications verified.');

    // =========================================================================
    // TEST SUITE 11: ZERO-COST X VERIFICATION HARDENING & HANDLE BINDING
    // =========================================================================
    const xCampRes = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        projectId: project.id,
        title: 'Amplify Nexera on X',
        description: 'Repost & share X announcement',
        category: 'SOCIAL',
        taskType: 'TWITTER_FOLLOW',
        instructions: 'Submit your X post link',
        externalUrl: 'https://x.com/NexeraQuest/status/1900000000000',
        rewardPerAction: 1.00,
        targetSlots: 5,
        proofType: 'LINK_SUBMISSION',
      },
      adminToken
    );
    assert.equal(xCampRes.status, 201);
    await apiCall(baseUrl, `/api/campaigns/${xCampRes.data.id}/fund`, 'POST', {}, adminToken);
    const xCamp = xCampRes.data;

    // 1. Handle validation & normalization
    const badXBind = await apiCall(baseUrl, '/api/user/x-handle', 'POST', { xHandle: 'https://x.com/explore' }, userCToken);
    assert.equal(badXBind.status, 400);

    const bindUserC = await apiCall(baseUrl, '/api/user/x-handle', 'POST', { xHandle: '@User_Gamma_X' }, userCToken);
    assert.equal(bindUserC.status, 200);
    assert.equal(bindUserC.data.xHandle, 'user_gamma_x');

    // Duplicate claim by another account -> 409 Conflict
    const dupXClaim = await apiCall(
      baseUrl,
      '/api/user/x-handle',
      'POST',
      { xHandle: 'https://twitter.com/USER_GAMMA_X' },
      userDToken
    );
    assert.equal(dupXClaim.status, 409);

    const bindUserD = await apiCall(
      baseUrl,
      '/api/user/x-handle',
      'POST',
      { xHandle: 'https://x.com/User_Delta_X' },
      userDToken
    );
    assert.equal(bindUserD.status, 200);
    assert.equal(bindUserD.data.xHandle, 'user_delta_x');

    // 2. Submit X proof rules (block non-X URLs, block mismatched handles, canonicalize URLs)
    const startC_x = await apiCall(baseUrl, '/api/tasks/start', 'POST', { campaignId: xCamp.id, userId: userC.id }, userCToken);
    assert.equal(startC_x.status, 201);

    const nonXUrlFail = await apiCall(
      baseUrl,
      `/api/tasks/${startC_x.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'https://example.com/fake-post' },
      userCToken
    );
    assert.equal(nonXUrlFail.status, 400);

    const mismatchHandleFail = await apiCall(
      baseUrl,
      `/api/tasks/${startC_x.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'https://x.com/someone_else/status/123456789' },
      userCToken
    );
    assert.equal(mismatchHandleFail.status, 400);
    assert.match(mismatchHandleFail.data.error, /does not match your linked X handle/);

    const validCanonicalSubmit = await apiCall(
      baseUrl,
      `/api/tasks/${startC_x.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'https://twitter.com/User_Gamma_X/status/55555555?s=20' },
      userCToken
    );
    assert.equal(validCanonicalSubmit.status, 200);
    assert.equal(validCanonicalSubmit.data.status, 'PENDING');

    const storedProofC = await prisma.proof.findUnique({ where: { taskInstanceId: startC_x.data.taskInstance.id } });
    assert.equal(storedProofC?.payload, 'https://x.com/user_gamma_x/status/55555555');

    // 3. Self-service handle swap blocked once X proofs are pending/submitted (403), Admin unlink works (200)
    const lockHandleRes = await apiCall(
      baseUrl,
      '/api/user/x-handle',
      'POST',
      { xHandle: 'new_gamma_x' },
      userCToken
    );
    assert.equal(lockHandleRes.status, 403);

    const adminUnlinkD = await apiCall(
      baseUrl,
      `/api/admin/users/${userD.id}/x-handle`,
      'POST',
      { xHandle: null },
      adminToken
    );
    assert.equal(adminUnlinkD.status, 200);
    assert.equal(adminUnlinkD.data.user.xHandle, null);

    // 4. Canonical duplicate interception across unlinked twitter.com / ?s=20 URL variants
    const startE_x = await apiCall(baseUrl, '/api/tasks/start', 'POST', { campaignId: xCamp.id, userId: userE.id }, userEToken);
    assert.equal(startE_x.status, 201);
    const submitE_x = await apiCall(
      baseUrl,
      `/api/tasks/${startE_x.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'https://x.com/unlinked_x_user/status/88888888' },
      userEToken
    );
    assert.equal(submitE_x.status, 200);

    const startD_x = await apiCall(baseUrl, '/api/tasks/start', 'POST', { campaignId: xCamp.id, userId: userD.id }, userDToken);
    assert.equal(startD_x.status, 201);

    // Unlinked User D cannot claim User C's linked handle URL
    const stealBoundHandleUrl = await apiCall(
      baseUrl,
      `/api/tasks/${startD_x.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'https://mobile.twitter.com/User_Gamma_X/status/99999991' },
      userDToken
    );
    assert.equal(stealBoundHandleUrl.status, 400);
    assert.match(stealBoundHandleUrl.data.error, /already linked to another/);

    // Unlinked User D copying User E's tweet via twitter.com?s=46 variant -> canonical duplicate intercepted!
    const canonicalDupFail = await apiCall(
      baseUrl,
      `/api/tasks/${startD_x.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'https://twitter.com/Unlinked_X_User/status/88888888?s=46' },
      userDToken
    );
    assert.equal(canonicalDupFail.status, 400);
    assert.match(canonicalDupFail.data.error, /Plagiarism\/Sybil attempt flagged/);
    console.log('✅ X-VERIFY: X URL canonicalization, handle binding/uniqueness, mismatch & canonical duplicate blocks verified.');

    // SPONSOR-01: Manual sponsor auto-creation & bannerUrl validation/persistence
    const badBannerJsRes = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        sponsorName: 'Bad Banner Brand',
        title: 'Reject Unsafe JS Banner',
        bannerUrl: 'javascript:alert(1)',
        rewardPerAction: 0.5,
        targetSlots: 10,
      },
      adminToken
    );
    assert.equal(badBannerJsRes.status, 400);

    const badBannerHttpRes = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        sponsorName: 'Bad Banner Brand',
        title: 'Reject Insecure HTTP Banner',
        bannerUrl: 'http://insecure.example/banner.png',
        rewardPerAction: 0.5,
        targetSlots: 10,
      },
      adminToken
    );
    assert.equal(badBannerHttpRes.status, 400);

    const missingSponsorRes = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        title: 'Missing Sponsor Should Reject',
        rewardPerAction: 0.5,
        targetSlots: 10,
      },
      adminToken
    );
    assert.equal(missingSponsorRes.status, 400);

    const manualHttpsCamp = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        sponsorName: 'Manual Banner DEX',
        sponsorTelegram: 'https://t.me/manual_banner_dex',
        sponsorWebsite: 'https://manualdex.example',
        title: 'Manual Sponsor HTTPS Banner Quest',
        description: 'Manual sponsor test without pre-selected dropdown projectId',
        category: 'COMMUNITY',
        taskType: 'TELEGRAM_JOIN',
        instructions: '1. Join channel\n2. Verify',
        externalUrl: 'https://t.me/manual_banner_dex',
        bannerUrl: 'https://cdn.example.com/banners/ton-quest.png',
        rewardPerAction: 0.5,
        targetSlots: 10,
        proofType: 'AUTOMATIC_MEMBERSHIP',
      },
      adminToken
    );
    assert.equal(manualHttpsCamp.status, 201);
    assert.equal(manualHttpsCamp.data.project.name, 'Manual Banner DEX');
    assert.equal(manualHttpsCamp.data.bannerUrl, 'https://cdn.example.com/banners/ton-quest.png');

    const fundManualRes = await apiCall(
      baseUrl,
      `/api/campaigns/${manualHttpsCamp.data.id}/fund`,
      'POST',
      {},
      adminToken
    );
    assert.equal(fundManualRes.status, 200);

    const publicFeedAfterManual = await apiCall(baseUrl, '/api/campaigns', 'GET');
    assert.equal(publicFeedAfterManual.status, 200);
    const listedManualCamp = publicFeedAfterManual.data.find((c: any) => c.id === manualHttpsCamp.data.id);
    assert.ok(listedManualCamp);
    assert.equal(listedManualCamp.bannerUrl, 'https://cdn.example.com/banners/ton-quest.png');
    assert.equal(listedManualCamp.project.name, 'Manual Banner DEX');

    // Case-insensitive match reuses same Project & persists base64 uploaded image banner
    const reuseSponsorDataUrlCamp = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        sponsorName: '  manual banner dex  ',
        title: 'Uploaded Banner DataURL Quest',
        bannerUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        rewardPerAction: 0.5,
        targetSlots: 5,
      },
      adminToken
    );
    assert.equal(reuseSponsorDataUrlCamp.status, 201);
    assert.equal(reuseSponsorDataUrlCamp.data.projectId, manualHttpsCamp.data.projectId);
    assert.equal(reuseSponsorDataUrlCamp.data.bannerUrl, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');
    console.log('✅ SPONSOR-01: Manual sponsor auto-creation, case-insensitive reuse & bannerUrl sanitization verified.');

    // DELETE-01: Close & Refund cleanup + Complete Permanent Delete removal across all views & ledger solvency
    const closeCleanupCamp = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        sponsorName: 'Manual Banner DEX',
        title: 'Close Cleanup Verification Quest',
        description: 'Tests closing clears pending admin proofs and in-progress contributor quests',
        category: 'TESTING',
        taskType: 'FEEDBACK',
        instructions: 'Submit short test report.',
        rewardPerAction: 1.0,
        targetSlots: 5,
        proofType: 'TEXT_RESPONSE',
      },
      adminToken
    );
    assert.equal(closeCleanupCamp.status, 201);
    const fundCloseCleanup = await apiCall(
      baseUrl,
      `/api/campaigns/${closeCleanupCamp.data.id}/fund`,
      'POST',
      {},
      adminToken
    );
    assert.equal(fundCloseCleanup.status, 200);

    // User C submits proof (PENDING), User E leaves task STARTED
    const startC_close = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: closeCleanupCamp.data.id, userId: userC.id },
      userCToken
    );
    assert.equal(startC_close.status, 201);
    const submitC_close = await apiCall(
      baseUrl,
      `/api/tasks/${startC_close.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'Detailed test report from User C before campaign close.' },
      userCToken
    );
    assert.equal(submitC_close.status, 200);

    const startE_close = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: closeCleanupCamp.data.id, userId: userE.id },
      userEToken
    );
    assert.equal(startE_close.status, 201);

    const pendingBeforeClose = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    assert.equal(pendingBeforeClose.status, 200);
    const lingeringProof = pendingBeforeClose.data.find(
      (p: any) => p.taskInstanceId === startC_close.data.taskInstance.id
    );
    assert.ok(lingeringProof);

    // Close campaign -> must reject pending proof cleanly, abandon open tasks, and block late approval
    const closeCleanupRes = await apiCall(
      baseUrl,
      `/api/campaigns/${closeCleanupCamp.data.id}/close`,
      'POST',
      {},
      adminToken
    );
    assert.equal(closeCleanupRes.status, 200);
    assert.equal(closeCleanupRes.data.refundAmount, 5.0);

    const pendingAfterClose = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    assert.equal(
      pendingAfterClose.data.some((p: any) => p.taskInstanceId === startC_close.data.taskInstance.id),
      false
    );

    const lateApproveBlocked = await apiCall(
      baseUrl,
      `/api/admin/proofs/${lingeringProof.id}/decision`,
      'POST',
      { decision: 'APPROVE' },
      adminToken
    );
    assert.equal(lateApproveBlocked.status, 400);

    const userETasksAfterClose = await apiCall(
      baseUrl,
      `/api/tasks/user/${userE.id}`,
      'GET',
      undefined,
      userEToken
    );
    assert.equal(
      userETasksAfterClose.data.some((t: any) => t.campaignId === closeCleanupCamp.data.id),
      false
    );

    // Paid-then-deleted test campaign: 1 approved payout ($2.00) + 1 unclaimed slot ($2.00 refunded on delete)
    const paidDeleteCamp = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        sponsorName: 'Ephemeral Protocol',
        title: 'Paid Then Deleted Quest',
        description: 'Ensures permanent deletion removes campaign everywhere without breaking settled balances or ledger',
        category: 'TESTING',
        taskType: 'FEEDBACK',
        instructions: 'Submit short test report.',
        rewardPerAction: 2.0,
        targetSlots: 2,
        proofType: 'TEXT_RESPONSE',
      },
      adminToken
    );
    assert.equal(paidDeleteCamp.status, 201);
    const fundPaidDelete = await apiCall(
      baseUrl,
      `/api/campaigns/${paidDeleteCamp.data.id}/fund`,
      'POST',
      {},
      adminToken
    );
    assert.equal(fundPaidDelete.status, 200);

    const startC_paid = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: paidDeleteCamp.data.id, userId: userC.id },
      userCToken
    );
    assert.equal(startC_paid.status, 201);
    const submitC_paid = await apiCall(
      baseUrl,
      `/api/tasks/${startC_paid.data.taskInstance.id}/verify`,
      'POST',
      { payload: 'User C submission before permanent removal.' },
      userCToken
    );
    assert.equal(submitC_paid.status, 200);

    const pendingForPaid = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    const paidProof = pendingForPaid.data.find((p: any) => p.taskInstanceId === startC_paid.data.taskInstance.id);
    assert.ok(paidProof);

    const approvePaidProof = await apiCall(
      baseUrl,
      `/api/admin/proofs/${paidProof.id}/decision`,
      'POST',
      { decision: 'APPROVE' },
      adminToken
    );
    assert.equal(approvePaidProof.status, 200);

    const userCBalanceBeforeDelete = await apiCall(
      baseUrl,
      `/api/user/balance/${userC.id}`,
      'GET',
      undefined,
      userCToken
    );
    assert.equal(userCBalanceBeforeDelete.status, 200);

    // Non-admin cannot delete campaigns
    const nonAdminDelete = await apiCall(
      baseUrl,
      `/api/campaigns/${paidDeleteCamp.data.id}`,
      'DELETE',
      undefined,
      userCToken
    );
    assert.equal(nonAdminDelete.status, 403);

    // Permanently delete all test campaigns (paid active, already-closed, active full, unfunded pending)
    const delPaidRes = await apiCall(
      baseUrl,
      `/api/campaigns/${paidDeleteCamp.data.id}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(delPaidRes.status, 200);
    assert.equal(delPaidRes.data.refundAmount, 2.0);
    assert.equal(delPaidRes.data.removedTaskCount, 1);

    const delClosedRes = await apiCall(
      baseUrl,
      `/api/campaigns/${closeCleanupCamp.data.id}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(delClosedRes.status, 200);
    assert.equal(delClosedRes.data.refundAmount, 0); // Already refunded on close
    assert.equal(delClosedRes.data.removedTaskCount, 2);

    const delActiveRes = await apiCall(
      baseUrl,
      `/api/campaigns/${manualHttpsCamp.data.id}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(delActiveRes.status, 200);
    assert.equal(delActiveRes.data.refundAmount, 5.0);

    const delPendingRes = await apiCall(
      baseUrl,
      `/api/campaigns/${reuseSponsorDataUrlCamp.data.id}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(delPendingRes.status, 200);
    assert.equal(delPendingRes.data.refundAmount, 0);

    // Verify deleted campaigns are completely gone from public list, admin list, detail endpoint, My Quests, and DB tables
    const publicAfterDelete = await apiCall(baseUrl, '/api/campaigns', 'GET');
    const adminAfterDelete = await apiCall(baseUrl, '/api/campaigns?status=ALL', 'GET', undefined, adminToken);
    const pendingCampAfterDelete = await apiCall(
      baseUrl,
      '/api/admin/campaigns/pending',
      'GET',
      undefined,
      adminToken
    );
    const userCTasksAfterDelete = await apiCall(baseUrl, `/api/tasks/user/${userC.id}`, 'GET', undefined, userCToken);
    const detailGone = await apiCall(baseUrl, `/api/campaigns/${paidDeleteCamp.data.id}`, 'GET', undefined, adminToken);
    const userCBalanceAfterDelete = await apiCall(
      baseUrl,
      `/api/user/balance/${userC.id}`,
      'GET',
      undefined,
      userCToken
    );

    const deletedIds = new Set([
      paidDeleteCamp.data.id,
      closeCleanupCamp.data.id,
      manualHttpsCamp.data.id,
      reuseSponsorDataUrlCamp.data.id,
    ]);
    assert.equal(publicAfterDelete.data.some((c: any) => deletedIds.has(c.id)), false);
    assert.equal(adminAfterDelete.data.some((c: any) => deletedIds.has(c.id)), false);
    assert.equal(pendingCampAfterDelete.data.some((c: any) => deletedIds.has(c.id)), false);
    assert.equal(userCTasksAfterDelete.data.some((t: any) => deletedIds.has(t.campaignId)), false);
    assert.equal(detailGone.status, 404);
    assert.equal(userCBalanceAfterDelete.data.available, userCBalanceBeforeDelete.data.available);
    assert.equal(
      await prisma.taskInstance.count({ where: { campaignId: { in: Array.from(deletedIds) } } }),
      0
    );
    console.log('✅ DELETE-01: Close cleanup + permanent delete across Sponsor, Discover, Admin & My Quests verified.');

    // MULTI-01: Multi-select categories & verification methods (creation, filtering, submission & cleanup)
    const badCatRes = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        sponsorName: 'MultiBrand Protocol',
        title: 'Invalid Category Reject Test',
        category: 'COMMUNITY,BOGUS_CAT',
        rewardPerAction: 0.5,
        targetSlots: 5,
      },
      adminToken
    );
    assert.equal(badCatRes.status, 400);

    const badProofMethodCreateRes = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        sponsorName: 'MultiBrand Protocol',
        title: 'Invalid Proof Method Reject Test',
        proofType: 'SCREENSHOT_UPLOAD,MAGIC_PROOF',
        rewardPerAction: 0.5,
        targetSlots: 5,
      },
      adminToken
    );
    assert.equal(badProofMethodCreateRes.status, 400);

    const multiCamp = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        sponsorName: 'MultiBrand Protocol',
        title: 'Multi-Category & Multi-Method Quest',
        description: 'Supports Community + Social + Growth and Link + Screenshot + Feedback',
        category: ['COMMUNITY', 'SOCIAL', 'GROWTH'],
        proofType: ['LINK_SUBMISSION', 'SCREENSHOT_UPLOAD', 'TEXT_RESPONSE'],
        externalUrl: 'https://discord.gg/multibrand',
        rewardPerAction: 1.0,
        targetSlots: 5,
      },
      adminToken
    );
    assert.equal(multiCamp.status, 201);
    assert.equal(multiCamp.data.category, 'COMMUNITY,SOCIAL,GROWTH');
    assert.equal(multiCamp.data.proofType, 'LINK_SUBMISSION,SCREENSHOT_UPLOAD,TEXT_RESPONSE');

    const fundMultiCamp = await apiCall(
      baseUrl,
      `/api/campaigns/${multiCamp.data.id}/fund`,
      'POST',
      {},
      adminToken
    );
    assert.equal(fundMultiCamp.status, 200);

    // Filter by single category or single proof method returns multi-select campaign
    const filterBySocial = await apiCall(baseUrl, '/api/campaigns?category=SOCIAL', 'GET');
    assert.ok(filterBySocial.data.some((c: any) => c.id === multiCamp.data.id));

    const filterByScreenshot = await apiCall(baseUrl, '/api/campaigns?proofType=SCREENSHOT_UPLOAD', 'GET');
    assert.ok(filterByScreenshot.data.some((c: any) => c.id === multiCamp.data.id));

    // User E starts quest -> tries unenabled method (AUTOMATIC_MEMBERSHIP -> 400), then submits with TEXT_RESPONSE -> 200
    const startE_multi = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: multiCamp.data.id, userId: userE.id },
      userEToken
    );
    assert.equal(startE_multi.status, 201);

    const disabledMethodRes = await apiCall(
      baseUrl,
      `/api/tasks/${startE_multi.data.taskInstance.id}/verify`,
      'POST',
      { proofType: 'AUTOMATIC_MEMBERSHIP' },
      userEToken
    );
    assert.equal(disabledMethodRes.status, 400);

    const enabledTextMethodRes = await apiCall(
      baseUrl,
      `/api/tasks/${startE_multi.data.taskInstance.id}/verify`,
      'POST',
      {
        proofType: 'TEXT_RESPONSE',
        payload: 'Joined Discord and posted intro message via multi-method selector.',
      },
      userEToken
    );
    assert.equal(enabledTextMethodRes.status, 200);
    assert.equal(enabledTextMethodRes.data.status, 'PENDING');

    const storedMultiProof = await prisma.proof.findUnique({
      where: { taskInstanceId: startE_multi.data.taskInstance.id },
    });
    assert.equal(storedMultiProof?.proofType, 'TEXT_RESPONSE');

    // Clean up multi-select campaign cleanly via DELETE before final audit
    const delMultiRes = await apiCall(
      baseUrl,
      `/api/campaigns/${multiCamp.data.id}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(delMultiRes.status, 200);
    assert.equal(delMultiRes.data.refundAmount, 5.0);
    console.log('✅ MULTI-01: Multi-select categories & verification methods creation, filtering & submission verified.');

    // EDIT-XBIO-ALERTS-01: Campaign PATCH edit, automated X bio NQ-code check & Admin low-slot/completion alerts
    const editTargetCamp = await apiCall(
      baseUrl,
      '/api/campaigns',
      'POST',
      {
        sponsorName: 'Initial Sponsor Name',
        title: 'Original Editable Quest',
        description: 'Before edit description',
        category: 'COMMUNITY',
        proofType: 'TEXT_RESPONSE',
        instructions: 'Initial instructions',
        rewardPerAction: 1.0,
        targetSlots: 2,
      },
      adminToken
    );
    assert.equal(editTargetCamp.status, 201);
    const fundEditTarget = await apiCall(
      baseUrl,
      `/api/campaigns/${editTargetCamp.data.id}/fund`,
      'POST',
      {},
      adminToken
    );
    assert.equal(fundEditTarget.status, 200);

    // Non-admin PATCH blocked with 403
    const nonAdminPatch = await apiCall(
      baseUrl,
      `/api/campaigns/${editTargetCamp.data.id}`,
      'PATCH',
      { title: 'Hacker Edit' },
      userCToken
    );
    assert.equal(nonAdminPatch.status, 403);

    // Admin PATCH updates copy, sponsor, banner, multi-categories & multi-methods while ignoring escrow mutations
    const patchRes = await apiCall(
      baseUrl,
      `/api/campaigns/${editTargetCamp.data.id}`,
      'PATCH',
      {
        sponsorName: 'Rebranded Web3 Sponsor',
        title: 'Updated Editable Quest',
        description: 'Updated description text',
        categories: ['SOCIAL', 'CREATIVE'],
        proofTypes: ['LINK_SUBMISSION', 'TEXT_RESPONSE'],
        bannerUrl: 'https://cdn.example.com/banners/updated-banner.jpg',
        rewardPerAction: 999,
        targetSlots: 999,
      },
      adminToken
    );
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.data.campaign.project.name, 'Rebranded Web3 Sponsor');
    assert.equal(patchRes.data.campaign.title, 'Updated Editable Quest');
    assert.equal(patchRes.data.campaign.category, 'SOCIAL,CREATIVE');
    assert.equal(patchRes.data.campaign.proofType, 'LINK_SUBMISSION,TEXT_RESPONSE');
    assert.equal(patchRes.data.campaign.bannerUrl, 'https://cdn.example.com/banners/updated-banner.jpg');
    assert.equal(patchRes.data.campaign.rewardPerAction, 1.0);
    assert.equal(patchRes.data.campaign.targetSlots, 2);

    // Automated X Bio verification (`NQ-<referralCode>`)
    const userFRes = await apiCall(baseUrl, '/api/auth/telegram', 'POST', {
      mockUser: { telegramId: '10006', username: 'user_zeta', firstName: 'Zeta' },
    });
    assert.equal(userFRes.status, 200);
    const userF = userFRes.data.user;
    const userFToken = userFRes.data.sessionToken as string;
    assert.equal(userF.xVerified, false);

    // Cannot verify bio before binding handle
    const noHandleVerify = await apiCall(baseUrl, '/api/user/x-handle/verify-bio', 'POST', {}, userFToken);
    assert.equal(noHandleVerify.status, 400);

    const bindF = await apiCall(baseUrl, '/api/user/x-handle', 'POST', { xHandle: '@zeta_web3' }, userFToken);
    assert.equal(bindF.status, 200);
    assert.equal(bindF.data.xVerified, false);

    // Missing bio code returns 400
    XVerificationService.verifyBioContainsCode = async () => ({ checked: true, matched: false });
    const missingBioRes = await apiCall(baseUrl, '/api/user/x-handle/verify-bio', 'POST', {}, userFToken);
    assert.equal(missingBioRes.status, 400);

    // Matching NQ-<referralCode> in bio sets xVerified=true and grants one-time +3 Trust
    XVerificationService.verifyBioContainsCode = async (_handle, code) => {
      assert.equal(code, `NQ-${userF.referralCode}`);
      return { checked: true, matched: true };
    };
    const matchedBioRes = await apiCall(baseUrl, '/api/user/x-handle/verify-bio', 'POST', {}, userFToken);
    assert.equal(matchedBioRes.status, 200);
    assert.equal(matchedBioRes.data.xVerified, true);
    assert.equal(matchedBioRes.data.trustScore, 53);

    // Re-verifying is idempotent (no double Trust bonus)
    const repeatBioRes = await apiCall(baseUrl, '/api/user/x-handle/verify-bio', 'POST', {}, userFToken);
    assert.equal(repeatBioRes.status, 200);
    assert.equal(repeatBioRes.data.trustScore, 53);

    // Admin low-slot & 100% completion alerts via TelegramBotService.notifyAdmins
    const adminAlertMessages: string[] = [];
    TelegramBotService.notifyAdmins = async (msg: string) => {
      adminAlertMessages.push(msg);
    };

    const startF_edit = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: editTargetCamp.data.id, userId: userF.id },
      userFToken
    );
    assert.equal(startF_edit.status, 201);
    const submitF_edit = await apiCall(
      baseUrl,
      `/api/tasks/${startF_edit.data.taskInstance.id}/verify`,
      'POST',
      { proofType: 'TEXT_RESPONSE', payload: 'User F completion triggering low-slot alert.' },
      userFToken
    );
    assert.equal(submitF_edit.status, 200);

    const pendingAlerts1 = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    const proofF1 = pendingAlerts1.data.find((p: any) => p.taskInstanceId === startF_edit.data.taskInstance.id);
    assert.ok(proofF1);
    const approveF1 = await apiCall(
      baseUrl,
      `/api/admin/proofs/${proofF1.id}/decision`,
      'POST',
      { decision: 'APPROVE' },
      adminToken
    );
    assert.equal(approveF1.status, 200);
    assert.ok(adminAlertMessages.some((m) => m.includes('Low Remaining Slots')));

    // Second user completes final slot (2/2 -> 100% Completed alert)
    const startE_edit = await apiCall(
      baseUrl,
      '/api/tasks/start',
      'POST',
      { campaignId: editTargetCamp.data.id, userId: userE.id },
      userEToken
    );
    assert.equal(startE_edit.status, 201);
    const submitE_edit = await apiCall(
      baseUrl,
      `/api/tasks/${startE_edit.data.taskInstance.id}/verify`,
      'POST',
      { proofType: 'TEXT_RESPONSE', payload: 'User E completion triggering 100% alert.' },
      userEToken
    );
    assert.equal(submitE_edit.status, 200);

    const pendingAlerts2 = await apiCall(baseUrl, '/api/admin/proofs/pending', 'GET', undefined, adminToken);
    const proofAlertE2 = pendingAlerts2.data.find((p: any) => p.taskInstanceId === startE_edit.data.taskInstance.id);
    assert.ok(proofAlertE2);
    const approveAlertE2 = await apiCall(
      baseUrl,
      `/api/admin/proofs/${proofAlertE2.id}/decision`,
      'POST',
      { decision: 'APPROVE' },
      adminToken
    );
    assert.equal(approveAlertE2.status, 200);
    assert.ok(adminAlertMessages.some((m) => m.includes('Campaign Completed (100%)')));

    // Clean up edited test campaign & verify CLOSED campaigns reject PATCH
    const closeCompletedRes = await apiCall(
      baseUrl,
      `/api/campaigns/${editTargetCamp.data.id}/close`,
      'POST',
      {},
      adminToken
    );
    assert.equal(closeCompletedRes.status, 200);

    const closedPatchBlocked = await apiCall(
      baseUrl,
      `/api/campaigns/${editTargetCamp.data.id}`,
      'PATCH',
      { title: 'Should Fail On Closed' },
      adminToken
    );
    assert.equal(closedPatchBlocked.status, 400);

    const delEditCampRes = await apiCall(
      baseUrl,
      `/api/campaigns/${editTargetCamp.data.id}`,
      'DELETE',
      undefined,
      adminToken
    );
    assert.equal(delEditCampRes.status, 200);
    assert.equal(delEditCampRes.data.refundAmount, 0);
    console.log('✅ EDIT-XBIO-ALERTS-01: PATCH edit, X bio NQ-code verify & admin low/complete alerts verified.');

    const finalAudit = await apiCall(baseUrl, '/api/admin/ledger/audit', 'GET', undefined, adminToken);
    assert.equal(finalAudit.status, 200);
    assert.equal(finalAudit.data.totalReferralBonuses, 1.0);
    assert.equal(finalAudit.data.escrowBalanced, true);
    assert.equal(finalAudit.data.walletBalanced, true);
    assert.equal(finalAudit.data.isBalanced, true);
    console.log(
      `✅ FIN-08: Final Solvency Audit PASSED! Deposits=$${finalAudit.data.totalDeposits.toFixed(2)}, ` +
      `Fees=$${finalAudit.data.totalPlatformFees.toFixed(2)}, ` +
      `RefBonuses=$${finalAudit.data.totalReferralBonuses.toFixed(2)}, ` +
      `Earned=$${finalAudit.data.totalRewardsEarned.toFixed(2)}, ` +
      `Refunds=$${finalAudit.data.totalRefunds.toFixed(2)}, ` +
      `EscrowBalanced=${finalAudit.data.escrowBalanced}, WalletBalanced=${finalAudit.data.walletBalanced}\n`
    );

    // CORS strictness & IP Rate Limiter verification (SEC-01)
    const evilCors = await fetch(`${baseUrl}/api/auth/config`, {
      headers: { Origin: 'https://evil-phishing.example' },
    });
    assert.equal(evilCors.headers.get('access-control-allow-origin'), null);

    const tgCors = await fetch(`${baseUrl}/api/auth/config`, {
      headers: { Origin: 'https://web.telegram.org' },
    });
    assert.equal(tgCors.headers.get('access-control-allow-origin'), 'https://web.telegram.org');

    // Suite 1 used 2 admin-login calls; 3 more succeed/fail before 6th triggers HTTP 429
    for (let i = 0; i < 3; i++) {
      const attempt = await apiCall(baseUrl, '/api/auth/admin-login', 'POST', { passcode: 'wrong' });
      assert.equal(attempt.status, 401);
    }
    const rateLimitedAdmin = await apiCall(baseUrl, '/api/auth/admin-login', 'POST', { passcode: 'wrong' });
    assert.equal(rateLimitedAdmin.status, 429);
    console.log('✅ SEC-01: Strict CORS (Telegram Web allowed, unknown origin blocked) & 429 rate limiter verified.');

    // Health check endpoint checks (GET & HEAD across /health, /healthz, /api/health)
    for (const path of ['/health', '/healthz', '/api/health']) {
      const getHealth = await fetch(`${baseUrl}${path}`);
      assert.equal(getHealth.status, 200);
      assert.match(getHealth.headers.get('cache-control') || '', /no-store/);
      const healthBody = await getHealth.json();
      assert.equal(healthBody.status, 'ok');
      assert.equal(healthBody.database, 'connected');

      const headHealth = await fetch(`${baseUrl}${path}`, { method: 'HEAD' });
      assert.equal(headHealth.status, 200);
    }
    console.log('✅ HEALTH-01: GET & HEAD /health, /healthz, /api/health (no-store, db connected) verified.');

    console.log('🎉 ALL MASTER TEST PLAN API & INVARIANT SUITES PASSED 100%!\n');
  } finally {
    TelegramBotService.verifyChannelMembership = origVerifyMembership;
    TelegramBotService.notifyAdmins = origNotifyAdmins;
    XVerificationService.verifyBioContainsCode = origVerifyBio;
    if (prevPasscode === undefined) delete process.env.ADMIN_PASSCODE;
    else process.env.ADMIN_PASSCODE = prevPasscode;
    if (prevDemoSeed === undefined) delete process.env.ENABLE_DEMO_SEED;
    else process.env.ENABLE_DEMO_SEED = prevDemoSeed;
    if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prevToken;
    if (prevAdminIds === undefined) delete process.env.ADMIN_TELEGRAM_IDS;
    else process.env.ADMIN_TELEGRAM_IDS = prevAdminIds;
    if (prevSessionSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSessionSecret;
    server.close();
    await prisma.$disconnect();
  }
}

runTestPlan().catch((err) => {
  console.error('❌ Test Plan failed:', err);
  process.exit(1);
});

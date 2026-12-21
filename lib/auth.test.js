import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAuthManager } from './auth.js';
import { saveDiscordSession, deleteDiscordSession, SESSION_COOKIE_NAME } from './discordOAuth.js';

const OWNER_ID = '111111111111111111';
const STAFF_ID = '222222222222222222';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'meovv-auth-test-'));
}

function bearerReq(token) {
  return { headers: { authorization: `Bearer ${token}` }, cookies: {} };
}

function sessionReq(sid) {
  return { headers: {}, cookies: { [SESSION_COOKIE_NAME]: sid } };
}

function mockRes() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function withEnv(vars, fn) {
  const saved = {};
  for (const key of Object.keys(vars)) {
    saved[key] = process.env[key];
    if (vars[key] == null) delete process.env[key];
    else process.env[key] = vars[key];
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(vars)) {
      if (saved[key] == null) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test('discord token ของ staff ที่ถูกถอดสิทธิ์แล้วต้อง unauthenticated ไม่ใช่ owner', () => {
  withEnv({ ADMIN_PASSCODE: 'test-passcode', ADMIN_DISCORD_IDS: '' }, () => {
    let staff = { role: 'support', permissions: ['orders'], displayName: 'Staff A' };
    const auth = createAuthManager(tmpDir(), () => [], () => staff);
    const sid = 'test-sid-staff-revoked';
    saveDiscordSession(sid, { user: { id: STAFF_ID, username: 'staffa' } });
    try {
      const unlocked = auth.unlockViaDiscord(sessionReq(sid));
      assert.equal(unlocked.status, 200);

      const before = auth.getActorInfo(bearerReq(unlocked.token));
      assert.equal(before.authenticated, true);
      assert.equal(before.isOwner, false);
      assert.equal(before.role, 'support');

      // ถอดสิทธิ์ทีมงานออกทั้งหมด แต่ token เดิมยังไม่หมดอายุ
      staff = null;
      const after = auth.getActorInfo(bearerReq(unlocked.token));
      assert.equal(after.authenticated, false);
      assert.equal(after.isOwner, false);
      assert.equal(after.role, 'guest');
      assert.deepEqual(after.permissions, []);

      const res = mockRes();
      let nextCalled = false;
      auth.requireAdmin(bearerReq(unlocked.token), res, () => { nextCalled = true; });
      assert.equal(nextCalled, false);
      assert.equal(res.statusCode, 401);
    } finally {
      deleteDiscordSession(sid);
    }
  });
});

test('discord token ของ owner ที่ถูกถอดจากรายชื่อแอดมินแล้วต้อง 401 ไม่ใช่ owner ต่อ', () => {
  withEnv({ ADMIN_PASSCODE: 'test-passcode', ADMIN_DISCORD_IDS: '' }, () => {
    let adminIds = [OWNER_ID];
    const auth = createAuthManager(tmpDir(), () => adminIds, () => null);
    const sid = 'test-sid-owner-revoked';
    saveDiscordSession(sid, { user: { id: OWNER_ID, username: 'ownera' } });
    try {
      const unlocked = auth.unlockViaDiscord(sessionReq(sid));
      assert.equal(unlocked.status, 200);
      assert.equal(auth.getActorInfo(bearerReq(unlocked.token)).isOwner, true);

      adminIds = [];
      const after = auth.getActorInfo(bearerReq(unlocked.token));
      assert.equal(after.authenticated, false);
      assert.equal(after.isOwner, false);
      assert.equal(after.role, 'guest');

      const res = mockRes();
      auth.requirePermission('orders')(bearerReq(unlocked.token), res, () => {
        assert.fail('next ต้องไม่ถูกเรียก');
      });
      assert.equal(res.statusCode, 401);
    } finally {
      deleteDiscordSession(sid);
    }
  });
});

test('passcode token ยังเป็น owner เหมือนเดิม', () => {
  withEnv({ ADMIN_PASSCODE: 'test-passcode', ADMIN_DISCORD_IDS: '' }, () => {
    const auth = createAuthManager(tmpDir(), () => [], () => null);
    const loggedIn = auth.login('test-passcode');
    assert.equal(loggedIn.status, 200);
    const actor = auth.getActorInfo(bearerReq(loggedIn.token));
    assert.equal(actor.authenticated, true);
    assert.equal(actor.isOwner, true);
    assert.equal(actor.role, 'owner');
  });
});

test('first-run claim token ยังเป็น owner เหมือนเดิม', () => {
  withEnv({ ADMIN_PASSCODE: '', ADMIN_DISCORD_IDS: '', ADMIN_CLAIM_CODE: 'claim-code-test' }, () => {
    const auth = createAuthManager(tmpDir(), () => [], () => null);
    assert.equal(auth.claimFirstRun('claim-passcode', 'wrong').status, 403);
    const claimed = auth.claimFirstRun('claim-passcode', 'claim-code-test');
    assert.equal(claimed.status, 200);
    const actor = auth.getActorInfo(bearerReq(claimed.token));
    assert.equal(actor.authenticated, true);
    assert.equal(actor.isOwner, true);
    assert.equal(actor.role, 'owner');
  });
});

test('ไม่มี token เลยต้องเป็น guest และ requireAdmin ตอบ 401', () => {
  withEnv({ ADMIN_PASSCODE: 'test-passcode', ADMIN_DISCORD_IDS: '' }, () => {
    const auth = createAuthManager(tmpDir(), () => [], () => null);
    const actor = auth.getActorInfo({ headers: {}, cookies: {} });
    assert.equal(actor.authenticated, false);
    assert.equal(actor.role, 'guest');
    const res = mockRes();
    auth.requireAdmin({ headers: {}, cookies: {} }, res, () => assert.fail('next ต้องไม่ถูกเรียก'));
    assert.equal(res.statusCode, 401);
  });
});

test('listSessions ไม่โชว์ token เต็ม และเพิกถอนรายตัว/ทั้งหมดได้', () => {
  withEnv({ ADMIN_PASSCODE: 'test-passcode', ADMIN_DISCORD_IDS: OWNER_ID }, () => {
    const auth = createAuthManager(tmpDir(), () => [OWNER_ID], () => null);
    const pass = auth.login('test-passcode');
    const sid = 'test-sid-session-list';
    saveDiscordSession(sid, { user: { id: OWNER_ID, username: 'bossuser' } });
    try {
      const unlocked = auth.unlockViaDiscord(sessionReq(sid));
      assert.equal(unlocked.actor.actorTag, 'bossuser');

      const sessions = auth.listSessions(pass.token);
      assert.equal(sessions.length, 2);
      const serialized = JSON.stringify(sessions);
      assert.ok(!serialized.includes(pass.token));
      assert.ok(!serialized.includes(unlocked.token));
      const discordSession = sessions.find(x => x.via === 'discord');
      assert.equal(discordSession.username, 'bossuser');
      assert.equal(discordSession.actorId, OWNER_ID);
      assert.equal(sessions.find(x => x.via === 'passcode').current, true);

      const revoked = auth.revokeSession(discordSession.id);
      assert.equal(revoked.username, 'bossuser');
      assert.equal(auth.getActorInfo(bearerReq(unlocked.token)).authenticated, false);
      assert.equal(auth.revokeSession(discordSession.id), null);

      // เพิกถอนทั้งหมดยกเว้นเซสชันปัจจุบัน
      const second = auth.login('test-passcode');
      assert.equal(auth.revokeAllSessions({ exceptToken: pass.token }), 1);
      assert.equal(auth.getActorInfo(bearerReq(pass.token)).authenticated, true);
      assert.equal(auth.getActorInfo(bearerReq(second.token)).authenticated, false);
      assert.equal(auth.revokeAllSessions(), 1);
      assert.equal(auth.getActorInfo(bearerReq(pass.token)).authenticated, false);
    } finally {
      deleteDiscordSession(sid);
    }
  });
});

test('actor ของ discord token มี username จริงสำหรับ audit ไม่ใช่ค่าตายตัว', () => {
  withEnv({ ADMIN_PASSCODE: 'test-passcode', ADMIN_DISCORD_IDS: '' }, () => {
    const staff = { role: 'support', permissions: ['orders'], displayName: 'ชื่อแสดงทีมงาน' };
    const auth = createAuthManager(tmpDir(), () => [], () => staff);
    const sid = 'test-sid-actor-username';
    saveDiscordSession(sid, { user: { id: STAFF_ID, username: 'realstaff' } });
    try {
      const unlocked = auth.unlockViaDiscord(sessionReq(sid));
      const actor = auth.getActorInfo(bearerReq(unlocked.token));
      assert.equal(actor.actorUsername, 'realstaff');
      assert.equal(actor.actorId, STAFF_ID);
    } finally {
      deleteDiscordSession(sid);
    }
  });
});

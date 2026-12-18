/**
 * invite-admin 흐름 시험(handler.ts — 가짜 DB · Auth, 네트워크 · 키 없음).
 * 실행: node --test supabase/functions/invite-admin/*.test.mjs
 *
 * 가짜 DB 는 실제 DB 의 기본 키 중복(23505)과 보호 트리거(admins_guard — 마스터 · 마지막 활성 총괄, P0001)를 흉내 낸다.
 * 그래서 함수 쪽 검사를 빼도 DB 가 막는 경우는 "409 보호" 로, 함수 쪽 검사가 먼저 막는 경우는 각각의 문구로 구별해 본다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { authUserFrom, BAN_FOREVER, corsHeaders, googleEmail, handle, maskEmail, PENDING_LIMIT, suggestedName, TEXT } from './handler.ts';

const NOW = Date.parse('2026-12-17T03:00:00Z');
const ID = {
  master: '00000000-0000-4000-8000-0000000000a1',
  owner2: '00000000-0000-4000-8000-0000000000a2',
  songdo: '00000000-0000-4000-8000-0000000000b1',
  req: '00000000-0000-4000-8000-0000000000d1',
  pre: '00000000-0000-4000-8000-0000000000e1',
  stranger: '00000000-0000-4000-8000-0000000000f1',
};
const BEARER = 'Bearer token-of-caller';

function googleUser(id, email, extra = {}) {
  return {
    id,
    email,
    email_confirmed_at: '2026-12-01T00:00:00Z',
    last_sign_in_at: '2026-12-16T00:00:00Z',
    invited_at: null,
    banned_until: null,
    user_metadata: { full_name: '메타 이름' },
    identities: [{ provider: 'google', identity_data: { email, email_verified: true, full_name: `구글 ${email.split('@')[0]}` } }],
    ...extra,
  };
}

/** 가짜 세상. callerId 로 부른 사람을 고른다. */
function world(over = {}) {
  /** @type {any} 가짜 세상(필드를 시험마다 덧붙인다) */
  const w = {
    callerId: ID.master,
    users: new Map(),
    admins: [],
    approvals: [],
    centers: new Set(['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon']),
    bans: [],
    logs: [],
    calls: [],
    fail: {},
    ...over,
  };
  const addUser = (u) => w.users.set(u.id, u);
  addUser(googleUser(ID.master, 'slrudcast@gmail.com'));
  addUser(googleUser(ID.owner2, 'owner2@example.com'));
  addUser(googleUser(ID.songdo, 'songdo@example.com'));
  addUser(googleUser(ID.req, 'request@example.com'));
  addUser(googleUser(ID.pre, 'pre@example.com'));
  addUser(googleUser(ID.stranger, 'stranger@example.com'));
  w.admins.push(
    { id: ID.master, name: '원장', role: 'owner', center_id: null, created_at: '2026-12-01', is_master: true, is_active: true },
    { id: ID.owner2, name: '총괄 2', role: 'owner', center_id: null, created_at: '2026-12-02', is_master: false, is_active: true },
    { id: ID.songdo, name: '송도 실장', role: 'manager', center_id: 'songdo', created_at: '2026-12-03', is_master: false, is_active: true },
  );
  const liveOwners = (rows) => rows.filter((a) => a.role === 'owner' && a.is_active).length;
  /** admins_guard 흉내: 바뀐 뒤 상태가 규칙을 어기면 P0001 */
  const guard = (before, after) => {
    if (before?.is_master && (!after || after.role !== 'owner' || !after.is_active || !after.is_master)) return { code: 'P0001' };
    const rest = w.admins.filter((a) => a.id !== before?.id);
    if (before?.role === 'owner' && before.is_active && !(after?.role === 'owner' && after.is_active) && liveOwners(rest) === 0) return { code: 'P0001' };
    return null;
  };
  w.deps = {
    async getCaller(authorization) {
      w.calls.push(['getCaller', authorization]);
      return w.users.get(w.callerId) ?? null;
    },
    async getAdmin(id) {
      if (w.fail.getAdmin) throw new Error('db down');
      const a = w.admins.find((x) => x.id === id);
      return a ? { ...a } : null;
    },
    async listAdmins() {
      return w.admins.map((a) => ({ ...a }));
    },
    async countActiveOwners() {
      return w.fail.ownerCount ?? liveOwners(w.admins);
    },
    async insertAdmin(row) {
      w.calls.push(['insertAdmin', row]);
      if (w.fail.insertAdmin) return w.fail.insertAdmin;
      if (w.admins.some((a) => a.id === row.id)) return { code: '23505' };
      w.admins.push({ ...row, created_at: '2026-12-17', is_master: false, is_active: true });
      return null;
    },
    async updateAdmin(id, patch) {
      w.calls.push(['updateAdmin', id, patch]);
      const i = w.admins.findIndex((a) => a.id === id);
      const next = { ...w.admins[i], ...patch };
      const blocked = guard(w.admins[i], next);
      if (blocked) return blocked;
      w.admins[i] = next;
      return null;
    },
    async getApproval(email) {
      const r = w.approvals.find((x) => x.email === email);
      return r ? { ...r } : null;
    },
    async listApprovals() {
      return w.approvals.filter((r) => r.status !== 'rejected').map((r) => ({ ...r }));
    },
    async countPending() {
      return w.fail.pendingCount ?? w.approvals.filter((r) => r.status === 'pending').length;
    },
    async insertApproval(row) {
      w.calls.push(['insertApproval', row]);
      if (w.fail.insertApproval) return w.fail.insertApproval;
      if (w.approvals.some((r) => r.email === row.email)) return { code: '23505' };
      w.approvals.push({ user_id: null, role: null, center_id: null, created_at: 'now', updated_at: 'now', reviewed_by: null, ...row });
      return null;
    },
    async updateApproval(email, from, patch) {
      w.calls.push(['updateApproval', email, from, patch]);
      const r = w.approvals.find((x) => x.email === email && x.status === from);
      if (!r) return { count: 0, error: null };
      Object.assign(r, patch, { updated_at: 'later' });
      return { count: 1, error: null };
    },
    async deleteApproval(email, from) {
      w.calls.push(['deleteApproval', email, from]);
      const before = w.approvals.length;
      w.approvals = w.approvals.filter((x) => !(x.email === email && x.status === from));
      return { count: before - w.approvals.length, error: w.fail.deleteApproval ?? null };
    },
    async centerExists(id) {
      return w.centers.has(id);
    },
    async getAuthUser(id) {
      w.calls.push(['getAuthUser', id]);
      if (w.fail.getAuthUser) throw new Error('auth_user:unexpected_failure');
      return w.users.get(id) ?? null;
    },
    async setBan(id, banned) {
      w.calls.push(['setBan', id, banned]);
      if (w.fail.setBan) return w.fail.setBan;
      w.bans.push([id, banned]);
      const u = w.users.get(id);
      if (u) u.banned_until = banned ? '2126-01-01T00:00:00Z' : null;
      return null;
    },
    now: () => NOW,
    log: (code) => w.logs.push(code),
  };
  // 묶음 MC(supabase/multi-center.sql) 흉내: w.mc 가 true 면 표가 있는 DB. admin_centers_set 처럼 대표 센터를 고르고 줄을 맞춘다
  w.extra = [];
  if (w.mc) {
    const ORDER = ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon'];
    Object.assign(w.deps, {
      async centersReady() {
        if (w.fail.centersReady) throw new Error('probe');
        return true;
      },
      async extraCenters(ids) {
        if (w.fail.extraCenters) throw new Error('db');
        const m = new Map();
        for (const r of w.extra.filter((x) => ids.includes(x.admin_id))) m.set(r.admin_id, [...(m.get(r.admin_id) ?? []), r.center_id]);
        return m;
      },
      async setCenters(id, centers) {
        w.calls.push(['setCenters', id, centers]);
        if (w.fail.setCenters) return w.fail.setCenters;
        const a = w.admins.find((x) => x.id === id);
        if (!a) return { code: 'P0002' };
        const set = [...new Set(centers)];
        if (a.role === 'owner') {
          if (set.length) return { code: '22023' };
          w.extra = w.extra.filter((x) => x.admin_id !== id);
          return null;
        }
        if (!set.length || set.some((c) => !w.centers.has(c))) return { code: '22023' };
        const primary = set.includes(a.center_id) ? a.center_id : [...set].sort((x, y) => ORDER.indexOf(x) - ORDER.indexOf(y))[0];
        a.center_id = primary;
        w.extra = w.extra.filter((x) => x.admin_id !== id).concat(set.filter((c) => c !== primary).map((c) => ({ admin_id: id, center_id: c })));
        return null;
      },
    });
  }
  w.call = (body, opts = {}) =>
    handle({ method: opts.method ?? 'POST', authorization: opts.authorization === undefined ? BEARER : opts.authorization, body }, w.deps);
  w.as = (id) => {
    w.callerId = id;
    return w;
  };
  return w;
}

const admin = (w, id) => w.admins.find((a) => a.id === id);
const approval = (w, email) => w.approvals.find((a) => a.email === email);
const errorOf = (r) => r.body.error;

// ───────────────────── 공통 ─────────────────────

test('공통: POST 가 아니면 405, 토큰 없음 · 모양 틀림 401, 사용자 없음(만료) 401', async () => {
  const w = world();
  assert.equal((await w.call({ action: 'list' }, { method: 'GET' })).status, 405);
  for (const authorization of [null, '', 'Basic abc', 'Bearer ', 'bearer x']) {
    const r = await w.call({ action: 'list' }, { authorization });
    assert.deepEqual([r.status, errorOf(r)], [401, TEXT.login], String(authorization));
  }
  assert.equal(w.calls.filter((c) => c[0] === 'getCaller').length, 0, '토큰 모양이 틀리면 Auth 를 부르지 않는다');
  w.callerId = 'nobody';
  const r = await w.call({ action: 'claim' });
  assert.deepEqual([r.status, errorOf(r)], [401, TEXT.expired]);
});

test('공통: 모르는 action · 배열 · 빈 본문은 400, 깊은 곳 예외는 500 일반 문구(원문 숨김) + 기록 코드', async () => {
  const w = world();
  for (const body of [{ action: 'drop_table' }, [], null, {}, { action: 42 }]) {
    const r = await w.call(body);
    assert.deepEqual([r.status, errorOf(r)], [400, TEXT.unknown], JSON.stringify(body));
  }
  w.fail.getAdmin = true;
  const r = await w.call({ action: 'list' });
  assert.deepEqual([r.status, errorOf(r)], [500, TEXT.failed]);
  assert.equal(JSON.stringify(r.body).includes('db down'), false);
  assert.deepEqual(w.logs, ['internal']);
});

test('corsHeaders: 허용 목록이 비면 *, 목록에 있으면 그 출처, 없으면 첫 출처', () => {
  assert.equal(corsHeaders('https://x.test', [])['Access-Control-Allow-Origin'], '*');
  assert.equal(corsHeaders('https://b.test', ['https://a.test', 'https://b.test'])['Access-Control-Allow-Origin'], 'https://b.test');
  assert.equal(corsHeaders('https://evil.test', ['https://a.test'])['Access-Control-Allow-Origin'], 'https://a.test');
  assert.equal(corsHeaders(null, ['https://a.test'])['Access-Control-Allow-Origin'], 'https://a.test');
  assert.equal(corsHeaders(null, [])['Access-Control-Allow-Methods'], 'POST, OPTIONS');
});

// ───────────────────── Google 확인(스푸핑 막음) ─────────────────────

test('googleEmail: Google identity · 이메일 확인 · 같은 이메일일 때만, 대소문자 · 공백은 정리', () => {
  assert.equal(googleEmail(googleUser(ID.req, 'Request@Example.com ')), 'request@example.com');
  const base = googleUser(ID.req, 'request@example.com');
  assert.equal(googleEmail({ ...base, email_confirmed_at: null }), null, '이메일 확인 없음');
  assert.equal(googleEmail({ ...base, email: null }), null, '이메일 없음');
  assert.equal(googleEmail({ ...base, identities: [] }), null, 'identity 없음');
  assert.equal(googleEmail({ ...base, identities: null }), null, 'identity null');
  assert.equal(googleEmail({ ...base, identities: [{ provider: 'email', identity_data: { email: 'request@example.com', email_verified: true } }] }), null, '이메일 · 비밀번호 가입');
  assert.equal(googleEmail({ ...base, identities: [{ provider: 'github', identity_data: { email: 'request@example.com' } }] }), null, '다른 제공자');
  assert.equal(googleEmail({ ...base, identities: [{ provider: 'google', identity_data: { email: 'other@gmail.com', email_verified: true } }] }), null, 'Google 이메일과 계정 이메일이 다름');
  assert.equal(googleEmail({ ...base, identities: [{ provider: 'google', identity_data: { email: 'request@example.com', email_verified: false } }] }), null, 'Google 이 확인 안 함');
  assert.equal(googleEmail({ ...base, identities: [{ provider: 'google', identity_data: null }] }), null, 'identity_data 없음');
  // user_metadata 는 사용자가 고칠 수 있으므로 보지 않는다
  assert.equal(googleEmail({ ...base, identities: [{ provider: 'email', identity_data: {} }], user_metadata: { provider: 'google', email: 'request@example.com' } }), null);
  // 여러 identity 가운데 Google 하나가 맞으면 된다(이메일 + Google 연결 계정)
  assert.equal(googleEmail({ ...base, identities: [{ provider: 'email', identity_data: {} }, ...base.identities] }), 'request@example.com');
});

test('suggestedName: Google 프로필 이름 → user_metadata 순, 50자 넘거나 비면 다음 후보 · 없으면 null', () => {
  assert.equal(suggestedName(googleUser(ID.req, 'request@example.com')), '구글 request');
  assert.equal(suggestedName({ id: ID.req, identities: [{ provider: 'google', identity_data: { full_name: ' ' } }], user_metadata: { name: '메타' } }), '메타');
  assert.equal(suggestedName({ id: ID.req, identities: [{ provider: 'google', identity_data: { full_name: '가'.repeat(51) } }] }), null);
  assert.equal(suggestedName({ id: ID.req }), null);
});

test('claim · request_access: Google 이 아닌 계정(이메일 가입 · 이메일이 다른 identity · 미확인)은 403 이고 아무것도 쓰지 않는다', async () => {
  const w = world();
  w.approvals.push({ email: 'request@example.com', status: 'pre_approved', user_id: null, name: '사전', role: 'owner', center_id: null });
  const spoofs = [
    { identities: [{ provider: 'email', identity_data: { email: 'request@example.com', email_verified: true } }] },
    { identities: [{ provider: 'google', identity_data: { email: 'attacker@gmail.com', email_verified: true } }] },
    { email_confirmed_at: null },
    { identities: [{ provider: 'google', identity_data: { email: 'request@example.com', email_verified: false } }] },
  ];
  for (const extra of spoofs) {
    w.users.set(ID.req, googleUser(ID.req, 'request@example.com', extra));
    w.as(ID.req);
    for (const action of ['claim', 'request_access']) {
      const r = await w.call({ action, name: '공격' });
      assert.deepEqual([r.status, errorOf(r)], [403, TEXT.google], `${action} ${JSON.stringify(extra)}`);
    }
  }
  assert.equal(admin(w, ID.req), undefined, '사전 등록(총괄!)으로 편입되지 않음');
  assert.equal(approval(w, 'request@example.com').status, 'pre_approved', '사전 등록 줄 그대로');
  assert.equal(w.calls.filter((c) => c[0] === 'insertAdmin' || c[0] === 'insertApproval').length, 0);
});

// ───────────────────── claim ─────────────────────

test('claim: 이미 활성 관리자면 approved(마스터 표시 포함), 비활성 · 차단 중이면 disabled', async () => {
  const w = world();
  let r = await w.as(ID.master).call({ action: 'claim' });
  assert.deepEqual(r, { status: 200, body: { status: 'approved', admin: { id: ID.master, name: '원장', role: 'owner', center_id: null, is_master: true, center_ids: [] } } });
  r = await w.as(ID.songdo).call({ action: 'claim' });
  assert.deepEqual(r.body.admin, { id: ID.songdo, name: '송도 실장', role: 'manager', center_id: 'songdo', is_master: false, center_ids: ['songdo'] });
  admin(w, ID.songdo).is_active = false;
  assert.deepEqual((await w.call({ action: 'claim' })).body, { status: 'disabled' });
  admin(w, ID.songdo).is_active = true;
  w.users.get(ID.songdo).banned_until = '2126-01-01T00:00:00Z';
  assert.deepEqual((await w.call({ action: 'claim' })).body, { status: 'disabled' });
  w.users.get(ID.songdo).banned_until = '2026-01-01T00:00:00Z'; // 지난 차단
  assert.equal((await w.call({ action: 'claim' })).body.status, 'approved');
});

test('claim: 사전 등록(센터 관리자)이면 첫 로그인에 admins 로 편입되고 사전 등록 줄은 지워진다', async () => {
  const w = world();
  w.approvals.push({ email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '배곧 실장', role: 'manager', center_id: 'baegot' });
  const r = await w.as(ID.pre).call({ action: 'claim' });
  assert.deepEqual(r, { status: 200, body: { status: 'approved', admin: { id: ID.pre, name: '배곧 실장', role: 'manager', center_id: 'baegot', is_master: false, center_ids: ['baegot'] } } });
  assert.deepEqual({ ...admin(w, ID.pre), created_at: null }, { id: ID.pre, name: '배곧 실장', role: 'manager', center_id: 'baegot', created_at: null, is_master: false, is_active: true });
  assert.equal(approval(w, 'pre@example.com'), undefined);
  // 두 번째 로그인은 admins 를 먼저 본다
  assert.equal((await w.call({ action: 'claim' })).body.status, 'approved');
  assert.equal(w.calls.filter((c) => c[0] === 'insertAdmin').length, 1);
});

test('claim: 사전 등록(총괄)은 센터 없이, 계정 이메일이 대문자여도 소문자로 찾는다', async () => {
  const w = world();
  w.users.set(ID.pre, googleUser(ID.pre, 'PRE@Example.com'));
  w.approvals.push({ email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '새 총괄', role: 'owner', center_id: 'songdo' });
  const r = await w.as(ID.pre).call({ action: 'claim' });
  assert.equal(r.body.status, 'approved');
  assert.equal(admin(w, ID.pre).role, 'owner');
  assert.equal(admin(w, ID.pre).center_id, null, 'owner 에는 센터를 넣지 않는다');
});

test('claim: 대기 · 거절 · 미등록 상태를 그대로 알려 주고 아무것도 쓰지 않는다', async () => {
  const w = world();
  w.approvals.push(
    { email: 'request@example.com', status: 'pending', user_id: ID.req, name: '요청자', role: null, center_id: null },
    { email: 'stranger@example.com', status: 'rejected', user_id: ID.stranger, name: '거절', role: null, center_id: null },
  );
  assert.deepEqual((await w.as(ID.req).call({ action: 'claim' })).body, { status: 'pending', email: 'request@example.com' });
  assert.deepEqual((await w.as(ID.stranger).call({ action: 'claim' })).body, { status: 'rejected', email: 'stranger@example.com' });
  assert.deepEqual((await w.as(ID.pre).call({ action: 'claim' })).body, { status: 'unregistered', email: 'pre@example.com', suggested_name: '구글 pre' });
  assert.equal(w.calls.filter((c) => /^(insert|update|delete)/.test(c[0])).length, 0);
});

test('claim: 편입 중 admins 넣기 실패 — 중복은 409, 그 밖은 500 일반 문구 + 기록, 사전 등록 줄은 남긴다', async () => {
  const w = world();
  w.approvals.push({ email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '사전', role: 'manager', center_id: 'songdo' });
  w.fail.insertAdmin = { code: '23505' };
  let r = await w.as(ID.pre).call({ action: 'claim' });
  assert.deepEqual([r.status, errorOf(r)], [409, TEXT.already]);
  w.fail.insertAdmin = { code: '23503', message: 'insert or update on table "admins" violates foreign key' };
  r = await w.call({ action: 'claim' });
  assert.deepEqual([r.status, errorOf(r)], [500, TEXT.failed]);
  assert.deepEqual(w.logs, ['admin_insert:23503']);
  assert.ok(approval(w, 'pre@example.com'));
});

test('claim: 편입 뒤 사전 등록 줄 지우기가 실패해도 편입은 성공(기록만), 다음 로그인은 admins 로', async () => {
  const w = world();
  w.approvals.push({ email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '사전', role: 'manager', center_id: 'songdo' });
  w.fail.deleteApproval = { code: '57014' };
  const r = await w.as(ID.pre).call({ action: 'claim' });
  assert.equal(r.body.status, 'approved');
  assert.deepEqual(w.logs, ['approval_delete:57014']);
});

// ───────────────────── request_access ─────────────────────

test('request_access: 미등록 Google 계정 → 대기 줄(소문자 이메일 · user_id · 이름), 이름 없으면 Google 이름', async () => {
  const w = world();
  w.users.set(ID.req, googleUser(ID.req, 'Request@Example.com'));
  const r = await w.as(ID.req).call({ action: 'request_access', name: '  청라 실장  ' });
  assert.deepEqual(r, { status: 200, body: { status: 'pending', email: 'request@example.com' } });
  assert.deepEqual(
    (({ email, status, user_id, name, role, center_id }) => ({ email, status, user_id, name, role, center_id }))(approval(w, 'request@example.com')),
    { email: 'request@example.com', status: 'pending', user_id: ID.req, name: '청라 실장', role: null, center_id: null },
  );
  const w2 = world();
  await w2.as(ID.req).call({ action: 'request_access' });
  assert.equal(approval(w2, 'request@example.com').name, '구글 request');
});

test('request_access: 요청 본문의 role · center_id · status · email 은 무시한다(스스로 권한 지정 불가)', async () => {
  const w = world();
  await w.as(ID.req).call({ action: 'request_access', name: '나', role: 'owner', center_id: 'songdo', status: 'pre_approved', email: 'slrudcast@gmail.com', user_id: ID.master });
  const row = approval(w, 'request@example.com');
  assert.deepEqual([row.status, row.role, row.center_id, row.user_id], ['pending', null, null, ID.req]);
  assert.equal(approval(w, 'slrudcast@gmail.com'), undefined);
  assert.equal(admin(w, ID.req), undefined);
});

test('request_access: 이름이 50자 넘거나 이름 · Google 이름이 모두 없으면 400', async () => {
  const w = world();
  let r = await w.as(ID.req).call({ action: 'request_access', name: '가'.repeat(51) });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.name]);
  w.users.set(ID.req, { ...googleUser(ID.req, 'request@example.com'), user_metadata: {}, identities: [{ provider: 'google', identity_data: { email: 'request@example.com', email_verified: true } }] });
  r = await w.call({ action: 'request_access' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.name]);
  assert.equal(w.approvals.length, 0);
});

test('request_access: 이미 관리자 409, 이미 대기 200(새 줄 없음), 거절된 계정 403(재요청 막음)', async () => {
  const w = world();
  let r = await w.as(ID.songdo).call({ action: 'request_access', name: '송도' });
  assert.deepEqual([r.status, errorOf(r)], [409, TEXT.already]);
  w.approvals.push({ email: 'request@example.com', status: 'pending', user_id: ID.req, name: '첫 요청', role: null, center_id: null });
  r = await w.as(ID.req).call({ action: 'request_access', name: '두 번째' });
  assert.deepEqual(r, { status: 200, body: { status: 'pending', email: 'request@example.com' } });
  assert.equal(approval(w, 'request@example.com').name, '첫 요청', '덮어쓰지 않음');
  w.approvals.push({ email: 'stranger@example.com', status: 'rejected', user_id: ID.stranger, name: '거절', role: null, center_id: null });
  r = await w.as(ID.stranger).call({ action: 'request_access', name: '다시' });
  assert.deepEqual([r.status, errorOf(r)], [403, TEXT.rejected]);
  assert.equal(approval(w, 'stranger@example.com').status, 'rejected');
  assert.equal(w.calls.filter((c) => c[0] === 'insertApproval').length, 0);
});

test('request_access: 사전 등록이 있으면 요청 대신 바로 편입', async () => {
  const w = world();
  w.approvals.push({ email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '사전', role: 'manager', center_id: 'gimpo' });
  const r = await w.as(ID.pre).call({ action: 'request_access', name: '무시' });
  assert.deepEqual(r.body, { status: 'approved', admin: { id: ID.pre, name: '사전', role: 'manager', center_id: 'gimpo', is_master: false, center_ids: ['gimpo'] } });
  assert.equal(approval(w, 'pre@example.com'), undefined);
});

test(`request_access: 대기 요청이 ${PENDING_LIMIT}건 이상이면 429, 그보다 적으면 받는다`, async () => {
  const w = world();
  w.fail.pendingCount = PENDING_LIMIT;
  let r = await w.as(ID.req).call({ action: 'request_access', name: '요청' });
  assert.deepEqual([r.status, errorOf(r)], [429, TEXT.tooMany]);
  assert.equal(w.approvals.length, 0);
  w.fail.pendingCount = PENDING_LIMIT - 1;
  r = await w.call({ action: 'request_access', name: '요청' });
  assert.equal(r.status, 200);
});

test('request_access: 동시에 같은 이메일이 들어오면(23505) 다시 읽어 대기로 답하고, 그 밖의 DB 오류는 500', async () => {
  const w = world();
  w.fail.insertApproval = { code: '23505' };
  // 다른 요청이 먼저 넣은 줄
  const orig = w.deps.getApproval;
  let n = 0;
  w.deps.getApproval = async (email) => (n++ === 0 ? null : { email, status: 'pending', user_id: ID.req, name: '먼저', role: null, center_id: null });
  let r = await w.as(ID.req).call({ action: 'request_access', name: '요청' });
  assert.deepEqual(r.body, { status: 'pending', email: 'request@example.com' });
  w.deps.getApproval = orig;
  r = await w.call({ action: 'request_access', name: '요청' });
  assert.deepEqual([r.status, errorOf(r)], [409, TEXT.race]);
  w.fail.insertApproval = { code: '23514', message: 'violates check constraint' };
  r = await w.call({ action: 'request_access', name: '요청' });
  assert.deepEqual([r.status, errorOf(r)], [500, TEXT.failed]);
  assert.deepEqual(w.logs, ['approval_insert:23514']);
});

// ───────────────────── 총괄 관리자 문 ─────────────────────

const OWNER_ACTIONS = ['list', 'pre_approve', 'cancel_pre_approve', 'approve_request', 'reject_request', 'update', 'disable', 'enable', 'invite'];

test('총괄 전용 액션: 미등록 · 센터 관리자 · 비활성 총괄 · 차단 중 총괄은 403 이고 아무것도 바꾸지 않는다', async () => {
  const w = world();
  w.approvals.push({ email: 'request@example.com', status: 'pending', user_id: ID.req, name: '요청', role: null, center_id: null });
  const callers = [
    () => w.as(ID.stranger),
    () => w.as(ID.songdo),
    () => {
      admin(w, ID.owner2).is_active = false;
      return w.as(ID.owner2);
    },
    () => {
      admin(w, ID.owner2).is_active = true;
      w.users.get(ID.owner2).banned_until = '2126-01-01T00:00:00Z';
      return w.as(ID.owner2);
    },
  ];
  for (const pick of callers) {
    pick();
    for (const action of OWNER_ACTIONS) {
      const r = await w.call({ action, user_id: ID.songdo, email: 'request@example.com', role: 'owner', name: '해킹', center_id: null });
      assert.deepEqual([r.status, errorOf(r)], [403, TEXT.ownerOnly], `${w.callerId} ${action}`);
    }
  }
  assert.equal(w.calls.filter((c) => /^(insert|update|delete|setBan)/.test(c[0])).length, 0);
  assert.equal(approval(w, 'request@example.com').status, 'pending');
});

test('invite(예전 화면의 메일 초대)는 총괄에게도 400 안내 — 메일을 보내지 않는다', async () => {
  const w = world();
  const r = await w.call({ action: 'invite', email: 'new@example.com', name: '새', center_id: 'songdo', redirect_to: 'https://x/admin/reset/' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.inviteGone]);
  assert.equal(w.calls.filter((c) => c[0] !== 'getCaller').length, 0);
});

// ───────────────────── list ─────────────────────

test('list: 관리자(예전 화면 칸 + is_master · is_active, disabled = 비활성 또는 차단) + 사전 등록 + 대기, 거절 · user_id · reviewed_by 는 빼고', async () => {
  const w = world();
  admin(w, ID.songdo).is_active = false;
  w.users.get(ID.owner2).banned_until = '2126-01-01T00:00:00Z';
  w.users.get(ID.owner2).email_confirmed_at = null;
  w.approvals.push(
    { email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '사전', role: 'manager', center_id: 'gimpo', created_at: 'c1', updated_at: 'u1', reviewed_by: ID.master },
    { email: 'request@example.com', status: 'pending', user_id: ID.req, name: '요청', role: null, center_id: null, created_at: 'c2', updated_at: 'u2', reviewed_by: null },
    { email: 'stranger@example.com', status: 'rejected', user_id: ID.stranger, name: '거절', role: null, center_id: null, created_at: 'c3', updated_at: 'u3', reviewed_by: ID.master },
  );
  // owner2 는 차단 중이지만 is_active 인 총괄 — 문은 막히고, 원장님으로 목록을 본다
  const r = await w.as(ID.master).call({ action: 'list' });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), ['admins', 'multi_center', 'pending', 'pre_approved']);
  assert.equal(r.body.multi_center, false, '묶음 MC 를 묻지 못하는 진입점은 묶음 전');
  assert.deepEqual(r.body.admins[0], {
    id: ID.master,
    name: '원장',
    role: 'owner',
    center_id: null,
    created_at: '2026-12-01',
    is_master: true,
    is_active: true,
    email: 'slrudcast@gmail.com',
    last_sign_in_at: '2026-12-16T00:00:00Z',
    invited_at: null,
    confirmed: true,
    disabled: false,
    center_ids: [],
  });
  assert.deepEqual(
    r.body.admins.map((a) => [a.id, a.disabled, a.is_active, a.confirmed]),
    [
      [ID.master, false, true, true],
      [ID.owner2, true, true, false],
      [ID.songdo, true, false, true],
    ],
  );
  assert.deepEqual(r.body.pre_approved, [{ email: 'pre@example.com', name: '사전', role: 'manager', center_id: 'gimpo', center_ids: ['gimpo'], created_at: 'c1', updated_at: 'u1' }]);
  assert.deepEqual(r.body.pending, [{ email: 'request@example.com', name: '요청', role: null, center_id: null, center_ids: [], created_at: 'c2', updated_at: 'u2' }]);
  assert.equal(JSON.stringify(r.body).includes('stranger@example.com'), false);
});

test('authUserFrom: 없는 계정(404 · user_not_found)만 null, 그 밖의 Auth 조회 오류는 던진다(삼키지 않음)', () => {
  const user = { id: ID.songdo, email: 'songdo@example.com' };
  assert.equal(authUserFrom({ data: { user }, error: null }), user);
  assert.equal(authUserFrom({ data: { user: null }, error: null }), null);
  assert.equal(authUserFrom({ data: null, error: null }), null);
  assert.equal(authUserFrom({ data: { user: null }, error: { status: 404, code: 'user_not_found' } }), null);
  assert.equal(authUserFrom({ data: { user: null }, error: { code: 'user_not_found' } }), null);
  assert.equal(authUserFrom({ data: { user: null }, error: { status: 404 } }), null);
  assert.throws(() => authUserFrom({ data: { user: null }, error: { status: 500, code: 'unexpected_failure' } }), /auth_user:unexpected_failure/);
  assert.throws(() => authUserFrom({ data: { user: null }, error: { status: 503 } }), /auth_user:503/);
  assert.throws(() => authUserFrom({ data: { user: null }, error: { status: 403, code: 'not_admin' } }), /auth_user:not_admin/);
  assert.throws(() => authUserFrom({ data: { user: null }, error: {} }), /auth_user:unknown/);
});

test('list: Auth 조회가 실패한 계정은 이메일 없이 보여 주고 목록은 200(기록만 남김)', async () => {
  const w = world();
  w.fail.getAuthUser = true;
  const r = await w.call({ action: 'list' });
  assert.equal(r.status, 200);
  assert.equal(r.body.admins.length, 3);
  assert.ok(r.body.admins.every((a) => a.email === null));
  assert.ok(w.logs.includes('auth_user_read'));
});

test('list: Auth 사용자를 못 찾으면 이메일 null · confirmed false 로 그대로 보여 준다', async () => {
  const w = world();
  w.users.delete(ID.songdo);
  const r = await w.call({ action: 'list' });
  const row = r.body.admins.find((a) => a.id === ID.songdo);
  assert.deepEqual([row.email, row.confirmed, row.disabled, row.last_sign_in_at], [null, false, false, null]);
});

// ───────────────────── pre_approve · cancel_pre_approve ─────────────────────

test('pre_approve: 입력 확인(이메일 · 이름 · 권한 · 센터, 총괄에게 센터 지정 금지)', async () => {
  const w = world();
  const cases = [
    [{ email: 'bad', name: '가', role: 'manager', center_id: 'songdo' }, TEXT.email],
    [{ email: `${'a'.repeat(250)}@x.co`, name: '가', role: 'manager', center_id: 'songdo' }, TEXT.email],
    [{ email: 'new@example.com', name: '', role: 'manager', center_id: 'songdo' }, TEXT.name],
    [{ email: 'new@example.com', name: '가'.repeat(51), role: 'manager', center_id: 'songdo' }, TEXT.name],
    [{ email: 'new@example.com', name: '가', role: 'center_admin', center_id: 'songdo' }, TEXT.role],
    [{ email: 'new@example.com', name: '가', center_id: 'songdo' }, TEXT.role],
    [{ email: 'new@example.com', name: '가', role: 'manager' }, TEXT.center],
    [{ email: 'new@example.com', name: '가', role: 'manager', center_id: 'nowhere' }, TEXT.center],
    [{ email: 'new@example.com', name: '가', role: 'owner', center_id: 'songdo' }, TEXT.ownerCenter],
  ];
  for (const [body, message] of cases) {
    const r = await w.call({ action: 'pre_approve', ...body });
    assert.deepEqual([r.status, errorOf(r)], [400, message], JSON.stringify(body));
  }
  assert.equal(w.approvals.length, 0);
});

test('pre_approve: 새 이메일 → 사전 등록(소문자 · 확인한 사람), 총괄은 센터 null(빈 글자 · null 모두 허용)', async () => {
  const w = world();
  let r = await w.call({ action: 'pre_approve', email: ' New@Example.com ', name: ' 김포 실장 ', role: 'manager', center_id: 'gimpo' });
  assert.deepEqual(r, { status: 200, body: { status: 'pre_approved', email: 'new@example.com' } });
  assert.deepEqual(
    (({ email, status, name, role, center_id, reviewed_by }) => ({ email, status, name, role, center_id, reviewed_by }))(approval(w, 'new@example.com')),
    { email: 'new@example.com', status: 'pre_approved', name: '김포 실장', role: 'manager', center_id: 'gimpo', reviewed_by: ID.master },
  );
  for (const center_id of [null, '', undefined]) {
    const email = `boss${String(center_id)}@example.com`.toLowerCase();
    r = await w.call({ action: 'pre_approve', email, name: '총괄', role: 'owner', center_id });
    assert.equal(r.status, 200);
    assert.equal(approval(w, email).center_id, null);
  }
});

test('pre_approve: 이미 관리자인 이메일(대소문자 무시)은 409', async () => {
  const w = world();
  const r = await w.call({ action: 'pre_approve', email: 'SongDo@Example.com', name: '가', role: 'owner' });
  assert.deepEqual([r.status, errorOf(r)], [409, TEXT.already]);
  assert.equal(w.approvals.length, 0);
});

test('pre_approve: 기존 관리자의 Auth 조회가 실패하면 "이미 관리자" 판정을 못 하므로 500 — 사전 등록 · 승인을 쓰지 않는다', async () => {
  const w = world();
  w.fail.getAuthUser = true;
  for (const email of ['songdo@example.com', 'new@example.com']) {
    const r = await w.call({ action: 'pre_approve', email, name: '가', role: 'manager', center_id: 'songdo' });
    assert.deepEqual([r.status, errorOf(r)], [500, TEXT.failed], email);
  }
  assert.equal(w.calls.some(([c]) => c === 'insertApproval' || c === 'updateApproval' || c === 'insertAdmin'), false);
  assert.equal(w.approvals.length, 0);
  assert.ok(w.logs.includes('auth_user_read'));
  // 조회가 돌아오면 같은 요청이 그대로 판정된다(이미 관리자 409 · 새 이메일 200)
  w.fail.getAuthUser = false;
  assert.equal((await w.call({ action: 'pre_approve', email: 'songdo@example.com', name: '가', role: 'owner' })).status, 409);
  assert.equal((await w.call({ action: 'pre_approve', email: 'new@example.com', name: '가', role: 'owner' })).status, 200);
});

test('pre_approve: 같은 이메일의 대기 요청이 있으면 지정한 권한으로 바로 승인(요청 줄 지움)', async () => {
  const w = world();
  w.approvals.push({ email: 'request@example.com', status: 'pending', user_id: ID.req, name: '요청 이름', role: null, center_id: null });
  const r = await w.call({ action: 'pre_approve', email: 'request@example.com', name: '청라 실장', role: 'manager', center_id: 'cheongna' });
  assert.deepEqual(r.body, { status: 'approved', admin: { id: ID.req, name: '청라 실장', role: 'manager', center_id: 'cheongna', is_master: false, center_ids: ['cheongna'] } });
  assert.equal(approval(w, 'request@example.com'), undefined);
  assert.equal(admin(w, ID.req).role, 'manager');
});

test('pre_approve: 거절 · 사전 등록 줄은 사전 등록으로 고친다(거절을 되돌리는 길), 그 사이 바뀌면 409', async () => {
  const w = world();
  w.approvals.push(
    { email: 'stranger@example.com', status: 'rejected', user_id: ID.stranger, name: '거절', role: null, center_id: null },
    { email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '예전', role: 'manager', center_id: 'songdo' },
  );
  let r = await w.call({ action: 'pre_approve', email: 'stranger@example.com', name: '다시 받음', role: 'manager', center_id: 'sanbon' });
  assert.deepEqual(r.body, { status: 'pre_approved', email: 'stranger@example.com' });
  assert.deepEqual([approval(w, 'stranger@example.com').status, approval(w, 'stranger@example.com').center_id], ['pre_approved', 'sanbon']);
  // 거절됐던 사람이 다시 로그인하면 편입
  r = await w.as(ID.stranger).call({ action: 'claim' });
  assert.equal(r.body.status, 'approved');
  w.as(ID.master);
  r = await w.call({ action: 'pre_approve', email: 'pre@example.com', name: '새 이름', role: 'owner', center_id: null });
  assert.deepEqual([approval(w, 'pre@example.com').name, approval(w, 'pre@example.com').role, approval(w, 'pre@example.com').center_id], ['새 이름', 'owner', null]);
  // 고치는 사이에 줄이 바뀐 경우
  w.deps.updateApproval = async () => ({ count: 0, error: null });
  r = await w.call({ action: 'pre_approve', email: 'pre@example.com', name: '또', role: 'owner' });
  assert.deepEqual([r.status, errorOf(r)], [409, TEXT.race]);
  w.deps.updateApproval = async () => ({ count: 0, error: { code: '42501' } });
  r = await w.call({ action: 'pre_approve', email: 'pre@example.com', name: '또', role: 'owner' });
  assert.deepEqual([r.status, errorOf(r)], [500, TEXT.failed]);
});

test('pre_approve: 넣는 사이 같은 이메일이 생기면(23505) 409, 그 밖은 500', async () => {
  const w = world();
  w.fail.insertApproval = { code: '23505' };
  let r = await w.call({ action: 'pre_approve', email: 'new@example.com', name: '가', role: 'owner' });
  assert.deepEqual([r.status, errorOf(r)], [409, TEXT.race]);
  w.fail.insertApproval = { code: '23503' };
  r = await w.call({ action: 'pre_approve', email: 'new@example.com', name: '가', role: 'owner' });
  assert.deepEqual([r.status, errorOf(r)], [500, TEXT.failed]);
});

test('cancel_pre_approve: 사전 등록만 지운다(대기 요청 · 없는 이메일은 404), 이메일 모양 틀림 400', async () => {
  const w = world();
  w.approvals.push(
    { email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '사전', role: 'owner', center_id: null },
    { email: 'request@example.com', status: 'pending', user_id: ID.req, name: '요청', role: null, center_id: null },
  );
  assert.deepEqual(await w.call({ action: 'cancel_pre_approve', email: 'PRE@example.com' }), { status: 200, body: { ok: true } });
  assert.equal(approval(w, 'pre@example.com'), undefined);
  let r = await w.call({ action: 'cancel_pre_approve', email: 'request@example.com' });
  assert.deepEqual([r.status, errorOf(r)], [404, TEXT.noPre]);
  assert.ok(approval(w, 'request@example.com'));
  r = await w.call({ action: 'cancel_pre_approve', email: 'none@example.com' });
  assert.equal(r.status, 404);
  r = await w.call({ action: 'cancel_pre_approve', email: 'x' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.email]);
});

// ───────────────────── approve_request · reject_request ─────────────────────

test('approve_request: 대기 요청을 지정한 권한 · 센터로 승인(이름은 고치거나 요청 이름 그대로), 요청 줄 지움', async () => {
  const w = world();
  w.approvals.push({ email: 'request@example.com', status: 'pending', user_id: ID.req, name: '요청 이름', role: null, center_id: null });
  const r = await w.call({ action: 'approve_request', email: 'request@example.com', role: 'manager', center_id: 'songdo' });
  assert.deepEqual(r.body, { status: 'approved', admin: { id: ID.req, name: '요청 이름', role: 'manager', center_id: 'songdo', is_master: false, center_ids: ['songdo'] } });
  assert.equal(approval(w, 'request@example.com'), undefined);
  // 승인된 사람이 로그인
  assert.equal((await w.as(ID.req).call({ action: 'claim' })).body.status, 'approved');

  const w2 = world();
  w2.approvals.push({ email: 'request@example.com', status: 'pending', user_id: ID.req, name: '요청 이름', role: null, center_id: null });
  await w2.call({ action: 'approve_request', email: 'request@example.com', name: '새 총괄', role: 'owner', center_id: null });
  assert.deepEqual([admin(w2, ID.req).name, admin(w2, ID.req).role, admin(w2, ID.req).center_id], ['새 총괄', 'owner', null]);
});

test('approve_request: 대기가 아니면 404, 입력 틀림 400, 이미 관리자 409', async () => {
  const w = world();
  w.approvals.push(
    { email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '사전', role: 'owner', center_id: null },
    { email: 'request@example.com', status: 'pending', user_id: ID.req, name: '요청', role: null, center_id: null },
  );
  let r = await w.call({ action: 'approve_request', email: 'pre@example.com', role: 'owner' });
  assert.deepEqual([r.status, errorOf(r)], [404, TEXT.noPending]);
  r = await w.call({ action: 'approve_request', email: 'none@example.com', role: 'owner' });
  assert.equal(r.status, 404);
  r = await w.call({ action: 'approve_request', email: 'nope', role: 'owner' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.email]);
  r = await w.call({ action: 'approve_request', email: 'request@example.com' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.role]);
  r = await w.call({ action: 'approve_request', email: 'request@example.com', role: 'manager', center_id: 'nowhere' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.center]);
  r = await w.call({ action: 'approve_request', email: 'request@example.com', role: 'owner', center_id: 'songdo' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.ownerCenter]);
  r = await w.call({ action: 'approve_request', email: 'request@example.com', name: '가'.repeat(51), role: 'owner' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.name]);
  assert.equal(admin(w, ID.req), undefined);
  w.admins.push({ id: ID.req, name: '이미', role: 'manager', center_id: 'songdo', created_at: 'x', is_master: false, is_active: true });
  r = await w.call({ action: 'approve_request', email: 'request@example.com', role: 'owner' });
  assert.deepEqual([r.status, errorOf(r)], [409, TEXT.already]);
  assert.equal(admin(w, ID.req).role, 'manager', '이미 있는 줄을 올리지 않는다');
});

test('reject_request: 대기 → 거절(확인한 사람), 거절된 사람은 claim 거절 · 재요청 403, 대기가 아니면 404', async () => {
  const w = world();
  w.approvals.push({ email: 'request@example.com', status: 'pending', user_id: ID.req, name: '요청', role: null, center_id: null });
  assert.deepEqual(await w.call({ action: 'reject_request', email: 'Request@example.com' }), { status: 200, body: { ok: true } });
  assert.deepEqual([approval(w, 'request@example.com').status, approval(w, 'request@example.com').reviewed_by], ['rejected', ID.master]);
  let r = await w.call({ action: 'reject_request', email: 'request@example.com' });
  assert.deepEqual([r.status, errorOf(r)], [404, TEXT.noPending]);
  r = await w.call({ action: 'reject_request', email: '' });
  assert.equal(r.status, 400);
  assert.deepEqual((await w.as(ID.req).call({ action: 'claim' })).body, { status: 'rejected', email: 'request@example.com' });
  r = await w.call({ action: 'request_access', name: '다시' });
  assert.deepEqual([r.status, errorOf(r)], [403, TEXT.rejected]);
  w.as(ID.master);
  w.approvals.push({ email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '사전', role: 'owner', center_id: null });
  r = await w.call({ action: 'reject_request', email: 'pre@example.com' });
  assert.equal(r.status, 404, '사전 등록은 거절이 아니라 취소로');
  w.approvals.push({ email: 'other@example.com', status: 'pending', user_id: ID.stranger, name: '요청', role: null, center_id: null });
  w.deps.updateApproval = async () => ({ count: 0, error: { code: '40001' } });
  r = await w.call({ action: 'reject_request', email: 'other@example.com' });
  assert.deepEqual([r.status, errorOf(r)], [500, TEXT.failed]);
});

// ───────────────────── update ─────────────────────

test('update: 대상 확인(uuid 모양 400 · 없는 계정 404), 바꿀 것 없음 400, 권한 값 틀림 400', async () => {
  const w = world();
  let r = await w.call({ action: 'update', user_id: 'not-a-uuid', name: '가' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.target]);
  r = await w.call({ action: 'update', user_id: ID.stranger, name: '가' });
  assert.deepEqual([r.status, errorOf(r)], [404, TEXT.notAdmin]);
  r = await w.call({ action: 'update', user_id: ID.songdo });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.nothing]);
  r = await w.call({ action: 'update', user_id: ID.songdo, role: 'admin' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.role]);
  r = await w.call({ action: 'update', user_id: ID.songdo, name: '   ' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.name]);
  assert.equal(w.calls.filter((c) => c[0] === 'updateAdmin').length, 0);
});

test('update: 예전 화면 요청 모양(이름 · 센터)이 그대로 된다, 총괄에게 센터 지정은 400', async () => {
  const w = world();
  assert.equal((await w.call({ action: 'update', user_id: ID.songdo, name: '송도 원장', center_id: 'cheongna' })).status, 200);
  assert.deepEqual([admin(w, ID.songdo).name, admin(w, ID.songdo).center_id, admin(w, ID.songdo).role], ['송도 원장', 'cheongna', 'manager']);
  let r = await w.call({ action: 'update', user_id: ID.songdo, center_id: 'nowhere' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.center]);
  r = await w.call({ action: 'update', user_id: ID.owner2, center_id: 'songdo' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.ownerCenter]);
  assert.equal((await w.call({ action: 'update', user_id: ID.owner2, name: '총괄 둘' })).status, 200);
  assert.deepEqual(w.calls.filter((c) => c[0] === 'updateAdmin').at(-1), ['updateAdmin', ID.owner2, { name: '총괄 둘' }]);
});

test('update: 센터 관리자 → 총괄 승격은 센터를 비우고, 총괄 → 센터 관리자 강등은 센터가 있어야 한다', async () => {
  const w = world();
  assert.equal((await w.call({ action: 'update', user_id: ID.songdo, role: 'owner' })).status, 200);
  assert.deepEqual([admin(w, ID.songdo).role, admin(w, ID.songdo).center_id], ['owner', null]);
  let r = await w.call({ action: 'update', user_id: ID.owner2, role: 'manager' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.center]);
  assert.equal(admin(w, ID.owner2).role, 'owner');
  r = await w.call({ action: 'update', user_id: ID.owner2, role: 'manager', center_id: 'sanbon' });
  assert.equal(r.status, 200);
  assert.deepEqual([admin(w, ID.owner2).role, admin(w, ID.owner2).center_id], ['manager', 'sanbon']);
});

test('update: 자기 자신 강등 400(이름 고치기는 됨)', async () => {
  const w = world();
  const r = await w.as(ID.owner2).call({ action: 'update', user_id: ID.owner2, role: 'manager', center_id: 'songdo' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.selfDemote]);
  assert.equal(admin(w, ID.owner2).role, 'owner');
  assert.equal((await w.call({ action: 'update', user_id: ID.owner2, name: '내 이름', role: 'owner' })).status, 200);
  assert.equal(admin(w, ID.owner2).name, '내 이름');
});

test('update: 최초 마스터의 권한 변경 403(다른 총괄이 해도), 이름 고치기는 됨', async () => {
  const w = world();
  const r = await w.as(ID.owner2).call({ action: 'update', user_id: ID.master, role: 'manager', center_id: 'songdo' });
  assert.deepEqual([r.status, errorOf(r)], [403, TEXT.masterRole]);
  assert.equal(admin(w, ID.master).role, 'owner');
  assert.equal((await w.call({ action: 'update', user_id: ID.master, name: '원장님' })).status, 200);
  assert.equal(admin(w, ID.master).name, '원장님');
  assert.equal((await w.call({ action: 'update', user_id: ID.master, role: 'owner' })).status, 400, '같은 권한은 바꿀 것 없음');
});

test('update: 마지막 활성 총괄 강등 400(함수 검사), 함수 검사를 지나도 DB 보호(P0001)가 막으면 409', async () => {
  const w = world();
  w.fail.ownerCount = 1;
  let r = await w.call({ action: 'update', user_id: ID.owner2, role: 'manager', center_id: 'songdo' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.lastOwner]);
  // 비활성 총괄은 세지 않으므로 강등 가능
  admin(w, ID.owner2).is_active = false;
  assert.equal((await w.call({ action: 'update', user_id: ID.owner2, role: 'manager', center_id: 'songdo' })).status, 200);
  // 동시 요청으로 함수 검사가 낡은 경우(함수는 활성 총괄 2명으로 봄): DB 트리거가 막는다
  const w2 = world();
  w2.deps.updateAdmin = async () => ({ code: 'P0001', message: 'admins_guard: ...' });
  r = await w2.call({ action: 'update', user_id: ID.owner2, role: 'manager', center_id: 'songdo' });
  assert.deepEqual([r.status, errorOf(r)], [409, TEXT.protected]);
  assert.deepEqual(w2.logs, ['admin_update:P0001']);
});

// ───────────────────── disable · enable ─────────────────────

test('disable: 권한(is_active false)을 먼저 끊고 로그인 차단(ban 876000h)을 건다', async () => {
  const w = world();
  assert.deepEqual(await w.call({ action: 'disable', user_id: ID.songdo }), { status: 200, body: { ok: true } });
  assert.equal(admin(w, ID.songdo).is_active, false);
  assert.deepEqual(w.bans, [[ID.songdo, true]]);
  const order = w.calls.filter((c) => c[0] === 'updateAdmin' || c[0] === 'setBan').map((c) => c[0]);
  assert.deepEqual(order, ['updateAdmin', 'setBan']);
  assert.equal(BAN_FOREVER, '876000h');
  // 비활성된 사람은 바로 claim disabled · 총괄 문 403
  assert.deepEqual((await w.as(ID.songdo).call({ action: 'claim' })).body, { status: 'disabled' });
});

test('disable: 자기 자신 400 · 최초 마스터 403 · 마지막 활성 총괄 400 — 아무것도 바꾸지 않는다', async () => {
  const w = world();
  let r = await w.call({ action: 'disable', user_id: ID.master });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.selfDisable]);
  r = await w.as(ID.owner2).call({ action: 'disable', user_id: ID.master });
  assert.deepEqual([r.status, errorOf(r)], [403, TEXT.masterDisable]);
  w.fail.ownerCount = 1;
  w.as(ID.master);
  r = await w.call({ action: 'disable', user_id: ID.owner2 });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.lastOwner]);
  r = await w.call({ action: 'disable', user_id: 'x' });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.target]);
  assert.equal(w.calls.filter((c) => c[0] === 'updateAdmin' || c[0] === 'setBan').length, 0);
  assert.ok(w.admins.every((a) => a.is_active));
  // 비활성 총괄(이미 셈에서 빠짐)은 마지막 검사 없이 다시 비활성 가능
  admin(w, ID.owner2).is_active = false;
  assert.equal((await w.call({ action: 'disable', user_id: ID.owner2 })).status, 200);
});

test('disable: DB 보호(P0001)면 409 이고 차단을 걸지 않는다, 차단 실패면 500(권한은 이미 끊김)', async () => {
  const w = world();
  w.deps.updateAdmin = async () => ({ code: 'P0001' });
  let r = await w.call({ action: 'disable', user_id: ID.owner2 });
  assert.deepEqual([r.status, errorOf(r)], [409, TEXT.protected]);
  assert.deepEqual(w.bans, []);
  const w2 = world();
  w2.fail.setBan = { code: 'unexpected_failure' };
  r = await w2.call({ action: 'disable', user_id: ID.songdo });
  assert.deepEqual([r.status, errorOf(r)], [500, TEXT.banFailed]);
  assert.equal(admin(w2, ID.songdo).is_active, false);
  assert.deepEqual(w2.logs, ['ban:unexpected_failure']);
});

test('enable: 로그인 차단을 먼저 풀고 권한을 켠다, 풀기 실패면 권한은 꺼진 채 500', async () => {
  const w = world();
  await w.call({ action: 'disable', user_id: ID.songdo });
  assert.deepEqual(await w.call({ action: 'enable', user_id: ID.songdo }), { status: 200, body: { ok: true } });
  assert.equal(admin(w, ID.songdo).is_active, true);
  assert.deepEqual(w.bans, [[ID.songdo, true], [ID.songdo, false]]);
  assert.equal((await w.as(ID.songdo).call({ action: 'claim' })).body.status, 'approved');

  const w2 = world();
  admin(w2, ID.songdo).is_active = false;
  w2.fail.setBan = { code: 'x' };
  const r = await w2.call({ action: 'enable', user_id: ID.songdo });
  assert.deepEqual([r.status, errorOf(r)], [500, TEXT.failed]);
  assert.equal(admin(w2, ID.songdo).is_active, false);
  assert.deepEqual(w2.logs, ['unban:x']);
  const r2 = await w2.call({ action: 'enable', user_id: ID.master });
  assert.deepEqual([r2.status, errorOf(r2)], [400, TEXT.selfDisable]);
});

// ───────────────────── 전체 흐름 ─────────────────────

test('흐름: 원장님 사전 등록 → 첫 로그인 편입 / 모르는 계정 요청 → 원장님 승인 → 로그인 / 비활성 → 차단 → 다시 활성', async () => {
  const w = world();
  // 1) 사전 등록 → 첫 로그인
  await w.as(ID.master).call({ action: 'pre_approve', email: 'pre@example.com', name: '김포 실장', role: 'manager', center_id: 'gimpo' });
  let list = (await w.call({ action: 'list' })).body;
  assert.deepEqual(list.pre_approved.map((p) => p.email), ['pre@example.com']);
  assert.equal((await w.as(ID.pre).call({ action: 'claim' })).body.status, 'approved');
  // 2) 요청 → 승인
  assert.equal((await w.as(ID.req).call({ action: 'claim' })).body.status, 'unregistered');
  assert.equal((await w.call({ action: 'request_access', name: '청라 실장' })).body.status, 'pending');
  list = (await w.as(ID.master).call({ action: 'list' })).body;
  assert.deepEqual([list.pre_approved.length, list.pending.map((p) => p.email)], [0, ['request@example.com']]);
  await w.call({ action: 'approve_request', email: 'request@example.com', role: 'manager', center_id: 'cheongna' });
  assert.deepEqual((await w.as(ID.req).call({ action: 'claim' })).body.admin.center_id, 'cheongna');
  // 3) 비활성 → 다시 활성
  await w.as(ID.master).call({ action: 'disable', user_id: ID.req });
  assert.equal((await w.as(ID.req).call({ action: 'claim' })).body.status, 'disabled');
  await w.as(ID.master).call({ action: 'enable', user_id: ID.req });
  assert.equal((await w.as(ID.req).call({ action: 'claim' })).body.status, 'approved');
  list = (await w.as(ID.master).call({ action: 'list' })).body;
  assert.deepEqual(
    list.admins.map((a) => [a.email, a.role, a.center_id, a.disabled]),
    [
      ['slrudcast@gmail.com', 'owner', null, false],
      ['owner2@example.com', 'owner', null, false],
      ['songdo@example.com', 'manager', 'songdo', false],
      ['pre@example.com', 'manager', 'gimpo', false],
      ['request@example.com', 'manager', 'cheongna', false],
    ],
  );
});

// ───────────────────── 활동 로그(Item 155 — audit_log_write) ─────────────────────

/** 활동 로그를 받는 가짜(audits 에 쌓음). fail 이면 그 오류를 돌려준다 */
function withAudit(w, fail = null) {
  w.audits = [];
  w.deps.audit = async (entry) => {
    w.audits.push(entry);
    return fail;
  };
  return w;
}

test('maskEmail: 앞 두 글자 + *** + @도메인, 꼴이 아니면 ***', () => {
  assert.equal(maskEmail('hong.gildong@gmail.com'), 'ho***@gmail.com');
  assert.equal(maskEmail('a@b.c'), 'a***@b.c');
  assert.equal(maskEmail('not-an-email'), '***');
  assert.equal(maskEmail(null), '***');
});

test('활동 로그: 계정 작업이 성공하면 한 줄씩(누가 · 무엇 · 대상), 이메일은 가린 꼴만', async () => {
  const w = withAudit(world());
  await w.as(ID.master).call({ action: 'pre_approve', email: 'pre@example.com', name: '김포 실장', role: 'manager', center_id: 'gimpo' });
  await w.as(ID.pre).call({ action: 'claim' });
  await w.as(ID.req).call({ action: 'request_access', name: '청라 실장' });
  await w.as(ID.master).call({ action: 'approve_request', email: 'request@example.com', role: 'manager', center_id: 'cheongna' });
  await w.call({ action: 'update', user_id: ID.songdo, name: '송도 실장 2' });
  await w.call({ action: 'disable', user_id: ID.songdo });
  await w.call({ action: 'enable', user_id: ID.songdo });
  await w.call({ action: 'pre_approve', email: 'x@example.com', name: '새 총괄', role: 'owner' });
  await w.call({ action: 'cancel_pre_approve', email: 'x@example.com' });
  await w.as(ID.stranger).call({ action: 'request_access', name: '모르는 사람' });
  await w.as(ID.master).call({ action: 'reject_request', email: 'stranger@example.com' });
  assert.deepEqual(
    w.audits.map((a) => [a.action, a.actor_id, a.target_type, a.center_id, a.summary]),
    [
      ['account.pre_approve', ID.master, 'admin_approvals', 'gimpo', '관리자 사전 등록: 김포 실장 (센터 관리자, pr***@example.com)'],
      ['account.claim', ID.pre, 'admins', 'gimpo', '첫 로그인 편입: 김포 실장 (센터 관리자)'],
      ['account.request_access', null, 'admin_approvals', null, '관리자 권한 요청: 청라 실장 (re***@example.com)'],
      ['account.approve', ID.master, 'admins', 'cheongna', '권한 요청 승인: 청라 실장 (센터 관리자)'],
      ['account.update', ID.master, 'admins', 'songdo', '관리자 정보 변경: 송도 실장 2 (이름)'],
      ['account.disable', ID.master, 'admins', 'songdo', '관리자 비활성화: 송도 실장 2 (센터 관리자)'],
      ['account.enable', ID.master, 'admins', 'songdo', '관리자 다시 활성화: 송도 실장 2 (센터 관리자)'],
      ['account.pre_approve', ID.master, 'admin_approvals', null, '관리자 사전 등록: 새 총괄 (총괄 관리자, x***@example.com)'],
      ['account.cancel_pre_approve', ID.master, 'admin_approvals', null, '사전 등록 취소: x***@example.com'],
      ['account.request_access', null, 'admin_approvals', null, '관리자 권한 요청: 모르는 사람 (st***@example.com)'],
      ['account.reject', ID.master, 'admin_approvals', null, '권한 요청 거절: st***@example.com'],
    ],
  );
  assert.equal(w.audits[2].actor_role, 'system', '권한 요청은 관리자가 아니므로 시스템');
  assert.deepEqual(w.audits[4].meta, { fields: ['name'], role: 'manager' });
  const text = JSON.stringify(w.audits);
  for (const full of ['pre@example.com', 'request@example.com', 'x@example.com', 'stranger@example.com']) assert.equal(text.includes(full), false, `이메일 원문: ${full}`);
});

test('활동 로그: 거절된 요청 · 목록 보기 · 실패한 작업은 적지 않는다', async () => {
  const w = withAudit(world());
  await w.as(ID.master).call({ action: 'list' });
  await w.call({ action: 'disable', user_id: ID.master }); // 자기 자신 400
  await w.call({ action: 'cancel_pre_approve', email: 'none@example.com' }); // 404
  await w.as(ID.songdo).call({ action: 'pre_approve', email: 'a@example.com', name: '가', role: 'owner' }); // 403
  assert.deepEqual(w.audits, []);
});

test('활동 로그: 기록이 실패해도(함수 없음 · 예외) 계정 작업은 성공하고 코드만 남긴다', async () => {
  const w = withAudit(world(), { code: 'PGRST202' });
  const r = await w.as(ID.master).call({ action: 'disable', user_id: ID.songdo });
  assert.equal(r.status, 200);
  assert.equal(admin(w, ID.songdo).is_active, false);
  assert.deepEqual(w.logs, ['audit:PGRST202']);
  const v = world();
  v.deps.audit = async () => {
    throw new Error('network');
  };
  const r2 = await v.as(ID.master).call({ action: 'enable', user_id: ID.songdo });
  assert.equal(r2.status, 200);
  assert.deepEqual(v.logs, ['audit']);
});

// ───────────────────── 여러 센터(Item 166 — 묶음 MC) ─────────────────────

const extraOf = (w, id) => w.extra.filter((x) => x.admin_id === id).map((x) => x.center_id).sort();

test('여러 센터 · 묶음 MC 가 없는 DB: 2곳 이상은 409 로 거절(조용히 1곳으로 줄이지 않음), 1곳 목록은 지금처럼', async () => {
  const w = world();
  let r = await w.call({ action: 'update', user_id: ID.songdo, center_id: 'songdo', center_ids: ['songdo', 'cheongna'] });
  assert.deepEqual([r.status, errorOf(r)], [409, TEXT.multiOff]);
  assert.equal(admin(w, ID.songdo).center_id, 'songdo');
  r = await w.call({ action: 'pre_approve', email: 'new@example.com', name: '새', role: 'manager', center_id: 'songdo', center_ids: ['songdo', 'gimpo'] });
  assert.deepEqual([r.status, errorOf(r)], [409, TEXT.multiOff]);
  assert.equal(approval(w, 'new@example.com'), undefined);
  r = await w.call({ action: 'update', user_id: ID.songdo, center_ids: ['gimpo'] });
  assert.equal(r.status, 200);
  assert.equal(admin(w, ID.songdo).center_id, 'gimpo');
  assert.equal(w.calls.filter((c) => c[0] === 'setCenters').length, 0);
  assert.equal((await w.call({ action: 'list' })).body.multi_center, false);
});

test('여러 센터 · 목록: 맡은 센터 전체(대표 먼저) · 사전 등록의 더 맡을 센터 · multi_center true', async () => {
  const w = world({ mc: true });
  w.extra.push({ admin_id: ID.songdo, center_id: 'cheongna' });
  w.approvals.push({ email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '사전', role: 'manager', center_id: 'gimpo', extra_center_ids: ['sanbon'], created_at: 'c', updated_at: 'u', reviewed_by: null });
  const r = await w.call({ action: 'list' });
  assert.equal(r.body.multi_center, true);
  assert.deepEqual(r.body.admins.map((a) => a.center_ids), [[], [], ['songdo', 'cheongna']]);
  assert.deepEqual(r.body.pre_approved[0].center_ids, ['gimpo', 'sanbon']);
  // 더 맡은 센터를 못 읽으면 1곳으로 보이지 않고 500(다시 시도)
  w.fail.extraCenters = true;
  assert.equal((await w.call({ action: 'list' })).status, 500);
});

test('여러 센터 · 권한 저장: 센터 관리자 그대로면 맞추기 한 번(빼는 센터도 함께), 대표 센터를 고르면 그대로, 같은 목록은 "바꿀 내용 없음"', async () => {
  const w = world({ mc: true });
  let r = await w.call({ action: 'update', user_id: ID.songdo, center_id: 'songdo', center_ids: ['songdo', 'cheongna', 'baegot'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(admin(w, ID.songdo).center_id, 'songdo');
  assert.deepEqual(extraOf(w, ID.songdo), ['baegot', 'cheongna']);
  r = await w.call({ action: 'update', user_id: ID.songdo, center_id: 'songdo', center_ids: ['baegot', 'songdo', 'cheongna'] });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.nothing]);
  // 송도를 빼고 청라를 대표로
  r = await w.call({ action: 'update', user_id: ID.songdo, center_id: 'cheongna', center_ids: ['cheongna', 'gimpo'] });
  assert.equal(r.status, 200);
  assert.equal(admin(w, ID.songdo).center_id, 'cheongna');
  assert.deepEqual(extraOf(w, ID.songdo), ['gimpo']);
  // 맞추기를 먼저 부르고(한 거래 — 빼는 센터부터), 대표 센터를 고친 뒤 한 번 더 맞춘다(대표 센터와 같은 줄이 남지 않게)
  const order = w.calls.filter((c) => c[0] === 'setCenters' || c[0] === 'updateAdmin').slice(-3).map((c) => c[0]);
  assert.deepEqual(order, ['setCenters', 'updateAdmin', 'setCenters']);
  // 다시 1곳으로: 더 맡은 센터 줄이 비어 지금과 같은 한 센터 관리자
  r = await w.call({ action: 'update', user_id: ID.songdo, center_ids: ['gimpo'] });
  assert.equal(r.status, 200);
  assert.deepEqual([admin(w, ID.songdo).center_id, extraOf(w, ID.songdo)], ['gimpo', []]);
  // 맞추기 실패면 409 · 500(권한 그대로)
  w.fail.setCenters = { code: 'XX000' };
  r = await w.call({ action: 'update', user_id: ID.songdo, center_ids: ['gimpo', 'sanbon'] });
  assert.equal(r.status, 500);
  assert.deepEqual(extraOf(w, ID.songdo), []);
});

test('여러 센터 · 예전 화면(center_id 만): 대표 센터만 바꾸고 더 맡은 센터는 그대로 둔다', async () => {
  const w = world({ mc: true });
  w.extra.push({ admin_id: ID.songdo, center_id: 'cheongna' });
  let r = await w.call({ action: 'update', user_id: ID.songdo, name: '이름만' });
  assert.equal(r.status, 200);
  assert.deepEqual(extraOf(w, ID.songdo), ['cheongna']);
  r = await w.call({ action: 'update', user_id: ID.songdo, center_id: 'gimpo' });
  assert.equal(r.status, 200);
  assert.deepEqual([admin(w, ID.songdo).center_id, extraOf(w, ID.songdo)], ['gimpo', ['cheongna']]);
  // 더 맡은 센터를 대표로 고르면 더 맡은 줄에서는 빠진다(겹침 없음)
  r = await w.call({ action: 'update', user_id: ID.songdo, center_id: 'cheongna' });
  assert.equal(r.status, 200);
  assert.deepEqual([admin(w, ID.songdo).center_id, extraOf(w, ID.songdo)], ['cheongna', []]);
});

test('여러 센터 · 역할 바꾸기: 센터 → 총괄이면 더 맡은 센터 줄을 지우고, 총괄 → 센터면 보낸 목록만(옛 줄을 되살리지 않음)', async () => {
  const w = world({ mc: true });
  w.extra.push({ admin_id: ID.songdo, center_id: 'cheongna' });
  let r = await w.call({ action: 'update', user_id: ID.songdo, role: 'owner' });
  assert.equal(r.status, 200);
  assert.deepEqual([admin(w, ID.songdo).role, admin(w, ID.songdo).center_id, extraOf(w, ID.songdo)], ['owner', null, []]);
  r = await w.call({ action: 'update', user_id: ID.songdo, role: 'manager', center_ids: ['baegot', 'sanbon'] });
  assert.equal(r.status, 200);
  assert.deepEqual([admin(w, ID.songdo).role, admin(w, ID.songdo).center_id, extraOf(w, ID.songdo)], ['manager', 'baegot', ['sanbon']]);
  // 총괄에게 센터 목록은 거절
  r = await w.call({ action: 'update', user_id: ID.owner2, center_ids: ['songdo'] });
  assert.deepEqual([r.status, errorOf(r)], [400, TEXT.ownerCenter]);
});

test('여러 센터 · 입력 확인: 빈 목록 · 6곳 이상 · 겹침 · 없는 센터 · 배열 아님은 400', async () => {
  const w = world({ mc: true });
  for (const center_ids of [[], ['songdo', 'songdo'], ['songdo', 'nowhere'], 'songdo', ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon', 'songdo2']]) {
    const r = await w.call({ action: 'update', user_id: ID.songdo, center_ids });
    assert.deepEqual([r.status, errorOf(r)], [400, TEXT.center], JSON.stringify(center_ids));
  }
});

test('여러 센터 · 사전 등록 → 첫 로그인: 더 맡을 센터 칸에 적고, 첫 로그인 때 맡은 센터 전체로 들어온다', async () => {
  const w = world({ mc: true });
  let r = await w.call({ action: 'pre_approve', email: 'pre@example.com', name: '둘', role: 'manager', center_id: 'gimpo', center_ids: ['sanbon', 'gimpo'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([approval(w, 'pre@example.com').center_id, approval(w, 'pre@example.com').extra_center_ids], ['gimpo', ['sanbon']]);
  r = await w.as(ID.pre).call({ action: 'claim' });
  assert.deepEqual(r.body.admin.center_ids, ['gimpo', 'sanbon']);
  assert.deepEqual([admin(w, ID.pre).center_id, extraOf(w, ID.pre)], ['gimpo', ['sanbon']]);
  // 다시 로그인해도 같은 센터
  assert.deepEqual((await w.call({ action: 'claim' })).body.admin.center_ids, ['gimpo', 'sanbon']);
  // 다시 사전 등록하면 예전 더 맡을 센터를 지운다(1곳)
  w.as(ID.master);
  await w.call({ action: 'pre_approve', email: 'other@example.com', name: '셋', role: 'manager', center_id: 'songdo', center_ids: ['songdo', 'baegot'] });
  await w.call({ action: 'pre_approve', email: 'other@example.com', name: '셋', role: 'manager', center_id: 'songdo' });
  assert.deepEqual(approval(w, 'other@example.com').extra_center_ids, []);
});

test('여러 센터 · 승인: 대기 요청을 여러 센터로 승인, 맞추기에 실패하면 알린다(대표 센터만 남은 채)', async () => {
  const w = world({ mc: true });
  w.approvals.push({ email: 'request@example.com', status: 'pending', user_id: ID.req, name: '요청', role: null, center_id: null });
  let r = await w.call({ action: 'approve_request', email: 'request@example.com', role: 'manager', center_ids: ['cheongna', 'songdo'] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.admin.center_ids, ['cheongna', 'songdo']);
  assert.deepEqual([admin(w, ID.req).center_id, extraOf(w, ID.req)], ['cheongna', ['songdo']]);
  const w2 = world({ mc: true });
  w2.approvals.push({ email: 'request@example.com', status: 'pending', user_id: ID.req, name: '요청', role: null, center_id: null });
  w2.fail.setCenters = { code: 'XX000' };
  r = await w2.call({ action: 'approve_request', email: 'request@example.com', role: 'manager', center_ids: ['cheongna', 'songdo'] });
  assert.deepEqual([r.status, errorOf(r)], [500, TEXT.centersFailed]);
  assert.deepEqual([admin(w2, ID.req).center_id, extraOf(w2, ID.req)], ['cheongna', []]);
  // 본인의 첫 로그인은 맞추기 실패여도 대표 센터로 들어온다(기록만)
  const w3 = world({ mc: true });
  w3.approvals.push({ email: 'pre@example.com', status: 'pre_approved', user_id: null, name: '사전', role: 'manager', center_id: 'gimpo', extra_center_ids: ['sanbon'] });
  w3.fail.setCenters = { code: 'XX000' };
  r = await w3.as(ID.pre).call({ action: 'claim' });
  assert.deepEqual([r.body.status, r.body.admin.center_ids], ['approved', ['gimpo']]);
  assert.ok(w3.logs.includes('centers_set:XX000'));
});

test('여러 센터 · 권한 저장: 고른 대표 센터가 맞추기 함수가 고르는 센터(센터 차례 첫 곳)와 달라도 센터가 사라지지 않고 대표 센터와 같은 줄이 남지 않는다(PR #257 채점 막음 1)', async () => {
  const check = (w, primary, extra) => {
    const a = admin(w, ID.songdo);
    assert.equal(a.center_id, primary, '대표 센터');
    assert.deepEqual(extraOf(w, ID.songdo), extra, '더 맡은 센터');
    assert.ok(!extraOf(w, ID.songdo).includes(a.center_id), '대표 센터와 같은 더 맡은 센터 줄');
  };
  // ① 대표 센터를 따로 보내지 않음: 목록 첫 센터(배곧)가 대표, 청라는 더 맡은 센터
  let w = world({ mc: true });
  let r = await w.call({ action: 'update', user_id: ID.songdo, center_ids: ['baegot', 'cheongna'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  check(w, 'baegot', ['cheongna']);
  // ② 대표 센터를 따로 보냄(목록 차례와 다름)
  w = world({ mc: true });
  r = await w.call({ action: 'update', user_id: ID.songdo, center_id: 'baegot', center_ids: ['cheongna', 'baegot'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  check(w, 'baegot', ['cheongna']);
  // ③ 지금 대표 센터(송도)가 목록에 남는데 다른 대표를 고름
  w = world({ mc: true });
  r = await w.call({ action: 'update', user_id: ID.songdo, center_id: 'gimpo', center_ids: ['songdo', 'gimpo'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  check(w, 'gimpo', ['songdo']);
  // ④ 두 번째 맞추기가 실패하면 500(다시 저장하라는 글) — 조용히 200 이 아님
  w = world({ mc: true });
  const set = w.deps.setCenters;
  let n = 0;
  w.deps.setCenters = async (id, c) => (++n === 2 ? { code: 'XX000' } : set(id, c));
  r = await w.call({ action: 'update', user_id: ID.songdo, center_ids: ['baegot', 'cheongna'] });
  assert.deepEqual([r.status, errorOf(r)], [500, TEXT.centersFailed]);
});

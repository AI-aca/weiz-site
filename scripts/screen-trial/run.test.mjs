/**
 * 화면 단추 시험 실제 판 앞막이(run.mjs) — 네트워크 없이 가짜 fetch 로: 시험 계정이 송도 센터 관리자가 아니면 브라우저를 열기 전에 멈춘다,
 * 로그인 실패 글에 비밀 값이 없다, dist 가 가리키는 Supabase 주소 확인.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { builtFor, liveLogin } from './run.mjs';

const BASE = 'https://example-ref.supabase.co';
const EMAIL = 'trial-manager@example.test';
const PASSWORD = 'not-a-real-password-1';
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0cmlhbCJ9.fake-signature';

function fakeFetch({ loginOk = true, row = { role: 'manager', center_id: 'songdo' } } = {}) {
  const seen = [];
  const f = async (url, init = {}) => {
    seen.push({ url, init });
    if (url.includes('/auth/v1/token')) {
      return loginOk
        ? new Response(JSON.stringify({ access_token: TOKEN, refresh_token: 'refresh-fake-123', expires_in: 3600, user: { id: 'u-1' } }), { status: 200 })
        : new Response(JSON.stringify({ error: 'invalid_grant', msg: `bad ${EMAIL}` }), { status: 400 });
    }
    if (url.includes('/rest/v1/admins')) return new Response(JSON.stringify(row ? [row] : []), { status: 200 });
    throw new Error(`모르는 주소 ${url}`);
  };
  f.seen = seen;
  return f;
}

test('실제 판 로그인: 송도 센터 관리자(manager · songdo)만 — 원장 · 다른 센터 · 관리자 아님은 멈춤, 오류 글에 계정 · 암호 · 토큰 없음', async () => {
  const ok = await liveLogin({ base: BASE, anon: 'anon-key-fake', email: EMAIL, password: PASSWORD, fetchImpl: fakeFetch() });
  assert.equal(ok.session.access_token, TOKEN);
  for (const s of [EMAIL, PASSWORD, TOKEN, 'refresh-fake-123', 'anon-key-fake']) assert.ok(ok.secrets.includes(s), `가릴 값에 ${s.slice(0, 6)}… 없음`);
  for (const [row, why] of [[{ role: 'owner', center_id: null }, '원장'], [{ role: 'manager', center_id: 'cheongna' }, '다른 센터'], [null, '관리자 아님']]) {
    await assert.rejects(liveLogin({ base: BASE, anon: 'a', email: EMAIL, password: PASSWORD, fetchImpl: fakeFetch({ row }) }), /songdo 센터 관리자\(manager\)가 아닙니다/, why);
  }
  const err = await liveLogin({ base: BASE, anon: 'a', email: EMAIL, password: PASSWORD, fetchImpl: fakeFetch({ loginOk: false }) }).catch((e) => e);
  assert.equal(err.message, '시험 계정 로그인 실패(HTTP 400)');
  // 계정 값은 로그인 요청 본문에만 간다(주소 · 머리에 없음)
  const f = fakeFetch();
  await liveLogin({ base: BASE, anon: 'a', email: EMAIL, password: PASSWORD, fetchImpl: f });
  assert.ok(f.seen.every((s) => !s.url.includes(EMAIL) && !JSON.stringify(s.init.headers ?? {}).includes(PASSWORD)));
});

test('builtFor: dist 의 스크립트에 그 Supabase 주소가 들어갔을 때만 참(가짜 빌드로 실제 판 · 실제 빌드로 가짜 판을 돌리지 않게)', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'st-dist-'));
  try {
    await mkdir(path.join(dir, '_astro', 'p'), { recursive: true });
    await writeFile(path.join(dir, '_astro', 'p', 'supabase.x.js'), 'const u="http://127.0.0.1:54329";');
    assert.equal(builtFor('http://127.0.0.1:54329', dir), true);
    assert.equal(builtFor(BASE, dir), false);
    assert.equal(builtFor(BASE, path.join(dir, 'none')), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/**
 * invite-admin 진입점(index.ts — Deno 전용이라 불러 실행하지 않고 글자로 본다): 흐름 · 권한 판단은 handler.ts 한 곳에만 있어야 한다.
 * 실행: node --test supabase/functions/invite-admin/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
/** 주석을 뺀 코드 */
const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('index.ts: 메일 초대 · 비밀번호 재설정 주소를 쓰지 않는다(Google 로그인만)', () => {
  assert.equal(code.includes('inviteUserByEmail'), false);
  assert.equal(code.includes('ADMIN_RESET_URL'), false);
  assert.equal(/reset\//.test(code), false);
  assert.equal(code.includes('deleteUser'), false, 'Auth 계정을 지우지 않는다');
});

test('index.ts: 요청은 handler.ts 의 handle 로만 답하고, 권한 판단을 따로 하지 않는다', () => {
  assert.match(code, /from '\.\/handler\.ts'/);
  assert.match(code, /await handle\(\{ method: req\.method, authorization: req\.headers\.get\('Authorization'\), body \}, makeDeps\(\)\)/);
  for (const banned of ["role !== 'owner'", "role === 'owner'", 'body.action', '.is_master', 'HttpError', 'switch (']) {
    assert.equal(code.includes(banned), false, `index.ts 에 ${banned} — 판단은 handler.ts 에`);
  }
  assert.match(code, /corsHeaders\(req\.headers\.get\('Origin'\), ALLOWED_ORIGINS\)/);
});

test('index.ts: Auth 사용자 조회는 authUserFrom 으로 나눈다(조회 오류를 null 로 삼키지 않음)', () => {
  assert.match(code, /return authUserFrom\(await admin\.auth\.admin\.getUserById\(id\)\);/);
  assert.equal(/const \{ data \} = await admin\.auth\.admin\.getUserById/.test(code), false, 'error 를 버리는 모양');
});

test('index.ts: 서버 키만 쓰고(브라우저 키 없음) 세션을 저장하지 않는다', () => {
  assert.match(code, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.equal(code.includes('SUPABASE_ANON_KEY'), false);
  assert.match(code, /persistSession: false, autoRefreshToken: false/);
});

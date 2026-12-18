/**
 * 묶음 MC(supabase/multi-center.sql)와 되돌림(supabase/multi-center-revert.sql)의 글이
 *   - 시험 SQL(supabase/tests/multi-center-test.sql)의 본문(적용 · 다시 적용 · 되돌림)과 글자 그대로 같은지
 *   - 되돌림의 can_manage · ai_run_begin 이 묶음 GA(supabase/google-auth.sql)의 정의와 글자 그대로 같은지
 *   - 묶음의 ai_run_begin 이 묶음 GA 정의에서 관리자 확인 줄 하나(더 맡은 센터 조건)만 다른지
 *   - md5 값이 머리말 · 확인 블록 · 시험 SQL · PGlite 시험에서 같은지
 * 를 본다. 실행 시험은 multi-center-pglite.test.mjs.
 * 실행: node --test supabase/tests/multi-center-sql.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const between = (text, start, end, label) => {
  const i = text.indexOf(start);
  const j = text.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, `${label}: 표시 줄(${start.trim()} … ${end.trim()})이 없다`);
  return text.slice(i + start.length, j);
};
/** "create or replace function public.<name>(" 부터 끝 "$tag$;" 까지(주석 줄 밖) */
function fnDefs(text, name) {
  const out = [];
  const re = new RegExp(`^[ ]*create or replace function public\\.${name}\\(`, 'gm');
  let m;
  while ((m = re.exec(text))) {
    const tag = /as (\$\w*\$)/.exec(text.slice(m.index))[1];
    const open = text.indexOf(tag, m.index);
    const close = text.indexOf(tag + ';', open + tag.length);
    out.push(text.slice(m.index, close + tag.length + 1));
  }
  return out;
}

const SRC = read('supabase/multi-center.sql');
const REV = read('supabase/multi-center-revert.sql');
const TEST = read('supabase/tests/multi-center-test.sql');
const GA = read('supabase/google-auth.sql');
const PGLITE = read('supabase/tests/multi-center-pglite.test.mjs');
const BODY = between(SRC, '-- ---- 묶음 MC 본문 시작 ----\n', '-- ---- 묶음 MC 본문 끝 ----', 'multi-center.sql');
const REVERT = between(REV, '-- ---- 되돌림 MC 본문 시작 ----\n', '-- ---- 되돌림 MC 본문 끝 ----', 'multi-center-revert.sql');

test('묶음 MC 본문 · 되돌림 본문이 시험 SQL(적용 · 다시 적용 · 되돌림)과 글자 그대로 같다', () => {
  assert.equal(between(TEST, '-- ---- 묶음 MC 본문 시작 ----\n', '-- ---- 묶음 MC 본문 끝 ----', '시험 적용'), BODY);
  assert.equal(between(TEST, '-- ---- 묶음 MC 본문 다시 시작 ----\n', '-- ---- 묶음 MC 본문 다시 끝 ----', '시험 다시 적용'), BODY);
  assert.equal(between(TEST, '-- ---- 되돌림 MC 본문 시작 ----\n', '-- ---- 되돌림 MC 본문 끝 ----', '시험 되돌림'), REVERT);
  // 묶음 · 되돌림 파일은 한 거래(begin … commit), 시험 SQL 은 commit 없이 rollback
  for (const [label, text] of [['묶음', SRC], ['되돌림', REV]]) {
    assert.match(text, /\nbegin;\nset local lock_timeout = '5s';\n/, label);
    assert.match(text, /\ncommit;\nnotify pgrst, 'reload schema';/, label);
  }
  assert.doesNotMatch(TEST.replace(/^--.*$/gm, ''), /\bcommit;/);
  assert.match(TEST, /\nrollback;\n?$/);
});

test('되돌림의 can_manage · ai_run_begin = 묶음 GA(google-auth.sql) 정의 글자 그대로', () => {
  const gaBody = between(GA, '-- ---- 묶음 GA 본문 시작 ----\n', '-- ---- 묶음 GA-5 본문 끝 ----', 'google-auth.sql');
  for (const name of ['can_manage', 'ai_run_begin']) {
    const [ga] = fnDefs(gaBody, name);
    const rev = fnDefs(REVERT, name);
    assert.ok(ga, `${name} 묶음 GA 정의`);
    assert.equal(rev.length, 1, `${name} 되돌림에 한 번`);
    assert.equal(rev[0], ga, `${name} 되돌림 = 묶음 GA`);
  }
});

test('묶음의 ai_run_begin 은 묶음 GA 정의에서 관리자 확인 줄(더 맡은 센터)만 다르다 · can_manage 는 더 맡은 센터 조건만 더함', () => {
  const [ga] = fnDefs(GA, 'ai_run_begin');
  const [mc] = fnDefs(BODY, 'ai_run_begin');
  const OLD = "                      and (a.role = 'owner' or a.center_id is not distinct from p_center_id)) then";
  const NEW =
    "                      and (a.role = 'owner' or a.center_id is not distinct from p_center_id\n" +
    "                           or exists (select 1 from public.admin_centers x where x.admin_id = a.id and x.center_id = p_center_id))) then";
  assert.ok(ga.includes(OLD));
  assert.equal(mc, ga.replace(OLD, NEW));
  const [cm] = fnDefs(BODY, 'can_manage');
  assert.match(cm, /language sql stable security definer set search_path = public as \$\$/);
  assert.match(cm, /a\.is_active/);
  assert.match(cm, /a\.role = 'owner'/);
  assert.match(cm, /a\.center_id = c\n\s+or exists \(select 1 from admin_centers x where x\.admin_id = a\.id and x\.center_id = c\)/);
  // 실행 권한은 그대로(create or replace 는 권한을 남긴다) — 묶음은 ai_run_begin 권한을 GA 와 같게 다시 적는다
  assert.match(BODY, /revoke execute on function public\.ai_run_begin\([^)]*\)\n\s+from public, anon, authenticated;/);
  assert.match(BODY, /grant {2}execute on function public\.ai_run_begin\([^)]*\)\n\s+to service_role;/);
});

test('md5 값: 머리말 · 확인 블록 · 시험 SQL · PGlite 시험이 같다', () => {
  const [cmOld, cmNew] = /can_manage: \{ old: '([0-9a-f]{32})', new: '([0-9a-f]{32})' \}/.exec(PGLITE).slice(1);
  const [arbOld, arbNew] = /ai_run_begin: \{ old: '([0-9a-f]{32})', new: '([0-9a-f]{32})' \}/.exec(PGLITE).slice(1);
  assert.ok(cmOld && cmNew && arbOld && arbNew);
  assert.equal(arbOld, '738ecb92fafb9c70f75458eb69d9c171', '묶음 GA-5 값(google-auth.sql 머리말)');
  assert.ok(GA.includes(arbOld));
  for (const [label, text] of [['묶음', SRC], ['되돌림', REV]]) {
    assert.ok(text.includes(`array['${cmOld}', '${cmNew}']`), `${label} 확인 블록 can_manage`);
    assert.ok(text.includes(`array['${arbOld}', '${arbNew}']`), `${label} 확인 블록 ai_run_begin`);
  }
  assert.ok(SRC.split('\n').some((l) => l.startsWith('--') && l.includes(cmNew) && l.includes(arbNew)), '묶음 머리말 적용 뒤 값');
  assert.ok(TEST.includes(`= '${cmNew}'`) && TEST.includes(`= '${arbNew}'`) && TEST.includes(`= '${cmOld}'`));
});

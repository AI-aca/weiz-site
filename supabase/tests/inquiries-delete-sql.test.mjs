/**
 * 묶음 ID(supabase/inquiries-delete.sql — 예약 지우기를 총괄 관리자만으로, 운영 DB 2026-12-18 적용됨) 본문이 시험 SQL(supabase/tests/inquiries-delete-test.sql)과
 * 글자 그대로 같은지, 되돌림 본문이 주석 속 되돌림과 같은지, 그리고 지우기만 좁히고 넣기 · 읽기 · 고치기는 그대로인지 본문 조각으로 본다.
 * SQL 실행 시험은 inquiries-delete-test.sql(DB 에서 — 2026-12-18 PGlite 에서 schema.sql 위에 32건 일치).
 * 화면 상수(src/lib/admin/inquiry-delete.ts INQUIRY_DELETE_RULE)와 묶음 머리말이 같은 기본값(총괄 관리자만)을 말하는지도 본다.
 * 실행: node --test supabase/tests/inquiries-delete-sql.test.mjs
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

const SRC = read('supabase/inquiries-delete.sql');
const TEST = read('supabase/tests/inquiries-delete-test.sql');
const BODY = between(SRC, '-- ---- 묶음 ID 본문 시작 ----\n', '-- ---- 묶음 ID 본문 끝 ----', 'inquiries-delete.sql');
const REVERT = between(SRC, '--   -- ---- 되돌림 ID 본문 시작 ----\n', '--   -- ---- 되돌림 ID 본문 끝 ----', 'inquiries-delete.sql 되돌림')
  .split('\n')
  .map((line) => line.replace(/^--   /, ''))
  .join('\n');
const policies = (sql) => [...sql.matchAll(/create policy "([^"]+)" on public\.inquiries for (\w+)\s+([^;]+);/g)].map((m) => ({ name: m[1], cmd: m[2], rest: m[3].replace(/\s+/g, ' ').trim() }));

test('묶음 ID 본문이 시험 SQL(적용 · 다시 적용 · 또 적용)과 글자 그대로 같고, 되돌림 본문도 같다', () => {
  for (const [s, e] of [
    ['-- ---- 묶음 ID 본문 시작 ----\n', '-- ---- 묶음 ID 본문 끝 ----'],
    ['-- ---- 묶음 ID 본문 다시 시작 ----\n', '-- ---- 묶음 ID 본문 다시 끝 ----'],
    ['-- ---- 묶음 ID 본문 마지막 시작 ----\n', '-- ---- 묶음 ID 본문 마지막 끝 ----'],
  ]) {
    assert.equal(between(TEST, s, e, 'inquiries-delete-test.sql'), BODY, s.trim());
  }
  assert.equal(between(TEST, '-- ---- 되돌림 ID 본문 시작 ----\n', '-- ---- 되돌림 ID 본문 끝 ----', '시험 되돌림'), REVERT);
});

test('멈춤 확인 블록: 시험 S1 이 본문의 블록 그대로를 돌려 55000 을 본다', () => {
  const block = BODY.slice(BODY.indexOf('do $id$'), BODY.indexOf('$id$;') + 4);
  assert.ok(block.length > 200);
  assert.ok(TEST.includes(`'fail:55000', $q$${block}$q$);`), 'S1 이 본문 확인 블록과 다르다');
  assert.ok(block.includes("using errcode = '55000'"));
});

test('지우기만 is_owner() 로 좁히고, 읽기 · 넣기 · 고치기는 inq_manage 와 같은 can_manage(center_id), 역할(to) 그대로', () => {
  assert.deepEqual(policies(BODY), [
    { name: 'inq_manage_select', cmd: 'select', rest: 'using (can_manage(center_id))' },
    { name: 'inq_manage_insert', cmd: 'insert', rest: 'with check (can_manage(center_id))' },
    { name: 'inq_manage_update', cmd: 'update', rest: 'using (can_manage(center_id)) with check (can_manage(center_id))' },
    { name: 'inq_delete_owner', cmd: 'delete', rest: 'using (is_owner())' },
  ]);
  assert.equal(/\bto\s+(anon|authenticated|public)\b/i.test(BODY), false, '역할을 새로 적음(inq_manage 는 PUBLIC)');
  assert.equal(/\b(grant|revoke|alter table|create (or replace )?function|drop function|inq_insert")/i.test(BODY), false, '정책 밖을 바꿈');
  assert.deepEqual(policies(REVERT), [{ name: 'inq_manage', cmd: 'all', rest: 'using (can_manage(center_id)) with check (can_manage(center_id))' }]);
  // 되돌림 정책은 schema.sql 의 inq_manage 와 같은 모양
  const schema = read('supabase/schema.sql');
  assert.ok(schema.includes('create policy "inq_manage" on public.inquiries for all\n  using (can_manage(center_id)) with check (can_manage(center_id));'));
});

test('머리말: 운영 DB 적용됨(2026-12-18) · 화면 상수와 같은 기본값(총괄 관리자만) · 외래 키 · 활동 로그 확인을 적는다', () => {
  const head = SRC.slice(0, SRC.indexOf('begin;'));
  assert.ok(head.includes('** 운영 DB 적용됨 — 2026-12-18 03:38'));
  assert.match(read('src/lib/admin/inquiry-delete.ts'), /export const INQUIRY_DELETE_RULE: InquiryDeleteRule = 'owner';/);
  assert.ok(head.includes("INQUIRY_DELETE_RULE = 'owner'"));
  assert.ok(head.includes('예약을 가리키는 외래 키는 없다'));
  assert.ok(head.includes('inquiry.delete'));
  assert.ok(SRC.trimEnd().endsWith('commit;'));
  assert.ok(TEST.trimEnd().endsWith('rollback;') && !/^commit;/m.test(TEST), '시험은 저장하지 않는다');
});

test('시험 SQL 은 가짜 이름 · 번호만 쓰고 활동 로그에 이름 · 연락처 · 메모가 없는지 본다', () => {
  const names = [...TEST.matchAll(/^\s+\('00000000-0000-4000-8000-00000000d1\d\d', '\w+',\s+'\w+',\s+'\w+',\s+'([^']*)'/gm)].map((m) => m[1]);
  assert.equal(names.length, 6, '가짜 예약 줄 수');
  assert.deepEqual(names.filter((n) => !n.startsWith('[가짜]')), [], '가짜 표시 없는 이름');
  assert.ok(TEST.includes("'L3 예약 기록 어디에도 이름 · 연락처 · 메모 원문 없음'"));
  assert.ok(TEST.includes("summary = '예약(진단 테스트) 삭제' and meta = '{\"kind\": \"test\"}'::jsonb"));
  assert.ok(TEST.includes("not exists (select 1 from pg_constraint where contype = 'f' and confrelid = 'public.inquiries'::regclass)"));
});

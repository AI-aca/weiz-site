/**
 * 묶음 HV(supabase/inquiries-hide.sql — 예약 숨기기, 운영 DB 2026-12-18 적용됨) 본문이 시험 SQL(supabase/tests/inquiries-hide-test.sql)과 글자 그대로 같은지,
 * 되돌림 본문이 주석 속 되돌림과 같은지, 시험 SQL 안의 묶음 ID 본문이 supabase/inquiries-delete.sql 과 같은지, 그리고 정책 · 권한을 건드리지 않는지 본다.
 * 활동 로그 함수(audit-logs.sql audit_row_change — schema.sql 과 같은 본문)가 숨기기 · 다시 보이기를 따로 적는지, 화면 작업 이름이 있는지도 본다.
 * SQL 실행 시험은 inquiries-hide-test.sql(DB 에서 — 2026-12-18 PGlite 에서 schema.sql 위에 42건 일치).
 * 실행: node --test supabase/tests/inquiries-hide-sql.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTION_LABEL } from '../../src/lib/admin/logs.ts';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const between = (text, start, end, label) => {
  const i = text.indexOf(start);
  const j = text.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, `${label}: 표시 줄(${start.trim()} … ${end.trim()})이 없다`);
  return text.slice(i + start.length, j);
};

const SRC = read('supabase/inquiries-hide.sql');
const TEST = read('supabase/tests/inquiries-hide-test.sql');
const BODY = between(SRC, '-- ---- 묶음 HV 본문 시작 ----\n', '-- ---- 묶음 HV 본문 끝 ----', 'inquiries-hide.sql');
const REVERT = between(SRC, '--   -- ---- 되돌림 HV 본문 시작 ----\n', '--   -- ---- 되돌림 HV 본문 끝 ----', 'inquiries-hide.sql 되돌림')
  .split('\n')
  .map((line) => line.replace(/^--   /, ''))
  .join('\n');
const ID_BODY = between(read('supabase/inquiries-delete.sql'), '-- ---- 묶음 ID 본문 시작 ----\n', '-- ---- 묶음 ID 본문 끝 ----', 'inquiries-delete.sql');

test('묶음 HV 본문이 시험 SQL(적용 · 다시 적용 · 또 적용)과, 되돌림 · 묶음 ID 본문도 각 파일과 글자 그대로 같다', () => {
  for (const [s, e] of [
    ['-- ---- 묶음 HV 본문 시작 ----\n', '-- ---- 묶음 HV 본문 끝 ----'],
    ['-- ---- 묶음 HV 본문 다시 시작 ----\n', '-- ---- 묶음 HV 본문 다시 끝 ----'],
    ['-- ---- 묶음 HV 본문 마지막 시작 ----\n', '-- ---- 묶음 HV 본문 마지막 끝 ----'],
  ]) {
    assert.equal(between(TEST, s, e, 'inquiries-hide-test.sql'), BODY, s.trim());
  }
  assert.equal(between(TEST, '-- ---- 되돌림 HV 본문 시작 ----\n', '-- ---- 되돌림 HV 본문 끝 ----', '시험 되돌림'), REVERT);
  assert.equal(between(TEST, '-- ---- 묶음 ID 본문 시작 ----\n', '-- ---- 묶음 ID 본문 끝 ----', '시험 묶음 ID'), ID_BODY);
});

test('멈춤 확인 블록: 시험 S1 이 본문의 블록 그대로를 돌려 55000 을 본다', () => {
  const block = BODY.slice(BODY.indexOf('do $hv$'), BODY.indexOf('$hv$;') + 4);
  assert.ok(block.length > 200);
  assert.ok(TEST.includes(`'fail:55000', $q$${block}$q$);`), 'S1 이 본문 확인 블록과 다르다');
  assert.ok(block.includes("using errcode = '55000'"));
});

test('칸 둘 · 시각과 사람은 DB 가 적는 트리거 · 정책과 표 권한은 건드리지 않는다', () => {
  assert.ok(BODY.includes('alter table public.inquiries add column if not exists hidden_at timestamptz;'));
  assert.ok(BODY.includes('alter table public.inquiries add column if not exists hidden_by uuid;'));
  assert.ok(BODY.includes('new.hidden_at := now();\n    new.hidden_by := auth.uid();'), '숨긴 시각 · 사람을 DB 가 적지 않음');
  assert.ok(BODY.includes("if tg_op = 'INSERT' then\n    new.hidden_at := null;\n    new.hidden_by := null;"), '넣을 때 숨김 값을 버리지 않음');
  assert.ok(BODY.includes('create trigger inquiries_hidden_stamp before insert or update on public.inquiries'));
  assert.ok(BODY.includes('revoke all on function public.inquiries_hidden_stamp() from public, anon, authenticated, service_role;'));
  assert.equal(/\b(create|drop|alter) policy\b|\bgrant\b|security definer|can_manage|is_owner/i.test(BODY), false, '정책 · 권한 · 권한 함수를 바꿈');
  assert.equal(/drop column|delete from|truncate/i.test(BODY), false, '본문이 자료를 지움');
});

test('활동 로그 함수: 숨기기 inquiry.hide · 다시 보이기 inquiry.unhide 를 따로 적고 "내용 수정"에서 뺀다(audit-logs.sql = schema.sql), 화면 이름도 있다', () => {
  const al = between(read('supabase/audit-logs.sql'), '-- ---- 묶음 AL 본문 시작 ----\n', '-- ---- 묶음 AL 본문 끝 ----', 'audit-logs.sql');
  for (const piece of [
    "if 'hidden_at' = any(v_fields) then",
    "case when v_new ->> 'hidden_at' is null then 'inquiry.unhide' else 'inquiry.hide' end",
    "case when v_new ->> 'hidden_at' is null then '다시 보이기' else '숨김' end",
    "f not in ('status', 'admin_memo', 'hidden_at', 'hidden_by')",
  ]) {
    assert.ok(al.includes(piece), piece);
  }
  assert.equal(ACTION_LABEL['inquiry.hide'], '예약 숨김');
  assert.equal(ACTION_LABEL['inquiry.unhide'], '예약 다시 보이기');
  assert.equal(ACTION_LABEL['inquiry.delete'], '예약 완전 삭제');
});

test('머리말: 운영 DB 적용됨(2026-12-18) · 적용 순서(시험 · audit-logs.sql 다시 → 시험 → 이 파일 → ID) · 되돌림 경고, 시험은 저장하지 않는다', () => {
  const head = SRC.slice(0, SRC.indexOf('begin;'));
  assert.ok(head.includes('** 운영 DB 적용됨 — 2026-12-18 03:38'));
  assert.ok(head.includes('이 묶음보다 먼저 supabase/audit-logs.sql 을 한 번 더 실행한다'));
  // 적용 순서: 번호 1~7, [시험]과 [적용]이 섞이지 않고 audit-logs.sql 다시 실행(3)이 HV 시험(4) · HV(5) 앞
  const steps = [...head.matchAll(/^--   (\d)\. \[(시험|적용|확인)\] (\S+)/gm)].map((m) => `${m[1]} ${m[2]} ${m[3]}`);
  assert.deepEqual(steps, [
    '1 시험 supabase/tests/inquiries-delete-test.sql',
    '2 시험 supabase/tests/audit-logs-test.sql',
    '3 적용 supabase/audit-logs.sql',
    '4 시험 supabase/tests/inquiries-hide-test.sql',
    '5 적용 supabase/inquiries-hide.sql',
    '6 적용 supabase/inquiries-delete.sql',
    '7 확인 아래',
  ]);
  assert.ok(!head.includes('셋이'), '불일치 건수는 넷(501~504)');
  // 시험 파일 · docs/07 도 같은 순서
  assert.ok(TEST.includes('넷(501~504)') && TEST.includes('3 [적용] audit-logs.sql 다시 실행 → 4 [시험] 이 파일'));
  const doc07 = readFileSync(new URL('../../docs/07-database-and-security.md', import.meta.url), 'utf8');
  for (const s of ['1. [시험] `supabase/tests/inquiries-delete-test.sql`', '3. [적용] `supabase/audit-logs.sql` 다시 실행', '4. [시험] `supabase/tests/inquiries-hide-test.sql`', '5. [적용] `supabase/inquiries-hide.sql`', '6. [적용] `supabase/inquiries-delete.sql`']) assert.ok(doc07.includes(s), s);
  assert.ok(head.includes('숨긴 표시가 모두 사라진다'));
  assert.ok(SRC.trimEnd().endsWith('commit;'));
  assert.ok(TEST.trimEnd().endsWith('rollback;') && !/^commit;/m.test(TEST), '시험은 저장하지 않는다');
  // 시험의 가짜 예약 이름은 모두 [가짜]
  const names = [...TEST.matchAll(/'00000000-0000-4000-8000-00000000e1\d\d', '\w+',\s+'\w+',\s+'\w+',\s+'([^']*)'/g)].map((m) => m[1]);
  assert.ok(names.length >= 6, '가짜 예약 줄 수');
  assert.deepEqual(names.filter((n) => !n.startsWith('[가짜]')), [], '가짜 표시 없는 이름');
});

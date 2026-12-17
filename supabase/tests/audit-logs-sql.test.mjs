/**
 * 묶음 AL(supabase/audit-logs.sql — 총괄 관리자 전용 활동 로그) 본문이 시험 SQL(supabase/tests/audit-logs-test.sql) · 전체 스키마(supabase/schema.sql)에
 * 글자 그대로 같은지, 그리고 원장님 결정(2026-12-17 1안: 관리자 활동만 · 방문자 예약 접수 제외 · 보관 기한 없음)과 보안 조각이 본문에 있는지 본다.
 * SQL 실행 시험은 audit-logs-test.sql(DB 에서 — 2026-12-17 PGlite 59건 일치).
 * 화면(src/lib/admin/logs.ts)이 쓰는 종류 · 작업 이름이 SQL 의 값과 맞는지도 본다.
 * 실행: node --test supabase/tests/audit-logs-sql.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTION_LABEL, CATEGORY_OPTIONS } from '../../src/lib/admin/logs.ts';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const between = (text, start, end, label) => {
  const i = text.indexOf(start);
  const j = text.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, `${label}: 표시 줄(${start.trim()} … ${end.trim()})이 없다`);
  return text.slice(i + start.length, j);
};

const SRC = read('supabase/audit-logs.sql');
const BODY = between(SRC, '-- ---- 묶음 AL 본문 시작 ----\n', '-- ---- 묶음 AL 본문 끝 ----', 'audit-logs.sql');
const REVERT = between(SRC, '--   -- ---- 되돌림 AL 본문 시작 ----\n', '--   -- ---- 되돌림 AL 본문 끝 ----', 'audit-logs.sql 되돌림')
  .split('\n')
  .map((line) => line.replace(/^--   /, ''))
  .join('\n');

test('묶음 AL 본문이 시험 SQL(적용 · 다시 적용 · 되돌림 뒤 적용)과 schema.sql 에 글자 그대로 같다', () => {
  const t = read('supabase/tests/audit-logs-test.sql');
  for (const [s, e] of [
    ['-- ---- 묶음 AL 본문 시작 ----\n', '-- ---- 묶음 AL 본문 끝 ----'],
    ['-- ---- 묶음 AL 본문 다시 시작 ----\n', '-- ---- 묶음 AL 본문 다시 끝 ----'],
    ['-- ---- 묶음 AL 본문 마지막 시작 ----\n', '-- ---- 묶음 AL 본문 마지막 끝 ----'],
  ]) {
    assert.equal(between(t, s, e, 'audit-logs-test.sql'), BODY, s.trim());
  }
  assert.equal(between(read('supabase/schema.sql'), '-- ---- 묶음 AL 본문 시작 ----\n', '-- ---- 묶음 AL 본문 끝 ----', 'schema.sql'), BODY);
  assert.equal(between(t, '-- ---- 되돌림 AL 본문 시작 ----\n', '-- ---- 되돌림 AL 본문 끝 ----', '시험 되돌림'), REVERT);
});

test('묶음 AL 은 묶음 GA(is_owner 의 is_active) 뒤에 둔다(schema.sql 차례)', () => {
  const schema = read('supabase/schema.sql');
  assert.ok(schema.indexOf('-- ---- 묶음 GA 본문 끝 ----') < schema.indexOf('-- ---- 묶음 AL 본문 시작 ----'));
});

test('보안: 읽기 정책은 is_owner() 하나 · 쓰기 정책 없음 · 권한 회수 · 고치기/지우기/비우기 42501', () => {
  for (const piece of [
    'alter table public.audit_logs enable row level security;',
    'create policy "audit_logs_owner_read" on public.audit_logs for select to authenticated\n  using (public.is_owner());',
    'revoke all on public.audit_logs from public, anon, authenticated, service_role;',
    'revoke all on sequence public.audit_logs_id_seq from public, anon, authenticated, service_role;',
    'grant select on public.audit_logs to authenticated, service_role;',
    "raise exception '활동 로그는 수정하거나 삭제할 수 없습니다.' using errcode = '42501';",
    'create trigger audit_logs_immutable before insert or update or delete on public.audit_logs',
    'create trigger audit_logs_no_truncate before truncate on public.audit_logs',
    'new.created_at := now();',
    'revoke all on function public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text) from public, anon, authenticated;',
    'grant execute on function public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text) to service_role;',
  ]) {
    assert.ok(BODY.includes(piece), piece);
  }
  assert.equal((BODY.match(/create policy/g) ?? []).length, 1, '정책은 읽기 하나');
  assert.equal(/grant [^;]*(insert|update|delete)[^;]*audit_logs/.test(BODY), false, '쓰기 권한을 주지 않는다');
  assert.equal(/grant [^;]*audit_logs[^;]* to [^;]*anon/.test(BODY), false, '방문자 권한 없음');
  assert.equal(/delete from public\.audit_logs|interval '\d+ (day|month|year)/.test(BODY), false, '보관 기한 없음(지우는 작업 없음)');
});

test('원장님 결정: 관리자(JWT authenticated + admins 계정) 활동만 — 방문자 예약 접수(anon)는 적지 않는다', () => {
  const guard = "if v_jwt <> 'authenticated' or v_uid is null then\n    return null;\n  end if;";
  assert.equal(BODY.split(guard).length - 1, 2, '줄마다 · 합격 실적 트리거 모두 같은 거르기');
  assert.ok(BODY.includes("select a.name, a.role into v_name, v_role from public.admins a where a.id = v_uid;"));
  assert.ok(BODY.includes("foreach t in array array['posts', 'events', 'inquiries', 'results', 'result_settings', 'centers', 'ai_limits'] loop"));
  assert.ok(BODY.includes('referencing new table as new_rows for each statement'), '일괄 붙여넣기는 문장마다 한 줄');
  assert.equal(/on public\.(admins|admin_approvals)\b/.test(BODY.replace(/from public\.admins a/g, '')), false, '계정 표는 서버 함수가 적는다(이중 기록 없음)');
});

test('개인정보: 예약 · 합격 실적 기록에 실명 · 연락처 · 메모 칸 값을 넣지 않는다', () => {
  for (const col of ['student_name', 'parent_phone', 'admin_memo', 'message', 'memo']) {
    assert.equal(new RegExp(`->>? '${col}'`).test(BODY), false, `${col} 값을 읽지 않는다`);
  }
  assert.ok(BODY.includes("'(' || (v_one ->> 'masked_name') || ')'"), '합격 실적은 가린 이름');
  assert.ok(BODY.includes("'01[016789][-. ]?\\d{3,4}[-. ]?\\d{4}', '[연락처]'"), '휴대폰 2차 가림');
  assert.ok(BODY.includes("'\\d{6}-?[1-4]\\d{6}', '[가림]'"), '주민번호 꼴 2차 가림');
});

test('되돌림은 트리거 → 함수 → 표 순서로 지우고 쌓인 기록이 사라진다는 경고가 있다', () => {
  assert.ok(SRC.includes('표를 지우면 쌓인 활동 로그가 모두 사라진다(복구 불가)'));
  const dropTable = REVERT.indexOf('drop table if exists public.audit_logs;');
  assert.ok(REVERT.indexOf("execute format('drop trigger if exists audit_row_change on public.%I', t);") < dropTable);
  assert.ok(REVERT.indexOf('drop function if exists public.audit_row_change();') < dropTable);
});

test('화면 종류 · 작업 이름이 SQL 의 값과 맞는다', () => {
  const cats = /category in \(([^)]*)\)/.exec(BODY)[1].match(/'([a-z]+)'/g).map((s) => s.slice(1, -1));
  assert.deepEqual(CATEGORY_OPTIONS.map((o) => o.value).sort(), [...cats].sort());
  const sqlActions = new Set([...BODY.matchAll(/'((?:post|event|inquiry|result|result_settings|center|ai_limits)\.[a-z_]+)'/g)].map((m) => m[1]));
  for (const suffix of ['request_review', 'publish', 'return', 'cancel_request', 'unpublish', 'status_change', 'create', 'delete', 'update']) {
    sqlActions.add(`post.${suffix}`);
    sqlActions.add(`event.${suffix}`);
  }
  for (const a of sqlActions) assert.ok(ACTION_LABEL[a], `화면 작업 이름 없음: ${a}`);
});

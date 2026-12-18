/**
 * 예약 숨기기(Item 160 1단계, ../inquiry-hide.ts) 규칙: 누가 단추를 보는가(총괄 · 자기 센터 관리자) · 바뀐 줄 수로 가르는 결과
 * (됨 · 권한 밖 · 이미 지워짐 · 이미 그 상태 · 회선 · 칸 없음 · 그 밖) · 칸 없음 오류 알아보기 · 화면 글.
 * 네트워크 없음(가짜 supabase 사슬). 화면 흐름(숨기기 → 되돌리기 · 숨긴 예약 보기 · 칸 없는 DB · 늦은 응답)은 inquiry-hide.e2e.mjs(admin-mock 단계)가 본다.
 * 실행: node --test src/lib/admin/__tests__/inquiry-hide.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  HIDDEN_COLUMN,
  INQUIRY_HIDE_TEXT,
  canHideInquiry,
  hiddenColumnReady,
  hideOutcomeText,
  isMissingHiddenColumn,
  setInquiryHidden,
  type InquiryHideOutcome,
} from '../inquiry-hide.ts';

const OWNER = { role: 'owner', center_id: null };
const SONGDO = { role: 'manager', center_id: 'songdo' };

test('숨기기 단추: 총괄 관리자는 모든 예약 · 센터 관리자는 자기 센터만 · 센터 없는 줄 · 모르는 역할은 없음', () => {
  for (const c of ['songdo', 'cheongna', null]) assert.equal(canHideInquiry(OWNER, c), true);
  assert.equal(canHideInquiry(SONGDO, 'songdo'), true);
  assert.equal(canHideInquiry(SONGDO, 'cheongna'), false);
  assert.equal(canHideInquiry(SONGDO, null), false);
  assert.equal(canHideInquiry({ role: 'viewer', center_id: 'songdo' }, 'songdo'), false);
});

test('칸 없음 오류: 조회 42703 · 고치기 PGRST204 이고 글에 hidden_ 칸 이름이 있을 때만', () => {
  assert.equal(isMissingHiddenColumn({ code: '42703', message: 'column inquiries.hidden_at does not exist' }), true);
  assert.equal(isMissingHiddenColumn({ code: 'PGRST204', message: "Could not find the 'hidden_at' column of 'inquiries' in the schema cache" }), true);
  assert.equal(isMissingHiddenColumn({ code: '42703', message: 'column inquiries.other does not exist' }), false, '다른 칸 오류를 숨김 칸 없음으로 봄');
  assert.equal(isMissingHiddenColumn({ code: '42501', message: 'permission denied hidden_at' }), false);
  assert.equal(isMissingHiddenColumn({ message: '' }), false, 'HEAD 의 빈 오류 글');
  assert.equal(isMissingHiddenColumn(null), false);
});

type Err = { message: string; code?: string } | null;
/** 가짜 supabase: update().eq().is()/not().select() · select().eq().maybeSingle() · select().limit() 사슬 */
function fake(upd: { data?: unknown[] | null; error?: Err }, again?: { data?: unknown; error?: Err }, probe?: { error?: Err }) {
  const calls: string[] = [];
  const client = {
    from(table: string) {
      calls.push(`from:${table}`);
      return {
        update(values: Record<string, unknown>) {
          calls.push(`update:${Object.keys(values).join(',')}=${values[HIDDEN_COLUMN] === null ? 'null' : 'time'}`);
          const tail = { select: async (cols: string) => (calls.push(`select:${cols}`), { data: upd.data ?? null, error: upd.error ?? null }) };
          return {
            eq: (c: string, v: string) => {
              calls.push(`eq:${c}=${v}`);
              return {
                is: (c2: string, v2: null) => (calls.push(`is:${c2}=${v2}`), tail),
                not: (c2: string, op: string, v2: null) => (calls.push(`not:${c2} ${op} ${v2}`), tail),
              };
            },
          };
        },
        select(cols: string) {
          calls.push(`read:${cols}`);
          return {
            eq: () => ({ maybeSingle: async () => ({ data: again?.data ?? null, error: again?.error ?? null }) }),
            limit: async (n: number) => (calls.push(`limit:${n}`), { data: [], error: probe?.error ?? null }),
          };
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

test('숨기기: 지금 보이는 줄만(hidden_at is null) 고치고, 1줄이면 다시 읽지 않는다', async () => {
  const f = fake({ data: [{ id: 'a1' }] });
  assert.deepEqual(await setInquiryHidden(f.client, 'a1', true), { kind: 'done' } satisfies InquiryHideOutcome);
  assert.deepEqual(f.calls, ['from:inquiries', 'update:hidden_at=time', 'eq:id=a1', 'is:hidden_at=null', 'select:id']);
});

test('다시 보이기: 지금 숨긴 줄만(hidden_at not is null) 비운다', async () => {
  const f = fake({ data: [{ id: 'a1' }] });
  assert.deepEqual(await setInquiryHidden(f.client, 'a1', false), { kind: 'done' });
  assert.deepEqual(f.calls, ['from:inquiries', 'update:hidden_at=null', 'eq:id=a1', 'not:hidden_at is null', 'select:id']);
});

test('0줄: 다시 읽어 없음 = 이미 지워짐 · 이미 그 상태 = 이미 숨김/보임 · 아직 반대 상태 = 권한 밖(다른 센터)', async () => {
  assert.deepEqual(await setInquiryHidden(fake({ data: [] }, { data: null }).client, 'a1', true), { kind: 'gone' });
  assert.deepEqual(await setInquiryHidden(fake({ data: [] }, { data: { id: 'a1', hidden_at: '2026-12-18T00:00:00Z' } }).client, 'a1', true), { kind: 'already' });
  assert.deepEqual(await setInquiryHidden(fake({ data: [] }, { data: { id: 'a1', hidden_at: null } }).client, 'a1', true), { kind: 'denied' });
  assert.deepEqual(await setInquiryHidden(fake({ data: [] }, { data: { id: 'a1', hidden_at: null } }).client, 'a1', false), { kind: 'already' });
  assert.deepEqual(await setInquiryHidden(fake({ data: [] }, { data: { id: 'a1', hidden_at: '2026-12-18T00:00:00Z' } }).client, 'a1', false), { kind: 'denied' });
});

test('오류: 칸 없음 = notReady · 42501 = 권한 밖 · 연결 끊김 = 회선 · 그 밖은 쉬운 서버 글', async () => {
  assert.deepEqual(await setInquiryHidden(fake({ error: { code: 'PGRST204', message: "Could not find the 'hidden_at' column of 'inquiries' in the schema cache" } }).client, 'a1', true), { kind: 'notReady' });
  assert.deepEqual(await setInquiryHidden(fake({ error: { code: '42501', message: 'permission denied for table inquiries' } }).client, 'a1', true), { kind: 'denied' });
  assert.deepEqual(await setInquiryHidden(fake({ error: { message: 'TypeError: Failed to fetch' } }).client, 'a1', true), { kind: 'network' });
  assert.deepEqual(await setInquiryHidden(fake({ data: [] }, { error: { code: '42703', message: 'column inquiries.hidden_at does not exist' } }).client, 'a1', true), { kind: 'notReady' });
  const other = await setInquiryHidden(fake({ error: { code: '40P01', message: 'deadlock detected' } }).client, 'a1', true);
  assert.equal(other.kind, 'error');
  assert.equal(hideOutcomeText(other, 'x', true), '저장하지 못했습니다. 잠시 뒤 다시 해 보세요.');
});

test('칸 있는지 묻기: 오류 없음 true · 칸 없음 false · 그 밖(회선) null', async () => {
  const ok = fake({}, undefined, {});
  assert.equal(await hiddenColumnReady(ok.client), true);
  assert.deepEqual(ok.calls, ['from:inquiries', 'read:hidden_at', 'limit:0']);
  assert.equal(await hiddenColumnReady(fake({}, undefined, { error: { code: '42703', message: 'column inquiries.hidden_at does not exist' } }).client), false);
  assert.equal(await hiddenColumnReady(fake({}, undefined, { error: { message: 'TypeError: Failed to fetch' } }).client), null);
});

test('화면 글: 쉬운 말(숨기기 · 숨긴 예약 보기 · 다시 보이기 · 되돌리기), 결과 글은 이름이 들어가고 실패 글은 서로 다르다', () => {
  assert.equal(INQUIRY_HIDE_TEXT.hide, '숨기기');
  assert.equal(INQUIRY_HIDE_TEXT.showHidden, '숨긴 예약 보기');
  assert.equal(INQUIRY_HIDE_TEXT.unhide, '다시 보이기');
  assert.equal(INQUIRY_HIDE_TEXT.undo, '되돌리기');
  assert.equal(hideOutcomeText({ kind: 'done' }, '[가짜]하나', true), '[가짜]하나 님의 예약을 숨겼습니다.');
  assert.equal(hideOutcomeText({ kind: 'done' }, '[가짜]하나', false), '[가짜]하나 님의 예약을 다시 보이게 했습니다.');
  assert.equal(INQUIRY_HIDE_TEXT.count(3, false), '숨긴 예약 3건');
  const fails = [
    hideOutcomeText({ kind: 'denied' }, 'x', true),
    hideOutcomeText({ kind: 'gone' }, 'x', true),
    hideOutcomeText({ kind: 'already' }, 'x', true),
    hideOutcomeText({ kind: 'already' }, 'x', false),
    hideOutcomeText({ kind: 'network' }, 'x', true),
    hideOutcomeText({ kind: 'notReady' }, 'x', true),
  ];
  assert.equal(new Set(fails).size, fails.length, fails.join(' / '));
  for (const t of [...fails, INQUIRY_HIDE_TEXT.help]) assert.equal(/[A-Za-z]{3,}/.test(t), false, `영어 원문: ${t}`);
});

/**
 * 화면 잇기(소스 조각): 예약함 설정 · 공통 제출함 화면 · 대시보드가 이 규칙을 쓰는지. 브라우저 동작 전체는 inquiry-hide.e2e.mjs 가 본다.
 */
const src = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('잇기: 예약함 설정의 hide 가 canHideInquiry · setInquiryHidden · 칸 없음 알아보기를 쓴다', () => {
  const inbox = src('screens/inbox.ts');
  for (const piece of [
    'column: HIDDEN_COLUMN,',
    'can: (row, ctx) => canHideInquiry(ctx.admin, str(row.center_id) || null),',
    'isMissing: isMissingHiddenColumn,',
    'const outcome = await setInquiryHidden(ctx.supabase, row.id, hidden);',
    "notReady: outcome.kind === 'notReady'",
  ]) assert.ok(inbox.includes(piece), piece);
});

test('잇기: 목록은 숨김 칸으로 거르고(숨긴 것 보기면 반대), 칸 없음이면 감추고 다시 읽고, 낡은 응답은 버린다', () => {
  const sub = src('submissions.ts');
  for (const piece of [
    'async function query(hiddenView = showHidden, select = config.select) {',
    'if (hide && hideReady !== false) q = hiddenView ? q.not(hide.column, \'is\', null) : q.is(hide.column, null);',
    // 읽기 시작 때의 숨김 칸 상태로 거른다(Item 166 찾기 · 기간 조건을 만든 뒤에도 같은 값)
    'const filtered = !!hide && hideReady !== false;\n    const built = await query(hiddenView, select);',
    'const { data, error } = await built.q.range(from, from + PAGE - 1);',
    'if (error && filtered && hide?.isMissing(error)) {',
    'if (hideReady !== false) markHideMissing();\n      return load(true);',
    'const my = ++gen;',
    'if (my !== gen) return;',
    'if (loading && !reset) return;',
    "if (!hide || hideReady === false || !hide.can(row, ctx)) return null;",
  ]) assert.ok(sub.includes(piece), piece);
});

test('잇기: 내려받기는 확인 창을 띄운 때의 숨긴 것 보기로 읽고 이름 · 확인 창에 숨긴 …, 칸 없음이면 칸 없이 처음부터 다시', () => {
  const sub = src('submissions.ts');
  for (const piece of [
    'const hiddenOnly = !!hide && hideReady !== false && showHidden;',
    'const what = hiddenOnly ? \`숨긴 \${config.noun}\` : config.noun;',
    'let read = await readAll(hiddenOnly, CSV_LIMIT);',
    // 상한 판정용으로 한 건 더(limit+1건째까지) 읽는다(PR #253 권고)
    'await built.q.range(from, Math.min(from + 999, limit));',
    "if (read.error && 'filtered' in read && read.filtered && !hiddenOnly && hide?.isMissing(read.error)) {",
    "\${config.csv.filename}\${hiddenOnly ? '-hidden' : ''}-",
  ]) assert.ok(sub.includes(piece), piece);
});

test('잇기: 숨기기 · 완전 삭제는 한쪽 응답을 기다리는 동안 둘 다 잠그고, 창을 먼저 닫았으면 실패를 목록 위에', () => {
  const sub = src('submissions.ts');
  for (const piece of [
    'if (hideBtn) hideBtn.disabled = on || hideDead;',
    'if (removeBtn) removeBtn.disabled = on || removeDead;',
    'hideError.hidden = true;\n        lockActions(true);',
    'if (!window.confirm(remove.confirm(row))) return;\n        lockActions(true);',
    "if (dialog.open) {\n        box.textContent = message;",
    "showUndo(message, null, false, 'error');",
    'showFailure(hideError, result.message);',
    'showFailure(removeError, result.message);',
  ]) assert.ok(sub.includes(piece), piece);
});

test('잇기: 대시보드 새 예약 수는 숨김을 빼고, 실패하면 칸이 있는지 물어 없을 때만 칸 없이 다시 센다', () => {
  const dash = src('screens/dashboard.ts');
  assert.ok(dash.includes('return withHidden ? q.is(HIDDEN_COLUMN, null) : q;'));
  // 칸이 있는지는 한 번만 묻고 이번 달 표(Item 166)와 같이 쓴다
  assert.ok(dash.includes('const hiddenReady = () => (hiddenAsk ??= hiddenColumnReady(ctx.supabase));'));
  assert.ok(dash.includes('return (await hiddenReady()) === false ? countNew(false) : first;'));
  assert.ok(dash.includes('return (await hiddenReady()) === false ? read(false) : first;'));
});

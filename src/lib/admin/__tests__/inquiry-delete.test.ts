/**
 * 예약 완전 삭제(Item 160 2단계, ../inquiry-delete.ts) 규칙: 누가 단추를 보는가(총괄만 / 센터 관리자도 자기 센터 — 두 경우 모두) ·
 * 지운 줄 수로 가르는 결과(지움 · 권한 밖 · 이미 지워짐 · 회선 · 그 밖) · 확인 창 글 · 실패 글이 서로 다른가.
 * 네트워크 없음(가짜 supabase 사슬). 화면 흐름(상세 → 확인 창 → 목록 · 건수)은 inquiry-delete.e2e.mjs(admin-mock 단계)가 본다.
 * 실행: node --test src/lib/admin/__tests__/inquiry-delete.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  INQUIRY_DELETE_RULE,
  INQUIRY_DELETE_TEXT,
  canDeleteInquiry,
  deleteInquiry,
  deleteOutcomeText,
  type InquiryDeleteOutcome,
} from '../inquiry-delete.ts';

const OWNER = { role: 'owner', center_id: null };
const SONGDO = { role: 'manager', center_id: 'songdo' };

test('지금 값은 총괄 관리자만(원장님 답 2026-12-18)', () => {
  assert.equal(INQUIRY_DELETE_RULE, 'owner');
  assert.equal(canDeleteInquiry(OWNER, 'songdo'), true);
  assert.equal(canDeleteInquiry(SONGDO, 'songdo'), false, '기본값에서 센터 관리자에게 단추가 보임');
});

test("'owner': 총괄 관리자는 모든 센터 · 센터 관리자는 자기 센터도 못 지움", () => {
  for (const c of ['songdo', 'cheongna', null]) assert.equal(canDeleteInquiry(OWNER, c, 'owner'), true);
  assert.equal(canDeleteInquiry(SONGDO, 'songdo', 'owner'), false);
  assert.equal(canDeleteInquiry(SONGDO, 'cheongna', 'owner'), false);
});

test("'center': 센터 관리자는 자기 센터만 · 총괄 관리자는 모두 · 센터 없는 줄 · 모르는 역할은 못 지움", () => {
  assert.equal(canDeleteInquiry(OWNER, 'cheongna', 'center'), true);
  assert.equal(canDeleteInquiry(SONGDO, 'songdo', 'center'), true);
  assert.equal(canDeleteInquiry(SONGDO, 'cheongna', 'center'), false);
  assert.equal(canDeleteInquiry(SONGDO, null, 'center'), false);
  assert.equal(canDeleteInquiry({ role: 'viewer', center_id: 'songdo' }, 'songdo', 'center'), false);
});

test('확인 창에 이름 · 접수 일시 · "되돌릴 수 없습니다", 지운 뒤 글에 이름, 실패 글 넷은 서로 다르다', () => {
  assert.equal(INQUIRY_DELETE_TEXT.button, '완전히 지우기');
  assert.equal(INQUIRY_DELETE_TEXT.confirm('[가짜]하나', '2026. 12. 18. 14:05'), '[가짜]하나 님의 예약(접수 2026. 12. 18. 14:05)을 완전히 지울까요?\n되돌릴 수 없습니다.');
  assert.equal(deleteOutcomeText({ kind: 'deleted' }, '[가짜]하나'), '[가짜]하나 님의 예약을 완전히 지웠습니다.');
  const texts = (['denied', 'gone', 'network'] as const).map((kind) => deleteOutcomeText({ kind }, 'x'));
  texts.push(deleteOutcomeText({ kind: 'error', message: '저장하지 못했습니다. 잠시 뒤 다시 시도하세요.' }, 'x'));
  assert.equal(new Set(texts).size, 4, texts.join(' / '));
  assert.match(deleteOutcomeText({ kind: 'denied' }, 'x', 'owner'), /총괄 관리자만/);
  assert.match(deleteOutcomeText({ kind: 'denied' }, 'x', 'center'), /자기 센터 예약만/);
  for (const t of texts) assert.equal(/[A-Za-z]{3,}/.test(t), false, `영어 원문: ${t}`);
});

/** 가짜 supabase: delete().eq().select() 와 select().eq().maybeSingle() 두 사슬만 */
function fake(del: { data?: unknown[] | null; error?: { message: string; code?: string } | null }, again?: { data?: unknown; error?: { message: string; code?: string } | null }) {
  const calls: string[] = [];
  const client = {
    from(table: string) {
      calls.push(`from:${table}`);
      return {
        delete() {
          calls.push('delete');
          return { eq: (c: string, v: string) => (calls.push(`eq:${c}=${v}`), { select: async (cols: string) => (calls.push(`select:${cols}`), { data: del.data ?? null, error: del.error ?? null }) }) };
        },
        select(cols: string) {
          calls.push(`reread:${cols}`);
          return { eq: () => ({ maybeSingle: async () => ({ data: again?.data ?? null, error: again?.error ?? null }) }) };
        },
      };
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

test('지움: 지운 줄 1개면 다시 읽지 않는다 · id 로만 지운다', async () => {
  const f = fake({ data: [{ id: 'a1' }] });
  assert.deepEqual(await deleteInquiry(f.client, 'a1'), { kind: 'deleted' } satisfies InquiryDeleteOutcome);
  assert.deepEqual(f.calls, ['from:inquiries', 'delete', 'eq:id=a1', 'select:id']);
});

test('0줄 + 아직 읽힘 = 권한 밖(RLS 는 지우기를 오류 없이 0줄로 막는다), 0줄 + 없음 = 이미 지워짐', async () => {
  assert.deepEqual(await deleteInquiry(fake({ data: [] }, { data: { id: 'a1' } }).client, 'a1'), { kind: 'denied' });
  assert.deepEqual(await deleteInquiry(fake({ data: [] }, { data: null }).client, 'a1'), { kind: 'gone' });
});

test('오류: 42501 · RLS 글 = 권한 밖, 연결 끊김 = 회선, 그 밖은 쉬운 서버 글', async () => {
  assert.deepEqual(await deleteInquiry(fake({ error: { message: 'permission denied for table inquiries', code: '42501' } }).client, 'a1'), { kind: 'denied' });
  assert.deepEqual(await deleteInquiry(fake({ error: { message: 'TypeError: Failed to fetch' } }).client, 'a1'), { kind: 'network' });
  assert.deepEqual(await deleteInquiry(fake({ data: [] }, { error: { message: 'TypeError: Failed to fetch' } }).client, 'a1'), { kind: 'network' });
  const other = await deleteInquiry(fake({ error: { message: 'deadlock detected', code: '40P01' } }).client, 'a1');
  assert.equal(other.kind, 'error');
  assert.equal(deleteOutcomeText(other, 'x'), '저장하지 못했습니다. 잠시 뒤 다시 시도하세요.');
});

/**
 * 화면 잇기(소스 조각): 예약함 설정(screens/inbox.ts)이 이 규칙 · 지우기를 쓰고, 공통 제출함 화면(submissions.ts)이 상세 맨 아래에 작은 위험 단추 ·
 * 확인 창 · 실패 글 자리 · 지운 뒤 초점(건수 줄)을 둔다. 브라우저 동작 전체는 inquiry-delete.e2e.mjs(admin-mock 단계)가 본다 — 이 시험은 잇는 줄이 빠지면 잡는다.
 */
const src = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('잇기: 예약함 설정의 remove 가 canDeleteInquiry · deleteInquiry · 확인 창 글을 쓰고, 이미 지워짐이면 목록을 다시 읽는다', () => {
  const inbox = src('screens/inbox.ts');
  for (const piece of [
    "import { canDeleteInquiry, deleteInquiry, deleteOutcomeText, INQUIRY_DELETE_TEXT } from '../inquiry-delete';",
    'label: INQUIRY_DELETE_TEXT.button,',
    'can: (row, ctx) => canDeleteInquiry(ctx.admin, str(row.center_id) || null),',
    'help: INQUIRY_DELETE_TEXT.help,',
    'confirm: (row) => INQUIRY_DELETE_TEXT.confirm(row.student_name, formatDateTime(str(row.created_at))),',
    'const outcome = await deleteInquiry(ctx.supabase, row.id);',
    "reload: outcome.kind === 'gone'",
  ]) assert.ok(inbox.includes(piece), piece);
});

test('잇기: 상세 맨 아래(숨기기 아래) 작은 위험 단추 · window.confirm · 실패 글(role=alert) · 지운 뒤 건수 줄로 초점 · 선으로 뗀 칸', () => {
  const sub = src('submissions.ts');
  const detail = sub.slice(sub.indexOf("{ class: 'adm-detail' }"), sub.indexOf('renderStatus();\n', sub.indexOf("{ class: 'adm-detail' }")));
  assert.match(detail, /memoBlock,\n\s+hideBlock\(\),\n\s+removeBlock\(\),\n\s+\),/, '완전 삭제 칸이 메모 · 숨기기 다음 맨 끝이 아님');
  for (const piece of [
    "class: 'adm-btn adm-btn--small adm-btn--danger', 'data-delete-row': ''",
    'if (!window.confirm(remove.confirm(row))) return;',
    "h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-delete-error': '' })",
    'if (!remove || !remove.can(row, ctx)) return null;',
    'removed = wasOpen;',
    'if (wasOpen) {\n            count.tabIndex = -1;\n            count.focus();',
    'if (removed) {\n        count.tabIndex = -1;\n        count.focus();',
  ]) assert.ok(sub.includes(piece), piece);
  const css = readFileSync(new URL('../../../components/admin/AdminLayout.astro', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(css, /\.adm-detail__remove \{[^}]*border-top: 1px solid var\(--c-line\);/);
});

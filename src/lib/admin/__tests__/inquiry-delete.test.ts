/**
 * 예약 지우기(Item 160, ../inquiry-delete.ts) 규칙: 누가 단추를 보는가(총괄만 / 센터 관리자도 자기 센터 — 두 경우 모두) ·
 * 지운 줄 수로 가르는 결과(지움 · 권한 밖 · 이미 지워짐 · 회선 · 그 밖) · 확인 창 글 · 실패 글이 서로 다른가.
 * 네트워크 없음(가짜 supabase 사슬). 화면 흐름(상세 → 확인 창 → 목록 · 건수)은 inquiry-delete.e2e.mjs(admin-mock 단계)가 본다.
 * 실행: node --test src/lib/admin/__tests__/inquiry-delete.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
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

test('기본값은 총괄 관리자만(원장님 답 전)', () => {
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

test('확인 창 · 지운 뒤 글에 이름이 들어가고, 실패 글 넷은 서로 다르다', () => {
  assert.equal(INQUIRY_DELETE_TEXT.confirm('[가짜]하나'), '[가짜]하나 님의 예약을 지웁니다. 되돌릴 수 없습니다.');
  assert.equal(deleteOutcomeText({ kind: 'deleted' }, '[가짜]하나'), '[가짜]하나 님의 예약을 지웠습니다.');
  const texts = (['denied', 'gone', 'network'] as const).map((kind) => deleteOutcomeText({ kind }, 'x'));
  texts.push(deleteOutcomeText({ kind: 'error', message: '저장하지 못했습니다. 잠시 뒤 다시 해 보세요.' }, 'x'));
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
  assert.equal(deleteOutcomeText(other, 'x'), '저장하지 못했습니다. 잠시 뒤 다시 해 보세요.');
});

/**
 * 명단 내려받기 기록(export-log.ts — Item 166, 묶음 SX supabase/seats-export.sql)과 예약함 기록 조건(inquiry-find.ts findConditions).
 * - exportReady: 함수 있음(ready + 서버 판정) · 함수 없음(missing — PGRST202 · 42883) · 읽기 실패 · 던진 오류 · 11초 늦은 답(unknown — 잠근 쪽)
 * - logExport: 성공 · 함수 없음 · 권한 없음(42501 — 다른 센터 이름으로 적기) · 그 밖의 실패. 빈 조건은 보내지 않는다
 * - mayDownload: 기록이 실패하면 파일을 주지 않는다(함수가 없는 DB 의 총괄 관리자만 지금처럼)
 * - findConditions: 찾는 글은 넣지 않고 "씀"만, 기간은 한국 날짜
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXPORT_LOG_TEXT, EXPORT_PROBE_MS, cleanFilters, exportReady, isMissingExportFn, logExport, mayDownload } from '../export-log.ts';
import { findConditions } from '../inquiry-find.ts';

type Reply = { data: unknown; error: { code?: string; message: string } | null };

function fake(answer: (fn: string, args: Record<string, unknown>) => Promise<Reply>) {
  const asked: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      asked.push({ fn, args });
      return answer(fn, args);
    },
  } as unknown as Parameters<typeof exportReady>[0];
  return { client, asked };
}

test('exportReady: 함수가 있으면 ready — 허락은 서버 답(true 만)', async () => {
  const yes = fake(async () => ({ data: true, error: null }));
  assert.deepEqual(await exportReady(yes.client, 'inquiries', 'songdo'), { state: 'ready', allowed: true });
  assert.deepEqual(yes.asked, [{ fn: 'admin_export_check', args: { p_kind: 'inquiries', p_center: 'songdo' } }]);
  for (const data of [false, null, 'true', 1]) {
    assert.deepEqual(await exportReady(fake(async () => ({ data, error: null })).client, 'results', null), { state: 'ready', allowed: false }, String(data));
  }
});

test('exportReady: 함수가 없는 DB(PGRST202 · 42883 · could not find)는 missing, 그 밖의 실패 · 던진 오류는 unknown', async () => {
  for (const error of [{ code: 'PGRST202', message: 'x' }, { code: '42883', message: 'function does not exist' }, { message: 'Could not find the function public.admin_export_check' }]) {
    assert.deepEqual(await exportReady(fake(async () => ({ data: null, error })).client, 'inquiries', null), { state: 'missing' }, error.message);
  }
  for (const error of [{ code: '42501', message: 'permission denied' }, { message: 'Failed to fetch' }]) {
    assert.deepEqual(await exportReady(fake(async () => ({ data: null, error })).client, 'inquiries', null), { state: 'unknown' }, error.message);
  }
  assert.deepEqual(await exportReady(fake(async () => Promise.reject(new Error('boom'))).client, 'inquiries', null), { state: 'unknown' });
});

test('exportReady: 11초 안에 답이 없으면 unknown(잠근 쪽) — 늦게 온 ready 는 버린다', async (t) => {
  assert.equal(EXPORT_PROBE_MS, 11_000);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer: (r: Reply) => void = () => undefined;
  const f = fake(() => new Promise<Reply>((resolve) => (answer = resolve)));
  const p = exportReady(f.client, 'inquiries', 'songdo');
  t.mock.timers.tick(EXPORT_PROBE_MS - 1);
  await Promise.resolve();
  t.mock.timers.tick(1);
  const got = await p;
  answer({ data: true, error: null });
  assert.deepEqual(got, { state: 'unknown' });
});

test('logExport: 빈 조건은 빼고 보낸다(찾는 글 없음) — 성공이면 파일을 준다', async () => {
  const f = fake(async () => ({ data: null, error: null }));
  const r = await logExport(f.client, 'inquiries', 'songdo', 3, { status: '', kind: 'test', event: undefined, search: true, hidden: false });
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(f.asked, [{ fn: 'admin_export_log', args: { p_kind: 'inquiries', p_center: 'songdo', p_count: 3, p_filters: { kind: 'test', search: true, hidden: false } } }]);
  assert.equal(mayDownload(r, false), true);
});

test('logExport: 권한 없음(42501 — 다른 센터 이름) · 그 밖의 실패 · 던진 오류면 파일을 주지 않는다(총괄도)', async () => {
  const denied = await logExport(fake(async () => ({ data: null, error: { code: '42501', message: 'x' } })).client, 'inquiries', 'cheongna', 1, {});
  assert.deepEqual(denied, { ok: false, missing: false, message: EXPORT_LOG_TEXT.denied });
  const failed = await logExport(fake(async () => ({ data: null, error: { code: '23514', message: 'x' } })).client, 'results', null, 1, {});
  assert.deepEqual(failed, { ok: false, missing: false, message: EXPORT_LOG_TEXT.failed });
  const thrown = await logExport(fake(async () => Promise.reject(new Error('net'))).client, 'results', null, 1, {});
  assert.deepEqual(thrown, { ok: false, missing: false, message: EXPORT_LOG_TEXT.failed });
  for (const r of [denied, failed, thrown]) {
    assert.equal(mayDownload(r, true), false);
    assert.equal(mayDownload(r, false), false);
  }
});

test('logExport: 함수가 없는 DB 는 총괄만 지금처럼 내려받는다(센터 관리자는 받지 못함)', async () => {
  const r = await logExport(fake(async () => ({ data: null, error: { code: 'PGRST202', message: 'x' } })).client, 'inquiries', null, 2, {});
  assert.equal(r.ok, false);
  assert.equal(mayDownload(r, true), true);
  assert.equal(mayDownload(r, false), false);
  assert.equal(isMissingExportFn(null), false);
});

test('cleanFilters: 빈 글 · undefined 를 뺀다(false 는 남긴다)', () => {
  assert.deepEqual(cleanFilters({ status: '', kind: 'event', center: undefined, hidden: false, search: true }), { kind: 'event', hidden: false, search: true });
});

test('findConditions: 찾는 글은 넣지 않고 "씀"만, 기간은 한국 날짜(YYYY-MM-DD)', () => {
  // 2026-12-18 01:00 KST(= 12-17 16:00 UTC)
  const now = Date.parse('2026-12-17T16:00:00Z');
  const none = { value: '', from: '', to: '' };
  assert.deepEqual(findConditions({ eventId: '', text: '', received: none, visit: none }, now), {});
  const got = findConditions({ eventId: 'ev-1', text: '010-1234', received: { value: 'month', from: '', to: '' }, visit: { value: 'tomorrow', from: '', to: '' } }, now);
  assert.deepEqual(got, { event: 'ev-1', received_from: '2026-12-01', received_to: '2026-12-18', visit_from: '2026-12-19', visit_to: '2026-12-19', search: true });
  assert.ok(!JSON.stringify(got).includes('010'), '찾는 글이 기록 조건에');
  // 직접 고른 기간이 틀리면(끝이 앞) 기간을 적지 않는다(목록도 그 조건으로 거르지 않는다)
  assert.deepEqual(findConditions({ eventId: '', text: '', received: { value: 'custom', from: '2026-12-10', to: '2026-12-01' }, visit: none }, now), {});
});

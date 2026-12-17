/**
 * 끊긴 AI 요청 되찾기(../ai-recover.ts, 계획서 Kq7Vm2Rx9Tn4Wb8) 순수 함수 · 읽기 조회 시험 — 서버 · DB · 브라우저 없이 돈다.
 * 가짜 Supabase(아래 fakeDb)는 받은 조건을 기록하고 정해 둔 줄을 돌려준다(실제 DB 에 닿지 않음).
 * 실행: node --test src/lib/admin/__tests__/ai-recover.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AI_RECOVER_LIMIT,
  AI_RECOVER_LOOKBACK_MS,
  AI_RECOVER_WINDOW_MS,
  checkRecentAiRun,
  matchesRequest,
  outputMaskedToPayload,
  readTriesLeft,
  type AiRunRow,
} from '../ai-recover.ts';
import type { AiRequest } from '../ai-sources.ts';
import { AI_TEXT } from '../ai-write.ts';

const NOW = Date.parse('2026-12-17T03:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const USER = '00000000-0000-0000-0000-00000000000a';

const CLASS_REQ: AiRequest = { template: 'class_open', center_id: 'songdo', post_id: null, data: { classes: [{ subject: '수학', desc: '' }] }, memo: '[가짜] 여름 특강 [전화번호]' };
const ADM_REQ: AiRequest = {
  template: 'admission_info',
  center_id: null,
  post_id: null,
  data: { category: '과학고', topic: '[가짜] 전형 정리', schools: [], schedules: [], points: [], reference: '' },
  memo: '',
};
const PARAS = ['가짜 안내 문장입니다. 반 정보는 아래 표에서 확인해 주세요.', '가짜 이어지는 문단입니다.'];
const SECTIONS = [
  { heading: '전형 흐름', text: '가짜 응답입니다. 서류 평가를 거친 뒤 면담으로 이어지는 흐름입니다.' },
  { heading: '준비할 점', text: '가짜 응답입니다. 탐구 경험을 차근차근 정리해 두면 면담에서 자기 생각을 말하기 쉽습니다.' },
];

function row(over: Partial<AiRunRow> = {}): AiRunRow {
  return {
    id: 501,
    created_at: ago(60_000),
    finished_at: ago(10_000),
    outcome: 'passed',
    output_masked: { title: '가짜 학급 개설 안내', summary: '가짜 새 반을 안내합니다.', paragraphs: PARAS },
    checks: { passed: true, hits: [], hit_count: 0 },
    mode: 'fake',
    error_code: null,
    memo_masked: CLASS_REQ.memo,
    again_reason: null,
    input_masked: { template: 'class_open', center: '송도센터', classes: [{ subject: '수학', desc: '' }] },
    ...over,
  };
}

type Op = [string, ...unknown[]];
interface Call {
  table: string;
  ops: Op[];
}

/** 가짜 Supabase: from(표) 사슬의 조건을 기록하고, ai_runs 목록 · 건수(head) · ai_limits 한 줄을 돌려준다 */
function fakeDb(o: { runs?: unknown[]; runsError?: unknown; count?: number | null; countError?: unknown; limits?: unknown; limitsError?: unknown; throws?: boolean } = {}) {
  const calls: Call[] = [];
  const db = {
    from(table: string) {
      if (o.throws) throw new Error('network');
      const call: Call = { table, ops: [] };
      calls.push(call);
      const head = () => call.ops.some((x) => x[0] === 'select' && (x[2] as { head?: boolean } | undefined)?.head === true);
      const result = () =>
        table === 'ai_limits'
          ? { data: o.limits === undefined ? { per_post_tries: 3 } : o.limits, error: o.limitsError ?? null }
          : head()
            ? { data: null, count: o.count === undefined ? 0 : o.count, error: o.countError ?? null }
            : { data: o.runsError ? null : (o.runs ?? []), error: o.runsError ?? null };
      const b: Record<string, unknown> = {};
      for (const name of ['select', 'eq', 'is', 'gte', 'order', 'limit']) {
        b[name] = (...args: unknown[]) => (call.ops.push([name, ...args]), b);
      }
      b.maybeSingle = () => (call.ops.push(['maybeSingle']), Promise.resolve(result()));
      b.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result()).then(ok, bad);
      return b;
    },
  };
  return { db: db as unknown as SupabaseClient, calls };
}

const ops = (c: Call | undefined, name: string) => (c ? c.ops.filter((x) => x[0] === name).map((x) => x.slice(1)) : []);

// ── outputMaskedToPayload ───────────────────────────────

test('outputMaskedToPayload: 학급개설안내 문단을 빈 줄로 잇는다(서버 joinBody 와 같게 — 앞뒤 빈칸 · 빈 문단 뺌)', () => {
  const p = outputMaskedToPayload('class_open', row({ output_masked: { title: '가짜 제목', summary: '가짜 요약', paragraphs: [' 가짜 첫 문단 ', '', '가짜 둘째 문단'] } }), 2);
  assert.ok(p);
  assert.equal(p.body, '가짜 첫 문단\n\n가짜 둘째 문단');
  assert.equal(p.ok, true);
  assert.equal(p.run_id, 501);
  assert.equal(p.title, '가짜 제목');
  assert.equal(p.summary, '가짜 요약');
  assert.equal(p.tries_left, 2);
  assert.equal(p.mode, 'fake');
  assert.deepEqual(p.checks, { passed: true, hits: [] }, '기록의 의심(문장 없음)은 넘기지 않는다');
  assert.equal('sections' in p, false);
});

test('outputMaskedToPayload: 입시정보는 "## 소제목" + 빈 줄 + 단락으로 잇고 sections · 기록의 allowed 를 남긴다', () => {
  const allowed = [{ field: 'body', match: '가짜과학고', token: '가짜과학고', source: '주제', fromReference: false }];
  const p = outputMaskedToPayload('admission_info', row({ output_masked: { title: '가짜 정리', summary: '', sections: [...SECTIONS, { heading: ' ', text: ' ' }] }, checks: { passed: true, hits: [], allowed } }), null);
  assert.ok(p);
  assert.equal(p.body, SECTIONS.map((s) => `## ${s.heading}\n\n${s.text}`).join('\n\n'));
  assert.deepEqual(p.sections, SECTIONS, '빈 소제목 단락은 뺀다');
  assert.deepEqual((p.checks as { allowed: unknown }).allowed, allowed);
  assert.equal(p.tries_left, null);
});

test('outputMaskedToPayload: 모양이 틀리면 null(제목 없음 · 문단 아님 · 소제목 모양 틀림 · 빈 본문)', () => {
  assert.equal(outputMaskedToPayload('class_open', row({ output_masked: null }), null), null);
  assert.equal(outputMaskedToPayload('class_open', row({ output_masked: { summary: 'x', paragraphs: ['가짜'] } }), null), null);
  assert.equal(outputMaskedToPayload('class_open', row({ output_masked: { title: '가짜', paragraphs: '가짜 문단' } }), null), null);
  assert.equal(outputMaskedToPayload('class_open', row({ output_masked: { title: '가짜', paragraphs: [1, 2] } }), null), null);
  assert.equal(outputMaskedToPayload('class_open', row({ output_masked: { title: '가짜', paragraphs: ['', ' '] } }), null), null);
  // 입시정보 기록에 문단(paragraphs)만 있으면 되찾지 않는다(틀이 다름)
  assert.equal(outputMaskedToPayload('admission_info', row(), null), null);
  assert.equal(outputMaskedToPayload('admission_info', row({ output_masked: { title: '가짜', sections: [{ heading: '가짜' }] } }), null), null);
  assert.equal(outputMaskedToPayload('admission_info', row({ output_masked: { title: '가짜', sections: [] } }), null), null);
});

// ── matchesRequest ──────────────────────────────────────

test('matchesRequest: 메모 · 고칠 점이 같아야 한다(null 은 빈 글과 같음)', () => {
  assert.equal(matchesRequest(row(), CLASS_REQ), true);
  assert.equal(matchesRequest(row({ memo_masked: '[가짜] 다른 메모' }), CLASS_REQ), false);
  assert.equal(matchesRequest(row({ again_reason: '[가짜] 요일을 빼 주세요' }), CLASS_REQ), false);
  assert.equal(matchesRequest(row({ again_reason: '[가짜] 요일을 빼 주세요' }), { ...CLASS_REQ, again_reason: '[가짜] 요일을 빼 주세요' }), true);
  assert.equal(matchesRequest(row({ memo_masked: null }), { ...CLASS_REQ, memo: '' }), true);
});

test('matchesRequest: 저장 전 글(post_id null)은 보낸 자료까지 맞댄다, 저장된 글은 메모 · 고칠 점만', () => {
  const other = { template: 'class_open', center: '송도센터', classes: [{ subject: '과학', desc: '' }] };
  assert.equal(matchesRequest(row({ input_masked: other }), CLASS_REQ), false, '새 글: 다른 반 자료의 결과를 불러옴');
  assert.equal(matchesRequest(row({ input_masked: other }), { ...CLASS_REQ, post_id: 77 }), true, '저장된 글: 메모 · 고칠 점이 같으면 같은 요청');
  // 입시정보: 분류 · 주제 · 학교 · 일정 · 요점 · 참고 자료
  const admRow = row({ memo_masked: '', input_masked: { template: 'admission_info', center: '통합', ...ADM_REQ.data, name_answers: { names: 0, not_names: 1 } } });
  assert.equal(matchesRequest(admRow, ADM_REQ), true);
  assert.equal(matchesRequest(admRow, { ...ADM_REQ, data: { ...(ADM_REQ.data as object), topic: '[가짜] 다른 주제' } as AiRequest['data'] }), false);
  assert.equal(matchesRequest(admRow, { ...ADM_REQ, data: { ...(ADM_REQ.data as object), schools: ['가짜과학고'] } as AiRequest['data'] }), false);
  assert.equal(matchesRequest(admRow, { ...ADM_REQ, data: { ...(ADM_REQ.data as object), reference: '[가짜] 요강' } as AiRequest['data'] }), false);
});

// ── readTriesLeft ───────────────────────────────────────

test('readTriesLeft: 저장된 글은 per_post_tries − 그 글의 write 기록 수(0 아래로 가지 않음), 새 글은 null', async () => {
  const { db, calls } = fakeDb({ count: 2, limits: { per_post_tries: 3 } });
  assert.equal(await readTriesLeft(db, 77), 1);
  const count = calls.find((c) => c.table === 'ai_runs');
  assert.deepEqual(ops(count, 'select'), [['id', { count: 'exact', head: true }]]);
  assert.deepEqual(ops(count, 'eq'), [['post_id', 77], ['purpose', 'write']]);
  assert.equal((await readTriesLeft(fakeDb({ count: 5, limits: { per_post_tries: 3 } }).db, 77)), 0);
  assert.equal(await readTriesLeft(fakeDb({ count: 1, limits: null, limitsError: { message: 'x' } }).db, 77), 2, '상한을 못 읽으면 AI_TRIES(3)');
  assert.equal(await readTriesLeft(fakeDb({ count: 1, limits: { per_post_tries: 5 } }).db, 77), 4);
  assert.equal(await readTriesLeft(fakeDb({ countError: { message: 'x' } }).db, 77), null, '건수를 못 읽으면 null');
  const none = fakeDb();
  assert.equal(await readTriesLeft(none.db, null), null);
  assert.equal(none.calls.length, 0, '새 글은 조회하지 않음');
});

// ── checkRecentAiRun ────────────────────────────────────

test('checkRecentAiRun: 이 사람 · write · 틀 · 센터 · 글(null 은 is) · 최근 5분 · 최근 순 5줄로 읽는다', async () => {
  const { db, calls } = fakeDb({ runs: [] });
  assert.deepEqual(await checkRecentAiRun(db, { userId: USER, request: ADM_REQ, seenRunIds: [], now: NOW }), { status: 'none' });
  const q = calls[0];
  assert.equal(q.table, 'ai_runs');
  assert.deepEqual(ops(q, 'eq'), [['user_id', USER], ['purpose', 'write'], ['template', 'admission_info']]);
  assert.deepEqual(ops(q, 'is'), [['center_id', null], ['post_id', null]]);
  assert.deepEqual(ops(q, 'gte'), [['created_at', new Date(NOW - AI_RECOVER_LOOKBACK_MS).toISOString()]]);
  assert.deepEqual(ops(q, 'order'), [['created_at', { ascending: false }]]);
  assert.deepEqual(ops(q, 'limit'), [[AI_RECOVER_LIMIT]]);
  const saved = fakeDb({ runs: [] });
  await checkRecentAiRun(saved.db, { userId: USER, request: { ...CLASS_REQ, post_id: 77 }, seenRunIds: [], now: NOW });
  assert.deepEqual(ops(saved.calls[0], 'eq'), [['user_id', USER], ['purpose', 'write'], ['template', 'class_open'], ['center_id', 'songdo'], ['post_id', 77]]);
  assert.deepEqual(ops(saved.calls[0], 'is'), []);
});

test('checkRecentAiRun: 3분 안 started 는 기다림(요청이 달라도 — 두 번 과금 막음), 3분 지난 started 는 멈춘 줄로 건너뛴다', async () => {
  const started = row({ id: 610, outcome: 'started', finished_at: null, output_masked: null, checks: null, created_at: ago(AI_RECOVER_WINDOW_MS - 5_000), memo_masked: '[가짜] 다른 탭 메모' });
  assert.deepEqual(await checkRecentAiRun(fakeDb({ runs: [started] }).db, { userId: USER, request: CLASS_REQ, seenRunIds: [], now: NOW }), {
    status: 'started',
    run_id: 610,
    created_at: started.created_at,
  });
  const stale = { ...started, created_at: ago(AI_RECOVER_WINDOW_MS + 5_000) };
  assert.deepEqual(await checkRecentAiRun(fakeDb({ runs: [stale] }).db, { userId: USER, request: CLASS_REQ, seenRunIds: [], now: NOW }), { status: 'none' });
  // 멈춘 started 뒤의 끝난 줄은 본다
  const r = await checkRecentAiRun(fakeDb({ runs: [stale, row({ id: 600 })] }).db, { userId: USER, request: CLASS_REQ, seenRunIds: [], now: NOW });
  assert.equal(r.status, 'passed');
});

test('checkRecentAiRun: passed + 같은 요청 → 글을 되찾아 화면 재검사(통과), 새 글은 남은 횟수 null', async () => {
  const { db, calls } = fakeDb({ runs: [row()] });
  const r = await checkRecentAiRun(db, { userId: USER, request: CLASS_REQ, seenRunIds: [], now: NOW, opts: { template: 'class_open', allowTerms: [] } });
  assert.equal(r.status, 'passed');
  if (r.status !== 'passed') return;
  assert.equal(r.run_id, 501);
  assert.equal(r.tries_left, null);
  assert.equal(r.result.kind, 'passed');
  assert.equal(r.result.run_id, 501);
  assert.equal(r.result.draft.title, '가짜 학급 개설 안내');
  assert.equal(r.result.draft.body, PARAS.join('\n\n'));
  assert.equal(r.result.mode, 'fake');
  assert.equal(calls.length, 1, '새 글은 횟수를 조회하지 않음');
});

test('checkRecentAiRun: 되찾은 글도 화면 검사를 다시 거친다(요일 · 때 → 화면 검사 걸림)', async () => {
  const bad = row({ output_masked: { title: '가짜 여름 특강 안내', summary: '가짜 요약입니다.', paragraphs: ['가짜 안내입니다. 토요일 오전에 시작합니다.'] } });
  const r = await checkRecentAiRun(fakeDb({ runs: [bad] }).db, { userId: USER, request: CLASS_REQ, seenRunIds: [], now: NOW, opts: { template: 'class_open', allowTerms: [] } });
  assert.equal(r.status, 'passed');
  if (r.status !== 'passed') return;
  assert.equal(r.result.kind, 'rejected');
  if (r.result.kind !== 'rejected') return;
  assert.equal(r.result.by, 'screen');
  assert.ok(r.result.hits.some((h) => h.rule === 'day_time' && h.match === '토요일'), JSON.stringify(r.result.hits));
});

test('checkRecentAiRun: 입시정보 passed → 소제목 본문 · sections 로 되찾는다', async () => {
  const adm = row({ id: 702, memo_masked: '', output_masked: { title: '가짜 응답 전형 흐름 정리', summary: '가짜 응답입니다.', sections: SECTIONS }, input_masked: { template: 'admission_info', center: '통합', ...ADM_REQ.data } });
  const r = await checkRecentAiRun(fakeDb({ runs: [adm] }).db, { userId: USER, request: ADM_REQ, seenRunIds: [], now: NOW, opts: { template: 'admission_info', allowTerms: [] } });
  assert.equal(r.status, 'passed');
  if (r.status !== 'passed') return;
  assert.equal(r.result.kind, 'passed', JSON.stringify(r.result));
  assert.ok(r.result.draft.body.startsWith('## 전형 흐름\n\n'), r.result.draft.body);
  assert.deepEqual(r.result.draft.sections, SECTIONS);
});

test('checkRecentAiRun: 이 화면이 받은 기록 번호는 빼고, 요청이 다른 passed 는 되찾지 않는다', async () => {
  assert.deepEqual(await checkRecentAiRun(fakeDb({ runs: [row()] }).db, { userId: USER, request: CLASS_REQ, seenRunIds: [null, 501], now: NOW }), { status: 'none' });
  assert.deepEqual(await checkRecentAiRun(fakeDb({ runs: [row()] }).db, { userId: USER, request: { ...CLASS_REQ, memo: '[가짜] 고친 메모' }, seenRunIds: [], now: NOW }), { status: 'none' });
  // 모양이 틀린 기록은 되찾지 않는다
  assert.deepEqual(await checkRecentAiRun(fakeDb({ runs: [row({ output_masked: { title: '가짜' } })] }).db, { userId: USER, request: CLASS_REQ, seenRunIds: [], now: NOW }), { status: 'none' });
  // 받은 줄 다음의 줄을 본다
  const r = await checkRecentAiRun(fakeDb({ runs: [row({ id: 503 }), row({ id: 502, outcome: 'rejected' })] }).db, { userId: USER, request: CLASS_REQ, seenRunIds: [503], now: NOW });
  assert.equal(r.status, 'finished_other');
});

test('checkRecentAiRun: rejected · failed + 같은 요청 → 초안 없이 남은 횟수만(저장된 글은 per_post_tries − 기록 수)', async () => {
  const saved = { ...CLASS_REQ, post_id: 77 };
  const rej = fakeDb({ runs: [row({ id: 520, outcome: 'rejected', post_id: 77 } as Partial<AiRunRow>)], count: 2, limits: { per_post_tries: 3 } });
  assert.deepEqual(await checkRecentAiRun(rej.db, { userId: USER, request: saved, seenRunIds: [], now: NOW }), { status: 'finished_other', outcome: 'rejected', run_id: 520, tries_left: 1 });
  assert.ok(rej.calls.some((c) => c.table === 'ai_limits'), 'ai_limits 를 읽지 않음');
  const failed = fakeDb({ runs: [row({ id: 521, outcome: 'failed', output_masked: null, error_code: 'timeout' })] });
  assert.deepEqual(await checkRecentAiRun(failed.db, { userId: USER, request: CLASS_REQ, seenRunIds: [], now: NOW }), { status: 'finished_other', outcome: 'failed', run_id: 521, tries_left: null });
  // 요청이 다르면 횟수도 건드리지 않는다
  assert.deepEqual(await checkRecentAiRun(fakeDb({ runs: [row({ outcome: 'rejected', memo_masked: '[가짜] 다른' })] }).db, { userId: USER, request: CLASS_REQ, seenRunIds: [], now: NOW }), { status: 'none' });
});

test('checkRecentAiRun: passed + 저장된 글 → 남은 횟수를 서버 셈으로 맞춘다', async () => {
  const r = await checkRecentAiRun(fakeDb({ runs: [row()], count: 3, limits: { per_post_tries: 3 } }).db, { userId: USER, request: { ...CLASS_REQ, post_id: 77 }, seenRunIds: [], now: NOW });
  assert.equal(r.status, 'passed');
  if (r.status !== 'passed') return;
  assert.equal(r.tries_left, 0);
  assert.equal(r.result.tries_left, 0);
});

test('checkRecentAiRun: 읽기 실패 · 던짐은 error(던지지 않는다)', async () => {
  assert.deepEqual(await checkRecentAiRun(fakeDb({ runsError: { message: 'x' } }).db, { userId: USER, request: CLASS_REQ, seenRunIds: [], now: NOW }), { status: 'error' });
  assert.deepEqual(await checkRecentAiRun(fakeDb({ throws: true }).db, { userId: USER, request: CLASS_REQ, seenRunIds: [], now: NOW }), { status: 'error' });
});

// ── 화면 문구(../ai-write.ts AI_TEXT — 계획서 1단계 2-(2) 그대로, docs/19 합니다체) ──

test('AI_TEXT 되찾기 문구: 계획서 문구 그대로 · [결과 불러오기] 이름', () => {
  assert.equal(AI_TEXT.recoverBtn, '결과 불러오기');
  assert.equal(AI_TEXT.recoverStarted, '앞서 누른 요청을 아직 만드는 중입니다. 잠시 뒤 [결과 불러오기]를 눌러 확인해 주세요.');
  assert.equal(AI_TEXT.recoverPassed, '통신이 끊겼지만 서버에서 만든 글을 불러왔습니다.');
  assert.equal(AI_TEXT.recoverRejected, '앞서 누른 요청은 자동 검사에 걸렸습니다. 다시 눌러 새로 만들 수 있습니다.');
  assert.equal(AI_TEXT.recoverFailed, '앞서 누른 요청이 실패했습니다. 다시 눌러 새로 만들 수 있습니다.');
  assert.equal(AI_TEXT.recoverNone, '아직 서버에서 만든 결과가 없습니다. 잠시 뒤 다시 확인하거나 새로 만들어 주세요.');
  assert.equal(AI_TEXT.recoverChecking, '서버 기록을 확인하는 중입니다.');
  assert.match(AI_TEXT.recoverError, /\[결과 불러오기\]/);
  assert.ok(AI_TEXT.recoverError.endsWith('다시 눌러 주세요.'));
});

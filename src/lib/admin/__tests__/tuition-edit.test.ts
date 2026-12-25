/** 교습비 고치기 규칙(../tuition-edit.ts) · 읽는 길(../../tuition.ts) · DB 가 답하지 않을 때 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { asOfText, pickTuition, repoTuition, tuitionRows } from '../../tuition.ts';
import { LATER, TUITION_TEXT, changeText, feeProblem, rowProblems, saveTuition, tidyCourse, tidyFee, type FeeRow } from '../tuition-edit.ts';

const DATA = JSON.parse(readFileSync(new URL('../../../data/tuition.json', import.meta.url), 'utf8')) as Record<string, { asOf: string | null; rows: string[][] }>;

test('금액 맞춤: 숫자와 쉼표 · 범위는 ~ 하나로, 읽을 수 없으면 그대로 두고 알린다', () => {
  for (const [raw, want] of [['160000', '160,000'], [' 160,000원 ', '160,000'], ['1170000', '1,170,000'], ['200000~220000', '200,000~220,000'], ['200,000원 - 220,000원', '200,000~220,000'], ['200000–220000', '200,000~220,000'], ['0160000', '160,000']]) {
    assert.equal(tidyFee(raw), want, raw);
    assert.equal(feeProblem(tidyFee(raw)), null, raw);
  }
  for (const raw of ['16만원', '문의', '16,00', '1~2~3', '-160000', '160', '0', '220000~200000', '200000~200000', '~200000', '1.5만', '']) assert.ok(feeProblem(tidyFee(raw)), raw);
});

test('과정 이름 맞춤: 알파벳 대문자 · 빈칸 정리', () => {
  assert.equal(tidyCourse('  단과초등수학ga   반 '), '단과초등수학GA 반');
});

test('똑같은 줄만 알리고, 이름이나 금액 하나만 같은 줄은 둔다. 지금 네 센터 자료는 모두 규칙에 맞는다', () => {
  assert.deepEqual(rowProblems([['A', '1,000'], ['A', '2,000'], ['B', '1,000']]), []);
  assert.deepEqual(rowProblems([['A', '1,000'], ['B', '1,000'], ['A', '1,000']]).map((p) => [p.at, p.field, p.text.slice(0, 6)]), [[2, 'course', '1번째 줄과']]);
  for (const [id, t] of Object.entries(DATA)) {
    const rows = t.rows.map(([c, f]): FeeRow => [c, f]);
    assert.deepEqual(rowProblems(rows), [], id);
    assert.deepEqual(rows.map(([c, f]) => [tidyCourse(c), tidyFee(f)]), rows, `${id}: 맞춤이 지금 값을 바꾸면 안 된다`);
  }
});

test('사이트에 언제 보이는지 알리는 글이 다른 관리자 화면과 같다', () => {
  assert.ok(readFileSync(new URL('../review-ui.ts', import.meta.url), 'utf8').includes(`later: '${LATER}'`));
});

test('바뀐 것 한 줄', () => {
  const v = (rows: FeeRow[], asOf: string | null = null) => ({ asOf, rows });
  const a: FeeRow = ['A', '1,000'];
  const b: FeeRow = ['B', '2,000'];
  assert.equal(changeText(v([a, b]), v([b, a])), '차례 바뀜');
  assert.equal(changeText(v([a, b]), v([a, ['B', '3,000'], ['C', '1,000']], '2026-12-25')), '고친 줄 1 · 더한 줄 1 · 기준일 바뀜');
  assert.equal(changeText(v([a, b]), v([b])), '뺀 줄 1');
});

test('DB 줄이 있으면 그 값(징수단위는 월), 없는 센터 · 표 없는 DB 는 저장소의 값', () => {
  const db = [{ center_id: 'songdo', as_of: '2026-12-25', rows: [['A', '1,000']] as [string, string][] }];
  assert.deepEqual(pickTuition('songdo', db), { asOf: '2026-12-25', rows: [['A', '1,000', '월']], fromDb: true });
  for (const id of Object.keys(DATA)) {
    const want = { asOf: DATA[id].asOf, rows: DATA[id].rows };
    assert.deepEqual(repoTuition(id), want);
    assert.deepEqual(pickTuition(id, null), want);
  }
  assert.deepEqual(pickTuition('gimpo', db), repoTuition('gimpo'));
  assert.equal(pickTuition('sanbon', db), null);
  assert.equal(asOfText(null), null);
});

test('표가 없거나 못 읽으면 저장소의 값 — 여기서는 멈추지 않고 알린다(정식 주소는 db-required.mjs 가 막는다, PR 387 채점)', () => {
  assert.equal(tuitionRows({ data: null, error: { code: 'PGRST205' } }), null);
  assert.deepEqual(tuitionRows({ data: [], error: null }), []);
  const warn = console.warn;
  const said: string[] = [];
  console.warn = (m: string) => void said.push(m);
  try {
    let got: unknown = '멈춤';
    try {
      got = tuitionRows({ data: null, error: { code: '57014', message: 'timeout' } });
    } catch {
      // 아래 단언이 알린다
    }
    assert.equal(got, null);
    assert.match(said.join(), /교습비 조회 실패.*timeout/);
  } finally {
    console.warn = warn;
  }
});

test('저장이 0줄일 때: 권한이 거두어진 것이면 "다른 곳에서 먼저 고쳤습니다"가 아니라 그 까닭을 말한다(PR 393 채점 권고 3)', async () => {
  const sb = (active: boolean) => {
    const chain = (result: unknown) => {
      const c: Record<string, unknown> = {};
      for (const k of ['update', 'insert', 'eq', 'select', 'maybeSingle']) c[k] = () => c;
      c.then = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
      return c;
    };
    const saved = { center_id: 'songdo', as_of: '2026-12-01', rows: [['[가짜]반', '100,000']], prev_as_of: null, prev_rows: null, updated_at: 't2' };
    return {
      auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } } }) },
      rpc: () => chain({ data: saved, error: null }),
      from: (t: string) => chain(t === 'admins' ? { data: { id: 'u', role: 'manager', center_id: 'songdo', is_active: active }, error: null } : { data: [], error: null }),
    } as never;
  };
  const base = { center_id: 'songdo', as_of: '2026-12-01', rows: [['[가짜]반', '100,000']], prev_as_of: null, prev_rows: null, updated_at: 't1' } as never;
  const value = { asOf: '2026-12-02', rows: [['[가짜]반', '110,000']] } as never;
  assert.match((await saveTuition(sb(false), 'songdo', base, value)) ?? '', /비활성화되어 저장하지 못했습니다/);
  assert.equal(await saveTuition(sb(true), 'songdo', base, value), TUITION_TEXT.conflict);
});

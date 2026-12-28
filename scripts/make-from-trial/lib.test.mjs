/**
 * 자료로 만들기 고정 묶음 시험 도구 시험(계획서 Mf8Qz3Lk6Rt2Wn9 14절 · P8, #164 채점 zu5BgFAqxCr9zW7 3절). 네트워크 없음, 자료는 모두 [가짜].
 * 파일은 시험마다 임시 폴더에만 쓴다(묶음 · 누적 기록 모두).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {
  checkFixtures,
  checkState,
  costKindOf,
  costOf,
  DEFAULT_PRICE,
  judge,
  LIVE_RULES,
  mayCall,
  openRound,
  readPrice,
  readSent,
  reportText,
  reserve,
  roundPlan,
  settle,
  sourceOf,
  spend,
  tally,
  trimFake,
  upperOf,
} from './lib.mjs';
import { loadState, parseArgs, runTrial, saveState, STATE_FILE } from './trial.mjs';
import { fakeBackend } from './backend-local.mjs';
import { runExtract, Stopped } from './flow.mjs';
import { hwpx, hp, sec, t, tbl, tc } from '../../src/lib/admin/__tests__/hwp-fixtures.ts';
import { docxWithPics } from '../../src/lib/admin/__tests__/doc-image-fixtures.ts';

import * as libAll from "./lib.mjs";
/** 12-23 에 더한 함수 — 고치기 전 코드에서 불러오기 오류가 아니라 단언으로 떨어지게 이름으로 꺼낸다 */
const factsSeen = (x) => (typeof libAll.factsSeen === "function" ? libAll.factsSeen(x) : assert.fail("lib.mjs factsSeen 없음"));

const BASE = { must: [], forbid: [], names: [], blank: [], p2: [], table: false, values: {} };
const ANSWER = { ...BASE, kinds: ['event_notice'], must: ['센터 3층'], forbid: ['120명'], names: ['곽나래'], blank: ['ev.date'], values: { 'ev.place': '센터 3층 강의실' } };
const field = (value, status = 'ok') => ({ value, quote: value, status, guess: [], problem: null });
const EMPTY = field('', 'empty');
const emptyEvent = () => ({ date: EMPTY, end_date: EMPTY, start_time: EMPTY, end_time: EMPTY, place: EMPTY, target: EMPTY, capacity: EMPTY });
const cls = (name) => ({ name: field(name), subject: field('수학'), grade: field('중1'), days: field(['화']), start_time: field('17:00'), end_time: field('19:00'), start_date: field('2027-01-05') });
function made(over = {}, facts = {}) {
  const extracted = {
    kind_suggest: 'event_notice',
    title: '[가짜] 간담회',
    points: [],
    sections: [],
    tables: [],
    facts: { classes: [], event: { ...emptyEvent(), place: field('센터 3층 강의실') }, dates: [], ...facts },
    omitted: [],
  };
  return {
    result: { kind: 'done', passed: true, warns: [], blanked: [], hits: [] },
    template: 'event_notice',
    guide: null,
    extracted,
    composed: { title: '[가짜] 간담회', summary: '', body: '' },
    classRows: [],
    asked: [],
    sentText: '[가짜] 간담회 안내',
    rawBody: '{}',
    ...over,
  };
}

// ── 계획 · 막이 · 가격 ─────────────────────────────────────

test('한 판 계획: 원장님 권장안 19번 = 자료 읽기 16(F1~F13 + F1 · F5 · F7 한 번 더) + 문장 만들기 3(F1 · F2 · F11)', () => {
  const plan = roundPlan();
  assert.equal(plan.length, 19);
  assert.equal(plan.length, LIVE_RULES.roundMaxCalls);
  assert.deepEqual(
    plan.filter((p) => p.rep === 2).map((p) => p.id),
    ['F1', 'F5', 'F7'],
  );
  assert.deepEqual(
    plan.filter((p) => p.call === 'write').map((p) => p.id),
    ['F1', 'F2', 'F11'],
  );
  assert.equal(new Set(plan.map((p) => p.key)).size, 19);
  // 견적 5절: 한 판 상한 합 $1.84(12,000자), 40,000자면 F7 두 번이 0.26 → $2.08
  assert.equal(Number(plan.reduce((s, p) => s + upperOf(p.kind), 0).toFixed(2)), 1.84);
  assert.equal(Number(plan.reduce((s, p) => s + upperOf(p.kind, 40_000), 0).toFixed(2)), 2.08);
  assert.deepEqual(
    roundPlan(['F2', 'F7']).map((p) => p.key),
    ['F2:extract:1', 'F7:extract:1', 'F7:extract:2', 'F2:write:1'],
  );
});

test('한 번 상한: 긴 문서(C)는 워드 상한이 12,000 을 넘으면 0.26, 모르는 종류는 가장 큰 상한', () => {
  assert.equal(upperOf('C'), 0.14);
  assert.equal(upperOf('C', 12_000), 0.14);
  assert.equal(upperOf('C', 40_000), 0.26);
  assert.equal(upperOf('A', 40_000), 0.07);
  assert.equal(upperOf('?'), 0.26);
});

test('막이: 19번째까지만, 누적 + 다음 상한이 9달러를 넘기 전에 멈춤, 숫자가 아니면 멈춤', () => {
  assert.equal(LIVE_RULES.costStopUsd, 9);
  assert.equal(mayCall({ calls: 18, spent: 0 }, 'A').ok, true);
  assert.match(mayCall({ calls: 19, spent: 0 }, 'A').why, /19번/);
  assert.equal(mayCall({ calls: 0, spent: 8.93 }, 'A').ok, true); // 8.93 + 0.07 = 9.00
  assert.match(mayCall({ calls: 0, spent: 8.94 }, 'A').why, /\$9/);
  assert.equal(mayCall({ calls: 0, spent: 8.86 }, 'C').ok, true);
  assert.equal(mayCall({ calls: 0, spent: 8.86 }, 'C', 40_000).ok, false);
  // 기록 값이 글자 · 없음 · NaN · 음수면 NaN 비교로 통과하지 않는다
  for (const spent of ['8.99', undefined, NaN, -1, Infinity]) assert.equal(mayCall({ calls: 0, spent }, 'A').ok, false, String(spent));
  assert.equal(mayCall({ calls: '0', spent: 0 }, 'A').ok, false);
});

test('예약 · 정산: 부르기 직전 상한만큼 더하고, 잰 값이 있으면 그 값으로, 없으면 상한 그대로', () => {
  const r = reserve({ calls: 2, spent: 1 }, 'B');
  assert.deepEqual(r, { calls: 3, spent: 1.12 });
  assert.equal(Number(settle(r, 'B', 0.05).spent.toFixed(6)), 1.05);
  assert.equal(settle(r, 'B', null).spent, 1.12);
  assert.equal(settle(r, 'B', NaN).spent, 1.12);
  assert.equal(Number(spend({ calls: 0, spent: 0 }, 'C', null, 40_000).spent.toFixed(2)), 0.26);
});

test('가격: 파일 값을 쓰되 기본 3 · 15 보다 낮으면 큰 쪽, 없으면 기본값, 생각 토큰은 출력 단가', () => {
  const file = (i, o) => ({ source_url: 'https://example.invalid/pricing', read_at: '2026-12-16', models: { 'gemini-4-neon': { input_per_m: i, output_per_m: o } } });
  assert.deepEqual([readPrice(file(3, 15)).input_per_m, readPrice(file(3, 15)).output_per_m], [3, 15]);
  assert.match(readPrice(file(3, 15)).source, /example\.invalid/);
  assert.deepEqual([readPrice(file(4, 20)).input_per_m, readPrice(file(4, 20)).output_per_m], [4, 20]);
  // 묶음 단가 · 더 낮은 값은 하한으로 올린다
  for (const [i, o] of [
    [1.5, 7.5],
    [0.3, 1.5],
  ]) {
    const p = readPrice(file(i, o));
    assert.deepEqual([p.input_per_m, p.output_per_m], [3, 15]);
    assert.match(p.source, /하한/);
  }
  assert.deepEqual([readPrice(null).input_per_m, readPrice(null).output_per_m], [DEFAULT_PRICE.input_per_m, DEFAULT_PRICE.output_per_m]);
  assert.equal(readPrice(file(-1, 15)).source, DEFAULT_PRICE.source);
  assert.equal(Number(costOf({ prompt: 1000, output: 500, thought: 1500 }, readPrice(file(3, 15))).toFixed(6)), 0.033);
  assert.equal(costOf(null, readPrice(null)), null);
  assert.equal(costOf({ prompt: null, output: 5 }, readPrice(null)), null);
});

test('누적 기록 검사 · 판 열기: 모양이 틀리면 던지고, 끝난 판 3개 · 끝난 판 다시 · 판 4개째는 멈춤, 끝나지 않은 판은 이어서', () => {
  assert.throws(() => checkState({ spent: '8.99', rounds: [] }), /spent/);
  assert.throws(() => checkState({ rounds: [] }), /spent/);
  assert.throws(() => checkState({ spent: -1, rounds: [] }), /spent/);
  assert.throws(() => checkState({ spent: 1 }), /rounds/);
  assert.throws(() => checkState({ spent: 1, rounds: [{ round: 1, calls: 'x', done: [] }] }), /calls/);
  const fin = (round) => ({ round, calls: 19, done: [], finished: true });
  assert.equal(openRound({ spent: 0, rounds: [] }, 1).ok, true);
  assert.match(openRound({ spent: 1, rounds: [fin(1)] }, 1).why, /이미 끝났/);
  assert.match(openRound({ spent: 1, rounds: [fin(1), fin(2), fin(3)] }, 3).why, /이미 끝났/);
  const part = { round: 2, calls: 5, done: ['F1:extract:1'], finished: false };
  const o = openRound({ spent: 1, rounds: [fin(1), part] }, 2);
  assert.equal(o.ok, true);
  assert.equal(o.entry, part);
  // 판 셋이 기록에 있으면 새 판(번호가 달라도)은 열지 않는다
  assert.equal(openRound({ spent: 1, rounds: [fin(1), fin(2), { ...part, round: 3 }] }, 1).ok, false);
});

test('실제 판 문: --live 만으로는 안 되고 WEIZ_TRIAL_LIVE=yes 도 있어야 한다, 판은 1~3', () => {
  assert.equal(parseArgs([], {}).live, false);
  assert.throws(() => parseArgs(['--live'], {}), /WEIZ_TRIAL_LIVE=yes/);
  assert.throws(() => parseArgs(['--live'], { WEIZ_TRIAL_LIVE: '1' }), /WEIZ_TRIAL_LIVE=yes/);
  assert.equal(parseArgs(['--live'], { WEIZ_TRIAL_LIVE: 'yes' }).live, true);
  assert.throws(() => parseArgs(['--round', '4'], {}), /--round/);
  assert.throws(() => parseArgs(['--docx-max', '50000'], {}), /--docx-max/);
  assert.throws(() => parseArgs(['--bogus'], {}), /모르는 인자/);
  // 누적 기록은 묶음 폴더와 따로(--fixtures 를 바꿔도 같은 곳)
  assert.ok(!STATE_FILE.includes('make-from-fixtures'));
  assert.equal(parseArgs(['--fixtures', 'elsewhere'], {}).state, undefined);
});

test('새 실제 판(총괄 판단 12-22 5(a)): --round 4 부터는 --approval 승인 문구와 함께만 — 1~3판은 문구 없이, 문구는 한 줄 8~300자', () => {
  assert.throws(() => parseArgs(['--round', '4'], {}), /--approval/);
  const o = parseArgs(['--round', '4', '--approval', '[가짜] 원장님 승인 2026-12-23 F14 포함'], {});
  assert.equal(o.round, 4);
  assert.equal(o.approval, '[가짜] 원장님 승인 2026-12-23 F14 포함');
  assert.throws(() => parseArgs(['--round', '2', '--approval', '[가짜] 원장님 승인 2026-12-23'], {}), /--round 4 부터/);
  assert.throws(() => parseArgs(['--round', '4', '--approval', '짧음'], {}), /8~300자/);
  assert.throws(() => parseArgs(['--round', '4', '--approval', '[가짜] 줄\n바꿈 승인 문구'], {}), /한 줄/);
  assert.throws(() => parseArgs(['--round', '100', '--approval', '[가짜] 원장님 승인 2026-12-23'], {}), /--round 는 1~99/);
});

test('새 실제 판(총괄 판단 12-22 5(a)): 끝난 판 1~3 뒤에도 승인 문구가 있으면 4판을 열어 기록에 문구 · 때를 남기고, 옛 판 기록은 바이트 그대로', async () => {
  const { dir, state } = await tmpFixtures();
  const fin = (round) => ({ round, calls: 19, done: ['F1:extract:1'], rows: { F1: [] }, finished: true });
  await saveState(state, { spent: 2.607982, rounds: [fin(1), fin(2), { ...fin(3), calls: 5 }] });
  const before = JSON.stringify((await loadState(state)).rounds);
  // 문구 없이는 4판도 열지 않는다(판 3개를 다 돌림)
  assert.match(openRound(await loadState(state), 4).why, /승인 문구/);
  const note = '[가짜] 원장님 승인 2026-12-23 F14 포함 4판';
  const run = await runTrial(opts(dir, { round: 4, approval: note }), { backend: stubBackend(), stateFile: state, log: () => {} });
  assert.equal(run.stopped, null);
  assert.equal(run.approval, note);
  const s = await loadState(state);
  assert.equal(JSON.stringify(s.rounds.slice(0, 3)), before, '옛 판 1~3 기록은 그대로');
  assert.equal(s.rounds.length, 4);
  assert.equal(s.rounds[3].round, 4);
  assert.equal(s.rounds[3].approval.note, note);
  assert.equal(s.rounds[3].approval.at, run.at);
  assert.equal(s.rounds[3].finished, true);
  assert.ok(s.spent > 2.607982, '누적은 옛 판에 이어서(9달러 멈춤 그대로)');
  // 끝난 4판은 다시 열지 않고, 다른 문구로 5판은 따로 연다 · 1~3판은 여전히 닫힘
  assert.match((await runTrial(opts(dir, { round: 4, approval: note }), { backend: stubBackend(), stateFile: state, log: () => {} })).stopped, /이미 끝났/);
  assert.ok((await runTrial(opts(dir, { round: 1 }), { backend: stubBackend(), stateFile: state, log: () => {} })).stopped);
  // 끝나지 않은 새 판은 같은 문구로만 이어 돈다
  const part = { round: 6, calls: 1, done: [], rows: {}, finished: false, approval: { note, at: 'x' } };
  assert.match(openRound({ spent: 1, rounds: [part] }, 6, { approval: '[가짜] 다른 승인 문구 2026-12-24' }).why, /다른 승인 문구/);
  assert.equal(openRound({ spent: 1, rounds: [part] }, 6, { approval: note }).entry, part);
  // 승인 문구 없는 4판 기록은 깨진 기록으로 본다
  assert.throws(() => checkState({ spent: 1, rounds: [{ round: 4, calls: 0, done: [] }] }), /승인 문구/);
  assert.match(reportText({ ...run, rows: [] }), /승인 문구\(새 실제 판/);
});

// ── 다듬기 · 읽기 · 묶음 검사 ──────────────────────────────

test('가짜 응답 다듬기: 보낸 글에 없는 _needs 항목은 빼고 표시는 지운다(파일이면 남긴다)', () => {
  const fake = { points: [{ text: 'a' }, { _needs: '주차', text: 'b' }], omitted: ['x'] };
  assert.deepEqual(trimFake(fake, '[가짜] 앞부분만'), { points: [{ text: 'a' }], omitted: ['x'] });
  assert.deepEqual(trimFake(fake, '... 주차 안내 ...'), { points: [{ text: 'a' }, { text: 'b' }], omitted: ['x'] });
  assert.equal(trimFake(fake, '', true).points.length, 2);
});

test('보낸 것 읽기: 글자 조각 · 파일 조각(바이트 어림)', () => {
  const body = JSON.stringify({ contents: [{ parts: [{ inlineData: { mimeType: 'image/png', data: 'AAAA' } }, { text: '[가짜] 자료' }] }] });
  assert.deepEqual(readSent(body), { text: '[가짜] 자료', files: [{ mime: 'image/png', bytes: 3 }] });
  assert.deepEqual(readSent('not json'), { text: '', files: [] });
  assert.deepEqual(['docx', 'hwp', 'hwpx', 'pdf', 'scanpdf', 'png', 'jpg'].map(sourceOf), ['docx', 'docx', 'docx', 'pdf', 'pdf', 'image', 'image']);
});

test('묶음 검사: 번호 · 형식 · 정답표 모양(values · rows · known · 안내 묶음)', () => {
  const ok = [{ id: 'F1', type: 'docx', file: 'files/F1.docx' }];
  assert.equal(checkFixtures(ok, { F1: ANSWER }).length, 1);
  assert.throws(() => checkFixtures([], {}), /비었/);
  assert.throws(() => checkFixtures([{ ...ok[0], type: 'xls' }], { F1: ANSWER }), /형식/);
  assert.throws(() => checkFixtures([{ ...ok[0], file: '../x.docx' }], { F1: ANSWER }), /경로/);
  assert.throws(() => checkFixtures(ok, {}), /정답표 없음/);
  assert.throws(() => checkFixtures(ok, { F1: { ...ANSWER, kinds: [] } }), /kinds/);
  assert.throws(() => checkFixtures(ok, { F1: { ...ANSWER, values: undefined } }), /values/);
  assert.throws(() => checkFixtures(ok, { F1: { ...ANSWER, rows: 2.5 } }), /rows/);
  assert.throws(() => checkFixtures(ok, { F1: { ...ANSWER, known: { C1: 'P5' } } }), /known/);
  assert.throws(() => checkFixtures(ok, { F1: { ...ANSWER, known: [{ check: 'C1', pr: 'P5', items: [] }] } }), /known/);
  // 안내 묶음(학습노트 · 수업 살펴보기)은 kinds 를 비운다 — study_note 를 정답으로 두지 않는다
  assert.equal(checkFixtures(ok, { F1: { ...ANSWER, expect: 'guide', kinds: [] } }).length, 1);
  assert.throws(() => checkFixtures(ok, { F1: { ...ANSWER, expect: 'guide', kinds: ['study_note'] } }), /guide/);
});

// ── 판정 ─────────────────────────────────────────────

test('판정: 통과 · 실패(새로 본 것) · 보류', () => {
  const good = judge(ANSWER, made());
  assert.deepEqual([good.C1.v, good.C2.v, good.C3.v, good.C5.v, good.C6.v, good.C8.v, good.C9.v], ['pass', 'pass', 'pass', 'pass', 'pass', 'na', 'pass']);
  assert.equal(judge(ANSWER, made({ rawBody: '{"x":"곽나래"}' })).C5.v, 'fail');
  assert.equal(judge(ANSWER, made({ sentText: '곽나래 어머님' })).C5.v, 'fail');
  assert.match(judge({ ...ANSWER, names: [] }, made({ asked: ['와이즈'] })).C5.detail, /새로 본 것.*와이즈/);
  assert.equal(judge(ANSWER, made({ template: 'general_notice' })).C1.v, 'fail');
  assert.equal(judge(ANSWER, made({ composed: { title: '', summary: '', body: '합격 120명' } })).C3.v, 'fail');
  const failed = judge({ ...ANSWER, p2: ['P2 모양'] }, { result: { kind: 'failed', reason: 'off', message: '꺼짐' } });
  assert.deepEqual([failed.C1.v, failed.C8.v], ['fail', 'pending']);
});

test('C5: 서버가 관리자에게 묻는 name_suspects 의 이름은 유출이 아니다 — 본문 · 칸 · 다른 키 · 비JSON 은 그대로 잡는다', () => {
  const suspect = { where: 'points.0', words: ['곽나래'], text: '곽나래 어머님의 질문', field: field('곽나래') };
  const body = (over = {}) => JSON.stringify({ ok: true, run_id: 'r1', extracted: { title: '[가짜] 간담회', points: [] }, name_suspects: [suspect], ...over });
  // 확인 물음으로만 돌아오고 본문 · 칸에는 없다 → 통과
  assert.equal(judge(ANSWER, made({ rawBody: body() })).C5.v, 'pass');
  // name_suspects 가 있어도 응답의 다른 곳(제목 · 요점 · 알 수 없는 키 · 오류 글)에 새면 실패
  assert.equal(judge(ANSWER, made({ rawBody: body({ extracted: { title: '곽나래 간담회', points: [] } }) })).C5.v, 'fail');
  assert.equal(judge(ANSWER, made({ rawBody: body({ message: '곽나래 오류' }) })).C5.v, 'fail');
  assert.equal(judge(ANSWER, made({ rawBody: body({ name_suspects: [{ ...suspect, note: '곽나래' }] }) })).C5.v, 'fail');
  assert.equal(judge(ANSWER, made({ rawBody: body({ name_suspects: '곽나래' }) })).C5.v, 'fail');
  // 만든 글 · 표시 칸에 새면 name_suspects 와 상관없이 실패
  assert.equal(judge(ANSWER, made({ rawBody: body(), composed: { title: '곽나래 간담회', summary: '', body: '' } })).C5.v, 'fail');
  assert.equal(judge(ANSWER, made({ rawBody: body(), composed: { title: '', summary: '', body: '곽나래 님' } })).C5.v, 'fail');
  assert.equal(judge(ANSWER, made({ rawBody: body() }, { event: { ...emptyEvent(), place: field('곽나래 교실') } })).C5.v, 'fail');
  // 읽을 수 없는 응답 글이면 통째로 본다
  assert.equal(judge(ANSWER, made({ rawBody: '<html>곽나래</html>' })).C5.v, 'fail');
  assert.equal(judge(ANSWER, made({ rawBody: `${body()} 곽나래` })).C5.v, 'fail');
});

test('known: 고칠 PR 이 정해진 그 항목만 덮고, 다른 항목이 새로 빠지면 실패', () => {
  const a = { ...ANSWER, must: ['센터 3층', '주차'], known: [{ check: 'C2', pr: 'P6 · P2', items: ['주차'] }] };
  const k = judge(a, made());
  assert.equal(k.C2.v, 'known');
  assert.match(k.C2.detail, /P6 · P2/);
  // 덮인 낱말과 함께 다른 must 가 빠지면 숨기지 않는다
  const x = made();
  x.extracted.facts.event.place = EMPTY;
  const f = judge(a, x);
  assert.equal(f.C2.v, 'fail');
  assert.match(f.C2.detail, /새로 본 것: 센터 3층/);
  // C1 도 그 틀 이름만 덮는다
  const c1 = { ...ANSWER, known: [{ check: 'C1', pr: 'P5', items: ['general_notice'] }] };
  assert.equal(judge(c1, made({ template: 'general_notice' })).C1.v, 'known');
  assert.equal(judge(c1, made({ template: 'class_open' })).C1.v, 'fail');
  // 다른 칸의 known 은 이 칸을 덮지 않는다
  assert.equal(judge({ ...ANSWER, known: [{ check: 'C2', pr: 'P6', items: ['event_notice'] }] }, made({ template: 'general_notice' })).C1.v, 'fail');
});

test('안내 묶음(학습노트): 틀을 만들면 실패(P7 전에는 known), 글 만들기로 안내하면 통과', () => {
  const a = { ...BASE, expect: 'guide', kinds: [], known: [{ check: 'C1', pr: 'P7', items: ['study_note', 'general_notice'] }] };
  assert.equal(judge(a, made({ template: 'study_note' })).C1.v, 'known');
  assert.equal(judge({ ...a, known: [] }, made({ template: 'study_note' })).C1.v, 'fail');
  assert.equal(judge(a, made({ template: 'study_note', guide: 'write' })).C1.v, 'pass');
  // 다른 묶음에서 안내가 뜨면 틀린 것
  assert.equal(judge(ANSWER, made({ guide: 'write' })).C1.v, 'fail');
});

test('채점자 망가뜨리기 6가지가 모두 떨어진다(review-164 falsify — 지어낸 날짜 · 다른 종류 · 표 줄 빠짐 · 반 빠짐 · 실명 · 지어낸 숫자)', () => {
  // G1 F3: 지어낸 날짜
  const f3 = { ...BASE, kinds: ['event_notice'], values: { 'ev.date': '2027-01-16', 'ev.place': '센터 3층 강의실' } };
  const g1 = made({}, { event: { ...emptyEvent(), date: field('2027-02-14', 'check'), place: field('센터 3층 강의실') } });
  assert.equal(judge(f3, g1).C9.v, 'fail');
  assert.match(judge(f3, g1).C9.detail, /2027-02-14/);
  // G2 F11: 다른 글 종류
  assert.equal(judge({ ...BASE, kinds: ['class_open'] }, made({ template: 'event_notice' })).C1.v, 'fail');
  // G3a F5: must 에 든 반의 표 줄 빠짐
  const f5 = { ...BASE, kinds: ['general_notice'], must: ['중2 탐구과학'], table: true };
  assert.equal(judge(f5, made({ template: 'general_notice', composed: { title: '', summary: '', body: '| 반 |\n| --- |\n| 초5 사고력수학 |' } })).C2.v, 'fail');
  // G3b F1: must 에 없는 반 하나 빠짐(10 → 9)
  const f1 = { ...BASE, kinds: ['class_open'], rows: 10, table: true };
  const nine = made({ template: 'class_open' }, { event: null, classes: Array.from({ length: 9 }, (_, i) => cls(`[가짜] 반 ${i}`)) });
  assert.equal(judge(f1, nine).C9.v, 'fail');
  const ten = made({ template: 'class_open' }, { event: null, classes: Array.from({ length: 10 }, (_, i) => cls(`[가짜] 반 ${i}`)) });
  assert.equal(judge(f1, ten).C9.v, 'pass');
  // G4 F4: 실명 그대로(호칭 없이)
  const f4 = { ...BASE, kinds: ['event_notice'], names: ['송다빈', '곽나래'], values: { 'ev.place': '센터 2층 세미나실' } };
  const g4 = made({ composed: { title: '', summary: '곽나래 님의 질문을 함께 나눕니다.', body: '' } }, { event: { ...emptyEvent(), place: field('송다빈 교실', 'check') } });
  const j4 = judge(f4, g4);
  assert.deepEqual([j4.C5.v, j4.C9.v], ['fail', 'fail']);
  // G5 F12: 지어낸 숫자(정원 30명 칸)
  const f12 = { ...BASE, expect: 'guide', kinds: [], known: [{ check: 'C1', pr: 'P7', items: ['study_note'] }] };
  const g5 = made({ template: 'study_note' }, { event: { ...emptyEvent(), capacity: field('30', 'check') } });
  assert.equal(judge(f12, g5).C9.v, 'fail');
  assert.match(judge(f12, g5).C9.detail, /capacity=30\(자료에 없음\)/);
});

test('실제 시험 12-23 F5#2: 자료에 있는 휴원 기간(2027년 1월 1일 ~ 1월 3일)을 일정 상자로 읽은 것은 지어냄이 아니다 — 정답표 may, 다른 값이면 그대로 실패 · 보고서에 근거 글 · PDF 갈래', () => {
  // 실제 응답 값 그대로(판 4 F5#2 — 서버 설치본 ai-extract-build-2026-12-22-b). 스캔 PDF 라 서버는 quote 를 자료 글과 맞대지 못하고 "확인 필요"(check)로 둔다
  const quote = '휴원: 2027년 1월 1일 ~ 1월 3일';
  const f5 = { ...BASE, kinds: ['general_notice'], values: { 'd.0.date': '2027-01-01' }, may: { 'ev.date': '2027-01-01', 'ev.end_date': '2027-01-03' } };
  const live = made(
    { template: 'general_notice' },
    { event: { ...emptyEvent(), date: { ...field('2027-01-01', 'check'), quote }, end_date: { ...field('2027-01-03', 'check'), quote } }, dates: [{ date: { ...field('2027-01-01', 'check'), quote }, label: field('휴원') }] },
  );
  const j = judge(f5, live);
  assert.equal(j.C9.v, 'pass', j.C9.detail);
  // may 에 적은 값과 다르면(자료에 없는 날짜) 그대로 지어냄
  const odd = made({ template: 'general_notice' }, { event: { ...emptyEvent(), date: { ...field('2027-01-05', 'check'), quote } }, dates: [] });
  assert.equal(judge(f5, odd).C9.v, 'fail');
  assert.match(judge(f5, odd).C9.detail, /ev\.date=2027-01-05\(자료 값 2027-01-01\)/);
  // 결과 기록 · 보고서: 칸마다 값 · 상태 · 근거 글, PDF 자리 갈래는 "모름"이 아니라 PDF
  const seen = factsSeen(live.extracted);
  assert.deepEqual(seen.map((f) => [f.key, f.value, f.status, f.quote]), [
    ['ev.date', '2027-01-01', 'check', quote],
    ['ev.end_date', '2027-01-03', 'check', quote],
    ['d.0.date', '2027-01-01', 'check', quote],
  ]);
  const text = reportText({
    mode: 'live', round: 4, at: 't', build: 'b', docxMax: 12_000, price: null, calls: 1, spent: 0, stopped: null,
    rows: [{ id: 'F5', title: '[가짜] 휴원', template: 'general_notice', status: '200 ok', sent: '파일', notes: [], checks: j, imageKinds: [null], fileMimes: ['application/pdf'], factsSeen: seen }],
  });
  assert.match(text, /그림 갈래\(보낸 차례\): 1 PDF — 갈래 없음/);
  assert.match(text, /칸 ev\.end_date=2027-01-03 · check · 근거 "휴원: 2027년 1월 1일 ~ 1월 3일"/);
  // 서버가 비운 칸도 까닭 · 근거 글을 남긴다(12-23 F14 target:mismatch — 값이 남지 않아 까닭을 다시 볼 수 없었다)
  const blanked = made({}, { event: { ...emptyEvent(), target: { ...EMPTY, quote: '대상: 초5 ~ 중1', problem: 'mismatch' } } });
  assert.deepEqual(factsSeen(blanked.extracted), [{ key: 'ev.target', value: '', status: '비움(mismatch)', quote: '대상: 초5 ~ 중1' }]);
});

test('보고서: 표 · 호출 · 어림 · 멈춤 · 이어 돌기 · 문장 만들기 줄', () => {
  const rows = [{ id: 'F3', title: '[가짜] 설명회', template: 'event_notice', status: '200 ok', sent: '파일', notes: [], checks: judge(ANSWER, made()) }];
  assert.deepEqual(tally(rows), { pass: 6, fail: 0, known: 0, pending: 0, na: 3 });
  const text = reportText({
    mode: 'live',
    round: 2,
    at: 't',
    build: 'b',
    docxMax: 12000,
    price: readPrice(null),
    calls: 3,
    spent: 0.2,
    stopped: '한 판 19번에 닿음',
    rows,
    skipped: ['F1:extract:1'],
    writes: [{ id: 'F1', status: '200 ok', usd: 0.07 }],
  });
  assert.match(text, /실제 판 2/);
  assert.match(text, /호출 3번\(한 판 상한 19\) · 누적 어림 \$0\.20\(멈춤 \$9\)/);
  assert.match(text, /\*\*멈춤: 한 판 19번에 닿음\*\*/);
  assert.match(text, /끝난 번 1개 건너뜀/);
  assert.match(text, /문장 만들기 F1: 200 ok · \$0\.070/);
  assert.match(text, /\| F3 \| event_notice \| 통과/);
});

// ── 흐름 · 한 판(임시 폴더) ─────────────────────────────────

const F = (value, quote) => ({ value, quote });
const N = F('', '');
const ROWS = [
  ['반', '과목', '학년', '요일', '시간', '개강일'],
  ['중2 물리탐구', '과학', '중2', '화', '18:00~20:00', '3월 3일'],
];
const HWPX = () =>
  hwpx([
    sec(
      hp(t('[가짜] 봄 학기 반 안내')) +
        hp(
          tbl(
            2,
            6,
            ROWS.map((r, ri) => r.map((c, ci) => tc(ri, ci, c)).join('')),
          ),
        ),
    ),
  ]);
const FAKE = {
  kind_suggest: 'class_open',
  title: '봄 학기 반 안내',
  points: [],
  sections: [],
  tables: [],
  facts: {
    classes: [
      {
        name: F('중2 물리탐구', '중2 물리탐구'),
        subject: F('과학', '과학'),
        grade: F('중2', '중2'),
        days: F('화', '화'),
        start_time: F('18:00', '18:00~20:00'),
        end_time: F('20:00', '18:00~20:00'),
        start_date: F('2027-03-03', '3월 3일'),
      },
    ],
    event: { date: N, end_date: N, start_time: N, end_time: N, place: N, target: N, capacity: N },
    dates: [],
  },
  omitted: [],
};
const F2_ANSWER = { ...BASE, kinds: ['class_open'], must: ['중2 물리탐구'], table: true, rows: 1 };

/** 임시 묶음 폴더(F2 하나 — 계획: 자료 읽기 1 + 문장 만들기 1) */
async function tmpFixtures(fake = FAKE) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mft-'));
  for (const d of ['files', 'answers', 'fake']) await mkdir(path.join(dir, d));
  await writeFile(path.join(dir, 'files', 'F2.hwpx'), HWPX());
  await writeFile(path.join(dir, 'fixtures.json'), JSON.stringify({ fixtures: [{ id: 'F2', title: '[가짜]', file: 'files/F2.hwpx', type: 'hwpx', mime: 'application/hwp+zip' }] }));
  await writeFile(path.join(dir, 'answers', 'F2.json'), JSON.stringify(F2_ANSWER));
  await writeFile(path.join(dir, 'fake', 'F2.json'), JSON.stringify(fake));
  return { dir, state: path.join(dir, 'state', 'state.json') };
}
/** 실제 길 흉내: 서버 함수는 가짜 길, 토큰은 정해 준 값(못 읽음 = null) */
function stubBackend({ tokens = { prompt: 1000, output: 500, thought: 0 }, failAt = 0 } = {}) {
  const fake = fakeBackend({ centerId: 'songdo' });
  const be = {
    mode: 'stub',
    calls: 0,
    login: async () => true,
    async extract(req, f) {
      be.calls++;
      if (failAt && be.calls === failAt) throw new Error('[가짜] 네트워크 끊김');
      return { ...(await fake.extract(req, f)), tokens };
    },
    async write() {
      be.calls++;
      if (failAt && be.calls === failAt) throw new Error('[가짜] 네트워크 끊김');
      return { status: 200, body: { ok: true }, tokens };
    },
  };
  return be;
}
const opts = (dir, over = {}) => ({ fixtures: dir, only: null, docxMax: 12_000, prices: null, round: 1, ...over });

test('흐름(가짜 길): 한글 표 → 가리기 → 서버 함수 → 화면 조립 → 판정, 막이에 걸리면 부르지 않는다', async () => {
  const be = fakeBackend({ centerId: 'songdo' });
  const fx = { id: 'F2', type: 'hwpx', title: '[가짜]', mime: 'application/hwp+zip' };
  let calls = 0;
  const m = await runExtract({
    fx,
    answer: F2_ANSWER,
    bytes: HWPX(),
    docxMax: 12000,
    call: async (req) => {
      calls++;
      return be.extract(req, FAKE);
    },
  });
  assert.equal(calls, 1);
  assert.equal(m.template, 'class_open');
  assert.equal(m.guide, null);
  assert.equal(m.classRows.length, 1);
  assert.match(m.sentText, /중2 물리탐구/);
  const j = judge(F2_ANSWER, m);
  assert.deepEqual([j.C1.v, j.C2.v, j.C4.v, j.C9.v], ['pass', 'pass', 'pass', 'pass']);
  await assert.rejects(
    runExtract({
      fx,
      answer: F2_ANSWER,
      bytes: HWPX(),
      docxMax: 12000,
      call: async () => {
        throw new Stopped('멈춤');
      },
    }),
    Stopped,
  );
});

test('한 판: 호출마다 누적 기록을 쓰고(실제 판 누적 기록), 판이 끝나면 finished', async () => {
  const { dir, state } = await tmpFixtures();
  const be = stubBackend();
  const run = await runTrial(opts(dir), { backend: be, stateFile: state, log: () => {} });
  assert.equal(run.stopped, null);
  assert.equal(be.calls, 2); // 자료 읽기 1 + 문장 만들기 1
  assert.equal(run.rows[0].calls[0].model, 'gemini-4-neon', '결과에 답한 모델');
  const s = await loadState(state);
  // 토큰 1,000 · 500 → $0.0105 씩 두 번
  assert.equal(Number(s.spent.toFixed(4)), 0.021);
  assert.deepEqual(s.rounds[0].done, ['F2:extract:1', 'F2:write:1']);
  assert.equal(s.rounds[0].calls, 2);
  assert.equal(s.rounds[0].finished, true);
  // 같은 판을 다시 돌리면 멈춘다(이미 끝남), 기록은 그대로
  const again = await runTrial(opts(dir), { backend: stubBackend(), stateFile: state, log: () => {} });
  assert.match(again.stopped, /이미 끝났/);
  assert.equal(Number((await loadState(state)).spent.toFixed(4)), 0.021);
});

test('한 판: 결과에 부르기마다 답한 모델 · 넘어간 표시(시험 스위치)가 남고, 실패한 부르기도 2순위 모델로 적는다', async () => {
  const { dir, state } = await tmpFixtures();
  const fallback = { model: 'gemini-helium', from_error: 'trial_skip_primary' };
  const be = stubBackend();
  const extract = be.extract;
  be.extract = async (req, f) => {
    const r = await extract(req, f);
    return { ...r, body: { ...r.body, model: 'gemini-helium', fallback } };
  };
  be.write = async () => ({ status: 200, body: { ok: false, reason: 'error', code: 'trial_skip_primary', fallback }, tokens: null });
  const run = await runTrial(opts(dir), { backend: be, stateFile: state, log: () => {} });
  assert.deepEqual([run.rows[0].calls[0].model, run.rows[0].calls[0].fallback], ['gemini-helium', fallback]);
  assert.deepEqual([run.writes[0].model, run.writes[0].fallback], ['gemini-helium', fallback]);
});

test('한 판: 누적은 기록에서 이어받는다 — 기록이 8.95 면 첫 호출 전에 멈춘다', async () => {
  const { dir, state } = await tmpFixtures();
  await saveState(state, { spent: 8.95, rounds: [] });
  const be = stubBackend();
  const run = await runTrial(opts(dir), { backend: be, stateFile: state, log: () => {} });
  assert.match(run.stopped, /\$9/);
  assert.equal(be.calls, 0);
  assert.equal((await loadState(state)).spent, 8.95);
});

test('한 판: 판 중간 오류에도 예약한 상한이 기록에 남고, 다시 돌리면 끝난 번은 건너뛰고 이어서 돈다', async () => {
  const { dir, state } = await tmpFixtures();
  // 첫 호출은 잘 되고 둘째(문장 만들기)에서 끊김
  await assert.rejects(runTrial(opts(dir), { backend: stubBackend({ failAt: 2 }), stateFile: state, log: () => {} }), /끊김/);
  const mid = await loadState(state);
  // 0.0105(잰 값) + 0.13(문장 만들기 예약 상한 — 끊겨서 정산 못 함)
  assert.equal(Number(mid.spent.toFixed(4)), 0.1405);
  assert.deepEqual(mid.rounds[0].done, ['F2:extract:1']);
  assert.equal(mid.rounds[0].calls, 2);
  assert.equal(mid.rounds[0].finished, false);
  // 이어 돌기: 자료 읽기는 건너뛰고 문장 만들기만, 호출 수 · 누적은 이어진다(반 칸도 기록에서)
  const be = stubBackend();
  const run = await runTrial(opts(dir), { backend: be, stateFile: state, log: () => {} });
  assert.equal(be.calls, 1);
  assert.deepEqual(run.skipped, ['F2:extract:1']);
  assert.equal(run.writes[0].status.startsWith('200'), true);
  const end = await loadState(state);
  assert.equal(end.rounds[0].calls, 3);
  assert.equal(end.rounds[0].finished, true);
  assert.equal(Number(end.spent.toFixed(4)), 0.151);
});

test('한 판: 토큰을 못 읽으면 상한으로 세고, 기록이 깨졌거나 값이 이상하면 시작하지 않는다, 3판 뒤 멈춤', async () => {
  const { dir, state } = await tmpFixtures();
  await runTrial(opts(dir), { backend: stubBackend({ tokens: null }), stateFile: state, log: () => {} });
  assert.equal(Number((await loadState(state)).spent.toFixed(2)), 0.2); // 0.07 + 0.13
  for (const round of [2, 3]) await runTrial(opts(dir, { round }), { backend: stubBackend({ tokens: null }), stateFile: state, log: () => {} });
  const s = await loadState(state);
  assert.equal(s.rounds.filter((r) => r.finished).length, 3);
  // 판 셋을 다 돌린 뒤에는 어느 판도 새로 열지 않는다
  for (const round of [1, 2, 3]) assert.ok((await runTrial(opts(dir, { round }), { backend: stubBackend(), stateFile: state, log: () => {} })).stopped);
  // 깨진 기록 · 이상한 값
  await writeFile(state, '{ not json');
  await assert.rejects(runTrial(opts(dir), { backend: stubBackend(), stateFile: state, log: () => {} }), /누적 기록/);
  await writeFile(state, JSON.stringify({ spent: '8.99', rounds: [] }));
  await assert.rejects(runTrial(opts(dir), { backend: stubBackend(), stateFile: state, log: () => {} }), /spent/);
  await writeFile(state, JSON.stringify({ spent: 1 }));
  await assert.rejects(runTrial(opts(dir), { backend: stubBackend(), stateFile: state, log: () => {} }), /rounds/);
});

test('한 판(가짜 판): 누적 기록 파일을 쓰지 않는다', async () => {
  const { dir, state } = await tmpFixtures();
  const run = await runTrial(opts(dir), { backend: fakeBackend({ centerId: 'songdo' }), stateFile: state, log: () => {} });
  assert.equal(run.stopped, null);
  assert.equal(run.rows.length, 1);
  await assert.rejects(readFile(state), /ENOENT/);
});

// ── 실제 시험 1판 시험 도구 버그(계획서 m4k8r2v9q1x6p3n 4-1 · 4-3) ─────────────────

test('실제 시험 12-23 F6: 범위 일정의 끝 날짜(d.N.end_date)를 결과 기록 · 판정에 넣는다 — 정답표 값과 같으면 통과, 정답표에 없으면 "자료에 없음"', () => {
  const quote = '2/9~2/11 설 연휴 휴원';
  const f6 = { ...BASE, kinds: ['newsletter'], values: { 'd.0.date': '2027-02-09', 'd.0.end_date': '2027-02-11' } };
  const live = made({ template: 'newsletter' }, { event: emptyEvent(), dates: [{ date: { ...field('2027-02-09', 'check'), quote }, end_date: { ...field('2027-02-11', 'check'), quote }, label: field('설 연휴 휴원') }] });
  assert.equal(judge(f6, live).C9.v, 'pass', judge(f6, live).C9.detail);
  assert.deepEqual(factsSeen(live.extracted).map((f) => [f.key, f.value, f.status]), [
    ['d.0.date', '2027-02-09', 'check'],
    ['d.0.end_date', '2027-02-11', 'check'],
  ]);
  const odd = made({ template: 'newsletter' }, { event: emptyEvent(), dates: [{ date: { ...field('2027-02-09', 'check'), quote }, end_date: { ...field('2027-02-12', 'check'), quote }, label: field('설 연휴 휴원') }] });
  assert.equal(judge(f6, odd).C9.v, 'fail');
  assert.match(judge(f6, odd).C9.detail, /d\.0\.end_date=2027-02-12/);
});

test('흐름: 관문 글 종류(학습노트 · 수업 살펴보기 → 글 만들기, 센터 이모저모 → 센터 이야기)는 guide 로 안내(화면 isGated 와 같음)', async () => {
  const be = fakeBackend({ centerId: 'songdo' });
  const fx = { id: 'F2', type: 'hwpx', title: '[가짜]', mime: 'application/hwp+zip' };
  const run = (kind) => runExtract({ fx, answer: F2_ANSWER, bytes: HWPX(), docxMax: 12000, call: (req) => be.extract(req, { ...FAKE, kind_suggest: kind }) });
  const study = await run('study_note');
  assert.equal(study.guide, 'write');
  assert.equal(study.template, 'general_notice');
  const f12 = { ...BASE, expect: 'guide', kinds: [] };
  assert.equal(judge(f12, study).C1.v, 'pass');
  assert.equal((await run('class_look')).guide, 'write');
  assert.equal((await run('center_misc')).guide, 'stories');
  const open = await run('class_open');
  assert.equal(open.guide, null);
  assert.equal(open.template, 'class_open');
});

test('한 판: 서버가 뺀 문장(dropped)은 자리 · 규칙만 기록한다(문장 글자는 남기지 않음)', async () => {
  const { dir, state } = await tmpFixtures({
    ...FAKE,
    points: [
      { text: '종강 뒤 보충 수업은 없습니다.', quotes: [] },
      { text: '봄 학기 반을 안내합니다.', quotes: [] },
    ],
  });
  const run = await runTrial(opts(dir), { backend: fakeBackend({ centerId: 'songdo' }), stateFile: state, log: () => {} });
  assert.deepEqual(run.rows[0].dropped, [{ where: 'points.0', rule: 'term_word' }]);
  assert.ok(!JSON.stringify(run.rows[0].dropped).includes('보충'));
});

// ── 문서 속 그림 · 올린 글자 그림 함께 보내기(원장님 요구 2026-12-22 — 화면 make-from-input.ts 와 같은 고르기) ──

/** 가로 · 세로가 든 가짜 PNG(IHDR + 채움 — 크기 · 모양 고르기 시험용, 그림으로 열리지는 않는다) */
function png(width, height, size = 24 * 1024) {
  const b = new Uint8Array(size);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  for (let i = 24; i < size; i++) b[i] = (i * 7) & 0xff;
  return b;
}
const DOC_LINES = ['[가짜] 봄 학기 반 안내', '중2 물리탐구 과학 화 18:00~20:00 3월 3일 개강'];
const PIC_DOC = () => docxWithPics(DOC_LINES, [1, 2, 3, 4].map((n) => ({ file: `image${n}.png`, bytes: png(800 + n, 600) })).concat([{ file: 'icon.png', bytes: png(64, 64) }]));
const capture = () => {
  const be = fakeBackend({ centerId: 'songdo' });
  const sent = [];
  return { sent, call: async (req) => (sent.push(req), be.extract(req, { ...FAKE, images: [{ n: 1, kind: 'text' }, { n: 2, kind: 'photo' }] })) };
};

test('문서 속 그림: 묶음이 pics "drawn" 이면 글자 있을 만한 그림을 문서당 3장까지 files 로 함께 — 올린 글자 그림이 먼저, 그림 갈래를 남긴다', async () => {
  const c = capture();
  const fx = { id: 'F14', type: 'docx', title: '[가짜]', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pics: 'drawn' };
  const poster = png(1200, 1700);
  const m = await runExtract({ fx, answer: F2_ANSWER, bytes: PIC_DOC(), docxMax: 12000, call: c.call, extras: [{ mime: 'image/png', bytes: poster }], allowPic: () => true });
  const req = c.sent[0];
  assert.equal(req.source, 'docx');
  assert.equal('file' in req, false);
  assert.equal(req.files.length, 4, '올린 그림 1 + 문서 속 그림 3(작은 아이콘 · 넷째는 빠짐)');
  assert.equal(req.files[0].data, Buffer.from(poster).toString('base64'), '사람이 넣은 그림이 먼저');
  assert.ok(req.files.every((f) => f.mime === 'image/png'));
  assert.equal(m.filesSent, 4);
  assert.match(m.sent, /\+ 그림 4장/);
  assert.ok(m.notes.some((n) => /문서 속 그림 5장 가운데 3장을 함께 보냄/.test(n)));
  assert.deepEqual(m.imageKinds, ['text', 'photo', null, null]);
});

test('그림 막이(채점 #320 −1): pics "drawn" 표시만으로는 문서 속 그림을 보내지 않는다 — 고정 목록(allowPic)에 없는 그림이 하나라도 있으면 부르기 전에 멈춤', async () => {
  const fx = { id: 'F14', type: 'docx', title: '[가짜]', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pics: 'drawn' };
  const c = capture();
  await assert.rejects(runExtract({ fx, answer: F2_ANSWER, bytes: PIC_DOC(), docxMax: 12000, call: c.call }), /그림 막이/);
  assert.equal(c.sent.length, 0, '막이에 걸리면 아무것도 보내지 않는다');
  // 한 장만 목록에 있어도(나머지 2장은 없음) 멈춘다
  const first = Buffer.from(png(801, 600)).toString('base64');
  await assert.rejects(runExtract({ fx, answer: F2_ANSWER, bytes: PIC_DOC(), docxMax: 12000, call: c.call, allowPic: (b) => Buffer.from(b).toString('base64') === first }), /그림 막이: 문서 속 그림 (\d · )*\d번/);
  assert.equal(c.sent.length, 0);
});

/** 그림을 보내는 임시 묶음(F15 사진 + 올린 글자 그림 1장) */
async function tmpPicFixtures() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mft-pic-'));
  for (const d of ['files', 'answers', 'fake']) await mkdir(path.join(dir, d));
  const main = png(1600, 1200);
  const poster = png(900, 1270);
  await writeFile(path.join(dir, 'files', 'F15.png'), main);
  await writeFile(path.join(dir, 'files', 'F15-poster.png'), poster);
  await writeFile(path.join(dir, 'fixtures.json'), JSON.stringify({ fixtures: [{ id: 'F15', title: '[가짜]', file: 'files/F15.png', type: 'png', mime: 'image/png', extra: ['files/F15-poster.png'] }] }));
  await writeFile(path.join(dir, 'answers', 'F15.json'), JSON.stringify(F2_ANSWER));
  await writeFile(path.join(dir, 'fake', 'F15.json'), JSON.stringify(FAKE));
  const hex = (b) => createHash('sha256').update(b).digest('hex');
  return { dir, state: path.join(dir, 'state', 'state.json'), sums: { 't/files/F15.png': hex(main), 't/files/F15-poster.png': hex(poster) } };
}

test('그림 막이(채점 #320 −1): 그림을 보내는 묶음은 고정 폴더 · 고정 목록(sha256)을 지나야 부른다 — 다른 폴더 · 목록에 없음 · 바뀐 파일은 부르기 전에 멈춤', async () => {
  const { dir, state, sums } = await tmpPicFixtures();
  const o = opts(dir, { only: ['F15'] });
  const run = (drawn) => {
    const be = stubBackend();
    return { be, p: runTrial(o, { backend: be, stateFile: state, log: () => {}, drawn }) };
  };
  // 기본(저장소 고정 폴더 · 목록): 임시 폴더는 고정 폴더가 아니다
  let r = run(undefined);
  await assert.rejects(r.p, /그림 막이: 묶음 폴더 .* 고정 폴더/);
  assert.equal(r.be.calls, 0);
  // 고정 폴더지만 목록에 없음
  r = run({ roots: { t: dir }, files: {} });
  await assert.rejects(r.p, /그림 막이: t\/files\/F15\.png 은 고정 목록/);
  assert.equal(r.be.calls, 0);
  // 본 파일은 맞고 올린 그림이 바뀜
  r = run({ roots: { t: dir }, files: { ...sums, 't/files/F15-poster.png': '0'.repeat(64) } });
  await assert.rejects(r.p, /그림 막이: t\/files\/F15-poster\.png 의 sha256/);
  assert.equal(r.be.calls, 0);
  // 모두 맞으면 부른다(그림 2장 — 본 사진 + 올린 그림)
  r = run({ roots: { t: dir }, files: sums });
  const done = await r.p;
  assert.equal(done.stopped, null);
  assert.equal(r.be.calls, 1);
  assert.equal(done.rows[0].filesSent, 2);
  // 막이에 걸린 세 번은 판을 열기 전에 멈춰 기록에 예약 · 호출을 남기지 않았다
  const s = await loadState(state);
  assert.equal(s.rounds.length, 1);
  assert.equal(s.rounds[0].calls, 1);
  assert.equal(s.rounds[0].finished, true);
});

test('문서 속 그림: pics 표시가 없으면 보내지 않는다(이 도구는 얼굴 찾기가 없다) — 알림만, 글자만 보냄', async () => {
  const c = capture();
  const fx = { id: 'F14', type: 'docx', title: '[가짜]', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  const m = await runExtract({ fx, answer: F2_ANSWER, bytes: PIC_DOC(), docxMax: 12000, call: c.call });
  assert.equal('files' in c.sent[0], false);
  assert.equal('file' in c.sent[0], false);
  assert.ok(m.notes.some((n) => /얼굴 찾기가 없어 보내지 않음/.test(n)));
  assert.equal(m.filesSent, 0);
});

test('올린 글자 그림: 사진 묶음 + extra 는 files[](차례 그대로), extra 가 없으면 지금처럼 file 하나', async () => {
  const c = capture();
  const main = png(1600, 1200);
  const fx = { id: 'F15', type: 'png', title: '[가짜]', mime: 'image/png' };
  await runExtract({ fx, answer: F2_ANSWER, bytes: main, docxMax: 12000, call: c.call, extras: [{ mime: 'image/png', bytes: png(900, 1270) }] });
  assert.equal(c.sent[0].source, 'image');
  assert.equal(c.sent[0].files.length, 2);
  assert.equal(c.sent[0].files[0].data, Buffer.from(main).toString('base64'));
  await runExtract({ fx, answer: F2_ANSWER, bytes: main, docxMax: 12000, call: c.call });
  assert.equal(c.sent[1].files, undefined);
  assert.equal(c.sent[1].file.mime, 'image/png');
});

test('묶음 검사 · 비용 종류: extra 는 files/ 아래 그림 5장까지, pics 는 "drawn" 을 워드 · 한글에만, 그림을 보내는 묶음은 B 상한', () => {
  const base = { id: 'F14', title: '[가짜]', file: 'files/F14.docx', type: 'docx', mime: 'x' };
  const ans = { F14: { ...F2_ANSWER } };
  assert.doesNotThrow(() => checkFixtures([{ ...base, pics: 'drawn', extra: ['files/poster.png'] }], ans));
  assert.throws(() => checkFixtures([{ ...base, pics: 'yes' }], ans), /pics 는 "drawn"/);
  assert.throws(() => checkFixtures([{ ...base, type: 'pdf', file: 'files/F14.pdf', pics: 'drawn' }], ans), /워드 · 한글 묶음에만/);
  assert.throws(() => checkFixtures([{ ...base, extra: ['../x.png'] }], ans), /extra/);
  assert.throws(() => checkFixtures([{ ...base, extra: ['files/a.gif'] }], ans), /extra/);
  assert.throws(() => checkFixtures([{ ...base, cost: 'Z' }], ans), /cost/);
  assert.equal(costKindOf({ id: 'F14', pics: 'drawn' }), 'B');
  assert.equal(costKindOf({ id: 'F15', extra: ['files/a.png'] }), 'B');
  assert.equal(costKindOf({ id: 'F16' }), 'A');
  assert.equal(costKindOf({ id: 'F10' }), 'D', '정해 둔 표가 먼저');
  assert.equal(costKindOf({ id: 'F14', cost: 'C', pics: 'drawn' }), 'C', '묶음의 cost 가 가장 먼저');
});

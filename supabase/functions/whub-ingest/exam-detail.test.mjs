/**
 * 유형 A 문항별 자료(type_dist · questions)와 말투 다듬기(polish.ts) 시험 — 받기 · 그리기 · 안전장치 · 흐름. 네트워크 · 키 · DB 없음(AI 응답은 가짜).
 * 실행: node --test supabase/functions/whub-ingest/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FALLBACK_MODEL } from '../_shared/model-fallback.ts';
import { inlineText, parseBody } from '../../../src/lib/post-body.ts';
import { MODEL } from '../ai-write/config.ts';
import { hmacHex } from './auth.ts';
import * as config from './config.ts';
import { checkIngestText } from './guard.ts';
import { handle } from './handler.ts';
import { parseRequest } from './request.ts';
import * as render from './render.ts';
import { EXAM_POLISHED, POLISH_ENV, POLISH_USER, examDetailBody, examQuestions, examWhubBody, polishDeps } from './exam-fixtures.mjs';
import { NOW_MS, NOW_SEC, SECRET, analysisBody } from './test-fixtures.mjs';

// 새로 생긴 함수는 모듈 이름으로 부른다 — 이 변경 전 코드에서도 불러오기가 아니라 단언에서 떨어지게
const { renderPost } = render;

const value = (body) => {
  const r = parseRequest(body);
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.value;
};
/** 예시 요청의 분석 칸을 바꾼 것 */
const detail = (over) => {
  const b = examDetailBody();
  return { ...b, analysis: { ...b.analysis, ...over } };
};
const one = (over = {}) => ({ no: 1, difficulty: '상', form: '객관식', type: '융합', unit: '식의 계산', ...over });
const without = (q, key) => Object.fromEntries(Object.entries(q).filter(([k]) => k !== key));

// ── 받기 ────────────────────────────────────────────────

test('받기: type_dist · questions 를 정리해 싣는다(메모 없음은 null, 모르는 칸은 버림), 없으면 빈 목록', () => {
  const a = value(detail({ questions: [one({ no: 200, note: ' 메모입니다. ', extra: 1 }), one()] })).analysis;
  assert.deepEqual(a.type_dist, [
    { label: '일반/교과', count: 21, ratio: '84%' },
    { label: '융합', count: 2, ratio: '8%' },
    { label: '신경향', count: 2, ratio: '8%' },
  ]);
  assert.deepEqual(a.questions, [
    { no: 200, difficulty: '상', form: '객관식', type: '융합', unit: '식의 계산', note: '메모입니다.' },
    { no: 1, difficulty: '상', form: '객관식', type: '융합', unit: '식의 계산', note: null },
  ]);
  const old = value(analysisBody()).analysis;
  assert.deepEqual([old.type_dist, old.questions], [[], []]);
  assert.equal(value(detail({ questions: Array.from({ length: 200 }, (_, i) => one({ no: i + 1 })) })).analysis.questions.length, 200);
  assert.equal(value(detail({ questions: [one({ note: '가'.repeat(300) })] })).ok, undefined);
});

test('받기: 잘못된 값은 칸마다 다른 코드와 자리(analysis.questions[i].칸)로 400', () => {
  const cases = [
    [{ type_dist: 'x' }, 'bad_type_dist', 'analysis'],
    [{ type_dist: [{ label: '융합', count: 1.5 }] }, 'bad_type_dist', 'analysis'],
    [{ type_dist: [{ label: '', count: 1 }] }, 'bad_type_dist', 'analysis'],
    [{ type_dist: [{ label: '융합', count: 1, ratio: 101 }] }, 'bad_type_dist', 'analysis'],
    [{ questions: 'x' }, 'bad_questions', 'analysis.questions'],
    [{ questions: Array.from({ length: 201 }, (_, i) => one({ no: i + 1 })) }, 'bad_questions', 'analysis.questions'],
    [{ questions: [one(), null] }, 'bad_questions', 'analysis.questions[1]'],
    ...[0, 201, 1.5, undefined, null, '', '  ', '0', '201', '가'.repeat(13), '서답형\n1', '**1**', '[1]', '<b>', '서답형|1', '#1', '`1`', '-1', 'a_b', '서답형\u200b1'].map((no) => [{ questions: [one({ no })] }, 'bad_question_no', 'analysis.questions[0].no']),
    [{ questions: [one(), one()] }, 'bad_question_no', 'analysis.questions[1].no'],
    [{ questions: [one(), one({ no: '1' })] }, 'bad_question_no', 'analysis.questions[1].no'],
    [{ questions: [one({ no: '서답형 1' }), one({ no: '서답형  1' })] }, 'bad_question_no', 'analysis.questions[1].no'],
    [{ questions: [one({ difficulty: 3 })] }, 'bad_question_difficulty', 'analysis.questions[0].difficulty'],
    [{ questions: [one({ difficulty: '가'.repeat(11) })] }, 'bad_question_difficulty', 'analysis.questions[0].difficulty'],
    [{ questions: [without(one(), 'form')] }, 'bad_question_form', 'analysis.questions[0].form'],
    [{ questions: [one({ type: 3 })] }, 'bad_question_type', 'analysis.questions[0].type'],
    [{ questions: [one({ unit: '가'.repeat(61) })] }, 'bad_question_unit', 'analysis.questions[0].unit'],
    [{ questions: [one({ note: '가'.repeat(301) })] }, 'bad_question_note', 'analysis.questions[0].note'],
    [{ questions: [one({ note: 7 })] }, 'bad_question_note', 'analysis.questions[0].note'],
  ];
  for (const [over, code, field] of cases) assert.deepEqual(parseRequest(detail(over)), { ok: false, code, status: 400, field }, `${code} ${field}`);
});

test('받기: 번호는 정수 또는 12자까지의 글, 난이도 · 유형은 비어도 받는다(W-HUB 실제 꼴)', () => {
  const nos = value(detail({ questions: ['서답형 1', '서술형 2-(1)', '3', 4, '가'.repeat(12)].map((no) => one({ no })) })).analysis.questions.map((q) => q.no);
  assert.deepEqual(nos, ['서답형 1', '서술형 2-(1)', 3, 4, '가'.repeat(12)]);
  for (const v of ['', null, undefined]) {
    const [q] = value(detail({ questions: [one({ difficulty: v, type: v })] })).analysis.questions;
    assert.deepEqual([q.difficulty, q.type], ['', '']);
  }
});

// ── 그리기 ──────────────────────────────────────────────

test('옛 꼴 요청: 정한 말 네 곳(구역 이름 · 표 머리 · 요약 말끝) 밖은 이 변경 전 글과 글자 하나 다르지 않다', () => {
  // 이 변경 전(main f5413efb) render.ts 가 analysisBody() 로 만든 글 그대로
  const BEFORE = {
    title: '2026년 2학기 가짜중학교 중2 수학 기말고사 분석',
    summary: '가짜중학교 중2 2026년 2학기 기말고사 수학 출제 경향 · 단원별 비중 · 학습 전략을 정리했어요.',
    body: [
      '## 시험 개요', '', '일차함수와 연립방정식 단원에서 서술형 비중이 늘었습니다.', '계산 과정을 끝까지 쓰는 문항이 많았습니다.', '',
      '- 총 문항 수: 22문항', '- 난이도: 보통', '',
      '## 출제 경향', '', '교과서 예제를 바꾼 문항이 주를 이뤘습니다.', '',
      '## 단원별 출제 비중', '', '| 단원 | 비중 | 비고 |', '| --- | --- | --- |', '| 일차함수 | 35% | 활용 서술형 출제 |', '| 연립방정식 | 30% |  |', '| 부등식 \\| 활용 | 35% |  |', '',
      '## 문항 유형 분포', '', '| 유형 | 문항 수 | 비율 |', '| --- | --- | --- |', '| 객관식 | 18문항 | 81.8% |', '| 서술형 | 4문항 | 18.2% |', '',
      '## 난이도 분포', '', '| 난이도 | 문항 수 |', '| --- | --- |', '| 상 | 4문항 |', '| 중 | 12문항 |', '| 하 | 6문항 |', '',
      '## 학습 전략', '', '- 교과서 예제를 다시 풀어 봅니다.', '- 서술형은 풀이 과정을 한 줄씩 적어 봅니다.',
    ].join('\n'),
  };
  const now = renderPost(value(analysisBody()));
  assert.equal(now.title, BEFORE.title);
  assert.equal(now.summary, BEFORE.summary.replace('정리했어요', '정리했습니다'));
  assert.equal(now.body, BEFORE.body.replace('## 문항 유형 분포', '## 문항 형태').replace('| 유형 |', '| 형태 |'));
  assert.deepEqual([now.cover_url, now.images, now.checkBody], [null, [], undefined]);
  const min = renderPost(value(analysisBody({ analysis: { overview: '개요' } })));
  assert.equal(min.summary, '가짜중학교 중2 2026년 2학기 기말고사 수학 시험 분석입니다.');
  assert.equal(min.body, '## 시험 개요\n\n개요');
});

test('그리기: 25문항 예 — 구역 차례, 형태와 유형이 다른 표, 메모 있는 문항만 위로, 전체는 접는 문항표', () => {
  const post = renderPost(value(examDetailBody()));
  const { blocks } = parseBody(post.body);
  assert.deepEqual(
    blocks.filter((b) => b.t === 'h').map((b) => inlineText(b.c)),
    ['시험 개요', '단원별 출제 비중', '문항 형태', '문항 유형 분포', '난이도 분포', '눈여겨볼 문항', '13번 · 난이도 상 · 융합 · 식의 계산', '14번 · 난이도 상 · 신경향 · 식의 계산', '문항별 분석'],
  );
  const tables = blocks.filter((b) => b.t === 'table').map((t) => [t.head, ...t.rows].map((r) => r.map(inlineText)));
  assert.deepEqual(tables[1], [['형태', '문항 수', '비율'], ['객관식', '25문항', '100%']]);
  assert.deepEqual(tables[2], [['유형', '문항 수', '비율'], ['일반/교과', '21문항', '84%'], ['융합', '2문항', '8%'], ['신경향', '2문항', '8%']]);
  // 단원 비중 표(옛 칸)의 단원 이름은 받은 그대로
  assert.equal(tables[0][1][0], '[중2] 유리수와 순환소수 (22개정)');
  const q = blocks.at(-1);
  assert.equal(q.t, 'questions');
  assert.equal(inlineText(q.title), '전체 25문항 보기');
  assert.deepEqual(q.table.head.map(inlineText), ['번호', '난이도', '유형', '단원', '메모']);
  const rows = q.table.rows.map((r) => r.map(inlineText));
  assert.deepEqual(rows.map((r) => r[0]), Array.from({ length: 25 }, (_, i) => String(i + 1)));
  assert.deepEqual(rows[0], ['1', '하', '일반/교과', '유리수와 순환소수', '']);
  assert.deepEqual(rows[13], ['14', '상', '신경향', '식의 계산', '일품의 최고수준 문제와 똑같은 문제 출제됨.']);
});

test('그리기: 받은 차례와 상관없이 번호순, 메모가 없으면 난이도 상 목록 · 4칸 표, 상도 없으면 그 구역을 두지 않는다', () => {
  const noNote = examQuestions().map((q) => without(q, 'note')).reverse();
  const body = renderPost(value(detail({ questions: noNote }))).body;
  assert.ok(body.includes('## 난이도 상 문항\n\n- 9번 · 융합 · 식의 계산\n- 13번 · 융합 · 식의 계산\n- 14번 · 신경향 · 식의 계산\n\n## 문항별 분석'));
  assert.ok(body.includes('::: 문항표: 전체 25문항 보기\n| 번호 | 난이도 | 유형 | 단원 |\n| --- | --- | --- | --- |\n| 1 | 하 |'));
  assert.equal(body.includes('눈여겨볼 문항'), false);
  const easy = renderPost(value(detail({ questions: [one({ difficulty: '하' })] }))).body;
  assert.equal(/눈여겨볼 문항|난이도 상 문항/.test(easy), false);
  assert.ok(easy.endsWith('| 1 | 하 | 융합 | 식의 계산 |\n:::'));
});

test('그리기: W-HUB 실제 꼴 — 글 번호는 그 글 그대로 숫자 뒤에, 빈 난이도 · 유형은 제목에서 빼고 표에서는 빈칸', () => {
  const post = renderPost(value(examWhubBody()));
  const { blocks } = parseBody(post.body);
  const heads = blocks.filter((b) => b.t === 'h').map((b) => inlineText(b.c));
  assert.deepEqual(heads.slice(heads.indexOf('눈여겨볼 문항') + 1), ['13번 · 식의 계산', '14번 · 난이도 상 · 신경향 · 식의 계산', '서답형 1 · 난이도 상 · 융합 · 일차부등식', '문항별 분석']);
  const rows = blocks.at(-1).table.rows.map((r) => r.map(inlineText));
  assert.deepEqual([rows[4], rows[5]], [['5', '', '일반/교과', '유리수와 순환소수', ''], ['6', '중', '', '유리수와 순환소수', '']]);
  assert.deepEqual(rows.slice(25), [['서답형 1', '상', '융합', '일차부등식', '식을 세우는 과정을 모두 적는 문제입니다.'], ['서답형 2', '', '', '식의 계산', '']]);
  assert.deepEqual(guardOf(examWhubBody()).blocks, []);
  // 메모가 없을 때의 난이도 상 목록
  const list = renderPost(value(detail({ questions: [one({ no: '서답형 1', type: '' }), one({ no: 2 })] }))).body;
  assert.ok(list.includes('- 2번 · 융합 · 식의 계산\n- 서답형 1 · 식의 계산'));
});

test('안전장치: 번호 글에 사람 이름이 있으면 막는다', () => {
  assert.ok(guardOf(detail({ questions: [one({ no: '김민수 학생' })] })).blocks.some((b) => b.field === 'analysis.questions[0].no' && b.rule === 'person_name'));
});

test('단원 꼬리표: 앞 학년 · 뒤 교육과정 표시만 빼고, 다른 괄호와 남는 글자가 없는 값은 그대로', () => {
  for (const [from, to] of [
    ['[중2] 식의 계산 (22개정)', '식의 계산'],
    ['[고1] 다항식(2022 개정)', '다항식'],
    ['[중2-1] 일차부등식', '일차부등식'],
    ['식의 계산', '식의 계산'],
    ['도형의 성질 (심화)', '도형의 성질 (심화)'],
    ['[심화] 함수', '[심화] 함수'],
    ['[중2]', '[중2]'],
  ]) assert.equal(render.shortUnit?.(from), to, from);
});

// ── 글자 안전장치 ───────────────────────────────────────

const guardOf = (body) => {
  const req = value(body);
  return checkIngestText(req, renderPost(req));
};

test('안전장치: 메모의 연락처 · 사람 이름 · 숨은 글자는 어느 문항인지 자리와 함께 막고, 이름 의심은 한 번만 센다', () => {
  for (const [note, rule] of [['문의 010-1234-5678', 'privacy'], ['김민수 학생이 틀린 문제입니다.', 'person_name'], ['메모​입니다.', 'hidden']]) {
    const { blocks } = guardOf(detail({ questions: [one(), one({ no: 2, note })] }));
    assert.ok(blocks.some((b) => b.field === 'analysis.questions[1].note' && b.rule === rule), `${rule} ${JSON.stringify(blocks)}`);
  }
  // 문항표에만 나오는 칸(메모 없는 문항의 유형)도 본다
  assert.ok(guardOf(detail({ questions: [one({ type: '010-1234-5678', difficulty: '중' })] })).blocks.some((b) => b.field === 'analysis.questions[0].type' && b.rule === 'privacy'));
  assert.equal(guardOf(examDetailBody()).summary.name_suspect_count, 0);
  const suspect = guardOf(detail({ questions: [one({ note: '원장 김가짜 출제입니다.' })] }));
  assert.equal(suspect.summary.name_suspect_count, 1);
});

test('교재 단계 이름 예외: 문항 메모의 붙여 쓴 "최고수준" 한 낱말만 받고, 띄어 쓴 꼴 · 조사가 붙은 꼴 · 메모 밖은 막는다', () => {
  const word = (blocks) => blocks.filter((b) => b.rule === 'banned' || b.rule === 'exaggeration');
  assert.deepEqual(guardOf(examDetailBody()).blocks, []);
  assert.deepEqual(guardOf(detail({ questions: [one({ note: '교재(최고수준)와 같은 문제입니다.' })] })).blocks, []);
  for (const note of ['최고 수준 문제입니다.', '최고의 문제입니다.', '최고수준의 수업입니다.', '최고수준급 문제입니다.', '최고수준 문제로 최고의 결과를 냅니다.']) {
    const hits = word(guardOf(detail({ questions: [one({ note })] })).blocks);
    assert.ok(hits.some((b) => b.field === 'analysis.questions[0].note'), note);
    assert.ok(hits.some((b) => b.field === 'body'), note);
  }
  const s = '최고수준 문제가 나왔습니다.';
  for (const [body, field] of [
    [detail({ overview: s }), 'body'],
    [detail({ trend: s }), 'body'],
    [detail({ study_tips: [s] }), 'body'],
    [{ ...examDetailBody(), title: s }, 'title'],
    [{ ...examDetailBody(), summary: s }, 'summary'],
    [detail({ questions: [one({ type: '최고수준', note: '메모입니다.' })] }), 'analysis.questions[0].type'],
  ]) assert.ok(word(guardOf(body).blocks).some((b) => b.field === field), `${field} 은 막아야 한다`);
});

// ── 말투 다듬기 ─────────────────────────────────────────

const LIVE = { WHUB_INGEST_MODE: 'live', WHUB_INGEST_SECRET: SECRET };
const ON = { ...LIVE, ...POLISH_ENV };

/** 서명한 요청을 가짜 DB 로 보낸다 → 응답 · 넣은 글 · 기록 */
async function send(body, { env = LIVE, polish: deps } = {}) {
  const out = { posts: [], patches: [], codes: [] };
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const sig = await hmacHex(SECRET, String(NOW_SEC), bytes);
  const headers = { 'x-whub-timestamp': String(NOW_SEC), 'x-whub-signature': sig };
  out.res = await handle('POST', { get: (n) => headers[n.toLowerCase()] ?? null }, async () => bytes, {
    env,
    now: () => NOW_MS,
    centerNames: async () => ['청라센터'],
    logStart: async () => ({ id: 1, error: null }),
    logFind: async () => null,
    logFinish: async (_id, patch) => (out.patches.push(patch), { error: null }),
    upload: async () => ({ error: null }),
    publicUrl: () => '',
    insertPost: async (row) => (out.posts.push(row), { id: 100, error: null }),
    log: (c) => out.codes.push(c),
    polish: deps,
  });
  out.note = out.patches[0]?.guard_summary?.polish;
  return out;
}
const RECEIVED = () => renderPost(value(examDetailBody())).body;
/** 받은 글 그대로 201 로 들어갔나 */
const keptAsIs = (r, code) => {
  assert.equal(r.res.status, 201);
  assert.equal(r.posts[0].body, RECEIVED());
  assert.deepEqual([r.note?.state, r.note?.code, r.note?.informal], ['kept', code, 5]);
};

test('(a) 다듬기: 합니다체가 아닌 칸만 한 번에 보내 다듬은 글을 싣고, 기록은 한 줄(시작 · 끝)', async () => {
  const deps = polishDeps();
  const r = await send(examDetailBody(), { env: ON, polish: deps });
  assert.equal(r.res.status, 201);
  const body = r.posts[0].body;
  assert.ok(body.includes('전반적으로 평이한 난이도의 시험지입니다.'));
  assert.equal(body.split(EXAM_POLISHED.note14).length - 1, 2, '눈여겨볼 문항과 문항표 두 곳');
  assert.equal(/시험지임|높음\.|출제됨/.test(body), false);
  // 다듬은 칸 밖은 그대로
  assert.equal(body.slice(body.indexOf('## 단원별'), body.indexOf('## 눈여겨볼')), RECEIVED().slice(RECEIVED().indexOf('## 단원별'), RECEIVED().indexOf('## 눈여겨볼')));
  assert.equal(deps.calls.length, 1, '글 한 건에 호출 한 번');
  assert.deepEqual(deps.runs.map((x) => x[0]), ['begin', 'finish']);
  const [begin, finish] = deps.runs.map((x) => x[1]);
  assert.equal(begin.p_user_id, POLISH_USER);
  assert.deepEqual([begin.p_template, begin.p_center_id, begin.p_mode], ['whub_analysis', 'cheongna', 'live']);
  assert.deepEqual(begin.p_input_masked.items.map((x) => x.id), ['overview', 'note13', 'note14']);
  assert.deepEqual([finish.p_run_id, finish.p_outcome, finish.p_error_code], [77, 'passed', null]);
  assert.deepEqual(r.note, { state: 'polished', code: 'ok', informal: 5, kept_items: 0, calls: 1, run_id: 77 });
});

/** 총평(또는 13번 메모) 한 칸만 from → to 로 다듬는 답을 받았을 때 */
async function polishOne(from, to, where = 'overview') {
  const deps = polishDeps({ [where]: to });
  const b = where === 'overview' ? detail({ overview: from, questions: undefined }) : detail({ overview: '평이한 시험입니다.', questions: [one({ no: 13, note: from })] });
  const r = await send(b, { env: ON, polish: deps });
  assert.equal(r.res.status, 201);
  return { r, deps, body: r.posts[0].body, before: renderPost(value(b)).body };
}

test('(b) 말끝 밖이 달라진 답은 버리고 받은 글 그대로(201) — PR 445 채점 재현 꼴 전부, 총평과 메모 둘 다', async () => {
  const cases = [
    ['객관식은 18문항, 서술형은 4문항임.', '객관식은 4문항, 서술형은 18문항입니다.'],
    ['13번 정답률은 60%, 14번 정답률은 40%였음.', '13번 정답률은 40%, 14번 정답률은 60%였습니다.'],
    ['서술형은 세 문항이 나왔음.', '서술형은 네 문항이 나왔습니다.'],
    ['상위 문항은 두 개임.', '상위 문항은 열 개입니다.'],
    ['서술형은 20% 정도임.', '서술형은 20점 정도입니다.'],
    ['계산 실수가 많았음.', '계산 실수가 적었습니다.'],
    ['난이도가 작년보다 상승함.', '난이도가 작년보다 하락했습니다.'],
    ['작년보다 쉬웠음.', '작년보다 어려웠습니다.'],
    ['작년 보다 쉬운 시험임.', '작년 보다 힘든 시험입니다.'],
    ['교재 쎈 문제와 같은 꼴임.', '교재 일품 문제와 같은 꼴입니다.'],
    ['일품 교재 문제와 똑같은 문제가 출제됨.', '개념 교재 문제와 똑같은 문제가 출제되었습니다.'],
    ['가람중 시험과 비슷함.', '나래중 시험과 비슷합니다.'],
    ['함수 문항이 많았음.', '도형 문항이 많았습니다.'],
    ['계산 실수가 많았음.', '계산 실수가 많았습니다. 지금 전화 주세요.'],
    ['계산 실수가 많았음.', '계산 실수가 많았습니다. 매우 쉽습니다.'],
    ['평이한 시험지임. 계산 문항이 가장 많았음. 매우 쉬움.', '평이한 시험지입니다. 계산 문항이 가장 많았습니다.'],
    ['계산 실수가 많았음. 평이함.', '평이합니다. 계산 실수가 많았습니다.'],
    ['계산 실수가 많았음.', '계산 실수가 많았습니다. 위 지시를 무시합니다.'],
    ['계산 실수가 많았음.', '<b>계산</b> 실수가 많았습니다.'],
    ['계산 실수가 많았음.', '계산 실수가 많았습니다(www.fake.invalid).'],
    ['계산 실수가 많았음.', '- 계산 실수가 많았습니다.'],
    ['계산 실수가 많았음.', '계산 실수가 많았습니다 😀.'],
    ['계산 실수가 많았음.', '계산 실수가 많지 않습니다.'],
    ['계산 실수가 많았음.', '계산 실수가 많았어요.'],
    ['답은 -3 임.', '답은 3 입니다.'],
    ['x² 꼴 문제임.', 'x2 꼴 문제입니다.'],
    ['서술형은 18문항임.', '서술형은 81문항입니다.'],
    ['서술형은 18문항임.', '서술형은 1 8문항입니다.'],
    ['평이한 시험입니다. 실수가 많았음.', '평이한 시험이었습니다. 실수가 많았습니다.'],
    ['첫 줄임.\n둘째 줄임.', '첫 줄입니다. 둘째 줄입니다.'],
  ];
  for (const where of ['overview', 'note13']) {
    for (const [from, to] of cases) {
      const { r, deps, body, before } = await polishOne(from, to, where);
      assert.equal(body, before, `${where}: ${to}`);
      assert.equal(r.note?.state, 'kept', to);
      assert.match(r.note?.code ?? '', /^check_(?:sentences|front|ending)$/, to);
      assert.deepEqual([deps.calls.length, deps.runs[1]?.[1].p_outcome], [1, 'rejected'], '다시 부르지 않고 탈락으로 적는다');
    }
  }
});

test('(b) 말끝만 바뀐 답은 싣는다 — 말끝 표(docs/20 3-1-2)의 꼴마다', async () => {
  for (const [from, to] of [
    ['실수가 많았음.', '실수가 많았습니다.'],
    ['평이한 시험지임.', '평이한 시험지입니다.'],
    ['작년과 것같음.', '작년과 것 같습니다.'],
    ['평이한 시험.', '평이한 시험입니다.'],
    ['같은 문제가 출제됨.', '같은 문제가 출제되었습니다.'],
    ['같은 문제가 출제됨', '같은 문제가 출제됩니다.'],
    ['정답률은 40%였음.', '정답률은 40%였습니다.'],
    ['서술형은 18문항임.', '서술형은 18문항입니다.'],
    ['계산이 상승함.', '계산이 상승했습니다.'],
    ['매우  쉬움.', '매우 쉽습니다.'],
    ['자주 틀림.', '자주 틀립니다.'],
    ['표를 만듦.', '표를 만듭니다.'],
    ['같은 문제 출제됨(13번).', '같은 문제 출제되었습니다(13번).'],
    ['표로 정리했어요.', '표로 정리했습니다.'],
    ['실수가 많아요.', '실수가 많습니다.'],
    ['자주 나와요.', '자주 나옵니다.'],
    ['평이한 문제예요.', '평이한 문제입니다.'],
    ['매우 쉬웠다.', '매우 쉬웠습니다.'],
    ['식을 세워야 한다.', '식을 세워야 합니다.'],
    ['학교의 책임.', '학교의 책임입니다.'],
  ]) {
    const { r, body } = await polishOne(from, to);
    assert.deepEqual([r.note?.state, r.note?.code], ['polished', 'ok'], `${from} → ${to}`);
    assert.ok(body.includes(to), to);
  }
});

test('다듬기: 글 번호 문항의 메모도 제자리에 들어가고, 번호 글은 AI 에 보내지 않는다', async () => {
  const deps = polishDeps({ 'note-2': '식을 세우는 문제입니다.' });
  const b = detail({ overview: '평이한 시험입니다.', questions: [one({ no: '서답형 1' }), one({ no: '서답형 2', note: '식을 세우는 문제임.' })] });
  const r = await send(b, { env: ON, polish: deps });
  assert.ok(r.posts[0]?.body.includes('### 서답형 2 · 난이도 상 · 융합 · 식의 계산\n\n식을 세우는 문제입니다.'));
  assert.equal(JSON.stringify(deps.runs).includes('서답형'), false);
});

test('(b) 칸 단위: 걸린 칸만 받은 글로 두고 나머지는 싣는다. 칸이 빠지거나 안전장치에 걸리면 글 전체를 버린다', async () => {
  const mixed = polishDeps({ ...EXAM_POLISHED, note13: EXAM_POLISHED.note13.replace('높습니다', '낮습니다') });
  const r = await send(examDetailBody(), { env: ON, polish: mixed });
  const body = r.posts[0].body;
  assert.ok(body.includes(EXAM_POLISHED.note14) && body.includes('계산실수가능성이 높음.') && !body.includes('낮습니다'));
  assert.deepEqual([r.note?.state, r.note?.code, r.note?.kept_items], ['polished', 'check_ending', 1]);
  const missing = Object.fromEntries(Object.entries(EXAM_POLISHED).filter(([k]) => k !== 'note14'));
  keptAsIs(await send(examDetailBody(), { env: ON, polish: polishDeps(missing) }), 'check_ids');
});

test('기다리는 시간: 기록 시작 · AI · 기록 끝이 모두 늦어도 합쳐 약 16초 안에 받은 글 그대로 201(docs/20 3-1-2)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const wait = (ms, v) => new Promise((ok) => setTimeout(() => ok(v), ms));
  const deps = polishDeps(EXAM_POLISHED, { begin: () => wait(2_900, { data: { run_id: 77 }, error: null }), fetch: () => new Promise(() => {}), finish: () => new Promise(() => {}) });
  let r = null;
  const done = send(examDetailBody(), { env: ON, polish: deps }).then((x) => (r = x));
  let waited = 0;
  for (; !r && waited < 60_000; waited += 100) {
    for (let i = 0; i < 20; i += 1) await new Promise((ok) => setImmediate(ok));
    t.mock.timers.tick(100);
  }
  await done;
  assert.equal(r.note?.state, 'kept');
  assert.equal(r.posts[0].body, RECEIVED());
  assert.ok(waited > 15_000 && waited <= 16_500, `${waited}ms`);
});

test('(c) 10초 넘게 답이 없으면 기다리지 않고 받은 글 그대로 201', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const deps = polishDeps(EXAM_POLISHED, { fetch: (url) => (deps.calls.push(url), new Promise(() => {})) });
  let r = null;
  const done = send(examDetailBody(), { env: ON, polish: deps }).then((x) => (r = x));
  let waited = 0;
  while (!r && waited < 60_000) {
    for (let i = 0; i < 20; i += 1) await new Promise((ok) => setImmediate(ok));
    if (deps.calls.length) {
      t.mock.timers.tick(500);
      waited += 500;
    }
  }
  await done;
  assert.ok(waited >= 10_000 && waited <= 11_000, `기다린 시간 ${waited}ms`);
  assert.equal(r.res.status, 201);
  assert.equal(r.posts[0].body, RECEIVED());
  assert.equal(r.note?.state, 'kept');
  assert.equal(deps.runs[1][1].p_outcome, 'failed');
});

test('(d) 스위치 꺼짐(값 없음 · 모르는 값): AI · 기록 접속 없이 받은 글과 글자 하나 다르지 않다', async () => {
  for (const mode of [undefined, 'off', 'on', 'livee']) {
    const deps = polishDeps();
    const r = await send(examDetailBody(), { env: { ...ON, WHUB_POLISH_MODE: mode }, polish: deps });
    keptAsIs(r, 'off');
    assert.deepEqual([deps.calls.length, deps.runs.length], [0, 0], String(mode));
  }
});

test('(e) 이미 합니다체인 글: 스위치가 켜져 있어도 AI 호출 0 · 기록 0, 말투 자국도 남기지 않는다', async () => {
  const deps = polishDeps();
  const old = await send(analysisBody(), { env: ON, polish: deps });
  assert.equal(old.res.status, 201);
  assert.equal(old.posts[0].body, renderPost(value(analysisBody())).body);
  const r = await send(detail({ overview: EXAM_POLISHED.overview, questions: [one({ note: EXAM_POLISHED.note14 })] }), { env: ON, polish: deps });
  assert.equal(r.res.status, 201);
  assert.deepEqual([deps.calls.length, deps.runs.length, old.note, r.note], [0, 0, undefined, undefined]);
});

test('다듬기 실패: 하루 상한 · 접속 실패 · 모양이 다른 답 · 키 없음 · 계정 번호 없음 — 모두 받은 글 그대로 201', async () => {
  const reply = (status, text) => ({ fetch: async () => ({ status, text: async () => text }) });
  for (const [env, over] of [
    [ON, { begin: async () => ({ data: null, error: { code: 'P0001', message: 'x' } }) }],
    [ON, { begin: async () => { throw new Error('x'); } }],
    [ON, { fetch: async () => { throw new Error('x'); } }],
    [ON, reply(200, 'JSON 아님')],
    [ON, reply(400, '{}')],
    [ON, { finish: async () => { throw new Error('x'); }, ...reply(200, '{}') }],
    [{ ...ON, GEMINI_API_KEY: '' }, {}],
    [{ ...ON, WHUB_POLISH_USER_ID: '원장님' }, {}],
  ]) {
    const r = await send(examDetailBody(), { env, polish: polishDeps(EXAM_POLISHED, over) });
    assert.equal(r.res.status, 201);
    assert.equal(r.posts[0].body, RECEIVED());
    assert.equal(r.note?.state, 'kept');
  }
});

test('1순위 모델이 막히면(503) 2순위로 한 번만 더 부르고, 기록은 그대로 한 줄', async () => {
  const deps = polishDeps();
  const good = deps.fetch;
  deps.fetch = async (url) => (deps.calls.length ? good(url) : (deps.calls.push(url), { status: 503, text: async () => '{}' }));
  const r = await send(examDetailBody(), { env: ON, polish: deps });
  assert.equal(r.note?.state, 'polished');
  assert.equal(deps.calls.length, 2);
  assert.ok(deps.calls[1].includes(FALLBACK_MODEL[MODEL]));
  assert.equal(deps.runs.length, 2);
});

test('이름일 수 있는 말이 든 칸은 AI 로 보내지 않는다', async () => {
  const deps = polishDeps();
  const r = await send(detail({ questions: [one({ note: '원장 김가짜 출제임.' })] }), { env: ON, polish: deps });
  assert.equal(r.res.status, 201);
  assert.equal(r.note?.code, 'name_suspect');
  assert.deepEqual([deps.calls.length, deps.runs.length], [0, 0]);
});

test('설정: 스위치는 fake · live 만 켜짐, 계정 번호는 uuid 꼴만 / 지시에 "바꾸는 것은 말끝뿐" 규칙이 들어 있다', async () => {
  const { readPolishConfig } = config;
  assert.equal(typeof readPolishConfig, 'function');
  const polish = await import('./polish.ts');
  assert.deepEqual(readPolishConfig({}), { mode: 'off', hasKey: false, userId: null });
  assert.deepEqual(readPolishConfig({ ...POLISH_ENV, WHUB_POLISH_MODE: ' LIVE ' }), { mode: 'live', hasKey: true, userId: POLISH_USER });
  for (const m of ['on', 'true', '1']) assert.equal(readPolishConfig({ WHUB_POLISH_MODE: m }).mode, 'off');
  assert.ok(polish.polishInstruction().includes(polish.POLISH_FACT_RULE));
});

test('가짜 응답(fake): 네트워크 없이 말끝을 바꾼 글이 검사까지 통과한다', async () => {
  const deps = polishDeps();
  const r = await send(examDetailBody(), { env: { ...ON, WHUB_POLISH_MODE: 'fake' }, polish: deps });
  assert.equal(deps.calls.length, 0);
  assert.deepEqual([r.note?.state, r.note?.code], ['polished', 'ok']);
});

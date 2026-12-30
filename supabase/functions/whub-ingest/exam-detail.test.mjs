/**
 * 유형 A 문항별 자료(type_dist · questions)와 말끝 바꾸기(polish.ts) 시험 — 받기 · 그리기 · 안전장치 · 흐름. 네트워크 · 키 · DB 없음.
 * 실행: node --test supabase/functions/whub-ingest/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inlineText, parseBody } from '../../../src/lib/post-body.ts';
import { hmacHex } from './auth.ts';
import { checkIngestText } from './guard.ts';
import { handle } from './handler.ts';
import { parseRequest } from './request.ts';
import * as render from './render.ts';
import { EXAM_POLISHED, examDetailBody, examQuestions, examWhubBody } from './exam-fixtures.mjs';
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
    ...['1', '1번', '01번', '1 번'].map((no) => [{ questions: [one(), one({ no })] }, 'bad_question_no', 'analysis.questions[1].no']),
    ...['0번', '201번'].map((no) => [{ questions: [one({ no })] }, 'bad_question_no', 'analysis.questions[0].no']),
    [{ questions: [one({ no: '1번' }), one({ no: '1' })] }, 'bad_question_no', 'analysis.questions[1].no'],
    [{ questions: [one({ no: '서답형 1' }), one({ no: '서답형  1' })] }, 'bad_question_no', 'analysis.questions[1].no'],
    [{ questions: [one({ difficulty: 3 })] }, 'bad_question_difficulty', 'analysis.questions[0].difficulty'],
    [{ questions: [one({ difficulty: '가'.repeat(11) })] }, 'bad_question_difficulty', 'analysis.questions[0].difficulty'],
    [{ questions: [one({ form: 3 })] }, 'bad_question_form', 'analysis.questions[0].form'],
    [{ questions: [one({ type: 3 })] }, 'bad_question_type', 'analysis.questions[0].type'],
    [{ questions: [one({ form: '가'.repeat(31) })] }, 'bad_question_form', 'analysis.questions[0].form'],
    [{ questions: [one({ unit: 3 })] }, 'bad_question_unit', 'analysis.questions[0].unit'],
    [{ questions: [one({ unit: '가'.repeat(61) })] }, 'bad_question_unit', 'analysis.questions[0].unit'],
    [{ questions: [one({ note: '가'.repeat(301) })] }, 'bad_question_note', 'analysis.questions[0].note'],
    [{ questions: [one({ note: 7 })] }, 'bad_question_note', 'analysis.questions[0].note'],
  ];
  for (const [over, code, field] of cases) assert.deepEqual(parseRequest(detail(over)), { ok: false, code, status: 400, field }, `${code} ${field}`);
});

test('받기: 번호는 정수 또는 12자까지의 글, 난이도 · 유형은 비어도 받는다(W-HUB 실제 꼴)', () => {
  const nos = value(detail({ questions: ['서답형 1', '서술형 2-(1)', '3', 4, '13번', '가'.repeat(12)].map((no) => one({ no })) })).analysis.questions.map((q) => q.no);
  assert.deepEqual(nos, ['서답형 1', '서술형 2-(1)', 3, 4, 13, '가'.repeat(12)]);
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

test('형태 · 단원이 비어도(칸이 없어도) 받고, 단원은 제목에서 빼고 표에서는 빈칸으로 둔다', () => {
  for (const v of ['', '  ', null, undefined]) {
    const r = parseRequest(detail({ questions: [one({ form: v, unit: v, note: '메모입니다.' }), one({ no: 2, difficulty: '', type: '', form: v, unit: v, note: '메모입니다.' })] }));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.value.analysis.questions.map((q) => [q.form, q.unit]), [['', ''], ['', '']]);
    const { blocks } = parseBody(renderPost(r.value).body);
    const heads = blocks.filter((b) => b.t === 'h').map((b) => inlineText(b.c));
    assert.deepEqual(heads.slice(heads.indexOf('눈여겨볼 문항') + 1, -1).slice(0, 2), ['1번 · 난이도 상 · 융합', '2번']);
    const table = blocks.find((b) => b.table?.rows[0]?.length === 5 && inlineText(b.table.head[0]) === '번호').table;
    assert.deepEqual(table.rows.map((row) => row.map(inlineText)), [['1', '상', '융합', '', '메모입니다.'], ['2', '', '', '', '메모입니다.']]);
  }
  // 메모가 없을 때의 난이도 상 목록
  const list = parseRequest(detail({ questions: [one({ unit: '' }), one({ no: 2, type: '', unit: '' })] }));
  assert.ok(list.ok && renderPost(list.value).body.includes('- 1번 · 융합\n- 2번\n'));
});

test('안전장치: 번호 글에 사람 이름이 있으면 막는다', () => {
  assert.ok(guardOf(detail({ questions: [one({ no: '김민수 학생' })] })).blocks.some((b) => b.field === 'analysis.questions[0].no' && b.rule === 'person_name'));
  // 호칭 없이 이름만 적은 번호는 막지 않고 이름 의심으로 센다
  const count = (no) => guardOf(detail({ overview: '평이한 시험입니다.', questions: [one({ no })] })).summary.name_suspect_count;
  assert.equal(count('김민수') - count('서답형'), 1);
  for (const w of ['이지은', '박서연', '추가은']) assert.equal(count(w) - count('서답형'), 1, w);
  // 번호 칸에 흔한 낱말(docs/20 3-1-1 의 닫힌 목록)은 세지 않는다
  for (const w of ['심화', '추가', '별도', '최종', '변형', '유형', '도형', '가형', '나형', '다형', '심화형', '추가형', '신유형', '연결형']) assert.equal(count(w), count('서답형'), w);
  assert.equal(count('서답형 1'), count(1));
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

// ── 말끝 바꾸기(polish.ts) ─────────────────────────────

const LIVE = { WHUB_INGEST_MODE: 'live', WHUB_INGEST_SECRET: SECRET };

/** 서명한 요청을 가짜 DB 로 보낸다 → 응답 · 넣은 글 · 기록 */
async function send(body, { env = LIVE, polish } = {}) {
  const out = { posts: [], patches: [] };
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
    log: () => {},
    polish,
  });
  return out;
}

/** 총평과 13번 메모에 같은 글을 넣어 실린 글(둘이 같아야 한다) */
async function landed(from, opt) {
  const r = await send(detail({ overview: from, questions: [one({ no: 13, note: from })] }), opt);
  assert.equal(r.res.status, 201, from);
  const body = r.posts[0].body;
  const overview = body.slice('## 시험 개요\n\n'.length, body.indexOf('\n\n- 총 문항 수'));
  const note = body.slice(body.indexOf('식의 계산\n\n') + '식의 계산\n\n'.length, body.indexOf('\n\n## 문항별 분석'));
  assert.equal(note, overview, from);
  return overview;
}

/** 바꾸는 꼴: 받은 글 → 실린 글 */
const CHANGED = [
  ['실수가 많았음.', '실수가 많았습니다.'],
  ['실수가 많았음', '실수가 많았습니다'],
  ['정답률은 40%였음.', '정답률은 40%였습니다.'],
  ['같은 문제가 출제되었음.', '같은 문제가 출제되었습니다.'],
  ['12월 5일에 시행했음.', '12월 5일에 시행했습니다.'],
  ['가능성이 높음.', '가능성이 높습니다.'],
  ['작년 시험과 같음.', '작년 시험과 같습니다.'],
  ['작년과 것같음.', '작년과 것같습니다.'],
  ['다음 시험에도 나올 수 있음.', '다음 시험에도 나올 수 있습니다.'],
  ['실수가 없음.', '실수가 없습니다.'],
  ['평이한 시험지임.', '평이한 시험지입니다.'],
  ['쉬운 편임.', '쉬운 편입니다.'],
  ['서술형은 18문항임.', '서술형은 18문항입니다.'],
  ['비중은 40%임.', '비중은 40%입니다.'],
  ['응시자는 1,000명임.', '응시자는 1,000명입니다.'],
  ['평균은 1.5배임.', '평균은 1.5배입니다.'],
  ['실수가 많음.계산이 많음.', '실수가 많습니다.계산이 많습니다.'],
  // 문장마다 따로 본다: 바꾸지 않는 문장은 그대로 두고 옆 문장만
  ['평이한 시험지임. 같은 문제가 출제됨.\n실수가 많음', '평이한 시험지입니다. 같은 문제가 출제됨.\n실수가 많습니다'],
  ['평이한 시험입니다. 실수가 많았음.', '평이한 시험입니다. 실수가 많았습니다.'],
  // 마침표가 있으면 줄이 바뀌어도 문장 끝, 마침표가 없으면 빈 줄 앞만
  ['실수가 많음.\n계산이 많음.', '실수가 많습니다.\n계산이 많습니다.'],
  ['실수가 많음\n\n계산이 많음', '실수가 많습니다\n\n계산이 많습니다'],
  // 따옴표 · 괄호가 닫힌 뒤는 바꾼다. 옮긴 말은 그대로
  ['"시간이 없음. 문제가 많음." 이라고 말함. 실수가 많음.', '"시간이 없음. 문제가 많음." 이라고 말함. 실수가 많습니다.'],
  ['‘시간이 없음. 문제가 많음.’이 까닭임. 배점(4점)이 높음.', '‘시간이 없음. 문제가 많음.’이 까닭임. 배점(4점)이 높습니다.'],
  ['1) 실수가 많음.\n2) 평이한 시험임.', '1) 실수가 많습니다.\n2) 평이한 시험입니다.'],
];
/** 한 글자도 바꾸지 않는 꼴 */
const KEPT = [
  // 때가 갈리는 말끝(됨 · 함 · 풀이씨 + 음)
  '기말고사는 12월 5일에 시행함.', '다음 기말고사에는 함수 단원이 출제됨.', '내년부터 서술형이 확대됨.', '풀이 과정을 모두 적어야 함.', '난이도가 작년보다 상승함.', '가람중 시험과 비슷함.',
  '문제를 잘못함.', '선생님이 출제함.', '낮은 점수를 받음.', '풀이 과정을 적음.', '식을 세우지 않음.', '어렵지 않음.', '답을 찾음.', '함수를 배움.',
  // 그 밖의 ㅁ 받침
  '매우 쉬움.', '매우 어려움.', '자주 틀림.', '표를 만듦.', '비중이 큼.', '서술형이 늘어남.', '틀린 식을 지움.',
  // 이름씨
  '평이한 시험.', '둘레의 길이를 구하는 문제.', '같은 교재는 일품.', '같은 교재는 프라임.', '배점은 5점.', '개념 정리에 도움.', '문항의 결함.', '학교의 책임.', '오답을 다시 풀 것.', '정답은 13.', '평균 배수는 1.5.', '가장 많은 단원은 함수.',
  '소재는 게임.', '학교 선생님은 담임.', '점의 움직임.', '새로 온 담당은 신임.', '학생들의 마음.', '녹는 것은 얼음.', '학생들의 웃음.', '계산 문제 묶음.', '이번이 처음.', '문제는 다음.', '글자는 모음.',
  // 해요체 · 반말
  '표로 정리했어요.', '실수가 많아요.', '작년과 달라요.', '서술형이 출제돼요.', '어려운 문제 아니예요.', '매우 쉬웠다.', '식을 세워야 한다.',
  // 문장 끝이 아니거나 끝 부호 · 덧말이 있는 것
  '실수가 많음(13번).', '실수가 많음?', '실수가 많음!', '실수가 많음…', '"실수가 많음"', '실수가 많음 그래도 쉬웠다', '함수 많음; 도형 적음.', '실수가 많음, 계산이 복잡.', '답은 -3 임.',
  // 마침표 없이 줄이 바뀐 자리: 문장 가운데일 수 있다
  '실수가 많음\n에도 불구하고 평균이 올랐다.', '평이한 시험임\n에도 평균이 낮다.',
  // 따옴표 · 괄호 안의 앞 문장, 닫히지 않은 따옴표 뒤
  '"시간이 없음. 문제가 많음." 이라고 말함.', '“시간이 없음. 평이한 시험임. 문제가 많음.”이라고 말함.', "'시간이 없음. 문제가 많음.'이라고 말함.", '‘시간이 없음. 문제가 많음.’이라고 말함.',
  '「시간이 없음. 문제가 많음.」이라고 말함.', '학생 말(시간이 없음. 문제가 많음.)도 있다.', '"시간이 없음.\n문제가 많음."이라고 말함.', '"시간이 없음. 문제가 많음.',
  // 이미 합니다체
  '실수가 많았습니다.', '평이한 시험입니다.', '다시 풀어 주세요.',
];

test('말끝: 표의 두 꼴(음 → 습니다 · 임 → 입니다)만 바꾸고 앞뒤 글자는 그대로 — 총평 · 메모', async () => {
  for (const [from, to] of CHANGED) assert.equal(await landed(from), to);
});

test('말끝: 표 밖의 말끝은 한 글자도 바꾸지 않는다', async () => {
  for (const from of KEPT) assert.equal(await landed(from), from);
  // 줄 끝 빈칸 · CRLF 는 그릴 때 정리된다
  for (const br of [' \n  ', '\r\n']) assert.equal(await landed(`실수가 많음${br}에도 불구하고 평균이 올랐다.`), '실수가 많음\n에도 불구하고 평균이 올랐다.');
});

/** 앞 판의 스위치를 모두 켜고, 늘 answer 로 답하는 가짜 AI 를 붙인다 */
function oldSwitch(answer) {
  const calls = [];
  const fetch = async (_url, init) => {
    calls.push('fetch');
    const user = JSON.parse(init.body).contents[0].parts[0].text;
    const items = JSON.parse(user.split('\n')[1]).items.map((x) => ({ id: x.id, text: answer }));
    return { status: 200, text: async () => JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ items }) }] } }] }) };
  };
  const rec = async () => (calls.push('record'), { data: { run_id: 77 }, error: null });
  const env = { ...LIVE, WHUB_POLISH_MODE: 'live', WHUB_POLISH_USER_ID: '00000000-0000-4000-8000-000000000001', GEMINI_API_KEY: 'fake-key' };
  return { calls, opt: { env, polish: { begin: rec, finish: rec, fetch } } };
}

test('두 채점의 재현 꼴: 앞 판에서 사실이 바뀌거나 없는 말이 된 답은 하나도 실리지 않고, AI · 기록 접속도 없다', async () => {
  for (const [from, bad, to = from] of [
    // 2차: 때가 바뀜
    ['기말고사는 12월 5일에 시행함.', '기말고사는 12월 5일에 시행했습니다.'],
    ['다음 기말고사에는 함수 단원이 출제됨.', '다음 기말고사에는 함수 단원이 출제되었습니다.'],
    ['풀이 과정을 모두 적어야 함.', '풀이 과정을 모두 적어야 했습니다.'],
    ['내년부터 서술형이 확대됨.', '내년부터 서술형이 확대되었습니다.'],
    ['실수가 많았음.', '실수가 많습니다.', '실수가 많았습니다.'],
    // 2차: 없는 말
    ['같은 교재는 프라임.', '같은 교재는 프라입니다.'],
    ['같은 교재는 일품.', '같은 교재는 일풉니다.'],
    ['배점은 5점.', '배점은 5접니다.'],
    ['개념 정리에 도움.', '개념 정리에 돕습니다.'],
    ['문항의 결함.', '문항의 결합니다.'],
    ['작년과 달라요.', '작년과 달랍니다.'],
    ['오답을 다시 풀 것.', '오답을 다시 풀 것입니다.'],
    ['응시자는 1,000명임.', '응시자는 1, 000명입니다.', '응시자는 1,000명입니다.'],
    // 1차
    ['객관식은 18문항, 서술형은 4문항임.', '객관식은 4문항, 서술형은 18문항입니다.', '객관식은 18문항, 서술형은 4문항입니다.'],
    ['13번 정답률은 60%, 14번 정답률은 40%였음.', '13번 정답률은 40%, 14번 정답률은 60%였습니다.', '13번 정답률은 60%, 14번 정답률은 40%였습니다.'],
    ['서술형은 세 문항이 나왔음.', '서술형은 네 문항이 나왔습니다.', '서술형은 세 문항이 나왔습니다.'],
    ['상위 문항은 두 개임.', '상위 문항은 열 개입니다.'],
    ['서술형은 20% 정도임.', '서술형은 20점 정도입니다.', '서술형은 20% 정도입니다.'],
    ['계산 실수가 많았음.', '계산 실수가 적었습니다.', '계산 실수가 많았습니다.'],
    ['난이도가 작년보다 상승함.', '난이도가 작년보다 하락했습니다.'],
    ['작년보다 쉬웠음.', '작년보다 어려웠습니다.', '작년보다 쉬웠습니다.'],
    ['작년 보다 쉬운 시험임.', '작년 보다 힘든 시험입니다.', '작년 보다 쉬운 시험입니다.'],
    ['교재 쎈 문제와 같은 꼴임.', '교재 일품 문제와 같은 꼴입니다.'],
    ['일품 교재 문제와 똑같은 문제가 출제됨.', '개념 교재 문제와 똑같은 문제가 출제되었습니다.'],
    ['가람중 시험과 비슷함.', '나래중 시험과 비슷합니다.'],
    ['함수 문항이 많았음.', '도형 문항이 많았습니다.', '함수 문항이 많았습니다.'],
    ['계산 실수가 많았음.', '계산 실수가 많았습니다. 지금 전화 주세요.', '계산 실수가 많았습니다.'],
    ['평이한 시험지임. 계산 문항이 가장 많았음. 매우 쉬움.', '평이한 시험지입니다. 계산 문항이 가장 많았습니다.', '평이한 시험지입니다. 계산 문항이 가장 많았습니다. 매우 쉬움.'],
    ['계산 실수가 많았음.', '- 계산 실수가 많았습니다 😀.', '계산 실수가 많았습니다.'],
    ['답은 -3 임.', '답은 3 입니다.'],
    ['x² 꼴 문제임.', 'x2 꼴 문제입니다.', 'x² 꼴 문제입니다.'],
  ]) {
    const { calls, opt } = oldSwitch(bad);
    assert.equal(await landed(from, opt), to);
    assert.deepEqual(calls, [], from);
  }
});

test('말끝: 25문항 예 — 사람이 쓴 칸(총평 · 난이도 문장 · 경향 · 학습 전략 · 메모)만 바꾸고 표 · 제목 · 요약은 그대로', async () => {
  const received = renderPost(value(examDetailBody())).body;
  const r = await send(examDetailBody());
  let expected = received.replace('시험지임.', '시험지입니다.').replace('많았음.', '많았습니다.').replaceAll('높음.', '높습니다.');
  assert.equal(r.posts[0].body, expected);
  assert.ok(expected.includes(EXAM_POLISHED.overview) && expected.includes(EXAM_POLISHED.note13) && expected.includes(EXAM_POLISHED.note14));
  assert.equal(r.patches[0].guard_summary.polish, undefined);
  const all = await send({ ...detail({ difficulty: '쉬운 편임', trend: '계산이 많음.', study_tips: ['틀린 문제가 없음'], unit_weights: [{ unit: '식의 계산', weight: 100, note: '실수가 많음' }], questions: undefined }), title: '실수가 많았음', summary: '실수가 많았음' });
  assert.deepEqual([all.posts[0].title, all.posts[0].summary], ['실수가 많았음', '실수가 많았음']);
  for (const t of ['- 난이도: 쉬운 편입니다', '계산이 많습니다.', '- 틀린 문제가 없습니다', '| 실수가 많음 |']) assert.ok(all.posts[0].body.includes(t), t);
  const level = await send(detail({ difficulty: '높음', questions: undefined }));
  assert.ok(level.posts[0].body.includes('- 난이도: 높음\n'), '낱말로 쓴 난이도는 값이다');
  // 이미 합니다체인 옛 요청은 글자 하나 다르지 않다
  assert.equal((await send(analysisBody())).posts[0].body, renderPost(value(analysisBody())).body);
});

test('docs/20 3-1-1 · 3-1-2 의 목록이 코드와 같다', async () => {
  const doc = readFileSync(new URL('../../../docs/20-whub-ingest-spec.md', import.meta.url), 'utf8');
  const polish = await import('./polish.ts');
  const { QUESTION_NO_WORDS } = await import('./config.ts');
  assert.ok(QUESTION_NO_WORDS, 'config.ts 에 번호 낱말 목록이 있어야 한다');
  assert.ok(polish.STATE && polish.NOUN, 'polish.ts 에 목록이 있어야 한다');
  for (const list of [polish.STATE, polish.NOUN, QUESTION_NO_WORDS]) assert.ok(doc.includes(list.join(' · ')), list.join(' · '));
});

/**
 * 교재 단계 이름 예외("최고수준", 총괄 결정 2026-12-29)를 세 곳 — 수신(guard.ts) · 공개 버튼(publish-check.ts) · 빌드 결과 검사(rules.mjs) — 이 같게 판정하는지 같은 입력으로 견준다.
 * 실행: node --test scripts/check/course-level.test.mjs (금지 문구가 들어 있어 src 밖에 둔다)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rules } from './rules.mjs';
import { postCheckFields, publishCheck } from '../../src/lib/admin/publish-check.ts';
import { bodyToHtml } from '../../src/lib/post-body.ts';
import { checkIngestText } from '../../supabase/functions/whub-ingest/guard.ts';
import { renderPost } from '../../supabase/functions/whub-ingest/render.ts';
import { parseRequest } from '../../supabase/functions/whub-ingest/request.ts';
import { examDetailBody } from '../../supabase/functions/whub-ingest/exam-fixtures.mjs';

const S = '최고수준 문제입니다.';
/** [수신, 공개 버튼, 빌드 결과] 가 막는가 */
function verdicts(change) {
  const b = examDetailBody();
  b.analysis.overview = '평이한 시험입니다.';
  b.analysis.questions.forEach((q) => delete q.note);
  change(b);
  const p = parseRequest(b);
  assert.equal(p.ok, true, JSON.stringify(p));
  const post = renderPost(p.value, '');
  const html = `<h1>${post.title}</h1><p>${post.summary}</p>${bodyToHtml(post.body).body}`;
  const built = (id) => rules.find((r) => r.id === id).check('dist/cheongna/stories/1/index.html', html).length > 0;
  return [
    checkIngestText(p.value, post, []).blocks.some((x) => x.rule === 'banned' || x.rule === 'exaggeration'),
    publishCheck(postCheckFields({ ...post, images: [], attachments: [] })).some((h) => h.kind === 'banned'),
    built('banned-phrases') || built('visible-exaggeration'),
  ];
}
const note = (s) => (b) => {
  b.analysis.questions[12].note = s;
};
const on = (key, v) => (b) => {
  b.analysis[key] = v;
};

test('받는 꼴: 메모의 붙여 쓴 한 낱말 — 세 곳 모두 받는다', () => {
  for (const s of [`일품의 ${S}`, `"최고수준" 문제입니다.`, `첫 줄입니다.\n${S}`, `첫 줄입니다.\n\n${S}`, `a | ${S}`, '**최고수준** 문제입니다.', '[최고수준](https://fake.invalid/) 문제입니다.', `::: 명단: x\n${S}`, `[이미지 1]\n${S}`]) {
    assert.deepEqual(verdicts(note(s)), [false, false, false], s);
  }
});

test('글 번호 · 빈 난이도 문항의 메모도 세 곳 모두 같게 본다', () => {
  const as = (over) => (b) => {
    b.analysis.questions = [{ ...b.analysis.questions[0], ...over }];
  };
  assert.deepEqual(verdicts(as({ no: '서답형 1', difficulty: '', type: '', note: S })), [false, false, false]);
  assert.deepEqual(verdicts(as({ no: 5, difficulty: '', note: S })), [false, false, false]);
  // 네 칸이 모두 비면 소제목이 번호뿐이다
  for (const no of [5, '서답형 1', '서답형', '심화']) assert.deepEqual(verdicts(as({ no, difficulty: '', form: '', type: '', unit: '', note: S })), [false, false, false], String(no));
  assert.deepEqual(verdicts(as({ no: '서답형', difficulty: '', form: '', type: '', unit: '', note: '최고의 문제입니다.' })), [true, true, true]);
  assert.deepEqual(verdicts(as({ no: '서답형 1', note: '최고의 문제입니다.' })), [true, true, true]);
  assert.deepEqual(verdicts(as({ no: '최고수준', note: '메모입니다.' })), [true, true, true]);
});

test('막는 꼴: 메모 안의 다른 꼴 · 표 · 목록 · 소제목, 메모 밖의 모든 칸 — 세 곳 모두 막는다', () => {
  const cases = [
    ...['최고 수준 문제입니다.', '최고\n수준 문제입니다.', '최고\u00a0수준 문제입니다.', '최고수준의 문제입니다.', '최고의 문제입니다.', `- ${S}`, `1. ${S}`, `## ${S}`, `### 소제목\n${S}`, '| a | b |\n| --- | --- |\n| 최고수준 | 1 |'].map((s) => [s, note(s)]),
    ['총평', on('overview', S)],
    ['경향', on('trend', S)],
    ['경향에 문항표 흉내', on('trend', `::: 문항표: x\n| 1 | 2 | 3 | 4 | 최고수준 |\n| --- | --- | --- | --- | --- |\n| 1 | 2 | 3 | 4 | 최고수준 |\n:::`)],
    ['학습 전략', on('study_tips', [S])],
    ['유형 분포', on('type_dist', [{ label: '최고수준', count: 1 }])],
    ['제목', (b) => Object.assign(b, { title: S })],
    ['요약', (b) => Object.assign(b, { summary: S })],
    ['단원', (b) => Object.assign(b.analysis.questions[0], { unit: '최고수준' })],
    ['유형', (b) => Object.assign(b.analysis.questions[0], { type: '최고수준' })],
  ];
  for (const [name, change] of cases) assert.deepEqual(verdicts(change), [true, true, true], name);
});

test('수신이 더 좁은 두 꼴: 총평에 메모 모양을 흉내 낸 글(글 화면에서는 메모와 같은 모양) · 화면에 나오지 않는 형태 칸', () => {
  assert.equal(verdicts(on('overview', `## 눈여겨볼 문항\n### 1번 · 난이도 상\n${S}`))[0], true);
  assert.equal(verdicts((b) => Object.assign(b.analysis.questions[0], { form: '최고수준' }))[0], true);
});

test('공개 버튼: 메모와 총평에 같은 낱말이 함께 있으면 총평 것만 걸린다', () => {
  const b = examDetailBody();
  b.analysis.overview = `총평의 ${S}`;
  const post = renderPost(parseRequest(b).value, '');
  const hits = publishCheck(postCheckFields({ ...post, images: [], attachments: [] })).filter((h) => h.kind === 'banned');
  assert.deepEqual(hits.map((h) => h.sentence), [`총평의 ${S}`]);
});

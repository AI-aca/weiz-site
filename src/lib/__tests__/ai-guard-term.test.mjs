/**
 * AI 문장 검사(src/lib/ai-guard.ts) — 계획서 Mf8Qz3Lk6Rt2Wn9 2절 P1 시험
 *   1) 학사 낱말(개강 · 종강 · 방학 · 개학 · 새 학기): ctx.allowTermWords 를 주면 term_word 로 따로 걸고, allowTerms 에 있으면 허용한다.
 *      주지 않으면 지금처럼 relative_date. 읽는 때로 바뀌는 말(오늘 · 이달 · "다음 방학")은 계속 막는다.
 *   2) 이름 헛물음 줄이기(자료로 만들기 시험에서 본 것): "마쳤습니다\n\n학생들이" · "물의 양을" · "원장\n\n와이즈만" · "운영실과 학부모가" · "학생 편에" · "초 4 ~ 초 6 학부모".
 *      이름 가림은 놓침이 늘면 안 된다 — 잡던 이름("김민수\n학생" · "원장\n\n김가짜 드림" · "정의 양")은 그대로 잡는다.
 * 실행: node --test src/lib/__tests__/ai-guard-term.test.mjs (서버 · 키 · DB 없이). 시험 글의 이름은 모두 [가짜].
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiTextCheck, maskInput, principleOneHits, RULE_LABEL } from '../ai-guard.ts';

const rulesOf = (text, ctx) => principleOneHits(text, ctx).map((h) => `${h.rule}:${h.match}`);
const suspectsOf = (text) => maskInput(text, {}).suspects.map((s) => s.text);
const DRAFT = (body, summary = '특강을 안내합니다.') => ({ title: '특강 안내', summary, body });
const blocks = (r) => r.hits.filter((h) => h.level === 'block').map((h) => `${h.rule}:${h.match}`);
const MEMO = [{ source: '메모', text: '겨울 방학 특강 · 3월 개강반' }];

// ── 1) 학사 낱말 ─────────────────────────────────────

test('학사 낱말: allowTermWords 를 주지 않으면 지금처럼 relative_date', () => {
  assert.deepEqual(rulesOf('겨울 방학 특강을 엽니다.'), ['relative_date:방학']);
  assert.deepEqual(rulesOf('새 학기 반 편성'), ['relative_date:새 학기']);
  assert.deepEqual(rulesOf('오늘 개강합니다.'), ['relative_date:오늘', 'relative_date:개강']);
});

test('학사 낱말: allowTermWords 를 주면 term_word(개강 · 종강 · 방학 · 개학 · 새 학기 · 새학기)', () => {
  const ctx = { allowTermWords: true };
  assert.deepEqual(rulesOf('겨울 방학 특강을 엽니다.', ctx), ['term_word:방학']);
  assert.deepEqual(rulesOf('3월 2일 개강합니다.', ctx).filter((x) => x.startsWith('term_word')), ['term_word:개강']);
  assert.deepEqual(rulesOf('종강 뒤 보충은 없습니다.', ctx), ['term_word:종강']);
  assert.deepEqual(rulesOf('개학 전 평가를 봅니다.', ctx), ['term_word:개학']);
  assert.deepEqual(rulesOf('새 학기 반 편성', ctx), ['term_word:새 학기']);
  assert.deepEqual(rulesOf('새학기 설명회', ctx), ['term_word:새학기']);
  assert.equal(RULE_LABEL.term_word, '학사 낱말');
});

test('학사 낱말: 읽는 때로 바뀌는 말은 allowTermWords 여도 relative_date', () => {
  const ctx = { allowTermWords: true };
  assert.deepEqual(rulesOf('오늘 개강합니다.', ctx), ['relative_date:오늘', 'term_word:개강']);
  assert.deepEqual(rulesOf('다음 방학에 캠프를 엽니다.', ctx), ['relative_date:다음 방학', 'term_word:방학']);
});

test('학사 낱말: 자료(allowTerms)에 있으면 허용, 없으면 막음', () => {
  const ok = aiTextCheck(DRAFT('겨울 방학 특강을 엽니다.', '겨울 방학 특강입니다.'), { allowTermWords: true, allowTerms: MEMO });
  assert.equal(ok.passed, true, JSON.stringify(ok.hits));
  assert.deepEqual(
    ok.allowed.map((a) => [a.field, a.token, a.source]),
    [
      ['summary', '방학', '메모'],
      ['body', '방학', '메모'],
    ],
  );
  const no = aiTextCheck(DRAFT('종강 뒤 보충은 없습니다.'), { allowTermWords: true, allowTerms: MEMO });
  assert.deepEqual(blocks(no), ['term_word:종강']);
});

test('학사 낱말: "다음 방학"은 자료에 있어도 막음(같은 자리 relative_date 가 함께 걸리면 허용하지 않음)', () => {
  const r = aiTextCheck(DRAFT('다음 방학에 엽니다.'), { allowTermWords: true, allowTerms: [{ source: '메모', text: '다음 방학 특강' }] });
  assert.equal(r.passed, false);
  assert.deepEqual(r.allowed, []);
  assert.ok(blocks(r).includes('relative_date:다음 방학'));
});

test('학사 낱말: allowTermWords 없이 allowTerms 만 주면 지금처럼 막음(relative_date 는 허용 대상 아님)', () => {
  const r = aiTextCheck(DRAFT('겨울 방학 특강을 엽니다.'), { allowTerms: MEMO });
  assert.deepEqual(blocks(r), ['relative_date:방학']);
});

// ── 2) 이름 헛물음 ─────────────────────────────────────

test('헛물음 줄임: 자료로 만들기 시험에서 본 6가지는 묻지 않는다', () => {
  for (const [text, word] of [
    ['겨울 과학 체험 행사를 마쳤습니다\n\n학생들이 페트병 로켓을 만들었습니다.', '마쳤습니다'],
    ['물의 양을 바꿔 가며 기록했습니다.', '물의'],
    ['함께 참여: 푸른숲수학학원 원장\n\n와이즈만 본사 전국 영재학교 합격 120명', '와이즈'],
    ['결석하면 운영실과 학부모가 보강 날짜를 정합니다.', '운영실과'],
    ['안내문은 학생 편에 보내 드립니다.', '편에'],
    ['선생님 편에 보내 주세요.', '편에'],
  ]) {
    assert.ok(!suspectsOf(text).includes(word), `${JSON.stringify(text)} 에서 "${word}" 를 물으면 안 됩니다: ${JSON.stringify(suspectsOf(text))}`);
    assert.equal(maskInput(text, {}).masked, 0);
  }
});

test('헛물음 줄임: 학년 범위 "초4~초6" · "초 4 ~ 초 6 학부모"는 가리지도 묻지도 않는다', () => {
  for (const text of ['대상: 초4~초6 학부모', '대상: 초 4 ~ 초 6 학부모']) {
    const m = maskInput(text, {});
    assert.deepEqual([m.masked, m.suspects], [0, []], text);
  }
});

test('놓침 없음: 줄바꿈 · 빈 줄 너머 이름은 그대로 잡는다', () => {
  const a = maskInput('김민수\n학생이 발표했습니다.', {});
  assert.deepEqual([a.masked, a.names], [1, ['김민수']]);
  const b = maskInput('김민수\n\n학생이 발표했습니다.', {});
  assert.deepEqual([b.masked, b.names], [1, ['김민수']]);
  assert.deepEqual(suspectsOf('원장\n\n김가짜 드림'), ['김가짜']);
  const c = maskInput('마쳤습니다\n김가짜 학생이 왔습니다.', {});
  assert.deepEqual(c.names, ['김가짜']);
});

test('놓침 없음: "습니다" 끝을 동사로 보는 것은 이름 + 이다(입니다 · 이십니다)에 걸리지 않는다', () => {
  assert.deepEqual(suspectsOf('원장 김가짜입니다.'), ['김가짜']);
  assert.deepEqual(suspectsOf('담임 이가짜이십니다.'), ['이가짜']);
  assert.deepEqual(suspectsOf('원장 김가짜\n\n행사를 마쳤습니다'), ['김가짜']);
});

test('놓침 없음: "…의 양" 앞이 성 한 글자(정 · 양 …)면 그대로 묻는다', () => {
  assert.deepEqual(suspectsOf('정의 양을 늘렸습니다.'), ['정의']);
});

test('놓침 없음: 이름 + 학생 편에 — 이름은 가리고 "편에"는 묻지 않는다', () => {
  const m = maskInput('김가짜 학생 편에 보냅니다.', {});
  assert.deepEqual([m.masked, m.names, m.suspects], [1, ['김가짜'], []]);
});

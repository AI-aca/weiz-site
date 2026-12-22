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
import { aiTextCheck, maskInput, principleOneHits, RULE_LABEL, termWordText } from '../ai-guard.ts';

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

test('편에 앞 한 글자: 낱말 목록(NOUN_ONE)에 있는 말("편에")만 묻지 않고, 성일 수 있는 한 글자("김에")는 그대로 묻는다', () => {
  assert.deepEqual(suspectsOf('원장 편에 보냅니다.'), []);
  assert.deepEqual(suspectsOf('원장 김에 보냅니다.'), ['김에']);
});

test('"습니다" 끝: 였 · 었 · 셨 앞도 동사 끝으로 본다(뒤돌아보기 조건을 뺌 — 그 조건이 지키는 이름 예가 없었다). 이름은 그대로 잡는다', () => {
  assert.deepEqual(suspectsOf('행사를 마쳤었습니다\n\n학생들이 왔습니다.'), []);
  assert.deepEqual(suspectsOf('설명회였습니다\n\n학부모가 왔습니다.'), []);
  assert.deepEqual(maskInput('담임 박가짜 선생님이셨습니다.', {}).names, ['박가짜']);
  assert.deepEqual(maskInput('원장 김가짜\n\n행사를 마쳤었습니다', {}).suspects.map((x) => x.text), ['김가짜']);
});

test('알려진 한계: 직함 없이 "이름 + 편에"(민서 편에 · 김민서 편에)는 묻지도 가리지도 못한다 — 바뀌면 이 시험을 고친다', () => {
  for (const text of ['민서 편에 보내 주세요.', '김민서 편에 보내 주세요.']) {
    const m = maskInput(text, {});
    assert.deepEqual([m.masked, m.suspects], [0, []], text);
  }
});

test('termWordText: 학사 낱말이 든 낱말만 고르고, 숫자 · 학년 · 학교 · 때 말이 함께 든 낱말은 넣지 않는다', () => {
  // 붙여 쓴 낱말의 학사 낱말 자체도 넣는다("개강반" → "개강", "겨울방학에" → "방학" — 실제 시험 12-23 G1)
  assert.equal(termWordText('[가짜] 겨울 방학 특강 · 3월 개강반'), '방학 개강반 개강');
  assert.equal(termWordText('3월개강 이번방학 중2방학 과학고방학 겨울방학에'), '겨울방학에 방학');
  assert.equal(termWordText('새 학기 새학기 종강까지 종강까지'), '새학기 종강까지 종강');
  assert.equal(termWordText('다음 방학'), '방학');
  assert.equal(termWordText(''), '');
  // 넘긴 글은 학사 낱말만 허용한다 — 메모에 "3월"이 있어도 숫자는 그대로 막힌다
  const r = aiTextCheck(DRAFT('3월 개강 뒤 겨울방학까지 이어집니다.'), { allowTermWords: true, allowTerms: [{ source: '메모', text: termWordText('3월 개강 · 겨울방학 특강'), fromReference: false }] });
  assert.deepEqual(blocks(r), ['digit:3']);
  assert.deepEqual(r.allowed.map((a) => a.token).sort(), ['개강', '겨울방학']);
});

test('헛물음 줄임: "실제"(이름 모양 두 글자 낱말)는 묻지 않는다 — "실"은 성 목록(SURNAMES_1)에 없고, 성이 붙은 꼴("김실제" · "이실제")은 그대로 잡는다', () => {
  for (const text of ['실제 학생, 학교, 성적이 아닙니다.', '실제 학생', '실제 학교', '실제 성적이 아닙니다', '담임 실제 선생님', '실제로 학생이 풀었습니다.']) {
    const m = maskInput(text, {});
    assert.deepEqual([m.masked, m.suspects], [0, []], text);
  }
  assert.deepEqual(maskInput('김실제 학생', {}).names, ['김실제']);
  assert.deepEqual(suspectsOf('원장 이실제 드림'), ['이실제']);
});
// ── 3) 이름 헛물음 2차(class_look 실제 시험 1회차 — 12건 가운데 5건이 헛물음으로 멈춤) ──

test('헛물음 2차 ① 낱말 + 이 + 조사: 자리 조사(에 · 에서 — 사람에게는 "에게"), 사전 낱말(삼발이 · 모눈종이 · 가까이 · 움직이다 · 빨아들이다)은 묻지 않는다', () => {
  for (const text of [
    '완성한 쌓기나무 모양을 위 · 앞 · 옆에서 바라보고 모눈종이에 연필로 그렸습니다.',
    '모눈종이를 잘라 전개도를 만들었습니다.',
    '삼발이와 쇠그물 위 비커를 알코올램프로 가열하며 온도계로 변화를 보았습니다.',
    '돋보기를 가까이에서 대고 잎맥을 살폈습니다.',
    '물체가 가까이로 다가왔습니다.',
    '지레는 받침점에 막대를 올려 물체를 쉽게 움직이는 도구입니다.',
    '물체를 움직이는 데 드는 힘이 줄어듭니다.',
    '식물이 물을 빨아들이는 모습을 관찰했습니다.',
    '거름종이와 깔때기로 혼합물을 걸렀습니다.',
    '달팽이와 지렁이를 관찰 상자에 넣었습니다.',
  ]) {
    assert.deepEqual(suspectsOf(text), [], text);
  }
  // 진짜 이름 + 이 꼴은 그대로 묻는다(앞 낱말이 목적어여도 — #168 채점 B3)
  for (const [text, n] of [['[가짜] 이시험이가 같은 극끼리 밀어내는 것을 보고 설명함', '이시험'], ['민준이가 발표했습니다.', '민준'], ['서연이는 실험을 했습니다.', '서연'], ['카빈이가 결과를 정리했습니다.', '카빈'], ['로운이에게 자석을 건넸습니다.', '로운'], ['공책을 서연이는 정리했습니다.', '서연'], ['책을 카빈이는 읽었습니다.', '카빈']]) {
    assert.ok(suspectsOf(text).includes(n), text);
  }
});

test('헛물음 2차 ② "… 양": 양(兩) 뒤 짝 낱말(끝 · 쪽 · 옆 · 극), "…의 양"(이름 모양이 아닌 앞말), 닫힌 목록 낱말 + 양(量)은 묻지 않는다 — "정의 양" · "우리 양" · 이름 + 양은 묻는다', () => {
  for (const text of [
    '물의 양에 대한 원액의 양의 비율을 분수로 나타내는 방법을 익힘',
    '같은 양의 물에 원액이 많을수록 비율이 커지고 주스도 더 진해진다는 원리를 정리했습니다.',
    '막대자석 양 끝에 클립이 많이 붙고 가운데에는 거의 붙지 않았음',
    '클립이 많이 붙는 양 끝부분',
    '막대자석은 양 끝에 힘이 셉니다.',
    '소금 양 끝을 평평하게 골랐습니다.',
    '받침점 양 쪽의 거리를 비교했습니다.',
    '적은 양의 소금을 넣었습니다.',
    '일정한 양의 물을 비커에 담았습니다.',
  ]) {
    assert.deepEqual(suspectsOf(text), [], text);
  }
  for (const [text, n] of [['정의 양이 반장입니다.', '정의'], ['우리 양이 왔습니다.', '우리'], ['서아 양의 공책입니다.', '서아']]) assert.ok(suspectsOf(text).includes(n), text);
  assert.deepEqual(maskInput('김카빈 양이 발표했습니다.', {}).names, ['김카빈']);
  // 양 + 짝 낱말이어도 앞말이 이름일 수 있으면 그대로 본다(#168 채점 B1): 성 + 이름은 가리고, 두 글자 이름은 묻는다
  for (const [text, n] of [['김서아 양 손을 들었습니다.', '김서아'], ['박서연 양 옆에 앉았습니다.', '박서연'], ['이도윤 양 쪽으로 공을 던졌습니다.', '이도윤'], ['최하은 양 손에 상장을 주었습니다.', '최하은']]) {
    assert.deepEqual(maskInput(text, {}).names, [n], text);
  }
  for (const [text, n] of [['서아 양 손을 잡고 걸었습니다.', '서아'], ['다은 양 옆에 앉았습니다.', '다은'], ['카빈 양 쪽으로 갔습니다.', '카빈']]) assert.ok(suspectsOf(text).includes(n), text);
});

test('헛물음 2차 ③ 자리 조사로 끝난 낱말 + 학생(책상에 학생들이)은 묻지 않는다 — 이름 + 에게 · 이름 모양 낱말은 그대로', () => {
  for (const text of ['교실 책상에 학생들이 앉아 실험을 했습니다.', '과학실에서 학생들이 현미경을 보았습니다.', '자석 주변에 학생들이 철가루를 뿌렸습니다.']) {
    assert.deepEqual(suspectsOf(text), [], text);
  }
  assert.deepEqual(suspectsOf('카빈에게 상을 줍니다.'), ['카빈']);
  // 직함 · 호칭 뒤 낱말에는 자리 조사 규칙을 쓰지 않는다(#168 채점 B2)
  for (const text of ['선생님 카빈에서 받은 자료', '원장 카빈에 보냈습니다.']) assert.deepEqual(suspectsOf(text), ['카빈'], text);
  assert.ok(suspectsOf('서연에 학생이 왔습니다.').length > 0);
});

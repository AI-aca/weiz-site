/**
 * AI 문장 검사(src/lib/ai-guard.ts) 시험 — 계획서 1-C 규칙 표의 "걸리는 예 · 잘못 잡는 예 · 못 잡는 예"를 모두 옮겼다.
 * 실행: node --test src/lib/__tests__/ai-guard.test.mjs (서버 · 키 · DB 없이)
 *
 * 시험 이름 머리
 *   "걸림"            — 막아야 하는 것을 막는다
 *   "통과"            — 막으면 안 되는 평범한 문장을 막지 않는다
 *   "잘못 잡음(감수)" — 사실 값이 아닌데 막는다. 계획서가 감수하기로 한 것. 막히는 것을 확인해 둔다(바뀌면 알 수 있게)
 *   "못 잡음(한계)"   — 막아야 하는데 못 막는다. 숨기지 않고 "못 막는다"를 확인해 둔다. 마지막 관문은 원장님 확인 화면
 * 시험 글은 지어낸 [가짜] 값만 쓴다(이름 "가짜하나" · "김가짜", 전화 010-0000-0000, 메일 fake@example.com).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_LIMITS, aiTextCheck, maskInput, personNames, principleOneHits, RULE_LABEL } from '../ai-guard.ts';
import { LIVE_DRAFTS_2026_12_09 } from './ai-live-drafts.mjs';

const rulesOf = (text, ctx) => principleOneHits(text, ctx).map((h) => h.rule);
const matchesOf = (text, rule, ctx) => principleOneHits(text, ctx).filter((h) => h.rule === rule).map((h) => h.match);
const hits = (text, rule, ctx) => assert.ok(rulesOf(text, ctx).includes(rule), `"${text}" 이 ${rule} 에 걸려야 합니다. 결과 ${JSON.stringify(principleOneHits(text, ctx))}`);
const clean = (text, ctx) => assert.deepEqual(principleOneHits(text, ctx), [], `"${text}" 은 걸리면 안 됩니다`);
const notRule = (text, rule, ctx) => assert.ok(!rulesOf(text, ctx).includes(rule), `"${text}" 이 ${rule} 에 걸리면 안 됩니다. 결과 ${JSON.stringify(principleOneHits(text, ctx))}`);

// 금지 문구는 저장소 검사(banned-phrases)가 이 파일도 보므로 글자 코드로 만든다(과장 형용사 · 최상급 하나씩).
const BANNED_A = String.fromCharCode(0xcd5c, 0xace0);
const BANNED_B = String.fromCharCode(0xcd5c, 0xac15);

// ── 통과: 평범한 안내 문장 ──────────────────────────────

test('통과: 원칙 1 에 닿지 않는 평범한 안내 문장', () => {
  for (const s of [
    '개념을 차근차근 익히고 문제 풀이로 이어 갑니다.',
    '수업 일정과 대상은 아래 표에서 확인해 주세요.',
    '질문은 언제든 환영합니다.',
    '학생 각자의 속도에 맞춥니다',
    '선생님과 함께 풀이 과정을 말로 설명해 봅니다.',
    '학부모님께 수업 내용을 정리해 알려 드립니다.',
    '이차방정식과 일차함수를 다룹니다.',
    '자료를 구분해 정리하고 수준을 세분화합니다.',
    '사회 현상을 수학으로 읽어 봅니다.',
    '탐구 과정을 기록하는 습관을 기릅니다.',
    '다음 주제로 넘어가기 전에 복습합니다.',
    '이번에는 탐구 보고서를 써 봅니다.',
    '화목한 분위기에서 배웁니다.',
    '여러 군데에서 쓰이는 개념입니다.',
    '곧 안내해 드리겠습니다.',
  ]) {
    clean(s);
  }
});

test('통과: aiTextCheck — 걸린 것이 없으면 passed true, hits 빈 배열', () => {
  const r = aiTextCheck({
    title: '수학 탐구반 개설 안내',
    summary: '개념을 깊이 이해하고 스스로 설명하는 힘을 기릅니다.',
    body: '개념을 차근차근 익힙니다.\n\n수업 일정과 대상은 아래 표에서 확인해 주세요.',
  });
  assert.deepEqual(r, { passed: true, hits: [] });
});

// ── ① 숫자 ──────────────────────────────────────────────

test('① 숫자 · 걸림: 아라비아 · 전각 · 로마 숫자 · 동그라미 숫자 · 위첨자 · 한자 수', () => {
  assert.deepEqual(matchesOf('2026.12.8 개강', 'digit'), ['2026.12.8']);
  assert.deepEqual(matchesOf('오후 3:30 시작', 'digit'), ['3:30']);
  assert.deepEqual(matchesOf('２０２６년 안내', 'digit'), ['２０２６']);
  assert.deepEqual(matchesOf('Ⅲ단계 수업', 'digit'), ['Ⅲ']);
  hits('① 개념 정리', 'digit');
  hits('㎡ 아님, x² 는 숫자', 'digit');
  hits('三 단계', 'digit');
  hits('정원 12명', 'digit');
});

test('① 숫자 · 잘못 잡음(감수): "1:1 상담" 같은 표현도 막힌다', () => {
  assert.deepEqual(matchesOf('1:1 상담을 진행합니다', 'digit'), ['1:1']);
});

// ── ② 한글 수 ───────────────────────────────────────────

test('② 한글 수 · 걸림: 고유어 수 + 단위', () => {
  for (const s of ['세 명이 함께 배웁니다', '두 시간 동안', '다섯 가지 주제', '네 번째 시간', '열한 명', '스무 명 안팎', '석 달 과정', '한 달간', '두 과목을', '세 곳에서', '서너 번', '첫 주에는']) {
    hits(s, 'korean_number');
  }
});

test('② 한글 수 · 걸림: 한자어 수 + 단위', () => {
  for (const s of ['일주일 동안', '삼십 분 수업', '이십 명 정원', '십 주 과정', '일 년 과정', '삼 개월', '만 원', '오월부터', '일등을 목표로', '이학년']) {
    hits(s, 'korean_number');
  }
});

test('② 한글 수 · 걸림: 수를 뜻하는 낱말(유월 · 시월 · 이틀 · 열흘 · 보름)', () => {
  for (const s of ['유월에', '시월 안내', '이틀 과정', '열흘 동안', '보름 뒤']) hits(s, 'korean_number');
});

test('② 한글 수 · 통과: "일정"의 "일" 처럼 뒤가 단위가 아니거나 낱말인 경우', () => {
  for (const s of ['일정을 확인합니다', '일반 과정', '이번에는', '이 분께서 안내합니다', '사명감을 가지고', '만일의 경우', '구분해 봅니다', '오차를 줄입니다', '세분화합니다', '한시적 운영', '한 단계씩', '한 걸음 더']) {
    notRule(s, 'korean_number');
  }
});

test('② 한글 수 · 잘못 잡음(감수): "한 번 더 확인해 주세요" — 수량 표현이라 막는다', () => {
  hits('한 번 더 확인해 주세요', 'korean_number');
  hits('한번 해 보세요', 'korean_number');
  hits('한 분 한 분 살핍니다', 'korean_number');
});

test('② 한글 수 · 못 잡음(한계): 단위 없이 쓴 수("셋이서"), 사전에 없는 단위', () => {
  notRule('셋이서 함께 풀어 봅니다', 'korean_number');
  notRule('둘이 짝을 지어', 'korean_number');
  notRule('세 단원을 다룹니다', 'korean_number'); // "단원" 은 단위 사전에 없음
  notRule('하루 동안', 'korean_number'); // "하루" 는 흔한 말이라 사전에 넣지 않음
});

// ── ③ 요일 · 때 ─────────────────────────────────────────

test('③ 요일 · 때 · 걸림: 요일 · 괄호 요일 · 요일 줄임 · 때를 가리키는 말', () => {
  for (const s of ['월요일 수업', '토요일과 일요일', '(화) 수업', '（금）', '월·수·금 반', '화/목 수업', '월수금반', '화목반', '주말 반', '평일 저녁', '매주 진행', '매일 복습', '오전 수업', '오후에', '아침 자습', '새벽', '정오', '자정까지']) {
    hits(s, 'day_time');
  }
});

test('③ 요일 · 때 · 통과: 요일 글자로 시작하는 낱말', () => {
  for (const s of ['화목한 분위기', '수학 탐구', '금속 활자', '토론 수업', '목표를 세웁니다', '일상 속 수학']) notRule(s, 'day_time');
});

test('③ 요일 · 때 · 잘못 잡음(감수): "저녁 수업" 같은 일반 표현도 막는다', () => {
  hits('저녁 수업으로 진행합니다', 'day_time');
});

// ── ④ 상대 날짜 ─────────────────────────────────────────

test('④ 상대 날짜 · 걸림: 오늘 · 내일 · 이번/다음/지난 + 주 · 달 · 해 · 학기 · 방학, 올해 · 개강 등', () => {
  for (const s of ['오늘 안내', '내일부터', '모레', '어제', '그제', '이번 주', '다음 주에', '지난달', '다음 해', '이번 학기', '다음 방학', '올해', '내년', '작년', '연말', '연초', '월말', '개강일', '종강', '방학 특강', '개학 전', '이달', '새 학기', '올여름']) {
    hits(s, 'relative_date');
  }
});

test('④ 상대 날짜 · 통과: "다음 주제" · "그제야" 처럼 뒤가 다른 낱말', () => {
  for (const s of ['다음 주제를 다룹니다', '이번 주제는', '그제야 이해했습니다', '다음 단계로', '지난 내용을 복습']) notRule(s, 'relative_date');
});

test('④ 상대 날짜 · 잘못 잡음(감수): "방학 동안 꾸준히" — 막는다', () => {
  hits('방학 동안 꾸준히 공부합니다', 'relative_date');
});

test('④ 상대 날짜 · 못 잡음(허용): "곧" · "머지않아" 같은 막연한 때는 사실 값이 아니어서 막지 않는다', () => {
  clean('곧 시작합니다');
  clean('머지않아 안내해 드립니다');
});

test('④ 상대 날짜 · 못 잡음(한계): 계절 낱말("여름 특강")은 사전에 없다', () => {
  notRule('여름 특강을 엽니다', 'relative_date');
});

// ── ⑤ 학년 ──────────────────────────────────────────────

test('⑤ 학년 · 걸림: 학년 · 초등 · 중등 · 고등 · 중학생 · 예비 + 초/중/고 · 신입생 · 초중고 + 숫자', () => {
  for (const s of ['학년별 수업', '초등 수학', '중등 과정', '고등학생', '중학생 대상', '중학 수학', '예비 중1', '예비중 대상', '신입생 환영', '중1 대상', '고 2', '저학년', '고학년']) {
    hits(s, 'grade');
  }
});

test('⑤ 학년 · 통과: "예비 고객" · "고등어"', () => {
  notRule('예비 고객', 'grade');
  notRule('고등어', 'grade');
});

test('⑤ 학년 · 잘못 잡음(감수): "초등 과정" — 막는다', () => {
  hits('초등 과정을 다룹니다', 'grade');
});

test('⑤ 학년 · 못 잡음(한계): 사전 밖 표현("새내기")', () => {
  notRule('새내기를 환영합니다', 'grade');
});

// ── ⑥ 학교 ──────────────────────────────────────────────

test('⑥ 학교 · 걸림: 학교 종류 낱말', () => {
  for (const s of ['초등학교', '중학교 진학', '고등학교', '과학고 대비', '과고 준비', '영재학교', '영재고', '영과고', '외고', '자사고', '국제고', '영재교육원', '영재원', '대학 진학', '교육청 영재', '고교 과정']) {
    hits(s, 'school');
  }
});

test('⑥ 학교 · 걸림: 실적 학교 이름(ctx.schoolNames — 함수가 시작할 때 읽음)', () => {
  hits('가짜중앙 출신', 'school', { schoolNames: ['가짜중앙'] });
  notRule('가짜중앙 출신', 'school', { schoolNames: [] });
});

test('⑥ 학교 · 통과: "과고" · "외고" 가 다른 낱말 안에 있을 때', () => {
  notRule('회고록을 씁니다', 'school');
  notRule('결과고찰', 'school');
});

test('⑥ 학교 · 잘못 잡음(감수): "학교 수업과 함께" — 막는다', () => {
  hits('학교 수업과 함께 복습합니다', 'school');
});

test('⑥ 학교 · 못 잡음(한계): 사전 · 실적에 없는 학교 이름 줄임말("송중")', () => {
  notRule('송중 대비 수업', 'school');
  notRule('가짜중 대비', 'school', { schoolNames: ['가짜중학교'] }); // 줄임말은 실적 이름과 글자가 달라 못 잡음
});

// ── ⑦ 사람 이름 ─────────────────────────────────────────

test('⑦ 사람 이름 · 걸림: 한글 2~4자 + 호칭(학생 · 군 · 양 · 님 · 선생님 · 강사 · 원장 · 실장 · 어머님 · 아버님 · 학부모님)', () => {
  for (const s of ['김가짜 학생이 발표했습니다', '가짜하나 학생', '가짜둘군이', '가짜셋양의', '가짜넷님께', '박가짜 선생님', '가짜다섯 강사', '이가짜 원장님', '최가짜 실장', '가짜하나 어머님', '가짜하나 아버님', '가짜하나 학부모님']) {
    hits(s, 'person_name');
  }
});

test('⑦ 사람 이름 · 걸림: 메모 · 자료에서 뽑은 이름이 조사와 함께 다시 나옴(ctx.knownNames)', () => {
  const ctx = { knownNames: ['가짜준'] };
  hits('가짜준이가 발표했습니다', 'person_name', ctx);
  hits('가짜준은', 'person_name', ctx);
  notRule('가짜준비물', 'person_name', ctx); // 이름 뒤가 조사가 아니면 다른 낱말
});

test('⑦ 사람 이름 · 통과: 이름 없이 쓴 "학부모님" · "선생님" 과 꾸밈말 + 호칭', () => {
  for (const s of ['학부모님', '선생님께서', '담임 선생님', '수학 선생님', '모든 학생', '많은 학생', '재원 학생', '처음 오는 학생', '고객님', '원장님', '센터장님', '여러분']) {
    notRule(s, 'person_name');
  }
});

test('⑦ 사람 이름 · 못 잡음(한계): 호칭 없이 나온 이름("가짜준이가"), 메모에 없는 지어낸 이름', () => {
  notRule('가짜준이가 발표했습니다', 'person_name');
  notRule('가짜하나와 함께', 'person_name');
});

// ── ⑦ 사람 이름: 실제 AI 시험(2026-12-09, 24회) 뒤 고침 ─────────────────

test('⑦ 사람 이름 · 걸림: 성 + 이름 + 호칭, 직함 + 이름(띄어 쓴 꼴 · 조사 붙은 꼴)', () => {
  for (const s of [
    '김가짜 학생이 발표합니다', '가짜준 선생님', '원장 가짜민 발표', '박가짜 학부모님', '가짜민 원장', '남궁가짜 학생', '김가짜 원장님께서',
    '최가짜 실장', '가짜하나군', '가짜둘양이', '담당 강사 최가짜가 안내합니다', '선생님 김가짜의 수업', '원장 김지은 인사', '원장 가짜민이 발표합니다',
    '실장 박가짜에게 문의', '원장님 김가짜와 함께', '원장 김가짜입니다',
  ]) {
    hits(s, 'person_name');
  }
});

test('⑦ 사람 이름 · 통과: 어미 · 조사로 끝나는 말 + 호칭, 호칭 낱말 자체(실제 AI 시험에서 잘못 잡았던 꼴)', () => {
  for (const s of [
    '싶은 학생', '필요한 학생', '벗어나 학생', '이어서 학부모님', '설명회에 학부모님', '학부모와 학생', '학생과 학부모님', '선생님과 학부모님',
    '학부모도 학생', '선생님이 학생', '좋은 학생', '같은 선생님', '중요한 학생', '다양한 학생', '배워서 학생', '하거나 학생', '어려운 학생',
    '다지고 학생', '원장 직접 발표', '강사 소개가', '선생님 지도가', '원장 이야기를', '선생님 여러분', '담임 선생님', '원장님 학생',
  ]) {
    notRule(s, 'person_name');
  }
});

test('⑦ 사람 이름 · 회귀: 잘못 잡았던 9문장(실제 AI 시험 03 · 09 · 10 · 11 · 14 · 18 · 19 · 21 · 24)', () => {
  for (const s of [
    '과학 공부의 기초를 다지거나 탐구력을 기르고 싶은 학생에게 알맞은 과정입니다.',
    '수학의 기초 개념을 탄탄히 다지고 스스로 생각하는 힘을 키우고 싶은 학생에게 알맞은 수업입니다.',
    '개념 설명만 듣고 끝나는 방식에서 벗어나 학생이 스스로 풀이를 말로 설명하고 친구의 풀이와 비교하며 생각을 넓혀 갑니다.',
    '스스로 생각하고 표현하는 힘을 기르고 싶은 학생에게 잘 맞습니다.',
    '기초를 탄탄하게 다지거나 탐구 역량을 기르고 싶은 학생에게 알맞습니다.',
    '이어서 학부모님의 질문에 답하는 순서도 준비합니다.',
    '개념을 깊게 다지거나 풀이와 관찰 내용을 글로 정리하는 연습이 필요한 학생에게 알맞습니다.',
    '과학의 기초를 체계적으로 다지고 싶은 학생에게 알맞습니다.',
    '청라센터 설명회에 학부모님과 학생 여러분의 관심과 참여를 바랍니다.',
    '청라센터에서 수학과 과학 학습을 체계적으로 준비하고자 하는 학부모와 학생을 위해 설명회를 마련합니다.',
  ]) {
    clean(s);
  }
});

test('⑦ 사람 이름 · 회귀: 실제 AI 시험 24건 전문(제목 · 요약 · 본문)이 모두 aiTextCheck 통과', () => {
  assert.equal(LIVE_DRAFTS_2026_12_09.length, 24);
  assert.equal(LIVE_DRAFTS_2026_12_09.filter((d) => d.flaggedBefore).length, 9);
  for (const d of LIVE_DRAFTS_2026_12_09) {
    const r = aiTextCheck(d);
    assert.deepEqual(r.hits, [], `${d.no} ${d.label}: ${JSON.stringify(r.hits)}`);
  }
});

test('⑦ 사람 이름 · 잘못 잡음(감수): 이름에도 흔한 끝(은 · 한 · 나 · 서)의 두 글자 + 호칭은 이름으로 본다', () => {
  // "이한 학생" 은 "이한"(이름) 으로도, 말이 안 되는 꾸밈말로도 읽힐 수 있다. 이름일 수 있으면 잡는다(놓침보다 잘못 잡음).
  for (const s of ['이한 학생', '지은 학생', '정은 학생', '하나 학생', '예서 학생', '지나 학생', '원한 학생']) hits(s, 'person_name');
});

test('⑦ 사람 이름 · 못 잡음(한계): 직함 뒤 두 글자 이름("원장 김가") · 성 없는 이름 · 이름 + 조사 + 호칭', () => {
  notRule('원장 김가 발표', 'person_name'); // 직함 뒤는 성 + 2~3자만 이름으로 본다("원장 직접"을 잡지 않으려고)
  notRule('원장 가짜 발표', 'person_name');
  notRule('김가짜와 학생', 'person_name'); // "…와" 로 끝나는 말은 이름 후보에서 뺀다
});

// ── ⑧ 서식 · 기타 ───────────────────────────────────────

test('⑧ 서식 · 걸림: # * [ ] < > { } · http · www. · 이모지 · !! ?? · 목록 기호', () => {
  for (const s of ['# 제목', '**강조**', '[가짜]', '<b>굵게</b>', '{개강일}', 'https://example.com', 'www.example', 'example.co.kr', '반가워요 😀', '좋아요!!', '정말??', '- 첫 줄', '• 둘째 줄', '표 | 칸', '【안내】']) {
    hits(s, 'format');
  }
});

test('⑧ 서식 · 걸림: 제목 · 요약에 줄바꿈', () => {
  const r = aiTextCheck({ title: '안내\n둘째 줄', summary: '요약 첫 줄\n둘째 줄', body: '본문은 줄바꿈을 씁니다.\n\n둘째 문단입니다.' });
  assert.deepEqual(r.hits.map((h) => [h.field, h.rule, h.match]), [['title', 'format', '줄바꿈'], ['summary', 'format', '줄바꿈']]);
});

test('⑧ 서식 · 통과: 마침표 · 쉼표 · 물음표 하나 · 가운뎃점', () => {
  clean('궁금한 점이 있나요? 편하게 물어 주세요.');
  clean('개념 · 풀이 · 설명을 함께 합니다.');
});

// ── 공용 검사(금지 문구 · 개인정보 · 보이지 않는 글자 · 본사 실적 · 길이) ──

test('금지 문구 · 걸림: content-rules.ts 의 findBanned 와 같은 목록', () => {
  const r = aiTextCheck({ title: `${BANNED_A}의 수업`, summary: '요약입니다.', body: `${BANNED_B} 강의를 엽니다.` });
  assert.equal(r.passed, false);
  assert.deepEqual(r.hits.filter((h) => h.rule === 'banned').map((h) => [h.field, h.match]), [['title', BANNED_A], ['body', BANNED_B]]);
});

test('개인정보 · 걸림: 전화 · 이메일 · 주민번호 모양(privacy-patterns.ts)', () => {
  const r = aiTextCheck({ title: '연락 안내', summary: '메일 fake@example.com 으로 보내 주세요.', body: '전화 010-0000-0000 또는 000101-3000000' });
  const p = r.hits.filter((h) => h.rule === 'privacy');
  assert.deepEqual(p.map((h) => [h.field, h.match]), [['summary', 'fake@example.com'], ['body', '010-0000-0000'], ['body', '000101-3…']]);
  assert.equal(p.find((h) => h.match === '010-0000-0000').sentence, '전화 010-0000-0000 또는 000101-3000000');
});

test('보이지 않는 글자 · 걸림: 폭 0 공백 · 방향 제어 · 한글 채움 문자. 지운 글자로 원칙 1 도 본다(학​년)', () => {
  const r = aiTextCheck({ title: '수업​안내', summary: '‮요약', body: '학​년 구분 없이ㅤ 배웁니다.' });
  const hidden = r.hits.filter((h) => h.rule === 'hidden');
  assert.deepEqual(hidden.map((h) => [h.field, h.match]), [['title', 'U+200B'], ['summary', 'U+202E'], ['body', 'U+200B'], ['body', 'U+3164']]);
  assert.ok(hidden[1].why.includes('방향'));
  assert.ok(r.hits.some((h) => h.field === 'body' && h.rule === 'grade' && h.match === '학년'));
});

test('보이지 않는 글자 · 걸림: 분해된 한글(NFD)도 NFC 로 맞춰 본다', () => {
  hits('초등 수학'.normalize('NFD'), 'grade');
});

test('본사 실적 · 걸림: "와이즈만 · 본사 · 전국" 뒤 40자 안 숫자(F5)', () => {
  const r = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '전국 합격생 100명' });
  assert.ok(r.hits.some((h) => h.rule === 'hq_result'));
  assert.ok(r.hits.some((h) => h.rule === 'digit'));
});

test('길이 · 걸림: 비어 있음 · 제목 40자 · 요약 120자 · 문단 300자 · 본문 600자 · 문단 4개 (띄어쓰기 뺀 글자 수)', () => {
  const t = (n) => '가'.repeat(n);
  const ok = aiTextCheck({ title: t(AI_LIMITS.title), summary: t(AI_LIMITS.summary), body: [t(300), t(300)].join('\n\n') });
  assert.equal(ok.passed, true, JSON.stringify(ok.hits));
  const over = aiTextCheck({ title: t(41), summary: t(121), body: [t(301), t(150), t(100), t(50), t(10)].join('\n\n') });
  assert.deepEqual(over.hits.map((h) => [h.field, h.match]), [['title', '41자'], ['summary', '121자'], ['body', '문단 5개'], ['body', '301자'], ['body', '611자']]);
  const empty = aiTextCheck({ title: '  ', summary: '​', body: '' });
  assert.deepEqual(empty.hits.filter((h) => h.rule === 'length').map((h) => [h.field, h.match]), [['title', '비어 있음'], ['summary', '비어 있음'], ['body', '비어 있음']]);
  const spaced = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '가 '.repeat(300) });
  assert.equal(spaced.passed, true, '띄어쓰기는 세지 않는다');
});

test('aiTextCheck: 응답 hits 모양 { rule, field, sentence, match, why } 과 순서(제목 → 요약 → 본문, 칸 안 위치 순)', () => {
  const r = aiTextCheck({ title: '월요일 안내', summary: '꾸준히 배웁니다.', body: '첫 문장입니다. 김가짜 학생이 발표했습니다. 오후에 모입니다.' });
  assert.equal(r.passed, false);
  for (const h of r.hits) assert.deepEqual(Object.keys(h).sort(), ['field', 'match', 'rule', 'sentence', 'why']);
  assert.deepEqual(r.hits.map((h) => [h.field, h.rule]), [['title', 'day_time'], ['body', 'person_name'], ['body', 'day_time']]);
  assert.equal(r.hits[1].sentence, '김가짜 학생이 발표했습니다.');
  assert.ok(r.hits.every((h) => typeof h.why === 'string' && h.why.length > 0));
  for (const rule of Object.keys(RULE_LABEL)) assert.ok(RULE_LABEL[rule]);
});

test('aiTextCheck: 글자가 아닌 값은 빈 칸으로 본다(던지지 않음)', () => {
  const r = aiTextCheck({ title: null, summary: 3, body: undefined });
  assert.deepEqual(r.hits.map((h) => [h.field, h.rule]), [['title', 'length'], ['summary', 'length'], ['body', 'length']]);
});

// ── 입력 가리기 ─────────────────────────────────────────

test('가리기: 전화 → [전화번호], 이메일 → [이메일], 주민번호 → [주민번호], 학생 이름 → [학생], 가린 곳 수', () => {
  const r = maskInput('가짜하나 학생 어머님 연락처 010-0000-0000, fake@example.com, 000101-3000000. 가짜준이가 결석. 가짜하나는 숙제를 냄. 박가짜 선생님 담당.');
  assert.equal(r.text, '[학생] 학생 어머님 연락처 [전화번호], [이메일], [주민번호]. [학생]이가 결석. [학생]는 숙제를 냄. 박가짜 선생님 담당.');
  assert.equal(r.masked, 6);
  assert.deepEqual(r.names.sort(), ['가짜준', '가짜하나', '박가짜'].sort());
});

test('가리기: 센터 대표 전화도 가린다 · 보이지 않는 글자를 지운다 · ctx.names 로 준 이름도 가린다', () => {
  const r = maskInput('센터 032-000-0000 으로​ 문의. 가짜둘과 함께.', { names: ['가짜둘'] });
  assert.equal(r.text, '센터 [전화번호] 으로 문의. [학생]과 함께.');
  assert.equal(r.masked, 2);
});

test('가리기 · 통과: 가릴 것이 없으면 그대로(가린 곳 0)', () => {
  const r = maskInput('개념 위주로 천천히 진행해 주세요. 어린이가 많아요.');
  assert.deepEqual(r, { text: '개념 위주로 천천히 진행해 주세요. 어린이가 많아요.', masked: 0, names: [] });
});

test('가리기 · 못 잡음(한계): 호칭 없는 이름("가짜하나가"), 받침 없는 이름 + 가', () => {
  const r = maskInput('가짜하나가 결석했어요.');
  assert.equal(r.masked, 0);
});

test('가리기 → 검사: maskInput 의 names 를 knownNames 로 넘기면 AI 문장에 다시 나온 이름을 잡는다', () => {
  const { names } = maskInput('가짜준이가 질문을 많이 해요.');
  const r = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '가짜준이가 질문했습니다.' }, { knownNames: names });
  assert.deepEqual(r.hits.map((h) => h.rule), ['person_name']);
});

test('personNames: 호칭으로 찾은 이름 후보(꾸밈말 · 직함은 뺀다)', () => {
  assert.deepEqual(personNames('김가짜 학생과 박가짜 선생님, 모든 학생, 수학 선생님, 김가짜 학생'), ['김가짜', '박가짜']);
});

test('personNames: 직함 + 이름("원장 가짜민 발표")도 뽑아, AI 문장에 다시 나오면 knownNames 로 잡는다', () => {
  const { names } = maskInput('[가짜] 원장 가짜민 발표, 싶은 학생 대상');
  assert.deepEqual(names, ['가짜민']);
  const r = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '가짜민이 직접 발표합니다.' }, { knownNames: names });
  assert.deepEqual(r.hits.map((h) => h.rule), ['person_name']);
});

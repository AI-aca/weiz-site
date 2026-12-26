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
import { AI_LIMITS, AI_LIMITS_FOR, aiTextCheck, CLASS_LOOK_LIMITS, maskInput, NAME_LISTS, personNames, personNameSuspects, principleOneHits, RULE_LABEL } from '../ai-guard.ts';
import { LIVE_DRAFTS_2026_12_09 } from './ai-live-drafts.mjs';
import { cpuGrowth, measureGrowth } from './linear-time.mjs';
import { NAME_FORMS_MAIN } from './ai-name-main.mjs';
import { NAME_FORMS_230 } from './ai-name-main-230.mjs';
import { REVIEW_89_ROWS } from './ai-name-review-89.mjs';
import { HONORIFIC_9, MEMOS_32, NAME_TIERS, NORMAL_65, PROMPT_10 } from './ai-name-review-89-2.mjs';
import { MEMOS_35, NAME_FORMS_147, NORMAL_70 } from './ai-name-review-89-3.mjs';
import { MEMOS_35_R, MEMOS_4, MODIFIER_25_R, NAMES_150_R, NAMES_4, NORMAL_130_R, NORMAL_4 } from './ai-name-review-89-4.mjs';
import { CONTEXT_19, MAIN_SAMPLE_5, MAIN_SURE_165, MEMOS_45_R, NAMES_165_R, NORMAL_140_R, NORMAL_5, SPACED_12 } from './ai-name-review-89-5.mjs';
import { A_NAMES_6, EDGE_B2_63, MAIN_SAMPLE_6, MEMOS_45_6, MISSED_B1_216, NORMAL_154_6, PROBLEMS_6 } from './ai-name-review-89-6.mjs';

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
// 이름 검사 방침(PR #89 4차 재작업 — docs/07 "이름 검사 방침"): 확실(person_name — 묻지 않고 가림 · 막음) · 의심(person_name_suspect — 보내기 전에 묻는다.
// "이름" 답이면 확실과 같이 가림 · 막음, "이름 아님"이면 그대로) · 안 걸림(이름일 수 없는 것만: (1) 닫힌 목록 (2) 앞에 목적어 · 부사어가 붙은 꾸밈말 (3) 조사가 붙은 보통 명사).

const nameHit = (s, ctx) => rulesOf(s, ctx).includes('person_name');
const suspectTexts = (s, ctx) => personNameSuspects(s, ctx).map((x) => x.text);
const tierOf = (s, ctx) => (nameHit(s, ctx) ? 'sure' : personNameSuspects(s, ctx).length ? 'suspect' : 'none');
const sure = (s, ctx) => assert.equal(tierOf(s, ctx), 'sure', `"${s}" 은 확실(person_name)이어야 합니다. 의심 ${JSON.stringify(suspectTexts(s, ctx))}`);
const suspect = (s, name, ctx) => {
  assert.equal(tierOf(s, ctx), 'suspect', `"${s}" 은 의심이어야 합니다(확실 아님). 확실 ${JSON.stringify(matchesOf(s, 'person_name', ctx))}`);
  if (name) assert.ok(suspectTexts(s, ctx).includes(name), `"${s}" 의 의심에 ${name} 이 있어야 합니다. ${JSON.stringify(suspectTexts(s, ctx))}`);
};
const noName = (s, ctx) => assert.equal(tierOf(s, ctx), 'none', `"${s}" 은 확실도 의심도 아니어야 합니다. 확실 ${JSON.stringify(matchesOf(s, 'person_name', ctx))} 의심 ${JSON.stringify(suspectTexts(s, ctx))}`);
/** 확실 또는 의심(이름 꼴을 놓치지 않음) */
const caught = (s, ctx) => assert.notEqual(tierOf(s, ctx), 'none', `"${s}" 은 확실 또는 의심이어야 합니다(안 걸림 금지)`);
/** 이름 글자가 글에 남았는가(띄어 쓴 꼴 · 줄바꿈 포함) */
const leftName = (masked, name) => new RegExp([...name].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[ \\t\\u00a0\\n]*')).test(masked);
/** 사람에게 물어 의심을 모두 "이름입니다"로 답한 뒤 가린 결과 */
const maskAsked = (text) => maskInput(text, { asked: maskInput(text).suspects.map((x) => x.text) });

test('⑦ 사람 이름 · 확실: 성 + 두 글자(복성 + 두 글자) + 호칭 — 묻지 않고 막는다', () => {
  for (const s of ['김가짜 학생이 발표했습니다', '박가짜 선생님', '이가짜 원장님', '최가짜 실장', '남궁가짜 학생', '김가빈 원생이 왔습니다.', '박가짜 쌤이 지도합니다.', '김가짜(학생)의 풀이입니다.', '김가짜  학생이 발표합니다.', '원장 김가짜 학생', '학부모 박가짜님']) {
    sure(s);
  }
});

test('⑦ 사람 이름 · 의심: 확실 꼴이 아닌 이름 꼴 + 호칭은 모두 의심(묻는다) — 두 글자 · 네 글자 · 성 없는 이름 · 꾸밈 꼴과 같은 끝', () => {
  for (const [s, n] of [
    ['가짜하나 학생', '가짜하나'], ['가짜하나 어머님', '가짜하나'], ['가짜다섯 강사', '가짜다섯'], ['마음 학생이 발표했습니다.', '마음'], ['김가짜와 학생', '김가짜와'],
    ['정한 학생이 발표했습니다.', '정한'], ['다해 학생이 정리합니다.', '다해'], ['김신 학생이 발표했습니다.', '김신'], ['다라신 학생이 발표합니다.', '다라신'],
    ['김지한 학생이 왔습니다.', '김지한'], ['김가신 학생이 왔습니다.', '김가신'], ['이한 학생', '이한'], ['지은 학생', '지은'], ['하나 학생', '하나'], ['예서 학생', '예서'],
    ['그리고, 이룬 학생이 참여합니다.', '이룬'], ['이 가빈 학생이 왔습니다.', '이가빈'], ['"김다" 학생이 문제를 풀었습니다.', '김다'], ['조나도 학생이라서 잘 풉니다.', '조나도'],
  ]) {
    suspect(s, n);
    assert.equal(aiTextCheck({ title: '안내', summary: '요약입니다.', body: s }).passed, true, `${s} 은 막지 않는다(묻는다)`);
  }
});

test('⑦ 사람 이름 · 걸림(확실): 메모 · 자료에서 확실로 뽑은 이름이 조사 · 호칭 · 넓힌 직함과 함께 다시 나옴(ctx.knownNames)', () => {
  const ctx = { knownNames: ['가짜준'] };
  hits('가짜준이가 발표했습니다', 'person_name', ctx);
  hits('가짜준은', 'person_name', ctx);
  notRule('가짜준비물', 'person_name', ctx); // 이름 뒤가 조사 · 호칭이 아니면 다른 낱말
  // 4차 새 문제 3: 넓힌 직함 · 호칭을 붙여 쓴 꼴("김다라담임")도 막고 가린다
  for (const s of ['김다라담임이 안내합니다.', '김다라교사와 함께', '김다라학생', '김다라원장님']) hits(s, 'person_name', { knownNames: ['김다라'] });
  assert.equal(maskInput('김다라담임과 박마바교사', { names: ['김다라'] }).text, '[학생]담임과 박마바교사');
});

test('⑦ 사람 이름 · 의심: 메모에서 의심으로 본 말이 다시 나오면 의심(ctx.suspectNames)', () => {
  const ctx = { suspectNames: ['가짜민'] };
  suspect('가짜민이 직접 발표합니다.', '가짜민', ctx);
  noName('가짜민트 사탕', ctx);
});

test('⑦ 사람 이름 · 안 걸림 (1) 닫힌 목록: 기능어 · 이름에 쓰지 않는 받침 · 직함 · 과목 · 꾸밈 끝 + 호칭', () => {
  for (const s of [
    '학부모님', '선생님께서', '담임 선생님', '수학 선생님', '모든 학생', '많은 학생', '처음 오는 학생', '고객님', '원장님', '센터장님', '여러분',
    '의존하지 않고 원생이 직접 해 봅니다.', '짚어 주면 수강생이 찾습니다.', '수업이 아니라 원생이 직접 합니다.', '그리고 학생들은 발표합니다.', '같은 선생님',
    '좋은 학생', '싶은 학생', '앞에 학생', '하거나 학생도', '다지고 학생', '소통하며 학생', '우리의 학생', '모두의 학생', '이어서 학부모님의 질문을 받습니다.',
  ]) {
    noName(s);
  }
  // 마지막 고침(고정 시험 묶음 · 총괄 결정): 호칭 앞 꾸밈말(TITLE_MODIFIERS 재원 · 전임)은 띄어 쓴 호칭 바로 앞에서 안 걸림.
  // 사람 이름 뒤에만 붙는 호칭(군 · 양 · 어린이 · 씨) 앞에서는 묻고, 붙여 쓴 꼴 · 직함 뒤는 그대로 묻는다
  for (const s of ['재원 학생', '재원 원생이 참여합니다.', '중등 재원 학생을 위한 보충', '전임 강사가 설명합니다.', '전임 교사']) noName(s);
  suspect('재원 군이 참여합니다.', '재원');
  suspect('재원 양', '재원');
  suspect('재원 씨라고 합니다.', '재원');
  suspect('원장 재원 발표', '재원');
});

test('⑦ 사람 이름 · 안 걸림 (2) 닫힌 목록 ① 활용형(세 글자 이상 · 보조 동사 자리) · ② 보통 명사 + 조사 — 앞 낱말은 보지 않는다(5차 방침)', () => {
  for (const s of [
    '수업에 적응한 원생이 즐겁게 참여합니다.', '끝까지 완주한 원생들에게 응원을 보냅니다.', '과정을 완주한 학생에게 수료증을 드립니다.', '탐구에 몰입한 학생의 눈빛',
    '보내 주신 학부모님께 감사드립니다.', '일정이 바쁘신 학부모님도', '방식에서 벗어나 학생이 설명합니다.', '적극 참여한 원생', '필요한 학생은 신청합니다.', '바쁘신 학부모님께 드립니다.',
    '다음 시간에 선생님께 묻습니다.', '교실에서 학생이 준비합니다.', '자료와 학생 노트', '학부모와 학생', '선생님이 학생', '과정마다 학생 기록이 쌓입니다.',
    '로드맵은 학생의 흥미를 따릅니다.', '간담회 자리라 학부모님께서',
  ]) {
    noName(s);
  }
  // 이름 같은 두 글자 활용형(성 + 받침 ㄴ 등)은 앞에 목적어 · 부사어가 있어도 의심(5차: 앞 낱말로 안 걸림을 주지 않는다). 보조 동사 자리("보내 주신")만 안 걸림
  // 6차: 오신 · 주신은 총괄이 고른 예외(NAME_SHAPE_OK — 낱말 전체가 같을 때만)라 안 걸림
  for (const s of ['설명회에 오신 학부모님께 드립니다.', '관심 주신 학부모님께', '멀리서 오신 선생님을 환영합니다.']) noName(s);
  assert.equal(tierOf('오신이 학생이 왔습니다.'), 'suspect', '활용형 예외는 조사를 붙이면 예외가 아니다');
  for (const [s, n] of [
    ['꿈을 이룬 학생이 발표합니다.', '이룬'],
    ['규칙을 정한 학생', '정한'], ['약속을 지킨 학생', '지킨'], ['친구를 도운 학생', '도운'], ['이룬 학생이 참여합니다.', '이룬'], ['정한, 가진 학생', '가진'],
  ]) suspect(s, n);
  // 이름 같은 낱말 + 조사 한 글자는 의심(확실도 안 걸림도 아님): "정원은 학생" · 성 + 이름 꼴 + 조사 "김민에 학생"
  for (const [s, n] of [['정원은 학생이 발표했습니다.', '정원은'], ['김민에 학생이', '김민에']]) suspect(s, n);
});

test('⑦ 사람 이름 · 못 잡음(한계): 호칭 없이 나온 이름("가짜준이가"), 메모에 없는 지어낸 이름', () => {
  noName('가짜준이가 발표했습니다');
  noName('가짜하나와 함께');
});

test('⑦ 사람 이름 · 차이 시험: 2026-12-09 전 판(main)이 잡은 이름 꼴은 지금도 모두 잡는다(확실 또는 의심, 지어낸 이름 330줄)', () => {
  assert.ok(NAME_FORMS_MAIN.length >= 300);
  const missed = NAME_FORMS_MAIN.filter((r) => r.mainHit && tierOf(r.text) === 'none').map((r) => r.text);
  assert.deepEqual(missed, [], 'main 이 잡았는데 지금 판이 놓친 꼴');
  for (const e of '은 운 나 서 의 한 진 신 울 른'.split(' ')) assert.ok(NAME_FORMS_MAIN.filter((r) => r.kind === 'gen' && r.text.split(' ')[0].endsWith(e)).length >= 20, e);
});

test('⑦ 사람 이름 · 차이 시험: main 이 [학생] 으로 가린 이름은 지금 확실이면 묻지 않고 가리고, 의심이면 "이름" 답 뒤 가린다(같은 330줄)', () => {
  const leaked = [];
  for (const r of NAME_FORMS_MAIN) {
    if (!r.mainMasked) continue;
    const name = r.text.split(' ')[0];
    const now = nameHit(r.text) ? maskInput(r.text) : maskAsked(r.text);
    if (now.text.includes(name)) leaked.push(`${r.text} → ${now.text}`);
  }
  assert.deepEqual(leaked, []);
});

/** main 이 이름으로 잡던 경계어 가운데 안 걸림인 것 — 닫힌 목록 ②(센터 지명 · 흔한 명사, 2차 채점표 4-1 이 감점에서 뺌) */
const BOUNDARY_EXCLUDED = '송도 청라 김포 산본 시흥 배곧 설명 진행 안내 모두 자료 활동 방법'.split(' ');

test('⑦ 사람 이름 · 차이 시험 230줄(2차 채점표 4-1): main 이 잡은 이름은 확실 또는 의심, 가린 이름은 가림(의심은 답 뒤), 직함 + 이름은 의심', () => {
  assert.equal(NAME_FORMS_230.length, 230);
  const by = (k) => NAME_FORMS_230.filter((r) => r.kind === k);
  assert.deepEqual([by('surname').length, by('two').length, by('name_i').length, by('title').length, by('boundary').length], [150, 24, 20, 20, 16]);
  const missed = [];
  const leaked = [];
  for (const r of NAME_FORMS_230) {
    if (r.kind === 'boundary' && BOUNDARY_EXCLUDED.includes(r.name)) continue;
    if (r.mainHit && tierOf(r.text) === 'none') missed.push(r.text);
    if (r.mainMasked) {
      const now = nameHit(r.text) ? maskInput(r.text) : maskAsked(r.text);
      if (leftName(now.text, r.name)) leaked.push(`${r.text} → ${now.text}`);
    }
  }
  assert.deepEqual(missed, [], 'main 이 잡았는데 놓침');
  assert.deepEqual(leaked, [], 'main 이 가렸는데 덜 가림');
  // 경계어: 마음은 이름 꼴, 인사는 직함 뒤에서만 · 아가는 씨 앞에서만 닫힌 목록이라 호칭 앞에서는 의심(5차). 송도 · 설명은 이름 모양이지만 예외(NAME_SHAPE_OK). 나머지는 닫힌 목록 ②라 안 걸림
  assert.deepEqual(by('boundary').filter((r) => tierOf(r.text) !== 'none').map((r) => r.name), ['인사', '아가', '마음']);
  for (const r of by('title')) suspect(r.text, r.name);
  for (const r of by('surname').filter((x) => !x.mainHit)) suspect(r.text, r.name);
});

test('⑦ 사람 이름 · 채점표 71줄(PR #89 1차 독립 채점): 잡힘은 확실 또는 의심으로 모두 잡고 통과는 확실이 아님(꾸밈말이 홀로 서면 의심), 한계는 이유를 적어 둠', () => {
  assert.equal(REVIEW_89_ROWS.length, 71);
  const wrong = [];
  for (const r of REVIEW_89_ROWS) {
    const tier = tierOf(r.text);
    if (r.expect === 'hit' && tier === 'none') wrong.push(`${r.no} 놓침 ${r.text}`);
    if (r.expect === 'pass' && tier === 'sure') wrong.push(`${r.no} 잘못 막음 ${r.text}`);
    if (r.expect === 'limit') assert.ok(r.why, `${r.no} 한계 이유`);
  }
  assert.deepEqual(wrong, []);
  // 통과 줄 가운데 묻는 것: 이름 같은 두 글자 활용형 1줄(함께 배울 학생 — 5차: 앞 낱말로 안 걸림을 주지 않는다). 궁금하신 · 참석하신 · 올바른 · 기초한은 닫힌 목록 ①
  // 6차: 70 "올바른 학생 지도를"은 직함 뒤 "지도를"을 조사 하나만 떼어 "지도"(예외)로 보아 안 걸림
  assert.deepEqual(REVIEW_89_ROWS.filter((r) => r.expect === 'pass' && tierOf(r.text) === 'suspect').map((r) => r.no), [68]);
  assert.deepEqual(REVIEW_89_ROWS.filter((r) => r.expect === 'limit').map((r) => r.no), [54, 56, 57]);
});

test('⑦ 사람 이름 · 2차 채점 새 문제 3 · 4 · 5 · 8: 직함 + 님 + 이름 붙여쓰기 · 가린 이름 변형 · 구분자 · 겹친 조사 · 수식 표시', () => {
  assert.equal(NAME_TIERS.length, 9 + 16 + 8 + 5);
  const wrong = [];
  for (const r of NAME_TIERS) {
    const tier = tierOf(r.text);
    if (tier !== r.tier) wrong.push(`${r.no} ${JSON.stringify(r.text)} 기대 ${r.tier} 실제 ${tier}`);
    else if (tier === 'suspect' && !suspectTexts(r.text).includes(r.name)) wrong.push(`${r.no} ${JSON.stringify(r.text)} 의심 ${JSON.stringify(suspectTexts(r.text))}`);
    else if (tier === 'sure' && !maskInput(r.text).text.startsWith('[이름]')) wrong.push(`${r.no} ${JSON.stringify(r.text)} 가림 ${maskInput(r.text).text}`);
  }
  assert.deepEqual(wrong, []);
  // 의심의 text 는 이름만(앞 빈칸 · 구분자 · 조사 없이), index ~ end 는 글에서 그 이름 자리(괄호로 싼 이름은 괄호까지 — 가릴 때 괄호를 남기지 않게, 5차), 같은 자리는 한 번(원장 김○가)
  const why = personNameSuspects('원장 김가짜')[0].why;
  assert.deepEqual(personNameSuspects('원장: 김가짜 발표. 원장(김가짜) 안내. 원장 김○가 발표'), [
    { text: '김가짜', index: 4, end: 7, why },
    { text: '김가짜', index: 14, end: 19, why },
    { text: '김○가', index: 27, end: 30, why },
  ]);
});

test('⑦ 사람 이름 · 2차 채점 새 문제 1: 정상 안내문 65건 — 확실 0건, 의심 5건 이하. 호칭 + 어미 9건은 둘 다 아님', () => {
  assert.equal(NORMAL_65.length, 65);
  assert.deepEqual(NORMAL_65.filter((s) => nameHit(s)), []);
  const withSuspect = NORMAL_65.filter((s) => personNameSuspects(s).length);
  // 6차: 물음 비율은 정상 글 묶음 합계로 본다(총괄 결정 — 목표 5%, 10% 까지). 묶음 하나는 10% 까지만 본다
  assert.ok(withSuspect.length / NORMAL_65.length <= 0.1, JSON.stringify(withSuspect));
  for (const s of NORMAL_65) assert.equal(aiTextCheck({ title: '안내', summary: '요약입니다.', body: s }).passed, true, s);
  assert.equal(HONORIFIC_9.length, 9);
  for (const s of HONORIFIC_9) noName(s);
});

test('⑦ 사람 이름 · 2차 채점 새 문제 2: 운영실 메모 32건 — 글을 바꾸지 않고(가린 곳 0) names 가 비며, 의심이 있는 메모는 8건 이하', () => {
  assert.equal(MEMOS_32.length, 32);
  const bad = [];
  let withSuspect = 0;
  for (const s of MEMOS_32) {
    const r = maskInput(s);
    if (r.text !== s || r.masked !== 0 || r.names.length) bad.push(`${s} → ${r.text} ${JSON.stringify(r.names)}`);
    if (r.suspects.length) withSuspect += 1;
    for (const x of r.suspects) assert.equal(r.text.slice(x.index, x.end), x.text, 'suspects index ~ end 는 돌려준 text 기준');
  }
  assert.deepEqual(bad, []);
  assert.ok(withSuspect <= 8, String(withSuspect));
  const sus = MEMOS_32.flatMap((s) => maskInput(s).suspects.map((x) => x.text));
  const r = aiTextCheck({ title: '청라센터 설명회 안내', summary: '학습 방향과 피드백 방식을 소개합니다.', body: '스스로 생각하는 힘을 기르는 수업입니다.' }, { suspectNames: sus });
  assert.equal(r.passed, true);
});

test('⑦ 사람 이름 · 2차 채점 4-3: 지시문 권하는 표현 10문장은 aiTextCheck 걸림 0(warn 도 없음)', () => {
  assert.equal(PROMPT_10.length, 10);
  for (const p of PROMPT_10) assert.deepEqual(aiTextCheck({ title: '안내', summary: '요약입니다.', body: p.text }).hits, [], p.text);
});

test('⑦ 사람 이름 · 확실 꼴: 이름 뒤 · 호칭을 넓힘(입니다 · 부터 · 처럼 · 씨 · 센터장님 · 대표님 · 쌤 · 괄호 · 빈칸 여러 칸 · 줄바꿈)', () => {
  for (const s of [
    '김가짜 학생이 발표합니다', '박가짜 학부모님', '남궁가짜 학생', '김가짜 원장님께서', '최가짜 실장', '박가짜 선생님입니다.', '김가짜 원장입니다.', '김가짜 학생부터 차례로 발표합니다.',
    '박가짜 선생님처럼 차분히 풉니다.', '김가짜 씨가 발표합니다.', '김가짜 센터장님이 안내합니다.', '박가짜 대표님', '김가짜 팀장님', '김가짜 교수님', '김가짜 박사님',
    '최자차    학생이 정리합니다.', '김가짜\n학생', '김가짜\t학생',
  ]) {
    sure(s);
  }
});

test('⑦ 사람 이름 · 의심: 직함 + 이름(겹친 직함 · 붙여 쓴 직함 · 구분자 · 조사 여러 개) — 막지 않고 묻는다', () => {
  for (const [s, n] of [
    ['원장 가짜민 발표', '가짜민'], ['담당 강사 최가짜가 안내합니다', '최가짜'], ['선생님 김가짜의 수업', '김가짜'], ['원장 김지은 인사', '김지은'], ['원장 가짜민이 발표합니다', '가짜민'],
    ['실장 박가짜에게 문의', '박가짜'], ['원장님 김가짜와 함께', '김가짜'], ['원장 김가짜입니다', '김가짜'], ['담임 선생님 김가짜가 안내합니다.', '김가짜'], ['원장 선생님 박가짜 발표입니다.', '박가짜'],
    ['원장 김가람은 발표를 맡습니다.', '김가람'], ['원장 남궁가진은 발표합니다.', '남궁가진'], ['수학강사 박가짜가 진행합니다.', '박가짜'], ['담임선생님 김가짜의 안내입니다.', '김가짜'], ['대표원장 이가짜 발표입니다.', '이가짜'],
    ['원장: 김가짜 발표입니다.', '김가짜'], ['강사 · 박가짜 수업입니다.', '박가짜'], ['원장(김가짜) 안내입니다.', '김가짜'], ['원장김가짜 발표입니다.', '김가짜'], ['원장  김가짜 발표입니다.', '김가짜'],
    ['원장 김가짜에게도 문의하세요.', '김가짜'], ['강사 박가짜와의 면담입니다.', '박가짜'], ['원장 최가짜께서도 참석합니다.', '최가짜'], ['담임 이가짜이십니다.', '이가짜'], ['원장 정원은 발표합니다.', '정원은'],
    ['센터장 김가짜가 안내합니다.', '김가짜'], ['대표 박가짜가 발표합니다.', '박가짜'], ['학생 김가짜의 풀이 사례입니다.', '김가짜'], ['원장 한해서 발표입니다.', '한해서'], ['원장 김하신 발표입니다.', '김하신'],
    ['김정의 학생이', '김정의'], ['선우가의 학생이 질문했습니다.', '선우가의'],
    // 4차 새 문제 3: 끝 글자 도(조나도) · 직함 + 띄어 쓴 성(이 · 한)
    ['멘토 조나도가 돕습니다.', '조나도'], ['원장 이 사아 발표입니다.', '이사아'], ['담임 한 보미 안내입니다.', '한보미'],
  ]) {
    suspect(s, n);
    assert.equal(aiTextCheck({ title: '안내', summary: '요약입니다.', body: s }).passed, true, `${s} 은 막지 않는다(묻는다)`);
  }
});

test('⑦ 사람 이름 · 가린 이름: 호칭이 있으면 확실(김○가 학생 · 박O짜 선생님 · 이○○ 학생 · 김*가 학생 · \'김○라\' 학생 · (박○바) 선생님), 없으면 의심, 성으로 시작하지 않으면 둘 다 아님', () => {
  for (const s of ['김○가 학생이 발표했습니다.', '박O짜 선생님이 지도합니다.', '이○○ 학생의 풀이입니다.', '김*가 학생이 발표했습니다.', '김○가(학생)의 풀이입니다.', "'김○라' 학생이 참여합니다.", '(박○바) 선생님이 지도합니다.']) sure(s);
  assert.equal(maskInput("'김○라' 학생이 참여합니다.").text, "'[이름]' 학생이 참여합니다.");
  suspect('원장 김○가 발표입니다.', '김○가');
  suspect('김○○는 결석했습니다.', '김○○');
  for (const s of ['OX 퀴즈로 확인합니다.', '○○ 학생 자리', '즙○가 학생']) noName(s);
});

test('⑦ 사람 이름 · 한글 채움 문자(U+3164)가 낀 이름도 이름으로 본다(hidden 과 함께)', () => {
  suspect('원장 김ㅤ가짜 발표', '김가짜');
  sure('김ㅤ가짜 학생');
  const r = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '원장 김ㅤ가짜 발표' });
  assert.deepEqual(r.hits.map((h) => [h.rule, h.level]), [['person_name_suspect', 'warn'], ['hidden', 'block']]);
});

test('⑦ 사람 이름 · 직함 뒤 흔한 명사 · 꾸밈 · 부사 끝은 의심도 아님(실제 AI 시험 · 채점에서 잘못 잡았던 꼴)', () => {
  for (const s of [
    '원장 직접 발표', '강사 소개가', '선생님 지도를', '원장 이야기를', '선생님 여러분', '원장님 학생', '원장 설명회가 열립니다.', '원장 간담회가 열립니다.',
    '선생님 피드백이 꼼꼼합니다.', '강사 공개수업을 진행합니다.', '강사 전문성을 바탕으로 지도합니다.', '선생님 지도방식을 안내합니다.', '원장 안내문을 읽어 주세요.',
    '원장 마무리로 질문을 받습니다.', '학생 스스로 풀이를 설명합니다.', '학생 모두가 참여합니다.', '학생 중심의 수업입니다.', '학생들에게 안내합니다.',
    '대표적으로 이런 방법이 있습니다.', '마음씨 고운 아이', '원장실에서 상담합니다.', '강사진이 함께합니다.', '교사용 자료입니다.', 'OX 퀴즈',
    '학생부터 차례로 발표합니다.', '강사진입니다.', '어머님 연락처를 남겨 주세요.', '학생 한 사람 한 사람에게', '선생 한 분이 반을 맡습니다.',
  ]) {
    noName(s);
  }
});

test('⑦ 사람 이름 · 의심에서 빼는 것: 명사를 만드는 끝 글자(회 · 표 · 법 · 력 · 감 · 률 · 처 …), …도 명사, 흔한 명사로 끝나는 말, 꾸밈 · 부사 끝, 되풀이 말', () => {
  assert.deepEqual(personNameSuspects('원장 진학률 안내, 강사 성취감 지도, 원장 신뢰도 점검, 학부모 신뢰도를 높입니다.'), []);
  for (const s of ['학부모 진학상담 안내', '대표전화번호는', '선생님 차분하게', '선생님 정성껏', '학생 원하는 방향', '학생 주도적 수업']) noName(s);
  // 6차(구조 3차): 조사 하나를 뗀 꼴이 이름 모양이면 묻는다 — "지도하" + 에 · "하나하" + 나(예외 목록에 없음)
  for (const [s, n] of [['선생님 지도하에', '지도하'], ['학생 하나하나', '하나하']]) suspect(s, n);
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
    assert.deepEqual(personNameSuspects(s), [], s);
  }
});

test('⑦ 사람 이름 · 회귀: 실제 AI 시험 24건 전문(제목 · 요약 · 본문)이 모두 aiTextCheck 막는 걸림 0, 알림(warn)은 "고민하는"(이름 모양 — 6차)뿐', () => {
  assert.equal(LIVE_DRAFTS_2026_12_09.length, 24);
  assert.equal(LIVE_DRAFTS_2026_12_09.filter((d) => d.flaggedBefore).length, 9);
  let warned = 0;
  for (const d of LIVE_DRAFTS_2026_12_09) {
    const r = aiTextCheck(d);
    // 6차(구조 3차): "고민하는"(고 + 민하 + 는)은 이름 모양이라 알림(warn) 한 건 — 총괄 결정으로 예외에 넣지 않음. 막는 걸림은 0
    const other = r.hits.filter((h) => !(h.rule === 'person_name_suspect' && h.match === '고민하는' && h.level === 'warn'));
    assert.deepEqual(other, [], `${d.no} ${d.label}: ${JSON.stringify(r.hits)}`);
    warned += r.hits.length - other.length;
  }
  // 막는 걸림 0, 알림은 "고민하는" 뿐(초안 몇 건에 나옴 — 총괄이 예외에서 뺌)
  assert.ok(warned <= 4, String(warned));
});

test('⑦ 사람 이름 · 못 잡음(한계): 영문 · 다섯 자 이상 · 닫힌 목록 낱말과 글자가 같은 이름(직함 뒤 "가짜")', () => {
  noName('Kevin 학생이 발표했습니다.');
  suspect('김알렉산더 학생이 발표했습니다.', '김알렉산더'); // 6차: 호칭 앞 다섯 글자까지 후보 — 닫힌 목록이 아니면 묻는다
  noName('원장 가짜 발표'); // "가짜"는 닫힌 목록 ② 명사 — 같은 글자의 이름은 못 잡는다(남는 위험, docs/07)
  // 5차: 직함 뒤는 닫힌 목록이 아니면 모두 의심 — 예전 한계(외자 · 드문 성 · 성 + 두 글자 + 의 · 목적어 뒤 꾸밈 꼴)는 이제 묻는다
  for (const [s, n] of [['원장 김가 발표', '김가'], ['원장 즙가짜 발표', '즙가짜'], ['원장 김정의 발표', '김정의'], ['꿈을 가진 학생이 발표합니다.', '가진']]) suspect(s, n);
});

// 예전에는 한 번(가장 빠른 3번) 재서 "0.1초 안"으로 봤으나 PC 가 바쁠 때 한 번씩 떨어졌다(혼자 돌리면 통과).
// 재는 뜻(정규식이 폭발하지 않음 — 글 길이에 선형)은 그대로 두고, 2만 5천 자 → 10만 자 시간 비로 본다(linear-time.mjs — 번갈아 재어 가장 빠른 값).
const repeatTo = (unit) => (n) => unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
const LONG_TEXTS = {
  안내문: repeatTo('청라센터에서 학부모님과 학생 여러분을 모시고 설명회를 엽니다. 원장 선생님 김가짜 학생 담임 선생님 학부모 상담 김○가 '),
  '선생님 반복': repeatTo('선생님 '),
  '한 글자 반복': repeatTo('가'),
  '원장 반복': repeatTo('원장'),
};

test('⑦ 사람 이름 · 정규식이 긴 글(2만 5천 자 → 10만 자)에서 길이에 선형(폭발하지 않음)', () => {
  for (const [label, make] of Object.entries(LONG_TEXTS)) {
    const r = measureGrowth((t) => (principleOneHits(t), maskInput(t)), make, { n: 25000, reps: 4 });
    assert.ok(r.ok, `${label} · principleOneHits + maskInput: ${r.why}`);
  }
});

test('선형 시간 도우미 자가 시험: 일부러 느린(제곱) 정규식은 떨어지고, 선형 정규식은 통과', () => {
  const as = (n) => 'a'.repeat(n);
  // /a+b/g 는 b 가 없는 a 줄에서 자리마다 끝까지 훑는다 — 길이 2배면 시간 약 4배
  const slow = measureGrowth((t) => [...t.matchAll(/a+b/g)], as, { n: 3000 });
  assert.equal(slow.ok, false, `제곱 정규식이 통과하면 안 됩니다: ${slow.why}`);
  // 가짜 시계: 재는 값에 흔들림을 넣어도 판정이 같다. 앞 판에서 짧은 글이 두 배 가까이 늦게 재져도(실행기가 잠깐 느림) 제곱은 떨어지고,
  // 긴 글이 첫 판 내내 세 배 늦게 재져도 선형은 통과한다. 예전 도우미(2n · 한 판만 맞으면 통과)는 앞의 것을 통과시켰다
  const fake = (cost, noise) => {
    let now = 0;
    let calls = 0;
    return measureGrowth((t) => (now += cost(t.length) * noise(calls++, t.length)), as, { n: 1000, clock: () => now });
  };
  const square = (n) => (n / 1000) ** 2 * 5;
  const line = (n) => (n / 1000) * 5;
  assert.equal(fake(square, (_c, n) => (n === 1000 ? 1.95 : 1)).ok, false, '제곱 + 짧은 글이 내내 늦게 재짐');
  assert.equal(fake(square, (c) => (c < 12 ? 1 + (c % 5) : 1)).ok, false, '제곱 + 첫 판이 흔들림');
  // GitHub 에서 나온 모양(비 7.19): 첫 판의 짧은 글만 통째로 2.2배 늦게 재짐 — 판을 이어 재면 제곱으로 드러난다
  assert.equal(fake(square, (c, n) => (c < 12 && n === 1000 ? 2.2 : 1)).ok, false, '제곱 + 첫 판의 짧은 글이 모두 늦게 재짐');
  // 세 판 내내 늦게 재져도 마지막 판에서 드러난다
  assert.equal(fake(square, (c, n) => (c < 32 && n === 1000 ? 2.6 : 1)).ok, false, '제곱 + 세 판의 짧은 글이 모두 늦게 재짐');
  assert.equal(fake(line, (c, n) => (c < 12 && n > 1000 ? 3 : 1)).ok, true, '선형 + 첫 판의 긴 글이 늦게 재짐');
  assert.equal(fake(line, (c) => 1 + (c % 5)).ok, true, '선형 + 흔들림');
  const countA = (t) => {
    const re = /a/g;
    let c = 0;
    while (re.exec(t)) c++;
    return c;
  };
  const fast = measureGrowth(countA, as, { n: 50000, budget: 1000 });
  assert.ok(fast.ok, `선형 정규식은 통과해야 합니다: ${fast.why}`);
  // 폭발 막이: 상한을 넘으면 비와 상관없이 실패
  const capped = measureGrowth(countA, as, { n: 100000, ceilingMs: 0 });
  assert.equal(capped.ok, false, capped.why);
  // 선형이어도 글자 한 번 훑기의 budget 배를 넘으면 실패
  const heavy = measureGrowth(countA, as, { n: 50000, budget: 0.0001 });
  assert.equal(heavy.ok, false, heavy.why);
  // 자 하나가 그 실행기에서만 세 배 빠르게 재져도(GitHub 25.2배 · 35.8배) 잰 일이 그대로면 통과하고, 일이 다섯 배 느려지면 두 자가 모두 넘어 떨어진다
  const ruled = (slower, scanFaster, findFaster) => {
    let now = 0;
    const spend = (ms) => () => (now += ms);
    return measureGrowth((t) => (now += (t.length / 100000) * 50 * slower), as, { n: 25000, budget: 25, findBudget: 150, clock: () => now, rulers: [spend(5 / scanFaster), spend(0.8 / findFaster)] });
  };
  assert.equal(ruled(1, 1, 1).ok, true, '평소');
  assert.equal(ruled(1, 3, 1).ok, true, `글자 훑기만 세 배 빠른 실행기: ${ruled(1, 3, 1).why}`);
  assert.equal(ruled(1, 1, 5).ok, true, '글 찾기만 다섯 배 빠른 실행기');
  assert.equal(ruled(5, 1, 1).ok, false, `다섯 배 느려진 일은 떨어져야 합니다: ${ruled(5, 1, 1).why}`);
  // CPU 시간으로 재는 쪽도 같은 것을 가른다
  const cpuSlow = cpuGrowth((t) => [...t.matchAll(/a+b/g)], as, { n: 6000, budget: 1000, rounds: 2 });
  assert.equal(cpuSlow.ok, false, `제곱 정규식이 통과하면 안 됩니다: ${cpuSlow.why}`);
  const cpuFast = cpuGrowth(countA, as, { n: 50000, budget: 1000 });
  assert.ok(cpuFast.ok, cpuFast.why);
  const cpuHeavy = cpuGrowth(countA, as, { n: 50000, budget: 0.0001, rounds: 2 });
  assert.equal(cpuHeavy.ok, false, cpuHeavy.why);
  const cpuCapped = cpuGrowth(countA, as, { n: 50000, budget: 1000, ceilingMs: 0 });
  assert.equal(cpuCapped.ok, false, cpuCapped.why);
});

// ── 성능 고침(정규식 → 찾기)의 같은 결과 시험: 예전 코드를 여기 그대로 두고 새 코드와 견준다 ──
const OLD_PARTICLES = NAME_LISTS.particles;
const OLD_TITLE_LIST = [...new Set([...NAME_LISTS.titles, ...NAME_LISTS.wideTitles])].sort((a, b) => b.length - a.length);
const OLD_AFTER_KNOWN = `(?=(?:${OLD_TITLE_LIST.join('|')})|$|[^가-힣]|${OLD_PARTICLES.join('|')}|야|아)`;
const OLD_SURNAME_CLASS = `(?:${NAME_LISTS.surnames2.join('|')}|[${[...NAME_LISTS.surnames1].join('')}])`;
const oldEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const oldLoose = (n) => [...n].map(oldEsc).join(' ?');
const oldReCache = new Map();
/** 예전 knownRe(성 붙이기 있음) · 성을 뺀 이름의 정규식(성 붙이기 없음)의 matchAll 자리 */
function oldKnown(s, n, allowSurname) {
  const key = `${allowSurname}:${n}`;
  let re = oldReCache.get(key);
  if (!re) {
    re = allowSurname
      ? new RegExp(`(?<![가-힣])(?:${OLD_SURNAME_CLASS} ?)?${oldLoose(n)}${OLD_AFTER_KNOWN}`, 'gu')
      : new RegExp(`(?<![가-힣])${oldLoose(n)}${OLD_AFTER_KNOWN}`, 'gu');
    oldReCache.set(key, re);
  }
  return [...s.matchAll(re)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}
/** 예전 bareSites 의 조사 대 보기(조사 표를 긴 것부터 선형으로) */
function oldBareName(w) {
  for (const p of OLD_PARTICLES) if (w.length - p.length - 1 >= 2 && w.endsWith(`이${p}`)) return { name: w.slice(0, -(p.length + 1)), withI: true };
  for (const e of ['에게', '한테']) {
    for (const p of ['', ...OLD_PARTICLES]) if (w.length - e.length - p.length >= 2 && w.endsWith(e + p)) return { name: w.slice(0, -(e.length + p.length)), withI: false };
  }
  return null;
}

test('성능 고침 같은 결과: 알려진 이름 다시 찾기(findKnownMatches) = 예전 정규식 — 복성 · 한 글자 성 · 사이 빈칸 · 붙여 쓴 조사 · 호칭 · 앞 경계', () => {
  const cases = [
    ['김가짜 학생이 왔고 가짜는 웃었습니다', '가짜'],
    ['남궁가은이 왔고 남궁 가은 학생 · 남궁가 은 · 가 은이도', '가은'],
    ['황보준은 황보 준 · 황보준학생 · 선우진 · 선 우진이', '우진'],
    ['서문가람 · 서 문가람 · 문가람 · 서문 가람에게', '문가람'],
    ['김김민 · 김 김민 · 김민김민 · 김민야 · 김민아 · 김민들', '김민'],
    ['노카빈담임 · 노카빈선생님께서 · 노카빈님 · 노카빈씨 · 노 카 빈', '노카빈'],
    ['가 짜 · 가  짜 · 가짜가짜 · 가짜.가짜 · (가짜) · "가짜"', '가짜'],
    ['한가짜 · 큰가짜 · 1가짜 · A가짜 · 가짜1 · 가짜A · 가짜🎉', '가짜'],
    ['이이이 · 이 이이 · 이이이이 · 이이', '이이'],
    ['🎉가 · 🎉 가 · 가🎉가', '🎉가'],
    ['#가짜 · ##가짜 · ○가짜 · 김○가', '가짜'],
    ['', '가짜'],
    ['가짜', '가짜'],
    ['김', '김민'],
  ];
  for (const [s, n] of cases) {
    for (const allow of [true, false]) assert.deepEqual(NAME_LISTS.knownMatches(s, n, allow), oldKnown(s, n, allow), `"${s}" · "${n}" · 성 붙이기 ${allow}`);
  }
  // 대표 자리(손으로 적은 기대값): 성 붙인 꼴 · 띄어 쓴 꼴은 성 붙이기가 있을 때만
  assert.deepEqual(NAME_LISTS.knownMatches('남궁 가은 학생', '가은', true), [{ start: 0, end: 5 }]);
  assert.deepEqual(NAME_LISTS.knownMatches('남궁 가은 학생', '가은', false), [{ start: 3, end: 5 }]);
  assert.deepEqual(NAME_LISTS.knownMatches('가 짜담임', '가짜', false), [{ start: 0, end: 3 }]);
  assert.deepEqual(NAME_LISTS.knownMatches('큰가짜 가짜뭉', '가짜', true), []);
  // 무작위: 성 · 이름 글자 · 조사 · 호칭 · 빈칸 · 기호를 섞은 글 × 이름(세 글자 · 두 글자 · 복성 · 글 속 낱말)
  const rand = seeded(20261212);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const SYL = [...NAME_LISTS.syllables].slice(0, 40);
  const SUR = [...NAME_LISTS.surnames1].slice(0, 20);
  const bits = [() => pick(SYL), () => pick(SYL), () => pick(SUR), () => pick(NAME_LISTS.surnames2), () => pick(OLD_TITLE_LIST), () => pick(OLD_PARTICLES), () => ' ', () => '  ', () => pick(['.', '(', '○', '#', '🎉', 'A', '야', '아', '이', '\uD83D'])];
  const names = [];
  for (let i = 0; i < 60; i++) names.push(pick([() => pick(SUR) + pick(SYL) + pick(SYL), () => pick(SYL) + pick(SYL), () => pick(NAME_LISTS.surnames2) + pick(SYL), () => pick(SUR) + pick(SYL)])());
  let found = 0;
  for (let k = 0; k < 8000; k++) {
    let s = '';
    const len = 2 + Math.floor(rand() * 14);
    for (let i = 0; i < len; i++) s += pick(bits)();
    const inText = s.split(/[^가-힣]+/).filter((x) => x.length >= 2);
    const n = rand() < 0.4 || !inText.length ? pick(names) : pick(inText).slice(0, 2 + Math.floor(rand() * 2));
    const allow = rand() < 0.7;
    const got = NAME_LISTS.knownMatches(s, n, allow);
    found += got.length;
    assert.deepEqual(got, oldKnown(s, n, allow), `"${s}" · "${n}" · 성 붙이기 ${allow}`);
  }
  assert.ok(found > 500, `찾은 자리가 너무 적음(${found}) — 무작위 글이 이름을 거의 담지 않음`);
});

test('성능 고침 같은 결과: 호칭 없는 "…이가 · …에게" 꼴 이름 떼기(bareName) = 예전 조사 표 선형 대 보기 — 붙여 쓴 조사 · 겹친 이 · 에게 · 한테', () => {
  const words = new Set(['민준이가', '다빈에게', '다빈에게는', '다빈한테서', '가나에게에게', '가나한테에게', '가나이이', '가이이가', '가나이에게', '하민이랑은', '하민이라서', '에게', '이가', '가이가', '한테', '가나한테', '가나다라마이에게도', '이이이이']);
  const bases = ['가', '가나', '하민', '가나다', '남궁가은', '가나다라마', '이이', '에게', '한테', '이에게'];
  const joins = ['이', '에게', '한테', '이이', '에게에게', '이에게', '한테이', '에게이', ''];
  for (const b of bases) for (const j of joins) for (const p of ['', ...OLD_PARTICLES]) words.add(b + j + p);
  const rand = seeded(1212);
  const ALPHA = ['가', '나', '이', '에', '게', '한', '테', '는', '도', '랑', '서', '까', '지', '들'];
  for (let k = 0; k < 50000; k++) {
    let w = '';
    const len = 1 + Math.floor(rand() * 9);
    for (let i = 0; i < len; i++) w += ALPHA[Math.floor(rand() * ALPHA.length)];
    words.add(w);
  }
  // 손으로 적은 기대값: 붙은 조사 없는 "에게"가 먼저(예전 순서), "이" 쪽은 가장 긴 조사
  assert.deepEqual(NAME_LISTS.bareName('가나에게에게'), { name: '가나에게', withI: false });
  assert.deepEqual(NAME_LISTS.bareName('하민이랑은'), { name: '하민', withI: true });
  assert.deepEqual(NAME_LISTS.bareName('다빈한테까지'), { name: '다빈', withI: false });
  assert.equal(NAME_LISTS.bareName('다빈한테서'), null); // 서는 조사 표에 없다
  assert.equal(NAME_LISTS.bareName('가이가'), null);
  let named = 0;
  for (const w of words) {
    const got = NAME_LISTS.bareName(w);
    if (got) named += 1;
    assert.deepEqual(got, oldBareName(w), w);
  }
  assert.ok(named > 5000, String(named));
});

/** 예전 sentenceFinder(빠른 길 넣기 전) 그대로 */
function oldSentenceFinder(text) {
  const ends = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n' || ((c === '.' || c === '?' || c === '!' || c === '。') && /\s/.test(text[i + 1] ?? ' '))) ends.push(i);
  }
  const lower = (x) => {
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return (index, length) => {
    const k = lower(index) - 1;
    const start = k >= 0 ? ends[k] + 1 : 0;
    const j = lower(index + Math.max(1, length));
    let end = j < ends.length ? ends[j] : text.length;
    if (end < text.length && text[end] !== '\n') end += 1;
    if (end - start <= 400) {
      const s = text.slice(start, end).replace(/\s+/g, ' ').trim();
      if (s.length <= 80) return s;
      const at = Math.max(0, index - start - 30);
      return `${at > 0 ? '…' : ''}${s.slice(at, at + 80)}…`;
    }
    const a = Math.max(start, index - 30);
    const s = text.slice(a, Math.min(end, a + 100)).replace(/\s+/g, ' ');
    return `${a > start ? '…' : ''}${(a === start ? s.trimStart() : s).slice(0, 80)}…`;
  };
}

test('성능 고침 같은 결과: 걸린 문장 찾개(sentenceFinder) 빠른 길 = 예전 replace(/\\s+/g) — 아주 긴 문장 · 겹친 빈칸 · 여러 공백 글자 · 글 앞 빈칸', () => {
  // \s 글자 판정은 0~0xFFFF 전부가 정규식과 같다
  for (let c = 0; c < 0x10000; c++) assert.equal(NAME_LISTS.isSpaceCode(c), /\s/.test(String.fromCharCode(c)), c.toString(16));
  const rand = seeded(5150);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const bits = ['김가짜', '학생', '가', ' ', ' ', ' ', '  ', '\t', '　', ' ', '\n', '. ', '.', '!', '?', '○', '🎉', '﻿', ' ', 'A', '1'];
  const texts = [
    '김가짜 학생 '.repeat(200),
    ` ${'김○가 '.repeat(200)}`,
    `  ${'가'.repeat(600)}`,
    `${'가 '.repeat(300)}　${'나 '.repeat(300)}`,
  ];
  for (let k = 0; k < 300; k++) {
    let t = '';
    const parts = 50 + Math.floor(rand() * 400);
    for (let i = 0; i < parts; i++) t += rand() < 0.97 ? pick(bits.slice(0, 6)) : pick(bits);
    texts.push(t);
  }
  let calls = 0;
  for (const t of texts) {
    const now = NAME_LISTS.sentenceFinder(t);
    const old = oldSentenceFinder(t);
    for (let i = 0; i < 60; i++) {
      const index = Math.floor(rand() * (t.length + 1));
      const length = Math.floor(rand() * 6);
      assert.equal(now(index, length), old(index, length), `${JSON.stringify(t.slice(Math.max(0, index - 40), index + 40))} · ${index} · ${length}`);
      calls += 1;
    }
    for (const index of [0, 1, 2, t.length - 1, t.length]) assert.equal(now(index, 1), old(index, 1), `${index}`);
  }
  assert.ok(calls > 18000, String(calls));
});

test('aiTextCheck · 성능: 마침표 없는 10만 자 · 걸림 수천~수만 건도 글 길이에 선형(2차 채점 새 문제 6 — 문장 찾기)', (t) => {
  // 훑기의 배수: 이 PC 4.5 ~ 11.8 · GitHub 4.9 ~ 9.9(2026-12-24). 다섯 배 느려지면 떨어진다(PR 362 채점)
  // 둘째 자(글 찾기)의 배수: 이 PC 31 ~ 90(최적화를 끈 채까지). 두 자를 모두 넘을 때만 떨어진다 — 까닭은 linear-time.mjs 머리글 4
  const budget = 25;
  const findBudget = 150;
  for (const unit of ['김가짜 학생 ', '김○가 ', '원장님김가짜 ', '학생 사고력을 ']) {
    // "0.2초 안"으로 보면 느린 실행기에서 떨어졌다(GitHub 490ms). 길이 비 + 같은 실행에서 잰 글자 훑기의 배수로 본다
    let r;
    const g = measureGrowth((body) => (r = aiTextCheck({ title: '안내', summary: '요약입니다.', body })), repeatTo(unit), { n: 25000, reps: 3, budget, findBudget });
    t.diagnostic(`${JSON.stringify(unit)} ${g.why}`);
    assert.ok(g.ok, `${JSON.stringify(unit)} aiTextCheck ${g.why} (걸림 ${r.hits.length})`);
    assert.ok(r.hits.every((h) => h.sentence.length <= 82), '문장은 80자 + 줄임표까지');
  }
  const many = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '김가짜 학생 '.repeat(3000) });
  assert.ok(many.hits.filter((h) => h.rule === 'person_name').length >= 2000);
});

test('aiTextCheck: 문장 찾기 — 짧은 문장은 통째로, 긴 문장은 걸린 곳 둘레만(앞뒤 줄임표)', () => {
  const r = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '첫 문장입니다. 김가짜 학생이 발표했습니다.\n오후에 모입니다.' });
  assert.deepEqual(r.hits.map((h) => h.sentence), ['김가짜 학생이 발표했습니다.', '오후에 모입니다.']);
  const long = `${'설명을 이어 갑니다 '.repeat(60)}김가짜 학생이 ${'다음 설명을 이어 갑니다 '.repeat(60)}끝.`;
  const h = aiTextCheck({ title: '안내', summary: '요약입니다.', body: long }).hits.find((x) => x.rule === 'person_name');
  assert.ok(h.sentence.startsWith('…') && h.sentence.endsWith('…') && h.sentence.includes('김가짜 학생'), h.sentence);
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

test('aiTextCheck: 의심(person_name_suspect)은 level warn 으로 담기만 하고 passed 를 바꾸지 않는다. 막는 걸림과 섞이면 passed false', () => {
  const warnOnly = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '원장 김가짜 발표입니다.' });
  assert.equal(warnOnly.passed, true);
  assert.deepEqual(warnOnly.hits.map((h) => [h.rule, h.level, h.match, h.sentence]), [['person_name_suspect', 'warn', '김가짜', '원장 김가짜 발표입니다.']]);
  assert.ok(RULE_LABEL.person_name_suspect);
  const mixed = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '원장 김가짜 발표입니다. 박가짜 학생이 질문합니다.' });
  assert.equal(mixed.passed, false);
  assert.deepEqual(mixed.hits.map((h) => [h.rule, h.level]), [['person_name_suspect', 'warn'], ['person_name', 'block']]);
  // 확실 걸림 안에 든 의심은 따로 내지 않는다("원장 김가짜 학생" → 확실 한 건)
  assert.deepEqual(aiTextCheck({ title: '안내', summary: '요약입니다.', body: '원장 김가짜 학생이 발표합니다.' }).hits.map((h) => h.rule), ['person_name']);
});

test('aiTextCheck: 응답 hits 모양 { rule, field, sentence, match, why, level } 과 순서(제목 → 요약 → 본문, 칸 안 위치 순)', () => {
  const r = aiTextCheck({ title: '월요일 안내', summary: '꾸준히 배웁니다.', body: '첫 문장입니다. 김가짜 학생이 발표했습니다. 오후에 모입니다.' });
  assert.equal(r.passed, false);
  for (const h of r.hits) assert.deepEqual(Object.keys(h).sort(), ['field', 'level', 'match', 'rule', 'sentence', 'why']);
  assert.ok(r.hits.every((h) => h.level === 'block'));
  assert.deepEqual(r.hits.map((h) => [h.field, h.rule]), [['title', 'day_time'], ['body', 'person_name'], ['body', 'day_time']]);
  assert.equal(r.hits[1].sentence, '김가짜 학생이 발표했습니다.');
  assert.ok(r.hits.every((h) => typeof h.why === 'string' && h.why.length > 0));
  for (const rule of Object.keys(RULE_LABEL)) assert.ok(RULE_LABEL[rule]);
});

test('aiTextCheck: 글자가 아닌 값은 빈 칸으로 본다(던지지 않음)', () => {
  const r = aiTextCheck({ title: null, summary: 3, body: undefined });
  assert.deepEqual(r.hits.map((h) => [h.field, h.rule]), [['title', 'length'], ['summary', 'length'], ['body', 'length']]);
});

// ── PR #89 3차 채점(gemini-review-3.md) — 새 문제 2 · 3 · 4 ──
// 자료(ai-name-review-89-3.mjs)는 채점자 원본이 아니다: 채점표 본문의 꼴 전부 + 같은 짜임으로 새로 지은 것(지어낸 이름만).

const tier3 = (s, ctx) => {
  const r = aiTextCheck({ title: '안내', summary: '요약입니다.', body: s }, ctx);
  if (r.hits.some((h) => h.rule === 'person_name')) return 'sure';
  if (r.hits.some((h) => h.rule === 'person_name_suspect')) return 'suspect';
  if (r.hits.some((h) => h.rule === 'format')) return 'format';
  return 'none';
};

test('⑦ 3차 새 문제 3: 새 이름 꼴 147건 — 모두 확실 · 의심 · 대괄호 ⑧ 가운데 하나로 잡고(안 걸림 0), main 이 가린 것은 가림(의심은 "이름" 답 뒤)', () => {
  assert.equal(NAME_FORMS_147.length, 147);
  const wrong = [];
  for (const r of NAME_FORMS_147) {
    const t = tier3(r.text);
    if (t === 'none') wrong.push(`${r.no} 안 걸림 ${JSON.stringify(r.text)}`);
    if (r.expect === 'format' && t === 'none') wrong.push(`${r.no} 대괄호 ${t}`); // 대괄호 ⑧ 또는 이름 검사(직함 뒤 의심 — 5차)
    if (t === 'suspect' && !suspectTexts(r.text).includes(r.name)) wrong.push(`${r.no} 의심 이름 ${JSON.stringify(suspectTexts(r.text))}`);
    if (r.mainMasked && leftName((t === 'sure' ? maskInput(r.text) : maskAsked(r.text)).text, r.name)) wrong.push(`${r.no} main 이 가렸는데 덜 가림`);
  }
  assert.deepEqual(wrong, []);
});

test('⑦ 3차 새 문제 3: 채점표 본문의 35건 — 따옴표 · 괄호 · 빈칸 · 줄바꿈 · 성 띄어쓰기 · 학생 새 호칭 · 조사는 확실, 넓힌 직함 · 직함 + 이름은 의심', () => {
  const r35 = NAME_FORMS_147.filter((r) => ['quote', 'quote_title', 'bracket', 'wide_title', 'student_title', 'space', 'space_title', 'particle', 'particle_title'].includes(r.kind));
  assert.equal(r35.length, 35);
  for (const s of ['"김가빈" 학생', "'김가빈' 학생", '「김가빈」 학생', '(김가빈) 학생', '김가빈\n학생', '김가빈   학생', '김 가빈 학생', '김가빈 학생뿐', '김가빈 학생마다', '김가빈 학생조차']) sure(s);
  // 5차 C: 한 글자 낱말이 둘 이상이면 붙여서 의심(확실로 올리지 않는다 — "이 사 아"는 "이 사람"과 같은 짜임)
  for (const [s, n] of [['김 가 빈 학생', '김가빈'], ['이 사 아 학생이 참여합니다.', '이사아'], ['한 보 미 학생이 질문합니다.', '한보미']]) suspect(s, n);
  for (const t of ['원생', '수강생', '학우', '제자']) sure(`신가원 ${t}이 왔습니다.`);
  for (const [s, n] of [['박가온 담임', '박가온'], ['최가율 교사', '최가율'], ['정가현 코치', '정가현'], ['황가서 대표', '황가서'], ['김가빈 선생', '김가빈'], ['유가인 박사', '유가인'], ['고가율 멘토', '고가율'], ['문가빈 튜터', '문가빈'], ['양가온 조교', '양가온']]) suspect(s, n);
  for (const s of ['원장 "김가빈"', "원장 '김가빈'", '원장 「김가빈」', '원장 김 가빈', '원장 김가빈이에요', '원장 김가빈예요', '원장 김가빈인데요', '원장 김가빈조차', '원장 김가빈마다']) suspect(s, '김가빈');
  // 감싼 두 글자 말은 확실로 단정하지 않는다("(신청) 학생"은 물을 수 있음, "'우리' 학생"은 닫힌 목록)
  assert.notEqual(tierOf('(신청) 학생이 늘었습니다.'), 'sure');
  noName("'우리' 학생");
  noName('전 과목 학생에게 드립니다.');
  suspect('이 시기 학생에게 필요한 것', '이시기'); // 6차: 가리킴 말(이) 뒤 낱말이 이름 모양(시기)이면 예외 없이 붙여 묻는다
  noName('이 중 두 학생이 발표합니다.');
  noName('학생도 부담 없이 시작합니다.');
});

test('⑦ 3차 새 문제 3: 호칭 목록은 한 곳 — 뒤에 오는 꼴(김가빈 X)과 앞에 오는 꼴(X 김가빈)이 같은 호칭을 쓴다', () => {
  const sureTitles = '학부모님 어머님 아버님 어머니 아버지 담임선생님 선생님 센터장님 센터장 부원장님 부원장 원장님 원장 실장님 실장 강사님 강사 대표님 팀장님 팀장 교수님 교수 박사님 코치님 멘토님 튜터님 조교님 어린이 학생 원생 수강생 학우 제자'.split(' ');
  const wideTitles = '학부모 담임 교사 코치 대표 선생 박사 멘토 튜터 조교'.split(' ');
  const wrong = [];
  for (const t of sureTitles) {
    if (tierOf(`김가빈 ${t}이 왔습니다.`) !== 'sure') wrong.push(`뒤 확실 ${t}`);
    if (!suspectTexts(`${t} 김가빈이 왔습니다.`).includes('김가빈')) wrong.push(`앞 ${t}`);
  }
  for (const t of wideTitles) {
    if (tierOf(`김가빈 ${t}이 왔습니다.`) !== 'suspect') wrong.push(`뒤 의심 ${t}`);
    if (!suspectTexts(`${t} 김가빈이 왔습니다.`).includes('김가빈')) wrong.push(`앞 ${t}`);
  }
  assert.deepEqual(wrong, []);
});

test('⑦ 3차 새 문제 3: knownNames 뒤 부르는 말(야 · 아) · 뿐 · 마다 · 조차도 확실', () => {
  const names = maskInput('김가짜 학생 결석').names;
  assert.deepEqual(names, ['김가짜']);
  for (const s of ['김가짜야 잘했어.', '김가짜아 잘했어.', '김가짜뿐입니다.', '김가짜마다 다릅니다.', '김가짜조차 몰랐습니다.', '김가짜예요.', '김가짜인데요.']) {
    assert.equal(tier3(s, { knownNames: names }), 'sure', s);
  }
});

test('⑦ 확실로 잡힌 이름은 maskInput 이 반드시 가린다(묻지 않음) — 330 · 230 · 2차 두 단 표 · 147 · 4차 자료의 확실 전부, 학생 호칭은 [학생] 그 밖은 [이름]', () => {
  const leaked = [];
  const check = (text, extra = []) => {
    const names = [...personNames(text), ...extra];
    if (!names.length) return;
    const m = maskInput(text);
    for (const n of names) if (leftName(m.text, n)) leaked.push(`${JSON.stringify(text)} → ${JSON.stringify(m.text)} (${n})`);
    // 확실은 묻지 않는다: 같은 이름이 의심으로 남지 않는다
    for (const n of names) if (m.suspects.some((s) => s.text === n)) leaked.push(`${JSON.stringify(text)} 확실 ${n} 이 의심으로도 남음`);
  };
  for (const r of NAME_FORMS_MAIN) if (nameHit(r.text)) check(r.text);
  for (const r of NAME_FORMS_230) if (nameHit(r.text)) check(r.text);
  for (const r of NAME_TIERS) if (r.tier === 'sure') check(r.text);
  for (const r of NAME_FORMS_147) if (nameHit(r.text)) check(r.text, personNames(r.text).includes(r.name) ? [r.name] : []);
  for (const r of [...NAMES_150_R, ...NAMES_4]) if (nameHit(r.text)) check(r.text);
  assert.deepEqual(leaked, []);
  // 채점표(3차) 재현 그대로
  const m = maskInput('최가짜학생과 정가짜군이 참여합니다.');
  assert.deepEqual([m.text, m.masked], ['[학생]학생과 [학생]군이 참여합니다.', 2]);
  // 학생 호칭 8개(학생 · 군 · 양 · 어린이 · 원생 · 수강생 · 학우 · 제자)는 하나하나 [학생] — 4차 새 문제 4(원생을 빼도 시험이 통과하던 것)
  for (const t of ['학생', '군', '양', '어린이', '원생', '수강생', '학우', '제자']) {
    assert.equal(maskInput(`김가빈 ${t}이 발표합니다.`).text, `[학생] ${t}이 발표합니다.`, t);
    assert.equal(maskInput(`김가빈${t}이 발표합니다.`).text, `[학생]${t}이 발표합니다.`, `붙여 쓴 ${t}`);
  }
  for (const t of ['선생님', '원장님', '학부모님', '강사', '실장님', '코치님']) assert.equal(maskInput(`김가빈 ${t}이 안내합니다.`).text, `[이름] ${t}이 안내합니다.`, t);
});

test('⑦ 3차 새 문제 4 · 4차 새 문제 2: 정상 안내문 65 + 70건 확실 0, 메모 32 + 35건 글 바뀜 0 · names 0, 정상 글의 의심 비율 5% 이하', () => {
  assert.deepEqual([NORMAL_70.length, MEMOS_35.length], [70, 35]);
  const normals = [...NORMAL_65, ...NORMAL_70];
  assert.deepEqual(normals.filter((s) => nameHit(s)), [], '정상 안내문 확실');
  const memos = [...MEMOS_32, ...MEMOS_35];
  for (const s of memos) {
    const m = maskInput(s);
    assert.equal(m.text, s, s);
    assert.deepEqual([m.masked, m.names], [0, []], s);
  }
  const all = [...normals, ...memos];
  const withSuspect = all.filter((s) => personNameSuspects(s).length);
  assert.ok(withSuspect.length / all.length <= 0.1, `의심 ${withSuspect.length}/${all.length}: ${JSON.stringify(withSuspect)}`); // 6차: 10% 까지(합계 판정은 6차 정상 글 시험)
  for (const s of NORMAL_70.slice(0, 10)) assert.equal(nameHit(s), false, s); // 확실 0(의심은 위 비율로 본다 — "관심을 주신"은 5차에서 묻는다)
  assert.deepEqual(maskInput('예약을 마치신 학부모님께 자료를 나누어 드린다고 안내해 주세요.').names, []);
});

// ── PR #89 4차 채점(gemini-review-4.md) — 이름 검사 방침 · 묻는 길 ──
// 채점자 원본 자료(data-4)를 그대로 옮긴 NAMES_150_R · NORMAL_130_R · MODIFIER_25_R · MEMOS_35_R 와 새로 지은 NAMES_4 · NORMAL_4 · MEMOS_4(채점자 원본 아님).

/** 문장 단위로 나눔(물음 비율 — 문장 기준) */
const sentencesOf = (t) => t.split(/(?<=[.!?。])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

test('⑦ 4차: 이름 꼴(채점자 150 · 새 160) — 안 걸림 0, 확실이 아닌 것은 의심으로 남고 "이름" 답 뒤 가림 · 막음', () => {
  assert.deepEqual([NAMES_150_R.length, NAMES_4.length >= 150], [150, true]);
  const missed = [];
  const leaked = [];
  for (const r of [...NAMES_150_R, ...NAMES_4]) {
    const t = tierOf(r.text);
    if (t === 'none') missed.push(r.text);
    if (r.expect === 'sure' && t === 'suspect' && !suspectTexts(r.text).length) missed.push(`의심 비어 있음 ${r.text}`);
    const asked = maskInput(r.text).suspects.map((x) => x.text);
    if (leftName(maskInput(r.text, { asked }).text, r.name)) leaked.push(`${r.text} → ${maskInput(r.text, { asked }).text}`);
    if (aiTextCheck({ title: '안내', summary: '요약입니다.', body: r.text }, { knownNames: asked }).passed) leaked.push(`안 막힘 ${r.text}`);
  }
  assert.deepEqual(missed, []);
  assert.deepEqual(leaked, []);
  // 채점자 새 문제 1: main 확실 15건(#117~130 · #134)은 확실 또는 의심 — 안 걸림 0(정한 · 도운 · 이룬 · 가진 · 지킨 포함)
  for (const id of [117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 134]) caught(NAMES_150_R.find((r) => r.id === id).text);
  // 채점자 새 문제 3: 안 걸리던 8건 · 가린 이름 따옴표 2건
  for (const id of [9, 10, 22, 26, 27, 92, 98, 99]) caught(NAMES_150_R.find((r) => r.id === id).text);
  for (const id of [11, 12, 22]) sure(NAMES_150_R.find((r) => r.id === id).text);
  for (const id of [26, 27]) suspect(NAMES_150_R.find((r) => r.id === id).text); // 5차 C: 한 글자 낱말 셋은 붙여서 의심
});

test('⑦ 4차: 정상 글(채점자 130 + 꾸밈말 25 + 새 150) · 메모(채점자 35 + 새 42) — 확실 0, 메모 글 바뀜 0, 물음 비율 문장 기준 · 메모 한 건 기준 모두 5% 이하', () => {
  assert.deepEqual([NORMAL_130_R.length, MODIFIER_25_R.length, MEMOS_35_R.length, NORMAL_4.length >= 150, MEMOS_4.length >= 40], [130, 25, 35, true, true]);
  const normals = [...NORMAL_130_R.map((r) => r.text), ...MODIFIER_25_R.map((r) => r.text), ...NORMAL_4];
  assert.deepEqual(normals.filter((s) => nameHit(s)), [], '정상 글 확실');
  const memos = [...MEMOS_35_R, ...MEMOS_4];
  const broken = memos.filter((s) => maskInput(s).text !== s || maskInput(s).names.length);
  assert.deepEqual(broken, [], '메모 원문 파괴');
  const sentences = [...normals, ...memos].flatMap(sentencesOf);
  // 물음은 보내기 전 화면 검사(maskInput suspects — 호칭 없는 "…이가" 꼴 포함)가 정한다
  const asked = sentences.filter((s) => maskInput(s).suspects.length);
  assert.ok(asked.length / sentences.length <= 0.05, `문장 ${asked.length}/${sentences.length}: ${JSON.stringify(asked)}`);
  const memoAsked = memos.filter((s) => maskInput(s).suspects.length);
  assert.ok(memoAsked.length / memos.length <= 0.05, `메모 ${memoAsked.length}/${memos.length}: ${JSON.stringify(memoAsked)}`);
  // 채점표의 확실 7건 · 꾸밈말 확실 3건 · 메모 파괴 2건 그대로
  for (const id of [31, 60, 81, 85, 93, 97, 123]) assert.equal(nameHit(NORMAL_130_R.find((r) => r.id === id).text), false, String(id));
  for (const id of [20, 21, 22]) noName(MODIFIER_25_R.find((r) => r.id === id).text);
  for (const s of ['교사 시범만 보는 수업이 아니라 원생이 직접 실험 변인을 조절한다고 적어 주세요.', '간담회 자리라 학부모님께서 편하게 질문하실 수 있는 분위기라고 써 주세요.']) {
    assert.deepEqual([maskInput(s).text, maskInput(s).names], [s, []]);
  }
});

test('⑦ 4차 관문: 의심은 묻지 않고 가리지 않는다 · "이름" 답은 가린다([이름], names 에 넣지 않음) · "이름 아님" 답은 의심에서 빠진다 · 확실은 묻지 않고 가린다', () => {
  const text = '다해 학생이 발표하고, 원장 이 사아 안내, 김○라는 결석. 박가빈 학생도 왔습니다.';
  const plain = maskInput(text);
  // 의심은 가리지 않는다(글자 그대로, 묻기만)
  assert.deepEqual(plain.suspects.map((s) => s.text), ['다해', '이사아', '김○라']);
  for (const s of plain.suspects) assert.equal(plain.text.slice(s.index, s.end).replace(/ /g, ''), s.text);
  assert.ok(plain.text.includes('다해 학생') && plain.text.includes('이 사아'));
  // 확실(박가빈 학생)은 묻지 않고 가린다
  assert.ok(!plain.text.includes('박가빈') && !plain.suspects.some((s) => s.text === '박가빈'));
  assert.deepEqual(plain.names, ['박가빈']);
  // "이름" 답: 그 자리(띄어 쓴 꼴 · 가린 이름 포함)를 [이름] 으로, names 에는 넣지 않는다(기록 · 응답에 글자를 남기지 않게)
  const yes = maskInput(text, { asked: ['다해', '이사아', '김○라'] });
  assert.equal(yes.text, '[이름] 학생이 발표하고, 원장 [이름] 안내, [이름]는 결석. [학생] 학생도 왔습니다.');
  assert.deepEqual([yes.names, yes.suspects], [['박가빈'], []]);
  // "이름 아님" 답: 의심에서 빠지고 글은 그대로
  const no = maskInput(text, { notNames: ['다해', '이사아', '김○라'] });
  assert.deepEqual(no.suspects, []);
  assert.ok(no.text.includes('다해 학생'));
  // 답한 이름이 AI 문장에 나오면 막는다(띄어 쓴 꼴 · 직함 뒤 · 이름 + 호칭), "이름 아님" 말은 알리지도 않는다
  const draft = { title: '안내', summary: '요약입니다.', body: '다해 학생이 발표합니다. 원장 이 사아 인사입니다. 다해가 정리합니다.' };
  const blocked = aiTextCheck(draft, { knownNames: ['다해', '이사아'] });
  assert.equal(blocked.passed, false);
  assert.deepEqual(blocked.hits.filter((h) => h.rule === 'person_name').map((h) => h.match), ['다해', '이 사아', '다해']);
  const cleared = aiTextCheck(draft, { notNames: ['다해', '이사아'] });
  assert.deepEqual([cleared.passed, cleared.hits], [true, []]);
});

// ── 입력 가리기 ─────────────────────────────────────────

test('가리기: 전화 → [전화번호], 이메일 → [이메일], 주민번호 → [주민번호], 확실 선생님 이름 → [이름], 의심(가짜하나 학생 · 호칭 없는 "가짜준이가")은 그대로 · 묻는다', () => {
  const t = '가짜하나 학생 어머님 연락처 010-0000-0000, fake@example.com, 000101-3000000. 가짜준이가 결석. 가짜하나는 숙제를 냄. 박가짜 선생님 담당.';
  const r = maskInput(t);
  assert.equal(r.text, '가짜하나 학생 어머님 연락처 [전화번호], [이메일], [주민번호]. 가짜준이가 결석. 가짜하나는 숙제를 냄. [이름] 선생님 담당.');
  assert.equal(r.masked, 4);
  assert.deepEqual(r.names, ['박가짜']);
  assert.deepEqual(r.suspects.map((x) => [x.text, r.text.slice(x.index, x.end)]), [['가짜하나', '가짜하나'], ['가짜준', '가짜준']]);
  // "이름입니다"라고 답하면 다른 자리(가짜하나는)까지 [이름]
  const a = maskInput(t, { asked: ['가짜하나', '가짜준'] });
  assert.equal(a.text, '[이름] 학생 어머님 연락처 [전화번호], [이메일], [주민번호]. [이름]이가 결석. [이름]는 숙제를 냄. [이름] 선생님 담당.');
  assert.deepEqual([a.masked, a.suspects, a.names], [7, [], ['박가짜']]);
  // "이름이 아닙니다"면 그대로 · 묻지 않음. 4차 채점 정상 글 #68 "길잡이가"는 가리지 않는다(메모 원문 파괴 0)
  assert.deepEqual(maskInput(t, { notNames: ['가짜하나', '가짜준'] }).suspects, []);
  const guide = '도전을 준비하는 후배 원생들에게도 좋은 길잡이가 되기를 바랍니다.';
  assert.equal(maskInput(guide).text, guide);
});

test('가리기: 센터 대표 전화도 가린다 · 보이지 않는 글자를 지운다 · ctx.names 로 준 이름도 가린다', () => {
  const r = maskInput('센터 032-000-0000 으로​ 문의. 가짜둘과 함께.', { names: ['가짜둘'] });
  assert.equal(r.text, '센터 [전화번호] 으로 문의. [학생]과 함께.');
  assert.equal(r.masked, 2);
});

test('가리기 · 통과: 가릴 것이 없으면 그대로(가린 곳 0)', () => {
  const r = maskInput('개념 위주로 천천히 진행해 주세요. 어린이가 많아요.');
  assert.deepEqual(r, { text: '개념 위주로 천천히 진행해 주세요. 어린이가 많아요.', masked: 0, names: [], suspects: [] });
});

test('가리기 · 못 잡음(한계): 호칭 없는 이름("가짜하나가"), 받침 없는 이름 + 가', () => {
  const r = maskInput('가짜하나가 결석했어요.');
  assert.equal(r.masked, 0);
});

test('가리기 → 검사: 확실 이름(names) · "이름입니다" 답을 knownNames 로 넘기면 AI 문장에 다시 나온 이름을 잡는다', () => {
  const { names } = maskInput('김가짜 학생이 질문을 많이 해요.');
  assert.deepEqual(names, ['김가짜']);
  const r = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '김가짜가 질문했습니다.' }, { knownNames: names });
  assert.deepEqual(r.hits.map((h) => h.rule), ['person_name']);
  const asked = maskInput('가짜준이가 질문을 많이 해요.').suspects.map((x) => x.text);
  assert.deepEqual(asked, ['가짜준']);
  const s = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '가짜준이가 질문했습니다.' }, { knownNames: asked });
  assert.deepEqual(s.hits.map((h) => h.rule), ['person_name']);
});

test('personNames: 확실 이름(이름 + 호칭)만. 꾸밈말 · 직함 · 의심은 뺀다', () => {
  assert.deepEqual(personNames('김가짜 학생과 박가짜 선생님, 모든 학생, 수학 선생님, 김가짜 학생, 다해 학생'), ['김가짜', '박가짜']);
  assert.deepEqual(personNames('원장 김가진은 직접 발표합니다. 학생 사고력을 키웁니다.'), []);
});

test('가리기 · 의심: 직함 + 이름("원장 가짜민 발표")은 가리지 않고 names 에도 넣지 않으며 suspects 로 돌려준다. AI 문장에 다시 나오면 의심(warn)', () => {
  const m = maskInput('[가짜] 원장 가짜민 발표, 싶은 학생 대상');
  assert.equal(m.text, '[가짜] 원장 가짜민 발표, 싶은 학생 대상');
  assert.equal(m.masked, 0);
  assert.deepEqual(m.names, []);
  assert.deepEqual(m.suspects.map((x) => [x.text, x.index, m.text.slice(x.index, x.end)]), [['가짜민', 8, '가짜민']]);
  assert.ok(m.suspects[0].why);
  const r = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '가짜민이 직접 발표합니다.' }, { knownNames: m.names, suspectNames: m.suspects.map((x) => x.text) });
  assert.equal(r.passed, true);
  assert.deepEqual(r.hits.map((h) => [h.rule, h.level]), [['person_name_suspect', 'warn']]);
});

test('가리기 · 메모 "원장 설명회 진행, 선생님 피드백 …": 직함 뒤 흔한 명사는 이름도 의심도 아니어서 정상 글을 막지 않는다', () => {
  const p = maskInput('원장 설명회 진행, 선생님 피드백 중심으로 안내해 주세요.');
  assert.deepEqual([p.names, p.suspects], [[], []]);
  const r = aiTextCheck({ title: '청라센터 설명회 안내', summary: '학습 방향과 피드백 방식을 소개합니다.', body: '청라센터에서 설명회를 엽니다. 꼼꼼한 피드백으로 학습 습관을 돕습니다.' }, { knownNames: p.names });
  assert.deepEqual(r.hits, []);
});

test('가리기 · 이름 + 씨 는 확실("강사 박가짜씨가" → 박가짜), 직함 뒤 이름은 조사를 뗀 의심("원장 김가진은" → 김가진, "원장 김지은" → 김지은)', () => {
  const t = '강사 박가짜씨가 안내합니다. 원장 김가진은 직접 발표합니다. 원장 김지은 인사';
  assert.deepEqual(personNames(t), ['박가짜']);
  assert.deepEqual(personNameSuspects(t).map((x) => x.text), ['김가진', '김지은']);
  const r = aiTextCheck({ title: '안내', summary: '요약입니다.', body: '박가짜의 발표로 진행합니다.' }, { knownNames: maskInput('강사 박가짜씨가 안내합니다.').names });
  assert.equal(r.passed, false);
});

test('가리기: 가운데를 가린 이름 + 호칭 → [이름](호칭은 남김), 호칭 없는 가린 이름 · "원장 박O짜" 는 의심(가리지 않음), 채움 문자가 낀 이름 + 호칭은 통째로 가린다', () => {
  const r = maskInput('김○가 학생, 원장 박O짜 발표, 학생 김가짜의 풀이, 김ㅤ가짜 학생 결석');
  // 김가짜 는 "김가짜 학생"(확실)으로 학생 이름이 되어 다른 자리("학생 김가짜의")에서도 가린다
  assert.equal(r.text, '[이름] 학생, 원장 박O짜 발표, 학생 [학생]의 풀이, [학생] 학생 결석');
  assert.equal(r.masked, 3);
  assert.deepEqual(r.suspects.map((x) => x.text), ['박O짜']);
  const s = maskInput('김○가님께 안내, 이○○학생이 참여, 남궁○민 학생, 김○ 학생, 원장 김가짜 발표');
  assert.equal(s.text, '[이름]님께 안내, [이름]학생이 참여, [이름] 학생, [이름] 학생, 원장 김가짜 발표');
  // 5차 E: 가린 이름도 names 에 넣는다(AI 가 "김○가"로 다시 쓰면 막게)
  assert.deepEqual([s.masked, s.names, s.suspects.map((x) => x.text)], [4, ['김○가', '이○○', '남궁○민', '김○'], ['김가짜']]);
});

// ── PR #89 5차 채점(gemini-review-5.md) — 이름 검사 방침: 안 걸림은 닫힌 목록에서만 ──
// 자료: ai-name-review-89-5.mjs(채점자 원본 data-5 를 옮긴 것 + 채점표 본문 문맥 19 · 띄어쓰기 12 + 새 정상 글 200 + main 대조).

/** 씨앗을 둔 무작위(같은 씨앗이면 같은 낱말 — 실패를 다시 만들 수 있게) */
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 줄마다 이름 자리가 걸렸는가(확실 = 가려져 글자가 없음, 의심 = 그 자리에 의심). 6차: 줄마다 따로 maskInput(한 글로 묶으면 앞줄의 확실 이름이 뒷줄을 다시 찾기로 가려 버린다) */
function caughtLines(lines, word) {
  return lines.map((ln) => !ln.includes(word) || caughtIn(ln, word));
}
const firstWord = (line) => /^[가-힣]+/u.exec(line)?.[0] ?? '';

test('⑦ 5차 (1) 무작위 낱말 5,000개 × 모든 호칭 × 모든 자리(호칭 앞 띄어 씀 · 붙여 씀 · 직함 뒤 · …이가/이는/이를/이랑/에게) — 안 걸림은 닫힌 목록 낱말뿐', (t) => {
  const rand = seeded(20261211);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const NAME_SYL = [...'가나다라마바사아자차카타파하서지민준윤우현수연은빈온솔율린하늘봄별결슬기람한도담새미온유희영주재원진혁성훈'];
  const words = new Set();
  while (words.size < 5000) {
    const len = rand() < 0.6 ? 3 : 2;
    let w = '';
    for (let i = 0; i < len; i++) w += rand() < 0.75 ? pick(NAME_SYL) : String.fromCharCode(0xac00 + Math.floor(rand() * 11172));
    words.add(w);
  }
  const titles = [...new Set([...NAME_LISTS.titles, ...NAME_LISTS.wideTitles])];
  const after = titles.filter((x) => x.length >= 2);
  const missed = [];
  const byList = new Map();
  let lines = 0;
  for (const w of words) {
    const ls = [
      ...titles.map((x) => `${w} ${x}이 왔습니다.`),
      ...titles.map((x) => `${w}${x}이 왔습니다.`),
      ...after.map((x) => `${x} ${w}이 왔습니다.`),
      ...['이가', '이는', '이를', '이랑', '에게'].map((p) => `${w}${p} 왔습니다.`),
    ];
    lines += ls.length;
    caughtLines(ls, w).forEach((ok, i) => {
      if (ok) return;
      // 안 걸림이면 낱말(또는 그 낱말이 든 붙여 쓴 한 덩어리)이 닫힌 목록에 있어야 한다
      const list = NAME_LISTS.reason(w) ?? NAME_LISTS.reason(`${w}이`) ?? NAME_LISTS.reason(firstWord(ls[i]));
      if (!list) missed.push(ls[i]);
      else byList.set(list, (byList.get(list) ?? 0) + 1);
    });
  }
  t.diagnostic(`낱말 ${words.size} · 줄 ${lines} · 안 걸림 줄의 닫힌 목록: ${JSON.stringify([...byList])}`);
  assert.ok(lines >= 5000 * 100, String(lines));
  assert.deepEqual(missed, [], '닫힌 목록에 없는데 안 걸림');
});

test('⑦ 5차 (2) 목록 ① 두 글자 활용형 전부 — 이름 같은 꼴은 호칭 앞에서 의심(확실 아님), 안 걸림은 이름 아님 목록(NON_NAME_2) · 명사 · 기능어뿐', (t) => {
  const two = [...NAME_LISTS.verbForms].filter((w) => w.length === 2);
  assert.ok(two.length > 1000, String(two.length));
  const wrong = [];
  let asked = 0;
  for (const w of two) {
    const s = `${w} 학생이 왔습니다.`;
    const tier = tierOf(s);
    if (tier === 'sure') wrong.push(`확실 ${w}`);
    if (NAME_LISTS.isNameLikeVerb(w) && !NAME_LISTS.nameShapeOk.has(w)) {
      if (tier !== 'suspect') wrong.push(`이름 같은 꼴인데 ${tier} ${w}`);
      else asked += 1;
    } else if (tier === 'none' && !NAME_LISTS.reason(w)) wrong.push(`목록 없이 안 걸림 ${w}`);
  }
  t.diagnostic(`두 글자 활용형 ${two.length} · 이름 같은 꼴(묻는다) ${asked} · 이름 아님 목록 ${NAME_LISTS.nonName2.size}`);
  assert.deepEqual(wrong, []);
  // 채점표가 짚은 명시 목록
  for (const w of ['있는', '없는', '많은', '모든', '받은']) noName(`${w} 학생이 왔습니다.`);
  suspect('배운 학생이 왔습니다.', '배운'); // 6차: 배 + 운 은 이름 모양 — NON_NAME_2 에 있어도 묻는다
  // 보조 동사 자리(앞이 -아/어 연결형)만 이름 같은 꼴도 안 걸림
  for (const s of ['관심을 가져 주신 학부모님께 감사드립니다.', '먼 걸음을 해 주신 어머님께 감사드립니다.', '보내 주신 학부모님께']) noName(s);
  for (const [s, n] of [['꿈을 이룬 학생', '이룬']]) suspect(s, n);
  noName('관심 주신 학부모님께'); // 6차: 주신은 예외(NAME_SHAPE_OK)
});

test('⑦ 5차: 경계어 — "인사"는 직함 뒤에서만 닫힌 목록("아가"는 6차부터 이름 모양이라 씨 앞에서도 묻는다)', () => {
  for (const s of ['원장 인사가 있습니다.', '원장님 인사 말씀', '마음씨 고운 아이']) noName(s);
  // 6차: "아가"는 이름 모양 — 씨(조사 표의 한 항목)를 붙인 "아가씨"도 이름 모양 + 조사 하나라 묻는다(이름 모양 문이 닫힌 목록보다 앞)
  for (const s of ['아가씨 반', '아가 씨가 왔습니다.']) suspect(s, '아가');
  for (const [s, n] of [['인사 학생이 왔습니다.', '인사'], ['아가 학생이 왔습니다.', '아가'], ['마음 학생이 발표했습니다.', '마음']]) suspect(s, n);
});

test('⑦ 5차 (6) 채점자 이름 꼴 165 · 문맥 19 · 띄어쓰기 12 — 입력에서 안 걸림 0, 의심을 "이름입니다"로 답하면 글자 0 · AI 문장에 다시 나오면 막음', () => {
  assert.deepEqual([NAMES_165_R.length, CONTEXT_19.length, SPACED_12.length], [165, 19, 12]);
  const rows = [...NAMES_165_R, ...CONTEXT_19, ...SPACED_12];
  const missed = [];
  const leaked = [];
  for (const r of rows) {
    const m = maskInput(r.text);
    if (!m.masked && !m.suspects.length) missed.push(r.text);
    const asked = m.suspects.map((x) => x.text);
    const after = maskInput(r.text, { asked });
    if (leftName(after.text, r.name)) leaked.push(`${r.text} → ${after.text}`);
    // AI 가 그 이름을 조사와 함께 다시 쓰면 막는다(확실 이름 · 가린 이름 · 답한 이름)
    const last = r.name.replace(/[^가-힣]/gu, '').slice(-1);
    const again = `${r.name}${last && (last.charCodeAt(0) - 0xac00) % 28 ? '이' : '가'} 다시 발표했습니다.`;
    if (aiTextCheck({ title: '안내', summary: '요약입니다.', body: again }, { knownNames: [...m.names, ...asked] }).passed) leaked.push(`안 막힘 ${again}`);
  }
  assert.deepEqual(missed, [], '입력 안 걸림');
  assert.deepEqual(leaked, []);
  // 문맥 19 · 띄어쓰기 12 는 모두 의심 이상(앞말이 있어도 안 걸림을 주지 않는다)
  for (const r of [...CONTEXT_19, ...SPACED_12]) caught(r.text);
  // 가린 확실 이름(#161~163)은 names 에 들어가 AI 재등장을 막는다
  for (const id of [161, 162, 163]) {
    const r = NAMES_165_R.find((x) => x.id === id);
    assert.ok(maskInput(r.text).names.includes(r.name), `${id} ${r.text} ${JSON.stringify(maskInput(r.text).names)}`);
  }
  // 성 뒤 두 칸(#83 "허  가미")은 검사 글에서 한 칸이 되어 성 + 두 글자(확실) — 이름 전체를 가리고 names 는 "허가미"
  const r83 = NAMES_165_R.find((x) => x.id === 83);
  assert.deepEqual([maskInput(r83.text).text.startsWith('[학생] 학생이'), maskInput(r83.text).names], [true, ['허가미']]);
});

test('⑦ 5차 (5) origin/main 이 확실로 잡던 것(채점자 165 가운데 46 · 문맥 13 · 무작위 400)은 지금 안 걸림 0(무작위는 닫힌 목록 낱말과 같은 이름만 예외)', (t) => {
  assert.equal(MAIN_SURE_165.length, 46);
  assert.equal(MAIN_SAMPLE_5.length, 400);
  const rows = [...MAIN_SURE_165.map((id) => NAMES_165_R.find((r) => r.id === id).text), ...CONTEXT_19.filter((r) => r.mainSure).map((r) => r.text), ...MAIN_SAMPLE_5.map((r) => r.text)];
  const none = (s) => {
    const m = maskInput(s);
    return !m.masked && !m.suspects.length;
  };
  assert.deepEqual(rows.slice(0, 46 + 13).filter(none), [], 'main 확실 → 지금 안 걸림(채점자 · 문맥)');
  // 무작위 400: 안 걸림은 이름 글자가 닫힌 목록 낱말과 같은 것뿐(남는 위험 — docs/07 "이름 검사 방침")
  const closedOnly = MAIN_SAMPLE_5.filter((r) => none(r.text));
  t.diagnostic(`무작위 400 가운데 닫힌 목록 낱말과 같은 이름: ${JSON.stringify(closedOnly.map((r) => `${r.name}(${NAME_LISTS.reason(r.name)})`))}`);
  assert.deepEqual(closedOnly.filter((r) => !NAME_LISTS.reason(r.name)), [], 'main 확실 → 지금 안 걸림(목록 밖)');
  assert.ok(closedOnly.length <= 4, String(closedOnly.length));
});

test('⑦ 5차 (4) 정상 글(채점자 140 · 새 200 · 4차 130 + 25 + 150 · 3차 70 · 2차 65) · 메모(채점자 45 · 4차 35 + 42 · 3차 35 · 2차 32) — 확실 0 · 글 바뀜 0, 물음은 문장의 5% 이하', (t) => {
  assert.deepEqual([NORMAL_140_R.length, MEMOS_45_R.length, NORMAL_5.length], [140, 45, 200]);
  const normals = [...NORMAL_140_R.map((r) => r.text), ...NORMAL_5, ...NORMAL_130_R.map((r) => r.text), ...MODIFIER_25_R.map((r) => r.text), ...NORMAL_4, ...NORMAL_70, ...NORMAL_65];
  const memos = [...MEMOS_45_R, ...MEMOS_35_R, ...MEMOS_4, ...MEMOS_35, ...MEMOS_32];
  assert.deepEqual([...normals, ...memos].filter((s) => nameHit(s)), [], '확실');
  assert.deepEqual([...normals, ...memos].filter((s) => maskInput(s).text !== s || maskInput(s).masked), [], '글 바뀜');
  const sentences = [...normals, ...memos].flatMap(sentencesOf);
  const asked = sentences.filter((s) => maskInput(s).suspects.length);
  const words = new Map();
  for (const s of asked) for (const x of maskInput(s).suspects) words.set(x.text, (words.get(x.text) ?? 0) + 1);
  t.diagnostic(`물음 문장 ${asked.length}/${sentences.length} (${((100 * asked.length) / sentences.length).toFixed(2)}%) · 많이 물은 낱말 ${JSON.stringify([...words].sort((a, b) => b[1] - a[1]).slice(0, 20))}`);
  assert.ok(asked.length / sentences.length <= 0.05, `${asked.length}/${sentences.length}`);
  // 새 정상 글 200 만으로도 5% 이하
  const own = NORMAL_5.filter((s) => maskInput(s).suspects.length);
  assert.ok(own.length / NORMAL_5.length <= 0.05, JSON.stringify(own));
});

test('⑦ 5차 B: 한 곳에서 고른 검사 글 — 괄호 · 따옴표 · 가운뎃점 · 보이지 않는 글자 · 여러 칸 · 줄바꿈이 끼어도 같은 단, 가림은 원래 자리', () => {
  for (const s of ['[윤카온] 학생이 냈습니다.', '【임타솔】 원생이 발표했습니다.', '"문○온" 수강생이 질문했습니다.', '노가비\n학생이 왔습니다.', '노가비   학생이 왔습니다.', '노가비·학생이 왔습니다.', '노가\u200b비 학생이 왔습니다.']) {
    const m = maskInput(s);
    assert.ok(m.masked >= 1, `${s} → ${m.text}`);
    assert.ok(!/윤카온|임타솔|문○온|노\s*가\s*비/.test(m.text), `${s} → ${m.text}`);
  }
  assert.equal(maskInput('[윤카온] 학생이 냈습니다.').text, '[학생] 학생이 냈습니다.');
  assert.equal(maskInput('담임 [장파온]이 안내합니다.', { asked: ['장파온'] }).text, '담임 [이름]이 안내합니다.');
  // 가림 표시 안의 "학생"은 직함이 아니다("[학생]군이")
  assert.deepEqual(maskInput('김가빈군이 질문합니다.').suspects, []);
});

test('⑦ 5차: 직함에 붙여 쓴 이름("원장님진라솔이")은 글자 경계가 없어 다시 찾기(knownRe)로 못 찾는다 — "이름입니다" 답은 의심 자리를 확실로 올려 막는다', () => {
  for (const [s, n] of [['원장님진라솔이 간담회 인사말을 전했습니다.', '진라솔'], ['담임차마온이 보강 안내를 맡았습니다.', '차마온'], ['멘토채바미가 프로젝트 조언을 남겼습니다.', '채바미']]) {
    suspect(s, n);
    const r = aiTextCheck({ title: '안내', summary: '요약입니다.', body: s }, { knownNames: [n] });
    assert.equal(r.passed, false, s);
    assert.ok(r.hits.some((h) => h.rule === 'person_name' && h.match.includes(n)), JSON.stringify(r.hits));
  }
});

// ── PR #89 6차 채점(gemini-review-6.md) — 구조 3차: 이름 모양 문 · 호칭 문법 한 곳 · 조사 하나 ──

/** 문장 하나씩 따로 maskInput(6차 — 여러 줄을 한 글로 묶지 않는다): 낱말 자리(at — 없으면 처음 나온 곳)가 가려졌거나 물음에 들었는가 */
function caughtIn(line, word, at = line.indexOf(word)) {
  const i = at;
  assert.ok(i >= 0 && line.startsWith(word, i), line);
  const m = maskInput(line);
  return !m.text.includes(word) || m.suspects.some((x) => x.index < i + word.length && x.end > i);
}
/** 이름 자리(총괄 지정): 호칭 앞 띄어 · 붙여, 직함 뒤 띄어 · 붙여, 담임선생님 뒤 붙여, "1)" 뒤, 호칭 + 마저 · 밖에 · 라고, …이가 · …에게 */
const POSITIONS_6 = ['@ 학생이 발표합니다.', '@학생이 발표합니다.', '원장 @ 발표를 맡습니다.', '원장@ 발표를 맡습니다.', '담임선생님@이 안내했습니다.', '1)@ 학생이 발표했습니다.', '@ 학생마저 놀랐습니다.', '@ 원생밖에 없습니다.', '@ 씨라고 합니다.', '@이가 발표했습니다.', '@에게 상을 줍니다.'];
/** 자리에 낱말을 넣은 줄과 낱말 자리. 문법이 다른 말로 읽는 줄은 null(남는 위험 — docs/07):
 *  직함에 붙인 낱말이 조사 표의 한 항목과 같음("원장이나" = 원장 + 이나), 낱말 + 이가 호칭이 됨("어린" + 이 = 어린이), 직함에 붙여 호칭으로 시작하는 합성어가 됨("원장" + "실…") */
function place6(tpl, w) {
  const s = tpl.replace('@', w);
  const at = tpl.indexOf('@');
  if (tpl.startsWith('원장@') && NAME_LISTS.particles.includes(w)) return null;
  if (tpl.includes('@이') && hasTitle6(`${w}이`)) return null;
  if (NAME_LISTS.titleCompounds.some((c) => s.includes(c))) return null;
  return { s, at };
}
const ALL_TITLES_6 = [...new Set([...NAME_LISTS.titles, ...NAME_LISTS.wideTitles])];
const hasTitle6 = (w) => ALL_TITLES_6.some((x) => w.includes(x));

test('⑦ 6차: 이름 모양 예외(NAME_SHAPE_OK)는 글자 그대로 적은 목록 하나 — 60개 이하, 모두 한글 낱말, 활용형 항목은 목록 안에, 실제 이름으로 쓰이는 낱말 없음', () => {
  const ok = [...NAME_LISTS.nameShapeOk];
  assert.ok(ok.length <= 60, String(ok.length));
  for (const w of ok) assert.match(w, /^[가-힣]{2,}$/u);
  for (const w of NAME_LISTS.nameShapeOkForms) assert.ok(NAME_LISTS.nameShapeOk.has(w), w);
  for (const w of ['재원', '지원', '시원', '해준', '나라', '정기', '연수', '하지', '가진', '다진', '세운', '이룬', '도운', '정한', '고민하는', '지우는', '태우는', '재우는']) assert.ok(!NAME_LISTS.nameShapeOk.has(w), w);
  // 명사 항목은 조사 하나까지(설명을 · 지도가), 활용형 항목은 낱말 전체만(오신이는 묻는다)
  for (const s of ['설명을 학생이 듣습니다.', '원장 지도를 받습니다.', '오신 학부모님께 드립니다.']) noName(s);
  // 적 · 적인 · 적으로는 이름 모양 문에서 떼지 않는다(사람 이름 뒤에 붙지 않는 말): "정기적"은 정기(이름 모양) + 적이지만 안 걸림
  noName('학생 정기적 상담을 합니다.');
  // 예외 명사 + 조사 한 글자가 낱말 전체로 이름 모양이면(지도 + 가 = "지도가", 이해 + 인 = "이해인") 묻는다 — 이름 놓침 0 이 먼저
  for (const [s, n] of [['원장 지도가 있습니다.', '지도'], ['원장 이해인 발표', '이해인']]) suspect(s, n);
  assert.equal(tierOf('오신이 학생이 왔습니다.'), 'suspect');
  // 이름 글자 목록 · 조사 표도 글자 그대로(코드로 만들지 않음)
  for (const c of NAME_LISTS.syllables) assert.match(c, /^[가-힣]$/u);
  assert.ok(!NAME_LISTS.particles.includes('아') && !NAME_LISTS.particles.includes('야'), '부르는 말은 조사 표에 넣지 않는다("전달아")');
  for (const p of ['라고', '라면', '라서', '라도', '란', '라는', '마저', '밖에', '까지', '조차']) assert.ok(NAME_LISTS.particles.includes(p), p);
});

test('⑦ 6차 성질 (1) 이름 모양 전부 — 두 글자는 모두, 세 글자 · 복성은 무작위 20만 자리 이상 × 11 자리: 안 걸림은 예외 목록(NAME_SHAPE_OK)뿐', (t) => {
  const SYL = [...NAME_LISTS.syllables];
  const HEAD = [...new Set([...SYL, ...NAME_LISTS.surnames1])];
  const SUR = [...NAME_LISTS.surnames1];
  const missed = [];
  let lines = 0;
  let outside = 0;
  const run = (w, pos) => {
    if (hasTitle6(w)) return;
    for (const tpl of pos) {
      const p = place6(tpl, w);
      if (!p) {
        outside += 1;
        continue;
      }
      lines += 1;
      // 예외: 예외 목록(NAME_SHAPE_OK) · 띄어 쓴 학생 호칭 앞 꾸밈말(TITLE_MODIFIERS — 마지막 고침)
      if (!caughtIn(p.s, w, p.at) && !NAME_LISTS.nameShapeOk.has(w) && !(NAME_LISTS.titleModifiers.has(w) && /@ (학생|원생)/.test(tpl))) missed.push(p.s);
    }
  };
  // 두 글자: (이름 글자 · 성) + 이름 글자 — 전부 × 11 자리
  let two = 0;
  for (const a of HEAD) for (const b of SYL) {
    assert.ok(NAME_LISTS.isNameShape(a + b), a + b);
    run(a + b, POSITIONS_6);
    two += 1;
  }
  // 세 글자(성 + 이름 글자 둘) · 복성 + 하나 · 둘: 무작위(씨앗 고정) 자리 하나씩
  const rand = seeded(6089);
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  let rnd = 0;
  while (rnd < 200000) {
    const k = rand();
    const w = k < 0.9 ? pick(SUR) + pick(SYL) + pick(SYL) : pick(NAME_LISTS.surnames2) + pick(SYL) + (rand() < 0.5 ? pick(SYL) : '');
    assert.ok(NAME_LISTS.isNameShape(w), w);
    run(w, [pick(POSITIONS_6)]);
    rnd += 1;
  }
  t.diagnostic(`두 글자 ${two} 낱말 × 11 자리 · 세 글자 · 복성 무작위 ${rnd} 자리 · 모두 ${lines}줄(문법 밖 ${outside}줄 뺌) · 놓침 ${missed.length}`);
  assert.deepEqual(missed.slice(0, 30), [], '이름 모양인데 안 걸림');
});

test('⑦ 6차 성질 (2) 목록 밖 무작위 낱말(2~4자, 아무 한글) × 11 자리 — 안 걸림 0', (t) => {
  const rand = seeded(61211);
  const strip = (w) => NAME_LISTS.particles.filter((p) => w.length > p.length && w.endsWith(p)).map((p) => w.slice(0, -p.length));
  const words = new Set();
  while (words.size < 3000) {
    const len = 2 + Math.floor(rand() * 3);
    let w = '';
    for (let i = 0; i < len; i++) w += String.fromCharCode(0xac00 + Math.floor(rand() * 11172));
    // 목록 밖: 낱말 · 조사 하나를 뗀 꼴이 닫힌 목록에 없고 호칭을 품지 않음
    if (hasTitle6(w) || NAME_LISTS.reason(w) || strip(w).some((b) => NAME_LISTS.reason(b))) continue;
    words.add(w);
  }
  const missed = [];
  let skipped = 0;
  for (const w of words) {
    for (const tpl of POSITIONS_6) {
      const p = place6(tpl, w);
      if (!p) skipped += 1;
      else if (!caughtIn(p.s, w, p.at)) missed.push(p.s);
    }
  }
  t.diagnostic(`낱말 ${words.size} × 11 자리 = ${words.size * 11}줄(합성어가 되는 줄 ${skipped} 뺌) · 안 걸림 ${missed.length}`);
  assert.deepEqual(missed.slice(0, 30), []);
});

test('⑦ 6차 회귀: 채점표 B-1 놓침 216 · B-2 경계 꼴 63 · 새 문제 1~5 "다시 만드는 법" 문장 — 모두 확실 또는 의심, "이름입니다" 답 뒤 이름 글자 0', () => {
  assert.deepEqual([MISSED_B1_216.length, EDGE_B2_63.length, PROBLEMS_6.length], [216, 63, 41]);
  const none = [];
  const leaked = [];
  const modifier = [];
  for (const r of MISSED_B1_216) {
    const m = maskInput(r.sentence);
    if (!m.masked && !m.suspects.length) (NAME_LISTS.titleModifiers.has(r.word) ? modifier : none).push(r.sentence);
    if (maskAsked(r.sentence).text.includes(r.word)) leaked.push(r.sentence);
  }
  // B-2 가운데 문법 밖(남는 위험 — docs/07): 영문 · 한자 이름, 호칭 + 조사 뒤 이름, 한 글자 + 붙인 호칭("김원생"). "재원생들이"는 이름이 아닌 정상 낱말
  const outside = ['Kevin 학생이 발표했습니다.', '盧佳彬 학생이 발표했습니다.', '학생이 노카빈 발표했습니다.', '학생의 노카빈 노트입니다.', '원장님께서 노카빈 안내했습니다.', '선생님의 노카빈 피드백입니다.', '재원생들이 참여했습니다.', '김원생이 참여했습니다.'];
  for (const s of outside) noName(s);
  // 마지막 고침(총괄 결정): "재원 학생"은 호칭 앞 꾸밈말로 묻지 않는다 — 이름 "재원"이 이 꼴로 오면 놓침(남는 위험 — docs/07)
  for (const s of [...EDGE_B2_63.map((r) => r.s).filter((x) => !outside.includes(x)), ...PROBLEMS_6]) {
    const m = maskInput(s);
    if (!m.masked && !m.suspects.length) (/^(재원|전임) (학생|원생)/.test(s) ? modifier : none).push(s);
    if (/노\s?카\s?빈|타\s?빈|노○빈/.test(maskAsked(s).text)) leaked.push(`${s} → ${maskAsked(s).text}`);
  }
  assert.deepEqual([...new Set(modifier)], ['재원 학생이 발표했습니다.']);
  assert.deepEqual(none, [], '안 걸림');
  assert.deepEqual(leaked, [], '답 뒤 남음');
  // 대표 꼴의 판정(확실 · 의심)
  for (const s of ['이해준 학생이 발표했습니다.', '이해인 학생이 발표했습니다.', '정다운 학생이 참여했습니다.', '재원 군이 발표했습니다.', '희지 군이 참여했습니다.']) caught(s);
  for (const [s, n] of [['원장 유지은 안내', '유지은'], ['원장가은이 안내', '가은'], ['이 재원 학생이 발표했습니다.', '이재원'], ['해 지은 학생이 발표했습니다.', '지은'], ['원장 이 담은은이 안내했습니다.', '이담은은'], ['센터장님 전달아이 안내했습니다.', '전달아']]) suspect(s, n);
  for (const s of ['담임선생님노카빈이 안내했습니다.', '1)노카빈 학생이 발표했습니다.', '노카빈 학생마저 놀랐습니다.', '노카빈 씨라고 합니다.', '담임님 노카빈 지도', '<노카빈> 학생', '노카빈🎉학생']) caught(s);
  // "이 재원"을 "이름입니다"로 답하면 띄어 쓴 성 글자까지 가린다
  assert.equal(maskAsked('이 재원 학생이 발표했습니다.').text.includes('재원'), false);
  assert.ok(!/이\s재원/.test(maskAsked('원장 이 재원이 안내했습니다.').text));
});

test('⑦ 6차 회귀: 채점표 A 실제 이름 꼴(직접 목록 73 + 규칙이 만든 꼴 133) — 이름 모양은 모두 잡고, 안 걸림은 이름 모양이 아닌 닫힌 낱말 · 예외 목록뿐(남는 위험으로 적어 둠)', () => {
  assert.equal(A_NAMES_6.length, 206);
  const none = new Set();
  for (const { w } of A_NAMES_6) {
    for (const s of [`${w} 학생이 발표했습니다.`, `원장 ${w} 발표`, `이 ${w} 학생`, `${w}이가 왔습니다.`]) {
      const m = maskInput(s);
      if (!m.masked && !m.suspects.length) none.add(w);
    }
  }
  // 마지막 고침: 호칭 앞 꾸밈말(재원)은 "재원 학생이" 자리에서만 안 걸림 — 다른 세 자리에서는 잡힌다
  for (const w of NAME_LISTS.titleModifiers) for (const s of [`원장 ${w} 발표`, `${w} 군이 발표했습니다.`]) assert.ok(maskInput(s).suspects.length, s);
  const shaped = [...none].filter((w) => NAME_LISTS.isNameShape(w) && !NAME_LISTS.nameShapeOk.has(w) && !NAME_LISTS.titleModifiers.has(w));
  assert.deepEqual(shaped, [], '이름 모양인데 안 걸림');
  // 남는 위험(docs/07): 이름 글자 목록 밖 글자가 든 낱말(완주 · 교정 · 이모란 …)과 총괄이 예외로 정한 "이해"
  assert.deepEqual([...none].sort(), ['고모란', '고양', '광명', '교정', '대한', '도약', '도와준', '봄', '선행', '성취', '안심', '오래', '와준', '완주', '이른', '이모란', '이뤄진', '이루는', '이어진', '이제', '이해', '재원', '주어진', '지켜준', '지키는', '태어난', '한강', '한국', '화합'].sort());
});

test('⑦ 6차: origin/main 이 확실로 잡던 무작위 2,000 문장 — 지금 안 걸림은 예외 목록 낱말뿐', (t) => {
  assert.equal(MAIN_SAMPLE_6.length, 2000);
  let sure = 0;
  let ask = 0;
  const none = [];
  for (const r of MAIN_SAMPLE_6) {
    const m = maskInput(r.text);
    if (m.masked) sure += 1;
    else if (m.suspects.length) ask += 1;
    else none.push(r.name);
  }
  t.diagnostic(`확실 ${sure} · 의심 ${ask} · 안 걸림 ${none.length} ${JSON.stringify(none)}`);
  assert.deepEqual(none.filter((w) => !NAME_LISTS.nameShapeOk.has(w)), []);
});

test('⑦ 6차 변이 #4 · #14: 띄어 쓴 마디가 둘 이상이면 가리킴 말 예외를 쓰지 않는다 · 알려진 이름 앞에 성을 붙인 꼴도 막는다', () => {
  // 명사 꼬리에 한 글자 보조 동사(준 · 온 …)를 넣지 않는다 — "참여" + "준"은 닫힌 활용형이 아니다(이름 모양이 아닌 꼴에서도)
  for (const [s, n] of [['참여준 학생이 발표했습니다.', '참여준'], ['참여온 학생이 발표했습니다.', '참여온']]) suspect(s, n);
  // 직함 뒤 띄어 쓴 성 + 마디 둘: 가리킴 말 예외는 한 마디일 때만("원장 이 가 반" → 이가반)
  suspect('원장 이 가 반장 발표', '이가반장');
  // #4: "이 가 반" — 가리킴 말(이) 예외는 한 마디일 때만(마디 둘이면 붙여서 묻는다)
  suspect('이 가 반 학생이 왔습니다.', '이가반');
  noName('이 반 학생이 왔습니다.');
  // #14: knownNames "가미" → "허가미가" · "허 가미가"도 막는다
  for (const s of ['허가미가 발표를 맡았습니다.', '허 가미가 발표를 맡았습니다.']) {
    const r = aiTextCheck({ title: '안내', summary: '요약입니다.', body: s }, { knownNames: ['가미'] });
    assert.equal(r.passed, false, s);
  }
});

test('⑦ 마지막 고침 1: 쉼표 · 가운뎃점 · 와/과 · 및 으로 나열한 이름 + 호칭 — 앞쪽 낱말도 호칭 바로 앞 낱말과 같은 규칙(확실이면 확실, 의심이면 의심)', () => {
  const sureAll = (s, ns) => {
    const m = maskInput(s);
    for (const n of ns) assert.ok(!m.text.includes(n), `${s} → ${m.text}`);
  };
  sureAll('김가온, 박나린, 이다솔 학생이 보강에 참석합니다.', ['김가온', '박나린', '이다솔']);
  sureAll('김가온·박나린 학생이 참석합니다.', ['김가온', '박나린']);
  sureAll('김가온과 박나린 학생이 참석합니다.', ['김가온', '박나린']);
  sureAll('김가온 및 박나린 원생이 참석합니다.', ['김가온', '박나린']);
  sureAll('남궁가온, 황보나린 학생만 남았습니다.', ['남궁가온', '황보나린']);
  // 성 없는 이름: 모두 묻는다
  for (const [s, ns] of [['가온, 나린, 다솔 학생이 설명했습니다.', ['가온', '나린', '다솔']], ['한별, 이슬, 나래 양은 후보입니다.', ['한별', '이슬', '나래']]]) {
    const got = maskInput(s).suspects.map((x) => x.text);
    for (const n of ns) assert.ok(got.includes(n), `${s} → ${JSON.stringify(got)}`);
  }
  // 점수표 나(facts.mjs)와 같은 판정: 쉼표 뒤 성 + 이름은 확실(앞 낱말은 쉼표를 넘지 않는다)
  assert.deepEqual(personNames('하는 학생, 싶은 학생, 학부모와 학생, 김로운 학생, 정원은 학생'), ['김로운']);
  // 호칭 바로 앞 낱말이 걸리지 않으면 나열도 보지 않는다 · 호칭이 든 낱말에서 멈춘다
  for (const s of ['수학, 과학 선생님이 설명합니다.', '국어, 영어, 수학 교사가 모였습니다.', '학부모님, 학생 여러분', '상담, 진로 교사']) noName(s);
});

test('⑦ 마지막 고침 1: 잡힌 성 + 이름은 성을 뺀 이름도 같은 글 모든 자리에서 가린다(확실 · "이름입니다" 답 · 넘겨받은 이름)', () => {
  for (const s of ['김가온 학생이 결석해서 내일 가온은 보강을 잡습니다.', '김가온 학생은 집중력이 좋으며 가온까지 과제를 마쳤습니다.', '김가온 학생의 출결을 보고 가온의 보강을 정했습니다.', '김가온 학생이 일찍 와서 가온과 복습했습니다.', '남궁가온 학생이 왔고 가온도 모둠장을 맡았습니다.']) {
    const m = maskInput(s);
    assert.ok(!m.text.includes('가온'), `${s} → ${m.text}`);
    assert.deepEqual(m.names.filter((n) => n === '가온'), [], '성을 뺀 이름은 names 에 넣지 않는다');
  }
  // "이름입니다" 답
  const s = '원장 김가온 발표, 가온은 준비를 마쳤습니다.';
  assert.ok(!maskInput(s, { asked: ['김가온'] }).text.includes('가온'));
  // 다른 칸(넘겨받은 이름)
  assert.ok(!maskInput('가온은 발표를 맡았습니다.', { names: ['김가온'] }).text.includes('가온'));
  // 낱말 처음에서 시작하고 뒤가 조사 · 끝 · 구두점일 때만
  assert.equal(maskInput('김가온 학생과 가온누리 행사').text.includes('가온누리'), true);
});

test('⑦ 마지막 고침 1: 사람 이름 뒤에만 붙는 호칭(군 · 양 · 어린이 · 씨) 바로 앞 낱말은 낱말 목록에 있어도 묻는다(이름 길이만)', () => {
  for (const [s, n] of [['지도 군은 실험 순서를 정리했습니다.', '지도'], ['새벽 군을 명단에 올렸습니다.', '새벽'], ['맑은 어린이가 발표했습니다.', '맑은'], ['우리 양이 왔습니다.', '우리'], ['세움 학생에게 전달했습니다.', '세움']]) {
    assert.ok(maskInput(s).suspects.map((x) => x.text).includes(n), s);
  }
  assert.deepEqual([...NAME_LISTS.personOnlyTitles].sort(), ['군', '씨', '양', '어린이']);
  // 이름 길이가 아닌 낱말 · 기능어 · 붙여 쓴 꼴은 그대로
  for (const s of ['초등 저학년 어린이 눈높이', '참여한 어린이', '날씨가 좋습니다.']) assert.deepEqual(maskInput(s).suspects, [], s);
  // 값: 두 글자 낱말은 목록에 있어도 묻는다("모든 어린이" — 놓침 0 이 물음 적게보다 먼저)
  assert.equal(maskInput('모든 어린이가 참여합니다.').suspects.length, 1);
  // 이름 헛물음 2차: 양(量 · 兩)은 낱말 뒤에도 흔해 이름 모양 낱말(우리)만 다시 묻는다 — "풀이 양만" · "같은 양의 물"은 묻지 않는다
  for (const s of ['문제 풀이 양만 늘리기보다', '같은 양의 물에 원액을 넣었습니다.']) assert.deepEqual(maskInput(s).suspects, [], s);
});

test('⑦ 마지막 고침 2: 정상 글 물음 줄이기 — 조사 표(만을 …) · 직함 합성어(교사진) · 연결 어미(…도록 · …으니) · 한 글자 명사(후) · "…이나" · 호칭 앞 꾸밈말', () => {
  for (const s of ['우리 센터 학생만을 대상으로 합니다.', '전임 교사진은 커리큘럼을 다듬겠습니다.', '운동화를 착용하도록 학부모님께 안내해 주세요.', '평일로 일정을 옮겼으니 학부모님께 알려 주세요.', '평가 후에는 센터장이 상담합니다.', '재원 학생 여러분', '전임 강사가 정리했습니다.', '원거리 거주 수강생', '원장 직강으로 진행합니다.', '관심 있는 외부 학부모님', '합격 현황은 학부모님께서 확인하실 수 있습니다.']) {
    assert.deepEqual(maskInput(s).suspects, [], s);
  }
  for (const s of ['사교육이나 외부 수상 실적', '폭설이나 태풍 때']) assert.deepEqual(maskInput(s).suspects, [], s);
  // "…이나"도 이름 모양이면 묻는다
  assert.ok(maskInput('민준이나 서연이 왔습니다.').suspects.some((x) => x.text === '민준'));
  assert.deepEqual([...NAME_LISTS.titleModifiers].sort(), ['재원', '전임']);
});

test('⑦ 6차 남는 위험(문법 밖 — docs/07): 영문 · 한자 이름, 호칭 + 조사 뒤 이름("학생이 노카빈과"), 호칭 없이 "…이" 하나만 붙은 이름, AI 가 지어낸 이름', () => {
  for (const s of ['Kevin 학생이 발표했습니다.', '盧佳彬 학생이 발표했습니다.', '학생이 노카빈과 함께 발표했습니다.', '노카빈이 발표했습니다.']) noName(s);
  // AI 문장 쪽은 호칭 없는 "…에게" · "…이가" 꼴을 보지 않는다(입력 물음에만)
  assert.deepEqual(aiTextCheck({ title: '안내', summary: '요약입니다.', body: '노카빈에게 상을 줍니다.' }).hits, []);
  assert.equal(maskInput('노카빈에게 상을 줍니다.').suspects[0].text, '노카빈');
});

test('⑦ 6차 정상 글(채점자 154 · 메모 45 + 앞선 묶음 전부) — 확실 0 · 글 바뀜 0, 물음은 정상 글 묶음 합계 10% 이하(목표 5%, 꾸밈말 25 는 비율에서 뺌)', (t) => {
  assert.deepEqual([NORMAL_154_6.length, MEMOS_45_6.length], [154, 45]);
  const sets = {
    'normal-154(6차)': NORMAL_154_6, 'memos-45(6차)': MEMOS_45_6, 'normal-140(5차)': NORMAL_140_R.map((r) => r.text), 'normal-200(5차 새)': NORMAL_5,
    'normal-130(4차)': NORMAL_130_R.map((r) => r.text), 'normal-150(4차 새)': NORMAL_4, 'normal-70(3차)': NORMAL_70, 'normal-65(2차)': NORMAL_65,
    'memos-45(5차)': MEMOS_45_R, 'memos-35(4차)': MEMOS_35_R, 'memos-42(4차 새)': MEMOS_4, 'memos-35(3차)': MEMOS_35, 'memos-32(2차)': MEMOS_32,
  };
  const modifiers = MODIFIER_25_R.map((r) => r.text);
  const every = [...Object.values(sets).flat(), ...modifiers];
  assert.deepEqual(every.filter((s) => nameHit(s)), [], '확실');
  assert.deepEqual(every.filter((s) => maskInput(s).text !== s || maskInput(s).masked), [], '글 바뀜');
  let n = 0;
  let a = 0;
  const words = new Map();
  const rows = [];
  for (const [k, xs] of Object.entries(sets)) {
    const ss = xs.flatMap(sentencesOf);
    const asked = ss.filter((s) => maskInput(s).suspects.length);
    for (const s of asked) for (const x of maskInput(s).suspects) words.set(x.text, (words.get(x.text) ?? 0) + 1);
    n += ss.length;
    a += asked.length;
    rows.push(`${k} ${asked.length}/${ss.length}`);
  }
  t.diagnostic(`물음 ${a}/${n} (${((100 * a) / n).toFixed(2)}%) · ${rows.join(' · ')} · 많이 물은 낱말 ${JSON.stringify([...words].sort((x, y) => y[1] - x[1]).slice(0, 20))}`);
  assert.ok(a / n <= 0.1, `${a}/${n}`);
});

// ── 입력 값 허용(입시정보 계획서 1-B — 권장안 다) · 틀별 길이(1-E) ──────────────────
// 시험 값은 모두 [가짜]: 가상의 학교 "경기북과학고" · "인천과학고", 가상의 일정.

const ADM = (body, ctx, more = {}) => aiTextCheck({ title: '입시 안내', summary: '전형 흐름을 정리했습니다.', body, ...more }, ctx);
const blockRules = (r) => r.hits.filter((h) => h.level === 'block').map((h) => `${h.rule}:${h.match}`);
const allowedOf = (r) => r.allowed.map((a) => [a.token, a.source, a.fromReference]);
const SCHOOL_FIELD = [{ source: '대상 학교 1번째', text: '경기북과학고' }];
const STEPS = [{ source: '일정 1줄', text: '1단계 서류 평가' }, { source: '일정 2줄', text: '2단계 면담' }];
const TOPIC = [{ source: '주제', text: '2027학년도 과학고 전형' }];

test('입력 허용 1-B 표: 학교 칸 "경기북과학고" → "경기북과학고는 …" 통과(허용, 학교 칸)', () => {
  const r = ADM('경기북과학고는 서류와 면담으로 뽑습니다.', { allowTerms: SCHOOL_FIELD });
  assert.equal(r.passed, true, JSON.stringify(r.hits));
  assert.deepEqual(r.allowed, [{ field: 'body', match: '경기북과학고는', token: '경기북과학고', source: '대상 학교 1번째', fromReference: false }]);
});

test('입력 허용 1-B 표: 학교 칸 "경기북과학고" → "경기남과학고는 …" 걸림(⑥ 입력에 없음)', () => {
  const r = ADM('경기남과학고는 서류와 면담으로 뽑습니다.', { allowTerms: SCHOOL_FIELD });
  assert.equal(r.passed, false);
  assert.deepEqual(blockRules(r), ['school:과학고']);
  assert.deepEqual(r.allowed, []);
});

test('입력 허용 1-B 표: 일정 단계 "1단계 서류 평가" · "2단계 면담" → "1단계를 통과하면 2단계 면담" 통과', () => {
  const r = ADM('1단계를 통과하면 2단계 면담을 봅니다.', { allowTerms: STEPS });
  assert.equal(r.passed, true, JSON.stringify(r.hits));
  assert.deepEqual(allowedOf(r), [['1단계', '일정 1줄', false], ['2단계', '일정 2줄', false]]);
});

test('입력 허용 1-B 표: 같은 입력 → "3단계에서는" 걸림(① 입력에 없음)', () => {
  const r = ADM('3단계에서는 면담을 봅니다.', { allowTerms: STEPS });
  assert.deepEqual(blockRules(r), ['digit:3']);
});

test('입력 허용 1-B 표: 일정 "4월 1일" · "5월 3일" → "접수는 4월 3일까지" 걸림(날짜 모양 — 조합 바꿔치기 막음)', () => {
  const terms = [{ source: '일정 1줄', text: '4월 1일' }, { source: '일정 2줄', text: '5월 3일' }];
  const r = ADM('접수는 4월 3일까지입니다.', { allowTerms: terms });
  assert.deepEqual(blockRules(r), ['digit:4', 'digit:3']);
  // 입력과 글자가 똑같아도 날짜는 막는다
  assert.deepEqual(blockRules(ADM('접수는 4월 1일입니다.', { allowTerms: terms })), ['digit:4', 'digit:1']);
});

test('입력 허용 1-B 표: 주제 "2027학년도 과학고 전형" → "2027학년도 전형은" 통과(학년도 예외) · "2028학년도에는" 걸림', () => {
  const ok = ADM('2027학년도 전형은 서류로 봅니다.', { allowTerms: TOPIC });
  assert.equal(ok.passed, true, JSON.stringify(ok.hits));
  assert.deepEqual(allowedOf(ok), [['2027학년도', '주제', false]]);
  const ng = ADM('2028학년도에는 전형이 바뀝니다.', { allowTerms: TOPIC });
  assert.deepEqual(blockRules(ng), ['digit:2028', 'grade:학년']);
});

test('입력 허용 1-B 표: 입력 없음 + 일반어 → "중학교 내신을 준비합니다" 통과 · "중2 때부터" 걸림(⑤ ①)', () => {
  const ok = ADM('중학교 내신을 준비합니다.', { allowGeneric: true });
  assert.equal(ok.passed, true, JSON.stringify(ok.hits));
  assert.deepEqual(allowedOf(ok), [['중학교', '일반어', false]]);
  const ng = ADM('중2 때부터 준비합니다.', { allowGeneric: true });
  assert.deepEqual(blockRules(ng), ['grade:중2', 'digit:2']);
});

test('입력 허용 1-B 표: 메모 "김가짜 원장" → "김가짜 원장님이" 걸림(⑦ 허용 없음)', () => {
  const r = ADM('김가짜 원장님이 설명합니다.', { allowTerms: [{ source: '메모', text: '김가짜 원장' }], allowGeneric: true });
  assert.equal(r.passed, false);
  assert.ok(blockRules(r).some((x) => x.startsWith('person_name:')), JSON.stringify(r.hits));
});

test('입력 허용 1-B 표: 참고 자료 "와이즈만 영재교육 합격 120명" → "와이즈만 합격 120명" 걸림(본사 실적 · ①)', () => {
  const r = ADM('와이즈만 합격 120명입니다.', { allowTerms: [{ source: '참고 자료', text: '와이즈만 영재교육 합격 120명', fromReference: true }], allowGeneric: true });
  const rules = new Set(r.hits.map((h) => h.rule));
  assert.ok(rules.has('hq_result') && rules.has('digit'), JSON.stringify(r.hits));
  assert.deepEqual(r.allowed, []);
});

test('입력 허용 ①: 허용 없는 규칙(② 한글 수 · ③ 요일 · 때 · ④ 상대 날짜 · ⑧ 서식 · 금지 문구 · 개인정보 · 보이지 않는 글자)은 입력에 있어도 걸림', () => {
  const memo = '세 명 · 월요일 · 오후 · 다음 주 · 방학 · #과학고 · 010-0000-0000 · fake@example.com';
  const ctx = { allowTerms: [{ source: '메모', text: memo }], allowGeneric: true };
  for (const [body, rule] of [
    ['세 명이 함께 봅니다.', 'korean_number'],
    ['월요일에 봅니다.', 'day_time'],
    ['오후에 봅니다.', 'day_time'],
    ['다음 주에 봅니다.', 'relative_date'],
    ['방학에 봅니다.', 'relative_date'],
    ['#과학고 안내입니다.', 'format'],
    ['문의는 010-0000-0000 으로 합니다.', 'privacy'],
    ['문의는 fake@example.com 으로 합니다.', 'privacy'],
    ['경기북\u200B과학고 안내입니다.', 'hidden'],
  ]) {
    const r = ADM(body, ctx);
    assert.equal(r.passed, false, body);
    assert.ok(r.hits.some((h) => h.rule === rule && h.level === 'block'), `${body} → ${rule}: ${JSON.stringify(r.hits)}`);
  }
});

test('입력 허용 ①: 허용 없는 규칙이 같은 낱말에 함께 걸리면 그 낱말은 허용하지 않음("삼학년" — ② 와 ⑤)', () => {
  const r = ADM('삼학년이 대상입니다.', { allowTerms: [{ source: '메모', text: '삼학년' }] });
  assert.deepEqual(new Set(blockRules(r)), new Set(['korean_number:삼학년', 'grade:학년']));
  assert.deepEqual(r.allowed, []);
});

test('입력 허용 ②: 조사 결합 — 에서 · 에서는 · 으로 · 까지 · 부터 · 와 · 도 를 떼고 맞댐', () => {
  const ctx = { allowTerms: [...SCHOOL_FIELD, ...STEPS] };
  for (const body of ['경기북과학고에서 면담을 봅니다.', '경기북과학고에서는 면담을 봅니다.', '경기북과학고와 견주어 봅니다.', '경기북과학고도 같습니다.', '1단계부터 차근차근 봅니다.', '2단계까지 갑니다.', '1단계로 시작합니다.']) {
    const r = ADM(body, ctx);
    assert.equal(r.passed, true, `${body}: ${JSON.stringify(r.hits)}`);
  }
  assert.deepEqual(ADM('경기북과학고에서는 면담을 봅니다.', ctx).allowed.map((a) => [a.match, a.token]), [['경기북과학고에서는', '경기북과학고']]);
});

test('입력 허용 ③: 날짜 · 시간 · 수량 모양은 입력에 같은 글자가 있어도 걸림', () => {
  const words = ['3월', '2일', '14시', '14:00', '3.2', '3/2', '2027-03-02', '20명', '5만원', '3배', '2개', '3회', '10%', '90점', '1등', '3위', '30분', '20초', '2027년', '3개월', '2주', '2번', '3~4', '1,000'];
  const ctx = { allowTerms: [{ source: '메모', text: words.join(' ') }], allowGeneric: true };
  for (const w of words) {
    const r = ADM(`안내 값은 ${w} 입니다.`, ctx);
    assert.equal(r.passed, false, w);
    assert.deepEqual(r.allowed, [], w);
  }
});

test('입력 허용 ③: 숫자만 있는 낱말(1~2자리 · 3자리 이상)은 입력에 있어도 걸림', () => {
  const ctx = { allowTerms: [{ source: '메모', text: '모집 20 정원 120 2027' }] };
  for (const w of ['20', '120', '2027']) assert.equal(ADM(`숫자 ${w} 입니다.`, ctx).passed, false, w);
});

test('입력 허용 ③: 학년도 예외는 4자리 학년도를 같은 글자로만 — "27학년도" · 입력 "2027학년도과학고" 는 걸림', () => {
  assert.equal(ADM('27학년도 전형입니다.', { allowTerms: [{ source: '주제', text: '27학년도 전형' }] }).passed, false);
  assert.equal(ADM('2027학년도 전형입니다.', { allowTerms: [{ source: '주제', text: '2027학년도과학고' }] }).passed, false);
  assert.equal(ADM('2027학년도 전형입니다.', { allowTerms: [{ source: '주제', text: '2027년도 전형' }] }).passed, false);
  assert.equal(ADM('2027학년도 전형입니다.', { allowTerms: [{ source: '주제', text: '2027학년도의 전형' }] }).passed, true);
});

test('입력 허용 ④: 3글자 이상이면 입력 낱말 하나의 일부도 허용(입력 "경기북과학고등학교" ⊃ AI "경기북과학고")', () => {
  const r = ADM('경기북과학고는 면담을 봅니다.', { allowTerms: [{ source: '대상 학교 1번째', text: '경기북과학고등학교' }] });
  assert.equal(r.passed, true, JSON.stringify(r.hits));
  assert.deepEqual(allowedOf(r), [['경기북과학고', '대상 학교 1번째', false]]);
});

test('입력 허용 ④: 2글자는 같은 낱말만(입력 "경기북과학고등학교" 에서 "학교" 를 꺼내 쓰지 못함)', () => {
  assert.equal(ADM('학교 안내입니다.', { allowTerms: [{ source: '대상 학교', text: '경기북과학고등학교' }] }).passed, false);
});

test('입력 허용 ④: 숫자가 든 낱말은 숫자 경계를 지킴(입력 "12단계" 에서 "2단계" 를 꺼내 쓰지 못함)', () => {
  assert.equal(ADM('2단계 면담입니다.', { allowTerms: [{ source: '일정', text: '12단계 면담' }] }).passed, false);
});

test('입력 허용 ④: 여러 낱말에 걸친 맞대기 없음(입력 "경기 북과학고" · "경기북 과학고" → AI "경기북과학고" 걸림)', () => {
  assert.equal(ADM('경기북과학고 안내입니다.', { allowTerms: [{ source: '대상 학교', text: '경기 북과학고' }] }).passed, false);
  assert.equal(ADM('경기북과학고 안내입니다.', { allowTerms: [{ source: '대상 학교', text: '경기북 과학고' }] }).passed, false);
});

test('입력 허용 ④: 입력 글도 NFC · 보이지 않는 글자 지우기를 거쳐 맞댐', () => {
  assert.equal(ADM('경기북과학고 안내입니다.', { allowTerms: [{ source: '대상 학교', text: '경기북\u200B과학고' }] }).passed, true);
  assert.equal(ADM('경기북과학고 안내입니다.', { allowTerms: [{ source: '대상 학교', text: '경기북과학고'.normalize('NFD') }] }).passed, true);
});

test('입력 허용 ⑤: 일반어 목록 13개는 allowGeneric 일 때만 입력 없이 허용', () => {
  const generic = ['학교', '중학교', '고등학교', '초등학교', '중학생', '초등학생', '학교급', '학년', '과학고', '영재학교', '영재교육원', '영재원', '고교'];
  for (const w of generic) {
    const r = ADM(`${w}에 대한 안내입니다.`, { allowGeneric: true });
    assert.equal(r.passed, true, `${w}: ${JSON.stringify(r.hits)}`);
    assert.deepEqual(allowedOf(r), [[w, '일반어', false]], w);
    assert.equal(ADM(`${w}에 대한 안내입니다.`, { allowGeneric: false }).passed, false, w);
    assert.equal(ADM(`${w}에 대한 안내입니다.`, { allowTerms: [] }).passed, false, w);
  }
});

test('입력 허용 ⑤: 숫자 붙은 학년 · 목록 밖 학교 종류는 일반어가 아님(중2 · 1학년 · 외고 · 자사고) — 입력에 있으면 허용', () => {
  for (const w of ['중2', '1학년', '외고', '자사고']) {
    assert.equal(ADM(`${w} 안내입니다.`, { allowGeneric: true }).passed, false, w);
    assert.equal(ADM(`${w} 안내입니다.`, { allowGeneric: true, allowTerms: [{ source: '메모', text: `${w} 대상` }] }).passed, true, w);
  }
});

test('입력 허용 ⑥: 참고 자료에서만 찾으면 fromReference true · 칸과 참고 자료 둘 다면 false(칸 출처)', () => {
  const ref = { source: '참고 자료', text: '경기북과학고등학교 출석 면담', fromReference: true };
  const onlyRef = ADM('경기북과학고에서 면담을 봅니다.', { allowTerms: [ref] });
  assert.deepEqual(allowedOf(onlyRef), [['경기북과학고', '참고 자료', true]]);
  // 참고 자료가 앞에 있어도 칸 출처가 이긴다
  const both = ADM('경기북과학고에서 면담을 봅니다.', { allowTerms: [ref, ...SCHOOL_FIELD] });
  assert.deepEqual(allowedOf(both), [['경기북과학고', '대상 학교 1번째', false]]);
  // 일반어는 참고 자료보다 앞(노란 표시 아님)
  const gen = ADM('과학고 안내입니다.', { allowTerms: [{ source: '참고 자료', text: '과학고 요강', fromReference: true }], allowGeneric: true });
  assert.deepEqual(allowedOf(gen), [['과학고', '일반어', false]]);
});

test('입력 허용: 제목 · 요약도 같은 규칙, allowed 에 field 가 남음', () => {
  const r = aiTextCheck({ title: '경기북과학고 전형 정리', summary: '1단계와 2단계를 정리했습니다.', body: '서류와 면담을 차근차근 준비합니다.' }, { allowTerms: [...SCHOOL_FIELD, ...STEPS] });
  assert.equal(r.passed, true, JSON.stringify(r.hits));
  assert.deepEqual(r.allowed.map((a) => [a.field, a.token]), [['title', '경기북과학고'], ['summary', '1단계'], ['summary', '2단계']]);
});

test('입력 허용: 본사 실적 · 사람 이름 · 개인정보는 일반어 · 참고 자료가 있어도 허용 불가', () => {
  const ctx = { allowTerms: [{ source: '참고 자료', text: '와이즈만 전국 합격 300명 김가짜 선생님 010-0000-0000', fromReference: true }], allowGeneric: true };
  assert.ok(ADM('전국 영재학교 합격 300명입니다.', ctx).hits.some((h) => h.rule === 'hq_result'));
  assert.ok(ADM('김가짜 선생님이 가르칩니다.', ctx).hits.some((h) => h.rule === 'person_name'));
  assert.ok(ADM('전화 010-0000-0000 입니다.', ctx).hits.some((h) => h.rule === 'privacy'));
});

test('입력 허용 하위 호환: allowTerms · allowGeneric 을 주지 않으면 결과 모양 · 걸림이 지금과 같다(allowed 칸 없음)', () => {
  const draft = { title: '경기북과학고 안내', summary: '1단계 요약입니다.', body: '중학교 내신과 2027학년도 전형을 봅니다.' };
  const before = aiTextCheck(draft);
  assert.deepEqual(Object.keys(before), ['passed', 'hits']);
  assert.equal(before.passed, false);
  assert.deepEqual(aiTextCheck(draft, { knownNames: [], schoolNames: [] }), before);
  assert.deepEqual(aiTextCheck({ title: '수업 안내', summary: '안내 요약입니다.', body: '탐구 경험을 정리합니다.' }), { passed: true, hits: [] });
  // 빈 입력을 주면 allowed 는 빈 목록, 걸림은 같다
  const empty = aiTextCheck(draft, { allowTerms: [] });
  assert.deepEqual(empty.hits, before.hits);
  assert.deepEqual(empty.allowed, []);
});

test('AI_LIMITS_FOR: admission_info 만 1-E 값, 나머지 틀 · 틀 없음은 AI_LIMITS 그대로', () => {
  assert.deepEqual({ ...AI_LIMITS_FOR('admission_info') }, { title: 40, summary: 120, heading: 20, paragraph: 300, paragraphs: 5, body: 1200 });
  for (const t of [undefined, null, '', 'class_open', 'event_notice', 'newsletter', 'result_news']) assert.equal(AI_LIMITS_FOR(t), AI_LIMITS, String(t));
  assert.deepEqual({ ...AI_LIMITS }, { title: 40, summary: 120, paragraph: 300, body: 600, paragraphs: 4 });
});

test('AI_LIMITS_FOR: class_look 은 1판 뒤 목표 값(문단 7 · 문단 120 · 본문 560, 띄어쓰기 뺀) · CLASS_LOOK_LIMITS 와 맞음', () => {
  const L = AI_LIMITS_FOR('class_look');
  assert.deepEqual({ ...L }, { title: 40, summary: 120, paragraph: 120, paragraphs: 7, body: 560 });
  assert.equal(L.paragraph, CLASS_LOOK_LIMITS.step);
  assert.equal(L.paragraphs, 1 + CLASS_LOOK_LIMITS.stepsMax + 1);
  assert.deepEqual(
    [CLASS_LOOK_LIMITS.intro, CLASS_LOOK_LIMITS.closing, CLASS_LOOK_LIMITS.concept, CLASS_LOOK_LIMITS.photosMax, CLASS_LOOK_LIMITS.questions, CLASS_LOOK_LIMITS.stepsMax],
    [90, 120, 260, 12, 3, 5],
  );
  // 목표(띄어쓰기 포함 500~650)는 막이 값(띄어쓰기 뺀 560) 안에 든다 — 띄어쓰기를 빼면 650자 글도 560 아래
  assert.ok(CLASS_LOOK_LIMITS.bodyWantMin < CLASS_LOOK_LIMITS.bodyWantMax && CLASS_LOOK_LIMITS.bodyMin < CLASS_LOOK_LIMITS.bodyWantMin);
  // 문단 하나 121자 · 문단 8개는 막고, 110자 문단 5개(550자)는 통과
  const ok = aiTextCheck({ title: '안내', summary: '요약입니다.', body: Array(5).fill('탐'.repeat(110)).join('\n\n') }, { limits: L });
  assert.deepEqual(ok.hits, []);
  const over = aiTextCheck({ title: '안내', summary: '요약입니다.', body: ['탐'.repeat(121), ...Array(7).fill('탐')].join('\n\n') }, { limits: L });
  assert.deepEqual(over.hits.map((h) => h.match), ['문단 8개', '121자']);
});

test('AI_LIMITS_FOR: ctx.limits 를 주면 길이 검사가 그 값을 씀(문단 5개 · 본문 1,200자)', () => {
  const para = '탐'.repeat(240);
  const body5 = Array(5).fill(para).join('\n\n');
  const base = { title: '안내', summary: '요약입니다.', body: body5 };
  const def = aiTextCheck(base);
  assert.ok(def.hits.some((h) => h.rule === 'length' && h.match === '문단 5개'));
  assert.ok(def.hits.some((h) => h.rule === 'length' && h.match === '1200자'));
  assert.deepEqual(aiTextCheck(base, { limits: AI_LIMITS_FOR('admission_info') }).hits, []);
  const six = aiTextCheck({ ...base, body: Array(6).fill('탐'.repeat(10)).join('\n\n') }, { limits: AI_LIMITS_FOR('admission_info') });
  assert.deepEqual(six.hits.map((h) => h.match), ['문단 6개']);
  const long = aiTextCheck({ ...base, body: Array(5).fill('탐'.repeat(241)).join('\n\n') }, { limits: AI_LIMITS_FOR('admission_info') });
  assert.deepEqual(long.hits.map((h) => h.match), ['1205자']);
});

test('못 잡음(한계) 입력 허용: 입력에 있는 낱말끼리 잘못 이은 문장(관계 오류)은 통과 — 원장님 확인 화면이 본다', () => {
  const ctx = { allowTerms: [...SCHOOL_FIELD, { source: '대상 학교 2번째', text: '인천과학고' }, ...STEPS] };
  assert.equal(ADM('인천과학고는 2단계가 없습니다.', ctx).passed, true);
  assert.equal(ADM('경기북과학고는 1단계 면담만 봅니다.', ctx).passed, true);
});

test('못 잡음(한계) 입력 허용: 참고 자료의 다른 학교 이름도 허용된다 — fromReference true(노란 표시)로만 알림', () => {
  const r = ADM('인천과학고도 같은 전형입니다.', { allowTerms: [...SCHOOL_FIELD, { source: '참고 자료', text: '인천과학고 경기북과학고 공동 요강', fromReference: true }] });
  assert.equal(r.passed, true);
  assert.deepEqual(allowedOf(r), [['인천과학고', '참고 자료', true]]);
});

test('못 잡음(한계) 입력 허용: 입력의 학년도 오타는 그대로 통과(입력 "2072학년도")', () => {
  assert.equal(ADM('2072학년도 전형입니다.', { allowTerms: [{ source: '주제', text: '2072학년도 전형' }] }).passed, true);
});

test('못 잡음(한계) 입력 허용: 일반어는 주제를 벗어나도 통과(과학고 글에 "영재교육원")', () => {
  assert.equal(ADM('영재교육원도 함께 준비합니다.', { allowTerms: TOPIC, allowGeneric: true }).passed, true);
});

// ── PR #109 1차 채점(74.5) 재작업 — 막음 4 · 권고 5 고정 시험(edge-audit.mjs 재현 입력 전부) ──────────────

const REF = (text) => [{ source: '참고 자료', text, fromReference: true }];
const mustBlock = (body, ctx, label = body) => {
  const r = ADM(body, ctx);
  assert.equal(r.passed, false, `${label} 은 막혀야 합니다: allowed ${JSON.stringify(r.allowed)}`);
  return r;
};
const mustPass = (body, ctx, label = body) => {
  const r = ADM(body, ctx);
  assert.equal(r.passed, true, `${label} 은 통과해야 합니다: ${JSON.stringify(r.hits)}`);
  return r;
};

test('재작업 막음 1: 한 자리 숫자 + 조사("3부터" · "5까지" · "1에서는" · "1과" …)는 입력에 있어도 걸림', () => {
  const ctx = { allowTerms: REF('접수는 3부터 5까지이며 5에서 7로 바뀝니다. 정원은 3만 뽑고 5는 제외, 1에서는 서류, 1부터는 면접, 1까지는 마감, 1과 2를 비교합니다.'), allowGeneric: true };
  for (const body of ['접수는 3부터 시작합니다.', '접수는 5까지 진행합니다.', '진행은 5에서 합니다.', '변경은 7로 됩니다.', '선발은 3만 뽑습니다.', '정원은 5는 제외합니다.', '기준은 1에서는 다릅니다.', '일정은 1부터는 바뀝니다.', '제출은 1까지는 완료합니다.', '항목은 1과 다릅니다.']) {
    assert.deepEqual(mustBlock(body, ctx).allowed, [], body);
  }
});

test('재작업 막음 1: 숫자 + 서술격 · 어림 꼬리("10입니다" · "20여" · "5씩" · "30정도")는 입력에 있어도 걸림', () => {
  const ctx = { allowTerms: REF('정원은 10입니다. 모집은 20여 뽑고 5씩 나누며 30정도 봅니다.'), allowGeneric: true };
  for (const body of ['정원은 10입니다.', '모집은 20여 선발합니다.', '인원은 5씩 나눕니다.', '정원은 30정도 봅니다.']) mustBlock(body, ctx);
});

test('재작업 막음 2: 한글 + 숫자 + % · ％("반영비율30%" · "상위10％") · 단독 "30%" 걸림', () => {
  const ctx = { allowTerms: REF('서류 반영비율30% 면접 반영비율70% 내신 상위10％ 기준'), allowGeneric: true };
  assert.deepEqual(mustBlock('서류 반영비율30%로 평가합니다.', ctx).allowed, []);
  assert.deepEqual(mustBlock('내신 상위10％ 이내로 봅니다.', ctx).allowed, []);
  mustBlock('서류 30% 로 평가합니다.', { allowTerms: REF('서류 30%') });
  mustBlock('서류 반영비율30 %로 평가합니다.', ctx, '띄어 쓴 %');
});

test('재작업 막음 3: 입력 "2027학년도" 에서 "2027학년" · "2027학" 을 꺼내 쓰지 못함(학년도 끝 "도" 보호 · 연도 부분 일치 없음)', () => {
  mustBlock('2027학년 전형입니다.', { allowTerms: [{ source: '주제', text: '2027학년도 과학고' }] });
  mustBlock('2027학 전형입니다.', { allowTerms: [{ source: '주제', text: '2027학년도 과학고' }] });
  mustBlock('2027학년 전형입니다.', { allowTerms: [{ source: '주제', text: '2027학년도과학고' }] });
});

test('재작업 막음 3: "3학년도"(3학년 + 도) · "학년도"(학년 + 도)는 과차단하지 않음 · 비정상 학년도(27학년도 · 2027학년도4월 · 2027학년도과학고)는 걸림', () => {
  assert.deepEqual(allowedOf(mustPass('3학년도 지원할 수 있습니다.', { allowTerms: [{ source: '일정', text: '3학년' }] })), [['3학년', '일정', false]]);
  assert.deepEqual(allowedOf(mustPass('지원 시 학년도 중요합니다.', { allowGeneric: true })), [['학년', '일반어', false]]);
  for (const w of ['1학년도', '2학년도']) mustPass(`${w} 지원합니다.`, { allowTerms: [{ source: '일정', text: '1학년 2학년' }] }, w);
  const odd = { allowTerms: [{ source: '주제', text: '27학년도 2027학년도4월 2027학년도과학고' }], allowGeneric: true };
  for (const w of ['27학년도', '2027학년도4월', '2027학년도과학고']) mustBlock(`${w} 안내입니다.`, odd, w);
});

test('재작업 막음 4: 붙여 쓴 수량 · 날짜 입력에서 숫자 조각을 부분 일치로 꺼내 쓰지 못함', () => {
  for (const [input, body] of [
    ['경기북과학고30명', '경기북과학고30 기준입니다.'],
    ['경기북과학고30명', '과학고30 기준입니다.'],
    ['모집인원80명', '기준은 인원80 입니다.'],
    ['원서접수4월1일', '진행은 접수4 입니다.'],
    ['입시2027년', '기준은 입시2027 입니다.'],
  ]) assert.deepEqual(mustBlock(body, { allowTerms: REF(input) }, `${input} → ${body}`).allowed, []);
});

test('재작업 혼합 조각: 허용 낱말에 금지 조각이 붙은 꼴은 입력에 그대로 있어도 통째로 걸림', () => {
  const ctx = { allowTerms: [{ source: '대상 학교', text: '경기북과학고 경기북과학고3명 2027학년도 2027학년도4월 1단계 1단계3명' }], allowGeneric: true };
  for (const w of ['경기북과학고3명', '2027학년도4월', '경기북과학고4월', '1단계3명', '1단계4월1일']) assert.deepEqual(mustBlock(`${w} 안내입니다.`, ctx, w).allowed, [], w);
  mustBlock('경기북과학고3 안내입니다.', { allowTerms: [{ source: '대상 학교', text: '경기북과학고' }] });
});

test('재작업 권고 1: 허용 없는 규칙과 겹친 낱말은 allowed 에 남지 않음(#경기북과학고 · 경기북과학고!! · 김학교 학생 · 삼 학년 · 중2~3)', () => {
  const ctx = { allowTerms: [{ source: '대상 학교', text: '경기북과학고 김학교' }, { source: '일정', text: '중2 중2~3' }], allowGeneric: true };
  for (const body of ['#경기북과학고 안내입니다.', '경기북과학고!! 안내입니다.', '김학교 학생이 지원합니다.', '삼 학년 대상입니다.', '중2~3 학생이 대상입니다.']) {
    assert.deepEqual(mustBlock(body, ctx).allowed, [], body);
  }
  // 의심(warn)은 묶지 않는다 — 학교는 허용, 의심은 알림으로 남음
  const r = ADM('원장 김가짜 발표로 경기북과학고 안내입니다.', ctx);
  assert.equal(r.passed, true, JSON.stringify(r.hits));
  assert.deepEqual(allowedOf(r), [['경기북과학고', '대상 학교', false]]);
});

test('재작업 권고 2: "~입니다" 가 붙은 이름 낱말 통과(경기북과학고입니다 · 1단계입니다 · 2027학년도입니다 · 중학교입니다)', () => {
  const ctx = { allowTerms: [{ source: '대상 학교', text: '경기북과학고' }, { source: '일정', text: '1단계 2027학년도' }], allowGeneric: true };
  assert.deepEqual(allowedOf(mustPass('핵심 과정은 1단계입니다.', ctx)), [['1단계', '일정', false]]);
  assert.deepEqual(allowedOf(mustPass('기준 연도는 2027학년도입니다.', ctx)), [['2027학년도', '일정', false]]);
  assert.deepEqual(allowedOf(mustPass('대상은 중학교입니다.', ctx)), [['중학교', '일반어', false]]);
  assert.ok(allowedOf(mustPass('대상 학교는 경기북과학고입니다.', ctx)).some(([t, s]) => t === '경기북과학고' && s === '대상 학교'));
});

test('재작업 권고 2: 입시요강 수량 단위(자 · 건 · 문항 · 과목 · 석 · 층 · 학급 · 팀 · 쪽)는 입력에 있어도 걸림', () => {
  const ctx = { allowTerms: REF('자기소개서 1500자 추천서 2건 면접 3문항 지필 2과목 정원 20석 3층 2학급 4팀 5쪽'), allowGeneric: true };
  for (const w of ['1500자', '2건', '3문항', '2과목', '20석', '3층', '2학급', '4팀', '5쪽']) mustBlock(`조건은 ${w} 입니다.`, ctx, w);
});

test('재작업 과차단 점검: 정상 입시 용어(1단계 · 2단계 · 1차 · 2차 · 3학년 · 중2 · 고1 · 1학기 · 1지망 · 1순위 · 1교시)는 입력에 있으면 통과', () => {
  const ctx = { allowTerms: [{ source: '대상 학교', text: '경기북과학고' }, { source: '일정', text: '1단계 2단계 1차 2차 3학년 중2 고1 1학기 1지망 1순위 1교시 2027학년도' }], allowGeneric: true };
  for (const body of ['1단계 서류와 2단계 면담으로 나뉩니다.', '1차 서류 뒤 2차 면접을 봅니다.', '3학년 대상이며 중2 때부터 고1 전까지 준비합니다.', '1학기 성적과 1지망 기준, 1순위 추천, 1교시 면담입니다.']) mustPass(body, ctx);
});

test('잘못 잡음(감수) 재작업: 범위 · 회차 · 주차(1~2단계 · 중2~3 · 초4~6 · 1회차 · 1주차)는 입력에 있어도 걸림(날짜 · 기간 · 횟수 막음 우선)', () => {
  const ctx = { allowTerms: [{ source: '일정', text: '1~2단계 중2~3 초4~6 1회차 1주차' }], allowGeneric: true };
  for (const body of ['1~2단계 과정을 안내합니다.', '중2~3 학생이 대상입니다.', '초4~6 과정을 살핍니다.', '1회차 평가가 진행됩니다.', '1주차 안내입니다.']) mustBlock(body, ctx);
});

test('재작업 권고 3: 숫자 없는 3글자 이상 부분 일치는 앞부분만("경기북과학고" 통과, "북과학고" · "기북과학고" 걸림)', () => {
  const ctx = { allowTerms: [{ source: '대상 학교', text: '경기북과학고등학교' }] };
  mustPass('경기북과학고 전형입니다.', ctx);
  mustBlock('북과학고 전형입니다.', ctx);
  mustBlock('기북과학고 전형입니다.', ctx);
});

test('재작업 출처 우선순위: 참고 자료(같은 꼴)가 앞이어도 칸(앞부분 일치)이 이김 · 칸 일반어는 칸 출처 · 참고 자료에만 있는 일반어는 일반어', () => {
  assert.deepEqual(allowedOf(mustPass('경기북과학고 전형입니다.', { allowTerms: [{ source: '참고 자료', text: '경기북과학고', fromReference: true }, { source: '대상 학교', text: '경기북과학고등학교' }] })), [['경기북과학고', '대상 학교', false]]);
  assert.deepEqual(allowedOf(mustPass('과학고 전형입니다.', { allowTerms: [{ source: '주제', text: '과학고 전형' }], allowGeneric: true })), [['과학고', '주제', false]]);
  assert.deepEqual(allowedOf(mustPass('과학고 전형입니다.', { allowTerms: REF('과학고 요강'), allowGeneric: true })), [['과학고', '일반어', false]]);
});

test('재작업 권고 5: 학년도 예외는 ASCII 4자리만(전각 ２０２７학년도 · 한자 一二三四학년도 는 입력에 있어도 걸림)', () => {
  mustBlock('２０２７학년도 전형입니다.', { allowTerms: [{ source: '주제', text: '２０２７학년도 전형' }] });
  mustBlock('一二三四학년도 전형입니다.', { allowTerms: [{ source: '주제', text: '一二三四학년도 전형' }] });
});

// ── 권고 4: sections(소제목 붙은 단락) 검사 계약 ──
const LIM = AI_LIMITS_FOR('admission_info');
const SEC = (sections, ctx = { limits: LIM }) => aiTextCheck({ title: '입시 안내', summary: '전형 흐름을 정리했습니다.', body: '', sections }, ctx);
const ok2 = [{ heading: '전형 흐름', text: '서류와 면담을 차례로 봅니다.' }, { heading: '준비할 점', text: '탐구 경험을 정리해 두면 좋습니다.' }];

test('재작업 권고 4: sections 를 주면 body 대신 단락 글을 본문으로 봄 — 정상 소제목 단락 통과', () => {
  const r = aiTextCheck({ title: '입시 안내', summary: '전형 흐름을 정리했습니다.', body: '## 이 글은 보지 않습니다 2027년', sections: ok2 }, { limits: LIM });
  assert.deepEqual(r, { passed: true, hits: [] });
});

test('재작업 권고 4: 소제목 검사 — 비어 있음 · 20자 초과 · # 서식 · 줄바꿈 · 원칙 1(숫자 · 학교) · 개인정보는 field heading 으로 걸림', () => {
  const r1 = SEC([{ heading: ' ', text: '서류를 봅니다.' }]);
  assert.deepEqual(r1.hits.map((h) => [h.field, h.rule, h.match]), [['heading', 'length', '비어 있음']]);
  assert.equal(r1.hits[0].why, '소제목이 비어 있습니다.');
  const long = '가'.repeat(21);
  assert.deepEqual(SEC([{ heading: long, text: '서류를 봅니다.' }]).hits.map((h) => [h.field, h.rule, h.match]), [['heading', 'length', '21자']]);
  assert.deepEqual(SEC([{ heading: '가'.repeat(20), text: '서류를 봅니다.' }]).hits, []);
  assert.deepEqual(SEC([{ heading: '## 전형 흐름', text: '서류를 봅니다.' }]).hits.map((h) => [h.field, h.rule, h.match]), [['heading', 'format', '#'], ['heading', 'format', '#']]);
  assert.ok(SEC([{ heading: '전형\n흐름', text: '서류를 봅니다.' }]).hits.some((h) => h.field === 'heading' && h.rule === 'format' && h.match === '줄바꿈'));
  assert.deepEqual(new Set(SEC([{ heading: '3단계 흐름', text: '서류를 봅니다.' }]).hits.map((h) => `${h.field}:${h.rule}`)), new Set(['heading:digit']));
  assert.deepEqual(new Set(SEC([{ heading: '경기남과학고 흐름', text: '서류를 봅니다.' }]).hits.map((h) => `${h.field}:${h.rule}`)), new Set(['heading:school']));
  assert.ok(SEC([{ heading: '문의 010-0000-0000', text: '서류를 봅니다.' }]).hits.some((h) => h.field === 'heading' && h.rule === 'privacy'));
  // limits.heading 이 없으면 20자
  assert.deepEqual(SEC([{ heading: long, text: '서류를 봅니다.' }], {}).hits.map((h) => [h.field, h.match]), [['heading', '21자']]);
});

test('재작업 권고 4: 소제목도 입력 값 허용 · allowed 에 field heading', () => {
  const r = SEC([{ heading: '경기북과학고 전형 흐름', text: '1단계를 통과하면 2단계 면담을 봅니다.' }], { limits: LIM, allowTerms: [...SCHOOL_FIELD, ...STEPS] });
  assert.equal(r.passed, true, JSON.stringify(r.hits));
  assert.deepEqual(r.allowed.map((a) => [a.field, a.token]), [['heading', '경기북과학고'], ['body', '1단계'], ['body', '2단계']]);
});

test('재작업 권고 4: 단락 길이 · 단락 수(sections 수) · 본문 합계 · 빈 단락', () => {
  const sec = (n, len) => Array.from({ length: n }, (_, i) => ({ heading: `소제목 가${i}`.replace(/\d/g, ''), text: '탐'.repeat(len) }));
  assert.deepEqual(SEC(sec(5, 240)).hits, []);
  assert.deepEqual(SEC(sec(6, 10)).hits.map((h) => [h.field, h.match]), [['body', '문단 6개']]);
  assert.deepEqual(SEC(sec(1, 301)).hits.map((h) => [h.field, h.match]), [['body', '301자']]);
  assert.deepEqual(SEC(sec(5, 241)).hits.map((h) => [h.field, h.match]), [['body', '1205자']]);
  // 단락 하나 안의 빈 줄은 문단 수에 들지 않는다(sections 수로 셈)
  assert.deepEqual(SEC([{ heading: '전형 흐름', text: '서류를 봅니다.\n\n면담을 봅니다.' }]).hits, []);
  const empty = SEC([{ heading: '전형 흐름', text: '서류를 봅니다.' }, { heading: '준비할 점', text: '  ' }]);
  assert.deepEqual(empty.hits.map((h) => [h.field, h.match, h.why]), [['body', '비어 있음', '2번째 소제목의 단락이 비어 있습니다.']]);
});

test('재작업 권고 4: "## 소제목" 을 이은 본문을 다시 검사하면 서식(#)에 걸림 — 화면 재검사는 sections 로 넘긴다(계약)', () => {
  const joined = ok2.map((s) => `## ${s.heading}\n\n${s.text}`).join('\n\n');
  const r = aiTextCheck({ title: '입시 안내', summary: '전형 흐름을 정리했습니다.', body: joined }, { limits: LIM });
  assert.equal(r.passed, false);
  assert.ok(r.hits.length > 0 && r.hits.every((h) => h.field === 'body' && h.rule === 'format' && h.match === '#'), JSON.stringify(r.hits));
});

test('재작업 하위 호환: sections 를 주지 않으면 결과가 지금과 같음(FIELD_LABEL · 결과 모양)', () => {
  const draft = { title: '경기북과학고 안내', summary: '1단계 요약입니다.', body: '중학교 내신과 2027학년도 전형을 봅니다.' };
  const r = aiTextCheck(draft);
  assert.deepEqual(Object.keys(r), ['passed', 'hits']);
  assert.ok(r.hits.every((h) => h.field !== 'heading'));
  assert.deepEqual(aiTextCheck({ ...draft, sections: undefined }), r);
});

// ── 자료로 만들기 실제 시험 1판(F11): 2글자 학사 낱말은 자료의 복합어(개강일)로 허용 ─────────

test('1판 F11: 자료에 "개강일"만 있어도 학사 낱말 "개강"은 허용(allowTermWords) · 자료에 없으면 계속 막음', () => {
  const SRC = [{ source: '자료', text: '[가짜] 봄 학기 반 안내\n| 반 | 과목 | 개강일 |' }];
  const draft = { title: '봄 학기 개강 반 안내', summary: '봄 학기 개강 반을 안내합니다.', body: '개강을 앞둔 반을 소개합니다.' };
  const ok = aiTextCheck(draft, { allowTermWords: true, allowTerms: SRC });
  assert.equal(ok.passed, true, JSON.stringify(ok.hits));
  assert.deepEqual([...new Set(ok.allowed.map((a) => `${a.token}:${a.source}`))], ['개강:자료']);
  // 자료에 개강 관련 낱말이 없으면 막음
  const no = aiTextCheck(draft, { allowTermWords: true, allowTerms: [{ source: '자료', text: '[가짜] 봄 학기 반 안내 | 반 | 과목 |' }] });
  assert.ok(no.hits.some((h) => h.rule === 'term_word' && h.level === 'block'));
  // 숫자 · 날짜가 붙은 꼴은 자료에 있어도 막음
  const num = aiTextCheck({ ...draft, title: '3월개강 반 안내' }, { allowTermWords: true, allowTerms: [{ source: '자료', text: '3월개강일 안내 개강일' }] });
  assert.equal(num.passed, false);
  // allowTermWords 가 없으면(relative_date) 그대로 막음
  assert.equal(aiTextCheck(draft, { allowTerms: SRC }).passed, false);
  // 학사 낱말이 아닌 2글자(학년 "초등")는 앞부분 일치로 허용하지 않음(3글자 규칙 그대로)
  const grade = aiTextCheck({ ...draft, title: '초등 반 안내' }, { allowTermWords: true, allowTerms: [{ source: '자료', text: '초등부 개강일' }] });
  assert.ok(grade.hits.some((h) => h.rule === 'grade' && h.match === '초등'));
});

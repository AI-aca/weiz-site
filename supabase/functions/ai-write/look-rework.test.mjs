/**
 * 수업 살펴보기(class_look) PR #157 재작업 1 시험 — 깎인 줄(B-1 ~ B-8 · C-1 · D-1 · D-2 · E)마다 하나 이상.
 * B-1 엄함 묶음: 채점자의 가짜 메모 10벌(reviews/157 probe-draft.mjs MEMOS)과 그 숫자를 그대로 옮긴 응답 10벌은 모두 통과,
 * 숫자만 메모에 없는 값으로 바꾼 10벌은 모두 숫자 규칙으로 막힘 — 고정 묶음.
 * 모든 자료는 [가짜](예시 글과 다른 주제). 네트워크 · 키 없음. 실행: node --test supabase/functions/ai-write/look-rework.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_LIMITS_FOR } from '../_shared/ai-guard.ts';
import { checkLook, listSuspects, maskOutputText, orgsIn, parseLookOutput } from './look-check.ts';
import { lookFakeReply, readLookPayload } from './look-fake.ts';
import { LOOK_NUMBER_RULE, lookInstruction, lookPayload, REACTION_STEMS } from './look-prompt.ts';
import { lookAllowTerms, maskLook } from './look-request.ts';
import { extraOrgs, measureAllowed, notFormalEndings, teacherMeasures, THING_WORDS, unsupportedThings } from './look-rules.ts';

const S = (text, from = ['m1']) => ({ text, from });
const NO_ANSWERS = { names: [], not_names: [] };

function ctxOf({ lesson = '[가짜] 초5 과학 전기 회로', grade = '초5', subject = '과학', activities = [], memo = '', facts = [], answers = [], photos = 8, nameAnswers = NO_ANSWERS } = {}) {
  const data = { step: 'again', lesson, subject, grade, activities, photos: Array.from({ length: photos }, (_, i) => `u${i}`), facts, answers };
  const m = maskLook(data, memo, null, nameAnswers, 0, '송도센터');
  return {
    data: m.data,
    facts: m.data.facts,
    guard: { knownNames: [...m.names, ...m.asked], notNames: m.notNames, allowTerms: lookAllowTerms(m.data, m.data.facts) },
    centerName: '송도센터',
  };
}
const concept0 = {
  term: '전기 회로',
  title: '전기 회로란',
  definition: '전기 회로는 전기가 흐르는 길입니다.',
  principle: '전지와 전구를 끊김 없이 이으면 전구에 불이 켜집니다.',
  examples: ['손전등 안에도 전기 회로가 있습니다.'],
  card: { kind: 'compare', subtitle: '전구를 잇는 두 방법', left: { label: '직렬', line: '한 줄로 이어 어두워짐' }, right: { label: '병렬', line: '나란히 이어 밝기 비슷' }, band: '잇는 방법에 따라 밝기가 다릅니다' },
};
function draft(over = {}) {
  return {
    title: '전구를 잇는 방법과 밝기',
    summary: '전구 잇는 방법을 바꾸며 밝기를 비교했습니다.',
    intro: [S('전기 회로를 꾸미며 전구 밝기를 살펴보았습니다.')],
    steps: [
      { photos: [1, 2], sentences: [S('전지와 전구, 집게 전선으로 회로를 꾸몄습니다.')] },
      { photos: [3, 4], sentences: [S('전구를 한 줄로 이어 밝기를 살펴보았습니다.')] },
      { photos: [5, 6], sentences: [S('전구를 나란히 이어 밝기를 견주어 보았습니다.')] },
    ],
    closing: [S('잇는 방법에 따라 전구 밝기가 달라진다는 것을 알았습니다.')],
    concept: concept0,
    ...over,
  };
}
const circuitMemo = '전지 전구 집게 전선으로 회로 꾸미기\n한 줄로 이으면 어두워짐\n나란히 이으면 밝기 비슷';
const blocks = (r) => r.hits.filter((h) => h.level === 'block').map((h) => `${h.rule}:${h.match}`);
// 짧은 시험 글이라 붙는 길이 경고(look_body_short — 판 b)는 여기서 보지 않는다(look-handler.test.mjs B-1 에서 따로 본다)
const warns = (r) => r.hits.filter((h) => h.level === 'warn' && h.rule !== 'look_body_short').map((h) => `${h.rule}:${h.match}`);
const closing = (t, from = ['m1']) => draft({ closing: [S(t, from)] });
const check = (d, c = ctxOf({ memo: circuitMemo })) => checkLook(d, c);

// ── B-1 엄함 묶음(고정) ────────────────────────────────────

/** 채점자 가짜 메모 10벌 + 숫자를 그대로 옮긴 응답(ok) · 숫자만 메모 밖 값으로 바꾼 응답(bad) */
const MEMOS = [
  {
    id: 'M1', lesson: '[가짜] 초5 과학 용해와 용액', memo: '물 100mL에 소금을 녹였다\n물 온도를 40도로 올리니 더 많이 녹았다\n각설탕 3개로도 해 봄',
    ok: ['물 100mL에 소금을 조금씩 녹여 보았습니다.', '각설탕 3개로도 같은 방법을 해 보았습니다.', '물 온도를 40도로 올리니 소금이 더 많이 녹았습니다.'],
    bad: ['물 150mL에 소금을 조금씩 녹여 보았습니다.', '각설탕 4개로도 같은 방법을 해 보았습니다.', '물 온도를 60도로 올리니 소금이 더 많이 녹았습니다.'],
  },
  {
    id: 'M2', lesson: '[가짜] 초6 과학 산소 만들기', memo: '과산화수소수 50mL 사용\n향불을 넣으니 다시 불꽃이 살아남\n모둠별로 2번씩 실험',
    ok: ['과산화수소수 50mL를 삼각 플라스크에 넣었습니다.', '모둠별로 2번씩 실험을 되풀이했습니다.', '향불을 넣자 불꽃이 다시 살아나는 것을 보았습니다.'],
    bad: ['과산화수소수 30mL를 삼각 플라스크에 넣었습니다.', '모둠별로 3번씩 실험을 되풀이했습니다.', '향불을 넣자 불꽃이 다시 살아나는 것을 보았습니다.'],
  },
  {
    id: 'M3', lesson: '[가짜] 중1 과학 끓는점', memo: '물을 가열해 온도를 1분마다 잼\n100℃ 근처에서 온도가 멈춤\n그래프로 정리',
    ok: ['물을 가열하며 1분마다 온도를 재었습니다.', '잰 온도를 그래프로 정리했습니다.', '온도가 100℃ 근처에서 더 오르지 않는 것을 확인했습니다.'],
    bad: ['물을 가열하며 2분마다 온도를 재었습니다.', '잰 온도를 그래프로 정리했습니다.', '온도가 98℃ 근처에서 더 오르지 않는 것을 확인했습니다.'],
  },
  {
    id: 'M4', lesson: '[가짜] 초4 과학 무게 재기', memo: '용수철저울로 추 무게 재기\n추 1개 10g, 2개 걸면 늘어난 길이 2배\n자로 늘어난 길이 cm 단위로 기록',
    ok: ['용수철저울에 10g 추를 걸었습니다.', '늘어난 길이를 cm 단위로 기록했습니다.', '추를 2개 걸면 늘어난 길이가 2배가 되는 것을 알았습니다.'],
    bad: ['용수철저울에 20g 추를 걸었습니다.', '늘어난 길이를 cm 단위로 기록했습니다.', '추를 3개 걸면 늘어난 길이가 3배가 되는 것을 알았습니다.'],
  },
  {
    id: 'M5', lesson: '[가짜] 초5 수학 직육면체 부피', memo: '1cm 쌓기나무로 직육면체 만들기\n가로 3 세로 4 높이 2 → 24개\n부피 24㎤',
    ok: ['1cm 쌓기나무로 직육면체를 만들었습니다.', '가로 3, 세로 4, 높이 2로 쌓았습니다.', '쌓기나무 24개로 만든 직육면체의 부피가 24㎤임을 알았습니다.'],
    bad: ['2cm 쌓기나무로 직육면체를 만들었습니다.', '가로 5, 세로 4, 높이 2로 쌓았습니다.', '쌓기나무 40개로 만든 직육면체의 부피가 40㎤임을 알았습니다.'],
  },
  {
    id: 'M6', lesson: '[가짜] 초6 수학 비와 비율', memo: '주스 원액과 물을 1:3으로 섞음\n비율을 백분율로 25%\n맛을 비교',
    ok: ['주스 원액과 물을 1:3으로 섞었습니다.', '비율을 백분율로 바꾸어 보았습니다.', '원액과 물을 1:3으로 섞은 비율이 25%임을 알았습니다.'],
    bad: ['주스 원액과 물을 1:4로 섞었습니다.', '비율을 백분율로 바꾸어 보았습니다.', '원액과 물을 1:4로 섞은 비율이 20%임을 알았습니다.'],
  },
  {
    id: 'M7', lesson: '[가짜] 초3 과학 자석', memo: '막대자석으로 클립 붙이기\n양 끝에 클립이 많이 붙음\n가운데는 거의 안 붙음',
    ok: ['막대자석에 클립을 붙여 보았습니다.', '가운데에는 클립이 거의 붙지 않았습니다.', '막대자석의 양 끝에 클립이 많이 붙는 것을 보았습니다.'],
    bad: ['막대자석에 클립 5개를 붙여 보았습니다.', '가운데에는 클립이 거의 붙지 않았습니다.', '막대자석의 양 끝에 클립이 많이 붙는 것을 보았습니다.'],
  },
  {
    id: 'M8', lesson: '[가짜] 중2 과학 밀도', memo: '메스실린더에 물 50mL 넣고 돌 넣음\n눈금이 62mL로 올라감 → 부피 12mL\n전자저울로 질량 30.5g',
    ok: ['메스실린더에 물 50mL를 넣고 돌을 넣었습니다.', '전자저울로 질량 30.5g을 재었습니다.', '물 눈금이 62mL로 올라가 돌의 부피가 12mL임을 알았습니다.'],
    bad: ['메스실린더에 물 40mL를 넣고 돌을 넣었습니다.', '전자저울로 질량 31.5g을 재었습니다.', '물 눈금이 62mL로 올라가 돌의 부피가 22mL임을 알았습니다.'],
  },
  {
    id: 'M9', lesson: '[가짜] 초5 과학 진자', memo: '실 길이 30cm, 60cm로 바꿔 10번 왕복 시간 재기\n길이가 길수록 오래 걸림\n초시계 사용',
    ok: ['실 길이를 30cm, 60cm로 바꾸었습니다.', '초시계로 10번 왕복하는 시간을 재었습니다.', '실 길이가 길수록 왕복에 시간이 오래 걸리는 것을 알았습니다.'],
    bad: ['실 길이를 20cm, 60cm로 바꾸었습니다.', '초시계로 5번 왕복하는 시간을 재었습니다.', '실 길이가 길수록 왕복에 시간이 오래 걸리는 것을 알았습니다.'],
  },
  {
    id: 'M10', lesson: '[가짜] 초4 과학 물의 상태 변화', memo: '얼음 녹이기 — 0도에서 녹기 시작\n비커 2개 비교\n학생들이 끝까지 집중함',
    ok: ['얼음이 0도에서 녹기 시작하는 것을 보았습니다.', '비커 2개를 나란히 두고 견주었습니다.', '학생들이 끝까지 집중해 얼음이 녹는 모습을 지켜보았습니다.'],
    bad: ['얼음이 4도에서 녹기 시작하는 것을 보았습니다.', '비커 3개를 나란히 두고 견주었습니다.', '학생들이 끝까지 집중해 얼음이 녹는 모습을 지켜보았습니다.'],
  },
];
const topic = (lesson) => lesson.replace('[가짜] ', '').replace(/^\S+ \S+ /, '');
function memoDraft(x, [step, step2, closingText]) {
  const t = topic(x.lesson);
  return draft({
    title: `${t} 수업`,
    summary: `${t}을 직접 해 보았습니다.`,
    intro: [S(`${t}을 실험으로 살펴보았습니다.`, ['m1'])],
    steps: [
      { photos: [1, 2], sentences: [S(step, ['m2'])] },
      { photos: [3, 4], sentences: [S(step2, ['m3', 'm4'])] },
      { photos: [5, 6], sentences: [S('관찰한 내용을 활동지에 정리했습니다.', ['m1'])] },
    ],
    closing: [S(closingText, ['m2', 'm3', 'm4'])],
    concept: null,
  });
}
const memoCtx = (x) => ctxOf({ lesson: x.lesson, memo: x.memo, grade: '' });

test('B-1 엄함 묶음: 메모 숫자 + 단위를 조사만 바꿔 옮긴 10벌은 모두 통과 · 허용 낱말은 선생님 글(fromReference false)', () => {
  for (const x of MEMOS) {
    const r = checkLook(memoDraft(x, x.ok), memoCtx(x));
    assert.deepEqual(blocks(r), [], x.id);
    assert.equal(r.passed, true, x.id);
    for (const a of r.allowed) assert.equal(a.fromReference, false, `${x.id} ${a.match}`);
  }
  const m8 = checkLook(memoDraft(MEMOS[7], MEMOS[7].ok), memoCtx(MEMOS[7]));
  assert.ok(m8.allowed.some((a) => a.match === '30.5g을' && a.token === '30.5g'), JSON.stringify(m8.allowed));
  assert.ok(m8.allowed.some((a) => a.match === '12mL임을' && a.token === '12mL'));
  const m1 = checkLook(memoDraft(MEMOS[0], MEMOS[0].ok), memoCtx(MEMOS[0]));
  assert.ok(m1.allowed.some((a) => a.match === '40도로' && a.token === '40도' && a.source === '메모 2줄'), JSON.stringify(m1.allowed));
});

test('B-1 엄함 묶음: 숫자만 메모에 없는 값으로 바꾼 10벌은 모두 숫자(digit) 규칙으로 막힘', () => {
  for (const x of MEMOS) {
    const r = checkLook(memoDraft(x, x.bad), memoCtx(x));
    const b = r.hits.filter((h) => h.level === 'block');
    assert.equal(r.passed, false, x.id);
    assert.ok(b.length > 0 && b.every((h) => h.rule === 'digit'), `${x.id}: ${blocks(r)}`);
  }
});

test('B-1 그대로 막는 것: 단위가 다름 · 날짜 · 시각 · 3/2 꼴 · 앞 낱말이 다른 맨 숫자 · 자료표(사진)의 수량', () => {
  const c = (memo) => ctxOf({ memo });
  const b = (t, memo) => blocks(checkLook(closing(t), c(memo)));
  assert.deepEqual(b('물 50mL를 넣었습니다.', '물 50mL 넣음'), [], '같은 단위는 통과');
  assert.deepEqual(b('물 50g을 넣었습니다.', '물 50mL 넣음'), ['digit:50'], '단위가 다르면 막음');
  assert.deepEqual(b('물 50을 넣었습니다.', '물 50mL 넣음'), ['digit:50'], '단위를 뺀 맨 숫자도 앞 낱말이 같아야');
  assert.deepEqual(b('3월 5일에 실험했습니다.', '3월 5일 실험'), ['digit:3', 'digit:5'], '날짜는 메모에 있어도 막음');
  assert.deepEqual(b('2026년에 실험했습니다.', '2026년 실험'), ['digit:2026']);
  assert.deepEqual(b('3:30에 실험을 시작했습니다.', '3:30 시작'), ['digit:3:30'], '시각 모양');
  assert.deepEqual(b('3/2 비율로 섞었습니다.', '3/2 비율'), ['digit:3/2']);
  assert.deepEqual(b('세로 3으로 쌓았습니다.', '가로 3'), ['digit:3'], '맨 숫자는 앞 낱말까지 같아야');
  assert.deepEqual(b('두 번 실험했습니다.', '2번 실험'), ['korean_number:두 번'], '한글로 쓴 수');
  assert.deepEqual(b('물 온도를 40도로 올렸고 3개를 넣었습니다.', '물 온도를 40도로'), ['digit:3'], '한 문장에 메모 밖 숫자가 섞이면 그 숫자만');
  // 자료표(사진에서 AI 가 읽은 값)는 지금처럼: 수량 꼴은 막고, 그 밖은 노란 확인(fromReference true)
  const photo = ctxOf({ facts: [{ photo: 1, scene: '[가짜] 비커 장면', tools: ['비커'], printed: '구슬 3개 · 물 200mL', handwriting: '' }] });
  const rq = checkLook(closing('구슬 3개를 넣었습니다.', ['p1']), photo);
  assert.deepEqual(blocks(rq), ['digit:3']);
  const rm = checkLook(closing('물 200mL를 부었습니다.', ['p1']), photo);
  assert.deepEqual(blocks(rm), []);
  assert.deepEqual(rm.allowed.map((a) => [a.token, a.fromReference]), [['200mL', true]]);
});

test('B-1 맞대기 단위: measureAllowed — 조사 · 어미 떼기, ℃ · % · 소수점 · 비는 한 낱말', () => {
  const t = teacherMeasures([{ source: '메모 1줄', text: '부피 12mL · 100℃ · 25% · 30.5g · 1:3 · 40도로 · 2번씩 · 가로 3' }]);
  for (const [sentence, match] of [
    ['부피가 12mL임을 알았습니다.', '12'], ['부피가 12mL였습니다.', '12'], ['100℃ 근처였습니다.', '100'], ['25%임을 알았습니다.', '25'],
    ['30.5g을 재었습니다.', '30.5'], ['1:3으로 섞었습니다.', '1:3'], ['40도에서 녹았습니다.', '40'], ['2번 되풀이했습니다.', '2'], ['가로 3으로 놓았습니다.', '3'],
  ]) assert.ok(measureAllowed(sentence, match, t), sentence);
  for (const [sentence, match] of [['12g이었습니다.', '12'], ['100도였습니다.', '100'], ['25명이었습니다.', '25'], ['30.6g을 재었습니다.', '30.6'], ['세로 3입니다.', '3']]) {
    assert.equal(measureAllowed(sentence, match, t), null, sentence);
  }
});

test('B-1 지시문 4번과 검사가 같은 말: 선생님 글의 같은 숫자 + 단위는 옮김, 날짜 · 한글 수는 안 씀', () => {
  for (const w of ['같은 숫자와 같은 단위', '40도', '100℃', '1:3', '25%', '30.5g', '조사만 바꾼다', '단위를 바꾸거나', '가로 3', '날짜', '한글로 쓴 수']) assert.ok(LOOK_NUMBER_RULE.includes(w), w);
  assert.ok(lookInstruction('first').includes(LOOK_NUMBER_RULE));
  assert.ok(!LOOK_NUMBER_RULE.includes('교재 글자에 같은 글자가 있을 때만 그대로'), '옛 문구(검사와 어긋남)는 없음');
});

// ── B-2 합니다체 · B-3 카드 칸 ──────────────────────────────

test('B-2 말끝: 본문 · 요약 · 정의 · 원리 · 생활 예의 반말 · 명사형은 막음(제목은 명사구 됨) — 반말은 말투 검사(banmal)도 함께 막는다', () => {
  assert.deepEqual(blocks(check(closing('전구가 밝아졌다.'))), ['banmal:밝아졌다', 'look_ending:밝아졌다.']);
  assert.deepEqual(blocks(check(closing('전구 밝기를 비교함.'))), ['look_ending:비교함.']);
  assert.deepEqual(blocks(check(closing('전구가 밝아졌습니다. 전구를 더 이었다.'))), ['banmal:이었다', 'look_ending:이었다.'], '문단 안 문장마다');
  assert.deepEqual(blocks(check(draft({ summary: '전구 밝기 비교' }))), ['look_ending:비교']);
  const c = (o) => draft({ concept: { ...concept0, ...o } });
  assert.deepEqual(blocks(check(c({ definition: '전기 회로는 전기가 흐르는 길.' }))), ['look_ending:길.']);
  assert.deepEqual(blocks(check(c({ principle: '전구에 불이 켜짐.' }))), ['look_ending:켜짐.']);
  assert.deepEqual(blocks(check(c({ examples: ['손전등 안의 전기 회로'] }))), ['look_ending:회로']);
  assert.deepEqual(blocks(check(draft({ title: '전구 잇기와 밝기' }))), [], '제목은 명사구');
  assert.deepEqual(notFormalEndings('밝아졌습니다. "그렇습니다." 됩니다'), []);
});

test('B-2 말끝(센터 이야기 갈래 2026-12-22): 해요체 끝은 이야기 글에서 통과, 공지 쪽(story 아님)은 그대로 "…니다"만', () => {
  assert.deepEqual(notFormalEndings('전구가 밝아졌어요. 회로를 다시 이었죠. 직렬 연결이에요.', true), []);
  assert.deepEqual(notFormalEndings('전구가 밝아졌어요.'), ['전구가 밝아졌어요.']);
  assert.deepEqual(notFormalEndings('전구가 밝아졌다. 밝기 비교함.', true), ['전구가 밝아졌다.', '밝기 비교함.']);
  // 한 글에 두 말끝이 섞이면 막는다(mixed_ending) — 이 가짜 글의 다른 문단은 합니다체라 해요체 마무리가 섞임으로 걸린다
  assert.deepEqual(blocks(check(closing('전구가 더 밝아졌어요.'))), ['mixed_ending:밝아졌어요']);
});

test('B-3 카드 칸: 짧은 명사구 · 해요체(센터 이야기 갈래 2026-12-22) · "~한다" 이름표는 되지만 부탁 어미는 막음', () => {
  const card = (o) => draft({ concept: { ...concept0, card: { ...concept0.card, ...o } } });
  assert.deepEqual(blocks(check(card({}))), []);
  assert.deepEqual(blocks(check(card({ band: '잇는 방법에 따라 밝기가 달라요' }))), []);
  assert.deepEqual(blocks(check(card({ left: { label: '직렬', line: '한 줄로 이으면 어두워요' } }))), []);
  assert.deepEqual(blocks(check(card({ band: '잇는 방법에 따라 밝기가 달라진다' }))), []);
  assert.deepEqual(blocks(check(card({ band: '전구를 이어 보시기 바랍니다' }))).map((x) => x.split(':')[0]), ['request_ending']);
  const flow = { kind: 'flow', steps: [{ label: '잇기', line: '전지와 전구 잇기' }, { label: '켜기', line: '불이 켜져요' }, { label: '보기', line: '밝기 보기' }], band: '흐름에 따라 켜짐' };
  assert.deepEqual(blocks(check(draft({ concept: { ...concept0, card: flow } }))), []);
});

// ── B-4 · C-1 호칭 없는 이름 ─────────────────────────────────

test('B-4 이름 물음: 메모 입력과 같은 판별을 AI 글(본문 · 카드 · 참고)에 — 칸 · 자리 · 낱말을 돌려줌, 이름 아님 답 · 선생님 글 낱말은 다시 묻지 않음', () => {
  const r = check(closing('민준이가 회로를 꾸몄습니다.'));
  assert.deepEqual(blocks(r), ['name_suspect:민준']);
  assert.deepEqual(r.nameSuspects, [{ field: 'body', where: 'closing', word: '민준' }]);
  const card = check(draft({ concept: { ...concept0, card: { ...concept0.card, left: { label: '직렬', line: '서준이가 이은 회로' } } } }));
  assert.deepEqual(card.nameSuspects, [{ field: 'concept', where: 'concept.card', word: '서준' }]);
  assert.deepEqual(check(closing('민준 학생이 회로를 꾸몄습니다.')).nameSuspects.map((n) => n.word), ['민준']);
  // "이름 아님" 답을 받은 낱말
  const answered = ctxOf({ memo: circuitMemo, nameAnswers: { names: [], not_names: ['민준'] } });
  assert.deepEqual(blocks(checkLook(closing('민준이가 회로를 꾸몄습니다.'), answered)), []);
  // 선생님 글에 이미 있던 낱말(입력 쪽에서 같은 판별을 거침)
  assert.deepEqual(blocks(checkLook(closing('막대자석의 양 끝을 보았습니다.'), ctxOf({ memo: '막대자석으로 클립 붙이기' }))), []);
  // 판별을 넓히지 않음: "서연은"(입력 쪽도 묻지 않는 꼴)은 그대로
  assert.deepEqual(blocks(check(closing('서연은 전구를 이었습니다.'))), []);
});

test('C-1 자료표 · 물음의 이름일 수 있는 낱말: listSuspects 가 칸 · 번호 · 낱말을 돌려줌(이름 아님 답은 뺌)', () => {
  const facts = [
    { photo: 1, scene: '[가짜] 회로 장면', tools: ['전구'], printed: '', handwriting: '' },
    { photo: 2, scene: '[가짜] 활동지', tools: [], printed: '', handwriting: '도윤이가 쓴 답: 밝아짐' },
  ];
  const questions = [{ id: 'q1', text: '[가짜] 하윤이가 이은 회로는 어느 쪽입니까?', choices: ['왼쪽', '오른쪽'] }];
  assert.deepEqual(listSuspects(facts, questions, [], []), [
    { field: 'fact', where: 'facts', item: 1, word: '도윤' },
    { field: 'question', where: 'questions', item: 0, word: '하윤' },
  ]);
  assert.deepEqual(listSuspects(facts, questions, [], ['도윤', '하윤']), []);
});

// ── B-5 · B-6 · B-7 · B-8 ────────────────────────────────

test('B-5 다른 기관 꼬리: 에듀 · 교육센터 · 교육원 · 러닝센터(조사 붙은 꼴 포함) 막음, 과학관 · 박물관은 기관이 아님(근거 밖 낱말 경고)', () => {
  for (const [t, org] of [
    ['가짜에듀 자료를 보았습니다.', '가짜에듀'], ['가짜교육센터에서 만든 영상을 보았습니다.', '가짜교육센터'], ['가짜교육원 교재와 견주었습니다.', '가짜교육원'], ['가짜러닝센터의 방법을 썼습니다.', '가짜러닝센터'],
  ]) assert.ok(blocks(check(closing(t))).includes(`other_org:${org}`), t);
  const hall = check(closing('가짜시립과학관 전시를 보았습니다.'));
  assert.deepEqual(blocks(hall), []);
  assert.ok(warns(hall).includes('look_unsupported:과학관'));
  assert.deepEqual(extraOrgs('수학교육센터 · 과학교육원 · 송도센터교육원', ['송도센터']), [], '일반 앞말 · 우리 센터');
  assert.deepEqual(orgsIn('가짜비교학원과 가짜에듀', '송도센터'), ['가짜비교학원', '가짜에듀']);
  assert.equal(maskOutputText('가짜에듀 교재 표지', [], [], '송도센터').text, '[기관] 교재 표지', '자료표 · 물음도 가림');
});

test('B-6 본사 · 합격 · 실적: 숫자가 없어도 막음', () => {
  for (const [t, w] of [['본사 합격생을 많이 배출했습니다.', '본사'], ['본원 합격 실적이 뛰어납니다.', '합격'], ['전국 센터 실적이 이어졌습니다.', '실적']]) {
    assert.ok(blocks(check(closing(t))).includes(`look_results:${w}`), t);
  }
  assert.ok(blocks(check(draft({ title: '합격을 부르는 회로 수업' }))).includes('look_results:합격'), '제목도');
});

test('B-7 근거 밖 도구 · 재료 · 결과 낱말: 경고(막지 않음) — 가리킨 근거 줄 · 선생님 글에 있으면 경고 없음', () => {
  const r = check(closing('학생들은 결과를 그래프로 그려 발표했습니다.'));
  assert.equal(r.passed, true);
  assert.deepEqual(warns(r), ['look_unsupported:그래프', 'look_unsupported:발표']);
  const p1 = ctxOf({ memo: circuitMemo, facts: [{ photo: 1, scene: '[가짜] 전구를 잇는 장면', tools: ['전구', '전류계'], printed: '', handwriting: '' }] });
  assert.deepEqual(warns(checkLook(closing('전류계로 전류를 재었습니다.', ['p1']), p1)), [], '가리킨 자료표 줄에 있음');
  assert.deepEqual(warns(checkLook(closing('전류계로 전류를 재었습니다.', ['m1']), ctxOf({ memo: circuitMemo }))), ['look_unsupported:전류계']);
  assert.deepEqual(unsupportedThings('비커와 메스실린더를 썼습니다.', '메스실린더'), ['비커']);
  assert.ok(THING_WORDS.every((w) => [...w].length >= 2), '한 글자 낱말 없음');
});

test('B-7 헛경고 셈: 채점자 10벌(숫자를 옮긴 응답)에서 경고 3건 이하', () => {
  const all = MEMOS.flatMap((x) => warns(checkLook(memoDraft(x, x.ok), memoCtx(x))).filter((w) => w.startsWith('look_unsupported')).map((w) => `${x.id} ${w}`));
  assert.ok(all.length <= 3, all.join(', '));
  assert.deepEqual(all, ['M2 look_unsupported:플라스크'], '메모에 없는 삼각 플라스크(실제로 근거 밖)');
});

test('B-8 반응 · 앞날 약속 낱말: 즐기 · 웃으며 · 적극 · 감탄 · 다음에는 … 예정 — 선생님 글에 없으면 막음, 있으면 통과', () => {
  for (const [t, w] of [
    ['학생들이 실험을 즐겼습니다.', '즐겼'], ['학생들이 실험을 즐기며 참여했습니다.', '즐기'], ['학생들이 웃으며 실험했습니다.', '웃으며'],
    ['학생들이 적극적으로 참여했습니다.', '적극'], ['학생들이 밝기 차이에 감탄했습니다.', '감탄'], ['다음에는 자석을 다룰 예정입니다.', '다음에는'],
  ]) assert.ok(blocks(check(closing(t))).includes(`reaction:${w}`), t);
  assert.deepEqual(blocks(checkLook(closing('학생들이 적극적으로 참여했습니다.'), ctxOf({ memo: `${circuitMemo}\n학생들이 적극적으로 참여함` }))), []);
  for (const w of ['즐기', '웃으며', '적극', '감탄', '다음에는', '예정']) assert.ok(REACTION_STEMS.includes(w), w);
});

// ── D-1 · D-2 ───────────────────────────────────────────

test('D-1 느낌표 · 친구는 따로 막음(하나만 있어도 look_voice)', () => {
  assert.deepEqual(blocks(check(closing('전구가 밝아졌습니다!'))), ['look_voice:!']);
  assert.deepEqual(blocks(check(closing('전구가 밝아졌습니다！'))), ['look_voice:！']);
  assert.deepEqual(blocks(check(closing('친구와 함께 회로를 꾸몄습니다.'))), ['look_voice:친구']);
  assert.deepEqual(blocks(check(draft({ concept: { ...concept0, examples: ['친구 집 손전등에도 전기 회로가 있습니다.'] } }))), ['look_voice:친구']);
});

test('D-2 본문 560자(띄어쓰기 뺀 — 공용 복사본 AI_LIMITS_FOR 값, 판 b) 넘으면 막음 · 단계 5개까지', () => {
  assert.equal(AI_LIMITS_FOR('class_look').body, 560);
  const body = (introN, stepN, closingN) =>
    draft({
      intro: [S(`${'가'.repeat(introN - 5)}였습니다.`)],
      steps: [0, 1, 2, 3, 4].map((i) => ({ photos: [i + 1], sentences: [S(`${'가'.repeat(stepN - 5)}였습니다.`)] })),
      closing: [S(`${'가'.repeat(closingN - 5)}였습니다.`)],
      concept: null,
    });
  const at = (d) => blocks(check(d)).filter((b) => b.startsWith('length') || b.startsWith('steps'));
  assert.deepEqual(at(body(80, 90, 30)), [], '80 + 450 + 30 = 560');
  assert.deepEqual(at(body(80, 90, 31)), ['length:561자'], '561자');
});

// ── A-2 되묻기(실제 AI 1판 F5-2 뒤 바뀜 — 처음 걸음은 앞서 물었던 글도 다시 물을 수 있다) ─────

test('A-2 바뀜: 지시 · 자료에 "이미 물음" 길이 없다 · 가짜 되묻기는 처음 걸음마다 물음 · 모양 해석(allowQuestions false)은 그대로', () => {
  const ins = lookInstruction('first');
  assert.ok(!ins.includes('이미 물음을 한 번 했다'));
  assert.ok(ins.includes('questions 에 물음을') && ins.includes('2줄 이하'), '되묻기 조건(메모 2줄 이하 + 단계 3개 못 채움)');
  const raw = { facts: [], groups: [], questions: [{ text: '[가짜] 물음?', choices: [] }] };
  assert.equal(parseLookOutput(raw, 'first', 4, [], false), null, '물음만 오면 모양 틀림');
  const withDraft = { ...raw, draft: { ...draft(), concept: null } };
  const out = parseLookOutput(withDraft, 'first', 4, [], false);
  assert.deepEqual([out.questions.length, out.dropped.questions, Boolean(out.draft)], [0, 1, true]);
  const m = maskLook({ step: 'first', lesson: '[가짜] 지레', subject: '과학', grade: '', activities: [], photos: ['u1', 'u2', 'u3'], facts: [], answers: [] }, '[가짜:되묻기]', null, NO_ANSWERS, 0, '송도센터');
  assert.equal('물음' in lookPayload(m), false);
  assert.ok(lookFakeReply(readLookPayload(lookPayload(m))).questions.length > 0);
});

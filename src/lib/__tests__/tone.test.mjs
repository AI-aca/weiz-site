/**
 * 말투 기준(src/lib/tone.ts) 시험.
 * 실행: node --test src/lib/__tests__/tone.test.mjs (서버 · 키 · DB 없이, 실제 AI 호출 없음)
 *
 * 자료
 *   fixtures/tone-ai-24.json     — AI 글 만들기 실제 호출 시험 24건(2026-12-09, [가짜] 입력, 청라센터). AI 출력 그대로.
 *   fixtures/tone-samples.json   — 말투 기준 초안 3절 예문(사람이 쓴 [가짜] 예문). B안(채택)은 걸림 0, C안(해요체)은 걸림.
 *   fixtures/tone-review-90.json — PR #90 독립 채점표의 글 30벌 · 과장 14벌 · 날짜 표(기대 값은 총괄 결정 2026-12-10).
 *   fixtures/tone-review-90-2.json — 2차 채점표의 새 글 26벌(넓어진 규칙 오탐 · 퇴행).
 *   fixtures/tone-normal-66.json — 정상 안내문 문장 66개. 규칙을 고치기 전에 먼저 만들었다 — 걸리면 문장이 아니라 규칙을 좁힌다.
 *   docs/19-tone-and-voice.md    — 7-1 기준 값 표 · 7-2 규칙 표 · 예문을 tone.ts 와 견준다("문서 = 코드").
 *
 * 값 · 목록 묶기: 목록의 항목마다 그 항목만 잡는 예문을 둔다(ITEM_SAMPLES). 목록에서 항목을 지우면 그 예문이 안 잡혀 실패하고,
 * 예문 없이 항목을 더하면 "항목 = 예문" 시험이 실패한다. 숫자는 경계 양쪽(22/23자 등)으로 묶는다.
 * 시험 이름 머리: "재현" · "채점표" · "걸림" · "경고" · "통과" · "항목" · "경계" · "문서" · "성능" · "날짜" · "못 잡음(한계)"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as tone from '../tone.ts';
import { cpuGrowth } from './linear-time.mjs';
import { aiTextCheck } from '../ai-guard.ts';

const {
  ADDRESS,
  bigramSimilarity,
  BLOCK_RULES_FOR_AI,
  EMPTY_WORDS,
  EMPTY_WORDS_WARN,
  ENDINGS,
  GENRE,
  EXAGGERATION_PERCENT,
  EXAGGERATION_WORDS,
  findExaggeration,
  formatCenterCount,
  formatKoDate,
  HAEYO_FORM,
  HIDDEN_FILLERS,
  LITERARY,
  NOTATION,
  SENTENCE,
  splitSentences,
  STOCK_PHRASES,
  stripToneHidden,
  SUMMARY,
  TITLE,
  TONE_RULE_LABEL,
  TONE_VERSION,
  toneCheck,
} = tone;

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const AI = load('tone-ai-24.json').posts;
const SAMPLES = Object.fromEntries(load('tone-samples.json').samples.map((s) => [s.id, s]));
const REVIEW = load('tone-review-90.json');
const REVIEW2 = load('tone-review-90-2.json').posts;
const NORMAL = load('tone-normal-66.json').sentences;
const DOC = readFileSync(new URL('../../../docs/19-tone-and-voice.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const AIC = { source: 'ai' };
const NOW_2026 = '2026-12-09T12:00:00+09:00';
const rules = (r) => r.hits.map((h) => h.rule);
const show = (r) => JSON.stringify(r.hits.map((h) => `${h.field}:${h.rule}/${h.level}:${h.match}`));
const countDocs = (pred, ctx = AIC) => AI.filter((p) => pred(toneCheck(p, ctx).hits)).length;
const hasHit = (rule, field, extra) => (hits) => hits.some((h) => h.rule === rule && (!field || h.field === field) && (!extra || extra(h)));
const ZW = (s) => s.replaceAll('{ZWSP}', '​');

// ── 재현: 실제 AI 글 24건 ─────────────────────────────────

test('재현: 자료는 24건이다', () => assert.equal(AI.length, 24));

test('재현: 제목이 센터 이름("청라센터")으로 시작 24/24 · "안내"로 끝남 24/24', () => {
  assert.equal(countDocs(hasHit('center_start', 'title', (h) => h.match === '청라센터')), 24);
  assert.equal(countDocs(hasHit('center_start', 'title'), { source: 'ai', centerNames: ['송도센터', '청라센터'] }), 24);
  assert.equal(countDocs(hasHit('title_end', 'title', (h) => h.match === '안내')), 24);
});

test('재현: 요약 · 본문 첫 문장도 센터 이름으로 시작 24/24', () => {
  assert.equal(countDocs(hasHit('center_start', 'summary')), 24);
  assert.equal(countDocs(hasHit('center_start', 'body')), 24);
});

test('재현: "주시기 바랍니다"가 든 글 20건, 모두 AI 문장 걸림', () => {
  assert.equal(countDocs(hasHit('request_ending', null, (h) => h.match.replace(/\s/g, '') === '주시기바랍니다')), 20);
  for (const p of AI) for (const h of toneCheck(p, AIC).hits.filter((x) => x.rule === 'request_ending')) assert.equal(h.level, 'block');
});

test('재현: 요약과 본문 첫 문장 겹침 0.5 이상 5건(01 1.00 · 05 0.78 · 12 0.77 · 17 0.67 · 21 0.50)', () => {
  const found = AI.flatMap((p) => toneCheck(p).hits.filter((h) => h.rule === 'summary_repeat').map((h) => `${p.no}:${h.match.replace('겹침 ', '')}`));
  assert.deepEqual(found, ['01:1.00', '05:0.78', '12:0.77', '17:0.67', '21:0.50']);
});

test('재현: 본문이 표 · 일정 상자를 가리킴 24/24 · 요약 속 부탁 9/24(부탁 어미만) · 요약 두 문장 이상 15/24', () => {
  assert.equal(countDocs(hasHit('box_pointer', 'body')), 24);
  assert.equal(countDocs(hasHit('summary_request', 'summary')), 9);
  // 11 · 15 의 요약 "…에서 확인하실 수 있습니다"는 부탁 어미가 아니라 빠진다(총괄 결정 2026-12-10 2차)
  for (const no of ['11', '15']) assert.ok(!toneCheck(AI.find((p) => p.no === no)).hits.some((h) => h.rule === 'summary_request'), no);
  assert.equal(countDocs(hasHit('summary_multi', 'summary')), 15);
});

test('재현: AI 문장 걸림 없이 지나가는 글은 04 · 16 둘(경고는 있음) · 사람 글로 보면 24건 모두 걸림 0', () => {
  assert.deepEqual(AI.filter((p) => toneCheck(p, AIC).passed).map((p) => p.no), ['04', '16']);
  for (const p of AI) {
    const r = toneCheck(p);
    assert.equal(r.blocks, 0, `${p.no} ${show(r)}`);
    if (['04', '16'].includes(p.no)) assert.ok(toneCheck(p, AIC).warns > 0);
  }
});

test('재현: "원장이 직접" 08 · 24 · 상투 문구 든 글 12건(12 "자세히 안내해 드립니다" · 16 "참석을 바랍니다" 포함)', () => {
  assert.deepEqual(AI.filter((p) => rules(toneCheck(p)).includes('principal_direct')).map((p) => p.no), ['08', '24']);
  assert.equal(countDocs(hasHit('stock_phrase')), 12);
  assert.ok(toneCheck(AI.find((p) => p.no === '16')).hits.some((h) => h.rule === 'stock_phrase' && h.match === '참석을 바랍니다'));
  assert.ok(toneCheck(AI.find((p) => p.no === '12')).hits.some((h) => h.rule === 'stock_phrase' && h.match === '자세히 안내해 드립니다'));
});

// ── 초안 3절 예문 ──────────────────────────────────────

test('통과: 초안 B안 예문은 AI 문장으로 보아도 걸림 0(경고: B-1 요약 두 문장 · 겹침, B-2 제목 길이 · 요약 두 문장)', () => {
  const b1 = toneCheck(SAMPLES['B-1'], AIC);
  const b2 = toneCheck(SAMPLES['B-2'], AIC);
  assert.equal(b1.blocks + b2.blocks, 0);
  assert.deepEqual(rules(b1), ['summary_multi', 'summary_repeat']);
  assert.deepEqual(rules(b2), ['title_long', 'summary_multi']);
});

test('통과: 초안 A안 예문 걸림 0(A-1 표 가리킴만 경고)', () => {
  assert.deepEqual(rules(toneCheck(SAMPLES['A-1'], AIC)), ['box_pointer']);
  assert.deepEqual(toneCheck(SAMPLES['A-2'], AIC).hits, []);
});

test('걸림: 초안 C안(해요체)은 AI 문장이면 걸림, 사람 글이면 같은 곳이 경고', () => {
  for (const [id, n] of [['C-1', 7], ['C-2', 8]]) {
    const ai = toneCheck(SAMPLES[id], AIC);
    assert.equal(ai.passed, false);
    assert.equal(ai.hits.filter((h) => h.rule === 'haeyo' && h.level === 'block').length, n, `${id} ${show(ai)}`);
    const human = toneCheck(SAMPLES[id]);
    assert.equal(human.passed, true);
    assert.equal(human.hits.filter((h) => h.rule === 'haeyo' && h.level === 'warn').length, n);
  }
});

// ── 채점표 글 30벌 · 과장 14벌 · 날짜 표 ─────────────────────

const buildReview = (p) => {
  if (p.lengths) {
    const L = p.lengths;
    return { title: '다'.repeat(L.title), summary: `${'가'.repeat(L.summary - 2)}다.`, body: L.body.map((n) => `${'나'.repeat(n - 2)}다.`).join(' ') };
  }
  const d = {};
  for (const k of ['title', 'summary', 'body']) {
    if (p.draft[k] === undefined) continue;
    d[k] = ZW(p.draft[k]);
    if (p.nfd) d[k] = d[k].normalize('NFD');
  }
  return d;
};

test('채점표: 글 30벌 — 기대(총괄 결정 반영)와 같다', () => {
  assert.equal(REVIEW.posts.length, 30);
  for (const p of REVIEW.posts) {
    const r = toneCheck(buildReview(p), p.ctx);
    assert.deepEqual({ passed: r.passed, hits: r.hits.map((h) => `${h.field}:${h.rule}/${h.level}:${h.match}`) }, p.expect, p.id);
  }
});

test('채점표: 좋은 글 G01~G09 · A01 · A02 는 걸림 0 · 경고 0', () => {
  for (const p of REVIEW.posts.filter((x) => x.id.startsWith('G') || ['A01', 'A02'].includes(x.id))) assert.deepEqual(toneCheck(buildReview(p), p.ctx).hits, [], p.id);
});

test('채점표: 과장 14벌', () => {
  assert.equal(REVIEW.exaggeration.length, 14);
  for (const e of REVIEW.exaggeration) {
    const text = e.nfd ? ZW(e.text).normalize('NFD') : ZW(e.text);
    assert.deepEqual(findExaggeration(text).map((x) => x.match), e.expect, e.text);
  }
});

test('채점표: 날짜 표(지금 2026-12-09 한국 시각)', () => {
  for (const [value, opts, expected] of REVIEW.dates) assert.equal(formatKoDate(value, { now: '2026-12-09T12:00:00+09:00', ...opts }), expected, `${value} ${JSON.stringify(opts)}`);
});

// ── 항목마다 예문(목록 ↔ 동작 묶기) ─────────────────────────

/** 목록 항목 → 그 항목이 잡는 예문 */
const ITEM_SAMPLES = {
  address: {
    아이: '아이가 복습합니다.',
    아이들: '아이들이 모입니다.',
    '우리 아이': '우리 아이 공부법을 다룹니다.',
    여러분: '학생 여러분을 모십니다.',
    부모님: '부모님과 이야기합니다.',
    어머님: '어머님께 알려 드립니다.',
    아버님: '아버님도 오십니다.',
    '당 센터': '당 센터에서 엽니다.',
    '저희 센터': '저희 센터에서 엽니다.',
    본원: '본원에서 엽니다.',
  },
  titleEnd: { 안내: '입체도형 반 안내', 공지: '입체도형 반 공지', 소식: '입체도형 반 소식' },
  stock: {
    '관심과 참여': '관심과 참여로 채웁니다.',
    '참여(참석)를 바랍니다': '많은 참석을 바랍니다.',
    '관심 부탁드립니다': '관심 부탁드립니다.',
    '편하게 문의': '편하게 문의해 주세요.',
    '친절히 · 자세히 안내해 드립니다': '자세하게 안내해 드립니다.',
    '도움이 되기를 바랍니다': '도움이 되기를 바랍니다.',
  },
  empty: {
    체계적: '체계적', 차근차근: '차근차근', 탄탄: '탄탄', '깊이 있는': '깊이 있게', 유익한: '유익하게', 실질적: '실질적',
    다양한: '다양하고', 효과적: '효과적', 획기적: '획기적', 놀라운: '놀랍게', 탁월한: '탁월하고', 친절히: '친절하게', 편하게: '편하게',
  },
  literary: { 및: '수학 및 과학을 다룹니다.', 통해: '실험을 통해서 익힙니다.', 아울러: '아울러 살펴봅니다.', 해당: '해당 반은 심화 반입니다.' },
  exaggeration: {
    '최상(최상위 빼고)': '최상의 수업입니다',
    '최고의 · 최고급 · 최고 수준': '최고급 교재',
    최초: '지역 최초로 엽니다',
    유일: '유일한 반입니다',
    독점: '독점 교재',
    완벽: '완벽하게 대비합니다',
    보장: '성적 보장',
    책임지고: '책임지고 지도합니다',
    '반드시 합격': '반드시 합격합니다',
    단연: '단연 앞섭니다',
    '비교 불가': '비교 불가 수업',
    명문: '명문 진학반',
    특급: '특급 강의',
    프리미엄: '프리미엄 반',
  },
  haeyoBefore: {
    아: '같이 놀아요.', 어: '함께 먹어요.', 여: '공부하여요.', 해: '함께 해요.', 에: '수학 반이에요.', 예: '첫 수업은 내일 거예요.',
    네: '잘 맞네요.', 군: '잘 풀었군요.', 까: '왜 떴을까요?', 나: '어떻게 푸나요?', 래: '같이 할래요?', 게: '먼저 풀게요.',
    대: '내일 온대요.', 데: '조금 어려운데요.', 지: '함께 풀지요.', 세: '실험을 좋아하세요.',
  },
  haeyoVowel: { ㅏ: '답이 달라요.', ㅓ: '글씨를 써요.', ㅕ: '불을 켜요.', ㅝ: '함께 배워요.' },
  haeyoSyllable: { 봐: '접어 봐요.', 와: '친구가 와요.', 놔: '교구를 놔요.', 돼: '모두 돼요.', 봬: '내일 봬요.' },
  haeyoQuestion: { 가: '어디로 가요?' },
  forbidRequest: {
    '~해 주시기 바랍니다': '확인해 주시기 바랍니다.',
    '~해 주시길 바랍니다': '확인해 주시길 바랍니다.',
    '~해 주시기를 바랍니다': '확인해 주시기를 바랍니다.',
    '~해 주시기 바라며': '확인해 주시기 바라며, 준비합니다.',
    '~하시기 바랍니다': '신청하시기 바랍니다.',
    '~부탁합니다': '참여 부탁합니다.',
    '~부탁드립니다': '참여 부탁드립니다.',
    '~부탁드리겠습니다': '참여 부탁드리겠습니다.',
  },
  forbidHaeyo: {
    '~아요 · ~어요 · ~여요 · ~해요': '함께 해요.',
    '~에요 · ~예요': '수학 반이에요.',
    '~네요': '잘 맞네요.',
    '~군요': '잘 풀었군요.',
    '~죠 · ~지요': '함께 풀죠.',
    '~까요': '왜 떴을까요?',
    '~나요': '어떻게 푸나요?',
    '~래요': '같이 할래요?',
    '~게요': '먼저 풀게요.',
    '~대요 · ~데요': '조금 어려운데요.',
    '~세요(부탁 "~주세요" 빼고)': '실험을 좋아하세요.',
    '줄어든 꼴(써요 · 켜요 · 배워요 · 봐요 · 돼요 · 가요?)': '함께 배워요.',
  },
};

const ruleHit = (draft, rule, ctx = {}) => toneCheck(draft, ctx).hits.some((h) => h.rule === rule);

test('항목: 목록마다 예문이 정확히 하나씩 있다(항목을 더하면 예문도 더한다)', () => {
  const eq = (list, samples, name) => assert.deepEqual([...list].sort(), Object.keys(samples).sort(), name);
  eq(ADDRESS.forbid, ITEM_SAMPLES.address, 'ADDRESS.forbid');
  eq(TITLE.forbidEnd, ITEM_SAMPLES.titleEnd, 'TITLE.forbidEnd');
  eq(STOCK_PHRASES.map((p) => p.label), ITEM_SAMPLES.stock, 'STOCK_PHRASES');
  eq(EMPTY_WORDS.map((e) => e.word), ITEM_SAMPLES.empty, 'EMPTY_WORDS');
  eq(LITERARY.map((l) => l.word), ITEM_SAMPLES.literary, 'LITERARY');
  eq(EXAGGERATION_WORDS.map((e) => e.label), ITEM_SAMPLES.exaggeration, 'EXAGGERATION_WORDS');
  eq(HAEYO_FORM.before, ITEM_SAMPLES.haeyoBefore, 'HAEYO_FORM.before');
  eq(HAEYO_FORM.contractVowels, ITEM_SAMPLES.haeyoVowel, 'HAEYO_FORM.contractVowels');
  eq(HAEYO_FORM.contractSyllables, ITEM_SAMPLES.haeyoSyllable, 'HAEYO_FORM.contractSyllables');
  eq(HAEYO_FORM.questionOnly, ITEM_SAMPLES.haeyoQuestion, 'HAEYO_FORM.questionOnly');
  eq(ENDINGS.forbidRequest, ITEM_SAMPLES.forbidRequest, 'ENDINGS.forbidRequest');
  eq(ENDINGS.forbidHaeyo, ITEM_SAMPLES.forbidHaeyo, 'ENDINGS.forbidHaeyo');
});

test('항목: 호칭 하나하나 · 조사 · 띄어쓰기 두 칸', () => {
  for (const [w, s] of Object.entries(ITEM_SAMPLES.address)) assert.ok(ruleHit({ body: s }, 'address'), w);
  for (const s of ['아이만 봅니다.', '아이처럼 배웁니다.', '아이하고 풉니다.', '아이보다 먼저.', '아이까지 옵니다.', '우리  아이 공부.', '저희  센터입니다.', '당  센터에서 엽니다.']) {
    assert.ok(ruleHit({ body: s }, 'address'), s);
  }
  for (const s of ['학부모님과 이야기를 나눕니다.', '학생이 아이디어를 냅니다.', '아이로봇 교구를 씁니다.', '가정에서 자녀와 나눌 수학 대화를 다룹니다.']) assert.ok(!ruleHit({ body: s }, 'address'), s);
});

test('항목: 제목 끝말 하나하나', () => {
  for (const [w, s] of Object.entries(ITEM_SAMPLES.titleEnd)) assert.ok(toneCheck({ title: s }).hits.some((h) => h.rule === 'title_end' && h.match === w), w);
  assert.ok(!ruleHit({ title: '안내 데스크에서 나누는 수학 대화' }, 'title_end'));
});

test('항목: 상투 문구 하나하나', () => {
  for (const [w, s] of Object.entries(ITEM_SAMPLES.stock)) assert.ok(ruleHit({ body: s }, 'stock_phrase'), w);
  for (const s of ['친절히 안내해 드립니다.', '친절하게 안내해 드리겠습니다.', '도움이 되길 바랍니다.', '많은 참여 바랍니다.']) assert.ok(ruleHit({ body: s }, 'stock_phrase'), s);
});

test('항목: 빈 수식어 하나하나(다른 하나와 짝지으면 경고, 혼자면 통과)', () => {
  const words = Object.entries(ITEM_SAMPLES.empty);
  for (const [w, s] of words) {
    const other = w === '체계적' ? '차근차근' : '체계적';
    const r = toneCheck({ body: `${s} ${other} 배웁니다.` });
    const hit = r.hits.find((h) => h.rule === 'empty_words');
    assert.ok(hit && hit.match.split(' · ').includes(w), `${w} ${show(r)}`);
  }
});

test('항목: 딱딱한 연결어 하나하나 · 동사 "해당하다"는 통과', () => {
  for (const [w, s] of Object.entries(ITEM_SAMPLES.literary)) assert.ok(toneCheck({ body: s }).hits.some((h) => h.rule === 'literary' && h.why.includes(`"${w}"`)), w);
  for (const s of ['실험을 통한 배움.', '실험을 통하여 익힙니다.']) assert.ok(ruleHit({ body: s }, 'literary'), s);
  for (const s of ['심화 반에 해당합니다.', '해당할 수 있습니다.', '해당될 때 알립니다.', '해당한 학생입니다.', '해당하는 학생입니다.']) assert.ok(!ruleHit({ body: s }, 'literary'), s);
});

test('항목: 과장 낱말 하나하나 · 100% 는 성과 낱말과 함께일 때만', () => {
  for (const [label, s] of Object.entries(ITEM_SAMPLES.exaggeration)) assert.equal(findExaggeration(s).length, 1, `${label}: ${s}`);
  assert.equal(findExaggeration('합격률 100%').length, 1);
  assert.equal(findExaggeration('합격보장 반').length, 1);
  for (const s of ['최상위 선발반', '내신 최상위', '최상위권 대비', '자유일기', '보유일수', '안전보장 장치', '설명문', '판단연습', '농도 100% 용액', 'width: 100%', '문제 1000개', '100%를 채운 컵. 합격 발표는 다음입니다']) {
    assert.deepEqual(findExaggeration(s), [], s);
  }
  assert.equal(EXAGGERATION_PERCENT.outcome.test('만족'), true);
});

test('항목: 해요체 꼴 하나하나(HAEYO_FORM) — 그 꼴 하나로만 잡힌다', () => {
  const groups = [ITEM_SAMPLES.haeyoBefore, ITEM_SAMPLES.haeyoVowel, ITEM_SAMPLES.haeyoSyllable, ITEM_SAMPLES.haeyoQuestion];
  for (const g of groups) {
    for (const [k, s] of Object.entries(g)) {
      const r = toneCheck({ body: s }, AIC);
      assert.equal(r.hits.filter((h) => h.rule === 'haeyo' && h.level === 'block').length, 1, `${k}: ${s} ${show(r)}`);
    }
  }
  assert.ok(ruleHit({ title: '함께 배워요' }, 'haeyo', AIC));
});

test('통과: "요"로 끝나는 명사는 명사 목록 없이 빠진다 — 문장 끝 · 쉼표 · 괄호 · 물결표 · 제목 끝 어디서나', () => {
  const nouns = ['월요', '화요', '수요', '목요', '금요', '토요', '일요', '강요', '요요', '민요', '가요', '동요', '개요', '소요', '필요', '불필요', '중요', '주요', '수업개요', '전래동요'];
  for (const n of nouns) {
    for (const d of [{ body: `이번 반은 ${n}.` }, { body: `${n}, 다음 차례입니다.` }, { body: `${n}(설명) 반입니다.` }, { body: `${n}~토요 반입니다.` }, { title: `도형 반 ${n}` }]) {
      assert.deepEqual(toneCheck(d, AIC).hits.filter((h) => h.rule === 'haeyo'), [], JSON.stringify(d));
    }
  }
  // 꼴이 겹치는 "가요"는 물음표 앞에서만
  assert.ok(ruleHit({ body: '어디로 가요?' }, 'haeyo', AIC));
  assert.ok(ruleHit({ body: '정말 "가요?" 하고 물었습니다' }, 'haeyo', AIC));
});

test('경고: 따옴표 안 인용은 AI 문장이어도 경고 · 문장 전체를 감싼 것 · 닫히지 않은 것은 인용이 아니다', () => {
  const q = toneCheck({ body: '학생들은 "왜 떴을까요?"라고 물었습니다.' }, AIC);
  assert.deepEqual(q.hits.map((h) => `${h.rule}/${h.level}`), ['haeyo/warn']);
  assert.match(q.hits[0].why, /인용/);
  assert.equal(toneCheck({ body: "학생은 '확인해 주시기 바랍니다'라는 말을 따라 읽었습니다." }, AIC).blocks, 0);
  // 감싸기만 한 것 · 닫히지 않은 것 · 여는 따옴표 없는 것은 걸림 그대로
  for (const s of ['"함께 배워요."', '“함께 배워요.”', '"함께 배워요.', '함께 배워요"라고']) assert.equal(toneCheck({ body: s }, AIC).blocks, 1, s);
});

test('항목: 금지 부탁 어미 하나하나 — AI 문장이면 걸림', () => {
  for (const [w, s] of Object.entries(ITEM_SAMPLES.forbidRequest)) {
    assert.ok(toneCheck({ body: s }, AIC).hits.some((h) => h.rule === 'request_ending' && h.level === 'block'), w);
  }
});

test('항목: 해요체 꼴 하나하나 — AI 문장이면 걸림, "~주세요"는 통과', () => {
  for (const [w, s] of Object.entries(ITEM_SAMPLES.forbidHaeyo)) assert.ok(toneCheck({ body: s }, AIC).hits.some((h) => h.rule === 'haeyo' && h.level === 'block'), w);
  for (const s of ['반을 골라 주세요.', '연락주세요.', '공책을 주세요.', '적어 와 주세요.', '어린이 가요 부르기를 합니다.']) assert.deepEqual(toneCheck({ body: s }, AIC).hits, [], s);
});

test('걸림: 문장 가운데 해요체 — 쉼표 앞 · 괄호 앞 · 붙은 마침표 앞', () => {
  for (const d of [{ summary: '도형이 쉬워져요, 재미있게 배웁니다.' }, { title: '직접 접어 봐요 (준비물 없음)' }, { body: '전개도를 접어 봐요.수업 안에서 정리합니다.' }]) {
    assert.ok(ruleHit(d, 'haeyo', AIC), JSON.stringify(d));
  }
  assert.ok(!ruleHit({ body: '좋아요 버튼을 누릅니다.' }, 'haeyo', AIC)); // 뒤가 낱말로 이어지면 보지 않는다
});

test('항목: 걸림 규칙은 BLOCK_RULES_FOR_AI 넷뿐(해요체 · 부탁 어미 · 반말 · 말끝 섞임) · 사람 글은 늘 경고', () => {
  assert.deepEqual([...BLOCK_RULES_FOR_AI], ['haeyo', 'request_ending', 'banmal', 'mixed_ending']);
  const all = { title: '청라센터 반 안내!', summary: '아래 표를 확인해 주세요. 둘째 문장입니다.', body: '함께 배워요. 확인해 주시기 바랍니다. 아이가 옵니다.' };
  for (const h of toneCheck(all, AIC).hits) assert.equal(h.level, BLOCK_RULES_FOR_AI.includes(h.rule) ? 'block' : 'warn', h.rule);
  for (const src of ['human', 'site']) assert.ok(toneCheck(all, { source: src }).hits.every((h) => h.level === 'warn'));
});

// ── 경계(숫자 묶기) ─────────────────────────────────────

test('경계: 제목 권장 길이 — TITLE.recommend 자는 통과, 한 자 더하면 경고', () => {
  assert.equal(TITLE.recommend, 22);
  assert.ok(!ruleHit({ title: '다'.repeat(22) }, 'title_long'));
  assert.ok(ruleHit({ title: '다'.repeat(23) }, 'title_long'));
});

test('경계: 요약 — 60자 통과 · 61자 경고 · 문장 길이 경고 없음 · 두 문장이면 경고', () => {
  assert.deepEqual(toneCheck({ summary: `${'가'.repeat(58)}다.` }).hits, []);
  assert.deepEqual(rules(toneCheck({ summary: `${'가'.repeat(59)}다.` })), ['summary_long']);
  assert.deepEqual(rules(toneCheck({ summary: '도형 반입니다. 둘째 문장입니다.' })), ['summary_multi']);
  assert.equal(SUMMARY.sentences, 1);
});

test('경계: 본문 문장 — 45자 통과 · 46자 경고 · 60자 경고 · 61자는 더 센 경고', () => {
  const s = (n) => `${'가'.repeat(n - 2)}다.`;
  assert.deepEqual(toneCheck({ body: s(45) }).hits, []);
  assert.deepEqual(rules(toneCheck({ body: s(46) })), ['sentence_long']);
  assert.doesNotMatch(toneCheck({ body: s(60) }).hits[0].why, /넘습니다/);
  assert.match(toneCheck({ body: s(61) }).hits[0].why, /60자를 넘습니다/);
  assert.equal(SENTENCE.warnNoSpace, 45);
  assert.equal(SENTENCE.maxNoSpace, 60);
});

test('경계: 요약 되풀이 — 겹침 0.50(21번 글)은 경고, 그 아래는 통과 · 요약 어느 문장이든 본다', () => {
  assert.ok(toneCheck(AI.find((p) => p.no === '21')).hits.some((h) => h.rule === 'summary_repeat' && h.match === '겹침 0.50'));
  // 겹침 0.20 은 통과
  assert.equal(bigramSimilarity('가나다라마.', '가나다바사아자.'), 0.2);
  assert.ok(!ruleHit({ summary: '가나다라마.', body: '가나다바사아자.' }, 'summary_repeat'));
  assert.ok(ruleHit({ summary: '다른 말입니다. 입체를 접어 봅니다.', body: '입체를 접어 봅니다. 둘째.' }, 'summary_repeat'));
  assert.equal(SUMMARY.maxSimilarityToFirst, 0.5);
});

test('경계: 빈 수식어 — 서로 다른 낱말 EMPTY_WORDS_WARN 개부터', () => {
  assert.equal(EMPTY_WORDS_WARN, 2);
  assert.ok(!ruleHit({ body: '체계적으로 배웁니다. 체계적으로 다집니다.' }, 'empty_words'));
  assert.ok(ruleHit({ body: '체계적으로 배웁니다. 차근차근 다집니다.' }, 'empty_words'));
});

// ── 규칙별 나머지 ──────────────────────────────────────

test('경고: 센터 이름 — 괄호 말머리 · 띄어쓰기 · 센터장 · 목록 밖 이름', () => {
  const ctx = { centerNames: ['송도센터'] };
  assert.ok(ruleHit({ title: '[송도센터] 수학 새 반' }, 'center_start', ctx));
  assert.ok(ruleHit({ title: '송도 센터 수학 새 반' }, 'center_start', ctx));
  assert.ok(ruleHit({ body: '송도 센터에서 엽니다.' }, 'center_spacing', ctx));
  assert.ok(!ruleHit({ title: '송도센터장과 나누는 수학 대화' }, 'center_start', ctx));
  assert.ok(!ruleHit({ title: '센터장과 나누는 수학 대화' }, 'center_start'));
  assert.ok(!ruleHit({ title: '과학센터 견학' }, 'center_start', ctx));
  assert.ok(ruleHit({ title: '(가짜 센터) 수학 반' }, 'center_start'));
});

test('경고: 원장 문구 · 표 가리킴 · 요약 속 부탁 · 느낌표 · ~하였습니다', () => {
  for (const s of ['원장은 직접 설명합니다.', '원장이 매 학기 직접 반을 나눕니다.', '원장님도 직접 봅니다.', '원장님께서 직접 설명합니다.']) assert.ok(ruleHit({ body: s }, 'principal_direct'), s);
  assert.ok(!ruleHit({ body: '원장이 설명합니다. 학생이 직접 접어 봅니다.' }, 'principal_direct'));
  for (const s of ['원장 안내 뒤 학생이 직접 실험을 설계합니다.', '원장님 설명을 듣고 직접 문제를 풀어 봅니다.', '원장은 학생이 직접 고른 문제를 봅니다.']) assert.ok(!ruleHit({ body: s }, 'principal_direct'), s);
  for (const s of ['아래 표의 시간을 봅니다.', '아래 표로 정리했습니다.', '위 일정 상자를 봅니다.', '아래 반 목록 표를 봅니다.', '하단 표 참고.', '위쪽의 일정 상자를 확인합니다.', '위의 표에서는 시간이 보입니다.', '다음 일정 상자를 봅니다.']) assert.ok(ruleHit({ body: s }, 'box_pointer'), s);
  for (const s of ['측정한 무게를 표에 정리합니다.', '표에서 규칙을 찾습니다.', '발표를 맡습니다.', '다음 시간에는 표에 정리합니다.', '위 실험 결과를 표에 적습니다.', '아래 그림과 표를 비교합니다.', '아래층 표본실에서 봅니다.']) assert.ok(!ruleHit({ body: s }, 'box_pointer'), s);
  for (const s of ['미리 신청해 주세요.', '표를 확인해 주시기 바랍니다.', '많은 참여 바랍니다.', '관심 부탁드립니다.', '일정을 확인해 주십시오.']) assert.ok(ruleHit({ summary: s }, 'summary_request'), s);
  for (const s of ['시간을 참고하실 수 있습니다.', '실험 결과를 직접 확인하실 수 있는 과학 반입니다.', '입체 교구를 이용하실 수 있는 수학 반입니다.']) assert.ok(!ruleHit({ summary: s }, 'summary_request'), s);
  assert.ok(ruleHit({ body: '새 반을 엽니다!' }, 'exclamation'));
  assert.ok(ruleHit({ body: '설명회를 마련하였습니다.' }, 'past_hayeo'));
  assert.ok(ruleHit({ body: '준비하였습니까?' }, 'past_hayeo'));
});

test('경고: 끝 문장이 같은 센터 최근 글과 같음(띄어쓰기 · 부호 · 숨은 글자 무시)', () => {
  const draft = { body: '입체를 만듭니다.\n\n도형 문제에서 자주 막히는 학생에게 권합니다.' };
  assert.ok(ruleHit(draft, 'closing_repeat', { recentClosings: ['도형 문제에서 자주 막히는  학생에게 권​합니다'] }));
  assert.ok(!ruleHit(draft, 'closing_repeat', { recentClosings: ['관찰에서 까닭까지 정리한 수업이었습니다.'] }));
});

test('통과: 숨은 글자 · 분해된 한글을 끼워도 같은 결과', () => {
  const plain = { title: '가짜센터 수학 반 안내', summary: '함께 배워요.', body: '일정을 확인해 주시기 바랍니다. 아이가 옵니다.' };
  const want = show(toneCheck(plain, AIC));
  const hide = (s) => [...s].join('​');
  assert.equal(show(toneCheck({ title: hide(plain.title), summary: hide(plain.summary), body: plain.body.replaceAll('아이', '아ㅤ이') }, AIC)), want);
  assert.equal(show(toneCheck({ title: plain.title.normalize('NFD'), summary: plain.summary.normalize('NFD'), body: plain.body.normalize('NFD') }, AIC)), want);
});

test('못 잡음(한계): 장면 없는 문장 · 입력에 없는 약속은 재지 못한다', () => {
  assert.deepEqual(toneCheck({ body: '학생에게 맞는 수업을 준비합니다.' }, AIC).hits, []);
});

test('빈 입력 · 이상한 입력에도 던지지 않는다', () => {
  assert.deepEqual(toneCheck({}), { passed: true, blocks: 0, warns: 0, hits: [] });
  assert.deepEqual(toneCheck({ title: 3, summary: null, body: undefined }).hits, []);
  assert.deepEqual(toneCheck(null).hits, []);
});

test('도구: 문장 나누기 · 두 글자 묶음 겹침 · 규칙 이름표', () => {
  assert.deepEqual(splitSentences('하나입니다. 둘입니다?\n셋'), ['하나입니다.', '둘입니다?', '셋']);
  assert.equal(bigramSimilarity('가나다', '가나다'), 1);
  assert.equal(bigramSimilarity('가나', '다라'), 0);
  for (const p of AI) for (const h of toneCheck(p, AIC).hits) assert.ok(TONE_RULE_LABEL[h.rule], h.rule);
  assert.equal(TONE_VERSION, 'tone-v5');
});

// ── 숨은 글자 범위 = ai-guard ────────────────────────────

test('숨은 글자: stripToneHidden 이 지우는 글자 = ai-guard 가 "보이지 않는 글자"로 잡는 글자(BMP 전부 + 보조 평면 서식 문자)', () => {
  const cps = [];
  for (let c = 0; c <= 0xffff; c += 1) if ((c < 0xd800 || c > 0xdfff) && c !== 0x0a && c !== 0x0d && c !== 0x09) cps.push(c);
  for (const c of [0x110bd, 0x1bca0, 0x1d173, 0x1d17a, 0xe0001, 0xe0020, 0xe007f, 0x10000, 0x1f600]) cps.push(c);
  const chars = cps.map((c) => String.fromCodePoint(c));
  const code = (c) => `U+${c.toString(16).toUpperCase().padStart(4, '0')}`;
  const aiHidden = new Set(aiTextCheck({ title: '가', summary: '가', body: chars.join('\n') }).hits.filter((h) => h.rule === 'hidden').map((h) => h.match));
  const toneHidden = new Set(cps.filter((c) => stripToneHidden(String.fromCodePoint(c)) === '').map(code));
  assert.deepEqual([...toneHidden].sort(), [...aiHidden].sort());
  assert.deepEqual(HIDDEN_FILLERS.map((c) => code(c.codePointAt(0))), ['U+115F', 'U+1160', 'U+3164', 'U+FFA0', 'U+2800']);
});

// ── 성능(최악 입력) ─────────────────────────────────────

// "0.1초 안" 같은 절대 시간은 느린 실행기에서 뜻이 달라진다 → 글 길이 비(선형) + 같은 실행에서 잰 글자 훑기의 배수(linear-time.mjs)
// 벽시계의 비는 CPU 를 다 쓰는 실행기에서 기준을 넘었다(PR 362 채점) → 이 스레드의 CPU 시간으로 잰다
// 훑기의 배수: 이 PC 에서 가장 비싼 글이 1.4 ~ 2.0(CPU 를 다 쓰는 부하에서 2.6 ~ 3.1, 2026-12-25). toneCheck 를 다섯 · 여섯 번 되풀이하게 하면 떨어진다(8.3 · 8.9)
const growth = (fn, make, n) => cpuGrowth(fn, make, { n, budget: 6 });

test('성능: 최악 입력 50,000자(같은 걸림 수천 번 · 마침표 없음 · 한 글자 반복 · 공백만)에서 toneCheck · findExaggeration · formatKoDate 가 글 길이에 선형', (t) => {
  const rep = (u, N) => u.repeat(Math.ceil(N / u.length)).slice(0, N);
  const inputs = {
    '100% 만 번': (N) => '100% '.repeat(N / 5),
    '100% 합격 반복': (N) => rep('100% 합격 ', N),
    '100.0% 반복': (N) => rep('100.0% ', N),
    '백 퍼센트 반복': (N) => rep('백 퍼센트 ', N),
    '마침표 없는 한글': (N) => '가'.repeat(N),
    '띄어 쓴 한글': (N) => rep('가나 ', N),
    '공백만': (N) => ' '.repeat(N),
    '가운데 긴 공백': (N) => `가${' '.repeat(N)}가`,
    '줄바꿈만': (N) => '\n'.repeat(N),
    '마침표만': (N) => '.'.repeat(N),
    '느낌표 반복(걸림 5만 번)': (N) => '!'.repeat(N),
    '해요 쉼표 반복(걸림 수천 번)': (N) => rep('해요, ', N),
    '해요체 문장 반복': (N) => rep('배워요. ', N),
    '따옴표 인용 반복': (N) => rep('"왜 떴을까요?"라고 ', N),
    '따옴표만': (N) => '"'.repeat(N),
    '호칭 반복': (N) => rep('아이에게는 ', N),
    '부탁 어미 반복': (N) => rep('확인해 주시기 바랍니다 ', N),
    '주십시오 반복': (N) => rep('확인해 주십시오 ', N),
    '시 반복': (N) => '시'.repeat(N),
    '하였 반복': (N) => rep('하였', N),
    '원장이 반복': (N) => rep('원장이 ', N),
    '원장 공백': (N) => `원장이${' '.repeat(N)}직접`,
    '아래 표 반복': (N) => rep('아래 표를 ', N),
    '아래 공백': (N) => `아래${' '.repeat(N)}표`,
    '요 반복': (N) => '요'.repeat(N),
    '죠 반복': (N) => '죠'.repeat(N),
    '센터 반복': (N) => rep('가짜 센터 ', N),
    '최상 반복': (N) => rep('최상 ', N),
    '반드시 공백': (N) => `반드시${' '.repeat(N)}합격`,
    '날짜 꼴 + 공백': (N) => `2026-05-15T10:30${' '.repeat(N)}x`,
    '숫자만': (N) => '2'.repeat(N),
  };
  const ctx = { source: 'ai', centerNames: ['송도센터', '가짜센터'], recentClosings: ['끝 문장입니다.'] };
  toneCheck({ body: '워밍업 문장입니다.' }, AIC);
  const slow = [];
  const top = {};
  const runs = {
    title: (s) => toneCheck({ title: s }, ctx),
    summary: (s) => toneCheck({ summary: s }, ctx),
    body: (s) => toneCheck({ body: s }, ctx),
    findExaggeration: (s) => findExaggeration(s),
    formatKoDate: (s) => formatKoDate(s, { end: s, now: NOW_2026 }),
  };
  for (const [name, make] of Object.entries(inputs)) {
    for (const [fn, run] of Object.entries(runs)) {
      const g = growth(run, make, 12500);
      if (!g.ok) slow.push(`${name} · ${fn}: ${g.why}`);
      if (!(top[fn]?.cost > g.cost)) top[fn] = { cost: g.cost, name };
    }
  }
  t.diagnostic(`가장 비싼 글(훑기의 배수): ${Object.entries(top).map(([fn, x]) => `${fn} ${x.cost.toFixed(1)} ${x.name}`).join(' · ')}`);
  assert.deepEqual(slow, []);
});

test('성능: 요약 문장 수천 개 × 긴 본문 첫 문장(요약 되풀이 비교)도 길이에 선형', () => {
  // n = 요약 문장 수. 요약 · 본문이 함께 늘어난다(문장마다 본문을 다시 훑으면 제곱)
  const g = growth((s) => toneCheck(s, AIC), (n) => ({ summary: '입체를 접어 봅니다. '.repeat(n), body: `${'입체를 접어 봅니다 그리고 '.repeat(Math.round(n * 0.72))}끝입니다.` }), 625);
  assert.ok(g.ok, g.why);
});

// ── 경계: 빠르게 고친 길(필드 사전 거름 · 한 번 훑기)이 결과를 바꾸지 않는다 ──
// 기대 값은 고치기 전 tone.ts(origin/main ddaa402)로 낸 값과 같다.

test('경계: 두 글자 묶음은 정규식 \\s 와 같은 글자만 뺀다(BMP 전부) — 제어 문자 · 서식 문자는 글자로 센다', () => {
  const differ = [];
  for (let c = 0; c < 0x10000; c += 1) {
    const ch = String.fromCharCode(c);
    if ((bigramSimilarity(`가${ch}나`, '가나') === 1) !== /\s/.test(ch)) differ.push(c.toString(16));
  }
  assert.deepEqual(differ, []);
  assert.equal(bigramSimilarity('가\u0000나', '가나'), 0);
  assert.equal(bigramSimilarity('a\u0001b\u001fc', 'a\u0001b'), 0.5);
  assert.equal(bigramSimilarity('\u0000\u0000', ''), 0);
  assert.equal(bigramSimilarity('가 　﻿나', '가나'), 1);
  // 띄어쓰기를 빼면 붙는 서로게이트 짝(높은 · 띄어쓰기 · 낮은)은 한 글자
  assert.equal(bigramSimilarity('\ud83d \ude00가', '😀가'), 1);
});

test('경계: 줄바꿈을 걸친 규칙은 잡지 않고, 같은 말이 한 줄에 있으면 잡는다(여러 문장 본문)', () => {
  assert.deepEqual(
    rules(toneCheck({ body: '관심과\n참여를 바랍니다. 원장이\n직접 가르칩니다. 아래\n표를 보세요.' }, AIC)),
    ['stock_phrase', 'haeyo'],
  );
  assert.equal(
    show(toneCheck({ body: '관심과 참여를 바랍니다. 원장이 직접 가르칩니다. 아래 표를 보세요.' }, AIC)),
    JSON.stringify([
      'body:stock_phrase/warn:관심과 참여',
      'body:stock_phrase/warn:참여를 바랍니다',
      'body:principal_direct/warn:원장이 직접',
      'body:haeyo/block:보세요',
      'body:box_pointer/warn:아래 표를',
    ]),
  );
  const center = '송도\n센터에서 만납니다. 송도 센터에서 만납니다. 송도 센터장입니다.';
  assert.deepEqual(rules(toneCheck({ body: center }, { source: 'ai', centerNames: ['송도센터'] })), ['center_spacing']);
  assert.deepEqual(rules(toneCheck({ body: center }, AIC)), []);
  assert.equal(
    show(toneCheck({ title: '해당\n반', summary: '해당 반입니다. 해당합니다.', body: '및\n통해. 및 통해 아울러 해당 반.' }, AIC)),
    JSON.stringify([
      'title:literary/warn:해당',
      'summary:summary_multi/warn:2문장',
      'summary:literary/warn:해당',
      'body:literary/warn:및',
      'body:literary/warn:통해',
      'body:literary/warn:및',
      'body:literary/warn:통해',
      'body:literary/warn:아울러',
      'body:literary/warn:해당',
    ]),
  );
});

test('경계: 여러 문장 본문의 걸림 = 문장 하나씩 본 걸림을 이은 것(띄어쓰기 · 줄바꿈으로 이어도)', () => {
  const sentences = [
    '배워요.',
    '"왜요?"라고 물었어요!',
    '좋아요 버튼입니다.',
    '확인해 주시기 바랍니다.',
    '확인해 주십시오.',
    '아이에게는 쉬운 말로 씁니다.',
    '원장님께서는 수업을 직접 봅니다.',
    '편하게 문의 주세요.',
    '진행하였습니다.',
    '아래 일정 상자를 보세요.',
    '부탁드립니다！.',
    `${'가'.repeat(45)}.`,
    `${'나'.repeat(44)}.`,
    '"가요?"라고 물었습니다.',
    '통해서 및 아울러 해당 반입니다.',
  ];
  const one = sentences.flatMap((s) => toneCheck({ body: s }, AIC).hits);
  assert.ok(one.length >= 15, `${one.length}`);
  for (const sep of [' ', '\n', '\n\n']) assert.deepEqual(toneCheck({ body: sentences.join(sep) }, AIC).hits, one, JSON.stringify(sep));
  // 요약도 같다(요약 전체에 거는 규칙 summary_multi · summary_long · summary_request 는 빼고 본다)
  const perSentence = new Set(['summary_multi', 'summary_long', 'summary_request']);
  const summaryOne = sentences.flatMap((s) => toneCheck({ summary: s }, AIC).hits.filter((h) => !perSentence.has(h.rule)));
  assert.deepEqual(toneCheck({ summary: sentences.join(' ') }, AIC).hits.filter((h) => !perSentence.has(h.rule)), summaryOne);
});

test('경계: 한 문장 · 빈 요약 · 빈 본문 · 문장 길이 45/46자', () => {
  assert.equal(show(toneCheck({ summary: '배워요', body: '' }, AIC)), JSON.stringify(['summary:haeyo/block:배워요']));
  assert.equal(show(toneCheck({ summary: '', body: '배워요' }, AIC)), JSON.stringify(['body:haeyo/block:배워요']));
  assert.equal(
    show(toneCheck({ summary: '배워요. 좋아요 버튼입니다. "왜요?"라고 물었어요!' }, AIC)),
    JSON.stringify(['summary:summary_multi/warn:3문장', 'summary:haeyo/block:배워요', 'summary:haeyo/block:물었어요', 'summary:exclamation/warn:!']),
  );
  assert.equal(
    show(toneCheck({ body: `${'가'.repeat(45)}. ${'가 '.repeat(46)}. ${'가'.repeat(46)}.` }, AIC)),
    JSON.stringify(['body:sentence_long/warn:46자', 'body:sentence_long/warn:47자', 'body:sentence_long/warn:47자']),
  );
  // 띄어쓰기 뺀 45자(글자 수 45)는 경고가 없다
  assert.deepEqual(rules(toneCheck({ body: `${'가'.repeat(44)}.` }, AIC)), []);
  // 본문 첫 문장의 두 글자 묶음이 없으면(한 글자) 요약 되풀이를 보지 않는다
  assert.deepEqual(rules(toneCheck({ summary: '가. 가.', body: '가' }, AIC)), ['summary_multi']);
});

// ── 2차 채점표 · 정상 문장 ─────────────────────────────────

test('채점표 2차: 새 글 26벌 — 기대(총괄 결정 반영)와 같다 · 과장 낱말(N21 · N22)', () => {
  assert.equal(REVIEW2.length, 26);
  for (const p of REVIEW2) {
    assert.deepEqual(toneCheck(p.draft, AIC).hits.map((h) => `${h.field}:${h.rule}/${h.level}:${h.match}`), p.expect, p.id);
    if (p.exaggeration) assert.deepEqual(findExaggeration(Object.values(p.draft).join('\n')).map((e) => e.match), p.exaggeration, p.id);
  }
  // N06 하나 빼고 모두 걸림 없이 지나간다(N06 은 인용이라 경고)
  assert.deepEqual(REVIEW2.filter((p) => !toneCheck(p.draft, AIC).passed).map((p) => p.id), []);
});

test('통과: 정상 안내문 문장 66개 — 본문에 두면 AI 문장으로 보아도 걸림 0 · 경고 0 · 과장 0(한 문장씩 · 이어 붙여서)', () => {
  assert.ok(NORMAL.length >= 60);
  for (const s of NORMAL) {
    assert.deepEqual(toneCheck({ body: s }, AIC).hits, [], s);
    assert.deepEqual(findExaggeration(s), [], s);
  }
  assert.deepEqual(toneCheck({ body: NORMAL.join(' ') }, AIC).hits.filter((h) => h.rule !== 'empty_words'), []);
});

// ── 호칭 퇴행 ──────────────────────────────────────────

/** 1차 커밋(593d95a)의 호칭 정규식 그대로 — 그때 잡던 꼴은 지금도 잡아야 한다 */
const ADDRESS_RE_V1 = /(?<![가-힣])(?:우리\s?아이(?:들)?|아이들|아이(?=$|[^가-힣]|가|는|를|의|에게|와|도|한테|랑|에|로|와의)|여러분|부모님|어머님|아버님|당\s?센터|저희\s?센터|본원(?![가-힣]))/gu;

test('항목: 호칭 + 겹친 조사(에서는 · 께서는 · 에게는 · 만의 …) — 1차 커밋이 잡던 꼴은 모두 지금도 잡는다', () => {
  const tails = ['', '가', '는', '를', '의', '에게', '에게는', '에게도', '에게서는', '에서는', '에서도', '께서는', '께서도', '만의', '만은', '한테는', '한테도', '들은', '들의', '과의', '와의', '으로서', '로서는', '이랑', '처럼', '보다는', '까지도', '입니다', '에는', '도'];
  const v1Caught = [];
  for (const w of ADDRESS.forbid) {
    for (const t of tails) {
      const phrase = `${w}${t}`;
      ADDRESS_RE_V1.lastIndex = 0;
      if (ADDRESS_RE_V1.test(`${phrase} 봅니다.`)) v1Caught.push(phrase);
    }
  }
  assert.ok(v1Caught.length > 150, `1차가 잡던 꼴 ${v1Caught.length}개`);
  const missed = v1Caught.filter((phrase) => !toneCheck({ body: `${phrase} 봅니다.` }).hits.some((h) => h.rule === 'address' && h.match === phrase));
  assert.deepEqual(missed, []);
  // 채점표 S4 다섯 꼴(1차가 놓친 "본원에서는"도)
  for (const phrase of ['저희 센터에서는', '부모님께서는', '아이에게는', '아이들만의', '본원에서는']) {
    assert.ok(toneCheck({ body: `가운데 ${phrase} 봅니다.` }).hits.some((h) => h.rule === 'address' && h.match === phrase), phrase);
  }
  for (const s of ['아이로봇 교구를 씁니다.', '아이디어를 냅니다.', '아이스크림 막대로 만듭니다.', '본원리를 찾습니다.', '여러분야를 다룹니다.']) assert.ok(!ruleHit({ body: s }, 'address'), s);
});

// ── 작은 것(S6) ─────────────────────────────────────────

test('경고: "~해 주십시오"는 딱딱한 부탁(AI 문장이어도 경고) · 센터 이름 공백 두 칸(이름 목록 없이도)', () => {
  const r = toneCheck({ body: '자세한 일정을 확인해 주십시오.' }, AIC);
  assert.deepEqual(r.hits.map((h) => `${h.rule}/${h.level}:${h.match}`), ['request_formal/warn:확인해 주십시오']);
  assert.ok(ruleHit({ body: '미리 신청하십시오.' }, 'request_formal'));
  assert.ok(!ruleHit({ body: '미리 신청해 주세요.' }, 'request_formal'));
  for (const t of ['가짜  센터 수학 반', '가짜   센터 수학 반', '[가짜  센터] 수학 반']) assert.ok(ruleHit({ title: t }, 'center_start'), t);
});

test('날짜: 0~99년도의 윤년도 달력대로(0000-02-29 · 0004-02-29 있음, 0100-02-29 없음)', () => {
  assert.equal(formatKoDate('0000-02-29', { now: NOW_2026 }), '0년 2월 29일(화)');
  assert.equal(formatKoDate('0004-02-29', { now: NOW_2026 }), '4년 2월 29일(일)');
  assert.equal(formatKoDate('0100-02-29', { now: NOW_2026 }), '');
  assert.equal(formatKoDate('0001-02-29', { now: NOW_2026 }), '');
});

// ── 번들(dist/_astro/*.js) 금지 낱말 ─────────────────────────

test('묶음: tone.ts 를 가져다 쓰는 번들(줄임 끔 · 켬)에 banned-phrases 위반 0', async () => {
  const { rolldown } = await import('rolldown');
  const { rules } = await import('../../../scripts/check/rules.mjs');
  const rule = rules.find((r) => r.id === 'banned-phrases');
  // 검사가 살아 있는지: 낱말을 그대로 적은 코드는 걸린다
  assert.ok(rule.check('dist/_astro/probe.js', 'const x = "최고의 반";').length > 0);
  const tonePath = fileURLToPath(new URL('../tone.ts', import.meta.url));
  for (const minify of [false, true]) {
    const bundle = await rolldown({
      input: 'tone-entry',
      logLevel: 'silent',
      plugins: [
        {
          name: 'tone-entry',
          resolveId: (id) => (id === 'tone-entry' ? id : null),
          load: (id) => (id === 'tone-entry' ? `export * from ${JSON.stringify(tonePath)};` : null),
        },
      ],
    });
    const { output } = await bundle.generate({ format: 'es', minify });
    await bundle.close();
    const code = output[0].code;
    assert.ok(code.length > 5000 && /fromCharCode/.test(code), `묶음이 tone.ts 를 담았는지(줄임 ${minify})`);
    assert.deepEqual(rule.check('dist/_astro/admin.js', code), [], `줄임 ${minify}`);
  }
});

// ── 센터 수 ────────────────────────────────────────────

test('센터 수: 숫자로 "4개 센터" · 유한한 수가 아니면 빈 글자', () => {
  assert.deepEqual([0, 4, 5, -3, 4.9].map(formatCenterCount), ['0개 센터', '4개 센터', '5개 센터', '0개 센터', '4개 센터']);
  assert.deepEqual([NaN, Infinity, -Infinity, '4', null, undefined].map(formatCenterCount), ['', '', '', '', '', '']);
  assert.equal(NOTATION.centerCount, formatCenterCount(4));
});

// ── 날짜(한국 시간 고정) ─────────────────────────────────

test('날짜: 올해면 연도 생략 · 요일 7개 · 연도 경계(지금이 다음 해면 반대)', () => {
  assert.equal(formatKoDate('2026-12-12T05:00:00Z', { now: NOW_2026 }), '12월 12일(토) 14:00');
  const got = [9, 10, 11, 12, 13, 14, 15].map((d) => formatKoDate(`2027-05-${String(d).padStart(2, '0')}`, { now: '2027-01-01T00:00:00+09:00' }));
  assert.deepEqual(got, ['5월 9일(일)', '5월 10일(월)', '5월 11일(화)', '5월 12일(수)', '5월 13일(목)', '5월 14일(금)', '5월 15일(토)']);
  assert.equal(formatKoDate('2026-12-31T14:59:00Z', { now: '2027-01-01T00:00:00+09:00' }), '2026년 12월 31일(목) 23:59');
});

test('날짜: 시간대 — Z · -05:00 · 시간대 없는 값 · Date · 밀리초 모두 한국 시각', () => {
  assert.equal(formatKoDate('2026-12-11T15:30:00Z', { now: NOW_2026 }), '12월 12일(토) 00:30');
  assert.equal(formatKoDate('2026-12-11T10:30:00-05:00', { now: NOW_2026 }), '12월 12일(토) 00:30');
  assert.equal(formatKoDate('2026-12-12T00:30', { now: NOW_2026 }), '12월 12일(토) 00:30');
  assert.equal(formatKoDate('2026-12-12 14:00:00', { now: NOW_2026 }), '12월 12일(토) 14:00');
  const ms = Date.parse('2026-12-11T15:30:00Z');
  assert.equal(formatKoDate(ms, { now: NOW_2026 }), '12월 12일(토) 00:30');
  assert.equal(formatKoDate(new Date(ms), { now: new Date(NOW_2026) }), '12월 12일(토) 00:30');
});

test('날짜: 정해진 꼴이 아니면 빈 글자(Date.parse 로 넘기지 않음)', () => {
  for (const v of ['1', '2026/05/15', '2026-5-15', 'May 15 2026', '2026-05-15T10', '2026-05-15T10:30+15:00', '20260515', null, undefined, NaN, Infinity, new Date('x'), {}]) {
    assert.equal(formatKoDate(v, { now: NOW_2026 }), '', String(v));
  }
});

test('날짜: 연도 · 시간 선택, 게시일 모양, 끝 읽기 실패', () => {
  assert.equal(formatKoDate('2026-12-12T05:00:00Z', { now: NOW_2026, year: 'always' }), '2026년 12월 12일(토) 14:00');
  assert.equal(formatKoDate('2027-12-12T05:00:00Z', { now: NOW_2026, year: 'never' }), '12월 12일(일) 14:00');
  assert.equal(formatKoDate('2026-12-12T05:00:00Z', { now: NOW_2026, time: false }), '12월 12일(토)');
  assert.equal(formatKoDate('2026-11-30T03:00:00Z', { style: 'dot' }), NOTATION.postDate);
  assert.equal(formatKoDate('2026-12-12T05:00:00Z', { end: 'x', now: NOW_2026 }), '12월 12일(토) 14:00');
  assert.equal(formatKoDate('2026-12-12T05:00:00Z', { end: null, now: NOW_2026 }), '12월 12일(토) 14:00');
});

test('날짜: NOTATION 의 날짜 모양은 formatKoDate 결과와 같다', () => {
  const now = '2027-01-01T00:00:00+09:00';
  assert.equal(formatKoDate('2027-05-15', { now }), NOTATION.date);
  assert.equal(formatKoDate('2027-05-15', { now: NOW_2026 }), NOTATION.dateOtherYear);
  assert.equal(formatKoDate('2027-05-15T14:00', { now, time: true }).split(' ').pop(), NOTATION.time);
  assert.equal(formatKoDate('2027-05-15T10:30', { now, end: '2027-05-15T12:00' }).split(' ').pop(), NOTATION.timeRange);
  assert.equal(formatKoDate('2027-05-15T10:30', { now, end: '2027-05-16T12:00' }), NOTATION.dateRange);
});

// ── 갈래(공지 · 센터 이야기 — 원장님 결정 2026-12-22) ─────────────

const NOTICE = { source: 'ai', genre: 'notice' };
const STORY = { source: 'ai', genre: 'story' };
const blocksOf = (d, ctx) => toneCheck(d, ctx).hits.filter((h) => h.level === 'block').map((h) => `${h.rule}:${h.match}`);
const warnsOf = (d, ctx) => toneCheck(d, ctx).hits.filter((h) => h.level === 'warn').map((h) => h.rule);

/** 원장님께 보여 드린 1번(공지) · 2번(센터 이야기) 예문 */
const OWNER_1 = '좌석이 넉넉하지 않아 미리 예약해 주시면 좋습니다. 주차 공간이 넓지 않으니 대중교통으로 오시면 편합니다.';
const OWNER_2 = '좌석이 많지 않아서 미리 예약을 받고 있어요. 주차 공간이 좁으니 대중교통으로 오시면 더 편해요.';

test('갈래: 원장님이 고른 예문 — 1번은 공지 갈래에서, 2번은 센터 이야기 갈래에서 걸림 0 · 경고 0', () => {
  assert.deepEqual(toneCheck({ body: OWNER_1 }, NOTICE).hits, []);
  assert.deepEqual(toneCheck({ body: OWNER_2 }, STORY).hits, []);
  // 바꿔 넣으면: 공지에 해요체는 걸림, 이야기에 합니다체 두 문장은 아직 경고 아님(셋부터)
  assert.deepEqual(blocksOf({ body: OWNER_2 }, NOTICE), ['haeyo:있어요', 'haeyo:편해요']);
  assert.deepEqual(toneCheck({ body: OWNER_1 }, STORY).hits, []);
});

test('갈래: 센터 이야기 — 해요체 통과, 합니다체만 세 문장 이상이면 경고(story_formal), 두 말끝 섞이면 걸림(mixed_ending)', () => {
  const haeyo = { summary: '물질의 상태 변화를 화살표로 이어 정리한 노트예요.', body: '고체, 액체, 기체가 바뀌는 과정을 화살표로 이었어요. 열을 얻는지 잃는지는 빨간 펜으로 따로 적었네요. 집에서도 화살표로 이어 적어 보세요.' };
  assert.deepEqual(toneCheck(haeyo, STORY).hits, []);
  assert.ok(blocksOf(haeyo, NOTICE).some((x) => x.startsWith('haeyo')), '공지 갈래면 해요체는 걸림');
  const formal = { body: '학생이 노트를 정리했습니다. 화살표로 과정을 이었습니다. 빨간 펜으로 표시했습니다.' };
  assert.deepEqual(blocksOf(formal, STORY), []);
  assert.deepEqual(warnsOf(formal, STORY), ['story_formal']);
  const mixed = { body: '학생이 노트를 정리했어요. 화살표로 과정을 이었습니다. 빨간 펜으로 표시했어요.' };
  assert.deepEqual(blocksOf(mixed, STORY), ['mixed_ending:이었습니다'], '적은 쪽 말끝을 짚는다');
  assert.deepEqual(blocksOf({ summary: '상태 변화 노트입니다.', body: '화살표로 이었어요. 색을 달리했어요.' }, STORY), ['mixed_ending:노트입니다'], '요약도 함께 센다');
  // 부탁 "~해 주세요"는 어느 말끝과도 어울린다 · 따옴표 안 옮긴 말은 세지 않는다
  assert.deepEqual(blocksOf({ body: '노트를 정리했어요. 학생이 "이건 꼭 외워야 합니다."라고 적었어요. 다음 노트도 기대해 주세요.' }, STORY), []);
  assert.deepEqual(blocksOf({ body: '노트를 정리했어요. 학생이 "이건 꼭 외워야 합니다."라고 적었어요. 다음 노트도 기대해 주세요.' }, { source: 'human', genre: 'story' }), []);
});

test('갈래: 반말 · 명령투는 두 갈래 모두 걸림(AI), 사람 글은 경고 · 갈래 없이 부르면 옛 검사 그대로', () => {
  for (const [s, w] of [
    ['학생이 노트를 정리했다.', '정리했다'],
    ['물이 끓는다.', '끓는다'],
    ['미리 신청할 것.', '신청할 것'],
    ['계단을 이용하시오.', '이용하시오'],
    ['오늘 실험했어.', '실험했어'],
    ['다 끝냈지.', '끝냈지'],
  ]) {
    for (const ctx of [NOTICE, STORY]) assert.deepEqual(blocksOf({ body: s }, ctx), [`banmal:${w}`], `${ctx.genre} ${s}`);
    assert.deepEqual(toneCheck({ body: s }, { source: 'human', genre: 'notice' }).hits.map((h) => `${h.rule}/${h.level}`), ['banmal/warn'], s);
    assert.deepEqual(blocksOf({ body: s }, AIC), [], `갈래 없음 ${s}`);
  }
  // 반말이 아닌 끝: 명사 · 숫자 · "~할 것입니다" · "~니다" · "~주세요" · 옮긴 말 안
  for (const s of ['준비물: 공책과 연필.', '모집 인원 12명.', '미리 신청하실 것을 권합니다.', '계단을 이용해 주세요.', '학생이 "다 풀었다" 하고 웃었습니다.', '포스터 속 바다를 그렸습니다.']) {
    assert.deepEqual(blocksOf({ body: s }, NOTICE), [], s);
  }
});

test('갈래: 같은 말끝 세 번 잇달아(ending_repeat) — 경고 하나, 갈래 없으면 보지 않음', () => {
  const same = { body: '수업 순서를 확인했습니다. 실험 결과를 확인했습니다. 표의 숫자를 확인했습니다.' };
  assert.deepEqual(warnsOf(same, NOTICE), ['ending_repeat']);
  assert.equal(toneCheck(same, NOTICE).hits[0].match, '했습니다');
  assert.deepEqual(warnsOf({ body: '수업 순서를 확인했습니다. 실험 결과를 견주어 보았습니다. 표에 숫자를 적었습니다.' }, NOTICE), []);
  assert.deepEqual(warnsOf({ body: '노트를 정리했어요. 색을 구분했어요. 예를 표시했어요.' }, STORY), ['ending_repeat']);
  assert.deepEqual(warnsOf({ body: '노트를 정리했어요. 화살표로 이었어요. 색을 달리했어요.' }, STORY), [], '했어요 · 었어요 · 했어요는 잇단 셋이 아니다');
  assert.deepEqual(warnsOf(same, AIC), []);
});

test('부탁드립니다는 예외 없음(PR 318 재채점 — main 과 같은 결과): "양해 · 협조"여도 막고, 양해는 "~점 양해해 주세요"로 쓴다', () => {
  // 지난 두 채점의 깨는 문장 전부 + 한때 허용했던 꼴 — 갈래 없음 · 공지 · 이야기 모두 막힘
  const BLOCK = [
    '많은 관심과 협조 부탁드립니다.', '많은 참여와 협조 부탁드립니다.', '많은 신청과 양해 부탁드립니다.', '빠른 신청과 양해 부탁드립니다.',
    '많은 신청 부탁드립니다.', '많은 관심과 참여 부탁드립니다.', '참석 부탁드립니다.', '많은 성원 부탁드립니다.', '관심 및 협조 부탁드립니다.',
    '참여, 협조 부탁드립니다.', '많은 양해 부탁드립니다.', '적극적인 협조 부탁드립니다.', '설명회 홍보에 협조 부탁드립니다.',
    '설명회 참석에 협조 부탁드립니다.', '겨울 특강 등록에 협조 부탁드립니다.', '많은 참가에 협조 부탁드립니다.', '친구 추천에도 협조 부탁드립니다.',
    '센터 방문에 협조 부탁드립니다.', '설명회 응원에 협조 부탁드립니다.', '많은 신청\n양해 부탁드립니다.',
    '승강기 이용이 어려운 점 양해 부탁드립니다.', '양해를 부탁드립니다.', '양해 부탁드립니다.', '협조 부탁드립니다.',
    '주차 질서 유지에 협조를 부탁드립니다.', '안전 점검에도 협조 부탁드립니다.', '이 부분 양해 부탁드립니다.',
    '양해를 부탁드리겠습니다.', '양해를 부탁합니다.', '양해해 주시기 바랍니다.', '협조하시기 바랍니다.',
  ];
  for (const s of BLOCK) {
    for (const ctx of [AIC, NOTICE, STORY]) assert.ok(blocksOf({ body: s }, ctx).some((x) => x.startsWith('request_ending')), `${ctx.genre ?? '갈래 없음'} ${s}`);
  }
  assert.ok(blocksOf({ body: '공사 소리가 날 수 있어요. 소리가 나는 점 양해 부탁드려요.' }, STORY).some((x) => x.startsWith('request_ending')), '해요체 부탁드려요');
  // 양해는 "~점 양해해 주세요" — 두 갈래 · 갈래 없음 모두 통과
  for (const s of ['승강기 이용이 어려운 점 양해해 주세요.', '공사 소음이 생길 수 있는 점 양해해 주세요.']) {
    for (const ctx of [AIC, NOTICE, STORY]) assert.deepEqual(blocksOf({ body: s }, ctx), [], `${ctx.genre ?? '갈래 없음'} ${s}`);
  }
  assert.equal('allowRequest' in ENDINGS, false, '허용 예외 값이 없다');
});

test('반말(PR 318 재채점): 틀림없는 꼴만 막고, 명사일 수도 있는 끝(~다 · ~해 · ~자 · ~라)은 경고 — 정상 명사 27개는 문장 끝에 와도 막히지 않음', () => {
  const warnsOf = (d, ctx) => toneCheck(d, ctx).hits.filter((h) => h.level === 'warn').map((h) => h.rule);
  // 반말 글 전체 — 막힘
  for (const ctx of [NOTICE, STORY]) {
    assert.deepEqual(blocksOf({ body: '오늘 실험했어. 재밌었지.' }, ctx), ['banmal:실험했어', 'banmal:재밌었지'], ctx.genre);
    for (const s of ['어제 발표했어.', '잘 했네.', '바빴거든.', '공부를 했다.', '물이 끓는다.']) assert.ok(blocksOf({ body: s }, ctx).some((x) => x.startsWith('banmal:')), `${s} ${ctx.genre}`);
  }
  // 채점의 정상 명사 27개: "이번 주제는 X." · 공지 · 이야기 모두 막히지 않음(경고는 될 수 있음)
  const NOUNS = '바다 판다 올해 이해 의자 숫자 상자 과자 모자 감자 기자 한자 피자 캐나다 베란다 아젠다 우간다 가나다 사하라 독해 분해 공해 지중해 황해 상해 참가자 후보자'.split(' ');
  assert.equal(NOUNS.length, 27);
  for (const n of NOUNS) {
    for (const ctx of [NOTICE, STORY]) assert.deepEqual(blocksOf({ body: `이번 주제는 ${n}.` }, ctx), [], `${n} ${ctx.genre}`);
  }
  for (const s of ['방학 특강 주제는 지중해.', '이번 달 과목은 독해.']) {
    for (const ctx of [NOTICE, STORY]) {
      assert.deepEqual(blocksOf({ body: s }, ctx), [], s);
      assert.ok(warnsOf({ body: s }, ctx).includes('banmal_maybe'), `경고로 남김: ${s}`);
    }
  }
  // 명사일 수도 있는 반말 끝 — 경고(막지 않음)
  for (const s of ['모두 계단으로 다니자.', '계단을 이용해.', '내일 수업을 연다.', '빨리 신청하라.', '준비물을 챙겨라.']) {
    assert.deepEqual(blocksOf({ body: s }, NOTICE), [], s);
    assert.ok(warnsOf({ body: s }, NOTICE).includes('banmal_maybe'), s);
  }
  // 문장 끝(마침표 · 물음표 · 줄 끝 바로 앞)에서만 본다: 따옴표 · 괄호로 닫힌 끝은 보지 않음
  for (const s of ['준비물(공책을 챙겼다)', '학생이 남긴 말 "다 했다"']) assert.deepEqual(toneCheck({ body: s }, NOTICE).hits.filter((h) => h.rule.startsWith('banmal')), [], s);
});

test('갈래: 사실 · 실적 · 이름 쪽 말투 규칙은 갈래와 관계없이 같다(호칭 · 과장 · 느낌표 · 원장 문구)', () => {
  for (const ctx of [NOTICE, STORY]) {
    assert.ok(ruleHit({ body: '아이들이 즐거워했어요!' }, 'address', ctx));
    assert.ok(ruleHit({ body: '아이들이 즐거워했어요!' }, 'exclamation', ctx));
    assert.ok(ruleHit({ body: '원장이 직접 가르쳐요.' }, 'principal_direct', ctx));
  }
  assert.deepEqual(findExaggeration('최고의 수업이에요.').map((x) => x.match), ['최고의']);
});

// ── 문서 = 코드 ────────────────────────────────────────

/** docs/19 7-1 표: | `이름` | 값 | */
function docValueTable() {
  const sec = DOC.split('### 7-1.')[1].split('### 7-2.')[0];
  const rows = {};
  for (const line of sec.split('\n')) {
    const m = /^\| `([^`]+)` \| (.*) \|$/.exec(line.trim());
    if (m) rows[m[1]] = m[2];
  }
  return rows;
}
const pathValue = (name) => name.split('.').reduce((o, k) => o?.[k], tone);
const asDocText = (v) => {
  if (Array.isArray(v)) {
    return v
      .map((x) => (typeof x === 'number' ? String(x) : typeof x === 'string' ? (/^[ᅟᅠㅤﾠ⠀]$/.test(x) ? `U+${x.codePointAt(0).toString(16).toUpperCase()}` : x) : x.label ?? x.word))
      .join(' / ');
  }
  if (v && typeof v === 'object') return Object.values(v).join(' / ');
  return String(v);
};

test('문서: 7-1 기준 값 표 = tone.ts 값(빠진 값 · 남는 값 없음)', () => {
  const rows = docValueTable();
  const expectNames = [
    'TONE_VERSION',
    ...Object.keys(ENDINGS).map((k) => `ENDINGS.${k}`),
    ...Object.keys(HAEYO_FORM).map((k) => `HAEYO_FORM.${k}`),
    ...Object.keys(ADDRESS).map((k) => `ADDRESS.${k}`),
    ...Object.keys(SENTENCE).map((k) => `SENTENCE.${k}`),
    ...Object.keys(TITLE).map((k) => `TITLE.${k}`),
    ...Object.keys(SUMMARY).map((k) => `SUMMARY.${k}`),
    ...Object.keys(GENRE).map((k) => `GENRE.${k}`),
    'CLOSING_KINDS',
    'STOCK_PHRASES',
    'EMPTY_WORDS',
    'EMPTY_WORDS_WARN',
    'LITERARY',
    'EXAGGERATION_WORDS',
    'EXAGGERATION_PERCENT.label',
    'HIDDEN_FILLERS',
    'BLOCK_RULES_FOR_AI',
    ...Object.keys(NOTATION).map((k) => `NOTATION.${k}`),
  ];
  assert.deepEqual(Object.keys(rows).sort(), [...expectNames].sort());
  for (const name of expectNames) assert.equal(rows[name], asDocText(pathValue(name)), name);
});

test('문서: 7-2 규칙 표 = TONE_RULE_LABEL(규칙 이름 · 화면 이름) · 걸림 규칙', () => {
  const sec = DOC.split('### 7-2.')[1].split('## 8.')[0];
  const rows = [...sec.matchAll(/^\| `([a-z_]+)` \| ([^|]+) \| [^|]+ \| ([^|]+) \|$/gm)].map((m) => [m[1], m[2].trim(), m[3].trim()]);
  assert.deepEqual(Object.fromEntries(rows.map(([k, l]) => [k, l])), { ...TONE_RULE_LABEL });
  for (const [k, , level] of rows) assert.equal(level.includes('걸림'), BLOCK_RULES_FOR_AI.includes(k), k);
});

test('문서: 예문 — 6-1 세 글(자기 갈래) · 1절 / 3-1 / 3-3 / 4절의 "지킬 것"은 걸림 0 · 경고 0 · 과장 0', () => {
  const sec61 = DOC.split('### 6-1.')[1].split('### 6-2.')[0];
  const parts = sec61.split(/\n\*\*([^*]+)\*\* \[가짜\]\n/);
  const posts = [];
  for (let i = 1; i < parts.length; i += 2) posts.push([parts[i], parts[i + 1]]);
  assert.equal(posts.length, 3);
  assert.deepEqual(posts.map(([h]) => (/센터 이야기/.test(h) ? 'story' : 'notice')), ['notice', 'story', 'notice']);
  for (const [head, b] of posts) {
    const ctx = /센터 이야기/.test(head) ? STORY : NOTICE;
    const title = /- 제목: (.*)/.exec(b)[1].trim();
    const summary = /- 요약: (.*)/.exec(b)[1].trim();
    const body = b.split('\n').filter((l) => /^\s*>/.test(l)).map((l) => l.replace(/^\s*>\s?/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const r = toneCheck({ title, summary, body }, ctx);
    assert.deepEqual(r.hits, [], `${title} ${show(r)}`);
    assert.deepEqual(findExaggeration(`${title}\n${summary}\n${body}`), [], title);
  }
  const cells = (section, col) => DOC.split(section)[1].split(/\n##+ /)[0].split('\n').filter((l) => /^\| /.test(l) && !/^\|[- |]+\|$/.test(l)).slice(1).map((l) => l.split('|')[col].trim());
  const quoted = (s) => [...s.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const goods = [
    ...cells('## 1. 지킬 것', 2).flatMap(quoted),
    ...cells('### 3-3.', 2).flatMap(quoted),
    ...DOC.split('## 4. ')[1].split('\n\n| 등급')[0].split('\n').filter((l) => /^\| /.test(l)).slice(2).map((l) => l.split('|')[2].trim()),
  ];
  assert.ok(goods.length >= 14, `예문 ${goods.length}개`);
  for (const s of goods) {
    // 자기 갈래: 합니다체 예문은 공지, 해요체 예문(3-3 장면으로 닫기)은 센터 이야기에서 걸림 0 · 경고 0
    assert.ok([NOTICE, STORY].some((ctx) => toneCheck({ body: s }, ctx).hits.length === 0), `${s} ${show(toneCheck({ body: s }, NOTICE))}`);
    assert.deepEqual(findExaggeration(s), [], s);
  }
  const titles = cells('### 3-1.', 2).filter((s) => !s.startsWith('('));
  assert.equal(titles.length, 2);
  for (const t of titles) assert.deepEqual(toneCheck({ title: t }, AIC).hits, [], t);
});

test('문서: 0-3 공지 · 0-4 센터 이야기 예문 — 갈래마다 12쌍, 좋은 예는 자기 갈래에서 걸림 0 · 경고 0 · 과장 0, 센터 이야기 좋은 예는 공지 갈래면 해요체 걸림', () => {
  const pairs = (sec, next) =>
    DOC.split(sec)[1]
      .split(next)[0]
      .split('\n')
      .filter((l) => /^\| \d+ \|/.test(l))
      .map((l) => l.split('|').slice(2, 4).map((c) => c.trim()));
  const notice = pairs('### 0-3.', '### 0-4.');
  const story = pairs('### 0-4.', '### 0-5.');
  assert.equal(notice.length, 12);
  assert.equal(story.length, 12);
  for (const [bad, good] of notice) {
    assert.notEqual(bad, good);
    assert.deepEqual(toneCheck({ body: good }, NOTICE).hits, [], `${good} ${show(toneCheck({ body: good }, NOTICE))}`);
    assert.deepEqual(findExaggeration(good), [], good);
  }
  for (const [bad, good] of story) {
    assert.notEqual(bad, good);
    assert.deepEqual(toneCheck({ body: good }, STORY).hits, [], `${good} ${show(toneCheck({ body: good }, STORY))}`);
    assert.deepEqual(findExaggeration(good), [], good);
    assert.ok(toneCheck({ body: good }, NOTICE).hits.some((h) => h.rule === 'haeyo' && h.level === 'block'), `공지 갈래면 해요체 걸림: ${good}`);
  }
  // 0절 표의 1번 · 2번(원장님이 고른 예문)은 시험 상수와 같다
  const sec0 = DOC.split('## 0.')[1].split('### 0-1.')[0];
  assert.ok(sec0.includes(OWNER_1) && sec0.includes(OWNER_2));
});

test('문서: 절 번호 — tone.ts 와 문서가 가리키는 절이 있다', () => {
  const src = readFileSync(new URL('../tone.ts', import.meta.url), 'utf8');
  for (const m of src.matchAll(/docs\/19 (\d+(?:-\d+)?)절/g)) {
    const heading = m[1].includes('-') ? `### ${m[1]}.` : `## ${m[1]}.`;
    assert.ok(DOC.includes(heading), `tone.ts 가 가리키는 docs/19 ${m[1]}절이 없습니다`);
  }
  assert.match(DOC.split('## 8.')[0].split('## 4.')[1], /8절/); // 4절의 "아직 연결 전" 은 8절을 가리킨다
  assert.match(DOC.split('### 3-3.')[0].split('## 1.')[1], /\(3-3\)/);
});

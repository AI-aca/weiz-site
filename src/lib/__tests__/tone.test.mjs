/**
 * 말투 기준(src/lib/tone.ts) 시험.
 * 실행: node --test src/lib/__tests__/tone.test.mjs (서버 · 키 · DB 없이, 실제 AI 호출 없음)
 *
 * 자료
 *   fixtures/tone-ai-24.json     — AI 글 만들기 실제 호출 시험 24건(2026-12-09, [가짜] 입력, 청라센터). AI 출력 그대로.
 *   fixtures/tone-samples.json   — 말투 기준 초안 3절 예문(사람이 쓴 [가짜] 예문). B안(채택)은 걸림 0, C안(해요체)은 걸림.
 *   fixtures/tone-review-90.json — PR #90 독립 채점표의 글 30벌 · 과장 14벌 · 날짜 표(기대 값은 총괄 결정 2026-12-10).
 *   docs/19-tone-and-voice.md    — 7-1 기준 값 표 · 7-2 규칙 표 · 예문을 tone.ts 와 견준다("문서 = 코드").
 *
 * 값 · 목록 묶기: 목록의 항목마다 그 항목만 잡는 예문을 둔다(ITEM_SAMPLES). 목록에서 항목을 지우면 그 예문이 안 잡혀 실패하고,
 * 예문 없이 항목을 더하면 "항목 = 예문" 시험이 실패한다. 숫자는 경계 양쪽(22/23자 등)으로 묶는다.
 * 시험 이름 머리: "재현" · "채점표" · "걸림" · "경고" · "통과" · "항목" · "경계" · "문서" · "성능" · "날짜" · "못 잡음(한계)"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as tone from '../tone.ts';
import { aiTextCheck } from '../ai-guard.ts';

const {
  ADDRESS,
  bigramSimilarity,
  BLOCK_RULES_FOR_AI,
  EMPTY_WORDS,
  EMPTY_WORDS_WARN,
  ENDINGS,
  EXAGGERATION_PERCENT,
  EXAGGERATION_WORDS,
  findExaggeration,
  formatCenterCount,
  formatKoDate,
  HAEYO_NOUNS,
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
const DOC = readFileSync(new URL('../../../docs/19-tone-and-voice.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const AIC = { source: 'ai' };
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

test('재현: 본문이 표 · 일정 상자를 가리킴 24/24 · 요약 속 부탁 11/24 · 요약 두 문장 이상 15/24', () => {
  assert.equal(countDocs(hasHit('box_pointer', 'body')), 24);
  assert.equal(countDocs(hasHit('summary_request', 'summary')), 11);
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
  haeyoNoun: { 개요: '수업개요', 소요: '준비 시간 소요', 동요: '전래동요', 수요: '교재 수요', 필요: '준비물 필요', 중요: '복습이 중요', 주요: '이번 반 주요' },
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
    '~아요 · ~어요 · ~해요': '함께 배워요.',
    '~이에요 · ~예요': '수학 반이에요.',
    '~네요': '잘 맞네요.',
    '~죠': '함께 풀죠.',
    '~군요': '잘 풀었군요.',
    '~나요': '어떻게 푸나요?',
    '~가요?': '어디로 가요?',
    '~까요': '왜 떴을까요?',
    '~세요(부탁 "~주세요" 빼고)': '실험을 좋아하세요.',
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
  eq(HAEYO_NOUNS, ITEM_SAMPLES.haeyoNoun, 'HAEYO_NOUNS');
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

test('항목: "요"로 끝나는 명사 하나하나는 해요체가 아니다(AI 제목)', () => {
  for (const [w, s] of Object.entries(ITEM_SAMPLES.haeyoNoun)) assert.deepEqual(toneCheck({ title: s }, AIC).hits.filter((h) => h.rule === 'haeyo'), [], w);
  // 목록에 없는 "요" 끝 낱말은 해요체로 본다
  assert.ok(ruleHit({ title: '함께 배워요' }, 'haeyo', AIC));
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

test('항목: 걸림 규칙은 BLOCK_RULES_FOR_AI 둘뿐 · 사람 글은 늘 경고', () => {
  assert.deepEqual([...BLOCK_RULES_FOR_AI], ['haeyo', 'request_ending']);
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
  for (const s of ['아래 표의 시간을 봅니다.', '아래 표로 정리했습니다.', '위 일정 상자를 봅니다.', '아래 반 목록 표를 봅니다.', '하단 표 참고.', '위쪽의 일정 상자를 확인합니다.']) assert.ok(ruleHit({ body: s }, 'box_pointer'), s);
  for (const s of ['측정한 무게를 표에 정리합니다.', '표에서 규칙을 찾습니다.', '발표를 맡습니다.']) assert.ok(!ruleHit({ body: s }, 'box_pointer'), s);
  for (const s of ['시간을 참고하실 수 있습니다.', '미리 신청해 주세요.', '표를 확인해 주시기 바랍니다.']) assert.ok(ruleHit({ summary: s }, 'summary_request'), s);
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
  assert.equal(TONE_VERSION, 'tone-v2');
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

// ── 성능 ───────────────────────────────────────────────

test('성능: 여러 모양의 50,000자 글을 각각 0.1초 안에 본다', () => {
  const N = 50000;
  const inputs = {
    한글만: '가'.repeat(N),
    띄어쓴한글: '가나 '.repeat(N / 3),
    시기: '시'.repeat(N),
    하였: '하였'.repeat(N / 2),
    아래: '아래 '.repeat(N / 3),
    원장: '원장 '.repeat(N / 3),
    부탁: '부탁 '.repeat(N / 3),
    요: '요'.repeat(N),
    마침표: '가.'.repeat(N / 2),
    숫자: '100'.repeat(N / 3),
  };
  toneCheck({ body: '워밍업 문장입니다.' }, AIC);
  for (const [name, s] of Object.entries(inputs)) {
    const t0 = performance.now();
    toneCheck({ title: s, summary: s, body: s }, { source: 'ai', centerNames: ['송도센터'] });
    findExaggeration(s);
    const ms = (performance.now() - t0) / 3;
    assert.ok(ms < 100, `${name}: 칸 하나 평균 ${ms.toFixed(1)}ms`);
  }
});

// ── 센터 수 ────────────────────────────────────────────

test('센터 수: 숫자로 "4개 센터" · 유한한 수가 아니면 빈 글자', () => {
  assert.deepEqual([0, 4, 5, -3, 4.9].map(formatCenterCount), ['0개 센터', '4개 센터', '5개 센터', '0개 센터', '4개 센터']);
  assert.deepEqual([NaN, Infinity, -Infinity, '4', null, undefined].map(formatCenterCount), ['', '', '', '', '', '']);
  assert.equal(NOTATION.centerCount, formatCenterCount(4));
});

// ── 날짜(한국 시간 고정) ─────────────────────────────────

const NOW_2026 = '2026-12-09T12:00:00+09:00';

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
    'HAEYO_NOUNS',
    ...Object.keys(ADDRESS).map((k) => `ADDRESS.${k}`),
    ...Object.keys(SENTENCE).map((k) => `SENTENCE.${k}`),
    ...Object.keys(TITLE).map((k) => `TITLE.${k}`),
    ...Object.keys(SUMMARY).map((k) => `SUMMARY.${k}`),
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

test('문서: 예문 — 6-1 세 글 · 1절 / 3-1 / 3-3 / 4절의 "지킬 것"은 걸림 0 · 경고 0 · 과장 0', () => {
  const sec61 = DOC.split('### 6-1.')[1].split('### 6-2.')[0];
  const posts = sec61.split(/\n\*\*[^*]+\*\* \[가짜\]\n/).slice(1);
  assert.equal(posts.length, 3);
  for (const b of posts) {
    const title = /- 제목: (.*)/.exec(b)[1].trim();
    const summary = /- 요약: (.*)/.exec(b)[1].trim();
    const body = b.split('\n').filter((l) => /^\s*>/.test(l)).map((l) => l.replace(/^\s*>\s?/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const r = toneCheck({ title, summary, body }, AIC);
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
    assert.deepEqual(toneCheck({ body: s }, AIC).hits, [], s);
    assert.deepEqual(findExaggeration(s), [], s);
  }
  const titles = cells('### 3-1.', 2).filter((s) => !s.startsWith('('));
  assert.equal(titles.length, 2);
  for (const t of titles) assert.deepEqual(toneCheck({ title: t }, AIC).hits, [], t);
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

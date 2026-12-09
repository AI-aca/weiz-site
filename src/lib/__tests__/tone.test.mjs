/**
 * 말투 기준(src/lib/tone.ts) 시험.
 * 실행: node --test src/lib/__tests__/tone.test.mjs (서버 · 키 · DB 없이, 실제 AI 호출 없음)
 *
 * 자료
 *   fixtures/tone-ai-24.json  — AI 글 만들기 실제 호출 시험 24건(2026-12-09, [가짜] 입력, 청라센터). AI 출력 그대로.
 *                               말투 기준 초안 1-5 가 센 값(제목 "청라센터" 시작 24/24 · "안내" 끝 24/24 · "주시기 바랍니다" 20건 ·
 *                               요약과 첫 문장 겹침 0.5 이상 5건)이 toneCheck 로 그대로 나오는지 본다.
 *   fixtures/tone-samples.json — 초안 3절 예문(사람이 쓴 [가짜] 예문). B안(채택)은 걸림 0, C안(해요체)은 걸림.
 *
 * 시험 이름 머리: "재현"(초안 숫자) · "걸림" · "경고" · "통과" · "못 잡음(한계)" · "날짜"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  bigramSimilarity,
  EMPTY_WORDS,
  EXAGGERATION_BLOCK,
  findExaggeration,
  formatCenterCount,
  formatKoDate,
  NOTATION,
  splitSentences,
  TONE_RULE_LABEL,
  TONE_VERSION,
  toneCheck,
} from '../tone.ts';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
const AI = load('tone-ai-24.json').posts;
const SAMPLES = Object.fromEntries(load('tone-samples.json').samples.map((s) => [s.id, s]));

const rules = (r) => r.hits.map((h) => h.rule);
const countDocs = (pred, ctx = { source: 'ai' }) => AI.filter((p) => pred(toneCheck(p, ctx).hits)).length;
const hasHit = (rule, field, extra) => (hits) => hits.some((h) => h.rule === rule && (!field || h.field === field) && (!extra || extra(h)));
const show = (r) => JSON.stringify(r.hits.map((h) => `${h.field}:${h.rule}/${h.level}:${h.match}`));

// ── 재현: 초안 1-5 의 숫자 ───────────────────────────────

test('재현: 자료는 24건이다', () => {
  assert.equal(AI.length, 24);
});

test('재현: 제목이 센터 이름("청라센터")으로 시작 24/24', () => {
  assert.equal(countDocs(hasHit('center_start', 'title', (h) => h.match === '청라센터')), 24);
  // 센터 이름 목록을 주어도 같다
  assert.equal(countDocs(hasHit('center_start', 'title'), { source: 'ai', centerNames: ['송도센터', '청라센터'] }), 24);
});

test('재현: 제목이 "안내"로 끝남 24/24', () => {
  assert.equal(countDocs(hasHit('title_end', 'title', (h) => h.match === '안내')), 24);
});

test('재현: 요약 · 본문 첫 문장도 "청라센터"로 시작 24/24', () => {
  assert.equal(countDocs(hasHit('center_start', 'summary')), 24);
  assert.equal(countDocs(hasHit('center_start', 'body')), 24);
});

test('재현: "주시기 바랍니다"가 든 글 20건, 모두 AI 문장 걸림', () => {
  const isJusigi = (h) => h.match.replace(/\s/g, '') === '주시기바랍니다';
  assert.equal(countDocs(hasHit('request_ending', null, isJusigi)), 20);
  for (const p of AI) {
    for (const h of toneCheck(p, { source: 'ai' }).hits.filter((x) => x.rule === 'request_ending')) assert.equal(h.level, 'block');
  }
});

test('재현: 요약 첫 문장과 본문 첫 문장 겹침 0.5 이상 5건(01 1.00 · 05 0.78 · 12 0.77 · 17 0.67 · 21 0.50)', () => {
  const found = AI.map((p) => [p.no, toneCheck(p).hits.find((h) => h.rule === 'summary_repeat')])
    .filter(([, h]) => h)
    .map(([no, h]) => `${no}:${h.match.replace('겹침 ', '')}`);
  assert.deepEqual(found, ['01:1.00', '05:0.78', '12:0.77', '17:0.67', '21:0.50']);
});

test('재현: 본문이 표 · 일정 상자를 가리킴 24/24, 요약 속 확인 부탁 11/24', () => {
  assert.equal(countDocs(hasHit('box_pointer', 'body')), 24);
  assert.equal(countDocs(hasHit('summary_request', 'summary')), 11);
});

test('재현: 24건 가운데 AI 문장 걸림 없이 지나가는 글은 2건뿐(04 · 16 — 경고는 있음)', () => {
  const passed = AI.filter((p) => toneCheck(p, { source: 'ai' }).passed).map((p) => p.no);
  assert.deepEqual(passed, ['04', '16']);
  for (const no of passed) assert.ok(toneCheck(AI.find((p) => p.no === no), { source: 'ai' }).warns > 0);
});

test('재현: 사람이 쓴 글로 보면(source 기본) 24건 모두 걸림 0 — 경고만', () => {
  for (const p of AI) {
    const r = toneCheck(p);
    assert.equal(r.blocks, 0, `${p.no} ${show(r)}`);
    assert.equal(r.passed, true);
  }
});

// ── 초안 3절 예문 ──────────────────────────────────────

test('통과: B안 예문(B-1 · B-2)은 AI 문장으로 보아도 걸림 0', () => {
  for (const id of ['B-1', 'B-2']) {
    const r = toneCheck(SAMPLES[id], { source: 'ai' });
    assert.equal(r.blocks, 0, `${id} ${show(r)}`);
    assert.equal(r.passed, true);
  }
});

test('경고: B안 예문에 남는 경고 — B-1 요약 되풀이 0.60 · B-2 제목 24자(권장 22자). docs/19 예문은 고친 판', () => {
  assert.deepEqual(rules(toneCheck(SAMPLES['B-1'], { source: 'ai' })), ['summary_repeat']);
  assert.deepEqual(rules(toneCheck(SAMPLES['B-2'], { source: 'ai' })), ['title_long']);
});

test('통과: A안 예문도 걸림 0(A-1 끝 문장의 표 가리킴만 경고)', () => {
  assert.deepEqual(rules(toneCheck(SAMPLES['A-1'], { source: 'ai' })), ['box_pointer']);
  assert.deepEqual(toneCheck(SAMPLES['A-2'], { source: 'ai' }).hits, []);
});

test('걸림: C안(해요체) 예문은 AI 문장이면 걸림, 사람 글이면 같은 곳이 경고', () => {
  for (const id of ['C-1', 'C-2']) {
    const ai = toneCheck(SAMPLES[id], { source: 'ai' });
    assert.equal(ai.passed, false, id);
    const haeyo = ai.hits.filter((h) => h.rule === 'haeyo');
    assert.ok(haeyo.length >= 7, `${id} 해요체 ${haeyo.length}곳`);
    assert.ok(haeyo.every((h) => h.level === 'block'));
    const human = toneCheck(SAMPLES[id]);
    assert.equal(human.passed, true);
    assert.equal(human.hits.filter((h) => h.rule === 'haeyo' && h.level === 'warn').length, haeyo.length);
  }
  // 물음 제목 "~까요"도 해요체
  assert.ok(toneCheck({ title: SAMPLES['C-2'].title }, { source: 'ai' }).hits.some((h) => h.rule === 'haeyo' && h.field === 'title'));
});

// ── 규칙별 ─────────────────────────────────────────────

test('통과: "~해 주세요"는 허용 부탁 어미', () => {
  assert.deepEqual(toneCheck({ body: '반별 시간은 표 아래 안내를 보고 골라 주세요.' }, { source: 'ai' }).hits, []);
  assert.deepEqual(toneCheck({ body: '궁금한 점을 적어 와 주세요.' }, { source: 'ai' }).hits, []);
});

test('경고: "~하세요"(명령)는 경고, AI 문장이어도 걸림은 아님', () => {
  const r = toneCheck({ body: '다른 페이지로 이동하세요.' }, { source: 'ai' });
  assert.deepEqual(rules(r), ['command']);
  assert.equal(r.passed, true);
});

test('통과: "필요 · 중요"로 끝나는 명사 문장은 해요체가 아님', () => {
  assert.deepEqual(toneCheck({ title: '수업 전 준비가 중요' }, { source: 'ai' }).hits, []);
});

test('걸림: 금지 부탁 어미 셋(주시기 · 하시기 · 부탁드립니다) — AI 문장', () => {
  for (const s of ['표를 확인해 주시기 바랍니다.', '참석을 원하시면 신청하시기 바랍니다.', '많은 관심을 부탁드립니다.']) {
    const r = toneCheck({ body: s }, { source: 'ai' });
    assert.ok(r.hits.some((h) => h.rule === 'request_ending' && h.level === 'block'), `${s} ${show(r)}`);
  }
});

test('경고: 호칭 — 아이 · 여러분 · 부모님 · 저희 센터. "학부모님" · "아이디어" · "자녀"는 통과', () => {
  for (const s of ['아이가 집에서 복습합니다.', '학생 여러분을 모십니다.', '부모님과 이야기합니다.', '저희 센터에서 엽니다.', '우리 아이 공부법을 다룹니다.']) {
    assert.ok(rules(toneCheck({ body: s })).includes('address'), s);
  }
  for (const s of ['학부모님과 이야기를 나눕니다.', '학생이 아이디어를 냅니다.', '가정에서 자녀와 나눌 수학 대화를 다룹니다.']) {
    assert.ok(!rules(toneCheck({ body: s })).includes('address'), s);
  }
});

test('경고: "원장이 직접 ~" 꼴(24건 가운데 08 · 24)', () => {
  assert.deepEqual(AI.filter((p) => rules(toneCheck(p)).includes('principal_direct')).map((p) => p.no), ['08', '24']);
  assert.ok(rules(toneCheck({ body: '원장님께서 직접 설명합니다.' })).includes('principal_direct'));
});

test('경고: 문장 길이 — 띄어쓰기 빼고 45자 넘으면 경고, 60자 넘으면 이유가 다름', () => {
  const s46 = `${'가'.repeat(44)}다.`; // 마침표까지 46자
  const r = toneCheck({ body: s46 });
  assert.deepEqual(rules(r), ['sentence_long']);
  const long = toneCheck({ body: `${'가'.repeat(61)}다.` });
  assert.match(long.hits[0].why, /60자를 넘습니다/);
  assert.deepEqual(toneCheck({ body: `${'가'.repeat(43)}다.` }).hits, []); // 45자는 통과
});

test('경고: 끝 문장이 같은 센터 최근 글과 같음(띄어쓰기 · 부호 무시)', () => {
  const draft = { body: '입체를 만듭니다.\n\n도형 문제에서 자주 막히는 학생에게 권합니다.' };
  assert.ok(rules(toneCheck(draft, { recentClosings: ['도형 문제에서 자주 막히는  학생에게 권합니다'] })).includes('closing_repeat'));
  assert.ok(!rules(toneCheck(draft, { recentClosings: ['관찰에서 까닭까지 정리한 수업이었습니다.'] })).includes('closing_repeat'));
});

test('경고: 빈 수식어는 서로 다른 낱말 2개부터(한 개는 통과)', () => {
  assert.ok(!rules(toneCheck({ body: '체계적으로 배웁니다.' })).includes('empty_words'));
  const r = toneCheck({ body: '체계적으로 배웁니다. 차근차근 다집니다.' });
  assert.equal(r.hits.find((h) => h.rule === 'empty_words').match, '체계적 · 차근차근');
  assert.ok(EMPTY_WORDS.length > 0);
});

test('경고: 딱딱한 연결어 · ~하였습니다 · 느낌표 · 상투 문구', () => {
  assert.ok(rules(toneCheck({ body: '수학 및 과학을 다룹니다.' })).includes('literary'));
  assert.ok(rules(toneCheck({ body: '해당 반은 심화 반입니다.' })).includes('literary'));
  assert.ok(!rules(toneCheck({ body: '이 설명은 심화 반에 해당합니다.' })).includes('literary'));
  assert.ok(rules(toneCheck({ body: '설명회를 마련하였습니다.' })).includes('past_hayeo'));
  assert.ok(rules(toneCheck({ body: '새 반을 엽니다!' })).includes('exclamation'));
  assert.ok(rules(toneCheck({ body: '많은 관심과 참여를 바랍니다.' })).includes('stock_phrase'));
});

test('통과: "센터장" · 센터 이름이 아닌 말로 시작하는 제목은 센터 시작이 아님', () => {
  assert.ok(!rules(toneCheck({ title: '센터장과 나누는 수학 대화' })).includes('center_start'));
  assert.ok(!rules(toneCheck({ title: '전개도를 접어 보며 익히는 입체도형 반' })).includes('center_start'));
  // 센터 이름 목록을 주면 목록에 있는 이름만 본다
  assert.ok(!rules(toneCheck({ title: '과학센터 견학' }, { centerNames: ['송도센터'] })).includes('center_start'));
});

test('못 잡음(한계): 장면이 없는 문장 · 입력에 없는 약속은 재지 못한다', () => {
  // 수식어가 하나뿐이고 어미 · 호칭이 맞으면 비어 있어도 지나간다. 원장님 확인 화면 몫이다.
  assert.deepEqual(toneCheck({ body: '학생에게 맞는 수업을 준비합니다.' }, { source: 'ai' }).hits, []);
});

test('빈 입력 · 이상한 입력에도 던지지 않는다', () => {
  assert.deepEqual(toneCheck({}), { passed: true, blocks: 0, warns: 0, hits: [] });
  assert.deepEqual(toneCheck({ title: 3, summary: null, body: undefined }).hits, []);
});

test('규칙 이름표가 모든 규칙에 있다 · 판 이름', () => {
  for (const p of AI) for (const h of toneCheck(p, { source: 'ai' }).hits) assert.ok(TONE_RULE_LABEL[h.rule], h.rule);
  assert.match(TONE_VERSION, /^tone-v\d+$/);
});

test('도구: 문장 나누기 · 두 글자 묶음 겹침', () => {
  assert.deepEqual(splitSentences('하나입니다. 둘입니다?\n셋'), ['하나입니다.', '둘입니다?', '셋']);
  assert.equal(bigramSimilarity('가나다', '가나다'), 1);
  assert.equal(bigramSimilarity('가나', '다라'), 0);
});

// ── 과장 낱말 차단 목록(content-rules.ts 에 연결 전) ─────────

test('과장 낱말: 목록 낱말은 잡고, 비슷한 평범한 낱말은 잡지 않는다', () => {
  const c = (...codes) => String.fromCharCode(...codes);
  const caught = [
    c(0xcd5c, 0xcd08) + '로 엽니다', // 최초
    c(0xd569, 0xaca9) + ' ' + c(0xbcf4, 0xc7a5), // 합격 보장
    c(0xbc18, 0xb4dc, 0xc2dc) + c(0xd569, 0xaca9), // 반드시합격(붙여 씀)
    '만족도 100%',
    c(0xba85, 0xbb38) + '고 대비', // 명문
  ];
  for (const s of caught) assert.equal(findExaggeration(s).length, 1, s);
  // 설명문 · 판단연습: 앞에 한글이 붙은 경우는 잡지 않는다
  for (const s of ['설' + c(0xba85, 0xbb38) + '을 씁니다', '판' + c(0xb2e8, 0xc5f0) + '습', '문제 1000개']) assert.equal(findExaggeration(s).length, 0, s);
  assert.equal(EXAGGERATION_BLOCK.length, 1);
  assert.ok(EXAGGERATION_BLOCK[0].re.flags.includes('g'));
});

test('과장 낱말: 시험 24건 · 초안 예문 6건에는 없다', () => {
  for (const p of [...AI, ...Object.values(SAMPLES)]) assert.deepEqual(findExaggeration(`${p.title}\n${p.summary}\n${p.body}`), [], p.no ?? p.id);
});

// ── 표기 ───────────────────────────────────────────────

test('센터 수: 숫자로 "4개 센터"', () => {
  assert.equal(formatCenterCount(4), '4개 센터');
  assert.equal(formatCenterCount(5), '5개 센터');
  assert.equal(NOTATION.centerCount, formatCenterCount(4));
});

// ── 날짜(한국 시간 고정) ─────────────────────────────────

const NOW_2026 = '2026-12-09T12:00:00+09:00';

test('날짜: 올해면 연도 생략, 요일 괄호 붙임, 24시간제', () => {
  assert.equal(formatKoDate('2026-12-12T05:00:00Z', { now: NOW_2026 }), '12월 12일(토) 14:00');
  assert.equal(formatKoDate('2026-05-15T01:30:00Z', { now: NOW_2026 }), '5월 15일(금) 10:30');
});

test('날짜: 연도 경계 — 한국 시간 12월 31일 23:59 와 1월 1일 00:00', () => {
  assert.equal(formatKoDate('2026-12-31T14:59:00Z', { now: NOW_2026 }), '12월 31일(목) 23:59');
  assert.equal(formatKoDate('2026-12-31T15:00:00Z', { now: NOW_2026 }), '2027년 1월 1일(금) 00:00');
  // 지금이 2027년이면 거꾸로 2026년에 연도가 붙는다
  assert.equal(formatKoDate('2026-12-31T14:59:00Z', { now: '2027-01-01T00:00:00+09:00' }), '2026년 12월 31일(목) 23:59');
});

test('날짜: 요일 일곱 개(2027-05-09 일 ~ 05-15 토)', () => {
  const got = [9, 10, 11, 12, 13, 14, 15].map((d) => formatKoDate(`2027-05-${String(d).padStart(2, '0')}`, { now: '2027-01-01T00:00:00+09:00' }));
  assert.deepEqual(got, ['5월 9일(일)', '5월 10일(월)', '5월 11일(화)', '5월 12일(수)', '5월 13일(목)', '5월 14일(금)', '5월 15일(토)']);
});

test('날짜: 범위 — 같은 날은 줄표 붙임, 다른 날은 줄표 띄움, 해를 넘기면 끝에 연도', () => {
  assert.equal(formatKoDate('2027-05-15T01:30:00Z', { end: '2027-05-15T03:00:00Z', now: NOW_2026 }), '2027년 5월 15일(토) 10:30–12:00');
  assert.equal(formatKoDate('2027-05-15T01:30:00Z', { end: '2027-05-16T03:00:00Z', now: '2027-01-01T00:00:00+09:00' }), '5월 15일(토) 10:30 – 5월 16일(일) 12:00');
  assert.equal(formatKoDate('2026-12-31T13:00:00Z', { end: '2027-01-01T01:00:00Z', now: NOW_2026 }), '12월 31일(목) 22:00 – 2027년 1월 1일(금) 10:00');
  assert.equal(NOTATION.timeRange, '10:30–12:00');
  assert.equal(NOTATION.dateRange, '5월 15일(토) 10:30 – 5월 16일(일) 12:00');
  // 끝이 없거나 읽을 수 없으면 시작만
  assert.equal(formatKoDate('2026-12-12T05:00:00Z', { end: null, now: NOW_2026 }), '12월 12일(토) 14:00');
  assert.equal(formatKoDate('2026-12-12T05:00:00Z', { end: 'x', now: NOW_2026 }), '12월 12일(토) 14:00');
});

test('날짜: 시간대 — UTC 로 하루 전 · 다른 시간대 표기여도 한국 날짜 · 시간', () => {
  // UTC 12월 11일 15:30 = 한국 12월 12일 00:30
  assert.equal(formatKoDate('2026-12-11T15:30:00Z', { now: NOW_2026 }), '12월 12일(토) 00:30');
  // 뉴욕 표기(-05:00) 12월 11일 10:30 = UTC 15:30 = 한국 12월 12일 00:30
  assert.equal(formatKoDate('2026-12-11T10:30:00-05:00', { now: NOW_2026 }), '12월 12일(토) 00:30');
  // 날짜만 준 값은 한국 날짜 그대로(UTC 자정으로 읽어 밀리지 않음), 시간은 붙이지 않음
  assert.equal(formatKoDate('2026-12-12', { now: NOW_2026 }), '12월 12일(토)');
  // 시간대 표시가 없는 시각은 한국 시각으로 읽는다(컴퓨터 시간대로 읽지 않음)
  assert.equal(formatKoDate('2026-12-12T00:30', { now: NOW_2026 }), '12월 12일(토) 00:30');
  assert.equal(formatKoDate('2026-12-12 14:00:00', { now: NOW_2026 }), '12월 12일(토) 14:00');
  // 실행하는 컴퓨터의 시간대(TZ)와 상관없다: Date 객체 · 밀리초도 같은 결과
  const ms = Date.parse('2026-12-11T15:30:00Z');
  assert.equal(formatKoDate(ms, { now: NOW_2026 }), '12월 12일(토) 00:30');
  assert.equal(formatKoDate(new Date(ms), { now: NOW_2026 }), '12월 12일(토) 00:30');
});

test('날짜: 연도 · 시간 선택, 게시일 모양, 읽을 수 없는 값', () => {
  assert.equal(formatKoDate('2026-12-12T05:00:00Z', { now: NOW_2026, year: 'always' }), '2026년 12월 12일(토) 14:00');
  assert.equal(formatKoDate('2027-12-12T05:00:00Z', { now: NOW_2026, year: 'never' }), '12월 12일(일) 14:00');
  assert.equal(formatKoDate('2026-12-12T05:00:00Z', { now: NOW_2026, time: false }), '12월 12일(토)');
  // 게시일: 한국 날짜 기준(UTC 11월 30일 15:30 = 한국 12월 1일)
  assert.equal(formatKoDate('2026-11-30T15:30:00Z', { style: 'dot' }), '2026.12.01');
  assert.equal(formatKoDate('2026-11-30T03:00:00Z', { style: 'dot' }), NOTATION.postDate);
  assert.equal(formatKoDate('아무 글자'), '');
  assert.equal(formatKoDate(''), '');
});

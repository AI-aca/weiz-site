/**
 * 사실 대조 함수(scripts/quality/facts.mjs) 단위 시험 — 점수표 나 "사실 일치·빠짐 없음"(docs/18 4절).
 * 입력은 모두 시험용 가상 값이다([시험] 표시, 공개하지 않음).
 *   node --test scripts/quality/tests/facts.test.mjs
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { compareFacts, extractFacts, flatten, isoToKst } from '../facts.mjs';

const keys = (list) => list.map((f) => f.key);

test('날짜: 여러 표기를 같은 값으로', () => {
  const f = extractFacts('[시험] 2026년 12월 19일(토), 2026.12.5, 12월 7일, 12/24(목), 1/3');
  assert.deepEqual(keys(f.dates), ['12-19', '12-05', '12-07', '12-24', '01-03']);
  assert.equal(f.dates[0].year, 2026);
});

test('시간: 오전·오후, 24시 표기, 반, 시간(기간)은 시간이 아님', () => {
  const f = extractFacts('[시험] 오후 2시, 15:30, 오전 10시 반, 7시, 수업 2시간');
  assert.deepEqual(keys(f.times), ['15:30', '14:00', '10:30', '07:00']);
  assert.deepEqual(f.times[3].alts, ['19:00']);
  assert.ok(f.numbers.some((n) => n.key === '2시간'));
});

test('학년: 범위·풀어 쓴 표기·줄임', () => {
  const f = extractFacts('[시험] 대상 초4~6, 중학교 2학년, 고1, 초5–중1');
  assert.deepEqual(keys(f.grades), ['초4', '초5', '초6', '초5', '초6', '중1', '중2', '고1']);
});

test('이름 후보: 학교·사람, 일반 낱말과 가린 이름은 제외', () => {
  const f = extractFacts('[시험] 송도중학교 김가상 학생, 이시험 선생님, 모든 학생, 재원 학생, 김○○ 학생, 가상과학고 합격');
  assert.deepEqual(keys(f.names).sort(), ['가상과학고', '김가상', '송도중학교', '이시험'].sort());
});

test('숫자: 단위·천 단위 쉼표·전화번호 분리', () => {
  const f = extractFacts('[시험] 정원 30명, 수강료 250,000원, 3층, 문의 032-000-0000, 2027학년도');
  assert.deepEqual(keys(f.phones), ['032-000-0000']);
  assert.deepEqual(keys(f.numbers), ['30명', '250000원', '3층', '2027학년도']);
});

test('객체 입력은 값을 이어 붙여 본다', () => {
  assert.equal(flatten({ a: '가', b: [1, { c: '나' }] }), '가\n1\n나');
});

const INPUT = {
  표시: '[시험] 가상 입력',
  제목: '겨울방학 설명회',
  일시: '2026-12-19 오후 2시',
  대상: '초4~6 학부모',
  정원: '30명',
  장소: '송도센터 3층',
  강사: '김가상 선생님',
};

test('같은 사실을 다른 표기로 쓴 결과는 덧붙임·빠짐 0', () => {
  const out = '[시험] 12월 19일(토) 14:00, 송도센터 3층에서 초등 4~6학년 학부모님을 위한 겨울방학 설명회를 엽니다. 정원 30명, 김가상 선생님이 안내합니다.';
  const r = compareFacts(INPUT, out);
  assert.equal(r.counts.added, 0, JSON.stringify(r.added));
  assert.equal(r.counts.missing, 0, JSON.stringify(r.missing));
});

test('입력에 없는 숫자·날짜·시간·이름·학년을 잡는다', () => {
  const out =
    '[시험] 12월 20일 오후 3시 설명회. 정원 30명, 작년 합격생 12명. 김가상 선생님과 박지어 원장님. 대상 중1. 3층.';
  const r = compareFacts(INPUT, out);
  assert.deepEqual(r.added.dates, ['12월 20일']);
  assert.deepEqual(r.added.times, ['오후 3시']);
  assert.ok(r.added.numbers.includes('12명'));
  assert.deepEqual(r.added.names, ['박지어 원장님']);
  assert.deepEqual(r.added.grades, ['중1']);
});

test('연도를 바꿔 쓰면 덧붙임', () => {
  const r = compareFacts('[시험] 2026년 12월 19일', '[시험] 2027년 12월 19일');
  assert.deepEqual(r.added.dates, ['2027년 12월 19일']);
});

test('빠진 사실을 센다(빠짐 없음 계산용)', () => {
  const r = compareFacts(INPUT, '[시험] 겨울방학 설명회를 12월 19일에 엽니다.');
  assert.ok(r.counts.inputFacts >= 6);
  assert.ok(r.missing.times.length === 1 && r.missing.numbers.includes('30명'));
  assert.ok(r.missing.names.some((s) => s.includes('김가상')));
});

test('허용 목록(센터 대표 전화 등)은 덧붙임으로 치지 않는다', () => {
  const r = compareFacts('[시험] 설명회', '[시험] 설명회 문의 032-000-0000', { allow: ['032-000-0000'] });
  assert.equal(r.counts.added, 0);
});

test('빠짐: 일정 상자 · 반 목록 표가 보여 주는 값(opts.shown)은 빠짐으로 세지 않는다(원칙 1 이 이김, docs/18 4-2)', () => {
  const input = '[시험] 1월 10일 오전 10시 설명회, 정원 30명, 문의 032-000-0000';
  const out = '[시험] 설명회를 엽니다.';
  assert.equal(compareFacts(input, out).counts.missing, 4);
  // 방문자 일정 상자는 일시 · 장소 · 대상만 보인다(src/lib/post-event.ts EVENT_PUBLIC_COLUMNS — 정원은 보이지 않음). DB 시각(UTC)을 그대로 넘긴다
  const r = compareFacts(input, out, { shown: { event_at: '2027-01-10T01:00:00Z', location: '[시험] 3층' } });
  assert.deepEqual(Object.values(r.missing).flat(), ['032-000-0000', '30명']);
  // shown 을 넘기지 않으면(post-score context.shown 없음) 일시도 빠짐
  assert.deepEqual(compareFacts(input, out).missing.times, ['오전 10시(10:00)']);
});

test('빠짐 · shown: 숫자는 단위가 한쪽에만 있어도 값이 같으면 보인 것으로 본다(정원 30 · 30명 · DB 정수 30)', () => {
  const out = '[시험] 설명회를 엽니다.';
  assert.deepEqual(compareFacts('[시험] 정원 30명 설명회', out, { shown: { capacity: 30 } }).missing.numbers, []);
  assert.deepEqual(compareFacts('[시험] 정원 30 설명회', out, { shown: { capacity: '30명' } }).missing.numbers, []);
  assert.deepEqual(compareFacts('[시험] 정원 30명 설명회', out, { shown: { capacity: '30분' } }).missing.numbers, ['30명'], '단위가 둘 다 있고 다르면 다른 값');
  assert.deepEqual(compareFacts('[시험] 정원 30명 설명회', out, { shown: { capacity: 31 } }).missing.numbers, ['30명']);
});

test('ISO 시각은 한국 시각으로 바꿔 뽑는다(Z · +09:00 · +0900 · 날짜 넘김 · 시간대 없음)', () => {
  assert.equal(isoToKst('2026-12-20T01:00:00Z'), '2026-12-20 10:00');
  assert.equal(isoToKst('2026-12-20T10:00:00+09:00 / 2026-12-20T10:00:00+0900'), '2026-12-20 10:00 / 2026-12-20 10:00');
  assert.equal(isoToKst('2026-12-31T20:30:00.000Z'), '2027-01-01 05:30');
  assert.equal(isoToKst('2026-12-20T10:00'), '2026-12-20 10:00');
  const f = extractFacts('2026-12-20T01:00:00Z');
  assert.deepEqual([keys(f.dates), keys(f.times)], [['12-20'], ['10:00']]);
  assert.deepEqual(compareFacts('[시험] 12월 20일 오전 10시 설명회', '[시험] 설명회를 엽니다.', { shown: { event_at: '2026-12-20T01:00:00Z' } }).counts.missing, 0);
});

test('이름 후보: AI 문장 검사(규칙 ⑦)와 같은 판정 — 실제 AI 글 24건에서 이름을 뽑지 않는다', async () => {
  const { LIVE_DRAFTS_2026_12_09 } = await import('../../../src/lib/__tests__/ai-live-drafts.mjs');
  for (const d of LIVE_DRAFTS_2026_12_09) assert.deepEqual(extractFacts([d.title, d.summary, d.body].join('\n')).names, [], d.no);
  // 정원은 = 아는 명사(정원) + 이름 끝에도 흔한 조사 → 의심(묻는다, PR #89 4차 이름 검사 방침). 확실만 이름 사실로 뽑는다
  assert.deepEqual(keys(extractFacts('[시험] 하는 학생, 싶은 학생, 학부모와 학생, 김로운 학생, 정원은 학생').names), ['김로운']);
});

test('이름 후보: 규칙 ⑦ 의 확실 꼴을 모두 뽑는다(학생이 · 학생입니다 · 괄호 호칭 · 빈칸 두 칸 · 센터장님 · 어린이), 직함 + 이름은 의심이라 뽑지 않는다', () => {
  const f = extractFacts('[시험] 학생 김가짜의 풀이. 김가짜 학생입니다. 박가짜(학생). 최가짜  학생이 발표. 정가짜 센터장님. 한가짜 어린이. 원장 윤가짜.');
  assert.deepEqual(f.names.map((n) => [n.key, n.suffix]), [['김가짜', '학생'], ['박가짜', '학생'], ['최가짜', '학생'], ['정가짜', '센터장님'], ['한가짜', '어린이']]);
  assert.deepEqual(keys(extractFacts('[시험] 김○가 학생, 이○○ 학생').names), [], '가려 쓴 이름은 이름 사실이 아니다');
});

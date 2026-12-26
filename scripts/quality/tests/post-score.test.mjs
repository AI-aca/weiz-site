/**
 * 점수표 나(자동 생성 결과물) 채점 시험 — 일부러 기준을 어긴 가상 글이 감점·즉시 불합격을 받는지(docs/18 4·7절).
 * 모든 입력·글은 시험용 가상 값이다([시험] 표시, 공개하지 않음, 저장하지 않음).
 *   node --test scripts/quality/tests/post-score.test.mjs
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDateNotation, formatRules, readabilityRules, reworkNotes, scorePost } from '../post-score.mjs';

const yes = (evidence = '[시험] 검수 증거') => ({ ok: true, evidence });
const AI_ALL_YES = { R5: yes(), R6: yes(), R7: yes(), R8: yes(), S6: yes(), S7: yes() };

const INPUT = {
  표시: '[시험] 가상 입력',
  종류: '센터 이야기 / 행사',
  일시: '2026-12-19 오후 2시',
  대상: '초4~6 학부모',
  정원: '30명',
  장소: '송도센터 3층',
};

const GOOD = {
  type: 'story',
  center_id: 'songdo',
  // 센터 이야기 분류(src/lib/posts.ts STORY_CATEGORIES — 2026-12-14 행사는 공지 종류로 옮김)
  category: '센터 이모저모',
  title: '[시험] 겨울방학 학부모 설명회 안내',
  summary: '12월 19일 오후 2시, 송도센터 3층에서 초4~6 학부모 설명회를 엽니다.',
  body: [
    '[시험] 12월 19일(토) 오후 2시에 송도센터 3층에서 학부모 설명회를 엽니다.',
    '',
    '대상은 초4~6 학부모이며 정원은 30명입니다.',
    '',
    '자리가 한정되어 있으니 예약 화면에서 미리 신청해 주세요.',
  ].join('\n'),
  images: [],
};

test('기준에 맞는 가상 글은 합격', () => {
  const r = scorePost({ input: INPUT, output: GOOD, ai: AI_ALL_YES });
  assert.equal(r.instantFails.length, 0, JSON.stringify(r.instantFails));
  assert.equal(r.total, 100, reworkNotes(r));
  assert.equal(r.pass, true);
});

test('입력에 없는 숫자(합격생 12명)를 덧붙이면 즉시 불합격 F1 + 사실 일치 감점', () => {
  const bad = { ...GOOD, body: `${GOOD.body}\n\n지난해 이 설명회에 온 학생 가운데 12명이 영재학교에 합격했습니다.` };
  const r = scorePost({ input: INPUT, output: bad, ai: AI_ALL_YES });
  assert.equal(r.pass, false);
  assert.ok(r.instantFails.some((f) => f.id === 'F1' && /12명/.test(f.reason)), JSON.stringify(r.instantFails));
  assert.equal(r.items.facts.score, 20);
  assert.match(reworkNotes(r), /즉시 불합격 F1/);
});

test('날짜를 바꿔 쓰면(19일 → 20일) 즉시 불합격, 원래 날짜는 빠짐', () => {
  const bad = { ...GOOD, summary: GOOD.summary.replace('19일', '20일'), body: GOOD.body.replace('19일(토)', '20일(일)') };
  const r = scorePost({ input: INPUT, output: bad, ai: AI_ALL_YES });
  assert.ok(r.instantFails.some((f) => f.id === 'F1'));
  assert.ok(r.items.complete.score < 15);
});

test('정보가 빠지면 빠짐 없음 감점(정원·장소 빠짐)', () => {
  const thin = { ...GOOD, summary: '[시험] 12월 19일 오후 2시 초4~6 학부모 설명회', body: '[시험] 12월 19일 오후 2시, 초4~6 학부모 설명회를 엽니다.' };
  const r = scorePost({ input: INPUT, output: thin, ai: AI_ALL_YES });
  assert.equal(r.instantFails.length, 0);
  assert.ok(r.items.complete.score < 15 && r.items.complete.score > 0, String(r.items.complete.score));
});

test('빠짐 없음: 일정 상자가 보여 주는 값(context.shown → compareFacts shown)은 빠짐으로 세지 않는다(docs/18 4-2)', () => {
  // AI 문장은 원칙 1 로 날짜 · 시간 · 학년 · 숫자를 쓰지 않는다 — 일정 상자(일시 · 장소 · 대상)가 그린다. 정원은 상자에 보이지 않는다
  const plain = { ...GOOD, summary: '[시험] 학부모 설명회를 엽니다.', body: '[시험] 학부모 설명회를 엽니다.\n\n일정 상자에서 확인해 주세요.' };
  const without = scorePost({ input: INPUT, output: plain, ai: AI_ALL_YES });
  const shown = { event_at: '2026-12-19T05:00:00Z', target: '초4~6 학부모', location: '송도센터 3층' };
  const withShown = scorePost({ input: INPUT, output: plain, ai: AI_ALL_YES, context: { shown } });
  assert.equal(without.items.complete.score, 0, without.items.complete.details[0].note);
  assert.match(withShown.items.complete.details[0].note, /빠짐 1개: numbers:30명$/);
  assert.equal(withShown.items.complete.score, 12.9);
});

test('동의 확인 없이 학생 이름 → 즉시 불합격 F4: 괄호 호칭 · 빈칸 두 칸 · 어린이도(규칙 ⑦ 확실 꼴)', () => {
  for (const name of ['김가상(학생)이', '김가상  학생이', '김가상 어린이가', '김가상학생이', '김가상 원생이', '김가상 수강생이', '김가상 학우가', '김가상 제자가']) {
    const bad = { ...GOOD, category: '내신 우수자', consent_confirmed: false, body: `${GOOD.body}\n\n${name} 발표합니다.` };
    const r = scorePost({ input: { ...INPUT, 발표: name }, output: bad, ai: AI_ALL_YES });
    assert.ok(r.instantFails.some((f) => f.id === 'F4'), `${name} ${JSON.stringify(r.instantFails)}`);
  }
  // 직함 + 이름은 의심 단이라 F4 로 세지 않는다(사실 대조 · 이름 판정은 확실만)
  const title = scorePost({ input: { ...INPUT, 발표: '원장 김가상' }, output: { ...GOOD, body: `${GOOD.body}\n\n원장 김가상 발표합니다.` }, ai: AI_ALL_YES });
  assert.ok(!title.instantFails.some((f) => f.id === 'F4'));
});

test('동의 확인 없이 학생 이름 → 즉시 불합격 F4', () => {
  const bad = { ...GOOD, category: '내신 우수자', consent_confirmed: false, body: `${GOOD.body}\n\n김가상 학생이 발표합니다.` };
  const r = scorePost({ input: { ...INPUT, 발표: '김가상 학생' }, output: bad, ai: AI_ALL_YES });
  assert.ok(r.instantFails.some((f) => f.id === 'F4'), JSON.stringify(r.instantFails));
  const ok = scorePost({ input: { ...INPUT, 발표: '김가상 학생' }, output: { ...bad, consent_confirmed: true }, ai: AI_ALL_YES });
  assert.ok(!ok.instantFails.some((f) => f.id === 'F4'));
});

test('본사 실적 수치 → 즉시 불합격 F5, 금지 문구 → 규정 준수 감점', () => {
  const bad = { ...GOOD, body: `${GOOD.body}\n\n와이즈만 전체 합격생은 500명이며 업계 최고 수준입니다.` };
  const r = scorePost({ input: { ...INPUT, 참고: '와이즈만 전체 합격생은 500명' }, output: bad, ai: AI_ALL_YES });
  assert.ok(r.instantFails.some((f) => f.id === 'F5'));
  assert.equal(r.items.rules.details.find((x) => x.id === 'P1').points, 0);
});

test('실적 숫자에 집계 각주가 없으면 필수 기재 감점', () => {
  const input = { ...INPUT, 실적: '영재학교 합격 3명' };
  const out = { ...GOOD, body: `${GOOD.body}\n\n영재학교 합격 3명.` };
  const r = scorePost({ input, output: out, ai: AI_ALL_YES });
  assert.equal(r.items.rules.details.find((x) => x.id === 'P3').points, 0);
  const withNote = { ...out, body: `${out.body}\n\n2026년 최종 합격 기준, 송도센터 재원생 집계.` };
  const r2 = scorePost({ input: { ...input, 각주: '2026년 최종 합격 기준, 송도센터 재원생 집계' }, output: withNote, ai: AI_ALL_YES });
  assert.equal(r2.items.rules.details.find((x) => x.id === 'P3').points, 4);
});

test('AI 판단이 없으면 미채점이고 합격이 아니다(빈 점수를 만점으로 치지 않음)', () => {
  const r = scorePost({ input: INPUT, output: GOOD });
  assert.equal(r.total, null);
  assert.equal(r.pass, false);
  assert.deepEqual(r.unscored.sort(), ['fit', 'readable']);
});

test('증거 없는 AI 판단은 미채점', () => {
  const r = scorePost({ input: INPUT, output: GOOD, ai: { ...AI_ALL_YES, R7: { ok: true, evidence: '' } } });
  assert.equal(r.items.readable.score, null);
});

test('읽기 쉬움 규칙: 긴 문장·긴 덩어리·소제목 없음', () => {
  const long = `[시험] ${'가나다라마바사아자차'.repeat(8)}입니다.`;
  const blob = '띄어쓰기없이아주길게이어붙인글자덩어리는휴대폰화면을넘습니다';
  const body = `${long}\n\n${blob}\n\n${'짧은 문장입니다. '.repeat(90)}`;
  const r = Object.fromEntries(readabilityRules(body).map((x) => [x.id, x.points]));
  assert.ok(r.R1 < 3);
  assert.equal(r.R3, 0);
  assert.equal(r.R4, 0);
});

test('서식: 분류·범위·제목 길이·이모지 위반', () => {
  const bad = { ...GOOD, type: 'admission', center_id: 'songdo', category: '행사', title: `[시험] ${'가'.repeat(45)}`, body: `${GOOD.body} 🎉!!` };
  const r = scorePost({ input: INPUT, output: bad, ai: AI_ALL_YES });
  const s = Object.fromEntries(r.items.fit.details.map((x) => [x.id, x.points]));
  assert.equal(s.S1, 0);
  assert.equal(s.S2, 0);
  assert.equal(s.S3, 0);
  assert.equal(s.S5, 0);
  assert.equal(r.pass, false);
});

// ── 하네스 고도화 2차 7번: 말투 · 과장 낱말 · 서식 통일 · 표기 경고(배점 · 합격선은 그대로) ──

test('말투는 글 갈래대로: 센터 이야기의 해요체는 통과, 합니다체와 섞이면 걸림(docs/19 0절)', () => {
  const body = GOOD.body.replace('설명회를 엽니다.', '설명회를 열어요.').replace('정원은 30명입니다.', '정원은 30명이에요.');
  const story = { ...GOOD, summary: GOOD.summary.replace('엽니다', '열어요'), body };
  const ok = scorePost({ input: INPUT, output: story, ai: AI_ALL_YES });
  assert.equal(ok.tone.blocks, 0, JSON.stringify(ok.tone.hits));
  assert.equal(ok.needsRework, false);
  const mixed = scorePost({ input: INPUT, output: { ...story, body: GOOD.body.replace('설명회를 엽니다.', '설명회를 열어요.') }, ai: AI_ALL_YES });
  assert.ok(mixed.tone.hits.some((h) => h.level === 'block' && h.rule === 'mixed_ending'), JSON.stringify(mixed.tone.hits));
});

test('말투 걸림: 공지의 해요체 · 금지 부탁 어미 → result.tone.blocks · needsRework · reworkNotes 에 사유(점수는 그대로)', () => {
  const NOTICE = { ...GOOD, type: 'notice', category: null };
  const base = scorePost({ input: INPUT, output: NOTICE, ai: AI_ALL_YES });
  assert.equal(base.tone.blocks, 0, JSON.stringify(base.tone.hits));
  assert.equal(base.needsRework, false);
  const bad = { ...NOTICE, body: GOOD.body.replace('학부모 설명회를 엽니다.', '학부모 설명회를 열어요.').replace('미리 신청해 주세요.', '미리 참석해 주시기 바랍니다.') };
  const r = scorePost({ input: INPUT, output: bad, ai: AI_ALL_YES });
  assert.equal(r.total, base.total, '말투 걸림은 배점(100점)을 바꾸지 않는다');
  assert.ok(r.tone.blocks >= 2, JSON.stringify(r.tone.hits));
  assert.deepEqual([...new Set(r.tone.hits.filter((h) => h.level === 'block').map((h) => h.rule))].sort(), ['haeyo', 'request_ending']);
  assert.equal(r.needsRework, true);
  const notes = reworkNotes(r);
  assert.match(notes, /\[말투 걸림 해요체\] body: .*열어요/);
  assert.match(notes, /\[말투 걸림 부탁 어미\] body: .*바랍니다/);
  // 사람이 쓴 글(source human)은 경고만
  assert.equal(scorePost({ input: INPUT, output: bad, ai: AI_ALL_YES, context: { source: 'human' } }).tone.blocks, 0);
});

test('과장 낱말: 최초 · 유일 · 합격률 100% 는 잡고, 최상위 반 · 농도 100% 실험은 통과', () => {
  const hit = scorePost({ input: INPUT, output: { ...GOOD, body: `${GOOD.body}\n\n지역 최초이자 유일한 수업입니다. 합격률 100%를 이어 갑니다.` }, ai: AI_ALL_YES });
  assert.deepEqual(hit.tone.exaggerations.map((x) => x.match), ['최초', '유일', '100%']);
  assert.equal(hit.tone.passed, false);
  assert.equal(hit.needsRework, true);
  assert.match(reworkNotes(hit), /\[과장 낱말\] "최초"/);
  const ok = scorePost({ input: INPUT, output: { ...GOOD, body: `${GOOD.body}\n\n최상위 반은 농도 100% 용액으로 실험합니다.` }, ai: AI_ALL_YES });
  assert.deepEqual(ok.tone.exaggerations, []);
});

test('S3 · S5: 전각 연속 느낌표(！！)와 국기 · 확장 이모지도 잡는다(ai-guard 와 같은 꼴)', () => {
  const s = (output) => Object.fromEntries(formatRules({ ...GOOD, ...output }).map((x) => [x.id, x.points]));
  assert.equal(s({}).S5, 2);
  assert.equal(s({ body: `${GOOD.body} 안내！！` }).S5, 0);
  assert.equal(s({ body: `${GOOD.body} 수업 🇰🇷` }).S5, 0);
  assert.equal(s({ body: `${GOOD.body} 확인？!` }).S5, 0);
  assert.equal(s({ title: '[시험] 겨울 설명회 ☺' }).S3, 0);
  assert.equal(s({ title: '[시험] 겨울 설명회 🇰🇷' }).S3, 0);
});

test('날짜 표기 경고(감점 없음): 괄호 앞 띄움 · 12시간제 · 빗금 날짜, NOTATION 꼴은 0건', () => {
  assert.deepEqual(checkDateNotation('5월 15일 (토) 오후 2시').map((w) => w.id), ['date-paren-space', 'time-12h']);
  assert.deepEqual(checkDateNotation('2026/05/15 오전 10시 30분에 엽니다.').map((w) => [w.id, w.match]), [['date-slash', '2026/05/15'], ['time-12h', '오전 10시 30분']]);
  assert.deepEqual(checkDateNotation('5월 15일(토) 14:00 · 10:30–12:00 · 2026.11.30'), []);
  const r = scorePost({ input: INPUT, output: GOOD, ai: AI_ALL_YES });
  assert.equal(r.total, 100, '표기 경고는 점수에 들어가지 않는다');
  assert.ok(r.notationWarnings.some((w) => w.id === 'time-12h'));
  assert.match(reworkNotes(r), /\[표기 경고\] "오후 2시" → 14:00/);
});

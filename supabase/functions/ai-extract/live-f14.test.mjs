/**
 * 실제 시험 12-23 F14 길 안내 바꿔 쓰기(총괄 지시 msg_22fcfc5ded93 3번) — 사람(자료)이 쓴 장소 · 순서 말은 그대로 둔다.
 * 자료에 같은 글자로 있는 "3층" · "두 번째" · "2부"는 본문 · 요점에서 허용(allowInputNumbers), 지어낸 수 · 날짜 · 시각 · 값 · 사람 수는 그대로 막는다.
 * 실제 글(F14_COMPOSED_BEFORE)과 되살린 글(F14_RAW_AFTER)을 나란히 둔다. 네트워크 · 키 없음, 실제 AI 부르지 않음.
 * 고치기 전 코드에서는 단언으로 떨어진다(새 이름은 모듈 이름 공간에서 꺼낸다 — 불러오기 오류가 아니게).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyExtract } from './verify.ts';
import * as prompt from './prompt.ts';
import { PROMPT_VERSION } from './config.ts';
import * as check from '../../../src/lib/admin/make-from-check.ts';
import { F14_COMPOSED_BEFORE, F14_DOCX, F14_LATE_AFTER, F14_LATE_BEFORE, F14_MAP, F14_POSTER, F14_RAW_AFTER, F14_RAW_BEFORE, F14_WAY_AFTER, F14_WAY_BEFORE } from './live-f14.fixture.mjs';

/** 실제 시험과 같은 꼴: 글자(docx) + 그림 2장 */
const CTX = { source: 'docx', text: F14_DOCX, files: true, base: '2026-12-22', ourNames: ['송도센터'] };
const paragraphs = (v) => v.extracted.sections.flatMap((s) => s.paragraphs);
const allowedOf = (v) => (v.allowed ?? []).map((a) => `${a.match}<${a.source}${a.fromReference ? '(확인)' : ''}`);

test('실제 시험 12-23 F14 고정 글: 실제로 만든 글은 길 안내 · 순서 말을 바꿨다(되살린 글과 바뀐 두 문장만 다르다)', () => {
  assert.ok(F14_COMPOSED_BEFORE.body.includes(F14_WAY_BEFORE));
  assert.ok(F14_COMPOSED_BEFORE.body.includes(F14_LATE_BEFORE));
  for (const w of ['3층', '두 번째', '2부']) assert.ok(!F14_COMPOSED_BEFORE.body.includes(w), w);
  // 자료(약도 · 포스터)에는 그 말이 그대로 있다
  assert.ok(F14_MAP.includes('엘리베이터를 타고 3층에서 내립니다'));
  assert.ok(F14_MAP.includes('오른쪽 두 번째 방이 강의실입니다'));
  assert.ok(F14_POSTER.includes('늦으면 2부부터 들을 수 있습니다'));
  // 되살린 응답은 바뀐 두 문장만 다르다
  const strip = (r) => JSON.stringify(r).replace(F14_LATE_AFTER, 'L').replace(F14_LATE_BEFORE, 'L').replace(F14_WAY_AFTER, 'W').replace(F14_WAY_BEFORE, 'W');
  assert.equal(strip(F14_RAW_AFTER), strip(F14_RAW_BEFORE));
});

test('실제 시험 12-23 F14 고침 뒤: 자료 글자 그대로인 "3층에서" · "두 번째 방" · "2부부터" 문장은 빠지지 않고, 허용 출처는 그림에서 읽은 글자(확인 필요)', () => {
  const before = verifyExtract(F14_RAW_BEFORE, CTX);
  assert.deepEqual(before.dropped, [], '실제 글도 그대로 통과한다(바꾼 말이라 걸릴 것이 없었다)');
  const v = verifyExtract(F14_RAW_AFTER, CTX);
  assert.deepEqual(
    v.dropped.map((d) => `${d.where} ${d.rule}:${d.match}`),
    [],
    '고치기 전에는 sections.1.paragraphs.0 이 digit:3 · korean_number:두 번째 로 빠졌다',
  );
  assert.ok(paragraphs(v).includes(F14_WAY_AFTER), paragraphs(v).join(' / '));
  assert.ok(paragraphs(v).includes(F14_LATE_AFTER), paragraphs(v).join(' / '));
  const got = allowedOf(v);
  for (const w of ['3층<파일에서 읽은 글자(확인)', '두 번째<파일에서 읽은 글자(확인)', '2부<파일에서 읽은 글자(확인)']) assert.ok(got.includes(w), got.join(' / '));
});

test('실제 시험 12-23 F14: 자료에 없는 장소 · 순서 말과 수 · 날짜 · 시각 · 값 · 사람 수 · 횟수는 그대로 막는다(제목 · 소제목에서도 막는다)', () => {
  const cases = [
    ['엘리베이터를 타고 4층에서 내리시면 됩니다.', 'digit:4'],
    ['오른쪽 세 번째 방이 강의실입니다.', 'korean_number:세 번째'],
    ['엘리베이터를 타고 13층에서 내리시면 됩니다.', 'digit:13'],
    ['정원은 12명입니다.', 'digit:12'],
    ['오후 2시에 시작합니다.', 'day_time:오후'],
    ['수업은 두 번 엽니다.', 'korean_number:두 번'],
    ['실험은 3부까지 이어집니다.', 'digit:3'],
  ];
  for (const [s, hit] of cases) {
    const r = structuredClone(F14_RAW_AFTER);
    r.sections[1].paragraphs = [s];
    const v = verifyExtract(r, CTX);
    const got = v.dropped.map((d) => `${d.where} ${d.rule}:${d.match}`);
    assert.ok(got.includes(`sections.1.paragraphs.0 ${hit}`), `${s} → ${got.join(' / ')}`);
  }
  // 제목 · 소제목은 장소 · 순서 말도 그대로 막는다(본문 · 요점만 허용)
  const t = structuredClone(F14_RAW_AFTER);
  t.sections[1].heading = '3층 강의실 오시는 길';
  const vt = verifyExtract(t, CTX);
  assert.ok(vt.dropped.some((d) => d.where === 'sections.1.heading' && d.rule === 'digit'), JSON.stringify(vt.dropped));
});

test('실제 시험 12-23 F14 지시: 문장 규칙 6번에 장소 · 순서 말 예외(자료 글자 그대로, 사람 수 · 값 · 날짜 · 시각은 예외 아님)가 들고 판을 올렸다', () => {
  assert.equal(typeof prompt.PLACE_ORDER_RULE, 'string');
  const sys = prompt.systemInstruction();
  assert.ok(sys.includes(prompt.PLACE_ORDER_RULE));
  for (const w of ['3층에서', '두 번째 방', '2부부터', '안쪽 방', '사람 수']) assert.ok(prompt.PLACE_ORDER_RULE.includes(w), w);
  assert.equal(PROMPT_VERSION, 'ai-extract-2026-12-23-a');
});

test('실제 시험 12-23 F14 화면 고쳐 넣기(fixBlock): 서버와 같게 — 보낸 자료 글에 있는 장소 · 순서 말은 받고, 지어낸 것은 막는다', () => {
  const sent = [F14_DOCX, ...F14_MAP].join('\n');
  const ctx = { sent, answers: { names: [], notNames: [] }, schools: [] };
  assert.equal(check.fixBlock(F14_WAY_AFTER, 'sections.1.paragraphs.0', ctx), null);
  assert.notEqual(check.fixBlock('엘리베이터를 타고 4층에서 내리시면 오른쪽 세 번째 방입니다.', 'sections.1.paragraphs.0', ctx), null);
});

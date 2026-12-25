/**
 * 글 만들기 화면 [글로 옮기기] 그림을 그 자리에서 읽어 넣기(../text-pic-read.ts — 원장님 요구 2026-12-22 "문장 중심 사진이면 문장으로") 시험.
 * 실행: node --test src/lib/admin/__tests__/text-pic-read.test.ts. 시험 자료는 모두 [가짜].
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeText, readExtracted } from '../make-from-read.ts';
import { PASS_MEMO_MAX, PASS_REFERENCE_MAX } from '../make-from-pass.ts';
import { EMPTY_EVENT_FORM } from '../post-event-input.ts';
import { TEXT_PIC_DOC, TEXT_PIC_READ, TEXT_PIC_WHERE, textPicFill, textPicTarget } from '../text-pic-read.ts';
import { TEXT_PIC_TEXT } from '../editor/mask/record.ts';

const F = (value: string) => ({ value, quote: value, status: 'ok' });
const NONE = { value: '', quote: '', status: 'empty' };
const poster = readExtracted({
  title: '[가짜] 겨울 특강 안내',
  points: [{ text: '[가짜] 겨울 특강을 엽니다.', quotes: [] }, { text: '[가짜] 신청은 센터로 합니다.', quotes: [] }],
  sections: [],
  tables: [],
  facts: {
    classes: [{ name: F('[가짜] 중1 심화'), subject: F('수학'), grade: F('중1'), days: F('화,목'), start_time: F('17:00'), end_time: F('19:00'), start_date: F('2027-01-05') }],
    event: { date: F('2027-01-09'), end_date: NONE, start_time: F('14:00'), end_time: F('15:30'), place: F('[가짜] 3층 강의실'), target: F('중1'), capacity: F('20') },
    dates: [{ date: F('2027-01-05'), label: F('[가짜] 특강 시작') }],
  },
});
const empty = { title: '', summary: '', body: '', memo: '', event: null, classes: [] as unknown[] };

test('넣는 곳: 공지 · 틀 없음은 칸 · 본문, 수업 살펴보기 · 학습노트 · 이모저모는 [AI 에게 전할 말], 통합 입시정보는 [참고할 글], 소식지는 소식지 메모', () => {
  for (const t of ['general_notice', 'class_open', 'event_notice', 'admission_story', null]) assert.equal(textPicTarget(t), 'body', String(t));
  for (const t of ['class_look', 'study_note', 'center_misc']) assert.equal(textPicTarget(t), 'memo');
  assert.equal(textPicTarget('admission_info'), 'reference');
  assert.equal(textPicTarget('newsletter'), 'nl');
  assert.match(TEXT_PIC_READ.help(TEXT_PIC_WHERE.body), /이 화면에서 그림의 글자를 읽어 비어 있는 칸과 본문 끝에 넣습니다\. 보내기 전에 그림을 보여 드리고, 넣기로 고른 그림만 보냅니다/);
  // 관리 화면 말투(합쇼체) — 해요체 끝맺음 없음
  for (const s of [TEXT_PIC_READ.help('x'), TEXT_PIC_READ.done(2, 'x'), TEXT_PIC_READ.none, TEXT_PIC_READ.empty, TEXT_PIC_READ.left(1), TEXT_PIC_READ.oneOnly(1), TEXT_PIC_READ.undoAsk, TEXT_PIC_READ.undone, TEXT_PIC_READ.partial, TEXT_PIC_READ.cut(1000)])
    assert.doesNotMatch(s, /(해요|어요|아요|에요|예요|죠)[.?!]?$/, s);
  // 서버가 닫혔을 때 쓰는 지금 안내는 그대로
  assert.match(TEXT_PIC_TEXT.ai, /\[자료로 만들기\]에서 이 그림을 올리면/);
});

test('공지(칸 · 본문): 빈 제목 · 요약만 채우고, 본문은 끝에 덧붙인다(쓴 글을 덮지 않음)', () => {
  const t = composeText(poster, true, { dates: true });
  const a = textPicFill(poster, true, 'general_notice', empty);
  assert.equal(a.changed, true);
  assert.equal(a.title, '[가짜] 겨울 특강 안내');
  assert.equal(a.summary, '[가짜] 겨울 특강을 엽니다.');
  assert.equal(a.body, t.body.trim());
  assert.match(a.body, /신청은 센터로/);
  assert.equal(a.classes, null, '개강반이 아니면 반 칸을 건드리지 않는다');
  const b = textPicFill(poster, true, 'general_notice', { ...empty, title: '[가짜] 내가 쓴 제목', summary: '[가짜] 내 요약', body: '[가짜] 내가 쓴 본문\n' });
  assert.equal(b.title, '[가짜] 내가 쓴 제목');
  assert.equal(b.summary, '[가짜] 내 요약');
  assert.ok(b.body.startsWith('[가짜] 내가 쓴 본문\n\n'), b.body);
  assert.ok(b.body.endsWith(t.body.trim()));
});

test('검사에 걸린 응답(passed=false): 문장은 넣지 않고 표 · 날짜만', () => {
  const a = textPicFill(poster, false, 'general_notice', empty);
  assert.equal(a.title, '');
  assert.equal(a.summary, '');
  assert.doesNotMatch(a.body, /겨울 특강을 엽니다|신청은 센터로/);
  assert.match(a.body, /특강 시작/);
  // 넣을 글이 하나도 없으면 바뀐 것 없음
  const bare = readExtracted({ title: '[가짜] 제목', points: [{ text: '[가짜] 문장', quotes: [] }] });
  assert.equal(textPicFill(bare, false, 'general_notice', empty).changed, false);
});

test('설명회: 비어 있는 일정 칸만(적어 둔 일시 · 장소는 그대로, 일시를 읽어 넣을 때만 끝 시각도), 개강반: 반이 없을 때만 반 칸', () => {
  const ev = { ...EMPTY_EVENT_FORM, target_grades: [] };
  const a = textPicFill(poster, true, 'event_notice', { ...empty, event: ev });
  assert.equal(a.event?.at, '2027-01-09T14:00');
  assert.equal(a.event?.end, '15:30');
  assert.equal(a.event?.location, '[가짜] 3층 강의실');
  assert.equal(a.event?.capacity, '20');
  assert.equal(a.event?.enrolled_only, false);
  const mine = { ...ev, at: '2027-02-01T10:00', location: '[가짜] 내 장소' };
  const b = textPicFill(poster, true, 'event_notice', { ...empty, event: mine });
  assert.equal(b.event?.at, '2027-02-01T10:00');
  assert.equal(b.event?.end, '', '내가 적은 일시에 다른 날의 끝 시각을 붙이지 않는다');
  assert.equal(b.event?.location, '[가짜] 내 장소');
  assert.equal(b.event?.capacity, '20');
  const c = textPicFill(poster, true, 'class_open', empty);
  assert.equal(c.classes?.length, 1);
  assert.equal(c.classes?.[0].name, '[가짜] 중1 심화');
  assert.equal(textPicFill(poster, true, 'class_open', { ...empty, classes: [{ name: '[가짜] 있던 반' }] }).classes, null);
});

test('AI 틀(메모 · 참고할 글 · 소식지): 읽은 글을 메모 끝에 덧붙이고, 칸 상한을 넘으면 자르고 알린다. 제목 · 본문은 건드리지 않는다', () => {
  const a = textPicFill(poster, true, 'class_look', { ...empty, memo: '[가짜] 내 메모', body: '[가짜] 본문' });
  assert.ok(a.memo.startsWith('[가짜] 내 메모\n\n[가짜] 겨울 특강 안내'), a.memo);
  assert.equal(a.body, '[가짜] 본문');
  assert.equal(a.title, '');
  assert.equal(a.cutAt, null);
  const long = textPicFill(poster, true, 'center_misc', { ...empty, memo: '가'.repeat(PASS_MEMO_MAX - 5) });
  assert.equal([...long.memo].length, PASS_MEMO_MAX);
  assert.equal(long.cutAt, PASS_MEMO_MAX);
  const ref = textPicFill(poster, true, 'admission_info', { ...empty, memo: '가'.repeat(PASS_REFERENCE_MAX) });
  assert.equal(ref.cutAt, PASS_REFERENCE_MAX);
  assert.equal(textPicFill(poster, true, 'newsletter', empty).memo.includes('겨울 특강'), true);
});

test('[문서 올리기(PDF)] 그림 줄: 후보 상한을 채워 뒤쪽을 보지 않았으면 자료로 만들기처럼 "뒤 n쪽은 보지 않았습니다"(채점 #320 −2)', () => {
  assert.equal(TEXT_PIC_DOC.pics(2), 'PDF 속 그림 2장을 사진 칸의 사진 후보에 두었습니다(고른 장만 얼굴 가리기를 거쳐 올라갑니다).');
  assert.equal(TEXT_PIC_DOC.pics(12, 0), TEXT_PIC_DOC.pics(12));
  assert.match(TEXT_PIC_DOC.pics(12, 68), /\)\. 그림 12장을 채워 뒤 68쪽은 보지 않았습니다\.$/);
});

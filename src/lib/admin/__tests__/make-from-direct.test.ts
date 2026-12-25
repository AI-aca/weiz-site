/**
 * 자료로 만들기 → 직접 쓰기(AI 없이 — ../make-from-direct.ts) 단위 시험. 자료는 모두 지어낸 가짜.
 * 실행: node --test src/lib/admin/__tests__/make-from-direct.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { directPass, sourceBody } from '../make-from-direct.ts';
import { noAnswers } from '../ai-write.ts';

const ROSTER = '| 이름 | 학년 | 점수 | 연락처 |\n| --- | --- | --- | --- |\n| 이하은 | 중1 | 95 | 010-1234-5678 |\n| 정도윤 | 중2 | 90 | 010-1234-5679 |';

const pass = (kind: string, text: string, over: Partial<Parameters<typeof directPass>[0]> = {}) =>
  directPass({ kind, text, answers: noAnswers(), base: '2026-12-25', photos: 0, unread: [], ...over });

const TABLE = '| 반 이름 | 과목 | 학년 | 요일 | 시간 | 개강일 |\n| --- | --- | --- | --- | --- | --- |\n| 가온반 | 수학 | 중1 | 월, 수 | 17:00~19:00 | 2027-03-02 |\n| 나래반 | 과학 | 중2 | 화, 목 | 19:00~21:00 | 2027-03-03 |';

test('본문 글: 문서 나눔 줄은 빼고 맨 위 제목은 본문 소제목으로, 표는 그대로', () => {
  assert.equal(sourceBody(`== 문서 1 ==\n# 봄 학기 안내\n첫 줄입니다.\n\n\n\n== 메모 ==\n${TABLE}`), `## 봄 학기 안내\n첫 줄입니다.\n\n${TABLE}`);
});

test('개강반: 반 표는 개설 반 칸으로 가고 본문에는 남지 않는다', () => {
  const p = pass('class_open', `봄 학기 반을 엽니다.\n\n${TABLE}`);
  const { classes } = p.templateData as { classes: { name: string; days: string[]; start_time: string; start_date: string }[] };
  assert.deepEqual(classes.map((c) => [c.name, c.days.join(''), c.start_time, c.start_date]), [['가온반', '월수', '17:00', '2027-03-02'], ['나래반', '화목', '19:00', '2027-03-03']]);
  assert.equal(p.body, '봄 학기 반을 엽니다.');
  assert.match(p.note, /반 2개를 개설 반 칸에/);
});

test('개강반: 짐작한 값(연도 없는 날짜)은 넣지 않고 비웠다고 알린다', () => {
  const p = pass('class_open', TABLE.replaceAll('2027-', '').replace('03-02', '3/2').replace('03-03', '3/3'));
  const { classes } = p.templateData as { classes: { name: string; start_date: string }[] };
  assert.deepEqual(classes.map((c) => c.start_date), ['', '']);
  assert.match(p.note, /비워 두었습니다/);
});

test('종류마다 글자가 가는 칸: 소식지는 일정 메모만, 나머지는 본문', () => {
  const text = '3/5 개학식\n3/20 학부모 간담회 오후 2시 송도센터 3층';
  const nl = pass('newsletter', text);
  assert.equal(nl.body, '');
  assert.equal(nl.fillMemo, text);
  for (const kind of ['', 'general_notice', 'event_notice', 'class_look', 'study_note', 'center_misc', 'admission_info']) assert.equal(pass(kind, text).body, text, kind);
  assert.equal(pass('event_notice', '학부모 간담회를 엽니다.').eventKind, 'meeting');
  assert.equal(pass('admission_info', '과학고 원서 접수 안내').category, '과학고');
  assert.equal(pass('', text).template, null);
});

test('전화 · 이메일은 가린 채로만 넘어가고, 읽지 못한 파일은 이름과 할 일을 적는다', () => {
  const p = pass('general_notice', '문의 010-1234-5678 fake@example.test', { photos: 2, unread: ['가짜 안내.pdf', '가짜 사진.jpg'] });
  assert.doesNotMatch(p.body + p.fillMemo, /010-1234-5678|fake@example/);
  assert.match(p.note, /사진 2장은 .*얼굴 가리기/);
  assert.match(p.note, /가져오지 못했습니다\(가짜 안내\.pdf, 가짜 사진\.jpg\)/);
  assert.match(p.note, /2곳은 .*가려 두었습니다/);
});

test('참가자 줄 · 이름 열 표: 묻지 않고 와도 이름은 가린 꼴(김O현)로, 연락처 열은 넣지 않는다(PR 380 채점)', () => {
  for (const kind of ['', 'general_notice', 'event_notice', 'class_look', 'study_note', 'center_misc', 'admission_info', 'newsletter', 'class_open']) {
    const p = pass(kind, `[가짜] 겨울 대회\n참가자: 이하은, 정도윤, 김서준\n\n${ROSTER}\n\n박지우 어머니께 알렸습니다.`);
    const all = p.body + p.fillMemo + JSON.stringify(p.templateData ?? '');
    assert.doesNotMatch(all, /이하은|정도윤|김서준|박지우|010-1234|연락처/, `${kind}: ${all}`);
    assert.match(all, /참가자: 이O은, 정O윤, 김O준/, kind);
    assert.match(p.note, /가려 두었습니다.*연락처 열은 넣지 않았습니다/, kind);
  }
});

test('"이름이 아닙니다"로 답한 낱말만 그대로 둔다', () => {
  const p = pass('general_notice', '참가자: 이하은, 정도윤', { answers: { names: [], notNames: ['정도윤'] } });
  assert.equal(p.body, '참가자: 이O은, 정도윤');
});

test('문서 표에서 뺀 열의 이름이 표 밖에 또 있으면 가린다', () => {
  assert.equal(pass('general_notice', '이번 달에는 이하은이 발표합니다.', { dropped: ['이하은'] }).body, '이번 달에는 이O은이 발표합니다.');
});

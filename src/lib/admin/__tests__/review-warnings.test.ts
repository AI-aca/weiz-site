/**
 * 확인 화면 참고 경고(../review-warnings.ts) · 요청한 사람 표기(../requester.ts) 시험.
 * 따로: node --test src/lib/admin/__tests__/review-warnings.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WARN_TEXT, nameLine, reviewWarnings, sentenceAt, toneLine, visibleBody, warnCount, warnTexts } from '../review-warnings.ts';
import { WHUB_CATEGORIES, headRequest, requestText, requesterOf } from '../requester.ts';
import { loadQueue } from '../review-queue.ts';
import { personNameSuspects } from '../../ai-guard.ts';
import { toneCheck } from '../../tone.ts';

const BODY = [
  '## 시험 개요',
  '가짜 시험 개요입니다.',
  '',
  '- 총 문항 수: 5문항',
  '',
  '| 단원 | 비중 |',
  '| --- | --- |',
  '| 가짜 단원 | 20% |',
  '',
  '[이미지 1]',
  '![사진](https://example.com/a.png)',
  '**굵게** 와 [링크](https://example.com) 입니다.',
].join('\n');

test('본문 보이는 글자: 표 나눔 줄 · 칸 기호 · 소제목 · 목록 기호 · 이미지 줄을 빼고 줄은 남긴다', () => {
  assert.equal(visibleBody(BODY), ['시험 개요', '가짜 시험 개요입니다.', '', '총 문항 수: 5문항', '', '단원 비중', '가짜 단원 20%', '', '굵게 와 링크 입니다.'].join('\n'));
  // 표가 아닌 | 줄(나눔 줄 없음)은 글자 그대로
  assert.equal(visibleBody('| 그냥 | 글자'), '| 그냥 | 글자');
  assert.equal(visibleBody('a\r\nb'), 'a\nb');
});

test('잰 값은 공용 모듈(personNameSuspects · toneCheck human 경고)과 같다 — 칸마다', () => {
  const p = { title: '가짜 시험 '.repeat(8).trim(), summary: '김OO 선생님이 정리했습니다.', body: BODY };
  const t = warnTexts(p);
  const w = reviewWarnings(p, ['송도센터']);
  const expectNames = (['title', 'summary', 'body'] as const).reduce((n, f) => n + personNameSuspects(t[f]).length, 0);
  assert.equal(w.names.length, expectNames);
  const expectTone = toneCheck(t, { source: 'human', centerNames: ['송도센터'] }).hits.filter((x) => x.level === 'warn');
  assert.deepEqual(w.tone.map((x) => `${x.field}:${x.rule}`), expectTone.map((x) => `${x.field}:${x.rule}`));
  assert.ok(w.tone.some((x) => x.field === 'title' && x.rule === 'title_long'), '긴 제목 경고가 없습니다');
  assert.equal(warnCount(w), w.names.length + w.tone.length);
  // 한 줄: 칸 이름 · 규칙 이름 · 문장 · 이유
  const line = toneLine(w.tone.find((x) => x.rule === 'title_long')!);
  assert.match(line, /^제목 · 긴 제목: ".+" — 제목은 \d+자 안을 권합니다/);
});

test('이름 의심 한 줄: 칸 · 낱말 · 문장 · 이유', () => {
  const w = reviewWarnings({ title: '', summary: '', body: '첫 문장입니다.\n담당 강사 김지 반입니다.' });
  assert.ok(w.names.some((x) => x.word === '김지'), JSON.stringify(w.names));
  for (const x of w.names) {
    assert.equal(x.field, 'body');
    assert.ok(x.sentence.includes(x.word), `${x.word} 가 문장에 없습니다: ${x.sentence}`);
    assert.match(nameLine(x), /^본문: ".+" — 문장 ".+" · .+/);
  }
});

test('빈 글 · 이상한 값은 경고 없이 지나간다', () => {
  const w = reviewWarnings({ title: null, summary: undefined, body: 3 });
  assert.deepEqual(w, { sure: [], names: [], tone: [] });
  assert.equal(WARN_TEXT.card(w), '');
  assert.equal(WARN_TEXT.card({ sure: [], names: [{ field: 'body', word: 'x', sentence: 'x', why: '' }], tone: [] }), '이름 의심 1건');
  const one = { field: 'body' as const, word: 'x', sentence: 'x', why: '' };
  assert.equal(WARN_TEXT.card({ sure: [one, one], names: [one], tone: [{ field: 'title', rule: 'title_long', sentence: 'x', why: '' }] }), '이름 2건 · 이름 의심 1건 · 말투 경고 1건');
  assert.equal(WARN_TEXT.card({ sure: [one], names: [], tone: [] }), '이름 1건');
});

test('요청한 사람: 요청 계정이 있으면 운영실, 둘 다 빈 W-HUB 분류 센터 이야기는 W-HUB, 그 밖에 빈 값은 적지 않음', () => {
  assert.equal(requesterOf({ requested_by: 'u1', author_id: null, type: 'story', category: '내신분석' }), 'staff');
  for (const c of WHUB_CATEGORIES) assert.equal(requesterOf({ requested_by: null, author_id: null, type: 'story', category: c }), 'whub');
  assert.equal(requesterOf({ requested_by: null, author_id: 'u2', type: 'story', category: '내신분석' }), 'none', '작성자가 있으면 W-HUB 가 아니다');
  assert.equal(requesterOf({ requested_by: null, author_id: null, type: 'story', category: '수업 살펴보기' }), 'none');
  assert.equal(requesterOf({ requested_by: null, author_id: null, type: 'notice', category: '내신분석' }), 'none');
  assert.equal(requesterOf({}), 'none');
  assert.equal(requestText('staff', '2026. 12. 14. 02:36'), '2026. 12. 14. 02:36 요청 · 운영실');
  assert.equal(requestText('whub', '2026. 12. 14. 02:36'), 'W-HUB 에서 받음 · 2026. 12. 14. 02:36');
  assert.equal(requestText('none', '2026. 12. 14. 02:36'), '2026. 12. 14. 02:36 요청');
  assert.equal(requestText('none', ''), '');
  assert.equal(headRequest('staff', 'T'), '운영실 · T 요청');
  assert.equal(headRequest('whub', 'T'), 'W-HUB 에서 받음 · T');
  assert.equal(headRequest('none', 'T'), 'T 요청');
});

/** 가짜 Supabase: from(표).select(칸).eq().order() → { data, error }. 읽은 칸을 적어 둔다 */
function fakeClient(tables: Record<string, Record<string, unknown>[]>) {
  const selects: Record<string, string> = {};
  const client = {
    from(table: string) {
      const q = {
        select(cols: string) {
          selects[table] = cols;
          return q;
        },
        eq: () => q,
        order: () => q,
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(ok),
      };
      return q;
    },
  };
  return { client: client as unknown as Parameters<typeof loadQueue>[0], selects };
}

test('확인 대기 읽기: 요청한 사람 칸을 읽어 W-HUB · 운영실 · 빈 요청을 가르고, withText 일 때만 요약 · 본문을 같은 조회로 읽는다', async () => {
  const tables = {
    posts: [
      { id: 9, type: 'story', center_id: 'songdo', category: '내신분석', title: '가짜 W-HUB 글', requested_at: '2026-12-14T02:36:00Z', requested_by: null, author_id: null, template: null, event_id: null, summary: '가짜 요약', body: '가짜 본문' },
      { id: 10, type: 'notice', center_id: 'songdo', category: null, title: '가짜 운영실 글', requested_at: '2026-12-14T03:00:00Z', requested_by: 'u1', author_id: 'u1', template: null, event_id: null, summary: null, body: '본문' },
      { id: 11, type: 'story', center_id: 'songdo', category: '수업 살펴보기', title: '가짜 빈 요청 글', requested_at: '2026-12-14T04:00:00Z', requested_by: null, author_id: null, template: null, event_id: null, summary: '', body: '' },
    ],
    events: [{ id: 'ev', center_id: 'songdo', title: '가짜 일정', event_at: null, requested_at: '2026-12-14T05:00:00Z', requested_by: 'u1' }],
  };
  const withText = fakeClient(tables);
  const r = await loadQueue(withText.client, { withText: true });
  assert.equal(r.error, null);
  assert.match(withText.selects.posts, /(^|,)requested_by(,|$)/);
  assert.match(withText.selects.posts, /(^|,)author_id(,|$)/);
  assert.match(withText.selects.posts, /,summary,body$/);
  assert.match(withText.selects.events, /(^|,)requested_by(,|$)/);
  assert.deepEqual(r.items.map((x) => `${x.kind}-${x.id}:${x.from}`), ['story-9:whub', 'notice-10:staff', 'story-11:none', 'event-ev:staff']);
  assert.deepEqual(r.items[0].text, { title: '가짜 W-HUB 글', summary: '가짜 요약', body: '가짜 본문' });

  const plain = fakeClient(tables);
  const d = await loadQueue(plain.client);
  assert.doesNotMatch(plain.selects.posts, /summary|body/, '대시보드(withText 없음)가 요약 · 본문을 읽습니다');
  assert.equal(d.items[0].text, undefined);
  assert.equal(d.items[0].from, 'whub');
});

test('확실한 이름(이름 + 호칭) 세 꼴: 사람 이름으로 잡고, 같은 자리는 의심에 다시 적지 않는다', () => {
  const cases: [string, string][] = [
    ['김민준 학생이 발표했습니다.', '김민준 학생'],
    ['박서연 학생도 질문했습니다.', '박서연 학생'],
    ['이지은 선생님이 지도했습니다.', '이지은 선생님'],
  ];
  for (const [body, word] of cases) {
    const w = reviewWarnings({ title: '', summary: '', body });
    assert.deepEqual(w.sure.map((x) => `${x.field}:${x.word}:${x.sentence}`), [`body:${word}:${body}`], body);
    assert.equal(w.names.length, 0, `${body}: 확실한 자리가 의심에도 적혔습니다`);
    assert.equal(warnCount(w), 1);
    assert.match(nameLine(w.sure[0]), new RegExp(`^본문: "${word}" — 문장 "`));
  }
  // 세 문장을 한 글에: 3건, 제목 · 요약 칸도 본다
  const all = reviewWarnings({ title: '김민준 학생이 발표했습니다.', summary: '박서연 학생도 질문했습니다.', body: '가짜 시험 첫 문장입니다.\n이지은 선생님이 지도했습니다.' });
  assert.deepEqual(all.sure.map((x) => x.field), ['title', 'summary', 'body']);
  assert.equal(WARN_TEXT.card(all), '이름 3건');
});

test('말투: 같은 칸 · 규칙 · 문장은 한 줄로(한 문장에 느낌표 둘)', () => {
  const w = reviewWarnings({ title: '', summary: '', body: '가짜 시험 문장입니다!! 다른 문장입니다.' });
  const ex = w.tone.filter((x) => x.rule === 'exclamation');
  assert.equal(ex.length, 1, JSON.stringify(w.tone));
  const raw = toneCheck(warnTexts({ body: '가짜 시험 문장입니다!! 다른 문장입니다.' }), { source: 'human' }).hits.filter((x) => x.rule === 'exclamation');
  assert.ok(raw.length >= 2, '공용 모듈이 느낌표를 두 번 세지 않으면 이 시험이 겹침 줄이기를 보지 못합니다');
});

test('표 칸 안 굵게 · 링크 기호를 지워 이름 검사가 본다', () => {
  const body = '| 반 | 메모 |\n| --- | --- |\n| 담당 강사 **김지가** 반 | [가짜 시험](https://example.com) 메모 |';
  assert.equal(visibleBody(body), '반 메모\n담당 강사 김지가 반 가짜 시험 메모');
  // 기호가 남으면(**김지가**) 이름 검사가 못 본다 — 지운 뒤에는 잡힌다
  assert.equal(personNameSuspects('담당 강사 **김지가** 반').length, 0);
  assert.deepEqual(reviewWarnings({ body }).names.map((x) => x.word), ['김지']);
});

test('인용 문장: 같은 말이 여러 문장에 있으면 걸린 자리의 문장', () => {
  const w = reviewWarnings({ body: '첫 문장 김지 입니다. 담당 강사 김지 반입니다.' });
  assert.deepEqual(w.names.map((x) => x.sentence), ['담당 강사 김지 반입니다.']);
  const text = '가. 나는 다! 라\n마 바';
  assert.equal(sentenceAt(text, 0), '가.');
  assert.equal(sentenceAt(text, 3), '나는 다!');
  assert.equal(sentenceAt(text, 9), '라');
  assert.equal(sentenceAt(text, 11), '마 바');
});

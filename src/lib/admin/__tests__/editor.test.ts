/**
 * 글쓰기 도구의 순수 함수 시험(서식 버튼 · 사진 번호 맞추기 · 기기 임시 보관 판단 · 확인 흐름 버튼과 보내는 값).
 * 실행: node --test src/lib/admin/__tests__/editor.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
// AI 문장 만들기 호출부 시험도 이 단위 시험에서 함께 돈다(CI 단위 시험 목록에 이 파일이 있다)
import './ai-write.test.ts';
// 요점 상자 틀 입력 조각(글 자동화 8단계 W2)도 같은 까닭으로 여기서 함께 돈다
import './story-fields.test.ts';
// 메모 규칙 읽기 시험도 함께 돈다(입력 쉽게 W-A)
import './memo-parse.test.ts';
// 학년 · 시간 단추 · 반 복사 시험도 함께 돈다(입력 쉽게 W-B)
import './grade-time-pick.test.ts';
import './memo-fill.test.ts';
// 자료로 만들기 W-H(응답 읽기 · 글 조립 · 원문 자리 찾기 · 서버 함수 가짜 응답 맞대기)
import './make-from.test.ts';
// 입력 쉽게 W-D 소식지 지난달 가져오기 · 일정 메모(editor/newsletter.ts)
import './newsletter-fill.test.ts';
// 브라우저 .docx 구조 뽑기 시험도 함께 돈다(입력 쉽게 W-G)
import './doc-extract.test.ts';
import { insertLine, insertLink, normalizeUrl, placedRefs, remapImageRefs, toggleBold, toggleLines } from '../editor/format.ts';
import { draftKey, resumeKindNote, shouldOffer, stableJson, type Draft } from '../editor/draft.ts';
import { classData, classesFrom, emptyClass, moveClass } from '../editor/classes.ts';
import { TABLE_LIMITS, emptyHeadAt, emptyTable, filledCount, insertBlock, lostCells, removeCol, removeRow, resizeTable, shrinkConfirmText } from '../editor/table.ts';
import { parseBody } from '../../post-body.ts';
import { EVENT_TEXT, RULE_TEXT, postPlan, resultPlan, returnReason, sendsContent, statusPayload } from '../review.ts';

test('굵게: 선택 감싸기 · 선택 없으면 자리 글자 선택 · 다시 누르면 풀기', () => {
  assert.deepEqual(toggleBold('가 나 다', 2, 3), { value: '가 **나** 다', start: 2, end: 7 });
  const empty = toggleBold('가 ', 2, 2, '굵게');
  assert.equal(empty.value, '가 **굵게**');
  assert.equal(empty.value.slice(empty.start, empty.end), '굵게');
  assert.deepEqual(toggleBold('가 **나** 다', 2, 7), { value: '가 나 다', start: 2, end: 3 });
  assert.equal(toggleBold('가 **나** 다', 4, 5).value, '가 나 다');
});

test('소제목: 커서 줄을 ## 로, 앞뒤 빈 줄, 다시 누르면 풀기', () => {
  const r = toggleLines('첫 문단\n소제목 글\n다음', 6, 6, 'heading');
  assert.equal(r.value, '첫 문단\n\n## 소제목 글\n\n다음');
  const blocks = parseBody(r.value).blocks;
  assert.deepEqual(
    blocks.map((b) => b.t),
    ['p', 'h', 'p'],
  );
  assert.equal(toggleLines('## 제목', 3, 3, 'heading').value, '제목');
  const blank = toggleLines('', 0, 0, 'heading', '소제목');
  assert.equal(blank.value, '## 소제목');
  assert.equal(blank.value.slice(blank.start, blank.end), '소제목');
});

test('목록: 여러 줄 선택을 - / 1. 2. 로, 다른 기호는 바꿔 끼움', () => {
  const v = '사과\n배\n감';
  assert.equal(toggleLines(v, 0, v.length, 'bullet').value, '- 사과\n- 배\n- 감');
  assert.equal(toggleLines(v, 0, v.length, 'ordered').value, '1. 사과\n2. 배\n3. 감');
  assert.equal(toggleLines('- 사과\n- 배', 0, 8, 'ordered').value, '1. 사과\n2. 배');
  assert.equal(toggleLines('- 사과\n- 배', 0, 8, 'bullet').value, '사과\n배');
  const list = parseBody(toggleLines(v, 0, v.length, 'ordered').value).blocks[0];
  assert.equal(list.t, 'list');
});

test('링크: 주소 정리(https 붙이기, javascript 등 거절) · [글자](주소)', () => {
  assert.equal(normalizeUrl('naver.com/abc'), 'https://naver.com/abc');
  assert.equal(normalizeUrl('http://a.kr'), 'http://a.kr/');
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
  assert.equal(normalizeUrl('data:text/html,x'), null);
  assert.equal(normalizeUrl('그냥 글'), null);
  assert.equal(normalizeUrl('localhost'), null);
  const r = insertLink('여기 보기', 3, 5, '보기', 'https://a.kr/');
  assert.equal(r.value, '여기 [보기](https://a.kr/)');
  const parsed = parseBody(r.value).blocks[0];
  assert.ok(parsed.t === 'p' && parsed.c.some((n) => n.t === 'link' && n.href === 'https://a.kr/'));
  assert.equal(insertLink('', 0, 0, '[x]', 'https://a.kr/').value, '[ x ](https://a.kr/)');
});

test('사진 줄 넣기: 줄 가운데면 그 줄 끝 다음 줄에', () => {
  assert.equal(insertLine('가나다\n라', 1, '[이미지 1]').value, '가나다\n[이미지 1]\n라');
  assert.equal(insertLine('', 0, '[이미지 1]').value, '[이미지 1]\n');
  const r = insertLine('가', 1, '[이미지 2]');
  assert.equal(r.value, '가\n[이미지 2]\n');
  assert.equal(r.start, r.value.length);
});

test('사진 순서 바꾸기·빼기 → 본문 [이미지 N] 번호를 따라 바꾸고, 빠진 사진 줄은 지운다', () => {
  const body = '앞\n[이미지 1]\n가운데\n[이미지 2]\n![x](https://s/c.webp)\n[이미지 3]';
  assert.equal(remapImageRefs(body, ['a', 'b', 'c'], ['b', 'a', 'c']), '앞\n[이미지 2]\n가운데\n[이미지 1]\n![x](https://s/c.webp)\n[이미지 3]');
  assert.equal(remapImageRefs(body, ['a', 'b', 'c'], ['a', 'c']), '앞\n[이미지 1]\n가운데\n![x](https://s/c.webp)\n[이미지 2]');
  assert.equal(remapImageRefs('![x](https://s/c.webp)\n끝', ['https://s/c.webp'], []), '끝');
  assert.equal(remapImageRefs(body, ['a'], ['a']), body);
  assert.deepEqual([...placedRefs(body)], [1, 2, 3]);
});

test('사진 묶음 줄 [이미지 a b c](수업 살펴보기 P5 — #159): 순서 바꾸기 · 빼기에 번호를 따라 바꾸고, 다 빠진 묶음 줄만 지운다', () => {
  const body = '도입\n\n[이미지 1 2 3]\n단계 하나\n\n[이미지 4 5]\n단계 둘\n\n[이미지 6]';
  const six = ['a', 'b', 'c', 'd', 'e', 'f'];
  // 차례 바꿈: 1번 사진을 맨 뒤로
  assert.equal(remapImageRefs(body, six, ['b', 'c', 'd', 'e', 'f', 'a']), '도입\n\n[이미지 6 1 2]\n단계 하나\n\n[이미지 3 4]\n단계 둘\n\n[이미지 5]');
  // 빼기: 2번을 빼면 묶음에서 빠지고 뒤 번호가 당겨진다, 4 · 5 를 모두 빼면 그 묶음 줄이 지워진다(설명 문단은 남는다)
  assert.equal(remapImageRefs(body, six, ['a', 'c', 'd', 'e', 'f']), '도입\n\n[이미지 1 2]\n단계 하나\n\n[이미지 3 4]\n단계 둘\n\n[이미지 5]');
  assert.equal(remapImageRefs(body, six, ['a', 'b', 'c', 'f']), '도입\n\n[이미지 1 2 3]\n단계 하나\n\n단계 둘\n\n[이미지 4]');
  // 하나만 남은 묶음은 한 장 꼴, 쉼표 꼴도 읽는다, 목록 밖 번호는 그대로
  assert.equal(remapImageRefs('[이미지 1, 2]', ['a', 'b'], ['b']), '[이미지 1]');
  assert.equal(remapImageRefs('[이미지 2 9]', ['a', 'b'], ['b', 'a']), '[이미지 1 9]');
  assert.equal(remapImageRefs(body, six, six), body, '바뀐 것이 없으면 그대로');
  assert.deepEqual([...placedRefs(body)].sort((x, y) => x - y), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...placedRefs('[이미지 2, 3]\n[이미지 7]')].sort((x, y) => x - y), [2, 3, 7]);
});

test('기기 임시 보관: 관리자·종류·글마다 다른 열쇠, 서버 글과 같으면 묻지 않음', () => {
  assert.equal(draftKey('u1', 'story', null), 'weiz.admin.draft:u1:story:new');
  assert.equal(draftKey('u1', 'notice', 12), 'weiz.admin.draft:u1:notice:12');
  const base: Draft = {
    v: 1,
    savedAt: 1000,
    baseUpdatedAt: '2026-11-30T00:00:00Z',
    fields: { center_id: 'songdo', title: '제목', category: '행사', summary: '', body: '본문', pinned: false, consent: false },
    cover: null,
    images: [],
    files: [],
    fresh: [],
  };
  assert.equal(shouldOffer(base, null), true);
  assert.equal(shouldOffer({ ...base, fields: { ...base.fields, title: '', body: '' } }, null), false, '빈 새 글은 묻지 않음');
  const same = { id: 1, center_id: 'songdo', title: '제목', category: '행사', summary: null, body: '본문', pinned: false, consent_confirmed: false, cover_url: null, images: [], attachments: [] };
  assert.equal(shouldOffer(base, same), false, '서버 글과 같음');
  assert.equal(shouldOffer({ ...base, fields: { ...base.fields, body: '고친 본문' } }, same), true);
});

// ── 확인 흐름(supabase/review-flow.sql 전이표) ───────────────────────────────

test('확인 흐름: 역할 × 상태별 버튼과 잠김', () => {
  const row = (status: string, extra: Record<string, unknown> = {}) => ({ status, published_at: null, return_reason: null, ...extra });
  const m = (r: Record<string, unknown> | null) => postPlan('manager', r);
  const o = (r: Record<string, unknown> | null) => postPlan('owner', r);
  // 운영실
  assert.deepEqual(m(null).actions, ['draft', 'request']);
  assert.equal(m(null).canDelete, false, '새 글은 지울 것이 없음');
  assert.deepEqual(m(row('draft')).actions, ['draft', 'request']);
  assert.equal(m(row('draft')).canDelete, true, '공개된 적 없는 임시저장 글은 지움');
  assert.equal(m(row('draft', { published_at: '2026-12-01T00:00:00Z' })).canDelete, false, '내린 글은 못 지움');
  assert.equal(m(row('draft', { published_at: '2026-12-01T00:00:00Z' })).deleteNote, RULE_TEXT.deleteLocked);
  assert.deepEqual(m(row('pending')).actions, ['cancel']);
  assert.equal(m(row('pending')).locked, true);
  assert.equal(m(row('pending')).lockNote, RULE_TEXT.pendingLocked);
  assert.deepEqual(m(row('published')).actions, ['unpublish']);
  assert.equal(m(row('published')).lockNote, RULE_TEXT.publishedLocked);
  assert.equal(m(row('published')).canDelete, false);
  for (const s of ['draft', 'pending', 'published']) {
    assert.ok(!m(row(s)).actions.some((a) => a === 'publish' || a === 'fix-publish' || a === 'return'), `운영실 ${s}: 공개·돌려보내기 없음`);
  }
  // 원장님
  assert.deepEqual(o(null).actions, ['draft', 'publish']);
  assert.deepEqual(o(row('draft')).actions, ['draft', 'publish']);
  assert.deepEqual(o(row('pending')).actions, ['return', 'fix-publish', 'publish']);
  assert.deepEqual(o(row('published')).actions, ['unpublish', 'fix-publish']);
  for (const s of ['draft', 'pending', 'published']) {
    assert.equal(o(row(s)).locked, false);
    assert.equal(o(row(s)).canDelete, true);
  }
  // 설명회는 같은 전이표, 문구만 "일정"
  assert.equal(postPlan('manager', row('pending'), EVENT_TEXT).lockNote, RULE_TEXT.eventPendingLocked);
});

test('확인 흐름: 상태만 바꾸는 동작은 status(+사유)만 보낸다', () => {
  assert.equal(sendsContent('draft', 'draft'), true);
  assert.equal(sendsContent('request', 'draft'), true);
  assert.equal(sendsContent('fix-publish', 'pending'), true);
  assert.equal(sendsContent('publish', 'draft'), true, '원장님 새 글·임시저장 글 공개는 내용과 함께');
  assert.equal(sendsContent('publish', 'pending'), false, '확인 대기 글 공개는 상태만');
  assert.equal(sendsContent('cancel', 'pending'), false);
  assert.equal(sendsContent('unpublish', 'published'), false);
  assert.equal(sendsContent('return', 'pending'), false);
  assert.deepEqual(statusPayload('cancel'), { status: 'draft' });
  assert.deepEqual(statusPayload('unpublish'), { status: 'draft' });
  assert.deepEqual(statusPayload('publish'), { status: 'published' });
  assert.deepEqual(statusPayload('return', '  날짜 확인  '), { status: 'draft', return_reason: '날짜 확인' });
});

test('확인 흐름: 돌려보낸 사유는 임시저장 글에만 · 실적은 공개를 원장님만', () => {
  assert.equal(returnReason({ status: 'draft', return_reason: ' 사유 ' }), '사유');
  assert.equal(returnReason({ status: 'pending', return_reason: '사유' }), null);
  assert.equal(returnReason({ status: 'draft', return_reason: '' }), null);
  assert.deepEqual(resultPlan('manager', { is_visible: false }), { label: '숨김', toggle: null, locked: false, note: RULE_TEXT.resultOwnerPublish, canDelete: true, deleteNote: null });
  assert.deepEqual(resultPlan('manager', { is_visible: true }), {
    label: '공개', toggle: 'unpublish', locked: true, note: RULE_TEXT.resultPublishedLocked, canDelete: false, deleteNote: RULE_TEXT.resultDeleteLocked,
  });
  assert.equal(resultPlan('owner', { is_visible: false }).toggle, 'publish');
  assert.equal(resultPlan('owner', { is_visible: true }).toggle, 'unpublish');
  assert.equal(resultPlan('owner', null).toggle, null);
});

test('표 넣기: 칸 수 · 줄 수 바꾸기(끝에서 더하고 빼기, 한도 2~6칸 · 1~30줄) · 줄 · 칸 빼기 · 머리 줄 빈 칸', () => {
  const t = emptyTable();
  assert.deepEqual([t.head.length, t.rows.length], [3, 2]);
  const filled = { head: ['가', '나', '다'], rows: [['1', '2', '3'], ['4', '5', '6']] };
  assert.deepEqual(resizeTable(filled, 4, 3), { head: ['가', '나', '다', ''], rows: [['1', '2', '3', ''], ['4', '5', '6', ''], ['', '', '', '']] });
  assert.deepEqual(resizeTable(filled, 2, 1), { head: ['가', '나'], rows: [['1', '2']] });
  const big = resizeTable(filled, 99, 99);
  assert.deepEqual([big.head.length, big.rows.length], [TABLE_LIMITS.maxCols, TABLE_LIMITS.maxRows]);
  const small = resizeTable(filled, 0, 0);
  assert.deepEqual([small.head.length, small.rows.length], [TABLE_LIMITS.minCols, TABLE_LIMITS.minRows]);
  // 읽어 온 표가 한도보다 크면 그 크기는 둔다(글자를 잃지 않게)
  const wide = { head: Array.from({ length: 8 }, (_, i) => String(i)), rows: [Array.from({ length: 8 }, () => 'x')] };
  assert.equal(resizeTable(wide, 8, 1).head.length, 8);
  assert.deepEqual(removeRow(filled, 0).rows, [['4', '5', '6']]);
  assert.deepEqual(removeRow({ head: ['a', 'b'], rows: [['1', '2']] }, 0).rows, [['1', '2']], '마지막 줄은 빼지 않음');
  assert.deepEqual(removeCol(filled, 1), { head: ['가', '다'], rows: [['1', '3'], ['4', '6']] });
  assert.deepEqual(removeCol({ head: ['a', 'b'], rows: [['1', '2']] }, 0).head, ['a', 'b'], '두 칸보다 적게는 빼지 않음');
  assert.equal(emptyHeadAt(filled), -1);
  assert.equal(emptyHeadAt({ head: ['가', ' '], rows: [] }), 1);
});

test('표 줄이기: 지워지는 칸 가운데 글자가 든 칸 수(채점 R2 — 0 이면 묻지 않고, 1 이상이면 한 번 묻는다)', () => {
  const t = { head: ['가', '나', '다'], rows: [['1', '', '3'], ['', ' ', '']] };
  assert.equal(lostCells(t, 3, 2), 0, '그대로');
  assert.equal(lostCells(t, 5, 9), 0, '늘리기');
  assert.equal(lostCells(t, 3, 1), 0, '빈 줄만 빠짐(공백뿐인 칸은 빈 칸)');
  assert.equal(lostCells(t, 2, 2), 2, '머리 다 · 줄 1 의 3');
  assert.equal(lostCells(t, 2, 0), 3, '줄이 모두 빠지면 그 줄의 글자도 센다');
  assert.equal(lostCells({ head: ['a', ''], rows: [['1', '']] }, 1, 1), 0, '빈 칸만 빠짐');
  assert.equal(filledCount(['', ' ', undefined, 'x']), 1);
  assert.match(shrinkConfirmText(2), /2개/);
});

test('표 넣기: 커서 자리에 앞뒤 빈 줄을 두고 넣는다(줄 가운데면 그 줄 끝 뒤로) · 넣은 표는 본문 해석에서 표', () => {
  const md = '| a | b |\n| --- | --- |\n| 1 | 2 |';
  assert.deepEqual(insertBlock('', 0, md), { value: `${md}\n`, caret: md.length + 1 });
  assert.equal(insertBlock('첫 문단', 4, md).value, `첫 문단\n\n${md}\n`);
  assert.equal(insertBlock('첫 문단\n둘째', 2, md).value, `첫 문단\n\n${md}\n\n둘째`, '줄 가운데 → 줄 끝 뒤');
  assert.equal(insertBlock('첫\n\n\n둘째', 2, md).value, `첫\n\n${md}\n\n둘째`, '빈 줄이 겹치지 않음');
  const done = insertBlock('앞 문단\n뒤 문단', 0, md);
  assert.equal(done.value, `${md}\n\n앞 문단\n뒤 문단`);
  assert.deepEqual(parseBody(insertBlock('앞 문단\n뒤 문단', 4, md).value).blocks.map((b) => b.t), ['p', 'table', 'p']);
});

// ── 학급개설안내 반 목록(editor/classes.ts) ───────────────────────────────

test('반 목록: 저장 값은 앞뒤 빈칸만 빼고 고쳐 쓰지 않음 · 요일은 월~일 순서 · 목록 밖 요일은 남김 · 순서 바꾸기', () => {
  const rows = [{ ...emptyClass(), name: ' [가짜] 반 ', grade: '5학년', start_time: '5시', days: ['수', '월요일', '월'] }];
  const d = classData(rows);
  assert.deepEqual(d.classes[0], { name: '[가짜] 반', subject: '', grade: '5학년', days: ['월', '수', '월요일'], start_time: '5시', end_time: '', start_date: '', desc: '' });
  // 글자가 아닌 요일 값은 버리지 않고 글자로 보여 목록에 없는 요일로 알린다(채점 R5)
  assert.deepEqual(classesFrom({ classes: [{ name: 1, days: ['토', 3, null] }] })[0], { ...emptyClass(), days: ['토', '3', 'null'] });
  assert.deepEqual(classesFrom(null), []);
  assert.deepEqual(moveClass(['a', 'b', 'c'], 0, 1), ['b', 'a', 'c']);
  assert.deepEqual(moveClass(['a', 'b', 'c'], 2, -1), ['a', 'c', 'b']);
  assert.deepEqual(moveClass(['a', 'b'], 0, -1), ['a', 'b'], '끝이면 그대로');
});

test('기기 임시 보관: 틀 자료는 칸 순서와 무관하게 비교(DB jsonb 가 칸 순서를 바꿈) · 틀만 고른 새 글도 묻는다', () => {
  const base: Draft = {
    v: 1, savedAt: 1, baseUpdatedAt: null,
    fields: { center_id: 'songdo', title: '제목', category: '', summary: '', body: '', pinned: false, consent: false },
    template: 'class_open', templateData: { classes: [{ name: '반', days: ['월'] }] },
    cover: null, images: [], files: [], fresh: [],
  };
  const row = { id: 1, center_id: 'songdo', title: '제목', category: null, summary: null, body: '', pinned: false, consent_confirmed: false, cover_url: null, images: [], attachments: [], template: 'class_open', template_data: { classes: [{ days: ['월'], name: '반' }] } };
  assert.equal(stableJson({ b: 1, a: [{ d: 2, c: 1 }] }), stableJson({ a: [{ c: 1, d: 2 }], b: 1 }));
  assert.equal(shouldOffer(base, row), false, '칸 순서만 다르면 같은 글');
  assert.equal(shouldOffer({ ...base, templateData: { classes: [{ name: '반 B', days: ['월'] }] } }, row), true);
  assert.equal(shouldOffer({ ...base, fields: { ...base.fields, title: '' } }, null), true, '틀을 고른 새 글');
});

// ── 소식지 입력(editor/newsletter.ts) ─────────────────────────
import { dropOutside, emptyNl, eventOrder, fillHolidays, kstToday, monthOptions, nlData, nlFrom, outsideMonth, outsideText, rangeLabel } from '../editor/newsletter.ts';
import { validateNewsletter } from '../../post-newsletter.ts';
import { existingKind, existingText } from '../editor/newsletter.ts';

test('소식지 입력: 공휴일 자동 채우기(있는 달 · 없는 달 · 자료 없는 해) · 고른 정상수업/휴원은 같은 날이면 이어 씀', () => {
  const may = fillHolidays('2027-05');
  assert.equal(may.known, true);
  assert.deepEqual(may.list.map((x) => [x.date, x.open]), [['2027-05-01', null], ['2027-05-03', null], ['2027-05-05', null], ['2027-05-13', null]], '처음에는 고르지 않은 상태');
  const again = fillHolidays('2027-05', [{ date: '2027-05-05', name: '어린이날', open: false }]);
  assert.equal(again.list.find((x) => x.date === '2027-05-05')?.open, false);
  const april = fillHolidays('2027-04');
  assert.deepEqual([april.known, april.list.length], [true, 0], '공휴일 없는 달');
  const far = fillHolidays('2031-05');
  assert.deepEqual([far.known, far.list.length], [false, 0], '자료 없는 해는 지어내지 않음');
  assert.deepEqual(fillHolidays('2027-13'), { list: [], known: false });
});

test('소식지 입력: 저장 자료 ↔ 입력 값 · 납부 세 칸이 비면 null · 고르지 않은 공휴일은 검증이 알림', () => {
  const n = emptyNl('2027-05');
  n.holidays = fillHolidays('2027-05').list;
  n.events.push({ start: ' 2027-05-06 ', end: '', kind: 'exam', title: ' [가짜] 평가 ', target: '', note: '' });
  const d = nlData(n);
  assert.equal(d.pay, null);
  assert.deepEqual((d.events as { start: string; title: string }[])[0], { start: '2027-05-06', end: '', kind: 'exam', title: '[가짜] 평가', target: '', note: '' });
  const r = validateNewsletter(d, '2027-05-01');
  assert.equal(r.ok, false);
  assert.ok(r.problems.every((p) => p.item === '공휴일' && p.field === '수업'), JSON.stringify(r.problems));
  n.holidays.forEach((x) => (x.open = false));
  assert.equal(validateNewsletter(nlData(n), '2027-05-01').ok, true);
  n.pay.text = '[가짜] 납부';
  assert.deepEqual(nlData(n).pay, { start: '', end: '', text: '[가짜] 납부' }, '한 칸이라도 있으면 객체(검증이 빈 날짜를 알림)');
  const back = nlFrom(nlData(n));
  assert.deepEqual(back.events[0].title, '[가짜] 평가');
  assert.equal(nlFrom(null, '2027-06').month, '2027-06', '자료에 달이 없으면 글의 소식지 달');
  assert.deepEqual(nlFrom({ holidays: [{ date: '2027-05-05', name: 'x', open: 'yes' }] }).holidays[0].open, null);
});

test('소식지 입력: 달을 바꾸면 달 밖이 되는 주차 · 일정 · 납부를 세고, 뺄 때만 지운다', () => {
  const n = emptyNl('2027-05');
  n.weeks = [{ start: '2027-05-03', end: '2027-05-08' }, { start: '', end: '' }];
  n.events = [
    { start: '2027-05-06', end: '2027-05-08', kind: 'exam', title: 'a', target: '', note: '' },
    { start: '', end: '', kind: '', title: '날짜 없음', target: '', note: '' },
  ];
  n.pay = { start: '2027-05-24', end: '', text: 't' };
  assert.deepEqual(outsideMonth(n, '2027-05'), { weeks: [], events: [], pay: false, total: 0 });
  const out = outsideMonth(n, '2027-06');
  assert.deepEqual(out, { weeks: [0], events: [0], pay: true, total: 3 }, '빈 날짜는 달 밖이 아님');
  assert.equal(outsideText(out), '주차 1개 · 일정 1건 · 수강료 납부');
  const dropped = dropOutside(n, '2027-06');
  assert.deepEqual([dropped.weeks.length, dropped.events.map((e) => e.title), dropped.pay], [1, ['날짜 없음'], { start: '', end: '', text: 't' }]);
  assert.equal(n.events.length, 2, '원래 값은 그대로(뺄 때만 바뀜)');
});

test('소식지 입력: 일정은 날짜순으로 보임(같으면 넣은 순서, 날짜 없는 일정은 맨 뒤) · 날짜 글자 · 고를 수 있는 달', () => {
  const ev = (start: string, end = '') => ({ start, end, kind: 'event', title: start, target: '', note: '' });
  assert.deepEqual(eventOrder([ev('2027-05-20'), ev(''), ev('2027-05-03', '2027-05-09'), ev('2027-05-03')]), [3, 2, 0, 1]);
  assert.equal(rangeLabel('2027-05-06', '2027-05-08'), '5월 6일(목) – 8일(토)');
  assert.equal(rangeLabel('2027-05-06', ''), '5월 6일(목)');
  assert.equal(rangeLabel('', ''), '날짜 없음');
  const opts = monthOptions('2026-12-07');
  assert.equal(opts[0], '2026-11');
  assert.equal(opts.at(-1), '2027-12');
  assert.equal(opts.length, 14);
  assert.ok(monthOptions('2026-12-07', '2025-03').includes('2025-03'), '저장된 달은 범위 밖이어도 보임');
  assert.equal(kstToday(new Date('2026-12-31T15:30:00Z')), '2027-01-01', '한국 날짜');
});

test('같은 센터 · 같은 달 소식지가 이미 있을 때: 다섯 상태 구분과 안내(지금 규칙 그대로)', () => {
  assert.equal(existingKind({ status: 'draft', published_at: null, return_reason: null }), 'draft');
  assert.equal(existingKind({ status: 'draft', published_at: null, return_reason: '[가짜] 사유' }), 'returned');
  assert.equal(existingKind({ status: 'draft', published_at: '2026-12-01T00:00:00Z', return_reason: null }), 'unpublished');
  assert.equal(existingKind({ status: 'pending' }), 'pending');
  assert.equal(existingKind({ status: 'published' }), 'published');
  assert.match(existingText('pending', false), new RegExp(RULE_TEXT.pendingLocked));
  assert.match(existingText('published', false), new RegExp(RULE_TEXT.publishedLocked));
  assert.match(existingText('returned', false), /다시 확인 요청/);
  // 4단계-다 채점 R3: 저절로 열지 않는다 — [그 소식지 열기]로 연다. 원장님 공개 소식지는 고친 뒤 [고쳐서 공개](글쓰기 화면과 같은 이름, 항목 9)
  assert.match(existingText('published', true), /\[그 소식지 열기\]로 그 글을 열어 고친 뒤 \[고쳐서 공개\]합니다/);
  assert.match(existingText('pending', true), /\[고쳐서 공개\]/);
  for (const k of ['draft', 'returned', 'unpublished', 'pending', 'published'] as const) for (const o of [true, false]) assert.doesNotMatch(existingText(k, o), /새로 만들지 않고/);
});

import { nlPreviewData, nlProblemLine } from '../editor/newsletter.ts';
import { templateGate, writeOpens } from '../template-gate.ts';

test('틀 자료 관문(4단계-다 채점 R6): 소식지 · 반 목록 · 틀 없음, 달 대조', () => {
  const good = { month: '2027-05', weeks: [], pay: null, holidays: [{ date: '2027-05-05', name: '어린이날', open: false }], events: [], cards: [] };
  assert.deepEqual(templateGate({ template: 'newsletter', template_data: good, newsletter_month: '2027-05-01' }), { ok: true });
  // 고르지 않은 공휴일 · 달 밖 일정(탐침 r6 의 자료)
  const bad = { ...good, holidays: [{ date: '2027-05-05', name: '어린이날', open: null }], events: [{ start: '2027-06-20', end: '', kind: 'exam', title: '달 밖', target: '', note: '' }] };
  const r = templateGate({ template: 'newsletter', template_data: bad, newsletter_month: '2027-05-01' });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.kind, 'newsletter');
    assert.match(r.message, /^소식지 자료를 고치세요: .* 외 1건$/);
  }
  // 글의 달과 자료의 달이 다르면 막음
  assert.equal(templateGate({ template: 'newsletter', template_data: good, newsletter_month: '2027-06-01' }).ok, false);
  // 자료가 없는 소식지도 막음
  assert.equal(templateGate({ template: 'newsletter', template_data: null, newsletter_month: '2027-05-01' }).ok, false);
  assert.equal(templateGate({ template: 'class_open', template_data: { classes: [] } }).ok, false);
  assert.deepEqual(templateGate({ template: 'general_notice', template_data: null }), { ok: true });
  assert.deepEqual(templateGate({ template: null, template_data: null }), { ok: true });
});

test('어느 화면이 여는가(writeOpens): 원장님은 모든 상태의 소식지를 글 만들기 화면에서, 운영실 공개 글은 글쓰기 화면(내리기만)', () => {
  const nl = (status: string) => ({ template: 'newsletter', status });
  assert.equal(writeOpens(nl('published'), true), true);
  assert.equal(writeOpens(nl('pending'), true), true);
  assert.equal(writeOpens(nl('draft'), true), true);
  assert.equal(writeOpens(nl('published'), false), false);
  assert.equal(writeOpens(nl('pending'), false), true);
  assert.equal(writeOpens(nl('draft'), false), true);
  assert.equal(writeOpens({ template: 'class_open', status: 'published' }, true), false);
  assert.equal(writeOpens({ template: 'class_open', status: 'pending' }, true), false);
  assert.equal(writeOpens({ template: null, status: 'draft' }, true), false);
});

test('소식지 문제 줄(R4): 일정은 날짜 · 내용으로, 미리보기 자료(R7)는 고르지 않은 공휴일을 뺀다', () => {
  const n = emptyNl('2027-05');
  n.events = [
    { start: '2027-05-28', end: '', kind: 'exam', title: '늦은', target: '', note: '' },
    { start: '2027-05-03', end: '', kind: 'event', title: '', target: '', note: '' },
    { start: '', end: '', kind: 'event', title: '날짜 없음', target: '', note: '' },
  ];
  assert.equal(nlProblemLine({ row: 2, item: '일정', field: '내용', message: '비어 있습니다.' }, n), '5월 3일(월) 일정 · 내용: 비어 있습니다.');
  assert.equal(nlProblemLine({ row: 1, item: '일정', field: '종류', message: 'x' }, n), '5월 28일(금) 일정 "늦은" · 종류: x');
  assert.equal(nlProblemLine({ row: 3, item: '일정', field: '시작일', message: '비어 있습니다.' }, n), '날짜 없는 일정 "날짜 없음" · 시작일: 비어 있습니다.');
  assert.equal(nlProblemLine({ row: 1, item: '주차', field: '시작일', message: 'x' }, n), '1번째 주차 · 시작일: x');
  const data = { month: '2027-05', holidays: [{ date: '2027-05-01', name: '노동절', open: null }, { date: '2027-05-05', name: '어린이날', open: false }] };
  assert.deepEqual(nlPreviewData(data)?.holidays, [{ date: '2027-05-05', name: '어린이날', open: false }]);
  assert.equal(data.holidays.length, 2, '원래 자료를 바꾸지 않음');
  assert.equal(nlPreviewData(null), null);
});

/** 브라우저 저장소 흉내(localStorage · sessionStorage) + storage 이벤트 받기 */
function fakeWindow(): { store: Map<string, string>; fire(key: string, newValue: string | null): void } {
  const mk = () => {
    const m = new Map<string, string>();
    return {
      m,
      api: {
        get length() {
          return m.size;
        },
        key: (i: number) => [...m.keys()][i] ?? null,
        getItem: (k: string) => m.get(k) ?? null,
        setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k),
      },
    };
  };
  const local = mk();
  const session = mk();
  const listeners: ((e: { key: string; newValue: string | null }) => void)[] = [];
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: local.api,
    sessionStorage: session.api,
    addEventListener: (type: string, fn: (e: { key: string; newValue: string | null }) => void) => {
      if (type === 'storage') listeners.push(fn);
    },
    removeEventListener: () => {},
  };
  return { store: local.m, fire: (key, newValue) => listeners.forEach((fn) => fn({ key, newValue })) };
}

const draftOf = (over: Partial<Draft> = {}): Draft => ({
  v: 1,
  savedAt: 1000,
  baseUpdatedAt: null,
  fields: { center_id: 'songdo', title: '[가짜] 제목', category: '', summary: '', body: '[가짜] 본문', pinned: false, consent: false },
  template: 'general_notice',
  templateData: null,
  cover: null,
  images: [],
  files: [],
  fresh: [],
  step: 'info',
  ...over,
});

test('관리자 점검 1220 가-1: 누른 [새 ○○ 쓰기]와 이어 쓰는 글 종류가 다르면 알리고, 같거나 모르면 알리지 않는다', () => {
  assert.equal(
    resumeKindNote('공지사항', '설명회·간담회·행사'),
    '이 기기에 남은 글은 설명회·간담회·행사 글입니다. 공지사항 글을 쓰려면 이 글을 [서버에 두고 새 글 쓰기]로 임시저장하거나 [버리고 처음부터]를 누르세요.',
  );
  assert.equal(resumeKindNote('센터 이야기', '공지사항'), '이 기기에 남은 글은 공지사항 글입니다. 센터 이야기 글을 쓰려면 이 글을 [서버에 두고 새 글 쓰기]로 임시저장하거나 [버리고 처음부터]를 누르세요.');
  assert.equal(resumeKindNote('공지사항', '공지사항'), null, '같은 종류');
  assert.equal(resumeKindNote(null, '공지사항'), null, '주소에 종류가 없음(/admin/write/)');
  assert.equal(resumeKindNote('공지사항', null), null, '틀 없는 보관본');
});

test('기기 보관 기한(N5): 내용이 같으면 보관 시각을 그대로 둔다(열기 · 걸음 옮기기만으로 기한이 늘지 않음) · 고치면 새 시각', async () => {
  fakeWindow();
  const { saveDraft, loadDraft } = await import('../editor/draft.ts');
  const key = draftKey('a1', 'notice', 5);
  assert.equal(saveDraft(key, draftOf({ savedAt: 1000 })), true);
  const reopened = draftOf({ savedAt: 9_000_000, step: 'preview' });
  saveDraft(key, reopened);
  assert.equal(loadDraft(key)?.savedAt, 1000, '열기만 함: 시각 그대로');
  assert.equal(reopened.savedAt, 1000, '부른 쪽 값도 맞춘다(자동 보관 줄 시각)');
  assert.equal(loadDraft(key)?.step, 'preview', '걸음은 새로 적는다');
  saveDraft(key, draftOf({ savedAt: 9_000_000, fields: { ...draftOf().fields, title: '[가짜] 고친 제목' } }));
  assert.equal(loadDraft(key)?.savedAt, 9_000_000, '내용을 고침: 새 시각');
});

test('기기 보관 기한(N5): 기한이 지나 지운 건수 · 알림 문구 · 로그인 화면에서 지운 건수를 다음 화면으로 넘김', async () => {
  const { store } = fakeWindow();
  const { KEEP_DAYS, KEEP_NOTE, notePurged, purgeExpired, purgedText, saveDraft, takePurged } = await import('../editor/draft.ts');
  const DAY = 24 * 60 * 60 * 1000;
  const now = 100 * DAY;
  saveDraft(draftKey('a1', 'notice', 1), draftOf({ savedAt: now - KEEP_DAYS * DAY - 1 }));
  saveDraft(draftKey('a2', 'story', 2), draftOf({ savedAt: now - KEEP_DAYS * DAY + 60_000 }));
  store.set(draftKey('a1', 'notice', 3), '{망가진 값');
  assert.equal(purgeExpired(now), 2);
  assert.deepEqual([...store.keys()], [draftKey('a2', 'story', 2)]);
  assert.match(purgedText(2), /보관본 2건을 지웠습니다/);
  assert.match(purgedText(2), /7일/);
  assert.match(KEEP_NOTE, /7일/);
  notePurged(2);
  notePurged(1);
  assert.equal(takePurged(), 3, '로그인 화면에서 지운 것을 더한다');
  assert.equal(takePurged(), 0, '한 번만 알린다');
});

test('다른 탭 로그아웃(N4): 신호를 받으면 이 탭도 보관을 멈추고 그 관리자의 보관본을 지운다', async () => {
  const { store, fire } = fakeWindow();
  const { draftsStopped, saveDraft, watchOtherTabLogout } = await import('../editor/draft.ts');
  saveDraft(draftKey('a1', 'notice', 1), draftOf());
  saveDraft(draftKey('a9', 'notice', 1), draftOf());
  let told = 0;
  watchOtherTabLogout(() => (told += 1));
  fire('weiz.admin.draft:a1:notice:1', null); // 다른 신호는 무시
  assert.equal(told, 0);
  fire('weiz.admin.logout', 'a1:1700000000000');
  assert.equal(told, 1);
  assert.equal(draftsStopped(), true);
  assert.equal(saveDraft(draftKey('a1', 'notice', 1), draftOf({ fields: { ...draftOf().fields, body: '[가짜] 닫을 때 다시 보관' } })), false, '창을 닫을 때(pagehide) 다시 남기지 않는다');
  assert.deepEqual([...store.keys()], [draftKey('a9', 'notice', 1)], '그 관리자 것만 지운다');
});

test('설명회 종류 이름 · 검사 · 목록은 방문자 쪽 공용 파일(post-event.ts) 것을 그대로 쓴다(복사본 없음, 채점 stage5 재작업 1)', async () => {
  const admin = await import('../post-event-input.ts');
  const visitor = await import('../../post-event.ts');
  assert.equal(admin.EVENT_KIND_LABEL, visitor.EVENT_KIND_LABEL);
  assert.equal(admin.isEventKind, visitor.isEventKind);
  assert.equal(admin.EVENT_KINDS, visitor.EVENT_KINDS);
  assert.deepEqual([...admin.EVENT_KINDS], ['briefing', 'meeting', 'other']);
});

test('운영실이 여는 공개 설명회 짝 안내: 센터 짝은 내리기 · 마감, 통합(5개 센터) 짝은 원장님만(채점 stage5 재작업 2)', () => {
  assert.equal(RULE_TEXT.eventPublishedLocked, '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.');
  assert.equal(RULE_TEXT.eventCommonLocked, '5개 센터 통합 일정은 총괄 관리자만 고치거나 내리거나 마감할 수 있습니다.');
});

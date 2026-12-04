/**
 * 글쓰기 도구의 순수 함수 시험(서식 버튼 · 사진 번호 맞추기 · 기기 임시 보관 판단).
 * 실행: node --test src/lib/admin/__tests__/editor.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insertLine, insertLink, normalizeUrl, placedRefs, remapImageRefs, toggleBold, toggleLines } from '../editor/format.ts';
import { draftKey, shouldOffer, type Draft } from '../editor/draft.ts';
import { parseBody } from '../../post-body.ts';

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

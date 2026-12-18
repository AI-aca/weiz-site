/**
 * 방문자 글 목록 찾기(src/lib/post-find.ts, 운영 점검 1차 Item 166 가-9) 시험.
 * 실행: node --test src/lib/__tests__/post-find.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { FIND_MAX, findIndexPath, findText, inFilter, matchesQuery, readFindEntries, tidyQuery, toFindEntry } from '../post-find.ts';
import { toPost } from '../posts.ts';

const post = (o: Record<string, unknown>) =>
  toPost({ id: 1, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 제목', summary: null, body: '[가짜] 본문 비밀낱말', cover_url: null, images: [], attachments: [], pinned: false, status: 'published', published_at: '2026-12-01T00:00:00Z', updated_at: null, created_at: null, template: null, template_data: { secret: 1 }, event_id: null, ...o });

test('찾기 파일 경로: 목록마다 하나(통합 = hub)', () => {
  assert.equal(findIndexPath({ type: 'notice', centerId: null }), '/post-find/hub-notice.json');
  assert.equal(findIndexPath({ type: 'story', centerId: 'songdo' }), '/post-find/songdo-story.json');
});

test('찾기 파일 한 줄은 카드 칸만 — 본문 · 글 안 사진 목록 · 틀 자료 · 상태 · 시각 칸 없음', () => {
  const e = toFindEntry(post({ type: 'story', category: '센터 이모저모', images: [{ url: 'https://x/a.webp' }] }), null);
  for (const k of ['body', 'images', 'attachments', 'template_data', 'status', 'updated_at', 'created_at']) assert.ok(!(k in e), k);
  assert.equal(e.face?.kind, 'photo');
  assert.ok(!JSON.stringify(e).includes('비밀낱말'));
  const adm = toFindEntry(post({ type: 'admission', center_id: null, body: '| 학교 | 인원 |\n| --- | --- |\n| [가짜]고 | 3 |' }), null);
  assert.equal(adm.table?.head.join(','), '학교,인원');
  assert.ok(!('body' in adm));
});

test('찾는 말 다듬기: 공백 정리 · 최대 글자', () => {
  assert.equal(tidyQuery('  겨울   방학 '), '겨울 방학');
  assert.equal(tidyQuery(null), '');
  assert.equal(tidyQuery('가'.repeat(FIND_MAX + 5)).length, FIND_MAX);
});

test('낱말이 모두 든 글만(공백 · 대소문자 무시), 빈 말은 늘 맞음', () => {
  const text = findText({ type: 'notice', title: '[가짜] 겨울방학 특강 안내', summary: 'AI 수업 소개', category: null, template: 'newsletter' });
  assert.ok(matchesQuery(text, '겨울 방학'));
  assert.ok(matchesQuery(text, '특강 ai'));
  assert.ok(matchesQuery(text, '소식지'), '공지 종류 이름도 찾는다');
  assert.ok(!matchesQuery(text, '겨울방학 여름'));
  assert.ok(matchesQuery(text, '   '));
});

test('분류 · 공지 종류 칩과 함께', () => {
  assert.ok(inFilter({ category: '내신분석', template: null }, '내신분석', null));
  assert.ok(!inFilter({ category: '센터 이모저모', template: null }, '내신분석', null));
  assert.ok(inFilter({ category: null, template: 'newsletter' }, null, 'newsletter'));
  assert.ok(!inFilter({ category: null, template: 'class_open' }, null, 'newsletter'));
  assert.ok(inFilter({ category: null, template: 'event_notice', ev: { kind: 'briefing' } as never }, null, 'briefing'));
});

test('찾기 파일 읽기: 모양이 다른 줄 · 다른 종류 줄은 버리고, 배열이 아니면 실패', () => {
  const rows = readFindEntries([{ id: 1, type: 'notice', title: 'a' }, { id: '2', type: 'notice', title: 'b' }, { id: 3, type: 'story', title: 'c' }, null], 'notice');
  assert.deepEqual(rows.map((r) => r.id), [1]);
  assert.throws(() => readFindEntries({}, 'notice'));
});

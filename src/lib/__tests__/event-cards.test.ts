/**
 * 안내 글 없는 일정을 센터 공지사항 목록의 카드로(event-cards.ts, 원장님 결정 2026-12-24). 실행: node --test src/lib/__tests__/event-cards.test.ts
 * 가짜 글 · 일정으로만 시험한다(DB 접속 없음).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bareEventPost, centerEventHref, mergeBareEvents, type BareCard, type EventCard } from '../event-cards.ts';
import { centerEventsHref, eventNoteText, eventsListLink, toPostEvent, type PostEvent } from '../post-event.ts';
import { fallbackForMissing, inNoticeKind, postHref } from '../posts.ts';
import { inFilter, toFindEntry } from '../post-find.ts';

const NOW = Date.parse('2027-05-01T00:00:00Z');
const DAY = 86_400_000;
const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
const event = (n: number, days: number, center_id: string | null = 'songdo'): PostEvent =>
  toPostEvent({ id: id(n), center_id, title: `[가짜] 일정 ${n}`, kind: 'briefing', event_at: new Date(NOW + days * DAY).toISOString(), ends_at: null, apply_until: null, is_closed: false, location: null, target: null, body: null })!;
const bare = (n: number, days: number, center_id: string | null = 'songdo'): BareCard => {
  const e = event(n, days, center_id);
  return { post: bareEventPost(e, 'songdo', new Set([e.id])), event: e };
};
const card = (n: number, days: number, pinned = false): EventCard => ({
  post: { id: n, type: 'notice', center_id: 'songdo', category: null, title: `글 ${n}`, summary: null, cover_url: null, pinned, published_at: new Date(NOW + days * DAY).toISOString() },
  event: null,
});
const names = (cards: readonly EventCard[]) => cards.map((c) => c.post.title.replace('[가짜] ', ''));

test('끼우는 자리: 안 끝난 일정은 고정 글 바로 뒤(가까운 순), 끝난 일정은 끝난 날의 자리, 30일이 지나면 뺀다', () => {
  const cards = [card(1, -20, true), card(2, -1), card(3, -10)];
  const { cards: out, rest } = mergeBareEvents(cards, [bare(11, 30), bare(12, 3), bare(13, -5), bare(14, -31)], false, NOW);
  assert.deepEqual(names(out), ['글 1', '일정 12', '일정 11', '글 2', '일정 13', '글 3']);
  assert.deepEqual(rest, []);
});

test('뒤에 글이 더 있으면 그 쪽 마지막 글보다 오래된 일정은 다음 쪽으로 넘기고, 없으면 끝에 붙인다', () => {
  const first = mergeBareEvents([card(2, -1), card(3, -10)], [bare(13, -20)], true, NOW);
  assert.deepEqual(names(first.cards), ['글 2', '글 3']);
  assert.deepEqual(names(first.rest), ['일정 13']);
  const next = mergeBareEvents([card(4, -15), card(5, -25)], first.rest, false, NOW);
  assert.deepEqual(names(next.cards), ['글 4', '일정 13', '글 5']);
  assert.deepEqual(names(mergeBareEvents([], [bare(13, -20)], false, NOW).cards), ['일정 13'], '글이 0건이어도 일정은 보인다');
});

test('카드 주소: 그 센터 안 — 빌드 때 만든 화면이 있으면 정적 주소, 없으면 브라우저가 읽는 주소. 통합 일정도 센터 안', () => {
  assert.equal(centerEventHref(id(1), 'songdo', new Set([id(1)])), `/songdo/notices/event/${id(1)}/`);
  assert.equal(centerEventHref(id(1), 'songdo', new Set()), `/songdo/notices/event/?id=${id(1)}`);
  const hub = bareEventPost(event(1, 3, null), 'songdo', new Set([id(1)]));
  assert.equal(postHref(hub, new Set()), `/songdo/notices/event/${id(1)}/`);
  assert.equal(hub.center_id, null, '"공통" 표시가 붙도록 통합은 통합 그대로');
  // 아직 만들어지지 않은 일정 화면(404)은 브라우저가 읽어 그리는 주소로
  assert.equal(fallbackForMissing(`/songdo/notices/event/${id(1)}/`, ['songdo']), `/songdo/notices/event/?id=${id(1)}`);
  assert.equal(fallbackForMissing(`/busan/notices/event/${id(1)}/`, ['songdo']), null);
  // 통합 일정 주소도 아직 빌드 전이면 대체 주소로(공유 걷기 2026-12-26) — 그 밖의 /events/ 주소는 404 그대로
  assert.equal(fallbackForMissing(`/events/${id(1)}/`, ['songdo']), `/events/view/?id=${id(1)}`);
  assert.equal(fallbackForMissing('/events/not-an-id/', ['songdo']), null);
});

test('카드 번호는 글 번호와 겹치지 않고 일정마다 다르다', () => {
  const a = bareEventPost(event(1, 3), 'songdo', new Set()).id;
  const b = bareEventPost(event(2, 3), 'songdo', new Set()).id;
  assert.ok(Number.isSafeInteger(a) && a >= 1e15 && a !== b);
});

test('찾기 · 거르기: 안내 글 없는 일정도 주소를 가진 채 찾기 자료에 들고, 설명회 · 간담회 · 행사 묶음에 걸린다', () => {
  const b = bare(1, 3);
  const entry = toFindEntry(b.post, b.event);
  assert.equal(entry.href, `/songdo/notices/event/${id(1)}/`);
  assert.equal(inFilter(entry, null, 'events'), true);
  assert.equal(inNoticeKind('briefing', 'events'), true);
  assert.equal(inNoticeKind('event', 'events'), true);
  assert.equal(inNoticeKind('general', 'events'), false, '일반 공지는 묶음에 들지 않음');
  assert.equal(inNoticeKind('event', 'briefing'), false);
});

test('"다른 일정" 링크 · 안내: 센터 화면이면 그 센터 공지사항, 통합 화면이면 통합 일정표', () => {
  assert.deepEqual(eventsListLink('songdo'), { href: '/songdo/notices/', label: '공지사항 전체 보기' });
  assert.deepEqual(eventsListLink(null), { href: '/events/', label: '설명회·간담회·행사 일정 보기' });
  assert.equal(centerEventsHref('songdo'), '/songdo/notices/?kind=events');
  assert.equal(eventNoteText({ kind: 'briefing' }, 'past', false, 'songdo'), '이 설명회는 끝났습니다. 다음 설명회·간담회·행사는 공지사항에서 보실 수 있습니다.');
});

/** 일정 제목을 안내 글 제목으로(구조 점검 2026-12-24 16번): node --test src/lib/__tests__/notice-title.test.ts */
import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchNoticeTitles, withNoticeTitles } from '../notice-title.ts';

const EV = [
  { id: 'a', title: '일정 제목', kind: 'briefing' },
  { id: 'b', title: '글 없는 일정', kind: 'other' },
];

test('안내 글이 있으면 그 제목(앞의 글이 먼저), 없거나 빈 제목이면 일정 제목 그대로 — 받은 목록은 바꾸지 않는다', () => {
  const out = withNoticeTitles(EV, [{ event_id: 'a', title: ' 안내 글 제목 ' }, { event_id: 'a', title: '옛 글' }, { event_id: 'b', title: '  ' }, { event_id: null, title: 'x' }, {}]);
  assert.deepEqual(out, [{ ...EV[0], title: '안내 글 제목' }, EV[1]]);
  assert.equal(EV[0].title, '일정 제목');
});

const client = (answer: Promise<unknown>) => {
  const q: Record<string, unknown> = { then: (a: never, b: never) => answer.then(a, b) };
  for (const k of ['select', 'eq', 'not', 'order', 'limit']) q[k] = () => q;
  return { from: () => q } as never;
};

test('못 읽음 · 오류 응답이면 빈 목록(일정은 제 제목으로 나온다)', async () => {
  assert.deepEqual(await fetchNoticeTitles(client(Promise.resolve({ data: [{ event_id: 'a', title: '가' }], error: null }))), [{ event_id: 'a', title: '가' }]);
  assert.deepEqual(await fetchNoticeTitles(client(Promise.resolve({ data: null, error: { message: 'x' } }))), []);
  assert.deepEqual(await fetchNoticeTitles(client(Promise.reject(new Error('끊김')))), []);
});

test('답이 없으면 3초 뒤 빈 목록 — 제목 때문에 일정이 멈추지 않는다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const wait = fetchNoticeTitles(client(new Promise(() => undefined)));
  t.mock.timers.tick(3000);
  assert.deepEqual(await wait, []);
});

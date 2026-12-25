/**
 * 공개 글 수정 요청 화면 규칙(src/lib/admin/edit-request.ts — 묶음 ER supabase/edit-requests.sql) 시험.
 * 실행: node --test src/lib/admin/__tests__/edit-request.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  closeOnlyChange,
  countOpenRequests,
  diffRows,
  failKeptText,
  eventChanges,
  eventWithRequest,
  lineMarks,
  mediaAfterApply,
  mediaAfterSubmit,
  mediaAfterWithdraw,
  mediaOf,
  missingFeature,
  postChanges,
  staleRequest,
  toEditRequest,
  withRequest,
  type EditRequest,
} from '../edit-request.ts';

const POST = {
  id: 7,
  title: '겨울 설명회 안내',
  category: null,
  summary: null,
  body: '첫 줄\n둘째 줄',
  cover_url: 'https://x.test/storage/v1/object/public/media/songdo/a.webp',
  images: [{ url: 'https://x.test/storage/v1/object/public/media/songdo/a.webp', alt: '교실' }],
  attachments: [],
  pinned: false,
  consent_confirmed: false,
  template_data: null,
  status: 'published',
  center_id: 'songdo',
  updated_at: '2026-12-18T01:00:00+00:00',
};
const EVENT = { id: 'e1', kind: 'briefing', title: '겨울 설명회 안내', event_at: '2026-12-20T01:00:00+00:00', ends_at: null, apply_until: null, location: '3층', target: null, target_grades: [], enrolled_only: false, capacity: 20, body: null };
const req = (over: Partial<EditRequest> = {}): EditRequest => ({
  post_id: 7,
  status: 'open',
  post_values: { title: '겨울 설명회 안내(장소 바뀜)' },
  event_values: null,
  base_updated_at: POST.updated_at,
  base_event_updated_at: null,
  requested_by: 'u1',
  requested_at: '2026-12-18T02:00:00+00:00',
  return_reason: null,
  reviewed_at: null,
  updated_at: '2026-12-18T02:00:00+00:00',
  ...over,
});

test('보낼 글 칸: 공개 글과 다른 칸만, 저장되는 꼴로(빈 요약 → null · 받지 않는 칸은 버림)', () => {
  const payload = { ...POST, title: '새 제목', summary: '', body: POST.body, status: 'published', center_id: 'cheongna', type: 'notice', template: 'newsletter' };
  assert.deepEqual(postChanges(POST, payload), { title: '새 제목' });
  // 맨 위 고정(pinned)은 수정 요청 칸이 아니다(총괄만 — PR #259 채점 막는 문제 5)
  assert.deepEqual(postChanges(POST, { summary: '요약 생김', images: [], pinned: true }), { summary: '요약 생김', images: [] });
  assert.deepEqual(withRequest(POST, req({ post_values: { pinned: true } })).pinned, false, '요청에 고정 값이 들어 있어도 얹지 않는다');
  assert.deepEqual(postChanges(POST, { images: [{ alt: '교실', url: POST.images[0].url }] }), {}, '객체 열쇠 순서는 다르게 보지 않는다');
  assert.deepEqual(postChanges(POST, POST), {});
});

test('보낼 일정 칸: 시각은 같은 때면 같은 값(꼴이 달라도) · 빈 글자는 비움 · 정원은 숫자로', () => {
  const v = { kind: 'briefing', title: EVENT.title, event_at: '2026-12-20T10:00:00+09:00', ends_at: '', location: '5층', capacity: '20', target_grades: [], enrolled_only: false, center_id: 'songdo' };
  assert.deepEqual(eventChanges(EVENT, v), { location: '5층' });
  assert.deepEqual(eventChanges(EVENT, { event_at: '2026-12-27T10:00:00+09:00', target_grades: ['중1'], capacity: 30 }), {
    event_at: '2026-12-27T10:00:00+09:00',
    target_grades: ['중1'],
    capacity: 30,
  });
});

test('요청을 얹은 글 · 일정(센터 관리자 칸의 처음 값)', () => {
  const r = req({ post_values: { title: '새 제목', summary: '' }, event_values: { location: '5층' } });
  const merged = withRequest(POST, r);
  assert.equal(merged.title, '새 제목');
  assert.equal(merged.summary, null);
  assert.equal(merged.body, POST.body);
  assert.equal(withRequest(POST, null), POST);
  assert.equal(eventWithRequest(EVENT, r).location, '5층');
  assert.equal(eventWithRequest(EVENT, req()).location, '3층');
});

test('바뀐 곳(전 · 후): 요청한 칸만, 그 사이 같은 값이 된 칸은 뺌, 설명회 날짜 · 장소', () => {
  const r = req({ post_values: { title: '새 제목', body: POST.body, images: [] }, event_values: { event_at: '2026-12-27T10:00:00+09:00', location: '3층' } });
  const rows = diffRows(POST, EVENT, r);
  assert.deepEqual(
    rows.map((d) => [d.key, d.label]),
    [
      ['post.title', '제목'],
      ['post.images', '사진'],
      ['event.event_at', '설명회 날짜 · 시각'],
    ],
  );
  assert.equal(rows[0].before, '겨울 설명회 안내');
  assert.equal(rows[0].after, '새 제목');
});

test('"사진 위에 제목 얹지 않기"만 바꾼 요청은 그 이름으로 한 줄, 틀 자료를 함께 바꾸면 두 줄', () => {
  const post = { ...POST, template_data: { topics: ['가짜'] } };
  const rows = (template_data: unknown) => diffRows(post, null, req({ post_values: { template_data } })).map((d) => [d.key, d.label, d.before, d.after]);
  assert.deepEqual(rows({ topics: ['가짜'], cover_plain: true }), [['post.cover_plain', '사진 위에 제목 얹지 않기', false, true]]);
  assert.deepEqual(rows({ topics: ['바꿈'], cover_plain: true }).map((r) => r[0]), ['post.template_data', 'post.cover_plain']);
  assert.deepEqual(rows({ topics: ['바꿈'] }).map((r) => r[0]), ['post.template_data']);
});

test('요청 뒤 공개 글이 바뀌었는지(읽은 시각 비교 — 꼴이 달라도 같은 때면 같음)', () => {
  assert.equal(staleRequest(POST, req()), false);
  assert.equal(staleRequest(POST, req({ base_updated_at: '2026-12-18T10:00:00+09:00' })), false);
  assert.equal(staleRequest({ ...POST, updated_at: '2026-12-18T03:00:00+00:00' }, req()), true);
  // 설명회 안내 글: 일정만 바뀌어도(글 시각은 그대로) 바뀐 것 · 기록이 없으면 바뀐 것으로 본다(확인 없이 덮어쓰지 않게 — 막는 문제 2)
  const ev = { ...EVENT, updated_at: '2026-12-18T01:30:00+00:00' };
  assert.equal(staleRequest(POST, req({ base_event_updated_at: ev.updated_at }), ev), false);
  assert.equal(staleRequest(POST, req({ base_event_updated_at: '2026-12-18T01:00:00+00:00' }), ev), true);
  assert.equal(staleRequest(POST, req({ base_event_updated_at: null }), ev), true);
  assert.equal(staleRequest(POST, req({ base_updated_at: null })), true);
});

/** 가짜 Supabase(표 읽기 한 줄): from().select().eq().limit() */
const fakeRows = (res: { data: unknown; error: unknown }) => ({ from: () => ({ select: () => ({ eq: () => ({ limit: async () => res }) }) }) }) as unknown as Parameters<typeof countOpenRequests>[0];

test('열린 수정 요청 수(메뉴 · 대시보드 확인 대기 — 막는 문제 3): 표가 없으면 0, 못 읽으면 null', async () => {
  assert.equal(await countOpenRequests(fakeRows({ data: [{ post_id: 1 }, { post_id: 2 }], error: null })), 2);
  assert.equal(await countOpenRequests(fakeRows({ data: null, error: { code: 'PGRST205', message: 'no table' } })), 0);
  assert.equal(await countOpenRequests(fakeRows({ data: null, error: { code: '500', message: 'down' } })), null);
});

test('본문 줄 표시: 지금 쪽 빠진 줄 · 바꾼 뒤 새로 든 줄', () => {
  const m = lineMarks('가\n나\n다', '가\n라\n다');
  assert.deepEqual(m.before.map((l) => l.gone), [false, true, false]);
  assert.deepEqual(m.after.map((l) => l.added), [false, true, false]);
  const same = lineMarks('가\n가', '가');
  assert.deepEqual(same.before.map((l) => l.gone), [false, true], '같은 줄이 둘이면 하나만 남은 것으로');
});

test('보관함 파일: 보낼 때 공개 글 파일은 지우지 않음 · 거둘 때 요청에만 있던 파일 · 반영할 때 빠진 옛 파일', () => {
  const post = mediaOf(POST);
  const a = POST.images[0].url;
  const b = 'https://x.test/storage/v1/object/public/media/songdo/b.webp';
  const c = 'https://x.test/storage/v1/object/public/media/songdo/c.webp';
  // 앞 요청: a 를 빼고 b 를 넣음 → 이번 요청: b 도 빼고 c 를 새로 올림(올린 d 는 넣지 않음)
  const d = 'https://x.test/storage/v1/object/public/media/songdo/d.webp';
  const prev = { cover: null, images: [{ url: b, alt: '' }], files: [] };
  const kept = { cover: null, images: [{ url: c, alt: '' }], files: [] };
  assert.deepEqual(mediaAfterSubmit(post, prev, kept, [c, d]).sort(), [b, d].sort(), '공개 글의 a 는 남긴다');
  assert.deepEqual(mediaAfterSubmit(post, null, { cover: null, images: [], files: [] }, []), [], '첫 요청에서 공개 글 사진을 빼도 지우지 않는다');
  assert.deepEqual(mediaAfterWithdraw(post, kept), [c]);
  assert.deepEqual(mediaAfterWithdraw(post, { ...post }), []);
  assert.deepEqual(mediaAfterApply(post, kept).sort(), [a].sort(), '반영하면 빠진 옛 사진(대표 이미지와 같은 파일)을 지운다');
});

test('묶음 적용 전 DB 의 오류(표 · 함수 없음)만 꺼짐으로 본다 · 줄 읽기', () => {
  assert.equal(missingFeature({ code: 'PGRST205', message: "Could not find the table 'public.post_edit_requests' in the schema cache" }), true);
  assert.equal(missingFeature({ code: 'PGRST202', message: 'Could not find the function public.post_edit_request_submit' }), true);
  assert.equal(missingFeature({ code: '42P01', message: 'relation does not exist' }), true);
  assert.equal(missingFeature({ code: '42501', message: 'permission denied' }), false);
  assert.equal(missingFeature({ message: 'Failed to fetch' }), false);
  assert.equal(missingFeature(null), false);
  assert.equal(toEditRequest({ post_id: 'x' }), null);
  const r = toEditRequest({ post_id: 3, status: 'returned', post_values: { title: 'a' }, event_values: [], return_reason: '줄여 주세요', updated_at: 't' });
  assert.equal(r?.status, 'returned');
  assert.equal(r?.event_values, null, '배열은 일정 칸으로 받지 않는다');
  assert.equal(r?.return_reason, '줄여 주세요');
});

test('closeOnlyChange: 요청 뒤 일정 마감 · 마감 풀기만 했으면 true(PR #259 재채점 권고 1), 내용 고침 · 모르는 변화 · 기록 못 읽음은 false', () => {
  const base = '2026-12-18T01:00:00+00:00';
  const r = req({ base_event_updated_at: base });
  const at = '2026-12-18T02:00:00+00:00';
  const ev = (o: Record<string, unknown> = {}) => ({ ...EVENT, updated_at: at, is_closed: true, closed_reason: 'manual', closed_at: at, ...o });
  const log = (action: string, created_at = at, fields: string[] = ['is_closed']) => ({ target_id: 'e1', action, created_at, meta: { fields } });
  assert.equal(closeOnlyChange(POST, r, ev(), [log('event.close')]), true, '마감');
  assert.equal(closeOnlyChange(POST, r, ev({ is_closed: false, closed_at: null, closed_reason: null }), [log('event.close', '2026-12-18T01:30:00+00:00'), log('event.reopen')]), true, '마감 뒤 풀기');
  assert.equal(closeOnlyChange(POST, r, ev({ closed_reason: 'full' }), []), true, '방문자 신청으로 정원 자동 마감(기록 없음)');
  assert.equal(closeOnlyChange(POST, r, ev(), [log('event.update', at, ['closed_reason', 'is_closed'])]), true, '마감 칸만 바뀐 고침 기록');
  // 내용이 바뀜
  assert.equal(closeOnlyChange(POST, r, ev(), [log('event.close', '2026-12-18T01:30:00+00:00'), log('event.update', at, ['location'])]), false, '마감 뒤 장소 고침');
  assert.equal(closeOnlyChange(POST, r, ev(), [log('event.update', '2026-12-18T01:30:00+00:00', ['location']), log('event.close')]), false, '장소 고친 뒤 마감');
  assert.equal(closeOnlyChange(POST, r, ev(), [log('event.unpublish')]), false, '내림 · 다시 공개');
  // 설명되지 않는 변화 · 기록 못 읽음 · 글도 바뀜 · 일정 시각 그대로
  assert.equal(closeOnlyChange(POST, r, ev({ closed_at: null, is_closed: false }), []), false, '기록 없는 변화(자동 마감 아님)');
  assert.equal(closeOnlyChange(POST, r, ev(), null), false, '기록을 못 읽음');
  assert.equal(closeOnlyChange({ ...POST, updated_at: at }, r, ev(), [log('event.close')]), false, '글도 바뀜');
  assert.equal(closeOnlyChange(POST, r, ev({ updated_at: base }), []), false, '일정 시각 그대로(바뀐 것 없음)');
  assert.equal(closeOnlyChange(POST, r, null, []), false, '일정 없는 글');
  assert.equal(closeOnlyChange(POST, r, ev(), [{ ...log('event.close'), target_id: 'other' }]), false, '다른 일정의 기록은 설명이 안 됨');
});

test('실패 안내 한 줄은 한 가지 행동만(PR #261 채점 권고 2): 충돌 + 보관 못 함이면 "따로 복사해 둔 뒤 다시 열어 확인" 하나, "닫지 말고 다시 누르세요"와 섞지 않음', () => {
  const conflict = '다른 곳에서 먼저 바뀌었습니다. 보내지 않았습니다. 다시 열어 확인하세요.';
  const notKept = failKeptText(conflict, false);
  assert.equal(notKept, '다른 곳에서 먼저 바뀌었습니다. 보내지 않았습니다. 쓰던 내용은 이 기기에 보관하지 못했습니다. 쓴 내용을 따로 복사해 둔 뒤 다시 열어 확인하세요.');
  assert.doesNotMatch(notKept, /닫지 말고/);
  assert.equal(notKept.split('다시 열어').length - 1, 1, '다시 열기 권유는 한 번');
  assert.equal(failKeptText(conflict, true), `${conflict} 쓰던 내용은 이 기기에 남아 있습니다.`, '보관했으면 다시 열어도 내용이 남음');
  const net = '서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.';
  assert.equal(failKeptText(net, false), `${net} 쓰던 내용은 이 화면에 그대로 있습니다(이 기기에 보관하지 못했습니다). 화면을 닫지 말고 다시 누르세요.`, '연결 끊김은 다시 누르기 하나');
});

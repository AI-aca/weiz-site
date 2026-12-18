/**
 * 이 기기에 남은 글 · 서버 글의 다른 칸(관리자 점검 1219 E-1 — ../edit-request.ts keptDiffRows) 시험. 글 내용은 지어낸 [가짜].
 *
 * 실행: node --test src/lib/admin/__tests__/kept-diff.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keptDiffRows, keptEventRows, type KeptEvent, type KeptPost } from '../edit-request.ts';

const server = {
  title: '[가짜] 겨울 특강 안내',
  category: '공지',
  summary: null,
  body: '첫 줄\n둘째 줄',
  cover_url: null,
  images: [],
  attachments: [],
  consent_confirmed: false,
  template_data: null,
  pinned: false,
};
const kept = (over: Partial<KeptPost['fields']> = {}, rest: Partial<KeptPost> = {}): KeptPost => ({
  fields: { center_id: null, title: server.title, category: '공지', summary: '', body: server.body, pinned: false, consent: false, ...over },
  templateData: null,
  cover: null,
  images: [],
  files: [],
  ...rest,
});

test('같은 내용이면 다른 칸 없음(빈 요약 · null 은 같게 본다)', () => {
  assert.deepEqual(keptDiffRows(server, kept()), []);
});

test('다른 칸만 칸 이름 + 지금 서버(before) / 내 글(after)로', () => {
  const rows = keptDiffRows(server, kept({ title: '[가짜] 겨울 특강 안내(수정)', body: '첫 줄\n바뀐 줄', pinned: true }));
  assert.deepEqual(
    rows.map((r) => [r.key, r.label, r.kind]),
    [
      ['post.title', '제목', 'text'],
      ['post.body', '본문', 'long'],
      ['post.pinned', '맨 위 고정', 'bool'],
    ],
  );
  assert.equal(rows[0].before, server.title);
  assert.equal(rows[0].after, '[가짜] 겨울 특강 안내(수정)');
});

test('사진 · 첨부 · 대표 이미지도 비교한다', () => {
  const rows = keptDiffRows(server, kept({}, { cover: '/x.webp', images: [{ url: '/a.webp' }], files: [{ url: '/f.pdf', name: 'f.pdf' }] }));
  assert.deepEqual(
    rows.map((r) => r.key),
    ['post.cover_url', 'post.images', 'post.attachments'],
  );
});

test('설명회 글: 일정 칸(날짜 · 시각 · 장소 · 정원 · 대상)도 "지금 서버 → 내 글"로 견준다(관리자 고침 3차 4 — 권고 8)', () => {
  const ev: KeptEvent = { kind: 'briefing', at: '2026-12-20T14:00', end: '15:30', apply: '', location: '[가짜] 송도센터 2층', target: '', target_grades: ['중1', '중2'], enrolled_only: false, capacity: '20' };
  assert.deepEqual(keptEventRows(ev, { ...ev, target_grades: ['중1', '중2'] }), [], '같으면 다른 곳 없음');
  const mine: KeptEvent = { ...ev, at: '2026-12-21T10:00', location: '[가짜] 송도센터 3층', capacity: '30', target_grades: ['중2'], enrolled_only: true };
  const rows = keptEventRows(ev, mine);
  assert.deepEqual(
    rows.map((r) => [r.key, r.label, r.before, r.after]),
    [
      ['event.event_at', '설명회 날짜 · 시각', '2026-12-20 14:00', '2026-12-21 10:00'],
      ['event.location', '장소', '[가짜] 송도센터 2층', '[가짜] 송도센터 3층'],
      ['event.target_grades', '대상 학년', ['중1', '중2'], ['중2']],
      ['event.enrolled_only', '재원생 대상', false, true],
      ['event.capacity', '정원', '20', '30'],
    ],
  );
  assert.ok(rows.every((r) => r.kind !== 'datetime'), '입력 칸 글자로 보인다(시간대 바꿈 없음)');
});

/**
 * 화면 통일 점검 1219 고침 B(관리자 쪽): 일정 · 희망 날짜의 (요일) · 찾기 칸 이름 꼴 · 빈 목록 제목 · 단추 글자.
 * DB · 화면 없음. 화면 흐름은 admin-mock 단계(inquiry-edit.e2e.mjs 칸 차례 · admin-fix2.e2e.mjs 날짜 글)가 본다.
 * 실행: node --test src/lib/admin/__tests__/consistency-b.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyText, emptyTitle, formatDay, formatEventAt } from '../dom.ts';
import { FIND_TEXT } from '../inquiry-find.ts';
import { POST_FIND_TEXT } from '../post-find.ts';
import { RESULT_FIND_TEXT } from '../result-find.ts';
import { INQUIRY_DELETE_TEXT } from '../inquiry-delete.ts';

const src = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('일정 · 희망 날짜 글에 (요일): date 칸은 그 날짜 그대로, 일시는 한국 시간', () => {
  assert.equal(formatDay('2026-12-05'), '2026. 12. 05.(토)');
  assert.equal(formatDay('2026-12-07'), '2026. 12. 07.(월)');
  assert.equal(formatEventAt('2099-01-10T05:00:00Z'), '2099. 01. 10.(토) 14:00');
  // 한국 시간으로 날이 넘어가는 때(UTC 토 15:30 = 한국 일 00:30)
  assert.equal(formatEventAt('2026-12-05T15:30:00Z'), '2026. 12. 06.(일) 00:30');
  assert.equal(formatDay('2026-12-05T15:30:00Z'), '2026. 12. 06.(일)');
  for (const v of [null, undefined, '', 'x']) {
    assert.equal(formatDay(v), '—');
    assert.equal(formatEventAt(v), '—');
  }
});

test('관리자 화면의 일정 · 희망 날짜 자리는 (요일) 글(formatEventAt · formatDay)을 쓴다 — 요일 없는 formatDateTime(event_at) 이 남지 않는다', () => {
  const files = ['screens/content.ts', 'screens/dashboard.ts', 'screens/inbox-edit.ts', 'screens/inbox-find.ts', 'screens/inbox-tools.ts', 'screens/inbox.ts', 'review-queue.ts', 'screens/review.ts'];
  for (const f of files) {
    const s = src(f);
    assert.doesNotMatch(s, /formatDateTime\([^)]*event_at/, f);
    assert.match(s, /formatEventAt\(/, f);
  }
  // 예약 카드 · 상세의 희망 날짜(내려받기 파일은 날짜 칸 꼴 그대로)
  assert.match(src('screens/inbox.ts'), /row\.preferred_date \? formatDay\(/);
});

test('찾기 칸: 이름은 세 목록 모두 "찾기", 안 글씨는 "…로 찾기" 꼴', () => {
  for (const t of [FIND_TEXT, POST_FIND_TEXT, RESULT_FIND_TEXT]) {
    assert.equal(t.label, '찾기');
    assert.match(t.placeholder, /로 찾기$/);
  }
  assert.equal(RESULT_FIND_TEXT.placeholder, '이름 · 학교로 찾기');
});

test('빈 목록: 굵은 제목 "○○ 없음" / "맞는 ○○ 없음" + 설명 두 가지 꼴, 목록 화면 모두 같은 상자(emptyBox)', () => {
  assert.equal(emptyTitle('예약', false), '예약 없음');
  assert.equal(emptyTitle('합격 실적', true), '맞는 합격 실적 없음');
  assert.equal(emptyText('합격 실적', true), '조건에 맞는 합격 실적이 없습니다.');
  const lists = ['resource.ts', 'submissions.ts', 'screens/posts.ts', 'screens/results.ts', 'screens/review.ts', 'screens/accounts.ts', 'screens/logs.ts'];
  for (const f of lists) {
    const s = src(f);
    assert.match(s, /empty(Box|Notice)\(/, f);
    assert.doesNotMatch(s, /notice\(emptyText\(/, `${f}: 제목 없는 빈 목록`);
  }
});

test('단추 글자: [센터 정보 저장] · [완전히 지우기](확인 창 말도) · 확인 대기 안내 "숨긴 줄"', () => {
  assert.match(src('screens/center.ts'), /'센터 정보 저장'\)/);
  assert.equal(INQUIRY_DELETE_TEXT.button, '완전히 지우기');
  assert.equal(INQUIRY_DELETE_TEXT.confirm('[가짜]하나', '2026. 12. 18. 14:05'), '[가짜]하나 님의 예약(접수 2026. 12. 18. 14:05)을 완전히 지울까요?\n되돌릴 수 없습니다.');
  for (const v of Object.values(INQUIRY_DELETE_TEXT)) {
    const t = typeof v === 'function' ? (v as (a: string, b: string) => string)('가', '나') : v;
    assert.doesNotMatch(t, /완전 삭제/, t);
  }
  const review = src('screens/review.ts');
  assert.ok(review.includes('실적은 직접 숨긴 것도 함께 나옵니다.'));
  assert.ok(!review.includes('숨기거나 내린'));
});

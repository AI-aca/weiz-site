/**
 * 가짜 응답의 DB 규칙(./db-rules.mjs)이 supabase/review-flow.sql 전이표와 같은지 — 역할 × 상태 × 동작 표.
 * 실행: node --test src/lib/admin/__tests__/db-rules.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dbWrite, jsonbBytes, newsletterClash, sameContent } from './db-rules.mjs';

const OWNER = { role: 'owner', center_id: null };
const MANAGER = { role: 'manager', center_id: 'songdo' };
const NOW = '2026-12-06T09:00:00Z';
const post = (status, extra = {}) => ({ id: 1, center_id: 'songdo', title: '[가짜] 글', body: '본문', status, published_at: null, requested_at: null, reviewed_at: null, return_reason: null, ...extra });
const run = (table, op, admin, old, values) => dbWrite({ table, op, admin, old, values, now: NOW });
const code = (r) => r.error?.code ?? (r.skip ? 'skip' : 'ok');

test('same_content: 상태·시각·사유 칸은 빼고 비교', () => {
  assert.equal(sameContent(post('pending'), post('draft', { requested_at: NOW })), true);
  assert.equal(sameContent(post('pending'), post('draft', { body: '다른 본문' })), false);
});

test('글 · 일정: 운영실 전이표(review-flow.sql posts_guard · events_guard)', () => {
  for (const table of ['posts', 'events']) {
    assert.equal(code(run(table, 'INSERT', MANAGER, null, post('published'))), '42501', `${table} 운영실 새 글 공개`);
    assert.equal(code(run(table, 'INSERT', MANAGER, null, post('pending'))), 'ok');
    assert.equal(code(run(table, 'UPDATE', MANAGER, post('draft'), { status: 'published' })), '42501', '운영실 공개');
    assert.equal(code(run(table, 'UPDATE', MANAGER, post('draft'), { title: '고침', status: 'pending' })), 'ok', '확인 요청');
    assert.equal(code(run(table, 'UPDATE', MANAGER, post('pending'), { status: 'draft' })), 'ok', '요청 취소(상태만)');
    assert.equal(code(run(table, 'UPDATE', MANAGER, post('pending'), { status: 'draft', title: '고침' })), '42501', '요청 취소하며 내용 고침');
    assert.equal(code(run(table, 'UPDATE', MANAGER, post('published'), { status: 'draft' })), 'ok', '내리기(상태만)');
    assert.equal(code(run(table, 'UPDATE', MANAGER, post('published'), { title: '고침' })), '42501', '공개 글 고치기');
    assert.equal(code(run(table, 'DELETE', MANAGER, post('draft'), null)), 'ok');
    assert.equal(code(run(table, 'DELETE', MANAGER, post('pending'), null)), '42501');
    assert.equal(code(run(table, 'DELETE', MANAGER, post('draft', { published_at: NOW }), null)), '42501', '내린 글 지우기');
  }
});

test('글 · 일정: 원장님 — 돌려보내기는 사유 필수(23514), 트리거가 확인 기록 칸을 적음', () => {
  for (const table of ['posts', 'events']) {
    assert.equal(code(run(table, 'UPDATE', OWNER, post('pending'), { status: 'draft' })), '23514');
    const back = run(table, 'UPDATE', OWNER, post('pending'), { status: 'draft', return_reason: '  [가짜] 사유 ' });
    assert.equal(back.row.return_reason, '[가짜] 사유');
    assert.equal(back.row.reviewed_at, NOW);
    const pub = run(table, 'UPDATE', OWNER, post('pending', { return_reason: null }), { status: 'published', requested_at: 'x', reviewed_by: 'x' });
    assert.equal(pub.row.requested_at, null, '화면이 보낸 확인 기록 칸은 버린다');
    assert.equal(pub.row.reviewed_at, NOW);
    assert.equal(code(run(table, 'DELETE', OWNER, post('published', { published_at: NOW }), null)), 'ok');
  }
  const ev = run('events', 'UPDATE', OWNER, post('draft', { is_visible: false }), { is_visible: true });
  assert.equal(ev.row.status, 'published', '일정 호환: 보이기만 켜면 공개');
  assert.equal(ev.row.is_visible, true);
});

test('글: 내신 우수자 동의 · 사유 길이 · posts_touch', () => {
  assert.equal(code(run('posts', 'UPDATE', OWNER, post('draft', { category: '내신 우수자', consent_confirmed: false }), { status: 'published' })), '23514');
  const ok = run('posts', 'UPDATE', OWNER, post('draft'), { status: 'published' });
  assert.equal(ok.row.updated_at, NOW);
  assert.equal(ok.row.published_at, NOW);
  assert.equal(code(run('posts', 'UPDATE', OWNER, post('pending'), { status: 'draft', return_reason: '가'.repeat(301) })), '23514');
});

test('실적(results_guard): 운영실은 숨긴 줄만, 공개 줄은 숨기기만 · 지우기 불가', () => {
  const res = (is_visible, extra = {}) => ({ id: 'r', center_id: 'songdo', year: 2026, category: '과학고', count: 1, is_visible, ...extra });
  assert.equal(code(run('results', 'INSERT', MANAGER, null, res(true))), '42501');
  assert.equal(code(run('results', 'INSERT', MANAGER, null, res(false))), 'ok');
  assert.equal(code(run('results', 'UPDATE', MANAGER, res(false), { is_visible: true })), '42501');
  assert.equal(code(run('results', 'UPDATE', MANAGER, res(true), { is_visible: false })), 'ok');
  assert.equal(code(run('results', 'UPDATE', MANAGER, res(true), { is_visible: false, count: 2 })), '42501');
  assert.equal(code(run('results', 'DELETE', MANAGER, res(true), null)), '42501');
  assert.equal(code(run('results', 'UPDATE', OWNER, res(false), { is_visible: true })), 'ok');
});

test('RLS(can_manage): 운영실은 다른 센터 줄을 고치거나 지울 수 없고(0줄), 다른 센터로 넣을 수 없다', () => {
  assert.equal(code(run('posts', 'UPDATE', MANAGER, post('draft', { center_id: 'gimpo' }), { title: '고침' })), 'skip');
  assert.equal(code(run('events', 'DELETE', MANAGER, post('draft', { center_id: 'gimpo' }), null)), 'skip');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, post('draft', { center_id: 'gimpo' }))), '42501');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, post('draft', { center_id: null }))), '42501', '통합 글은 원장님만');
  assert.equal(code(run('posts', 'INSERT', OWNER, null, post('draft', { center_id: null }))), 'ok');
});

test('글 틀(review-flow.sql 묶음 B): 만든 뒤 바꿀 수 없음(원장님 포함) · 틀 ↔ 영역 · 틀 자료는 객체', () => {
  const tp = (extra = {}) => post('draft', { type: 'notice', template: 'class_open', template_data: { classes: [] }, ...extra });
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, tp())), 'ok');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, tp({ type: 'story' }))), '23514', 'class_open 은 공지사항만');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, tp({ template: 'study_note', type: 'story' }))), 'ok');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, tp({ template_data: [1] }))), '23514', '틀 자료는 객체');
  for (const admin of [MANAGER, OWNER]) {
    assert.equal(code(run('posts', 'UPDATE', admin, tp(), { template: 'general_notice' })), '42501', '틀 바꾸기');
    assert.equal(code(run('posts', 'UPDATE', admin, post('draft', { type: 'notice' }), { template: 'class_open' })), '42501', '틀 없는 글에 틀 넣기');
    assert.equal(code(run('posts', 'UPDATE', admin, tp(), { template: 'class_open', title: '고침' })), 'ok', '같은 틀 값');
    assert.equal(code(run('posts', 'UPDATE', admin, tp(), { template_data: { classes: [{ name: '반' }] } })), 'ok', '틀 자료는 고칠 수 있다');
  }
  // posts_template_data_check 의 octet_length(template_data::text) <= 200000(review-flow.sql 묶음 B, 2026-12-07 채점 R11)
  assert.equal(jsonbBytes({ a: [1, 2], b: '가' }), '{"a": [1, 2], "b": "가"}'.length + 2, 'jsonb 글자 모양 · UTF-8 바이트');
  const big = (n) => ({ classes: [{ name: 'x'.repeat(n) }] });
  const room = 200000 - jsonbBytes(big(0));
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, tp({ template_data: big(room) }))), 'ok', '딱 200,000바이트는 된다');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, tp({ template_data: big(room + 1) }))), '23514', '200,000바이트를 넘으면 거절');
});

test('소식지: posts_newsletter_check(달 ⇔ 틀, 그 달 1일 · 센터) · 유일 색인 posts_newsletter_month_uq(센터 · 달마다 한 건)', () => {
  const nl = (extra = {}) => post('draft', { type: 'notice', template: 'newsletter', newsletter_month: '2027-05-01', template_data: { month: '2027-05' }, ...extra });
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, nl())), 'ok');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, nl({ newsletter_month: null }))), '23514', '소식지에 달이 없음');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, nl({ newsletter_month: '2027-05-02' }))), '23514', '1일이 아님');
  assert.equal(code(run('posts', 'INSERT', OWNER, null, nl({ center_id: null }))), '23514', '센터 없음');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, post('draft', { template: 'general_notice', type: 'notice', newsletter_month: '2027-05-01' }))), '23514', '소식지가 아닌 글에 달');
  const rows = [{ id: 9, template: 'newsletter', center_id: 'songdo', newsletter_month: '2027-05-01' }];
  assert.equal(newsletterClash(rows, nl(), null)?.code, '23505', '같은 센터 · 같은 달');
  assert.equal(newsletterClash(rows, nl({ center_id: 'cheongna' }), null), null, '다른 센터');
  assert.equal(newsletterClash(rows, nl({ newsletter_month: '2027-06-01' }), null), null, '다른 달');
  assert.equal(newsletterClash(rows, nl(), 9), null, '자기 자신은 고치기');
  assert.equal(newsletterClash(rows, post('draft', { template: 'general_notice' }), null), null);
});

// ── 5단계(supabase/event-notice.sql): 5B 마감 · 5C 짝 · 5D 함수 ─────────────────────
import { pairCheck, rpcCall } from './db-rules.mjs';

const MGR = { id: 'm1', role: 'manager', center_id: 'songdo' };
const OWN = { id: 'o1', role: 'owner', center_id: null };
const ev = (status, extra = {}) => ({ id: 'ev-a', center_id: 'songdo', kind: 'briefing', title: '가짜 설명회', event_at: '2099-01-16T01:30:00Z', ends_at: null, apply_until: null, location: null, target: null, capacity: 20, status, is_visible: status === 'published', is_closed: false, closed_at: null, closed_by: null, published_at: status === 'published' ? NOW : null, updated_at: 'u0', ...extra });
const np = (status, extra = {}) => ({ id: 801, type: 'notice', center_id: 'songdo', title: '가짜 설명회', body: '본문', template: 'event_notice', template_data: { topics: [] }, event_id: 'ev-a', status, published_at: null, updated_at: 'p0', ...extra });
const tbl = (status) => ({ posts: [np(status)], events: [ev(status)] });
const call = (fn, args, admin, tables) => rpcCall({ fn, args, admin, tables, now: NOW });

test('5B 마감: 운영실은 공개 · 확인 대기 일정의 is_closed 만 바꿀 수 있고(마감 기록은 트리거), 내용 고치기는 거절 · 자동 마감 없음', () => {
  for (const st of ['published', 'pending']) {
    const r = dbWrite({ table: 'events', op: 'UPDATE', admin: MGR, old: ev(st), values: { is_closed: true, closed_by: 'someone' }, now: NOW });
    assert.equal(code(r), 'ok', st);
    assert.equal(r.row.status, st);
    assert.equal(r.row.closed_at, NOW);
    assert.equal(r.row.closed_by, 'm1', '화면이 보낸 closed_by 는 버린다');
    assert.equal(code(dbWrite({ table: 'events', op: 'UPDATE', admin: MGR, old: ev(st), values: { title: '고침' }, now: NOW })), '42501', `${st} 고치기`);
    assert.equal(code(dbWrite({ table: 'events', op: 'UPDATE', admin: MGR, old: ev(st), values: { is_closed: true, title: '고침' }, now: NOW })), '42501', `${st} 마감하며 고치기`);
  }
  const open = dbWrite({ table: 'events', op: 'UPDATE', admin: MGR, old: ev('published', { is_closed: true, closed_at: NOW, closed_by: 'm1' }), values: { is_closed: false }, now: NOW });
  assert.equal(open.row.closed_at, null);
  // 정원(20)을 넘는 신청 수는 일정 줄을 바꾸지 않는다 — 마감은 누를 때만
  assert.equal(ev('published').is_closed, false);
  // 제약(5A)
  assert.equal(code(dbWrite({ table: 'events', op: 'UPDATE', admin: OWN, old: ev('draft'), values: { apply_until: '2099-01-17T00:00:00Z' }, now: NOW })), '23514');
  assert.equal(code(dbWrite({ table: 'events', op: 'UPDATE', admin: OWN, old: ev('draft'), values: { ends_at: '2099-01-16T01:00:00Z' }, now: NOW })), '23514');
  assert.equal(code(dbWrite({ table: 'events', op: 'UPDATE', admin: OWN, old: ev('draft'), values: { capacity: 0 }, now: NOW })), '23514');
});

test('5C 짝: 한쪽만 상태가 다르면 거절 · 센터가 다르면 거절 · 안내 글만 지우기 거절', () => {
  assert.equal(pairCheck([np('published')], [ev('draft')])?.code, '23514');
  assert.equal(pairCheck([np('draft', { center_id: 'cheongna' })], [ev('draft')])?.message, '안내 글과 일정의 센터가 다릅니다.');
  assert.equal(pairCheck([], [ev('draft')], [np('draft')])?.code, '23503');
  assert.equal(pairCheck([np('pending')], [ev('pending')]), null);
});

test('5D 함수: 운영실은 만들기에서 공개 불가 · 확인 요청은 두 줄 함께 · 공개는 원장님만 · 사유 없는 돌려보내기 거절 · 읽은 뒤 바뀌면 아무것도 안 바꿈', () => {
  const t0 = { posts: [], events: [] };
  const pub = call('event_notice_create', { p_event: { center_id: 'songdo', title: '가', event_at: '2099-01-16T01:30:00Z' }, p_post: { title: '가', body: '본문' }, p_status: 'published' }, MGR, t0);
  assert.equal(pub.error?.code, '42501');
  assert.equal(t0.posts.length + t0.events.length, 0, '거절된 만들기가 줄을 남겼습니다');
  const ok = call('event_notice_create', { p_event: { center_id: 'songdo', title: '가', event_at: '2099-01-16T01:30:00Z' }, p_post: { title: '가', body: '본문' }, p_status: 'pending' }, MGR, t0);
  assert.equal(typeof ok.data, 'number');
  assert.deepEqual([t0.posts[0].status, t0.events[0].status], ['pending', 'pending']);

  const t1 = tbl('pending');
  assert.equal(call('event_notice_set_status', { p_post: 801, p_action: 'publish' }, MGR, t1).error?.code, '42501', '운영실 공개');
  assert.equal(call('event_notice_set_status', { p_post: 801, p_action: 'return', p_reason: '' }, OWN, t1).error?.code, '23514', '사유 없는 돌려보내기');
  assert.equal(call('event_notice_set_status', { p_post: 801, p_action: 'publish', p_post_updated_at: 'p0', p_event_updated_at: 'stale' }, OWN, t1).error?.code, 'P0001');
  assert.deepEqual([t1.posts[0].status, t1.events[0].status], ['pending', 'pending'], '실패한 함수가 한쪽을 바꿨습니다');
  assert.equal(call('event_notice_set_status', { p_post: 801, p_action: 'publish', p_post_updated_at: 'p0', p_event_updated_at: 'u0' }, OWN, t1).error, undefined);
  assert.deepEqual([t1.posts[0].status, t1.events[0].status], ['published', 'published']);

  const t2 = { ...tbl('published'), inquiries: [{ event_id: 'ev-a', center_id: 'songdo' }] };
  assert.equal(call('event_notice_delete', { p_post: 801 }, OWN, t2).error?.code, '23503');
  assert.equal(call('event_notice_delete', { p_post: 801 }, OWN, tbl('published')).error, undefined);
});

// ── 채점 stage5 다음 재작업 8: 정원 정수 · 글 제목 길이 · inquiries_event_guard 를 실제 SQL 과 맞춤 ─────────────────
import { readFileSync } from 'node:fs';
import { inquiryInsertCheck } from './db-rules.mjs';

const SQL = readFileSync(new URL('../../../../supabase/event-notice.sql', import.meta.url), 'utf8');
const POSTS_SQL = readFileSync(new URL('../../../../supabase/posts.sql', import.meta.url), 'utf8');

test('정원 int: 소수는 형변환 거절(22P02) · 범위 밖은 events_capacity_chk(23514) · 정수 글자는 통과', () => {
  assert.match(SQL, /nullif\(p_event->>'capacity', ''\)::int/, 'event_notice_create 가 정원을 ::int 로 바꾸는지(근거) — SQL 이 바뀌면 가짜 규칙도 다시 본다');
  const upd = (capacity) => dbWrite({ table: 'events', op: 'UPDATE', admin: OWN, old: ev('draft'), values: { capacity }, now: NOW });
  assert.equal(code(upd(12.5)), '22P02');
  assert.match(upd(12.5).error.message, /invalid input syntax for type integer/);
  assert.equal(code(upd(10001)), '23514');
  assert.equal(code(upd(30)), 'ok');
  assert.equal(code(upd(null)), 'ok');
  const t = { posts: [], events: [] };
  const made = call('event_notice_create', { p_event: { center_id: 'songdo', title: '가', event_at: '2099-01-16T01:30:00Z', capacity: '7.5' }, p_post: { title: '가', body: '본문' }, p_status: 'draft' }, MGR, t);
  assert.equal(made.error?.code, '22P02');
  assert.equal(t.events.length + t.posts.length, 0, '거절된 만들기가 줄을 남겼습니다');
});

test('글 제목 1~200자(posts.sql 열 제약 posts_title_check) — 글자 수는 코드 포인트(char_length)', () => {
  assert.match(POSTS_SQL, /title\s+text not null check \(char_length\(title\) between 1 and 200\)/);
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, post('draft', { title: '' }))), '23514');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, post('draft', { title: '가'.repeat(201) }))), '23514');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, post('draft', { title: '😀'.repeat(200) }))), 'ok', '이모지 200개는 char_length 200');
  assert.equal(code(run('posts', 'INSERT', MANAGER, null, post('draft', { title: null }))), '23502');
  assert.equal(code(run('posts', 'UPDATE', MANAGER, post('draft'), { title: '가'.repeat(201) })), '23514');
  // 설명회 짝 만들기도 같은 제약
  const t = { posts: [], events: [] };
  assert.equal(call('event_notice_create', { p_event: { center_id: 'songdo', title: '가', event_at: '2099-01-16T01:30:00Z' }, p_post: { title: '가'.repeat(201), body: '본문' }, p_status: 'draft' }, MGR, t).error?.code, '23514');
  assert.equal(t.events.length, 0, '글 제목 거절 때 일정도 남지 않는다(한 거래)');
});

test('inquiries_event_guard(5E) · inquiries_event_kind_check: 비공개 · 다른 센터 · 마감 · 신청 기간 지남 거절, 문구는 SQL 과 글자 그대로', () => {
  const evs = [
    ev('published', { id: 'open', apply_until: '2099-01-15T14:59:00Z' }),
    ev('published', { id: 'hub', center_id: null }),
    ev('draft', { id: 'draft' }),
    ev('published', { id: 'closed', is_closed: true }),
    ev('published', { id: 'late', event_at: '2026-12-06T10:00:00Z', apply_until: '2026-12-06T08:59:59Z' }),
    ev('published', { id: 'nountil', event_at: '2026-12-06T09:00:00Z' }),
  ];
  const ask = (event_id, center_id = 'songdo', kind = 'event') => inquiryInsertCheck(evs, { kind, event_id, center_id }, NOW);
  assert.equal(ask('open'), null);
  assert.equal(ask('hub', 'cheongna'), null, '통합 일정은 어느 센터든');
  const cases = [
    [ask('draft'), '신청할 수 없는 설명회입니다.'],
    [ask('nope'), '신청할 수 없는 설명회입니다.'],
    [ask('open', 'cheongna'), '고른 센터의 설명회가 아닙니다.'],
    [ask('closed'), '신청이 마감된 설명회입니다.'],
    [ask('late'), '신청 기간이 끝난 설명회입니다.'],
    [ask('nountil'), '신청 기간이 끝난 설명회입니다.'],
  ];
  for (const [r, message] of cases) {
    assert.deepEqual(r, { code: '42501', message });
    assert.ok(SQL.includes(`raise exception '${message}' using errcode = '42501'`), `SQL 에 같은 문구가 없습니다: ${message}`);
  }
  assert.equal(ask(null, 'songdo', 'event')?.code, '23514', '설명회 신청인데 일정 없음');
  assert.equal(ask('open', 'songdo', 'test')?.code, '23514', '다른 종류에 일정');
  assert.equal(ask(null, 'songdo', 'test'), null);
});

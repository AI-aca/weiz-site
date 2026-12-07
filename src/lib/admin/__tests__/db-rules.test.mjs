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

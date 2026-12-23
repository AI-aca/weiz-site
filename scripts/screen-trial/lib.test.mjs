/**
 * 화면 단추 시험 도구 규칙(lib.mjs) — 인자 · 장부 · 요청 판정 · 가리기 · 보고서. 브라우저 · 네트워크 없음.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from './lib.mjs';

const OK_NOTE = '원장님 2026-12-23 화면 단추 실제 시험 1판 승인';

test('인자: 실제 판은 --live · WEIZ_TRIAL_LIVE=yes · --approval 셋이 다 있어야 한다', () => {
  assert.equal(L.parseArgs([], {}).live, false);
  assert.throws(() => L.parseArgs(['--live', '--approval', OK_NOTE], {}), /WEIZ_TRIAL_LIVE=yes/);
  assert.throws(() => L.parseArgs(['--live'], { WEIZ_TRIAL_LIVE: 'yes' }), /--approval/);
  assert.throws(() => L.parseArgs(['--live', '--approval', 'x'], { WEIZ_TRIAL_LIVE: 'yes' }), /8~300자/);
  assert.throws(() => L.parseArgs(['--approval', OK_NOTE], { WEIZ_TRIAL_LIVE: 'yes' }), /실제 판\(--live\)에서만/);
  assert.throws(() => L.parseArgs(['--live', '--approval', OK_NOTE, '--slow', '60'], { WEIZ_TRIAL_LIVE: 'yes' }), /가짜 판에서만/);
  const o = L.parseArgs(['--live', '--approval', OK_NOTE, '--only', 'c'], { WEIZ_TRIAL_LIVE: 'yes' });
  assert.deepEqual([o.live, o.approval, o.only], [true, OK_NOTE, ['c']]);
  assert.throws(() => L.parseArgs(['--only', 'd'], {}), /--only/);
  assert.equal(L.parseArgs(['--slow', '60'], {}).slowMs, 60_000);
});

test('장부: 흐름마다 1번 · 한 판 3번 · 누적 멈춤 값, 예약 뒤 잰 값으로 고침(모르면 상한 그대로)', () => {
  const ledger = { spent: 0, runs: [] };
  const run = { calls: 0, flows: {} };
  for (const f of ['a', 'b', 'c']) {
    assert.equal(L.mayCall(run, ledger, f).ok, true, f);
    L.reserve(run, ledger, f);
  }
  assert.equal(run.calls, 3);
  assert.ok(Math.abs(ledger.spent - 0.32) < 1e-9);
  assert.match(L.mayCall(run, ledger, 'a').why, /한 판 3번/);
  assert.match(L.mayCall({ calls: 1, flows: { c: 1 } }, ledger, 'c').why, /흐름 c 는 1번만/);
  L.settle(ledger, 'c', 0.01);
  assert.ok(Math.abs(ledger.spent - 0.2) < 1e-9);
  L.settle(ledger, 'b', null);
  assert.ok(Math.abs(ledger.spent - 0.2) < 1e-9, '잰 값이 없으면 상한 그대로');
  assert.match(L.mayCall({ calls: 0, flows: {} }, { spent: 1.9 }, 'c').why, /\$2 를 넘음/);
  assert.equal(L.mayCall({ calls: 0, flows: {} }, { spent: NaN }, 'c').ok, false);
  assert.throws(() => L.checkLedger({ spent: -1, runs: [] }));
  assert.throws(() => L.checkLedger({ spent: 0, runs: [{ calls: 'x' }] }));
});

test('요청 종류: 판 확인(빈 본문)은 AI 아님, 자료 읽기 · 글 만들기 · 그림은 AI, 그 밖 함수는 막을 것', () => {
  assert.equal(L.fnKind('ai-extract', {}), 'probe');
  assert.equal(L.fnKind('ai-extract', { source: 'image' }), 'ai');
  assert.equal(L.fnKind('ai-write', {}), 'ai');
  assert.equal(L.fnKind('ai-image', {}), 'ai');
  assert.equal(L.fnKind('invite-admin', { action: 'x' }), 'other');
});

test('DB 쓰기: 송도 · 임시저장 · "[시험]" 제목만 — 공개 · 확인 요청 · 다른 센터 · 지우기 · 다른 표는 막음', () => {
  const now = new Date('2026-12-23T03:00:00Z');
  const W = (table, method, body, search = '', made = new Set()) => L.checkWrite({ table, method, body, search, made, now });
  assert.equal(L.trialMonth(now), '2027-12');
  assert.equal(W('posts', 'POST', { status: 'draft', center_id: 'songdo', title: '[시험] 공지' }).ok, true);
  assert.match(W('posts', 'POST', { status: 'published', center_id: 'songdo', title: '[시험] 공지' }).why, /임시저장만/);
  assert.match(W('posts', 'POST', { status: 'pending', center_id: 'songdo', title: '[시험] 공지' }).why, /임시저장만/);
  assert.match(W('posts', 'POST', { status: 'draft', center_id: 'cheongna', title: '[시험] 공지' }).why, /songdo 만/);
  assert.match(W('posts', 'POST', { status: 'draft', center_id: 'songdo', title: '겨울 공지' }).why, /\[시험\]/);
  // 소식지: 제목 칸이 없어 머리를 붙여 보낸다 · 달은 시험 달만
  const nl = W('posts', 'POST', { status: 'draft', center_id: 'songdo', template: 'newsletter', title: '2027년 12월 소식지', newsletter_month: '2027-12-01' });
  assert.equal(nl.body.title, '[시험] 2027년 12월 소식지');
  assert.match(W('posts', 'POST', { status: 'draft', center_id: 'songdo', template: 'newsletter', title: 'x', newsletter_month: '2027-02-01' }).why, /시험 달 2027-12-01 만/);
  // 고치기 · 원본 기록은 이 판이 만든 글만
  const made = new Set(['501']);
  assert.equal(W('posts', 'PATCH', { status: 'draft', title: '[시험] 고침' }, '?id=eq.501', made).ok, true);
  assert.match(W('posts', 'PATCH', { status: 'draft' }, '?id=eq.77', made).why, /만들지 않은 글/);
  assert.match(W('posts', 'PATCH', { status: 'pending' }, '?id=eq.501', made).why, /임시저장만/);
  assert.match(W('posts', 'DELETE', null, '?id=eq.501', made).why, /막음/);
  assert.equal(W('post_sources', 'POST', { post_id: 501 }, '', made).ok, true);
  assert.equal(W('post_sources', 'POST', { post_id: 9 }, '', made).ok, false);
  // DB 함수: 설명회 안내 만들기만(임시저장 · 송도 · "[시험]"), 읽기 함수는 보냄, 나머지 막음
  const ev = (o = {}) => ({ p_status: 'draft', p_post: { center_id: 'songdo', title: '[시험] 특강' }, p_event: { center_id: 'songdo' }, ...o });
  assert.equal(W('rpc/event_notice_create', 'POST', ev()).ok, true);
  assert.match(W('rpc/event_notice_create', 'POST', ev({ p_status: 'published' })).why, /임시저장만/);
  assert.match(W('rpc/event_notice_create', 'POST', ev({ p_event: { center_id: 'gimpo' } })).why, /songdo 만/);
  assert.match(W('rpc/event_notice_set_status', 'POST', { p_action: 'publish' }).why, /부르지 않음/);
  assert.equal(W('rpc/media_referenced', 'POST', {}).ok, true);
  assert.match(W('inquiries', 'POST', {}).why, /쓰지 않는 표/);
  assert.equal(W('posts', 'GET', null).ok, true);
});

test('가리기: 계정 · 암호 · 토큰 · 키 값과 토큰 모양 글자를 지우고, 오류는 첫 줄만', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.c2lnbmF0dXJlX3ZhbHVl';
  const s = L.scrub(`trial@example.test pw=Secr3t! Bearer ${jwt} {"access_token":"abc123456789","refresh_token":"zzzz9999"} apikey=sb_publishable_xyz`, ['trial@example.test', 'Secr3t!']);
  for (const leak of ['trial@example.test', 'Secr3t!', jwt, 'abc123456789', 'zzzz9999', 'sb_publishable_xyz']) assert.ok(!s.includes(leak), `${leak} 남음: ${s}`);
  assert.equal(L.firstLine(new Error(`로그인 실패 trial@example.test\n본문 ${jwt}`), ['trial@example.test']), '로그인 실패 [가림]');
  assert.equal(L.scrub('3층 세미나실', ['abc']), '3층 세미나실', '짧은 값은 지우지 않음');
});

test('보고서: 흐름마다 결과 · 걸음(누른 것 · 시각 · 캡처) · 요청(시작 · 끝 · HTTP) · 보인 글', () => {
  const t = L.reportText({
    mode: 'fake', at: '2026-12-23T00:00:00Z', approval: null, slowMs: 60_000, calls: 1, spent: 0.13, stopped: null, blocked: ['c: 서버 함수 x'],
    flows: [{ flow: 'c', title: '일반 공지', outcome: '끝까지 감(임시저장)', error: '', shown: '결과 passed', text: '본문', draft: { id: '1', title: '[시험] 공지' },
      steps: [{ what: '[AI 로 글 만들기]', at: '2026-12-23T00:00:01Z', shot: 'c-01.png' }], requests: [{ name: 'ai-write', start: 's', end: 'e', ms: 60_100, status: 200, note: 'ok', cut: null }, { name: 'ai-extract', start: 's', end: 'e', ms: 15_000, status: 200, note: 'ok', cut: 10_002 }] }],
  });
  for (const want of ['가짜 응답 늦춤: 60초', '| ai-write | s | e | 60.1 | 200 | ok |', 'c-01.png', '임시저장: 글 1 · [시험] 공지', '## 막은 요청', '| ai-extract | s | e | 15.0 | 200 | ok · **화면이 10.0초에 먼저 끊음** |']) assert.ok(t.includes(want), want);
});

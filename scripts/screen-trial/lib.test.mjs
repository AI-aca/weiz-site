/**
 * 화면 단추 시험 도구 규칙(lib.mjs) — 인자 · 장부 · 요청 판정 · 가리기 · 보고서. 브라우저 · 네트워크 없음.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from './lib.mjs';
import { waitAi } from './flows.mjs';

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

test('진행 표시 11초는 AI 요청이 나간 때부터 센다 — 보내기 전 그림 준비가 11초를 넘겨도 한 번만 적는다(GitHub 2026-12-26, 준비 11.1초)', async () => {
  // 가짜 화면: 0 ~ 14초 그림 준비(진행 표시는 이미 보임) → 고르기 → 20초에 AI 요청 → 35초에 결과
  let now = 1_000_000;
  const start = now;
  const real = Date.now;
  Date.now = () => now;
  const rec = { requests: [{ name: 'ai-extract(판 확인)', start: new Date(now).toISOString(), end: null }], progress: [], step: async () => {} };
  const shows = { ask: () => now - start >= 14_000 && now - start < 20_000, done: () => now - start >= 35_000, error: () => false, progress: () => true };
  const page = {
    locator: (name) => {
      const loc = { count: async () => 1, first: () => loc, isVisible: async () => shows[name](), innerText: async () => (rec.requests.length > 1 ? '자료를 읽는 중입니다(최대 2분).' : '그림을 준비하는 중입니다.') };
      return loc;
    },
    waitForTimeout: async (ms) => void (now += ms),
  };
  const wait = { progress: 'progress', done: 'done', error: 'error', label: '읽는 중' };
  try {
    assert.equal(await waitAi({ page, secrets: [] }, rec, { ...wait, ask: 'ask' }), 'ask');
    now = start + 20_000;
    rec.requests.push({ name: 'ai-extract', start: new Date(now).toISOString(), end: null });
    assert.equal(await waitAi({ page, secrets: [] }, rec, wait), 'result');
  } finally {
    Date.now = real;
  }
  assert.deepEqual(rec.progress.map((p) => [p.at, p.shown, p.text]), [[11_000, true, '자료를 읽는 중입니다(최대 2분).']]);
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

test('요청 종류: 판 확인(빈 본문)은 AI 아님, 자료 읽기 · 글 만들기는 AI, 그 밖 함수는 막을 것', () => {
  assert.equal(L.fnKind('ai-extract', {}), 'probe');
  assert.equal(L.fnKind('ai-extract', { source: 'image' }), 'ai');
  assert.equal(L.fnKind('ai-write', {}), 'ai');
  assert.equal(L.fnKind('invite-admin', { action: 'x' }), 'other');
});

test('허락한 것만 통과(PR 329 채점 −2): 세 흐름이 내는 요청은 지나가고, 목록 밖(끼워 넣기 · graphql · 로그인 바꾸기 · 남의 줄 · 다른 함수 · 다른 표)은 막는다', () => {
  assert.equal(typeof L.checkRequest, 'function', 'checkRequest 없음');
  const made = new Set(['501']);
  const R = (method, url, body = null, prefer = '') => {
    const u = new URL(url, 'https://x.supabase.co');
    return L.checkRequest({ method, path: u.pathname, search: u.search, prefer, body, made });
  };
  const draft = { status: 'draft', center_id: 'songdo', title: '[시험] 공지' };
  // 소식지: 자료의 달 그대로 · 일정이 모두 그 달 안(달 밖 일정이 있으면 방문자 화면이 본문을 빼 빈 글이 된다 — 12-23 글 128)
  const nl = (month, start, end = '') => ({ ...draft, template: 'newsletter', newsletter_month: `${month}-01`, template_data: { month, events: [{ start, end }] } });
  const feb = nl('2027-02', '2027-02-09', '2027-02-11');
  assert.equal(R('POST', '/rest/v1/posts?select=*', feb).ok, true, `자료에서 읽은 달의 소식지를 막음: ${R('POST', '/rest/v1/posts?select=*', feb).why}`);
  assert.equal(R('PATCH', '/rest/v1/posts?id=eq.501', feb).ok, true);
  // 세 흐름이 실제로 내는 요청(가짜 판 요청 기록 12-23)
  for (const [m, u, b, pf] of [
    ['GET', '/rest/v1/admins?select=*&id=eq.u'],
    ['GET', '/rest/v1/admin_centers?select=center_id&admin_id=eq.u'],
    ['GET', '/rest/v1/ai_limits?select=*&id=eq.1'],
    ['GET', '/rest/v1/ai_runs?select=id&user_id=eq.u&order=created_at.desc&limit=1'],
    ['GET', '/rest/v1/centers?select=*&order=sort_order'],
    ['GET', '/rest/v1/events?select=id&limit=1'],
    ['HEAD', '/rest/v1/posts?select=id'],
    ['GET', '/rest/v1/posts?select=id&template=eq.newsletter&center_id=eq.songdo&newsletter_month=eq.2027-12-01'],
    ['POST', '/rest/v1/posts?select=*', draft, 'return=representation'],
    ['POST', '/rest/v1/post_sources?on_conflict=post_id', { post_id: 501, input: {} }, 'resolution=merge-duplicates'],
    ['POST', '/rest/v1/rpc/event_notice_create', { p_status: 'draft', p_post: { center_id: 'songdo', title: '[시험] 특강' }, p_event: { center_id: 'songdo' } }],
    ['POST', '/functions/v1/ai-extract', {}],
    ['POST', '/functions/v1/ai-write', {}],
    ['GET', '/auth/v1/user'],
    ['POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: 'x' }],
    ['GET', '/storage/v1/object/public/media/songdo/a.webp'],
    ['PATCH', '/rest/v1/posts?id=eq.501&updated_at=eq.2026-12-23T00:00:00Z&select=*', { status: 'draft', title: '[시험] 고침' }],
  ]) assert.equal(R(m, u, b, pf).ok, true, `${m} ${u}: ${R(m, u, b, pf).why}`);
  assert.equal(R('POST', '/functions/v1/ai-write', {}).kind, 'fn');
  // 채점 gatebreak ①~④ · W1 과 이웃
  for (const [m, u, b, pf, why] of [
    ['POST', '/rest/v1/posts?select=*', { ...draft, id: 42 }, 'resolution=merge-duplicates', /끼워 넣기/],
    ['POST', '/rest/v1/posts?on_conflict=id', { ...draft, id: 42 }, '', /select 만/],
    ['POST', '/rest/v1/posts?select=*', { ...draft, id: 42 }, 'return=representation', /글 번호\(id\)/],
    ['POST', '/graphql/v1', { query: 'mutation' }, '', /목록 밖 길/],
    ['PUT', '/auth/v1/user', { email: 'x@y' }, '', /로그인 PUT/],
    ['POST', '/auth/v1/logout', null, '', /로그인 POST/],
    ['POST', '/auth/v1/token?grant_type=password', {}, '', /로그인 POST/],
    ['PATCH', '/rest/v1/posts?id=eq.501', { newsletter_month: '2026-12-01' }, '', /자료의 달\(없음\)과 다름/],
    ['PATCH', '/rest/v1/posts?id=eq.501', nl('2027-12', '2027-02-09'), '', /2027-12 밖의 일정/],
    ['PATCH', '/rest/v1/posts?id=eq.42', { status: 'draft' }, '', /만들지 않은 글/],
    ['PATCH', '/rest/v1/posts?id=in.(501,42)', { status: 'draft' }, '', /만들지 않은 글/],
    ['PATCH', '/rest/v1/posts?id=eq.501&or=(id.eq.42)', { status: 'draft' }, '', /eq\. · is\. 만/],
    ['PATCH', '/rest/v1/posts?center_id=eq.songdo', { status: 'draft' }, '', /만들지 않은 글/],
    ['PATCH', '/rest/v1/posts?id=eq.501', { status: 'pending' }, '', /임시저장만/],
    ['PATCH', '/rest/v1/posts?id=eq.501', { id: 42 }, '', /글 번호 바꾸기/],
    ['DELETE', '/rest/v1/posts?id=eq.501', null, '', /목록 밖/],
    ['PUT', '/rest/v1/posts?id=eq.501', draft, '', /목록 밖/],
    ['POST', '/rest/v1/posts?select=*', { ...draft, status: 'published' }, '', /임시저장만/],
    ['POST', '/rest/v1/posts?select=*', { ...draft, center_id: 'cheongna' }, '', /songdo 만/],
    ['POST', '/rest/v1/posts?select=*', { ...draft, title: '겨울 공지' }, '', /\[시험\]/],
    ['POST', '/rest/v1/posts?select=*', [draft, draft], '', /여러 줄/],
    ['POST', '/rest/v1/posts?select=*', nl('2027-12', '2027-02-09'), '', /2027-12 밖의 일정/],
    ['POST', '/rest/v1/posts?select=*', nl('2027-02', '2027-02-27', '2027-03-02'), '', /2027-02 밖의 일정/],
    ['POST', '/rest/v1/posts?select=*', { ...feb, newsletter_month: '2027-12-01' }, '', /자료의 달\(2027-02\)과 다름/],
    ['POST', '/rest/v1/post_sources?on_conflict=post_id', { post_id: 42 }, 'resolution=merge-duplicates', /만들지 않은 글/],
    ['POST', '/rest/v1/post_sources?on_conflict=id', { post_id: 501 }, 'resolution=merge-duplicates', /끼워 넣기/],
    ['DELETE', '/rest/v1/post_sources?post_id=eq.501', null, '', /목록 밖/],
    ['POST', '/rest/v1/inquiries', {}, '', /목록 밖/],
    ['GET', '/rest/v1/inquiries?select=*', null, '', /목록 밖 표/],
    ['POST', '/rest/v1/rpc/event_notice_set_status', { p_action: 'publish' }, '', /부르지 않음/],
    ['POST', '/rest/v1/rpc/event_notice_create', { p_status: 'published', p_post: { center_id: 'songdo', title: '[시험] x' }, p_event: { center_id: 'songdo' } }, '', /임시저장만/],
    ['POST', '/rest/v1/RPC/event_notice_create', {}, '', /목록 밖 길/],
    ['POST', '/functions/v1/ai-image', {}, '', /목록 밖/],
    ['POST', '/functions/v1/invite-admin', {}, '', /목록 밖/],
    ['GET', '/functions/v1/ai-write', null, '', /목록 밖/],
    ['POST', '/storage/v1/object/media/songdo/a.webp', null, '', /공개 읽기만/],
    ['DELETE', '/storage/v1/object/media', null, '', /공개 읽기만/],
  ]) {
    const r = R(m, u, b, pf);
    assert.equal(r.ok, false, `${m} ${u} 가 지나감`);
    assert.match(r.why, why, `${m} ${u}: ${r.why}`);
  }
  // 소식지: 제목 칸이 없어 머리를 붙여 보낸다
  assert.equal(R('POST', '/rest/v1/posts?select=*', { ...feb, title: '2027년 2월 소식지' }).body.title, '[시험] 2027년 2월 소식지');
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

test('서버가 비운 칸(blankedOf): 칸 · 까닭 · 근거 글(80자 · 가림) · 기호 번호 — 응답에 blanked 가 없거나 모양이 다르면 빈 목록', () => {
  assert.equal(typeof L.blankedOf, 'function', 'blankedOf 없음');
  assert.deepEqual(L.blankedOf(null), []);
  assert.deepEqual(L.blankedOf({ ok: false, reason: 'error' }), []);
  const long = `대상: ${'가'.repeat(90)}`;
  const json = {
    run_id: 7,
    blanked: [{ where: 'facts.event.target', problem: 'mismatch' }, { where: 'facts.dates.0.date', problem: 'unreadable' }, { where: 'facts.event.place', problem: 'too_long' }, { where: 'title', problem: 'privacy' }],
    extracted: { facts: { event: { target: { value: '', quote: '대상: 초5 ～ 중1', problem: 'mismatch' }, place: { value: '', quote: long } }, dates: [{ date: { value: '', quote: '날짜: 1월 9일 token=abcd1234efgh' } }] } },
  };
  const got = L.blankedOf(json, ['abcd1234efgh']);
  assert.deepEqual(got[0], { where: 'facts.event.target', problem: 'mismatch', quote: '대상: 초5 ～ 중1', marks: [': U+003A', '～ U+FF5E'] });
  assert.equal(got[1].quote, '날짜: 1월 9일 token=[가림]');
  assert.equal([...got[2].quote].length, 81);
  assert.ok(got[2].quote.endsWith('…'));
  assert.deepEqual(got[3], { where: 'title', problem: 'privacy', quote: '', marks: [] });
  const t = L.reportText({ mode: 'live', at: 'x', calls: 1, spent: 0, blocked: [], flows: [{ flow: 'b', title: 't', outcome: 'o', error: '', shown: '', steps: [], requests: [{ name: 'ai-extract', start: 's', end: 'e', ms: 1, status: 200, note: 'ok', cut: null, run_id: 7, blanked: got.slice(0, 1) }] }] });
  assert.ok(t.includes('- ai-extract(run_id 7) · facts.event.target: mismatch · 근거 글 "대상: 초5 ～ 중1" · 기호 : U+003A, ～ U+FF5E'), t);
});

test('가림 순서(PR 333 채점 −1): 먼저 가리고 그다음 자른다 — 자르는 자리에 걸친 JWT · 비밀 값 · 메일 · 전화도 앞부분이 남지 않음', () => {
  assert.equal(typeof L.clip, 'function', 'clip 없음');
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXZhbHVlLWhlcmU';
  const secret = 'sk_live_9f8e7d6c5b4a';
  for (const [name, leak, secrets] of [['JWT', jwt, []], ['비밀 값', secret, [secret]], ['메일', 'parent.kim@example.com', []], ['전화', '010-1234-5678', []]]) {
    // 자르는 자리(80자)가 값 가운데에 오게
    const quote = `${'가'.repeat(70)} ${leak} 끝`;
    const [b] = L.blankedOf({ blanked: [{ where: 'facts.event.place', problem: 'too_long' }], extracted: { facts: { event: { place: { value: '', quote } } } } }, secrets);
    for (const n of [6, 12, 20]) assert.ok(!b.quote.includes(leak.slice(0, n)), `${name}: 앞 ${n}자가 남음 — ${b.quote}`);
    assert.ok([...b.quote].length <= 81, b.quote);
    const line = L.firstLine(new Error(`${'x'.repeat(190)} ${leak} 뒤`), secrets);
    for (const n of [6, 9]) assert.ok(!line.includes(leak.slice(0, n)), `${name} firstLine: 앞 ${n}자가 남음 — ${line}`);
  }
  assert.equal(L.scrub('문의 032-123-4567 · 010 9876 5432 · mom@ex.co.kr'), '문의 [전화] · [전화] · [메일]');
  // 날짜 · 시각 · 인원 · 금액은 그대로
  const keep = '2027-01-09 오후 2시 14:00 ~ 16:00 · 정원 12명 · 3/2 개강 · 수강료 250,000원 · run 138';
  assert.equal(L.scrub(keep), keep);
  assert.equal(L.clip('가나다라', 2), '가나…');
  assert.equal(L.clip('가나', 2), '가나');
});

test('기호 번호(PR 334 채점 −1): 가림 표시 "[가림]" · "[메일]" · "[전화]" 의 대괄호는 기호로 세지 않고, 가린 값 속 기호도 세지 않는다 — 원문의 가림 밖 기호만', () => {
  const secret = 'sk_live_9f8e7d6c5b4a';
  const quote = `대상: 초5～중1 · token=${secret} · 문의 parent.kim@example.com · 010-1234-5678 · [본관] 2층`;
  const [b] = L.blankedOf({ blanked: [{ where: 'facts.event.target', problem: 'mismatch' }], extracted: { facts: { event: { target: { value: '', quote } } } } }, [secret]);
  assert.ok(b.quote.includes('[가림]') && b.quote.includes('[메일]') && b.quote.includes('[전화]'), b.quote);
  // 원문에 있는 기호: ":" "～" "·" "=" "[" "]"(본관) — 가린 값 속 "_" "@" "." "-" 는 없어야
  assert.deepEqual(b.marks, [': U+003A', '～ U+FF5E', '· U+00B7', '= U+003D', '[ U+005B', '] U+005D']);
  const [c] = L.blankedOf({ blanked: [{ where: 'facts.event.target', problem: 'mismatch' }], extracted: { facts: { event: { target: { value: '', quote: `대상 초5 token=${secret} 끝` } } } } }, [secret]);
  assert.deepEqual(c.marks, ['= U+003D'], '가림 표시의 대괄호가 기호로 섞임');
});

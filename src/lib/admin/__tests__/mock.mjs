/**
 * 관리자 화면 가짜 응답 시험의 공용 도구(실제 DB·보관함에 닿지 않는다).
 * dist 를 미리보기 서버로 띄우고, Supabase 주소로 가는 요청(auth·rest·functions·storage)을 Playwright 가 가로채
 * 가짜 응답을 돌려준다. 로그인 세션도 가짜 토큰을 localStorage 에 넣어 흉내 낸다.
 * 쓰는 곳: admin-mock.e2e.mjs(관리자 화면 전반), editor.e2e.mjs(글쓰기 도구).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AxeBuilder } from '@axe-core/playwright';
import { GUARDED, dbWrite, editRequestRest, eventFk, inquiryInsertCheck, newsletterClash, pairCheck, postViewsRead, rpcCall, tuitionRest } from './db-rules.mjs';
import { resultRest } from '../../../../verify/fake-results.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

let origin = null;

/**
 * 빌드에 들어간 Supabase 주소: 환경변수 PUBLIC_SUPABASE_URL(CI 의 가짜 글 빌드 주소 등), 없으면 .env.
 * 세션 열쇠 이름(sb-{ref}-auth-token)과 가로챌 주소를 맞추는 데만 쓴다. 이 주소로 실제 요청은 가지 않는다(모두 가로챔).
 */
export async function supabaseRef() {
  const fromEnv = process.env.PUBLIC_SUPABASE_URL?.trim();
  const env = fromEnv ? '' : await readFile(path.join(ROOT, '.env'), 'utf8').catch(() => '');
  const url = fromEnv || /^PUBLIC_SUPABASE_URL=(.+)$/m.exec(env)?.[1]?.trim();
  if (!url) throw new Error('PUBLIC_SUPABASE_URL(환경변수 또는 .env)이 없습니다. 이 시험은 Supabase 주소가 들어간 빌드가 필요합니다.');
  origin = new URL(url).origin;
  return new URL(url).hostname.split('.')[0];
}

/** 빌드에 들어간 Supabase 주소의 origin(보관함 공개 주소를 이 사이트 것으로 만들 때). supabaseRef() 뒤에 쓴다. */
export function supabaseOrigin() {
  if (!origin) throw new Error('supabaseRef() 를 먼저 부르세요.');
  return origin;
}

/** 가짜로 답할 Supabase 주소: part(auth · rest · storage · functions)의 요청, 없으면 전부. supabaseRef() 뒤에 쓴다. */
export function api(part) {
  if (!origin) throw new Error('supabaseRef() 를 먼저 부르세요.');
  const prefix = `${origin}/${part ? `${part}/v1/` : ''}`;
  return (url) => url.href.startsWith(prefix);
}

/** 운영체제가 고른 빈 포트 하나(127.0.0.1) */
export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

/** 포트를 아무도 쓰지 않는가: 127.0.0.1 에 잠깐 열어 보고, 그 주소로 답하는 서버도 없어야 한다 */
async function portIsFree(port) {
  const bindable = await new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
  if (!bindable) return false;
  const answered = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) }).then(
    () => true,
    () => false,
  );
  return !answered;
}

/** startPreview 가 띄운 서버들의 주소(serveDist 가 이 주소의 요청만 메모리에서 답한다) */
const previews = new Set();
const DIST = path.join(ROOT, 'dist');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', ico: 'image/x-icon', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8', xml: 'application/xml' };
/** @type {Map<string, Promise<Buffer | null>>} */
const distFiles = new Map();
/**
 * 빌드 결과를 통신 없이 메모리에서 답한다(시험 도구만).
 * 까닭(2026-12-25 잰 값): 이 PC 는 통신을 하는 과정이 통째로 약 10초씩 멈춘다(1ms 시계도 10초 — 화면 · 서버 코드와 무관). 관리자 쪽은 파일 40여 개를 받아서
 * 멈춤이 겹치면 쪽 열기가 90초도 넘겼다(상황1225 ④-2 가 한 번 떨어진 회차와 같은 자리). 기다림을 늘려서는 못 덮는다.
 * 빌드에 있는 파일의 GET 만 답하고 나머지(없는 주소 · 옮김)는 미리보기 서버로 보낸다. 맥락(context)에 걸어 시험이 page.route 로 건 것이 늘 먼저다.
 */
export async function serveDist(context) {
  if (context.__serveDist) return;
  context.__serveDist = true;
  await context.route((url) => previews.has(url.origin), async (route) => {
    const req = route.request();
    const name = decodeURIComponent(new URL(req.url()).pathname);
    const rel = name.endsWith('/') ? `${name}index.html` : name;
    const type = TYPES[path.extname(rel).slice(1)];
    const file = path.join(DIST, rel);
    if (req.method() !== 'GET' || !type || !file.startsWith(DIST + path.sep)) return route.fallback();
    if (!distFiles.has(file)) distFiles.set(file, readFile(file).catch(() => null));
    const body = await distFiles.get(file);
    if (!body) return route.fallback();
    return route.fulfill({ body, headers: { 'content-type': type } });
  });
}

/**
 * dist 를 미리보기 서버로 띄운다. port 를 주지 않으면(0) 빈 포트를 고른다. 돌려주는 child 에 base · port 를 붙인다.
 * 다른 작업공간의 서버가 같은 포트를 쓰고 있으면 그 서버에 붙어 시험하지 않도록, 띄우기 전에 포트가 비었는지 보고(차 있으면 멈춤)
 * 뜬 뒤에도 우리 child 가 살아 있는지 본다(포트를 못 잡고 죽었는데 남의 서버가 답하는 경우를 막음).
 */
export async function startPreview(port = 0) {
  const p = port || (await freePort());
  if (!(await portIsFree(p))) throw new Error(`포트 ${p} 를 다른 서버가 쓰고 있습니다. 다른 포트를 주거나(환경변수) 비워 두세요(빈 포트를 고름).`);
  const base = `http://127.0.0.1:${p}`;
  const child = spawn(
    process.execPath,
    [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(p)],
    { cwd: ROOT, stdio: 'ignore', env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } },
  );
  child.base = base;
  child.port = p;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`미리보기 서버가 멈췄습니다(포트 ${p}, 끝남 코드 ${child.exitCode}).`);
    try {
      if ((await fetch(`${base}/admin/login/`)).ok && child.exitCode === null) {
        previews.add(base);
        return child;
      }
    } catch {
      // 서버가 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill();
  throw new Error('미리보기 서버가 뜨지 않았습니다.');
}

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

export function fakeSession(user) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: user.id, exp, role: 'authenticated', email: user.email })}.sig`;
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: 'fake-refresh',
    user: { id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email, app_metadata: {}, user_metadata: {}, created_at: '2026-11-01T00:00:00Z' },
  };
}

export const CENTERS = [
  { id: 'songdo', name: '송도센터', is_visible: true, sort_order: 1 },
  { id: 'cheongna', name: '청라센터', is_visible: true, sort_order: 2 },
  { id: 'baegot', name: '시흥배곧센터', is_visible: true, sort_order: 3 },
  { id: 'gimpo', name: '김포한강센터', is_visible: true, sort_order: 4 },
  { id: 'sanbon', name: '산본센터', is_visible: true, sort_order: 5 },
];

/**
 * 늦은 서버 함수 응답(2026-12-17): 실제 AI 는 60~100초 걸린다. 연결(src/lib/supabase.ts)이 서버 함수에 공통 10초를 걸어
 * 화면이 10.0초에 끊기던 것을 다시 못 지나가게, 가짜 응답을 10초보다 조금 늦게(12초) 준다 — 시험마다 한 걸음만.
 */
export const SLOW_MS = 12_000;
export const slow = (fn) => async (body) => {
  await new Promise((r) => setTimeout(r, SLOW_MS));
  return fn(body);
};

export const MANAGER = { id: '00000000-0000-0000-0000-00000000000a', name: '테스트 실장', role: 'manager', center_id: 'songdo', email: 'manager@example.test' };
export const OWNER = { id: '00000000-0000-0000-0000-00000000000b', name: '테스트 원장', role: 'owner', center_id: null, email: 'owner@example.test' };

const CORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' };

/**
 * 요청을 가로채 가짜 응답을 돌려주고, 보낸 요청을 기록한다.
 * storage(req, url): 보관함 요청마다 불린다. 값을 돌려주면 그 응답(route.fulfill 인자)을 쓰고, 없으면 성공으로 답한다.
 * 올린 파일은 files 에 { path, type, bytes } 로 남고, 같은 공개 주소로 다시 읽을 수 있다.
 * 쓰기 순서(실제 DB 와 같게):
 *   ① 고치기(PATCH)에 걸린 조건(updated_at 등)이 tables 의 줄과 다르면 0줄(동시에 고치기 검사 — 트리거가 돌지 않음)
 *   ② posts · events · results 는 DB 규칙(./db-rules.mjs: 트리거 전이표 · 내용 그대로 검사 · 사유 필수 · 동의 확인 · RLS)으로
 *      판정한다. 거절이면 실제 DB 와 같은 코드 · 문구로 답하고, 통과면 트리거가 적은 칸까지 반영해 저장한다(지우기는 줄을 뺀다).
 *   ③ reject({ table, method, body, row }): 시험마다 거절을 더할 때. 문구를 돌려주면 그 문구로 거절한다.
 * filterState: 읽기(GET)에 걸린 status · is_visible 조건(eq.)으로 줄을 거른다(확인 대기 목록이 처리 뒤 줄어드는지 시험).
 * keepInserts: 새 줄(POST)을 표에 남긴다(다시 읽기 · 유일 색인 시험). 기본은 남기지 않는다(지금 시험들과 같게).
 * 소식지 유일 색인(posts_newsletter_month_uq)은 표의 다른 줄과 비교해 23505 로 거절한다(db-rules.mjs newsletterClash).
 * 5단계: 짝 규칙(event_pair_check — 한 요청 = 한 거래이므로 쓰기마다 거래 끝 검사)과 외래키(posts.event_id)를 본다.
 *        DB 함수(/rest/v1/rpc/event_notice_* — create · update(5G) · set_status · delete)는 db-rules.mjs rpcCall 이 표에 바로 반영한다
 *        (keepInserts 와 무관 — 함수가 만든 줄은 남는다). 실패하면 표는 그대로(한 거래). missingRpc: 이름을 주면 그 함수가 없는 DB 처럼 404 PGRST202.
 *        읽기: id=in.(…) · event_id=eq./in. 조건으로 거른다.
 * 글 조회수(Item 156, supabase/post-views.sql 묶음 PV): post_views 읽기는 db-rules.mjs postViewsRead(방문자 42501 · RLS · post_id=in. ·
 *        posts!inner 잇기 · 거르기 · 순서 · 줄 수), 함수 increment_post_view 는 rpcCall(anon 만 — 공개 글이면 tables.post_views 를 1 올림).
 * 9단계 합격 실적(result_entries · result_entry_totals · result_settings, rpc result_entries_private): verify/fake-results.mjs 가
 *        로그인한 관리자 기준으로 답한다 — 칸 권한(16칸 밖 · select=* 42501) · RLS · 고른 칸만 · 여러 줄 넣기/공개(id=in.) 한 거래 ·
 *        고친 시각 조건 · 트리거 · 제약. 쓰기는 tables 에 바로 반영된다(keepInserts 와 무관). tables 에 열쇠가 없으면 표 없음(404 PGRST205).
 * oauth: Google 로그인 흉내(Item 149). true 면 admin, 객체({ id, email })면 그 계정이 Google 에서 돌아온다. 처음에는 세션이 없고,
 *        /auth/v1/authorize(signInWithOAuth 가 여는 주소)를 가로채 log.oauth 에 쿼리를 남긴 뒤 redirect_to 로 #access_token=… 을
 *        붙여 돌려보낸다(supabase-js implicit 흐름이 주소에서 세션을 읽음). oauthError({ error, error_description })면 토큰 대신 오류.
 *        로그아웃(/logout)은 log.logouts 에 센다.
 * invite-admin: functions[action](body) 이 본문(HTTP 200), 또는 { http: 상태, body: 본문 } 을 돌려준다(거절 · 보호 응답 흉내).
 * inquiryDelete(admin, row): 예약 지우기(DELETE inquiries, Item 160)를 RLS 가 통과시키는가. 기본은 지금 DB 정책 inq_manage(총괄 관리자 · 자기 센터 관리자),
 *        묶음 ID(supabase/inquiries-delete.sql) 적용 뒤는 (a) => a.role === 'owner'. 막히면 오류 없이 0줄(실제 DB 처럼), 지운 줄은 표에서 뺀다.
 * inquiryHidden: 예약 숨김 칸(묶음 HV supabase/inquiries-hide.sql — hidden_at · hidden_by)이 DB 에 있는가. 기본 true:
 *        목록 조회의 hidden_at=is.null · not.is.null 로 거르고, 고칠 때 시각 · 사람을 DB 처럼 적고(hidden_by = 로그인한 관리자), 센터 관리자가 다른 센터 줄을
 *        고치면 RLS 처럼 오류 없이 0줄. false(묶음 미적용 DB): hidden_at 을 쓰는 조회는 400 42703, HEAD 건수는 400 빈 본문, 고치기는 400 PGRST204.
 * dates: 예약함 찾기 · 기간(Item 166)과 대시보드 이번 달 요약을 시험할 때 켠다. 읽기(GET)에 걸린 날짜 조건(created_at · preferred_date · event_at 의
 *        gte. · lte. · lt. · gt.), kind · status · center_id 의 eq., or=(…)(and( ) · eq · gte · lte · lt · in · is.null)으로 줄을 거른다(./mock.mjs rowsWhere).
 *        읽기 쪽(offset · limit)도 자른다. 기본은 끔 — 지금 시험들(대시보드 이번 주 설명회 등)은 이 조건을 거르지 않는 응답을 기대한다.
 * lost({ method, table, body }): 참이면 서버는 그대로 처리(저장)하고 답만 끊는다(응답 잃음 — 브라우저에는 연결 오류). 'before' 면 처리하지 않고 끊는다(요청이 닿지 않음).
 *        주면 새 줄의 번호는 겹치지 않게 매기고 만든 시각은 지금 시계로 적는다(admin-badnet.e2e.mjs). 화면이 먼저 끊은 요청에 답하다 난 오류는 넘긴다.
 * requestedBy: posts_guard 처럼 → pending 으로 바뀔 때 requested_by 를 로그인한 관리자 id 로 적는다(db-rules.mjs — 기본은 적지 않음).
 */
export async function mock(page, ref, { admin, tables = {}, counts = {}, functions = {}, storage = null, reject = null, filterState = false, keepInserts = false, missingRpc = [], requestedBy = false, inquiryDelete = null, inquiryHidden = true, eventTarget = true, oauth = null, oauthError = null, dates = false, lost = null } = {}) {
  await serveDist(page.context());
  const log = [];
  // 대상 학년 · 재원생 대상 칸(묶음 ET): 'lost' 는 처음엔 있다가 짝 함수가 두 칸을 버린 뒤부터 없는 DB 처럼(저장 뒤 경고 시험)
  let targetGone = eventTarget === false;
  /** 'hold': 칸 확인 요청을 붙잡아 둔다 — log.releaseProbe() 를 부르면 그때 성공으로 답한다(늦은 응답 시험) */
  let heldProbe = null;
  log.releaseProbe = () => heldProbe?.();
  log.probes = 0;
  let tick = 0;
  /** 응답 잃음(lost): 이 요청의 답을 끊음으로 바꾼다. 처리 전에 끊으면 참 */
  const cut = (route, what) => {
    if (!lost) return false;
    const how = lost(what);
    if (!how) return false;
    route.fulfill = () => route.abort('connectionreset').catch(() => {});
    if (how !== 'before') return false;
    void route.fulfill();
    return true;
  };
  const files = new Map();
  log.files = files;
  log.oauth = [];
  log.logouts = 0;
  const oauthUser = oauth === true ? admin : oauth;
  if (admin && !oauth) {
    const session = fakeSession(admin);
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [`sb-${ref}-auth-token`, JSON.stringify(session)]);
  }

  await page.route(api('auth'), (route) => {
    const url = new URL(route.request().url());
    const who = oauthUser ?? admin;
    // Google 로그인(signInWithOAuth 가 여는 주소): 쿼리를 남기고 redirect_to 로 토큰(또는 오류)을 붙여 돌려보낸다
    if (url.pathname.endsWith('/authorize')) {
      log.oauth.push(Object.fromEntries(url.searchParams));
      const back = new URL(url.searchParams.get('redirect_to') ?? '/');
      if (oauthError) back.hash = new URLSearchParams(oauthError).toString();
      else {
        const sess = fakeSession(who);
        back.hash = new URLSearchParams({
          access_token: sess.access_token,
          expires_in: '3600',
          expires_at: String(sess.expires_at),
          refresh_token: sess.refresh_token,
          token_type: 'bearer',
          provider_token: 'fake-google',
        }).toString();
      }
      return route.fulfill({ status: 302, headers: { location: back.toString() }, body: '' });
    }
    if (url.pathname.endsWith('/logout')) {
      log.logouts += 1;
      return route.fulfill({ status: 204, body: '' });
    }
    if (!who) return route.fulfill({ status: 401, json: { code: 401, error_code: 'no_authorization', msg: 'no session' } });
    if (url.pathname.endsWith('/user')) return route.fulfill({ json: fakeSession(who).user });
    return route.fulfill({ json: fakeSession(who) });
  });

  await page.route(api('rest'), async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split('/').pop();
    const method = req.method();
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    log.push({ method, table, search: decodeURIComponent(url.search), body });
    if (cut(route, { method, table, body, search: decodeURIComponent(url.search) })) return;

    // 공개 글 수정 요청(묶음 ER): tables.post_edit_requests 가 없으면 적용 전 DB(표 · 함수 404), 있으면 db-rules.mjs editRequestRest
    if (table === 'post_edit_requests' || table.startsWith('post_edit_request_')) {
      const r = editRequestRest({ table, method, params: url.searchParams, body, admin, tables, accept: req.headers()['accept'] ?? '', now: `2026-12-06T0${Math.min(9, ++tick)}:45:00Z` });
      return route.fulfill({ status: r.status ?? 200, headers: CORS, json: r.json });
    }

    // 교습비 표(묶음 TU): tables.center_tuition 이 없으면 적용 전 DB
    if (table === 'center_tuition' || table === 'center_tuition_private') {
      const r = tuitionRest({ table, method, params: url.searchParams, body, admin, tables, accept: req.headers()['accept'] ?? '', now: `2026-12-25T0${Math.min(9, ++tick)}:00:00+00:00` });
      return route.fulfill({ status: r.status ?? 200, headers: CORS, json: r.json });
    }

    // 예약 숨김 칸이 없는 DB(묶음 HV 미적용): 그 칸을 쓰면 PostgREST 와 같은 오류(HEAD 는 본문 없음 — supabase-js 는 빈 글의 오류로 받는다)
    if (table === 'inquiries' && !inquiryHidden) {
      const usesSearch = /hidden_(at|by)/.test(decodeURIComponent(url.search));
      const usesBody = body && typeof body === 'object' && ('hidden_at' in body || 'hidden_by' in body);
      if (method === 'HEAD' && usesSearch) return route.fulfill({ status: 400, headers: CORS, body: '' });
      if (method === 'GET' && usesSearch) return route.fulfill({ status: 400, headers: CORS, json: { code: '42703', message: 'column inquiries.hidden_at does not exist', details: null, hint: null } });
      if (method === 'PATCH' && usesBody) return route.fulfill({ status: 400, headers: CORS, json: { code: 'PGRST204', message: "Could not find the 'hidden_at' column of 'inquiries' in the schema cache", details: null, hint: null } });
    }

    // 대상 학년 · 재원생 대상 칸(묶음 ET supabase/events-target.sql) — eventTarget:
    //   true(기본) 있음 · false 없는 DB(두 칸을 고르면 400 42703, 읽은 줄에 두 칸 없음, 짝 함수는 두 키를 버림) ·
    //   'fail' 칸 확인 읽기만 500 · 'hold' 칸 확인을 log.releaseProbe() 까지 붙잡음 · 'lost' 처음엔 있다가 짝 함수가 두 키를 버림
    const probe = table === 'events' && method === 'GET' && url.searchParams.get('select') === 'target_grades,enrolled_only';
    if (probe) log.probes += 1;
    if (probe && eventTarget === 'fail') return route.fulfill({ status: 500, headers: CORS, json: { code: 'XX000', message: 'fake read failure', details: null, hint: null } });
    if (probe && eventTarget === 'hold') {
      await new Promise((resolve) => (heldProbe = resolve));
      return route.fulfill({ headers: CORS, json: [] });
    }
    if (table === 'events' && method === 'GET' && targetGone && /target_grades|enrolled_only/.test(url.searchParams.get('select') ?? '')) {
      return route.fulfill({ status: 400, headers: CORS, json: { code: '42703', message: 'column events.target_grades does not exist', details: null, hint: null } });
    }
    // 짝 함수에 넘길 값(log 에는 화면이 보낸 그대로 남긴다)
    let rpcArgs = body;
    if (method === 'POST' && /^event_notice_(create|update)$/.test(table) && (targetGone || eventTarget === 'lost') && body?.p_event) {
      const kept = { ...body.p_event };
      delete kept.target_grades;
      delete kept.enrolled_only;
      rpcArgs = { ...body, p_event: kept };
      targetGone = true;
    }

    // 9단계 합격 실적 표 · 보기 · 설정(verify/fake-results.mjs)
    if (!url.pathname.includes('/rpc/')) {
      const fixed = resultRest({ method, url, body, accept: req.headers()['accept'] ?? '', prefer: req.headers()['prefer'] ?? '', admin: admin ?? null, tables, now: `2026-12-06T0${Math.min(9, ++tick)}:15:00Z` });
      if (fixed) return route.fulfill({ status: fixed.status, headers: { ...CORS, ...fixed.headers }, ...(fixed.json === undefined ? { body: '' } : { json: fixed.json }) });
    }

    // DB 함수(5단계 event_notice_*): 한 거래처럼 — 모두 되거나 하나도 안 됨
    if (method === 'POST' && url.pathname.includes('/rpc/')) {
      // missingRpc: 배포 전 DB 처럼 함수가 없을 때(PostgREST 404 PGRST202 — 화면은 함수 없음 문구)
      if (missingRpc.includes(table)) return route.fulfill({ status: 404, json: { code: 'PGRST202', message: `Could not find the function public.${table} in the schema cache`, details: null, hint: null } });
      const r = rpcCall({ fn: table, args: rpcArgs ?? {}, admin, tables, now: lost ? new Date(Date.now() + ++tick).toISOString() : `2026-12-06T0${Math.min(9, ++tick)}:30:00Z` });
      if (r.error) return route.fulfill({ status: r.error.code === '42501' ? (admin ? 403 : 401) : r.error.code === 'PGRST202' ? 404 : 400, json: { code: r.error.code, message: r.error.message, details: null, hint: null } });
      return route.fulfill({ json: r.data ?? null });
    }

    if (method === 'HEAD') {
      // counts[표]: 숫자, 또는 조건(주소의 검색 부분)을 받아 건수를 돌려주는 함수(같은 표를 조건별로 셀 때)
      // ai_runs 는 counts 를 주지 않으면 tables.ai_runs 를 걸린 조건(aiRunsWhere)으로 센다(되찾기 — 글 1건 남은 횟수)
      const c = counts[table];
      const n = typeof c === 'function' ? c(decodeURIComponent(url.search)) : c === undefined && table === 'ai_runs' && tables.ai_runs ? aiRunsWhere(tables.ai_runs, url.searchParams).length : (c ?? 0);
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-range': `*/${n}` }, body: '' });
    }
    if (method !== 'GET') {
      const reply = (rows) => {
        // .select().single(): 한 줄(없으면 406), 그 밖의 .select(): 배열
        if ((req.headers()['accept'] ?? '').includes('vnd.pgrst.object')) {
          return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'no rows' } });
        }
        return route.fulfill({ json: rows });
      };
      const list = tables[table] ?? [];
      const id = url.searchParams.get('id')?.replace(/^eq\./, '');
      const base = id ? list.find((r) => String(r.id) === id) ?? null : null;
      const wantsRows = method !== 'DELETE' && url.searchParams.has('select');
      const none = () => (wantsRows ? reply([]) : route.fulfill({ status: 204, body: '' }));
      const refuse = (error) =>
        route.fulfill({ status: error.code === '42501' ? 403 : 400, json: { code: error.code, message: error.message, details: null, hint: null } });
      // ① 고치기 조건: 읽은 값과 다르면 0줄(동시에 고치기 검사). 걸린 조건(eq.·is.null)을 기존 줄과 맞춰 본다. 실제 DB 처럼 트리거보다 먼저.
      if (method === 'PATCH' && base) {
        for (const [k, v] of url.searchParams) {
          if (k === 'id' || k === 'select') continue;
          const have = base[k] === undefined || base[k] === null ? null : String(base[k]);
          if (v === 'not.is.null') {
            if (have === null) return none();
            continue;
          }
          const want = v.startsWith('eq.') ? v.slice(3) : v === 'is.null' ? null : undefined;
          if (want === undefined) continue;
          if (have !== want) return none();
        }
      }
      const now = lost ? new Date(Date.now() + ++tick).toISOString() : `2026-12-06T0${Math.min(9, ++tick)}:00:00Z`;
      // ② DB 규칙(./db-rules.mjs: 트리거 · 제약 · RLS)
      let judged = null;
      if (GUARDED.has(table) && (method === 'POST' || base)) {
        const op = method === 'POST' ? 'INSERT' : method === 'DELETE' ? 'DELETE' : 'UPDATE';
        judged = dbWrite({ table, op, admin, old: method === 'POST' ? null : base, values: body, now, requestedBy });
        if (judged.skip) return none();
        if (judged.error) return refuse(judged.error);
        // 유일 색인(소식지: 센터 · 달마다 한 건)
        const clash = table === 'posts' && method !== 'DELETE' ? newsletterClash(list, judged.row, base ? base.id : null) : null;
        if (clash) return route.fulfill({ status: 409, json: { code: clash.code, message: clash.message, details: null, hint: null } });
        // 짝 규칙(5C, 거래 끝) · 외래키: 이 요청 하나가 끝난 뒤의 표로 본다
        if (table === 'posts' || table === 'events') {
          const after = (rows, t) => (t !== table ? rows : method === 'DELETE' ? rows.filter((r) => r !== base) : base ? rows.map((r) => (r === base ? { ...base, ...judged.row } : r)) : [...rows, { id: 'new', ...judged.row }]);
          const posts = after(tables.posts ?? [], 'posts');
          const events = after(tables.events ?? [], 'events');
          const bad = table === 'events' && method === 'DELETE' ? eventFk(posts, base.id) : pairCheck(posts, events, table === 'posts' && method === 'DELETE' ? [base] : []);
          if (bad) return refuse(bad);
        }
      }
      // 신청 넣기(inquiries POST): 트리거 inquiries_event_guard · 제약 inquiries_event_kind_check(db-rules.mjs inquiryInsertCheck). 시각은 지금 시계.
      if (table === 'inquiries' && method === 'POST') {
        for (const one of Array.isArray(body) ? body : [body ?? {}]) {
          const bad = inquiryInsertCheck(tables.events ?? [], one, new Date().toISOString());
          if (bad) return refuse(bad);
        }
      }
      // ③ 시험마다 더하는 거절
      const fail = reject ? reject({ table, method, body, row: base }) : null;
      if (fail) return refuse({ code: '42501', message: fail });
      // 예약 지우기: RLS(inquiryDelete — 기본 inq_manage)가 막으면 오류 없이 0줄. .select() 를 붙이면 지운 줄을 돌려준다
      if (method === 'DELETE' && table === 'inquiries') {
        const rule = inquiryDelete ?? ((a, r) => a.role === 'owner' || (a.role === 'manager' && a.center_id === r.center_id));
        const gone = base && admin && rule(admin, base) ? list.splice(list.indexOf(base), 1) : [];
        return url.searchParams.has('select') ? reply(gone.map((r) => ({ id: r.id }))) : route.fulfill({ status: 204, body: '' });
      }
      // 예약 고치기(숨기기 포함): RLS(can_manage) — 센터 관리자가 다른 센터 줄이면 오류 없이 0줄. 숨긴 시각 · 사람은 DB 트리거(inquiries_hidden_stamp)처럼 적는다
      if (method === 'PATCH' && table === 'inquiries' && !base) return none();   // 없는 줄(이미 지워짐)은 0줄
      if (method === 'PATCH' && table === 'inquiries' && base && body) {
        if (admin?.role === 'manager' && admin.center_id !== base.center_id) return none();
        if ('hidden_at' in body || 'hidden_by' in body) {
          const wasHidden = base.hidden_at != null;
          if (body.hidden_at === null) Object.assign(body, { hidden_by: null });
          else if ('hidden_at' in body && !wasHidden) Object.assign(body, { hidden_at: now, hidden_by: admin?.id ?? null });
          else Object.assign(body, { hidden_at: base.hidden_at ?? null, hidden_by: base.hidden_by ?? null });
        }
      }
      if (method === 'DELETE') {
        if (base && GUARDED.has(table)) list.splice(list.indexOf(base), 1);
        // .select() 를 붙이면 지운 줄을 돌려준다(실제 PostgREST 처럼 — 없는 줄이면 0줄)
        return url.searchParams.has('select') ? reply(base ? [{ id: base.id }] : []) : route.fulfill({ status: 204, body: '' });
      }
      if (judged?.row) {
        const fresh = lost && !base ? { id: Math.max(500, ...list.map((r) => Number(r.id) || 0)) + 1, created_at: now, ...(table === 'posts' ? { author_id: admin?.id ?? null } : {}) } : { id: Number(id ?? 501) || id, created_at: '2026-11-30T00:00:00Z' };
        const saved = { ...fresh, ...judged.row };
        if (base) {
          for (const k of Object.keys(base)) delete base[k];
          Object.assign(base, saved);
        } else if (keepInserts && tables[table]) tables[table].push({ ...saved });
        return wantsRows ? reply([saved]) : route.fulfill({ status: 204, body: '' });
      }
      // 원본 기록은 글마다 한 줄(on_conflict=post_id): 넘긴 칸만 바뀌고 나머지는 남는다
      if (keepInserts && table === 'post_sources' && method === 'POST' && tables.post_sources && body?.post_id != null) {
        const mine = tables.post_sources.find((r) => String(r.post_id) === String(body.post_id));
        if (mine) Object.assign(mine, body);
        else tables.post_sources.push({ ...body });
      }
      if (!wantsRows) return route.fulfill({ status: 204, body: '' });
      // 그 밖의 표: 저장된 줄(수정 시각만 적는다)
      const saved = { id: Number(id ?? 501) || id, created_at: '2026-11-30T00:00:00Z', ...(base ?? {}), ...body, updated_at: now };
      if (base) Object.assign(base, saved);
      return reply([saved]);
    }

    // 글 조회수 표(묶음 PV): 권한 · RLS · 잇기 · 거르기를 db-rules.mjs 가 본다
    if (table === 'post_views') {
      const r = postViewsRead({ admin, tables, params: url.searchParams });
      if (r.error) return route.fulfill({ status: 401, json: { code: r.error.code, message: r.error.message, details: null, hint: null } });
      return route.fulfill({ json: r.data, headers: { 'content-range': `0-${Math.max(r.data.length - 1, 0)}/${r.data.length}` } });
    }
    let rows;
    // 관리자 목록: 본인 줄(admins_self). 총괄은 tables.admins 를 주면 모두 읽는다(RLS is_owner — 수정 요청 화면의 요청한 사람 이름)
    if (table === 'admins') {
      rows = admin ? (admin.role === 'owner' && tables.admins ? tables.admins : [{ id: admin.id, name: admin.name, role: admin.role, center_id: admin.center_id }]) : [];
      const idq = url.searchParams.get('id');
      if (idq?.startsWith('eq.')) rows = rows.filter((r) => r.id === idq.slice(3));
      else if (idq?.startsWith('in.(')) rows = rows.filter((r) => idq.slice(4, -1).split(',').includes(r.id));
    }
    else if (table === 'centers' && !tables.centers) rows = CENTERS;
    else rows = tables[table] ?? [];

    const idEq = url.searchParams.get('id')?.replace(/^eq\./, '');
    const inList = (v) => (/^in\.\((.*)\)$/.exec(v ?? '')?.[1] ?? null)?.split(',').map((x) => x.replace(/^"|"$/g, ''));
    if (idEq && table !== 'admins') rows = idEq.startsWith('in.') ? rows.filter((r) => inList(idEq).includes(String(r.id))) : rows.filter((r) => String(r.id) === idEq);
    // 원본 기록(post_sources)은 글 1건씩 읽는다(post_id=eq.…)
    const pidq = url.searchParams.get('post_id');
    if (pidq?.startsWith('eq.')) rows = rows.filter((r) => String(r.post_id) === pidq.slice(3));
    // 예약 숨김(묶음 HV): 목록은 hidden_at=is.null(보이는 예약) · not.is.null(숨긴 예약)으로 거른다. 줄에 칸이 없으면 보이는 예약
    const hq = table === 'inquiries' ? url.searchParams.get('hidden_at') : null;
    if (hq === 'is.null') rows = rows.filter((r) => r.hidden_at == null);
    else if (hq === 'not.is.null') rows = rows.filter((r) => r.hidden_at != null);
    if (dates && method === 'GET') rows = rowsWhere(rows, url.searchParams);
    // 관리자 글 찾기(Item 166 가-9): or=(and(or(title.ilike.*낱말*,…),…)) 를 건다
    const postOr = table === 'posts' && method === 'GET' ? url.searchParams.get('or') : null;
    if (postOr?.includes('.ilike.')) rows = rows.filter((r) => termOk(r, postOr.replace(/^\(|\)$/g, '')));
    // 글 조회의 센터 조건(center_id=eq.… · is.null)을 실제 DB 처럼 건다 — 센터 관리자가 남의 센터 글을 받지 않는지 가짜 시험으로도 본다(PR #255 채점 권고 2)
    const postCenter = table === 'posts' && method === 'GET' ? url.searchParams.get('center_id') : null;
    if (postCenter?.startsWith('eq.')) rows = rows.filter((r) => String(r.center_id) === postCenter.slice(3));
    else if (postCenter === 'is.null') rows = rows.filter((r) => r.center_id == null);
    const evq = url.searchParams.get('event_id');
    if (evq?.startsWith('eq.')) rows = rows.filter((r) => String(r.event_id) === evq.slice(3));
    else if (evq?.startsWith('in.')) rows = rows.filter((r) => inList(evq).includes(String(r.event_id)));
    // 소식지 같은 달 찾기(template=eq.…): 걸린 조건(eq.)으로 거른다. 다른 조회는 지금처럼 거르지 않는다.
    if (url.searchParams.has('template')) {
      for (const col of ['template', 'center_id', 'newsletter_month']) {
        const v = url.searchParams.get(col);
        if (v?.startsWith('eq.')) rows = rows.filter((r) => String(r[col]) === v.slice(3));
      }
    }
    // AI 기록(ai_runs) 되찾기 조회(../ai-recover.ts checkRecentAiRun): 사람 · 목적 · 틀 · 센터 · 글(eq. · is.null) · 시각(gte.) · 순서 · 줄 수
    if (table === 'ai_runs' && url.searchParams.has('purpose')) rows = aiRunsWhere(rows, url.searchParams);
    if (filterState) {
      for (const col of ['status', 'is_visible']) {
        const v = url.searchParams.get(col);
        if (v?.startsWith('eq.')) rows = rows.filter((r) => String(r[col]) === v.slice(3));
      }
    }

    // 칸 없는 DB: 읽은 일정 줄에 두 칸이 없다(select=* — 함수가 버린 키도 줄에 남지 않게)
    if (table === 'events' && targetGone) {
      rows = rows.map((r) => {
        const out = { ...r };
        delete out.target_grades;
        delete out.enrolled_only;
        return out;
      });
    }
    const accept = req.headers()['accept'] ?? '';
    if (accept.includes('vnd.pgrst.object')) {
      if (rows.length === 0) return route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'no rows' } });
      return route.fulfill({ json: rows[0] });
    }
    // dates 켬: 읽기 쪽(offset · limit)도 실제 PostgREST 처럼 자른다(예약함 찾기 2000건 상한 시험)
    if (dates && method === 'GET' && url.searchParams.has('limit')) {
      const off = Number(url.searchParams.get('offset') ?? 0);
      rows = rows.slice(off, off + Number(url.searchParams.get('limit')));
    }
    return route.fulfill({ json: rows, headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` } });
  });

  await page.route(api('storage'), async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = decodeURIComponent(url.pathname);
    // 공개 주소 읽기: 올린 파일이 있으면 그대로 돌려준다(미리보기·썸네일).
    const pub = /\/object\/public\/media\/(.+)$/.exec(pathname);
    if (req.method() === 'GET' && pub) {
      const file = files.get(pub[1]);
      return file ? route.fulfill({ status: 200, contentType: file.type, body: file.bytes }) : route.fulfill({ status: 404, body: '' });
    }
    log.push({ method: req.method(), table: 'storage', search: pathname, body: null });
    if (cut(route, { method: req.method(), table: 'storage', body: null, search: pathname })) return;
    const custom = storage ? await storage(req, url) : null;
    if (custom) return route.fulfill(custom);
    if (req.method() === 'DELETE') return route.fulfill({ json: [] });
    const key = /\/object\/media\/(.+)$/.exec(pathname)?.[1];
    // 같은 자리에 이미 있으면 거절한다(upsert false — 실제 보관함처럼)
    if (lost && key && req.method() === 'POST' && files.has(key)) return route.fulfill({ status: 400, json: { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' } });
    if (key && req.method() === 'POST') files.set(key, { path: key, ...filePart(req) });
    return route.fulfill({ json: { Key: pathname.split('/object/')[1] ?? '' } });
  });

  await page.route(api('functions'), async (route) => {
    const req = route.request();
    const name = new URL(req.url()).pathname.split('/').pop();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { ...CORS, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' }, body: '' });
    const body = JSON.parse(req.postData() || '{}');
    // AI 글쓰기(7단계 W4) · 자료 읽기(W-H ai-extract) · AI 대표 이미지(W-J ai-image): functions[이름](body) 가 응답 본문(HTTP 200), 또는 { http: 상태, body: 본문 } 을 돌려준다. 없으면 배포 전처럼 404.
    if (name === 'ai-write' || name === 'ai-extract' || name === 'ai-image') {
      log.push({ method: 'FN', table: name, search: '', body });
      const handler = functions[name];
      if (!handler) return route.fulfill({ status: 404, headers: CORS, json: { code: 'NOT_FOUND', message: 'Requested function was not found' } });
      const out = await handler(body);
      // { abort: 'failed' }: 응답 없이 연결이 끊김(통신 오류 — 화면은 reason error · 기록 번호 없음)
      if (out && typeof out === 'object' && 'abort' in out) return route.abort(out.abort);
      const wrapped = out && typeof out === 'object' && 'http' in out;
      // 화면이 먼저 끊은 요청(늦음)은 답할 곳이 없다 — 기록만 남긴다(slow 시험이 끊김 0건을 본다)
      return route.fulfill({ status: wrapped ? out.http : 200, headers: CORS, json: wrapped ? out.body : out }).catch((e) => log.push({ method: 'FN-ABORTED', table: name, search: String(e?.message ?? e), body }));
    }
    log.push({ method: 'FN', table: 'invite-admin', search: '', body });
    // 총괄 관리자 대시보드가 권한 요청 수를 늘 묻는다 — 장면이 따로 정하지 않으면 기다리는 사람 없음
    const handler = functions[body.action] ?? (body.action === 'list' ? () => ({ admins: [], pre_approved: [], pending: [] }) : null);
    if (!handler) return route.fulfill({ status: 400, json: { error: 'unknown action' } });
    // { http: 상태, body: 본문 } 이면 그 상태로(함수의 거절 · 보호 응답 흉내), 아니면 200
    const out = handler(body);
    const wrapped = out && typeof out === 'object' && 'http' in out;
    return route.fulfill({ status: wrapped ? out.http : 200, headers: CORS, json: wrapped ? out.body : out });
  });

  return log;
}

/** 날짜 · 시각 칸 비교: 날짜(YYYY-MM-DD)는 글자 그대로, 시각은 ms 로 */
const cmpVal = (a, b) => (/^\d{4}-\d{2}-\d{2}$/.test(b) ? String(a ?? '').slice(0, 10).localeCompare(b) : Date.parse(a) - Date.parse(b));

/** PostgREST 조건 한 개(col.op.val)가 줄에 맞나 */
function termOk(row, term) {
  const and = /^and\((.*)\)$/.exec(term);
  if (and) return splitTop(and[1]).every((t) => termOk(row, t));
  const or = /^or\((.*)\)$/.exec(term);
  if (or) return splitTop(or[1]).some((t) => termOk(row, t));
  // 글 찾기(Item 166 가-9, ../post-find.ts): col.ilike.*낱말* — 대소문자 무시 포함
  const like = /^([a-z_]+)\.ilike\.(.*)$/.exec(term);
  if (like) {
    const want = like[2].replace(/^\*|\*$/g, '').toLowerCase();
    return String(row[like[1]] ?? '').toLowerCase().includes(want);
  }
  const m = /^([a-z_]+)\.(not\.is|is|eq|gte|lte|lt|gt|in)\.(.*)$/.exec(term);
  if (!m) return true;
  const [, col, op, val] = m;
  const have = row[col] ?? null;
  if (op === 'is') return val === 'null' ? have === null : true;
  if (op === 'not.is') return val === 'null' ? have !== null : true;
  if (op === 'eq') return String(have) === val;
  if (op === 'in') return val.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')).includes(String(have));
  if (have === null) return false;
  const c = cmpVal(have, val);
  return op === 'gte' ? c >= 0 : op === 'lte' ? c <= 0 : op === 'lt' ? c < 0 : c > 0;
}

/** 괄호 밖 쉼표로 나눈다 */
function splitTop(text) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * dates 켬(Item 166): 날짜 칸 범위 · kind · status · center_id eq · or=(…)으로 거른다. 같은 칸에 조건이 둘(gte · lt)이어도 모두 건다.
 */
export function rowsWhere(rows, params) {
  let out = rows;
  for (const col of ['created_at', 'preferred_date', 'event_at', 'kind', 'status', 'center_id']) {
    for (const v of params.getAll(col)) out = out.filter((r) => termOk(r, `${col}.${v}`));
  }
  const or = params.get('or');
  if (or) {
    const terms = splitTop(or.replace(/^\(|\)$/g, ''));
    out = out.filter((r) => terms.some((t) => termOk(r, t)));
  }
  return out;
}

/**
 * ai_runs 줄을 PostgREST 조건대로 거른다: user_id · purpose · template · center_id · post_id(eq. · is.null), created_at(gte.),
 * order(created_at.desc · asc), limit. 줄에 없는 칸은 null 로 본다(purpose 는 DB 기본값 write).
 */
export function aiRunsWhere(rows, params) {
  let out = [...rows];
  for (const col of ['user_id', 'purpose', 'template', 'center_id', 'post_id']) {
    const v = params.get(col);
    if (v === null) continue;
    const have = (r) => (r[col] === undefined || r[col] === null ? (col === 'purpose' ? 'write' : null) : String(r[col]));
    if (v === 'is.null') out = out.filter((r) => have(r) === null);
    else if (v.startsWith('eq.')) out = out.filter((r) => have(r) === v.slice(3));
  }
  const gte = params.get('created_at');
  if (gte?.startsWith('gte.')) out = out.filter((r) => typeof r.created_at === 'string' && Date.parse(r.created_at) >= Date.parse(gte.slice(4)));
  const order = params.get('order');
  if (order?.startsWith('created_at.')) {
    const desc = order.includes('.desc');
    out.sort((a, b) => (Date.parse(a.created_at) - Date.parse(b.created_at)) * (desc ? -1 : 1));
  }
  const limit = Number(params.get('limit'));
  if (Number.isInteger(limit) && limit > 0) out = out.slice(0, limit);
  return out;
}

/** supabase-js 는 Blob 을 multipart(form-data)로 보낸다. 파일 부분의 형식과 바이트를 꺼낸다. */
function filePart(req) {
  const raw = req.postDataBuffer() ?? Buffer.alloc(0);
  const contentType = req.headers()['content-type'] ?? '';
  const boundary = /boundary=([^;]+)/.exec(contentType)?.[1];
  if (!boundary) return { type: contentType, bytes: raw };
  const sep = Buffer.from(`--${boundary}`);
  let at = raw.indexOf(sep);
  while (at >= 0) {
    const next = raw.indexOf(sep, at + sep.length);
    if (next < 0) break;
    const part = raw.subarray(at + sep.length + 2, next - 2);
    const headEnd = part.indexOf('\r\n\r\n');
    const head = part.subarray(0, headEnd).toString('latin1');
    const type = /content-type:\s*([^\r\n]+)/i.exec(head)?.[1];
    if (type) return { type: type.trim(), bytes: Buffer.from(part.subarray(headEnd + 4)) };
    at = next;
  }
  return { type: contentType, bytes: raw };
}

/** 로그인 후 화면도 verify 와 같은 기준(axe 위반 0, 가로 스크롤 없음, 터치 44px, 입력 16px)으로 본다. */
export async function checkScreen(page, label, width) {
  // 미리보기 iframe 안은 방문자 글 페이지다(npm run verify 가 따로 검사). 그 머리글·본문이 관리자 화면의 것과 겹쳐
  // landmark-unique 로 잡히므로 iframe 은 빼고 관리자 화면만 본다.
  const axe = await new AxeBuilder({ page }).exclude('[data-preview-frame]').analyze();
  assert.deepEqual(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), [], `${label}: axe 위반`);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(scrollWidth <= width, `${label}: 가로 스크롤(문서 폭 ${scrollWidth}px)`);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('a[href], button, select, summary')]
      .filter((el) => el.checkVisibility() && !el.closest('.adm-nav'))
      .map((el) => [el.textContent.trim().slice(0, 20), el.getBoundingClientRect()])
      .filter(([, r]) => r.width > 0 && (r.width < 43.5 || r.height < 43.5))
      .map(([t, r]) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`),
  );
  assert.deepEqual(small, [], `${label}: 터치 영역 44px 미만`);
  const tinyInputs = await page.evaluate(() =>
    [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea')]
      .filter((el) => el.checkVisibility() && parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => el.id || el.name || el.tagName),
  );
  assert.deepEqual(tinyInputs, [], `${label}: 입력 글자 16px 미만`);
}

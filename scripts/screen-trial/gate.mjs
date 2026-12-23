/**
 * 화면 단추 시험의 문지기: 화면(브라우저)이 Supabase 로 보내는 요청을 모두 이곳에서 거른다. 가짜 판 · 실제 판이 같은 길을 지난다.
 *   - 서버 함수: 판 확인(ai-extract 빈 본문)은 그대로, AI 부르기는 장부(lib.mjs mayCall · reserve · settle)를 거쳐서만 보낸다.
 *     흐름마다 1번 · 한 판 3번을 넘으면 보내지 않고 막는다. 이 도구가 쓰지 않는 함수(계정 등)는 막는다.
 *     요청마다 시작 · 끝 시각, HTTP 상태, 화면이 먼저 끊었는지를 적는다(12-17: 화면 10초 제한이 끊고 서버는 돌며 과금).
 *   - DB 쓰기: lib.mjs checkWrite(임시저장 · 송도 · "[시험]" 제목만)를 지나야 보낸다. 보관함 올리기 · 지우기는 막는다.
 *   - 그 밖의 주소: 미리보기 서버 · Supabase 주소가 아니면 막는다(가짜 판은 Supabase 주소도 모두 이 PC 안에서 답한다 — 네트워크 없음).
 * 가짜 판: fake.fns[이름](body) 이 응답(또는 { http, body })을 돌려준다. fake.slowMs 만큼 AI 응답을 늦춘다(판 확인은 바로).
 * 실제 판: route.fetch 로 실제 서버에 보내고 받은 응답을 화면에 넘긴다. 토큰 수는 live.tokens(run_id) 로 읽어 장부를 고친다.
 */
import { checkWrite, firstLine, fnKind, mayCall, reserve, settle, scrub } from './lib.mjs';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-expose-headers': 'content-range' };
/** 서버 함수 응답 기다림 상한(Supabase 150초 + 여유) — 화면 쪽 제한(150초 · 연결 160초)보다 길게: 화면이 먼저 끊는지를 보려고 */
export const FORWARD_MS = 175_000;
const iso = (t) => new Date(t).toISOString();

/**
 * 문지기 걸기. 돌려줌: { setFlow(flow, rec), state } — rec = 흐름 기록({ requests: [] }).
 * o.mode 'fake' | 'live', o.supabase = Supabase origin, o.site = 미리보기 origin, o.run · o.ledger · o.saveLedger = 장부,
 * o.secrets = 가릴 값, o.fake = { fns, slowMs, madeIds() }, o.live = { tokens(runId), costOf(tokens) }
 */
export async function installGate(page, o) {
  const state = { flow: null, rec: null, made: new Set(), blocked: [] };
  const secrets = o.secrets ?? [];
  const note = (r, s) => {
    r.note = scrub(s, secrets);
  };
  const block = (why) => {
    state.blocked.push(scrub(`${state.flow ?? '-'}: ${why}`, secrets));
  };
  const record = (name) => {
    const r = { name, start: iso(Date.now()), end: null, ms: null, status: null, note: '', cut: null };
    (state.rec?.requests ?? []).push(r);
    return r;
  };
  const done = (r, t0, status) => {
    r.end = iso(Date.now());
    r.ms = Date.now() - t0;
    r.status = status;
  };

  // 1) 미리보기 · Supabase 밖 주소는 막는다(브라우저 문맥 전체 — 낮은 차례)
  await page.context().route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin === o.site || u.origin === o.supabase) return route.fallback();
    block(`밖 주소 ${u.origin}`);
    return route.abort('blockedbyclient');
  });

  const fnUrl = (u) => u.href.startsWith(`${o.supabase}/functions/v1/`);
  // 화면(브라우저)이 서버 함수 요청을 먼저 끊으면(제한 시간 · 화면 이동) 그 때를 적는다 — 12-17 모양(화면은 끊고 서버는 계속)
  const live = new Map();
  page.on('requestfailed', (q) => {
    const r = live.get(q);
    if (r && r.cut === null) r.cut = Date.now() - Date.parse(r.start);
  });
  const restUrl = (u) => u.href.startsWith(`${o.supabase}/rest/v1/`);
  const storageUrl = (u) => u.href.startsWith(`${o.supabase}/storage/v1/`);

  // 2) 서버 함수
  await page.route(fnUrl, async (route) => {
    const req = route.request();
    const name = new URL(req.url()).pathname.split('/').pop();
    if (req.method() === 'OPTIONS') return o.mode === 'fake' ? route.fulfill({ status: 200, headers: CORS, body: '' }) : route.fallback();
    let body = null;
    try {
      body = JSON.parse(req.postData() || '{}');
    } catch {
      body = null;
    }
    const kind = fnKind(name, body);
    const r = record(kind === 'probe' ? `${name}(판 확인)` : name);
    live.set(req, r);
    if (kind === 'other') {
      note(r, '막음 — 이 시험이 쓰지 않는 서버 함수');
      block(`서버 함수 ${name}`);
      return route.fulfill({ status: 403, headers: CORS, json: { ok: false, reason: 'error', message: 'screen-trial blocked' } });
    }
    if (kind === 'ai') {
      const gate = mayCall(o.run, o.ledger, state.flow);
      if (!gate.ok) {
        note(r, `막음 — ${gate.why}`);
        block(`${name}: ${gate.why}`);
        return route.fulfill({ status: 429, headers: CORS, json: { ok: false, reason: 'error', message: 'screen-trial cap' } });
      }
      reserve(o.run, o.ledger, state.flow);
      await o.saveLedger();
    }
    const t0 = Date.now();
    let status = null;
    let json = null;
    let reply;
    try {
      if (o.mode === 'fake') {
        if (kind === 'ai' && o.fake.slowMs) await new Promise((res) => setTimeout(res, o.fake.slowMs));
        const fn = o.fake.fns[name];
        const out = fn ? await fn(body ?? {}) : { http: 404, body: { code: 'NOT_FOUND' } };
        const wrapped = out && typeof out === 'object' && 'http' in out;
        status = wrapped ? out.http : 200;
        json = wrapped ? out.body : out;
        reply = { status, headers: CORS, json };
      } else {
        const resp = await route.fetch({ timeout: FORWARD_MS });
        status = resp.status();
        const text = await resp.text();
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        reply = { response: resp, body: text };
      }
    } catch (e) {
      done(r, t0, null);
      note(r, `보내기 실패 — ${firstLine(e, secrets)}`);
      if (kind === 'ai') await o.saveLedger();
      return route.abort('failed').catch(() => {});
    }
    done(r, t0, status);
    const ok = json && typeof json === 'object' ? (json.ok === false ? `ok:false ${json.reason ?? ''}` : 'ok') : '본문 JSON 아님';
    note(r, kind === 'probe' ? `판 확인 ${ok}` : ok);
    if (kind === 'ai' && o.mode === 'live') {
      const usd = o.live.costOf(await o.live.tokens(json?.run_id).catch(() => null));
      settle(o.ledger, state.flow, usd);
      r.usd = usd;
    }
    if (kind === 'ai') await o.saveLedger();
    // 화면이 먼저 끊은 요청(늦음)은 답할 곳이 없다 — 그 사실을 적는다(12-17 모양)
    await route.fulfill(reply).catch(() => note(r, `${r.note} · 화면이 먼저 끊음(응답을 받을 곳 없음)`));
  });

  // 3) DB(rest): 읽기는 그대로, 쓰기는 checkWrite
  await page.route(restUrl, async (route) => {
    const req = route.request();
    const method = req.method();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return route.fallback();
    const u = new URL(req.url());
    const table = u.pathname.replace(/^\/rest\/v1\//, '');
    let body = null;
    try {
      body = req.postData() ? JSON.parse(req.postData()) : null;
    } catch {
      body = null;
    }
    const made = new Set([...state.made, ...(o.fake?.madeIds?.() ?? [])].map(String));
    const c = checkWrite({ table, method, search: u.search, body, made });
    const r = record(`DB ${method} ${table}`);
    if (!c.ok) {
      note(r, `막음 — ${c.why}`);
      block(`DB ${method} ${table}: ${c.why}`);
      return route.fulfill({ status: 403, headers: CORS, json: { code: '42501', message: `screen-trial: ${c.why}`, details: null, hint: null } });
    }
    const send = c.body ? JSON.stringify(c.body) : undefined;
    const sent = c.body ?? body;
    if (state.rec && (table === 'posts' || table === 'rpc/event_notice_create')) state.rec.sentTitle = String((table === 'posts' ? sent?.title : sent?.p_post?.title) ?? state.rec.sentTitle ?? '');
    const t0 = Date.now();
    if (o.mode === 'fake') {
      note(r, c.body ? '보냄(제목 머리 붙임)' : '보냄');
      req.response().then((resp) => done(r, t0, resp?.status() ?? null), () => done(r, t0, null));
      return route.fallback(send ? { postData: send } : undefined);
    }
    // 실제 판: 새 글 번호를 알아 두려고 응답을 읽는다(그 글의 post_sources · 고치기만 보낸다)
    try {
      const resp = await route.fetch({ ...(send ? { postData: send } : {}), timeout: 30_000 });
      const text = await resp.text();
      done(r, t0, resp.status());
      note(r, c.body ? '보냄(제목 머리 붙임)' : '보냄');
      try {
        const j = JSON.parse(text);
        if (table === 'posts' && method === 'POST') state.made.add(String((Array.isArray(j) ? j[0] : j)?.id));
        if (table === 'rpc/event_notice_create' && (typeof j === 'number' || typeof j === 'string')) state.made.add(String(j));
      } catch {
        // 본문 없는 응답
      }
      return route.fulfill({ response: resp, body: text });
    } catch (e) {
      done(r, t0, null);
      note(r, `보내기 실패 — ${firstLine(e, secrets)}`);
      return route.abort('failed');
    }
  });

  // 4) 보관함: 읽기만(올리기 · 지우기 막음)
  await page.route(storageUrl, (route) => {
    const m = route.request().method();
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return route.fallback();
    const r = record(`보관함 ${m}`);
    note(r, '막음 — 시험은 보관함에 올리지 않음');
    block(`보관함 ${m} ${new URL(route.request().url()).pathname}`);
    return route.fulfill({ status: 403, headers: CORS, json: { statusCode: '403', error: 'blocked', message: 'screen-trial blocked' } });
  });

  return {
    state,
    setFlow(flow, rec) {
      state.flow = flow;
      state.rec = rec;
    },
  };
}

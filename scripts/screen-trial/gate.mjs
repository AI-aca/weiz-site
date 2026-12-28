/**
 * 화면 단추 시험의 문지기: 브라우저 문맥(연 쪽 · 새 창 · 새 탭 · 워커)이 내는 요청을 모두 이곳에서 거른다. 가짜 판 · 실제 판이 같은 길을 지난다.
 *   - 미리보기 서버 주소는 그대로. 운영 서버(Supabase) 주소는 lib.mjs checkRequest 의 목록(방법 + 길 + 조건)에 있는 것만 보낸다 — 나머지는 막고 기록.
 *     그 밖의 주소는 모두 막는다(가짜 판은 Supabase 주소도 이 PC 안에서 답한다 — 네트워크 없음).
 *   - 서버 함수: 판 확인(ai-extract 빈 본문)은 그대로, AI 부르기는 장부(lib.mjs mayCall · reserve · settle)를 거쳐서만. 흐름마다 1번 · 한 판 3번.
 *     요청마다 시작 · 끝 시각, HTTP 상태, 화면이 먼저 끊은 때(cut)를 적는다. 화면이 먼저 끊어도 서버 답은 끝까지 받아 적는다 —
 *     흐름을 닫기 전에 settled() 로 기다린다(PR 329 채점 −1: 마지막 흐름의 서버 답이 비었다).
 *   - 웹소켓(PR 330 채점 −1): context.route 는 웹소켓을 거르지 않는다 — context.routeWebSocket 으로 따로 걸어, 미리보기 서버 밖(운영 서버 realtime 등)은
 *     서버에 잇지 않고 닫고 기록한다(막은 요청 · 요청 줄). 워커 안 웹소켓 · WebSocketStream 은 routeWebSocket 이 보지 못한다(12-23 확인 — 서버로 나감) —
 *     guardSockets 가 쪽의 WebSocketStream, 워커(워커 안 워커까지)의 WebSocket · WebSocketStream 을 막는 대역으로 바꾸고,
 *     대역은 미리보기 주소의 알림 길(WS_NOTE)로 알린다(문지기가 받아 막은 요청에 적는다).
 * 가짜 판: fake.fns[이름](body) 이 응답(또는 { http, body })을 돌려준다. fake.slowMs 만큼 AI 응답을 늦춘다(판 확인은 바로). 로그인 · DB 는 mock.mjs 가 답한다.
 * 실제 판: route.fetch 로 실제 서버에 보내고 받은 응답을 화면에 넘긴다. 토큰 수는 live.tokens(run_id) 로 읽어 장부를 고친다.
 */
import { blankedOf, checkRequest, firstLine, fnKind, mayCall, reserve, settle, scrub } from './lib.mjs';
import { answeredBy } from '../trial-price.mjs';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS', 'access-control-expose-headers': 'content-range' };
/** 서버 함수 응답 기다림 상한(Supabase 150초 + 여유) — 화면 쪽 제한(150초 · 연결 160초)보다 길게: 화면이 먼저 끊는지를 보려고 */
export const FORWARD_MS = 175_000;
const iso = (t) => new Date(t).toISOString();
/** 워커 안 웹소켓 대역이 막은 것을 알리는 미리보기 주소 길(문지기만 받는다 — 서버로 가지 않음) */
export const WS_NOTE = '/__screen-trial/ws-blocked';

/**
 * 쪽마다 먼저 도는 글(addInitScript)이자 워커마다 첫 줄에 넣는 글 — 같은 함수를 글로 옮겨 워커 안에서 다시 부른다(워커 안 워커도 같은 대역).
 *   - 쪽: WebSocketStream 을 대역으로(routeWebSocket 은 WebSocketStream 을 거르지 않는다 — PR 331 채점 −1). 쪽의 WebSocket 은 routeWebSocket 이 거른다.
 *   - 워커: WebSocket · WebSocketStream 모두 대역으로(워커 안 웹소켓은 routeWebSocket 이 보지 못한다 — 12-23 확인).
 *   - 쪽 · 워커 모두: Worker · SharedWorker 를 감싸 새 워커 첫 줄에 이 글을 넣는다(워커 안에서 만든 워커도 — PR 331 채점 −1).
 * 대역은 서버에 잇지 않고, 알림 길(o.note)로 종류(k: ws | stream) · 워커 안인지(w) · 주소(origin + 길만 — 뒤 값은 보내지 않음)를 알린 뒤
 * 닫힘(WebSocket 은 close 1008, WebSocketStream 은 opened · closed 거절)을 낸다. 원래 워커 글은 그 다음에 그대로 불러 돈다.
 * PR 333 채점 −1 로 더한 것:
 *   - iframe: 방금 붙인 about:blank iframe 에는 첫 줄 글이 아직 들지 않는다 — contentWindow · contentDocument 를 처음 읽을 때,
 *     그리고 마디를 붙이는 순간(appendChild · append · innerHTML 등 — window.frames 로 바로 쓰는 길) 그 창에도 이 함수를 부른다(o.win).
 *   - SharedWorker(와 그 안 워커): 그 안의 요청은 문지기 길을 지나지 않아 알림이 기록되지 않았다 — BroadcastChannel(같은 출처)로 쪽에 넘기고
 *     쪽이 알림 길로 보낸다(o.relay). 쪽 · 창이 여럿이면 여럿이 보내므로 알림마다 id 를 붙여 문지기가 한 번만 적는다.
 */
function guardSockets(o) {
  const g = o.win ?? self;
  if (g.__screenTrialGuard) return;
  try {
    Object.defineProperty(g, '__screenTrialGuard', { value: true });
  } catch (e) {
    void e;
  }
  const RELAY = '__screen-trial-ws';
  const base = o.base ?? g.document?.baseURI ?? g.location.href;
  const note = new URL(o.note, base).href;
  const say = (k, raw) => {
    let p = String(raw);
    try {
      const x = new URL(raw, base);
      p = x.origin + x.pathname;
    } catch (e) {
      void e;
    }
    const q = `${note}?k=${k}&w=${o.worker ? 1 : 0}&u=${encodeURIComponent(p)}&id=${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
    if (!o.relay) return { p, sent: fetch(q).catch(() => {}) };
    try {
      const c = new BroadcastChannel(RELAY);
      c.postMessage({ q });
      c.close();
    } catch (e) {
      void e;
    }
    return { p, sent: new Promise((res) => setTimeout(res, 50)) };
  };
  // 쪽(맨 위 창 — 붙인 iframe 창은 빼고): SharedWorker 쪽 알림을 받아 알림 길로 보낸다
  if (!o.worker && !o.win && typeof BroadcastChannel === 'function') {
    const c = new BroadcastChannel(RELAY);
    c.onmessage = (e) => {
      const q = e?.data?.q;
      if (typeof q === 'string' && q.startsWith(`${note}?`)) fetch(q).catch(() => {});
    };
  }
  if (o.worker) {
    class W extends EventTarget {
      constructor(u) {
        super();
        const s = say('ws', u);
        this.url = s.p;
        this.readyState = 3;
        this.onclose = null;
        this.onerror = null;
        this.onopen = null;
        this.onmessage = null;
        s.sent.finally(() => {
          const e = new CloseEvent('close', { code: 1008, reason: 'screen-trial: blocked', wasClean: false });
          if (this.onclose) this.onclose(e);
          this.dispatchEvent(e);
        });
      }
      send() {}
      close() {}
    }
    W.CONNECTING = 0;
    W.OPEN = 1;
    W.CLOSING = 2;
    W.CLOSED = 3;
    g.WebSocket = W;
  }
  // 이 브라우저에 없어도 대역을 둔다(쓰는 쪽이 있는지 보고 쓰면 막힘을 그대로 받는다)
  g.WebSocketStream = class {
    constructor(u) {
      const s = say('stream', u);
      this.url = s.p;
      const fail = () => new DOMException('screen-trial: blocked', 'NetworkError');
      this.opened = s.sent.then(() => Promise.reject(fail()));
      this.closed = s.sent.then(() => Promise.reject(fail()));
      this.opened.catch(() => {});
      this.closed.catch(() => {});
    }
    close() {}
  };
  const js = (s) => URL.createObjectURL(new Blob([s], { type: 'text/javascript' }));
  const wrap = (Real, shared) =>
    Real &&
    new Proxy(Real, {
      construct(T, [url, opts]) {
        const u = new URL(url, base).href;
        const mod = typeof opts === 'object' && opts?.type === 'module';
        const pre = `(${guardSockets.toString()})(${JSON.stringify({ note, base: u, worker: true, relay: !!(o.relay || shared) })});`;
        // 모듈 워커: 정적 import 두 줄(대역 → 원래 글, 차례대로 돈다 — await import 는 첫 메시지를 놓친다). 보통 워커: 대역 뒤 importScripts
        const body = mod ? `import ${JSON.stringify(js(pre))};\nimport ${JSON.stringify(u)};` : `${pre}\nimportScripts(${JSON.stringify(u)});`;
        return new T(js(body), opts);
      },
    });
  if (g.Worker) g.Worker = wrap(g.Worker, false);
  if (g.SharedWorker) g.SharedWorker = wrap(g.SharedWorker, true);
  // iframe 창(쪽 · 붙인 창 — 워커에는 없다)
  if (!g.HTMLIFrameElement) return;
  const arm = (w) => {
    try {
      if (w && w !== g && !w.__screenTrialGuard) guardSockets({ note, base: null, worker: false, win: w });
    } catch (e) {
      void e; // 다른 출처 창은 읽지 못한다(그 창은 제 쪽 첫 줄 글이 막는다)
    }
  };
  const IF = g.HTMLIFrameElement.prototype;
  for (const k of ['contentWindow', 'contentDocument']) {
    const d = Object.getOwnPropertyDescriptor(IF, k);
    if (!d?.get) continue;
    Object.defineProperty(IF, k, {
      ...d,
      get() {
        const v = d.get.call(this);
        arm(k === 'contentWindow' ? v : v?.defaultView);
        return v;
      },
    });
  }
  // 붙이는 순간: 넣는 마디(조각이면 붙기 전에 미리) 안의 iframe 들을 붙인 뒤 곧바로
  const frames = (n) => (n && typeof n === 'object' && n.nodeType ? (n.nodeType === 1 && n.localName === 'iframe' ? [n] : n.querySelectorAll ? [...n.querySelectorAll('iframe')] : []) : []);
  const armAll = (list) => {
    for (const f of list) arm(f.contentWindow);
  };
  const hook = (proto, name, pick) => {
    const f = proto?.[name];
    if (typeof f !== 'function') return;
    proto[name] = function (...a) {
      const list = pick(a).flatMap(frames);
      const r = f.apply(this, a);
      armAll(list);
      return r;
    };
  };
  for (const name of ['appendChild', 'insertBefore', 'replaceChild']) hook(g.Node.prototype, name, (a) => [a[0]]);
  for (const proto of [g.Element.prototype, g.DocumentFragment.prototype, g.Document.prototype])
    for (const name of ['append', 'prepend', 'after', 'before', 'replaceWith', 'replaceChildren']) if (Object.prototype.hasOwnProperty.call(proto, name)) hook(proto, name, (a) => a);
  hook(g.Element.prototype, 'insertAdjacentElement', (a) => [a[1]]);
  // 글로 붙이는 길(innerHTML · outerHTML · insertAdjacentHTML): 붙인 뒤 그 자리를 훑는다
  const after = (el) => armAll(frames(el?.parentNode ?? el).concat(frames(el)));
  const ia = g.Element.prototype.insertAdjacentHTML;
  if (typeof ia === 'function')
    g.Element.prototype.insertAdjacentHTML = function (...a) {
      const r = ia.apply(this, a);
      after(this);
      return r;
    };
  for (const k of ['innerHTML', 'outerHTML']) {
    const d = Object.getOwnPropertyDescriptor(g.Element.prototype, k);
    if (!d?.set) continue;
    Object.defineProperty(g.Element.prototype, k, {
      ...d,
      set(v) {
        const parent = this.parentNode;
        d.set.call(this, v);
        after(k === 'outerHTML' ? parent : this);
      },
    });
  }
}

/**
 * 문지기 걸기. 돌려줌: { setFlow(flow, rec), settled(ms), state } — rec = 흐름 기록({ requests: [] }).
 * o.mode 'fake' | 'live', o.supabase = Supabase origin, o.site = 미리보기 origin, o.run · o.ledger · o.saveLedger = 장부,
 * o.secrets = 가릴 값, o.fake = { fns, slowMs, madeIds() }, o.live = { tokens(runId), costOf(tokens, 답한 모델) }
 */
export async function installGate(page, o) {
  const context = page.context();
  const state = { flow: null, rec: null, made: new Set(), blocked: [] };
  const secrets = o.secrets ?? [];
  /** 이미 적은 웹소켓 막음 알림(id) */
  const seenNotes = new Set();
  /** 이미 문을 지난 요청(연 쪽의 문 → 가짜 응답으로 넘긴 뒤 문맥의 문에서 다시 세지 않게) */
  const passed = new WeakSet();
  /** 아직 끝나지 않은 서버 함수 처리(화면이 끊어도 서버 답을 기다린다) */
  const pending = new Set();
  /** 서버 함수 요청 → 기록 줄(화면이 끊은 때를 붙인다) */
  const rows = new Map();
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
  // 화면(브라우저)이 서버 함수 요청을 먼저 끊으면(제한 시간 · 화면 이동) 그 때를 적는다 — 12-17 모양(화면은 끊고 서버는 계속)
  context.on('requestfailed', (q) => {
    const r = rows.get(q);
    if (r && r.cut === null) r.cut = Date.now() - Date.parse(r.start);
  });
  const parse = (req) => {
    try {
      return req.postData() ? JSON.parse(req.postData()) : null;
    } catch {
      return null;
    }
  };
  // shown = 요청 줄에 적는 글(서버 함수는 이름이 이미 줄 이름이라 까닭만 — 앞 판과 같은 글), why = 막은 요청 목록에 적는 글
  /** 웹소켓 막음 기록(주소 뒤 값은 적지 않는다 — origin + 길만) */
  const blockWs = (raw, where, stream = false) => {
    let u = null;
    try {
      u = new URL(raw);
    } catch {
      // 읽지 못한 주소
    }
    const http = u ? u.origin.replace(/^ws/, 'http') : '';
    const why = `${where}웹소켓${stream ? '(WebSocketStream)' : ''} ${http === o.supabase ? '운영 서버' : `밖 주소 ${http || '?'}`} ${u?.pathname ?? ''}`.trim();
    const r = record(`WS ${u?.pathname ?? '?'}`);
    note(r, `막음 — ${why}`);
    r.end = r.start;
    r.ms = 0;
    block(why);
  };
  const refuse = (route, r, why, status = 403, shown = why) => {
    note(r, `막음 — ${shown}`);
    block(why);
    return route.fulfill({ status, headers: CORS, json: { code: '42501', ok: false, reason: 'error', message: `screen-trial: ${why}`, details: null, hint: null } }).catch(() => {});
  };

  async function handle(route) {
    const req = route.request();
    if (passed.has(req)) return route.fallback();
    passed.add(req);
    const u = new URL(req.url());
    if (u.origin === o.site && u.pathname === WS_NOTE) {
      // SharedWorker 알림은 쪽 · 창마다 한 번씩 올 수 있다 — id 로 한 번만
      const id = u.searchParams.get('id');
      if (id && seenNotes.has(id)) return route.fulfill({ status: 204, body: '' });
      if (id) seenNotes.add(id);
      blockWs(u.searchParams.get('u') ?? '', u.searchParams.get('w') === '1' ? '워커 ' : '', u.searchParams.get('k') === 'stream');
      return route.fulfill({ status: 204, body: '' });
    }
    if (u.origin === o.site) return route.fallback();
    if (u.origin !== o.supabase) {
      block(`밖 주소 ${u.origin}`);
      return route.abort('blockedbyclient');
    }
    const method = req.method();
    const body = parse(req);
    const made = new Set([...state.made, ...(o.fake?.madeIds?.() ?? [])].map(String));
    const c = checkRequest({ method, path: u.pathname, search: u.search, prefer: (await req.headerValue('prefer')) ?? '', body, made });
    if (c.kind === 'fn' && c.ok && method === 'POST') return fnRoute(route, req, u, body);
    const quiet = c.ok && (method === 'GET' || method === 'HEAD' || method === 'OPTIONS');
    const r = quiet ? null : record(`${u.pathname.startsWith('/rest/v1/') ? 'DB ' : ''}${method} ${u.pathname.replace(/^\/rest\/v1\//, '')}`);
    if (!c.ok) return refuse(route, r, `${method} ${u.pathname}: ${c.why}`);
    if (method === 'OPTIONS' && o.mode === 'fake') return route.fulfill({ status: 200, headers: CORS, body: '' });
    if (quiet) return route.fallback();
    return writeRoute(route, req, u, c, body, r);
  }

  async function writeRoute(route, req, u, c, body, r) {
    const table = u.pathname.replace(/^\/rest\/v1\//, '');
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
        if (table === 'posts' && req.method() === 'POST') state.made.add(String((Array.isArray(j) ? j[0] : j)?.id));
        if (table === 'rpc/event_notice_create' && (typeof j === 'number' || typeof j === 'string')) state.made.add(String(j));
      } catch {
        // 본문 없는 응답
      }
      return route.fulfill({ response: resp, body: text }).catch(() => {});
    } catch (e) {
      done(r, t0, null);
      note(r, `보내기 실패 — ${firstLine(e, secrets)}`);
      return route.abort('failed').catch(() => {});
    }
  }

  function fnRoute(route, req, u, body) {
    const name = u.pathname.split('/').pop();
    const work = (async () => {
      const kind = fnKind(name, body);
      const r = record(kind === 'probe' ? `${name}(판 확인)` : name);
      rows.set(req, r);
      if (kind === 'ai') {
        const gate = mayCall(o.run, o.ledger, state.flow);
        if (!gate.ok) return refuse(route, r, `${name}: ${gate.why}`, 429, gate.why);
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
      // 서버가 비운 칸의 까닭 · 근거 글(12-22 F14 target:mismatch 를 다음 실제 판에서 다시 보려고) — run_id 는 운영 기록을 찾을 번호
      if (kind === 'ai' && name === 'ai-extract') {
        if (Number.isInteger(json?.run_id)) r.run_id = json.run_id;
        const bl = blankedOf(json, secrets);
        if (bl.length) r.blanked = bl;
      }
      // 답한 모델(2순위가 답했는지 결과 파일에서 보려고)
      if (kind === 'ai') Object.assign(r, answeredBy(json));
      if (kind === 'ai' && o.mode === 'live') {
        const usd = o.live.costOf(await o.live.tokens(json?.run_id).catch(() => null), json?.model);
        settle(o.ledger, state.flow, usd);
        r.usd = usd;
      }
      if (kind === 'ai') await o.saveLedger();
      // 화면이 먼저 끊은 요청(늦음)은 답할 곳이 없다 — 서버 답(끝 · HTTP · 걸린 시간)은 위에서 이미 적었다
      await route.fulfill(reply).catch(() => note(r, `${r.note} · 화면이 먼저 끊음(응답을 받을 곳 없음)`));
    })();
    pending.add(work);
    work.finally(() => pending.delete(work));
    return work;
  }

  // 브라우저 문맥 전체(새 창 · 새 탭 · 워커 포함). 가짜 판은 연 쪽의 가짜 응답(mock.mjs — 쪽에 건 길)보다 먼저 지나게 쪽에도 건다(쪽 길이 문맥 길보다 먼저).
  await context.route('**/*', handle);
  if (o.mode === 'fake') await page.route('**/*', handle);
  // 웹소켓: 미리보기 서버만 잇고, 나머지는 서버에 닿기 전에 닫는다(운영 주소는 "운영 서버"로 적는다). 쪽의 WebSocketStream · 워커(워커 안 워커까지)는 guardSockets 대역이 막고 WS_NOTE 로 알린다
  const site = new URL(o.site);
  await context.addInitScript(guardSockets, { note: WS_NOTE, base: null, worker: false });
  await context.routeWebSocket(/.*/, (ws) => {
    let u = null;
    try {
      u = new URL(ws.url());
    } catch {
      // 읽지 못한 주소도 막는다
    }
    if (u && u.host === site.host) return ws.connectToServer();
    blockWs(ws.url(), '');
    ws.close({ code: 1008, reason: 'screen-trial: blocked' });
  });

  return {
    state,
    setFlow(flow, rec) {
      state.flow = flow;
      state.rec = rec;
    },
    /** 아직 처리 중인 서버 함수 요청이 끝날 때까지(최대 ms) — 흐름을 닫기 전에 */
    async settled(ms = FORWARD_MS + 5_000) {
      let timer;
      await Promise.race([Promise.allSettled([...pending]), new Promise((res) => (timer = setTimeout(res, ms)))]);
      clearTimeout(timer);
    },
  };
}

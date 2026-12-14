/**
 * 가짜 Supabase REST(PostgREST 흉내) — 시험 전용. 실제 DB 에 닿지 않는다.
 *
 * - respond(url, data, accept): 조회 요청 하나에 대한 응답 행. 빌드(서버)와 브라우저 가로채기(Playwright route)가 함께 쓴다.
 *   흉내 내는 것: eq · neq · is · lt · lte · gt · gte · in · not.(연산) · or=(…) 필터(괄호 안 쉼표 포함), order, offset·limit, 한 행(object) 응답.
 *   그리고 다대일 빈 끼워 넣기 거르기(PostgREST "Empty Embed" · "Null filtering on Embedded Resources"):
 *   select=…,ek:events() 또는 events!inner() + ek.kind=in.(…) + ek=is.null | ek=not.is.null. 외래 키 칸은 표 이름에서 끝 s 를 뗀 이름 + _id(events → event_id),
 *   끼워 넣는 표는 방문자 규칙대로 is_visible 이 false 인 행이 보이지 않는다(events_read). 끼워 넣은 칸은 응답에 싣지 않는다(빈 끼워 넣기).
 * - startFakeSupabase({ port, data }): 위 응답을 돌려주는 HTTP 서버. 빌드 때 PUBLIC_SUPABASE_URL 을 이 주소로 두면
 *   빌드가 가짜 글로 정적 글 페이지를 만든다(npm run build:fake, 글 페이지 Lighthouse·화면 시험용).
 *   서버는 쓰기(POST·PATCH·DELETE)를 받지 않는다. 단 합격 실적 표(9단계)는 방문자(anon) 규칙대로 거절한다(아래).
 * - 합격 실적 표(result_entries · result_entry_totals · result_settings)와 실명 함수는 verify/fake-results.mjs 의 DB 규칙으로 답한다:
 *   방문자 칸만 읽기(밖 칸 · select=* 는 42501), 숨긴 줄 안 보임, 고른 칸만 돌려줌, 센터 거르기(cs.{…}), 쓰기 · 실명 함수 42501,
 *   data 에 표 열쇠가 없으면 표 없음(404 PGRST205 — 운영 DB 적용 전).
 * - answer(url, data, opts): 위 둘을 합친 응답 { status, json, headers } — 화면 시험의 Playwright route 에서 그대로 fulfill 한다.
 */
import http from 'node:http';
import { resultRest, resultRpc } from './fake-results.mjs';

function parseValue(raw) {
  if (raw === 'null') return null;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return raw;
}

/** "eq.songdo" → (row, column) => boolean. "not.in.(a,b)" 은 뒤 조건의 반대(PostgREST 처럼 값이 null 이면 거짓). */
function condition(column, expr) {
  if (expr.startsWith('not.')) {
    const inner = condition(column, expr.slice(4));
    return (row) => row[column] !== null && row[column] !== undefined && !inner(row);
  }
  const dot = expr.indexOf('.');
  const op = expr.slice(0, dot);
  const raw = expr.slice(dot + 1);
  const value = parseValue(raw);
  const cmp = (a, b) => (typeof a === 'number' ? a - Number(b) : String(a).localeCompare(String(b)));
  return (row) => {
    const v = row[column];
    switch (op) {
      case 'eq':
        return String(v) === String(value);
      case 'neq':
        return String(v) !== String(value);
      case 'is':
        return value === null ? v === null || v === undefined : v === value;
      case 'lt':
        return v !== null && v !== undefined && cmp(v, value) < 0;
      case 'lte':
        return v !== null && v !== undefined && cmp(v, value) <= 0;
      case 'gt':
        return v !== null && v !== undefined && cmp(v, value) > 0;
      case 'gte':
        return v !== null && v !== undefined && cmp(v, value) >= 0;
      case 'in':
        return raw.replace(/^\(|\)$/g, '').split(',').includes(String(v));
      default:
        return true;
    }
  };
}

/** 괄호 밖 쉼표로만 나눈다(event_id.not.in.(a,b) 안의 쉼표는 그대로) */
function splitTop(s) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** or=(center_id.eq.songdo,center_id.is.null) */
function orCondition(expr) {
  const parts = splitTop(expr.replace(/^\(|\)$/g, ''));
  const tests = parts.map((p) => {
    const dot = p.indexOf('.');
    return condition(p.slice(0, dot), p.slice(dot + 1));
  });
  return (row) => tests.some((t) => t(row));
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'or', 'columns']);

/** select 의 끼워 넣기 "ek:events()" · "events!inner()" → [{ alias, table, inner }] */
function embedsOf(select) {
  if (!select) return [];
  return splitTop(select).flatMap((item) => {
    const m = item.trim().match(/^(?:(\w+):)?(\w+)(!inner)?\((.*)\)$/);
    return m ? [{ alias: m[1] ?? m[2], table: m[2], inner: Boolean(m[3]) }] : [];
  });
}

/** 끼워 넣기마다 행 → 맞는 끼워 넣은 행(없으면 null) */
function embedMatcher(embed, params, data) {
  const fk = `${embed.table.replace(/s$/, '')}_id`;
  const tests = [];
  for (const [key, value] of params) {
    if (key.startsWith(`${embed.alias}.`)) tests.push(condition(key.slice(embed.alias.length + 1), value));
  }
  const visible = (data[embed.table] ?? []).filter((r) => r.is_visible !== false && tests.every((t) => t(r)));
  return (row) => visible.find((r) => row[fk] !== null && row[fk] !== undefined && String(r.id) === String(row[fk])) ?? null;
}

/**
 * @param {string} url 요청 주소(…/rest/v1/{표}?…)
 * @param {Record<string, object[]>} data 표 이름 → 행 목록
 * @returns {object[]}
 */
export function respond(url, data) {
  const u = new URL(url);
  const table = u.pathname.split('/').pop();
  // 합격 실적 표: 방문자 규칙(칸 권한 · RLS · 고른 칸). 거절이면 던진다(시험이 조용히 지나가지 않게) — 상태 코드가 필요하면 answer().
  const fixed = resultRest({ method: 'GET', url: u, admin: null, tables: data });
  if (fixed) {
    if (fixed.status >= 400) {
      throw Object.assign(new Error(`가짜 DB 거절 ${fixed.status} ${fixed.json?.code}: ${fixed.json?.message}`), { status: fixed.status, body: fixed.json });
    }
    return Array.isArray(fixed.json) ? fixed.json : [fixed.json];
  }
  let rows = [...(data[table] ?? [])];
  const embeds = embedsOf(u.searchParams.get('select'));
  const embedded = new Map(embeds.map((e) => [e.alias, { ...e, match: embedMatcher(e, u.searchParams, data) }]));
  for (const e of embedded.values()) if (e.inner) rows = rows.filter((r) => e.match(r) !== null);
  for (const [key, value] of u.searchParams) {
    const head = key.split('.')[0];
    if (embedded.has(head)) {
      // ek=is.null(그런 짝이 없음) · ek=not.is.null(있음). ek.kind=… 는 끼워 넣기 쪽 거르기(embedMatcher)라 여기서 건너뛴다
      if (key === head) {
        const e = embedded.get(head);
        if (value === 'is.null') rows = rows.filter((r) => e.match(r) === null);
        else if (value === 'not.is.null') rows = rows.filter((r) => e.match(r) !== null);
        else throw new Error(`가짜 DB: 끼워 넣기 ${key}=${value} 는 흉내 내지 않습니다`);
      }
    } else if (key === 'or') rows = rows.filter(orCondition(value));
    else if (!RESERVED.has(key)) rows = rows.filter(condition(key, value));
  }
  const order = u.searchParams.get('order');
  if (order) {
    const keys = order.split(',').map((o) => {
      const [col, dir = 'asc'] = o.split('.');
      return { col, desc: dir === 'desc' };
    });
    rows.sort((a, b) => {
      for (const { col, desc } of keys) {
        const x = a[col];
        const y = b[col];
        if (x === y) continue;
        if (x === null || x === undefined) return 1;
        if (y === null || y === undefined) return -1;
        const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
        if (c !== 0) return desc ? -c : c;
      }
      return 0;
    });
  }
  const offset = Number(u.searchParams.get('offset') ?? 0);
  const limit = u.searchParams.has('limit') ? Number(u.searchParams.get('limit')) : rows.length;
  return rows.slice(offset, offset + limit);
}

/**
 * 요청 하나의 응답(방문자 anon). opts: { method='GET', body=null, accept='', prefer='' }.
 * 돌려줌: { status, json, headers }(json 이 undefined 면 본문 없음). 실적 표 · 실명 함수는 DB 규칙, 그 밖의 표는 respond 와 같다(읽기만).
 */
export function answer(url, data, { method = 'GET', body = null, accept = '', prefer = '' } = {}) {
  const u = new URL(url);
  if (u.pathname.includes('/rpc/')) {
    const fn = u.pathname.split('/').pop();
    const r = resultRpc({ fn, args: body ?? {}, admin: null, tables: data });
    if (!r) return { status: 404, json: { code: 'PGRST202', message: `Could not find the function public.${fn} in the schema cache`, details: null, hint: null }, headers: {} };
    if (r.error) return { status: r.error.code === '42501' ? 401 : 404, json: { ...r.error, details: null, hint: null }, headers: {} };
    return { status: 200, json: r.data, headers: {} };
  }
  const fixed = resultRest({ method, url: u, body, accept, prefer, admin: null, tables: data });
  if (fixed) return fixed;
  if (method !== 'GET' && method !== 'HEAD') return { status: 405, json: { message: '가짜 서버는 읽기만 합니다.' }, headers: {} };
  const rows = respond(u.href, data);
  if (wantsObject(accept)) {
    return rows.length ? { status: 200, json: rows[0], headers: {} } : { status: 406, json: { code: 'PGRST116', message: 'no rows' }, headers: {} };
  }
  return { status: 200, json: method === 'HEAD' ? undefined : rows, headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` } };
}

/** 한 행 응답(Accept: application/vnd.pgrst.object+json)이면 true */
export function wantsObject(accept) {
  return /vnd\.pgrst\.object/.test(accept ?? '');
}

const RESULT_PATHS = new Set(['result_entries', 'result_entry_totals', 'result_settings']);

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, HEAD, POST, PATCH, DELETE, OPTIONS',
  'access-control-expose-headers': 'content-range',
};

/**
 * @param {{ port: number, data: Record<string, object[]>, files?: Record<string, { type: string, body: string }> }} opts
 * @returns {Promise<http.Server>}
 */
export function startFakeSupabase({ port, data, files = {} }) {
  const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS);
      return res.end();
    }
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    const file = files[url.pathname];
    if (file) {
      res.writeHead(200, { ...CORS, 'content-type': file.type });
      return res.end(file.body);
    }
    const table = url.pathname.split('/').pop() ?? '';
    if (url.pathname.startsWith('/rest/v1/') && (url.pathname.includes('/rpc/') || RESULT_PATHS.has(table))) {
      // 합격 실적 표 · 함수: 방문자 규칙으로 답한다(쓰기 · 실명 함수는 거절)
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let body = null;
        try {
          body = text ? JSON.parse(text) : null;
        } catch {
          body = null;
        }
        const r = answer(url.href, data, { method: req.method ?? 'GET', body, accept: String(req.headers.accept ?? ''), prefer: String(req.headers.prefer ?? '') });
        res.writeHead(r.status, { ...CORS, 'content-type': 'application/json', ...r.headers });
        res.end(r.json === undefined || req.method === 'HEAD' ? '' : JSON.stringify(r.json));
      });
      return;
    }
    if (!url.pathname.startsWith('/rest/v1/') || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(405, { ...CORS, 'content-type': 'application/json' });
      return res.end(JSON.stringify({ message: '가짜 서버는 읽기만 합니다.' }));
    }
    const rows = respond(url.href, data);
    if (wantsObject(req.headers.accept)) {
      if (!rows.length) {
        res.writeHead(406, { ...CORS, 'content-type': 'application/json' });
        return res.end(JSON.stringify({ code: 'PGRST116', message: 'no rows' }));
      }
      res.writeHead(200, { ...CORS, 'content-type': 'application/json' });
      return res.end(JSON.stringify(rows[0]));
    }
    res.writeHead(200, {
      ...CORS,
      'content-type': 'application/json',
      'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}`,
    });
    res.end(req.method === 'HEAD' ? '' : JSON.stringify(rows));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

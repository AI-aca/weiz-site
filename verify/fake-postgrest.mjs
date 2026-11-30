/**
 * 가짜 Supabase REST(PostgREST 흉내) — 시험 전용. 실제 DB 에 닿지 않는다.
 *
 * - respond(url, data, accept): 조회 요청 하나에 대한 응답 행. 빌드(서버)와 브라우저 가로채기(Playwright route)가 함께 쓴다.
 *   흉내 내는 것: eq · neq · is · lt · lte · gt · gte · in · or=(…) 필터, order, offset·limit, 한 행(object) 응답.
 * - startFakeSupabase({ port, data }): 위 응답을 돌려주는 HTTP 서버. 빌드 때 PUBLIC_SUPABASE_URL 을 이 주소로 두면
 *   빌드가 가짜 글로 정적 글 페이지를 만든다(npm run build:fake, 글 페이지 Lighthouse·화면 시험용).
 *   서버는 쓰기(POST·PATCH·DELETE)를 받지 않는다.
 */
import http from 'node:http';

function parseValue(raw) {
  if (raw === 'null') return null;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return raw;
}

/** "eq.songdo" → (row, column) => boolean */
function condition(column, expr) {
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

/** or=(center_id.eq.songdo,center_id.is.null) */
function orCondition(expr) {
  const parts = expr.replace(/^\(|\)$/g, '').split(',');
  const tests = parts.map((p) => {
    const dot = p.indexOf('.');
    return condition(p.slice(0, dot), p.slice(dot + 1));
  });
  return (row) => tests.some((t) => t(row));
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'or', 'columns']);

/**
 * @param {string} url 요청 주소(…/rest/v1/{표}?…)
 * @param {Record<string, object[]>} data 표 이름 → 행 목록
 * @returns {object[]}
 */
export function respond(url, data) {
  const u = new URL(url);
  const table = u.pathname.split('/').pop();
  let rows = [...(data[table] ?? [])];
  for (const [key, value] of u.searchParams) {
    if (key === 'or') rows = rows.filter(orCondition(value));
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

/** 한 행 응답(Accept: application/vnd.pgrst.object+json)이면 true */
export function wantsObject(accept) {
  return /vnd\.pgrst\.object/.test(accept ?? '');
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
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

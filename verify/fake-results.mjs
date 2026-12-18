/**
 * 화면 시험용 가짜 DB 규칙 — 합격 실적 학생별 줄(글 자동화 9단계). 실제 DB 에 닿지 않는다.
 * supabase/result-entries.sql(9A · 9B · 9C)과 supabase/tests/result-entries-test.sql 의 결과를 줄 단위로 옮겼다.
 * 화면이 실제 DB 가 거절할 요청을 보내면 같은 코드 · 같은 문구로 거절해 시험이 실패하게 한다.
 *
 * 쓰는 곳:
 *   - verify/fake-postgrest.mjs  방문자(anon) 빌드 · 브라우저 가로채기(respond · answer · startFakeSupabase)
 *   - src/lib/admin/__tests__/mock.mjs · db-rules.mjs  관리자 화면 가짜 응답(로그인한 원장님 · 운영실)
 *   - src/lib/__tests__/results-db.test.mjs  이 규칙이 시험 SQL 과 같은지
 *
 * 흉내 내는 규칙(PR #74 "가짜 DB 규칙 10개"):
 *   ① 운영실 규칙(result_entries_guard): 숨김만 넣기 · center_ids = [center_id] · 보일 센터/넣은 센터 바꾸기 거절 · 공개 줄은 숨기기만
 *      (내용 비교에서 is_visible · updated_at · reviewed_* · masked_name 제외) · 지우기 원장님만. 문구 · 코드(42501) 그대로.
 *   ② masked_name 생성(result_mask_name), 직접 쓰기 428C9.
 *   ③ 칸 권한: anon 14칸 · authenticated 16칸 밖 칸 읽기(select=* · select 없음 · 거르기 · 정렬 · 돌려받기 포함) 42501, 쓰기 칸 권한 밖 42501.
 *   ④ RLS: 읽기 is_visible or can_manage(center_id), 쓰기 can_manage(center_id)(다른 센터 줄 고치기/지우기 0줄, 새 값 거절 42501).
 *   ⑤ 값 검사: 보일 센터 중복 23514 · 없는 센터 23503 · 제약 23514(이름순) · not null 23502 · 넣은 센터 외래키 23503.
 *   ⑥ reviewed_at/by(공개 여부가 바뀔 때만), updated_at(고칠 때) 트리거.
 *   ⑦ rpc result_entries_private(p_ids): can_manage(center_id) 줄만, anon 42501.
 *   ⑧ 보기 result_entry_totals: 공개 줄 묶음('all' + 센터별 unnest), 쓰기 55000.
 *   ⑨ result_settings: 읽기 누구나(anon 은 updated_by 제외), 쓰기 원장님만(운영실 넣기 42501 · 고치기/지우기 0줄), scope 검사 23503,
 *      제약 23514, updated_at/by 트리거, upsert(on_conflict=scope).
 *   ⑩ 가짜 자료는 verify/fake-data.mjs(FAKE_RESULT_ENTRIES 등, 모두 지어낸 [가짜] 값).
 *   + 표 없음(운영 DB 적용 전): tables 에 그 표 열쇠가 없으면 404 PGRST205(보기는 result_entry_totals 열쇠로 본다).
 *
 * 흉내 내지 않는 것: SQL Editor(시스템 접속) 길 · 통계(pg_stats) · 오류 DETAIL/HINT · 같은 거래 안 여러 요청.
 * 한 요청 = 한 문장(= 한 거래): 여러 줄 넣기 · 고치기에서 한 줄이라도 거절되면 표는 그대로다.
 */
import { readFileSync } from 'node:fs';

const FALLBACK = JSON.parse(readFileSync(new URL('../src/data/centers.fallback.json', import.meta.url), 'utf8'));
/** 외래키 · 보일 센터 검사에 쓰는 센터 id(centers 표가 tables 에 있으면 그것) */
export const CENTER_IDS = FALLBACK.map((c) => c.id);

export const RESULT_TABLES = new Set(['result_entries', 'result_entry_totals', 'result_settings']);

/** result_entries 칸(9A 순서) */
export const ENTRY_COLUMNS = [
  'id', 'center_id', 'center_ids', 'category', 'institution', 'detail', 'school_year', 'year_before', 'student_name', 'masked_name',
  'origin_school', 'origin_grade', 'is_priority', 'is_early', 'memo', 'sort_key', 'import_batch', 'is_visible', 'created_at', 'updated_at',
  'reviewed_at', 'reviewed_by',
];
/** 9B 칸 권한 */
export const ANON_SELECT = ['id', 'center_ids', 'category', 'institution', 'detail', 'school_year', 'year_before', 'masked_name', 'origin_school', 'origin_grade', 'is_priority', 'is_early', 'sort_key', 'is_visible'];
export const AUTH_SELECT = [...ANON_SELECT, 'center_id', 'updated_at'];
export const AUTH_INSERT = ['id', 'center_id', 'center_ids', 'category', 'institution', 'detail', 'school_year', 'year_before', 'student_name', 'origin_school', 'origin_grade', 'is_priority', 'is_early', 'memo', 'sort_key', 'import_batch', 'is_visible'];
export const AUTH_UPDATE = AUTH_INSERT.filter((c) => c !== 'id');
/** 9C */
export const TOTAL_COLUMNS = ['scope', 'category', 'school_year', 'year_before', 'n'];
export const SETTINGS_COLUMNS = ['scope', 'year_view', 'periods', 'current_year', 'range_from', 'updated_at', 'updated_by'];
export const SETTINGS_ANON_SELECT = SETTINGS_COLUMNS.filter((c) => c !== 'updated_by');

export const CATEGORIES = ['gifted_school', 'science_hs', 'elite_hs', 'gifted_center', 'contest'];
const PERIODS = ['this_year', 'last_year', 'range'];

/** "내용 그대로" 비교에서 빼는 칸(result_entries_guard 의 skip) */
const GUARD_SKIP = ['is_visible', 'updated_at', 'reviewed_at', 'reviewed_by', 'masked_name'];

export const TEXT = {
  deleteOwner: '실적 줄은 총괄 관리자만 지울 수 있습니다. 숨기기를 쓰세요.',
  insertVisible: '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.',
  insertCenters: '센터 관리자는 자기 센터만 보일 센터로 넣을 수 있습니다. 다른 센터 추가는 총괄 관리자에게 요청하세요.',
  centersOwner: '보일 센터는 총괄 관리자만 바꿀 수 있습니다.',
  visibleLocked: '공개 중인 실적은 총괄 관리자만 고칠 수 있습니다. 숨기기만 할 수 있습니다.',
  publishOwner: '실적 공개는 총괄 관리자만 할 수 있습니다.',
  dupCenter: '보일 센터에 같은 센터가 두 번 있습니다.',
  unknownCenter: '보일 센터에 없는 센터가 있습니다.',
  settingsScope: '설정 범위는 all 또는 센터 id 입니다.',
};

export class FakeDbError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
const err = (code, message) => {
  throw new FakeDbError(code, message);
};
const denyTable = (t) => err('42501', `permission denied for ${t === 'result_entry_totals' ? 'view' : 'table'} ${t}`);

// ── 값 도우미(Postgres 와 같게) ───────────────────────────

/** btrim(x): 앞뒤 빈칸(' ')만 */
export const btrim = (s) => String(s).replace(/^ +| +$/g, '');
const clen = (s) => [...String(s)].length;
const CNTRL = /[\u0000-\u001f\u007f-\u009f]/;

/** public.result_mask_name(n) */
export function maskName(n) {
  if (n === null || n === undefined) return null;
  const c = [...btrim(n)];
  if (c.length === 0) return '';
  if (c.length === 1) return 'O';
  if (c.length === 2) return `${c[0]}O`;
  return `${c[0]}${'O'.repeat(c.length - 2)}${c[c.length - 1]}`;
}

/** public.can_manage(center_id) — db-rules.mjs canManage 와 같다 */
export function canManage(admin, centerId) {
  if (!admin) return false;
  return admin.role === 'owner' || (admin.role === 'manager' && admin.center_id === (centerId ?? null));
}
const isOwner = (admin) => admin?.role === 'owner';

const norm = (v) => JSON.stringify(v === undefined ? null : v);
/** to_jsonb(old) - skip 와 to_jsonb(new) - skip 비교 */
function sameExcept(a, b, skip) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => !skip.includes(k)));
  for (const k of keys) if (norm(a[k]) !== norm(b[k])) return false;
  return true;
}

/** smallint · int 칸: 정수 글자만(아니면 22P02), 범위 밖 22003 */
function intCol(v, type, col) {
  if (v === null || v === undefined) return null;
  const text = String(v);
  if (typeof v === 'boolean' || !/^\s*[+-]?\d+\s*$/.test(text)) err('22P02', `invalid input syntax for type ${type}: "${text}"`);
  const n = Number(text);
  const max = type === 'smallint' ? 32767 : 2147483647;
  if (Math.abs(n) > max) err('22003', `value "${text.trim()}" is out of range for type ${type}`);
  void col;
  return n;
}
function boolCol(v) {
  if (v === null || v === undefined) return v ?? null;
  if (v === true || v === 'true') return true;
  if (v === false || v === 'false') return false;
  err('22P02', `invalid input syntax for type boolean: "${String(v)}"`);
}
function textArr(v) {
  if (v === null || v === undefined) return null;
  if (!Array.isArray(v)) err('22P02', `malformed array literal: "${String(v)}"`);
  return v.map((x) => (x === null ? null : String(x)));
}

/** 칸 형 맞추기(넣기 · 고치기 값) */
function castEntry(row) {
  for (const k of ['school_year', 'origin_grade']) if (k in row) row[k] = intCol(row[k], 'smallint', k);
  if ('sort_key' in row) row.sort_key = intCol(row.sort_key, 'integer', 'sort_key');
  for (const k of ['year_before', 'is_priority', 'is_early', 'is_visible']) if (k in row) row[k] = boolCol(row[k]);
  if ('center_ids' in row) row.center_ids = textArr(row.center_ids);
  for (const k of ['center_id', 'category', 'institution', 'detail', 'student_name', 'origin_school', 'memo', 'import_batch']) {
    if (k in row && row[k] !== null && row[k] !== undefined) row[k] = String(row[k]);
  }
  return row;
}

/**
 * 문장 단위 검사(줄을 보기 전 — 맞는 줄이 0개여도 거절): 없는 칸 PGRST204 → 생성 칸 직접 쓰기 428C9 → 표 · 칸 쓰기 권한 42501.
 * 실제 DB 는 생성 칸 오류를 구문 분석 때 내므로 권한보다 먼저다(시험 SQL 105 · 408).
 */
export function writePrivileges(table, op, admin, keys) {
  const all = table === 'result_entries' ? ENTRY_COLUMNS : SETTINGS_COLUMNS;
  const unknown = keys.find((k) => !all.includes(k));
  if (unknown) err('PGRST204', `Could not find the '${unknown}' column of '${table}' in the schema cache`);
  if (table === 'result_entries' && keys.includes('masked_name')) {
    err('428C9', op === 'INSERT' ? 'cannot insert a non-DEFAULT value into column "masked_name"' : 'column "masked_name" can only be updated to DEFAULT');
  }
  if (!admin) denyTable(table);
  if (table === 'result_entries') {
    if (op === 'INSERT' && keys.some((k) => !AUTH_INSERT.includes(k))) denyTable(table);
    if (op === 'UPDATE' && keys.some((k) => !AUTH_UPDATE.includes(k))) denyTable(table);
  }
}

// ── result_entries 쓰기 한 줄 ─────────────────────────────

const ENTRY_NOT_NULL = ['id', 'center_id', 'center_ids', 'category', 'institution', 'year_before', 'student_name', 'is_priority', 'is_early', 'is_visible', 'created_at', 'updated_at'];

/** 9A 제약(이름순 — 실제 DB 가 검사하는 순서). 값이 null 이면 통과(SQL check 의 null). */
const ENTRY_CHECKS = [
  ['result_entries_batch_len', (r) => r.import_batch === null || (clen(r.import_batch) >= 1 && clen(r.import_batch) <= 40)],
  ['result_entries_category_chk', (r) => CATEGORIES.includes(r.category)],
  ['result_entries_center_ids_chk', (r) => r.center_ids.length >= 1 && r.center_ids.length <= 5 && r.center_ids.includes(r.center_id) && !r.center_ids.includes(null)],
  ['result_entries_detail_len', (r) => r.detail === null || (clen(r.detail) >= 1 && clen(r.detail) <= 40 && btrim(r.detail) !== '')],
  ['result_entries_grade_chk', (r) => r.origin_grade === null || (r.origin_grade >= 1 && r.origin_grade <= 6)],
  ['result_entries_institution_len', (r) => clen(r.institution) >= 1 && clen(r.institution) <= 60 && btrim(r.institution) !== ''],
  ['result_entries_memo_len', (r) => r.memo === null || clen(r.memo) <= 300],
  ['result_entries_name_chk', (r) => r.student_name === btrim(r.student_name) && clen(r.student_name) >= 1 && clen(r.student_name) <= 20 && !CNTRL.test(r.student_name)],
  ['result_entries_origin_len', (r) => r.origin_school === null || (clen(r.origin_school) >= 1 && clen(r.origin_school) <= 20 && btrim(r.origin_school) !== '')],
  ['result_entries_year_before_chk', (r) => !r.year_before || r.school_year !== null],
  ['result_entries_year_chk', (r) => r.school_year === null || (r.school_year >= 2000 && r.school_year <= 2100)],
];

const ENTRY_DEFAULTS = {
  detail: null, school_year: null, year_before: false, origin_school: null, origin_grade: null, is_priority: false, is_early: false,
  memo: null, sort_key: null, import_batch: null, is_visible: false, reviewed_at: null, reviewed_by: null,
};

let idSeq = 0;
/** gen_random_uuid() 대신 겹치지 않는 가짜 uuid */
export function fakeUuid() {
  idSeq += 1;
  return `00000000-0000-4000-8000-${String(900000000000 + idSeq).padStart(12, '0')}`;
}

/**
 * 쓰기 한 줄 판정(트리거 · 생성 칸 · RLS · 제약 · 외래키 순서는 실제 DB 와 같다).
 * op: 'INSERT' | 'UPDATE' | 'DELETE', admin: 로그인한 관리자(null = 방문자 anon), old: 지금 줄(INSERT 는 null), values: 보낸 값.
 * 돌려줌: { skip: true }(RLS 로 그 줄이 안 보임 → 0줄) | { error: { code, message } } | { row }(DELETE 는 null)
 */
export function entryWrite({ op, admin, old = null, values = null, now, centers = CENTER_IDS }) {
  try {
    // ② · ③ 없는 칸 · 생성 칸 직접 쓰기 · 표 · 칸 권한
    writePrivileges('result_entries', op, admin, values ? Object.keys(values) : []);
    // ④ RLS using(고치기 · 지우기는 다룰 수 있는 줄만)
    if (old && !canManage(admin, old.center_id)) return { skip: true };
    if (op === 'DELETE') {
      if (!isOwner(admin)) err('42501', TEXT.deleteOwner);
      return { row: null };
    }
    const row = castEntry(op === 'INSERT' ? { ...ENTRY_DEFAULTS, id: fakeUuid(), created_at: now, updated_at: now, ...values } : { ...old, ...values });
    // BEFORE 트리거 이름순: result_entries_check → result_entries_guard
    // ⑤ result_entries_check
    if (typeof row.student_name === 'string') row.student_name = btrim(row.student_name);
    const ids = Array.isArray(row.center_ids) ? row.center_ids : [];
    if (new Set(ids).size !== ids.length && ids.some((c, i) => ids.indexOf(c) !== i)) err('23514', TEXT.dupCenter);
    if (ids.some((c) => c !== null && !centers.includes(c))) err('23503', TEXT.unknownCenter);
    if (op === 'UPDATE') row.updated_at = now;
    // ⑥ · ① result_entries_guard
    if (op === 'INSERT') {
      row.reviewed_at = null;
      row.reviewed_by = null;
      if (row.is_visible) Object.assign(row, { reviewed_at: now, reviewed_by: admin.id ?? null });
    } else {
      row.reviewed_at = old.reviewed_at ?? null;
      row.reviewed_by = old.reviewed_by ?? null;
      if (norm(row.is_visible) !== norm(old.is_visible)) Object.assign(row, { reviewed_at: now, reviewed_by: admin.id ?? null });
    }
    if (!isOwner(admin)) {
      if (op === 'INSERT') {
        if (row.is_visible) err('42501', TEXT.insertVisible);
        if (norm(row.center_ids) !== norm([row.center_id])) err('42501', TEXT.insertCenters);
      } else {
        if (norm(row.center_id) !== norm(old.center_id) || norm(row.center_ids) !== norm(old.center_ids)) err('42501', TEXT.centersOwner);
        if (old.is_visible) {
          if (row.is_visible || !sameExcept(old, row, GUARD_SKIP)) err('42501', TEXT.visibleLocked);
        } else if (row.is_visible) err('42501', TEXT.publishOwner);
      }
    }
    // ② 생성 칸
    row.masked_name = maskName(row.student_name);
    // ④ RLS with check
    if (!canManage(admin, row.center_id)) err('42501', 'new row violates row-level security policy for table "result_entries"');
    // ⑤ not null → check(이름순) → 외래키(center_id)
    for (const c of ENTRY_NOT_NULL) {
      if (row[c] === null || row[c] === undefined) err('23502', `null value in column "${c}" of relation "result_entries" violates not-null constraint`);
    }
    for (const [name, ok] of ENTRY_CHECKS) if (!ok(row)) err('23514', `new row for relation "result_entries" violates check constraint "${name}"`);
    if (!centers.includes(row.center_id)) {
      err('23503', 'insert or update on table "result_entries" violates foreign key constraint "result_entries_center_id_fkey"');
    }
    return { row };
  } catch (e) {
    if (e instanceof FakeDbError) return { error: { code: e.code, message: e.message } };
    throw e;
  }
}

// ── 보기 · 함수 ─────────────────────────────────────────

/** 보기 result_entry_totals(9C): 공개 줄 수. scope 'all' = 통합(한 줄 한 번), 센터 id = center_ids 에 든 줄 */
export function entryTotals(rows) {
  const groups = new Map();
  const add = (scope, r) => {
    const key = JSON.stringify([scope, r.category, r.school_year ?? null, r.year_before === true]);
    const g = groups.get(key) ?? { scope, category: r.category, school_year: r.school_year ?? null, year_before: r.year_before === true, n: 0 };
    g.n += 1;
    groups.set(key, g);
  };
  for (const r of rows) {
    if (r.is_visible !== true) continue;
    add('all', r);
    for (const c of r.center_ids ?? []) add(c, r);
  }
  return [...groups.values()];
}

/** rpc result_entries_private(p_ids)(9B): anon 42501, 그 밖은 can_manage(center_id) 줄만 */
export function privateRows({ admin, rows, ids = null }) {
  if (!admin) return { error: { code: '42501', message: 'permission denied for function result_entries_private' } };
  const want = ids === null || ids === undefined ? null : ids.map(String);
  return {
    data: rows
      .filter((r) => canManage(admin, r.center_id) && (want === null || want.includes(String(r.id))))
      .map((r) => ({ id: r.id, student_name: r.student_name, memo: r.memo ?? null, import_batch: r.import_batch ?? null, created_at: r.created_at ?? null, reviewed_at: r.reviewed_at ?? null, reviewed_by: r.reviewed_by ?? null })),
  };
}

/** 이 파일이 맡는 rpc. 아니면 null */
export function resultRpc({ fn, args, admin, tables }) {
  if (fn !== 'result_entries_private') return null;
  if (!tables || !('result_entries' in tables)) return { error: { code: 'PGRST202', message: 'Could not find the function public.result_entries_private(p_ids) in the schema cache' } };
  return privateRows({ admin, rows: tables.result_entries ?? [], ids: args?.p_ids ?? null });
}

// ── result_settings 쓰기 한 줄 ────────────────────────────

const SETTINGS_CHECKS = [
  ['result_settings_periods_chk', (r) => r.periods.every((p) => PERIODS.includes(p)) && !r.periods.includes(null)],
  ['result_settings_range_chk', (r) => r.range_from === null || (r.current_year !== null && r.range_from >= 2000 && r.range_from <= r.current_year)],
  ['result_settings_range_need', (r) => !r.periods.includes('range') || r.range_from !== null],
  ['result_settings_year_chk', (r) => r.current_year === null || (r.current_year >= 2000 && r.current_year <= 2100)],
  ['result_settings_year_need', (r) => !r.year_view || r.current_year !== null],
];

/** 설정 한 줄 판정. 돌려줌은 entryWrite 와 같다 */
export function settingsWrite({ op, admin, old = null, values = null, now, centers = CENTER_IDS }) {
  try {
    writePrivileges('result_settings', op, admin, values ? Object.keys(values) : []);
    // RLS using(is_owner): 운영실은 고치기 · 지우기 0줄
    if (old && !isOwner(admin)) return { skip: true };
    if (op === 'DELETE') return { row: null };
    const row = op === 'INSERT' ? { year_view: false, periods: [], current_year: null, range_from: null, updated_by: null, ...values } : { ...old, ...values };
    row.year_view = boolCol(row.year_view);
    row.periods = textArr(row.periods);
    row.current_year = intCol(row.current_year, 'smallint');
    row.range_from = intCol(row.range_from, 'smallint');
    // 트리거 result_settings_touch
    if (row.scope != null && row.scope !== 'all' && !centers.includes(row.scope)) err('23503', TEXT.settingsScope);
    row.updated_at = now;
    row.updated_by = admin.id ?? null;
    if (!isOwner(admin)) err('42501', 'new row violates row-level security policy for table "result_settings"');
    for (const c of ['scope', 'year_view', 'periods', 'updated_at']) {
      if (row[c] === null || row[c] === undefined) err('23502', `null value in column "${c}" of relation "result_settings" violates not-null constraint`);
    }
    for (const [name, ok] of SETTINGS_CHECKS) if (!ok(row)) err('23514', `new row for relation "result_settings" violates check constraint "${name}"`);
    return { row };
  } catch (e) {
    if (e instanceof FakeDbError) return { error: { code: e.code, message: e.message } };
    throw e;
  }
}

// ── PostgREST 요청 흉내 ───────────────────────────────────

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'or', 'and', 'columns', 'on_conflict']);

/** select 글자 → 칸 이름 목록. '*' 또는 없음은 ['*'] */
export function selectColumns(select) {
  if (select === null || select === undefined || select.trim() === '') return ['*'];
  return select
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const noCast = s.split('::')[0];
      const colon = noCast.indexOf(':');
      return (colon >= 0 ? noCast.slice(colon + 1) : noCast).replace(/^"|"$/g, '').trim();
    });
}

function parseValue(raw) {
  if (raw === 'null') return null;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return raw;
}
const listOf = (raw, open, close) => raw.replace(new RegExp(`^\\${open}|\\${close}$`, 'g'), '').split(',').filter((x) => x !== '').map((x) => x.replace(/^"|"$/g, ''));

/** 'eq.x' · 'not.eq.x' · 'in.(a,b)' · 'cs.{a}' … → (row) => boolean. 모르는 연산은 400 으로 거절(시험이 조용히 지나가지 않게) */
function condition(column, expr) {
  let negate = false;
  if (expr.startsWith('not.')) {
    negate = true;
    expr = expr.slice(4);
  }
  const dot = expr.indexOf('.');
  const op = expr.slice(0, dot);
  const raw = expr.slice(dot + 1);
  const value = parseValue(raw);
  const cmp = (a, b) => (typeof a === 'number' ? a - Number(b) : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
  const has = (v) => v !== null && v !== undefined;
  let test;
  if (op === 'eq') test = (v) => has(v) && String(v) === String(value);
  else if (op === 'neq') test = (v) => has(v) && String(v) !== String(value);
  else if (op === 'is') test = (v) => (value === null ? !has(v) : v === value);
  else if (op === 'lt') test = (v) => has(v) && cmp(v, value) < 0;
  else if (op === 'lte') test = (v) => has(v) && cmp(v, value) <= 0;
  else if (op === 'gt') test = (v) => has(v) && cmp(v, value) > 0;
  else if (op === 'gte') test = (v) => has(v) && cmp(v, value) >= 0;
  else if (op === 'in') test = (v) => has(v) && listOf(raw, '(', ')').includes(String(v));
  else if (op === 'cs') test = (v) => Array.isArray(v) && listOf(raw, '{', '}').every((x) => v.map(String).includes(x));
  else if (op === 'cd') test = (v) => Array.isArray(v) && v.every((x) => listOf(raw, '{', '}').includes(String(x)));
  else if (op === 'like' || op === 'ilike') {
    const re = new RegExp(`^${raw.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*').replace(/_/g, '.')}$`, op === 'ilike' ? 'i' : '');
    test = (v) => has(v) && re.test(String(v));
  }
  else err('PGRST100', `failed to parse filter (${op}.${raw})`);
  return (row) => (negate ? !test(row[column]) : test(row[column]));
}

/** or=(a.eq.1,b.is.null) → [칸, 시험] 목록 */
function orParts(expr) {
  return expr
    .replace(/^\(|\)$/g, '')
    .split(/,(?![^({]*[)}])/)
    .map((p) => {
      const dot = p.indexOf('.');
      return [p.slice(0, dot), condition(p.slice(0, dot), p.slice(dot + 1))];
    });
}

/** 걸린 거르기 · 정렬이 쓰는 칸과 줄 시험 */
function filtersOf(params) {
  const cols = [];
  const tests = [];
  for (const [key, value] of params) {
    if (key === 'or') {
      const parts = orParts(value);
      cols.push(...parts.map(([c]) => c));
      tests.push((r) => parts.some(([, t]) => t(r)));
    } else if (!RESERVED.has(key)) {
      cols.push(key);
      tests.push(condition(key, value));
    }
  }
  const order = (params.get('order') ?? '')
    .split(',')
    .filter(Boolean)
    .map((o) => {
      const [col, ...mods] = o.split('.');
      return { col, desc: mods.includes('desc'), nullsFirst: mods.includes('nullsfirst') ? true : mods.includes('nullslast') ? false : mods.includes('desc') };
    });
  cols.push(...order.map((o) => o.col));
  return { cols, test: (r) => tests.every((t) => t(r)), order };
}

function sortRows(rows, order) {
  if (!order.length) return rows;
  return [...rows].sort((a, b) => {
    for (const { col, desc, nullsFirst } of order) {
      const x = a[col];
      const y = b[col];
      const xn = x === null || x === undefined;
      const yn = y === null || y === undefined;
      if (xn && yn) continue;
      if (xn || yn) return xn === nullsFirst ? -1 : 1;
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
      if (c !== 0) return desc ? -c : c;
    }
    return 0;
  });
}

/** 역할이 읽을 수 있는 칸 */
function readable(table, admin) {
  if (table === 'result_entries') return admin ? AUTH_SELECT : ANON_SELECT;
  if (table === 'result_settings') return admin ? SETTINGS_COLUMNS : SETTINGS_ANON_SELECT;
  return TOTAL_COLUMNS;
}

/** ③ 칸 권한: 고른 칸 · 거르기 · 정렬 칸이 모두 읽을 수 있는 칸이어야 한다('*' 는 표 전체 권한이 있어야 — 실적 표는 없음) */
function checkColumns(table, admin, cols) {
  const ok = readable(table, admin);
  const all = table === 'result_entries' ? ENTRY_COLUMNS : table === 'result_settings' ? SETTINGS_COLUMNS : TOTAL_COLUMNS;
  const fullTable = table === 'result_entry_totals' || (table === 'result_settings' && admin);
  for (const c of cols) {
    if (c === '*') {
      if (!fullTable) denyTable(table);
      continue;
    }
    if (!all.includes(c)) err('42703', `column ${table}.${c} does not exist`);
    if (!ok.includes(c)) denyTable(table);
  }
}

const project = (rows, cols, table) => {
  const list = cols.includes('*') ? (table === 'result_entries' ? ENTRY_COLUMNS : table === 'result_settings' ? SETTINGS_COLUMNS : TOTAL_COLUMNS) : cols;
  return rows.map((r) => Object.fromEntries(list.map((c) => [c, r[c] ?? null])));
};

function statusOf(code, admin) {
  if (code === '42501') return admin ? 403 : 401;
  if (code === 'PGRST205' || code === 'PGRST202') return 404;
  if (code === '23505' || code === '23503') return 409;
  if (code === '42703' || code === 'PGRST204') return 400;
  return 400;
}

const reply = (status, json, extra = {}) => ({ status, json, headers: extra });
const fault = (e, admin) => reply(statusOf(e.code, admin), { code: e.code, message: e.message, details: null, hint: null });

/** 표 · 보기가 있는지(tables 에 열쇠가 있어야 있음) */
function present(tables, table) {
  return Object.hasOwn(tables, table);
}

/** 읽기(GET · HEAD) 줄: RLS · 보기 계산 */
function visibleRows(table, admin, tables) {
  if (table === 'result_entries') return (tables.result_entries ?? []).filter((r) => r.is_visible === true || canManage(admin, r.center_id));
  if (table === 'result_entry_totals') return entryTotals(tables.result_entries ?? []);
  return tables.result_settings ?? [];
}

/**
 * fetch 흉내: supabase-js 질의 도구(@supabase/postgrest-js 의 PostgrestClient — sb.from · sb.rpc 와 같은 요청)를 이 규칙에 연결한다.
 * 실적 표 · 실명 함수만 답하고, 그 밖의 주소는 404. log(배열)를 주면 { method, url } 을 남긴다.
 * 예: new PostgrestClient('http://fake/rest/v1', { fetch: fakeFetch({ admin: null, tables }) })
 */
export function fakeFetch({ admin = null, tables, log = null }) {
  return async (input, init) => {
    const req = new Request(input, init);
    const text = req.method === 'GET' || req.method === 'HEAD' ? '' : await req.text();
    const body = text ? JSON.parse(text) : null;
    const url = new URL(req.url);
    log?.push({ method: req.method, url: decodeURIComponent(url.pathname + url.search) });
    if (url.pathname.includes('/rpc/')) {
      const r = resultRpc({ fn: url.pathname.split('/').pop(), args: body ?? {}, admin, tables });
      if (!r) return Response.json({ code: 'PGRST202', message: 'Could not find the function' }, { status: 404 });
      if (r.error) return Response.json({ ...r.error, details: null, hint: null }, { status: r.error.code === '42501' ? (admin ? 403 : 401) : 404 });
      return Response.json(r.data);
    }
    const r = resultRest({ method: req.method, url, body, accept: req.headers.get('accept') ?? '', prefer: req.headers.get('prefer') ?? '', admin, tables });
    if (!r) return Response.json({ code: 'PGRST205', message: 'not a result table' }, { status: 404 });
    return r.json === undefined ? new Response(null, { status: r.status, headers: r.headers }) : Response.json(r.json, { status: r.status, headers: r.headers });
  };
}

/**
 * PostgREST 요청 하나에 대한 응답. 실적 표가 아니면 null(부른 쪽이 원래대로 처리).
 * opts: { method, url(URL|string), body, accept, prefer, admin(null = anon), tables(바뀜 — 쓰기가 반영된다), now }
 * 돌려줌: { status, json, headers }(json 이 undefined 면 본문 없음)
 */
export function resultRest({ method = 'GET', url, body = null, accept = '', prefer = '', admin = null, tables, now = new Date().toISOString() }) {
  const u = typeof url === 'string' ? new URL(url) : url;
  const table = u.pathname.split('/').pop();
  if (u.pathname.includes('/rpc/') || !RESULT_TABLES.has(table)) return null;
  if (!present(tables, table)) return reply(404, { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache`, details: null, hint: null });
  const params = u.searchParams;
  const object = /vnd\.pgrst\.object/.test(accept ?? '');
  const wantsCount = /count=exact/.test(prefer ?? '');
  try {
    const { cols: filterCols, test, order } = filtersOf(params);
    if (method === 'GET' || method === 'HEAD') {
      const cols = selectColumns(params.get('select'));
      checkColumns(table, admin, [...cols, ...filterCols]);
      let rows = sortRows(visibleRows(table, admin, tables).filter(test), order);
      const total = rows.length;
      const offset = Number(params.get('offset') ?? 0);
      const limit = params.has('limit') ? Number(params.get('limit')) : rows.length;
      rows = project(rows.slice(offset, offset + limit), cols, table);
      const range = { 'content-range': `${rows.length ? `${offset}-${offset + rows.length - 1}` : '*'}/${wantsCount ? total : '*'}` };
      if (object) {
        if (rows.length !== 1) return reply(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows`, hint: null });
        return reply(200, rows[0], range);
      }
      return reply(200, method === 'HEAD' ? undefined : rows, range);
    }
    // 쓰기
    if (table === 'result_entry_totals') {
      err('55000', `cannot ${method === 'POST' ? 'insert into' : method === 'PATCH' ? 'update' : 'delete from'} view "result_entry_totals"`);
    }
    const returning = params.has('select') || /return=representation/.test(prefer ?? '');
    const retCols = returning ? selectColumns(params.get('select')) : [];
    if (returning) checkColumns(table, admin, retCols);
    if (filterCols.length) checkColumns(table, admin, filterCols);
    const op = method === 'POST' ? 'INSERT' : method === 'PATCH' ? 'UPDATE' : 'DELETE';
    if (!['POST', 'PATCH', 'DELETE'].includes(method)) return reply(405, { code: 'PGRST117', message: `Unsupported HTTP method: ${method}`, details: null, hint: null });
    const sentKeys = method === 'DELETE' ? [] : [...new Set((Array.isArray(body) ? body : [body ?? {}]).flatMap((x) => Object.keys(x ?? {})))];
    writePrivileges(table, op, admin, sentKeys);
    const list = tables[table];
    const write = table === 'result_entries' ? entryWrite : settingsWrite;
    const keyOf = (r) => (table === 'result_entries' ? r.id : r.scope);
    const done = [];
    let next = [...list];
    if (method === 'POST') {
      const many = Array.isArray(body);
      const items = many ? body : [body ?? {}];
      const keys = [...new Set(items.flatMap((x) => Object.keys(x ?? {})))];
      const merge = /resolution=merge-duplicates/.test(prefer ?? '');
      for (const item of items) {
        // supabase-js 여러 줄 넣기: 빠진 칸은 null(columns 목록, defaultToNull)
        const values = many ? Object.fromEntries(keys.map((k) => [k, item?.[k] ?? null])) : { ...(item ?? {}) };
        const existing = merge ? next.find((r) => String(keyOf(r)) === String(values.scope ?? values.id)) : null;
        let r;
        if (existing) {
          r = write({ op: 'UPDATE', admin, old: existing, values, now });
          if (r.skip) err('42501', `new row violates row-level security policy (USING expression) for table "${table}"`);
        } else {
          r = write({ op: 'INSERT', admin, values, now });
        }
        if (r.error) throw new FakeDbError(r.error.code, r.error.message);
        const key = keyOf(r.row);
        if (!existing && next.some((x) => String(keyOf(x)) === String(key))) {
          err('23505', `duplicate key value violates unique constraint "${table}_pkey"`);
        }
        next = existing ? next.map((x) => (x === existing ? r.row : x)) : [...next, r.row];
        done.push(r.row);
      }
    } else if (method === 'PATCH' || method === 'DELETE') {
      // 거르기에 맞는 줄 중 RLS(using)로 보이는 줄만. 거르기 칸은 읽기 권한 필요(위).
      const targets = list.filter(test);
      for (const old of targets) {
        const r = write({ op: method === 'PATCH' ? 'UPDATE' : 'DELETE', admin, old, values: method === 'PATCH' ? body ?? {} : null, now });
        if (r.skip) continue;
        if (r.error) throw new FakeDbError(r.error.code, r.error.message);
        if (method === 'PATCH') {
          next = next.map((x) => (x === old ? r.row : x));
          done.push(r.row);
        } else {
          next = next.filter((x) => x !== old);
          done.push(old);
        }
      }
    } else {
      return reply(405, { code: 'PGRST117', message: `Unsupported HTTP method: ${method}`, details: null, hint: null });
    }
    // 한 문장이 모두 통과했을 때만 표에 반영
    list.splice(0, list.length, ...next);
    const status = method === 'POST' ? 201 : returning ? 200 : 204;
    if (!returning) return reply(status, undefined);
    const rows = project(done, retCols, table);
    if (object) {
      if (rows.length !== 1) return reply(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${rows.length} rows`, hint: null });
      return reply(status, rows[0]);
    }
    return reply(status, rows);
  } catch (e) {
    if (e instanceof FakeDbError) return fault(e, admin);
    throw e;
  }
}

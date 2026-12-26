/**
 * 합격 실적 학생별 줄 — 관리자 전용 읽기 · 쓰기(글 자동화 9단계 ⓪, supabase/result-entries.sql, 원장님 결정 2026-12-08).
 * 방문자 번들에 들어가지 않도록 관리자 폴더에 둔다(방문자 코드 · 빌드 결과에 실명 칸 이름 · 실명 함수 이름이 나오면 npm run check 실패).
 * 구분 이름 · 학년도 글자 · 묶기 · 세기는 방문자와 같은 src/lib/results.ts 를 쓴다(두 곳에 두지 않는다).
 *
 * DB 가 정하는 것(화면은 미리 알려 줄 뿐, 최종 판정은 DB):
 *   - 실명 student_name 은 표에서 누구도 읽지 못한다. 읽기는 rpc result_entries_private(p_ids) — 줄의 center_id 를 관리하는 사람
 *     (원장님 · 그 센터 운영실)에게만 그 줄을 준다. center_ids 에만 든 다른 센터 줄은 빠진다(오류 아님).
 *   - 가린 이름 masked_name 은 DB 가 실명에서 만든다(직접 쓰면 428C9). maskName 은 저장 전 미리보기용으로 같은 규칙을 흉내 낸다.
 *   - 운영실: 숨긴 줄만 넣고 고친다(center_ids = [자기 센터]). 공개 줄은 숨기기만. 보일 센터 바꾸기 · 공개 · 지우기는 원장님만(42501).
 *   - 고치기는 읽은 updated_at 을 조건으로 건다(다른 곳에서 먼저 바뀌었으면 0줄 → 'conflict').
 *   - 설정(result_settings) 쓰기는 원장님만.
 *
 * 조회 함수는 Supabase 클라이언트를 인자로 받고, 실패를 ResultsLoad(src/lib/results.ts)로 돌려준다(표 없음 = 'missing').
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ENTRY_PUBLIC_COLUMNS,
  isMissingRelation,
  isResultCategory,
  PERIOD_KEYS,
  toResultEntry,
  type PeriodKey,
  type ResultCategory,
  type ResultEntry,
  type ResultSettings,
  type ResultsLoad,
} from '../results.ts';
import { plainServerText } from './dom.ts';
import { NETWORK_LOST, cell, hashOf, isLostReply } from './landed.ts';
import { newUuid } from './uuid.ts';

/** 관리자 칸(9B authenticated 16칸 = 방문자 14칸 + 넣은 센터 · 고친 시각) */
export const ENTRY_ADMIN_COLUMNS = `${ENTRY_PUBLIC_COLUMNS}, center_id, updated_at`;
/** 실명 읽기 함수 */
export const PRIVATE_RPC = 'result_entries_private';

/** 관리자 목록 한 줄 */
export interface AdminEntry extends ResultEntry {
  /** 넣은 센터(권한 기준) */
  center_id: string;
  /** 고친 시각(고치기 조건) */
  updated_at: string;
}

/** 실명 함수가 돌려주는 한 줄 */
export interface EntryPrivate {
  id: string;
  student_name: string;
  memo: string | null;
  import_batch: string | null;
  created_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
}

/** 넣기 · 고치기 값(쓰기 권한 칸만. masked_name · 기록 칸은 DB 가 적는다) */
export interface EntryInput {
  center_id: string;
  center_ids: string[];
  category: ResultCategory;
  institution: string;
  detail?: string | null;
  school_year?: number | null;
  year_before?: boolean;
  student_name: string;
  origin_school?: string | null;
  origin_grade?: number | null;
  is_priority?: boolean;
  is_early?: boolean;
  memo?: string | null;
  sort_key?: number | null;
  import_batch?: string | null;
  is_visible?: boolean;
}

/** 고칠 수 있는 칸(9B grant update) */
export const ENTRY_UPDATE_COLUMNS = [
  'center_id', 'center_ids', 'category', 'institution', 'detail', 'school_year', 'year_before', 'student_name',
  'origin_school', 'origin_grade', 'is_priority', 'is_early', 'memo', 'sort_key', 'import_batch', 'is_visible',
] as const;
export type EntryPatch = Partial<Pick<EntryInput, (typeof ENTRY_UPDATE_COLUMNS)[number]>>;

// ── 이름 가림 · 값 검사(DB 와 같은 규칙) ──────────────────

/** Postgres btrim(x): 앞뒤 빈칸(' ')만 지운다(탭 · 줄바꿈은 남는다) */
export const btrim = (s: string): string => s.replace(/^ +| +$/g, '');
const len = (s: string): number => [...s].length;

/**
 * DB result_mask_name 과 같은 가림: 앞뒤 빈칸 제거 뒤 3글자 이상 = 첫 글자 + 가운데 모두 'O' + 끝 글자, 2글자 = 첫 글자 + 'O', 1글자 = 'O'.
 * 한글이 아닌 이름도 같다(가운데 빈칸도 'O'). 저장 전 미리보기용 — 저장되는 값은 DB 가 만든다.
 */
export function maskName(name: string): string {
  const chars = [...btrim(name)];
  if (chars.length === 0) return '';
  if (chars.length === 1) return 'O';
  if (chars.length === 2) return `${chars[0]}O`;
  return `${chars[0]}${'O'.repeat(chars.length - 2)}${chars[chars.length - 1]}`;
}

const CNTRL = /[\u0000-\u001f\u007f-\u009f]/;

/**
 * 저장 전 값 검사(DB 제약 9A 와 같은 범위). 문제 목록(빈 배열 = 통과). 실명 값은 문구에 넣지 않는다.
 * 보일 센터가 실제 센터인지는 centerIds(있을 때)로 본다.
 */
/** 이름 칸이 비었을 때(D-6) */
export const NAME_EMPTY_TEXT = '이름이 비었습니다.';

export function checkEntryInput(v: EntryInput, centerIds?: readonly string[]): string[] {
  const out: string[] = [];
  if (!isResultCategory(v.category)) out.push('구분을 고르세요.');
  const inst = typeof v.institution === 'string' ? v.institution : '';
  if (btrim(inst) === '' || len(inst) > 60) out.push('합격 학교 · 기관 · 대회 이름은 1~60자입니다.');
  if (v.detail != null && (btrim(v.detail) === '' || len(v.detail) > 40)) out.push('세부는 40자까지입니다.');
  const y = v.school_year ?? null;
  if (y !== null && !(Number.isInteger(y) && y >= 2000 && y <= 2100)) out.push('학년도는 2000~2100 사이 숫자입니다.');
  if (v.year_before && y === null) out.push('"이전" 묶음은 학년도가 있어야 합니다.');
  const name = typeof v.student_name === 'string' ? btrim(v.student_name) : '';
  // 빈 이름은 쉬운 말로(관리자 점검 1219 D-6 — 붙여넣기에서 이름 칸이 빈 줄)
  if (name === '') out.push(NAME_EMPTY_TEXT);
  else if (len(name) > 20 || CNTRL.test(name)) out.push('이름은 1~20자이고 줄바꿈 · 탭을 넣을 수 없습니다.');
  if (v.origin_school != null && (btrim(v.origin_school) === '' || len(v.origin_school) > 20)) out.push('출신 학교는 20자까지입니다.');
  const g = v.origin_grade ?? null;
  if (g !== null && !(Number.isInteger(g) && g >= 1 && g <= 6)) out.push('학년은 1~6 입니다.');
  if (v.memo != null && len(v.memo) > 300) out.push('비고는 300자까지입니다.');
  if (v.import_batch != null && (len(v.import_batch) < 1 || len(v.import_batch) > 40)) out.push('가져온 묶음 표시는 1~40자입니다.');
  const ids = Array.isArray(v.center_ids) ? v.center_ids : [];
  if (ids.length < 1 || ids.length > 5 || !ids.includes(v.center_id) || ids.some((c) => !c)) out.push('보일 센터는 넣은 센터를 포함해 1~5곳입니다.');
  else if (new Set(ids).size !== ids.length) out.push('보일 센터에 같은 센터가 두 번 있습니다.');
  else if (centerIds && ids.some((c) => !centerIds.includes(c))) out.push('보일 센터에 없는 센터가 있습니다.');
  return out;
}

/** 넣을 값(빈 글자 → null, 실명 앞뒤 빈칸 제거). 쓰기 권한 칸만 보낸다 */
export function toInsertRow(v: EntryInput): Record<string, unknown> {
  const t = (s: string | null | undefined) => (s == null || btrim(s) === '' ? null : btrim(s));
  return {
    center_id: v.center_id,
    center_ids: [...v.center_ids],
    category: v.category,
    institution: btrim(v.institution),
    detail: t(v.detail),
    school_year: v.school_year ?? null,
    year_before: v.year_before === true,
    student_name: btrim(v.student_name),
    origin_school: t(v.origin_school),
    origin_grade: v.origin_grade ?? null,
    is_priority: v.is_priority === true,
    is_early: v.is_early === true,
    memo: t(v.memo),
    sort_key: v.sort_key ?? null,
    import_batch: t(v.import_batch),
    is_visible: v.is_visible === true,
  };
}

// ── 오류 문구 ───────────────────────────────────────────

type DbError = { code?: string; message?: string } | null | undefined;

const CONSTRAINT_TEXT: Record<string, string> = {
  result_entries_category_chk: '구분 값이 틀렸습니다.',
  result_entries_center_ids_chk: '보일 센터는 넣은 센터를 포함해 1~5곳입니다.',
  result_entries_institution_len: '합격 학교 · 기관 · 대회 이름은 1~60자입니다.',
  result_entries_detail_len: '세부는 40자까지입니다.',
  result_entries_year_chk: '학년도는 2000~2100 사이 숫자입니다.',
  result_entries_year_before_chk: '"이전" 묶음은 학년도가 있어야 합니다.',
  result_entries_name_chk: '이름은 1~20자이고 줄바꿈 · 탭을 넣을 수 없습니다.',
  result_entries_origin_len: '출신 학교는 20자까지입니다.',
  result_entries_grade_chk: '학년은 1~6 입니다.',
  result_entries_memo_len: '비고는 300자까지입니다.',
  result_entries_batch_len: '가져온 묶음 표시는 1~40자입니다.',
  result_settings_periods_chk: '기간 버튼 값이 틀렸습니다.',
  result_settings_year_chk: '올해 학년도는 2000~2100 사이 숫자입니다.',
  result_settings_range_chk: '기간 묶음 시작은 올해 학년도보다 뒤일 수 없습니다.',
  result_settings_range_need: '기간 묶음을 켜면 시작 학년도가 필요합니다.',
  result_settings_year_need: '학년도 보기를 켜면 올해 학년도가 필요합니다.',
};

export const RESULT_TEXT = {
  missing: '합격 실적을 저장하는 자리가 서버에 아직 없습니다(준비 중). 저장하지 않았습니다.',
  conflict: '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.',
  denied: '권한이 없습니다. 센터 관리자는 자기 센터의 숨긴 실적만 넣고 고칠 수 있습니다.',
  network: '서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.',
} as const;

/** DB 거절을 화면 문구로. 트리거의 한국어 문구는 그대로, 제약은 칸 설명으로. 값(실명 등)은 넣지 않는다 */
export function entryErrorText(error: DbError): string {
  if (!error) return '알 수 없는 오류가 났습니다.';
  const msg = error.message ?? '';
  if (isMissingRelation(error) || error.code === 'PGRST202') return RESULT_TEXT.missing;
  if (/[가-힣]/.test(msg)) return plainServerText(msg);
  const name = /constraint "([\w]+)"/.exec(msg)?.[1];
  if (name && CONSTRAINT_TEXT[name]) return CONSTRAINT_TEXT[name];
  if (error.code === '23502') return '빠진 필수 칸이 있습니다(구분 · 합격 학교 · 이름 · 보일 센터).';
  if (error.code === '23503') return '없는 센터입니다.';
  if (error.code === '428C9') return '가린 이름은 저장할 때 자동으로 만듭니다. 이름 칸만 고치세요.';
  if (error.code === '42501' || /row-level security|permission denied/i.test(msg)) return RESULT_TEXT.denied;
  if (NETWORK_LOST.test(msg)) return RESULT_TEXT.network;
  // 그 밖의 영어 원문은 보이지 않는다(콘솔에만 — PR #149 후속)
  return plainServerText(msg);
}

// ── 읽기 ────────────────────────────────────────────────

type Pending = PromiseLike<{ data: unknown; error: unknown }>;
type Fail = { ok: false; reason: 'unconfigured' | 'missing' | 'error'; error?: DbError };

async function call<T>(sb: SupabaseClient | null, build: (sb: SupabaseClient) => Pending, map: (d: unknown) => T): Promise<{ ok: true; data: T } | Fail> {
  if (!sb) return { ok: false, reason: 'unconfigured' };
  try {
    const { data, error } = await build(sb);
    if (error) return { ok: false, reason: isMissingRelation(error) || (error as DbError)?.code === 'PGRST202' ? 'missing' : 'error', error: error as DbError };
    return { ok: true, data: map(data) };
  } catch (e) {
    return { ok: false, reason: 'error', error: { message: e instanceof Error ? e.message : String(e) } };
  }
}

export function toAdminEntry(raw: unknown): AdminEntry | null {
  const e = toResultEntry(raw);
  const r = raw as Record<string, unknown> | null;
  if (!e || typeof r?.center_id !== 'string' || typeof r?.updated_at !== 'string') return null;
  return { ...e, center_id: r.center_id, updated_at: r.updated_at };
}

const PAGE = 1000;

/**
 * 관리자 목록(16칸). RLS 가 공개 줄 + 자기가 관리하는 센터 줄을 준다. 거르기: 넣은 센터 · 공개 여부 · 구분.
 * 1000줄씩 끝까지 받는다. 실명은 readEntryPrivate 로 따로.
 */
export async function readAdminEntries(
  sb: SupabaseClient | null,
  { centerId = null, visible = null, category = null }: { centerId?: string | null; visible?: boolean | null; category?: ResultCategory | null } = {},
): Promise<ResultsLoad<AdminEntry[]>> {
  const all: AdminEntry[] = [];
  for (let from = 0; ; from += PAGE) {
    const r = await call(
      sb,
      (c) => {
        let q = c.from('result_entries').select(ENTRY_ADMIN_COLUMNS);
        if (centerId) q = q.eq('center_id', centerId);
        if (visible !== null) q = q.eq('is_visible', visible);
        if (category) q = q.eq('category', category);
        return q.order('id').range(from, from + PAGE - 1);
      },
      (d) => (Array.isArray(d) ? d : []),
    );
    if (!r.ok) return { ok: false, reason: r.reason };
    all.push(...r.data.map(toAdminEntry).filter((x): x is AdminEntry => x !== null));
    if (r.data.length < PAGE) return { ok: true, data: all };
  }
}

/** 실명 · 비고 · 기록 읽기(rpc). ids 가 null 이면 볼 수 있는 줄 전부. 돌려줌: id → 줄 */
export async function readEntryPrivate(sb: SupabaseClient | null, ids: readonly string[] | null): Promise<ResultsLoad<Map<string, EntryPrivate>>> {
  if (ids && ids.length === 0) return { ok: true, data: new Map() };
  const r = await call(
    sb,
    (c) => c.rpc(PRIVATE_RPC, { p_ids: ids ? [...ids] : null }),
    (d) => {
      const out = new Map<string, EntryPrivate>();
      for (const raw of Array.isArray(d) ? d : []) {
        const x = raw as Record<string, unknown>;
        if (typeof x?.id !== 'string' || typeof x.student_name !== 'string') continue;
        const s = (v: unknown) => (typeof v === 'string' ? v : null);
        out.set(x.id, { id: x.id, student_name: x.student_name, memo: s(x.memo), import_batch: s(x.import_batch), created_at: s(x.created_at), reviewed_at: s(x.reviewed_at), reviewed_by: s(x.reviewed_by) });
      }
      return out;
    },
  );
  return r.ok ? r : { ok: false, reason: r.reason };
}

// ── 쓰기 ────────────────────────────────────────────────

export type WriteResult<T> = { ok: true; data: T } | { ok: false; reason: 'unconfigured' | 'missing' | 'error' | 'conflict'; message: string };

const fail = (r: Fail): WriteResult<never> => ({
  ok: false,
  reason: r.reason,
  message: r.reason === 'unconfigured' ? '서버에 연결하는 설정이 빠져 있습니다.' : entryErrorText(r.error),
});

/** 돌려받는 칸(쓰기 뒤 목록 갱신용, 16칸 안) */
const RETURNING = 'id, updated_at, masked_name, is_visible';
type Saved = { id: string; updated_at: string; masked_name: string; is_visible: boolean };
const savedRows = (d: unknown): Saved[] => (Array.isArray(d) ? (d as Saved[]) : []);

/** 답을 잃은 넣기: 보낸 줄 번호와 내용 지문(이 화면이 열려 있는 동안만) */
let lostInsert: { print: string; ids: string[] } | null = null;
/** 답을 잃은 넣기의 안내. 저장됐는지 모르는데 "저장되지 않았다"고 하지 않는다 */
export const INSERT_LOST_TEXT = {
  unsure: '서버의 답을 받지 못해 저장됐는지 확인하지 못했습니다. 인터넷 연결을 확인하고 다시 누르세요. 이미 저장됐으면 두 번 넣지 않습니다.',
  already: '앞서 누른 저장이 이미 들어가 있습니다. 창을 닫고 목록에서 그 줄을 고치세요.',
} as const;

/**
 * 여러 줄 넣기(한 요청 = 한 거래: 하나라도 거절되면 아무것도 저장되지 않는다).
 * 줄 번호를 화면이 정해 보낸다 — 답을 잃으면 그 번호로 찾아 이미 들어갔으면 저장된 것으로 보고, 다시 눌러도 같은 줄이 두 번 생기지 않는다.
 */
export async function insertEntries(sb: SupabaseClient | null, inputs: readonly EntryInput[]): Promise<WriteResult<Saved[]>> {
  if (!inputs.length) return { ok: true, data: [] };
  const rows = inputs.map(toInsertRow);
  const print = hashOf(cell(rows));
  // 한 거래라 모두 있거나 하나도 없다. 번호를 100개씩 나눠 찾는다(주소 길이)
  const find = async (ids: string[]): Promise<Awaited<ReturnType<typeof call<Saved[]>>>> => {
    const data: Saved[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const got = await call(sb, (c) => c.from('result_entries').select(RETURNING).in('id', ids.slice(i, i + 100)), savedRows);
      if (!got.ok) return got;
      data.push(...got.data);
    }
    return { ok: true, data };
  };
  const before = lostInsert;
  if (before) {
    const got = await find(before.ids);
    if (!got.ok) return { ok: false, reason: 'error', message: INSERT_LOST_TEXT.unsure };
    lostInsert = null;
    if (got.data.length) return before.print === print ? got : { ok: false, reason: 'error', message: INSERT_LOST_TEXT.already };
  }
  const ids = before?.print === print ? before.ids : rows.map(newUuid);
  const r = await call(sb, (c) => c.from('result_entries').insert(rows.map((x, i) => ({ id: ids[i], ...x }))).select(RETURNING), savedRows);
  if (r.ok) return r;
  if (!isLostReply(r.error)) return fail(r);
  const got = await find(ids);
  if (got.ok && got.data.length) return got;
  lostInsert = { print, ids };
  return got.ok ? fail(r) : { ok: false, reason: 'error', message: INSERT_LOST_TEXT.unsure };
}

/** 답을 잃은 고치기가 들어갔는지 견주지 못했을 때 */
export const UPDATE_UNSURE_TEXT = '서버의 답을 받지 못해 저장됐는지 확인하지 못했습니다. 인터넷 연결을 확인하고 다시 누르세요.';
/** 답을 잃은 고치기(줄 · 읽은 시각 · 보낸 값의 지문) */
let lostUpdate = '';

/** 한 줄 고치기. updatedAt(읽은 값)이 다르면 'conflict'(0줄) */
export async function updateEntry(sb: SupabaseClient | null, id: string, patch: EntryPatch, updatedAt: string): Promise<WriteResult<Saved>> {
  const values: Record<string, unknown> = {};
  for (const k of ENTRY_UPDATE_COLUMNS) if (Object.hasOwn(patch, k)) values[k] = patch[k];
  if (typeof values.student_name === 'string') values.student_name = btrim(values.student_name);
  const r = await call(sb, (c) => c.from('result_entries').update(values).eq('id', id).eq('updated_at', updatedAt).select(RETURNING), savedRows);
  // 답을 잃었거나, 앞서 답을 잃고 다시 눌러 0줄이면: 다시 읽어 보낸 값이 들어 있으면 저장된 것으로 본다. 실명 · 비고는 관리자용 읽기 함수로 견준다 —
  // 견주지 않으면 닿지 않은 비고를 다른 사람이 고친 것만 보고 "저장했습니다"라고 한다(PR 410 채점 2)
  const lost = !r.ok && isLostReply(r.error);
  const mark = `${id} ${updatedAt} ${hashOf(cell(values))}`;
  if (lost || (r.ok && !r.data[0] && lostUpdate === mark)) {
    lostUpdate = mark;
    const open = Object.keys(values).filter((k) => k !== 'student_name' && k !== 'memo');
    const got = await call(sb, (c) => c.from('result_entries').select([RETURNING, ...open.filter((k) => k !== 'is_visible')].join(', ')).eq('id', id), (d) => (Array.isArray(d) ? (d[0] as (Saved & Record<string, unknown>) | undefined) : undefined));
    const now = got.ok ? got.data : undefined;
    if (now && now.updated_at !== updatedAt && open.every((k) => cell(now[k]) === cell(values[k]))) {
      const hidden = (['student_name', 'memo'] as const).filter((k) => Object.hasOwn(values, k));
      const own = hidden.length ? await readEntryPrivate(sb, [id]) : null;
      const row = own?.ok ? own.data.get(id) : undefined;
      if (own && !row) return { ok: false, reason: 'error', message: UPDATE_UNSURE_TEXT };
      if (hidden.every((k) => cell(row?.[k]) === cell(values[k]))) return { ok: true, data: now };
    }
    if (lost && !got.ok) return { ok: false, reason: 'error', message: UPDATE_UNSURE_TEXT };
  }
  if (!r.ok) return fail(r);
  return r.data[0] ? { ok: true, data: r.data[0] } : { ok: false, reason: 'conflict', message: RESULT_TEXT.conflict };
}

/** 여러 줄 공개 · 숨기기(한 요청). 돌려줌: 바뀐 줄(권한 밖 줄은 빠진다 — 수가 적으면 화면이 알린다) */
export async function setEntriesVisible(sb: SupabaseClient | null, ids: readonly string[], visible: boolean): Promise<WriteResult<Saved[]>> {
  if (!ids.length) return { ok: true, data: [] };
  const r = await call(sb, (c) => c.from('result_entries').update({ is_visible: visible }).in('id', [...ids]).select(RETURNING), savedRows);
  return r.ok ? r : fail(r);
}

/** 한 줄 지우기(원장님만). 돌려줌: 지운 줄 수(0 = 이미 없거나 권한 밖) */
export async function deleteEntry(sb: SupabaseClient | null, id: string): Promise<WriteResult<number>> {
  const r = await call(sb, (c) => c.from('result_entries').delete().eq('id', id).select('id'), (d) => (Array.isArray(d) ? d.length : 0));
  return r.ok ? r : fail(r);
}

/** 학년도 보기 설정 저장(원장님만, 범위마다 한 줄 — 있으면 고침) */
export async function saveResultSettings(sb: SupabaseClient | null, s: ResultSettings): Promise<WriteResult<null>> {
  const periods = PERIOD_KEYS.filter((k: PeriodKey) => s.periods.includes(k));
  const row = { scope: s.scope, year_view: s.year_view, periods, current_year: s.current_year, range_from: s.range_from };
  const r = await call(sb, (c) => c.from('result_settings').upsert(row, { onConflict: 'scope' }), () => null);
  return r.ok ? { ok: true, data: null } : fail(r);
}

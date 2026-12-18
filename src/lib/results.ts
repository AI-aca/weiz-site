/**
 * 합격 실적(학생별 줄) 방문자 공용 코드 — 글 자동화 9단계 ⓪(계획서 Rs9Kd4Wm7Qx2Lp6 1-H, 원장님 결정 2026-12-08).
 * DB: supabase/result-entries.sql(표 result_entries · 보기 result_entry_totals · 표 result_settings). docs/07 "합격 실적 학생별 줄".
 *
 * 쓰는 곳: 통합 메인 숫자판 · /results/(hub), 센터 페이지 숫자판(center), 관리자 화면(admin, 이 파일의 이름 · 묶기를 가져다 씀).
 * 영역끼리 import 하지 않으므로(AGENTS.md 3절) 구분 이름 · 단위 · 학년도 글자 · 묶기 · 세기는 모두 이 파일 한 곳에 둔다.
 *
 * - 방문자는 표를 칸 단위로만 읽는다(anon 14칸). 칸 목록(ENTRY_PUBLIC_COLUMNS)을 적어 읽고 select('*') 는 쓰지 않는다
 *   (권한 오류 42501 로 아무것도 안 보인다). 실명 · 비고 · 가져온 묶음 칸은 방문자 칸에 없고, 이 파일과 방문자 빌드 결과에
 *   그 칸 이름 · 실명 읽기 함수 이름이 나오면 npm run check 가 실패한다(scripts/check/rules.mjs result-private-visitor,
 *   scripts/check/private-names.mjs). 관리자 읽기 · 쓰기는 src/lib/admin/result-entries.ts.
 * - 조회 함수는 Supabase 클라이언트를 인자로 받는다: 빌드는 getSupabase(), 브라우저는 lazySupabase()(첫 화면 JS 를 키우지 않음).
 *   null(설정 없음) · 표 없음(운영 DB 적용 전) · 그 밖의 실패를 구분해 돌려준다. 화면은 셋 다 "준비 중입니다"(RESULTS_PREPARING)로 그린다.
 * - 같은 브라우저에 관리자가 로그인해 있어도 숨긴 줄이 공개 화면에 나오지 않도록 is_visible 조건을 함께 건다.
 * - 숫자 = 공개 줄 수(합격 한 건 = 한 줄). 통합(scope 'all')은 줄을 한 번만 세고, 센터 숫자는 그 센터가 center_ids 에 든 줄이다.
 *
 * 이 파일은 다른 모듈을 값으로 import 하지 않는다(타입만). node --test 로 바로 시험한다(src/lib/__tests__/results.test.ts).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

// ── 구분 ────────────────────────────────────────────────

/** 구분 코드(DB result_entries_category_chk 와 같은 값) · 화면 순서 */
export const RESULT_CATEGORIES = ['gifted_school', 'science_hs', 'elite_hs', 'gifted_center', 'contest'] as const;
export type ResultCategory = (typeof RESULT_CATEGORIES)[number];

export interface CategoryInfo {
  code: ResultCategory;
  /** 구분 띠 · 표 머리 이름 */
  label: string;
  /** 좁은 칸(휴대폰 숫자판 등) 이름 */
  short: string;
  /** 숫자 단위: 합격은 '명', 경시대회 수상은 '건' */
  unit: '명' | '건';
}

/** 화면에 보이는 구분 이름은 여기 한 곳(원장님 결정 2026-12-08: 자사고 = 자사 · 외고 · 국제고 묶음) */
export const CATEGORY_INFO: Readonly<Record<ResultCategory, CategoryInfo>> = {
  gifted_school: { code: 'gifted_school', label: '영재학교', short: '영재학교', unit: '명' },
  science_hs: { code: 'science_hs', label: '과학고', short: '과학고', unit: '명' },
  elite_hs: { code: 'elite_hs', label: '자사고·외고·국제고', short: '자사·외·국제고', unit: '명' },
  gifted_center: { code: 'gifted_center', label: '영재교육원', short: '영재교육원', unit: '명' },
  contest: { code: 'contest', label: '경시대회', short: '경시대회', unit: '건' },
};

/**
 * 통합 메인 숫자판에 보이는 구분: /results/ 맨 위와 같은 다섯 구분(수가 0 인 구분은 화면이 칸을 그리지 않는다).
 * 소유자 요청 2026-12-11("메인 실적에는 영재교육원 등이 왜 없나요"). 그 전 2026-12-08 결정은 영재학교 · 과학고 두 칸이었다.
 */
export const HUB_BOARD_CATEGORIES: readonly ResultCategory[] = RESULT_CATEGORIES;

export function isResultCategory(v: unknown): v is ResultCategory {
  return typeof v === 'string' && (RESULT_CATEGORIES as readonly string[]).includes(v);
}

export function categoryLabel(code: ResultCategory): string {
  return CATEGORY_INFO[code].label;
}

export function categoryUnit(code: ResultCategory): '명' | '건' {
  return CATEGORY_INFO[code].unit;
}

// ── 자료 모양 ───────────────────────────────────────────

/** 합계 보기 · 설정의 통합 범위 */
export const SCOPE_ALL = 'all';

/** 방문자 칸(supabase/result-entries.sql 9B anon 14칸과 정확히 같음). 칸을 더하면 DB 권한이 거절한다. */
export const ENTRY_PUBLIC_COLUMNS =
  'id, center_ids, category, institution, detail, school_year, year_before, masked_name, origin_school, origin_grade, is_priority, is_early, sort_key, is_visible';
/** 합계 보기 칸(9C) */
export const TOTAL_COLUMNS = 'scope, category, school_year, year_before, n';
/** 설정 방문자 칸(9C anon — 쓴 사람 칸 없음) */
export const SETTINGS_PUBLIC_COLUMNS = 'scope, year_view, periods, current_year, range_from, updated_at';

/** 공개 줄 한 건(방문자 칸) */
export interface ResultEntry {
  id: string;
  /** 함께 보일 센터 */
  center_ids: string[];
  category: ResultCategory;
  /** 합격 학교 · 기관 · 대회 */
  institution: string;
  /** 영재교육원 과정 · 대회 이름 등 */
  detail: string | null;
  /** 합격 학년도(null = 연도 없음) */
  school_year: number | null;
  /** true = "school_year 이전" 묶음 */
  year_before: boolean;
  /** 가린 이름(DB 가 만든 값) */
  masked_name: string;
  origin_school: string | null;
  origin_grade: number | null;
  /** 우선선발 */
  is_priority: boolean;
  /** 조기합격 */
  is_early: boolean;
  sort_key: number | null;
  is_visible: boolean;
}

/** 합계 보기 한 줄: scope('all' 또는 센터 id) · 구분 · 학년도 묶음별 공개 줄 수 */
export interface ResultTotal {
  scope: string;
  category: ResultCategory;
  school_year: number | null;
  year_before: boolean;
  n: number;
}

/** 학년도 보기 설정 버튼(역대 누적은 늘 첫 버튼이라 목록에 없다) */
export const PERIOD_KEYS = ['this_year', 'last_year', 'range'] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];
/** 기간: 'all' = 역대 누적(연도 없음 · "이전" 줄까지 모두) */
export type ResultPeriod = 'all' | PeriodKey;

export interface ResultSettings {
  scope: string;
  /** 끔(기본) = 역대 누적만, 기간 버튼 없음 */
  year_view: boolean;
  periods: PeriodKey[];
  /** "올해로 볼 학년도" */
  current_year: number | null;
  /** 기간 묶음 시작(끝 = current_year) */
  range_from: number | null;
}

/** 설정 줄이 없을 때의 값(끔 = 역대 누적만) */
export function defaultSettings(scope: string): ResultSettings {
  return { scope, year_view: false, periods: [], current_year: null, range_from: null };
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : null);

/** DB 줄 → 공개 줄. 필수 칸이 틀리면 null(목록에서 뺀다) */
export function toResultEntry(raw: unknown): ResultEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = r.id === null || r.id === undefined ? null : String(r.id);
  const institution = str(r.institution);
  const masked = str(r.masked_name);
  if (!id || !isResultCategory(r.category) || !institution || !masked) return null;
  const centers = Array.isArray(r.center_ids) ? r.center_ids.filter((c): c is string => typeof c === 'string' && c !== '') : [];
  return {
    id,
    center_ids: centers,
    category: r.category,
    institution: institution.trim(),
    detail: str(r.detail)?.trim() ?? null,
    school_year: int(r.school_year),
    year_before: r.year_before === true && int(r.school_year) !== null,
    masked_name: masked.trim(),
    origin_school: str(r.origin_school)?.trim() ?? null,
    origin_grade: int(r.origin_grade),
    is_priority: r.is_priority === true,
    is_early: r.is_early === true,
    sort_key: int(r.sort_key),
    is_visible: r.is_visible === true,
  };
}

/** DB 줄 → 합계 한 줄. 틀리면 null */
export function toResultTotal(raw: unknown): ResultTotal | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const n = int(r.n);
  const scope = str(r.scope);
  if (!scope || !isResultCategory(r.category) || n === null || n < 0) return null;
  const year = int(r.school_year);
  return { scope, category: r.category, school_year: year, year_before: r.year_before === true && year !== null, n };
}

/** DB 줄 → 설정. 틀린 칸은 기본값(끔)으로 */
export function toResultSettings(raw: unknown, scope: string): ResultSettings {
  const base = defaultSettings(scope);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const periods = Array.isArray(r.periods) ? PERIOD_KEYS.filter((k) => (r.periods as unknown[]).includes(k)) : [];
  const current = int(r.current_year);
  const from = int(r.range_from);
  return {
    scope,
    year_view: r.year_view === true && current !== null,
    periods,
    current_year: current,
    range_from: from !== null && current !== null && from <= current ? from : null,
  };
}

// ── 학년도 · 출신 · 표시 글자 ───────────────────────────

/** 학년도 묶음 열쇠: '2027' · '2019-'("2019 이전") · ''(연도 없음) */
export function yearKey(e: Pick<ResultEntry, 'school_year' | 'year_before'>): string {
  if (e.school_year === null) return '';
  return e.year_before ? `${e.school_year}-` : String(e.school_year);
}

/** 학년도 칸 글자(긴 꼴): '2027학년도' · '2019 이전' · '학년도 미기재' */
export function yearLabel(e: Pick<ResultEntry, 'school_year' | 'year_before'>): string {
  if (e.school_year === null) return '학년도 미기재';
  return e.year_before ? `${e.school_year} 이전` : `${e.school_year}학년도`;
}

/** 학년도 칸 글자(짧은 꼴): '2027' · '2019 이전' · '미기재' */
export function yearShort(e: Pick<ResultEntry, 'school_year' | 'year_before'>): string {
  if (e.school_year === null) return '미기재';
  return e.year_before ? `${e.school_year} 이전` : String(e.school_year);
}

/** 학년도 순서 값(클수록 앞): 숫자 학년도 내림차순 → "이전" 묶음 → 연도 없음 */
function yearRank(e: Pick<ResultEntry, 'school_year' | 'year_before'>): number {
  if (e.school_year === null) return -1e9;
  return e.year_before ? e.school_year - 1e6 : e.school_year;
}

/** 학년도 묶음 비교(앞에 올 것이 음수) */
export function compareYear(a: Pick<ResultEntry, 'school_year' | 'year_before'>, b: Pick<ResultEntry, 'school_year' | 'year_before'>): number {
  return yearRank(b) - yearRank(a);
}

/** 이름 옆 작은 출신 글자: '[학교]3' 꼴(학교 줄임 이름 + 학년 숫자). 학교가 없으면 null */
export function originLabel(e: Pick<ResultEntry, 'origin_school' | 'origin_grade'>): string | null {
  if (!e.origin_school) return null;
  return `${e.origin_school}${e.origin_grade ?? ''}`;
}

export interface EntryMark {
  key: 'priority' | 'early';
  /** 네모 안 글자 */
  short: '우' | '조';
  /** 화면 읽기용 글자 */
  long: string;
}

/** 이름 옆 표시(우선선발 · 조기합격), 순서 고정 */
export function entryMarks(e: Pick<ResultEntry, 'is_priority' | 'is_early'>): EntryMark[] {
  const out: EntryMark[] = [];
  if (e.is_priority) out.push({ key: 'priority', short: '우', long: '우선선발' });
  if (e.is_early) out.push({ key: 'early', short: '조', long: '조기합격' });
  return out;
}

// ── 센터 거르기 · 기간 ──────────────────────────────────

/** 이 줄이 그 범위에 보이는지: 'all'(또는 null) = 모든 공개 줄, 센터 id = center_ids 에 그 센터가 든 줄 */
export function entryInScope(e: Pick<ResultEntry, 'center_ids'>, scope: string | null): boolean {
  return scope === null || scope === SCOPE_ALL || e.center_ids.includes(scope);
}

/**
 * 감춘 센터 id 빼기(빌드 때 페이지 자료에 넣기 전): center_ids 에 보이는 센터 id 만 남긴다. 줄은 빼지 않는다 — 통합 숫자(scope 'all')는 그대로,
 * 감춘 센터 이름 · id 만 방문자 빌드에 들어가지 않게(총괄 결정 2026-12-18 다듬기 7차 3-6, scripts/check/hidden-centers.mjs). 다시 켜면 그 id 도 그대로 남는다.
 */
export function withVisibleCenters<T extends Pick<ResultEntry, 'center_ids'>>(entries: readonly T[], visibleIds: Iterable<string>): T[] {
  const keep = new Set(visibleIds);
  return entries.map((e) => (e.center_ids.every((id) => keep.has(id)) ? e : { ...e, center_ids: e.center_ids.filter((id) => keep.has(id)) }));
}

/** 범위로 거르기(순서 유지) */
export function entriesForScope<T extends Pick<ResultEntry, 'center_ids'>>(entries: readonly T[], scope: string | null): T[] {
  return entries.filter((e) => entryInScope(e, scope));
}

/**
 * 그 기간에 드는지. 역대 누적은 모두. 올해 · 지난해 · 기간 묶음은 학년도가 숫자로 적힌 줄만("이전" · 연도 없음 제외).
 * 설정의 올해 학년도가 없으면 역대 누적 밖의 기간에는 아무 줄도 들지 않는다.
 */
export function inPeriod(e: Pick<ResultEntry, 'school_year' | 'year_before'>, period: ResultPeriod, settings: ResultSettings): boolean {
  if (period === 'all') return true;
  const y = e.school_year;
  const now = settings.current_year;
  if (y === null || e.year_before || now === null) return false;
  if (period === 'this_year') return y === now;
  if (period === 'last_year') return y === now - 1;
  return settings.range_from !== null && y >= settings.range_from && y <= now;
}

export interface PeriodOption {
  key: ResultPeriod;
  /** 버튼 글자: '역대 누적' · '2027학년도' · '2026학년도' · '2020~2027' */
  label: string;
  /** 긴 글자: '역대 누적' · '2027학년도' · '2026학년도' · '2020~2027학년도' */
  long: string;
}

/** 보일 기간 버튼. 설정이 꺼졌으면 역대 누적 하나(화면은 버튼을 그리지 않는다). 순서: 역대 누적 → 올해 → 지난해 → 기간 묶음 */
export function periodOptions(settings: ResultSettings): PeriodOption[] {
  const out: PeriodOption[] = [{ key: 'all', label: '역대 누적', long: '역대 누적' }];
  const now = settings.current_year;
  if (!settings.year_view || now === null) return out;
  for (const k of PERIOD_KEYS) {
    if (!settings.periods.includes(k)) continue;
    if (k === 'this_year') out.push({ key: k, label: `${now}학년도`, long: `${now}학년도` });
    else if (k === 'last_year') out.push({ key: k, label: `${now - 1}학년도`, long: `${now - 1}학년도` });
    else if (settings.range_from !== null) out.push({ key: k, label: `${settings.range_from}~${now}`, long: `${settings.range_from}~${now}학년도` });
  }
  return out;
}

// ── 세기 ────────────────────────────────────────────────

export type CategoryCounts = Record<ResultCategory, number>;

const zeroCounts = (): CategoryCounts => ({ gifted_school: 0, science_hs: 0, elite_hs: 0, gifted_center: 0, contest: 0 });

/** 합계 보기에서 한 범위 · 한 기간의 구분별 수(다섯 구분 모두, 없으면 0) */
export function countTotals(
  totals: readonly ResultTotal[],
  scope: string,
  period: ResultPeriod = 'all',
  settings: ResultSettings = defaultSettings(scope),
): CategoryCounts {
  const out = zeroCounts();
  for (const t of totals) {
    if (t.scope !== scope || !inPeriod(t, period, settings)) continue;
    out[t.category] += t.n;
  }
  return out;
}

/** 줄 목록에서 직접 센 구분별 수(합계 보기와 같은 규칙 — 시험이 두 길을 대조한다) */
export function countEntries(entries: readonly ResultEntry[], scope: string, period: ResultPeriod = 'all', settings: ResultSettings = defaultSettings(scope)): CategoryCounts {
  const out = zeroCounts();
  for (const e of entries) {
    if (e.is_visible && entryInScope(e, scope) && inPeriod(e, period, settings)) out[e.category] += 1;
  }
  return out;
}

export interface BoardCell {
  category: ResultCategory;
  label: string;
  short: string;
  unit: '명' | '건';
  n: number;
}

const cells = (counts: CategoryCounts, list: readonly ResultCategory[]): BoardCell[] =>
  list.map((c) => ({ category: c, label: CATEGORY_INFO[c].label, short: CATEGORY_INFO[c].short, unit: CATEGORY_INFO[c].unit, n: counts[c] }));

/** 통합 메인 숫자판: 다섯 구분(HUB_BOARD_CATEGORIES), 통합 역대 누적(한 줄 한 번). 0 인 칸은 화면이 뺀다(components/hub/hub-board.ts). */
export function hubBoardCells(totals: readonly ResultTotal[]): BoardCell[] {
  return cells(countTotals(totals, SCOPE_ALL), HUB_BOARD_CATEGORIES);
}

/** 센터 숫자판: 그 센터가 center_ids 에 든 공개 줄, 역대 누적, 다섯 구분 */
export function centerBoardCells(totals: readonly ResultTotal[], centerId: string): BoardCell[] {
  return cells(countTotals(totals, centerId), RESULT_CATEGORIES);
}

// ── 숫자판 숫자 글자 ─────────────────────────────────────

/** 숫자판 숫자 글자: 1,000 이상은 천 단위 쉼표('999' · '1,000' · '12,345'). 통합 메인 · /results/ · 센터 숫자판이 모두 이 함수로 그린다(소유자 결정 2026-12-11) */
export function formatCount(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 숫자 한 자 · 쉼표 한 자의 폭(글자 크기 배수). Pretendard Bold 숫자 폭 고정(tabular-nums) 실측 0.654 · 0.282 에 글자 사이 -0.02em 을 더한 값 */
export const COUNT_DIGIT_EM = 0.634;
export const COUNT_COMMA_EM = 0.262;

/**
 * 숫자 글자(formatCount 결과)의 폭을 글자 크기 배수로. 숫자판 CSS 가 --num-em 으로 받아 칸 폭에 맞춰 글자 크기를 줄이고(docs/04 2절),
 * 숫자 칸 최소 폭으로도 써서 숫자가 올라가는 동안 단위가 출렁이지 않게 한다.
 */
export function countEm(text: string): number {
  const digits = (text.match(/\d/g) ?? []).length;
  const commas = (text.match(/,/g) ?? []).length;
  return Math.round((digits * COUNT_DIGIT_EM + commas * COUNT_COMMA_EM) * 1000) / 1000;
}

/**
 * 숫자판(<dl>)에 줄 style: 칸 수(--fit-n)와 그 판에서 가장 넓은 숫자 글자 폭(--num-em-max). 숫자판 CSS 가 판 폭 ÷ 한 줄 칸 수로
 * 칸 폭을 내고 가장 넓은 숫자에 맞춰 글자 크기를 정해, 한 판의 숫자는 모두 같은 크기로 줄어든다(docs/04 2절).
 */
export function boardFitStyle(values: readonly number[]): string {
  const em = Math.max(0, ...values.map((n) => countEm(formatCount(n))));
  return `--fit-n: ${Math.max(1, values.length)}; --num-em-max: ${em}`;
}

export function sumCounts(counts: CategoryCounts): number {
  return RESULT_CATEGORIES.reduce((n, c) => n + counts[c], 0);
}

// ── 묶기(res-r1: 구분 띠 → 학교 띠 → 학년도 칸 → 이름) ──

export interface YearGroup {
  /** yearKey */
  key: string;
  label: string;
  short: string;
  entries: ResultEntry[];
}

export interface SchoolGroup {
  institution: string;
  count: number;
  years: YearGroup[];
}

export interface CategoryGroup extends CategoryInfo {
  count: number;
  schools: SchoolGroup[];
}

const ko = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 같은 학년도 칸 안 순서: sort_key(없으면 뒤) → 가린 이름 → id */
function compareInYear(a: ResultEntry, b: ResultEntry): number {
  if (a.sort_key !== b.sort_key) {
    if (a.sort_key === null) return 1;
    if (b.sort_key === null) return -1;
    return a.sort_key - b.sort_key;
  }
  return ko(a.masked_name, b.masked_name) || ko(a.id, b.id);
}

/**
 * 공개 줄을 구분 → 학교 → 학년도로 묶는다. 범위 · 기간으로 먼저 거른다. 줄이 없는 구분 · 학교 · 학년도는 빠진다.
 * 순서: 구분은 RESULT_CATEGORIES, 학교는 줄 수 내림차순 → 이름(글자 순), 학년도는 숫자 내림차순 → "이전" → 연도 없음.
 * 학교 이름은 앞뒤 공백만 지우고 그대로 비교한다(표기가 다르면 다른 학교).
 */
export function groupEntries(
  entries: readonly ResultEntry[],
  { scope = SCOPE_ALL, period = 'all', settings = defaultSettings(scope) }: { scope?: string; period?: ResultPeriod; settings?: ResultSettings } = {},
): CategoryGroup[] {
  const rows = entries.filter((e) => e.is_visible && entryInScope(e, scope) && inPeriod(e, period, settings));
  const out: CategoryGroup[] = [];
  for (const code of RESULT_CATEGORIES) {
    const inCat = rows.filter((e) => e.category === code);
    if (!inCat.length) continue;
    const bySchool = new Map<string, ResultEntry[]>();
    for (const e of inCat) bySchool.set(e.institution, [...(bySchool.get(e.institution) ?? []), e]);
    const schools: SchoolGroup[] = [...bySchool].map(([institution, list]) => {
      const byYear = new Map<string, ResultEntry[]>();
      for (const e of [...list].sort((a, b) => compareYear(a, b) || compareInYear(a, b))) byYear.set(yearKey(e), [...(byYear.get(yearKey(e)) ?? []), e]);
      return {
        institution,
        count: list.length,
        years: [...byYear].map(([key, items]) => ({ key, label: yearLabel(items[0]), short: yearShort(items[0]), entries: items })),
      };
    });
    schools.sort((a, b) => b.count - a.count || ko(a.institution, b.institution));
    out.push({ ...CATEGORY_INFO[code], count: inCat.length, schools });
  }
  return out;
}

/** 묶은 줄 가운데 표시(우선선발 · 조기합격)가 붙은 줄이 하나라도 있는지 — 표시 설명(우 · 조)을 그릴지 정한다 */
export function groupsHaveMarks(groups: readonly CategoryGroup[]): boolean {
  return groups.some((c) => c.schools.some((s) => s.years.some((y) => y.entries.some((e) => e.is_priority || e.is_early))));
}

// ── 조회 ────────────────────────────────────────────────

/** 표가 없거나(운영 DB 적용 전) 읽지 못했을 때 화면 글자 */
export const RESULTS_PREPARING = '준비 중입니다';

export type ResultsFail = 'unconfigured' | 'missing' | 'error';
export type ResultsLoad<T> = { ok: true; data: T } | { ok: false; reason: ResultsFail };

/** 표 · 보기가 없다는 응답(PostgREST PGRST205 · Postgres 42P01) */
export function isMissingRelation(error: unknown): boolean {
  const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : null;
  return code === 'PGRST205' || code === '42P01';
}

type Pending = PromiseLike<{ data: unknown; error: unknown }>;

async function run<T>(sb: SupabaseClient | null, build: (sb: SupabaseClient) => Pending, map: (data: unknown) => T): Promise<ResultsLoad<T>> {
  if (!sb) return { ok: false, reason: 'unconfigured' };
  try {
    const { data, error } = await build(sb);
    if (error) return { ok: false, reason: isMissingRelation(error) ? 'missing' : 'error' };
    if (data === null || data === undefined) return { ok: false, reason: 'error' };
    return { ok: true, data: map(data) };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

const rowsOf = <T>(data: unknown, to: (r: unknown) => T | null): T[] =>
  (Array.isArray(data) ? data : []).map(to).filter((x): x is T => x !== null);

/** 한 번에 받는 줄 수(PostgREST 최대 줄 수 1000 안) */
export const ENTRY_PAGE = 1000;

/**
 * 공개 줄 읽기(방문자 칸). scope 를 주면(센터 id) 그 센터가 center_ids 에 든 줄만, 'all' · 없음은 전부.
 * 1000줄씩 나눠 끝까지 받는다. 순서는 id(묶기 · 정렬은 groupEntries).
 */
export async function readResultEntries(
  sb: SupabaseClient | null,
  { scope = SCOPE_ALL, category = null }: { scope?: string | null; category?: ResultCategory | null } = {},
): Promise<ResultsLoad<ResultEntry[]>> {
  const all: ResultEntry[] = [];
  for (let from = 0; ; from += ENTRY_PAGE) {
    const page = await run(
      sb,
      (c) => {
        let q = c.from('result_entries').select(ENTRY_PUBLIC_COLUMNS).eq('is_visible', true);
        if (scope && scope !== SCOPE_ALL) q = q.contains('center_ids', [scope]);
        if (category) q = q.eq('category', category);
        return q.order('id').range(from, from + ENTRY_PAGE - 1);
      },
      (d) => ({ raw: Array.isArray(d) ? d.length : 0, rows: rowsOf(d, toResultEntry) }),
    );
    if (!page.ok) return page;
    all.push(...page.data.rows);
    if (page.data.raw < ENTRY_PAGE) return { ok: true, data: all };
  }
}

/** 합계 보기 읽기. scope 를 주면 그 범위만('all' 또는 센터 id), 없으면 모든 범위 */
export async function readResultTotals(sb: SupabaseClient | null, scope: string | null = null): Promise<ResultsLoad<ResultTotal[]>> {
  return run(
    sb,
    (c) => {
      const q = c.from('result_entry_totals').select(TOTAL_COLUMNS);
      return scope ? q.eq('scope', scope) : q;
    },
    (d) => rowsOf(d, toResultTotal),
  );
}

/** 학년도 보기 설정 읽기. 줄이 없으면 기본값(끔) */
export async function readResultSettings(sb: SupabaseClient | null, scope: string): Promise<ResultsLoad<ResultSettings>> {
  return run(
    sb,
    (c) => c.from('result_settings').select(SETTINGS_PUBLIC_COLUMNS).eq('scope', scope).limit(1),
    (d) => toResultSettings(Array.isArray(d) ? d[0] : null, scope),
  );
}

import fallbackRows from '../data/centers.fallback.json';
import { getSupabase } from './supabase';

/**
 * 센터 정적 정보(docs/02 "페이지별 데이터 출처").
 * 빌드 시 Supabase `centers` 를 읽고, 설정이 없거나 조회에 실패하면
 * src/data/centers.fallback.json 을 쓴다. 폴백에는 id·이름·순서와, DB 와 같은 값으로 맞춘 주소·전화·운영 요일·지도 링크가 있다
 * (원장님이 DB 에 넣은 본사 표기 값, 2026-12-01 — DB 를 고치면 폴백도 같이 고친다).
 * 개인정보 보호책임자 · 연락처(Item 146)도 운영 DB 와 같은 값으로 맞췄다(2026-12-17, 보이는 4개 센터).
 * 법인 정보 등 폴백에 없는 칸은 null 이고, 화면은 [자리표시]를 보여 준다.
 *
 * 감춘 센터(is_visible = false, 예: 산본 — 원장님 지시 2026-12-08 "우선 비활성"): getCenters() 는 보이는 센터만 돌려준다
 * (DB 는 조회 조건 · RLS centers_read, 폴백은 아래 filter). 그래서 센터 고유 주소(/{id}/ 아래)를 만들지 않고, 메뉴 · 카드 · 바닥 · 예약 센터 고르기 ·
 * 개인정보 처리방침 · 구조화 자료 · RSS · sitemap 에 나오지 않는다. 다시 켜려면 DB 의 is_visible 을 true 로(관리자 센터 정보 화면) + 폴백 JSON 의 같은 칸.
 * 관리자 화면은 이 함수를 쓰지 않고 브라우저에서 centers 를 읽는다(통합 관리자는 감춘 센터도 "(숨김)"으로 본다).
 */

export type Subject = 'math' | 'science';

export interface Center {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  kakao_url: string | null;
  hours: string | null;
  /** 정기 휴무 요일(1=월 … 6=토, 묶음 CD — 관리자 점검 1219 D-3). 칸이 없는 DB · 고르지 않은 센터 · 폴백은 null(예약 양식이 hours 글을 읽음) */
  closed_weekdays: number[] | null;
  map_url: string | null;
  lat: number | null;
  lng: number | null;
  corp_name: string | null;
  ceo_name: string | null;
  biz_no: string | null;
  academy_reg_no: string | null;
  privacy_officer: string | null;
  privacy_contact: string | null;
  subjects: Subject[];
  sort_order: number;
  is_visible: boolean;
}

export type CentersSource = 'supabase' | 'fallback';

const SUBJECTS: readonly Subject[] = ['math', 'science'];

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** 링크로 쓸 주소(카카오 채널·지도): https: 로 시작하는 올바른 주소만, 아니면 빈 값(null)처럼 다룬다. */
function httpsUrl(value: unknown): string | null {
  const s = text(value)?.trim();
  if (!s) return null;
  try {
    return new URL(s).protocol === 'https:' ? s : null;
  } catch {
    return null;
  }
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** DB 행(또는 폴백 행)을 Center 로 맞춘다. 빠진 칸은 schema.sql 의 기본값 또는 null. */
function normalize(row: Record<string, unknown>): Center {
  const subjects = Array.isArray(row.subjects)
    ? row.subjects.filter((s): s is Subject => SUBJECTS.includes(s as Subject))
    : [...SUBJECTS];
  return {
    id: String(row.id),
    name: String(row.name),
    address: text(row.address),
    phone: text(row.phone),
    kakao_url: httpsUrl(row.kakao_url),
    hours: text(row.hours),
    closed_weekdays: Array.isArray(row.closed_weekdays) ? row.closed_weekdays.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 6) : null,
    map_url: httpsUrl(row.map_url),
    lat: num(row.lat),
    lng: num(row.lng),
    corp_name: text(row.corp_name),
    ceo_name: text(row.ceo_name),
    biz_no: text(row.biz_no),
    academy_reg_no: text(row.academy_reg_no),
    privacy_officer: text(row.privacy_officer),
    privacy_contact: text(row.privacy_contact),
    subjects,
    sort_order: num(row.sort_order) ?? 0,
    is_visible: row.is_visible !== false,
  };
}

function bySortOrder(a: Center, b: Center): number {
  return a.sort_order - b.sort_order;
}

async function load(): Promise<{ centers: Center[]; source: CentersSource }> {
  const fallback = () => ({
    centers: (fallbackRows as Record<string, unknown>[])
      .map(normalize)
      .filter((c) => c.is_visible)
      .sort(bySortOrder),
    source: 'fallback' as const,
  });

  const supabase = getSupabase();
  if (!supabase) return fallback();

  const { data, error } = await supabase
    .from('centers')
    .select('*')
    .eq('is_visible', true)
    .order('sort_order');

  if (error || !data || data.length === 0) {
    console.warn(
      `[centers] Supabase 조회 실패 또는 결과 없음 → centers.fallback.json 사용 (${error?.message ?? '0행'})`,
    );
    return fallback();
  }
  return { centers: data.map(normalize).sort(bySortOrder), source: 'supabase' };
}

let cache: ReturnType<typeof load> | undefined;

/** 빌드 한 번에 한 번만 조회한다. */
function loadOnce(): ReturnType<typeof load> {
  cache ??= load();
  return cache;
}

export async function getCenters(): Promise<Center[]> {
  return (await loadOnce()).centers;
}

export async function getCentersSource(): Promise<CentersSource> {
  return (await loadOnce()).source;
}

export async function getCenter(id: string): Promise<Center | undefined> {
  return (await getCenters()).find((c) => c.id === id);
}

const NATIVE_COUNT = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열'];

/**
 * 센터 수를 문장에 넣는 말: 5 → '다섯 개', 4 → '네 개'(열 넘으면 '11개').
 * "다섯 개 센터"처럼 글자로 박지 않고 보이는 센터 수(getCenters().length)를 따르게 한다(센터를 감추거나 늘려도 맞는 말).
 */
export function centerCountWord(n: number): string {
  return NATIVE_COUNT[n] ? `${NATIVE_COUNT[n]} 개` : `${n}개`;
}

/**
 * 센터 정보 저장의 견주기(DOM 없음 — 하루 따라가기 1225 두 번째, 줄기 2).
 * 예전에는 화면을 열 때 읽은 칸을 모두 보내, 총괄이 주소만 고쳐도 그 사이 센터 관리자가 바꾼 전화가 옛 번호로 되돌아갔다.
 * 고친 칸만 보내고, 그 칸을 그 사이 다른 사람이 바꿨으면 덮어쓰지 않고 먼저 알린다.
 */
import { formatPhone } from './dom.ts';

type Row = Readonly<Record<string, unknown>>;

/** 빈 글 = 빈 값, 묶음은 차례 없이 */
function plain(key: string, v: unknown): string {
  if (Array.isArray(v)) return JSON.stringify([...v].map(String).sort());
  if (typeof v === 'string') return v.trim();
  if (key === 'is_visible') return String(v !== false);
  if (key === 'sort_order') return String(v ?? 0);
  return v === null || v === undefined ? '' : String(v);
}
const same = (key: string, a: unknown, b: unknown): boolean => plain(key, a) === plain(key, b);

/** 화면을 열 때(또는 지난 저장 때)와 다른 칸만. 아직 고르지 않은 휴무 요일(null)은 저장하면 정해지므로 늘 넣는다 */
export function centerChanges(base: Row, form: Row): Record<string, unknown> {
  return Object.fromEntries(Object.entries(form).filter(([k, v]) => !same(k, base[k], v) || (k === 'closed_weekdays' && !Array.isArray(base[k]))));
}

export interface CenterMerge {
  /** 내가 고친 칸을 그 사이 다른 사람이 다른 값으로 바꿈 → 먼저 묻는다 */
  clash: string[];
  /** 내가 건드리지 않은 칸을 다른 사람이 바꿈 → 그대로 두고 화면 칸만 새 값으로 */
  theirs: string[];
}

export function centerMerge(base: Row, now: Row, form: Row, changes: Row): CenterMerge {
  const moved = Object.keys(form).filter((k) => !same(k, base[k], now[k]) && !same(k, now[k], form[k]));
  return { clash: moved.filter((k) => k in changes), theirs: moved.filter((k) => !(k in changes)) };
}

/** 숫자만 적은 전화를 하이픈 꼴로(방문자 화면은 적은 글 그대로 보인다). 다른 글자가 섞였으면 그대로 */
export const tidyPhone = (v: string): string => (/^\d{10,11}$/.test(v) ? formatPhone(v) : v);

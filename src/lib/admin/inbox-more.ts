/**
 * 예약함 관리자 점검 고침 2차(Item 166 — 보고서 admin-walk-1219 R6qat57P7ygfkGA) 규칙 · 글. DOM 을 쓰지 않는다(node --test 로 바로 시험).
 *
 * - B-6 설명회 참석 이름: 설명회·간담회·행사 참석 예약의 상태 "완료"(done)는 화면 · 내려받기 파일에서 "참석"으로 보인다(DB 값은 그대로 done).
 *   진단 테스트 · 상담은 지금 이름 그대로. 종류를 모르는 곳(종류를 고르지 않은 상태 칩)은 "완료 · 참석".
 * - B-1 한꺼번에 참석 · 불참: 고른 사람 수를 한 줄로 확인한 뒤 바꾸고, 바꾸기 전 상태로 [되돌리기].
 * - A-1 같은 연락처: 열린 예약(새 예약 · 연락함 · 예약확정)끼리 연락처 숫자가 같으면 "같은 연락처의 다른 예약 n건"(막지 않음 · 형제 예약일 수 있어 중복이라 하지 않음).
 * - A-2 · B-4 설명회 줄 · 자리: 카드에 어느 설명회인지(제목 · 일시), 정원 · 신청 수 · 마감 여부 한 줄, 자리가 난 순간 · 찬 순간 안내.
 * - A-4 직접 넣은 예약의 처음 상태: 예약확정(원장님 결정 2026-12-19 — 화면이 넣은 뒤 상태를 바꾼다. 서버 함수 · SQL 은 그대로).
 */
import { INQUIRY_STATUS, labelOf, type Option } from './labels.ts';
import { euroRo } from '../josa.ts';

// ── B-6 상태 이름 ─────────────────────────────────────────

export const ATTEND_LABEL = '참석';
export const DONE_OR_ATTEND = '완료 · 참석';

/** 예약 한 건의 상태 이름: 설명회 참석 예약의 done 은 "참석", 나머지는 labels.ts 이름 그대로 */
export function inquiryStatusLabel(kind: unknown, status: unknown): string {
  if (kind === 'event' && status === 'done') return ATTEND_LABEL;
  return labelOf(INQUIRY_STATUS, typeof status === 'string' ? status : null);
}

/** 상태 칩 · 단추 목록의 이름: kind 가 'event' 면 done = 참석, 종류를 모르면(null) done = "완료 · 참석" */
export function statusOptionsFor(options: readonly Option[], kind: string | null): Option[] {
  return options.map((o) => (o.value !== 'done' ? o : { ...o, label: kind === 'event' ? ATTEND_LABEL : kind ? o.label : DONE_OR_ATTEND }));
}

// ── B-1 한꺼번에 참석 · 불참 ───────────────────────────────

export const BULK_TEXT = {
  open: '참석 · 불참 한꺼번에 표시',
  title: '참석 · 불참 한꺼번에 표시',
  help: '이 설명회 신청자 가운데 표시할 사람을 고릅니다. 취소한 신청은 목록에 없습니다. 표시한 뒤에도 [되돌리기]로 바로 돌릴 수 있습니다.',
  all: '모두 고르기',
  attend: '참석으로 표시',
  noShow: '불참으로 표시',
  confirmGo: '표시하기',
  back: '돌아가기',
  undo: '되돌리기',
  close: '닫기',
  loading: '신청자를 불러오는 중…',
  empty: '표시할 신청자가 없습니다(취소한 신청은 빼고 봅니다).',
  loadError: '신청자를 불러오지 못했습니다.',
  pickFirst: '표시할 사람을 먼저 골라 주세요.',
  working: (done: number, total: number) => `표시하는 중… ${done} / ${total}`,
  /** 표시 전 확인 한 줄 */
  confirm: (n: number, label: string) => `${n}명을 "${label}"${euroRo(label)} 표시합니다. 맞으면 [표시하기]를 누르세요.`,
  done: (n: number, label: string) => `${n}명을 "${label}"${euroRo(label)} 표시했습니다.`,
  partial: (ok: number, fail: number, label: string) => `${ok}명은 "${label}"${euroRo(label)} 표시했고, ${fail}명은 표시하지 못했습니다(그 사이 지워졌거나 권한이 없음). 목록을 다시 확인하세요.`,
  undone: (n: number) => `${n}명을 표시하기 전 상태로 되돌렸습니다.`,
  undoPartial: (ok: number, fail: number) => `${ok}명은 되돌렸고, ${fail}명은 되돌리지 못했습니다. 목록을 다시 확인하세요.`,
  /** 묶음 SX(불참 상태)가 없는 DB */
  noShowMissing: '이 서버에는 "불참" 상태가 아직 없어 참석만 표시할 수 있습니다.',
} as const;

/** 고를 수 있는 신청자: 취소한 신청은 뺀다(자리를 차지하지 않으므로 참석 · 불참 표시 대상이 아님) */
export function bulkCandidates<T extends { status?: unknown }>(rows: readonly T[]): T[] {
  return rows.filter((r) => r.status !== 'canceled');
}

/** 바꿀 줄: 이미 그 상태인 줄은 빼고, 되돌릴 때 쓸 바꾸기 전 상태를 함께 */
export function bulkPlan(rows: readonly { id: string; status: string }[], picked: ReadonlySet<string>, to: string): { id: string; from: string }[] {
  return rows.filter((r) => picked.has(r.id) && r.status !== to).map((r) => ({ id: r.id, from: r.status }));
}

// ── A-1 같은 연락처 ───────────────────────────────────────

/** 열린 예약(아직 끝나지 않음) 상태 — 같은 연락처 알림은 이 상태끼리만 본다 */
export const OPEN_STATUSES: readonly string[] = ['new', 'contacted', 'booked'];

export const CONTACT_TEXT = {
  /** 카드 꼬리표 */
  badge: (n: number) => `같은 연락처 ${n}건 더`,
  /** 상세 · 양식 한 줄(형제 예약일 수 있어 중복이라고 단정하지 않는다) */
  line: (n: number) => `같은 연락처의 다른 예약 ${n}건이 열려 있습니다. 형제 · 남매 예약일 수도 있으니 확인해 보세요.`,
  show: '같은 연락처 예약 보기',
  formLine: (n: number) => `같은 연락처의 다른 예약 ${n}건이 열려 있습니다(형제 · 남매 예약일 수 있음 — 넣기 · 저장은 막지 않습니다).`,
  formShow: (n: number) => `그 예약 ${n}건 보기`,
} as const;

export interface ContactRow {
  id: string;
  parent_phone?: unknown;
  student_name?: unknown;
  kind?: unknown;
  status?: unknown;
  created_at?: unknown;
  center_id?: unknown;
}

/** 연락처 비교 열쇠: 숫자만(하이픈 · 빈칸 무시). 숫자가 9자보다 짧으면 비교하지 않는다(빈 값 · 잘못 적은 값끼리 묶이지 않게) */
export function phoneKey(phone: unknown): string {
  const d = typeof phone === 'string' ? phone.replace(/\D/g, '') : '';
  return d.length >= 9 ? d : '';
}

/** 열린 예약 줄 → 연락처별 묶음 */
export function contactIndex(rows: readonly ContactRow[]): Map<string, ContactRow[]> {
  const map = new Map<string, ContactRow[]>();
  for (const r of rows) {
    if (!OPEN_STATUSES.includes(String(r.status))) continue;
    const key = phoneKey(r.parent_phone);
    if (!key) continue;
    const list = map.get(key) ?? [];
    list.push(r);
    map.set(key, list);
  }
  return map;
}

/** 이 연락처의 열린 예약 가운데 자기 줄(selfId)을 뺀 것 */
export function sameContact(index: ReadonlyMap<string, readonly ContactRow[]>, phone: unknown, selfId: string | null): ContactRow[] {
  const key = phoneKey(phone);
  if (!key) return [];
  return (index.get(key) ?? []).filter((r) => r.id !== selfId);
}

// ── A-2 · B-4 설명회 줄 · 자리 ─────────────────────────────

export interface SeatInfo {
  capacity: number | null;
  /** 신청 수(취소 · 불참 제외 — 설명회 화면 applyCount · DB event_seat_count 와 같은 규칙). 못 세면 null */
  count: number | null;
  closed: boolean;
  /** 'full' 정원이 차서 자동 마감 · 'manual' 관리자 마감 · null */
  reason: string | null;
}

/** "정원 30명 중 30명 · 마감됨(정원이 차서 자동 마감)" · "신청 12명 · 정원 없음" */
export function seatLine(s: SeatInfo): string {
  const got = s.count === null ? '신청 수 —' : `${s.count}명`;
  const head = s.capacity === null ? `신청 ${s.count === null ? '—' : `${s.count}명`} · 정원 없음` : `정원 ${s.capacity}명 중 ${got}`;
  if (!s.closed) return s.capacity !== null && s.count !== null && s.count >= s.capacity ? `${head} · 다 참(열려 있음)` : `${head} · 받는 중`;
  return `${head} · 마감됨${s.reason === 'full' ? '(정원이 차서 자동 마감)' : ''}`;
}

/** 취소 · 불참으로 바꾼 뒤(자리가 하나 남): 정원이 차서 자동 마감된 일정이면 [마감 풀기] 안내. 아니면 null */
export function seatFreedText(s: SeatInfo): string | null {
  if (!s.closed || s.reason !== 'full' || s.capacity === null || s.count === null || s.count >= s.capacity) return null;
  return `자리가 났습니다(${seatLine(s)}). 다시 받으려면 설명회·간담회 화면에서 [마감 풀기]를 누르세요.`;
}

/** 넣거나 되살린 뒤 정원에 닿았으면 알림. 아니면 null */
export function seatFilledText(s: SeatInfo): string | null {
  if (s.capacity === null || s.count === null || s.count < s.capacity) return null;
  return s.closed ? `이 신청으로 정원이 찼습니다(${seatLine(s)}).` : `정원이 찼습니다(${seatLine(s)}).`;
}

/** 자리를 차지하지 않는 상태(취소 · 불참) */
export const SEATLESS: readonly string[] = ['canceled', 'no_show'];

// ── A-4 직접 넣은 예약의 처음 상태 ─────────────────────────

/** 원장님 결정(2026-12-19): 관리자가 전화 · 방문으로 받아 넣는 예약은 처음부터 예약확정 */
export const CREATE_STATUS = 'booked';
export const CREATE_TEXT = {
  created: (name: string) => `${name} 님의 예약을 넣었습니다. 상태는 "예약확정"입니다.`,
  statusFailed: (name: string) => `${name} 님의 예약을 넣었지만 상태를 "예약확정"으로 바꾸지 못해 "새 예약"으로 남았습니다. 아래 상태 단추로 골라 두세요.`,
} as const;

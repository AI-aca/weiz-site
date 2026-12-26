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
import type { SupabaseClient } from '@supabase/supabase-js';
import { isLostReply } from './landed.ts';
import { INQUIRY_STATUS, INQUIRY_SUBJECT, labelOf, type Option } from './labels.ts';
import { INQUIRY_HIDE_TEXT } from './inquiry-hide.ts';
import { euroRo } from '../josa.ts';

// ── B-6 상태 이름 ─────────────────────────────────────────

export const ATTEND_LABEL = '참석';
export const DONE_OR_ATTEND = '완료 · 참석';

/** 예약 한 건의 상태 이름: 설명회 참석 예약의 done 은 "참석", 나머지는 labels.ts 이름 그대로 */
export function inquiryStatusLabel(kind: unknown, status: unknown): string {
  if (kind === 'event' && status === 'done') return ATTEND_LABEL;
  return labelOf(INQUIRY_STATUS, typeof status === 'string' ? status : null);
}

/** 과목이 빈 진단 예약의 과목 이름(상세 · 내려받기 파일 같은 글 — PR #278 채점 권고 R1) */
export const SUBJECT_UNSET = '과목 미정';

/** 예약 한 건의 과목 이름: 진단 테스트인데 과목이 비면(서버는 subject 없는 진단 예약도 받는다 — 화면 밖 요청) "과목 미정", 다른 종류의 빈 과목은 labels.ts 그대로("—") */
export function inquirySubjectLabel(kind: unknown, subject: unknown): string {
  const value = typeof subject === 'string' ? subject : '';
  if (kind === 'test' && !value) return SUBJECT_UNSET;
  return labelOf(INQUIRY_SUBJECT, value);
}

/** 상태 칩 · 단추 목록의 이름: kind 가 'event' 면 done = 참석, 종류를 모르면(null) done = "완료 · 참석" */
export function statusOptionsFor(options: readonly Option[], kind: string | null): Option[] {
  return options.map((o) => (o.value !== 'done' ? o : { ...o, label: kind === 'event' ? ATTEND_LABEL : kind ? o.label : DONE_OR_ATTEND }));
}

// ── 상태 바꾸기: 고친 줄 수를 본다(관리자 점검 1220 나-1) ──────────

/** 상태를 바꾸지 못한 까닭 글(지워진 예약은 숨기기 · 지우기 · 고치기와 같은 글) */
export const STATUS_CHANGE_TEXT = {
  gone: INQUIRY_HIDE_TEXT.gone,
  denied: '상태를 바꾸지 못했습니다. 목록을 새로 불러왔습니다.',
  /** 그 사이 다른 관리자가 바꿈: 덮어쓰지 않고 고르게 한다(PR #337 채점) */
  changed: (now: string, want: string) => `그 사이 다른 관리자가 상태를 "${now}"${euroRo(now)} 바꿨습니다. 아직 바꾸지 않았습니다. "${want}"${euroRo(want)} 바꿀지 고르세요.`,
  same: (now: string) => `그 사이 다른 관리자가 이미 "${now}"${euroRo(now)} 바꿨습니다.`,
  overwrite: (want: string) => `"${want}"${euroRo(want)} 바꾸기`,
  keep: (now: string) => `"${now}" 그대로 두기`,
  kept: (now: string) => `상태를 "${now}" 그대로 두었습니다.`,
} as const;

export type StatusChangeOutcome = { kind: 'done' } | { kind: 'changed'; now: string } | { kind: 'gone' } | { kind: 'denied' } | { kind: 'error'; error: { message?: string; code?: string } };

/**
 * 상태 바꾸기: 고친 줄을 돌려받아(select) 0줄이면 다시 읽어, 없으면 이미 지워짐(gone) · 있으면 못 바꿈(denied — 권한 · 조건).
 * 예전에는 고친 줄을 보지 않아 이미 지워진 예약도 "바꿨습니다"로 보였다.
 * expected: 화면이 알고 있는 지금 상태. 주면 서버의 상태가 그대로일 때만 고친다(고치기 조건 status = expected) — 그 사이 다른 관리자가 바꿨으면
 * 고치지 않고 changed 와 지금 상태를 돌려준다(PR #337 채점 — 알림 없이 덮어썼다).
 */
/** 답도 확인도 잃은 상태 바꾸기(표 · 번호 → 바꾸려던 상태). 다시 눌러 이미 그 상태면 내가 바꾼 것이다(PR 410 채점 7) */
const lostStatus = new Map<string, string>();

export async function changeStatusChecked(supabase: SupabaseClient, table: string, id: unknown, value: string, expected?: string): Promise<StatusChangeOutcome> {
  const key = `${table}:${String(id)}`;
  const mine = lostStatus.get(key) === value;
  lostStatus.delete(key);
  const update = supabase.from(table).update({ status: value }).eq('id', id);
  const res = await (expected === undefined ? update : update.eq('status', expected)).select('id');
  // 답을 잃은 상태 바꾸기: 다시 읽어 바꾸려던 상태면 된 것으로 본다(바꾸려던 값이 정해져 있어 두 번 눌러도 결과는 같다)
  if (isLostReply(res.error, res.status)) {
    const now = await supabase.from(table).select('id,status').eq('id', id).maybeSingle();
    if ((now.data as { status?: unknown } | null)?.status === value) return { kind: 'done' };
    if (now.error) lostStatus.set(key, value);
  }
  if (res.error) return { kind: 'error', error: res.error };
  if ((res.data ?? []).length > 0) return { kind: 'done' };
  const again = await supabase.from(table).select(expected === undefined ? 'id' : 'id,status').eq('id', id).maybeSingle();
  if (again.error) return { kind: 'error', error: again.error };
  if (!again.data) return { kind: 'gone' };
  const now = (again.data as { status?: unknown }).status;
  if (mine && now === value) return { kind: 'done' };
  return expected !== undefined && typeof now === 'string' && now !== expected ? { kind: 'changed', now } : { kind: 'denied' };
}

// ── 늦게 온 상태 목록(PR #280 채점 R2) ────────────────────

/** 상태 목록이 바뀌면(묶음 확인 답이 창을 연 뒤에 옴) 열린 창들에 알린다. 창은 열 때 걸고 닫을 때 뗀다 — 창을 연 순간의 목록에 묶이지 않게 */
export interface StatusWatch {
  /** 알림을 건다. 돌려받은 함수로 뗀다 */
  watch(fn: () => void): () => void;
  /** 새 상태 목록이 지난번과 다르면(값 · 차례) 걸린 함수를 모두 부르고 true. 같으면 부르지 않고 false(열린 창을 괜히 다시 그려 초점을 잃지 않게 — PR #281 채점 R2). 부르는 사이에 떼어도 나머지는 불린다 */
  notify(next: readonly Option[]): boolean;
}

const statusKey = (list: readonly Option[]): string => list.map((s) => s.value).join('\n');

/** initial: 창들이 처음 그린 상태 목록 */
export function createStatusWatch(initial: readonly Option[]): StatusWatch {
  const fns = new Set<() => void>();
  let last = statusKey(initial);
  return {
    watch(fn) {
      fns.add(fn);
      return () => void fns.delete(fn);
    },
    notify(next) {
      const key = statusKey(next);
      if (key === last) return false;
      last = key;
      for (const fn of [...fns]) fn();
      return true;
    },
  };
}

/** 예약 상세: 창을 연 뒤에 생긴 상태 단추를 화면 읽기에 알리는 한 줄(눈에는 숨김 · 초점은 그대로 — PR #281 채점 R1) */
export function lateStatusText(labels: readonly string[]): string {
  return `${labels.map((l) => `"${l}"`).join(' · ')} 상태로도 바꿀 수 있습니다.`;
}

/** 한꺼번에 표시 [불참] 단추를 둘지: 지금 상태 목록에 불참이 있을 때만(묶음 없는 DB · 답 전에는 없음) */
export function offersNoShow(statuses: readonly Option[]): boolean {
  return statuses.some((s) => s.value === 'no_show');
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
  working: (done: number, total: number) => `표시하는 중… ${done} / ${total}명 — 끝날 때까지 창을 닫을 수 없습니다.`,
  undoing: (done: number, total: number) => `되돌리는 중… ${done} / ${total}명 — 끝날 때까지 창을 닫을 수 없습니다.`,
  /** 도중에 화면을 떠났다가(새로 고침 · 다른 화면) 다시 열었을 때 */
  interrupted: '표시 · 되돌리기 도중에 화면을 떠나 멈췄습니다. 서버의 지금 상태를 다시 읽어 바뀐 사람과 바뀌지 않은 사람을 아래에 나눠 적었습니다. 차례가 오지 않은 나머지는 바꾸지 않았습니다.',
  replaceNote: (n: number) => `앞 표시 ${n}명의 [되돌리기] 기록은 새 표시로 바뀌어, 새로 표시한 뒤에는 앞 표시를 되돌릴 수 없습니다.`,
  /** 새 표시 전: 앞 표시에서 되돌리지 못한 사람이 있음(채점 #269 W1) */
  carryWarn: (n: number) => `앞 표시에서 되돌리지 못한 ${n}명이 있습니다. 새로 표시해도 이 기록은 남아 [되돌리기]로 함께 되돌릴 수 있습니다. 먼저 되돌릴지, 그대로 새로 표시할지 고르세요.`,
  carryFirst: (n: number) => `앞 표시 ${n}명 먼저 되돌리기`,
  carryGo: '그대로 새로 표시하기',
  carryHead: '앞 표시에서 되돌리지 못한 사람 — [되돌리기]를 누르면 함께 되돌립니다',
  carryLine: (before: string, marked: string) => `표시 전 "${before}" (앞 표시 "${marked}")`,
  undoWith: (n: number) => `되돌리기(앞 표시 남은 사람 포함 ${n}명)`,
  /** 표시 전 확인 한 줄 */
  confirm: (n: number, label: string) => `${n}명을 "${label}"${euroRo(label)} 표시합니다. 맞으면 [표시하기]를 누르세요.`,
  done: (n: number, label: string) => `${n}명을 "${label}"${euroRo(label)} 표시했습니다.`,
  partial: (ok: number, fail: number, label: string) => `${ok}명은 "${label}"${euroRo(label)} 표시했고, ${fail}명은 표시하지 못했습니다(연결이 끊겼거나, 권한이 없거나, 그 사이 지워졌을 수 있습니다). 아래 사람은 표시 전 상태 그대로입니다.`,
  /** 다시 시도 뒤에도 남은 실패 */
  retryPartial: (ok: number, fail: number, label: string) => `다시 시도해 ${ok}명을 "${label}"${euroRo(label)} 표시했고, ${fail}명은 또 표시하지 못했습니다(연결이 끊겼거나, 권한이 없거나, 그 사이 지워졌을 수 있습니다).`,
  failedHead: '표시하지 못한 사람(지금 상태 그대로)',
  retry: (n: number) => `실패한 ${n}명 다시 시도`,
  undone: (n: number) => `${n}명을 표시하기 전 상태로 되돌렸습니다.`,
  undoPartial: (ok: number, left: number) => `${ok}명은 되돌렸고, ${left}명은 되돌리지 못했습니다(연결이 끊겼거나, 권한이 없거나, 그 사이 지워졌을 수 있습니다). 아래 ${left}명은 아직 표시한 상태 그대로입니다.`,
  undoLeftHead: '아직 되돌리지 못한 사람 — 표시 전 상태',
  undoRetry: (n: number) => `남은 ${n}명 다시 되돌리기`,
  beforeHead: (n: number) => `표시 전 상태 보기(${n}명)`,
  /** 창을 닫았다 열었을 때(이 탭 동안 남는 방금 한 묶음 표시) */
  /** [되돌리기] 앞 확인 글(채점 #272 W8): 그 사이 다른 관리자가 바꾼 줄은 지금 받는 값(상태만 — 고친 시각 · 사람 없음)으로 가를 수 없다 */
  undoNote: '표시 전 상태로 돌아갑니다. 그 사이 다른 사람이 바꾼 것도 함께 돌아갈 수 있습니다.',
  restored: '방금 한 묶음 표시입니다. 이 탭을 닫기 전까지는 창을 닫았다 열어도 되돌릴 수 있습니다. 새로 표시하면 이 기록은 새 표시로 바뀝니다.',
  person: (name: string, phone: string, state: string) => `${name} · ${phone} — ${state}`,
  before: (label: string) => `표시 전 "${label}"`,
  now: (label: string) => `지금 "${label}"`,
  missing: '목록에 없는 예약(숨겼거나 지워졌을 수 있음)',
  /** 묶음 SX(불참 상태)가 없는 DB */
  noShowMissing: '이 서버에는 "불참" 상태가 아직 없어 참석만 표시할 수 있습니다.',
  /** 창을 연 뒤에 [불참으로 표시]가 생겼을 때 화면 읽기에 알리는 한 줄(눈에는 숨김 — PR #281 채점 R1) */
  noShowReady: '불참으로도 표시할 수 있습니다.',
} as const;

/**
 * 방금 한 묶음 표시(되돌리기 · 다시 시도 기록). 이 탭 sessionStorage 에 id · 표시 전 상태만 남긴다(이름 · 연락처는 남기지 않고 창을 열 때 다시 읽는다).
 * - marked: 바꾼 줄(되돌리기 대상, from = 표시 전 상태). 되돌리기에 성공한 줄만 빠진다 — 다 빠질 때까지 [되돌리기]가 남는다.
 * - failed: 바꾸지 못한 줄(지금도 from 상태). [실패한 n명 다시 시도] 대상. 되돌리기를 누르면 비운다(바꾸지 않았으므로 이미 표시 전 상태).
 * - carry: 앞 표시에서 되돌리지 못한 채 새로 표시했을 때 이어 온 줄(to = 그때 표시한 상태). 새 기록과 함께 되돌린다(채점 #269 W1 — 기록을 잃지 않음).
 * - running: 표시 · 되돌리기 도중(한 줄마다 저장). 도중에 화면을 떠났다가 다시 열면 "도중에 멈춤"으로 알린다.
 * - undoing: running 이 되돌리기인가(아니면 표시).
 * - sending: 표시 요청을 보내기 직전에 남긴 그 줄(id · 표시 전 상태). 답을 받으면 비운다. 떠나는 순간 보내던 줄은 서버가 이미 바꿨을 수 있어
 *   다시 열 때 서버의 지금 상태로 "바뀜 / 안 바뀜"을 가린다(채점 #272 X1 — 추측으로 적지 않음).
 */
export interface BulkStep {
  id: string;
  from: string;
}
export interface CarryStep extends BulkStep {
  to: string;
}
export interface BulkBatch {
  to: string;
  marked: BulkStep[];
  failed: BulkStep[];
  /** 되돌리기를 한 번이라도 눌렀음(남은 marked = 되돌리지 못한 사람) */
  undoTried: boolean;
  carry: CarryStep[];
  running: boolean;
  undoing: boolean;
  sending: BulkStep | null;
}

/** 아직 되돌리지 못한 사람: 되돌리기를 눌렀는데 남은 marked + 앞 표시에서 이어 온 carry. 새 표시 전에 알린다 */
export function undoLeft(b: BulkBatch | null): CarryStep[] {
  if (!b) return [];
  return [...b.carry, ...(b.undoTried ? b.marked.map((m) => ({ ...m, to: b.to })) : [])];
}

/**
 * 표시(또는 실패한 사람 다시 시도) 뒤: 성공은 marked 에 더하고(먼저 있던 표시 전 상태 유지), 이번에 해 본 줄의 실패만 failed 에 남긴다.
 * prev: 이어 가는 기록(다시 시도 · 한 줄씩 저장). carryFrom: 새 표시를 시작할 때 앞 기록 — 되돌리지 못한 사람(undoLeft)을 carry 로 이어 온다.
 * 이어 온 사람을 다시 표시하면 표시 전 상태는 처음 것(carry 의 from)을 쓴다 — 한 번 되돌리면 처음 상태로 간다.
 */
export function batchAfterMark(prev: BulkBatch | null, to: string, tried: readonly BulkStep[], okIds: readonly string[], carryFrom: BulkBatch | null = null): BulkBatch {
  const ok = new Set(okIds);
  const base: BulkBatch =
    prev && prev.to === to && !prev.undoTried ? prev : { to, marked: [], failed: [], undoTried: false, carry: undoLeft(carryFrom), running: false, undoing: false, sending: null };
  const triedIds = new Set(tried.map((s) => s.id));
  let carry = [...base.carry];
  const marked = [...base.marked];
  for (const s of tried) {
    if (!ok.has(s.id) || marked.some((m) => m.id === s.id)) continue;
    const earlier = carry.find((c) => c.id === s.id);
    carry = carry.filter((c) => c.id !== s.id);
    marked.push(earlier ? { id: s.id, from: earlier.from } : s);
  }
  const failed = [...base.failed.filter((f) => !triedIds.has(f.id)), ...tried.filter((s) => !ok.has(s.id))];
  // 해 본 줄(답을 받은 줄)이면 "보내는 중"을 비운다
  const sending = base.sending && !triedIds.has(base.sending.id) ? base.sending : null;
  return { to, marked, failed, undoTried: false, carry, running: base.running, undoing: false, sending };
}

/**
 * 도중에 멈춘 기록(running)을 다시 열 때: 서버의 지금 상태(statusOf — 다시 읽은 목록)로 바뀐 줄을 가린다(채점 #272 X1).
 * - 표시 도중: 보내던 줄(sending)과 실패로 적힌 줄(떠날 때 끊긴 요청은 오류로 끝난다)이 지금 표시한 상태면 바뀐 것 → marked(표시 전 상태 그대로),
 *   아니면 바뀌지 않은 것 → failed. 이미 그 상태인 줄은 처음부터 보내지 않으므로(bulkPlan) "지금 표시한 상태 = 이번에 바뀜"이다.
 * - 되돌리기 도중: 남은 줄(marked · carry)이 지금 표시 전 상태면 되돌려진 것 → 뺀다.
 * - 목록에 없는 줄(그 사이 취소 · 삭제)은 바뀌었다고 하지 않는다(표시 중이면 failed 에 남아 "목록에 없음"으로 보인다).
 */
export function settleInterrupted(b: BulkBatch, statusOf: (id: string) => string | undefined): BulkBatch {
  if (!b.running) return b;
  const base: BulkBatch = { ...b, running: false, undoing: false, sending: null };
  if (b.undoing) {
    const back = [...b.marked.map((m) => ({ id: m.id, from: m.from, now: b.to })), ...b.carry.map((c) => ({ id: c.id, from: c.from, now: c.to }))]
      .filter((s) => s.from !== s.now && statusOf(s.id) === s.from)
      .map((s) => s.id);
    return batchAfterUndo(base, back);
  }
  const s = b.sending;
  const pending = [...b.failed, ...(s && !b.marked.some((m) => m.id === s.id) && !b.failed.some((f) => f.id === s.id) ? [s] : [])];
  const changed = pending.filter((p) => statusOf(p.id) === b.to).map((p) => p.id);
  return batchAfterMark(base, b.to, pending, changed);
}

/** 되돌릴 줄(새 기록 + 이어 온 줄) — 각자 표시 전 상태로 */
export const undoPlan = (b: BulkBatch): { id: string; to: string }[] => [...b.marked.map((m) => ({ id: m.id, to: m.from })), ...b.carry.map((c) => ({ id: c.id, to: c.from }))];

/** 되돌리기 뒤: 되돌린 줄만 marked · carry 에서 뺀다. failed 는 비운다(바꾸지 않은 줄은 이미 표시 전 상태) */
export function batchAfterUndo(prev: BulkBatch, okIds: readonly string[]): BulkBatch {
  const ok = new Set(okIds);
  return { ...prev, marked: prev.marked.filter((m) => !ok.has(m.id)), carry: prev.carry.filter((c) => !ok.has(c.id)), failed: [], undoTried: true };
}

/** 남길 것이 있는 기록인가(없으면 지운다) */
export const batchOpen = (b: BulkBatch | null): b is BulkBatch => !!b && (b.marked.length > 0 || b.failed.length > 0 || b.carry.length > 0);

/** 저장소 글 → 기록(꼴이 맞지 않으면 null) */
export function parseBatch(text: string | null): BulkBatch | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as Partial<BulkBatch>;
    const steps = (x: unknown): BulkStep[] | null =>
      Array.isArray(x) && x.every((s) => s && typeof s.id === 'string' && typeof s.from === 'string') ? x.map((s) => ({ id: s.id, from: s.from })) : null;
    const marked = steps(v.marked);
    const failed = steps(v.failed);
    if (typeof v.to !== 'string' || !marked || !failed) return null;
    // carry · running 은 뒤에 더한 칸(없으면 빈 값 — 앞 판 기록도 읽는다)
    const carry = Array.isArray(v.carry) ? v.carry.filter((c) => c && typeof c.id === 'string' && typeof c.from === 'string' && typeof c.to === 'string').map((c) => ({ id: c.id, from: c.from, to: c.to })) : [];
    const sending = v.sending && typeof v.sending.id === 'string' && typeof v.sending.from === 'string' ? { id: v.sending.id, from: v.sending.from } : null;
    return { to: v.to, marked, failed, undoTried: v.undoTried === true, carry, running: v.running === true, undoing: v.undoing === true, sending };
  } catch {
    return null;
  }
}

/** 바뀐 줄이 자리를 새로 차지(불참 → 참석)했는지 · 비웠는지(참석 → 불참) — 자리 알림(채점 #269 권고 R6) */
export function seatMove(steps: readonly { from: string; to: string }[]): { taken: boolean; freed: boolean } {
  return {
    taken: steps.some((s) => SEATLESS.includes(s.from) && !SEATLESS.includes(s.to)),
    freed: steps.some((s) => !SEATLESS.includes(s.from) && SEATLESS.includes(s.to)),
  };
}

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

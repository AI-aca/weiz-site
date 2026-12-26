/**
 * 방문자 제출함(예약함·수강신청) 공통 화면. docs/08: 예약함이 가장 중요, 모바일 카드형.
 * - 목록: 최신순, 상태 필터, 연락처 일부 가림(010-****-1234)
 * - 상세: 전체 연락처 + 전화 걸기(tel:), 상태 변경(누르면 바로 저장), 관리자 메모
 * - CSV 내보내기: 통합 관리자, 그리고 서버가 허락한 센터 관리자(설정 gate — 예약함, ./export-log.ts · 묶음 SX). 확인창 후. [숨긴 … 보기]를 켰으면 확인창 · 파일 이름(-hidden)에 "숨긴 …".
 *   기록이 남는 DB 면 파일을 주기 전에 활동 로그에 한 줄(누가 · 몇 건 · 조건 — 찾는 글 없음), 기록이 실패하면 파일을 주지 않는다.
 * - 묶음이 있어야 보이는 상태(gate.newStatuses — 예약함 불참): 서버 확인 뒤에만 칩 · 상태 단추에 보인다
 * - 숨기기(설정 hide — 예약함, ./inquiry-hide.ts): 상세 맨 아래 [숨기기] · [다시 보이기], 누르면 바로(확인창 없음) + 목록 위 [되돌리기].
 *   [숨긴 예약 보기]로 숨긴 것만 본다. 숨김 칸이 없는 DB(묶음 미적용)면 칸 없음 오류를 알아보고 숨기기를 감춘 채 모두 보인다.
 * - 완전 삭제(설정 remove — 예약함, ./inquiry-delete.ts): 상세 맨 아래(숨기기 아래) 작은 위험 단추, 확인창 후
 * - 늦은 응답: 목록을 다시 읽을 때마다 번호를 올리고, 그 사이 거르기(상태 칩 · 고르기 · 숨긴 것 보기 · 찾기)를 바꿔 낡은 응답이 늦게 오면 버린다
 * - 찾기 · 기간 · 설명회(설정 find — 예약함, ./screens/inbox-find.ts · ./inquiry-find.ts, Item 166): 기간 · 설명회는 서버 조건으로 더하고,
 *   글자 찾기(이름 · 연락처 · 학교)는 서버 조건을 건 줄을 find.limit 건까지 읽어 브라우저에서 거른다(찾는 글을 요청 주소에 싣지 않는다).
 *   [조건 지우기]는 상태 칩 · 고르기 · 찾기를 처음으로 돌린다. 내려받기도 같은 조건(찾는 글 포함)으로 읽는다.
 *   (글 목록 posts.ts · resource.ts 의 차례 번호와 같은 꼴). 센터를 바꾸면 boot.ts 가 화면을 새로 그려 옛 화면의 응답은 떼어 낸 칸에만 닿는다.
 */
import { accessLostText } from './access';
import type { AdminContext } from './boot';
import { CSV_BUTTON, csvConfirmText, csvDoneText, csvStamp, downloadCsv, toCsv } from './csv';
import { EXPORT_LOG_TEXT, mayDownload, type ExportFilters, type ExportLogResult, type ExportReadiness } from './export-log';
import { clear, emptyBox, emptyText, emptyTitle, errorRow, errorText, formatPhone, h, loadErrorText, maskPhone, notice, telHref, toast, uid } from './dom';
import { euroRo, eulReul } from '../josa';
import { revealBox } from './field-error';
import { guardLeave } from './leave-guard';
import { MEMO_DRAFT, readKeep, writeKeep } from './session-keep';
import { labelOf, type Option } from './labels';
import { STATUS_CHANGE_TEXT, changeStatusChecked, createStatusWatch, lateStatusText } from './inbox-more';

/** 여러 센터 관리자가 "맡은 센터 전체"를 볼 때 내려받기 안내(Item 166 — 내려받기는 센터마다) */
export const EXPORT_PICK_CENTER_TEXT = '엑셀용 파일은 위의 "센터 선택"에서 센터를 고르면 내려받을 수 있습니다.';

export type Submission = Record<string, unknown> & { id: string; status: string; parent_phone: string; student_name: string };

export interface SubmissionFilter {
  column: string;
  label: string;
  options: Option[];
}

export interface SubmissionConfig {
  table: string;
  noun: string;
  /** 거르지 않은 빈 목록에 덧붙일 한 문장(언제 채워지는지) */
  emptyNext?: string;
  select: string;
  /**
   * 글자 찾기(상한까지 읽기)에 쓰는 칸 — 목록 카드 · 찾기 비교에 꼭 필요한 칸만(예약함: 관리자 메모 · 숨긴 사람 · 동의 · 과목 · 방식 · 일정 잇기 없음).
   * 숨김 칸(hide.column)은 칸이 있는 DB 면 붙인다. 이렇게 읽은 줄의 상세를 열면 그 한 건만 select 로 다시 읽는다(PR #253 채점 막는 문제 #2).
   * 없으면 select 그대로. 찾기를 쓰지 않는 목록(PAGE 건씩)과 내려받기는 지금처럼 select.
   */
  listSelect?: string;
  /**
   * 글자 찾기 1단계에 읽는 칸 — 찾기 비교에 쓰는 칸만(예약함: id · 이름 · 학교 · 연락처). 있으면 상한까지는 이 칸만 읽어 거르고,
   * 맞은 줄 가운데 화면에 보일 줄(PAGE 건씩)만 listSelect 로 다시 읽는다 — 맞지 않는 줄의 자유 글(message) 등을 받지 않는다(PR #253 채점 권고 #1).
   */
  matchSelect?: string;
  /** 센터 범위를 거는 칸(수강신청은 강좌를 거친다: courses.center_id) */
  centerColumn: string;
  statuses: readonly Option[];
  filters: (ctx: AdminContext) => Promise<SubmissionFilter[]>;
  centerOf: (row: Submission) => string | null;
  /** badges: 상태 꼬리표 뒤에 붙는 내용 꼬리표(예약함: 관심 분야) — 상태와 구분되게 테두리 없는 옅은 바탕(adm-badge--soft) */
  card: (row: Submission) => { subtitle: string; meta: string[]; badges: string[] };
  /** 값이 Node 면 그대로 넣는다(꼬리표 등). 글은 h() 가 글자로 넣으므로 이스케이프된다 */
  details: (row: Submission, ctx: AdminContext) => [string, string | Node][];
  memoColumn?: string;
  csv: { header: string[]; row: (r: Submission, ctx: AdminContext) => unknown[]; filename: string };
  /** 상태 꼬리표 모양(총괄 결정 D2). 값 → 꼬리표 덧붙임 클래스(adm-badge--wait 등). 없으면 기본 꼬리표 */
  statusTone?: Readonly<Record<string, string>>;
  /** 상세 창 맨 아래 숨기기 · 다시 보이기와 [숨긴 … 보기](예약함 — ./inquiry-hide.ts). can 이 false 면 단추가 없다 */
  hide?: SubmissionHide;
  /** 상세 창 맨 아래 작은 지우기 단추(예약함 — ./inquiry-delete.ts). can 이 false 면 단추가 없다 */
  remove?: SubmissionRemove;
  /** 찾기 · 기간 · 설명회 거르기(예약함 — ./screens/inbox-find.ts) */
  find?: SubmissionFind;
  /** 서버 묶음(예약함 — 묶음 SX): 센터 관리자 내려받기 · 내려받기 기록 · 묶음이 있어야 보이는 상태 */
  gate?: SubmissionGate;
  /** 내용 고치기(상세 창 안) · 직접 넣기(단추 줄)(예약함 — ./screens/inbox-edit.ts · 묶음 IE) */
  edit?: SubmissionEdit;
  /**
   * 상태 이름(예약함 — 설명회 참석 예약의 완료 = "참석", 관리자 점검 1219 B-6). kind: 그 줄의 종류(상태 칩은 거른 종류, 모르면 null).
   * 없으면 statuses 이름 그대로. 값은 DB 그대로 — 이름만 바뀐다.
   */
  statusLabel?: (value: string, kind: string | null) => string;
  /** 거르기 상자 아래 도구 줄(예약함 — 설명회를 고르면 [참석 · 불참 한꺼번에 표시], ./screens/inbox-tools.ts). sync 는 목록을 처음부터 다시 읽을 때마다 */
  tools?: (ctx: AdminContext, api: SubmissionApi) => { node: HTMLElement; sync: () => void } | null;
  /** 목록을 그린 뒤 덧붙일 것을 읽는다(예약함 — 설명회 줄 · 같은 연락처). true 면 목록을 다시 그린다 */
  afterLoad?: (rows: Submission[], ctx: AdminContext) => Promise<boolean>;
  /** 상세 창 상태 단추 아래에 덧붙일 줄(예약함 — 같은 연락처 · 설명회 자리) */
  detailExtra?: (row: Submission, ctx: AdminContext, api: SubmissionApi) => (HTMLElement | null)[];
  /** 상태를 바꾼 뒤 더할 글(예약함 — 취소 · 불참으로 자리가 남 · 되살려 정원이 참). 없으면 null */
  statusChanged?: (row: Submission, from: string, ctx: AdminContext) => Promise<string | null>;
}

/** 설정이 목록 화면에 부탁하는 일(도구 줄 · 상세 덧붙임) */
export interface SubmissionApi {
  /** 지금 고른 설명회 id(찾기 설정 — 없으면 '') */
  eventId(): string;
  /** 지금 상태 단추에 보이는 상태(묶음 확인 뒤에는 불참 포함) */
  statuses(): readonly Option[];
  /** 상태 목록이 바뀌면(묶음 확인 답이 창을 연 뒤에 옴) 부를 함수를 건다. 돌려받은 함수로 뗀다(창을 닫을 때) */
  onStatuses(fn: () => void): () => void;
  /** 목록을 처음부터 다시 읽는다 */
  reload(): Promise<void>;
  /** 글자 찾기로 찾는다(찾기 칸에 넣고 다시 읽는다 — 열린 상세 창은 닫는다). 찾는 글은 요청 · 주소에 싣지 않는다(찾기 설정 그대로) */
  search(text: string): void;
}

export interface SubmissionEdit {
  /** 화면을 열 때 한 번: 묶음이 있는지(없으면 두 단추가 "준비 중") */
  ready(ctx: AdminContext): Promise<string>;
  /** 묶음이 있을 때(ready 가 'ready' · 'denied' — 함수가 있으면 칸도 있다) 글자 찾기 카드에 더 읽는 칸(listSelect 뒤에 붙임) */
  listColumns?: string;
  /** 상세 창 안 고치기 묶음(null 이면 없음). 저장하면 refresh(글) — 그 줄을 다시 읽어 상세를 새로 연다 */
  block(row: Submission, ctx: AdminContext, ready: Promise<string>, refresh: (message: string) => Promise<void>): HTMLElement | null;
  /** 단추 줄의 직접 넣기(null 이면 없음). 넣으면 opened(새 줄 id, 글) — 목록을 다시 읽고 새 줄 상세를 연다 */
  createButton?(ctx: AdminContext, ready: Promise<string>, opened: (id: string, message: string) => Promise<void>): HTMLElement | null;
}

export interface SubmissionGate {
  /** 화면을 열 때 한 번: 묶음이 있는지 · 이 관리자가 내려받을 수 있는지(서버 판정) */
  ready: (ctx: AdminContext) => Promise<ExportReadiness>;
  /** 묶음이 있어야 보이는 상태 값(예약함: 불참) */
  newStatuses: readonly string[];
  /** 파일을 주기 전 기록 한 줄 */
  log: (ctx: AdminContext, count: number, filters: ExportFilters) => Promise<ExportLogResult>;
}

/** 찾기 설정이 조건을 더하는 조회(PostgREST 거르기 — 쓰는 메서드만) */
export interface FindQuery<Q> {
  eq(column: string, value: string): Q;
  gte(column: string, value: string): Q;
  lte(column: string, value: string): Q;
  lt(column: string, value: string): Q;
  or(filters: string): Q;
}

export type FindApplied<Q> = { q: Q } | { invalid: string } | { error: { message?: string; code?: string } };

export interface SubmissionFind {
  /** 거르기 상자에 그릴 칸: head 는 고르기 칸 앞(찾기 칸), tail 은 뒤(설명회 · 기간). changed() 는 목록을 처음부터 다시 읽는다 */
  mount: (ctx: AdminContext, changed: () => void) => { head: HTMLElement[]; tail: HTMLElement[] };
  /** 서버 조건(기간 · 설명회)을 더한다. 날짜가 틀리면 invalid(목록 자리에 글), 조건을 만들려고 읽다 실패하면 error */
  apply: <Q extends FindQuery<Q>>(q: Q, ctx: AdminContext) => Promise<FindApplied<Q>>;
  /** 지금 찾는 글(빈 글이면 찾지 않음) */
  text: () => string;
  match: (row: Submission, text: string) => boolean;
  /** 찾기 · 기간 · 설명회 중 하나라도 걸렸나(빈 목록 글 "조건에 맞는") */
  active: () => boolean;
  /** 내려받기 기록에 남길 조건(일정 id · 기간 날짜 · 글자 찾기 씀 여부 — 찾는 글은 넣지 않는다) */
  conditions?: () => ExportFilters;
  /** 칸을 처음으로(바꿈 알림 없이) */
  reset: () => void;
  /** 고른 설명회 id(없으면 '') — 상태 칩 이름 · 도구 줄 */
  eventId?: () => string;
  /** 찾기 칸에 글을 넣는다(바꿈 알림 없이 — 부른 쪽이 다시 읽는다) */
  setText?: (text: string) => void;
  /** 찾기 칸 밖 조건(설명회 · 기간)이 걸렸나 — 휴대폰에서 접힌 거르기 칸을 열어 둔다 */
  tailActive?: () => boolean;
  /** 글자로 찾을 때 읽는 최대 줄 수 · 넘었을 때 글 · 찾는 동안 건수 줄 글 · [조건 지우기] 이름 */
  limit: number;
  cappedText: (n: number) => string;
  searchingText: string;
  resetText: string;
}

export interface SubmissionHide {
  /** 숨긴 시각 칸(비면 보이는 줄) */
  column: string;
  text: { hide: string; unhide: string; showHidden: string; badge: string; help: string; undo: string; notReady: string; count: (n: number, more: boolean) => string };
  can: (row: Submission, ctx: AdminContext) => boolean;
  /** 숨김 칸이 없는 DB(묶음 미적용)의 오류인가 — 그러면 숨기기를 감추고 거르지 않고 다시 읽는다 */
  isMissing: (error: { message?: string; code?: string }) => boolean;
  /** hidden: 숨기기(true) · 다시 보이기(false). ok: 창을 닫고 목록 위에 message + [되돌리기]. 실패: 단추 아래 message(reload 면 목록 다시 읽기 · notReady 면 숨기기를 감춤) */
  run: (row: Submission, ctx: AdminContext, hidden: boolean) => Promise<{ ok: true; message: string } | { ok: false; message: string; reload?: boolean; notReady?: boolean }>;
}

export interface SubmissionRemove {
  label: string;
  /** 단추 위 한 줄 안내(되돌릴 수 없음 등) */
  help?: string;
  can: (row: Submission, ctx: AdminContext) => boolean;
  /** 한 번 더 묻는 확인 창 글(window.confirm — 관리자 화면의 다른 지우기와 같은 확인 창) */
  confirm: (row: Submission) => string;
  /** ok: 창을 닫고 알림 띠에 message · 목록 다시 읽기. 실패: 단추 아래 message, reload 면 뒤 목록을 다시 읽고 단추를 끈다(이미 지워짐) */
  run: (row: Submission, ctx: AdminContext) => Promise<{ ok: true; message: string } | { ok: false; message: string; reload?: boolean }>;
}

const PAGE = 20;
const CSV_LIMIT = 5000;

/**
 * 저장하지 못한 관리자 메모를 이 창(탭)에 잠시 남긴다(sessionStorage — 탭을 닫으면 사라진다, 관리자 점검 1219 A-6).
 * 열쇠 = 앞글자 + 관리자 id + 표 + 예약 id, 로그아웃하면 지운다(session-keep.ts). 값 = { text: 적은 글, base: 그때 서버 메모 } —
 * 되살릴 때 서버 메모가 그 사이 바뀌었으면 알린다(채점 #269 권고 R1).
 */
interface MemoDraft {
  text: string;
  base: string;
}
function readMemoDraft(key: string): MemoDraft | null {
  const raw = readKeep(key);
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw) as Partial<MemoDraft>;
    return typeof v.text === 'string' && typeof v.base === 'string' ? { text: v.text, base: v.base } : null;
  } catch {
    return null;
  }
}
export const MEMO_TEXT = {
  kept: '적은 메모는 이 창에 남겨 두었습니다. 다시 로그인한 뒤 이 예약을 열면 되살아납니다(창을 닫으면 사라집니다).',
  notKept: '적은 메모를 이 기기에 남기지 못했습니다. 따로 적어 두세요.',
  restored: '저장하지 못했던 메모를 되살렸습니다. [메모 저장]을 눌러야 저장됩니다.',
  /** 되살린 글을 적은 뒤 다른 관리자가 서버 메모를 바꿨을 때 */
  /** 저장하지 않고 창을 닫음: 적던 글은 이 탭에 남는다 */
  left: '적던 메모를 저장하지 않았습니다. 그 예약을 다시 열면 이어 적을 수 있습니다(창을 닫으면 사라집니다).',
  /** 저장을 누른 순간 서버 메모가 화면이 아는 것과 다를 때 */
  clash: (server: string) => `그 사이 다른 관리자가 메모를 바꿨습니다. 아직 저장하지 않았습니다. 지금 저장된 메모: "${server || '(비어 있음)'}". 적은 글로 바꾸려면 [메모 저장]을 한 번 더 누르세요.`,
  changed: (server: string) => `그 사이 서버 메모가 바뀌었습니다. 지금 서버 메모: "${server || '(비어 있음)'}". [메모 저장]을 누르면 위 메모 칸의 글로 바뀝니다 — 서버 메모를 함께 옮겨 적을지 확인하세요.`,
} as const;


/** 화면 주소에서 조건 이름을 지운다(방문 기록을 늘리지 않음) */
export function dropParams(names: readonly string[]): void {
  const url = new URL(location.href);
  let changed = false;
  for (const n of names) {
    if (!url.searchParams.has(n)) continue;
    url.searchParams.delete(n);
    changed = true;
  }
  if (changed) history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

export function mountSubmissions(body: HTMLElement, ctx: AdminContext, config: SubmissionConfig): void {
  const params = new URLSearchParams(location.search);
  const initialStatus = params.get('status');
  const gate = config.gate;
  /** 칩 · 상태 단추에 보일 상태: 묶음이 있어야 보이는 상태(불참)는 서버 확인 뒤에 더한다(묶음 없는 DB 에서는 끝까지 없음) */
  let statuses: readonly Option[] = gate ? config.statuses.filter((s) => !gate.newStatuses.includes(s.value)) : config.statuses;
  /** 열린 창(상세 · 한꺼번에 표시)이 상태 목록이 바뀔 때 단추를 다시 그리게 — 창을 연 순간의 목록에 묶이지 않는다(PR #280 채점 R2) */
  const statusWatch = createStatusWatch(statuses);
  /** 내려받기 단추: 총괄 관리자는 처음부터(지금처럼), 센터 관리자는 서버가 허락하면(gate) */
  let canExport = ctx.isOwner;
  let status = statuses.some((s) => s.value === initialStatus) ? (initialStatus as string) : '';
  const filterValues: Record<string, string> = {};
  let rows: Submission[] = [];
  let loading = false;
  /** 목록 읽기 번호: 다시 읽기마다 올린다. 응답이 왔을 때 번호가 바뀌었으면(그 사이 거르기를 바꿈) 낡은 응답이라 버린다 */
  let gen = 0;
  const hide = config.hide;
  /** 숨김 칸이 DB 에 있는가: null 모름(있다고 보고 거른다) · true 있음 · false 없음(묶음 미적용 — 숨기기를 감추고 모두 보인다) */
  let hideReady: boolean | null = hide ? null : false;
  /** [숨긴 … 보기]를 켰는가(숨긴 줄만 본다) */
  let showHidden = false;
  const find = config.find;
  /** 글자로 찾은 목록: 서버에서 다 읽어 거른 줄이라 [더 보기]는 화면에서만 PAGE 건씩 더 보인다 */
  let searching = false;
  let shown = PAGE;
  const selects: HTMLSelectElement[] = [];

  // 목록 화면 차례(총괄 결정 D4): 단추 줄 → 거르기 줄(칩 · 고르기) → 건수 → 목록. 단추 줄은 CSV 내보내기(통합 관리자만)
  const newRow = h('div', { class: 'adm-toolbar', 'data-list-new': '' });
  const chips = h('div', { class: 'adm-chips', role: 'group', 'aria-label': '상태로 거르기', 'data-list-filter': '' });
  // 찾기 설정이 있으면 거르기 상자를 한 줄 전체 찾기 상자로(찾기 칸 · 기간 칸 · [찾기] · [조건 지우기] — 활동 로그 거르기 칸과 같은 꼴, .adm-find-box)
  const filterBox = h('div', { class: config.find ? 'adm-find-box' : 'adm-toolbar', 'data-list-filter': '' });
  const count = h('p', { class: 'adm-count', role: 'status' });
  // 글자로 찾을 때 읽은 줄이 상한에 닿았으면 건수 아래 한 줄(더 오래된 예약은 기간을 골라 찾게)
  const capNote = h('p', { class: 'adm-help adm-find-capped', role: 'status', 'data-find-capped': '', hidden: true });
  const list = h('ul', { class: 'adm-list' });
  const more = h('button', { type: 'button', class: 'adm-btn adm-more', hidden: true }, '더 보기');
  // [숨긴 … 보기] 줄(첫 목록을 읽은 뒤 — 칸이 있는지 알고 나서 보인다) · 숨긴 뒤 [되돌리기] 줄(건수 바로 위, 다음 숨기기 · 거르기 바꿀 때까지)
  const hideBar = h('div', { class: 'adm-toolbar', 'data-hide-bar': '', hidden: true });
  const undoBox = h('div', { class: 'adm-undo', role: 'status', 'data-hide-undo': '', hidden: true });
  const exportBtn = h('button', { type: 'button', class: 'adm-btn', onclick: () => void exportCsv() }, CSV_BUTTON);
  // 직접 넣기(예약함 — 묶음 IE): 단추 줄 맨 앞. 묶음 확인은 화면을 열 때 한 번(상세 창 고치기와 같이 쓴다)
  const editReady: Promise<string> | null = config.edit ? config.edit.ready(ctx) : null;
  const createNode = config.edit && editReady ? (config.edit.createButton?.(ctx, editReady, openNew) ?? null) : null;
  // 글자 찾기 카드에도 "관리자가 넣음"(다듬기 9차 2): 묶음이 있다고 확인된 뒤에만 그 칸을 더 읽는다(묶음 전 DB 에서 찾기가 깨지지 않게)
  let editCols = '';
  void editReady?.then((s) => {
    if (config.edit?.listColumns && (s === 'ready' || s === 'denied')) editCols = `,${config.edit.listColumns}`;
  });
  if (createNode) newRow.append(createNode);
  if (ctx.isOwner) newRow.append(exportBtn);
  if (createNode || ctx.isOwner) body.append(newRow);
  /** 설정(도구 줄 · 상세 덧붙임)이 부탁하는 일 */
  const api: SubmissionApi = {
    eventId: () => find?.eventId?.() ?? '',
    statuses: () => statuses,
    onStatuses: statusWatch.watch,
    reload: () => load(true),
    search: (text: string) => {
      if (!find?.setText) return;
      for (const d of document.querySelectorAll<HTMLDialogElement>('dialog.adm-dialog[open]')) d.close();
      find.setText(text);
      clearUndo();
      void load(true);
    },
  };
  const tools = config.tools?.(ctx, api) ?? null;
  body.append(chips, filterBox, ...(tools ? [tools.node] : []), hideBar, undoBox, count, capNote, list, more);
  /** 묶음 확인(gate): 늦거나 실패하면 지금처럼(센터 관리자 단추 없음 · 불참 없음) */
  const ready: Promise<ExportReadiness> = gate ? gate.ready(ctx) : Promise.resolve({ state: 'missing' });
  void ready.then((r) => {
    if (r.state !== 'ready' || !body.isConnected) return;
    statuses = config.statuses;
    if (!status && statuses.some((s) => s.value === initialStatus)) {
      status = initialStatus as string;
      void load(true);
    }
    renderChips();
    statusWatch.notify(statuses);
    if (r.allowed && !canExport) {
      canExport = true;
      newRow.append(exportBtn);
      chips.before(newRow);
    }
    // 여러 센터를 맡은 센터 관리자의 "맡은 센터 전체": 서버가 센터 없는 내려받기를 총괄에게만 허락한다(묶음 SX) — 센터를 고르면 단추가 생긴다고 알린다(Item 166)
    if (!r.allowed && !canExport && ctx.multi && !ctx.scope) {
      newRow.append(h('p', { class: 'adm-help', 'data-export-pick-center': '' }, EXPORT_PICK_CENTER_TEXT));
      chips.before(newRow);
    }
  });
  more.addEventListener('click', () => {
    if (searching) {
      shown += PAGE;
      // 새로 보일 줄의 카드 칸을 읽고 그린다(그 사이 거르기를 바꿨으면 버린다)
      const my = gen;
      more.disabled = true;
      void fillCards().then((error) => {
        if (my !== gen) return;
        more.disabled = false;
        if (error) {
          shown -= PAGE;
          toast(`목록을 더 불러오지 못했습니다. ${loadErrorText(error)}`, 'error');
          return;
        }
        renderList();
      });
      return;
    }
    void load(false);
  });

  /** 상태 이름(설정 statusLabel — 설명회 참석 예약의 완료는 "참석") */
  const statusName = (value: string, kind: string | null): string => config.statusLabel?.(value, kind) ?? labelOf(config.statuses, value);
  /** 상태 칩의 종류: 종류 고르기 칸 값, 없으면 설명회를 골랐을 때 'event', 아니면 모름(null) */
  const chipKind = (): string | null => filterValues.kind || (find?.eventId?.() ? 'event' : null);

  function renderChips(): void {
    clear(chips);
    for (const option of [{ value: '', label: '전체' }, ...statuses.map((s) => ({ value: s.value, label: statusName(s.value, chipKind()) }))]) {
      chips.append(
        h(
          'button',
          {
            type: 'button',
            class: 'adm-chip',
            'aria-pressed': String(status === option.value),
            onclick: () => {
              status = option.value;
              renderChips();
              clearUndo();
              void load(true);
            },
          },
          option.label,
        ),
      );
    }
  }

  async function setupFilters(): Promise<void> {
    const changed = () => {
      clearUndo();
      renderChips();
      syncMore();
      void load(true);
    };
    const parts = find?.mount(ctx, changed) ?? { head: [], tail: [] };
    filterBox.append(...parts.head);
    // 휴대폰(767px 이하)의 찾기 상자: 찾기 칸 · [오늘 방문 예정] 아래 칸(종류 · 설명회 · 기간 · [조건 지우기])은 접어 둔다 — 첫 카드가 첫 화면에 보이게(관리자 점검 1219 A-5).
    // 걸린 조건이 있으면 열어 두고 접힌 줄에 "걸림"을 보인다. 넓은 화면은 지금처럼 모두 펼친다.
    const narrow = !!find && typeof matchMedia === 'function' && !matchMedia('(min-width: 768px)').matches;
    const moreBox = narrow ? h('details', { class: 'adm-find-more', 'data-find-more': '' }) : null;
    const moreSummary = h('summary', { class: 'adm-find-more__summary' });
    const moreInner = h('div', { class: 'adm-find-more__inner' });
    const target: HTMLElement = moreInner;
    if (moreBox) {
      moreBox.append(moreSummary, moreInner);
      filterBox.append(moreBox);
    }
    function syncMore(): void {
      if (!moreBox) return;
      const on = Object.values(filterValues).some(Boolean) || !!find?.tailActive?.();
      moreSummary.textContent = on ? '종류 · 설명회 · 기간으로 거르기 (조건 걸림)' : '종류 · 설명회 · 기간으로 거르기';
      if (on) moreBox.open = true;
    }
    syncMore();
    const box = moreBox ? target : filterBox;
    const filters = await config.filters(ctx);
    for (const f of filters) {
      const id = uid('filter');
      const select = h(
        'select',
        {
          id,
          class: 'adm-input',
          'data-filter-column': f.column,
          onchange: (e: Event) => {
            filterValues[f.column] = (e.target as HTMLSelectElement).value;
            changed();
          },
        },
        h('option', { value: '' }, '전체'),
        f.options.map((o) => h('option', { value: o.value }, o.label)),
      );
      selects.push(select);
      box.append(h('div', { class: 'adm-filter' }, h('label', { for: id }, f.label), select));
    }
    box.append(...parts.tail);
    if (find) {
      // [조건 지우기]: 상태 칩 · 고르기 · 찾기 · 기간 · 설명회를 처음으로(숨긴 것 보기는 따로 — 그 줄의 칩).
      // 휴대폰에서도 접힌 칸 밖에 둔다(찾는 글자만 걸었을 때도 바로 지울 수 있게)
      filterBox.append(
        h(
          'div',
          { class: 'adm-filter adm-find-reset' },
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn',
              'data-find-reset': '',
              onclick: () => {
                status = '';
                renderChips();
                for (const key of Object.keys(filterValues)) filterValues[key] = '';
                for (const s of selects) s.value = '';
                find.reset();
                // 주소의 처음 조건(?status= · ?event=)도 지운다 — 새로고침 · 센터를 바꿔 화면을 다시 그릴 때 되살아나지 않게(PR #253 채점 권고 #2)
                dropParams(['status', 'event']);
                changed();
              },
            },
            find.resetText,
          ),
        ),
      );
    }
  }

  function renderHideBar(): void {
    if (!hide || hideReady === null) return;
    clear(hideBar);
    if (hideReady === false) {
      hideBar.append(h('p', { class: 'adm-help', 'data-hide-not-ready': '' }, hide.text.notReady));
    } else {
      hideBar.append(
        h(
          'button',
          {
            type: 'button',
            class: 'adm-chip',
            'aria-pressed': String(showHidden),
            'data-show-hidden': '',
            onclick: () => {
              showHidden = !showHidden;
              renderHideBar();
              clearUndo();
              void load(true);
            },
          },
          hide.text.showHidden,
        ),
      );
    }
    hideBar.hidden = false;
  }

  function clearUndo(): void {
    clear(undoBox);
    undoBox.hidden = true;
  }

  /** 숨긴(또는 다시 보인) 뒤 목록 위 한 줄: message + [되돌리기](row 가 있을 때). 되돌리기는 반대로 한 번 더 — 그 뒤에는 글만 */
  function showUndo(message: string, row: Submission | null, hidden: boolean, tone: 'ok' | 'error' = 'ok'): HTMLButtonElement | null {
    clear(undoBox);
    undoBox.dataset.tone = tone;
    undoBox.append(h('p', { class: 'adm-undo__text' }, message));
    let btn: HTMLButtonElement | null = null;
    if (row && hide) {
      const undoBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-hide-undo-btn': '' }, hide.text.undo);
      undoBtn.addEventListener('click', async () => {
        undoBtn.disabled = true;
        const result = await hide.run(row, ctx, !hidden);
        if (result.ok) {
          showUndo(result.message, null, !hidden);
        } else {
          showUndo(result.message, result.reload || result.notReady ? null : row, hidden, 'error');
          if (result.notReady) markHideMissing();
        }
        // 단추가 사라졌으므로 초점을 안내 줄로(화면 읽기 도구가 결과를 읽게)
        undoBox.tabIndex = -1;
        undoBox.focus();
        if (result.ok || result.reload || result.notReady) await load(true);
      });
      undoBox.append(undoBtn);
      btn = undoBtn;
    }
    undoBox.hidden = false;
    return btn;
  }

  /** 숨김 칸이 없는 DB 로 밝혀짐: 숨기기를 감추고, 숨긴 것 보기를 끄고, 안내 한 줄 */
  function markHideMissing(): void {
    hideReady = false;
    showHidden = false;
    renderHideBar();
  }

  /**
   * 목록 조회. hiddenView: 숨긴 줄만 읽나(기본은 지금 [숨긴 … 보기] 상태 — 내려받기는 확인 창을 띄운 때의 상태를 넘긴다).
   * 찾기 설정의 서버 조건(기간 · 설명회)까지 건다. 날짜가 틀리면 invalid, 조건을 만들다 읽기에 실패하면 error.
   */
  async function query(hiddenView = showHidden, select = config.select) {
    let q = ctx.supabase.from(config.table).select(select);
    if (ctx.scope) q = q.eq(config.centerColumn, ctx.scope);
    if (hide && hideReady !== false) q = hiddenView ? q.not(hide.column, 'is', null) : q.is(hide.column, null);
    if (status) q = q.eq('status', status);
    for (const [column, value] of Object.entries(filterValues)) if (value) q = q.eq(column, value);
    if (find) {
      const applied = await find.apply(q, ctx);
      if (!('q' in applied)) return applied;
      q = applied.q;
    }
    return { q: q.order('created_at', { ascending: false }) };
  }

  type Read = { rows: Submission[]; capped: boolean; error: null } | { rows: null; error: { message?: string; code?: string }; filtered: boolean } | { rows: null; invalid: string; error: null };

  /** 글자 찾기에 읽는 칸: listSelect + 숨김 칸(칸이 있는 DB) */
  const findSelect = (): string => (config.listSelect ? `${config.listSelect}${hide && hideReady !== false ? `,${hide.column}` : ''}${editCols}` : config.select);
  /** listSelect 로 읽은 줄(상세를 열 때 나머지 칸을 한 건 읽는다) */
  const partial = new WeakSet<Submission>();
  /** matchSelect 로만 읽은 줄(카드를 그리기 전에 listSelect 칸을 읽는다) */
  const bare = new WeakSet<Submission>();

  /**
   * 글자 찾기로 맞은 줄 가운데 화면에 보일 줄(앞 shown 건)이 1단계 칸만 있으면 그 줄들만 id 로 카드 칸을 읽어 바꾼다.
   * 그 사이 지워졌거나 범위 밖이 된 줄은 목록에서 뺀다. 오류면 그 오류(목록은 그대로).
   */
  async function fillCards(): Promise<{ message?: string; code?: string } | null> {
    const want = rows.slice(0, shown).filter((r) => bare.has(r));
    if (!want.length) return null;
    let q = ctx.supabase.from(config.table).select(findSelect()).in(
      'id',
      want.map((r) => r.id),
    );
    if (ctx.scope) q = q.eq(config.centerColumn, ctx.scope);
    const { data, error } = await q;
    if (error) return error;
    const got = new Map(((data ?? []) as unknown as Submission[]).map((r) => [r.id, r]));
    const next: Submission[] = [];
    for (const r of rows) {
      if (!bare.has(r) || !want.includes(r)) next.push(r);
      else {
        const full = got.get(r.id);
        if (!full) continue;
        partial.add(full);
        next.push(full);
      }
    }
    rows = next;
    return null;
  }

  /**
   * 조건에 맞는 줄을 limit 건까지 1000건씩 읽는다(글자 찾기 · 내려받기). limit + 1 건째까지 읽어 넘쳤는지 안다(정확히 limit 건이면 넘친 것이 아님).
   */
  async function readAll(hiddenView: boolean, limit: number, select = config.select): Promise<Read> {
    const filtered = !!hide && hideReady !== false;
    const built = await query(hiddenView, select);
    if ('invalid' in built) return { rows: null, invalid: built.invalid, error: null };
    if ('error' in built) return { rows: null, error: built.error, filtered: false };
    const all: Submission[] = [];
    for (let from = 0; from <= limit; from += 1000) {
      // 같은 조건을 쪽마다 다시 보낸다(range 는 offset · limit 을 덮어쓴다 — 조건을 만드는 읽기는 처음 한 번만)
      const { data, error } = await built.q.range(from, Math.min(from + 999, limit));
      if (error) return { rows: null, error, filtered };
      const got = (data ?? []) as unknown as Submission[];
      all.push(...got);
      if (got.length < 1000) break;
    }
    return { rows: all.slice(0, limit), capped: all.length > limit, error: null };
  }

  /** 목록 자리 오류: 읽기 실패면 [다시 시도](errorRow), 날짜 조건이 틀린 글(retry 없음)은 글만 */
  function showListError(text: string, retry = true): void {
    count.textContent = '';
    capNote.hidden = true;
    list.replaceChildren(retry ? errorRow(text, () => void load(true)) : h('li', {}, notice(text, 'error')));
    more.hidden = true;
  }

  async function load(reset: boolean): Promise<void> {
    // [더 보기]는 읽는 중이면 무시, 다시 읽기(거르기 바꿈 · 숨긴 뒤)는 앞선 읽기를 낡은 것으로 돌리고 새로 읽는다
    if (loading && !reset) return;
    const my = ++gen;
    loading = true;
    more.disabled = true;
    const text = find?.text() ?? '';
    if (reset) {
      rows = [];
      shown = PAGE;
      clear(list);
      capNote.hidden = true;
      more.hidden = true;
      count.textContent = text && find ? find.searchingText : '불러오는 중…';
    }
    // 이 읽기가 숨김 칸으로 걸렀는가(응답을 기다리는 사이 내려받기가 먼저 칸 없음을 알아내도 이 읽기는 칸 없이 다시 읽는다)
    const filtered = !!hide && hideReady !== false;
    if (text && find) {
      // 글자 찾기: 서버 조건에 맞는 줄을 상한까지 읽어 브라우저에서 거른다(찾는 글은 요청에 싣지 않는다)
      const read = await readAll(showHidden, find.limit, config.matchSelect ?? findSelect());
      if (my !== gen) return;
      if (read.error && 'filtered' in read && read.filtered && hide?.isMissing(read.error)) {
        if (hideReady !== false) markHideMissing();
        return load(true);
      }
      const done = () => {
        loading = false;
        more.disabled = false;
      };
      if (read.error || !read.rows) {
        done();
        if (read.error) return showListError(`목록을 불러오지 못했습니다. ${loadErrorText(read.error)}`);
        return showListError('invalid' in read ? read.invalid : '목록을 불러오지 못했습니다.', !('invalid' in read));
      }
      if (hide && hideReady === null) {
        hideReady = true;
        renderHideBar();
      }
      searching = true;
      rows = read.rows.filter((r) => find.match(r, text));
      if (config.matchSelect) for (const r of rows) bare.add(r);
      else if (config.listSelect) for (const r of rows) partial.add(r);
      const fillError = await fillCards();
      if (my !== gen) return;
      done();
      if (fillError) return showListError(`목록을 불러오지 못했습니다. ${loadErrorText(fillError)}`);
      capNote.textContent = find.cappedText(find.limit);
      capNote.hidden = !read.capped;
      renderList();
      afterLoad(my);
      tools?.sync();
      return;
    }
    searching = false;
    // 상태로 거른 목록에서 상태를 바꾼 줄은 서버 목록에서 이미 빠졌다 — 그만큼 앞에서 읽어야 [더 보기]가 줄을 건너뛰지 않는다
    const from = rows.length - leftFilter();
    const built = await query();
    if (my !== gen) return;
    if (!('q' in built)) {
      loading = false;
      more.disabled = false;
      return 'invalid' in built ? showListError(built.invalid, false) : showListError(`목록을 불러오지 못했습니다. ${loadErrorText(built.error)}`);
    }
    const { data, error } = await built.q.range(from, from + PAGE - 1);
    if (my !== gen) return;
    loading = false;
    more.disabled = false;
    if (error && filtered && hide?.isMissing(error)) {
      // 묶음 미적용 DB: 숨김 칸 없이 다시 읽는다(모든 줄이 보인다)
      if (hideReady !== false) markHideMissing();
      return load(true);
    }
    if (error) return showListError(`목록을 불러오지 못했습니다. ${loadErrorText(error)}`);
    if (hide && hideReady === null) {
      hideReady = true;
      renderHideBar();
    }
    const page = (data ?? []) as unknown as Submission[];
    rows = rows.concat(page);
    more.hidden = page.length < PAGE;
    renderList();
    afterLoad(my);
    if (reset) tools?.sync();
  }

  /** 목록을 그린 뒤 덧붙일 것(설정 afterLoad)을 읽어, 바뀌었으면 다시 그린다(그 사이 거르기를 바꿨으면 버린다) */
  function afterLoad(my: number): void {
    if (!config.afterLoad) return;
    const visible = searching ? rows.slice(0, shown) : rows;
    void config.afterLoad(visible, ctx).then((changed) => {
      if (changed && my === gen) renderList();
    });
  }

  /** 상태로 거른 목록에서 그 상태가 아니게 된 줄 수. 줄은 잘못 눌렀을 때 되돌리기 쉽게 자리에 남기고 건수만 바로 줄인다(다시 읽으면 빠진다) */
  const leftFilter = (): number => (status ? rows.filter((r) => r.status !== status).length : 0);

  const isHidden = (row: Submission): boolean => !!hide && row[hide.column] != null;

  function renderList(): void {
    clear(list);
    if (rows.length === 0) {
      more.hidden = true;
      const filtered = status !== '' || Object.values(filterValues).some(Boolean) || !!find?.active();
      const noun = showHidden ? `숨긴 ${config.noun}` : config.noun;
      const empty = emptyText(noun, filtered);
      // 빈 목록이면 건수 줄(role=status)은 눈에는 비우고(admin-same "빈 목록 건수 줄") 화면 읽기용 짧은 글만 — "찾는 중…" 뒤 결과가 읽히게(PR #253 채점 권고 #3)
      count.replaceChildren(h('span', { class: 'sr-only', 'data-empty-status': '' }, emptyTitle(noun, filtered)));
      list.append(h('li', {}, emptyBox(emptyTitle(noun, filtered), filtered || showHidden || !config.emptyNext ? empty : `${empty} ${config.emptyNext}`)));
      return;
    }
    // 글자로 찾은 목록은 다 읽은 줄이라 총 건수를 알고, [더 보기]는 화면에서 PAGE 건씩
    const visible = searching ? rows.slice(0, shown) : rows;
    if (searching) more.hidden = rows.length <= shown;
    const left = leftFilter();
    const n = rows.length - left;
    const total = showHidden && hide ? hide.text.count(n, !searching && !more.hidden) : `${n}건${searching || more.hidden ? '' : ' (더 있음)'}`;
    count.textContent = left ? `${total} · 상태를 바꾼 ${left}건은 다시 열면 목록에서 빠집니다.` : total;
    for (const row of visible) list.append(renderCard(row));
  }

  /** 상태 꼬리표 — 목록 카드와 상세 창이 같은 모양(총괄 결정 D2) */
  function statusBadge(value: string, kind: string | null): HTMLElement {
    const tone = config.statusTone?.[value];
    return h('span', { class: `adm-badge${tone ? ` ${tone}` : ''}`, 'data-status-badge': value }, statusName(value, kind));
  }
  const kindOf = (row: Submission): string | null => (typeof row.kind === 'string' ? row.kind : null);

  function renderCard(row: Submission): HTMLElement {
    const view = config.card(row);
    return h(
      'li',
      {},
      h(
        'button',
        {
          type: 'button',
          class: `adm-card adm-card--button${row.status === 'new' ? ' adm-card--new' : ''}`,
          'aria-haspopup': 'dialog',
          'data-row-id': row.id,
          // 상세를 한 번 다 읽은 줄은 목록 안 줄이 바뀌어 있다 — id 로 지금 줄을 찾는다
          onclick: () => void openDetail(rows.find((r) => r.id === row.id) ?? row),
        },
        // 꼬리표 줄을 제목 위에(총괄 결정 D1 — 모든 목록 카드 같은 차례)
        h(
          'span',
          { class: 'adm-badges' },
          statusBadge(row.status, kindOf(row)),
          isHidden(row) ? h('span', { class: 'adm-badge', 'data-hidden-badge': '' }, hide?.text.badge ?? '') : null,
          ctx.scope ? null : h('span', { class: 'adm-badge' }, ctx.centerName(config.centerOf(row))),
          view.badges.map((b) => h('span', { class: 'adm-badge adm-badge--soft' }, b)),
        ),
        h('span', { class: 'adm-card__title' }, `${row.student_name} · ${view.subtitle}`),
        h('span', { class: 'adm-card__meta' }, maskPhone(row.parent_phone)),
        view.meta.filter(Boolean).map((m) => h('span', { class: 'adm-card__meta' }, m)),
      ),
    );
  }

  /** 상세 한 건을 읽는 중인가(그 사이 다시 누르면 무시 — 창이 겹쳐 열리지 않게, PR #253 채점 권고 #2) */
  let opening = false;

  /** 한 줄을 select 칸으로 다시 읽는다(없으면 null — 지워졌거나 볼 수 없음) */
  async function readRow(id: string): Promise<{ row: Submission | null; error: { message?: string; code?: string } | null }> {
    let q = ctx.supabase.from(config.table).select(config.select).eq('id', id);
    if (ctx.scope) q = q.eq(config.centerColumn, ctx.scope);
    const { data, error } = await q.limit(1);
    if (error) return { row: null, error };
    return { row: ((data ?? []) as unknown as Submission[])[0] ?? null, error: null };
  }

  /** 직접 넣은 뒤: 목록을 처음부터 다시 읽고 새 줄 상세를 연다(상태를 바로 고르게) */
  async function openNew(id: string, message: string): Promise<void> {
    await load(true);
    const { row } = await readRow(id);
    if (row) showDetail(row, message);
    else toast(message);
  }

  /** 상세 열기: 글자 찾기로 읽은 줄(listSelect 칸만)이면 그 한 건의 나머지 칸을 읽은 뒤 연다 */
  async function openDetail(row: Submission): Promise<void> {
    if (!partial.has(row)) return showDetail(row);
    if (opening) return;
    opening = true;
    // 읽는 사이 거르기를 바꿨으면(조건 지우기 · 다시 찾기 — 목록 번호가 바뀜) 옛 상세 창을 새 목록 위에 열지 않는다
    const my = gen;
    const { row: full, error } = await readRow(row.id);
    opening = false;
    if (my !== gen) return;
    if (error) {
      toast(`${config.noun}${eulReul(config.noun)} 열지 못했습니다. ${loadErrorText(error)}`, 'error');
      return;
    }
    if (!full) {
      toast(`이미 지워졌거나 볼 수 없는 ${config.noun}입니다.`, 'error');
      await load(true);
      return;
    }
    // 목록의 같은 줄을 다 읽은 줄로 바꾼다(상태 · 메모를 고치면 이 줄이 바뀐다)
    const at = rows.indexOf(row);
    if (at >= 0) rows[at] = full;
    showDetail(full);
  }

  /** notice: 창 맨 위 한 줄(고친 뒤 · 넣은 뒤 결과 — 알림 띠는 창 뒤라 보이지 않는다) */
  function showDetail(row: Submission, notice?: string): void {
    const titleId = uid('dlg');
    const dialog = h('dialog', { class: 'adm-dialog', 'aria-labelledby': titleId });
    const tel = telHref(row.parent_phone);

    const statusGroup = h('div', { class: 'adm-chips', role: 'group', 'aria-labelledby': `${titleId}-st` });
    const statusNow = h('p', { class: 'adm-badges', 'data-detail-status': '' });
    // 서버가 상태 바꾸기를 거절한 글: 상태 단추 바로 아래(알림 띠는 열린 창 뒤에 깔려 보이지 않는다 — PR #149 후속, 메모 저장과 같은 방식)
    const statusError = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-status-error': '' });
    // 바꾼 결과도 창 안에(알림 띠는 창 뒤라 보이지도 읽히지도 않는다)
    const statusDone = h('p', { class: 'adm-help', role: 'status', hidden: true, 'data-status-done': '' });
    // 잘못 누른 상태를 바로 되돌리는 단추(관리자 화면 걷기 12-23 2-6 — 숨기기 · 한꺼번에 불참의 [되돌리기]와 같은 꼴). 되돌린 뒤에는 글만(한 번)
    const statusUndo = h('button', { type: 'button', class: 'adm-btn adm-btn--small', hidden: true, 'data-status-undo': '' }, '되돌리기');
    let undoTo: string | null = null;
    statusUndo.addEventListener('click', () => {
      if (undoTo !== null) void changeStatus(undoTo, true);
    });
    // 그 사이 다른 관리자가 상태를 바꿨을 때: 덮어쓰지 않고 알린 뒤 고르게 한다(PR #337 채점)
    const statusAsk = h('div', { class: 'adm-undo', role: 'group', 'aria-label': '다른 관리자가 바꾼 상태', hidden: true, 'data-status-ask': '' });
    // 창을 연 뒤에 생긴 상태 단추(불참)를 화면 읽기에 알리는 줄 — 처음부터 빈 채로 두어야 읽힌다. 눈에는 숨김(자리 · 모양 그대로), 초점은 옮기지 않는다(PR #281 채점 R1)
    const statusLate = h('p', { class: 'sr-only', role: 'status', 'data-status-late': '' });
    /** 창 맨 위 결과 한 줄(고친 뒤 · 넣은 뒤). 상태 바꾸기 · 메모 저장을 누르면 지운다 */
    const detailNotice = notice ? h('p', { class: 'adm-help', role: 'status', 'data-detail-notice': '' }, notice) : null;
    /** 지금 상태 단추에 그린 상태 값(늦게 생긴 것을 가리려고) */
    let drawn: string[] = [];
    const renderStatus = () => {
      drawn = statuses.map((s) => s.value);
      statusNow.replaceChildren(statusBadge(row.status, kindOf(row)));
      clear(statusGroup);
      for (const option of statuses) {
        statusGroup.append(
          h(
            'button',
            {
              type: 'button',
              class: 'adm-chip',
              'aria-pressed': String(row.status === option.value),
              onclick: () => void changeStatus(option.value),
            },
            statusName(option.value, kindOf(row)),
          ),
        );
      }
    };

    /** 상태 바꾸기는 하나씩 차례로: 앞 응답을 기다리는 사이 누른 것은 앞 것이 끝난 뒤 그때의 상태에서 보낸다(제가 방금 바꾼 것을 남이 바꾼 것으로 보지 않게) */
    let statusQueue: Promise<void> = Promise.resolve();
    /** 고르기 상자가 뜨면 올린다 — 그 전에 눌러 기다리던 것은 버린다(바뀐 상태를 모르고 누른 것) */
    let statusTurn = 0;
    function changeStatus(value: string, undoing = false): Promise<void> {
      const turn = statusTurn;
      statusQueue = statusQueue.then(() => (turn !== statusTurn || (undoing && undoTo !== value) ? undefined : runStatus(value, undoing))).catch(() => undefined);
      return statusQueue;
    }
    const focusNow = () => statusGroup.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    const clearUndoTo = () => {
      statusUndo.hidden = true;
      undoTo = null;
    };

    /** 서버의 지금 상태(now)로 화면을 맞추고, 바꾸려던 상태로 바꿀지 고르게 한다 */
    function askOverwrite(now: string, value: string, undoing: boolean): void {
      statusTurn += 1;
      clearUndoTo();
      row.status = now;
      renderStatus();
      renderList();
      const nowLabel = statusName(now, kindOf(row));
      const label = statusName(value, kindOf(row));
      if (now === value) {
        statusAsk.hidden = true;
        statusDone.textContent = STATUS_CHANGE_TEXT.same(nowLabel);
        statusDone.hidden = false;
        focusNow();
        return;
      }
      const text = h('p', { class: 'adm-undo__text', role: 'alert', tabindex: '-1' }, STATUS_CHANGE_TEXT.changed(nowLabel, label));
      const go = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-status-overwrite': '' }, STATUS_CHANGE_TEXT.overwrite(label));
      const keep = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-status-keep': '' }, STATUS_CHANGE_TEXT.keep(nowLabel));
      go.addEventListener('click', () => {
        if (undoing) undoTo = value;
        void changeStatus(value, undoing);
      });
      keep.addEventListener('click', () => {
        statusTurn += 1;
        statusAsk.hidden = true;
        statusDone.textContent = STATUS_CHANGE_TEXT.kept(nowLabel);
        statusDone.hidden = false;
        focusNow();
      });
      statusAsk.replaceChildren(text, go, keep);
      statusAsk.hidden = false;
      revealBox(statusAsk);
      text.focus({ preventScroll: true });
    }

    async function runStatus(value: string, undoing: boolean): Promise<void> {
      if (value === row.status) return;
      const doneBefore = statusDone.hidden ? null : statusDone.textContent;
      // 새 동작을 하면 창 위쪽의 앞 일 알림("…고쳤습니다")을 지운다(관리자 점검 draft-final-1221c G3)
      detailNotice?.remove();
      statusError.hidden = true;
      statusDone.hidden = true;
      // 고친 줄 수를 본다(관리자 점검 1220 나-1): 그 사이 지워진 예약이면 "바꿨습니다" 대신 숨기기 · 지우기와 같은 글로 알리고 목록을 다시 읽는다
      // 화면이 아는 상태 그대로일 때만 바꾼다 — 그 사이 다른 관리자가 바꿨으면 고르게 한다
      const outcome = await changeStatusChecked(ctx.supabase, config.table, row.id, value, row.status);
      if (outcome.kind === 'changed') return askOverwrite(outcome.now, value, undoing);
      if (outcome.kind !== 'done') {
        // 상태는 그대로다: 앞서 바꾼 글("바꾸기 전 …")과 [되돌리기]를 다시 보인다(지워진 예약이면 되돌릴 것이 없다)
        if (outcome.kind === 'gone') clearUndoTo();
        else if (doneBefore) {
          statusDone.textContent = doneBefore;
          statusDone.hidden = false;
        }
        // 0줄: 지워진 예약과 권한이 거두어진 것을 가린다(권한이 없으면 목록을 다시 읽어도 빈 목록이라 그대로 둔다)
        const lost = outcome.kind === 'error' ? null : await accessLostText(ctx.supabase, typeof row.center_id === 'string' ? row.center_id : null);
        statusError.textContent = lost ?? (outcome.kind === 'error' ? errorText(outcome.error) : STATUS_CHANGE_TEXT[outcome.kind]);
        statusError.hidden = false;
        revealBox(statusError);
        if (outcome.kind !== 'error' && !lost) void load(true);
        return;
      }
      const from = row.status;
      row.status = value;
      // 단추를 새로 그리면 방금 누른 단추가 사라진다 — 초점이 거기 있었으면 새 단추로(키보드 · 화면 읽기가 창 맨 위로 튕기지 않게)
      const had = statusGroup.contains(document.activeElement);
      renderStatus();
      if (had) focusNow();
      renderList();
      const label = statusName(value, kindOf(row));
      const fromLabel = statusName(from, kindOf(row));
      // 바꾸기 전 상태를 글에 남긴다 — 잘못 누르면 무엇이었는지 화면에서 보인다
      statusDone.textContent = undoing ? `되돌렸습니다. 상태를 "${label}"${euroRo(label)} 바꿨습니다.` : `상태를 "${label}"${euroRo(label)} 바꿨습니다(바꾸기 전: "${fromLabel}").`;
      statusDone.hidden = false;
      statusAsk.hidden = true;
      if (!undoing) {
        undoTo = from;
        statusUndo.setAttribute('aria-label', `"${fromLabel}"${euroRo(fromLabel)} 되돌리기`);
        statusUndo.hidden = false;
      } else {
        // 되돌리기 단추가 사라지므로 초점은 지금 상태 단추로
        clearUndoTo();
        focusNow();
      }
      // 설명회 자리(취소 · 불참으로 남음 · 되살려 참) — 응답이 늦어 그 사이 다른 상태를 눌렀으면 붙이지 않는다
      // (기다리지 않는다 — 자리 읽기가 느려도 다음 상태 단추가 바로 보내지게)
      const said = statusDone.textContent;
      void config.statusChanged?.(row, from, ctx).then((extra) => {
        if (extra && row.status === value && statusDone.textContent === said) statusDone.textContent = `${said} ${extra}`;
      });
    }

    let memoBlock: HTMLElement | null = null;
    /** 저장하지 않은 메모가 이 탭에 남아 있는가(창을 닫을 때 알린다) */
    let memoLeft: () => boolean = () => false;
    const memoColumn = config.memoColumn;
    if (memoColumn) {
      const id = uid('memo');
      const area = h('textarea', { id, class: 'adm-input adm-textarea', rows: 4 });
      area.value = typeof row[memoColumn] === 'string' ? (row[memoColumn] as string) : '';
      // 저장하지 못한 메모(로그인 만료 · 끊김)를 이 창(탭)에 남겨 두었으면 되살린다(관리자 점검 1219 A-6 — 탭을 닫으면 사라지는 보관함)
      const draftKey = `${MEMO_DRAFT}${ctx.admin.id}.${config.table}.${row.id}`;
      const draft = readMemoDraft(draftKey);
      const server = area.value;
      const restored =
        draft && draft.text !== server
          ? h(
              'div',
              { 'data-memo-restored': '' },
              h('p', { class: 'adm-help', role: 'status' }, MEMO_TEXT.restored),
              draft.base !== server ? h('p', { class: 'adm-lock-note', role: 'note', 'data-memo-changed': '' }, MEMO_TEXT.changed(server)) : null,
            )
          : null;
      if (restored && draft) area.value = draft.text;
      const save = h('button', { type: 'button', class: 'adm-btn' }, '메모 저장');
      // 서버가 거절한 글: [메모 저장] 바로 아래(단추 가까이 — 총괄 결정 2026-12-15, 4초 뒤 사라지는 알림 띠 대신)
      const memoError = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-memo-error': '' });
      const memoDone = h('p', { class: 'adm-help', role: 'status', hidden: true, 'data-memo-done': '' });
      /** 적던 글을 저장하기 전에 처음 본 서버 메모 — 겹쳤다고 알린 뒤 창을 닫아도 남겨, 다시 열 때 남이 적은 메모를 또 보여 준다(PR 393 채점 권고 1) */
      let seen = draft?.base ?? server;
      /** 화면이 아는 서버 메모 */
      const known = (): string => (typeof row[memoColumn] === 'string' ? (row[memoColumn] as string) : '');
      // 적는 동안 이 탭에 남긴다 — 저장하지 않고 창을 닫거나 [고친 내용 저장]으로 창이 새로 열려도 말없이 사라지지 않게(하루 따라가기 1225)
      const keep = (): boolean => writeKeep(draftKey, area.value.trim() === known().trim() ? null : JSON.stringify({ text: area.value, base: seen } satisfies MemoDraft));
      area.addEventListener('input', () => void keep());
      memoLeft = () => area.value.trim() !== known().trim();
      const failMemo = (text: string): void => {
        save.disabled = false;
        memoError.textContent = text;
        memoError.hidden = false;
        revealBox(memoError);
      };
      const failKept = (text: string): void => failMemo(`${text} ${keep() ? MEMO_TEXT.kept : MEMO_TEXT.notKept}`);
      save.addEventListener('click', async () => {
        detailNotice?.remove();
        memoError.hidden = true;
        memoDone.hidden = true;
        save.disabled = true;
        const value = area.value.trim() || null;
        const center = typeof row.center_id === 'string' ? row.center_id : null;
        // 저장 직전에 서버 메모를 읽어 견준다(메모 글을 고치기 조건 — 요청 주소 — 에 싣지 않는다)
        const now = await ctx.supabase.from(config.table).select(`id,${memoColumn}`).eq('id', row.id).maybeSingle();
        if (now.error) return failKept(errorText(now.error));
        if (!now.data) return failKept((await accessLostText(ctx.supabase, center)) ?? STATUS_CHANGE_TEXT.gone);
        const serverNow = (now.data as unknown as Record<string, unknown>)[memoColumn];
        const serverText = typeof serverNow === 'string' ? serverNow : '';
        if (serverText !== known() && serverText !== (value ?? '')) {
          row[memoColumn] = serverText || null;
          keep();
          return failMemo(MEMO_TEXT.clash(serverText));
        }
        const { data, error } = await ctx.supabase.from(config.table).update({ [memoColumn]: value }).eq('id', row.id).select('id');
        if (error) return failKept(errorText(error));
        if (data?.length === 0) return failKept((await accessLostText(ctx.supabase, center)) ?? STATUS_CHANGE_TEXT.gone);
        save.disabled = false;
        writeKeep(draftKey, null);
        restored?.remove();
        row[memoColumn] = value;
        seen = value ?? '';
        memoDone.textContent = '메모를 저장했습니다.';
        memoDone.hidden = false;
      });
      memoBlock = h(
        'div',
        { class: 'adm-field' },
        // 비우면 null 로 저장(아래 메모 저장) — (선택)(총괄 결정 D3)
        h('label', { for: id }, '관리자 메모', h('span', { class: 'adm-req' }, ' (선택)')),
        area,
        h('p', { class: 'adm-help' }, '방문자에게는 보이지 않습니다.'),
        restored,
        save,
        memoError,
        memoDone,
      );
    }

    /** 고친 뒤: 그 줄을 다시 읽어 목록 줄을 바꾸고 상세를 새로 연다(창 맨 위에 결과 글) */
    const refresh = async (message: string): Promise<void> => {
      const { row: full } = await readRow(row.id);
      if (!full) {
        dialog.close();
        toast(message);
        await load(true);
        return;
      }
      const at = rows.findIndex((r) => r.id === row.id);
      if (at >= 0) rows[at] = full;
      renderList();
      reopening = true;
      dialog.close();
      showDetail(full, message);
    };
    const editNode = config.edit && editReady ? config.edit.block(row, ctx, editReady, refresh) : null;

    /** 고친 뒤 같은 예약을 새로 여는 중(적던 메모는 새 창에 되살아난다) */
    let reopening = false;
    /** 창을 닫은 까닭: 지움(건수 줄로 초점) · 숨김(되돌리기 단추로 초점) */
    let removed = false;
    let hiddenUndo: HTMLButtonElement | null = null;
    /** 숨기기 · 완전 삭제 단추: 한쪽 응답을 기다리는 동안 둘 다 잠근다. dead 는 실패 뒤 꺼 둔 채로 두는 단추(이미 지워짐 · 숨김 칸 없음) */
    let hideBtn: HTMLButtonElement | null = null;
    let removeBtn: HTMLButtonElement | null = null;
    let hideDead = false;
    let removeDead = false;
    const lockActions = (on: boolean): void => {
      if (hideBtn) hideBtn.disabled = on || hideDead;
      if (removeBtn) removeBtn.disabled = on || removeDead;
    };
    /** 실패 글: 창이 열려 있으면 단추 바로 아래, 응답을 기다리는 사이 창을 닫았으면 목록 위 안내 줄(창 안 글은 닫으면 사라진다) */
    const showFailure = (box: HTMLElement, message: string): void => {
      if (dialog.open) {
        box.textContent = message;
        box.hidden = false;
        revealBox(box);
      } else {
        showUndo(message, null, false, 'error');
      }
    };

    /** 맨 아래 [숨기기] · [다시 보이기](합격 실적의 [숨기기]와 같은 보통 단추 — 관리자 화면끼리 같은 글자 단추는 같은 모양): 누르면 바로 → 창 닫고 목록 위에 [되돌리기] · 목록 · 건수 다시 읽기. 실패 글은 단추 바로 아래(창을 먼저 닫았으면 목록 위). 응답을 기다리는 동안 [완전 삭제]도 잠근다 */
    function hideBlock(): HTMLElement | null {
      if (!hide || hideReady === false || !hide.can(row, ctx)) return null;
      const wasHidden = isHidden(row);
      const hideError = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-hide-error': '' });
      const btn = h('button', { type: 'button', class: 'adm-btn', 'data-hide-row': '' }, wasHidden ? hide.text.unhide : hide.text.hide);
      hideBtn = btn;
      btn.addEventListener('click', async () => {
        hideError.hidden = true;
        lockActions(true);
        const result = await hide.run(row, ctx, !wasHidden);
        if (result.ok) {
          // 응답이 늦게 와 그 사이 창을 닫았으면 초점은 건드리지 않는다(되돌리기 줄은 보인다)
          const undo = showUndo(result.message, row, !wasHidden);
          const wasOpen = dialog.open;
          if (wasOpen) {
            hiddenUndo = undo;
            dialog.close();
          }
          await load(true);
          // 닫힘 이벤트(초점 옮김)와 목록 응답의 차례는 정해져 있지 않다 — 다시 그린 뒤에도 [되돌리기]에 초점을 둔다
          if (wasOpen && undo?.isConnected) undo.focus();
          return;
        }
        hideDead = result.reload === true || result.notReady === true;
        lockActions(false);
        showFailure(hideError, result.message);
        if (result.notReady) {
          markHideMissing();
          void load(true);
        } else if (result.reload) void load(true);
      });
      return h(
        'div',
        { class: 'adm-detail__remove', 'data-hide-block': '' },
        wasHidden ? null : h('p', { class: 'adm-help' }, hide.text.help),
        btn,
        hideError,
      );
    }

    /** 맨 아래 작은 [완전 삭제]: 확인 창 → 지우기 → 창 닫고 목록 · 건수 다시 읽기. 실패 글은 단추 바로 아래(창을 먼저 닫았으면 목록 위). 응답을 기다리는 동안 [숨기기]도 잠근다 */
    function removeBlock(): HTMLElement | null {
      const remove = config.remove;
      if (!remove || !remove.can(row, ctx)) return null;
      const removeError = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-delete-error': '' });
      const btn = h('button', { type: 'button', class: 'adm-btn adm-btn--small adm-btn--danger', 'data-delete-row': '' }, remove.label);
      removeBtn = btn;
      btn.addEventListener('click', async () => {
        removeError.hidden = true;
        if (!window.confirm(remove.confirm(row))) return;
        lockActions(true);
        const result = await remove.run(row, ctx);
        if (result.ok) {
          // 응답이 늦어 그 사이 창을 닫았으면 초점은 건드리지 않는다
          const wasOpen = dialog.open;
          removed = wasOpen;
          dialog.close();
          toast(result.message);
          await load(true);
          // 닫힘 이벤트와 목록 응답의 차례는 정해져 있지 않다 — 다시 그린 뒤에도 건수 줄에 초점을 둔다
          if (wasOpen) {
            count.tabIndex = -1;
            count.focus();
          }
          return;
        }
        // 이미 지워진 줄이면 단추를 끈 채로 두고 뒤 목록을 다시 읽는다(창은 열어 둬 글을 읽게)
        removeDead = result.reload === true;
        lockActions(false);
        showFailure(removeError, result.message);
        if (result.reload) void load(true);
      });
      return h('div', { class: 'adm-detail__remove', 'data-delete-block': '' }, remove.help ? h('p', { class: 'adm-help' }, remove.help) : null, btn, removeError);
    }

    /** [예약 내용 고치기]에서 고친 칸을 저장하지 않았으면 닫기 전에 묻는다(× · Esc) */
    const editDirty = (): boolean => !!dialog.querySelector('[data-edit-form][data-dirty]');
    const mayClose = (): boolean => !editDirty() || window.confirm('고친 예약 내용을 버리고 닫을까요? 저장하지 않았습니다.');
    const tryClose = (): void => {
      if (mayClose()) dialog.close();
    };
    dialog.addEventListener('cancel', (e) => {
      if (!mayClose()) e.preventDefault();
    });
    const stopGuard = guardLeave(editDirty);
    dialog.append(
      h(
        'div',
        { class: 'adm-dialog__head' },
        h('h2', { id: titleId, class: 'adm-dialog__title' }, `${row.student_name} ${config.noun}`),
        h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': '닫기', onclick: () => tryClose() }, '×'),
      ),
      h(
        'div',
        { class: 'adm-detail' },
        detailNotice,
        statusNow,
        tel
          ? h('a', { class: 'adm-btn adm-btn--primary adm-btn--block adm-call', href: tel }, `전화 걸기 ${formatPhone(row.parent_phone)}`)
          : h('p', { class: 'adm-notice' }, `연락처: ${row.parent_phone || '—'}`),
        h('p', { class: 'adm-detail__label', id: `${titleId}-st` }, '상태 (누르면 바로 저장)'),
        statusGroup,
        statusLate,
        statusError,
        statusDone,
        statusUndo,
        statusAsk,
        config.detailExtra?.(row, ctx, api) ?? null,
        h(
          'dl',
          { class: 'adm-dl' },
          config.details(row, ctx).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v || '—')]),
        ),
        editNode,
        memoBlock,
        hideBlock(),
        removeBlock(),
      ),
    );
    renderStatus();
    // 묶음 확인 답이 창을 연 뒤에 오면(느린 회선) 상태 단추를 다시 그린다 — 불참이 빠진 채 남지 않는다
    const unwatch = statusWatch.watch(() => {
      const before = drawn;
      renderStatus();
      const added = statuses.filter((s) => !before.includes(s.value));
      if (added.length) statusLate.textContent = lateStatusText(added.map((s) => statusName(s.value, kindOf(row))));
    });

    dialog.addEventListener('close', () => {
      unwatch();
      stopGuard();
      dialog.remove();
      if (!removed && !hiddenUndo && !reopening && memoLeft()) toast(MEMO_TEXT.left);
      // 지운 줄: 카드가 곧 사라지므로 건수 줄로 초점을 돌려준다(목록을 다시 그린 뒤에도 남는 곳)
      if (removed) {
        count.tabIndex = -1;
        count.focus();
        return;
      }
      // 숨긴 줄: 카드가 곧 사라지므로 목록 위 [되돌리기]로 초점을 준다
      if (hiddenUndo?.isConnected) {
        hiddenUndo.focus();
        return;
      }
      // 상태를 바꾸면 목록이 다시 그려져 연 카드가 바뀐다 — 같은 줄의 새 카드로 초점을 돌려준다(없으면 건수 줄)
      const back = list.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(row.id)}"]`);
      if (back) back.focus();
      else if (!document.activeElement || document.activeElement === document.body) {
        count.tabIndex = -1;
        count.focus();
      }
    });
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * 엑셀용 파일 내려받기(통합 관리자 · 서버가 허락한 센터 관리자 — 자기 센터 범위 그대로). [숨긴 … 보기]를 켰으면 확인 창 · 파일 이름에 "숨긴 …"(-hidden)을 보인다.
   * 기록이 남는 DB(gate)면 파일을 주기 전에 기록 한 줄 — 실패하면 파일을 주지 않는다(함수가 없는 DB 의 총괄 관리자만 지금처럼 기록 없이).
   * 첫 목록이 뜨기 전(숨김 칸이 있는지 모름)에 눌러 칸 없는 DB(묶음 미적용)의 오류가 오면 칸 없이 처음부터 다시 읽는다.
   */
  async function exportCsv(): Promise<void> {
    if (!canExport) return;
    const where = ctx.scope ? ctx.centerName(ctx.scope) : '5개 센터 전체';
    const hiddenOnly = !!hide && hideReady !== false && showHidden;
    const what = hiddenOnly ? `숨긴 ${config.noun}` : config.noun;
    // 묶음 확인 결과(아직이면 기다린다 — 늦으면 EXPORT_PROBE_MS 에 unknown). 함수가 없는 DB(missing)는 기록 요청을 보내지 않고 지금처럼
    const readiness = gate ? await ready : null;
    const logged = readiness?.state === 'ready';
    const ok = window.confirm(logged ? `${csvConfirmText(where, what)}\n${EXPORT_LOG_TEXT.notice}` : csvConfirmText(where, what));
    if (!ok) return;
    // 내려받는 사이 [숨긴 … 보기] · 찾는 글을 바꿔도 확인 창 · 파일 이름과 같은 조건으로 읽는다(찾는 글은 확인 창을 띄운 때의 글)
    const text = find?.text() ?? '';
    // 기록에 남길 조건(확인 창을 띄운 때 — 찾는 글은 "씀"만)
    const conditions = { status, ...filterValues, ...(find?.conditions?.() ?? {}), hidden: hiddenOnly } as ExportFilters;
    let read = await readAll(hiddenOnly, CSV_LIMIT);
    if (read.error && 'filtered' in read && read.filtered && !hiddenOnly && hide?.isMissing(read.error)) {
      if (hideReady !== false) markHideMissing();
      read = await readAll(hiddenOnly, CSV_LIMIT);
    }
    if (read.error) {
      toast(`내려받을 목록을 불러오지 못했습니다. ${loadErrorText(read.error)}`, 'error');
      return;
    }
    if (!read.rows) {
      toast('invalid' in read ? read.invalid : '내려받을 목록을 불러오지 못했습니다.', 'error');
      return;
    }
    const all = text && find ? read.rows.filter((r) => find.match(r, text)) : read.rows;
    if (gate && readiness?.state !== 'missing') {
      const result = await gate.log(ctx, all.length, conditions);
      if (!mayDownload(result, ctx.isOwner)) {
        toast(result.ok ? EXPORT_LOG_TEXT.failed : result.message, 'error');
        return;
      }
    }
    const stamp = csvStamp();
    downloadCsv(`${config.csv.filename}${hiddenOnly ? '-hidden' : ''}-${ctx.scope ?? 'all'}-${stamp}.csv`, toCsv(config.csv.header, all.map((r) => config.csv.row(r, ctx))));
    toast(csvDoneText(all.length, hiddenOnly ? `숨긴 ${config.noun} ` : ''));
  }

  renderChips();
  void setupFilters();
  void load(true);
}

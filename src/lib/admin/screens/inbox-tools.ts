/**
 * 예약함 덧붙임(관리자 점검 고침 2차 — 보고서 admin-walk-1219). 규칙 · 글은 ../inbox-more.ts, 목록 엔진은 ../submissions.ts(설정 tools · afterLoad · detailExtra · statusChanged).
 *
 * - B-1 [참석 · 불참 한꺼번에 표시]: 설명회를 고르면(찾기 칸의 설명회 · 설명회 화면 [신청자 보기]) 거르기 상자 아래에 단추.
 *   누르면 그 설명회 신청자(취소 빼고, 이름순) 고르기 창 → [참석으로 표시] · [불참으로 표시] → "n명을 … 표시합니다" 한 줄 확인 → 한 명씩 상태 바꾸기
 *   (상세 창의 상태 단추와 같은 고치기 — 권한은 RLS 그대로) → 결과 한 줄 + [되돌리기](바꾸기 전 상태로).
 * - A-2 · B-4: 고른 설명회의 정원 · 신청 수 · 마감 한 줄(단추 옆), 카드 · 상세의 설명회 이름 · 일시, 상태를 취소 · 불참으로 바꿔 자리가 나면 [마감 풀기] 안내,
 *   되살려 정원에 닿으면 알림. 신청 수는 설명회 화면과 같은 count head 조회(../event-pair.ts applyCount — 신청자 칸은 읽지 않음).
 * - A-1 같은 연락처: 열린 예약(새 예약 · 연락함 · 예약확정)의 연락처를 한 번 읽어(지금 센터 범위 · 숨긴 예약 빼고, 2000건까지) 화면에서 견준다 —
 *   연락처를 요청 주소에 싣지 않는다(글자 찾기와 같은 원칙). 카드 꼬리표 · 상세 한 줄 + [같은 연락처 예약 보기](글자 찾기로 그 번호) ·
 *   고치기 · 넣기 양식(./inbox-edit.ts contactLookup).
 */
import type { AdminContext } from '../boot';
import { clear, formatEventAt, h, loadErrorText, maskPhone, uid } from '../dom';
import { applyCount } from '../event-pair';
import { HIDDEN_COLUMN, isMissingHiddenColumn } from '../inquiry-hide';
import {
  BULK_TEXT,
  CONTACT_TEXT,
  OPEN_STATUSES,
  SEATLESS,
  bulkCandidates,
  batchAfterMark,
  batchAfterUndo,
  batchOpen,
  bulkPlan,
  parseBatch,
  seatMove,
  settleInterrupted,
  undoLeft,
  undoPlan,
  type BulkBatch,
  type BulkStep,
  contactIndex,
  inquiryStatusLabel,
  sameContact,
  seatFilledText,
  seatFreedText,
  seatLine,
  offersNoShow,
  type ContactRow,
  type SeatInfo,
} from '../inbox-more';
import type { Submission, SubmissionApi } from '../submissions';
import { BULK_KEEP, readKeep, writeKeep } from '../session-keep';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** 같은 연락처 견주기에 읽는 열린 예약 최대 수 */
const CONTACT_LIMIT = 2000;
/** 한꺼번에 표시 창에 싣는 신청자 최대 수 */
const BULK_LIMIT = 1000;

export interface EventBrief {
  title: string;
  event_at: string | null;
  seat: SeatInfo;
}

export interface InboxExtras {
  /** 카드 · 상세의 설명회 한 줄: "제목 · 2026. 12. 26. 10:00"(+ 마감됨) */
  eventText(row: Submission): string;
  /** 카드 꼬리표: 같은 연락처 n건 더(없으면 '') */
  contactBadge(row: Submission): string;
  afterLoad(rows: Submission[], ctx: AdminContext): Promise<boolean>;
  detailExtra(row: Submission, ctx: AdminContext, api: SubmissionApi): (HTMLElement | null)[];
  statusChanged(row: Submission, from: string, ctx: AdminContext): Promise<string | null>;
  tools(ctx: AdminContext, api: SubmissionApi): { node: HTMLElement; sync: () => void };
  /** 양식(고치기 · 넣기)이 쓰는 같은 연락처 찾기 — 자기 줄 id 는 뺀다 */
  contacts(phone: string, selfId: string | null): ContactRow[];
  /** 설명회 자리를 다시 센다(넣은 뒤 · 상태를 바꾼 뒤) */
  seatOf(ctx: AdminContext, eventId: string): Promise<SeatInfo | null>;
  /** 같은 연락처를 다시 읽는다(넣은 뒤 · 고친 뒤) */
  refreshContacts(ctx: AdminContext): Promise<void>;
}

/** 일정 줄 → 자리(정원 · 마감) — 신청 수는 따로 */
function seatFrom(ev: Record<string, unknown>, count: number | null): SeatInfo {
  return {
    capacity: typeof ev.capacity === 'number' ? ev.capacity : null,
    count,
    closed: ev.is_closed === true,
    reason: typeof ev.closed_reason === 'string' ? ev.closed_reason : null,
  };
}

/** 화면 한 번(센터를 바꾸면 boot.ts 가 화면을 새로 그려 새로 만든다) */
export function inboxExtras(): InboxExtras {
  const events = new Map<string, EventBrief>();
  let contactMap = new Map<string, ContactRow[]>();
  let contactRead: Promise<void> | null = null;
  /** 같은 연락처는 화면을 열 때 한 번 읽고, 상태를 바꾸거나 넣은 뒤에만 다시 읽는다(거르기를 바꿀 때마다 읽지 않는다) */
  let contactsLoaded = false;
  /** 목록 위 "고른 설명회: …" 줄 — 자리를 다시 읽을 때마다 함께 고친다(취소 뒤에도 옛 신청 수가 남던 것, 하루 따라가기 1225) */
  let paintSeat: (eventId: string, s: SeatInfo) => void = () => {};
  /** 열린 예약 상세의 "설명회 자리: …" 줄 — 바로 위 "자리가 났습니다"와 다른 수를 말하지 않게 같이 고친다 */
  let paintDetail: (eventId: string, s: SeatInfo) => void = () => {};
  /** 먼저 물은 답이 늦게 와서 새 수를 덮지 않게: 물은 차례 · 일정마다 마지막으로 적은 차례 */
  let asked = 0;
  const written = new Map<string, number>();

  async function readEvents(ctx: AdminContext, ids: string[], force = false): Promise<boolean> {
    const want = [...new Set(ids)].filter((id) => id && (force || !events.has(id)));
    if (!want.length) return false;
    const turn = ++asked;
    const { data, error } = await ctx.supabase.from('events').select('*').in('id', want);
    if (error) return false;
    const rows = (data ?? []) as Record<string, unknown>[];
    const counts = await Promise.all(rows.map((r) => applyCount(ctx.supabase, String(r.id))));
    rows.forEach((r, i) => {
      const id = String(r.id);
      if ((written.get(id) ?? 0) > turn) return;
      written.set(id, turn);
      events.set(id, { title: str(r.title), event_at: str(r.event_at) || null, seat: seatFrom(r, counts[i] ?? null) });
    });
    return rows.length > 0;
  }

  /** 열린 예약 연락처(숨긴 예약 빼고 — 숨김 칸이 없는 DB 면 모두) */
  function readContacts(ctx: AdminContext): Promise<void> {
    contactRead ??= (async () => {
      const read = async (withHidden: boolean) => {
        let q = ctx.supabase.from('inquiries').select('id,parent_phone,student_name,kind,status,created_at,center_id').in('status', [...OPEN_STATUSES]);
        if (ctx.scope) q = q.eq('center_id', ctx.scope);
        if (withHidden) q = q.is(HIDDEN_COLUMN, null);
        return q.order('created_at', { ascending: false }).range(0, CONTACT_LIMIT - 1);
      };
      let { data, error } = await read(true);
      if (error && isMissingHiddenColumn(error)) ({ data, error } = await read(false));
      if (!error) {
        contactMap = contactIndex((data ?? []) as ContactRow[]);
        contactsLoaded = true;
      }
    })().finally(() => {
      contactRead = null;
    });
    return contactRead;
  }

  const eventIdOf = (row: Submission) => str(row.event_id);

  function eventText(row: Submission): string {
    if (row.kind !== 'event') return '';
    const cached = events.get(eventIdOf(row));
    const ev = (row.events as { title?: string; event_at?: string } | null) ?? null;
    const title = cached?.title || ev?.title || '';
    const at = cached?.event_at || ev?.event_at || '';
    if (!title && !at) return '';
    return `${title}${at ? ` · ${formatEventAt(at)}` : ''}${cached?.seat.closed ? ' · 마감됨' : ''}`;
  }

  async function seatOf(ctx: AdminContext, eventId: string): Promise<SeatInfo | null> {
    if (!eventId) return null;
    await readEvents(ctx, [eventId], true);
    const s = events.get(eventId)?.seat ?? null;
    if (s) {
      paintSeat(eventId, s);
      paintDetail(eventId, s);
    }
    return s;
  }

  return {
    eventText,
    contactBadge: (row) => {
      if (!OPEN_STATUSES.includes(row.status)) return '';
      const n = sameContact(contactMap, row.parent_phone, row.id).length;
      return n ? CONTACT_TEXT.badge(n) : '';
    },
    async afterLoad(rows, ctx) {
      const first = !contactsLoaded;
      const [a] = await Promise.all([readEvents(ctx, rows.filter((r) => r.kind === 'event').map(eventIdOf)), first ? readContacts(ctx) : null]);
      return a || (first && contactsLoaded);
    },
    detailExtra(row, ctx, api) {
      const out: (HTMLElement | null)[] = [];
      if (row.kind === 'event' && eventIdOf(row)) {
        const seat = h('p', { class: 'adm-help', 'data-detail-seat': '' });
        const show = (s: SeatInfo | null) => {
          seat.textContent = s ? `설명회 자리: ${seatLine(s)}` : '';
          seat.hidden = !s;
        };
        paintDetail = (id, s) => {
          if (id === eventIdOf(row)) show(s);
        };
        show(events.get(eventIdOf(row))?.seat ?? null);
        void seatOf(ctx, eventIdOf(row)).then(show);
        out.push(seat);
      }
      const same = OPEN_STATUSES.includes(row.status) ? sameContact(contactMap, row.parent_phone, row.id) : [];
      if (same.length) {
        out.push(
          h(
            'div',
            { class: 'adm-lock-note', role: 'note', 'data-same-contact': String(same.length) },
            h('p', {}, CONTACT_TEXT.line(same.length)),
            h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-same-contact-show': '', onclick: () => api.search(str(row.parent_phone)) }, CONTACT_TEXT.show),
          ),
        );
      }
      return out;
    },
    async statusChanged(row, from, ctx) {
      void readContacts(ctx);
      if (row.kind !== 'event' || !eventIdOf(row)) return null;
      const freed = SEATLESS.includes(row.status) && !SEATLESS.includes(from);
      const taken = !SEATLESS.includes(row.status) && SEATLESS.includes(from);
      if (!freed && !taken) return null;
      const s = await seatOf(ctx, eventIdOf(row));
      if (!s) return null;
      return freed ? seatFreedText(s) : seatFilledText(s);
    },
    contacts: (phone, selfId) => sameContact(contactMap, phone, selfId),
    seatOf,
    refreshContacts: readContacts,
    tools(ctx, api) {
      const btn = h('button', { type: 'button', class: 'adm-btn', 'data-bulk-open': '' }, BULK_TEXT.open);
      const seat = h('p', { class: 'adm-help', role: 'status', 'data-event-seat': '' });
      const node = h('div', { class: 'adm-toolbar adm-bulk', 'data-bulk-tools': '', hidden: true }, btn, seat);
      let shownFor = '';
      btn.addEventListener('click', () => openBulk(ctx, api, btn, seatOf));
      paintSeat = (id, s) => {
        if (id === shownFor && api.eventId() === id) seat.textContent = `고른 설명회: ${seatLine(s)}`;
      };
      return {
        node,
        sync: () => {
          const id = api.eventId();
          node.hidden = !id;
          if (!id) {
            shownFor = '';
            return;
          }
          if (shownFor !== id) seat.textContent = '';
          shownFor = id;
          void seatOf(ctx, id).then((s) => {
            if (api.eventId() === id) seat.textContent = s ? `고른 설명회: ${seatLine(s)}` : '';
          });
        },
      };
    },
  };
}

interface Applicant {
  id: string;
  student_name: string;
  parent_phone: string;
  status: string;
  kind: string;
}

/** 그 설명회 신청자(취소 빼고 · 이름순). 숨긴 예약은 뺀다(숨김 칸이 없는 DB 면 모두) */
async function readApplicants(ctx: AdminContext, eventId: string): Promise<{ rows: Applicant[] } | { error: { message?: string; code?: string } }> {
  const read = async (withHidden: boolean) => {
    let q = ctx.supabase.from('inquiries').select('id,student_name,parent_phone,status,kind').eq('event_id', eventId);
    if (ctx.scope) q = q.eq('center_id', ctx.scope);
    if (withHidden) q = q.is(HIDDEN_COLUMN, null);
    return q.order('student_name', { ascending: true }).range(0, BULK_LIMIT - 1);
  };
  let { data, error } = await read(true);
  if (error && isMissingHiddenColumn(error)) ({ data, error } = await read(false));
  if (error) return { error };
  return { rows: bulkCandidates((data ?? []) as Applicant[]) };
}

/** 한 명씩 상태 바꾸기(상세 창 상태 단추와 같은 고치기). RLS 가 막은 줄(0줄)도 실패로 센다 */
async function setStatuses(
  ctx: AdminContext,
  plan: { id: string; to: string }[],
  progress: (done: number, id: string, ok: boolean) => void,
  before: (id: string) => void = () => {},
): Promise<{ ok: string[]; fail: string[] }> {
  const ok: string[] = [];
  const fail: string[] = [];
  let done = 0;
  for (const p of plan) {
    // 보내기 전에 기록부터(채점 #272 X1 — 떠나는 순간 보내던 줄도 다시 열 때 서버 상태로 가린다)
    before(p.id);
    const { data, error } = await ctx.supabase.from('inquiries').update({ status: p.to }).eq('id', p.id).select('id');
    const good = !error && (data ?? []).length > 0;
    (good ? ok : fail).push(p.id);
    done += 1;
    progress(done, p.id, good);
  }
  return { ok, fail };
}

function openBulk(ctx: AdminContext, api: SubmissionApi, opener: HTMLElement, seatOf: (ctx: AdminContext, eventId: string) => Promise<SeatInfo | null>): void {
  const eventId = api.eventId();
  if (!eventId) return;
  const titleId = uid('dlg');
  const dialog = h('dialog', { class: 'adm-dialog', 'aria-labelledby': titleId, 'data-bulk-dialog': '' });
  const listBox = h('div', { class: 'adm-bulk__list', 'data-bulk-list': '' }, h('p', { class: 'adm-count', role: 'status' }, BULK_TEXT.loading));
  const all = h('input', { type: 'checkbox', class: 'adm-check__box', 'data-bulk-all': '' });
  const allRow = h('label', { class: 'adm-check', hidden: true }, all, BULK_TEXT.all);
  const noShowOk = (): boolean => offersNoShow(api.statuses());
  const attendBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--primary adm-btn--block', 'data-bulk-to': 'done', disabled: true }, BULK_TEXT.attend);
  // [불참] 단추는 불참 상태가 있을 때만 화면에 둔다. 묶음 확인 답이 창을 연 뒤에 오면 그때 넣는다(PR #280 채점 R2 — 창을 연 순간의 목록에 묶이지 않게)
  const noShowBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--block', 'data-bulk-to': 'no_show', disabled: true }, BULK_TEXT.noShow);
  const noShowMissing = h('p', { class: 'adm-help', 'data-bulk-no-show-missing': '' }, BULK_TEXT.noShowMissing);
  // [불참으로 표시]가 창을 연 뒤에 생기면 화면 읽기에 알리는 줄 — 처음부터 빈 채로 둔다(눈에는 숨김 · 자리 없음, 초점은 옮기지 않음 — PR #281 채점 R1)
  const noShowLate = h('p', { class: 'sr-only', role: 'status', 'data-bulk-no-show-late': '' });
  const confirmBox = h('div', { class: 'adm-lock-note', role: 'alert', hidden: true, 'data-bulk-confirm': '' });
  const result = h('div', { class: 'adm-undo', role: 'status', hidden: true, 'data-bulk-result': '' });
  const closeBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--block', 'data-bulk-close': '' }, BULK_TEXT.close);
  const headClose = h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': '닫기', 'data-bulk-head-close': '', onclick: () => dialog.close() }, '×');
  dialog.append(
    h(
      'div',
      { class: 'adm-dialog__head' },
      h('h2', { id: titleId, class: 'adm-dialog__title' }, BULK_TEXT.title),
      headClose,
    ),
    h(
      'div',
      { class: 'adm-detail' },
      h('p', { class: 'adm-help' }, BULK_TEXT.help),
      noShowOk() ? null : noShowMissing,
      allRow,
      listBox,
      confirmBox,
      result,
      h('div', { class: 'adm-form__actions' }, attendBtn, noShowOk() ? noShowBtn : null, closeBtn),
      noShowLate,
    ),
  );
  closeBtn.addEventListener('click', () => dialog.close());
  let changedAny = false;
  // 표시 · 되돌리기 도중(한 줄씩 요청 — 30명이면 30번)에는 창을 닫지 않는다: [닫기] · [×] 잠금, Esc 막음, 화면을 떠나려 하면 브라우저가 묻는다.
  // 그래도 떠나면 한 줄마다 남긴 기록(running)으로 다시 열 때 "도중에 멈춤"과 그때까지 바꾼 사람을 보인다.
  let working = false;
  const leaveGuard = (e: BeforeUnloadEvent) => {
    e.preventDefault();
    e.returnValue = '';
  };
  const setWorking = (on: boolean) => {
    working = on;
    headClose.disabled = on;
    if (on) window.addEventListener('beforeunload', leaveGuard);
    else window.removeEventListener('beforeunload', leaveGuard);
    // 브라우저가 Esc 막기를 넘겨 창이 닫혔어도(같은 창에서 Esc 를 거듭 누름) 요청은 끝까지 가고 기록은 남는다 — 끝나면 목록을 다시 읽는다
    if (!on && !dialog.isConnected) void api.reload();
  };
  dialog.addEventListener('cancel', (e) => {
    if (working) e.preventDefault();
  });
  const unwatch = api.onStatuses(() => {
    if (!noShowOk() || noShowBtn.isConnected) return;
    noShowBtn.disabled = attendBtn.disabled;
    attendBtn.after(noShowBtn);
    noShowMissing.remove();
    noShowLate.textContent = BULK_TEXT.noShowReady;
  });
  dialog.addEventListener('close', () => {
    unwatch();
    if (!working) window.removeEventListener('beforeunload', leaveGuard);
    dialog.remove();
    if (changedAny) void api.reload();
    if (opener.isConnected) opener.focus();
  });
  document.body.append(dialog);
  dialog.showModal();

  let rows: Applicant[] = [];
  const boxes = new Map<string, HTMLInputElement>();
  const picked = (): Set<string> => new Set([...boxes].filter(([, b]) => b.checked).map(([id]) => id));
  const syncButtons = () => {
    const n = picked().size;
    attendBtn.disabled = n === 0;
    noShowBtn.disabled = n === 0;
    all.checked = n > 0 && n === boxes.size;
    all.indeterminate = n > 0 && n < boxes.size;
  };
  all.addEventListener('change', () => {
    for (const b of boxes.values()) b.checked = all.checked;
    syncButtons();
  });

  function renderRows(): void {
    clear(listBox);
    boxes.clear();
    if (!rows.length) {
      listBox.append(h('p', { class: 'adm-notice' }, BULK_TEXT.empty));
      allRow.hidden = true;
      syncButtons();
      return;
    }
    allRow.hidden = false;
    listBox.append(
      h(
        'ul',
        { class: 'adm-bulk__rows' },
        rows.map((r) => {
          const box = h('input', { type: 'checkbox', class: 'adm-check__box', 'data-bulk-row': r.id });
          box.addEventListener('change', syncButtons);
          boxes.set(r.id, box);
          return h(
            'li',
            {},
            h(
              'label',
              { class: 'adm-check' },
              box,
              h('span', {}, `${r.student_name} · ${maskPhone(r.parent_phone)} · `, h('span', { class: 'adm-badge', 'data-bulk-status': r.status }, inquiryStatusLabel('event', r.status))),
            ),
          );
        }),
      ),
    );
    syncButtons();
  }

  async function reloadRows(keep: Set<string>): Promise<void> {
    const got = await readApplicants(ctx, eventId);
    if ('error' in got) {
      clear(listBox);
      listBox.append(h('p', { class: 'adm-form__error', role: 'alert' }, `${BULK_TEXT.loadError} ${loadErrorText(got.error)}`));
      return;
    }
    rows = got.rows;
    renderRows();
    for (const id of keep) {
      const b = boxes.get(id);
      if (b) b.checked = true;
    }
    syncButtons();
  }

  const lock = (on: boolean) => {
    attendBtn.disabled = on || picked().size === 0;
    noShowBtn.disabled = on || picked().size === 0;
    closeBtn.disabled = on;
    for (const b of boxes.values()) b.disabled = on;
    all.disabled = on;
  };

  // 방금 한 묶음 표시(이 탭 동안 — 창을 닫았다 열어도 되돌리기 · 다시 시도를 이어 한다, 채점 #269 막는 문제 B1)
  const keepKey = `${BULK_KEEP}${ctx.admin.id}.${eventId}`;
  let batch: BulkBatch | null = parseBatch(readKeep(keepKey));
  const saveBatch = () => {
    if (!batch?.running && !batchOpen(batch)) batch = null;
    writeKeep(keepKey, batch ? JSON.stringify(batch) : null);
  };
  /** 지금 목록에서 그 사람 한 줄(이름 · 가린 연락처 — 관리자 화면이므로 학생 이름 그대로) */
  const personLine = (id: string, state: string) => {
    const r = rows.find((x) => x.id === id);
    return h('li', { 'data-bulk-person': id }, r ? BULK_TEXT.person(r.student_name, maskPhone(r.parent_phone), state) : `${BULK_TEXT.missing} — ${state}`);
  };
  const statusNow = (id: string) => rows.find((x) => x.id === id)?.status ?? '';

  /** 한 사람씩 바꾸고 기록을 고친다. 자리가 바뀌었으면 알림(채점 #269 권고 R6) */
  async function seatNote(steps: { from: string; to: string }[]): Promise<string | null> {
    const move = seatMove(steps);
    if (!move.taken && !move.freed) return null;
    const s = await seatOf(ctx, eventId);
    if (!s) return null;
    return move.taken ? seatFilledText(s) : seatFreedText(s);
  }

  async function mark(to: string, tried: BulkStep[], retry: boolean, already: number): Promise<void> {
    const label = inquiryStatusLabel('event', to);
    lock(true);
    setWorking(true);
    const progress = h('p', { class: 'adm-help', role: 'status', 'data-bulk-progress': '' }, BULK_TEXT.working(0, tried.length));
    result.replaceChildren(progress);
    result.hidden = false;
    const keep = picked();
    // 새 표시는 앞 기록에서 되돌리지 못한 사람을 이어 오고(W1), 한 줄마다 기록을 남긴다(도중에 떠나도 바꾼 사람을 안다)
    batch = { ...batchAfterMark(retry ? batch : null, to, [], [], retry ? null : batch), running: true };
    saveBatch();
    const outcome = await setStatuses(
      ctx,
      tried.map((p) => ({ id: p.id, to })),
      (d, id, good) => {
        progress.textContent = BULK_TEXT.working(d, tried.length);
        const step = tried.find((p) => p.id === id);
        if (step) batch = batchAfterMark(batch, to, [step], good ? [id] : []);
        saveBatch();
      },
      (id) => {
        if (batch) batch = { ...batch, sending: tried.find((p) => p.id === id) ?? null };
        saveBatch();
      },
    );
    if (batch) batch = { ...batch, running: false, sending: null };
    saveBatch();
    setWorking(false);
    changedAny = changedAny || outcome.ok.length > 0;
    const okSteps = tried.filter((p) => outcome.ok.includes(p.id)).map((p) => ({ from: p.from, to }));
    const text = retry
      ? outcome.fail.length
        ? BULK_TEXT.retryPartial(outcome.ok.length, outcome.fail.length, label)
        : BULK_TEXT.done(outcome.ok.length, label)
      : outcome.fail.length
        ? BULK_TEXT.partial(outcome.ok.length + already, outcome.fail.length, label)
        : BULK_TEXT.done(tried.length + already, label);
    lock(false);
    await reloadRows(keep);
    showResult(text, outcome.fail.length > 0, await seatNote(okSteps));
  }

  async function undo(): Promise<void> {
    if (!batch) return;
    const b = batch;
    const plan = undoPlan(b);
    lock(true);
    setWorking(true);
    for (const x of result.querySelectorAll('button')) x.disabled = true;
    const progress = h('p', { class: 'adm-help', role: 'status', 'data-bulk-progress': '' }, BULK_TEXT.undoing(0, plan.length));
    result.prepend(progress);
    batch = { ...b, running: true, undoing: true };
    saveBatch();
    const back = await setStatuses(ctx, plan, (d, id, good) => {
      progress.textContent = BULK_TEXT.undoing(d, plan.length);
      if (good && batch) batch = batchAfterUndo(batch, [id]);
      saveBatch();
    });
    changedAny = true;
    const toOf = new Map<string, string>([...b.marked.map((m): [string, string] => [m.id, b.to]), ...b.carry.map((c): [string, string] => [c.id, c.to])]);
    const okSteps = plan.filter((p) => back.ok.includes(p.id)).map((p) => ({ from: toOf.get(p.id) ?? b.to, to: p.to }));
    batch = { ...batchAfterUndo(batch ?? b, back.ok), running: false, undoing: false };
    const left = batch.marked.length + batch.carry.length;
    saveBatch();
    setWorking(false);
    lock(false);
    await reloadRows(new Set());
    showResult(left ? BULK_TEXT.undoPartial(back.ok.length, left) : BULK_TEXT.undone(back.ok.length), left > 0, await seatNote(okSteps));
    result.tabIndex = -1;
    result.focus();
  }

  function ask(to: string): void {
    const label = inquiryStatusLabel('event', to);
    const plan = bulkPlan(rows, picked(), to);
    clear(confirmBox);
    if (!picked().size) {
      result.hidden = true;
      confirmBox.append(h('p', {}, BULK_TEXT.pickFirst));
      confirmBox.hidden = false;
      return;
    }
    const n = picked().size;
    // 앞 표시에서 되돌리지 못한 사람이 있으면 먼저 알리고 고르게 한다(채점 #269 W1). 그대로 표시해도 기록은 carry 로 남는다
    const left = undoLeft(batch);
    const go = h('button', { type: 'button', class: 'adm-btn adm-btn--primary adm-btn--small', 'data-bulk-go': '' }, left.length ? BULK_TEXT.carryGo : BULK_TEXT.confirmGo);
    const back = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-bulk-back': '' }, BULK_TEXT.back);
    const first = left.length ? h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-bulk-carry-first': '' }, BULK_TEXT.carryFirst(left.length)) : null;
    if (!left.length) result.hidden = true;
    // 되돌리기를 아직 누르지 않은 앞 표시는 새 표시가 바꾼다 — 그 사실을 한 줄 알린다(채점 #272 W5)
    const replaced = !left.length && batch && !batch.undoTried && batch.marked.length ? batch.marked.length : 0;
    confirmBox.append(
      h('p', { 'data-bulk-confirm-text': '' }, BULK_TEXT.confirm(n, label)),
      ...(replaced ? [h('p', { class: 'adm-help', 'data-bulk-replace-note': String(replaced) }, BULK_TEXT.replaceNote(replaced))] : []),
      ...(left.length
        ? [h(
            'div',
            { 'data-bulk-carry-warn': String(left.length) },
            h('p', {}, BULK_TEXT.carryWarn(left.length)),
            h('ul', { class: 'adm-bulk__rows' }, left.map((c) => personLine(c.id, BULK_TEXT.carryLine(inquiryStatusLabel('event', c.from), inquiryStatusLabel('event', c.to))))),
          )]
        : []),
      h('div', { class: 'adm-card__actions' }, go, first, back),
    );
    confirmBox.hidden = false;
    go.focus();
    back.addEventListener('click', () => {
      confirmBox.hidden = true;
      attendBtn.focus();
    });
    first?.addEventListener('click', () => {
      confirmBox.hidden = true;
      void undo();
    });
    go.addEventListener('click', () => {
      confirmBox.hidden = true;
      // 이미 그 상태였던 사람도 "표시함"으로 센다(고른 사람 수 그대로 알린다)
      void mark(to, plan, false, n - plan.length);
    });
  }

  /** 결과 한 줄 + 실패한 사람(다시 시도) · 되돌리기(남은 사람 · 표시 전 상태 · 앞 표시에서 이어 온 사람). 기록이 남아 있는 동안 늘 보인다 */
  function showResult(text: string | null, bad: boolean, extra: string | null = null): void {
    result.dataset.tone = bad ? 'error' : 'ok';
    result.replaceChildren();
    if (text) result.append(h('p', { class: 'adm-undo__text', 'data-bulk-result-text': '' }, text));
    if (extra) result.append(h('p', { class: 'adm-help', 'data-bulk-seat-note': '' }, extra));
    const b = batch;
    if (b?.failed.length) {
      const retry = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-bulk-retry': '' }, BULK_TEXT.retry(b.failed.length));
      retry.addEventListener('click', () => void mark(b.to, b.failed, true, 0));
      result.append(
        h(
          'div',
          { 'data-bulk-failed': String(b.failed.length) },
          h('p', { class: 'adm-help' }, BULK_TEXT.failedHead),
          h('ul', { class: 'adm-bulk__rows' }, b.failed.map((p) => personLine(p.id, BULK_TEXT.now(inquiryStatusLabel('event', statusNow(p.id) || p.from))))),
          retry,
        ),
      );
    }
    if (b && (b.marked.length || b.carry.length)) {
      const total = b.marked.length + b.carry.length;
      const carryLines = b.carry.map((c) => personLine(c.id, BULK_TEXT.carryLine(inquiryStatusLabel('event', c.from), inquiryStatusLabel('event', c.to))));
      const undoBtn = h(
        'button',
        { type: 'button', class: 'adm-btn adm-btn--small', 'data-bulk-undo': '' },
        b.undoTried ? BULK_TEXT.undoRetry(total) : b.carry.length ? BULK_TEXT.undoWith(total) : BULK_TEXT.undo,
      );
      undoBtn.addEventListener('click', () => void undo());
      if (b.undoTried) {
        // 되돌리기에 한 번 실패했으면 남은 사람을 펼쳐 보인다
        const lines = [...b.marked.map((p) => personLine(p.id, BULK_TEXT.before(inquiryStatusLabel('event', p.from)))), ...carryLines];
        result.append(h('div', { 'data-bulk-undo-left': String(total) }, h('p', { class: 'adm-help' }, BULK_TEXT.undoLeftHead), h('ul', { class: 'adm-bulk__rows' }, lines)));
      } else {
        if (b.marked.length) {
          const list = h('ul', { class: 'adm-bulk__rows' }, b.marked.map((p) => personLine(p.id, BULK_TEXT.before(inquiryStatusLabel('event', p.from)))));
          result.append(h('details', { class: 'adm-find-more', 'data-bulk-before': String(b.marked.length) }, h('summary', { class: 'adm-find-more__summary' }, BULK_TEXT.beforeHead(b.marked.length)), list));
        }
        if (carryLines.length) result.append(h('div', { 'data-bulk-carry': String(carryLines.length) }, h('p', { class: 'adm-help' }, BULK_TEXT.carryHead), h('ul', { class: 'adm-bulk__rows' }, carryLines)));
      }
      result.append(h('p', { class: 'adm-help', 'data-bulk-undo-note': '' }, BULK_TEXT.undoNote), undoBtn);
    }
    result.hidden = !result.childNodes.length;
  }

  attendBtn.addEventListener('click', () => ask('done'));
  noShowBtn.addEventListener('click', () => ask('no_show'));
  // 창을 다시 열었을 때: 남은 기록이 있으면 신청자를 읽은 뒤 그대로 보인다
  void reloadRows(new Set()).then(() => {
    // 멈춘 기록: 다시 읽은 목록(서버의 지금 상태)으로 바뀜 · 안 바뀜을 가리고, 한 번 알린 뒤 보통 기록으로
    const stopped = !!batch?.running;
    if (batch && stopped) {
      batch = settleInterrupted(batch, (id) => rows.find((x) => x.id === id)?.status);
      saveBatch();
    }
    if (batch || stopped) showResult(stopped ? BULK_TEXT.interrupted : BULK_TEXT.restored, stopped || !!batch?.undoTried || !!batch?.failed.length || !!batch?.carry.length);
  });
}

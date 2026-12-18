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
import { clear, formatDateTime, h, loadErrorText, maskPhone, uid } from '../dom';
import { applyCount } from '../event-pair';
import { HIDDEN_COLUMN, isMissingHiddenColumn } from '../inquiry-hide';
import {
  BULK_TEXT,
  CONTACT_TEXT,
  OPEN_STATUSES,
  SEATLESS,
  bulkCandidates,
  bulkPlan,
  contactIndex,
  inquiryStatusLabel,
  sameContact,
  seatFilledText,
  seatFreedText,
  seatLine,
  type ContactRow,
  type SeatInfo,
} from '../inbox-more';
import type { Submission, SubmissionApi } from '../submissions';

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

  async function readEvents(ctx: AdminContext, ids: string[], force = false): Promise<boolean> {
    const want = [...new Set(ids)].filter((id) => id && (force || !events.has(id)));
    if (!want.length) return false;
    const { data, error } = await ctx.supabase.from('events').select('*').in('id', want);
    if (error) return false;
    const rows = (data ?? []) as Record<string, unknown>[];
    const counts = await Promise.all(rows.map((r) => applyCount(ctx.supabase, String(r.id))));
    rows.forEach((r, i) => events.set(String(r.id), { title: str(r.title), event_at: str(r.event_at) || null, seat: seatFrom(r, counts[i] ?? null) }));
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
    return `${title}${at ? ` · ${formatDateTime(at)}` : ''}${cached?.seat.closed ? ' · 마감됨' : ''}`;
  }

  async function seatOf(ctx: AdminContext, eventId: string): Promise<SeatInfo | null> {
    if (!eventId) return null;
    await readEvents(ctx, [eventId], true);
    return events.get(eventId)?.seat ?? null;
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
      btn.addEventListener('click', () => openBulk(ctx, api, btn));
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
async function setStatuses(ctx: AdminContext, plan: { id: string; to: string }[], progress: (done: number) => void): Promise<{ ok: string[]; fail: string[] }> {
  const ok: string[] = [];
  const fail: string[] = [];
  let done = 0;
  for (const p of plan) {
    const { data, error } = await ctx.supabase.from('inquiries').update({ status: p.to }).eq('id', p.id).select('id');
    if (error || !(data ?? []).length) fail.push(p.id);
    else ok.push(p.id);
    done += 1;
    progress(done);
  }
  return { ok, fail };
}

function openBulk(ctx: AdminContext, api: SubmissionApi, opener: HTMLElement): void {
  const eventId = api.eventId();
  if (!eventId) return;
  const titleId = uid('dlg');
  const dialog = h('dialog', { class: 'adm-dialog', 'aria-labelledby': titleId, 'data-bulk-dialog': '' });
  const listBox = h('div', { class: 'adm-bulk__list', 'data-bulk-list': '' }, h('p', { class: 'adm-count', role: 'status' }, BULK_TEXT.loading));
  const all = h('input', { type: 'checkbox', class: 'adm-check__box', 'data-bulk-all': '' });
  const allRow = h('label', { class: 'adm-check', hidden: true }, all, BULK_TEXT.all);
  const noShowOk = api.statuses().some((s) => s.value === 'no_show');
  const attendBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--primary adm-btn--block', 'data-bulk-to': 'done', disabled: true }, BULK_TEXT.attend);
  const noShowBtn = noShowOk ? h('button', { type: 'button', class: 'adm-btn adm-btn--block', 'data-bulk-to': 'no_show', disabled: true }, BULK_TEXT.noShow) : null;
  const confirmBox = h('div', { class: 'adm-lock-note', role: 'alert', hidden: true, 'data-bulk-confirm': '' });
  const result = h('div', { class: 'adm-undo', role: 'status', hidden: true, 'data-bulk-result': '' });
  const closeBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--block', 'data-bulk-close': '' }, BULK_TEXT.close);
  dialog.append(
    h(
      'div',
      { class: 'adm-dialog__head' },
      h('h2', { id: titleId, class: 'adm-dialog__title' }, BULK_TEXT.title),
      h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': '닫기', onclick: () => dialog.close() }, '×'),
    ),
    h(
      'div',
      { class: 'adm-detail' },
      h('p', { class: 'adm-help' }, BULK_TEXT.help),
      noShowOk ? null : h('p', { class: 'adm-help', 'data-bulk-no-show-missing': '' }, BULK_TEXT.noShowMissing),
      allRow,
      listBox,
      confirmBox,
      result,
      h('div', { class: 'adm-form__actions' }, attendBtn, noShowBtn, closeBtn),
    ),
  );
  closeBtn.addEventListener('click', () => dialog.close());
  let changedAny = false;
  dialog.addEventListener('close', () => {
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
    if (noShowBtn) noShowBtn.disabled = n === 0;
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
    if (noShowBtn) noShowBtn.disabled = on || picked().size === 0;
    closeBtn.disabled = on;
    for (const b of boxes.values()) b.disabled = on;
    all.disabled = on;
  };

  function ask(to: string): void {
    const label = inquiryStatusLabel('event', to);
    const plan = bulkPlan(rows, picked(), to);
    clear(confirmBox);
    result.hidden = true;
    if (!picked().size) {
      confirmBox.append(h('p', {}, BULK_TEXT.pickFirst));
      confirmBox.hidden = false;
      return;
    }
    const n = picked().size;
    const go = h('button', { type: 'button', class: 'adm-btn adm-btn--primary adm-btn--small', 'data-bulk-go': '' }, BULK_TEXT.confirmGo);
    const back = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-bulk-back': '' }, BULK_TEXT.back);
    confirmBox.append(h('p', { 'data-bulk-confirm-text': '' }, BULK_TEXT.confirm(n, label)), h('div', { class: 'adm-card__actions' }, go, back));
    confirmBox.hidden = false;
    go.focus();
    back.addEventListener('click', () => {
      confirmBox.hidden = true;
      attendBtn.focus();
    });
    go.addEventListener('click', async () => {
      confirmBox.hidden = true;
      lock(true);
      const progress = h('p', { class: 'adm-help', role: 'status' });
      result.replaceChildren(progress);
      result.hidden = false;
      const keep = picked();
      const outcome = await setStatuses(
        ctx,
        plan.map((p) => ({ id: p.id, to })),
        (d) => (progress.textContent = BULK_TEXT.working(d, plan.length)),
      );
      changedAny = changedAny || outcome.ok.length > 0;
      // 이미 그 상태였던 사람도 "표시함"으로 센다(고른 사람 수 그대로 알린다)
      const already = n - plan.length;
      const text = outcome.fail.length ? BULK_TEXT.partial(outcome.ok.length + already, outcome.fail.length, label) : BULK_TEXT.done(n, label);
      const undoPlan = plan.filter((p) => outcome.ok.includes(p.id));
      showResult(text, undoPlan, outcome.fail.length > 0);
      lock(false);
      await reloadRows(keep);
    });
  }

  function showResult(text: string, undoPlan: { id: string; from: string }[], bad: boolean): void {
    result.dataset.tone = bad ? 'error' : 'ok';
    result.replaceChildren(h('p', { class: 'adm-undo__text', 'data-bulk-result-text': '' }, text));
    if (undoPlan.length) {
      const undo = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-bulk-undo': '' }, BULK_TEXT.undo);
      undo.addEventListener('click', async () => {
        undo.disabled = true;
        lock(true);
        const back = await setStatuses(
          ctx,
          undoPlan.map((p) => ({ id: p.id, to: p.from })),
          () => {},
        );
        changedAny = true;
        result.dataset.tone = back.fail.length ? 'error' : 'ok';
        result.replaceChildren(h('p', { class: 'adm-undo__text', 'data-bulk-result-text': '' }, back.fail.length ? BULK_TEXT.undoPartial(back.ok.length, back.fail.length) : BULK_TEXT.undone(back.ok.length)));
        lock(false);
        await reloadRows(new Set());
        result.tabIndex = -1;
        result.focus();
      });
      result.append(undo);
    }
    result.hidden = false;
  }

  attendBtn.addEventListener('click', () => ask('done'));
  noShowBtn?.addEventListener('click', () => ask('no_show'));
  void reloadRows(new Set());
}

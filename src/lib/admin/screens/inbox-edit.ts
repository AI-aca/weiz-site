/**
 * 예약함 화면의 [예약 내용 고치기](상세 창 안) · [직접 예약 넣기](목록 위 단추 줄) — 규칙은 ../inquiry-edit.ts, DB 는 묶음 IE(supabase/inquiry-admin-edit.sql).
 *
 * 360px 한 손: 칸은 한 줄에 하나, 저장 · 닫기 단추는 폭 전체로 아래에. 저장하기 전에는 아무것도 바뀌지 않는다(실수 되돌리기 — [고치지 않고 닫기] ·
 *   [넣지 않고 닫기]. 적은 것이 있으면 버릴지 한 번 묻는다).
 * 묶음이 없는 DB(함수 없음): 두 단추를 누를 수 없게 하고 "준비 중" 한 줄. 나머지 예약함은 지금처럼.
 * 설명회 일정을 찬 일정 · 마감된 일정 · 신청 기간이 끝난 일정으로 옮기거나 넣으면 확인 창으로 묻는다(서버가 거절한 뒤에도 같은 확인 — 그 사이 찬 경우).
 * 학생 · 연락처 등 개인정보는 화면(textContent)과 이 창의 변수에만 둔다(주소 · 기기 저장소에 쓰지 않음).
 */
import type { AdminContext } from '../boot';
import {
  EVENT_GROUP,
  EVENT_PICK_LABEL,
  GRADE_OPTIONS,
  INTEREST_OPTIONS,
  INTEREST_OTHER,
  INTEREST_OTHER_LABEL,
  INTEREST_OTHER_MAX,
  KINDER_GRADE,
  KIND_OPTIONS,
  METHOD_OPTIONS,
  SUBJECT_OPTIONS,
  TIME_OPTIONS,
  kstToday,
  type InquiryKind,
} from '../../booking';
import type { EventKind } from '../../post-event';
import { timeChoices } from '../../booking-more';
import { clear, formatDateTime, formatEventAt, h, toast, uid } from '../dom';
import { CONTACT_TEXT, CREATE_STATUS, CREATE_TEXT, inquiryStatusLabel, seatFilledText, type ContactRow } from '../inbox-more';
import { INQUIRY_KIND, labelOf } from '../labels';
import type { InboxExtras } from './inbox-tools';
import { clearFieldError, clearFieldErrors, revealBox, showFieldErrors } from '../field-error';
import {
  INQUIRY_EDIT_TEXT,
  VERBAL_CONSENT_HELP,
  VERBAL_CONSENT_LABEL,
  canEditInquiry,
  createInquiry,
  createValues,
  dayProblem,
  editChanges,
  editInitial,
  failText,
  inquiryEditReady,
  overrideConfirmText,
  saveInquiryEdit,
  scheduleCenter,
  validateCreate,
  validateEdit,
  type EditField,
  type EditReadiness,
  type SaveOutcome,
} from '../inquiry-edit';
import { centerLabel, managedCenters } from '../my-centers';
import type { Submission } from '../submissions';
import { guardLeave } from '../leave-guard';

const REQ = () => h('span', { class: 'adm-req' }, ' (필수)');
const OPT = () => h('span', { class: 'adm-req' }, ' (선택)');
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * 받지 않는 날(일요일 · 정기 휴무 …)을 고르면 [넣기] · [저장]을 누르기 전에 날짜 칸 바로 아래에 까닭을 보인다 — 전화 중에 바로 다른 날을 여쭙게.
 * 글은 보낼 때 검사와 같다(그때도 이 줄을 그대로 쓴다 — ../field-error.ts 가 화면이 그린 칸 글을 쓴다).
 */
function dayNote(date: HTMLInputElement, time: HTMLElement | null, problem: () => string): { el: HTMLElement; sync: () => void } {
  const el = h('p', { class: 'adm-field__error', id: uid('day'), role: 'status', hidden: true, 'data-day-problem': '' });
  const others = () => (date.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((x) => x && x !== el.id);
  const sync = () => {
    // 연도를 치는 중(0002 · 0020 …)에는 말하지 않는다
    const text = date.value >= '2000' ? problem() : '';
    if (text === (el.textContent ?? '') && el.hidden === !text) return;
    el.textContent = text;
    el.hidden = !text;
    const ids = text ? [...others(), el.id] : others();
    if (ids.length) date.setAttribute('aria-describedby', ids.join(' '));
    else date.removeAttribute('aria-describedby');
    if (text) {
      date.setAttribute('aria-invalid', 'true');
      // 고를 수 없는 날에 "희망 시간을 선택해 주세요."를 남기지 않는다(보낼 때 검사와 같게)
      if (time) clearFieldError(time);
    } else date.removeAttribute('aria-invalid');
  };
  // 앞선 칸 오류를 지우는 처리(field-error.ts)가 끝난 뒤에 그린다
  date.addEventListener('change', () => window.setTimeout(sync));
  return { el, sync };
}

/** 학교 칸 이름: 유치부(7세)면 방문자 양식(lib/booking-more.ts syncSchool)처럼 "유치원 (선택)", 아니면 "학교 (필수)" — 고치기 · 넣기 양식 같게(PR #260 재채점 권고 1) */
function setSchoolLabel(label: Element | null, grade: string): void {
  if (!label) return;
  const kinder = grade === KINDER_GRADE;
  label.replaceChildren(kinder ? '유치원' : '학교', kinder ? OPT() : REQ());
}

interface CenterHours {
  id: string;
  name: string;
  hours: string | null;
  /** 정기 휴무 칸(묶음 CD) — 칸 없는 DB 면 없음 */
  closed_weekdays?: unknown;
}

interface EventChoice {
  id: string;
  center_id: string | null;
  title: string;
  event_at: string;
  ends_at: string | null;
  apply_until: string | null;
  is_closed: boolean;
  kind?: EventKind;
}

/** 화면 한 번에 한 번만 읽는다(센터 정기 휴무 칸 · 운영 요일 글 — 정기 휴무 판정). 칸이 없는 DB 에서도 되게 * 로 읽는다 */
let centersCache: Promise<CenterHours[]> | null = null;
function centerHours(ctx: AdminContext): Promise<CenterHours[]> {
  centersCache ??= (async () => {
    const { data, error } = await ctx.supabase.from('centers').select('*');
    if (error) {
      centersCache = null;
      return [];
    }
    return (data ?? []) as CenterHours[];
  })();
  return centersCache;
}

/** 그 센터 예약에 고를 수 있는 일정: 공개 · 아직 시작 전 · 그 센터 또는 공통(센터 없음). 마감 · 기간 끝은 고를 수 있되 이름 뒤에 표시 */
async function eventChoices(ctx: AdminContext, centerId: string): Promise<EventChoice[] | null> {
  const nowIso = new Date().toISOString();
  const { data, error } = await ctx.supabase
    .from('events')
    .select('id,center_id,title,event_at,ends_at,apply_until,is_closed,kind,status')
    .eq('status', 'published')
    .gt('event_at', nowIso)
    .or(`center_id.eq.${centerId},center_id.is.null`)
    .order('event_at', { ascending: true })
    .limit(100);
  if (error) return null;
  return ((data ?? []) as (EventChoice & { status?: string })[]).filter(
    (e) => (e.status ?? 'published') === 'published' && e.event_at > nowIso && (e.center_id === null || e.center_id === centerId),
  );
}

/** 지금 예약함 화면의 덧붙임(같은 연락처 · 설명회 자리 — ./inbox-tools.ts). 화면을 그릴 때 ./inbox.ts 가 넣는다 */
let extras: InboxExtras | null = null;
export function setInboxExtras(next: InboxExtras | null): void {
  extras = next;
}

/**
 * 같은 연락처 알림(관리자 점검 1219 A-1): 연락처 칸 아래 한 줄 + 펼치면 그 예약들(이름 · 종류 · 상태 · 접수). 막지 않는다.
 * 양식을 닫지 않고 볼 수 있게 펼침 상자로 둔다(적던 내용이 그대로).
 */
function contactNote(phone: HTMLInputElement, selfId: string | null, ctx: AdminContext): HTMLElement {
  const box = h('div', { class: 'adm-lock-note', role: 'status', hidden: true, 'data-form-same-contact': '' });
  const sync = () => {
    const same: ContactRow[] = extras?.contacts(phone.value, selfId) ?? [];
    clear(box);
    box.hidden = !same.length;
    if (!same.length) return;
    box.dataset.formSameContact = String(same.length);
    box.append(
      h('p', {}, CONTACT_TEXT.formLine(same.length)),
      h(
        'details',
        {},
        h('summary', { class: 'adm-find-more__summary' }, CONTACT_TEXT.formShow(same.length)),
        h(
          'ul',
          { class: 'adm-same-contact' },
          same.map((r) =>
            h(
              'li',
              {},
              [String(r.student_name ?? ''), labelOf(INQUIRY_KIND, String(r.kind ?? '')), inquiryStatusLabel(r.kind, r.status), ctx.scope ? '' : ctx.centerName(String(r.center_id ?? '') || null), `접수 ${formatDateTime(String(r.created_at ?? ''))}`]
                .filter(Boolean)
                .join(' · '),
            ),
          ),
        ),
      ),
    );
  };
  phone.addEventListener('change', sync);
  phone.addEventListener('blur', sync);
  // 연락처가 다 적히면(9자리 이상) 바로
  phone.addEventListener('input', () => {
    if (phone.value.replace(/\D/g, '').length >= 10) sync();
  });
  sync();
  return box;
}

/** 고르기 칸에 보일 일정 이름: "2026. 12. 26. 10:00 제목" — 관리자 화면 날짜 꼴 하나(관리자 점검 1219 X-1). 마감 · 기간 끝이면 뒤에 붙인다(관리자는 확인하고 넣을 수 있음) */
function choiceLabel(e: EventChoice): string {
  const base = `${formatEventAt(e.event_at)} ${e.title}`;
  if (e.is_closed) return `${base} (마감)`;
  if (e.apply_until && e.apply_until <= new Date().toISOString()) return `${base} (신청 기간 끝)`;
  return base;
}

/** 고른 일정이 확인이 필요한가(찬 일정 · 마감 · 기간 끝 — 화면이 아는 것만. 열려 있지만 찬 일정은 서버 거절 뒤 묻는다) */
function needsConfirm(e: EventChoice | undefined): string | null {
  if (!e) return null;
  if (e.is_closed) return '이 설명회는 신청이 마감되었습니다(정원이 찼거나 관리자가 마감).';
  if (e.apply_until && e.apply_until <= new Date().toISOString()) return '이 설명회는 신청 기간이 끝났습니다.';
  return null;
}

/** placeholder: 고르기 칸 첫 줄(빈 값) — 다른 관리자 화면과 같은 "○○를 고르세요"(PR 385 채점 감점 1) */
function select(id: string, options: readonly { value: string; label: string }[], value: string, placeholder?: string): HTMLSelectElement {
  const el = h('select', { id, class: 'adm-input' }, placeholder ? h('option', { value: '' }, placeholder) : null, options.map((o) => h('option', { value: o.value }, o.label)));
  el.value = value;
  return el;
}

function input(id: string, value: string, attrs: Record<string, string | number | boolean> = {}): HTMLInputElement {
  const el = h('input', { id, class: 'adm-input', type: 'text', ...attrs });
  el.value = value;
  return el;
}

const labelled = (id: string, text: string, mark: Node | null, control: HTMLElement, help?: string) =>
  h('div', { class: 'adm-field' }, h('label', { for: id }, text, mark), control, help ? h('p', { class: 'adm-help' }, help) : null);

/** 저장 · 넣기: 서버가 넘길 수 있는 까닭으로 거절하면 확인 창 → [확인]이면 넘겨 다시 보낸다 */
async function withOverride(send: (fullOk: boolean) => Promise<SaveOutcome>, verb: '옮길' | '넣을', ask: string | null): Promise<SaveOutcome | null> {
  if (ask && !window.confirm(overrideConfirmText(ask, verb))) return null;
  let outcome = await send(!!ask);
  if (outcome.kind === 'override' && !ask) {
    if (!window.confirm(overrideConfirmText(outcome.ask, verb))) return null;
    outcome = await send(true);
  }
  return outcome;
}

/** 이 화면에서 한 번: 묶음이 있는지(늦거나 모르면 단추는 보이고 누를 때 서버가 다시 본다) */
export function editReadiness(ctx: AdminContext): Promise<EditReadiness> {
  return inquiryEditReady(ctx.supabase);
}

// ── 상세 창 안 [예약 내용 고치기] ───────────────────────

/**
 * 상세 창 안 고치기 묶음. 단추를 누르면 그 자리에 양식이 열리고, 저장하면 refresh(글)로 상세를 다시 읽어 연다. 닫으면 양식만 접힌다(바뀐 것 없음).
 */
export function editBlock(row: Submission, ctx: AdminContext, ready: Promise<EditReadiness>, refresh: (message: string) => Promise<void>): HTMLElement | null {
  const center = str(row.center_id) || null;
  if (!canEditInquiry(ctx.admin, center) || !center) return null;
  const kind = str(row.kind);
  const openBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--block', 'data-edit-open': '', 'aria-expanded': 'false' }, INQUIRY_EDIT_TEXT.edit);
  const notReady = h('p', { class: 'adm-help', 'data-edit-not-ready': '', hidden: true }, INQUIRY_EDIT_TEXT.notReady);
  const slot = h('div', { 'data-edit-slot': '' });
  const box = h('div', { class: 'adm-detail__edit', 'data-edit-block': '' }, openBtn, notReady, slot);
  const lock = () => {
    openBtn.disabled = true;
    notReady.hidden = false;
    clear(slot);
    openBtn.hidden = false;
  };
  void ready.then((r) => {
    if (r === 'missing' || r === 'denied') lock();
  });

  openBtn.addEventListener('click', () => {
    openBtn.hidden = true;
    openBtn.setAttribute('aria-expanded', 'true');
    void buildForm();
  });

  async function buildForm(): Promise<void> {
    const before = editInitial(row);
    const ids = Object.fromEntries(['student_name', 'school', 'grade', 'parent_phone', 'preferred_date', 'preferred_time', 'subject', 'method', 'event_id'].map((f) => [f, uid(`ed-${f}`)])) as Record<EditField, string>;
    const grades = GRADE_OPTIONS.includes(before.grade) || !before.grade ? GRADE_OPTIONS : [before.grade, ...GRADE_OPTIONS];
    const controls: Partial<Record<EditField, HTMLInputElement | HTMLSelectElement>> = {
      student_name: input(ids.student_name, before.student_name, { maxlength: 20, autocomplete: 'off' }),
      school: input(ids.school, before.school, { maxlength: 40, autocomplete: 'off' }),
      grade: select(ids.grade, grades.map((g) => ({ value: g, label: g })), before.grade, '학년을 고르세요'),
      parent_phone: input(ids.parent_phone, before.parent_phone, { type: 'tel', inputmode: 'numeric', autocomplete: 'off', maxlength: 13 }),
    };
    const person: HTMLElement[] = [
      labelled(ids.student_name, '학생 이름', REQ(), controls.student_name as HTMLElement),
      labelled(ids.school, '학교', REQ(), controls.school as HTMLElement, '유치부(7세)는 비워도 됩니다.'),
      labelled(ids.grade, '학년', REQ(), controls.grade as HTMLElement),
      labelled(ids.parent_phone, '학부모 연락처', REQ(), controls.parent_phone as HTMLElement, '숫자만 적어도 됩니다. 예: 01012345678'),
    ];
    person[3].append(contactNote(controls.parent_phone as HTMLInputElement, row.id, ctx));
    const schoolLabel = person[1].querySelector('label');
    // 도움말 "유치부(7세)는 비워도 됩니다."는 넣기 양식처럼 유치부일 때만(PR #265 채점 권고 3)
    const schoolHelp = person[1].querySelector<HTMLElement>('.adm-help');
    // 칸 차례는 방문자 예약 양식(/reserve/)과 같게: 과목 · 상담 방식 · 일정 선택 → 학생 이름 · 학교 · 학년 · 학부모 연락처 → 희망 날짜 · 희망 시간(화면 통일 점검 1219 가5)
    const lead: HTMLElement[] = [];
    const tail: HTMLElement[] = [];
    const syncSchool = (grade: string) => {
      setSchoolLabel(schoolLabel, grade);
      if (schoolHelp) schoolHelp.hidden = grade !== KINDER_GRADE;
    };
    syncSchool(before.grade);
    controls.grade?.addEventListener('change', () => syncSchool(controls.grade?.value ?? ''));
    let choices: EventChoice[] = [];
    if (kind === 'event') {
      const list = (await eventChoices(ctx, str(row.center_id))) ?? [];
      const ev = (row.events as { title?: string; event_at?: string } | null) ?? null;
      choices = list;
      const opts = list.map((e) => ({ value: e.id, label: choiceLabel(e) }));
      if (before.event_id && !list.some((e) => e.id === before.event_id)) opts.unshift({ value: before.event_id, label: `${ev?.title ?? '지금 일정'} (지금 일정)` });
      controls.event_id = select(ids.event_id, opts, before.event_id, `${EVENT_GROUP}를 고르세요`);
      lead.push(labelled(ids.event_id, EVENT_PICK_LABEL, REQ(), controls.event_id, '다른 일정으로 옮기면 두 일정의 신청 수가 함께 바뀝니다. 찬 일정 · 마감된 일정은 확인한 뒤 옮깁니다.'));
    } else {
      controls.preferred_date = input(ids.preferred_date, before.preferred_date, { type: 'date', min: kstToday() });
      controls.preferred_time = select(ids.preferred_time, TIME_OPTIONS.map((t) => ({ value: t, label: t })), before.preferred_time, '희망 시간을 고르세요');
      if (before.preferred_time && !TIME_OPTIONS.includes(before.preferred_time)) {
        controls.preferred_time.prepend(h('option', { value: before.preferred_time }, `${before.preferred_time} (지금 값)`));
        controls.preferred_time.value = before.preferred_time;
      }
      tail.push(
        labelled(ids.preferred_date, '희망 날짜', REQ(), controls.preferred_date, '일요일 · 센터 정기 휴무일은 고를 수 없습니다.'),
        labelled(ids.preferred_time, '희망 시간', REQ(), controls.preferred_time),
      );
      const day = controls.preferred_date as HTMLInputElement;
      let hours: CenterHours[] = [];
      // 날짜를 바꿨을 때만(지난 예약의 다른 칸 오타만 고칠 때는 날짜를 보지 않는다 — 보낼 때 검사와 같게)
      const note = dayNote(day, controls.preferred_time, () => (day.value === before.preferred_date ? '' : dayProblem(day.value, scheduleCenter(hours.find((c) => c.id === str(row.center_id))))));
      day.after(note.el);
      void centerHours(ctx).then((list) => {
        hours = list;
        note.sync();
      });
      if (kind === 'test') {
        controls.subject = select(ids.subject, SUBJECT_OPTIONS, before.subject, '과목을 고르세요');
        lead.push(labelled(ids.subject, '과목', REQ(), controls.subject));
      }
      if (kind === 'consult') {
        controls.method = select(ids.method, METHOD_OPTIONS, before.method, '상담 방식을 고르세요');
        lead.push(labelled(ids.method, '상담 방식', REQ(), controls.method));
      }
    }
    const fields = [...lead, ...person, ...tail];
    const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-edit-error': '' });
    const save = h('button', { type: 'submit', class: 'adm-btn adm-btn--primary adm-btn--block', 'data-edit-save': '' }, INQUIRY_EDIT_TEXT.save);
    const cancel = h('button', { type: 'button', class: 'adm-btn adm-btn--block', 'data-edit-cancel': '' }, INQUIRY_EDIT_TEXT.cancel);
    const form = h(
      'form',
      { class: 'adm-edit-form', novalidate: true, 'data-edit-form': '' },
      h('p', { class: 'adm-help' }, INQUIRY_EDIT_TEXT.editHelp),
      fields,
      errorBox,
      h('div', { class: 'adm-form__actions' }, save, cancel),
    );
    clear(slot);
    slot.append(form);
    controls.student_name?.focus();

    const values = (): Record<EditField, string> => {
      const out = { ...before };
      for (const [k, c] of Object.entries(controls)) out[k as EditField] = (c as HTMLInputElement | HTMLSelectElement).value;
      return out;
    };
    const close = () => {
      clear(slot);
      openBtn.hidden = false;
      openBtn.setAttribute('aria-expanded', 'false');
      openBtn.focus();
    };
    cancel.addEventListener('click', close);
    // 고친 칸이 있으면 표시한다 — 상세 창(../submissions.ts)이 닫기 전에 버릴지 묻는다
    const mark = () => form.toggleAttribute('data-dirty', Object.keys(editChanges(kind, before, values())).length > 0);
    form.addEventListener('input', mark);
    form.addEventListener('change', mark);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorBox.hidden = true;
      clearFieldErrors(form);
      const now = values();
      const changes = editChanges(kind, before, now);
      if (!Object.keys(changes).length) {
        errorBox.textContent = INQUIRY_EDIT_TEXT.noChange;
        errorBox.hidden = false;
        revealBox(errorBox);
        return;
      }
      const centers = await centerHours(ctx);
      const errs = validateEdit(kind, now, changes, scheduleCenter(centers.find((c) => c.id === str(row.center_id))));
      if (showFieldErrors(Object.entries(errs).map(([k, m]) => [controls[k as EditField] ?? null, m]))) return;
      const ask = 'event_id' in changes ? needsConfirm(choices.find((c) => c.id === changes.event_id)) : null;
      save.disabled = true;
      cancel.disabled = true;
      const outcome = await withOverride((fullOk) => saveInquiryEdit(ctx.supabase, row.id, changes, fullOk), '옮길', ask);
      save.disabled = false;
      cancel.disabled = false;
      if (!outcome) return;
      if (outcome.kind === 'done') {
        const moved = outcome.data as { from_closed?: boolean } | null;
        const name = (changes.student_name ?? row.student_name).trim();
        if ('parent_phone' in changes) await extras?.refreshContacts(ctx);
        await refresh(`${INQUIRY_EDIT_TEXT.saved(name)}${moved?.from_closed ? ` ${INQUIRY_EDIT_TEXT.sourceStillClosed}` : ''}`);
        return;
      }
      if (outcome.kind === 'missing') {
        lock();
        return;
      }
      errorBox.textContent = failText(outcome);
      errorBox.hidden = false;
      revealBox(errorBox);
    });
  }

  return box;
}

// ── 목록 위 [직접 예약 넣기] ──────────────────────────────

/** 직접 넣기의 센터(숨긴 센터는 이름에 "(숨김)") */
type CreateCenter = AdminContext['centers'][number];

/** 이 관리자가 넣을 수 있는 센터(총괄 모든 센터 · 센터 관리자 맡은 센터 — 화면에 보이는 센터 순서) */
function createCenters(ctx: AdminContext): CreateCenter[] {
  if (ctx.isOwner) return ctx.centers;
  const mine = managedCenters(ctx.admin);
  return ctx.centers.filter((c) => mine.includes(c.id));
}

/**
 * 단추 줄의 [직접 예약 넣기]. 누르면 넣기 창. 넣으면 opened(새 예약 id, 글) — 목록을 다시 읽고 새 예약 상세를 연다(상태를 고르게).
 */
export function createButton(ctx: AdminContext, ready: Promise<EditReadiness>, opened: (id: string, message: string) => Promise<void>): HTMLElement | null {
  const centers = createCenters(ctx);
  if (!centers.length) return null;
  const btn = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-create-open': '' }, INQUIRY_EDIT_TEXT.create);
  const notReady = h('p', { class: 'adm-help', 'data-create-not-ready': '', hidden: true }, INQUIRY_EDIT_TEXT.notReady);
  const wrap = h('div', { class: 'adm-create', 'data-create-block': '' }, btn, notReady);
  const lock = () => {
    btn.disabled = true;
    notReady.hidden = false;
  };
  void ready.then((r) => {
    if (r === 'missing' || r === 'denied') lock();
  });
  btn.addEventListener('click', () => openCreate(ctx, centers, opened, lock, btn));
  return wrap;
}

function openCreate(ctx: AdminContext, centers: CreateCenter[], opened: (id: string, message: string) => Promise<void>, lock: () => void, opener: HTMLElement): void {
  const titleId = uid('dlg');
  const dialog = h('dialog', { class: 'adm-dialog', 'aria-labelledby': titleId, 'data-create-dialog': '' });
  const id = (k: string) => `${titleId}-${k}`;
  const startCenter = ctx.scope && centers.some((c) => c.id === ctx.scope) ? ctx.scope : centers.length === 1 ? centers[0].id : '';

  const centerSel = select(id('center'), centers.map((c) => ({ value: c.id, label: centerLabel(c) })), startCenter, '센터를 고르세요');
  const centerField =
    centers.length > 1
      ? labelled(id('center'), '센터', REQ(), centerSel)
      : h('div', { class: 'adm-field' }, h('p', { class: 'adm-detail__label' }, '센터'), h('p', {}, centerLabel(centers[0])));

  const kindName = `${titleId}-kind`;
  const kindBoxes = KIND_OPTIONS.map((o) => h('input', { type: 'radio', name: kindName, value: o.value, class: 'adm-check__box', 'data-create-kind': o.value }));
  const kindField = h(
    'fieldset',
    { class: 'adm-fieldset' },
    h('legend', {}, '예약 종류', REQ()),
    KIND_OPTIONS.map((o, i) => h('label', { class: 'adm-check' }, kindBoxes[i], o.label)),
  );

  const subject = select(id('subject'), SUBJECT_OPTIONS, '', '과목을 고르세요');
  const method = select(id('method'), METHOD_OPTIONS, '', '상담 방식을 고르세요');
  const eventSel = select(id('event'), [], '', `${EVENT_GROUP}를 고르세요`);
  const eventNote = h('p', { class: 'adm-help', role: 'status', 'data-create-event-note': '' });
  const date = input(id('date'), '', { type: 'date', min: kstToday() });
  const time = select(id('time'), TIME_OPTIONS.map((t) => ({ value: t, label: t })), '', '희망 시간을 고르세요');
  const interestBoxes = [...INTEREST_OPTIONS, INTEREST_OTHER].map((v) => h('input', { type: 'checkbox', class: 'adm-check__box', value: v }));
  const other = input(id('other'), '', { maxlength: INTEREST_OTHER_MAX, placeholder: INTEREST_OTHER_LABEL, 'aria-label': INTEREST_OTHER_LABEL });
  const name = input(id('name'), '', { maxlength: 20, autocomplete: 'off' });
  const school = input(id('school'), '', { maxlength: 40, autocomplete: 'off' });
  const grade = select(id('grade'), GRADE_OPTIONS.map((g) => ({ value: g, label: g })), '', '학년을 고르세요');
  const phone = input(id('phone'), '', { type: 'tel', inputmode: 'numeric', autocomplete: 'off', maxlength: 13 });
  const verbal = h('input', { id: id('verbal'), type: 'checkbox', class: 'adm-check__box', 'data-create-verbal': '' });

  const subjectField = labelled(id('subject'), '과목', REQ(), subject);
  const methodField = labelled(id('method'), '상담 방식', REQ(), method);
  const eventField = h('div', { class: 'adm-field' }, h('label', { for: id('event') }, EVENT_PICK_LABEL, REQ()), eventSel, eventNote);
  const dateField = labelled(id('date'), '희망 날짜', REQ(), date, '일요일 · 센터 정기 휴무일은 고를 수 없습니다.');
  const timeField = labelled(id('time'), '희망 시간', REQ(), time);
  const interestField = h(
    'fieldset',
    { class: 'adm-fieldset' },
    h('legend', {}, '관심 분야', OPT()),
    [...INTEREST_OPTIONS, INTEREST_OTHER].map((v, i) => h('label', { class: 'adm-check' }, interestBoxes[i], v)),
    other,
  );
  const schoolHelp = h('p', { class: 'adm-help' }, '유치부(7세)는 비워도 됩니다.');
  const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-create-error': '' });
  const save = h('button', { type: 'submit', class: 'adm-btn adm-btn--primary adm-btn--block', 'data-create-save': '' }, INQUIRY_EDIT_TEXT.createSave);
  const cancel = h('button', { type: 'button', class: 'adm-btn adm-btn--block', 'data-create-cancel': '' }, INQUIRY_EDIT_TEXT.createCancel);

  const form = h(
    'form',
    { class: 'adm-form', novalidate: true, 'data-create-form': '' },
    h('p', { class: 'adm-help' }, '전화 · 방문으로 받은 예약을 방문자 예약 양식과 같은 칸으로 넣습니다. "관리자가 넣음"과 넣은 사람이 남습니다.'),
    // 칸 차례는 방문자 예약 양식(/reserve/)과 같게 — 전화 받으며 적는 차례 = 학부모가 적은 차례(화면 통일 점검 1219 가5)
    kindField,
    centerField,
    subjectField,
    methodField,
    eventField,
    labelled(id('name'), '학생 이름', REQ(), name),
    h('div', { class: 'adm-field' }, h('label', { for: id('school') }, '학교', REQ()), school, schoolHelp),
    labelled(id('grade'), '학년', REQ(), grade),
    h('div', { class: 'adm-field' }, h('label', { for: id('phone') }, '학부모 연락처', REQ()), phone, h('p', { class: 'adm-help' }, '숫자만 적어도 됩니다. 예: 01012345678'), contactNote(phone, null, ctx)),
    dateField,
    timeField,
    interestField,
    h('div', { class: 'adm-field' }, h('label', { class: 'adm-check', for: id('verbal') }, verbal, h('span', {}, VERBAL_CONSENT_LABEL, REQ())), h('p', { class: 'adm-help' }, VERBAL_CONSENT_HELP)),
    errorBox,
    h('div', { class: 'adm-form__actions' }, save, cancel),
  );
  dialog.append(
    h(
      'div',
      { class: 'adm-dialog__head' },
      h('h2', { id: titleId, class: 'adm-dialog__title' }, INQUIRY_EDIT_TEXT.createTitle),
      h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': '닫기', 'data-create-x': '' }, '×'),
    ),
    form,
  );

  let choices: EventChoice[] = [];
  let loadedFor = '';
  const kindNow = (): InquiryKind | '' => (kindBoxes.find((b) => b.checked)?.value as InquiryKind) ?? '';
  const centerNow = () => (centers.length > 1 ? centerSel.value : centers[0].id);

  async function loadEvents(): Promise<void> {
    const c = centerNow();
    if (kindNow() !== 'event' || !c || loadedFor === c) return;
    loadedFor = c;
    eventNote.textContent = '일정을 불러오는 중…';
    const list = await eventChoices(ctx, c);
    if (loadedFor !== c) return;
    choices = list ?? [];
    clear(eventSel);
    eventSel.append(h('option', { value: '' }, `${EVENT_GROUP}를 고르세요`), ...choices.map((e) => h('option', { value: e.id }, choiceLabel(e))));
    eventNote.textContent = list === null ? '일정을 불러오지 못했습니다. 창을 닫았다 다시 열어 보세요.' : choices.length ? '' : '이 센터에 아직 시작 전인 공개 일정이 없습니다.';
  }

  /** 종류에 맞는 칸만(방문자 양식과 같음 — 설명회 참석은 희망 일시 · 관심 분야 없음, 과목은 진단 테스트만, 방식은 상담만) */
  function sync(): void {
    const k = kindNow();
    subjectField.hidden = k !== 'test';
    methodField.hidden = k !== 'consult';
    eventField.hidden = k !== 'event';
    dateField.hidden = k === 'event' || !k;
    timeField.hidden = k === 'event' || !k;
    interestField.hidden = k === 'event' || !k;
    schoolHelp.hidden = grade.value !== KINDER_GRADE;
    setSchoolLabel(form.querySelector(`label[for="${id('school')}"]`), grade.value);
    void loadEvents();
  }
  for (const b of kindBoxes) b.addEventListener('change', sync);
  centerSel.addEventListener('change', () => {
    loadedFor = '';
    sync();
    syncTime();
    day.sync();
  });
  grade.addEventListener('change', sync);
  sync();

  // 희망 시간 칸: 고른 날짜 · 센터에 맞는 시간만(방문자 예약 양식과 같은 규칙 timeChoices — 관리자 점검 1220 나-2).
  // 맞지 않는 시간은 숨기고 막는다(숨김을 따르지 않는 브라우저에서도 고를 수 없게). 고른 값이 맞지 않게 되면 비운다(보낼 때 검사는 그대로)
  let hours: CenterHours[] = [];
  function syncTime(): void {
    const fits = timeChoices(date.value, scheduleCenter(hours.find((c) => c.id === centerNow())));
    for (const o of time.options) {
      if (!o.value) continue;
      const off = !fits.includes(o.value);
      o.disabled = off;
      o.hidden = off;
    }
    if (time.value && !fits.includes(time.value)) time.value = '';
  }
  const day = dayNote(date, time, () => dayProblem(date.value, scheduleCenter(hours.find((c) => c.id === centerNow()))));
  date.after(day.el);
  date.addEventListener('input', syncTime);
  date.addEventListener('change', syncTime);
  void centerHours(ctx).then((list) => {
    hours = list;
    syncTime();
    day.sync();
  });

  const dirty = (): boolean =>
    !!(name.value.trim() || school.value.trim() || phone.value.trim() || date.value || grade.value || kindNow() || verbal.checked || interestBoxes.some((b) => b.checked));
  const stopGuard = guardLeave(dirty);
  /** 저장 전 닫기: 적은 것이 있으면 버릴지 묻는다(실수로 닫지 않게) */
  const tryClose = (): void => {
    if (dirty() && !window.confirm('적은 내용을 버리고 닫을까요? 예약은 넣지 않습니다.')) return;
    dialog.close();
  };
  cancel.addEventListener('click', tryClose);
  dialog.querySelector('[data-create-x]')?.addEventListener('click', tryClose);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    tryClose();
  });
  dialog.addEventListener('close', () => {
    stopGuard();
    dialog.remove();
    if (opener.isConnected) opener.focus();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    clearFieldErrors(form);
    const inputValue = {
      kind: kindNow(),
      event_id: eventSel.value,
      center_id: centerNow(),
      subject: subject.value,
      method: method.value,
      preferred_date: date.value,
      preferred_time: time.value,
      student_name: name.value,
      school: school.value,
      grade: grade.value,
      parent_phone: phone.value,
      privacy_agreed: verbal.checked,
      interests: interestBoxes.filter((b) => b.checked).map((b) => b.value),
      interest_other: other.value,
    };
    const hoursList = await centerHours(ctx);
    const errs = validateCreate(inputValue, scheduleCenter(hoursList.find((c) => c.id === inputValue.center_id)), centers.map((c) => c.id));
    const at: Record<string, HTMLElement | HTMLElement[]> = {
      center_id: centerSel,
      kind: kindBoxes,
      subject,
      method,
      event_id: eventSel,
      preferred_date: date,
      preferred_time: time,
      student_name: name,
      school,
      grade,
      parent_phone: phone,
      privacy_agreed: verbal,
      interests: interestBoxes,
      interest_other: other,
    };
    if (showFieldErrors(Object.entries(errs).map(([k, m]) => [at[k] ?? null, m]))) return;
    const ask = inputValue.kind === 'event' ? needsConfirm(choices.find((c) => c.id === inputValue.event_id)) : null;
    save.disabled = true;
    cancel.disabled = true;
    const outcome = await withOverride((fullOk) => createInquiry(ctx.supabase, createValues(inputValue), fullOk, ctx.admin.id), '넣을', ask);
    save.disabled = false;
    cancel.disabled = false;
    if (!outcome) return;
    if (outcome.kind === 'done' && typeof outcome.data === 'string') {
      const newId = outcome.data;
      const who = inputValue.student_name.trim();
      // 처음 상태는 예약확정(원장님 결정 2026-12-19 · 관리자 점검 1219 A-4): 서버 함수는 새 예약(new)으로 넣으므로 넣은 뒤 상태 단추와 같은 고치기로 바꾼다.
      // 바꾸지 못하면 새 예약으로 남았다고 알린다(예약은 이미 들어갔다)
      const st = await ctx.supabase.from('inquiries').update({ status: CREATE_STATUS }).eq('id', newId).select('id');
      let message: string = st.error || !(st.data ?? []).length ? CREATE_TEXT.statusFailed(who) : CREATE_TEXT.created(who);
      // 설명회 참석이면 이 신청으로 정원이 찼는지(관리자 점검 1219 B-4)
      if (inputValue.kind === 'event' && extras) {
        const seat = await extras.seatOf(ctx, inputValue.event_id);
        const full = seat ? seatFilledText(seat) : null;
        if (full) message = `${message} ${full}`;
      }
      await extras?.refreshContacts(ctx);
      dialog.close();
      await opened(newId, message);
      return;
    }
    if (outcome.kind === 'missing') {
      lock();
      dialog.close();
      toast(INQUIRY_EDIT_TEXT.notReady, 'error');
      return;
    }
    errorBox.textContent = outcome.kind === 'done' ? '넣었는지 확인하지 못했습니다. 목록을 새로 불러와 확인하세요.' : failText(outcome);
    errorBox.hidden = false;
    revealBox(errorBox);
  });

  document.body.append(dialog);
  dialog.showModal();
  (centers.length > 1 && !startCenter ? centerSel : kindBoxes[0]).focus();
}

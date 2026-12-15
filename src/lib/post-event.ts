/**
 * 설명회·간담회 일정(events) 판정 · 표시 공용 함수(글 자동화 5단계, 계획서 Ev5nT8qLw2Rk7Xc 1-J ③, docs/07 "설명회·간담회 일정(events)").
 *
 * 쓰는 곳: 안내 글(posts.template = 'event_notice')의 일정 상자 · 아래 예약 상자(post-template.ts 가 세 그리기 길에 넘김),
 * 정적 글 페이지의 브라우저 다시 판정(PostArticle.astro), 설명회 상세(/events/{id}/ · /events/?id=, hub EventDetail.astro),
 * 예약 양식의 설명회 목록(src/lib/booking.ts). 관리자 화면도 이 파일을 가져다 쓴다(판정 · 글자를 두 곳에 두지 않는다).
 *
 * - 일시 · 장소 · 대상 · 종류는 일정 표에만 있다. 안내 글은 posts.event_id 로 연결된 일정을 읽는다(값을 두 곳에 두지 않음).
 * - 정원(capacity)은 방문자에게 보이지 않는다(원장님 결정 2026-12-07). 방문자 칸 목록(EVENT_PUBLIC_COLUMNS)에도 없다.
 * - 판정: 지난 행사 = 지금 >= (ends_at 없으면 event_at). 신청 가능 = 공개 · 미마감 · 지금 < (apply_until 없으면 event_at).
 *   최종 거절은 DB 시계(supabase/event-notice.sql 묶음 5E inquiries_event_guard). 이 판정은 방문자 기기 시계를 쓴다(안내용).
 * - 표시는 한국 시간(Asia/Seoul, UTC+9 고정 · 서머타임 없음)을 직접 셈한다 — Intl 을 쓰지 않아 기기 시간대 · 빌드 환경(Node)과
 *   브라우저의 글자가 같다.
 * - 그리기: 작은 마크업 나무(EvNode) 하나를 HTML 문자열(빌드)과 DOM(브라우저, textContent 만) 두 출력이 같은 마크업으로 낸다.
 *
 * 이 파일은 다른 모듈을 import 하지 않는다(정적 글 페이지 스크립트가 작게 받고, node --test 로 바로 시험한다).
 */

// ── 자료 ────────────────────────────────────────────────

/** 종류(DB events_kind_check 와 같은 값 · 관리자 입력의 종류 고르기 순서) */
export const EVENT_KINDS = ['briefing', 'meeting', 'other'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** 종류 표시 이름(원장님 결정 2026-12-07: 그 밖의 행사 = "행사") */
export const EVENT_KIND_LABEL: Readonly<Record<EventKind, string>> = {
  briefing: '설명회',
  meeting: '간담회',
  other: '행사',
};

/** 방문자가 안내 글 · 예약에 쓰는 일정 칸(5F-1 공개 칸 안, capacity 없음) */
export const EVENT_PUBLIC_COLUMNS = 'id,center_id,kind,title,event_at,ends_at,apply_until,location,target,is_visible,is_closed';

export interface PostEvent {
  id: string;
  center_id: string | null;
  kind: EventKind;
  title: string;
  event_at: string;
  ends_at: string | null;
  apply_until: string | null;
  location: string | null;
  target: string | null;
  /** 공개 여부(방문자 조회는 RLS 가 공개 일정만 돌려준다). 관리자 미리보기는 공개된 모양을 보려면 true 로 넘긴다 */
  is_visible: boolean;
  is_closed: boolean;
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const time = (v: unknown): string | null => {
  const s = text(v);
  return s && !Number.isNaN(Date.parse(s)) ? s : null;
};

export function isEventKind(v: unknown): v is EventKind {
  return typeof v === 'string' && (EVENT_KINDS as readonly string[]).includes(v);
}

/** DB 줄 → 일정. id · 시작 시각이 없거나 틀리면 null(그리지 않음). 모르는 종류는 "행사". */
export function toPostEvent(raw: unknown): PostEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = text(r.id);
  const eventAt = time(r.event_at);
  if (!id || !eventAt) return null;
  return {
    id,
    center_id: text(r.center_id),
    kind: isEventKind(r.kind) ? r.kind : 'other',
    title: typeof r.title === 'string' ? r.title : '',
    event_at: eventAt,
    ends_at: time(r.ends_at),
    apply_until: time(r.apply_until),
    location: text(r.location),
    target: text(r.target),
    is_visible: r.is_visible !== false,
    is_closed: r.is_closed === true,
  };
}

// ── 판정 ────────────────────────────────────────────────

type Timing = Pick<PostEvent, 'event_at' | 'ends_at'>;
type Applying = Pick<PostEvent, 'event_at' | 'apply_until' | 'is_visible' | 'is_closed'>;

/** 끝나는 시각(ms): ends_at, 없으면 event_at */
export function eventEndMs(e: Timing): number {
  return Date.parse(e.ends_at ?? e.event_at);
}

/** 신청 마감 시각(ms): apply_until, 없으면 event_at */
export function applyEndMs(e: Pick<PostEvent, 'event_at' | 'apply_until'>): number {
  return Date.parse(e.apply_until ?? e.event_at);
}

/** 지난 행사: 지금 >= (ends_at 없으면 event_at) */
export function isEventPast(e: Timing, now: number): boolean {
  return now >= eventEndMs(e);
}

/** 신청 가능: 공개 · 미마감 · 지금 < (apply_until 없으면 event_at) */
export function canApply(e: Applying, now: number): boolean {
  return e.is_visible && !e.is_closed && now < applyEndMs(e);
}

/** open = 신청 받는 중, closed = 신청 마감(마감 버튼 · 신청 기간 지남 · 비공개), past = 끝난 행사 */
export type EventState = 'open' | 'closed' | 'past';

export function eventState(e: Timing & Applying, now: number): EventState {
  if (isEventPast(e, now)) return 'past';
  return canApply(e, now) ? 'open' : 'closed';
}

// ── 표시(한국 시간) ─────────────────────────────────────

const KST = 9 * 3600 * 1000;
const WEEKDAY = '일월화수목금토';

interface Kst {
  y: number;
  mo: number;
  d: number;
  wd: string;
  /** 0~23 */
  h: number;
  mi: number;
}

function kst(iso: string): Kst {
  const t = new Date(Date.parse(iso) + KST);
  return {
    y: t.getUTCFullYear(),
    mo: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
    wd: WEEKDAY[t.getUTCDay()],
    h: t.getUTCHours(),
    mi: t.getUTCMinutes(),
  };
}

/*
 * 방문자 화면의 날짜 · 시각 표기는 아래 함수 하나로 맞춘다(테스트 사이트 전수 점검 M5, 2026-12-15):
 *   날짜 "1월 16일(토)"(요일은 붙여 씀) · 해가 필요한 곳(상세)만 "2027년 1월 16일(토)"
 *   시각 "오후 2:00" · 끝 시각이 있으면 "오후 2:00–3:30" · 오전 · 오후가 갈리면 "오전 11:00–오후 12:30"
 * 쓰는 곳: 설명회 카드(hub-data formatEventDate) · 상세 · 글 일정 상자 · 마감 글자 · 예약 고르기 칸(booking eventLabel) · 창 안 예약.
 * 관리자 화면은 아직 쓰지 않는다(따로 고치는 중) — 쓸 때 eventWhenText · kstDateText · kstTimeText 를 가져다 쓴다.
 */
const day = (k: Kst) => `${k.mo}월 ${k.d}일(${k.wd})`;
const dayY = (k: Kst, withYear: boolean) => `${withYear ? `${k.y}년 ` : ''}${day(k)}`;
const ampm = (k: Kst) => (k.h < 12 ? '오전' : '오후');
const hm12 = (k: Kst) => `${k.h % 12 === 0 ? 12 : k.h % 12}:${String(k.mi).padStart(2, '0')}`;
const clock = (k: Kst) => `${ampm(k)} ${hm12(k)}`;
const sameDay = (a: Kst, b: Kst) => a.y === b.y && a.mo === b.mo && a.d === b.d;

/** 날짜(한국 시간): "1월 16일(토)", withYear 면 "2027년 1월 16일(토)" */
export function kstDateText(iso: string, withYear = false): string {
  return dayY(kst(iso), withYear);
}

/** 시각(한국 시간): "오후 2:00" · "오전 10:30" · 정오 "오후 12:00" · 자정 "오전 12:00" */
export function kstTimeText(iso: string): string {
  return clock(kst(iso));
}

/**
 * 일시 한 줄: "1월 16일(토) 오후 2:00–3:30"(withYear 면 앞에 "2027년 ").
 * 끝 시각이 없으면 시작만, 오전 · 오후가 갈리면 끝에도 적고("오전 11:00–오후 12:30"),
 * 끝이 다른 날이면 "… 오후 11:00 – 1월 1일(토) 오전 10:00"(해가 바뀌면 끝에도 해).
 */
export function eventWhenText(e: Timing, withYear = false): string {
  const a = kst(e.event_at);
  const start = `${dayY(a, withYear)} ${clock(a)}`;
  if (!e.ends_at) return start;
  const b = kst(e.ends_at);
  if (sameDay(a, b)) return `${start}–${ampm(a) === ampm(b) ? hm12(b) : clock(b)}`;
  return `${start} – ${dayY(b, a.y !== b.y)} ${clock(b)}`;
}

/** 상세 · 글 일정 상자 · 창 안 예약의 일시(해 포함): "2027년 5월 15일(토) 오전 10:30–오후 12:00" */
export function eventWhen(e: Timing): string {
  return eventWhenText(e, true);
}

/** 신청 마감 글자: "5월 13일(목) 마감"(그날 23:59 이면 날짜만) · "5월 15일(토) 오전 10:30 마감". 신청 마감 칸이 없으면 null */
export function applyUntilText(e: Pick<PostEvent, 'apply_until'>): string | null {
  if (!e.apply_until) return null;
  const k = kst(e.apply_until);
  return k.h === 23 && k.mi === 59 ? `${day(k)} 마감` : `${day(k)} ${clock(k)} 마감`;
}

/** 상자 머리의 상태 글자 */
export function eventStateText(e: Pick<PostEvent, 'apply_until'>, state: EventState): string {
  if (state === 'past') return '끝난 행사입니다';
  if (state === 'closed') return '신청 마감';
  const until = applyUntilText(e);
  return until ? `신청 받는 중 · ${until}` : '신청 받는 중';
}

/** 마감 · 끝난 뒤 안내 한 줄(설명회 · 간담회 · 행사 모두 받침 없는 말이라 "는") */
export function eventNoteText(e: Pick<PostEvent, 'kind'>, state: EventState): string | null {
  if (state === 'past') return `이 ${EVENT_KIND_LABEL[e.kind]}는 끝났습니다. 다음 설명회·간담회 일정은 설명회 목록에서 확인해 주세요.`;
  if (state === 'closed') return '신청이 마감되었습니다. 다른 설명회·간담회 일정은 설명회 목록에서 확인해 주세요.';
  return null;
}

/** 설명회 참석 예약 주소(T3 예약 양식, docs/02 의 ?type=&center= 에 일정 id). 통합 일정은 센터를 넘기지 않는다(양식에서 고름). */
export function eventReserveHref(e: Pick<PostEvent, 'id' | 'center_id'>): string {
  const params = new URLSearchParams({ type: 'event', event: e.id });
  if (e.center_id) params.set('center', e.center_id);
  return `/reserve/?${params.toString()}`;
}

/** 끝난 · 마감된 뒤 "일정 보기" 링크(원장님 결정 2026-12-07: 지금 있는 통합 설명회 목록) */
export const EVENTS_LIST_HREF = '/events/';
export const EVENTS_LIST_LABEL = '설명회·간담회 일정 보기';
export const RESERVE_LABEL = '참석 예약';
export const RESERVE_TITLE = '참석 예약';
export const RESERVE_TEXT = '미리 신청해 주세요. 회원가입 없이 신청할 수 있습니다.';
/** 글 머리의 끝남 표시 */
export const ENDED_TAG = '끝남';
/** 브라우저가 다시 읽었더니 일정이 없을 때(내려감 · 지워짐) 상태 글자 · 안내 한 줄 */
export const EVENT_GONE_STATE = '공개 끝남';
export const EVENT_GONE_NOTE = '공개가 끝난 일정입니다. 다른 설명회·간담회 일정은 설명회 목록에서 확인해 주세요.';

/**
 * 일정 상자 · 아래 칸이 그릴 수 있는 글자를 굵기별로(정적 글 페이지의 글 전용 작은 글꼴, src/lib/post-fonts.ts · PostFonts.astro).
 * 브라우저가 다시 판정해 상태가 바뀌어도(신청 중 · 마감 · 끝남 · 공개 끝남) 같은 글꼴로 그리도록 모든 상태의 글자를 넣는다.
 * 굵기는 PostArticle.astro 의 일정 상자 CSS 와 맞춘다: text 400 · medium 500(종류 · 장소 · 대상) · bold 600 이상(일시 · 마감 상태 · 버튼 · 예약 상자 제목).
 * 공용 글꼴 조각(src/styles/fonts.css)을 첫 그리기 전에 여러 개 받지 않게 한다(채점 stage5 8-1: 231 · 234 LCP 3.8~4.6s 의 원인).
 */
export function eventGlyphs(e: PostEvent): { text: string; medium: string; bold: string } {
  const states: EventState[] = ['open', 'closed', 'past'];
  return {
    text: ['일시 장소 대상', eventStateText(e, 'open'), ...states.map((s) => eventNoteText(e, s) ?? ''), EVENT_GONE_NOTE, EVENTS_LIST_LABEL, RESERVE_TEXT, '→'].join(' '),
    medium: [EVENT_KIND_LABEL[e.kind], e.location ?? '', e.target ?? ''].join(' '),
    bold: [eventWhen(e), eventStateText(e, 'closed'), eventStateText(e, 'past'), EVENT_GONE_STATE, RESERVE_LABEL, RESERVE_TITLE, '→'].join(' '),
  };
}

// ── 그리기: 마크업 나무 → HTML 문자열 / DOM ─────────────

export interface EvNode {
  tag: string;
  attrs?: Record<string, string>;
  text?: string;
  children?: EvNode[];
}

const n = (tag: string, attrs: Record<string, string>, ...children: (EvNode | string)[]): EvNode => {
  if (children.length === 1 && typeof children[0] === 'string') return { tag, attrs, text: children[0] };
  return { tag, attrs, children: children.map((c) => (typeof c === 'string' ? { tag: '#text', text: c } : c)) };
};
const arrow = (): EvNode => n('span', { 'aria-hidden': 'true' }, '→');

/** 일정 상자(글 본문 맨 위). data-ev="box" — 정적 글 페이지가 다시 판정할 때 이 칸을 바꾼다. */
export function eventBoxNode(e: PostEvent, state: EventState): EvNode {
  const kind = EVENT_KIND_LABEL[e.kind];
  const row = (label: string, value: string, cls?: string): EvNode => n('div', {}, n('dt', {}, label), n('dd', cls ? { class: cls } : {}, value));
  const facts: EvNode[] = [row('일시', eventWhen(e), 'post-ev__when')];
  if (e.location) facts.push(row('장소', e.location));
  if (e.target) facts.push(row('대상', e.target));
  const kids: EvNode[] = [
    n('p', { class: 'post-ev__head' }, n('span', { class: 'post-ev__kind' }, kind), n('span', { class: 'post-ev__state' }, eventStateText(e, state))),
    n('dl', { class: 'post-ev__facts' }, ...facts),
  ];
  if (state === 'open') {
    kids.push(n('p', { class: 'post-ev__actions' }, n('a', { class: 'post-ev__btn', href: eventReserveHref(e) }, `${RESERVE_LABEL} `, arrow())));
  } else {
    kids.push(n('p', { class: 'post-ev__note' }, eventNoteText(e, state) ?? ''));
  }
  return n('section', { class: `post-ev post-ev--${state}`, 'data-ev': 'box', 'aria-label': `${kind} 안내` }, ...kids);
}

/** 글 맨 아래 일정 목록 링크(마감 · 끝남 · 공개 끝남). data-ev="end" */
function eventListLinkNode(): EvNode {
  return n('p', { class: 'post-ev-link', 'data-ev': 'end' }, n('a', { href: EVENTS_LIST_HREF }, `${EVENTS_LIST_LABEL} `, arrow()));
}

/** 글 맨 아래: 신청 중이면 예약 상자(학급개설안내 예약 상자와 같은 모양), 아니면 일정 목록 링크. data-ev="end" */
export function eventEndNode(e: PostEvent, state: EventState): EvNode {
  if (state === 'open') {
    return n(
      'div',
      { class: 'post-cta-box', 'data-ev': 'end' },
      n('div', { class: 'post-cta-box__text' }, n('p', { class: 'post-cta-box__t' }, RESERVE_TITLE), n('p', { class: 'post-cta-box__d' }, RESERVE_TEXT)),
      n('a', { class: 'post-cta-box__btn', href: eventReserveHref(e) }, `${RESERVE_LABEL} `, arrow()),
    );
  }
  return eventListLinkNode();
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escText = (s: string) => s.replace(/[&<>]/g, (c) => ESC[c]);
const escAttr = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

/** HTML 문자열(빌드). 브라우저 innerHTML 이 내는 모양과 같게 글자는 & < > 만, 속성은 " 까지 이스케이프한다. */
export function evHtml(node: EvNode): string {
  if (node.tag === '#text') return escText(node.text ?? '');
  const attrs = Object.entries(node.attrs ?? {})
    .map(([k, v]) => ` ${k}="${escAttr(v)}"`)
    .join('');
  const inner = node.text !== undefined ? escText(node.text) : (node.children ?? []).map(evHtml).join('');
  return `<${node.tag}${attrs}>${inner}</${node.tag}>`;
}

/** DOM(브라우저, textContent 만) */
export function evDom(doc: Document, node: EvNode): Node {
  if (node.tag === '#text') return doc.createTextNode(node.text ?? '');
  const el = doc.createElement(node.tag);
  for (const [k, v] of Object.entries(node.attrs ?? {})) el.setAttribute(k, v);
  if (node.text !== undefined) el.textContent = node.text;
  else el.append(...(node.children ?? []).map((c) => evDom(doc, c)));
  return el;
}

/**
 * 정적 글 페이지 · 설명회 상세의 브라우저 다시 판정: 빌드 때 그린 일정 상자 · 아래 칸을 지금 시각으로 다시 그린다.
 * 칸이 없으면(빌드 때 일정을 못 읽음) 본문 맨 앞 · 맨 뒤에 넣는다 — 새로 그린 글과 같은 자리.
 */
export function redrawEvent(body: HTMLElement, e: PostEvent, state: EventState): void {
  const doc = body.ownerDocument;
  const box = evDom(doc, eventBoxNode(e, state));
  const end = evDom(doc, eventEndNode(e, state));
  const oldBox = body.querySelector('[data-ev="box"]');
  const oldEnd = body.querySelector('[data-ev="end"]');
  if (oldBox) oldBox.replaceWith(box);
  else body.prepend(box);
  if (oldEnd) oldEnd.replaceWith(end);
  else body.append(end);
}

/**
 * 다시 읽은 결과가 빈 응답(일정이 내려감 · 지워짐)일 때: 빌드 때 그린 일정 상자의 참석 예약 단추를 없애고
 * 상태를 "공개 끝남"으로, 아래 칸은 일정 목록 링크로 바꾼다. 일시 · 장소 줄은 그대로 둔다. 상자가 없으면(빌드 때 못 읽음) 그대로.
 */
export function markEventGone(body: HTMLElement): void {
  const doc = body.ownerDocument;
  const box = body.querySelector<HTMLElement>('[data-ev="box"]');
  if (!box) return;
  box.setAttribute('class', 'post-ev post-ev--closed');
  const st = box.querySelector('.post-ev__state');
  if (st) st.textContent = EVENT_GONE_STATE;
  box.querySelector('.post-ev__actions')?.remove();
  let note = box.querySelector('.post-ev__note');
  if (!note) {
    note = doc.createElement('p');
    note.setAttribute('class', 'post-ev__note');
    box.append(note);
  }
  note.textContent = EVENT_GONE_NOTE;
  const end = evDom(doc, eventListLinkNode());
  const oldEnd = body.querySelector('[data-ev="end"]');
  if (oldEnd) oldEnd.replaceWith(end);
  else body.append(end);
}

/**
 * 일정 상자 · 글 아래 일정 목록 링크 그리기(글 자동화 5단계). 판정 · 글자는 ./post-event.ts.
 * 작은 마크업 나무(EvNode) 하나를 HTML 문자열(빌드)과 DOM(브라우저, textContent 만) 두 출력이 같은 마크업으로 낸다.
 * 판정만 쓰는 첫 화면 묶음(통합 메인 · 센터 메인)에 그리기까지 들어가지 않게 post-event.ts 에서 나눴다(첫 화면 JS 예산, PR 344 채점 감점 4).
 */
import {
  ENROLLED_BADGE,
  enrolledNoticeText,
  EVENT_GONE_NOTE,
  EVENT_GONE_NOTE_CENTER,
  EVENT_GONE_NOTE_SHORT,
  EVENT_GONE_STATE,
  EVENT_KIND_LABEL,
  eventNoteText,
  eventReserveHref,
  eventsListLink,
  eventStateText,
  splitYearDate,
  eventTargetText,
  eventWhen,
  RESERVE_LABEL,
  type EventState,
  type PostEvent,
} from './post-event.ts';
import { callCenterFromBar } from './bottom-call.ts';

// 다시 판정(posts/event-recheck.ts)이 이 파일 하나만 늦게 받게 — post-event.ts 를 통째로 늦게 부르면 첫 화면 묶음이 그 파일을 모두 담는다
export { eventState, toPostEvent } from './post-event.ts';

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

/**
 * 일정 상자(글 본문 맨 위). data-ev="box" — 정적 글 페이지가 다시 판정할 때 이 칸을 바꾼다.
 * listLink: 마감 · 끝남 안내 아래에 일정 목록 링크 한 줄(일정 상세 쪽, PR #277 채점 권고 3). 이때 안내는 첫 문장만(링크가 "목록에서 확인"을 대신함, PR #279 채점 권고 3).
 * 글 안 상자는 글 맨 아래에 같은 링크(eventListLinkNode)가 있어 넣지 않는다.
 * center: 센터 화면에 그리면 그 센터 id — 안내 · 링크가 통합 일정표가 아니라 그 센터 공지사항을 가리킨다(post-event.ts eventsListLink).
 */
export function eventBoxNode(e: PostEvent, state: EventState, listLink = false, center: string | null = null): EvNode {
  const kind = EVENT_KIND_LABEL[e.kind];
  const row = (label: string, value: string, cls?: string): EvNode => n('div', {}, n('dt', {}, label), n('dd', cls ? { class: cls } : {}, value));
  const facts: EvNode[] = [row('일시', eventWhen(e), 'post-ev__when')];
  if (e.location) facts.push(row('장소', e.location));
  const target = eventTargetText(e);
  if (target) facts.push(row('대상', target));
  const headKids: EvNode[] = [n('span', { class: 'post-ev__kind' }, kind)];
  if (e.enrolled_only) headKids.push(n('span', { class: 'post-ev__enrolled' }, ENROLLED_BADGE));
  headKids.push(n('span', { class: 'post-ev__state' }, ...splitYearDate(eventStateText(e, state)).map((v, i) => (i % 2 ? n('span', { class: 'nb' }, v) : v))));
  const kids: EvNode[] = [n('p', { class: 'post-ev__head' }, ...headKids)];
  if (e.enrolled_only) kids.push(n('p', { class: 'post-ev__enrolled-note' }, enrolledNoticeText(e.kind)));
  kids.push(n('dl', { class: 'post-ev__facts' }, ...facts));
  if (state === 'open') {
    // 예약 행동 단추는 → 없음(→ 는 다른 쪽으로 넘어가는 더 보기 단추만 — 화면 통일 점검 2026-12-19 가1)
    kids.push(n('p', { class: 'post-ev__actions' }, n('a', { class: 'post-ev__btn', href: eventReserveHref(e) }, RESERVE_LABEL)));
  } else {
    kids.push(n('p', { class: 'post-ev__note' }, eventNoteText(e, state, listLink, center) ?? ''));
    if (listLink) kids.push(evListLine(center));
  }
  return n('section', { class: `post-ev post-ev--${state}`, 'data-ev': 'box', 'aria-label': `${kind} 안내` }, ...kids);
}

const listAnchor = (center: string | null): EvNode => {
  const { href, label } = eventsListLink(center);
  return n('a', { href }, `${label} `, arrow());
};

/** 일정 상자 안 안내 아래 일정 목록 링크 한 줄(일정 상세 쪽만) */
const evListLine = (center: string | null): EvNode => n('p', { class: 'post-ev__list' }, listAnchor(center));

/** 글 맨 아래 일정 목록 링크(마감 · 끝남 · 공개 끝남). data-ev="end" */
function eventListLinkNode(center: string | null): EvNode {
  return n('p', { class: 'post-ev-link', 'data-ev': 'end' }, listAnchor(center));
}

/** 지금 이 칸이 센터 화면에 있으면 그 센터 id(글 · 상세 article 의 data-ev-center — 센터 화면 위 바로 보기 창은 modal.ts 가 붙인다) */
const centerOf = (el: Element): string | null => el.closest<HTMLElement>('[data-ev-center]')?.dataset.evCenter || null;

/** 글 맨 아래: 마감 · 끝난 일정은 일정 목록 링크(data-ev="end"). 신청 중이면 없음 — [참석 예약]은 위 일정 상자에만(전에는 한 화면에 두 번, 2026-12-24) */
export function eventEndNode(state: EventState, center: string | null = null): EvNode | null {
  return state === 'open' ? null : eventListLinkNode(center);
}

/** 글 맨 아래 칸을 바꾼다: 새 칸이 없으면(신청 중) 있던 칸을 뺀다 */
function redrawEnd(body: HTMLElement, node: EvNode | null): void {
  body.querySelector('[data-ev="end"]')?.remove();
  if (node) body.append(evDom(body.ownerDocument, node));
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
 * 아래 고정 단추(common/BottomBar.astro)를 이 화면 일정의 지금 상태에 맞춘다: 신청 받는 중이면 [참석 예약](글 안 단추와 같은 창), 아니면 [예약하기].
 * 바로 보기 창 안(또는 창에 넣기 전)의 일정은 뒤 화면의 단추를 바꾸지 않는다.
 */
export function syncEventBar(host: HTMLElement, e: PostEvent | null): void {
  if (!host.isConnected || host.closest('dialog')) return;
  const a = host.ownerDocument.querySelector<HTMLAnchorElement>('[data-bottom-bar] a[data-base-href]');
  if (!a) return;
  a.setAttribute('href', e ? eventReserveHref(e) : (a.dataset.baseHref ?? ''));
  a.toggleAttribute('data-reserve-modal', Boolean(e));
  const label = e ? RESERVE_LABEL : '예약하기';
  if (a.textContent !== label) a.textContent = label;
}

/** 통합 머리로 보는 한 센터의 일정(브라우저 조회): 늘 보이는 [예약하기]에 그 센터를 골라 두고 아래 전화는 그 센터로 바로 건다(빌드한 /events/{id}/ 와 같게) */
export function reserveAt(center: string, tel?: string): void {
  callCenterFromBar(tel);
  const href = `/reserve/?center=${center}`;
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.site-header__cta, [data-bottom-bar] a[data-base-href]')) {
    if (a.dataset.baseHref) a.dataset.baseHref = href;
    if (a.getAttribute('href') === '/reserve/') a.setAttribute('href', href);
  }
}

/**
 * 정적 글 페이지 · 설명회 상세의 브라우저 다시 판정: 빌드 때 그린 일정 상자 · 아래 칸을 지금 시각으로 다시 그린다.
 * 칸이 없으면(빌드 때 일정을 못 읽음) 본문 맨 앞 · 맨 뒤에 넣는다 — 새로 그린 글과 같은 자리.
 */
export function redrawEvent(body: HTMLElement, e: PostEvent, state: EventState): void {
  redrawEventBox(body, e, state);
  redrawEnd(body, eventEndNode(state, centerOf(body)));
}

/**
 * 다시 읽은 결과가 빈 응답(일정이 내려감 · 지워짐)일 때: 빌드 때 그린 일정 상자의 참석 예약 단추를 없애고
 * 상태를 "공개 끝남"으로, 아래 칸은 일정 목록 링크로 바꾼다. 일시 · 장소 줄은 그대로 둔다. 상자가 없으면(빌드 때 못 읽음) 그대로.
 */
export function markEventGone(body: HTMLElement): void {
  if (!markEventBoxGone(body)) return;
  redrawEnd(body, eventListLinkNode(centerOf(body)));
}

/**
 * 일정 상자만 다시 그린다(일정 상세 쪽 — 글 아래 칸이 없음, hub/EventDetail.astro · 바로 보기 창 posts/event-recheck.ts recheckDetail).
 * 상자가 없으면 host 맨 앞에 넣는다. 글 안 상자와 같은 부품(eventBoxNode, 화면 통일 점검 2026-12-19 가2).
 * 다시 그린 상자가 빌드 때 상자와 같으면 바꾸지 않는다 — 바꾸면 상자의 큰 글자(일시 줄)가 조회 뒤에 새로 그려져
 * 첫 큰 그림(LCP)이 그만큼 늦어졌다(PR #277 채점 권고 1: 일정 상세 LCP 1.96 → 2.6초).
 */
export function redrawEventBox(host: HTMLElement, e: PostEvent, state: EventState): void {
  syncEventBar(host, state === 'open' ? e : null);
  // data-ev-list 가 있는 칸(일정 상세)은 마감 · 끝남 안내 아래 일정 목록 링크까지 — 빌드 때 상자와 같은 모양
  const box = evDom(host.ownerDocument, eventBoxNode(e, state, host.hasAttribute('data-ev-list'), centerOf(host)));
  const old = host.querySelector('[data-ev="box"]');
  if (old?.isEqualNode(box)) return;
  if (old) old.replaceWith(box);
  else host.prepend(box);
}

/** 일정 상자를 "공개 끝남"으로(참석 예약 단추를 빼고 안내 한 줄). 일시 · 장소 줄은 그대로. 상자가 없으면 false */
export function markEventBoxGone(host: HTMLElement): boolean {
  syncEventBar(host, null);
  const doc = host.ownerDocument;
  const box = host.querySelector<HTMLElement>('[data-ev="box"]');
  if (!box) return false;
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
  note.textContent = host.hasAttribute('data-ev-list') ? EVENT_GONE_NOTE_SHORT : centerOf(host) ? EVENT_GONE_NOTE_CENTER : EVENT_GONE_NOTE;
  // 일정 상세 칸: 안내 아래 일정 목록 링크(이미 있으면 그대로)
  if (host.hasAttribute('data-ev-list') && !box.querySelector('.post-ev__list')) box.append(evDom(doc, evListLine(centerOf(host))));
  return true;
}

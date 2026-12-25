/**
 * 글 바로 보기 창 그리기(PostModal.astro 가 처음 쓸 때 받는다). 계획서 Ux8Kd3Rp6Tn2Wq5 묶음 2.
 *
 * - 글 화면(정적 글 주소)의 HTML 을 받아 본문(article[data-post-article])을 그대로 창에 넣는다 — 글 화면과 같은 마크업 · 모양.
 *   그 화면의 스타일(<link> · <style>, 글자 조각 글꼴 포함)을 이 문서에 덧붙인다. 받지 못하면 글 화면으로 그냥 이동한다.
 * - <dialog>.showModal(): 뒤 화면은 inert(누르기 · 화면 읽기 도구 차단), 뒤 화면 스크롤은 공용 잠금(src/lib/scroll-lock.ts — 센터 전화 시트와 같음)으로 고정.
 *   html.pmodal-lock 은 인쇄에서 창 안 글만 찍는 표시로 남긴다(modal.css @media print).
 *   Tab 은 창 안에서 돈다(초점 가두기). Esc · 바깥 · [닫기] · [목록으로] → 기록 한 칸 뒤로(= 창 닫기). 닫으면 누른 카드로 초점이 돌아간다
 *   (목록이 그사이 · 닫은 뒤 다시 그려져 카드가 바뀌면 같은 주소 카드, 그것도 없으면 구역 제목. preventScroll — 화면은 그대로).
 * - 이전 · 다음 글: 휴대폰은 위 막대 단추, 1024px 이상은 양옆 화살표, 키보드 ← → . 주소는 replaceState 로 바꾼다(뒤로 가기 한 번이면 목록).
 * - 공유: 휴대폰 공유 창(navigator.share)이 있으면 그것, 없으면 주소 복사. 인쇄 · PDF 저장: 창 안 글만 인쇄(modal.css @media print).
 * - 움직임 줄이기: 여닫는 움직임은 modal.css 가 prefers-reduced-motion: no-preference 에서만 준다.
 * - 묶음 4: 설명회 정적 상세(/events/{id}/ · /{center}/notices/event/{id}/)도 같은 창에 연다. 안내 글이 있으면 글 화면과 같은 article[data-post-article],
 *   없으면 article[data-event-detail]. 상태 · [참석 예약]은 지금 시각으로 다시 판정.
 * - 묶음 3: [참석 예약] · [진단 테스트 예약](/reserve/?type=…)은 같은 창에 짧은 예약 양식(reserve.ts). 글 창 안에서 누르면 기록 한 칸을 더해
 *   뒤로 가기 · [닫기]가 그 글로 돌아간다. 예약 화면 문서를 받지 못하면 예약 화면으로 그냥 이동한다.
 */
// 창 모양은 처음 열 때 넣는다(?inline: 페이지 머리의 렌더를 막는 CSS 에 더하지 않게, docs/09 CSS 예산).
import modalCss from './modal.css?inline';
import { modalKind, modalPath } from './modal-path';
import { lockScroll, unlockScroll } from '../../lib/scroll-lock';
import { recordPostView } from '../../lib/post-views';
import { phoneParts } from '../../lib/booking-phone';
import type { SendResult } from './reserve';

interface Ui {
  dialog: HTMLDialogElement;
  body: HTMLElement;
  note: HTMLElement;
  toast: HTMLElement;
  prev: HTMLButtonElement[];
  next: HTMLButtonElement[];
}

let ui: Ui | null = null;
/** 창을 열기 전 문서 제목 · 누른 카드 */
let listTitle = '';
let opener: HTMLElement | null = null;
/** 누른 카드가 든 구역의 제목(닫을 때 카드가 다시 그려져 없으면 여기로) */
let returnHeading: HTMLElement | null = null;
/** 창을 연 화면의 주소(예약 양식이 센터 화면이면 그 센터를 채운다) */
let pagePath = '';
/** 창을 연 화면의 쿼리(공지 종류 · 분류를 골라 거른 목록인지) */
let pageSearch = '';
/** 지금 창에 있는 글 주소 · 이전 · 다음 글 주소 */
let current = '';
let prevHref: string | null = null;
let nextHref: string | null = null;
/** 늦게 도착한 글이 새 글을 덮지 않게 */
let ticket = 0;
let noteTimer = 0;

/** 창에 뜬 예약 양식 하나의 사정 — 떠날 때 무엇을 알릴지 정한다(알려진 한계 L6, PR #336 채점 B1) */
interface Booking {
  /** 방문자가 무언가 적거나 골랐다(접수되면 지운다) */
  touched: boolean;
  /** 요청이 나갔고 아직 답이 없다 */
  sending: boolean;
  /** 이 양식으로 접수된 예약이 있다([다른 자녀 예약하기]) */
  accepted: boolean;
  /** 보낸 예약이 접수됐는지 모른다 — 그 알림 */
  doubt: Word | null;
}
let booking: Booking | null = null;

/** 예약을 떠난 방문자에게 하는 말. 창이 열려 있으면 창 안 알림 줄, 닫혀 있으면 창 밖 알림에 보인다 */
interface Word {
  text: string;
  phone?: string | null;
  /** 보이는 시간(ms). 0 이면 다음 말이 올 때까지 */
  ms: number;
  /** 번호를 누르면 전화를 건다(접수됐는지 모를 때) */
  call?: boolean;
  /** 다른 창을 열어도 남긴다(보내는 중 · 보낸 결과) */
  keep: boolean;
}
let word: Word | null = null;
let wordTimer = 0;
/** 창을 떠났고 아직 답이 없는 예약들 */
const flying = new Set<Booking>();
/** 이 화면에서 마지막으로 접수된 때 */
let acceptedAt = -Infinity;

/** 창을 연 화면이 센터 화면이면 그 센터 id */
const pageCenter = () => (document.querySelector('[data-center-header]') ? pagePath.split('/')[1] : '');
/** 센터 화면 위 창에서 연 예약은 주소에도 그 센터를 붙인다(통합 공지 · 통합 일정의 예약 주소에는 센터가 없다) — 새로 고쳐도 · 주소를 보내도 그 센터 */
const inCenter = (path: string) => (pageCenter() && modalKind(path) === 'reserve' && !/[?&]center=/.test(path) ? `${path}&center=${pageCenter()}` : path);

const cache = new Map<string, Promise<Document>>();

/** 받을 문서 주소: 예약은 쿼리와 상관없이 예약 화면 하나(정적) */
const docPath = (path: string) => (modalKind(path) === 'reserve' ? '/reserve/' : path);

function load(view: string): Promise<Document> {
  const path = docPath(view);
  let p = cache.get(path);
  if (!p) {
    p = fetch(path, { credentials: 'same-origin' })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((html) => new DOMParser().parseFromString(html, 'text/html'));
    p.catch(() => cache.delete(path));
    cache.set(path, p);
  }
  return p;
}

/** 누르려는 낌새에 미리 받기(실패는 무시 — 누를 때 다시 받는다). */
export function prefetch(path: string): void {
  load(path).catch(() => undefined);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text) node.textContent = text;
  return node;
}

function button(cls: string, label: string, text: string, act: string): HTMLButtonElement {
  const b = el('button', { type: 'button', class: cls, 'aria-label': label, 'data-act': act }, text);
  return b;
}

function build(): Ui {
  const style = el('style', { 'data-pmodal-css': '' });
  style.textContent = modalCss;
  document.head.append(style);
  const dialog = el('dialog', { class: 'pmodal', 'aria-labelledby': 'pmodal-title' });
  const panel = el('div', { class: 'pmodal__panel' });
  const bar = el('div', { class: 'pmodal__bar' });
  const step = el('div', { class: 'pmodal__step' });
  const barPrev = button('pmodal__btn', '이전 글', '이전', 'prev');
  const barNext = button('pmodal__btn', '다음 글', '다음', 'next');
  step.append(barPrev, barNext);
  const tools = el('div', { class: 'pmodal__tools' });
  tools.append(
    button('pmodal__btn', '공유(주소 복사)', '공유', 'share'),
    button('pmodal__btn', '인쇄 · PDF 저장', '인쇄', 'print'),
    button('pmodal__btn pmodal__btn--close', '닫기', '닫기', 'close'),
  );
  bar.append(step, tools);
  const note = el('p', { class: 'pmodal__note', role: 'status' });
  const body = el('div', { class: 'pmodal__body', 'data-pmodal-body': '' });
  // 방문자가 직접 적거나 고른 것만 센다(스크립트가 채운 값 · 이벤트는 isTrusted 가 아님)
  const touch = (e: Event) => {
    if (e.isTrusted && booking && dialog.dataset.view === 'reserve') booking.touched = true;
  };
  body.addEventListener('input', touch);
  body.addEventListener('change', touch);
  // 창 밖 알림(창을 닫은 뒤 보이는 곳) — 읽기 영역은 미리 문서에 있어야 화면 읽기 도구가 바뀐 글을 읽는다
  const toast = el('p', { class: 'pmodal-toast', role: 'status' });
  document.body.append(toast);
  panel.append(bar, note, body);
  const sidePrev = button('pmodal__side pmodal__side--prev', '이전 글', '‹', 'prev');
  const sideNext = button('pmodal__side pmodal__side--next', '다음 글', '›', 'next');
  dialog.append(panel, sidePrev, sideNext);
  document.body.append(dialog);

  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    requestClose();
  });
  dialog.addEventListener('click', (e) => {
    // 바깥(창 판 밖 어두운 곳) 누르기
    if (e.target === dialog) {
      requestClose();
      return;
    }
    const target = e.target instanceof Element ? e.target : null;
    const act = target?.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act) {
      if (act === 'close') requestClose();
      else if (act === 'prev') go(prevHref);
      else if (act === 'next') go(nextHref);
      else if (act === 'share') void share();
      else if (act === 'print') window.print();
      return;
    }
    // 글 안의 링크: 이전 · 다음 글은 창 안에서, [목록으로]는 창 닫기, 그 밖은 그대로 이동
    const a = target?.closest('a[href]');
    if (!(a instanceof HTMLAnchorElement) || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    // 사진 묶음 크게 보기(lightbox.ts — 이 창 위에 겹쳐 연다. 받은 글 화면의 스크립트는 창 안에서 돌지 않으므로 여기서)
    if (a.matches('[data-lb]')) {
      e.preventDefault();
      import('./lightbox').then(
        (m) => m.openLightbox(a),
        () => location.assign(a.href),
      );
      return;
    }
    const reserve = modalPath(new URL(a.href));
    if (a.closest('.post__back, .detail__back')) {
      e.preventDefault();
      requestClose();
    } else if (reserve && modalKind(reserve) === 'reserve') {
      // 창 안의 [참석 예약] · [진단 테스트 예약]: 같은 창에 예약 양식(기록 한 칸 — 뒤로 가기면 보던 글로)
      e.preventDefault();
      const to = inCenter(reserve);
      history.pushState({ ...(history.state as object | null), pmodal: to }, '', to);
      void showView(to);
    } else if (a.matches('[data-f="prev"], [data-f="next"]')) {
      // 이전 · 다음 글: 정적 글이면 창 안에서(주소는 바꿔 끼움)
      const path = modalPath(new URL(a.href));
      if (path) {
        e.preventDefault();
        go(path);
      }
    }
  });
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') trapTab(e);
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      const t = e.target instanceof HTMLElement ? e.target : null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const href = e.key === 'ArrowLeft' ? prevHref : nextHref;
      if (!href) return;
      e.preventDefault();
      go(href);
    }
  });
  return { dialog, body, note, toast, prev: [barPrev, sidePrev], next: [barNext, sideNext] };
}

/** 창 안에서 보이는 초점 대상만 돌린다(맨 끝 → 처음, 처음 → 맨 끝). */
function trapTab(e: KeyboardEvent) {
  if (!ui) return;
  const items = [
    ...ui.dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])'),
  ].filter((n) => !n.closest('[hidden]') && n.getClientRects().length > 0);
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || !ui.dialog.contains(active))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (active === last || !ui.dialog.contains(active))) {
    e.preventDefault();
    first.focus();
  }
}

const UNSENT = '예약을 보내지 않았습니다.';
const UNSENT_MORE = '이번 예약은 보내지 않았습니다. 앞서 보낸 예약은 접수되었습니다.';
const UNSENT_WAIT = '이번 예약은 보내지 않았습니다. 앞서 보낸 예약은 결과를 확인하고 있습니다.';
const SENDING = '예약을 보내고 있습니다. 결과가 나오면 알려 드리겠습니다.';

/**
 * 예약 양식을 떠나는 지금 알릴 말(1223b L6). 적은 것이 없거나 접수를 마쳤으면(양식 숨김) 없다.
 * 요청이 이미 나갔으면 접수될 수 있으므로 "보내지 않았습니다"라고 하지 않고, 답이 오면(bookingResult) 그 결과를 알린다.
 * 요청에는 시간 제한(lib/supabase REQUEST_TIMEOUT_MS)이 있어 답은 반드시 온다.
 */
function leaveBooking(): Word | null {
  const b = booking;
  booking = null;
  if (!ui || !b) return null;
  if (b.sending) {
    flying.add(b);
    return sendingWord();
  }
  if (b.doubt) return b.doubt;
  if (!b.touched || !ui.body.querySelector('[data-booking-form]:not([hidden])')) return null;
  // 앞서 보낸 예약이 있으면 "이번 예약은"이라고 가른다(PR 336 재채점 E2) — 답을 기다리는 중이면 결과가 올 때까지 남긴다
  if (flying.size) return { text: UNSENT_WAIT, ms: 0, keep: true };
  return { text: b.accepted || Date.now() - acceptedAt < 60_000 ? UNSENT_MORE : UNSENT, ms: 6000, keep: false };
}

const sendingWord = (): Word => ({ text: SENDING, ms: 0, keep: true });

/** 보낸 예약의 결과를 알릴 말. 접수됐는지 모르면 전화할 틈이 있게 오래 두고 번호를 누를 수 있게 한다 */
const resultWord = (r: SendResult): Word => ({ text: r.text, phone: r.phone, call: r.state === 'unknown', ms: { ok: 8000, fail: 15_000, unknown: 30_000 }[r.state], keep: true });

/** 보낸 예약의 결과. 양식이 아직 창에 있으면 양식이 스스로 보이므로 기억만 하고, 떠났으면 알린다 */
function bookingResult(b: Booking, r: SendResult): void {
  b.sending = false;
  flying.delete(b);
  const result = resultWord(r);
  if (r.state === 'ok') {
    acceptedAt = Date.now();
    b.accepted = true;
    b.touched = false;
    b.doubt = null;
  } else if (r.state === 'unknown') b.doubt = result;
  if (booking !== b) tell(result);
}

function tell(next: Word | null) {
  word = next;
  window.clearTimeout(wordTimer);
  drawWord();
  if (next?.ms) wordTimer = window.setTimeout(() => tell(flying.size ? sendingWord() : null), next.ms);
}

/** 예약 알림을 지금 보이는 자리에 그리고 다른 자리는 비운다(열린 창 밖은 가려지고 화면 읽기 도구도 읽지 않는다) */
function drawWord() {
  if (!ui) return;
  window.clearTimeout(noteTimer);
  const [on, off] = ui.dialog.open ? [ui.note, ui.toast] : [ui.toast, ui.note];
  off.replaceChildren();
  on.replaceChildren(...(word ? phoneParts(word.text, word.phone, word.call) : []));
}

/** 잠깐 하는 말(주소 복사). 끝나면 남아 있는 예약 알림으로 돌아간다 */
function say(message: string) {
  if (!ui) return;
  window.clearTimeout(noteTimer);
  ui.note.textContent = message;
  noteTimer = window.setTimeout(drawWord, 4000);
}

async function share() {
  const url = location.href;
  if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: document.title, url });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    say('글 주소를 복사했습니다.');
  } catch {
    say(`주소를 복사하지 못했습니다. 주소: ${url}`);
  }
}

/** 받은 글 화면의 스타일을 이 문서에 덧붙인다. 글자 조각 글꼴(PostFonts)은 글마다 바뀌므로 바꿔 끼운다. */
async function adoptStyles(doc: Document): Promise<void> {
  const waits: Promise<void>[] = [];
  const have = new Set([...document.querySelectorAll('style')].map((s) => s.textContent ?? ''));
  for (const node of doc.head.querySelectorAll<HTMLElement>('link[rel="stylesheet"], style')) {
    if (node instanceof HTMLLinkElement) {
      const href = node.getAttribute('href');
      if (!href || [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].some((l) => l.getAttribute('href') === href)) continue;
      const link = el('link', { rel: 'stylesheet', href });
      waits.push(
        new Promise<void>((resolve) => {
          link.addEventListener('load', () => resolve(), { once: true });
          link.addEventListener('error', () => resolve(), { once: true });
        }),
      );
      document.head.append(link);
      continue;
    }
    const css = node.textContent ?? '';
    if (/@font-face[^}]*WEIZ Post/.test(css)) {
      document.head.querySelector('style[data-pmodal-font]')?.remove();
      const style = el('style', { 'data-pmodal-font': '' });
      style.textContent = css;
      document.head.append(style);
    } else if (!have.has(css)) {
      const style = el('style', { 'data-pmodal-style': '' });
      style.textContent = css;
      document.head.append(style);
      have.add(css);
    }
  }
  // 스타일이 늦으면(느린 회선) 3초 뒤 그대로 보인다.
  await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 3000))]);
}

function setStep(prev: string | null, next: string | null) {
  prevHref = prev;
  nextHref = next;
  for (const b of ui?.prev ?? []) b.disabled = !prev;
  for (const b of ui?.next ?? []) b.disabled = !next;
}

interface ListStep {
  prev: string | null;
  next: string | null;
  /** 종류 · 분류로 거른 목록(끝에서 정적 글의 이전 · 다음으로 넘어가지 않는다) */
  filtered: boolean;
  titles: Map<string, string>;
}

/**
 * 창을 연 목록 화면에 지금 보이는 글 카드 순서로 이전 · 다음을 정한다(채점 #113 막음 1: 종류를 골라 거른 목록에서 다른 종류 글로 넘어가지 않게).
 * 목록은 최신 글이 위 — 정적 글의 이전(더 오래된) · 다음(더 새) 글과 같은 뜻으로 이전 = 아래 카드, 다음 = 위 카드.
 * 지금 글이 보이는 카드에 없으면(바로 들어옴 · 목록 밖 글) null — 정적 글의 이전 · 다음을 쓴다.
 */
function listStep(path: string): ListStep | null {
  const titles = new Map<string, string>();
  const order: string[] = [];
  for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-post-modal] a[data-slot="link"]')) {
    if (a.closest('[hidden], dialog') || a.getClientRects().length === 0) continue;
    const p = modalPath(new URL(a.href));
    if (!p || modalKind(p) === 'reserve' || titles.has(p)) continue;
    order.push(p);
    titles.set(p, a.querySelector('[data-slot="title"]')?.textContent?.trim() ?? '');
  }
  const i = order.indexOf(path);
  if (i < 0) return null;
  const q = new URLSearchParams(pageSearch);
  return { prev: order[i + 1] ?? null, next: order[i - 1] ?? null, filtered: q.has('kind') || q.has('category'), titles };
}

/** 글 아래 이전 · 다음 링크도 창의 이전 · 다음과 같게 바꾼다(정적 글 쪽을 그대로 쓰는 방향은 두지 않음) */
function syncNav(article: HTMLElement, name: 'prev' | 'next', href: string | null, title: string | undefined) {
  const a = article.querySelector<HTMLAnchorElement>(`[data-f="${name}"]`);
  if (!a) return;
  a.hidden = !href;
  if (href) a.href = href;
  const t = article.querySelector<HTMLElement>(`[data-f="${name}-title"]`);
  if (t && title !== undefined) t.textContent = title;
  const nav = article.querySelector<HTMLElement>('[data-f="nav"]');
  if (nav) nav.hidden = [...nav.querySelectorAll<HTMLElement>('[data-f="prev"], [data-f="next"]')].every((x) => x.hidden);
}

/** 글 안 이전 · 다음 링크 주소(숨은 링크는 없음으로) */
function stepHref(article: HTMLElement, name: 'prev' | 'next'): string | null {
  const a = article.querySelector<HTMLAnchorElement>(`[data-f="${name}"]`);
  return a && !a.hidden && !a.closest('[hidden]') ? a.href : null;
}

async function showView(path: string): Promise<void> {
  if (!ui) return;
  const mine = ++ticket;
  current = path;
  setStep(null, null);
  const kind = modalKind(path);
  // 예약 양식에서 [닫기] · 뒤로 가기로 보던 글에 돌아가도(창은 열린 채) 창 안 알림 줄로 알린다(1223b L6). 양식을 새로 열면 "보내지 않았습니다"는 거둔다
  const left = leaveBooking();
  if (left) tell(left);
  else if (kind === 'reserve' && word && !word.keep) tell(null);
  const b: Booking = { touched: false, sending: false, accepted: false, doubt: null };
  if (kind === 'reserve') booking = b;
  // 예약 양식에서는 이전 · 다음 · 공유 · 인쇄 단추를 감춘다(modal.css [data-view='reserve'], 채점 #113 권고 1)
  ui.dialog.dataset.view = kind;
  ui.body.setAttribute('aria-busy', 'true');
  const wait = kind === 'reserve' ? '예약 양식을 불러오는 중입니다.' : kind === 'event' ? '설명회 정보를 불러오는 중입니다.' : '글을 불러오는 중입니다.';
  const loading = el('p', { class: 'pmodal__loading', role: 'status' }, wait);
  ui.body.replaceChildren(loading);
  // 못 불러온 사진 감추기(img-hide.ts)는 글을 받는 동안 함께 받아, 글 상자를 만들자마자 붙인다 — 전에는 글을 창에 넣은 뒤에
  // 받기 시작해, 조각이 사진 실패보다 늦게 오면 그 사이 깨진 그림이 보였다(조각이 오면 처음 훑기가 감췄다).
  const hiding = kind === 'reserve' ? null : import('./img-hide').catch(() => null);
  let doc: Document;
  try {
    doc = await load(path);
  } catch {
    if (mine === ticket) location.assign(path);
    return;
  }
  if (mine !== ticket) return;
  if (kind === 'reserve') {
    await adoptStyles(doc);
    if (mine !== ticket || !ui) return;
    // 창 예약 조각을 못 받으면 "불러오는 중"에 멈추지 않고 예약 화면으로 간다(글을 못 받았을 때와 같음)
    const m = await import('./reserve').catch(() => null);
    if (mine !== ticket || !ui) return;
    if (!m) {
      location.assign(path);
      return;
    }
    const body = ui.body;
    const ok = await m.renderReserve(body, path, doc, {
      pagePath,
      stillMine: () => mine === ticket,
      onSend: () => (b.sending = true),
      onResult: (r) => bookingResult(b, r),
      // 내보내지 않은 것은 같은 예약이라 — 떠날 때 "보내지 않았습니다"가 아니라 앞서 보낸 예약의 알림이 남게
      onHeld: (doubt) => {
        b.touched = false;
        if (doubt) b.doubt = resultWord(doubt);
      },
    });
    if (mine !== ticket) return;
    if (!ok) {
      location.assign(path);
      return;
    }
    body.removeAttribute('aria-busy');
    body.scrollTop = 0;
    if (doc.title) document.title = m.reserveDocTitle(path, doc.title);
    body.querySelector<HTMLElement>('#pmodal-title')?.focus({ preventScroll: true });
    return;
  }
  // 일정 주소는 안내 글이 있으면 글 화면과 같은 article, 없으면 일정 상세 article 이다(pages/events/[id].astro)
  const source = doc.querySelector<HTMLElement>(`article[data-post-article][data-mode="static"]${kind === 'event' ? ', article[data-event-detail][data-mode="static"]' : ''}`);
  if (!source) {
    location.assign(path);
    return;
  }
  await adoptStyles(doc);
  const hider = await hiding;
  if (mine !== ticket || !ui) return;
  const article = document.importNode(source, true);
  // 글 화면 스크립트는 창 안에서 돌지 않으므로 못 불러온 사진 감추기를 여기서 붙인다(img-hide.ts). 그림 error 는 나중 일이라 바로 붙이면 놓치지 않는다
  hider?.watchImages(article);
  // 글 · 설명회 화면 아래 [링크 복사]는 창 위 막대의 [공유(주소 복사)]와 겹치므로 창 안에서는 뗀다(posts/CopyLink.astro)
  for (const el of article.querySelectorAll('[data-copy-link]')) el.remove();
  // 첫 화면(목록이 아닌 화면)에서 연 창의 [목록으로]는 [닫기]와 하는 일이 같고 가는 곳도 목록이 아니어서 뗀다(구조 점검 2026-12-24 19번)
  if (!/\/(stories|notices|admission|events)\/$/.test(pagePath)) for (const el of article.querySelectorAll('.post__back, .detail__back')) el.remove();
  // 설명회 상세의 id(#event · #event-title)는 /events/ 화면의 조회용 상세와 겹치므로 뗀다(제목은 아래에서 pmodal-title)
  const detail = article.hasAttribute('data-event-detail');
  if (detail) {
    article.removeAttribute('id');
    article.setAttribute('aria-labelledby', 'pmodal-title');
  }
  const title = article.querySelector<HTMLElement>('h1');
  if (title) {
    title.id = 'pmodal-title';
    title.tabIndex = -1;
  }
  // 센터 화면 위 창이면 통합 글 · 일정이라도 "다른 일정" 링크가 그 센터 공지사항으로 가게(post-event.ts eventsListLink)
  if (pageCenter()) article.dataset.evCenter = pageCenter();
  // 통합 화면 위 창이면 "다른 일정" 링크는 통합 일정표로
  else delete article.dataset.evCenter;
  const eventId = article.dataset.eventId;
  const recheck = eventId ? await import('./event-recheck').catch(() => null) : null;
  await recheck?.settleEvent(article).catch(() => undefined);
  if (mine !== ticket || !ui) return;
  ui.body.replaceChildren(article);
  ui.body.removeAttribute('aria-busy');
  // 방문자 열람 집계(Item 156): 창에 글을 넣은 뒤 한 번(글 화면 스크립트는 창 안에서 돌지 않음). 미리 받기(load)는 세지 않는다.
  if (!detail) recordPostView(Number(article.dataset.postId));
  ui.body.scrollTop = 0;
  if (doc.title) document.title = doc.title;
  const list = listStep(path);
  if (list) {
    // 보이는 카드 순서. 거르지 않은 목록의 끝(더 보기 전)은 정적 글의 이전 · 다음으로 이어 간다
    const pick = (name: 'prev' | 'next') => {
      const href = list[name] ?? (list.filtered ? null : stepHref(article, name));
      if (list[name] || list.filtered) syncNav(article, name, href, href ? list.titles.get(href) : undefined);
      return href;
    };
    setStep(pick('prev'), pick('next'));
  } else setStep(stepHref(article, 'prev'), stepHref(article, 'next'));
  title?.focus({ preventScroll: true });
  if (eventId) void (detail ? recheck?.recheckDetail(article, eventId) : recheck?.recheckEvent(article, eventId));
}

/** 이전 · 다음 글: 정적 글이면 창 안에서(주소는 바꿔 끼움), 아니면(대체 주소) 그 화면으로 이동 */
function go(href: string | null) {
  if (!href) return;
  const path = modalPath(new URL(href, location.href));
  if (!path) {
    location.assign(href);
    return;
  }
  history.replaceState({ ...(history.state as object | null), pmodal: path }, '', path);
  void showView(path);
}

/**
 * 창 열기. push: 카드를 눌렀을 때(기록에 글 주소 한 칸) · false: 앞으로 가기로 돌아왔을 때.
 */
export async function openModal(path: string, { push, opener: from = null }: { push: boolean; opener?: HTMLElement | null }): Promise<void> {
  ui ??= build();
  if (!ui.dialog.open) {
    listTitle = document.title;
    pagePath = location.pathname;
    pageSearch = location.search;
    opener = from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    returnHeading = sectionHeading(opener);
    stopGuard();
    document.documentElement.classList.add('pmodal-lock');
    lockScroll('pmodal');
    ui.dialog.showModal();
    // 창 밖 알림은 거두되, 보내는 중 · 보낸 결과는 창 안 알림 줄로 옮긴다
    if (word?.keep) drawWord();
    else tell(null);
    ui.dialog.querySelector<HTMLElement>('[data-act="close"]')?.focus({ preventScroll: true });
  } else if (from) {
    opener = from;
    returnHeading = sectionHeading(from);
  }
  path = inCenter(path);
  // pdoc: 창을 연 문서의 주소 — 새로 고친 뒤 뒤로 · 앞으로 갈 때 그 문서를 다시 받는다(PostModal.astro). 창 안에서 넘기면 그대로 이어진다
  if (push) history.pushState({ ...(history.state as object | null), pmodal: path, pdoc: location.pathname + location.search, pfull: undefined }, '', path);
  if (path !== current || !ui.body.querySelector('[data-post-article], [data-event-detail], .pmr')) await showView(path);
}

/** 닫기 요청: 창이 연 기록 칸이 있으면 한 칸 뒤로(popstate → closeNow), 없으면 바로 닫는다. */
export function requestClose(): void {
  const state = history.state as { pmodal?: unknown } | null;
  if (typeof state?.pmodal === 'string') history.back();
  else closeNow();
}

/**
 * 창을 닫고 초점을 돌린다(Esc · [닫기] · 바깥 · 뒤로 가기 모두 이 길, 방문자 점검 2026-12-18 G1).
 * 이전 · 다음으로 다른 글에 갔으면 그 글의 카드, 아니면 누른 카드 → 목록이 다시 그려져 없어졌으면 같은 주소 카드 → 그것도 없으면 구역 제목.
 */
export function closeNow(): void {
  if (!ui?.dialog.open) return;
  ticket += 1;
  // 적던 예약 양식을 보내지 않고 닫으면 알린다 — 전에는 아무 말 없이 보던 글로 돌아가 보냈는지 알 수 없었다(알려진 한계 L6, 채점 #295).
  // 접수가 끝났으면(양식 대신 접수 안내) 알리지 않는다. 보내기 전 기다리는 사이 닫으면 보내지 않으므로(reserve.ts stillMine) 알린다.
  // 창 안 알림 줄에 아직 떠 있던 예약 알림은 창 밖 알림으로 옮긴다([닫기]를 빠르게 두 번 — PR #336 채점 D2).
  const left = leaveBooking() ?? word;
  ui.dialog.close();
  document.documentElement.classList.remove('pmodal-lock');
  unlockScroll('pmodal');
  ui.body.replaceChildren();
  document.title = listTitle;
  const openedPath = opener instanceof HTMLAnchorElement ? new URL(opener.href).pathname : '';
  const moved = current && current !== openedPath ? cardFor(current) : null;
  const path = moved ? current : openedPath;
  const target = moved ?? (opener && shown(opener) ? opener : null) ?? cardFor(openedPath) ?? (returnHeading && shown(returnHeading) ? returnHeading : null);
  current = '';
  if (target) returnFocus(target, path, returnHeading);
  tell(left);
}

const shown = (node: HTMLElement) => node.isConnected && !node.closest('[hidden], dialog') && node.getClientRects().length > 0;

/** 목록 안 그 주소의 보이는 카드 링크(창 안 · 숨은 링크 제외) */
function cardFor(path: string): HTMLElement | null {
  if (!path) return null;
  return [...document.querySelectorAll<HTMLAnchorElement>('[data-post-modal] a[href]')].find((a) => new URL(a.href).pathname === path && shown(a)) ?? null;
}

/** 카드가 든 구역의 제목(구역 aria-labelledby → 구역 첫 제목 → 화면 h1). 열 때 정해 둔다(닫을 때 카드가 없을 수 있음). */
function sectionHeading(from: HTMLElement | null): HTMLElement | null {
  const section = from?.closest('section');
  const labelled = section?.getAttribute('aria-labelledby');
  return (labelled ? document.getElementById(labelled) : null) ?? section?.querySelector<HTMLElement>('h1, h2, h3') ?? document.querySelector<HTMLElement>('main h1');
}

/**
 * 돌아갈 곳에 초점(preventScroll — 화면이 튀지 않게). 초점을 둔 뒤 목록이 늦게 다시 그려져(조회가 창을 닫은 뒤 도착) 그 카드가 빠지면
 * 같은 주소 카드 → 구역 제목으로 다시 옮긴다. 방문자가 초점을 다른 곳으로 옮기면 지켜보기를 멈춘다.
 */
function returnFocus(target: HTMLElement, path: string, heading: HTMLElement | null): void {
  stopGuard();
  if (!target.matches('a[href], button, input, select, textarea, [tabindex]')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  if (document.activeElement !== target) return;
  const watch = new MutationObserver(() => {
    if (target.isConnected) return;
    stopGuard();
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    const next = cardFor(path) ?? (heading && shown(heading) ? heading : null);
    if (next) returnFocus(next, path, heading);
  });
  // 카드가 빠질 때 나는 focusout 은 위 지켜보기(마이크로태스크)가 먼저 처리한다. 카드가 그대로 있는데 초점이 떠났으면 멈춘다.
  const left = () => setTimeout(() => target.isConnected && stopGuard());
  target.addEventListener('focusout', left);
  watch.observe(document.body, { childList: true, subtree: true });
  guard = () => {
    watch.disconnect();
    target.removeEventListener('focusout', left);
  };
}

let guard: (() => void) | null = null;
function stopGuard(): void {
  guard?.();
  guard = null;
}

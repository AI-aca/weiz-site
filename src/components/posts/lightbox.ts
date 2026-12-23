/**
 * 사진 묶음 크게 보기(계획서 Kc7Lq2Wx9Tn4Rb8 8-2). 묶음 사진(a[data-lb], src/lib/post-body.ts bundleHtml)을 누르면 처음 쓸 때 이 조각을 받는다
 * — 글 화면 스크립트(PostArticle.astro)와 바로 보기 창(modal.ts)이 누르기만 듣고, 첫 화면 JS 에는 들지 않는다.
 *
 * - 화면 전체 <dialog>.showModal(): 뒤 화면은 inert, 스크롤은 공용 잠금(scroll-lock.ts). 바로 보기 창 위에 겹쳐 열려도 맨 위 창이다.
 * - 원본(링크 주소)을 원래 비율로 크게. 그 묶음 안 사진만 넘긴다(이전 · 다음 단추 44px, ← →, 손가락 좌우 밀기). 저절로 넘기지 않는다.
 * - 닫기: [닫기] · Esc · 바깥(사진 밖 어두운 곳) · 뒤로 가기. 열 때 기록 한 칸을 더해 뒤로 가기가 창만 닫는다(같은 주소 — 바로 보기 창의
 *   기록 칸 pmodal 은 그대로 둔다). 관리자 미리보기(iframe) 안에서는 기록을 건드리지 않는다. 닫으면 누른 사진으로 초점이 돌아간다.
 * - 사진 설명(alt)은 장마다 아래에 글자로, 몇 번째인지(3 / 12)는 위에.
 */
import css from './lightbox.css?inline';
import { lockScroll, unlockScroll } from '../../lib/scroll-lock';

interface Shot {
  full: string;
  /** 화면에 이미 받아 둔 작은 판(묶음 격자 그림의 currentSrc) — 원본을 받는 동안 같은 자리에 깐다. 받지 않은 그림이면 빈 글자 */
  thumb: string;
  alt: string;
  width: number | null;
  height: number | null;
}

interface Ui {
  dialog: HTMLDialogElement;
  img: HTMLImageElement;
  note: HTMLElement;
  count: HTMLElement;
  cap: HTMLElement;
  prev: HTMLButtonElement;
  next: HTMLButtonElement;
  close: HTMLButtonElement;
}

const LOCK = 'plb';
/** 손가락 밀기로 넘기는 가로 거리(px) */
const SWIPE = 48;

let ui: Ui | null = null;
let shots: Shot[] = [];
let at = 0;
let opener: HTMLElement | null = null;
/** 열 때 기록 칸을 더했는지 */
let pushed = false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text) node.textContent = text;
  return node;
}

const size = (v: string | null | undefined) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

function build(): Ui {
  const style = el('style', { 'data-plb-css': '' });
  style.textContent = css;
  document.head.append(style);
  const dialog = el('dialog', { class: 'plb', 'aria-label': '사진 크게 보기' });
  const top = el('div', { class: 'plb__top' });
  const count = el('p', { class: 'plb__count', 'aria-live': 'polite' });
  const close = el('button', { type: 'button', class: 'plb__btn', 'data-plb': 'close' }, '닫기');
  top.append(count, close);
  const stage = el('div', { class: 'plb__stage', 'data-plb-stage': '' });
  // draggable=false: 마우스로 밀 때 그림 끌기가 시작되어 pointercancel 로 밀기가 끊기지 않게
  const img = el('img', { class: 'plb__img', alt: '', decoding: 'async', draggable: 'false' });
  // 받지 못함 알림(aria-live — 화면 읽기 도구가 읽는다). 받는 중 표시와 같은 자리에 겹친다(lightbox.css)
  const note = el('p', { class: 'plb__note', 'aria-live': 'polite' });
  stage.append(img, note);
  // 원본이 오면 깔아 둔 작은 판 · 받는 중 표시를 뗀다
  const loaded = () => {
    img.style.backgroundImage = '';
    stage.removeAttribute('data-loading');
    stage.removeAttribute('aria-busy');
  };
  img.addEventListener('load', loaded);
  // 원본을 받지 못하면(PR 332 채점 D2 — 작은 판까지 떼어 깨진 그림이 남았다) 이미 받아 둔 작은 판을 그림으로 그대로 보여 주고 알린다.
  // 작은 판이 없거나 작은 판도 못 받으면 알림만(깨진 그림 대신 대체 글).
  img.addEventListener('error', () => {
    loaded();
    const thumb = img.dataset.thumb ?? '';
    const useThumb = thumb !== '' && img.getAttribute('src') !== thumb;
    note.textContent = useThumb ? '원본을 불러오지 못해 작은 사진으로 보여 줍니다' : '사진을 불러오지 못했습니다';
    if (useThumb) img.src = thumb;
  });
  const bottom = el('div', { class: 'plb__bottom' });
  const prev = el('button', { type: 'button', class: 'plb__btn', 'data-plb': 'prev', 'aria-label': '이전 사진' }, '‹ 이전');
  const cap = el('p', { class: 'plb__cap' });
  const next = el('button', { type: 'button', class: 'plb__btn', 'data-plb': 'next', 'aria-label': '다음 사진' }, '다음 ›');
  bottom.append(prev, cap, next);
  dialog.append(top, stage, bottom);
  document.body.append(dialog);

  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    requestClose();
  });
  dialog.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    const act = t?.closest<HTMLElement>('[data-plb]')?.dataset.plb;
    if (act === 'close') requestClose();
    else if (act === 'prev') step(-1);
    else if (act === 'next') step(1);
    // 사진 밖(어두운 곳) 누르기
    else if (t === dialog || t === stage) requestClose();
  });
  dialog.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      step(e.key === 'ArrowLeft' ? -1 : 1);
    } else if (e.key === 'Tab') trapTab(e);
  });
  // 손가락 좌우 밀기(세로 밀기 · 두 손가락 확대는 브라우저 몫 — plb__stage touch-action: pan-y pinch-zoom)
  let start: { x: number; y: number; id: number } | null = null;
  // 밀기 끝의 click 이 "사진 밖 누르기"로 닫지 않게(손가락을 다시 대면 지움)
  let swiped = false;
  stage.addEventListener('pointerdown', (e) => {
    swiped = false;
    start = e.isPrimary ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null;
  });
  stage.addEventListener('pointercancel', () => {
    start = null;
  });
  stage.addEventListener('pointerup', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    start = null;
    if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(dy) * 1.5) {
      e.preventDefault();
      swiped = true;
      step(dx < 0 ? 1 : -1);
    }
  });
  stage.addEventListener(
    'click',
    (e) => {
      if (!swiped) return;
      swiped = false;
      e.stopPropagation();
    },
    true,
  );
  window.addEventListener('popstate', () => {
    if (ui?.dialog.open && !(history.state as { plb?: unknown } | null)?.plb) closeNow();
  });
  return { dialog, img, note, count, cap, prev, next, close };
}

/** 창 안에서 보이는 단추만 돈다(처음 ↔ 맨 끝) */
function trapTab(e: KeyboardEvent) {
  if (!ui) return;
  const items = [ui.close, ui.prev, ui.next].filter((b) => !b.disabled);
  if (!items.length) return;
  const i = items.indexOf(document.activeElement as HTMLButtonElement);
  const nextAt = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i < 0 || i === items.length - 1 ? 0 : i + 1;
  e.preventDefault();
  items[nextAt].focus();
}

function show() {
  if (!ui) return;
  const s = shots[at];
  const { img } = ui;
  // 크기를 먼저 바꿔 자리를 잡고(원래 비율), 그다음 주소 — 앞 사진이 새 비율로 늘어나 보이지 않게
  img.removeAttribute('src');
  if (s.width && s.height) {
    img.setAttribute('width', String(s.width));
    img.setAttribute('height', String(s.height));
    // 받기 전에도 자리를 잡게 비율 · 원래 폭(lightbox.css .plb__img)
    img.style.setProperty('--plb-ar', String(s.width / s.height));
    img.style.setProperty('--plb-w', `${s.width}px`);
  } else {
    img.removeAttribute('width');
    img.removeAttribute('height');
    img.style.removeProperty('--plb-ar');
    img.style.removeProperty('--plb-w');
  }
  img.alt = s.alt;
  // 받는 동안(마지막 점검 1223b N2 — 빈 남색 창): 자리(비율)를 아는 사진이면 이미 받아 둔 작은 판을 같은 상자에 깔고, 받는 중 표시를 둔다.
  // 상자 크기는 비율 · 원래 폭으로 이미 정해져(lightbox.css) 원본이 와도 자리가 움직이지 않는다. 움직임(애니메이션)은 없다
  const stage = img.parentElement;
  img.style.backgroundImage = s.thumb && s.width && s.height ? `url(${JSON.stringify(s.thumb)})` : '';
  img.dataset.thumb = s.thumb;
  ui.note.textContent = '';
  stage?.setAttribute('data-loading', '');
  stage?.setAttribute('aria-busy', 'true');
  img.src = s.full;
  if (img.complete && img.naturalWidth > 0) {
    img.style.backgroundImage = '';
    stage?.removeAttribute('data-loading');
    stage?.removeAttribute('aria-busy');
  }
  ui.count.textContent = `${at + 1} / ${shots.length}`;
  ui.cap.textContent = s.alt;
  ui.prev.disabled = at === 0;
  ui.next.disabled = at === shots.length - 1;
  ui.dialog.dataset.single = shots.length === 1 ? '1' : '';
}

function step(d: number) {
  const to = at + d;
  if (to < 0 || to >= shots.length || to === at) return;
  at = to;
  show();
  // 끝에 닿아 누른 단추가 꺼지면 초점이 사라지지 않게 반대 단추로
  const active = document.activeElement;
  if (active instanceof HTMLButtonElement && active.disabled) (d < 0 ? ui?.next : ui?.prev)?.focus();
}

/** 묶음 사진 링크 하나를 눌렀을 때. 같은 묶음(.post-bundle)의 사진들을 차례로 넘긴다 */
export function openLightbox(link: HTMLAnchorElement): void {
  const group = link.closest('.post-bundle');
  const links = group ? [...group.querySelectorAll<HTMLAnchorElement>('a[data-lb]')] : [link];
  shots = links.map((a) => {
    const im = a.querySelector('img');
    const thumb = im && im.complete && im.naturalWidth > 0 ? im.currentSrc : '';
    return { full: a.href, thumb, alt: im?.alt ?? '', width: size(im?.getAttribute('width')), height: size(im?.getAttribute('height')) };
  });
  at = Math.max(0, links.indexOf(link));
  opener = link;
  ui ??= build();
  show();
  if (!ui.dialog.open) {
    ui.dialog.showModal();
    lockScroll(LOCK);
    // 뒤로 가기 = 닫기. 관리자 미리보기(iframe)는 부모 화면 기록을 건드리지 않게 빼고, 같은 주소에 표시만 더한다
    if (window.parent === window) {
      history.pushState({ ...(history.state as object | null), plb: 1 }, '');
      pushed = true;
    }
  }
  ui.close.focus({ preventScroll: true });
}

/** 닫기 요청: 연 기록 칸이 남아 있으면 한 칸 뒤로(popstate → closeNow), 아니면 바로 닫는다 */
export function requestClose(): void {
  if (pushed && (history.state as { plb?: unknown } | null)?.plb) history.back();
  else closeNow();
}

export function closeNow(): void {
  if (!ui?.dialog.open) return;
  pushed = false;
  ui.dialog.close();
  ui.img.removeAttribute('src');
  unlockScroll(LOCK);
  if (opener?.isConnected) opener.focus({ preventScroll: true });
  opener = null;
}

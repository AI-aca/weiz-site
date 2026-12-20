/**
 * /results/ 긴 구분 접기 · 펴기(Item 131). 그리기는 results-view.ts(나머지 칸 .res-more · 단추 [data-res-fold]), 모양은 ResultsPage.astro.
 *
 * - HTML 에는 모든 줄이 있다. 페이지의 작은 인라인 스크립트가 html[data-res-fold] 를 붙여야만 CSS 가 나머지 칸을 감춘다
 *   → 스크립트 꺼짐 · 검색 로봇은 모두 펼친 꼴, 첫 그리기 전에 접혀 있어 화면이 밀리지 않는다.
 * - 찾기(Ctrl+F): hidden="until-found" 를 아는 브라우저(Chrome · Edge · Firefox)는 접힌 칸도 찾고, 찾으면 그 구분을 편다(beforematch).
 *   모르는 브라우저는 CSS(display: none)로 감추고 찾기는 펼친 뒤에 걸린다.
 * - 인쇄 · PDF 저장은 모두 펼친 꼴(CSS @media print, 인쇄 전후 이벤트로도 한 번 더).
 * - 펼친 구분은 history.state 에 적어 둔다 — 다른 화면에 갔다가 뒤로 · 앞으로 오거나 새로고침해도 펼친 채로 돌아온다.
 * - 스크롤 자리(keepScroll): 브라우저가 자리를 되돌리는 때는 아직 접혀 있어 페이지가 짧아 깊은 자리가 잘렸다(채점 #270 막는 문제 1).
 *   이 페이지는 브라우저 자리 되돌리기를 끄고('manual'), 스크롤이 멈출 때 · 떠날 때 화면에 보이던 목록 요소 하나와 그 화면 위치를
 *   history.state 에 적어 두었다가, 돌아오면 펼침을 먼저 되살리고 그 요소를 같은 화면 위치에 직접 놓는다.
 *   bfcache 복원은 화면이 그대로라 손대지 않는다. 같은 페이지 안 기록(바로가기 #res-…)도 popstate 에서 같은 방법으로.
 *   떠날 때(pagehide) 적기는 페이지가 bfcache 에 들어가지 않을 때만 한다 — bfcache 에 들어가는 페이지가 pagehide 에서 history.replaceState 를
 *   부르면 크롬이 그 페이지를 bfcache 에서 내쫓아(IgnoreEventAndEvict) 뒤로 가기가 새로 읽기가 됐다(방문자 다듬기 4, Lighthouse bf-cache 실패).
 *   bfcache 에 들어가는 때는 화면 · 기록이 그대로 남고, 자리는 스크롤이 멈출 때와 링크를 누를 때 이미 적어 둔다.
 * - 단추는 aria-expanded · aria-controls(나머지 칸 id 들)로 화면 읽기 도구에 펼침 상태를 알린다.
 */
import { foldLabel } from './results-view.ts';

const STATE_KEY = 'resOpen';
const SCROLL_KEY = 'resScroll';
/** 자리 기준으로 삼는 요소(목록 안 줄 · 학년도 · 학교 띠 · 구분 띠) */
const ANCHORS = '.res-row, .res-yr__t, .res-sch__t, .res-band';
const findable = typeof document !== 'undefined' && 'onbeforematch' in document.documentElement;

function savedOpen(): Set<string> {
  const v = (history.state as Record<string, unknown> | null)?.[STATE_KEY];
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
}

/** 접는 구분 칸들을 지금 상태로 맞춘다. 다시 그릴 때마다(범위 · 기간 · 새 자료) 부른다. 펼친 구분은 그대로 펼친다. */
export function setupFold(body: HTMLElement): void {
  const open = savedOpen();
  for (const cat of body.querySelectorAll<HTMLElement>('.res-cat[data-res-folds]')) apply(cat, open.has(cat.id));
  if (findable) document.documentElement.setAttribute('data-res-find', '');
  if (body.dataset.resFoldReady) return;
  body.dataset.resFoldReady = '1';

  body.addEventListener('click', (ev) => {
    const btn = (ev.target as Element).closest<HTMLButtonElement>('button[data-res-fold]');
    const cat = btn?.closest<HTMLElement>('.res-cat');
    if (!btn || !cat) return;
    const willOpen = btn.getAttribute('aria-expanded') !== 'true';
    // 접으면 단추가 위로 올라간다 — 누른 단추가 화면의 같은 자리에 남게 스크롤을 옮긴다(접은 뒤 어디인지 잃지 않게)
    const before = btn.getBoundingClientRect().top;
    apply(cat, willOpen);
    remember(cat.id, willOpen);
    if (!willOpen) window.scrollBy(0, btn.getBoundingClientRect().top - before);
  });
  // 찾기로 접힌 칸의 글자를 찾았다: 그 구분을 편다(브라우저가 찾은 칸의 hidden 은 이미 지웠다)
  body.addEventListener('beforematch', (ev) => {
    const cat = (ev.target as Element).closest<HTMLElement>('.res-cat[data-res-folds]');
    if (!cat || cat.hasAttribute('data-open')) return;
    apply(cat, true);
    remember(cat.id, true);
  });
  // 인쇄 · PDF 저장: 모두 펼친 꼴(CSS 도 같지만 until-found 칸을 확실히 그리게), 끝나면 되돌린다
  let printed: HTMLElement[] = [];
  window.addEventListener('beforeprint', () => {
    printed = [...body.querySelectorAll<HTMLElement>('.res-cat[data-res-folds]:not([data-open])')];
    for (const cat of printed) showMore(cat, true);
  });
  window.addEventListener('afterprint', () => {
    for (const cat of printed) if (!cat.hasAttribute('data-open')) showMore(cat, false);
    printed = [];
  });
}

function showMore(cat: HTMLElement, shown: boolean): void {
  for (const more of cat.querySelectorAll<HTMLElement>('.res-more')) {
    if (shown || !findable) more.removeAttribute('hidden');
    else more.setAttribute('hidden', 'until-found');
  }
}

function apply(cat: HTMLElement, open: boolean): void {
  cat.toggleAttribute('data-open', open);
  showMore(cat, open);
  const btn = cat.querySelector<HTMLButtonElement>('button[data-res-fold]');
  if (!btn) return;
  btn.setAttribute('aria-expanded', String(open));
  btn.textContent = foldLabel(btn.dataset.label ?? '', btn.dataset.total ?? '', open);
}

function remember(id: string, open: boolean): void {
  const set = savedOpen();
  if (open) set.add(id);
  else set.delete(id);
  writeState({ [STATE_KEY]: [...set] });
}

function writeState(patch: Record<string, unknown>): void {
  try {
    history.replaceState({ ...((history.state as Record<string, unknown> | null) ?? {}), ...patch }, '');
  } catch {
    // Safari 는 짧은 사이에 너무 자주 부르면 거절한다 — 이번 기록만 건너뛴다(펼침 · 자리는 다음 기록에 남는다)
  }
}

interface SavedScroll {
  y: number;
  /** ANCHORS 순서 번호와 떠날 때 그 요소 위끝의 화면 위치 */
  i: number;
  off: number;
}

/** 화면 위쪽 40% 자리에 걸친 목록 요소를 기준으로 고른다(머리 · 바로가기 줄 · 하단 바 밑이 아니게) */
function anchorNow(body: HTMLElement): SavedScroll {
  const y = Math.round(window.scrollY);
  const hit = document.elementFromPoint(window.innerWidth / 2, Math.round(window.innerHeight * 0.4));
  const el = hit?.closest<HTMLElement>(ANCHORS) ?? hit?.closest<HTMLElement>('.res-yr, .res-sch, .res-cat')?.querySelector<HTMLElement>(ANCHORS) ?? null;
  if (!el || !body.contains(el)) return { y, i: -1, off: 0 };
  const i = [...body.querySelectorAll(ANCHORS)].indexOf(el);
  return { y, i, off: Math.round(el.getBoundingClientRect().top) };
}

function readSaved(): SavedScroll | null {
  const v = (history.state as Record<string, unknown> | null)?.[SCROLL_KEY] as Partial<SavedScroll> | undefined;
  return v && typeof v.y === 'number' && typeof v.i === 'number' && typeof v.off === 'number' ? (v as SavedScroll) : null;
}

/**
 * 뒤로 · 앞으로 가기 · 새로고침 때 떠나기 전 자리로(펼침은 setupFold 가 먼저 되살린 뒤 부른다). 페이지마다 한 번.
 * 이 페이지는 브라우저 자리 되돌리기를 끈다(ResultsPage.astro 인라인 스크립트가 맨 먼저 history.scrollRestoration = 'manual') —
 * 브라우저가 접힌 짧은 페이지에서 자리를 잘라 둔 뒤라 맞출 수 없었다. 대신 기록마다(바로가기 #res-… 로 생긴 기록 포함) 자리를 적어 두고 여기서 되돌린다.
 * 그리기 미룸 칸(content-visibility)과 늦게 오는 글꼴로 높이가 조금 바뀌므로 다음 두 그림과 load 때 한 번 더 맞춘다 — 사용자가 손대면 멈춘다.
 */
export function keepScroll(body: HTMLElement): void {
  if (!('scrollRestoration' in history)) return;
  history.scrollRestoration = 'manual';
  let touched = false;
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const) window.addEventListener(type, () => (touched = true), { capture: true, passive: true });

  const restore = (saved: SavedScroll) => {
    touched = false;
    const el = saved.i >= 0 ? body.querySelectorAll<HTMLElement>(ANCHORS)[saved.i] : undefined;
    // 기준 요소가 든 구분은 그리기 미룸을 풀어 둔다 — Firefox · Safari 는 미룬 칸 안 위치를 재 주지 않고, Safari 는 다시 미루는 순간
    // 그 칸을 짐작 높이로 줄여 자리가 잘렸다. 보고 있던 구분 하나만 늘 그리는 값이라 그대로 둔다.
    const cat = el?.closest<HTMLElement>('.res-cat');
    if (cat) cat.style.contentVisibility = 'visible';
    const place = () => {
      if (touched) return;
      const top = el && el.getClientRects().length ? el.getBoundingClientRect().top + window.scrollY - saved.off : saved.y;
      window.scrollTo({ top, behavior: 'instant' });
    };
    place();
    requestAnimationFrame(() => {
      place();
      requestAnimationFrame(place);
    });
    if (document.readyState !== 'complete')
      window.addEventListener(
        'load',
        () => {
          place();
          requestAnimationFrame(place);
        },
        { once: true },
      );
  };

  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const saved = readSaved();
  if (saved && (nav?.type === 'reload' || nav?.type === 'back_forward')) restore(saved);

  let timer = 0;
  const save = () => writeState({ [SCROLL_KEY]: anchorNow(body) });
  // 스크롤이 멈추면 지금 기록에 적는다. 떠날 때 · 바로가기를 누르기 직전(새 기록이 생기기 전)에도 적는다
  window.addEventListener(
    'scroll',
    () => {
      clearTimeout(timer);
      timer = window.setTimeout(save, 300);
    },
    { passive: true },
  );
  window.addEventListener('pagehide', (ev) => {
    if (!ev.persisted) save();
  });
  document.addEventListener(
    'click',
    (ev) => {
      // 링크를 누르면(바로가기 #res-… · 다른 화면) 새 기록이 생기거나 떠나기 전에 지금 자리를 적는다
      if ((ev.target as Element).closest?.('a[href]')) {
        clearTimeout(timer);
        save();
      }
    },
    true,
  );
  // 같은 페이지 안 기록 오가기(바로가기 뒤 뒤로 가기 등): 그 기록에 적힌 자리로
  window.addEventListener('popstate', () => {
    const s = readSaved();
    if (s) restore(s);
  });
  // 바로가기(#res-…)로 새 기록이 생기면 그 기록에도 펼친 구분을 옮겨 적는다(새 기록은 state 가 비어 있다)
  window.addEventListener('hashchange', () => {
    writeState({ [STATE_KEY]: [...body.querySelectorAll<HTMLElement>('.res-cat[data-open]')].map((c) => c.id) });
  });
}

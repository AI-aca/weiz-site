/**
 * /results/ 긴 구분 접기 · 펴기(Item 131). 그리기는 results-view.ts(나머지 칸 .res-more · 단추 [data-res-fold]), 모양은 ResultsPage.astro.
 *
 * - HTML 에는 모든 줄이 있다. 페이지의 작은 인라인 스크립트가 html[data-res-fold] 를 붙여야만 CSS 가 나머지 칸을 감춘다
 *   → 스크립트 꺼짐 · 검색 로봇은 모두 펼친 꼴, 첫 그리기 전에 접혀 있어 화면이 밀리지 않는다.
 * - 찾기(Ctrl+F): hidden="until-found" 를 아는 브라우저(Chrome · Edge · Firefox)는 접힌 칸도 찾고, 찾으면 그 구분을 편다(beforematch).
 *   모르는 브라우저는 CSS(display: none)로 감추고 찾기는 펼친 뒤에 걸린다.
 * - 인쇄 · PDF 저장은 모두 펼친 꼴(CSS @media print, 인쇄 전후 이벤트로도 한 번 더).
 * - 펼친 구분은 history.state 에 적어 둔다 — 다른 화면에 갔다가 뒤로 오면(페이지를 다시 그려도) 펼친 채로 돌아와 스크롤 자리가 맞는다.
 * - 단추는 aria-expanded · aria-controls(나머지 칸 id 들)로 화면 읽기 도구에 펼침 상태를 알린다.
 */
import { foldLabel } from './results-view.ts';

const STATE_KEY = 'resOpen';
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
  history.replaceState({ ...((history.state as Record<string, unknown> | null) ?? {}), [STATE_KEY]: [...set] }, '');
}

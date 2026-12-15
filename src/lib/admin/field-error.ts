/**
 * 관리자 입력 화면 오류 — 모든 입력 화면이 같은 방식으로 알린다(총괄 결정 2026-12-15, 관리자 화면 통일 PR #141 후속).
 *   - 칸마다: 틀린 칸 바로 아래에 그 칸의 오류 글 한 줄(.adm-field__error, 16px · 왼쪽 금색 줄). 칸은 aria-invalid, 글과 aria-describedby 로 이어진다.
 *   - 저장을 누르면 첫 오류 칸으로 초점, 그 칸과 오류 글이 함께 보이게 굴린다(위 창 머리 · 아래 고정 단추 줄에 가리지 않게).
 *   - 오류가 둘 이상이면 한 번에 모두. 묶음 상자(.adm-form__error role=alert)는 화면마다 있던 대로 둔다(화면 읽기 프로그램이 한 번 읽음).
 *   - 칸을 고치면(입력 · 바뀜) 그 칸의 오류 글은 바로 사라진다.
 *   - 서버가 거절한 오류(칸과 상관없는 것)는 저장 단추 가까이의 묶음 상자에 — revealBox 로 화면 안에 들인다.
 * 검사: scripts/admin-audit/same-rules.mjs checkErrors(오류 장면 screens.mjs error: 'field' · 'server').
 */
import { h, uid } from './dom';

type Target = HTMLElement | null | undefined;

const isControl = (el: Element): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement => el.matches('input, select, textarea');

/** 칸 바로 아래 자리: 체크 · 라디오는 감싼 이름표 아래, 그 밖은 칸 아래 */
function anchorOf(el: HTMLElement): HTMLElement {
  return el.matches('input[type=checkbox], input[type=radio]') ? (el.closest<HTMLElement>('label') ?? el) : el;
}

const ids = (el: Element): string[] => (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);

/** 그 화면이 스스로 그린 칸 오류 글(요점 상자 칸 등)이 이미 보이면 그것을 쓴다 */
function ownError(el: Element): HTMLElement | null {
  for (const id of ids(el)) {
    const x = document.getElementById(id);
    if (x && x.matches('.adm-field__error') && !x.hidden && !x.hasAttribute('data-field-error') && x.textContent?.trim()) return x;
  }
  return null;
}

/** 칸(들)의 오류 글을 지운다(이 모듈이 넣은 것만) */
export function clearFieldError(controls: HTMLElement | HTMLElement[]): void {
  for (const c of Array.isArray(controls) ? controls : [controls]) {
    const keep: string[] = [];
    for (const id of ids(c)) {
      const x = document.getElementById(id);
      if (x?.hasAttribute('data-field-error')) x.remove();
      else keep.push(id);
    }
    if (keep.length) c.setAttribute('aria-describedby', keep.join(' '));
    else c.removeAttribute('aria-describedby');
    c.removeAttribute('aria-invalid');
  }
}

/** 범위 안 모든 칸 오류 글을 지운다(다시 저장할 때 처음부터) */
export function clearFieldErrors(scope: ParentNode): void {
  for (const x of scope.querySelectorAll<HTMLElement>('[data-field-error]')) {
    for (const c of scope.querySelectorAll<HTMLElement>('[aria-describedby]')) if (ids(c).includes(x.id)) clearFieldError(c);
    x.remove();
  }
}

/**
 * 칸 바로 아래에 오류 글을 넣고 칸을 오류로 표시한다. controls 가 여럿이면(체크 묶음) 마지막 칸 아래 한 줄, 칸마다 이어 둔다.
 * 입력 칸이 아니면(단추 등) 아무것도 하지 않고 null.
 */
export function setFieldError(controls: HTMLElement | HTMLElement[], message: string): HTMLElement | null {
  const list = (Array.isArray(controls) ? controls : [controls]).filter(isControl);
  if (!list.length) return null;
  clearFieldError(list);
  const own = ownError(list[0]);
  if (own) {
    for (const c of list) c.setAttribute('aria-invalid', 'true');
    return own;
  }
  const p = h('p', { class: 'adm-field__error', id: uid('err'), 'data-field-error': '' }, message);
  anchorOf(list[list.length - 1]).after(p);
  const off = () => clearFieldError(list);
  for (const c of list) {
    c.setAttribute('aria-invalid', 'true');
    c.setAttribute('aria-describedby', [...ids(c), p.id].join(' '));
    c.addEventListener('input', off, { once: true });
    c.addEventListener('change', off, { once: true });
  }
  return p;
}

/** 위 · 아래에서 덮는 것(창 머리 · 아래 고정 단추 줄)을 뺀 보이는 띠 */
function band(el: HTMLElement): { top: number; bottom: number; box: HTMLElement | null } {
  let top = 0;
  let bottom = window.visualViewport?.height ?? window.innerHeight;
  const dialog = el.closest<HTMLElement>('dialog');
  if (dialog) {
    const r = dialog.getBoundingClientRect();
    top = Math.max(top, r.top);
    bottom = Math.min(bottom, r.bottom);
    const head = dialog.querySelector('.adm-dialog__head');
    if (head) top = Math.max(top, head.getBoundingClientRect().bottom);
  }
  for (const bar of document.querySelectorAll<HTMLElement>('.adm-post-actions')) {
    if (!bar.getClientRects().length || (dialog && !dialog.contains(bar))) continue;
    const r = bar.getBoundingClientRect();
    if (r.top < bottom && r.bottom > top) bottom = Math.min(bottom, r.top);
  }
  const box = dialog && dialog.scrollHeight > dialog.clientHeight ? dialog : null;
  return { top, bottom, box };
}

/** 요소들(칸 + 오류 글)이 한꺼번에 보이게 굴린다 — 이미 보이면 그대로, 아니면 띠 가운데로(띠보다 크면 윗변을 띠 위에) */
export function scrollIntoBand(...els: Target[]): void {
  const list = els.filter((e): e is HTMLElement => Boolean(e && e.getClientRects().length));
  if (!list.length) return;
  const GAP = 8;
  const { top, bottom, box } = band(list[0]);
  const rs = list.map((e) => e.getBoundingClientRect());
  const t = Math.min(...rs.map((r) => r.top));
  const b = Math.max(...rs.map((r) => r.bottom));
  if (t >= top + GAP && b <= bottom - GAP) return;
  const by = b - t > bottom - top - GAP * 2 ? t - top - GAP : (t + b) / 2 - (top + bottom) / 2;
  if (box) box.scrollBy({ top: by, behavior: 'instant' });
  else window.scrollBy({ top: by, behavior: 'instant' });
}

/**
 * 칸 오류 여럿을 한 번에: 칸마다 아래 글 · 표시, 첫 칸으로 초점 · 굴림. 오류가 없으면 false.
 * 각 항목: [칸 또는 칸 묶음, 오류 글]
 */
export function showFieldErrors(list: [HTMLElement | HTMLElement[] | null | undefined, string][]): boolean {
  const real = list.filter((x): x is [HTMLElement | HTMLElement[], string] => Boolean(x[0]));
  if (!real.length) return false;
  // 초점은 화면 차례로 첫 칸에
  const head = (c: HTMLElement | HTMLElement[]) => (Array.isArray(c) ? c[0] : c);
  real.sort((a, b) => (head(a[0]).compareDocumentPosition(head(b[0])) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const errs = real.map(([c, m]) => setFieldError(c, m));
  const first = Array.isArray(real[0][0]) ? real[0][0][0] : real[0][0];
  first.focus({ preventScroll: true });
  scrollIntoBand(first.matches('input[type=checkbox], input[type=radio]') ? (first.closest('label') ?? first) : first, errs[0]);
  return true;
}

/** 서버 거절 등 칸과 상관없는 오류 상자를 화면 안으로(저장 단추 가까이에 있는 상자) */
export function revealBox(box: HTMLElement | null | undefined): void {
  scrollIntoBand(box);
}

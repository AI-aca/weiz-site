/**
 * 누른 단추가 사라지거나 잠깐 꺼져도 초점을 잃지 않게 — 자판 · 화면 읽기 도구(관리자 걷기 1226).
 *
 * 거르기 칩 · [마감] · [저장]을 누르면 목록을 다시 그리거나 저장하는 동안 단추를 끈다. 그러면 초점이 문서 처음으로 돌아가, 자판으로는 머리글부터 다시 옮겨 와야 했다.
 * 화면마다 고치지 않고 boot 에서 한 번 켠다: 초점 있던 것이 없어지거나 꺼진 뒤 초점이 아무 데도 없으면
 *   같은 단추(다시 켜짐 · 다시 그림) → 같은 줄 같은 자리의 단추([마감] → [다시 열기]) → 본문 영역 차례로 되돌린다.
 * 화면이 스스로 초점을 옮겼거나, 사람이 다른 곳을 누르거나 Tab 으로 옮기면 손대지 않는다. 글 칸으로는 되돌리지 않는다(휴대폰 키보드가 갑자기 올라온다).
 */
const KEEP = 'button, a[href], summary, input[type=checkbox], input[type=radio], [role=button], [role=tab]';
/** 다시 그림이 끝났다고 보는 조용한 시간 · 같은 단추를 기다리는 시간 */
const QUIET = 80;
const GIVE_UP = 1200;

interface Kept {
  el: HTMLElement;
  sign: string;
  row: string;
  path: number[];
  dialog: boolean;
}

const nameOf = (e: Element): string => (e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/\s+/g, ' ').trim();
/** 다시 그려도 같은 것: 태그 · id · name · data-* · 이름(값이 바뀌는 상태 속성은 뺀다) */
const signOf = (e: HTMLElement): string =>
  JSON.stringify([e.tagName, e.id.replace(/\d+/g, '#'), e.getAttribute('name') ?? '', { ...e.dataset }, nameOf(e)]);
/**
 * 어느 줄(카드 · 표 줄)의 것인가 — 줄 제목 · 줄 data-*. 다른 줄의 같은 이름 단추([마감] · [지우기])로 초점이 가면 Enter 한 번 더에 엉뚱한 것을 바꾼다.
 * 제목을 모르는 줄은 줄 글 전체로 견준다(달라졌으면 되돌리지 않고 본문 영역으로)
 */
const rowOf = (e: Element): string => {
  const row = e.closest<HTMLElement>('li, tr, article, .adm-card');
  if (!row) return '';
  const t = row.querySelector('h2, h3, h4, th, strong, .adm-card__title');
  return JSON.stringify([{ ...row.dataset }, nameOf(t ?? row)]);
};
const usable = (e: Element | null | undefined): e is HTMLElement => e instanceof HTMLElement && e.matches(KEEP) && !(e as HTMLButtonElement).disabled && e.checkVisibility();
const pathOf = (e: Element): number[] => {
  const out: number[] = [];
  for (let n: Element | null = e; n?.parentElement && n !== document.body; n = n.parentElement) out.unshift([...n.parentElement.children].indexOf(n));
  return out;
};

let on = false;
/** 쪽마다 한 번 */
export function keepFocus(): void {
  if (on) return;
  on = true;
  let last: Kept | null = null;
  /** 창이 열리기 직전에 초점이 있던 단추 — 창이 닫히면(저장해 목록을 다시 그리면 그 단추도 사라진다) 여기서부터 되돌린다 */
  let under: Kept | null = null;
  let lost = false;
  let since = 0;
  let timer = 0;

  const nowhere = (): boolean => !document.activeElement || document.activeElement === document.body;
  const forget = (): void => {
    last = null;
    lost = false;
    window.clearTimeout(timer);
  };
  const back = (e: HTMLElement): void => {
    lost = false;
    e.focus({ preventScroll: true });
  };

  function restore(): void {
    if (!last || !lost) return;
    if (!nowhere()) return forget();
    const { el, sign, row, path, dialog } = last;
    const top = [...document.querySelectorAll<HTMLElement>('dialog[open]')].at(-1);
    if (dialog !== Boolean(top)) return forget();
    if (el.isConnected) {
      if (usable(el)) back(el);
      // 아직 꺼져 있다 — 켜질 때까지 기다린다(다음 바뀜에서 다시 본다)
      return;
    }
    since ||= performance.now();
    const same = [...(top ?? document).querySelectorAll<HTMLElement>(KEEP)].filter((e) => usable(e) && signOf(e) === sign && rowOf(e) === row);
    if (same.length === 1) return back(same[0]);
    let at: Element | undefined = document.body;
    for (const i of path) at = at?.children[i];
    // 같은 줄이 이미 다시 그려졌으면 기다릴 것 없이 그 자리로
    if (row && usable(at) && rowOf(at) === row) return back(at);
    if (performance.now() - since < GIVE_UP) return again();
    if (same.length) return back(same.find((e) => e === at) ?? same[0]);
    if (usable(at) && rowOf(at) === row) return back(at);
    const main = top ?? document.querySelector<HTMLElement>('main');
    if (!main) return forget();
    if (!main.hasAttribute('tabindex')) {
      main.tabIndex = -1;
      main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true });
    }
    back(main);
  }
  function again(): void {
    window.clearTimeout(timer);
    timer = window.setTimeout(restore, QUIET);
  }

  document.addEventListener('focusin', (e) => {
    const el = e.target;
    window.clearTimeout(timer);
    lost = false;
    if (!(el instanceof Element && el.closest('dialog'))) under = null;
    else if (last && !last.dialog) under = last;
    last = el instanceof HTMLElement && el.matches(KEEP) ? { el, sign: signOf(el), row: rowOf(el), path: pathOf(el), dialog: Boolean(el.closest('dialog')) } : null;
  });
  document.addEventListener('pointerdown', forget, true);
  document.addEventListener('keydown', (e) => e.key === 'Tab' && lost && nowhere() && forget(), true);
  new MutationObserver(() => {
    // 창이 닫혔다: 창 안의 것은 잊고, 창을 연 단추로 돌아간다(브라우저 · 화면 코드가 이미 옮겼으면 focusin 이 under 를 비웠다)
    if (under && !document.querySelector('dialog[open]')) {
      last = under;
      under = null;
      lost = true;
      since = 0;
    }
    if (!last) return;
    if (!lost) {
      if (last.el.isConnected && !(last.el as HTMLButtonElement).disabled) return;
      lost = true;
      since = 0;
    }
    again();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled'] });
}

/**
 * 관리자 틀의 상태 상자(불러오는 중 · 로그인 필요 · 권한 없음 …)와 로그인 화면 주소. 첫 스크립트(./start.ts)와 시작 절차(./boot.ts)가 같이 쓴다.
 * 첫 스크립트에 드는 파일이라 다른 파일을 불러오지 않는다.
 */
export const LOGIN_NEEDED = ['로그인이 필요합니다', '관리자 계정으로 로그인한 뒤 이용하세요.'] as const;
/** 화면 조각(스크립트)을 받지 못했을 때 */
export const PART_FAILED = ['화면을 불러오지 못했습니다', '인터넷 연결을 확인하고 다시 시도하세요.'] as const;

export function loginHref(): string {
  // 글쓰기 화면은 연 글이 주소 뒤(#edit-13)에 있다 — 로그인한 뒤 그 글로 돌아오게
  const next = `${location.pathname}${location.search}${/^#edit-[\w-]+$/.test(location.hash) ? location.hash : ''}`;
  return `/admin/login/?next=${encodeURIComponent(next)}`;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

export function loginLink(): HTMLElement {
  const a = make('a', 'adm-btn adm-btn--primary', '로그인 화면으로');
  a.href = loginHref();
  return a;
}

export function reloadButton(): HTMLElement {
  const b = make('button', 'adm-btn', '다시 시도');
  b.type = 'button';
  b.addEventListener('click', () => location.reload());
  return b;
}

/** 상태 안내를 보여 주고 본문을 숨긴다. 이미 같은 안내가 보이면 그대로 둔다(그 안의 단추에 둔 초점을 잃지 않게). */
export function showState(title: string, text: string, actions: Node[] = []): void {
  const state = document.querySelector<HTMLElement>('[data-admin-state]');
  const body = document.querySelector<HTMLElement>('[data-admin-body]');
  if (body) body.hidden = true;
  if (!state) return;
  const same = !state.hidden && state.querySelector('.adm-state__title')?.textContent === title && state.querySelector('.adm-state__text')?.textContent === text;
  if (same) return;
  const nodes: Node[] = [make('p', 'adm-state__title', title), make('p', 'adm-state__text', text)];
  if (actions.length) {
    const row = make('div', 'adm-state__actions');
    row.append(...actions);
    nodes.push(row);
  }
  state.replaceChildren(...nodes);
  state.hidden = false;
}

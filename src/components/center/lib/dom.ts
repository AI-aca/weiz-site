/**
 * 브라우저 전용 화면 도우미. 관리자가 입력한 값은 전부 textContent 로 넣는다(HTML 해석 금지, XSS 방지).
 * 카드 모양은 각 컴포넌트의 <template> 마크업에 두고(스타일이 그대로 적용되도록) 여기서 복제해 채운다.
 */
import { afterFirstScreen } from '../../../lib/lazy-data';
import { linkifyParts, safeHttpUrl } from './format';

/** <template data-tpl="name"> 의 첫 요소를 복제한다. */
export function cloneTpl<T extends HTMLElement = HTMLElement>(root: ParentNode, name: string): T {
  const tpl = root.querySelector<HTMLTemplateElement>(`template[data-tpl="${name}"]`);
  const el = tpl?.content.firstElementChild?.cloneNode(true);
  if (!(el instanceof HTMLElement)) throw new Error(`template "${name}" 이 없습니다.`);
  return el as T;
}

/** [data-slot="name"] 칸에 글자를 넣는다. 값이 없으면 칸을 숨긴다. */
export function fill(root: ParentNode, slot: string, text: string | null | undefined): HTMLElement | null {
  const el = root.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
  if (!el) return null;
  if (text === null || text === undefined || text === '') {
    el.hidden = true;
  } else {
    el.textContent = text;
    el.hidden = false;
  }
  return el;
}

export function setHref(root: ParentNode, slot: string, href: string): void {
  const el = root.querySelector<HTMLAnchorElement>(`[data-slot="${slot}"]`);
  if (el) el.href = href;
}

/** 본문: 줄바꿈 유지(CSS pre-line) + http(s) 주소만 링크로. */
export function renderBody(el: HTMLElement, text: string | null | undefined): void {
  el.replaceChildren();
  for (const part of linkifyParts(text ?? '')) {
    if (part.type === 'text') {
      el.append(document.createTextNode(part.value));
    } else {
      const a = document.createElement('a');
      a.href = part.href;
      a.textContent = part.value;
      a.rel = 'noopener noreferrer nofollow';
      a.target = '_blank';
      el.append(a);
    }
  }
}

/** 첨부(이미지/PDF/기타)를 안전한 주소일 때만 링크로 만든다. 주소가 틀리면 false. */
export function renderAttachment(
  container: HTMLElement,
  url: string | null | undefined,
  alt: string,
  kind: 'image' | 'pdf' | 'other',
): boolean {
  const href = safeHttpUrl(url);
  container.replaceChildren();
  if (!href) return false;
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  if (kind === 'image') {
    const img = document.createElement('img');
    img.src = href;
    img.alt = alt;
    img.loading = 'lazy';
    img.decoding = 'async';
    a.append(img);
    a.className = 'attach attach--image';
    a.setAttribute('aria-label', `${alt} — 새 창에서 크게 보기`);
  } else {
    a.className = 'attach attach--file';
    a.textContent = kind === 'pdf' ? 'PDF 열기' : '첨부 파일 열기';
  }
  container.append(a);
  return true;
}

/**
 * 요소가 화면 가까이 오면 한 번 실행(docs/09: 섹션이 가까워질 때 조회).
 * 첫 화면(글꼴·히어로)을 다 받은 뒤부터 지켜본다(src/lib/lazy-data.ts).
 */
export function whenNear(el: Element, run: () => void, margin = '400px 0px'): void {
  void afterFirstScreen().then(() => {
    if (!('IntersectionObserver' in window)) {
      run();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          run();
        }
      },
      { rootMargin: margin },
    );
    io.observe(el);
  });
}

/** 상태 문구(불러오는 중/빈 목록/실패)를 바꾼다. */
export function setStatus(el: HTMLElement | null, text: string): void {
  if (!el) return;
  el.textContent = text;
  el.hidden = text === '';
}

export const MSG = {
  error: '목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  unconfigured: '지금은 목록을 불러올 수 없습니다.',
} as const;

export function failMessage(reason: 'unconfigured' | 'error'): string {
  return reason === 'unconfigured' ? MSG.unconfigured : MSG.error;
}

/**
 * '더 보기' 목록(20개씩, 무한 스크롤 금지 — docs/05).
 * loadPage(page) 가 { rows, more } 를 주면 render 로 그려 list 에 붙인다.
 */
export function pager<Row>(opts: {
  list: HTMLElement;
  button: HTMLButtonElement;
  status: HTMLElement;
  empty: string;
  loadPage: (page: number) => Promise<{ ok: true; data: { rows: Row[]; more: boolean } } | { ok: false; reason: 'unconfigured' | 'error' }>;
  render: (row: Row) => HTMLElement;
  skeleton?: HTMLElement | null;
}): void {
  let page = 0;
  const { list, button, status } = opts;

  const next = async () => {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    const loaded = await opts.loadPage(page);
    opts.skeleton?.remove();
    button.removeAttribute('aria-busy');
    if (!loaded.ok) {
      setStatus(status, failMessage(loaded.reason));
      button.hidden = page === 0;
      button.disabled = false;
      return;
    }
    const { rows, more } = loaded.data;
    list.append(...rows.map(opts.render));
    setStatus(status, page === 0 && rows.length === 0 ? opts.empty : '');
    page += 1;
    button.hidden = !more;
    button.disabled = false;
  };

  button.addEventListener('click', () => void next());
  void next();
}

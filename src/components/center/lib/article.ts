/**
 * ArticleView.astro 의 칸을 채우는 브라우저 도우미. 값은 전부 textContent 로 넣는다.
 */
import { renderAttachment, renderBody, setStatus } from './dom';
import { excerpt, fileKind } from './format';

export interface ArticleFill {
  kind?: string;
  title: string;
  meta: { term: string; value: string }[];
  body?: string | null;
  attachment?: { url: string | null; alt: string } | null;
}

export function articleRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-article]');
}

function part<T extends HTMLElement>(root: HTMLElement, name: string): T | null {
  return root.querySelector<T>(`[data-article-${name}]`);
}

function finish(root: HTMLElement) {
  part(root, 'skeleton')?.remove();
  root.removeAttribute('aria-busy');
}

/** 글 상세 제목 규칙(docs/12): '{글 제목} | {센터명}' */
export function showArticle(root: HTMLElement, centerName: string, data: ArticleFill): void {
  finish(root);
  const kind = part(root, 'kind');
  if (kind && data.kind) {
    kind.textContent = data.kind;
    kind.hidden = false;
  }
  const title = part(root, 'title');
  if (title) title.textContent = data.title;
  document.title = `${data.title} | ${centerName}`;

  const meta = part(root, 'meta');
  const rows = data.meta.filter((m) => m.value !== '');
  if (meta && rows.length) {
    meta.replaceChildren(
      ...rows.flatMap((m) => {
        const dt = document.createElement('dt');
        dt.textContent = m.term;
        const dd = document.createElement('dd');
        dd.textContent = m.value;
        return [dt, dd];
      }),
    );
    meta.hidden = false;
  }

  const body = part(root, 'body');
  if (body && data.body && data.body.trim()) {
    renderBody(body, data.body);
    body.hidden = false;
    document.querySelector('meta[name="description"]')?.setAttribute('content', excerpt(data.body));
  }

  const attach = part(root, 'attach');
  if (attach && data.attachment?.url) {
    attach.hidden = !renderAttachment(attach, data.attachment.url, data.attachment.alt, fileKind(data.attachment.url));
  }
}

export function showArticleMessage(root: HTMLElement, message: string): void {
  finish(root);
  setStatus(part(root, 'status'), message);
}

export const ARTICLE_MSG = {
  notFound: '글을 찾을 수 없습니다. 삭제되었거나 주소가 바뀌었을 수 있습니다.',
  error: '글을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  unconfigured: '지금은 글을 불러올 수 없습니다.',
} as const;

/** 강좌 상세용(같은 열쇠, '글' 대신 '강좌'). */
export const COURSE_MSG = {
  notFound: '강좌를 찾을 수 없습니다. 삭제되었거나 주소가 바뀌었을 수 있습니다.',
  error: '강좌를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.',
  unconfigured: '지금은 강좌를 불러올 수 없습니다.',
} as const satisfies Record<keyof typeof ARTICLE_MSG, string>;

/** 주소의 ?id= 값(uuid 형식만) */
export function queryParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

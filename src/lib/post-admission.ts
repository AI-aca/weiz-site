/**
 * 입시정보 틀(admission_info, 입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-D) 전용 틀 요소 — 주요 일정 카드 · "바뀔 수 있음" 안내 줄 · 출처 줄.
 *
 * 요점 상자(대상 학교)는 post-facts.ts, 소제목 · 단락 · "전형 한눈에" 목록 · 예약 상자는 기존 본문 · 틀 요소를 그대로 쓴다.
 * 이 파일은 위 세 요소만 작은 마크업 나무(AdmNode) 하나로 만들고, 그 나무를 HTML 문자열(빌드) · DOM(브라우저, createElement ·
 * setAttribute · textContent 만 — innerHTML 없음) · 글자(post-fonts.ts postGlyphs) 세 출력으로 낸다. 같은 나무에서 나오므로
 * 정적 글 페이지 · 대체 주소(…/view/) · 관리자 미리보기의 마크업이 같다(post-facts.ts · post-event.ts 와 같은 방식).
 *
 * CSS 는 PostArticle.astro 가 아니라 src/components/hub/HubPostPage.astro 에 둔다(입시정보 글은 통합 글 페이지에서만 그려진다 —
 * 센터 글 페이지의 렌더 막는 CSS 16KB 예산을 건드리지 않음). 바로 보기 창(PostModal)은 글 페이지 head 의 스타일을 그대로 가져온다.
 *
 * 마크업:
 *   <ul class="post-adm-dates">
 *     <li class="post-adm-date"><p class="post-adm-date__t">{무엇}</p>[<p class="post-adm-date__when">{날짜 · 시간}</p>][<p class="post-adm-date__note">{덧붙임}</p>]</li>…
 *   </ul>
 *   <p class="post-adm-note">{바뀔 수 있음 안내}</p>
 *   <p class="post-adm-source">출처: [<a href="https://…" target="_blank" rel="noopener noreferrer nofollow">]{이름}[<span class="sr-only"> (새 창)</span></a>]</p>
 *
 * 이 파일은 다른 모듈을 import 하지 않는다(정적 글 페이지 스크립트가 작게 받고, node --test 로 바로 시험한다).
 */

export interface AdmNode {
  tag: string;
  attrs?: Record<string, string>;
  text?: string;
  children?: AdmNode[];
}

/** 일정 카드 한 장(날짜 · 시간 글자는 post-template.ts 가 classDate 로 만들어 넘긴다) */
export interface AdmDateCard {
  label: string;
  /** "4월 1일(수) ~ 4월 3일(금) · 09:00" — 없으면 빈 글자(줄째 뺀다) */
  when: string;
  /** 덧붙임 — 없으면 빈 글자(줄째 뺀다) */
  note: string;
}

/** 방문자 화면 고정 글자(AI 가 쓰지 않음 — 1-D "바뀔 수 있음 한 줄은 코드에 고정된 문구") */
export const ADM_TEXT = {
  /** 요점 상자 제목 */
  box: '입시 한눈에',
  /** 요점 상자 줄 이름 */
  schools: '대상 학교',
  /** 일정 소제목 */
  dates: '주요 일정',
  /** 일정 아래 안내 한 줄 */
  change: '※ 일정은 학교 발표에 따라 바뀔 수 있으니, 지원 전에 학교 모집 요강 원문을 꼭 확인해 주세요.',
  /** 요점 목록 소제목 */
  points: '전형 한눈에',
  /** 출처 줄 머리 */
  source: '출처',
  /** 새 창 안내(화면 읽기 프로그램만) */
  newWindow: ' (새 창)',
} as const;

/** 학교 이름을 잇는 글자 */
export const SCHOOL_JOIN = ' · ';

const n = (tag: string, attrs: Record<string, string>, ...children: (AdmNode | string)[]): AdmNode => {
  if (children.length === 1 && typeof children[0] === 'string') return { tag, attrs, text: children[0] };
  return { tag, attrs, children: children.map((c) => (typeof c === 'string' ? { tag: '#text', text: c } : c)) };
};

/** 일정 카드 목록. 카드가 없으면 null(소제목 · 안내 줄도 함께 빠진다 — 부르는 쪽이 판단) */
export function admDatesNode(cards: readonly AdmDateCard[]): AdmNode | null {
  const list = cards.filter((c) => c.label.trim() !== '');
  if (!list.length) return null;
  return n(
    'ul',
    { class: 'post-adm-dates' },
    ...list.map((c) => {
      const kids: AdmNode[] = [n('p', { class: 'post-adm-date__t' }, c.label)];
      if (c.when.trim() !== '') kids.push(n('p', { class: 'post-adm-date__when' }, c.when));
      if (c.note.trim() !== '') kids.push(n('p', { class: 'post-adm-date__note' }, c.note));
      return n('li', { class: 'post-adm-date' }, ...kids);
    }),
  );
}

/** 일정 아래 "바뀔 수 있음" 안내 줄 */
export function admChangeNode(): AdmNode {
  return n('p', { class: 'post-adm-note' }, ADM_TEXT.change);
}

/** https: 주소만 링크로 둔다(그 밖은 null). 검증(post-template.ts validateAdmissionInfo)이 먼저 막지만 그리기에서도 한 번 더 거른다. */
export function safeSourceUrl(url: string): string | null {
  const s = url.trim();
  if (!s || /\s/.test(s)) return null;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && u.hostname ? u.href : null;
  } catch {
    return null;
  }
}

/** 출처 줄. 이름이 없으면 null(줄째 뺀다). 주소가 https: 가 아니거나 없으면 글자만(링크 없음) */
export function admSourceNode(name: string, url: string): AdmNode | null {
  const label = name.trim();
  if (!label) return null;
  const href = safeSourceUrl(url);
  const head = `${ADM_TEXT.source}: `;
  if (!href) return n('p', { class: 'post-adm-source' }, `${head}${label}`);
  return n(
    'p',
    { class: 'post-adm-source' },
    head,
    n('a', { href, target: '_blank', rel: 'noopener noreferrer nofollow' }, label, n('span', { class: 'sr-only' }, ADM_TEXT.newWindow)),
  );
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** 글자: & < > 만(브라우저 innerHTML 직렬화와 같음) */
export const escText = (s: string): string => s.replace(/[&<>]/g, (c) => ESC[c]);
/** 속성: & < > " ' */
export const escAttr = (s: string): string => s.replace(/[&<>"']/g, (c) => ESC[c]);

/** HTML 문자열(빌드) */
export function admHtml(node: AdmNode): string {
  if (node.tag === '#text') return escText(node.text ?? '');
  const attrs = Object.entries(node.attrs ?? {})
    .map(([k, v]) => ` ${k}="${escAttr(v)}"`)
    .join('');
  const inner = node.text !== undefined ? escText(node.text) : (node.children ?? []).map(admHtml).join('');
  return `<${node.tag}${attrs}>${inner}</${node.tag}>`;
}

/** DOM(브라우저 — createElement · setAttribute · textContent · createTextNode 만) */
export function admDom(doc: Document, node: AdmNode): HTMLElement {
  const el = doc.createElement(node.tag);
  for (const [k, v] of Object.entries(node.attrs ?? {})) el.setAttribute(k, v);
  if (node.text !== undefined) el.textContent = node.text;
  else el.append(...(node.children ?? []).map((c) => (c.tag === '#text' ? doc.createTextNode(c.text ?? '') : admDom(doc, c))));
  return el;
}

/** 보이는 글자 전부(정적 글 페이지 글꼴 조각 · post-fonts.ts postGlyphs) */
export function admText(node: AdmNode): string {
  if (node.text !== undefined) return node.text;
  return (node.children ?? []).map(admText).join(' ');
}

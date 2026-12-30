/**
 * 글 목록 브라우저 도우미: PostCard 빈 틀(<template>)을 복제해 글자로만 채운다(textContent, XSS 방지).
 */
import { cardLabel, formatPostDate, noticeKind, postHref, type PostSummary } from '../../lib/posts';
import type { PostEvent } from '../../lib/post-event';
import { applyCardEvent } from './card-event';
import { cardOver } from './card-over';
import { fullText, watchOver } from './card-over-fit';
import { POSTS_PREPARING } from './empty';
import { cardFlags, cardSummary } from './meta';
import { imageSet, postDefaultImage } from '../../lib/images';
import { admissionTable, numericColumns, storyFace, tableCountText, type CardTablePreview, type StoryFace } from '../../lib/card-table';

/** 카드의 보이는 내용(주소 · 글자 · 보이는 그림) — 빌드 때 그린 카드와 새로 채운 카드가 같은지 본다 */
const cardSignature = (el: Element) => {
  // 대표 이미지가 지워져 글자 면 · 기본 사진으로 대신 보이는 카드(layouts/Base.astro)는 원래 그림 주소로 견준다 — 같은 카드를 갈아 끼워 없는 사진을 또 받으러 가지 않게
  const cover = el.querySelector('img[data-slot="cover"]');
  const gone = cover?.hasAttribute('hidden') ? cover.getAttribute('src') : null;
  const text = gone ? (el.textContent ?? '').replace(slot(el, 'blank')?.textContent ?? '', '') : (el.textContent ?? '');
  return JSON.stringify([
    el.querySelector('[data-slot="link"]')?.getAttribute('href') ?? '',
    // 사진 위 글자는 말줄임으로 줄이기 전 글로 견준다(card-over-fit.ts)
    [...el.querySelectorAll('[data-full]')].reduce((s, x) => s.replace(x.textContent ?? '', () => fullText(x)), text).replace(/\s+/g, ' ').trim(),
    gone ? [gone] : [...el.querySelectorAll('img')].filter((img) => !img.closest('[hidden]')).map((img) => img.getAttribute('src') ?? ''),
  ]);
};

/**
 * 목록 카드를 최신 조회로 바꾼다. 같은 자리의 카드가 보이는 내용이 같으면 그대로 두고(그림을 다시 받고 그리지 않게, LCP 그림 유지)
 * 바뀐 자리만 바꾼다 — 전에는 replaceChildren 이 같은 카드까지 모두 떼었다 붙이거나 새 카드로 바꿔, 첫 그리기 뒤에 목록 전체를
 * 다시 배치하는 긴 작업이 생겼다(송도 공지 목록 · 센터 메인 TBT, 방문자 다듬기 2).
 */
export function swapCards(list: HTMLElement, next: HTMLElement[]): void {
  const old = [...list.children] as HTMLElement[];
  next.forEach((el, i) => {
    const cur = old[i];
    if (cur && cardSignature(cur) === cardSignature(el)) return;
    if (cur) cur.replaceWith(el);
    else list.append(el);
  });
  for (const el of old.slice(next.length)) el.remove();
}

/** <template data-tpl="name"> 의 첫 요소를 복제한다. */
export function cloneTpl(root: ParentNode, name: string): HTMLElement {
  const tpl = root.querySelector<HTMLTemplateElement>(`template[data-tpl="${name}"]`);
  const el = tpl?.content.firstElementChild?.cloneNode(true);
  if (!(el instanceof HTMLElement)) throw new Error(`template "${name}" 이 없습니다.`);
  return el;
}

function slot<T extends HTMLElement = HTMLElement>(root: ParentNode, name: string): T | null {
  return root.querySelector<T>(`[data-slot="${name}"]`);
}

function setText(el: HTMLElement | null, value: string | null): void {
  if (!el) return;
  el.textContent = value ?? '';
  el.hidden = !value;
}

function setDate(el: HTMLElement | null, iso: string | null): void {
  if (!el) return;
  el.textContent = formatPostDate(iso);
  if (iso) el.setAttribute('datetime', iso);
}

/**
 * eager: 첫 화면에 걸리는 카드(목록 첫 카드)는 보이는 그림을 바로 받는다(LCP).
 * markHub: 센터 공지 목록에서 통합 공지에 "통합" 표시.
 * event: 설명회·간담회 안내 글의 짝 일정(posts-data.ts fetchPostEvents) — 신청 상태 · 마감일 · [참석 예약].
 * post.face · post.table: 빌드 때 미리 판정한 카드 그림 칸(글 찾기 파일 — src/lib/post-find.ts, 본문 없이 같은 카드). 없으면 여기서 판정한다.
 */
const orders = new WeakMap<object, Record<number, number> | null>();

/** 목록 칸의 기본 사진 차례 표(data-photo-order, posts-build.ts builtPhotoOrderFor). 없거나 읽지 못하면 null → 글 번호 */
function photoOrderOf(root: ParentNode): Record<number, number> | null {
  if (orders.has(root)) return orders.get(root) ?? null;
  let order: Record<number, number> | null = null;
  try {
    const raw = root instanceof HTMLElement ? root.dataset.photoOrder : undefined;
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    order = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<number, number>) : null;
  } catch {
    order = null;
  }
  orders.set(root, order);
  return order;
}

/** 표 미리보기 칸 채우기(글자는 textContent 로만 — XSS 방지). table 이 null 이면 감춘다. */
function fillTable(li: HTMLElement, table: CardTablePreview | null, label: string | null): void {
  const box = slot(li, 'table');
  if (!box) return;
  box.hidden = !table;
  const cap = slot(box, 'table-caption');
  const count = slot(box, 'table-count');
  const grid = slot(box, 'table-grid');
  if (cap) {
    cap.textContent = table ? (table.caption ?? label ?? '') : '';
    // 운영 DB 제목일 때만 DB 글자 표시(PostCard.astro 와 같은 규칙) — 대신 쓰는 분류 이름은 고정 문구
    cap.toggleAttribute('data-db-text', Boolean(table?.caption));
  }
  if (count) count.textContent = table ? tableCountText(table) : '';
  if (!grid) return;
  // 숫자 칸은 data-num(가운데 정렬) — PostCard.astro 와 같은 판정 · 같은 속성
  const num = table ? numericColumns(table) : [];
  const cell = (cls: string, text: string, i: number) => {
    const s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    if (num[i]) s.dataset.num = '';
    return s;
  };
  if (table) {
    grid.dataset.cols = String(table.head.length);
    grid.replaceChildren(
      ...table.head.map((c, i) => cell('pcard__tbl-th', c, i)),
      ...table.rows.flatMap((r) => r.map((c, i) => cell('pcard__tbl-td', c, i))),
    );
  } else {
    delete grid.dataset.cols;
    grid.replaceChildren();
  }
}

/** 대표 사진 위 글자(card-over.ts, PostCard.astro 와 같은 규칙). 얹을 글자가 없는 글 · 사진 대신 표를 보이는 글(photo 거짓)은 칸째 뺀다 */
function fillOver(li: HTMLElement, post: PostSummary, event: PostEvent | null, photo: boolean): void {
  const box = slot(li, 'over');
  if (!box) return;
  const over = photo ? cardOver(post, event) : null;
  if (!over) {
    box.remove();
    return;
  }
  setText(slot(box, 'over-kind'), over.kind);
  if (over.plain) {
    box.dataset.plain = '';
    slot(box, 'over-text')?.remove();
    return;
  }
  setText(slot(box, 'over-title'), over.title);
  setText(slot(box, 'over-grades'), over.grades);
  setText(slot(box, 'over-note'), over.who);
  const who = slot(box, 'over-who');
  if (who) who.hidden = !over.grades && !over.who;
  setText(slot(box, 'over-day'), over.day);
  const line = slot(box, 'over-line');
  if (line) line.hidden = !over.grades && !over.who && !over.day;
  watchOver(li);
}

/** 빌드 때 그린 카드의 작은 판(대표 이미지 src → [srcset, sizes, 흰 사진인가], src/lib/cover-copies.ts) — 칸마다 처음 채울 때(빌드 카드가 아직 있을 때) 한 번 읽는다 */
const copies = new WeakMap<ParentNode, Map<string, [string, string, boolean]>>();
function builtCopies(root: ParentNode): Map<string, [string, string, boolean]> {
  let m = copies.get(root);
  if (!m) {
    m = new Map();
    for (const img of root.querySelectorAll<HTMLImageElement>('img[data-slot="cover"][srcset]')) {
      const src = img.getAttribute('src');
      const set = img.getAttribute('srcset');
      if (src && set) m.set(src, [set, img.getAttribute('sizes') ?? '', img.hasAttribute('data-white')]);
    }
    copies.set(root, m);
  }
  return m;
}

export function fillCard(
  root: ParentNode,
  post: PostSummary & { face?: StoryFace; table?: CardTablePreview | null },
  built: ReadonlySet<number>,
  eager = false,
  markHub = false,
  event: PostEvent | null = null,
): HTMLElement {
  const li = cloneTpl(root, 'card');
  const evKind = event?.kind ?? null;
  li.dataset.kind = noticeKind(post, evKind);
  slot<HTMLAnchorElement>(li, 'link')?.setAttribute('href', postHref(post, built));
  // 센터 이야기: 대표 이미지 → 글 안 첫 사진 → (내신분석 · 내신 우수자) 본문 표 → 주요 정보 면(card-table.ts storyFace, PostCard.astro 와 같은 규칙)
  const face = post.type === 'story' ? (post.face ?? storyFace(post)) : null;
  const coverSrc = face ? (face.kind === 'cover' || face.kind === 'photo' ? face.src : null) : post.cover_url;
  const img = slot<HTMLImageElement>(li, 'cover');
  if (img) {
    // 빌드 때 같은 그림에 만든 작은 판이 있으면 그대로 쓴다 — 빌드 뒤 새 글이 앞에 서면 자리가 밀려 모든 카드를 새로 채우는데,
    // 그때 원본(577KB JPEG 포함)을 다시 받지 않게. src 보다 먼저 붙인다(src 를 넣는 순간 받기 시작).
    const copy = coverSrc ? builtCopies(root).get(coverSrc) : undefined;
    if (copy) {
      img.srcset = copy[0];
      if (copy[1]) img.sizes = copy[1];
      img.toggleAttribute('data-white', copy[2]);
    }
    if (coverSrc) img.src = coverSrc;
    else img.removeAttribute('src');
    img.hidden = !coverSrc;
    if (eager && coverSrc) img.loading = 'eager';
  }
  // 입시정보: 대표 이미지가 없고 본문에 표가 있으면 표 미리보기(card-table.ts admissionTable — PostCard.astro 와 같은 규칙)
  const admTable = post.type === 'admission' ? (post.table !== undefined ? post.table : admissionTable(post)) : null;
  fillTable(li, face?.kind === 'table' ? face.table : admTable, cardLabel(post, evKind));
  const blank = slot(li, 'blank');
  if (blank) {
    blank.hidden = face?.kind !== 'blank';
    const pill = slot(blank, 'blank-label');
    if (pill) pill.textContent = face?.kind === 'blank' ? (cardLabel(post, evKind) ?? '센터 이야기') : '';
    const text = slot(blank, 'blank-text');
    if (text) text.textContent = face?.kind === 'blank' ? face.text : '';
  }
  // 대표 이미지가 없으면 기본 사진(공지는 종류별 사진, 입시정보는 주제별 사진 — src/lib/images.ts postDefaultImage).
  // 센터 이야기 · 표가 있는 입시정보는 위 그림 칸이 대신한다.
  const fallback = slot(li, 'fallback');
  if (fallback) {
    fallback.hidden = Boolean(coverSrc) || Boolean(face) || Boolean(admTable);
    if (!fallback.hidden) {
      const set = imageSet(postDefaultImage(post, evKind, photoOrderOf(root)));
      slot(li, 'fallback-avif')?.setAttribute('srcset', set.avif);
      const fimg = slot<HTMLImageElement>(li, 'fallback-img');
      if (fimg) {
        fimg.srcset = set.webp;
        fimg.src = set.src;
        fimg.width = set.width;
        fimg.height = set.height;
        if (eager) fimg.loading = 'eager';
      }
    }
  }
  fillOver(li, post, event, Boolean(coverSrc) || !admTable);
  setText(slot(li, 'category'), cardLabel(post, evKind));
  setText(slot(li, 'flags'), cardFlags(post, markHub) || null);
  setDate(slot(li, 'date'), post.published_at);
  setText(slot(li, 'title'), post.title);
  // 요약이 없으면 빈 칸을 남기지 않고 뺀다 — 자리는 제목 아래 여백이 지킨다(PostCard .pcard__title:last-child 주석)
  const summary = slot(li, 'summary');
  const summaryText = cardSummary(post.summary);
  if (summary && summaryText) summary.textContent = summaryText;
  else summary?.remove();
  slot(li, 'ev-reserve')?.setAttribute('aria-label', `${post.title} 참석 예약`);
  applyCardEvent(li, event);
  return li;
}

/** data-built="[1,2]" → 정적 페이지가 있는 글 번호(built.ts — 통합 메인 첫 화면은 이 조각만 받는다) */
export { readBuilt } from './built';
export { watchOver };

/**
 * 글 카드 줄 구역(센터 이야기 · 센터 공지사항 · 통합 입시정보)의 빈 상태: 글이 0건이면 목록([data-list])과 "전체 보기 →"([data-more])를
 * 감추고 '준비 중입니다'([data-empty])를 보인다. 구역 · 칩은 감추지 않는다(원장님 결정 2026-12-05 — 통합 입시정보도 같은 규칙, 총괄 16).
 * 0건일 때 "전체 보기"는 눌러도 빈 목록이라 감춘다(총괄 11).
 */
export function showEmpty(section: HTMLElement, empty: boolean): void {
  const list = section.querySelector<HTMLElement>('[data-list]');
  const note = section.querySelector<HTMLElement>('[data-empty]');
  const more = section.querySelector<HTMLElement>('[data-more]');
  if (list) list.hidden = empty;
  if (note) {
    note.hidden = !empty;
    // 글이 있을 때는 글자를 비운다(숨은 '준비 중입니다'를 남기지 않음, posts/empty.ts) — 0건이 되면 여기서 넣는다
    note.textContent = empty ? POSTS_PREPARING : '';
  }
  if (more) more.hidden = empty;
}

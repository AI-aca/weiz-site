/**
 * 방문자 글 화면 · 바로 보기 창: 불러오지 못한 사진은 깨진 그림 표시 · 빈 상자 없이 감춘다.
 * 까닭: 운영실이 글에서 사진을 빼고 저장하면 보관함 파일은 바로 지워지지만(학부모의 "내려 달라" 요청 — admin/review.ts mediaToRemove),
 * 정적 글 화면은 사이트를 다시 빌드할 때까지 옛 주소를 그대로 들고 있다.
 * - 본문 · 본문 아래 사진(figure.post-figure): 설명(figcaption)까지 그 사진 칸을 뺀다.
 * - 사진 묶음: 그 칸을 빼고 남은 장수로 칸 모양을 다시 나눈다(bundle-cells.ts — 빌드와 같은 규칙). 크게 보기(lightbox.ts)는
 *   묶음에 남은 링크만 모으므로 뺀 사진은 넘기기 차례에서도 빠진다. 다 빠지면 묶음도 뺀다.
 * - 대표 이미지(figure.post__cover): 감춘다.
 * - 작은 판(/_covers/ — 빌드 때 만들어 사이트에 함께 올린 것)으로 보이는 사진은 원본이 지워져도 다음 빌드까지 그대로 열린다.
 *   그래서 그림이 뜬 뒤 원본이 아직 있는지 물어(HEAD, 몸통 없이) 없으면 같은 길로 감춘다(휴대폰 속도 점검 2026-12-25).
 * 이벤트는 속성(onerror)이 아니라 글 상자에 붙인 잡기 단계 듣기로 받는다(그림 error 는 거품이 일지 않는다).
 */
import { afterLoadAndPaint } from '../../lib/after-paint';
import { bundleCells } from '../../lib/bundle-cells';

/**
 * 작은 판(/_covers/)만 실패했고 error 알림은 아직 오지 않은 그림 — 곧 layouts/Base.astro 의 듣기가 srcset 을 떼어 원본으로 되돌리므로 여기서 감추지 않는다
 * (먼저 감추면 원본이 멀쩡한 본문 사진이 사라진다). 원본도 실패하면 그때 오는 error 로 감춘다. 조건은 Base.astro 와 같게 둔다.
 */
const willFallBack = (img: HTMLImageElement) => img.srcset.includes('/_covers/') && img.currentSrc.includes('/_covers/');

/** 이미 실패한 그림인가(스크립트가 늦게 돌아 error 를 놓친 경우) — 아직 받지 않은 지연 그림은 complete 가 거짓 */
const broken = (img: HTMLImageElement) => Boolean(img.getAttribute('src')) && img.complete && img.naturalWidth === 0 && !willFallBack(img);

function relabel(group: HTMLElement): void {
  const links = [...group.querySelectorAll<HTMLElement>('a[data-lb]')];
  if (!links.length) return group.remove();
  const cells = bundleCells(links.length);
  links.forEach((a, i) => {
    const tall = a.classList.contains('is-tall') ? ' is-tall' : '';
    a.className = `post-bundle__item post-bundle__item--${cells[i]}${tall}`;
    // 1장만 남으면 넓은 화면에서도 한 줄을 다 쓴다(반 칸 옆 빈자리 없음)
    a.style.gridColumn = links.length === 1 ? '1 / -1' : '';
    const label = a.getAttribute('aria-label');
    if (label) a.setAttribute('aria-label', label.replace(/^사진 \d+/, `사진 ${i + 1}`));
  });
  group.setAttribute('aria-label', `사진 ${links.length}장 묶음`);
}

function hide(img: HTMLImageElement): void {
  const cover = img.closest<HTMLElement>('.post__cover');
  if (cover) {
    cover.hidden = true;
    return;
  }
  const box = img.closest<HTMLElement>('.post-body');
  const link = img.closest<HTMLElement>('.post-bundle a[data-lb]');
  if (link) {
    const group = link.closest<HTMLElement>('.post-bundle')!;
    link.remove();
    relabel(group);
  } else (img.closest('figure') ?? img).remove();
  // 사진만 있던 칸이 비면 여백(.post-body:not(:empty))도 없앤다
  if (box && !box.children.length && !box.textContent?.trim()) box.replaceChildren();
}

/** 원본이 보관함에서 지워졌는가. 저장소는 없는 파일에 400(또는 404)을 준다. 회선 끊김 · 서버 오류는 지워진 것으로 보지 않는다 */
async function gone(url: string): Promise<boolean> {
  try {
    const { status } = await fetch(url, { method: 'HEAD', cache: 'no-store', priority: 'low' });
    return status === 400 || status === 404 || status === 410;
  } catch {
    return false;
  }
}

const asked = new WeakSet<HTMLImageElement>();
/** 작은 판으로 보이는 그림이면 load 와 첫 그리기가 끝나고 1초 뒤 원본을 확인한다(앞에 끼면 대표 이미지가 뜨는 시각이 0.3초 늦어진다 — Lighthouse). 묶음 칸의 원본은 링크 주소(src 는 .w800. 판) */
function check(img: HTMLImageElement): void {
  if (!willFallBack(img) || asked.has(img)) return;
  asked.add(img);
  const ask = async () => {
    if (await gone(img.closest<HTMLAnchorElement>('a[data-lb]')?.href ?? img.src)) hide(img);
  };
  afterLoadAndPaint(() => setTimeout(() => void ask(), 1000));
}

/** 글 상자(article)의 그림을 지켜본다. 나중에 그려 넣는 그림(대체 주소 글)도 같은 듣기로 받는다. */
export function watchImages(root: HTMLElement): void {
  root.addEventListener(
    'error',
    (e) => {
      if (e.target instanceof HTMLImageElement) hide(e.target);
    },
    true,
  );
  root.addEventListener('load', (e) => e.target instanceof HTMLImageElement && check(e.target), true);
  for (const img of root.querySelectorAll('img')) {
    if (broken(img)) hide(img);
    else if (img.complete) check(img);
  }
}

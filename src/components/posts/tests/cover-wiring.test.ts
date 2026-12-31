/**
 * 올린 사진 작은 판 연결(성능 점검 2026-12-23) — 컴포넌트 원본을 읽어 본다(빌드 · 브라우저 동작은 posts.e2e "올린 대표 이미지").
 * 실행: node --test src/components/posts/tests/cover-wiring.test.ts
 * - PostCard · PostArticle · HeroSlide: 대표 이미지에 coverSrcset(src/lib/cover-copies.ts) 의 srcset · sizes, src 는 원본 그대로.
 * - PostCard: 바로 받는 첫 카드(eager)만 fetchpriority high.
 * - PostArticle 글 화면 스크립트: 빌드 뒤 대표 이미지가 바뀌면 srcset · sizes 를 떼고 src 를 바꾼다(옛 작은 판이 골라지지 않게).
 * - modal.ts: 못 불러온 사진 감추기(img-hide)는 글을 받기 전에 받기 시작하고, 글 상자를 만들자마자(창에 넣기 전) 붙인다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
/** 가장 가까운 <img … /> 한 덩어리(대표 이미지 그림) */
function imgTag(src: string, marker: string): string {
  const at = src.indexOf(marker);
  assert.ok(at >= 0, `${marker} 가 없다`);
  const start = src.lastIndexOf('<img', at);
  const end = src.indexOf('/>', at);
  assert.ok(start >= 0 && end > at, `${marker} 의 <img> 를 찾지 못했다`);
  return src.slice(start, end);
}

test('PostCard: 대표 이미지에 작은 판 srcset · sizes, 첫 카드만 fetchpriority high, src 는 원본', () => {
  const s = read('../PostCard.astro');
  assert.match(s, /import \{ coverSrcset, coverWhite \} from '\.\.\/\.\.\/lib\/cover-copies';/);
  assert.match(s, /const coverSet = cover \? await coverSrcset\(cover\) : null;/);
  const img = imgTag(s, 'data-slot="cover"');
  assert.match(img, /data-white=\{white \? '' : undefined\}/);
  assert.match(img, /src=\{cover \?\? undefined\}/);
  assert.match(img, /srcset=\{coverSet \?\? undefined\}/);
  assert.match(img, /sizes=\{coverSet \? sizes : undefined\}/);
  assert.match(img, /fetchpriority=\{coverLoading === 'eager' \? 'high' : undefined\}/);
});

test('PostArticle: 대표 이미지 작은 판 srcset(sizes 960px · 100vw), 바뀐 대표 이미지는 srcset 을 떼고 바꾼다', () => {
  const s = read('../PostArticle.astro');
  assert.match(s, /const coverSet = await coverSrcset\(post\?\.cover_url\);/);
  const img = imgTag(s, 'srcset={coverSet');
  assert.match(img, /src=\{post\?\.cover_url \?\? undefined\}/);
  assert.match(img, /sizes=\{coverSet \? COVER_SIZES : undefined\}/);
  assert.match(img, /fetchpriority="high"/);
  const swap = s.slice(s.indexOf("const img = cover.querySelector('img');"));
  const guard = swap.indexOf("img.getAttribute('src') !== post.cover_url");
  const drop = swap.indexOf("img.removeAttribute('srcset')");
  const set = swap.indexOf('img.src = post.cover_url');
  assert.ok(guard > 0 && drop > guard && set > drop, '대표 이미지 바꾸기 전에 srcset 을 떼야 한다');
});

test('HeroSlide: 공지 장면 대표 이미지에 작은 판 srcset · sizes, lazy · fetchpriority low 그대로', () => {
  const s = read('../../common/HeroSlide.astro');
  assert.match(s, /const coverSet = cover \? await coverSrcset\(cover\) : null;/);
  const img = imgTag(s, 'srcset={coverSet');
  assert.match(img, /src=\{cover\}/);
  assert.match(img, /sizes=\{coverSet \? SIZES : undefined\}/);
  assert.match(img, /loading="lazy"/);
  assert.match(img, /fetchpriority="low"/);
  // 그 이미지가 지워졌을 때 layouts/Base.astro 가 감추고 대신 보일 정물(감춘 lazy 라 받지 않음)
  assert.match(img, /data-slot="cover"/);
  assert.match(s, /<picture class="fill-img" data-slot="fallback" hidden=\{Boolean\(cover\)\}>/);
});

test('바로 보기 창: img-hide 는 글 받기 전에 받기 시작하고, 글 상자를 만들자마자(창에 넣기 전) 붙인다', () => {
  const s = read('../modal.ts');
  const fn = s.slice(s.indexOf('async function showView('));
  const start = fn.indexOf("import('./img-hide')");
  const load = fn.indexOf('doc = await load(path);');
  const node = fn.indexOf('const article = document.importNode(source, true);');
  const watch = fn.indexOf('hider?.watchImages(article);');
  const insert = fn.indexOf('ui.body.replaceChildren(article);');
  assert.ok(start > 0 && start < load, 'img-hide 를 글 받기 전에 받기 시작해야 한다');
  assert.ok(node > 0 && watch > node && watch < insert, '글 상자를 만든 바로 뒤, 창에 넣기 전에 붙여야 한다');
  assert.doesNotMatch(fn, /import\('\.\/img-hide'\)\.then\(\(m\) => m\.watchImages\(article\)/, '창에 넣은 뒤 받는 옛 길이 남았다');
});

test('PostArticle: 대표 이미지와 같은 본문 · 본문 아래 사진에도 작은 판(withBodySrcset) — 빌드 HTML 을 그대로 쓰지 않는다(PR 324 채점 D2)', () => {
  const s = read('../PostArticle.astro');
  assert.match(s, /import \{ builtBodySrcset, coverSrcset, firstPhotoFirst, firstPhotoSoon, withBodySrcset \} from '\.\.\/\.\.\/lib\/cover-copies';/);
  assert.match(s, /const out = await builtBodySrcset\(part\);\n  return coverSet && post\?\.cover_url \? withBodySrcset\(out, post\.cover_url, coverSet\) : out;/);
  assert.match(s, /const body = await withCopies\(html\.body\);\nconst galleryHtml = await withCopies\(html\.gallery\);/);
  assert.match(s, /data-f="body" set:html=\{bodyHtml\}/);
  assert.match(s, /data-f="gallery" set:html=\{galleryHtml\}/);
});

test('센터 메인 센터 이야기: 미룸(data-font-hold) 동안 카드 그림을 빼 둔다(display none — 지연 그림을 받지 않음, PR 324 채점 D3)', () => {
  const s = read('../../center/CenterStories.astro');
  const rule = /\.stories\[data-font-hold\] :global\(img\[data-slot='cover'\]\) \{\s*display: none;\s*\}/;
  assert.match(s, rule);
  // 미룸 표시는 스크립트가 붙인다(스크립트 끔이면 그림이 처음부터 보임)
  assert.match(s, /document\.currentScript\.parentElement\.setAttribute\('data-font-hold', ''\);/);
});

test('센터 메인 공지사항도 센터 이야기와 같은 글꼴 미룸(첫 페인트 전 공지 글자 조각을 받지 않음, PR 324 채점 D3)', () => {
  const s = read('../../center/CenterNotices.astro');
  assert.match(s, /\.notice\[data-font-hold\] \{\s*--f-body: var\(--f-body-sys\);\s*--f-display: var\(--f-display-sys\);\s*font-family: var\(--f-body\);\s*\}/);
  assert.match(s, /document\.currentScript\.parentElement\.setAttribute\('data-font-hold', ''\);/);
  assert.match(s, /querySelectorAll<HTMLElement>\('\[data-center-notices\]\[data-font-hold\]'\)\) releaseFontHoldWhenNear\(held\)/);
  // 푸는 방법은 센터 이야기와 한 곳(src/lib/font-hold.ts)
  assert.match(read('../../center/CenterStories.astro'), /releaseFontHoldWhenNear\(held[,)]/);
});

test('client.ts fillCard: 빌드 카드의 작은 판(같은 src)을 새로 채운 카드에도 — src 보다 먼저 srcset', () => {
  const s = read('../client.ts');
  assert.match(s, /root\.querySelectorAll<HTMLImageElement>\('img\[data-slot="cover"\]\[srcset\]'\)/);
  const fn = s.slice(s.indexOf('export function fillCard('));
  const copy = fn.indexOf('builtCopies(root).get(coverSrc)');
  // 작은 판 · 크기 · 흰 사진 표시(data-white)를 한꺼번에 옮긴다
  const srcset = fn.search(/for \(const a of \['srcset', 'sizes', 'data-white'\]\) \{\s*const v = copy\?\.getAttribute\(a\);\s*if \(v != null\) img\.setAttribute\(a, v\);/);
  const src = fn.indexOf('if (coverSrc) img.src = coverSrc;');
  assert.ok(copy > 0 && srcset > copy && src > srcset, 'srcset 을 src 보다 먼저 붙여야 원본을 받지 않는다');
});

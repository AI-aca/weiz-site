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
  assert.match(s, /import \{ coverSrcset \} from '\.\.\/\.\.\/lib\/cover-copies';/);
  assert.match(s, /const coverSet = cover \? await coverSrcset\(cover\) : null;/);
  const img = imgTag(s, 'data-slot="cover"');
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

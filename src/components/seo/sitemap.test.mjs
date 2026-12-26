// sitemap.mjs 의 순수 함수 시험. 실행: node --test src/components/seo/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sitemap, { canonicalHref, sitemapUrls, sitemapXml, withSitemapLine } from './sitemap.mjs';
import { checkHeaderRules, parseHeaders } from '../../../scripts/check/headers.mjs';
import { TEST_HEADERS, TEST_ROBOTS_TXT } from './test-site.mjs';

test('관리자·404 를 빼고 끝 슬래시 절대 주소로 정렬한다', () => {
  const urls = sitemapUrls(
    ['', 'songdo/', 'admin/login/', 'admin/', '404/', '404', 'events/', 'songdo/'],
    'https://example.com',
  );
  assert.deepEqual(urls, ['https://example.com/', 'https://example.com/events/', 'https://example.com/songdo/']);
});

test('?no= · ?id= 로 채우는 글 · 일정 대체 주소(view/ · notices/event/)와 RSS 파일을 빼고 글 페이지는 넣는다', () => {
  const urls = sitemapUrls(
    ['songdo/stories/', 'songdo/stories/view/', 'songdo/stories/12/', 'admission/view/', 'songdo/notices/event/', 'notices/3/', 'rss.xml', 'songdo/rss.xml'],
    'https://example.com',
  );
  assert.deepEqual(urls, [
    'https://example.com/notices/3/',
    'https://example.com/songdo/stories/',
    'https://example.com/songdo/stories/12/',
  ]);
});

test('글 목록 찾기 자료(/post-find/*.json — 페이지가 아님)는 사이트맵에 넣지 않는다(Item 166 가-9)', () => {
  const urls = sitemapUrls(['notices/', 'post-find/hub-notice.json', 'post-find/songdo-story.json'], 'https://example.com');
  assert.deepEqual(urls, ['https://example.com/notices/']);
});

test('XML 특수문자를 이스케이프한다', () => {
  const xml = sitemapXml(['https://example.com/?a=1&b=2']);
  assert.match(xml, /<loc>https:\/\/example\.com\/\?a=1&amp;b=2<\/loc>/);
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
});

test('robots.txt 에 Sitemap 줄을 한 번만 붙인다', () => {
  const once = withSitemapLine('User-agent: *\nDisallow: /admin/', 'https://example.com/sitemap.xml');
  assert.equal(once, 'User-agent: *\nDisallow: /admin/\n\nSitemap: https://example.com/sitemap.xml\n');
  assert.equal(withSitemapLine(once, 'https://example.com/sitemap.xml'), once);
});

test('canonical 이 다른 주소를 가리키는 쪽은 빼고(설명회 상세 → 안내 글), 자기 주소 · canonical 없는 쪽은 넣는다(점검 M9)', () => {
  const site = 'https://example.com';
  const canonicals = {
    'events/e1/': 'https://example.com/songdo/notices/5/',
    'events/e2/': 'https://example.com/events/e2/',
    'songdo/notices/5/': 'https://example.com/songdo/notices/5/',
  };
  const urls = sitemapUrls(['events/e1/', 'events/e2/', 'songdo/notices/5/', 'events/'], site, undefined, (p) => canonicals[p] ?? null);
  assert.deepEqual(urls, ['https://example.com/events/', 'https://example.com/events/e2/', 'https://example.com/songdo/notices/5/']);
  assert.equal(canonicalHref('<head><link rel="canonical" href="https://example.com/a/"></head>'), 'https://example.com/a/');
  assert.equal(canonicalHref('<head></head>'), null);
});

test('테스트 주소(*.pages.dev) 빌드: robots.txt 는 Disallow: / 하나 · Sitemap 줄 없음, _headers 는 X-Robots-Tag: noindex(점검 F1)', () => {
  assert.match(TEST_ROBOTS_TXT, /^Disallow: \/$/m);
  assert.doesNotMatch(TEST_ROBOTS_TXT, /^(Allow|Sitemap):/im);
  assert.match(TEST_HEADERS, /^\/\*\n\s+X-Robots-Tag: noindex, nofollow$/m);
});

/** 빌드 끝 훅을 임시 dist 에 돌린다 — Astro 가 public/_headers 를 dist/_headers 로 옮긴 뒤의 상태에서 시작 */
async function buildDone(site) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sitemap-headers-'));
  try {
    const pub = await readFile(new URL('../../../public/_headers', import.meta.url), 'utf8');
    await writeFile(path.join(dir, '_headers'), pub, 'utf8');
    await writeFile(path.join(dir, 'robots.txt'), 'User-agent: *\nAllow: /\nDisallow: /admin/\n', 'utf8');
    await writeFile(path.join(dir, 'index.html'), '<link rel="canonical" href="' + site + '/">', 'utf8');
    const hooks = sitemap().hooks;
    hooks['astro:config:done']({ config: { site } });
    await hooks['astro:build:done']({ pages: [{ pathname: '' }], dir: pathToFileURL(dir + path.sep), logger: { info() {}, warn() {} } });
    return { pub, out: await readFile(path.join(dir, '_headers'), 'utf8') };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('글 · 일정이 0건인 목록은 sitemap 에서 빼고, 1건이 생기면 다시 넣는다', async () => {
  const site = 'https://weiz.kr';
  const build = async (stories, events) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'sitemap-empty-'));
    try {
      const pages = { '': '<main></main>', 'songdo/stories/': `<div class="container plist"${stories ? ' data-list-empty="false"' : ' data-list-empty'} data-post-list></div>`, 'events/': `<section id="events" class="events"${events ? '' : ' data-list-empty'}></section>` };
      for (const [at, body] of Object.entries(pages)) {
        await mkdir(path.join(dir, at), { recursive: true });
        await writeFile(path.join(dir, at, 'index.html'), `<link rel="canonical" href="${site}/${at}">${body}`, 'utf8');
      }
      const hooks = sitemap().hooks;
      hooks['astro:config:done']({ config: { site } });
      await hooks['astro:build:done']({ pages: Object.keys(pages).map((pathname) => ({ pathname })), dir: pathToFileURL(dir + path.sep), logger: { info() {}, warn() {} } });
      return [...(await readFile(path.join(dir, 'sitemap.xml'), 'utf8')).matchAll(/<loc>([^<]+)/g)].map((m) => m[1].slice(site.length));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };
  assert.deepEqual(await build(0, 0), ['/'], '0건인 목록이 sitemap 에 있음');
  assert.deepEqual(await build(1, 0), ['/', '/songdo/stories/'], '글이 생겼는데 돌아오지 않음');
  assert.deepEqual(await build(1, 1), ['/', '/events/', '/songdo/stories/']);
});

test('테스트 주소(*.pages.dev) 빌드의 dist/_headers: noindex 를 덧붙이고 public/_headers 의 캐시 줄(/_astro/ · /_covers/ · /fonts/)은 그대로(덮지 않음 — 2026-12-23 올린 사이트에서 /_covers/ 가 max-age=0)', async () => {
  const { out } = await buildDone('https://weiz.pages.dev');
  const rules = parseHeaders(out);
  assert.equal(rules['/*']?.['x-robots-tag'], 'noindex, nofollow', `noindex 가 없다:\n${out}`);
  assert.equal(rules['/_covers/*']?.['cache-control'], 'public, max-age=31536000, immutable', `/_covers/ 캐시 줄이 사라졌다(테스트 주소 빌드가 덮어씀):\n${out}`);
  assert.equal(rules['/fonts/*']?.['cache-control'], 'public, max-age=86400, must-revalidate', `/fonts/ 캐시 줄이 사라졌다:\n${out}`);
  assert.equal(rules['/_astro/*']?.['cache-control'], 'public, max-age=31536000, immutable');
  assert.deepEqual(checkHeaderRules(out), []);
  assert.equal((out.match(/X-Robots-Tag/gi) ?? []).length, 1, 'noindex 를 두 번 넣었다');
});

test('공개 주소 빌드의 dist/_headers: noindex 없음 · public/_headers 그대로', async () => {
  const { pub, out } = await buildDone('https://weiz.kr');
  assert.equal(out, pub);
  assert.doesNotMatch(out, /X-Robots-Tag/i);
  assert.deepEqual(checkHeaderRules(out), []);
});

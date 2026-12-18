// sitemap.mjs 의 순수 함수 시험. 실행: node --test src/components/seo/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalHref, sitemapUrls, sitemapXml, withSitemapLine } from './sitemap.mjs';
import { TEST_HEADERS, TEST_ROBOTS_TXT } from './test-site.mjs';

test('관리자·404 를 빼고 끝 슬래시 절대 주소로 정렬한다', () => {
  const urls = sitemapUrls(
    ['', 'songdo/', 'admin/login/', 'admin/', '404/', '404', 'events/', 'songdo/'],
    'https://example.com',
  );
  assert.deepEqual(urls, ['https://example.com/', 'https://example.com/events/', 'https://example.com/songdo/']);
});

test('?no= 로 채우는 글 대체 주소(view/)와 RSS 파일을 빼고 글 페이지는 넣는다', () => {
  const urls = sitemapUrls(
    ['songdo/stories/', 'songdo/stories/view/', 'songdo/stories/12/', 'admission/view/', 'notices/3/', 'rss.xml', 'songdo/rss.xml'],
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

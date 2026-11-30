// sitemap.mjs 의 순수 함수 시험. 실행: node --test src/components/seo/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sitemapUrls, sitemapXml, withSitemapLine } from './sitemap.mjs';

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

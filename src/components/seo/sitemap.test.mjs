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

test('?id= 로 채우는 글 상세 껍데기(view/)를 뺀다', () => {
  const urls = sitemapUrls(
    ['songdo/news/', 'songdo/news/view/', 'songdo/courses/view/', 'songdo/exams/view/', 'reviews/'],
    'https://example.com',
  );
  assert.deepEqual(urls, ['https://example.com/reviews/', 'https://example.com/songdo/news/']);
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

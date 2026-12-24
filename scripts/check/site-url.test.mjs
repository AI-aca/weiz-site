/**
 * 배포 주소 검사(scripts/check/site-url.mjs) · 페이지 스크립트 묶기(scripts/build/page-scripts.mjs) 단위 시험.
 * 실행: node --test scripts/check/site-url.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { checkDist, checkSiteUrl, checkSupabase } from './site-url.mjs';
import { findPageScripts, replaceScripts } from '../build/page-scripts.mjs';
import { TEST_HEADERS, TEST_ROBOTS_META, TEST_ROBOTS_TXT, isTestSite } from '../../src/components/seo/test-site.mjs';

const jwt = (payload) => `e30.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;

test('PUBLIC_SITE_URL: 자리표시·시험 주소·하위 경로·http 는 막는다', () => {
  for (const bad of [
    undefined,
    '',
    'https://[도메인-미정]',
    '[도메인-미정]',
    'http://weiz.kr',
    'https://example.com',
    'https://www.example.com',
    'https://localhost',
    'https://127.0.0.1',
    'https://weiz.test',
    'https://ai-aca.github.io/weiz-site',
    'https://ai-aca.github.io/weiz-site/',
    'https://weiz.kr/?a=1',
    'https://weiz.kr:8443',
    'weiz.kr',
  ]) {
    assert.equal(checkSiteUrl(bad).ok, false, String(bad));
  }
});

test('PUBLIC_SITE_URL: 루트 https 주소는 통과하고 origin 을 돌려준다', () => {
  assert.deepEqual(checkSiteUrl('https://weiz.kr'), { ok: true, origin: 'https://weiz.kr' });
  assert.deepEqual(checkSiteUrl(' https://www.weiz.co.kr/ '), { ok: true, origin: 'https://www.weiz.co.kr' });
  assert.deepEqual(checkSiteUrl('https://ai-aca.github.io/'), { ok: true, origin: 'https://ai-aca.github.io' });
});

test('Supabase 공개 값: 자리표시·관리자 키를 막고 anon·publishable 키는 통과', () => {
  const url = 'https://abcdefghijkl.supabase.co';
  assert.deepEqual(checkSupabase(url, jwt({ role: 'anon' })), []);
  assert.deepEqual(checkSupabase(url, 'sb_publishable_abc'), []);
  assert.equal(checkSupabase(url, jwt({ role: 'service_role' })).length, 1);
  assert.equal(checkSupabase(url, 'sb_secret_abc').length, 1);
  assert.equal(checkSupabase(url, 'eyJhbGciOi...').length, 1);
  assert.equal(checkSupabase('https://xxxxxxxxxxxx.supabase.co', jwt({ role: 'anon' })).length, 1);
  assert.equal(checkSupabase('http://127.0.0.1:54329', 'fake-anon-key-for-tests').length, 3);
  assert.equal(checkSupabase(undefined, undefined).length, 2);
});

test('빌드 결과: 주소가 맞으면 통과, 하나라도 다르면 실패', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'site-url-'));
  const origin = 'https://weiz.kr';
  const write = (rel, text) => writeFile(path.join(dir, rel), text, 'utf8');
  try {
    await write(
      'index.html',
      `<link rel="canonical" href="${origin}/"><meta property="og:url" content="${origin}/"><meta property="og:image" content="${origin}/og/default.jpg">`,
    );
    await write('sitemap.xml', `<urlset><url><loc>${origin}/</loc></url><url><loc>${origin}/songdo/</loc></url></urlset>`);
    await write('robots.txt', `User-agent: *\nDisallow: /admin/\n\nSitemap: ${origin}/sitemap.xml\n`);
    await write('rss.xml', `<rss><channel><link>${origin}/</link><item><link>${origin}/notices/1/</link></item></channel></rss>`);
    await write('_headers', await readFile(new URL('../../public/_headers', import.meta.url), 'utf8'));
    assert.deepEqual(await checkDist(dir, origin), []);

    await mkdir(path.join(dir, 'songdo'));
    await write('songdo/index.html', '<a href="https://[도메인-미정]/songdo/">x</a>');
    await write('rss.xml', '<rss><channel><link>/</link></channel></rss>');
    const errors = await checkDist(dir, origin);
    assert.equal(errors.length, 2, errors.join('\n'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('테스트 주소(*.pages.dev) 판정은 한 곳(test-site.mjs)', () => {
  for (const yes of ['https://weiz.pages.dev', 'https://weiz.pages.dev/', 'https://abc123.weiz.pages.dev', new URL('https://WEIZ.PAGES.DEV')]) {
    assert.equal(isTestSite(yes), true, String(yes));
  }
  for (const no of [undefined, '', 'https://weiz.kr', 'https://pages.dev.weiz.kr', 'https://weizpages.dev', 'not a url']) {
    assert.equal(isTestSite(no), false, String(no));
  }
});

test('빌드 결과: 테스트 주소 빌드는 noindex · Disallow: / · X-Robots-Tag 가 있어야 하고, 공개 주소 빌드는 없어야 한다 · 어느 쪽이든 캐시 줄(public/_headers)이 남아야 한다', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'site-url-test-'));
  const cache = await readFile(new URL('../../public/_headers', import.meta.url), 'utf8');
  const write = (rel, text) => writeFile(path.join(dir, rel), text, 'utf8');
  const page = (origin, robots) =>
    `${robots ? `<meta name="robots" content="${robots}">` : ''}<link rel="canonical" href="${origin}/"><meta property="og:url" content="${origin}/"><meta property="og:image" content="${origin}/og/default.jpg">`;
  const common = async (origin, robots) => {
    await write('index.html', page(origin, robots));
    await mkdir(path.join(dir, 'admin'), { recursive: true });
    await write('admin/index.html', '<meta name="robots" content="noindex,nofollow">');
    await mkdir(path.join(dir, 'songdo/stories/view'), { recursive: true });
    await write('songdo/stories/view/index.html', '<meta name="robots" content="noindex,nofollow">');
    // 일정 대체 주소(2026-12-24)도 언제나 noindex — 검사가 이 쪽을 몰라 공개 주소 배포를 막던 것(공개 준비 점검 2026-12-25)
    await mkdir(path.join(dir, 'songdo/notices/event'), { recursive: true });
    await write('songdo/notices/event/index.html', '<meta name="robots" content="noindex,nofollow">');
    await write('sitemap.xml', `<urlset><url><loc>${origin}/</loc></url></urlset>`);
    await write('rss.xml', `<rss><channel><link>${origin}/</link></channel></rss>`);
  };
  try {
    // 테스트 주소: 다 갖추면 통과
    const test = 'https://weiz.pages.dev';
    await common(test, TEST_ROBOTS_META);
    await write('robots.txt', TEST_ROBOTS_TXT);
    await write('_headers', `${TEST_HEADERS}\n${cache}`);
    assert.deepEqual(await checkDist(dir, test), []);
    // 테스트 주소 규칙만 있고 캐시 줄이 없음(2026-12-23 올린 사이트) → 캐시 줄 실패
    await write('_headers', TEST_HEADERS);
    const noCache = await checkDist(dir, test);
    assert.ok(noCache.length > 0 && noCache.every((e) => e.startsWith('_headers: ')), `테스트 주소 빌드에서 캐시 줄이 빠진 것을 잡지 못했다: ${JSON.stringify(noCache)}`);
    assert.ok(noCache.some((e) => e.includes('/_covers/*')) && noCache.some((e) => e.includes('/fonts/*')), noCache.join('\n'));
    // 테스트 주소인데 공개 주소처럼 빌드(쪽 noindex 없음 · Sitemap 줄 · Disallow 없음 · _headers 없음 → 그 안의 캐시 줄도 없음) → 5건
    await write('index.html', page(test, null));
    await write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${test}/sitemap.xml\n`);
    await rm(path.join(dir, '_headers'));
    const loose = await checkDist(dir, test);
    assert.equal(loose.length, 5, loose.join('\n'));
    assert.ok(loose.some((e) => e.includes('index.html')), '어느 쪽에 noindex 가 없는지 적는다');

    // 공개 주소: 관리자 · 대체 주소만 noindex 면 통과, 테스트 장치가 남으면 실패
    const live = 'https://weiz.kr';
    await common(live, null);
    await write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${live}/sitemap.xml\n`);
    await write('_headers', cache);
    assert.deepEqual(await checkDist(dir, live), []);
    // 검색에서 빼도 되는 쪽은 관리자 · 대체 주소뿐 — 공지 글 하나, 일정 글 하나가 막히면 하나씩 잡는다(예외를 notices/ 전체로 넓히면 여기서 떨어짐)
    for (const rel of ['songdo/notices/201', 'songdo/notices/event/11111111-0000-4000-8000-000000000001', 'songdo/stories/7', 'events/11111111-0000-4000-8000-000000000001']) {
      await mkdir(path.join(dir, rel), { recursive: true });
      await write(`${rel}/index.html`, '<meta name="robots" content="noindex,nofollow">');
      const blocked = await checkDist(dir, live);
      assert.equal(blocked.length, 1, `${rel}: ${blocked.join('\n') || '막힌 글을 잡지 못했다'}`);
      assert.ok(blocked[0].includes(`${rel}/index.html`), blocked[0]);
      await rm(path.join(dir, rel), { recursive: true });
    }
    await write('index.html', page(live, TEST_ROBOTS_META));
    await write('robots.txt', TEST_ROBOTS_TXT);
    await write('_headers', `${TEST_HEADERS}\n${cache}`);
    const stuck = await checkDist(dir, live);
    assert.equal(stuck.length, 4, stuck.join('\n'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('페이지 스크립트 묶기: Astro 의 module 스크립트만 찾아 첫 자리에 묶음 하나를 둔다', () => {
  const html =
    '<head><script type="module">inline()</script></head><body>' +
    '<script type="module" src="/_astro/A.1.js"></script><p>x</p>' +
    '<script type="module" src="/_astro/B.2.js"></script>' +
    '<script type="module" src="https://cdn.example/x.js"></script></body>';
  const scripts = findPageScripts(html);
  assert.deepEqual(
    scripts.map((s) => s.rel),
    ['_astro/A.1.js', '_astro/B.2.js'],
  );
  const out = replaceScripts(html, scripts, '/_astro/p/page.X.js');
  assert.equal(
    out,
    '<head><script type="module">inline()</script></head><body>' +
      '<script type="module" src="/_astro/p/page.X.js"></script><p>x</p>' +
      '<script type="module" src="https://cdn.example/x.js"></script></body>',
  );
  assert.deepEqual(
    findPageScripts('<script type="module" src="/weiz-site/_astro/A.js"></script>', '/weiz-site/').map((s) => s.rel),
    ['_astro/A.js'],
  );
});

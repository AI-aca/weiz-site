/**
 * 테스트 주소 판정 — 한 곳에서만 정한다(테스트 사이트 전수 점검 F1, 2026-12-15).
 *
 * 공개 도메인은 아직 정해지지 않았다(이름을 지어 넣지 않는다). 그래서 "빌드 때의 사이트 주소(PUBLIC_SITE_URL)가
 * *.pages.dev 로 끝나면 테스트 주소"로 본다. 테스트 주소로 빌드하면 검색에 잡히지 않게:
 *   - 모든 쪽에 <meta name="robots" content="noindex, nofollow">   (src/layouts/Base.astro)
 *   - robots.txt 는 Disallow: / 하나(Sitemap 줄 없음)              (sitemap.mjs 가 dist/robots.txt 를 바꿔 씀)
 *   - dist/_headers 로 모든 응답에 X-Robots-Tag: noindex, nofollow  (Cloudflare Pages 가 읽는 파일 — public/_headers 를 옮긴 것 앞에 덧붙인다)
 * 공개 도메인으로 빌드하면 지금처럼(관리자만 Disallow + Sitemap 줄). 빌드 뒤 검사: scripts/check/site-url.mjs --dist.
 *
 * 이 파일은 다른 모듈을 import 하지 않는다(astro.config · Base.astro · 검사 스크립트가 같이 쓴다).
 */

/** 이 꼬리로 끝나는 호스트는 테스트 주소 */
export const TEST_HOST_SUFFIX = '.pages.dev';

/** 테스트 주소 빌드의 쪽 robots 메타 값 */
export const TEST_ROBOTS_META = 'noindex, nofollow';

/** 테스트 주소 빌드의 robots.txt(전체 막음, Sitemap 줄 없음) */
export const TEST_ROBOTS_TXT =
  '# 테스트 주소(*.pages.dev) 빌드 — 검색에서 뺀다(src/components/seo/test-site.mjs).\nUser-agent: *\nDisallow: /\n';

/**
 * 테스트 주소 빌드가 dist/_headers(Cloudflare Pages 응답 머리) 앞에 덧붙이는 규칙: 모든 응답 X-Robots-Tag noindex.
 * 캐시 규칙(/_astro/ · /_covers/ · /fonts/)은 public/_headers 에 있고 모든 빌드에 같이 나간다(scripts/check/headers.mjs 가 검사).
 * 2026-12-23: 이 파일이 dist/_headers 를 통째로 새로 써서 public/_headers 의 /_covers/ · /fonts/ 줄이 테스트 사이트에서 사라졌다(PR 332 뒤
 * 올린 사이트 실측 max-age=0) — 그래서 덮지 않고 합친다(withTestHeaders).
 */
export const TEST_HEADERS = '/*\n  X-Robots-Tag: noindex, nofollow\n';

/**
 * 빌드가 옮겨 둔 _headers(public/_headers) 앞에 테스트 주소 규칙을 덧붙인다. 이미 있으면 그대로(두 번 불러도 한 번).
 * @param {string | null | undefined} existing 지금 dist/_headers 글(없으면 null)
 * @returns {string}
 */
export function withTestHeaders(existing) {
  const base = (existing ?? '').replace(/\r\n/g, '\n').replace(/^\n+/, '');
  if (/^\s*X-Robots-Tag:\s*noindex/im.test(base)) return base;
  return base.trim() ? `${TEST_HEADERS}\n${base}` : TEST_HEADERS;
}

/**
 * 사이트 주소가 테스트 주소인지.
 * @param {string | URL | undefined | null} site
 * @returns {boolean}
 */
export function isTestSite(site) {
  if (!site) return false;
  try {
    const host = new URL(String(site)).hostname.toLowerCase().replace(/\.$/, '');
    return host.endsWith(TEST_HOST_SUFFIX);
  } catch {
    return false;
  }
}

/**
 * 테스트 주소 판정 — 한 곳에서만 정한다(테스트 사이트 전수 점검 F1, 2026-12-15).
 *
 * 공개 도메인은 아직 정해지지 않았다(이름을 지어 넣지 않는다). 그래서 "빌드 때의 사이트 주소(PUBLIC_SITE_URL)가
 * *.pages.dev 로 끝나면 테스트 주소"로 본다. 테스트 주소로 빌드하면 검색에 잡히지 않게:
 *   - 모든 쪽에 <meta name="robots" content="noindex, nofollow">   (src/layouts/Base.astro)
 *   - robots.txt 는 Disallow: / 하나(Sitemap 줄 없음)              (sitemap.mjs 가 dist/robots.txt 를 바꿔 씀)
 *   - dist/_headers 로 모든 응답에 X-Robots-Tag: noindex, nofollow  (Cloudflare Pages 가 읽는 파일)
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
 * 테스트 주소 빌드의 dist/_headers(Cloudflare Pages 응답 머리).
 * - 모든 응답: X-Robots-Tag noindex.
 * - /_astro/*: 이름에 내용 해시가 붙은 파일(Astro 빌드 CSS · JS)만 1년 보관(immutable). 내용이 바뀌면 이름이 바뀐다.
 *   글꼴(/fonts/subset)·그림(/img)은 이름에 해시가 없어(같은 이름으로 다시 만든다) 넣지 않는다 — 기본값(매번 확인) 그대로.
 *   (속도 2단계, 2026-12-15: 테스트 사이트는 모든 파일이 max-age=0 이라 재방문 때 파일마다 확인 왕복이 생겼다)
 */
export const TEST_HEADERS = '/*\n  X-Robots-Tag: noindex, nofollow\n\n/_astro/*\n  Cache-Control: public, max-age=31536000, immutable\n';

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

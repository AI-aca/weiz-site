/**
 * sitemap.xml 생성 + robots.txt 에 Sitemap 줄 덧붙이기(docs/12 "기술 설정"). astro.config.mjs 의 integrations 에 등록한다.
 *
 * @astrojs/sitemap 대신 직접 만든 이유: package.json 은 공용 파일(AGENTS.md 3절)이라 T5 가 의존성을 늘릴 수 없고,
 * 이 사이트는 정적 페이지 수가 적어 빌드가 끝난 뒤 생성된 페이지 목록으로 충분하다.
 *
 * - 사이트 주소(astro.config 의 site ← PUBLIC_SITE_URL)가 없으면(도메인 미정) sitemap.xml 을 만들지 않고 경고만 남긴다.
 *   sitemap·robots 의 Sitemap 줄은 절대 주소여야 해서, 주소 없이 만들면 잘못된 파일이 된다. 빌드는 그대로 성공한다.
 * - 제외: /admin/ 아래 전부(관리자, noindex), 404 페이지, 글 · 일정 대체 주소 껍데기(…/view/ · /{센터}/notices/event/ — 내용은 ?no= · ?id= 로 브라우저에서 채우므로 빌드 결과는 빈 틀),
 *   RSS 파일(/rss.xml, /{센터}/rss.xml — 페이지가 아니다), 글 목록 찾기 자료(/post-find/*.json — 페이지가 아니다).
 * - 글 페이지(/{센터}/stories/{번호}/ 등)는 빌드 때 발행된 글마다 만들어지므로 그대로 들어간다(docs/12 "글 SEO").
 * - 글 · 일정이 0건인 목록 쪽(data-list-empty)은 넣지 않는다 — 검색 결과에 "준비 중입니다"만 있는 쪽이 나오지 않게. 글이 1건이라도 생기면 다음 빌드에 다시 들어간다
 *   (총괄 결정 2026-12-26). 검색을 막는(noindex) 것은 아니다. 배포 전 검사(scripts/check/seo-pages.mjs)도 같은 함수로 본다.
 * - robots.txt 원본은 public/robots.txt. 사이트 주소가 있을 때만 dist/robots.txt 끝에 Sitemap 줄을 붙인다.
 * - canonical 이 다른 주소를 가리키는 쪽(예: 안내 글이 있는 설명회 상세 /events/{id}/ → 그 글 주소)은 넣지 않는다 — 쪽 canonical 과 같은 기준.
 * - 테스트 주소(*.pages.dev, test-site.mjs)로 빌드하면 robots.txt 를 "Disallow: /"(Sitemap 줄 없음)로 바꿔 쓰고
 *   dist/_headers 에 X-Robots-Tag: noindex 를 덧붙인다(테스트 사이트 전수 점검 F1). public/_headers 에서 옮겨 온 캐시 줄은 그대로 둔다(덮지 않음).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { TEST_ROBOTS_TXT, isTestSite, withTestHeaders } from './test-site.mjs';

/** 사이트맵에서 뺄 경로(앞 슬래시 없는 pathname 기준) */
export const DEFAULT_EXCLUDE = [/^admin(\/|$)/, /^404(\/|$)/, /(^|\/)view\/$/, /(^|\/)notices\/event\/$/, /\.xml$/, /\.json$/];

/**
 * 빌드된 페이지 pathname 목록 → 사이트맵에 넣을 절대 주소(정렬·중복 제거).
 * @param {string[]} pathnames Astro 가 넘기는 pathname("", "songdo/", "admin/login/" 등)
 * @param {string} site 사이트 주소(https://example.com)
 * @param {RegExp[]} [exclude]
 * @param {(path: string) => string | null} [canonicalOf] 쪽(앞 슬래시 없는 pathname)의 canonical 절대 주소(없으면 null)
 * @returns {string[]}
 */
export function sitemapUrls(pathnames, site, exclude = DEFAULT_EXCLUDE, canonicalOf = () => null) {
  const urls = new Set();
  for (const raw of pathnames) {
    const path = raw.replace(/^\/+/, '');
    if (exclude.some((re) => re.test(path))) continue;
    const url = new URL(`/${path}`, site).href;
    const canonical = canonicalOf(path);
    if (canonical && canonical !== url) continue;
    urls.add(url);
  }
  return [...urls].sort();
}

/**
 * 빌드된 HTML 의 canonical 주소(없으면 null).
 * @param {string} html
 * @returns {string | null}
 */
export function canonicalHref(html) {
  return /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1] ?? null;
}

/**
 * 빌드된 HTML 이 글 · 일정 0건인 목록 쪽인가(posts/PostList.astro · hub/EventList.astro 가 붙이는 표시).
 * Astro 는 거짓 값을 data-…="false" 로 적으므로 값이 빈 것만 본다.
 * @param {string} html
 */
export function isEmptyList(html) {
  return /<(?:div|section)\b[^<>]*\sdata-list-empty(?=[\s>]|="")/.test(html);
}

/** @param {string} s */
function escapeXml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * @param {string[]} urls
 * @returns {string}
 */
export function sitemapXml(urls) {
  const body = urls.map((u) => `  <url><loc>${escapeXml(u)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

/**
 * robots.txt 내용에 Sitemap 줄을 붙인다(이미 있으면 그대로).
 * @param {string} robots
 * @param {string} sitemapUrl
 */
export function withSitemapLine(robots, sitemapUrl) {
  if (/^sitemap:/im.test(robots)) return robots;
  const base = robots.endsWith('\n') ? robots : `${robots}\n`;
  return `${base}\nSitemap: ${sitemapUrl}\n`;
}

/**
 * @param {{ exclude?: RegExp[] }} [options]
 * @returns {import('astro').AstroIntegration}
 */
export default function sitemap(options = {}) {
  const exclude = options.exclude ?? DEFAULT_EXCLUDE;
  /** @type {string | undefined} */
  let site;

  return {
    name: 'weiz-sitemap',
    hooks: {
      'astro:config:done': ({ config }) => {
        site = config.site;
      },
      'astro:build:done': async ({ pages, dir, logger }) => {
        if (!site) {
          logger.warn(
            'PUBLIC_SITE_URL 이 없거나 올바른 주소가 아니라 sitemap.xml 을 만들지 않았습니다. 도메인이 정해지면 PUBLIC_SITE_URL 에 https 주소를 넣고 다시 빌드하세요.',
          );
          return;
        }
        const pathnames = pages.map((p) => p.pathname);
        /** @type {Map<string, string | null>} */
        const canonicals = new Map();
        /** @type {Set<string>} 글 · 일정이 0건인 목록 */
        const empty = new Set();
        for (const raw of pathnames) {
          const path = raw.replace(/^\/+/, '');
          if (exclude.some((re) => re.test(path))) continue;
          try {
            const html = await readFile(new URL(`${path}index.html`, dir), 'utf8');
            canonicals.set(path, canonicalHref(html));
            if (isEmptyList(html)) empty.add(raw);
          } catch {
            canonicals.set(path, null);
          }
        }
        const urls = sitemapUrls(pathnames.filter((p) => !empty.has(p)), site, exclude, (path) => canonicals.get(path) ?? null);
        const sitemapUrl = new URL('/sitemap.xml', site).href;
        await writeFile(new URL('sitemap.xml', dir), sitemapXml(urls), 'utf8');

        const robotsFile = new URL('robots.txt', dir);
        if (isTestSite(site)) {
          await writeFile(robotsFile, TEST_ROBOTS_TXT, 'utf8');
          const headersFile = new URL('_headers', dir);
          const kept = await readFile(headersFile, 'utf8').catch(() => null);
          await writeFile(headersFile, withTestHeaders(kept), 'utf8');
          logger.info(`sitemap.xml: ${urls.length}개 주소 · 테스트 주소(${site}) 빌드라 robots.txt Disallow: / · _headers X-Robots-Tag: noindex`);
          return;
        }
        try {
          const robots = await readFile(robotsFile, 'utf8');
          await writeFile(robotsFile, withSitemapLine(robots, sitemapUrl), 'utf8');
        } catch {
          logger.warn('dist/robots.txt 가 없어 Sitemap 줄을 붙이지 못했습니다. public/robots.txt 를 확인하세요.');
        }
        logger.info(`sitemap.xml: ${urls.length}개 주소${empty.size ? ` · 0건인 목록 ${empty.size}쪽은 뺌` : ''}`);
      },
    },
  };
}

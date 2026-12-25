/**
 * 배포 전 주소 검사(docs/17 "공개 당일 순서", .github/workflows/deploy.yml) — 자리표시 주소로 공개되는 사고를 막는다.
 *
 *   node scripts/check/site-url.mjs --env    빌드 전: 환경 변수(PUBLIC_SITE_URL · Supabase 공개 값) 검사
 *   node scripts/check/site-url.mjs --dist   빌드 뒤: dist 의 canonical · og:url · sitemap · robots · RSS 가 그 주소로 만들어졌는지 검사
 *     + 방문자 쪽 전부의 대표 주소 · 공유 미리보기 · 구조 정보 · sitemap · 제목과 설명(seo-pages.mjs)
 *     + 원장님이 정할 값의 자리표시 · 샘플 표시가 남았으면 정식 주소로 내보내지 않는다(leftovers.mjs, 테스트 주소는 알림만)
 *   (둘 다 주면 둘 다. 값은 환경 변수에서 읽고, 없으면 저장소 루트 .env 에서 읽는다.)
 *
 * 사이트 주소가 빌드에 들어가는 곳은 모두 Astro 의 site(astro.config.mjs 의 siteUrl() ← PUBLIC_SITE_URL)에서 나온다:
 *   canonical·og:url·og:image(src/components/seo/Seo.astro), JSON-LD url(schema.ts), RSS 링크(rss.ts),
 *   sitemap.xml·robots.txt 의 Sitemap 줄(sitemap.mjs). 그래서 PUBLIC_SITE_URL 하나만 맞으면 된다.
 * 사이트 주소는 루트 경로(https://도메인/)만 된다. 하위 경로(https://아이디.github.io/저장소/)는 내부 링크·글꼴·이미지가
 * 모두 루트 경로(/songdo/, /fonts/…)라 동작하지 않는다 — 검사가 막는다(docs/17 "github.io 하위 경로").
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTestSite } from '../../src/components/seo/test-site.mjs';
import { checkHeaderRules } from './headers.mjs';
import { checkLeftovers } from './leftovers.mjs';
import { checkSeoPages } from './seo-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** 자리표시·시험용으로 쓰는 주소(공개 주소가 될 수 없음) */
const PLACEHOLDER_HOST = [
  /(^|\.)example\.(com|org|net)$/,
  /\.(example|invalid|test|localhost|local)$/,
  /^localhost$/,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^\[/,
  /x{4,}/,
];

/**
 * PUBLIC_SITE_URL 검사.
 * @param {string | undefined} raw
 * @returns {{ ok: true, origin: string } | { ok: false, error: string }}
 */
export function checkSiteUrl(raw) {
  const value = (raw ?? '').trim();
  if (!value) return { ok: false, error: 'PUBLIC_SITE_URL 이 비어 있습니다. 도메인이 정해지면 https://도메인 을 넣으세요.' };
  if (/[[\]]|자리표시|미정|확정|도메인/.test(value)) {
    return { ok: false, error: `PUBLIC_SITE_URL 이 자리표시입니다(${value}). 실제 공개 주소를 넣으세요.` };
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: `PUBLIC_SITE_URL 이 주소 형식이 아닙니다(${value}).` };
  }
  if (url.protocol !== 'https:') return { ok: false, error: `PUBLIC_SITE_URL 은 https 여야 합니다(${value}).` };
  if (url.username || url.password || url.search || url.hash || url.port) {
    return { ok: false, error: `PUBLIC_SITE_URL 에는 도메인만 넣습니다(계정·포트·?·# 없이) (${value}).` };
  }
  if (url.pathname !== '/') {
    return {
      ok: false,
      error: `PUBLIC_SITE_URL 에 하위 경로(${url.pathname})가 있습니다. 이 사이트는 루트 경로(https://도메인/)에서만 동작합니다(docs/17 "github.io 하위 경로").`,
    };
  }
  if (!url.hostname.includes('.') || PLACEHOLDER_HOST.some((re) => re.test(url.hostname))) {
    return { ok: false, error: `PUBLIC_SITE_URL 이 시험용·자리표시 주소입니다(${url.hostname}).` };
  }
  return { ok: true, origin: url.origin };
}

/** JWT 의 payload(서명 검사 없이 내용만) */
function jwtPayload(token) {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

/**
 * Supabase 공개 값 검사. anon(공개) 키 자리에 관리자 키(service_role·secret)가 들어가면 빌드 결과로 공개되므로 막는다.
 * @param {string | undefined} url
 * @param {string | undefined} key
 * @returns {string[]} 오류 목록
 */
export function checkSupabase(url, key) {
  const errors = [];
  const u = (url ?? '').trim();
  const k = (key ?? '').trim();
  if (!u || /x{4,}/.test(u)) errors.push('PUBLIC_SUPABASE_URL 이 비었거나 자리표시입니다. 비어 있으면 글·실적·예약이 동작하지 않는 사이트가 공개됩니다.');
  else {
    try {
      const parsed = new URL(u);
      if (parsed.protocol !== 'https:') errors.push('PUBLIC_SUPABASE_URL 은 https 여야 합니다.');
      if (PLACEHOLDER_HOST.some((re) => re.test(parsed.hostname))) errors.push('PUBLIC_SUPABASE_URL 이 시험용 주소입니다.');
    } catch {
      errors.push('PUBLIC_SUPABASE_URL 이 주소 형식이 아닙니다.');
    }
  }
  if (!k || /\.\.\.$|fake/.test(k)) errors.push('PUBLIC_SUPABASE_ANON_KEY 가 비었거나 자리표시입니다.');
  else if (/^sb_secret_/.test(k)) errors.push('PUBLIC_SUPABASE_ANON_KEY 에 비밀(secret) 키가 들어 있습니다. 공개(publishable·anon) 키를 넣으세요.');
  else if (!/^sb_publishable_/.test(k)) {
    const role = jwtPayload(k)?.role;
    if (role !== 'anon') {
      errors.push(
        `PUBLIC_SUPABASE_ANON_KEY 의 역할이 anon 이 아닙니다(${role ?? '읽을 수 없음'}). 관리자 키(service_role)는 브라우저에 공개되면 안 됩니다. Project Settings → API 의 anon(public) 키를 넣으세요.`,
      );
    }
  }
  return errors;
}

/** @param {string} dir */
async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

/**
 * 빌드 결과 검사: 주소가 들어가는 파일이 모두 origin 으로 만들어졌는지.
 * @param {string} distDir
 * @param {string} origin https://도메인
 * @returns {Promise<string[]>} 오류 목록
 */
export async function checkDist(distDir, origin) {
  const errors = [];
  const read = async (rel) => {
    try {
      return await readFile(path.join(distDir, rel), 'utf8');
    } catch {
      return null;
    }
  };

  const home = await read('index.html');
  if (!home) errors.push('dist/index.html 이 없습니다.');
  else {
    const canonical = /<link rel="canonical" href="([^"]+)"/.exec(home)?.[1];
    if (canonical !== `${origin}/`) errors.push(`통합 메인 canonical 이 ${origin}/ 가 아닙니다(${canonical ?? '없음'}).`);
    const ogUrl = /<meta property="og:url" content="([^"]+)"/.exec(home)?.[1];
    if (ogUrl !== `${origin}/`) errors.push(`통합 메인 og:url 이 ${origin}/ 가 아닙니다(${ogUrl ?? '없음'}).`);
    const ogImage = /<meta property="og:image" content="([^"]+)"/.exec(home)?.[1];
    if (!ogImage?.startsWith(`${origin}/`)) errors.push(`통합 메인 og:image 가 ${origin} 주소가 아닙니다(${ogImage ?? '없음'}).`);
  }

  const sitemap = await read('sitemap.xml');
  if (!sitemap) errors.push('dist/sitemap.xml 이 없습니다(PUBLIC_SITE_URL 이 빌드에 들어가지 않음).');
  else {
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    if (locs.length === 0) errors.push('sitemap.xml 에 주소가 없습니다.');
    const wrong = locs.filter((l) => !l.startsWith(`${origin}/`));
    if (wrong.length) errors.push(`sitemap.xml 에 다른 주소가 있습니다: ${wrong.slice(0, 3).join(', ')}`);
    if (locs.some((l) => /\/admin\//.test(l))) errors.push('sitemap.xml 에 관리자 주소가 있습니다.');
  }

  // 테스트 주소(*.pages.dev) 빌드는 검색에서 빠져야 하고, 공개 주소 빌드는 막는 것이 없어야 한다(src/components/seo/test-site.mjs, 점검 F1).
  const test = isTestSite(origin);
  const robots = await read('robots.txt');
  const disallowAll = Boolean(robots && /^Disallow:\s*\/\s*$/m.test(robots));
  const sitemapLine = Boolean(robots && /^sitemap:/im.test(robots));
  const headers = await read('_headers');
  const headerNoindex = Boolean(headers && /^\s*X-Robots-Tag:\s*noindex/im.test(headers));
  if (test) {
    if (!disallowAll) errors.push(`테스트 주소(${origin}) 빌드인데 robots.txt 에 "Disallow: /" 가 없습니다.`);
    if (sitemapLine) errors.push(`테스트 주소(${origin}) 빌드인데 robots.txt 에 Sitemap 줄이 있습니다.`);
    if (!headerNoindex) errors.push(`테스트 주소(${origin}) 빌드인데 _headers 에 "X-Robots-Tag: noindex" 가 없습니다.`);
  } else {
    if (!robots?.includes(`Sitemap: ${origin}/sitemap.xml`)) errors.push(`robots.txt 에 "Sitemap: ${origin}/sitemap.xml" 줄이 없습니다.`);
    if (disallowAll) errors.push('robots.txt 가 사이트 전체를 막고 있습니다(Disallow: /).');
    if (headerNoindex) errors.push('_headers 에 X-Robots-Tag: noindex 가 있습니다(공개 주소 빌드).');
  }
  // 캐시 줄(/_astro/ · /_covers/ · /fonts/ — public/_headers)은 어느 주소 빌드든 남아 있어야 한다(2026-12-23: 테스트 주소 빌드가 덮어 지웠다).
  for (const f of checkHeaderRules(headers)) errors.push(`_headers: ${f.message}`);

  const rss = await read('rss.xml');
  if (!rss) errors.push('dist/rss.xml 이 없습니다.');
  else {
    const links = [...rss.matchAll(/<link>([^<]+)<\/link>/g)].map((m) => m[1]);
    const wrong = links.filter((l) => !l.startsWith(`${origin}/`));
    if (wrong.length) errors.push(`rss.xml 링크가 절대 주소가 아닙니다: ${wrong.slice(0, 3).join(', ')}`);
  }

  // 자리표시 주소·이 PC 주소가 공개 파일에 남았는지(html·xml·txt)
  const bad = /\[도메인-미정\]|https?:\/\/(localhost|127\.0\.0\.1)[:/]/;
  const noindexMeta = /<meta name="robots" content="noindex/;
  /** 공개 주소 빌드에서도 noindex 인 쪽: 없는 주소 화면(404) · 관리자 · 글 대체 주소(…/view/) · 일정 대체 주소(/{센터}/notices/event/ — sitemap.mjs DEFAULT_EXCLUDE 와 같음) */
  const noindexByDesign = /^404\.html$|^admin(\/|$)|(^|\/)view\/|(^|\/)notices\/event\/index\.html$/;
  const indexed = [];
  const notIndexed = [];
  for (const file of await walk(distDir)) {
    if (!/\.(html|xml|txt|json)$/.test(file)) continue;
    const text = await readFile(file, 'utf8');
    const m = bad.exec(text);
    const rel = path.relative(distDir, file).split(path.sep).join('/');
    if (m) errors.push(`${rel} 에 ${m[0]} 가 남아 있습니다.`);
    if (!file.endsWith('.html')) continue;
    if (noindexMeta.test(text)) {
      if (!noindexByDesign.test(rel)) notIndexed.push(rel);
    } else indexed.push(rel);
  }
  if (test && indexed.length) errors.push(`테스트 주소 빌드인데 robots noindex 메타가 없는 쪽: ${indexed.slice(0, 3).join(', ')}${indexed.length > 3 ? ` 외 ${indexed.length - 3}개` : ''}`);
  if (!test && notIndexed.length) errors.push(`공개 주소 빌드인데 robots noindex 메타가 있는 쪽: ${notIndexed.slice(0, 3).join(', ')}${notIndexed.length > 3 ? ` 외 ${notIndexed.length - 3}개` : ''}`);
  return errors;
}

/** .env 를 읽어 process.env 에 없는 값만 채운다(값은 출력하지 않는다). */
async function loadDotEnv() {
  try {
    const text = await readFile(path.join(ROOT, '.env'), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
    }
  } catch {
    // .env 가 없으면 환경 변수만 쓴다(CI).
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const doEnv = argv.includes('--env');
  const doDist = argv.includes('--dist');
  if (!doEnv && !doDist) {
    console.error('사용: node scripts/check/site-url.mjs --env | --dist');
    process.exit(2);
  }
  await loadDotEnv();
  const site = checkSiteUrl(process.env.PUBLIC_SITE_URL);
  const errors = [];
  if (!site.ok) errors.push(site.error);
  if (doEnv) errors.push(...checkSupabase(process.env.PUBLIC_SUPABASE_URL, process.env.PUBLIC_SUPABASE_ANON_KEY));
  if (doDist && site.ok) {
    const distDir = path.join(ROOT, 'dist');
    const built = await stat(distDir).then(() => true, () => false);
    if (built) {
      const warn = (m) => console.warn(`알림(배포는 막지 않음): ${m}`);
      errors.push(...(await checkDist(distDir, site.origin)), ...(await checkSeoPages(distDir, site.origin, warn)));
      const left = await checkLeftovers(distDir);
      if (isTestSite(site.origin)) left.forEach(warn);
      else errors.push(...left);
    } else errors.push('dist 가 없습니다. 먼저 npm run build.');
  }
  if (errors.length) {
    for (const e of errors) console.error(`✗ ${e}`);
    console.error(`\n배포 주소 검사 실패 ${errors.length}건 — 공개하지 않습니다(docs/17).`);
    process.exit(1);
  }
  console.log(`배포 주소 검사 통과: ${site.ok ? site.origin : ''}${doDist ? ' (빌드 결과 포함)' : ''}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

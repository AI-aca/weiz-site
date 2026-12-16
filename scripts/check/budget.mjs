/**
 * 성능 예산(docs/09) — 빌드 결과(dist)의 공개 페이지마다 검사한다. scripts/check/run.mjs 가 dist 가 있으면 부른다.
 *
 * 1) 첫 화면 JS(gzip): 페이지의 <script type="module"> 과 그것이 정적 import 로 끌어오는 파일의 gzip 합.
 *    동적 import(import('…'))로 나중에 받는 파일은 넣지 않는다. 관리자(/admin)는 방문자 화면이 아니라 제외.
 * 2) preload 글꼴: <link rel="preload" as="font"> 개수와 파일 용량 합.
 * 3) dist/fonts 의 글꼴 파일이 모두 CSS 에서 쓰이는지(원본 통글꼴이 배포에 섞이지 않게).
 * 4) 첫 화면 이미지(LCP 후보): <link rel="preload" as="image"> 의 href·imagesrcset 과 <img fetchpriority="high"> 의 src·srcset 이
 *    가리키는 사이트 안 파일 하나하나의 용량, 그리고 이미지 preload 개수. 외부 주소(글 대표 이미지 등 Storage)는 재지 않는다.
 * 5) 렌더를 막는 CSS(gzip): <head> 의 stylesheet 링크 파일과 인라인 <style> 의 합.
 * 6) 첫 화면 제목(data-motion="hero-title", 제목 글꼴 WEIZ Display) 글자가 모두 preload 조각(k0)의 unicode-range 안에 있는지.
 *    라벨(hero-label)은 확정 톤 G(2026-12-11)부터 본문 글꼴(Pretendard 700 → Medium 조각)이라 k0(제목 글꼴만)가 아니라 10)이 굵기에 맞는 s 조각으로 본다.
 * 7) 첫 화면 정물(data-motion="hero-media")이 있는 긴 페이지(통합 메인·센터 메인)의 CSS 에 content-visibility: auto(첫 화면 뒤 칸 그리기 미룸)가 있는지.
 * 8) 같은 조각을 두 번 받지 않는다: 페이지 스크립트에서 닿는 모든 JS(정적 import · 동적 import · Vite 미리받기 목록 "_astro/…")를 모아
 *    해시를 뺀 이름(supabase.L3GtAgzk.js → supabase)이 겹치는 파일이 둘 이상이면, 묶은 페이지(_astro/p)가 묶음 밖 원래 조각을 받으면,
 *    그리고 가리키는 파일이 dist 에 없으면 실패.
 *    2026-12-07 채점 R1: 다시 묶은 조각(_astro/p)의 미리받기 목록이 원래 조각(_astro/supabase.*.js)을 가리켜
 *    통합 메인 · 센터 메인 · 목록이 supabase 56KB 를 두 번, 글 상세가 쓰지 않는 조각 65KB 를 더 받았다(scripts/build/page-scripts.mjs).
 *
 * 9) 넘김 화면 숨은 장면(data-hc-slide + inert)의 그림에 fetchpriority="high" 나 preload 가 없는지.
 * 10) 첫 페인트 전 글자(브라우저, 360×640): 첫 페인트 전에 배치되는 고정 글자(머리글 · 공지 띠 틀 · 첫 화면 · 숨은 장면 · 하단 바, 그리고
 *    첫 화면 아래라도 content-visibility 칸 밖에 배치된 글)가 맞는 굵기의 s · k0 조각 안에 있는지.
 *    2026-12-15: 첫 화면 높이 안만 보다가 #151 처리방침 · 예약 동의 문구의 새 글자(첫 화면 아래)를 놓쳐 처리방침이 첫 페인트 전 조각 14개 391KB 를 받았다.
 *    운영 DB 글자(DB_TEXT_SELECTOR: [data-db-text] · data-slot="title"·"summary")는 뺀다. 조각(*.s.woff2)이 있는 dist 에서만, Playwright 브라우저가 없으면 건너뛰고 알린다.
 *    9)~10)은 2026-12-15 성능 회귀(확정 톤 G · 넘김 화면 뒤 npm run fonts 를 다시 돌리지 않아 통합 메인 LCP 4.4~5.0s)를 다시 잡으려고 넣었다.
 *    6)은 제목 · 라벨 글자만 보았기 때문에 하단 바 '예약하기'(굵기 700 → Medium 조각)의 '하' 하나로 c5 조각을 받는 것을 놓쳤다.
 *
 * 5)~7)은 2026-12-03 성능 회귀(PR #22 뒤 통합 메인 94 → 76~83, 송도센터 96 → 80~82)를 다시 잡으려고 넣었다.
 *   원인: 첫 페인트 전에 긴 페이지 전체를 배치하면서 아래 칸 글(글 목록 제목 등)이 쓰는 글꼴 조각(c1~c5, 각 30~40KB)까지 받았고,
 *   첫 화면 영문 라벨(italic)·빈칸이 k0 에 없어 제목 글꼴 s 조각도 첫 페인트 전에 받았다. 측정·근거: docs/09 "성능 회귀 기록".
 *   CSS 상한 16KB: 2026-12-03 최대 12.9KB(통합 메인) → 내용이 늘어날 여유를 두되 두 배 가까이 커지면 잡는다.
 *
 * 상한 근거(2026-11-30 측정, PR 설명 참고): 첫 화면 JS 최대 15.8KB(센터 메인), 통합 메인 13.7KB
 *   → 상한 25KB(docs/09 목표 50KB 보다 낮게 두어 다시 커지는 것을 일찍 잡고, 작은 기능 추가 여유 약 9KB).
 * preload 글꼴 14.3KB(마루부리 k0 조각) → 상한 24KB(첫 화면 제목 글자가 늘어도 여유, 통글꼴 0.9MB 는 바로 걸림).
 *   2026-12-01 시안 V2: 제목 글꼴을 Pretendard Bold 로 바꿔 k0 조각 7.7KB(상한은 그대로).
 * 첫 화면 이미지(2026-11-30 디자인 A, npm run images): 가장 큰 파일 12.7KB(통합 메인 세로판 770px WebP)
 *   → 파일당 상한 60KB(2배 해상도 원본을 받아 다시 만들어도 들어갈 여유, 원본 JPG 0.5MB 를 그대로 쓰면 바로 걸림).
 *   이미지 preload 는 휴대폰판·PC판(media 로 하나만 받음) 2개까지.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

export const BUDGET = {
  firstScreenJsGzip: 25 * 1024,
  preloadFontBytes: 24 * 1024,
  preloadFontCount: 1,
  firstScreenImageBytes: 60 * 1024,
  preloadImageCount: 2,
  renderBlockingCssGzip: 16 * 1024,
};

/** 이 비율을 넘으면 실패는 아니지만 알림 줄을 낸다(한도에 꽉 차기 전에 알기 — 2026-12-17 렌더를 막는 CSS 가 16.0/16KB 로 며칠 남은 일) */
export const BUDGET_WARN_RATIO = 0.95;

/**
 * 한도의 95% 를 넘은(한도 안) 예산 — 첫 화면 JS · 렌더를 막는 CSS · preload 글꼴 · 첫 화면 이미지 중 가장 큰 쪽.
 * @param {{ url: string, js: number, css: number, fontBytes: number, imageMax: number }[]} pages checkBudget 의 pages
 * @returns {{ key: string, label: string, url: string, value: number, limit: number }[]}
 */
export function budgetWarnings(pages, budget = BUDGET, ratio = BUDGET_WARN_RATIO) {
  const items = [
    { key: 'js', label: '첫 화면 JS(gzip)', limit: budget.firstScreenJsGzip },
    { key: 'css', label: '렌더를 막는 CSS(gzip)', limit: budget.renderBlockingCssGzip },
    { key: 'fontBytes', label: 'preload 글꼴', limit: budget.preloadFontBytes },
    { key: 'imageMax', label: '첫 화면 이미지', limit: budget.firstScreenImageBytes },
  ];
  const out = [];
  for (const it of items) {
    let top = null;
    for (const p of pages) if ((p[it.key] ?? 0) > (top?.[it.key] ?? -1)) top = p;
    if (!top) continue;
    const value = top[it.key] ?? 0;
    if (value > it.limit * ratio && value <= it.limit) out.push({ key: it.key, label: it.label, url: top.url, value, limit: it.limit });
  }
  return out;
}

const FIX = {
  js:
    '첫 화면 JS 가 성능 예산을 넘었습니다. 모바일(느린 4G)에서 JS 가 크면 첫 화면이 늦게 반응합니다(docs/09 목표 50KB gzip). ' +
    '첫 화면에 필요 없는 큰 라이브러리(supabase-js, GSAP 등)는 정적 import 대신 섹션이 화면에 가까워질 때 ' +
    "await import('…') 로 불러오세요(예: src/components/hub/hub-data.ts, src/components/center/lib/api.ts). " +
    '아래 목록에서 큰 파일을 끌어오는 import 를 찾으세요.',
  fontBytes:
    'preload 하는 글꼴이 너무 큽니다. preload 는 다른 자원보다 먼저 받으므로 크면 첫 화면이 늦어집니다. ' +
    '첫 화면 제목 글자만 든 조각(public/fonts/subset/*.k0.woff2) 하나만 preload 하세요. ' +
    '조각이 커졌다면 첫 화면 제목 글자가 늘어난 것이니 npm run fonts(DB 없음 · 가짜 글 · 운영 자료 세 상태를 빌드해 모음) → npm run build 로 다시 만들고 확인하세요.',
  fontCount:
    '글꼴 preload 는 첫 화면 제목용 조각(Pretendard Bold k0) 1개만 둡니다(docs/09). 나머지 글꼴은 font-display: swap 으로 필요할 때 받습니다.',
  fontMissing: 'preload 한 글꼴 파일이 dist 에 없습니다. 조각 이름이 바뀌었으면 src/layouts/Base.astro 의 href 를 고치세요(npm run fonts 출력 참고).',
  image:
    '첫 화면 이미지가 너무 큽니다. 첫 화면 이미지는 LCP(가장 큰 그림이 보이는 시간)를 정하므로 느린 4G 에서 2.5초 안에 보이려면 작아야 합니다(docs/09). ' +
    '원본을 직접 쓰지 말고 npm run images(scripts/images.mjs)로 화면 크기에 맞춰 자른 AVIF·WebP 와 srcset 을 쓰세요(src/components/common/Picture.astro).',
  imageCount:
    '이미지 preload 가 너무 많습니다. preload 는 다른 자원보다 먼저 받으므로 첫 화면 정물 하나(휴대폰판·PC판을 media 로 나눠 2개)만 두세요(src/components/common/ImagePreload.astro).',
  imageMissing: '첫 화면 이미지 파일이 dist 에 없습니다. npm run images 를 실행했는지, 주소가 맞는지 확인하세요.',
  css:
    '렌더를 막는 CSS 가 성능 예산을 넘었습니다. <head> 의 CSS 는 다 받기 전까지 화면을 그리지 않으므로 느린 4G 에서 첫 페인트가 늦어집니다(docs/09). ' +
    '쓰지 않는 규칙을 지우고, 한 페이지에서만 쓰는 큰 규칙은 그 컴포넌트의 <style> 로 옮겨 다른 페이지가 받지 않게 하세요. 아래 목록에서 큰 파일을 찾으세요.',
  k0:
    '첫 화면 제목 글자가 preload 하는 제목 글꼴 조각(k0)에 없습니다. 없는 글자 때문에 첫 페인트 전에 큰 조각(s·c, 20~40KB)을 더 받아 LCP 가 늦어집니다(2026-12-03 성능 회귀). ' +
    '첫 화면 글이 바뀌었으면 npm run fonts(DB 없음 · 가짜 글 · 운영 자료 세 상태를 빌드해 모음) → npm run build 로 조각을 다시 만드세요(scripts/fonts.mjs 가 첫 화면 글자를 k0 에 넣는다).',
  defer:
    '첫 화면 정물(data-motion="hero-media")이 있는 긴 페이지인데 첫 화면 뒤 칸 그리기 미룸(content-visibility: auto)이 없습니다. ' +
    '없으면 첫 페인트 전에 페이지 전체를 배치하고 아래 칸 글(글 목록 제목 등)이 쓰는 글꼴 조각까지 받아 LCP 가 늦어집니다(2026-12-03 측정: 통합 메인 95 → 83). ' +
    '페이지 파일의 <style> 에 첫 화면 칸을 뺀 #main > section 과 .site-footer 에 content-visibility: auto; contain-intrinsic-size: auto 720px 를 두세요(src/pages/index.astro 참고, docs/09).',
  dupChunk:
    '같은 조각을 두 번 받습니다. 페이지 스크립트를 다시 묶은 조각(_astro/p)의 Vite 미리받기 목록이 원래 조각(_astro/…)을 가리키면 ' +
    '브라우저가 쓰지 않는 원래 조각까지 받습니다(2026-12-07 측정: 글 상세 +65KB · LCP +0.45s). ' +
    'scripts/build/page-scripts.mjs 의 rewritePreload 가 미리받기 목록을 새 조각 이름으로 바꾸는지 확인하세요.',
  chunkMissing: '스크립트가 가리키는 조각 파일이 dist 에 없습니다. 브라우저에서 조각을 못 받아 기능이 멈춥니다. scripts/build/page-scripts.mjs 의 rewritePreload 를 확인하세요.',
  hiddenHigh:
    '넘김 화면의 숨은 장면(2번째 장면부터) 그림에 fetchpriority="high" 가 있습니다. 숨은 장면도 자리는 배치되므로 첫 화면 그림 · 글꼴과 같이 높은 우선순위로 받아 LCP 가 늦어집니다(2026-12-15 측정: 송도 −0.35s). ' +
    '숨은 장면 그림은 loading="lazy" + fetchpriority="low" 로 두세요(src/components/common/HeroSlide.astro).',
  hiddenPreload:
    '넘김 화면의 숨은 장면(2번째 장면부터) 그림을 preload 합니다. preload 는 첫 화면 정물 하나(휴대폰판 · PC판)만 둡니다 — 숨은 장면 그림은 첫 페인트 뒤에 받습니다(src/components/common/HeroSlide.astro).',
  glyph:
    '첫 페인트 전에 배치되는 글자가 자주 쓰는 글자 조각(s · k0)에 없으면, 그 글자 하나 때문에 30~60KB 조각을 첫 페인트 전에 더 받아 LCP 가 늦어집니다(2026-12-15 측정: 통합 메인 LCP 4.37s → 조각 정리 뒤 2.4s). ' +
    '화면 글(머리글 · 첫 화면 · 넘김 장면 · 하단 바 문구, 굵기)이 바뀌었으면 npm run fonts(DB 없음 · 가짜 글 · 운영 자료 세 상태를 빌드해 모음) → npm run build 로 조각을 다시 만드세요(docs/09). ' +
    '운영 DB 에서 오는 글자라면 그 요소에 data-db-text 를 붙여 이 검사에서 빼세요.',
  fontUnused:
    'CSS 에서 쓰지 않는 글꼴 파일이 배포됩니다(통글꼴 원본이 public 에 들어갔을 수 있음). ' +
    '원본은 fonts/source 에 두고, 배포용 조각은 npm run fonts 로 public/fonts/subset 에 만드세요.',
};

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

/** 정적 import·export-from·side-effect import 의 경로. 동적 import('…')는 넣지 않는다. */
export function staticImports(code) {
  const out = [];
  const re = /(?:^|[^.\w$])(?:import|export)\s*(?:[\w$*{}\s,]*?\bfrom\s*)?["']([^"']+)["']/g;
  for (let m = re.exec(code); m; m = re.exec(code)) out.push(m[1]);
  return out;
}

/** 페이지의 module 스크립트: 외부 파일 경로와 인라인 본문 */
export function moduleScripts(html) {
  const srcs = [];
  const inline = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const attrs = m[1];
    if (!/\btype\s*=\s*["']?module/i.test(attrs)) continue;
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (src) srcs.push(src[1]);
    else inline.push(m[2]);
  }
  return { srcs, inline };
}

/** <link rel="preload" as="font" href="…"> 의 href */
export function preloadFonts(html) {
  const out = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\brel\s*=\s*["']?preload/i.test(tag) || !/\bas\s*=\s*["']?font/i.test(tag)) continue;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (href) out.push(href[1]);
  }
  return out;
}

/** srcset 문자열의 주소들 */
function srcsetUrls(value) {
  return value
    .split(',')
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);
}

/** 첫 화면 이미지: { preloads: 이미지 preload 개수, urls: 가리키는 주소 목록 } */
export function firstScreenImages(html) {
  const urls = [];
  let preloads = 0;
  const attr = (tag, name) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1] ?? null;
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\brel\s*=\s*["']?preload/i.test(tag) || !/\bas\s*=\s*["']?image/i.test(tag)) continue;
    preloads += 1;
    const href = attr(tag, 'href');
    if (href) urls.push(href);
    const set = attr(tag, 'imagesrcset');
    if (set) urls.push(...srcsetUrls(set));
  }
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\bfetchpriority\s*=\s*["']?high/i.test(tag)) continue;
    const src = attr(tag, 'src');
    if (src) urls.push(src);
    const set = attr(tag, 'srcset');
    if (set) urls.push(...srcsetUrls(set));
  }
  return { preloads, urls: [...new Set(urls)] };
}

function resolveUrl(from, spec) {
  if (/^[a-z]+:/i.test(spec) || spec.startsWith('//')) return null; // 외부 주소는 dist 밖
  if (spec.startsWith('/')) return spec.split(/[?#]/)[0];
  if (!spec.startsWith('.')) return null; // 맨 이름(번들되지 않은 패키지)은 없음
  return path.posix.join(path.posix.dirname(from), spec).split(/[?#]/)[0];
}

const gz = (buf) => gzipSync(buf).length;

/**
 * 한 페이지의 첫 화면 JS. readJs(url) 은 dist 기준 경로의 파일 내용(Buffer|null).
 * 반환: { total, files: [{ url, gzip }] } (inline 은 url '(inline)')
 */
export async function firstScreenJs(html, pageUrl, readJs) {
  const { srcs, inline } = moduleScripts(html);
  const files = [];
  const seen = new Set();
  const queue = [];
  for (const s of srcs) {
    const u = resolveUrl(pageUrl, s);
    if (u) queue.push(u);
  }
  for (const code of inline) {
    files.push({ url: '(inline)', gzip: gz(Buffer.from(code)) });
    for (const spec of staticImports(code)) {
      const u = resolveUrl(pageUrl, spec);
      if (u) queue.push(u);
    }
  }
  while (queue.length) {
    const u = queue.shift();
    if (seen.has(u)) continue;
    seen.add(u);
    const buf = await readJs(u);
    if (!buf) continue;
    files.push({ url: u, gzip: gz(buf) });
    for (const spec of staticImports(buf.toString('utf8'))) {
      const next = resolveUrl(u, spec);
      if (next) queue.push(next);
    }
  }
  return { total: files.reduce((n, f) => n + f.gzip, 0), files };
}

/** 동적 import('…') 경로(따옴표 · 백틱) */
export function dynamicImports(code) {
  return [...code.matchAll(/(?:^|[^.\w$])import\(\s*(["'`])([^"'`$]+)\1\s*\)/g)].map((m) => m[2]);
}

/** Vite 미리받기 목록의 조각 글자 "_astro/…js"(사이트 base 기준) → dist 기준 경로 */
export function preloadDeps(code) {
  return [...code.matchAll(/(["'`])(_astro\/[\w./-]+\.js)\1/g)].map((m) => `/${m[2]}`);
}

/** 해시를 뺀 조각 이름: /_astro/p/supabase.L3GtAgzk.js → supabase */
export function chunkName(url) {
  return path.posix.basename(url).replace(/\.[\w-]+\.js$/, '').replace(/\.js$/, '');
}

/**
 * 페이지에서 닿는 모든 JS(정적 · 동적 import · 미리받기 목록). 반환: { files: url[], missing: url[], dups: [이름, url[]][] }
 */
export async function pageChunks(html, pageUrl, readJs) {
  const { srcs, inline } = moduleScripts(html);
  const seen = new Set();
  const missing = [];
  const queue = [];
  const push = (from, specs) => {
    for (const s of specs) {
      const u = resolveUrl(from, s);
      if (u) queue.push(u);
    }
  };
  push(pageUrl, srcs);
  for (const code of inline) {
    push(pageUrl, [...staticImports(code), ...dynamicImports(code)]);
    queue.push(...preloadDeps(code));
  }
  while (queue.length) {
    const u = queue.shift();
    if (seen.has(u)) continue;
    seen.add(u);
    const buf = await readJs(u);
    if (!buf) {
      missing.push(u);
      continue;
    }
    const code = buf.toString('utf8');
    push(u, [...staticImports(code), ...dynamicImports(code)]);
    queue.push(...preloadDeps(code));
  }
  const files = [...seen].filter((u) => !missing.includes(u));
  const byName = new Map();
  for (const u of files) byName.set(chunkName(u), [...(byName.get(chunkName(u)) ?? []), u]);
  // 묶은 페이지(스크립트가 /_astro/p/ 하나)는 묶음 폴더 밖 원래 조각을 받을 일이 없다 — 받으면 남은 미리받기 글자다.
  const bundled = srcs.length > 0 && srcs.every((s) => (resolveUrl(pageUrl, s) ?? '').startsWith('/_astro/p/'));
  const stray = bundled ? files.filter((u) => !u.startsWith('/_astro/p/')) : [];
  return { files, missing, stray, dups: [...byName].filter(([, list]) => list.length > 1) };
}

/**
 * 렌더를 막는 CSS: <head> 의 <link rel="stylesheet"> 파일과 인라인 <style> 의 gzip 합.
 * 반환: { total, files: [{ url, gzip }], text: 모든 CSS 본문(다른 검사용) }
 */
export async function renderBlockingCss(html, pageUrl, readFileAt) {
  const head = html.split(/<\/head>/i)[0];
  const files = [];
  const texts = [];
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\brel\s*=\s*["']?stylesheet/i.test(tag) || /\bmedia\s*=\s*["']?print/i.test(tag)) continue;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    const u = href ? resolveUrl(pageUrl, href) : null;
    const buf = u ? await readFileAt(u) : null;
    if (!buf) continue;
    files.push({ url: u, gzip: gz(buf) });
    texts.push(buf.toString('utf8'));
  }
  for (const m of head.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    // 글 페이지의 글마다 만든 작은 글꼴(data: URI, src/components/posts)은 글꼴이라 CSS 용량에서 뺀다.
    const rules = m[1].replace(/url\(\s*["']?data:font\/[^)]*\)/gi, 'url()');
    files.push({ url: '(inline)', gzip: gz(Buffer.from(rules)) });
    texts.push(m[1]);
  }
  return { total: files.reduce((n, f) => n + f.gzip, 0), files, text: texts.join('\n') };
}

/** 'U+20, U+AC00-AC0F, U+4??' → (cp) => boolean */
export function parseUnicodeRange(value) {
  const ranges = value.split(',').map((part) => {
    const v = part.trim().replace(/^U\+/i, '');
    if (v.includes('?')) return [parseInt(v.replace(/\?/g, '0'), 16), parseInt(v.replace(/\?/g, 'F'), 16)];
    const [a, b = a] = v.split('-');
    return [parseInt(a, 16), parseInt(b, 16)];
  });
  return (cp) => ranges.some(([a, b]) => cp >= a && cp <= b);
}

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·' };
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITY[e] ?? all),
  );

/** 첫 화면 제목(data-motion="hero-title")의 글자. 줄바꿈·연속 공백은 빈칸 하나로. 라벨은 본문 글꼴이라 10)이 본다. */
export function heroText(html) {
  let out = '';
  for (const m of html.matchAll(/<(\w+)\b[^>]*\bdata-motion\s*=\s*["']?hero-title\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    out += decode(m[2].replace(/<br\s*\/?>/gi, '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  }
  return out;
}

/**
 * preload 한 글꼴 조각(@font-face src 가 그 주소인 것)의 unicode-range 에 첫 화면 제목 글자가 다 들어 있는지.
 * 들어 있지 않은 글자들(없으면 '')을 돌려준다. 그 조각의 @font-face 를 못 찾으면 검사하지 않는다.
 */
export async function missingFromPreload(html, pageUrl, fontHrefs, css) {
  const text = heroText(html);
  if (!text) return '';
  const covers = [];
  for (const href of fontHrefs) {
    const u = resolveUrl(pageUrl, href);
    if (!u) continue;
    for (const m of css.matchAll(/@font-face\s*{([^}]*)}/gi)) {
      const body = m[1];
      if (!body.includes(u)) continue;
      const range = /unicode-range\s*:\s*([^;}]+)/i.exec(body)?.[1];
      covers.push(range ? parseUnicodeRange(range) : () => true);
    }
  }
  if (!covers.length) return '';
  const miss = [...new Set(text)].filter((ch) => !covers.some((c) => c(ch.codePointAt(0))));
  return miss.map((ch) => (ch === ' ' ? '(빈칸)' : ch)).join('');
}

const kb = (n) => `${(n / 1024).toFixed(1)}KB`;

// ── 9) 숨은 장면 그림 · 10) 첫 페인트 전 글자의 글꼴 조각 ─────────────────────

/**
 * 넘김 화면의 숨은 장면(`data-hc-slide` + `inert`, src/components/common/HeroSlide.astro) 안 그림.
 * 반환: { urls: 숨은 장면 안 img·source 의 주소, high: fetchpriority="high" 인 img 의 src }
 * 숨은 장면도 자리는 배치되므로(visibility: hidden) 첫 화면 그림 · 글꼴과 같이 받는다 — 우선순위를 높이거나 preload 하면 LCP 가 늦어진다.
 */
export function hiddenSlideImages(html) {
  const urls = [];
  const high = [];
  const attr = (tag, name) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1] ?? null;
  for (const m of html.matchAll(/<div\b[^>]*>/gi)) {
    const open = m[0];
    if (!/\sdata-hc-slide\b/i.test(open) || !/\sinert\b/i.test(open)) continue;
    // 같은 깊이의 </div> 까지가 장면
    const re = /<div\b[^>]*>|<\/div\s*>/gi;
    re.lastIndex = m.index + open.length;
    let depth = 1;
    let end = html.length;
    for (let t = re.exec(html); t; t = re.exec(html)) {
      depth += t[0][1] === '/' ? -1 : 1;
      if (depth === 0) {
        end = t.index;
        break;
      }
    }
    const body = html.slice(m.index, end);
    for (const t of body.matchAll(/<(?:img|source)\b[^>]*>/gi)) {
      const tag = t[0];
      const src = attr(tag, 'src');
      const set = attr(tag, 'srcset');
      const list = [...(src ? [src] : []), ...(set ? srcsetUrls(set) : [])];
      urls.push(...list);
      if (/^<img/i.test(tag) && /\bfetchpriority\s*=\s*["']?high/i.test(tag)) high.push(src ?? list[0] ?? '(주소 없음)');
    }
  }
  return { urls: [...new Set(urls)], high };
}

/**
 * 운영 DB 글자 자리 — 관리자가 쓰는 글자(글 제목 · 요약, 설명회 제목 · 일시 · 장소 · 대상 등)만 싸는 가장 안쪽 요소.
 * 10항 검사와 npm run fonts(가짜 글 빌드에서 가짜 글자를 모으지 않음)가 같이 쓴다. 고정 문구(빈 상태 · 칩 · 단추)를 싸면 안 된다 —
 * 드문 글자 빌드 시험(scripts/check/db-glyphs.mjs)이 [data-db-text] 안에 고정 문구가 섞이면 실패한다.
 * data-slot 은 카드 틀 채우기 표시라 title · summary 만 DB 글자다(link · flags · category 등은 고정 문구를 품는다).
 */
export const DB_TEXT_SELECTOR = '[data-db-text], [data-slot="title"], [data-slot="summary"]';

/** dist 를 띄우는 작은 정적 서버(포트는 운영체제가 고름). 글꼴 · 그림은 받지 않으므로 내용만 보낸다. */
async function serveDist(distDir) {
  const { createServer } = await import('node:http');
  const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json' };
  const server = createServer(async (req, res) => {
    let rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const body = await readFile(path.join(distDir, ...rel.split('/').filter(Boolean))).catch(() => null);
    res.writeHead(body ? 200 : 404, { 'content-type': TYPES[path.extname(rel)] ?? 'application/octet-stream' });
    res.end(body ?? '');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

/**
 * 브라우저 안에서 실행: 첫 페인트 전에 배치되는 고정 글자가 어느 글꼴 조각을 부르는지.
 * - 대상: 화면(360×640) 안 글자 + 넘김 화면 장면(숨은 장면 포함). content-visibility: auto 칸 안 · display: none 은 빠진다
 *   (첫 페인트 전에 배치되지 않음). 운영 DB 글자(DB_TEXT_SELECTOR)는 뺀다 — 조각에 미리 넣을 수 없다.
 * - 조각: 페이지 CSS 의 @font-face(unicode-range). 글자의 첫 패밀리 · 굵기를 CSS 글꼴 짝짓기 규칙으로 face 에 맞추고,
 *   범위가 겹치면 뒤에 선언한 face 가 이긴다(브라우저와 같음). s · k0 · data: 글꼴이면 통과.
 * 반환: [{ ch, file, family, weight, where }]
 */
function glyphProbe(dbText) {
  const faces = {};
  const num = (w) => (w === 'bold' ? 700 : w === 'normal' || !w ? 400 : Number(w));
  const visit = (rules) => {
    for (const r of rules) {
      if (r.cssRules) visit(r.cssRules);
      if (!(r instanceof CSSFontFaceRule)) continue;
      const src = r.style.getPropertyValue('src');
      const url = /url\(\s*["']?([^"')]+)/.exec(src)?.[1];
      if (!url) continue; // local() 폴백 face
      const fam = r.style.getPropertyValue('font-family').replace(/["']/g, '').trim();
      const [lo, hi = lo] = r.style.getPropertyValue('font-weight').trim().split(/\s+/).map(num);
      const ur = r.style.getPropertyValue('unicode-range') || 'U+0-10FFFF';
      const ranges = ur.split(',').map((p) => {
        const v = p.trim().replace(/^U\+/i, '');
        if (v.includes('?')) return [parseInt(v.replace(/\?/g, '0'), 16), parseInt(v.replace(/\?/g, 'F'), 16)];
        const [a, b = a] = v.split('-');
        return [parseInt(a, 16), parseInt(b, 16)];
      });
      (faces[fam] ??= []).push({ lo, hi, data: url.startsWith('data:'), file: url.startsWith('data:') ? 'data:' : url.split('/').pop(), ranges });
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      visit(sheet.cssRules);
    } catch {
      // 다른 출처 CSS
    }
  }
  /** CSS Fonts 4 굵기 짝짓기: 원하는 굵기에 가장 가까운 face 굵기 */
  const pickWeight = (list, want) => {
    const ws = [...new Set(list.flatMap((f) => (want >= f.lo && want <= f.hi ? [want] : [f.lo, f.hi])))].sort((a, b) => a - b);
    if (ws.includes(want)) return want;
    const up = ws.filter((x) => x > want);
    const down = ws.filter((x) => x < want).reverse();
    if (want >= 400 && want <= 500) return up.find((x) => x <= 500) ?? down[0] ?? up[0];
    return want < 400 ? (down[0] ?? up[0]) : (up[0] ?? down[0]);
  };
  const region = (el) =>
    el.closest('[data-hc-slide][inert]')
      ? '숨은 장면'
      : el.closest('header')
        ? '머리글'
        : el.closest('#notices')
          ? '공지 띠'
          : el.closest('[class*="bottom-bar"]')
            ? '하단 바'
            : el.closest('[data-hc], #brand, #about')
              ? '첫 화면'
              : el.getBoundingClientRect().top < innerHeight
                ? '첫 화면 안'
                : '첫 화면 아래(배치됨)';
  const deferred = (el) => {
    for (let a = el; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).contentVisibility === 'auto') return true;
    return false;
  };
  const out = [];
  const seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    const text = (n.textContent ?? '').replace(/[ \t\n\r\f]+/g, '');
    if (!el || !text || el.closest('script, style, template, noscript') || el.closest(dbText)) continue;
    if (!el.getClientRects().length || deferred(el)) continue;
    // 화면 밖이어도 배치된 글(content-visibility 칸 밖)은 첫 페인트 전에 글꼴 조각을 부른다 — 2026-12-15 처리방침 아래 문단 글자가
    // s 밖이라 첫 페인트 전에 조각 14개 391KB 를 받았는데, 첫 화면 높이 안만 보던 이 검사가 놓쳤다(#151 · #145 뒤 조각을 다시 만들지 않음).
    const cs = getComputedStyle(el);
    const family = cs.fontFamily.split(',').map((f) => f.replace(/["']/g, '').trim()).find((f) => faces[f]);
    if (!family) continue;
    const weight = Number(cs.fontWeight);
    const w = pickWeight(faces[family], weight);
    const list = faces[family].filter((f) => w >= f.lo && w <= f.hi);
    for (const ch of new Set(text)) {
      const cp = ch.codePointAt(0);
      const face = [...list].reverse().find((f) => f.ranges.some(([a, b]) => cp >= a && cp <= b));
      if (!face || face.data || /\.(s|k0)\.woff2$/.test(face.file)) continue;
      const key = `${ch}|${face.file}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ch, file: face.file, family, weight, where: region(el) });
    }
  }
  return out;
}

/**
 * 10) 첫 페인트 전 글자: 휴대폰 360px 에서 첫 페인트 전에 배치되는 고정 글자(머리글 · 공지 띠 틀 · 첫 화면 · 숨은 장면 고정 문구 · 하단 바,
 * 첫 화면 아래라도 content-visibility: auto 칸 밖에 배치된 글 — 브라우저는 배치된 글자의 조각을 첫 페인트 전에 받는다)가
 * 맞는 굵기의 s · k0 조각 안에 있는지. 조각(public/fonts/subset/*.s.woff2)이 있는 dist 에서만 돌고, Playwright 브라우저가 없으면 건너뛴다.
 * 대상 쪽: 맨 앞 쪽과 한 단계 아래 폴더의 index.html(관리자 · 404 제외). opts.allPages 면 관리자 밖 모든 index.html(드문 글자 빌드 시험).
 * opts.markers 면 쪽마다 DB 글자 자리(DB_TEXT_SELECTOR) 안의 한글도 돌려준다(markers: [{ url, text }]).
 * 반환: { findings, skipped, markers }
 */
export async function firstPaintGlyphs(distDir, htmlFiles, opts = {}) {
  const css = (await Promise.all((await walk(distDir)).filter((f) => f.endsWith('.css')).map((f) => readFile(f, 'utf8')))).join('\n');
  if (!/url\(\s*["']?[^"')]*\.s\.woff2/i.test(css)) return { findings: [], skipped: '' };
  const rel = (f) => path.relative(distDir, f).split(path.sep).join('/');
  const urls = htmlFiles
    .map(rel)
    .filter((r) => (opts.allPages ? /(?:^|\/)index\.html$/ : /^(?:[^/]+\/)?index\.html$/).test(r) && !r.startsWith('admin/'))
    .map((r) => '/' + r.replace(/index\.html$/, ''))
    .sort();
  if (!urls.length) return { findings: [], skipped: '' };
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
    await stat(chromium.executablePath());
  } catch {
    return { findings: [], skipped: 'Playwright 브라우저가 없어 첫 페인트 전 글자 검사(10)를 건너뜀(npx playwright install chromium)' };
  }
  const { server, base } = await serveDist(distDir);
  const browser = await chromium.launch();
  const findings = [];
  const markers = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    // 이 dist 밖(가짜 · 운영 DB)과 글꼴 · 그림 파일은 받지 않는다 — CSS 규칙만 있으면 어느 조각인지 안다.
    await ctx.route('**/*', (route) => {
      const u = route.request().url();
      if (!u.startsWith(base) || /\.(woff2?|avif|webp|png|jpe?g|svg|gif)(\?|$)/i.test(u)) return route.abort();
      return route.continue();
    });
    const page = await ctx.newPage();
    for (const url of urls) {
      await page.goto(base + url, { waitUntil: 'load' });
      const hits = await page.evaluate(glyphProbe, DB_TEXT_SELECTOR);
      if (opts.markers) {
        const texts = await page.$$eval(DB_TEXT_SELECTOR, (els) => els.map((e) => e.textContent ?? ''));
        for (const text of texts) if (/[\uac00-\ud7a3]/.test(text)) markers.push({ url, text: text.trim() });
      }
      const byFile = new Map();
      for (const h of hits) {
        const k = `${h.file}|${h.family} ${h.weight}`;
        if (!byFile.has(k)) byFile.set(k, { file: h.file, face: `${h.family} ${h.weight}`, chars: '', where: new Set() });
        const g = byFile.get(k);
        g.chars += h.ch;
        g.where.add(h.where);
      }
      for (const g of byFile.values()) {
        const size = await stat(path.join(distDir, 'fonts', 'subset', g.file)).then((s) => s.size).catch(() => null);
        findings.push({
          file: url,
          message: `첫 페인트 전 글자 "${g.chars}"(${[...g.where].join(' · ')}, ${g.face})가 s · k0 밖 조각 ${g.file}${size ? `(${kb(size)})` : ''} 을 부릅니다. ${FIX.glyph}`,
        });
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
  return { findings, skipped: '', markers };
}

/** dist 를 검사해 위반 목록과 페이지별 측정값을 돌려준다. */
export async function checkBudget(distDir, budget = BUDGET) {
  const findings = [];
  const pages = [];
  const all = await walk(distDir);
  const rel = (f) => '/' + path.relative(distDir, f).split(path.sep).join('/');
  const readDist = async (url) => {
    try {
      return await readFile(path.join(distDir, ...url.split('/').filter(Boolean)));
    } catch {
      return null;
    }
  };

  let cssCache = null;
  const allCss = async () =>
    (cssCache ??= (await Promise.all(all.filter((f) => f.endsWith('.css')).map((f) => readFile(f, 'utf8')))).join('\n'));

  for (const file of all.filter((f) => f.endsWith('.html'))) {
    const url = rel(file);
    if (url.startsWith('/admin/')) continue;
    const html = await readFile(file, 'utf8');
    const js = await firstScreenJs(html, url, readDist);
    const fonts = preloadFonts(html);
    let fontBytes = 0;
    for (const href of fonts) {
      const u = resolveUrl(url, href);
      const s = u ? await stat(path.join(distDir, ...u.split('/').filter(Boolean))).catch(() => null) : null;
      if (!s) findings.push({ file: url, message: `preload 글꼴 ${href} 없음. ${FIX.fontMissing}` });
      else fontBytes += s.size;
    }
    const images = firstScreenImages(html);
    let imageMax = 0;
    for (const href of images.urls) {
      const u = resolveUrl(url, href);
      if (!u) continue; // 외부 주소(글 대표 이미지 등)
      const s = await stat(path.join(distDir, ...u.split('/').filter(Boolean))).catch(() => null);
      if (!s) {
        findings.push({ file: url, message: `첫 화면 이미지 ${href} 없음. ${FIX.imageMissing}` });
        continue;
      }
      imageMax = Math.max(imageMax, s.size);
      if (s.size > budget.firstScreenImageBytes) {
        findings.push({ file: url, message: `첫 화면 이미지 ${href} ${kb(s.size)} > 상한 ${kb(budget.firstScreenImageBytes)}. ${FIX.image}` });
      }
    }
    if (images.preloads > budget.preloadImageCount) {
      findings.push({ file: url, message: `이미지 preload ${images.preloads}개 > 상한 ${budget.preloadImageCount}개. ${FIX.imageCount}` });
    }
    const css = await renderBlockingCss(html, url, readDist);
    if (css.total > budget.renderBlockingCssGzip) {
      const top = [...css.files].sort((a, b) => b.gzip - a.gzip).slice(0, 5).map((f) => `${f.url} ${kb(f.gzip)}`).join(', ');
      findings.push({ file: url, message: `렌더를 막는 CSS ${kb(css.total)} gzip > 상한 ${kb(budget.renderBlockingCssGzip)}. ${FIX.css} 큰 파일: ${top}` });
    }
    const pageCss = css.text;
    if (fonts.length) {
      const missing = await missingFromPreload(html, url, fonts, pageCss + '\n' + (await allCss()));
      if (missing) findings.push({ file: url, message: `첫 화면 제목 글자 "${missing}" 가 preload 조각에 없음. ${FIX.k0}` });
    }
    if (/\bdata-motion\s*=\s*["']?hero-media/.test(html) && !/content-visibility\s*:\s*auto/i.test(pageCss)) {
      findings.push({ file: url, message: FIX.defer });
    }
    const hidden = hiddenSlideImages(html);
    for (const src of hidden.high) findings.push({ file: url, message: `숨은 장면 그림 ${src} 에 fetchpriority="high". ${FIX.hiddenHigh}` });
    // 이미지 preload(<link rel="preload" as="image">)만 — <img> 는 위 hidden.high 가 본다
    const preloaded = new Set(firstScreenImages([...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).join('')).urls);
    const both = hidden.urls.filter((u) => preloaded.has(u));
    if (both.length) findings.push({ file: url, message: `숨은 장면 그림 preload(${both.slice(0, 3).join(', ')}). ${FIX.hiddenPreload}` });
    const chunks = await pageChunks(html, url, readDist);
    for (const [name, list] of chunks.dups) findings.push({ file: url, message: `같은 조각 "${name}" 을 ${list.length}번 받음(${list.join(', ')}). ${FIX.dupChunk}` });
    for (const u of chunks.missing) findings.push({ file: url, message: `조각 ${u} 없음. ${FIX.chunkMissing}` });
    if (chunks.stray.length && !chunks.dups.length) {
      findings.push({ file: url, message: `같은 조각을 두 번 받을 수 있음: 묶은 페이지가 묶음 밖 원래 조각을 받음(${chunks.stray.join(', ')}). ${FIX.dupChunk}` });
    }
    pages.push({ url, js: js.total, fontBytes, fontCount: fonts.length, imageMax, css: css.total });
    if (js.total > budget.firstScreenJsGzip) {
      const top = [...js.files].sort((a, b) => b.gzip - a.gzip).slice(0, 5).map((f) => `${f.url} ${kb(f.gzip)}`).join(', ');
      findings.push({ file: url, message: `첫 화면 JS ${kb(js.total)} gzip > 상한 ${kb(budget.firstScreenJsGzip)}. ${FIX.js} 큰 파일: ${top}` });
    }
    if (fonts.length > budget.preloadFontCount) {
      findings.push({ file: url, message: `글꼴 preload ${fonts.length}개 > 상한 ${budget.preloadFontCount}개. ${FIX.fontCount}` });
    }
    if (fontBytes > budget.preloadFontBytes) {
      findings.push({ file: url, message: `preload 글꼴 ${kb(fontBytes)} > 상한 ${kb(budget.preloadFontBytes)}. ${FIX.fontBytes}` });
    }
  }

  const css = (await Promise.all(all.filter((f) => f.endsWith('.css')).map((f) => readFile(f, 'utf8')))).join('\n');
  for (const f of all.filter((x) => /\.(woff2?|ttf|otf)$/i.test(x))) {
    const url = rel(f);
    if (!css.includes(url)) findings.push({ file: url, message: FIX.fontUnused });
  }
  const glyphs = await firstPaintGlyphs(distDir, all.filter((f) => f.endsWith('.html')));
  findings.push(...glyphs.findings);
  if (glyphs.skipped) console.warn(`[perf-budget] ${glyphs.skipped}`);
  return { findings, pages };
}

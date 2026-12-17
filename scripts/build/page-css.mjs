/**
 * 페이지 CSS 묶기(docs/09 "성능 규칙", Item 131) — astro.config.mjs 의 integrations 에 등록한다.
 *
 * 왜: Astro 는 페이지마다 렌더를 막는 CSS 를 여러 조각(<link rel="stylesheet"> 여러 개 + 인라인 <style>)으로 낸다.
 * 4KB 인라인 기준(build.inlineStylesheets: 'auto')을 넘는 작은 변경에도 조각이 쪼개져 gzip 합이 튄다(2026-12-15 · PR #217:
 * 바닥 규칙 ~220B 추가로 +382B gzip). 조각마다 gzip 사전이 따로라 합이 커진다 — 통합 메인 7조각 15.71KB, 한 파일이면 13.08KB.
 *
 * 무엇을: 빌드가 끝난 뒤(astro:build:done) 페이지마다 <head> 의 렌더를 막는 CSS 를 문서 순서대로 모아
 * 2개 이상이면 한 파일(_astro/c/page.<hash>.css)로 이어 붙이고, 첫 CSS 자리에 그 링크 하나만 남긴다.
 * - 규칙 내용 · 선택자 · 순서는 1바이트도 바꾸지 않는다(이어 붙이기만) — 화면 모양은 같다.
 * - 묶지 않는 것(그대로 둠): media 속성이 있는 링크(print 등), 글 상세의 글마다 만든 글꼴 <style>(data:font, 글마다 다름),
 *   속성이 붙은 <style>, _astro 밖 링크.
 * - 같은 CSS 묶음을 쓰는 페이지(센터 메인 4곳 등)는 같은 파일을 쓴다(내용 해시 이름, 브라우저 캐시 공유).
 * - 관리자(/admin/)는 묶지 않는다(page-scripts.mjs 와 같음).
 * - 원래 파일은 지우지 않는다(묶지 않은 페이지가 쓴다).
 * - CSS 안 url() 은 모두 절대 경로(/fonts/…)라 파일 위치가 바뀌어도 그대로다. 상대 url() · @import · @charset 이 있으면 묶지 않는다.
 *
 * 끄기: astro.config.mjs 에서 pageCss() 를 빼면 Astro 기본 출력으로 돌아간다.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

/** Astro 출력 형식: <link rel="stylesheet" href="…"> · <style>…</style> */
const CSS_TAG_RE = /<link\b[^>]*>|<style\b([^>]*)>([\s\S]*?)<\/style>/gi;

/**
 * <head> 에서 묶을 CSS 조각을 문서 순서대로 찾는다.
 * @param {string} html
 * @param {string} base Astro base('/' 또는 '/weiz-site/')
 * @returns {{ tag: string, kind: 'link' | 'style', rel?: string, css?: string }[]}
 */
export function findPageCss(html, base = '/') {
  const end = html.search(/<\/head>/i);
  const head = end < 0 ? html : html.slice(0, end);
  const prefix = `${base.replace(/\/$/, '')}/_astro/`;
  const out = [];
  for (const m of head.matchAll(CSS_TAG_RE)) {
    const tag = m[0];
    if (tag[1].toLowerCase() === 'l') {
      if (!/\brel\s*=\s*["']?stylesheet["'\s>]/i.test(tag) || /\bmedia\s*=/i.test(tag)) continue;
      const href = /\bhref\s*=\s*"([^"]+)"/i.exec(tag)?.[1];
      if (!href || !href.startsWith(prefix) || !href.endsWith('.css')) continue;
      out.push({ tag, kind: 'link', rel: `_astro/${href.slice(prefix.length)}` });
    } else {
      if (m[1].trim()) continue; // 속성 붙은 <style>(media 등)은 그대로
      if (/data:font\//i.test(m[2])) continue; // 글마다 만든 글꼴(src/lib/post-fonts-subset.js)
      out.push({ tag, kind: 'style', css: m[2] });
    }
  }
  return out;
}

/**
 * 이어 붙여도 의미가 같은 CSS 인지: 상대 url() · @import · @charset 이 없어야 한다.
 * @param {string} css
 */
export function safeToMove(css) {
  if (/@import\b|@charset\b/i.test(css)) return false;
  for (const m of css.matchAll(/url\(\s*(["']?)([^"')]*)\1\s*\)/gi)) {
    const u = m[2].trim();
    if (!/^(\/|data:|https?:|#)/i.test(u)) return false;
  }
  return true;
}

/**
 * 조각 본문을 문서 순서대로 이어 붙인다.
 * @param {string[]} parts
 */
export function joinCss(parts) {
  return parts.map((p) => p.trim()).join('\n') + '\n';
}

/** @param {string} css */
export function cssName(css) {
  return `page.${createHash('sha256').update(css).digest('hex').slice(0, 12)}.css`;
}

/**
 * 첫 CSS 자리에 묶음 링크 하나를 두고 나머지 조각 태그는 뺀다.
 * @param {string} html
 * @param {{ tag: string }[]} parts
 * @param {string} href
 */
export function replaceCss(html, parts, href) {
  const end = html.search(/<\/head>/i);
  let head = end < 0 ? html : html.slice(0, end);
  const rest = end < 0 ? '' : html.slice(end);
  head = head.replace(parts[0].tag, () => `<link rel="stylesheet" href="${href}">`);
  for (const p of parts.slice(1)) head = head.replace(p.tag, () => '');
  return head + rest;
}

/** @param {string} dir */
async function htmlFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await htmlFiles(full)));
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

/** @returns {import('astro').AstroIntegration} */
export default function pageCss() {
  let base = '/';
  return {
    name: 'weiz-page-css',
    hooks: {
      'astro:config:done': ({ config }) => {
        base = config.base || '/';
      },
      'astro:build:done': async ({ dir, logger }) => {
        const distDir = fileURLToPath(dir);
        const outDir = '_astro/c';
        await mkdir(path.join(distDir, outDir), { recursive: true });
        /** @type {Map<string, string>} 원래 파일 → 본문 */
        const files = new Map();
        /** @type {Set<string>} 이미 쓴 묶음 파일 */
        const written = new Set();
        let pages = 0;
        let skipped = 0;
        for (const file of await htmlFiles(distDir)) {
          const rel = path.relative(distDir, file).split(path.sep).join('/');
          if (rel.startsWith('admin/')) continue;
          const html = await readFile(file, 'utf8');
          const parts = findPageCss(html, base);
          if (parts.length < 2) continue;
          const bodies = [];
          for (const p of parts) {
            if (p.kind === 'style') {
              bodies.push(/** @type {string} */ (p.css));
              continue;
            }
            const r = /** @type {string} */ (p.rel);
            if (!files.has(r)) files.set(r, await readFile(path.join(distDir, r), 'utf8'));
            bodies.push(/** @type {string} */ (files.get(r)));
          }
          if (!bodies.every(safeToMove)) {
            skipped += 1;
            logger.warn(`CSS 묶지 않음(상대 url · @import): ${rel}`);
            continue;
          }
          const css = joinCss(bodies);
          const name = cssName(css);
          if (!written.has(name)) {
            await writeFile(path.join(distDir, outDir, name), css, 'utf8');
            written.add(name);
          }
          await writeFile(file, replaceCss(html, parts, `${base.replace(/\/$/, '')}/${outDir}/${name}`), 'utf8');
          pages += 1;
        }
        logger.info(`페이지 CSS 묶음: ${pages}쪽, 묶음 파일 ${written.size}개${skipped ? `, 묶지 않음 ${skipped}쪽` : ''}`);
      },
    },
  };
}

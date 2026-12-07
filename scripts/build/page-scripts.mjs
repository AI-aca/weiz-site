/**
 * 페이지 스크립트 묶기(docs/09 "성능 규칙") — astro.config.mjs 의 integrations 에 등록한다.
 *
 * 왜: Astro 는 컴포넌트의 <script> 마다 따로 파일을 만든다. 통합 메인은 module 스크립트 10개 + 공용 조각 7개 = 17개를
 * 받는데, Lighthouse(느린 4G 계산)는 첫 페인트 전에 시작한 이 요청들을 왕복 시간째 첫 화면 시간(FCP·LCP)에 넣는다.
 * 2026-12-04 측정: 이것만 한 파일로 묶어도 통합 메인 LCP 2.56s → 2.1s 안팎(디자인·내용·동작은 같음).
 *
 * 무엇을: 빌드가 끝난 뒤(astro:build:done) 페이지마다 `<script type="module" src="/_astro/…">` 를 모아
 * 2개 이상이면 rolldown(Vite 가 쓰는 번들러)으로 한 파일(_astro/p/page.<hash>.js)로 묶고, 첫 스크립트 자리에 그 파일 하나만 남긴다.
 * - 실행 순서: 묶음 안에서 원래 문서 순서대로 실행된다. 인라인 module 스크립트(본문이 HTML 안에 있는 것)는 그대로 둔다
 *   (모두 지연 실행이고 서로 기대지 않는다 — DOM 만 본다).
 * - 동적 import(gsap·supabase 등 첫 화면 뒤에 받는 것)는 그대로 따로 받는 조각으로 남는다(내용 해시 이름이라 같은 조각은 한 파일).
 * - 같은 스크립트 묶음을 쓰는 페이지(센터 5곳 등)는 같은 파일을 쓴다(브라우저 캐시 공유).
 * - 관리자(/admin/)는 묶지 않는다(검색·첫 화면 속도 대상이 아니고, 화면마다 스크립트가 달라 이득이 작다).
 * - 원래 파일은 지우지 않는다(묶지 않은 페이지가 쓴다).
 * - Vite 동적 import 미리받기 목록(`__VITE_PRELOAD__` 자리에 들어간 "_astro/supabase.<원래 해시>.js" 같은 글자)은 rolldown 이
 *   모르는 글자라 원래 조각 이름 그대로 남는다. 그대로 두면 브라우저가 쓰지 않는 원래 조각까지 받는다(2026-12-07 채점 R1:
 *   글 상세 +65KB · LCP +0.45s, 통합 메인 · 센터 메인 · 목록 supabase 56KB 두 번). 그래서 묶은 뒤 그 글자를
 *   원래 조각을 품은 새 조각 이름(_astro/p/…)으로 바꾼다(rewritePreload). 빌드 결과물 검사가 지킨다(scripts/check/budget.mjs dupChunks).
 *
 * 끄기: astro.config.mjs 에서 pageScripts() 를 빼면 Astro 기본 출력으로 돌아간다.
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

/** <script type="module" src="…"></script> (Astro 출력 형식) */
const SCRIPT_RE = /<script type="module" src="([^"]+)"><\/script>/g;

/**
 * HTML 에서 묶을 스크립트 경로(base 를 뺀 dist 기준 경로)를 순서대로 찾는다.
 * @param {string} html
 * @param {string} base Astro base('/' 또는 '/weiz-site/')
 * @returns {{ tag: string, src: string, rel: string }[]}
 */
export function findPageScripts(html, base = '/') {
  const prefix = `${base.replace(/\/$/, '')}/_astro/`;
  const out = [];
  for (const m of html.matchAll(SCRIPT_RE)) {
    const src = m[1];
    if (!src.startsWith(prefix)) continue;
    out.push({ tag: m[0], src, rel: `_astro/${src.slice(prefix.length)}` });
  }
  return out;
}

/**
 * 첫 스크립트 자리에 묶음 하나를 두고 나머지 태그는 뺀다.
 * @param {string} html
 * @param {{ tag: string }[]} scripts
 * @param {string} bundleSrc
 */
export function replaceScripts(html, scripts, bundleSrc) {
  let out = html.replace(scripts[0].tag, `<script type="module" src="${bundleSrc}"></script>`);
  for (const s of scripts.slice(1)) out = out.replace(s.tag, '');
  return out;
}

/** 미리받기 목록의 원래 조각 글자: `_astro/<이름>.js`(따옴표 · 백틱 안, 하위 폴더 없음) */
const PRELOAD_DEP_RE = /(["'`])_astro\/([\w.-]+\.js)\1/g;

/**
 * 묶은 조각 안의 미리받기 목록 글자를 새 조각 이름으로 바꾼다.
 * @param {string} code
 * @param {Map<string, string>} owner 원래 조각 파일 이름(_astro 바로 아래) → 그 모듈을 품은 새 조각 파일 이름
 * @param {string} sub _astro 아래 새 조각 폴더(p)
 */
export function rewritePreload(code, owner, sub = 'p') {
  return code.replace(PRELOAD_DEP_RE, (m, q, name) => (owner.has(name) ? `${q}_astro/${sub}/${owner.get(name)}${q}` : m));
}

/**
 * rolldown 출력에서 원래 조각(dist/_astro/<이름>.js) → 그 모듈을 품은 새 조각 이름.
 * @param {{ type: string, fileName: string, moduleIds?: string[] }[]} output
 * @param {string} astroDir dist/_astro 절대 경로
 */
export function chunkOwners(output, astroDir) {
  /** @type {Map<string, string>} */
  const owner = new Map();
  for (const o of output) {
    if (o.type !== 'chunk') continue;
    for (const id of o.moduleIds ?? []) {
      const rel = path.relative(astroDir, id);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.includes(path.sep) || rel.includes('/')) continue;
      owner.set(rel, o.fileName);
    }
  }
  return owner;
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

/**
 * @param {string} distDir
 * @param {string[]} rels 묶을 파일(dist 기준 경로, 실행 순서)
 * @param {string} outDir dist 기준 출력 폴더(_astro/p)
 * @returns {Promise<string>} 묶음 파일 이름
 */
async function bundle(distDir, rels, outDir) {
  const { rolldown } = await import('rolldown');
  const key = createHash('sha256').update(rels.join('\n')).digest('hex').slice(0, 12);
  const entry = path.join(distDir, '_astro', `__page-entry-${key}.js`);
  // 같은 폴더(_astro)에 두어 상대 경로 import(./client.….js)가 그대로 풀리게 한다.
  await writeFile(entry, rels.map((r) => `import "./${r.slice('_astro/'.length)}";`).join('\n'), 'utf8');
  try {
    const build = await rolldown({ input: entry, logLevel: 'silent' });
    const { output } = await build.write({
      dir: path.join(distDir, outDir),
      format: 'es',
      entryFileNames: 'page.[hash].js',
      // 원래 이름의 해시(gsap.C2W12wA9)는 빼고 새 내용 해시를 붙인다.
      chunkFileNames: (chunk) => `${chunk.name.replace(/\.[\w-]+$/, '')}.[hash].js`,
      minify: true,
    });
    await build.close();
    // 미리받기 목록을 새 조각 이름으로(위 머리 주석). 파일 이름의 해시는 바꾸기 전 내용 기준이지만 같은 입력이면 같은 결과다.
    const owner = chunkOwners(output, path.join(distDir, '_astro'));
    const sub = path.relative(path.join(distDir, '_astro'), path.join(distDir, outDir)).split(path.sep).join('/');
    for (const o of output) {
      if (o.type !== 'chunk') continue;
      const fixed = rewritePreload(o.code, owner, sub);
      if (fixed !== o.code) await writeFile(path.join(distDir, outDir, o.fileName), fixed, 'utf8');
    }
    const main = output.find((o) => o.type === 'chunk' && o.isEntry);
    if (!main) throw new Error('묶음 파일을 만들지 못했습니다.');
    return main.fileName;
  } finally {
    await rm(entry, { force: true });
  }
}

/** @returns {import('astro').AstroIntegration} */
export default function pageScripts() {
  let base = '/';
  return {
    name: 'weiz-page-scripts',
    hooks: {
      'astro:config:done': ({ config }) => {
        base = config.base || '/';
      },
      'astro:build:done': async ({ dir, logger }) => {
        const distDir = fileURLToPath(dir);
        const outDir = '_astro/p';
        await mkdir(path.join(distDir, outDir), { recursive: true });
        /** @type {Map<string, string>} 스크립트 묶음 키 → 묶음 파일 이름 */
        const cache = new Map();
        let pages = 0;
        for (const file of await htmlFiles(distDir)) {
          const rel = path.relative(distDir, file).split(path.sep).join('/');
          if (rel.startsWith('admin/')) continue;
          const html = await readFile(file, 'utf8');
          const scripts = findPageScripts(html, base);
          if (scripts.length < 2) continue;
          const rels = scripts.map((s) => s.rel);
          const key = rels.join('\n');
          let name = cache.get(key);
          if (!name) {
            name = await bundle(distDir, rels, outDir);
            cache.set(key, name);
          }
          const bundleSrc = `${base.replace(/\/$/, '')}/${outDir}/${name}`;
          await writeFile(file, replaceScripts(html, scripts, bundleSrc), 'utf8');
          pages += 1;
        }
        logger.info(`페이지 스크립트 묶음: ${pages}쪽, 묶음 파일 ${cache.size}개`);
      },
    },
  };
}

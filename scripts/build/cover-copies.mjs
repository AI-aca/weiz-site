/**
 * 올린 사진 작은 판 옮기기(성능 점검 2026-12-23) — astro.config.mjs 의 integrations 에 등록한다.
 *
 * src/lib/cover-copies.ts 가 빌드 중 카드 · 글 화면 · 넘김 화면 그림의 작은 판(WebP, 공유 그림은 JPG)을 node_modules/.cache/weiz-covers/ 에 만들고
 * 이름을 기록 파일(used.txt)에 적는다. 여기서는 빌드 시작에 기록 파일을 비우고(지난 빌드 이름이 섞이지 않게),
 * 빌드 끝에 기록된 파일만 dist/_covers/ 로 옮긴다. 기록에 있는데 파일이 없으면 빌드를 멈춘다(쪽의 srcset 이 없는 파일을 가리키지 않게).
 * 판 · 주소별 기록(u-*.json)은 빌드 사이에 남겨 두어, 지난 빌드에서 만든 주소는 다시 받거나 줄이지 않는다(빌드 시간). 빌드 끝에
 * 셈(stats.json — 받은 바이트가 지난 빌드와 같아 줄인 판을 다시 씀 · 새로 만듦 · 실패 · 시간 상한으로 건너뜀 · 받고 줄인 시간)을 알린다.
 */
import { copyFile, mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const CACHE = path.join(ROOT, 'node_modules', '.cache', 'weiz-covers');
const NAME = /^[0-9a-f]{16}-\d{2,4}\.(?:webp|jpg)$/;

/** 기록 파일의 이름들(겹침 없이, 꼴이 맞는 것만) */
export async function usedNames(listFile) {
  const text = await readFile(listFile, 'utf8').catch(() => '');
  return [...new Set(text.split(/\r?\n/).map((l) => l.trim()).filter((l) => NAME.test(l)))];
}

/** 기록된 작은 판을 distDir/_covers/ 로 옮긴다. 옮긴 수 */
export async function copyCovers(distDir, cacheDir = CACHE) {
  const names = await usedNames(path.join(cacheDir, 'used.txt'));
  if (!names.length) return 0;
  const out = path.join(distDir, '_covers');
  await mkdir(out, { recursive: true });
  for (const n of names) {
    const from = path.join(cacheDir, n);
    if (!(await stat(from).then(() => true, () => false))) throw new Error(`작은 판 파일이 없습니다: ${n}`);
    await copyFile(from, path.join(out, n));
  }
  return names.length;
}

/** 이번 빌드의 셈(없으면 null) */
export async function coverStats(cacheDir = CACHE) {
  try {
    return JSON.parse(await readFile(path.join(cacheDir, 'stats.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** @returns {import('astro').AstroIntegration} */
export default function coverCopies() {
  return {
    name: 'weiz-cover-copies',
    hooks: {
      'astro:build:start': async () => {
        await rm(path.join(CACHE, 'used.txt'), { force: true });
        await rm(path.join(CACHE, 'stats.json'), { force: true });
      },
      'astro:build:done': async ({ dir, logger }) => {
        const n = await copyCovers(fileURLToPath(dir));
        const st = await coverStats();
        const tail = st ? ` — 원본 ${st.cached + st.made + st.failed + st.skipped}개 가운데 캐시(받은 바이트가 같음) ${st.cached} · 새로 ${st.made} · 실패 ${st.failed} · 시간 상한 건너뜀 ${st.skipped}, 받고 줄인 시간 합 ${(st.ms / 1000).toFixed(1)}초` : '';
        if (n || st) logger.info(`올린 사진 작은 판 ${n}개를 /_covers/ 에 두었습니다${tail}`);
      },
    },
  };
}

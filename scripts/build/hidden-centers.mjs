/**
 * 감춘 센터 파일 빼기(총괄 결정 2026-12-18 다듬기 7차 3-6) — astro.config.mjs 의 integrations 에 등록한다.
 *
 * 왜: public/ 의 파일은 빌드가 그대로 dist 로 옮긴다. 감춘 센터(산본)의 공유 미리보기 public/og/sanbon.jpg 에는 센터 이름이 그려져 있고
 * 파일 이름도 센터 id 라, 어느 페이지도 쓰지 않는데 /og/sanbon.jpg 로 열린다. 다시 켤 때 쓰려고 public/ 의 원본은 그대로 둔다(docs/03 공유 미리보기).
 * 무엇을: 빌드가 끝나면(astro:build:done) 센터 목록(src/data/centers.fallback.json) 가운데 센터 페이지(dist/<id>/index.html)가 없는 센터 —
 * 빌드가 DB 의 is_visible 을 따라 페이지를 만들지 않은 센터 — 의 dist/og/<id>.jpg 를 지운다. 센터 페이지가 하나도 없으면 아무것도 하지 않는다.
 * 다시 켜면(페이지가 생기면) 지우지 않으므로 그대로 돌아온다. 검사: scripts/check/hidden-centers.mjs(파일 이름 · 글자).
 */
import { readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const exists = (p) => stat(p).then(() => true, () => false);

/** dist 에서 감춘 센터 id 목록(센터 페이지가 없는 센터). 센터 페이지가 하나도 없으면 [] */
export async function hiddenCenterIds(distDir, centers) {
  const list = centers ?? JSON.parse(await readFile(path.join(ROOT, 'src/data/centers.fallback.json'), 'utf8'));
  const shown = [];
  const hidden = [];
  for (const c of list) ((await exists(path.join(distDir, c.id, 'index.html'))) ? shown : hidden).push(c.id);
  return shown.length ? hidden : [];
}

/** 감춘 센터의 공유 미리보기 파일을 dist 에서 지운다. 지운 파일(dist 기준 경로) 목록 */
export async function dropHiddenCenterFiles(distDir, centers) {
  const removed = [];
  for (const id of await hiddenCenterIds(distDir, centers)) {
    const file = path.join(distDir, 'og', `${id}.jpg`);
    if (await exists(file)) {
      await rm(file);
      removed.push(`/og/${id}.jpg`);
    }
  }
  return removed;
}

/** @returns {import('astro').AstroIntegration} */
export default function hiddenCenters() {
  return {
    name: 'weiz-hidden-centers',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const removed = await dropHiddenCenterFiles(fileURLToPath(dir));
        if (removed.length) logger.info(`감춘 센터 파일을 빌드 결과에서 뺐습니다: ${removed.join(' · ')}`);
      },
    },
  };
}

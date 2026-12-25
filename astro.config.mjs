// @ts-check
import { defineConfig } from 'astro/config';
import { loadEnv } from 'vite';
import sitemap from './src/components/seo/sitemap.mjs';
import pageScripts from './scripts/build/page-scripts.mjs';
import pageCss from './scripts/build/page-css.mjs';
import slimManifest from './scripts/build/slim-manifest.mjs';
import hiddenCenters from './scripts/build/hidden-centers.mjs';
import coverCopies from './scripts/build/cover-copies.mjs';
import dbRequired from './scripts/build/db-required.mjs';

// 도메인이 정해지기 전에는 PUBLIC_SITE_URL 이 비어 있거나 "[도메인-미정]" 자리표시다.
// 올바른 http(s) 주소일 때만 site 로 쓴다(canonical·sitemap 은 T5가 이 값을 사용).
function siteUrl() {
  const env = loadEnv(process.env.NODE_ENV ?? 'production', process.cwd(), 'PUBLIC_');
  const raw = env.PUBLIC_SITE_URL;
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export default defineConfig({
  output: 'static',
  site: siteUrl(),
  // 끝 슬래시 정책: 항상 붙인다(/songdo/). 결정 이유는 docs/02 "URL 규칙" 참고.
  trailingSlash: 'always',
  build: {
    format: 'directory',
  },
  devToolbar: {
    enabled: false,
  },
  // sitemap.xml(/admin/·404 제외) + dist/robots.txt 의 Sitemap 줄. site 가 없으면 만들지 않는다(T5, docs/12).
  // 페이지마다 module 스크립트를 한 파일로 묶는다(첫 화면 요청 수 줄이기, docs/09 "성능 규칙", scripts/build/page-scripts.mjs).
  // 페이지마다 렌더를 막는 CSS 조각을 한 파일로 묶는다(gzip 사전 하나 · 요청 수 줄이기, Item 131, scripts/build/page-css.mjs).
  // 올린 사진(대표 이미지 · 카드 사진)의 작은 판을 dist/_covers/ 로(src/lib/cover-copies.ts, scripts/build/cover-copies.mjs).
  // DB 를 읽지 못한 채 만든 사이트는 정식 주소로 내보내지 않는다(scripts/build/db-required.mjs).
  integrations: [sitemap(), pageScripts(), pageCss(), hiddenCenters(), coverCopies(), dbRequired()],
  // 브라우저 묶음의 정물 이미지 목록은 ratio · widths 만(첫 화면 JS 예산, scripts/build/slim-manifest.mjs)
  vite: {
    plugins: [slimManifest()],
  },
});

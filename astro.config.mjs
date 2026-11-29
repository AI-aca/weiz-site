// @ts-check
import { defineConfig } from 'astro/config';
import { loadEnv } from 'vite';
import sitemap from './src/components/seo/sitemap.mjs';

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
  integrations: [sitemap()],
});

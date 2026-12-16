/**
 * 브라우저 묶음의 정물 이미지 목록 줄이기(docs/09 "성능 규칙") — astro.config.mjs 의 vite.plugins 에 등록한다.
 *
 * 왜: 글 카드 기본 사진(src/components/posts/client.ts → src/lib/images.ts)이 브라우저에서 imageSet() 을 부르므로
 * src/data/image-manifest.json 이 첫 화면 묶음에 통째로 들어간다(약 3.0KB gzip). 브라우저가 쓰는 것은 이름마다
 * ratio · widths 뿐이고, bytes(파일 크기) · source(원본 경로) · note(메모)는 npm run images 기록용이다.
 * 2026-12-17 통합 메인 첫 화면 JS 24.85KB / 상한 25KB 라 다음 PR 이 조금만 늘어도 막히던 것을 덜어 낸다.
 *
 * 무엇을: 브라우저 빌드(ssr 아님)에서만 image-manifest.json 을 { images: { 이름: { ratio, widths } } } 로 바꿔 넘긴다.
 * 서버 빌드(정적 HTML)는 원래 파일 그대로 — 사진 주소 · srcset · 가로세로 값은 두 쪽이 같은 ratio · widths 로 만든다.
 * 끄기: astro.config.mjs 에서 slimManifest() 를 빼면 원래대로(첫 화면 JS 만 늘어난다).
 *
 * 방어선(flow-fix-c (다)): 목록 파일 이름 · 폴더가 바뀌면 MANIFEST_RE 가 맞지 않아 조용히 아무것도 줄이지 않는다(첫 화면 JS 만 3KB 늘고 빌드는 통과).
 * 그래서 브라우저 빌드(client 환경) 끝에 한 번도 줄이지 않았으면 빌드를 멈춘다(buildEnd → this.error). 서버 빌드 · 개발 서버는 보지 않는다.
 * 목록을 더는 브라우저에서 쓰지 않게 바꿨다면 이 플러그인을 astro.config.mjs 에서 빼면 된다.
 */

const MANIFEST_RE = /[\\/]src[\\/]data[\\/]image-manifest\.json$/;

/** image-manifest.json 글 → 브라우저용(이름마다 ratio · widths 만) */
export function slimManifestJson(text) {
  const { images } = JSON.parse(text);
  const slim = {};
  for (const [name, e] of Object.entries(images)) slim[name] = { ratio: e.ratio, widths: e.widths };
  return JSON.stringify({ images: slim });
}

export const NOT_SLIMMED =
  '브라우저 빌드에서 src/data/image-manifest.json 을 한 번도 줄이지 않았습니다(scripts/build/slim-manifest.mjs). 목록 파일 이름 · 폴더가 바뀌었으면 MANIFEST_RE 를 같이 고치고, 브라우저에서 더는 쓰지 않으면 astro.config.mjs 에서 slimManifest() 를 빼세요.';

/** 이 훅이 도는 빌드 환경: Vite 환경 API(client · ssr · prerender)가 있으면 그 이름 · 소비자, 없으면 설정의 build.ssr */
function envOf(ctx, ssrConfig) {
  const env = ctx?.environment;
  if (env) return { name: env.name, client: env.config?.consumer === 'client' };
  return { name: ssrConfig ? 'ssr' : 'client', client: !ssrConfig };
}

/** @returns {import('vite').Plugin} */
export default function slimManifest() {
  /** 환경 이름 → 이번 빌드에서 줄인 횟수 */
  const slimmed = new Map();
  let building = false;
  let ssrConfig = false;
  return {
    name: 'weiz:slim-image-manifest',
    enforce: 'pre',
    configResolved(config) {
      building = config.command === 'build';
      ssrConfig = Boolean(config.build?.ssr);
    },
    buildStart() {
      slimmed.set(envOf(this, ssrConfig).name, 0);
    },
    transform(code, id, options) {
      if (options?.ssr || !MANIFEST_RE.test(id.split('?')[0])) return null;
      const name = envOf(this, ssrConfig).name;
      slimmed.set(name, (slimmed.get(name) ?? 0) + 1);
      return { code: slimManifestJson(code), map: null };
    },
    buildEnd(error) {
      if (error || !building) return;
      const env = envOf(this, ssrConfig);
      if (env.client && !slimmed.get(env.name)) this.error(NOT_SLIMMED);
    },
  };
}

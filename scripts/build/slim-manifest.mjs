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
 */

const MANIFEST_RE = /[\\/]src[\\/]data[\\/]image-manifest\.json$/;

/** image-manifest.json 글 → 브라우저용(이름마다 ratio · widths 만) */
export function slimManifestJson(text) {
  const { images } = JSON.parse(text);
  const slim = {};
  for (const [name, e] of Object.entries(images)) slim[name] = { ratio: e.ratio, widths: e.widths };
  return JSON.stringify({ images: slim });
}

/** @returns {import('vite').Plugin} */
export default function slimManifest() {
  return {
    name: 'weiz:slim-image-manifest',
    enforce: 'pre',
    transform(code, id, options) {
      if (options?.ssr || !MANIFEST_RE.test(id.split('?')[0])) return null;
      return { code: slimManifestJson(code), map: null };
    },
  };
}

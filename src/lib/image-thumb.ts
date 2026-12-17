/**
 * 작은 판(thumb) 검사 — 가져오는 것이 없는 순수 모듈. 본문 사진 묶음(post-body.ts)과 센터 이야기 카드 사진(card-table.ts storyFace)이 함께 쓴다.
 * 카드 쪽 브라우저 스크립트(client.ts)가 본문 해석기(post-body.ts) 전체를 끌어오지 않게 따로 둔다(첫 화면 JS 예산 — scripts/check/budget.mjs).
 *
 * 관리자 사진 칸은 원본 {폴더}/{uuid}.{webp|jpg} 옆에 작은 판 {폴더}/{uuid}.w800.{webp|jpg} 를 올린다(src/lib/admin/media.ts thumbPath).
 * 글 자료의 thumb 가 이 꼴(같은 폴더 · 같은 uuid · .w800.)이 아니면 쓰지 않는다 — 얼굴 가리기를 거치지 않은 다른 그림이
 * thumb 로 끼어들어 격자에 보이지 않게(PR #159 채점 메모). 주소에 쉼표 · 빈칸이 있으면 srcset 이 깨지므로 그런 주소도 거른다.
 */
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ORIGINAL_FILE = new RegExp(String.raw`^(https?://[^?#,\s]+/)(${UUID})\.(?:webp|jpe?g|png)$`, 'i');
const THUMB_FILE = new RegExp(String.raw`^(https?://[^?#,\s]+/)(${UUID})\.w800\.(?:webp|jpe?g)$`, 'i');

/** 이 사진의 작은 판 주소(검사 통과)나 undefined */
export function checkedThumb(img: { url: string; thumb?: string }): string | undefined {
  if (!img.thumb) return undefined;
  const o = ORIGINAL_FILE.exec(img.url);
  const t = THUMB_FILE.exec(img.thumb);
  return o && t && o[1] === t[1] && o[2].toLowerCase() === t[2].toLowerCase() ? img.thumb : undefined;
}

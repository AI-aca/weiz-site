/**
 * 사진 칸 [바꾸기](editor/photos.ts): 한 장만 새 파일로 바꿀 때 무엇이 그대로이고 무엇이 따라가는가 — 화면 없는 판단만.
 * 그대로: 순서 · 사진 설명(alt) · 본문의 [이미지 n] · 묶음 줄 [이미지 a b] 번호. 따라감: 그 사진이 대표면 대표 주소.
 * 옛 파일(원본 + 작은 판)은 글 목록에서 빠지므로 저장할 때 지금 규칙(review.ts mediaToRemove → post-form.ts cleanupMedia)대로 지워진다 — 새 지우기 길 없음.
 */
import type { PostImage } from '../../posts';

/** 새로 올린 파일(uploadPrepared 결과) */
export interface SwapFile {
  url: string;
  thumb?: string;
  width?: number;
  height?: number;
}

/** 사진 한 장을 새 파일로: 설명은 두고 주소 · 작은 판 · 크기만 새 것(새 작은 판이 없으면 옛 작은 판도 버린다 — 옛 그림이 남지 않게) */
export function swapImage<T extends Partial<PostImage>>(img: T, next: SwapFile): T {
  const out = { ...img, url: next.url, width: next.width, height: next.height, thumb: next.thumb };
  if (!next.thumb) delete out.thumb;
  return out;
}

/** 대표가 바꾼 사진이었으면 새 주소로, 아니면 그대로 */
export const swapCover = (cover: string | null, oldUrl: string, newUrl: string): string | null => (cover === oldUrl ? newUrl : cover);

/**
 * 본문 번호 맞추기(format.ts remapImageRefs)에 넘길 "바뀌기 전" 목록: 옛 주소를 새 주소로 바꿔 적는다.
 * 옛 목록 그대로 넘기면 옛 주소가 사라진 것으로 보여 본문의 [이미지 n] 줄이 지워진다.
 */
export const swapRefs = (before: readonly string[], oldUrl: string, newUrl: string): string[] => before.map((u) => (u === oldUrl ? newUrl : u));

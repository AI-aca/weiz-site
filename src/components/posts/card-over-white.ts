/**
 * 새하얀 대표 이미지에 data-white 를 단다(판정은 src/lib/white-photo.ts, 덮개는 card-over.css) — 브라우저 쪽.
 * 빌드 때 작은 판을 만든 사진(srcset)은 빌드가 이미 쟀다(cover-copies.ts). 여기서는 빌드 뒤 올라온 글처럼 재지 않은 사진만 잰다.
 */
import { isWhitePhoto, WHITE_H, WHITE_W } from '../../lib/white-photo';

/** 다른 출처 그림을 허락(CORS) 없이 받았으면 화소를 읽을 때 던진다 */
function read(img: HTMLImageElement): boolean {
  const canvas = document.createElement('canvas');
  canvas.width = WHITE_W;
  canvas.height = WHITE_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.fillStyle = 'white'; // 투명한 그림은 흰 바탕으로 본다
  ctx.fillRect(0, 0, WHITE_W, WHITE_H);
  const scale = Math.max(WHITE_W / img.naturalWidth, WHITE_H / img.naturalHeight);
  const [w, h] = [img.naturalWidth * scale, img.naturalHeight * scale];
  ctx.drawImage(img, (WHITE_W - w) / 2, (WHITE_H - h) / 2, w, h);
  return isWhitePhoto(ctx.getImageData(0, 0, WHITE_W, WHITE_H).data, 4);
}

async function measure(img: HTMLImageElement): Promise<void> {
  if (img.hidden || img.srcset || !img.naturalWidth) return;
  const src = img.currentSrc;
  let white = false;
  try {
    white = read(img);
  } catch {
    try {
      const copy = new Image();
      copy.crossOrigin = 'anonymous';
      copy.src = src;
      await copy.decode();
      white = read(copy);
    } catch {
      // 읽지 못하면 보통 덮개 그대로
    }
  }
  if (img.currentSrc === src) img.toggleAttribute('data-white', white);
}

const watched = new WeakSet<HTMLImageElement>();

/** 사진 위에 글자를 얹는 카드의 대표 이미지를 뜰 때마다 잰다 */
export function watchWhite(root: ParentNode): void {
  for (const img of root.querySelectorAll<HTMLImageElement>('.pcard__media:has(.pcard__over) img[data-slot="cover"]')) {
    if (watched.has(img)) continue;
    watched.add(img);
    img.addEventListener('load', () => void measure(img));
    if (img.complete) void measure(img);
  }
}

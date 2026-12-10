/**
 * 사진 가리기 도구 시험용 가짜 그림(코드로 그린다. 실제 학생 · 교실 사진은 쓰지 않는다. 저장소에 그림 파일을 두지 않는다).
 *
 * 교실처럼 보이는 가짜 장면: 색 띠 벽 · 칠판 · 책상, 도형으로 그린 사람 4명(동그란 얼굴), "[가짜] 홍길동" 이름표.
 * 크기 · 방향 · 형식을 다양하게(계획서 1-I):
 *   scene-4032x3024.jpg      가로 사진 + EXIF(기기 이름 · GPS) — 원본 유출 검사용
 *   scene-exif6.jpg          세로 장면을 눕혀 저장 + EXIF 방향 6(세로로 보여야 함) + GPS
 *   scene-3024x4032.jpg      세로 사진
 *   transparent-1200.png     1200×1200 투명 PNG(투명한 곳은 흰 바탕으로)
 *   small-800x600.jpg · tiny-300x200.jpg  작은 사진(키우지 않음)
 *   smooth-1600x1200.png     매끈한 무늬(화소 검사용, 압축 손실이 적음)
 *   big-12mb.jpg             12MB 넘는 큰 파일(잡음)
 *   pano-4800x200.jpg · tall-400x4800.jpg  아주 긴 가로 · 세로 사진
 *   broken.heic              HEIC 이름의 깨진 파일 · empty.jpg 빈 파일
 *
 * 실행: node src/lib/admin/__tests__/mask-fixtures.mjs <폴더>   (시험 mask.e2e.mjs 는 스스로 만든다)
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

/** 장면 속 얼굴 자리(장면 폭 · 높이에 대한 비율). 시험이 이 자리를 눌러 가린다. */
export const SCENE_FACES = [
  { x: 0.2, y: 0.42, r: 0.075 },
  { x: 0.42, y: 0.4, r: 0.07 },
  { x: 0.64, y: 0.43, r: 0.072 },
  { x: 0.84, y: 0.41, r: 0.068 },
];
/** 이름표 자리(가운데, 비율) */
export const SCENE_TAG = { x: 0.42, y: 0.64, w: 0.16, h: 0.05 };

const SKIN = ['#f1c27d', '#e0ac69', '#ffdbac', '#c68642'];
const SHIRT = ['#3d7ea6', '#b5543f', '#5a9e6f', '#8a62a8'];

function sceneSvg(width, height) {
  const s = Math.min(width, height);
  const people = SCENE_FACES.map((f, i) => {
    const cx = f.x * width;
    const cy = f.y * height;
    const r = f.r * s;
    return `
      <rect x="${cx - r * 1.4}" y="${cy + r * 0.9}" width="${r * 2.8}" height="${height * 0.5}" rx="${r * 0.6}" fill="${SHIRT[i]}"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="${SKIN[i]}"/>
      <path d="M${cx - r} ${cy - r * 0.1} A${r} ${r} 0 0 1 ${cx + r} ${cy - r * 0.1} Q${cx} ${cy - r * 0.55} ${cx - r} ${cy - r * 0.1}Z" fill="#3b2a1a"/>
      <circle cx="${cx - r * 0.35}" cy="${cy + r * 0.1}" r="${r * 0.09}" fill="#222"/>
      <circle cx="${cx + r * 0.35}" cy="${cy + r * 0.1}" r="${r * 0.09}" fill="#222"/>
      <path d="M${cx - r * 0.35} ${cy + r * 0.45} Q${cx} ${cy + r * 0.7} ${cx + r * 0.35} ${cy + r * 0.45}" stroke="#7a3b2e" stroke-width="${r * 0.08}" fill="none"/>`;
  }).join('');
  const t = SCENE_TAG;
  const fs = t.h * height * 0.55;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9eef5"/><stop offset="1" stop-color="#cfd9e6"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#wall)"/>
    <rect x="0" y="0" width="${width * 0.08}" height="${height * 0.08}" fill="#d00000"/>
    <rect x="${width * 0.12}" y="${height * 0.05}" width="${width * 0.76}" height="${height * 0.22}" fill="#244b3c"/>
    <text x="${width * 0.16}" y="${height * 0.18}" font-family="Malgun Gothic, Noto Sans KR, sans-serif" font-size="${height * 0.06}" fill="#f4f4f4">[가짜] 수업 장면</text>
    ${people}
    <rect x="0" y="${height * 0.7}" width="${width}" height="${height * 0.3}" fill="#a8743f"/>
    <rect x="${width * 0.05}" y="${height * 0.74}" width="${width * 0.9}" height="${height * 0.04}" fill="#8b5a2b"/>
    <rect x="${(t.x - t.w / 2) * width}" y="${(t.y - t.h / 2) * height}" width="${t.w * width}" height="${t.h * height}" rx="${fs * 0.2}" fill="#ffffff" stroke="#333" stroke-width="${fs * 0.08}"/>
    <text x="${t.x * width}" y="${t.y * height + fs * 0.35}" text-anchor="middle" font-family="Malgun Gothic, Noto Sans KR, sans-serif" font-size="${fs}" fill="#111">[가짜] 홍길동</text>
  </svg>`;
}

const FAKE_EXIF = {
  IFD0: { Make: 'FakePhone', Model: 'Mask Test 1' },
  IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '37/1 23/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '126/1 39/1 0/1' },
};

export async function scene(width, height, { quality = 88, orientation6 = false, exif = true } = {}) {
  let img = sharp(Buffer.from(sceneSvg(width, height)));
  if (orientation6) {
    // 세로 장면을 반시계로 눕혀 저장하고 "시계 방향으로 90도 돌려 보라"(6)고 적는다 — 휴대폰 세로 사진과 같은 모양
    img = sharp(await img.png().toBuffer()).rotate(270);
  }
  let out = img.jpeg({ quality });
  if (exif) out = out.withExif(FAKE_EXIF);
  if (orientation6) out = out.withMetadata({ orientation: 6 });
  return out.toBuffer();
}

/** 화소 검사용 매끈한 무늬(가로 · 세로 색 변화 + 큰 도형). 손실 압축에서도 가린 곳 밖이 원본과 비슷하게 남는다. */
export async function smooth(width = 1600, height = 1200) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="a" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff00aa"/><stop offset="1" stop-color="#00c8ff"/></linearGradient>
      <linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#00ff66" stop-opacity="0.7"/></linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#a)"/>
    <rect width="100%" height="100%" fill="url(#b)"/>
    <circle cx="${width * 0.3}" cy="${height * 0.5}" r="${height * 0.2}" fill="#2200ff"/>
    <rect x="${width * 0.6}" y="${height * 0.2}" width="${width * 0.25}" height="${height * 0.5}" fill="#ff5500"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function transparent(size = 1200) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${size * 0.3}" fill="#f1c27d"/>
    <text x="${size / 2}" y="${size * 0.9}" text-anchor="middle" font-family="Malgun Gothic, sans-serif" font-size="${size * 0.06}" fill="#111">[가짜] 투명 배경</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** 12MB 넘는 JPEG(잡음은 압축이 안 돼 파일이 크다) */
export async function big(minBytes = 12 * 1024 * 1024) {
  const width = 4032;
  const height = 3024;
  const raw = Buffer.alloc(width * height * 3);
  let seed = 12345;
  for (let i = 0; i < raw.length; i += 1) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    raw[i] = seed >> 16;
  }
  const buf = await sharp(raw, { raw: { width, height, channels: 3 } }).jpeg({ quality: 80, chromaSubsampling: '4:4:4' }).toBuffer();
  if (buf.length < minBytes) throw new Error(`큰 파일이 ${buf.length}바이트로 작다`);
  return buf;
}

/** 모든 가짜 그림을 dir 에 쓰고 { 이름: 경로 } 를 돌려준다. */
export async function makeFixtures(dir) {
  await mkdir(dir, { recursive: true });
  const files = {
    'scene-4032x3024.jpg': await scene(4032, 3024),
    'scene-exif6.jpg': await scene(3024, 4032, { orientation6: true }),
    'scene-3024x4032.jpg': await scene(3024, 4032, { exif: false }),
    'transparent-1200.png': await transparent(),
    'small-800x600.jpg': await scene(800, 600, { exif: false }),
    'tiny-300x200.jpg': await scene(300, 200, { exif: false }),
    'smooth-1600x1200.png': await smooth(),
    'big-12mb.jpg': await big(),
    // 아주 긴 가로 · 세로 사진(사진 칸 높이 · 사진 밖 여백 누르기 시험)
    'pano-4800x200.jpg': await scene(4800, 200, { exif: false }),
    'tall-400x4800.jpg': await scene(400, 4800, { exif: false }),
    'broken.heic': Buffer.from('ftypheic 이것은 깨진 가짜 파일입니다 '.repeat(64)),
    'empty.jpg': Buffer.alloc(0),
  };
  const out = {};
  for (const [name, bytes] of Object.entries(files)) {
    const file = path.join(dir, name);
    await writeFile(file, bytes);
    out[name] = file;
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(process.argv[2] ?? 'reports/mask/fixtures');
  const made = await makeFixtures(dir);
  for (const [name, file] of Object.entries(made)) console.log(`${name}\t${file}`);
}

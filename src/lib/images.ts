/**
 * 정물 이미지(디자인 A) 주소·srcset 만들기 — 빌드와 브라우저 공통(DOM 없음).
 * 파일은 npm run images(scripts/images.mjs)가 public/img 에 만든다: /img/{이름}-{폭}.avif · .webp
 * 배정(센터별 이미지, 글 분류별 기본 이미지, alt)은 src/data/visuals.json 한 곳에서 바꾼다.
 */
import manifest from '../data/image-manifest.json';
import visuals from '../data/visuals.json';

interface Entry {
  ratio: [number, number];
  widths: number[];
}

const IMAGES = manifest.images as unknown as Record<string, Entry>;

export type ImageName = string;

export interface ImageSet {
  avif: string;
  webp: string;
  /** srcset 을 모르는 브라우저용(가장 큰 WebP) */
  src: string;
  /** 가장 큰 파일의 크기(가로·세로 비율을 정해 CLS 를 막는다) */
  width: number;
  height: number;
}

const file = (name: string, w: number, ext: 'avif' | 'webp') => `/img/${name}-${w}.${ext}`;

export function hasImage(name: string | null | undefined): name is string {
  return Boolean(name && IMAGES[name]);
}

export function imageSet(name: ImageName): ImageSet {
  const entry = IMAGES[name];
  if (!entry) throw new Error(`이미지 "${name}" 이 image-manifest.json 에 없습니다. npm run images 를 실행하세요.`);
  const [rw, rh] = entry.ratio;
  const max = Math.max(...entry.widths);
  const set = (ext: 'avif' | 'webp') => entry.widths.map((w) => `${file(name, w, ext)} ${w}w`).join(', ');
  return { avif: set('avif'), webp: set('webp'), src: file(name, max, 'webp'), width: max, height: Math.round((max * rh) / rw) };
}

/** 이미지의 대체 글(visuals.json). 빈 값이면 장식. */
export function imageAlt(name: ImageName): string {
  return (visuals.alt as Record<string, string>)[name] ?? '';
}

/** 센터 첫 화면 정물(센터마다 하나 고정). 특정 지역을 뜻하지 않는다. */
export function centerImage(centerId: string): ImageName {
  return (visuals.centers as Record<string, string>)[centerId] ?? visuals.centerFallback;
}

/** 대표 이미지가 없는 글의 기본 이미지: 입시정보 P1 · 공지 P4 · 센터 이야기는 분류별(내신분석·내신 우수자·학습노트 P2, 수업 살펴보기 P3, 행사 P5). */
export function postDefaultImage(post: { type: string; category: string | null }): ImageName {
  const d = visuals.postDefaults;
  if (post.type === 'admission') return d.admission;
  if (post.type === 'notice') return d.notice;
  const byCategory = d.categories as Record<string, string>;
  return (post.category && byCategory[post.category]) || d.story;
}

/** 공유 미리보기(og:image) 파일 — npm run og(scripts/og.mjs)가 만든다. 1200×630. */
export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_DEFAULT = '/og/default.jpg';
export function centerOgImage(centerId: string): string {
  return `/og/${centerId}.jpg`;
}

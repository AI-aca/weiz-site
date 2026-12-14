/**
 * 정물 이미지(디자인 A) 주소·srcset 만들기 — 빌드와 브라우저 공통(DOM 없음).
 * 파일은 npm run images(scripts/images.mjs)가 public/img 에 만든다: /img/{이름}-{폭}.avif · .webp
 * 배정(센터별 이미지, 글 분류별 기본 이미지, alt)은 src/data/visuals.json 한 곳에서 바꾼다.
 */
import manifest from '../data/image-manifest.json';
import visuals from '../data/visuals.json';
import { photoIndex, photoKindOf, photoSeq } from './notice-photo.ts';
import type { PostSummary } from './posts.ts';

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

/**
 * 대표 이미지가 없는 글의 기본 이미지.
 * - 공지 · 입시정보: 사진 종류(src/lib/notice-photo.ts — 공지 종류, 일반 공지는 제목 · 요약 낱말)의 a · b · c 가운데 글 번호 % 장수로 하나.
 *   eventKind 는 설명회·간담회·행사 안내 글의 짝 일정 종류(모르면 "행사" 사진). 카드와 글 화면이 같은 값을 넘겨 같은 사진을 보인다.
 * - 센터 이야기: 분류별(내신분석 · 내신 우수자 · 학습노트 및 우수일기 P2, 수업 살펴보기 P3, 센터 이모저모 P5), 그 밖은 P3.
 */
export function postDefaultImage(
  post: Pick<PostSummary, 'type' | 'category'> & Partial<Pick<PostSummary, 'id' | 'template' | 'title' | 'summary'>>,
  eventKind?: string | null,
  /** 사진 차례 표(notice-photo.ts photoOrder · posts-build.ts builtPhotoOrder — 카드 · 글 화면이 같은 표). 없으면 글 번호 */
  order?: Readonly<Record<number, number>> | null,
): ImageName {
  const d = visuals.postDefaults;
  const photo = photoKindOf({ ...post, template: post.template ?? null }, eventKind);
  if (photo) {
    const names = (d.photos as Record<string, string[]>)[photo];
    return names[photoIndex(photoSeq(post.id, order), names.length)];
  }
  const byCategory = d.categories as Record<string, string>;
  return (post.category && byCategory[post.category]) || d.story;
}

/** 공유 미리보기(og:image) 파일 — npm run og(scripts/og.mjs)가 만든다. 1200×630. */
export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_DEFAULT = '/og/default.jpg';
export function centerOgImage(centerId: string): string {
  return `/og/${centerId}.jpg`;
}

/**
 * 정물 이미지(디자인 A) 주소·srcset 만들기 — 빌드와 브라우저 공통(DOM 없음).
 * 파일은 npm run images(scripts/images.mjs)가 public/img 에 만든다: /img/{이름}-{폭}.avif · .webp
 * 배정(센터별 이미지, 글 분류별 기본 이미지, alt)은 src/data/visuals.json 한 곳에서 바꾼다.
 */
import { images } from '../data/image-manifest.json';
// 이름으로 가져온다(맨 위 $comment 는 브라우저 묶음에 들어가지 않게 — 첫 화면 JS 예산, docs/09)
import { alt, centerFallback, centers, postDefaults } from '../data/visuals.json';
import { defaultPhotoCount, defaultPhotoName, defaultPhotoSet, type DefaultPhotoPost, type DefaultPhotoTable } from './notice-photo.ts';

interface Entry {
  ratio: [number, number];
  widths: number[];
}

const IMAGES = images as unknown as Record<string, Entry>;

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
  return (alt as Record<string, string>)[name] ?? '';
}

/** 센터 첫 화면 정물(센터마다 하나 고정). 특정 지역을 뜻하지 않는다. */
export function centerImage(centerId: string): ImageName {
  return (centers as Record<string, string>)[centerId] ?? centerFallback;
}

type DefaultPost = DefaultPhotoPost;

/**
 * 글 기본 사진 배정표(visuals.json postDefaults). 설명은 JSON 안에 두지 않는다 — 이 표는 센터 메인 · 글 목록 첫 화면 JS 에 통째로 들어가
 * 글자가 예산(25KB gzip, scripts/check/budget.mjs)을 먹는다(2026-12-17 내신 우수자 · 학습노트 a 추가 때 옮김).
 * 통합 메인은 입시정보 칸이 가까워질 때 카드 채우기와 함께 받는다(hub/AdmissionPosts.astro · posts/built.ts, Item 159 후속).
 * - photos: 공지 · 입시정보 사진 종류(notice-photo.ts photoKindOf — 공지 종류, 일반 공지는 제목 · 요약 낱말, 입시정보는 주제 admission-{주제} — notice-photo.ts admissionTopic, Item 159 2단계)마다 a · b(· c)(원장님 결정 2026-12-14 · 12-17).
 * - categories → storyPhotos: 센터 이야기 분류 → 사진 종류 → 세 장(원장님 지시 2026-12-16 · 12-17), 목록에 없는 분류는 story 종류.
 * - 몇째 사진인지는 빌드 때 차례 표(notice-photo.ts photoOrder, 이웃한 같은 종류 글과 다른 사진), 표에 없는 새 글은 글 번호 % 장수. 장수는 목록 길이.
 */
const TABLE = postDefaults as unknown as DefaultPhotoTable;

/** 기본 사진 종류 열쇠와 그 사진 목록(notice-photo.ts defaultPhotoSet — 공지 · 입시정보는 사진 종류, 센터 이야기는 'story-' + 분류의 종류) */
export function postPhotoSet(post: DefaultPost, eventKind?: string | null): { key: string; names: string[] } {
  return defaultPhotoSet(post, TABLE, eventKind);
}

/** 종류 열쇠의 사진 장수(차례 표 photoOrder 의 장수) */
export function photoCountOf(key: string): number {
  return defaultPhotoCount(TABLE, key);
}

/**
 * 대표 이미지가 없는 글의 기본 이미지(글 자신의 사진이 있으면 부르는 쪽이 그 사진을 쓴다). 고르는 법은 notice-photo.ts defaultPhotoName:
 * - 공지 · 입시정보: 사진 종류(공지 종류, 일반 공지는 제목 · 요약 낱말)의 a · b · c, 입시정보는 제목 · 요약 · 분류 · 본문 낱말로 고른 주제(admissionTopic)의 a · b.
 *   eventKind 는 설명회·간담회·행사 안내 글의 짝 일정 종류(모르면 "행사" 사진). 카드와 글 화면이 같은 값을 넘겨 같은 사진을 보인다.
 * - 센터 이야기(원장님 지시 2026-12-16): 분류마다 사진 세 장(
 *   visuals.json categories → storyPhotos. 내신 우수자 · 학습노트는 내신분석과 같던 post-analysis 대신 따로 만든 a — 2026-12-17.
 *   장수는 목록 길이라 목록만 고치면 된다), 그 밖 분류는 수업 살펴보기 목록.
 * 몇째 사진인지는 차례 표(빌드 때 그 센터 · 통합 목록에서 바로 앞 같은 종류 글과 다르게, notice-photo.ts photoOrder), 표에 없으면 글 번호 % 장수.
 */
export function postDefaultImage(
  post: DefaultPost,
  eventKind?: string | null,
  /** 사진 차례 표(notice-photo.ts photoOrder · posts-build.ts builtPhotoOrder — 카드 · 글 화면이 같은 표). 없으면 글 번호 */
  order?: Readonly<Record<number, number>> | null,
): ImageName {
  return defaultPhotoName(post, TABLE, eventKind, order);
}

/** 공유 미리보기(og:image) 파일 — npm run og(scripts/og.mjs)가 만든다. 1200×630. */
export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_DEFAULT = '/og/default.jpg';
export function centerOgImage(centerId: string): string {
  return `/og/${centerId}.jpg`;
}

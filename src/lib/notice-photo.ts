/**
 * 공지 · 입시정보 카드의 기본 사진 고르기(원장님 결정 2026-12-14 "교구가 아닌 설명회, 간담회, 공지, 입시에 어울리는 형태(단 본문 참조)").
 * 대표 이미지가 없는 글에만 쓴다. 사진 이름 배정은 src/data/visuals.json postDefaults(images.ts postDefaultImage 가 이 파일로 고른다).
 *
 * 고르는 법
 * 1. 공지 종류(posts.ts noticeKind): 소식지 · 설명회 · 간담회 · 개강반 · 행사 → 그 종류 사진.
 * 2. 일반 공지: 제목, 그다음 요약에서 아래 낱말 목록(PHOTO_WORDS, 닫힌 목록)을 목록 차례대로 찾아 처음 맞는 사진.
 *    맞는 낱말이 없으면 general. 본문은 보지 않는다 — 목록 조회는 본문을 받지 않아(posts.ts POST_LIST_COLUMNS)
 *    카드와 글 화면이 같은 사진을 보이려면 둘 다 제목 · 요약만 본다.
 * 3. 입시정보 글: admission.
 * 4. a · b · c: 글 번호 % 장수(종류마다 세 장) — 같은 글은 늘 같은 사진(카드 = 글 화면), 번호가 이어진 글은 돌아가며 나온다.
 *    짝 · 홀 두 장일 때는 칩으로 거른 목록에서 같은 짝 · 홀 글끼리 이어져 같은 사진이 나란히 나왔다(채점 #135 D).
 *
 * 순수 함수(DOM · JSON import 없음) — node --test 로 바로 시험한다(src/lib/__tests__/notice-photo.test.ts).
 */
import { noticeKind, type PostSummary } from './posts.ts';

export const PHOTO_KINDS = ['briefing', 'meeting', 'newsletter', 'class', 'event', 'general', 'admission'] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

/**
 * 일반 공지의 낱말 → 사진(닫힌 목록 — 낱말을 늘리거나 바꾸면 시험도 같이 고친다). 목록 차례가 우선순위다.
 * 시간표는 개강반 사진의 낱말로만 쓴다(사이트의 시간표 기능은 원장님 결정 2026-11-30 으로 쓰지 않음).
 * 특강은 방학 수업 안내라 개강반(class), 영재학교 · 과학고 · 합격은 입시(admission) — 채점 #135 B 낱말 표본.
 * ai-image 의 분위기 낱말(supabase/functions/ai-image/request.ts THEME_WORDS)도 특강을 행사로 보지 않는다.
 */
export const PHOTO_WORDS: readonly (readonly [PhotoKind, readonly string[]])[] = [
  ['briefing', ['설명회']],
  ['meeting', ['간담회']],
  ['newsletter', ['소식지']],
  ['class', ['개강', '개설', '시간표', '특강']],
  ['event', ['행사', '캠프']],
  ['admission', ['입시', '전형', '원서', '영재학교', '과학고', '합격']],
];

/** 글자에서 처음 맞는 낱말의 사진(목록 차례). 없으면 null */
export function photoKindByWords(text: string | null | undefined): PhotoKind | null {
  if (!text) return null;
  for (const [kind, words] of PHOTO_WORDS) if (words.some((w) => text.includes(w))) return kind;
  return null;
}

type PhotoPost = Pick<PostSummary, 'type' | 'template'> & Partial<Pick<PostSummary, 'id' | 'title' | 'summary'>>;

/** 공지 · 입시정보 글의 사진 종류. 센터 이야기는 null(분류별 정물 — visuals.json categories). eventKind: 짝 일정 종류 */
export function photoKindOf(post: PhotoPost, eventKind?: string | null): PhotoKind | null {
  if (post.type === 'admission') return 'admission';
  if (post.type !== 'notice') return null;
  const kind = noticeKind(post, eventKind);
  if (kind !== 'general') return kind;
  return photoKindByWords(post.title) ?? photoKindByWords(post.summary) ?? 'general';
}

/** 몇째 사진: 글 번호 % 장수(0 = a). 번호가 없거나(빈 틀) 정수가 아니면 0 */
export function photoIndex(id: number | null | undefined, count: number): number {
  if (typeof id !== 'number' || !Number.isInteger(id) || !Number.isInteger(count) || count < 1) return 0;
  return Math.abs(id) % count;
}

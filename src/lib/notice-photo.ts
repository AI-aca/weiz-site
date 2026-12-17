/**
 * 공지 · 입시정보 · 센터 이야기 카드의 기본 사진 고르기(원장님 결정 2026-12-14 "교구가 아닌 설명회, 간담회, 공지, 입시에 어울리는 형태(단 본문 참조)").
 * 대표 이미지가 없는 글에만 쓴다. 사진 이름 배정은 src/data/visuals.json postDefaults(images.ts postDefaultImage 가 이 파일로 고른다).
 *
 * 고르는 법
 * 1. 공지 종류(posts.ts noticeKind): 소식지 · 설명회 및 간담회 · 개강반 · 행사 → 그 종류 사진(2026-12-17 다섯 종류 · 종류마다 바탕색이 다른 a · b 두 장).
 * 2. 일반 공지: 제목, 그다음 요약에서 아래 낱말 목록(PHOTO_WORDS, 닫힌 목록)을 목록 차례대로 찾아 처음 맞는 사진.
 *    맞는 낱말이 없으면 general. 본문은 보지 않는다 — 목록 조회는 본문을 받지 않아(posts.ts POST_LIST_COLUMNS)
 *    카드와 글 화면이 같은 사진을 보이려면 둘 다 제목 · 요약만 본다.
 * 3. 입시정보 글(Item 159 2단계, 2026-12-17): 여섯 주제(ADMISSION_TOPIC_WORDS) 가운데 하나, 없으면 학습 전략 — 주제마다 a · b 두 장.
 *    학교 종류 주제를 제목 → 요약 → 분류에서 먼저 찾고, 없으면 일정 · 학습 주제를 같은 차례로, 그래도 없으면 본문(admissionTopic).
 *    대표 이미지가 없고 본문에 표가 있으면 카드는 사진 대신 표 미리보기(card-table.ts admissionTable)다.
 *    일반 공지가 입시 낱말로 고르는 admission(notice-admission a · b · c)은 그대로다.
 * 4. a · b(공지 일반의 입시 낱말 사진은 a · b · c): 빌드 때 모든 발행 글로 정한 사진 차례(photoOrder) — 글이 놓이는 목록(그 센터 목록 · 통합 목록)마다 바로 앞
 *    같은 종류 글과 다른 사진(ui-audit d4 — 예전 글 번호 % 3 은 번호 차가 3 의 배수인 이웃(가짜 302 · 311)이 같은 사진이었다).
 *    차례는 빌드 때 한 번 정해 카드 · 글 화면이 같은 표를 읽으므로 같은 글은 어디서나 같은 사진이다.
 *    빌드 뒤에 새로 생긴 글(표에 없음)은 글 번호 % 장수.
 *    짝 · 홀 두 장일 때는 칩으로 거른 목록에서 같은 짝 · 홀 글끼리 이어져 같은 사진이 나란히 나왔다(채점 #135 D).
 * 5. 센터 이야기(원장님 지시 2026-12-16): 분류마다 사진 목록(visuals.json storyPhotos, 2 · 3장)에서 4 와 같은 차례 표로 고른다(두 장이면 번갈아) —
 *    종류 열쇠는 images.ts postPhotoSet('story-' + 분류의 종류, 공지 종류와 겹치지 않게). 글 자신의 대표 이미지가 있으면 쓰지 않는다.
 *
 * 순수 함수(DOM · JSON import 없음) — node --test 로 바로 시험한다(src/lib/__tests__/notice-photo.test.ts).
 */
import { noticeKind, type PostSummary } from './posts.ts';

export const PHOTO_KINDS = ['briefing', 'newsletter', 'class', 'event', 'general', 'admission'] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

/**
 * 일반 공지의 낱말 → 사진(닫힌 목록 — 낱말을 늘리거나 바꾸면 시험도 같이 고친다). 목록 차례가 우선순위다.
 * 시간표는 개강반 사진의 낱말로만 쓴다(사이트의 시간표 기능은 원장님 결정 2026-11-30 으로 쓰지 않음).
 * 특강은 방학 수업 안내라 개강반(class), 영재학교 · 과학고 · 합격은 입시(admission) — 채점 #135 B 낱말 표본.
 * ai-image 의 분위기 낱말(supabase/functions/ai-image/request.ts THEME_WORDS)도 특강을 행사로 보지 않는다.
 */
export const PHOTO_WORDS: readonly (readonly [PhotoKind, readonly string[]])[] = [
  ['briefing', ['설명회', '간담회']],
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

/** 센터 이야기 사진 종류 열쇠의 앞 글자(공지 종류 class 와 겹치지 않게) */
export const STORY_PHOTO_PREFIX = 'story-';

/** 기본 사진 배정표(src/data/visuals.json postDefaults — 이 파일은 JSON 을 import 하지 않으므로 부르는 쪽이 넘긴다) */
export interface DefaultPhotoTable {
  /** 공지 · 입시정보 사진 종류 → 사진 이름들 */
  photos: Record<string, string[]>;
  /** 센터 이야기 분류 → 사진 종류 */
  categories: Record<string, string>;
  /** 센터 이야기 사진 종류 → 사진 이름들(2 · 3장) */
  storyPhotos: Record<string, string[]>;
  /** 목록에 없는 분류의 사진 종류 */
  story: string;
}

export type DefaultPhotoPost = Pick<PostSummary, 'type' | 'category'> & Partial<Pick<PostSummary, 'id' | 'template' | 'title' | 'summary' | 'body'>>;

/**
 * 입시정보 주제(Item 159 2단계, 원장님 1안 승인 2026-12-17): 대표 이미지 · 본문 표가 없는 입시정보 글의 기본 사진을 주제마다 a · b 두 장으로 나눈다.
 * 주제 사진 열쇠는 'admission-' + 주제(visuals.json postDefaults.photos). 학습 전략이 맞는 낱말이 없을 때의 기본 주제다.
 */
export const ADMISSION_TOPICS = ['gifted', 'science', 'special', 'institute', 'schedule', 'strategy'] as const;
export type AdmissionTopic = (typeof ADMISSION_TOPICS)[number];
export const ADMISSION_TOPIC_DEFAULT: AdmissionTopic = 'strategy';
export const ADMISSION_TOPIC_PREFIX = 'admission-';

/**
 * 입시정보 주제 낱말(닫힌 목록 — 낱말을 늘리거나 바꾸면 시험 admission-topic.test.ts 도 같이 고친다). 목록 차례가 우선순위다:
 * 학교 종류(영재교육원 → 영재학교 → 과학고 → 자사고·특목고, 앞 ADMISSION_SCHOOL_TOPICS 개)가 일정 · 학습 낱말보다 먼저다("영재학교 원서 접수 일정" 은 영재학교).
 * 영재교육원을 영재학교보다 먼저 본다 — "과학영재교육원" 이 영재학교 낱말 "과학영재" 에도 맞기 때문이다.
 * 줄임말: 영재고(영재학교), 과고(과학고), 특목 · 자사(자사고 · 특목고 — "특목·자사 준비"처럼 "고" 없이 묶어 쓴다), 외고(외국어고).
 */
export const ADMISSION_TOPIC_WORDS: readonly (readonly [AdmissionTopic, readonly string[]])[] = [
  ['institute', ['영재교육원', '영재원', '교육청 영재', '대학부설', '영재교육 대상자']],
  ['gifted', ['영재학교', '영재고', '과학영재', '과학예술영재']],
  ['science', ['과학고', '과고']],
  ['special', ['자사', '특목', '자율형사립', '자율형 사립', '외국어고', '외고', '국제고']],
  ['schedule', ['일정', '전형', '원서', '접수', '모집', '요강', '면접', '선발', '합격자 발표', '마감']],
  ['strategy', ['학습', '전략', '공부', '대비', '준비', '로드맵', '선행']],
];

/** ADMISSION_TOPIC_WORDS 앞에서 학교 종류 주제의 개수(영재교육원 · 영재학교 · 과학고 · 자사고·특목고) */
export const ADMISSION_SCHOOL_TOPICS = 4;

/**
 * 짧은 낱말 '과고' · '외고' 가 다른 낱말 안에서 맞지 않게 찾기 전에 지우는 글자("결과고찰" · "효과고" · "해외고등학교").
 * 앞 글자를 보는 정규식(lookbehind)은 오래된 Safari 에서 문법 오류라 쓰지 않는다.
 */
export const ADMISSION_WORD_TRAPS: readonly string[] = ['결과고', '효과고', '해외고'];

/** 글자에서 처음 맞는 입시정보 주제(목록 차례). 없으면 null. topics: 찾을 주제 낱말(기본 전체) */
export function admissionTopicByWords(
  text: string | null | undefined,
  topics: readonly (readonly [AdmissionTopic, readonly string[]])[] = ADMISSION_TOPIC_WORDS,
): AdmissionTopic | null {
  if (!text) return null;
  const clean = ADMISSION_WORD_TRAPS.reduce((t, trap) => t.split(trap).join(' '), text);
  for (const [topic, words] of topics) if (words.some((w) => clean.includes(w))) return topic;
  return null;
}

/**
 * 입시정보 글의 주제, 어디에도 없으면 학습 전략.
 * 1) 학교 종류 주제를 제목 → 요약 → 분류에서 찾는다("2027 입시 일정 안내" + 분류 과학고 → 과학고).
 * 2) 없으면 일정 · 학습 주제를 제목 → 요약 → 분류에서 찾는다.
 * 3) 그래도 없으면 본문(낱말 목록 전체 차례).
 * 분류(posts.ts ADMISSION_CATEGORIES — 영재학교 · 과학고 · 영재교육원 · 일반)는 관리자가 고른 값이라 긴 본문의 지나가는 낱말보다 먼저 본다.
 * 카드(빌드 PostCard · 브라우저 client.ts) · 글 화면(PostArticle) · 관리자 목록(list-thumb.ts)이 모두 본문을 받아 같은 주제를 고른다
 * (입시정보 목록 조회는 본문을 받는다 — posts.ts ADMISSION_LIST_COLUMNS).
 */
export function admissionTopic(post: Partial<Pick<PostSummary, 'title' | 'summary' | 'category' | 'body'>>): AdmissionTopic {
  const head = [post.title, post.summary, post.category];
  for (const topics of [ADMISSION_TOPIC_WORDS.slice(0, ADMISSION_SCHOOL_TOPICS), ADMISSION_TOPIC_WORDS.slice(ADMISSION_SCHOOL_TOPICS)]) {
    for (const text of head) {
      const topic = admissionTopicByWords(text, topics);
      if (topic) return topic;
    }
  }
  return admissionTopicByWords(post.body) ?? ADMISSION_TOPIC_DEFAULT;
}

/**
 * 기본 사진 종류 열쇠와 그 사진 목록. 공지: photoKindOf → photos[종류].
 * 입시정보: 주제(admissionTopic) → photos['admission-' + 주제](표에 없으면 예전 photos.admission).
 * 센터 이야기: 분류 → categories(없으면 story) → storyPhotos[종류], 열쇠는 'story-' + 종류. 차례 표와 고르기가 같은 열쇠 · 장수를 쓴다.
 */
export function defaultPhotoSet(post: DefaultPhotoPost, table: DefaultPhotoTable, eventKind?: string | null): { key: string; names: string[] } {
  if (post.type === 'admission') {
    const key = ADMISSION_TOPIC_PREFIX + admissionTopic(post);
    if (table.photos[key]?.length) return { key, names: table.photos[key] };
  }
  const photo = photoKindOf({ ...post, template: post.template ?? null }, eventKind);
  if (photo) return { key: photo, names: table.photos[photo] };
  const wanted = (post.category && table.categories[post.category]) || table.story;
  const kind = table.storyPhotos[wanted] ? wanted : table.story;
  return { key: STORY_PHOTO_PREFIX + kind, names: table.storyPhotos[kind] };
}

/** 종류 열쇠의 사진 장수(photoOrder 의 장수 함수로 넘긴다) */
export function defaultPhotoCount(table: DefaultPhotoTable, key: string): number {
  const names = key.startsWith(STORY_PHOTO_PREFIX) ? table.storyPhotos[key.slice(STORY_PHOTO_PREFIX.length)] : table.photos[key];
  return names?.length ?? 1;
}

/** 기본 사진 이름: 종류의 사진 목록에서 차례 표(없으면 글 번호) % 장수 */
export function defaultPhotoName(
  post: DefaultPhotoPost,
  table: DefaultPhotoTable,
  eventKind?: string | null,
  order?: Readonly<Record<number, number>> | null,
): string {
  const { names } = defaultPhotoSet(post, table, eventKind);
  return names[photoIndex(photoSeq(post.id, order), names.length)];
}

/** 몇째 사진: 글 번호 % 장수(0 = a). 번호가 없거나(빈 틀) 정수가 아니면 0 */
export function photoIndex(id: number | null | undefined, count: number): number {
  if (typeof id !== 'number' || !Number.isInteger(id) || !Number.isInteger(count) || count < 1) return 0;
  return Math.abs(id) % count;
}

/** 사진 차례를 셀 글: 번호 · 센터 · 발행 시각과 그 글의 사진 종류 열쇠(공지 · 입시는 photoKindOf, 센터 이야기는 images.ts postPhotoSet) */
export interface PhotoOrderPost {
  id: number;
  center_id: string | null;
  published_at: string | null;
  kind: string | null;
  /** 상단 고정(posts.ts comparePosts — 목록 맨 위). 없으면 고정 아님 */
  pinned?: boolean;
}

/**
 * 기본 사진 차례(0 ~ count-1): 글이 놓이는 모든 목록에서 이웃한 같은 종류 글과 다른 사진이 되게 고른다.
 * 목록은 화면 차례(posts.ts comparePosts: 상단 고정 먼저 → 발행 최신순 → 번호 큰 것)이고, 센터 글은 그 센터 목록에, 통합 글은 통합 목록과 모든 센터 목록(센터 공지는 통합 공지를 함께 보임)에 놓인다.
 * 1) 통합 글: 종류마다 오래된 글부터 a → b → c 로 돌린다(통합 목록의 이웃은 늘 다름).
 * 2) 센터 글: 그 센터 목록(센터 글 + 통합 글)에서 오래된 글부터, 바로 앞 글과 바로 뒤 통합 글(이미 정함)의 사진을 피하고
 *    남은 것 가운데 앞 글의 다음 사진부터 고른다. 피할 것이 둘 이하라 사진 셋이면 늘 고를 수 있다.
 * '오래된 글부터'는 화면 차례를 거꾸로 센 것 — 고정 아닌 글(오래된 → 최신) 다음에 고정 글(오래된 → 최신)이다.
 *   고정 글은 발행이 오래돼도 목록 맨 위라, 발행일만 보면 바로 아래 글과 같은 사진이 될 수 있었다(채점 #218 권고 1).
 * 같은 날 발행은 글 번호 차례. 사진 종류가 없는 글은 넣지 않는다.
 * count: 장수(숫자) 또는 종류마다 장수(함수 — 센터 이야기는 분류마다 2 · 3장). 두 장이면 번갈아 쓴다(센터 글끼리는 앞 글과 늘 다름).
 */
export function photoOrder(posts: readonly PhotoOrderPost[], count: number | ((kind: string) => number) = 3): Record<number, number> {
  const time = (p: PhotoOrderPost) => (p.published_at ? Date.parse(p.published_at) || 0 : 0);
  const byKind = new Map<string, PhotoOrderPost[]>();
  for (const p of posts) if (p.kind) byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), p]);
  const out: Record<number, number> = {};
  for (const [kind, list] of byKind) {
    const n = typeof count === 'function' ? Math.max(1, count(kind)) : count;
    list.sort((x, y) => Number(x.pinned ?? false) - Number(y.pinned ?? false) || time(x) - time(y) || x.id - y.id);
    list.filter((p) => p.center_id === null).forEach((p, i) => (out[p.id] = i % n));
    for (const center of new Set(list.map((p) => p.center_id).filter((c): c is string => c !== null))) {
      const row = list.filter((p) => p.center_id === center || p.center_id === null);
      row.forEach((p, i) => {
        if (p.center_id === null) return;
        const prev = i > 0 ? out[row[i - 1].id] : undefined;
        const next = row[i + 1]?.center_id === null ? out[row[i + 1].id] : undefined;
        const start = ((prev ?? -1) + 1) % n;
        let pick = start;
        for (let k = 0; k < n; k += 1) {
          const c = (start + k) % n;
          if (c !== prev && c !== next) {
            pick = c;
            break;
          }
        }
        out[p.id] = pick;
      });
    }
  }
  return out;
}

/** 차례 표에서 이 글의 차례, 없으면 글 번호(빌드 뒤 새 글) */
export function photoSeq(id: number | null | undefined, order?: Readonly<Record<number, number>> | null): number | null | undefined {
  return typeof id === 'number' && order && Object.prototype.hasOwnProperty.call(order, id) ? order[id] : id;
}

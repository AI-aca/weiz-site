/**
 * 글 만들기 1걸음 틀 고르기의 묶음 · 틀이 정하는 분류(W-C A1 · A2, 계획서 Rw7Kp3Nx9Bq2Lt5 1-3).
 * 화면(screens/write.ts)과 단위 시험(__tests__/memo-fill.test.ts)이 같은 함수를 쓴다. DOM 에 기대지 않는다.
 */
import { TEMPLATES, templateReady } from '../../post-template.ts';
import { TEMPLATE_CODES, categoriesOf, type PostType, type TemplateCode } from '../../posts.ts';

/** 자주 쓰는 틀(A1): 맨 위에 이 순서로(학급개설안내 · 설명회 · 소식지 · 일반 공지). 모두 공지사항에 올라간다. */
export const FREQUENT_TEMPLATES: readonly TemplateCode[] = ['class_open', 'event_notice', 'newsletter', 'general_notice'];

export interface TemplateGroup {
  key: 'frequent' | 'notice' | 'story' | 'admission' | 'closed';
  title: string;
  codes: TemplateCode[];
  /** 접어 둘 묶음(지금 쓰지 않는 틀) */
  fold: boolean;
}

/** 원장님만 쓰는 틀(통합 입시정보 — 입시정보 계획서 1-I W-E). 운영실 틀 고르기에는 묶음째 없다 */
export const OWNER_ONLY_TEMPLATES: readonly TemplateCode[] = ['admission_info'];

/**
 * 틀 고르기 묶음: 자주 쓰는 틀 → 그 밖에 쓸 수 있는 틀(올라갈 곳마다) → 지금 쓰지 않는 틀(준비 중 · 닫힘, 접어 둠).
 * 등록부(TEMPLATE_CODES)의 틀은 빠짐없이 한 묶음에 한 번씩 들어간다. 빈 묶음은 뺀다.
 * 원장님만 쓰는 틀(OWNER_ONLY_TEMPLATES)은 isOwner 일 때만 "통합 입시정보" 묶음으로 넣는다 — 운영실에게는 보이지 않는다.
 * 센터 이야기 목록에서 들어오면(from 이 story) 센터 이야기 묶음을 맨 위로 올린다(관리자 점검 1218 F2). 나머지 차례는 그대로.
 */
export function templateGroups(isOwner = false, from: PostType = 'notice'): TemplateGroup[] {
  const ready = TEMPLATE_CODES.filter((c) => templateReady(c));
  const rest = ready.filter((c) => !FREQUENT_TEMPLATES.includes(c));
  const groups: TemplateGroup[] = [
    { key: 'frequent', title: '자주 쓰는 글 (공지사항에 올라갑니다)', codes: FREQUENT_TEMPLATES.filter((c) => ready.includes(c)), fold: false },
    { key: 'notice', title: '공지사항에 올라가는 다른 글', codes: rest.filter((c) => TEMPLATES[c].type === 'notice'), fold: false },
    { key: 'story', title: '센터 이야기에 올라가는 글', codes: rest.filter((c) => TEMPLATES[c].type === 'story'), fold: false },
    {
      key: 'admission',
      title: '통합 입시정보 (총괄 관리자만)',
      codes: isOwner ? rest.filter((c) => TEMPLATES[c].type === 'admission' && OWNER_ONLY_TEMPLATES.includes(c)) : [],
      fold: false,
    },
    { key: 'closed', title: '지금 쓰지 않는 틀', codes: TEMPLATE_CODES.filter((c) => !templateReady(c)), fold: true },
  ];
  const kept = groups.filter((g) => g.codes.length > 0);
  if (from !== 'story') return kept;
  return [...kept.filter((g) => g.key === 'story'), ...kept.filter((g) => g.key !== 'story')];
}

/**
 * 틀이 정하는 분류(A2 · 계획서 1-C): 분류 목록이 있는 영역(센터 이야기)에서 틀의 분류 이름이 그 목록에 있으면 칸 없이 그 값.
 * 틀 없는 글 · 분류 목록이 없는 영역(공지사항) · 목록에 없는 분류 이름이면 null(지금처럼 고른다).
 * 지금 값: 수업 살펴보기 → '수업 살펴보기', 학습노트 및 우수일기 → '학습노트 및 우수일기'(그 밖의 틀은 null) — 예전 autoCategory 와 같은 결과.
 */
export function templateCategory(template: TemplateCode | null): string | null {
  if (!template) return null;
  const t = TEMPLATES[template];
  return t.categoryLabel && categoriesOf(t.type).includes(t.categoryLabel) ? t.categoryLabel : null;
}

/**
 * 틀 고르기 "센터 이야기에 올라가는 글" 묶음의 [센터 이모저모] 카드(원장님 승인 2026-12-17 Item 152): 틀이 없는 분류라
 * 지금까지의 직접 쓰기 화면(센터 이야기 글쓰기 #new)으로 가되, 분류 칸을 센터 이모저모로 정해 둔 채 연다(바꿀 수 있음).
 */
export const DIRECT_STORY_CATEGORY = '센터 이모저모';

/**
 * 센터 이야기 묶음의 직접 쓰기 카드(틀이 없는 분류 — 관리자 점검 1218 F2 로 내신분석 · 내신 우수자를 더함). 차례는 분류 목록(STORY_CATEGORIES)과 같다.
 * 내신 우수자는 동의 확인이 필요한 분류(CONSENT_CATEGORIES) — 직접 쓰기 화면의 확인 칸이 그대로 묻는다.
 */
export const DIRECT_STORY_CARDS: readonly { category: string; desc: string }[] = [
  { category: '내신분석', desc: '틀 없이 제목 · 본문 · 표를 직접 씁니다. 분류는 내신분석으로 정해 둡니다.' },
  { category: '내신 우수자', desc: '틀 없이 제목 · 본문 · 명단을 직접 씁니다. 분류는 내신 우수자로 정해 둡니다. 공개하려면 동의 확인이 필요합니다.' },
];

/**
 * 틀 고르기의 [센터 이모저모] 카드(원장님 요구 2026-12-16): 틀이 없는 분류 글이지만 글 만들기 화면에서 사진 + 한 줄로 AI 글을 만든다
 * (screens/write.ts MISC — DB 에는 template null · 분류 센터 이모저모). 앞서(Item 152)는 직접 쓰기 화면으로 가는 카드였다.
 */
export const MISC_CARD = { category: DIRECT_STORY_CATEGORY, desc: '사진 몇 장과 한 줄만 넣어도 됩니다. AI 없이 직접 써도 됩니다.' } as const;

/** 센터 이모저모 카드 주소: 센터 이야기 직접 쓰기 + ?category=(분류) */
export function directStoryHref(category: string = DIRECT_STORY_CATEGORY): string {
  return `/admin/stories/?category=${encodeURIComponent(category)}#new`;
}

/** 직접 쓰기 주소의 ?category= 값이 그 영역의 분류 목록에 있으면 그 값, 없거나 목록 밖이면 null(지금처럼 빈 칸) */
export function presetCategory(search: string, type: PostType): string | null {
  const v = new URLSearchParams(search).get('category');
  return v && categoriesOf(type).includes(v) ? v : null;
}

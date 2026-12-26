/**
 * 글 틀 등록부 + 틀 공통 그리기(설계안 s6Vq3Tn8Bh2Kd9M 3절 · 5절 · 기술 부록 T5, 원장님 승인 2026-12-05).
 *
 * posts 의 template(틀 코드 8종)과 template_data(jsonb, supabase/review-flow.sql 묶음 B)를 화면 조각으로 바꾸는 길은 이 파일 하나다.
 *   ① 사이트를 만들 때 정적 글 페이지(PostArticle.astro → postToHtml, 문자열 이스케이프)
 *   ② 공개 직후 임시 주소 …/view/?no= (PostArticle.astro 브라우저 스크립트 → renderPost, textContent)
 *   ③ 관리자 미리보기(②와 같은 페이지를 iframe 으로 연다, src/lib/admin/editor/preview.ts)
 * 세 곳 모두 postBlocks()(자료 → 블록 목록) 하나를 거치고, 블록을 HTML 문자열 / DOM 으로 내는 두 출력이 같은 마크업을 낸다
 * (src/lib/__tests__/posts.test.ts 가 두 출력의 같은 마크업을, src/components/posts/tests/posts.e2e.mjs 가 세 길의 같은 마크업을 시험한다).
 *
 * 틀 자료가 모양에 맞지 않으면 틀 요소를 그리지 않고 본문만 그린다(화면을 깨뜨리지 않음). 무엇이 맞지 않는지는
 * validateTemplate() 의 problems 로 관리자 화면에 보인다. 입력을 멋대로 고쳐 쓰지 않는다(시간 17:30 · 학년 초5 형식이 아니면 알린다).
 *
 * 자료 모양을 정한 틀: class_open(학급개설안내), newsletter(소식지 — 자료 모양 · 검증 · 화면은 post-newsletter.ts).
 * 요점 상자 틀(글 자동화 8단계, 계획서 Nb3Vx8Qm2Tc6Lr9 1-A): general_notice(일반 공지) · class_look(수업 살펴보기) · study_note(우수 학습노트).
 *   틀 자료의 사실 값은 요점 상자(post-facts.ts) · 목록으로 그리고, 본문(직접 쓰거나 AI 문장)은 그 사이에 놓인다.
 *   입력 칸 · 필수는 얼굴 가리기 계획서 Fm8Kp3Vx7Qr2Lt5 1-H("핵심만 넣어도"): 필수 한 줄만 넣어도 그려지고, 빈 칸은 줄째 빠진다.
 *   사진은 세 틀 모두 지금처럼 본문 아래 사진 칸(사진 묶음 · 대표 사진 · 가림 기록은 같은 계획서 M4 몫).
 *   검증 validateGeneralNotice · validateClassLook · validateStudyNote(묶어서 validateFacts), 그리기는 postBlocks.
 *   이 세 틀의 data 는 지금 'none'(입력 화면이 본문만 받음 — 틀 자료 칸은 관리자 입력 화면 작업이 붙인다). 그리기는 틀 코드로 고른다.
 * 닫은 틀: admission_story(입시정보) — 안 A(센터 입시정보는 통합 입시정보로 잇는다). 켜고 끄기는 TEMPLATE_SWITCHES 한 곳.
 * 설명회·간담회(event_notice): 일시 · 장소 · 대상 · 종류는 연결된 일정(posts.event_id → events)에서 읽고(값을 두 곳에 두지 않음),
 *   글의 자료는 "다루는 내용" 목록 { topics: 글자 60자 × 0~10 } 뿐이다. 일정 판정 · 표시는 post-event.ts(5단계 화면 ③).
 *   세 그리기 길은 RenderInput.event 로 일정을 넘긴다(빌드: posts-build.ts builtPostEvent, 임시 주소: posts-data.ts fetchPostEvent,
 *   미리보기: 부모 창이 넘긴 글의 event). 입력은 data 'event_notice' — 일정 칸 검증 src/lib/admin/post-event-input.ts, 입력 화면 src/lib/admin/screens/write.ts.
 * 통합 입시정보(admission_info, 입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-C · 1-D): 영역 admission(통합 글 · 원장님만). 틀 자료는
 *   { topic, schools, schedules[{ label, start_date, end_date, time, note }], points, source_name, source_url } — 검증 validateAdmissionInfo,
 *   저장 값 admissionSaveData, 그리기 postBlocks(요점 상자 post-facts.ts · 일정 카드 · 안내 줄 · 출처 줄 post-admission.ts).
 *   참고 자료(reference) · 메모는 방문자가 읽는 template_data 에 두지 않는다(AI 요청 · post_sources 만 — 관리자 화면 몫).
 * 등록만 한 틀(자료 모양은 뒤 단계): result_news — 이 틀의 글은 지금 글 모양으로 본문만 그린다.
 * 소식지는 운영실 입력 화면(4단계-다, src/lib/admin/editor/newsletter.ts)이 붙어 data 가 'newsletter' 다(글 만들기에서 고를 수 있다).
 * 검증 · 그리기는 data 와 무관하게 틀 코드로 고른다.
 * 틀 코드 · 영역 짝은 DB 제약 posts_template_type_check 와 같아야 한다. 틀은 만든 뒤 바꿀 수 없다(트리거 posts_template_lock).
 */
import { TEMPLATE_CODES, isTemplateCode, type Post, type PostImage, type PostType, type TemplateCode } from './posts.ts';
import {
  blocksDom,
  blocksToHtml,
  escapeHtml,
  galleryDom,
  galleryHtml,
  keepImages,
  parseBody,
  unbundle,
  remainingImages,
  tableDom,
  tableHtml,
  type Block,
  type Inline,
} from './post-body.ts';
import {
  newsletterNode,
  newsletterSummary,
  newsletterTexts,
  nlDom,
  nlHtml,
  validateNewsletter,
  type NewsletterData,
  type NlNode,
} from './post-newsletter.ts';
import { INVISIBLE_ONLY_MESSAGE, isBlankText, textProblem } from './text-guard.ts';
import { eventState, type PostEvent } from './post-event.ts';
import { eventBoxNode, eventEndNode, evDom, evHtml, type EvNode } from './post-event-box.ts';
// 글 화면(브라우저)이 이 조각과 함께 받는다 — 첫 화면 JS 에 넣지 않으려고
export { postDescription } from './post-description.ts';
import { factsDom, factsHtml, factsNode, type FactRow, type FactsNode } from './post-facts.ts';
import { pointsNode, timelineNode, validateVisuals, visualTexts, type VisualFields } from './post-visuals.ts';
import { conceptSplit, conceptTexts, validateConcept, type ConceptData } from './post-concept.ts';
import { ADM_TEXT, SCHOOL_JOIN, admChangeNode, admDatesNode, admDom, admHtml, admSourceNode, safeSourceUrl, type AdmNode } from './post-admission.ts';

// ── 등록부 ──────────────────────────────────────────────

// 틀 코드 목록(TEMPLATE_CODES · TemplateCode · isTemplateCode)은 posts.ts 에 있다(방문자 조회가 등록부를 끌어오지 않게). 여기서 다시 내보낸다.
export { TEMPLATE_CODES, isTemplateCode, type TemplateCode };

/**
 * 원장님 답에 따라 바뀔 수 있는 두 가지를 켜고 끄는 한 곳(글 자동화 8단계 계획서 Nb3Vx8Qm2Tc6Lr9 3절 질문 1 · 3).
 * - admissionStoryOpen: false = 안 A(센터 입시정보 틀을 닫고 통합 입시정보로 잇는다). 안 C 를 고르면 true — 틀이 다시 열리고 본문만 쓰는 틀이 된다.
 * - noPhotos: 사진 칸을 두지 않는 틀. 지금은 없음 — 원장님 결정(2026-12-09 저녁): 수업 살펴보기(얼굴을 가린 수업 사진) ·
 *   우수 학습노트(이름 · 학교를 가린 노트 사진) 모두 사진을 쓴다. 다시 막으려면 틀 코드를 넣는다. 틀별 도움말 · 필요한 사진 수는 TEMPLATE_PHOTOS.
 *   관리자 입력 화면은 templatePhotos() · templatePhotoHelp() · templateMinPhotos() 로 사진 칸 · 도움말을 정한다(이 값을 화면에 다시 적지 않는다).
 */
export const TEMPLATE_SWITCHES: { readonly admissionStoryOpen: boolean; readonly noPhotos: readonly TemplateCode[] } = {
  admissionStoryOpen: false,
  noPhotos: [],
};

/**
 * 입력 모양: none = 본문을 쓰는 틀(본문 필수. 요점 상자 틀 general_notice · class_look · study_note 의 틀 자료는 틀 코드로 고른다 — validateFacts),
 * pending = 입력 화면 준비 중(글 만들기에서 고를 수 없음), closed = 닫은 틀(고를 수 없음, 안내는 templateClosedText),
 * class_open = 반 목록, newsletter = 소식지(달 · 주차 · 공휴일 · 일정 · 납부 · 소식 카드, 입력 화면 src/lib/admin/editor/newsletter.ts),
 * event_notice = 설명회·간담회 안내 글(일정 1건과 짝, 틀 자료 { topics }, 검증 src/lib/admin/post-event-input.ts),
 * admission_info = 통합 입시정보(분류 · 주제 · 대상 학교 · 일정 · 전형 요점 · 출처, 검증 validateAdmissionInfo)
 */
export type TemplateDataKind = 'none' | 'pending' | 'closed' | 'class_open' | 'newsletter' | 'event_notice' | 'admission_info';

export interface TemplateField {
  key: string;
  label: string;
  required: boolean;
  /** 형식 설명(관리자 화면 도움말 · 문서) */
  format: string;
  /** 글자 수 한도(목록 칸이면 한 줄의 한도) */
  max?: number;
  /** 목록 칸(글자 여러 줄)이면 줄 수 한도 */
  list?: { min: number; max: number };
}

export interface TemplateDef {
  code: TemplateCode;
  /** 틀 이름(설계안 3절) */
  label: string;
  /** 올라가는 영역: notice = 공지사항, story = 센터 이야기, admission = 통합 입시정보 */
  type: PostType;
  /** 글 페이지 분류 자리에 보일 이름. 글에 분류가 없을 때만 쓴다(공지사항은 분류 칸을 비워 둔다). */
  categoryLabel: string | null;
  data: TemplateDataKind;
  /** 자료 칸(반 한 줄의 칸). none · pending 은 빈 목록 */
  fields: readonly TemplateField[];
}

export const SUBJECTS = ['수학', '과학'] as const;
export const DAYS = ['월', '화', '수', '목', '금', '토', '일'] as const;
/**
 * 반 수 한도(입력 화면 · 검증 · ai-write 요청 — supabase/functions/ai-write/request.ts MAX_CLASSES 와 같은 값).
 * 20 → 40(계획서 Mf8Qz3Lk6Rt2Wn9 3절 · P4 — 자료로 만들기 반 표 40줄, 결정 C3 "가": 40개에서 멈추고 안내). 방문자 화면은 표 하나라 줄만 늘어난다.
 */
export const MAX_CLASSES = 40;

/** 학급개설안내 반 한 줄의 칸 */
export const CLASS_FIELDS: readonly TemplateField[] = [
  { key: 'name', label: '반 이름', required: true, format: '글자 40자까지', max: 40 },
  { key: 'subject', label: '과목', required: true, format: '수학 · 과학 가운데 하나' },
  { key: 'grade', label: '대상 학년', required: true, format: '초5 · 중1 · 고1 형식, 범위는 초5~초6' },
  { key: 'days', label: '요일', required: true, format: '월~일 가운데 하나 이상' },
  { key: 'start_time', label: '시작 시간', required: true, format: '17:30 형식(24시간)' },
  { key: 'end_time', label: '끝 시간', required: false, format: '17:30 형식(24시간), 시작 시간보다 늦게' },
  { key: 'start_date', label: '개강일', required: false, format: '날짜(YYYY-MM-DD)' },
  { key: 'desc', label: '한 줄 설명', required: false, format: '글자 60자까지', max: 60 },
];

/**
 * 요점 상자 틀의 한도: 한 줄 60자(필수 한 줄 · 목록 줄마다) · 짧은 칸(대상 · 장소 · 단원) 40자.
 * "더 전할 말"(AI 참고 메모)은 틀 자료(posts.template_data — 방문자가 읽을 수 있는 칸)에 두지 않는다. 학급개설안내와 같이
 * 만들기 걸음의 메모(기기 보관 안 함, 가린 뒤 관리자 전용 기록 post_sources.memo)로만 다루고, 글자 수는 ai-guard.ts AI_INPUT_LIMITS.memo 를 따른다(PR #91 채점 문제 1).
 */
export const FACT_LINE_MAX = 60;
export const FACT_SHORT_MAX = 40;

/** 일반 공지 알림 종류(요점 상자 맨 위 배지) */
export const NOTICE_KINDS = ['휴원', '일정 변경', '행사', '안내', '그 밖'] as const;

/** 일반 공지 틀 자료 칸(GeneralNoticeData 의 열쇠와 같다) */
export const GENERAL_NOTICE_FIELDS: readonly TemplateField[] = [
  { key: 'kind', label: '알림 종류', required: false, format: '휴원 · 일정 변경 · 행사 · 안내 · 그 밖 가운데 하나를 고릅니다. 고르면 글 맨 위 상자에 보입니다' },
  { key: 'start_date', label: '날짜', required: false, format: '달력에서 고릅니다' },
  { key: 'end_date', label: '끝나는 날', required: false, format: '여러 날이면 마지막 날을 고릅니다' },
  { key: 'start_time', label: '시간', required: false, format: '예: 오후 5:30' },
  { key: 'end_time', label: '끝나는 시간', required: false, format: '예: 오후 7:00' },
  { key: 'target', label: '대상', required: false, format: `누구에게 알리는지(예: 초등 전체 반), ${FACT_SHORT_MAX}자까지`, max: FACT_SHORT_MAX },
  { key: 'place', label: '장소', required: false, format: `${FACT_SHORT_MAX}자까지`, max: FACT_SHORT_MAX },
  { key: 'todos', label: '학부모님이 할 일', required: false, format: `한 줄에 하나, 3줄까지(줄마다 ${FACT_LINE_MAX}자)`, max: FACT_LINE_MAX, list: { min: 0, max: 3 } },
];

/**
 * 수업 살펴보기 틀 자료 칸(ClassLookData 의 열쇠와 같다). 얼굴 가리기 계획서 Fm8Kp3Vx7Qr2Lt5 1-H: 필수는 "어떤 수업이었나요?" 한 줄과
 * 사진 1장 이상(사진은 posts.images — TEMPLATE_PHOTOS.minPhotos, 막는 관문은 관리자 화면 몫). 칸 이름은 물음 꼴, format 은 도움말 한 줄.
 * 세 틀 모두 틀 자료는 화면에 보이는 칸만 — 더 전할 말(AI 메모)은 틀 자료가 아니다(FACT_LINE_MAX 주석).
 */
export const CLASS_LOOK_FIELDS: readonly TemplateField[] = [
  { key: 'lesson', label: '어떤 수업이었나요?', required: true, format: `한 줄로 씁니다(예: 분수의 덧셈을 그림으로 익힌 수업), ${FACT_LINE_MAX}자까지`, max: FACT_LINE_MAX },
  { key: 'subject', label: '어떤 과목인가요?', required: false, format: '수학 · 과학 가운데 하나를 누릅니다' },
  { key: 'grade', label: '어느 학년 수업인가요?', required: false, format: '예: 초5, 여러 학년이면 초5~초6' },
  { key: 'activities', label: '수업에서 무엇을 했나요?', required: false, format: `한 줄에 하나, 6줄까지(줄마다 ${FACT_LINE_MAX}자)`, max: FACT_LINE_MAX, list: { min: 0, max: 6 } },
];

/**
 * 우수 학습노트 틀 자료 칸(StudyNoteData 의 열쇠와 같다). 1-H: 필수는 "이 노트의 좋은 점" 한 줄과 사진 1장 이상.
 * 학생 이름 칸은 두지 않는다(동의 칸을 두지 않는 결정, docs/08).
 */
export const STUDY_NOTE_FIELDS: readonly TemplateField[] = [
  { key: 'strength', label: '이 노트의 좋은 점은 무엇인가요?', required: true, format: `한 줄로 씁니다(예: 개념마다 색을 나눠 한눈에 보입니다). 학생 이름 · 학교는 쓰지 않습니다. ${FACT_LINE_MAX}자까지`, max: FACT_LINE_MAX },
  { key: 'subject', label: '어떤 과목인가요?', required: false, format: '수학 · 과학 가운데 하나를 누릅니다' },
  { key: 'unit', label: '어느 단원인가요?', required: false, format: `예: 물질의 상태 변화, ${FACT_SHORT_MAX}자까지`, max: FACT_SHORT_MAX },
  { key: 'practice', label: '집에서 어떻게 따라 해 볼 수 있나요?', required: false, format: `한 줄에 하나, 4줄까지(줄마다 ${FACT_LINE_MAX}자)`, max: FACT_LINE_MAX, list: { min: 0, max: 4 } },
];

/**
 * 입시정보 틀 자료 한도(입시정보 계획서 1-C — 서버 함수 supabase/functions/ai-write/request.ts ADMISSION_LIMITS 와 같은 값).
 * 출처 이름 60자 · 주소 500자(https 만)는 AI 에 보내지 않는 칸이라 여기만 있다.
 */
export const ADMISSION_INFO_LIMITS = {
  topic: 60,
  school: 40,
  schools: 10,
  scheduleLabel: 40,
  scheduleNote: 40,
  schedules: 10,
  point: 60,
  points: 6,
  sourceName: 60,
  sourceUrl: 500,
} as const;

/**
 * 입시정보 틀 자료 칸(AdmissionInfoData 의 열쇠와 같다). 1-C: 필수는 "어떤 내용인가요?"(주제) 한 줄 — 분류는 posts.category(글 칸).
 * 일정 줄은 ADMISSION_SCHEDULE_FIELDS(한 줄의 칸).
 */
export const ADMISSION_INFO_FIELDS: readonly TemplateField[] = [
  { key: 'topic', label: '어떤 내용인가요?', required: true, format: `예: 2027학년도 과학고 자기주도학습전형 정리, ${ADMISSION_INFO_LIMITS.topic}자까지`, max: ADMISSION_INFO_LIMITS.topic },
  { key: 'schools', label: '어느 학교 이야기인가요?', required: false, format: `예: 경기북과학고, 한 칸에 한 학교(${ADMISSION_INFO_LIMITS.school}자까지), ${ADMISSION_INFO_LIMITS.schools}개까지`, max: ADMISSION_INFO_LIMITS.school, list: { min: 0, max: ADMISSION_INFO_LIMITS.schools } },
  { key: 'schedules', label: '일정', required: false, format: `예: 원서 접수 / 4월 1일 ~ 4월 3일, ${ADMISSION_INFO_LIMITS.schedules}줄까지` },
  { key: 'points', label: '꼭 들어갈 요점', required: false, format: `예: 1단계 서류 평가, 2단계 출석 면담, 한 줄에 하나(${ADMISSION_INFO_LIMITS.point}자까지), ${ADMISSION_INFO_LIMITS.points}줄까지`, max: ADMISSION_INFO_LIMITS.point, list: { min: 0, max: ADMISSION_INFO_LIMITS.points } },
  { key: 'source_name', label: '출처', required: false, format: `예: 경기북과학고 2027학년도 입학전형 요강, ${ADMISSION_INFO_LIMITS.sourceName}자까지`, max: ADMISSION_INFO_LIMITS.sourceName },
  { key: 'source_url', label: '출처 주소', required: false, format: 'https:// 로 시작하는 주소만 넣을 수 있습니다' },
];

/** 입시정보 일정 한 줄의 칸. "무엇"이 그 줄의 필수(1-C) */
export const ADMISSION_SCHEDULE_FIELDS: readonly TemplateField[] = [
  { key: 'label', label: '무엇', required: true, format: `예: 원서 접수, ${ADMISSION_INFO_LIMITS.scheduleLabel}자까지`, max: ADMISSION_INFO_LIMITS.scheduleLabel },
  { key: 'start_date', label: '날짜', required: false, format: '달력에서 고릅니다' },
  { key: 'end_date', label: '끝 날', required: false, format: '여러 날이면 마지막 날을 고릅니다' },
  { key: 'time', label: '시간', required: false, format: '17:30 형식(24시간)' },
  { key: 'note', label: '덧붙임', required: false, format: `예: 온라인 접수, ${ADMISSION_INFO_LIMITS.scheduleNote}자까지`, max: ADMISSION_INFO_LIMITS.scheduleNote },
];

export const TEMPLATES: Readonly<Record<TemplateCode, TemplateDef>> = {
  // 소식지: 자료 모양 · 화면은 post-newsletter.ts, 입력 화면은 src/lib/admin/editor/newsletter.ts(4단계-다). 분류 자리 "소식지"(시안 nl-b)
  newsletter: { code: 'newsletter', label: '소식지', type: 'notice', categoryLabel: '소식지', data: 'newsletter', fields: [] },
  class_open: { code: 'class_open', label: '개강반', type: 'notice', categoryLabel: '개강반', data: 'class_open', fields: CLASS_FIELDS },
  // 설명회·간담회·행사: 방문자 화면의 종류 표시는 짝 일정 종류(설명회 · 간담회 · 행사 — posts.ts noticeKind, 원장님 결정 2026-12-14).
  // 분류 자리 이름은 관리자 화면 몫. 자료 모양 · 그리기는 아래 validateEventNotice · postBlocks(일정은 post-event.ts)
  event_notice: { code: 'event_notice', label: '설명회·간담회·행사', type: 'notice', categoryLabel: '설명회·간담회·행사', data: 'event_notice', fields: [] },
  // 일반 공지 · 수업 살펴보기 · 우수 학습노트: 요점 상자 틀(아래 validateFacts · postBlocks). 분류 자리 이름은 계획서 1-C.
  // 센터 이야기 틀 글은 저장할 때 posts.category 에 이 이름을 넣는다(목록 분류 칩 · 카드 · 기본 이미지가 그 값을 쓴다 — 관리자 입력 화면 몫).
  general_notice: { code: 'general_notice', label: '일반 공지', type: 'notice', categoryLabel: '일반 공지', data: 'none', fields: GENERAL_NOTICE_FIELDS },
  result_news: { code: 'result_news', label: '실적 소식', type: 'story', categoryLabel: null, data: 'pending', fields: [] },
  // 입시정보: 안 A 면 닫음(TEMPLATE_SWITCHES.admissionStoryOpen). 분류 이름 "입시정보"는 다시 열 때(안 C)만 쓰인다.
  admission_story: {
    code: 'admission_story',
    label: '입시정보',
    type: 'story',
    categoryLabel: '입시정보',
    data: TEMPLATE_SWITCHES.admissionStoryOpen ? 'none' : 'closed',
    fields: [],
  },
  class_look: { code: 'class_look', label: '수업 살펴보기', type: 'story', categoryLabel: '수업 살펴보기', data: 'none', fields: CLASS_LOOK_FIELDS },
  study_note: { code: 'study_note', label: '학습노트 및 우수일기', type: 'story', categoryLabel: '학습노트 및 우수일기', data: 'none', fields: STUDY_NOTE_FIELDS },
  // 통합 입시정보(입시정보 계획서 1-C · 1-D): 통합 글 · 원장님만. 글의 분류(posts.category — 영재학교 · 과학고 …)가 먼저 보이고, 없을 때만 "입시정보"
  admission_info: { code: 'admission_info', label: '입시정보', type: 'admission', categoryLabel: '입시정보', data: 'admission_info', fields: ADMISSION_INFO_FIELDS },
};

/** 이 영역(공지사항 · 센터 이야기)에서 지금 고를 수 있는 틀: 자료 모양이 정해진 틀만(등록만 한 틀 · 닫은 틀은 뺀다). */
export function templatesFor(type: Post['type']): TemplateDef[] {
  return TEMPLATE_CODES.map((c) => TEMPLATES[c]).filter((t) => t.type === type && templateReady(t.code));
}

/** 준비 중 틀 표시(틀 고르기 버튼) */
export const SOON_TEXT = '준비 중입니다';

/** 닫은 입시정보 틀 안내(틀 고르기 버튼 아래 한 줄 · 저장 막음 안내). 계획서 1-A (2) */
export const ADMISSION_CLOSED_TEXT = '입시정보는 총괄 관리자가 통합으로 씁니다. 센터 이야기 화면에 자동으로 이어집니다.';

/**
 * 이 틀로 지금 글을 쓸 수 있나 — 자료 모양이 정해진 틀만(data 가 'pending' 이면 "준비 중", 'closed' 면 닫음). 틀 없는 글(null)은 쓸 수 있다.
 * 글 만들기 화면 진입 · 기기 보관본 이어 하기 · 저장 · 확인 요청 · 공개(글쓰기 화면 · 확인 대기 화면 포함)가 모두 이 함수 하나로 판정한다.
 */
export function templateReady(template: unknown): boolean {
  if (template === null || template === undefined) return true;
  return isTemplateCode(template) && TEMPLATES[template].data !== 'pending' && TEMPLATES[template].data !== 'closed';
}

/** 닫은 틀이면 틀 고르기 버튼에 보일 안내(SOON_TEXT 대신), 아니면 null */
export function templateClosedText(template: unknown): string | null {
  if (!isTemplateCode(template) || TEMPLATES[template].data !== 'closed') return null;
  return template === 'admission_story' ? ADMISSION_CLOSED_TEXT : `${TEMPLATES[template].label} 틀은 지금 쓰지 않습니다.`;
}

/** 준비 중 · 닫은 틀 글을 저장 · 확인 요청 · 공개하려 할 때의 안내(쓸 수 있으면 null) */
export function templateBlockText(template: unknown): string | null {
  if (templateReady(template)) return null;
  const label = isTemplateCode(template) ? TEMPLATES[template].label : String(template);
  const closed = templateClosedText(template);
  if (closed) return `${label} 틀은 닫혀 있어 저장 · 확인 요청 · 공개할 수 없습니다. ${closed}`;
  return `${label} 틀은 준비 중이라 저장 · 확인 요청 · 공개할 수 없습니다.`;
}

/** 이 틀의 글에 사진 칸(본문 이미지 · 대표 이미지 올리기)을 두는가. 틀 없는 글은 둔다. 켜고 끄기는 TEMPLATE_SWITCHES.noPhotos 한 곳 */
export function templatePhotos(template: unknown): boolean {
  return !isTemplateCode(template) || !TEMPLATE_SWITCHES.noPhotos.includes(template);
}

/**
 * 틀별 사진 규칙(원장님 결정 2026-12-09 저녁 · 얼굴 가리기 계획서 Fm8Kp3Vx7Qr2Lt5 1-H). help = 관리자 사진 칸 도움말,
 * minPhotos = 확인 요청 · 공개 전에 있어야 하는 사진 수, maxPhotos = 넣을 수 있는 사진 수(없으면 한도 없음). 사진은 posts.images 라
 * 틀 자료 검사 validateFacts 는 보지 않는다 — 막는 관문은 관리자 화면 몫(src/lib/admin/template-gate.ts photoGate).
 * 수업 살펴보기 3~12장은 계획서 Kc7Lq2Wx9Tn4Rb8 2-2. 가림 기록 photo_checks 는 관리자 사진 칸이 저장한다(같은 계획서 9절).
 */
export const TEMPLATE_PHOTOS: Readonly<Partial<Record<TemplateCode, { help: string; minPhotos: number; maxPhotos?: number }>>> = {
  general_notice: { help: '학원 · 수업 · 사람이 보이는 사진은 올리지 않습니다.', minPhotos: 0 },
  class_look: { help: '학생 얼굴이 보이지 않게 가린 수업 사진만 올립니다. 총괄 관리자가 공개 전에 확인합니다.', minPhotos: 3, maxPhotos: 12 },
  study_note: { help: '학생 이름 · 학교가 보이지 않게 가린 노트 사진만 올립니다. 총괄 관리자가 공개 전에 확인합니다.', minPhotos: 1 },
  // 입시정보: 지금 입시정보 글과 같이 사진 칸을 두고 도움말만(입시정보 계획서 1-C "사진")
  admission_info: { help: '학원 · 수업 · 사람이 보이는 사진은 올리지 않습니다.', minPhotos: 0 },
};

/**
 * 이 틀의 사진 칸 도움말. 사진 칸이 없거나 도움말이 없으면 null.
 * 2장 이상 있어야 하는 틀(수업 살펴보기 3장)은 필요한 장 수를 맨 앞에 적는다 — [다음]을 누르기 전에 알게(관리자 점검 1218 N3).
 */
export function templatePhotoHelp(template: unknown): string | null {
  if (!isTemplateCode(template) || !templatePhotos(template)) return null;
  const p = TEMPLATE_PHOTOS[template];
  if (!p?.help) return null;
  if (p.minPhotos < 2) return p.help;
  return `사진이 ${p.minPhotos}장 이상 필요합니다${p.maxPhotos ? `(${p.maxPhotos}장까지)` : ''}. ${p.help}`;
}

/** 이 틀의 글에 있어야 하는 사진 수(규칙 없는 틀 · 틀 없는 글은 0) */
export function templateMinPhotos(template: unknown): number {
  return isTemplateCode(template) && templatePhotos(template) ? (TEMPLATE_PHOTOS[template]?.minPhotos ?? 0) : 0;
}

/** 이 틀의 글에 넣을 수 있는 사진 수(한도 없는 틀 · 틀 없는 글은 null) */
export function templateMaxPhotos(template: unknown): number | null {
  return isTemplateCode(template) && templatePhotos(template) ? (TEMPLATE_PHOTOS[template]?.maxPhotos ?? null) : null;
}

/** 글 페이지 분류 자리: 글의 분류, 없으면 틀의 분류 이름 */
export function categoryLabel(post: Pick<Post, 'category' | 'template'>): string | null {
  return post.category ?? (post.template ? TEMPLATES[post.template].categoryLabel : null);
}

// ── 자료 모양 · 검증 ─────────────────────────────────────

export interface ClassRow {
  name: string;
  subject: string;
  grade: string;
  days: string[];
  start_time: string;
  end_time: string;
  start_date: string;
  desc: string;
}

export interface ClassOpenData {
  classes: ClassRow[];
}

export interface TemplateProblem {
  /** 몇 번째(1부터). 자료 전체 문제면 null */
  row: number | null;
  /** 무엇의 몇 번째인지(예: 일정 · 주차 · 소식 카드). 없으면 반 */
  item?: string;
  /** 칸 이름(예: 시작 시간). 자료 전체 문제면 null */
  field: string | null;
  message: string;
}

export type TemplateCheck =
  | { kind: 'plain' }
  | { kind: 'class_open'; ok: true; data: ClassOpenData; problems: [] }
  | { kind: 'class_open'; ok: false; data: null; problems: TemplateProblem[] }
  | { kind: 'newsletter'; ok: true; data: NewsletterData; problems: [] }
  | { kind: 'newsletter'; ok: false; data: null; problems: TemplateProblem[] }
  | { kind: 'admission_info'; ok: true; data: AdmissionInfoData; problems: [] }
  | { kind: 'admission_info'; ok: false; data: null; problems: TemplateProblem[] };

const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const GRADE_ONE = '(?:초[1-6]|중[1-3]|고[1-3])';
const GRADE_RE = new RegExp(`^${GRADE_ONE}(?:~${GRADE_ONE})?$`);
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const GRADE_ORDER = (g: string) => ({ 초: 0, 중: 6, 고: 9 })[g[0] as '초' | '중' | '고'] + Number(g.slice(1));

/**
 * 2027-06-07 → 6월 7일(월). 틀리면 null. 요일은 날짜만으로 셈(시간대와 무관).
 * refYear(글의 공개 연도)와 연도가 다르거나 refYear 가 없으면(공개 전 미리보기) 연도를 붙인다 → 2027년 6월 7일(월).
 * 지난해 날짜가 올해처럼 읽히지 않게 한다(2026-12-07 채점 R10). 오늘 날짜와 비교하지 않는다(빌드 · 대체 주소 · 미리보기가 같은 마크업을 내야 한다).
 */
export function classDate(iso: string, refYear?: number | null): string | null {
  const m = DATE_RE.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  const year = refYear === undefined || refYear === y ? '' : `${y}년 `;
  return `${year}${mo}월 ${d}일(${'일월화수목금토'[date.getUTCDay()]})`;
}

/** 공개 시각(ISO) → 한국 시간 연도. 없거나 틀리면 null. */
export function kstYear(iso: string | null | undefined): number | null {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? null : new Date(ms + 9 * 3600 * 1000).getUTCFullYear();
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function checkClass(raw: unknown, n: number, problems: TemplateProblem[]): ClassRow {
  const add = (field: string, message: string) => problems.push({ row: n, field, message });
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  if (r !== raw) add('반', '반 자료가 객체가 아닙니다.');
  const row: ClassRow = {
    name: str(r.name).trim(),
    subject: str(r.subject).trim(),
    grade: str(r.grade).trim(),
    days: Array.isArray(r.days) ? r.days.filter((d): d is string => typeof d === 'string').map((d) => d.trim()) : [],
    start_time: str(r.start_time).trim(),
    end_time: str(r.end_time).trim(),
    start_date: str(r.start_date).trim(),
    desc: str(r.desc).trim(),
  };
  for (const key of ['name', 'subject', 'grade', 'start_time', 'end_time', 'start_date', 'desc'] as const) {
    if (r[key] !== undefined && r[key] !== null && typeof r[key] !== 'string') add(fieldLabel(key), '글자가 아닙니다.');
  }
  // 보이지 않는 글자만 든 이름(빈 카드) · 글자 방향 제어 문자는 공개 버튼 검사와 같은 함수(text-guard.ts)로 본다.
  const nameProblem = textProblem(row.name, { required: true });
  if (nameProblem) add('반 이름', nameProblem);
  else if (row.name.length > 40) add('반 이름', `40자를 넘습니다(${row.name.length}자).`);
  const descProblem = textProblem(row.desc);
  if (descProblem) add('한 줄 설명', descProblem);
  if (!row.subject) add('과목', '비어 있습니다.');
  else if (!(SUBJECTS as readonly string[]).includes(row.subject)) add('과목', `"${row.subject}" — 수학 · 과학 가운데 하나여야 합니다.`);
  if (!row.grade) add('대상 학년', '비어 있습니다.');
  else if (!GRADE_RE.test(row.grade)) add('대상 학년', `"${row.grade}" — 초5 · 중1 형식, 범위는 초5~초6처럼 씁니다.`);
  else if (row.grade.includes('~')) {
    const [a, b] = row.grade.split('~');
    if (GRADE_ORDER(a) >= GRADE_ORDER(b)) add('대상 학년', `"${row.grade}" — 범위는 낮은 학년~높은 학년 순서로 씁니다.`);
  }
  if (r.days !== undefined && !Array.isArray(r.days)) add('요일', '요일 목록이 아닙니다.');
  else if (Array.isArray(r.days) && r.days.some((d) => typeof d !== 'string')) add('요일', '글자가 아닌 값이 들어 있습니다.');
  if (!row.days.length) add('요일', '하나 이상 고르세요.');
  else {
    const bad = row.days.filter((d) => !(DAYS as readonly string[]).includes(d));
    if (bad.length) add('요일', `"${bad.join(', ')}" — 월~일 가운데에서 고릅니다.`);
    if (new Set(row.days).size !== row.days.length) add('요일', '같은 요일이 두 번 들어 있습니다.');
  }
  if (!row.start_time) add('시작 시간', '비어 있습니다.');
  else if (!TIME_RE.test(row.start_time)) add('시작 시간', `"${row.start_time}" — 17:30 형식(24시간)으로 씁니다.`);
  if (row.end_time) {
    if (!TIME_RE.test(row.end_time)) add('끝 시간', `"${row.end_time}" — 17:30 형식(24시간)으로 씁니다.`);
    else if (TIME_RE.test(row.start_time) && row.end_time <= row.start_time) add('끝 시간', '시작 시간보다 늦어야 합니다.');
  }
  if (row.start_date && !classDate(row.start_date)) add('개강일', `"${row.start_date}" — 날짜가 아닙니다.`);
  if (row.desc.length > 60) add('한 줄 설명', `60자를 넘습니다(${row.desc.length}자).`);
  if (/[\r\n]/.test(row.desc) || /[\r\n]/.test(row.name)) add(/[\r\n]/.test(row.name) ? '반 이름' : '한 줄 설명', '줄바꿈 없이 한 줄로 씁니다.');
  return row;
}

function fieldLabel(key: string): string {
  return CLASS_FIELDS.find((f) => f.key === key)?.label ?? key;
}

export function validateClassOpen(value: unknown): TemplateCheck {
  const problems: TemplateProblem[] = [];
  const whole = (message: string) => problems.push({ row: null, field: null, message });
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    whole('틀 자료가 없습니다. 반을 하나 이상 넣으세요.');
    return { kind: 'class_open', ok: false, data: null, problems };
  }
  const list = (value as Record<string, unknown>).classes;
  if (!Array.isArray(list) || list.length === 0) whole('반을 하나 이상 넣으세요.');
  else if (list.length > MAX_CLASSES) whole(`반은 ${MAX_CLASSES}개까지 넣을 수 있습니다(지금 ${list.length}개).`);
  const classes = Array.isArray(list) ? list.slice(0, MAX_CLASSES).map((c, i) => checkClass(c, i + 1, problems)) : [];
  if (problems.length) return { kind: 'class_open', ok: false, data: null, problems };
  return { kind: 'class_open', ok: true, data: { classes }, problems: [] };
}

/** 설명회·간담회 안내 글 "다루는 내용" 한도 */
export const MAX_TOPICS = 10;
export const TOPIC_MAX = 60;
export const TOPICS_HEADING = '다루는 내용';

export interface EventNoticeData {
  topics: string[];
}

/**
 * 설명회·간담회 안내 글의 틀 자료 { topics: 글자 60자 × 0~10 }. 자료가 없으면(null) 다루는 내용 없음.
 * 일시 · 장소 · 대상 · 종류는 일정 표에만 있어 여기서 보지 않는다.
 */
export function validateEventNotice(value: unknown): { ok: true; data: EventNoticeData; problems: [] } | { ok: false; data: null; problems: TemplateProblem[] } {
  const problems: TemplateProblem[] = [];
  if (value === null || value === undefined) return { ok: true, data: { topics: [] }, problems: [] };
  if (typeof value !== 'object' || Array.isArray(value)) {
    problems.push({ row: null, field: null, message: '틀 자료가 객체가 아닙니다.' });
    return { ok: false, data: null, problems };
  }
  const raw = (value as Record<string, unknown>).topics;
  if (raw === undefined || raw === null) return { ok: true, data: { topics: [] }, problems: [] };
  if (!Array.isArray(raw)) {
    problems.push({ row: null, item: TOPICS_HEADING, field: null, message: '목록이 아닙니다.' });
    return { ok: false, data: null, problems };
  }
  if (raw.length > MAX_TOPICS) problems.push({ row: null, item: TOPICS_HEADING, field: null, message: `${MAX_TOPICS}개까지 넣을 수 있습니다(지금 ${raw.length}개).` });
  const topics = raw.map((v, i) => {
    const add = (message: string) => problems.push({ row: i + 1, item: '내용', field: null, message });
    if (typeof v !== 'string') {
      add('글자가 아닙니다.');
      return '';
    }
    const s = v.trim();
    const bad = textProblem(s, { required: true });
    if (bad) add(bad);
    else if (s.length > TOPIC_MAX) add(`${TOPIC_MAX}자를 넘습니다(${s.length}자).`);
    else if (/[\r\n]/.test(s)) add('줄바꿈 없이 한 줄로 씁니다.');
    return s;
  });
  if (problems.length) return { ok: false, data: null, problems };
  return { ok: true, data: { topics }, problems: [] };
}

// ── 요점 상자 틀: 일반 공지 · 수업 살펴보기 · 우수 학습노트 ──────────

/** 요점 상자 틀 코드 */
export const FACTS_TEMPLATES = ['general_notice', 'class_look', 'study_note'] as const;
export type FactsTemplate = (typeof FACTS_TEMPLATES)[number];

export function isFactsTemplate(v: unknown): v is FactsTemplate {
  return typeof v === 'string' && (FACTS_TEMPLATES as readonly string[]).includes(v);
}

/**
 * 일반 공지 틀 자료. 빈 칸은 빈 글자('')로 둔다(목록은 빈 배열).
 * 모든 칸이 선택(원장님 요구 2026-12-09 "핵심만 넣어도"). kind 는 비우거나 NOTICE_KINDS 가운데 하나. 끝나는 날 · 시간은 날짜 · 시간이 있을 때만.
 */
export interface GeneralNoticeData {
  /** 비어 있으면 배지 없음 */
  kind: (typeof NOTICE_KINDS)[number] | '';
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  target: string;
  place: string;
  todos: string[];
  /** 정리 그림(post-visuals.ts, W-I): 핵심 요점 0~3줄 · 주요 일정 0~10건. 비면 열쇠째 없음 */
  points?: VisualFields['points'];
  timeline?: VisualFields['timeline'];
}

/**
 * 수업 살펴보기 틀 자료. 필수는 lesson(어떤 수업이었나요?)뿐. subject 는 '' 또는 수학 · 과학. grade 는 '' 또는 초5 · 초5~초6 형식(학급개설안내와 같은 검사).
 * 세 틀 모두: 자료에 이 밖의 열쇠(더 전할 말 note · 가림 기록 photo_checks 등)가 와도 검사는 통과시키되 검사 결과(data)에는
 * 옮기지 않는다(버림). 저장할 때는 factsSaveData 로 아는 칸만 남긴다.
 */
export interface ClassLookData {
  lesson: string;
  subject: (typeof SUBJECTS)[number] | '';
  grade: string;
  activities: string[];
  points?: VisualFields['points'];
  timeline?: VisualFields['timeline'];
  /** [참고] 개념(AI 글, post-concept.ts). 모양이 맞을 때만 — 틀리면 열쇠째 버린다(요점 상자는 그대로 그린다) */
  concept?: ConceptData;
}

/** 우수 학습노트 틀 자료. 필수는 strength(이 노트의 좋은 점)뿐. subject 는 '' 또는 수학 · 과학. 모르는 열쇠는 수업 살펴보기와 같이 버린다. */
export interface StudyNoteData {
  strength: string;
  subject: (typeof SUBJECTS)[number] | '';
  unit: string;
  practice: string[];
  points?: VisualFields['points'];
  timeline?: VisualFields['timeline'];
}

type Checked<K extends string, D> = { kind: K; ok: true; data: D; problems: [] } | { kind: K; ok: false; data: null; problems: TemplateProblem[] };
export type GeneralNoticeCheck = Checked<'general_notice', GeneralNoticeData>;
export type ClassLookCheck = Checked<'class_look', ClassLookData>;
export type StudyNoteCheck = Checked<'study_note', StudyNoteData>;
export type FactsCheck = GeneralNoticeCheck | ClassLookCheck | StudyNoteCheck;

type Rec = Record<string, unknown>;

/** 자료 전체: 없으면 빈 객체, 객체가 아니면 null(문제를 적는다) */
function factsRecord(value: unknown, problems: TemplateProblem[]): Rec | null {
  // 자료가 없으면 빈 칸들로 본다(핵심만 넣어도 되게 — 필수 칸이 비면 그 칸 문제로 알린다)
  if (value === null || value === undefined) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    problems.push({ row: null, field: null, message: '틀 자료가 객체가 아닙니다.' });
    return null;
  }
  return value as Rec;
}

/** 한 줄 글자 칸: 글자 아님 · 비어 있음(필수) · 보이지 않는 글자만 · 방향 제어 문자 · 길이 · 줄바꿈 */
function lineField(r: Rec, f: TemplateField, problems: TemplateProblem[]): string {
  const add = (message: string) => problems.push({ row: null, field: f.label, message });
  const v = r[f.key];
  if (v !== undefined && v !== null && typeof v !== 'string') {
    add('글자가 아닙니다.');
    return '';
  }
  const s = str(v).trim();
  const bad = textProblem(s, { required: f.required }) ?? (s !== '' && isBlankText(s) ? INVISIBLE_ONLY_MESSAGE : null);
  if (bad) add(bad);
  else if (f.max !== undefined && s.length > f.max) add(`${f.max}자를 넘습니다(${s.length}자).`);
  else if (/[\r\n]/.test(s)) add('줄바꿈 없이 한 줄로 씁니다.');
  return s;
}

/** 목록 칸(글자 여러 줄): 줄 수 한도 · 줄마다 한 줄 글자 칸과 같은 검사. 문제의 item 은 칸 이름 */
function listField(r: Rec, f: TemplateField, problems: TemplateProblem[]): string[] {
  const lim = f.list ?? { min: 0, max: 0 };
  const whole = (message: string) => problems.push({ row: null, item: f.label, field: null, message });
  const v = r[f.key];
  if (v === undefined || v === null) {
    if (lim.min > 0) whole('하나 이상 넣으세요.');
    return [];
  }
  if (!Array.isArray(v)) {
    whole('목록이 아닙니다.');
    return [];
  }
  if (v.length < lim.min) whole('하나 이상 넣으세요.');
  if (v.length > lim.max) whole(`${lim.max}줄까지 넣을 수 있습니다(지금 ${v.length}줄).`);
  return v.map((x, i) => {
    const add = (message: string) => problems.push({ row: i + 1, item: f.label, field: null, message });
    if (typeof x !== 'string') {
      add('글자가 아닙니다.');
      return '';
    }
    const s = x.trim();
    const bad = textProblem(s, { required: true });
    if (bad) add(bad);
    else if (f.max !== undefined && s.length > f.max) add(`${f.max}자를 넘습니다(${s.length}자).`);
    else if (/[\r\n]/.test(s)) add('줄바꿈 없이 한 줄로 씁니다.');
    return s;
  });
}


function subjectField(r: Rec, f: TemplateField, problems: TemplateProblem[]): (typeof SUBJECTS)[number] | '' {
  const s = lineField(r, f, problems);
  if (s && !(SUBJECTS as readonly string[]).includes(s)) problems.push({ row: null, field: f.label, message: `"${s}" — 수학 · 과학 가운데 하나여야 합니다.` });
  return s as (typeof SUBJECTS)[number] | '';
}

/** 학년 칸(비워 둘 수 있음): 초5 · 초5~초6 */
function gradeField(r: Rec, f: TemplateField, problems: TemplateProblem[]): string {
  const add = (message: string) => problems.push({ row: null, field: f.label, message });
  const g = lineField(r, f, problems);
  if (!g) return g;
  if (!GRADE_RE.test(g)) add(`"${g}" — 초5 · 중1 형식, 범위는 초5~초6처럼 씁니다.`);
  else if (g.includes('~')) {
    const [x, y] = g.split('~');
    if (GRADE_ORDER(x) >= GRADE_ORDER(y)) add(`"${g}" — 범위는 낮은 학년~높은 학년 순서로 씁니다.`);
  }
  return g;
}

const fieldOf = (fields: readonly TemplateField[], key: string): TemplateField => fields.find((f) => f.key === key)!;

/** 일반 공지 틀 자료 검사(계획서 1-A (1)). 모든 칸이 선택이라 자료가 없어도(null) 통과 — 상자 없이 본문만 그린다. */
export function validateGeneralNotice(value: unknown): GeneralNoticeCheck {
  const problems: TemplateProblem[] = [];
  const r = factsRecord(value, problems);
  if (!r) return { kind: 'general_notice', ok: false, data: null, problems };
  const F = (key: string) => fieldOf(GENERAL_NOTICE_FIELDS, key);
  const add = (f: TemplateField, message: string) => problems.push({ row: null, field: f.label, message });
  const kind = lineField(r, F('kind'), problems);
  if (kind && !(NOTICE_KINDS as readonly string[]).includes(kind)) add(F('kind'), `"${kind}" — ${NOTICE_KINDS.join(' · ')} 가운데 하나여야 합니다.`);
  const start_date = lineField(r, F('start_date'), problems);
  const end_date = lineField(r, F('end_date'), problems);
  const start_time = lineField(r, F('start_time'), problems);
  const end_time = lineField(r, F('end_time'), problems);
  const sdOk = Boolean(start_date && classDate(start_date));
  if (start_date && !sdOk) add(F('start_date'), `"${start_date}" — 날짜가 아닙니다.`);
  if (end_date) {
    if (!classDate(end_date)) add(F('end_date'), `"${end_date}" — 날짜가 아닙니다.`);
    else if (!start_date) add(F('end_date'), '날짜를 먼저 넣으세요.');
    else if (sdOk && end_date < start_date) add(F('end_date'), '날짜와 같거나 뒤여야 합니다.');
  }
  if (start_time && !TIME_RE.test(start_time)) add(F('start_time'), `"${start_time}" — 17:30 형식(24시간)으로 씁니다.`);
  if (end_time) {
    if (!TIME_RE.test(end_time)) add(F('end_time'), `"${end_time}" — 17:30 형식(24시간)으로 씁니다.`);
    else if (!start_time) add(F('end_time'), '시간을 먼저 넣으세요.');
    else if (TIME_RE.test(start_time) && end_time <= start_time) add(F('end_time'), '시간보다 늦어야 합니다.');
  }
  const target = lineField(r, F('target'), problems);
  const place = lineField(r, F('place'), problems);
  const todos = listField(r, F('todos'), problems);
  const visuals = validateVisuals(r, problems);
  if (problems.length) return { kind: 'general_notice', ok: false, data: null, problems };
  return {
    kind: 'general_notice',
    ok: true,
    data: { kind: kind as GeneralNoticeData['kind'], start_date, end_date, start_time, end_time, target, place, todos, ...visuals },
    problems: [],
  };
}


/** 수업 살펴보기 틀 자료 검사(얼굴 가리기 계획서 1-H 칸). 모르는 열쇠(note · photo_checks 등)는 보지 않고 결과에서 버린다. */
export function validateClassLook(value: unknown): ClassLookCheck {
  const problems: TemplateProblem[] = [];
  const r = factsRecord(value, problems);
  if (!r) return { kind: 'class_look', ok: false, data: null, problems };
  const F = (key: string) => fieldOf(CLASS_LOOK_FIELDS, key);
  const lesson = lineField(r, F('lesson'), problems);
  const subject = subjectField(r, F('subject'), problems);
  const grade = gradeField(r, F('grade'), problems);
  const activities = listField(r, F('activities'), problems);
  const visuals = validateVisuals(r, problems);
  if (problems.length) return { kind: 'class_look', ok: false, data: null, problems };
  const concept = validateConcept(r.concept);
  return { kind: 'class_look', ok: true, data: { lesson, subject, grade, activities, ...visuals, ...(concept ? { concept } : {}) }, problems: [] };
}

/** 우수 학습노트 틀 자료 검사(1-H 칸). 학생 이름 모양 알림은 입력 화면 몫(이 검사는 막지 않는다). 모르는 열쇠는 결과에서 버린다. */
export function validateStudyNote(value: unknown): StudyNoteCheck {
  const problems: TemplateProblem[] = [];
  const r = factsRecord(value, problems);
  if (!r) return { kind: 'study_note', ok: false, data: null, problems };
  const F = (key: string) => fieldOf(STUDY_NOTE_FIELDS, key);
  const strength = lineField(r, F('strength'), problems);
  const subject = subjectField(r, F('subject'), problems);
  const unit = lineField(r, F('unit'), problems);
  const practice = listField(r, F('practice'), problems);
  const visuals = validateVisuals(r, problems);
  if (problems.length) return { kind: 'study_note', ok: false, data: null, problems };
  return { kind: 'study_note', ok: true, data: { strength, subject, unit, practice, ...visuals }, problems: [] };
}

/**
 * 요점 상자 틀 자료 검사 한 곳(관리자 저장 관문 · 입력 화면 · 그리기가 함께 쓴다). 요점 상자 틀이 아니면 null.
 * validateTemplate(TemplateCheck)에 넣지 않은 까닭: 관리자 저장 관문(src/lib/admin/template-gate.ts)이 TemplateCheck 의 kind 를
 * 모두 막는 데 쓰므로, 입력 칸이 붙기 전(관리자 입력 화면 작업 전)에 넣으면 이 세 틀의 본문만 쓴 글을 공개할 수 없게 된다.
 */
export function validateFacts(template: unknown, value: unknown): FactsCheck | null {
  if (template === 'general_notice') return validateGeneralNotice(value);
  if (template === 'class_look') return validateClassLook(value);
  if (template === 'study_note') return validateStudyNote(value);
  return null;
}

/**
 * 저장할 틀 자료(관리자 저장 길이 posts.template_data 에 넣을 값): 검사를 통과하면 아는 칸만 남긴 자료, 아니면 null.
 * 더 전할 말(note) 같은 화면 밖 칸은 여기서 빠진다 — template_data 는 방문자가 읽을 수 있는 칸이다(PR #91 채점 문제 1).
 * 정리 그림 칸(points · timeline, post-visuals.ts)은 비어 있으면 열쇠째 빠진다(기존 글의 저장 모양 그대로).
 * 넣은 값이 하나도 없으면(모든 칸이 빈 글자 · 빈 목록) null — 본문만 쓴 글은 빈 열쇠 묶음 대신 template_data 를 비운다(재채점 작음 1).
 */
export function factsSaveData(template: unknown, value: unknown): GeneralNoticeData | ClassLookData | StudyNoteData | null {
  const check = validateFacts(template, value);
  if (!check || !check.ok) return null;
  const filled = Object.values(check.data).some((v) => (Array.isArray(v) ? v.length > 0 : v !== ''));
  return filled ? check.data : null;
}

/** 요점 상자 틀 → 자료 칸 목록(입력 화면 · templateTexts) */
export const FACTS_FIELDS: Readonly<Record<FactsTemplate, readonly TemplateField[]>> = {
  general_notice: GENERAL_NOTICE_FIELDS,
  class_look: CLASS_LOOK_FIELDS,
  study_note: STUDY_NOTE_FIELDS,
};

// ── 입시정보 틀(admission_info, 입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-C · 1-D) ─────────

/** 입시정보 일정 한 줄. 빈 칸은 빈 글자(''). 날짜 · 시간은 원장님이 넣는 값이라 AI 에 보내지 않는다(서버 함수가 읽지 않음). */
export interface AdmissionSchedule {
  /** 무엇(그 줄의 필수, 40자) */
  label: string;
  /** 날짜 YYYY-MM-DD(선택) */
  start_date: string;
  /** 끝 날 YYYY-MM-DD(선택, 날짜가 있을 때만 · 날짜와 같거나 뒤). 날짜와 같으면 한 날짜로 그린다 */
  end_date: string;
  /** 시간 17:30(선택) */
  time: string;
  /** 덧붙임(선택, 40자) */
  note: string;
}

/**
 * 입시정보 틀 자료(posts.template_data — 방문자가 읽는 칸). 필수는 topic(어떤 내용인가요?) 하나. 분류는 posts.category.
 * topic 은 AI 제목 · 글의 재료라 화면에 따로 그리지 않는다(1-C). 참고 자료 · 메모는 여기에 두지 않는다.
 */
export interface AdmissionInfoData {
  topic: string;
  schools: string[];
  schedules: AdmissionSchedule[];
  points: string[];
  source_name: string;
  /** https: 주소만(그 밖은 검사에서 막는다) */
  source_url: string;
}

const ADMISSION_SCHEDULE_ITEM = '일정';

function admissionSchedules(r: Rec, problems: TemplateProblem[]): AdmissionSchedule[] {
  const L = ADMISSION_INFO_LIMITS;
  const v = r.schedules;
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) {
    problems.push({ row: null, item: ADMISSION_SCHEDULE_ITEM, field: null, message: '목록이 아닙니다.' });
    return [];
  }
  if (v.length > L.schedules) problems.push({ row: null, item: ADMISSION_SCHEDULE_ITEM, field: null, message: `${L.schedules}줄까지 넣을 수 있습니다(지금 ${v.length}줄).` });
  const F = (key: string) => fieldOf(ADMISSION_SCHEDULE_FIELDS, key);
  return v.map((raw, i) => {
    const row = i + 1;
    const add = (f: TemplateField | null, message: string) => problems.push({ row, item: ADMISSION_SCHEDULE_ITEM, field: f?.label ?? null, message });
    const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Rec) : null;
    if (!o) {
      add(null, '일정 줄이 객체가 아닙니다.');
      return { label: '', start_date: '', end_date: '', time: '', note: '' };
    }
    /** 한 줄 글자 칸(이 일정 줄의 문제로 적는다) */
    const line = (f: TemplateField): string => {
      const x = o[f.key];
      if (x !== undefined && x !== null && typeof x !== 'string') {
        add(f, '글자가 아닙니다.');
        return '';
      }
      const s = str(x).trim();
      const bad = textProblem(s) ?? (s !== '' && isBlankText(s) ? INVISIBLE_ONLY_MESSAGE : null);
      if (bad) add(f, bad);
      else if (f.max !== undefined && s.length > f.max) add(f, `${f.max}자를 넘습니다(${s.length}자).`);
      else if (/[\r\n]/.test(s)) add(f, '줄바꿈 없이 한 줄로 씁니다.');
      return s;
    };
    const label = line(F('label'));
    const start_date = line(F('start_date'));
    const end_date = line(F('end_date'));
    const time = line(F('time'));
    const note = line(F('note'));
    // "무엇"이 빈 줄: 날짜 · 시간 · 덧붙임만 있으면 그 칸을 채우라고 알린다(전부 빈 줄은 저장 때 admissionSaveData 가 버린다)
    if (label === '') add(F('label'), '무엇을 적어 주세요.');
    const sdOk = Boolean(start_date && classDate(start_date));
    if (start_date && !sdOk) add(F('start_date'), `"${start_date}" — 날짜가 아닙니다.`);
    if (end_date) {
      if (!classDate(end_date)) add(F('end_date'), `"${end_date}" — 날짜가 아닙니다.`);
      else if (!start_date) add(F('end_date'), '날짜를 먼저 넣으세요.');
      else if (sdOk && end_date < start_date) add(F('end_date'), '날짜와 같거나 뒤여야 합니다.');
    }
    if (time && !TIME_RE.test(time)) add(F('time'), `"${time}" — 17:30 형식(24시간)으로 씁니다.`);
    return { label, start_date, end_date, time, note };
  });
}

/**
 * 입시정보 틀 자료 검사(입시정보 계획서 1-C · 1-D). 관리자 저장 관문(validateTemplate → template-gate.ts) · 그리기가 함께 쓴다.
 * 맞지 않으면 방문자 화면은 틀 요소를 모두 빼고 본문만 그린다. 입력을 고쳐 쓰지 않고 알린다(자르지 않음).
 * 모르는 열쇠(reference · memo 등)는 보지 않고 결과에서 버린다.
 */
export function validateAdmissionInfo(value: unknown): Checked<'admission_info', AdmissionInfoData> {
  const problems: TemplateProblem[] = [];
  const r = factsRecord(value, problems);
  if (!r) return { kind: 'admission_info', ok: false, data: null, problems };
  const F = (key: string) => fieldOf(ADMISSION_INFO_FIELDS, key);
  const topic = lineField(r, F('topic'), problems);
  const schools = listField(r, F('schools'), problems);
  const schedules = admissionSchedules(r, problems);
  const points = listField(r, F('points'), problems);
  const source_name = lineField(r, F('source_name'), problems);
  const source_url = lineField(r, F('source_url'), problems);
  if (source_url) {
    const add = (message: string) => problems.push({ row: null, field: F('source_url').label, message });
    if (source_url.length > ADMISSION_INFO_LIMITS.sourceUrl) add(`${ADMISSION_INFO_LIMITS.sourceUrl}자를 넘습니다(${source_url.length}자).`);
    else if (!safeSourceUrl(source_url)) add('https:// 로 시작하는 주소만 넣을 수 있습니다.');
    else if (!source_name) add('출처 이름을 먼저 넣으세요.');
  }
  if (problems.length) return { kind: 'admission_info', ok: false, data: null, problems };
  return { kind: 'admission_info', ok: true, data: { topic, schools, schedules, points, source_name, source_url }, problems: [] };
}

/**
 * 저장할 입시정보 틀 자료(관리자 저장 길이 posts.template_data 에 넣을 값). 빈 칸 · 모든 칸이 빈 일정 줄은 먼저 버리고(1-C),
 * 검사를 통과하면 아는 칸만 남긴 자료, 아니면 null. 참고 자료 · 메모 같은 화면 밖 칸은 여기서 빠진다.
 */
export function admissionSaveData(value: unknown): AdmissionInfoData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return validateAdmissionInfo(value).data;
  const r = value as Rec;
  const blank = (x: unknown) => typeof x === 'string' && x.trim() === '';
  const lists = (key: string) => (Array.isArray(r[key]) ? { [key]: (r[key] as unknown[]).filter((x) => !blank(x)) } : {});
  const schedules = Array.isArray(r.schedules)
    ? {
        schedules: (r.schedules as unknown[]).filter(
          (row) => !(row && typeof row === 'object' && !Array.isArray(row) && ADMISSION_SCHEDULE_FIELDS.every((f) => { const x = (row as Rec)[f.key]; return x === undefined || x === null || blank(x); })),
        ),
      }
    : {};
  const check = validateAdmissionInfo({ ...r, ...lists('schools'), ...lists('points'), ...schedules });
  return check.ok ? check.data : null;
}

/**
 * 글의 틀 자료 검사. 틀이 없거나 자료 없는 틀 · 등록만 한 틀이면 plain(본문만).
 * newsletter_month(posts 칸, 소식지 달의 1일)를 주면 소식지 자료의 달과 같은지도 본다(방문자 조회는 이 칸을 받지 않아 보지 않는다).
 */
export function validateTemplate(post: Pick<Post, 'template' | 'template_data'> & { newsletter_month?: string | null }): TemplateCheck {
  if (!post.template) return { kind: 'plain' };
  if (post.template === 'newsletter') {
    const r = validateNewsletter(post.template_data, post.newsletter_month ?? null);
    return r.ok ? { kind: 'newsletter', ok: true, data: r.data, problems: [] } : { kind: 'newsletter', ok: false, data: null, problems: r.problems };
  }
  if (TEMPLATES[post.template].data === 'class_open') return validateClassOpen(post.template_data);
  if (post.template === 'admission_info') return validateAdmissionInfo(post.template_data);
  return { kind: 'plain' };
}

/** 문제 한 줄: "2번째 반 · 시작 시간: …" · "3번째 일정 · 종류: …" · "수강료 납부 · 문구: …" */
export function problemLine(p: TemplateProblem): string {
  const where = [p.row ? `${p.row}번째 ${p.item ?? '반'}` : (p.item ?? ''), p.field ?? ''].filter(Boolean).join(' · ');
  return where ? `${where}: ${p.message}` : p.message;
}

export { newsletterEventCount, newsletterSummary, newsletterTitle } from './post-newsletter.ts';

/**
 * 목록 · RSS · 검색 설명에 쓸 요약. 소식지는 자료에서 만든 문장("송도센터 2027년 5월 소식지 — 주요 일정 7건", AI 없음 — post-newsletter.ts newsletterSummary 한 함수)이 글의 요약 칸보다 앞선다.
 * 그 밖의 글 · 자료가 모양에 맞지 않는 소식지는 글의 요약 칸 그대로(없으면 null → 지금 규칙대로 본문 앞부분).
 */
export function templateSummary(post: Pick<Post, 'template' | 'template_data' | 'summary'>, centerName: string | null): string | null {
  if (post.template === 'newsletter') {
    const r = validateNewsletter(post.template_data);
    if (r.ok) return newsletterSummary(r.data, centerName);
  }
  return post.summary;
}

/** 틀 자료 안의 글자(공개 버튼 자동 검사 · 배포 검사가 함께 본다). 칸 이름 → 글자. 모양이 틀려도 글자 칸은 모두 낸다. */
export function templateTexts(post: Pick<Post, 'template' | 'template_data'>): { label: string; text: string }[] {
  if (post.template === 'newsletter') return newsletterTexts(post.template_data);
  if (post.template === 'event_notice') {
    const list = post.template_data && Array.isArray((post.template_data as Record<string, unknown>).topics)
      ? ((post.template_data as Record<string, unknown>).topics as unknown[])
      : [];
    return [{ label: TOPICS_HEADING, text: list.map(str).filter((s) => s.trim() !== '').join('\n') }];
  }
  if (post.template === 'admission_info') {
    // 입시정보: 화면에 보이는 칸 + 주제(AI 재료 · 공개 전 검사 대상). 출처 주소는 https 검사로 따로 막는다(숫자가 많아 전화번호 검사에 헛걸림).
    // 자료가 없으면 빈 목록. 모양이 틀려도 글자 칸은 모두 낸다.
    if (!post.template_data || typeof post.template_data !== 'object' || Array.isArray(post.template_data)) return [];
    const r = post.template_data as Rec;
    const lines = (v: unknown) => (Array.isArray(v) ? v : []).map(str).filter((s) => s.trim() !== '').join('\n');
    const rows = (Array.isArray(r.schedules) ? r.schedules : []).map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Rec) : {}));
    const col = (...keys: string[]) => rows.map((x) => keys.map((k) => str(x[k])).filter((s) => s.trim() !== '').join(' ')).filter((s) => s !== '').join('\n');
    return [
      { label: '어떤 내용인가요?', text: str(r.topic) },
      { label: '대상 학교', text: lines(r.schools) },
      { label: '일정', text: col('label') },
      { label: '일정 날짜 · 시간', text: col('start_date', 'end_date', 'time') },
      { label: '일정 덧붙임', text: col('note') },
      { label: '전형 요점', text: lines(r.points) },
      { label: '출처', text: str(r.source_name) },
    ];
  }
  if (isFactsTemplate(post.template)) {
    // 요점 상자 틀: 칸 이름 → 글자(목록 칸은 줄마다 한 줄). 날짜 · 시간 칸도 글자라 함께 본다(대괄호 · 보이지 않는 글자).
    // 자료가 없으면(본문만 쓴 글) 빈 목록. 자료가 있으면 모양이 틀려도 칸은 모두 낸다.
    if (!post.template_data || typeof post.template_data !== 'object' || Array.isArray(post.template_data)) return [];
    const r = post.template_data as Rec;
    return [
      ...FACTS_FIELDS[post.template].map((f) => ({
        label: f.label,
        text: f.list ? (Array.isArray(r[f.key]) ? (r[f.key] as unknown[]) : []).map(str).filter((s) => s.trim() !== '').join('\n') : str(r[f.key]),
      })),
      // 정리 그림(핵심 요점 · 주요 일정): 열쇠가 있을 때만 칸을 더한다
      ...visualTexts(r),
      // [참고] 개념(수업 살펴보기 AI 글, post-concept.ts): 열쇠가 있을 때만
      ...(post.template === 'class_look' && r.concept !== undefined ? conceptTexts(r.concept) : []),
    ];
  }
  if (!post.template || TEMPLATES[post.template].data !== 'class_open') return [];
  const list = post.template_data && Array.isArray((post.template_data as Record<string, unknown>).classes)
    ? ((post.template_data as Record<string, unknown>).classes as unknown[])
    : [];
  const rows = list.map((c) => (c && typeof c === 'object' ? (c as Record<string, unknown>) : {}));
  const join = (key: string) => rows.map((r) => str(r[key])).filter((s) => s.trim() !== '').join('\n');
  return [
    { label: '반 이름', text: join('name') },
    { label: '반 한 줄 설명', text: join('desc') },
    { label: '반 과목 · 학년', text: [join('subject'), join('grade')].filter(Boolean).join('\n') },
  ];
}

// ── 그리기: 자료 → 블록 목록 ──────────────────────────────

/** 틀 요소: 진단 테스트 예약 상자(시안 class-open). 링크는 지금 사이트의 예약 길(reserveHref). */
export type CtaBlock = { t: 'cta'; title: string; text: string; label: string; href: string };
/** 틀 요소: 반 정보 표 — 본문 표(post-body.ts tableHtml/tableDom)와 같은 마크업에 class 하나(post-table--classes)만 더한다. */
export type ClassesBlock = { t: 'classes'; table: Extract<Block, { t: 'table' }> };
/** 틀 요소: 소식지(한눈에 · 달력 · 주차별 일정 · 소식 카드) — 마크업 나무 하나(post-newsletter.ts)를 두 출력이 같은 마크업으로 낸다. */
export type NewsletterBlock = { t: 'newsletter'; node: NlNode };
/** 틀 요소: 설명회·간담회 일정 상자 · 맨 아래 일정 목록 링크(post-event.ts 마크업 나무) */
export type EventBlock = { t: 'event'; node: EvNode };
/** 틀 요소: 요점 상자(일반 공지 · 수업 살펴보기 · 우수 학습노트, post-facts.ts 마크업 나무) */
export type FactsBlock = { t: 'facts'; node: FactsNode };
/** 틀 요소: 입시정보 일정 카드 · 바뀔 수 있음 안내 줄 · 출처 줄(post-admission.ts 마크업 나무) */
export type AdmissionBlock = { t: 'admission'; node: AdmNode };
export type PostBlock = Block | CtaBlock | ClassesBlock | NewsletterBlock | EventBlock | FactsBlock | AdmissionBlock;

/** 입시정보 요점 상자에 더하는 class(학교 이름을 낱말 중간에서 끊지 않음 — CSS 는 HubPostPage.astro) */
export const ADMISSION_FACTS_CLASS = 'post-adm-facts';

/** 요점 상자 틀의 상자 제목 · 목록 소제목 · 줄 이름(방문자 화면 글자. 입력 칸 이름은 물음 꼴이라 화면 글자와 따로 둔다) */
export const FACTS_TEXT = {
  general_notice: { box: '알림 한눈에', todos: '확인해 주세요' },
  class_look: { box: '수업 한눈에', activities: '수업에서 한 일' },
  study_note: { box: '학습노트 한눈에', practice: '집에서 따라 해 보기' },
  rows: { date: '날짜', time: '시간', target: '대상', place: '장소', subject: '과목', grade: '대상', lesson: '수업', unit: '단원', strength: '좋은 점' },
} as const;

export const CLASS_TABLE_CLASS = 'post-table--classes';

export const CLASS_HEAD = ['반', '과목 · 대상', '요일', '시간', '개강일'] as const;
export const CLASS_HEADING = '개설 반';
export const RESERVE_CTA = {
  title: '진단 테스트 예약',
  text: '반을 정하기 전에 지금 수준을 먼저 확인해 보시면 좋습니다. 회원가입 없이도 예약하실 수 있습니다.',
  label: '진단 테스트 예약',
} as const;
/** 센터 이야기(수업 살펴보기 · 학습노트)의 예약 상자 글 — 글이 해요체라 상자도 같은 말투로(docs/19-tone-and-voice.md) */
export const RESERVE_CTA_STORY = {
  ...RESERVE_CTA,
  text: '반을 정하기 전에 지금 수준을 먼저 확인해 보시면 좋아요. 회원가입 없이도 예약하실 수 있어요.',
} as const;

const t = (v: string): Inline[] => (v ? [{ t: 'text', v }] : []);

/** 반 목록 → 본문 표 블록(post-body.ts 표, 휴대폰은 반마다 카드). 첫 칸: 반 이름(굵게) + 줄바꿈 + 한 줄 설명. */
export function classTable(data: ClassOpenData, refYear: number | null = null): Extract<Block, { t: 'table' }> {
  return {
    t: 'table',
    head: CLASS_HEAD.map((x) => t(x)),
    rows: data.classes.map((c) => [
      c.desc ? [{ t: 'strong', c: t(c.name) }, { t: 'br' }, ...t(c.desc)] : [{ t: 'strong', c: t(c.name) }],
      t(`${c.subject} · ${c.grade}`),
      t(c.days.join(' · ')),
      t(c.end_time ? `${c.start_time}–${c.end_time}` : c.start_time),
      t(c.start_date ? (classDate(c.start_date, refYear) ?? '') : ''),
    ]),
  };
}

export interface RenderInput {
  /** 글 갈래. 센터 이야기(story)는 본문 그림 줄 중 사진 칸(images)에 없는 주소를 그리지 않는다(아래 postBlocks) */
  type?: Post['type'];
  /** 글 분류(센터 이야기). 학습노트 및 우수일기는 사진을 저절로 묶지 않는다(bundleMode) */
  category?: Post['category'];
  template: Post['template'];
  template_data: Post['template_data'];
  body: string | null | undefined;
  images?: readonly PostImage[];
  /** 공개 시각 — 개강일 연도 표시 기준(classDate). 없으면(공개 전) 연도를 붙인다 */
  published_at?: string | null;
  /** 설명회·간담회 안내 글의 짝 일정(post-event.ts). 없으면(못 읽음) 일정 상자 없이 본문 · 다루는 내용만 */
  event?: PostEvent | null;
}

export interface RenderOptions {
  /** 진단 테스트 예약 주소(지금 글 페이지의 예약 링크와 같은 값) */
  reserveHref: string;
  /** 센터 이름(소식지 "○월 소식" 위 작은 글자). 통합 글이면 null */
  centerName?: string | null;
  /** 센터 화면에 그리면 그 센터 id — 마감 · 끝난 일정의 "다른 일정" 링크가 그 센터 공지사항으로 간다(post-event.ts eventsListLink) */
  evCenter?: string | null;
  /** 일정 상태 판정 시각(ms). 기본 지금. 빌드는 빌드 시각으로 그리고, 정적 페이지가 브라우저에서 다시 판정한다 */
  now?: number;
}

export interface Rendered {
  blocks: PostBlock[];
  /** 본문에 놓이지 않은 본문 이미지(본문 아래에 붙음) */
  gallery: PostImage[];
  /**
   * 사진 칸 · 첨부 파일 뒤(글 끝, 이전 · 다음 글 위)에 그리는 틀 요소. 지금은 사진이 있는 수업 살펴보기 · 우수 학습노트의
   * 진단 테스트 예약 상자만(사진을 다 본 뒤 한 번 — PR #91 채점 문제 2). 대부분의 글은 빈 목록.
   */
  tail: PostBlock[];
  /** 틀이 예약 상자를 그렸으면 true(글 아래 기본 예약 한 줄은 숨긴다) */
  cta: boolean;
  check: TemplateCheck;
}

/** 글 한 건 → 블록 목록. 세 그리기 길(빌드 · 임시 주소 · 미리보기)이 모두 이 함수를 거친다. */
export function postBlocks(post: RenderInput, options: RenderOptions): Rendered {
  const images = post.images ?? [];
  const mode = bundleMode(post);
  const parsed = parseBody(post.body, images, { joinLines: mode === 'all' });
  const { placed } = parsed;
  // 센터 이야기 글: 본문 그림 줄 `![설명](주소)`은 이 글 사진 칸(images)에 있는 주소만 그린다 — 사진 칸은 관리자 화면에서 얼굴 가리기를
  // 거친 사진만 받는다(src/lib/admin/template-gate.ts photoGate). 관리자 화면을 거치지 않고 들어온 글의 바깥 그림이 보이지 않게(PR #159 X1).
  // 사진 묶음(계획서 Kc7Lq2Wx9Tn4Rb8 8절)은 센터 이야기 글만(bundleMode): 묶음 안의 장도 한 장씩 같은 규칙으로 거른다(post-body.ts keepImages).
  // 공지사항 · 입시정보 글은 지금대로 — 이어진 사진 줄도 한 장씩(unbundle, 옛 글 마크업 그대로).
  const blocks = mode !== 'none' ? keepImages(parsed.blocks, (src) => images.some((img) => img.url === src)) : unbundle(parsed.blocks);
  const gallery = remainingImages(images, placed);
  const check = validateTemplate(post);
  // [참고] 개념 상자(수업 살펴보기만, post-concept.ts): 본문의 [참고] 부분을 떼어 상자로, AI 글의 template_data.concept 도 같은 상자로.
  // 상자는 본문 · "수업에서 한 일" 목록 뒤(예약 상자 앞)에 놓는다. 다른 글 종류는 본문 그대로.
  const concept = conceptMode(post) ? conceptSplit(blocks, post.template_data) : null;
  const body = concept ? concept.rest : blocks;
  const boxes: PostBlock[] = concept ? concept.nodes.map((node) => ({ t: 'facts', node })) : [];
  if (check.kind === 'newsletter' && check.ok) {
    return { blocks: [...blocks, { t: 'newsletter', node: newsletterNode(check.data, options.centerName ?? null) }], gallery, tail: [], cta: false, check };
  }
  if (post.template === 'event_notice') return { ...eventBlocks(blocks, post, options), gallery, tail: [], check };
  if (isFactsTemplate(post.template)) return { ...factsBlocks(body, post, options, gallery.length > 0, boxes), gallery, check };
  if (check.kind === 'admission_info') return { ...admissionBlocks(blocks, check, post, options, gallery.length > 0), gallery, check };
  if (check.kind !== 'class_open' || !check.ok) return { blocks: [...body, ...boxes], gallery, tail: [], cta: false, check };
  const out: PostBlock[] = [
    ...blocks,
    { t: 'h', level: 2, c: t(CLASS_HEADING) },
    { t: 'classes', table: classTable(check.data, kstYear(post.published_at)) },
    { t: 'cta', ...RESERVE_CTA, href: options.reserveHref },
  ];
  return { blocks: out, gallery, tail: [], cta: true, check };
}

/**
 * 설명회·간담회 안내 글: [일정 상자] + 본문 + [다루는 내용] + [마감 · 끝난 일정이면 일정 목록 링크](시안 event-open · event-past).
 * 일정이 없으면(못 읽음) 일정 상자 · 아래 칸 없이 본문과 다루는 내용만(아래 기본 예약 한 줄이 보인다). 다루는 내용 자료가 틀리면 그 목록만 뺀다.
 */
function eventBlocks(body: Block[], post: RenderInput, options: RenderOptions): { blocks: PostBlock[]; cta: boolean } {
  const topics = validateEventNotice(post.template_data);
  const list: PostBlock[] = topics.ok && topics.data.topics.length
    ? [{ t: 'h', level: 2, c: t(TOPICS_HEADING) }, { t: 'list', ordered: false, items: topics.data.topics.map((x) => t(x)) }]
    : [];
  const e = post.event;
  if (!e) return { blocks: [...body, ...list], cta: false };
  const state = eventState(e, options.now ?? Date.now());
  const end = eventEndNode(state, options.evCenter ?? null);
  return {
    blocks: [{ t: 'event', node: eventBoxNode(e, state, false, options.evCenter ?? null) }, ...body, ...list, ...(end ? [{ t: 'event' as const, node: end }] : [])],
    cta: true,
  };
}

/** 일반 공지 날짜 줄: 6월 7일(월) ~ 6월 9일(수). 같은 날이면 하나. 연도 규칙은 classDate(공개 연도와 다르면 연도) */
export function noticeDateText(d: Pick<GeneralNoticeData, 'start_date' | 'end_date'>, refYear: number | null = null): string {
  const a = d.start_date ? (classDate(d.start_date, refYear) ?? '') : '';
  const b = d.end_date && d.end_date !== d.start_date ? (classDate(d.end_date, refYear) ?? '') : '';
  return a && b ? `${a} ~ ${b}` : a;
}

/** 일반 공지 시간 줄: 17:30–19:00 (끝 시간이 없으면 17:30) */
export function noticeTimeText(d: Pick<GeneralNoticeData, 'start_time' | 'end_time'>): string {
  return d.start_time && d.end_time ? `${d.start_time}–${d.end_time}` : d.start_time;
}

/** 요점 상자 틀 자료 → 요점 상자(줄 순서 고정, 빈 값 줄은 post-facts.ts 가 뺀다) */
export function factsBox(check: Extract<FactsCheck, { ok: true }>, refYear: number | null = null): { title: string; badge: string | null; rows: FactRow[] } {
  const R = FACTS_TEXT.rows;
  if (check.kind === 'general_notice') {
    const d = check.data;
    return {
      title: FACTS_TEXT.general_notice.box,
      badge: d.kind || null,
      rows: [
        { label: R.date, value: noticeDateText(d, refYear) },
        { label: R.time, value: noticeTimeText(d) },
        { label: R.target, value: d.target },
        { label: R.place, value: d.place },
      ],
    };
  }
  if (check.kind === 'class_look') {
    const d = check.data;
    return {
      title: FACTS_TEXT.class_look.box,
      badge: null,
      rows: [
        { label: R.subject, value: d.subject },
        { label: R.grade, value: d.grade },
        { label: R.lesson, value: d.lesson },
      ],
    };
  }
  const d = check.data;
  return {
    title: FACTS_TEXT.study_note.box,
    badge: null,
    rows: [
      { label: R.subject, value: d.subject },
      { label: R.unit, value: d.unit },
      { label: R.strength, value: d.strength },
    ],
  };
}

/** 소제목 + 목록(줄이 없으면 둘 다 빼기) */
function listSection(heading: string, items: readonly string[], ordered: boolean): PostBlock[] {
  return items.length ? [{ t: 'h', level: 2, c: t(heading) }, { t: 'list', ordered, items: items.map((x) => t(x)) }] : [];
}

/**
 * 요점 상자 틀(계획서 1-A 화면 순서 · 얼굴 가리기 계획서 1-H 칸):
 *   일반 공지     [요점 상자(배지 = 알림 종류)] + 본문 + [확인해 주세요] — 예약 상자 없음(글 아래 기본 예약 한 줄)
 *   수업 살펴보기 [요점 상자(과목 · 대상 · 수업)] + 본문 + [수업에서 한 일(번호)] + (사진) + [진단 테스트 예약 상자]
 *   우수 학습노트 [요점 상자(과목 · 단원 · 좋은 점)] + 본문 + [집에서 따라 해 보기(번호)] + (사진) + [진단 테스트 예약 상자]
 * 세 틀 모두 요점 상자 바로 뒤 · 본문 앞에 정리 그림(post-visuals.ts W-I): [핵심 요점(points)] → [주요 일정 띠(timeline)]. 비면 상자째 뺀다.
 * 예약 상자는 한 번만: 본문 아래 사진이 있으면 사진 칸 · 첨부 뒤(tail, 글 끝), 없으면 본문 끝.
 * 빈 칸은 줄째 · 목록째 그리지 않는다. 사진은 세 틀 모두 지금처럼 본문 아래 사진 칸(사진 묶음은 M4 몫).
 * 자료가 없거나 모양이 틀리면 본문만(화면을 깨뜨리지 않음).
 */
function factsBlocks(body: Block[], post: RenderInput, options: RenderOptions, hasGallery: boolean, boxes: PostBlock[] = []): { blocks: PostBlock[]; tail: PostBlock[]; cta: boolean } {
  const check = validateFacts(post.template, post.template_data);
  if (!check || !check.ok) return { blocks: [...body, ...boxes], tail: [], cta: false };
  // 빈 칸은 줄을 빼고, 줄도 배지도 없으면 상자 자체를 뺀다(빈 상자 없음)
  const refYear = kstYear(post.published_at);
  const box = factsBox(check, refYear);
  const facts: PostBlock[] = box.badge || box.rows.some((r) => r.value.trim() !== '') ? [{ t: 'facts', node: factsNode(box) }] : [];
  for (const node of [pointsNode(check.data.points), timelineNode(check.data.timeline, (iso) => classDate(iso, refYear))]) if (node) facts.push({ t: 'facts', node });
  if (check.kind === 'general_notice') {
    return { blocks: [...facts, ...body, ...listSection(FACTS_TEXT.general_notice.todos, check.data.todos, false)], tail: [], cta: false };
  }
  const cta: PostBlock = { t: 'cta', ...RESERVE_CTA_STORY, href: options.reserveHref };
  const list = check.kind === 'class_look'
    ? listSection(FACTS_TEXT.class_look.activities, check.data.activities, true)
    : listSection(FACTS_TEXT.study_note.practice, check.data.practice, true);
  return hasGallery
    ? { blocks: [...facts, ...body, ...list, ...boxes], tail: [cta], cta: true }
    : { blocks: [...facts, ...body, ...list, ...boxes, cta], tail: [], cta: true };
}

/** 입시정보 일정 카드의 날짜 · 시간 줄: "4월 1일(수) ~ 4월 3일(금) · 09:00". 끝 날이 날짜와 같으면 한 날짜. 둘 다 없으면 빈 글자 */
export function admissionWhenText(s: Pick<AdmissionSchedule, 'start_date' | 'end_date' | 'time'>, refYear: number | null = null): string {
  return [noticeDateText(s, refYear), s.time].filter((x) => x !== '').join(' · ');
}

/**
 * 입시정보(입시정보 계획서 1-D 순서):
 *   [요점 상자: 대상 학교] → [주요 일정 소제목 + 카드 + 바뀔 수 있음 안내 줄] → 본문(AI 소제목 단락) → [전형 한눈에] → [출처 줄] → [예약 상자]
 * 빈 칸은 그 요소째 빼고(학교 0개 → 상자 없음, 일정 0줄 → 소제목 · 카드 · 안내 줄 없음, 요점 0줄 → 소제목 · 목록 없음, 출처 이름 없음 → 출처 줄 없음),
 * 자료가 틀리면 본문만(아래 기본 예약 한 줄이 보인다). 예약 상자는 한 번만: 본문 아래 사진이 있으면 사진 뒤(tail).
 */
function admissionBlocks(
  body: Block[],
  check: Extract<TemplateCheck, { kind: 'admission_info' }>,
  post: RenderInput,
  options: RenderOptions,
  hasGallery: boolean,
): { blocks: PostBlock[]; tail: PostBlock[]; cta: boolean } {
  if (!check.ok) return { blocks: body, tail: [], cta: false };
  const d = check.data;
  const refYear = kstYear(post.published_at);
  const out: PostBlock[] = [];
  if (d.schools.length) {
    const box = factsNode({ title: ADM_TEXT.box, badge: null, rows: [{ label: ADM_TEXT.schools, value: d.schools.join(SCHOOL_JOIN) }] });
    out.push({ t: 'facts', node: { ...box, attrs: { ...box.attrs, class: `${box.attrs?.class ?? ''} ${ADMISSION_FACTS_CLASS}`.trim() } } });
  }
  const dates = admDatesNode(d.schedules.map((s) => ({ label: s.label, when: admissionWhenText(s, refYear), note: s.note })));
  if (dates) out.push({ t: 'h', level: 2, c: t(ADM_TEXT.dates) }, { t: 'admission', node: dates }, { t: 'admission', node: admChangeNode() });
  out.push(...body, ...listSection(ADM_TEXT.points, d.points, false));
  const source = admSourceNode(d.source_name, d.source_url);
  if (source) out.push({ t: 'admission', node: source });
  const cta: PostBlock = { t: 'cta', ...RESERVE_CTA, href: options.reserveHref };
  return hasGallery ? { blocks: out, tail: [cta], cta: true } : { blocks: [...out, cta], tail: [], cta: true };
}

/**
 * 사진 묶음 범위(총괄 결정 2026-12-16, PR #163 재작업 — docs/05 "사진 묶음" 표):
 * - all: 센터 이야기(수업 살펴보기 · 센터 이모저모 · 틀 없는 글 · W-HUB 글) — [이미지 2 3] 한 줄 · 이어진 사진 줄 · 본문 아래 2장 이상을 묶는다.
 * - explicit: 학습노트 및 우수일기(틀 study_note 또는 그 분류) — 손글씨 공책은 크게 보여야 읽히므로 저절로 묶지 않는다.
 *   글 쓴 사람이 [이미지 2 3] 한 줄 꼴을 직접 쓴 때만 묶고, 이어진 줄 · 본문 아래 사진은 지금처럼 한 장씩 전체 폭 + 설명 글자.
 * - none: 공지사항 · 입시정보(안내 그림은 글자가 많아 자르지 않는다) — 묶음 없이 지금처럼 한 장씩.
 */
/** [참고] 상자를 그리는 글: 수업 살펴보기(틀 class_look, 또는 틀 없는 센터 이야기의 분류 "수업 살펴보기") */
export function conceptMode(post: Pick<RenderInput, 'type' | 'template' | 'category'>): boolean {
  return post.template === 'class_look' || (post.type === 'story' && post.category === TEMPLATES.class_look.categoryLabel);
}

export type BundleMode = 'none' | 'explicit' | 'all';

export function bundleMode(post: Pick<RenderInput, 'type' | 'template' | 'category'>): BundleMode {
  if (post.type !== 'story') return 'none';
  return post.template === 'study_note' || post.category === TEMPLATES.study_note.categoryLabel ? 'explicit' : 'all';
}

// ── 출력 1: HTML 문자열(빌드) ─────────────────────────────

function ctaHtml(b: CtaBlock): string {
  return (
    `<div class="post-cta-box"><div class="post-cta-box__text"><p class="post-cta-box__t">${escapeHtml(b.title)}</p>` +
    `<p class="post-cta-box__d">${escapeHtml(b.text)}</p></div>` +
    `<a class="post-cta-box__btn" href="${escapeHtml(b.href)}">${escapeHtml(b.label)}</a></div>`
  );
}

export function postBlocksToHtml(blocks: readonly PostBlock[]): string {
  return blocks
    .map((b) =>
      b.t === 'cta'
        ? ctaHtml(b)
        : b.t === 'event'
          ? evHtml(b.node)
        : b.t === 'facts'
          ? factsHtml(b.node)
        : b.t === 'admission'
          ? admHtml(b.node)
        : b.t === 'newsletter'
          ? nlHtml(b.node)
          : b.t === 'classes'
          ? tableHtml(b.table).replace('<table class="post-table"', `<table class="post-table ${CLASS_TABLE_CLASS}"`)
          : blocksToHtml([b]),
    )
    .join('\n');
}

/** 빌드 시 정적 페이지용: 본문(틀 요소 포함) HTML + 본문 아래 이미지 + 글 끝 틀 요소(tail) + 예약 상자를 그렸는지 */
export function postToHtml(post: RenderInput, options: RenderOptions): { body: string; gallery: string; tail: string; cta: boolean; check: TemplateCheck } {
  const r = postBlocks(post, options);
  return {
    body: postBlocksToHtml(r.blocks),
    gallery: galleryHtml(r.gallery, bundleMode(post) === 'all'),
    tail: postBlocksToHtml(r.tail),
    cta: r.cta,
    check: r.check,
  };
}

// ── 출력 2: DOM(브라우저, textContent 만) ─────────────────

function ctaDom(doc: Document, b: CtaBlock): HTMLElement {
  const el = (tag: string, cls: string, text?: string) => {
    const e = doc.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const box = el('div', 'post-cta-box');
  const text = el('div', 'post-cta-box__text');
  text.append(el('p', 'post-cta-box__t', b.title), el('p', 'post-cta-box__d', b.text));
  // 예약 행동 단추는 → 없음(화면 통일 점검 2026-12-19 A-2 — → 는 다른 쪽으로 넘어가는 더 보기 단추만)
  const a = el('a', 'post-cta-box__btn', b.label) as HTMLAnchorElement;
  a.setAttribute('href', b.href);
  box.append(text, a);
  return box;
}

export function postBlocksDom(doc: Document, blocks: readonly PostBlock[]): HTMLElement[] {
  return blocks.map((b) => {
    if (b.t === 'cta') return ctaDom(doc, b);
    if (b.t === 'event') return evDom(doc, b.node) as HTMLElement;
    if (b.t === 'facts') return factsDom(doc, b.node);
    if (b.t === 'admission') return admDom(doc, b.node);
    if (b.t === 'newsletter') return nlDom(doc, b.node);
    if (b.t === 'classes') {
      const table = tableDom(doc, b.table);
      table.setAttribute('class', `post-table ${CLASS_TABLE_CLASS}`);
      return table;
    }
    return blocksDom(doc, [b])[0];
  });
}

/** 임시 주소 · 미리보기: 본문(body) · 본문 아래 이미지(gallery) · 글 끝 틀 요소(tail) 칸을 채운다. */
export function renderPost(body: HTMLElement, gallery: HTMLElement | null, post: RenderInput, options: RenderOptions, tail: HTMLElement | null = null): Rendered {
  const doc = body.ownerDocument;
  const r = postBlocks(post, options);
  body.replaceChildren(...postBlocksDom(doc, r.blocks));
  gallery?.replaceChildren(...galleryDom(doc, r.gallery, bundleMode(post) === 'all'));
  tail?.replaceChildren(...postBlocksDom(doc, r.tail));
  return r;
}

/**
 * 글 만들기(/admin/write/) — 설계안 s6Vq3Tn8Bh2Kd9M 6절 운영실 화면, 시안 post-tools op-1 ~ op-5.
 * 네 걸음: 틀 고르기 → 주요 정보 → 미리보기(고치기) → 확인 요청. AI 를 붙인 틀(../ai-write.ts AI_TEMPLATES — 지금 학급개설안내)은
 * 주요 정보와 미리보기 사이에 "만들기" 걸음이 더해져 다섯 걸음이다(글 자동화 7단계 W4, 계획서 Ai7Nq4Wd9Kx2Lm6 1-B · 1-F).
 *
 * - 걸음은 stepsFor(역할, 틀) 목록 하나가 정한다(걸음 표시 · 앞뒤 이동 · 기기 보관본의 step).
 * - 만들기 걸음(drawMake): "더 전할 말" 메모 → [AI 로 글 만들기] → 서버 함수 ai-write 가 제목 · 요약 · 안내 문장을 돌려준다 →
 *   [이 글 쓰기]로 제목 · 요약 · 본문 칸에 넣고 미리보기로. 반 이름 · 학년 · 요일 · 시간 · 개강일은 AI 에게 보내지 않고 반 표가 그린다.
 *   자동 검사에 걸리면 걸린 문장 · 이유와 [고칠 점 적고 다시 만들기](글 하나에 3번까지) · [직접 고쳐 쓰기]. 실패(꺼짐 · 키 · 결제 · 한도 ·
 *   느린 응답 · 차단)는 계획서 1-F 문구와 [직접 쓰기로 계속](2걸음 본문 칸) — 지금까지의 직접 쓰는 길이 그대로 남는다.
 *   메모는 이 기기에 자동 보관하지 않는다(화면을 닫으면 사라진다). AI 문장을 쓴 글은 저장할 때 post_sources 에 가린 입력 · 메모 · AI 문장 ·
 *   기록 번호를 함께 쓴다(원장님 확인 화면의 "AI 가 쓴 글"). 운영실은 임시저장 글에만 쓸 수 있어(RLS) 확인 요청 전에 임시저장 → 기록 → 요청 순서다.
 * - 틀(src/lib/post-template.ts 등록부)이 영역(공지사항 · 센터 이야기)을 정한다. 자료 모양이 정해지지 않은 틀(설명회·간담회 ·
 *   실적 소식)은 보이되 누를 수 없고 "준비 중입니다"를 붙인다.
 * - 소식지(4단계-다): 2걸음이 소식지 입력(../editor/newsletter.ts — 달 · 공휴일 자동 · 주차 · 일정 · 납부 · 소식 카드). 제목 · 요약은 자료에서
 *   만든다(newsletterTitle · newsletterSummary, 입력 칸 없음). 저장할 때 newsletter_month(그 달 1일)를 함께 보낸다. 같은 센터 · 같은 달 소식지가
 *   이미 있으면(DB 유일 색인 posts_newsletter_month_uq) 새로 만들지 않고 그 글의 상태에 맞는 안내와 [그 소식지 열기]를 보인다.
 * - 저장은 글쓰기 화면(screens/posts.ts)과 같은 방법: posts 행 하나를 넣거나(updated_at 이 같을 때만) 고친다. 상태 전이 · 버튼은
 *   ../review.ts(postPlan · nextStatus · statusPayload), 최종 판정은 DB 트리거(supabase/review-flow.sql). DB 변경 없음.
 * - 확인 요청 · 공개 전 자동 검사는 [공개] 버튼과 같은 검사(../publish-check.ts: 금지 문구 · 개인정보 모양 · 대괄호 글자) + 틀 자료 검증.
 * - 중간에 나가도 이 기기에 자동 보관(../editor/draft.ts)되고 다시 들어오면 그 걸음부터 이어 한다. 서버에는 버튼을 누를 때만 쓴다.
 * - 돌려보낸 글을 열면 사유가 보이고 "주요 정보"부터 다시 한다. 확인 대기 · 공개 글과 틀 없는 글은 글쓰기 화면이 연다.
 * - 설명회·간담회(5단계, 계획서 Ev5nT8qLw2Rk7Xc 1-J ② · ④): 일정(events) 1건과 안내 글 1건이 짝이다. 2걸음에 일정 칸(종류 · 센터 · 일시 · 끝 시각 ·
 *   신청 마감 · 장소 · 대상 · 정원 · 다루는 내용)을 넣는다. 입력 검사는 DB 제약과 같은 함수(../post-event-input.ts validateEventForm).
 *   저장은 ../event-pair.ts: 새 짝은 event_notice_create, 저장된 짝의 고치기 · 고쳐서 확인 요청 · 고쳐서 공개는 event_notice_update 한 번(두 줄 + 상태를
 *   한 거래로 — 실패하면 둘 다 그대로), 상태만 바꾸기(요청 취소 · 내리기)는 event_notice_set_status, 지우기는 event_notice_delete(원장님만).
 *   이 틀의 글은 역할 · 상태와 관계없이 이 화면이 연다(template-gate.ts writeOpens).
 *   센터는 저장한 뒤 바꾸지 않는다(고치기 함수도 센터를 바꾸지 않는다). 기기 보관본에는 일정 입력 값을 틀 자료 옆(event)에 함께 둔다.
 * - 입력 쉽게 W-C(계획서 Rw7Kp3Nx9Bq2Lt5 1-3 A1 · A2 · A5 · A6 · A7, 1-4, 1-7):
 *   틀 카드를 누르면 바로 주요 정보로 간다(자주 쓰는 틀 4개를 위에, 지금 쓰지 않는 틀은 접어 둠). 분류는 틀이 정하면 칸 없이 넣는다.
 *   학급개설안내 · 설명회는 주요 정보 맨 위에 메모 칸과 [칸 채우기](../memo-parse.ts 규칙 읽기, AI 없음) — 채우기 계획 · 표시는 ../editor/memo-fill.ts.
 *   손으로 넣은 칸은 덮어쓰지 않고, 짐작 값은 노란 칸([맞음] 전에는 다음 걸음으로 가지 않음), [채우기 되돌리기]는 채우기 직전 값으로 한 번에.
 *   메모 글자는 화면 메모리에만 둔다(기기 보관본에는 남은 노란 칸의 칸 이름 · 값 · 짐작 종류만 — Draft.fill).
 *   학급개설안내 본문 · 사진, 설명회 끝 시각 · 신청 마감 · 다루는 내용 · 사진은 [더 넣기]로 접는다(정원은 대상 학년 아래 — 관리자 점검 1219 B-5)(값이 있거나 검사에 걸리면 펼침).
 *   학급개설안내는 같은 센터의 지난 글에서 반을 가져올 수 있다(개강일은 비움).
 * data-write-step · data-template · data-step-nav · data-write-check · data-write-done 로 시험한다(__tests__/write.e2e.mjs, 설명회 event.e2e.mjs).
 */
import { hideScope, markNavHref, onUnmount, type AdminContext, type Mount } from '../boot';
import { HUB_LABEL, canPickCenter, centerLabel, managesCenter, ownCenterOr, pickableCenters } from '../my-centers';
import { eventAtNote } from '../event-at-note';
import { errorText, formatDateTime, formatEventAt, fromKstInput, h, loadErrorText, notice, toast, uid } from '../dom';
import { removeMedia } from '../media';
import { CONSENT_LABEL, POST_TYPE_LABEL, categoriesOf, needsConsent, postPath, scopeAllowed, toFiles, toImages, type Post, type PostFile, type PostImage, type PostType } from '../../posts';
import {
  SOON_TEXT,
  TEMPLATES,
  factsSaveData,
  isFactsTemplate,
  isTemplateCode,
  newsletterSummary,
  newsletterTitle,
  problemLine,
  templateBlockText,
  templateClosedText,
  templatePhotoHelp,
  templateReady,
  validateTemplate,
  type TemplateCode,
  type TemplateDef,
  type TemplateProblem,
} from '../../post-template';
import { eulReul } from '../../josa';
import { classData, classPanel, classesFrom, copyClass, emptyClass, type ClassMarkKey, type ClassPanel } from '../editor/classes';
import { MAX_CLASSES, type ClassRow } from '../../post-template';
import { DEADLINE_TEXT, problemText, readDeadline, staleDeadline, withoutDeadline, type Deadline, type DeadlineSeen } from '../event-deadline';
import { MEMO_TEXT, readClasses, readEvent } from '../memo-parse';
import {
  FILL_TEXT,
  classMarkKey,
  classValue,
  eventMarkKey,
  eventValue,
  kstDate,
  liveState,
  markEl,
  markLabel,
  openGuesses,
  setClassValue,
  daysText,
  EVENT_FILL_KEYS as EVENT_FILL,
  EVENT_TITLE_KEY,
  pendingFrom,
  pendingOf,
  planClassFill,
  planEventFill,
  remapClassMarks,
  type EventFillKey,
  type FillMark,
  type MarkKey,
} from '../editor/memo-fill';
import { STORY_TEXT, factsFilled, factsFrom, factsValue, firstFactsProblem, storyFields, type StoryFields } from '../editor/story-fields';
import {
  EXISTING_LABEL,
  NL_FILL_TEXT,
  NL_TEXT,
  existingKind,
  existingText,
  monthLabel,
  monthMismatch,
  newsletterPanel,
  nlFillState,
  nlData,
  nlFrom,
  nlMarksFrom,
  nlPreviewData,
  nlProblemLine,
  type NewsletterPanel,
  type PrevLoad,
} from '../editor/newsletter';
import { PHOTO_GATE_TEXT, maskedPhotos, notebookPost, photoGate, storyPhotos, templateGate, writeOpens } from '../template-gate';
import { TEXT_PIC_TEXT, orderChecks, readPhotoChecks, type PhotoCheck } from '../editor/mask/record';
import { DIRECT_STORY_CARDS, DIRECT_STORY_CATEGORY, MISC_CARD, directStoryHref, templateCategory, templateGroups } from '../editor/template-pick';
import { KEEP_NOTE, clearDraft, draftKey, keepMaskNote, keepRestoreNote, keepSafe, loadDraft, photosLeftNote, resumeKindNote, saveDraft, shouldOffer, writeKey, type Draft } from '../editor/draft';
import { BODY_HELP, bodyField } from '../editor/body-field';
import { LOOK_CONCEPT_TEXT, conceptCheckBox, conceptUndoBox, keepConcept, previewConcept, restoreConcept, withConcept } from '../editor/look-concept';
import { autoStore, cleanupMedia, dropNotes, field, holdFields, postPayload, setBusy as busyIn, showError } from '../editor/post-form';
import { imageRef, remapImageRefs } from '../editor/format';
import { createPhotoUndo } from '../editor/photo-undo';
import { photoManager, type PhotoItem, type Photos } from '../editor/photos';
import { aiCoverPanel } from '../editor/ai-cover';
import { coverPlainField } from '../editor/cover-plain-field';
import { coverPlainOf, withCoverPlain } from '../../cover-plain';
import { textPicNote } from '../editor/photos';
import { buildImageRequest } from '../ai-image';
import { AI_OFF_TEXT, readAiEnabled } from '../ai-switch';
import { previewPane, redrawPreview } from '../editor/preview';
import { AI_INPUT_LIMITS, type AllowSource } from '../../ai-guard';
import { checkRecentAiRun, type RecoverFound } from '../ai-recover';
import {
  AI_TEXT,
  aiTemplate,
  buildRequest,
  callAiWrite,
  canRetry,
  failText,
  hitLine,
  maskMemo,
  ownerHint,
  sourcesRow,
  savedHits,
  savedDraft,
  leftoverHits,
  leftGroups,
  noteKeepText,
  loadAiSources,
  LEFT_TEXT,
  readAiOutput,
  AI_TRIES,
  applyAnswers,
  noAnswers,
  openAsks,
  setAnswer,
  answerOf,
  type AiRequest,
  type AiDone,
  type AiUsed,
  type AskItem,
  type NameAnswers,
  type AiFailReason,
  MAKE_TEXT,
} from '../ai-write';
import { askBox, focusAsk } from '../ai-ask';
import { NL_AI_LIMITS, NL_AI_TEXT, applyNews, buildNlRequest, callNl, introHandText, introWithImages, nlAnswers, nlHasMaterial, type NlResult, type NlStep } from '../ai-newsletter';
import {
  LOOK_TEXT,
  LOOK_ASK_HELP_ID,
  isLookTemplate,
  lookPhotoCapped,
  lookPhotoRange,
  lookText,
  splitMiscMemo,
  type LookTemplate,
  answersOf,
  buildLookRequest,
  callLook,
  draftAsks,
  lookBodyLength,
  lookFailText,
  lookGroups,
  lookLines,
  lookPhotoFix,
  lookPlace,
  lookRestart,
  resolveLookCover,
  questionKey,
  rememberPicks,
  withLookConcept,
  type LookAnswer,
  type LookDone,
  type LookDraft,
  type LookFact,
  type LookPick,
  type LookQuestion,
  type LookRequest,
  type LookStep,
} from '../ai-look';
import { questionBox } from '../ai-question';
import { HOLD_PRIMARY, applyHold, holdOf, waitingAsk } from '../ask-hold';
import { ALLOWED_TEXT, aiAllowedBox, needsRefConfirm } from '../ai-allowed';
import { ADM_TEXT, admissionClean, admissionFields, admissionProblem, admissionRaw, type AdmissionPanel } from '../editor/admission-fields';
import type { AiRequestTemplate } from '../ai-sources';
import { stepNavList, type NavStep } from '../step-nav';
import { MF_FAIL, MF_TEXT, flowSteps, makeFromHref, pickFile, type MfImageKind } from '../make-from-read';
import { TEXT_PIC_DOC, TEXT_PIC_READ, TEXT_PIC_WHERE, textPicFill, textPicTarget } from '../text-pic-read';
import { readPdf, readTextPics, type TextPicRead } from './text-pic-call';
import type { PdfLook } from '../pdf-pages';
import { pdfPickBox } from '../pdf-pick';
import type { PictureLook } from '../picture-look';
import type { PdfPick } from '../pdf-send';
import { DIRECT_TEXT } from '../make-from-direct';
import { restoreDeep, restoreWord, type HiddenText } from '../name-undo';
import { maskRosterName } from '../editor/roster-input';
import { blocks, centerPhones, checkList, conceptPost, clearNameBlocked, confirmGate, consentNeededText, nameField, nameFixText, nameHits, nameTarget, NAME_TEXT, nameUi, notNameStore, pastEventHits, readNameFix, postCheckFields, publishCheck, verdictText, type CheckHit } from '../publish-check';
import { DONE_TEXT, SITE_TEXT, UNPUBLISH_CONFIRM, editedTime, photoReview, photoSeenNeeded, photoUnseen, returnedBadge, statusBadge } from '../review-ui';
import { ACTION_LABEL, RULE_TEXT, STATUS_LABEL, nextStatus, publishedOnce, returnReason, statusOf, statusPayload } from '../review';
import { insertPost, updatePostIfSame } from '../save';
import {
  EDIT_TEXT,
  eventChanges,
  eventWithRequest,
  failKeptText,
  keptDiffRows,
  keptEventRows,
  loadEditRequest,
  mediaAfterSubmit,
  mediaAfterWithdraw,
  mediaOf,
  postChanges,
  submitEditRequest,
  withRequest,
  withdrawEditRequest,
  type EditLoad,
  type EditRequest,
  type DiffRow,
} from '../edit-request';
import { KEPT_TAGS, keptDiff } from '../editor/diff-view';
import { PAIR_TEXT, createPair, deletePair, eventPayload, isLostRequest, loadEvent, pairErrorText, pairUpdateErrorText, previewEvent, probeEventTargetCols, samePair, setPairStatus, updatePair, hasSeatsBundle } from '../event-pair';
import {
  EMPTY_EVENT_FORM,
  EVENT_KINDS,
  EVENT_KIND_LABEL,
  EVENT_LIMITS,
  TOPICS_MAX,
  TOPIC_MAX,
  enrolledNoticeText,
  eventCheckTexts,
  eventFormOf,
  eventTargetText,
  formatTargetGrades,
  isEventKind,
  toEventForm,
  topicsOf,
  validateEventForm,
  type EventForm,
} from '../post-event-input';
import { MOVED_TEXT, movedFields, movedNote } from '../event-moved';
import { DOC_IMAGE_LIMITS, DOC_PHOTO_TEXT, docImageName } from '../doc-images';
import { targetGradesPicker } from '../editor/grade-pick';

type Row = Record<string, unknown> & { id: number };

export type StepKey = 'pick' | 'info' | 'make' | 'preview' | 'request';

export interface StepDef {
  key: StepKey;
  label: string;
}

/** 걸음 목록. 마지막 걸음 이름은 역할마다(운영실: 확인 요청, 원장님: 공개 — 원장님은 바로 공개할 수 있다). AI 를 붙인 틀은 "만들기" 걸음이 더해진다. */
export function stepsFor(isOwner: boolean, template: WTemplate | null = null): StepDef[] {
  return [
    { key: 'pick', label: '틀 고르기' },
    { key: 'info', label: '주요 정보' },
    ...(hasMake(template) ? [{ key: 'make' as const, label: '만들기' }] : []),
    { key: 'preview', label: '미리보기' },
    { key: 'request', label: isOwner ? ACTION_LABEL.publish : ACTION_LABEL.request },
  ];
}

/**
 * 틀을 고르기 전 걸음 안내: 틀 고르기의 "1/4"가 AI 로 만드는 틀을 고르면 "2/5"가 되어 헷갈렸다(관리자 화면 걷기 12-23 2-7) — 처음부터 알린다.
 * 틀을 고르면 곧 주요 정보로 넘어가므로 고른 뒤 글("…을 골랐습니다.")은 그대로
 */
export const PICK_NOTE = '틀을 고르세요. 틀에 따라 걸음 수가 다릅니다 — AI 로 글을 만드는 틀은 "만들기" 걸음이 하나 더 있습니다.';

/** 틀 버튼 설명(시안 op-1 의 말. AI 가 문장을 쓴다는 말은 이번 단계에 없으므로 뺐다) */
export const TEMPLATE_DESC: Record<TemplateCode, string> = {
  newsletter: '달력 · 주요 일정 · 소식 카드.',
  class_open: '반 정보를 넣으면 반 표가 만들어집니다.',
  event_notice: '일정 · 예약과 안내 글이 함께 만들어집니다.',
  general_notice: '제목과 본문만 써도 됩니다. 날짜 · 시간 · 장소를 넣으면 글 맨 위 상자에 보입니다.',
  result_news: '합격 실적 화면에 넣은 실적에서 그해 것을 골라 보여 줍니다.',
  admission_story: '제목 · 본문 · 사진을 넣습니다.',
  class_look: '어떤 수업이었는지 한 줄과 본문만 써도 됩니다.',
  study_note: '노트의 좋은 점 한 줄과 본문만 써도 됩니다.',
  admission_info: '분류와 어떤 내용인지 한 줄만 넣어도 됩니다. 학교 · 일정 · 요점을 넣으면 글에 상자와 일정 카드로 보입니다.',
};

const LIST_HREF: Record<PostType, string> = { notice: '/admin/notices/', story: '/admin/stories/', admission: '/admin/admission/' };
/** 설명회·간담회 화면(?from=events 로 연 설명회 짝 글이 돌아갈 곳 — 목록 · 저장 완료 · 짝 지우기 · 불러오기 실패) */
/** 이 기기에 남은 새 글을 서버에 임시저장하고 다른 글을 시작하는 길(C-1) */
export const RESUME_OTHER = {
  help: '새로 쓰는 글은 이 기기에 한 건만 남습니다. 다른 틀의 글을 쓰려면 이 글을 [서버에 두고 새 글 쓰기]로 서버에 임시저장한 뒤 시작하세요(버리지 않아도 됩니다). 임시저장한 글은 글 목록에서 다시 엽니다.',
  button: '서버에 두고 새 글 쓰기',
} as const;

const EVENTS_HREF = '/admin/events/';
const EVENTS_LIST_LABEL = '설명회·간담회·행사 목록으로';
const EVENTS_NEW_HREF = '/admin/write/?from=events&template=event_notice';

/** 공개 글의 센터 칸(잠김) 도움말 */
const LOCKED_CENTER_HELP = '공개 중인 글의 센터는 바꿀 수 없습니다.';
/** 여러 센터를 맡은 센터 관리자의 센터 칸 도움말(Item 166) */
const MINE_HELP = '맡은 센터 가운데 이 글을 올릴 센터를 고르세요.';
const MINE_EVENT_HELP = '맡은 센터 가운데 이 설명회를 여는 센터를 고르세요. 저장한 뒤에는 센터를 바꿀 수 없습니다.';
/** 가리기 대상 틀(센터 이야기)로 바꿀 때 가리지 않은 사진이 있으면 묻는 글 */
export const SWITCH_ASK = (n: number) => `가리지 않은 사진 ${n}장은 빠집니다. 다시 올리면 가리기 화면을 거칩니다. 이 틀로 바꾸겠습니까?`;

/** 원장님이 공개 글을 고쳐 [저장]한 뒤 안내(N2): 공개된 글의 페이지는 빌드 때 만든 정적 페이지라 사이트를 다시 빌드한 뒤 바뀐다
 *  (docs/12 "발행 후 자동 빌드" · docs/17 3절 — 자동 다시 빌드는 AUTO_DEPLOY 를 켜야 돈다). 언제 빌드되는지는 이 화면이 알 수 없어 적지 않는다. */
export const SAVED_FIX_TEXT = SITE_TEXT.later;

/** 자동 보관 간격(입력이 멈춘 뒤) — 글쓰기 화면과 같다 */
/** 넘겨받은 자료가 화면 메모리에만 있다는 한 줄(채점 #309 −3 — 새로 고치면 묻지 않고 사라지던 것) */
export const HANDOFF_KEEP_TEXT = '넘겨받은 자료 글 · 사진 후보는 이 화면에만 있습니다. 새로 고치거나 이 화면을 떠나면 사라집니다(임시저장에도 담지 않습니다).';
const AUTOSAVE_MS = 600;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * 센터 이모저모(원장님 요구 2026-12-16): 틀이 없는 분류 글이지만 이 화면에서는 틀처럼 고르고 AI(사진 + 한 줄 메모)로 만든다.
 * 이 값은 화면에서만 쓴다 — DB 에는 template null · 분류 센터 이모저모로 저장한다(posts_template_check 가 새 틀 값을 받지 않는다).
 * 서버 AI 틀 이름도 같은 값(supabase/functions/ai-write handler.ts center_misc).
 */
export const MISC = 'center_misc' as const;
export type WTemplate = TemplateCode | typeof MISC;
export const isMisc = (t: unknown): t is typeof MISC => t === MISC;
/** 이모저모의 틀 정의 꼴(자료 칸 없음 — 제목 · 요약 · 본문 · 사진) */
export const MISC_DEF: Omit<TemplateDef, 'code'> = { label: DIRECT_STORY_CATEGORY, type: 'story', categoryLabel: DIRECT_STORY_CATEGORY, data: 'none', fields: [] };
/** 틀 정의(이모저모 포함) */
export const tplDef = (t: WTemplate): Omit<TemplateDef, 'code'> => (isMisc(t) ? MISC_DEF : TEMPLATES[t]);
/** DB 에 넣는 틀 값(이모저모는 null) */
export const dbTemplate = (t: WTemplate | null): TemplateCode | null => (isMisc(t) ? null : t);
/** 만들기 걸음이 있는 틀(AI 를 붙인 틀 · 이모저모) */
export const hasMake = (t: WTemplate | null): boolean => isMisc(t) || aiTemplate(t);
/** 저장한 틀 없는 센터 이모저모 글(이 화면은 ?misc=1 로 연 임시저장 글만 연다 — 그 밖은 센터 이야기 글쓰기 화면) */
export const miscRow = (r: Record<string, unknown>): boolean => (r.template === null || r.template === undefined) && r.type === 'story' && r.category === DIRECT_STORY_CATEGORY;

interface WState {
  template: WTemplate | null;
  center_id: string | null;
  title: string;
  category: string;
  summary: string;
  body: string;
  consent: boolean;
  pinned: boolean;
  templateData: unknown;
  /** 설명회·간담회 일정 입력 값(그 밖의 틀은 쓰지 않음) */
  event: EventForm;
  cover: string | null;
  images: PostImage[];
  files: PostFile[];
  /** 사진 가림 기록(센터 이야기 글 — 사진 칸이 돌려준 것, 저장 때 template_data.photo_checks) */
  checks: PhotoCheck[];
  /** 대표 사진 위에 제목을 얹지 않기(공지사항 · 입시정보 — 저장 때 template_data.cover_plain, ../../cover-plain.ts) */
  coverPlain: boolean;
}

/** 검사에 걸린 곳: 문구 + 초점을 줄 칸(data-field) + 고칠 걸음 */
/** 끊긴 AI 요청 되찾기 상태(../ai-recover.ts — 화면 메모리에만) */
interface AiRecover {
  kind: 'started' | 'lost';
  note: string;
  request: AiRequest;
  names: string[];
  allowTerms: AllowSource[];
}

interface Problem {
  message: string;
  field?: string;
  step: StepKey;
}

/** 확인 요청 · 공개 버튼 문구에 맞춘 자동 검사 안내(publish-check 문구의 "공개"를 "확인 요청"으로) */
export function requestVerdictText(hits: CheckHit[], isOwner: boolean): string {
  const text = verdictText(hits);
  if (isOwner) return text;
  return text.replace('공개하지 않았습니다', '확인 요청하지 않았습니다').replace(/그대로 공개합니다\.$/, '그대로 확인 요청합니다.');
}

export const writeScreen: Mount = (body, ctx) => mountWrite(body, ctx);

/**
 * 자료로 만들기(screens/make-from.ts, W-H)에서 넘어온 글. 같은 화면(페이지)에서 이어 그리므로 자료 원문은 기기 저장소를 거치지 않는다.
 * extract = post_sources.input.extract 에 남길 자료 기록(가린 원문 · 사실 조각), used = 넣은 문장(걸린 문장 남음 검사 · ai_output).
 */
export interface WriteHandoff {
  /** 센터 이모저모(MISC)는 수업 살펴보기 · 학습노트와 같이 자료의 글자 · 사진만 넘겨받는다(원장님 요구 2026-12-22 — make-from-pass.ts) */
  template: WTemplate | null;
  center_id: string | null;
  title: string;
  summary: string;
  body: string;
  templateData: unknown;
  event: EventForm | null;
  /** 자료에 "재원생"이라는 말이 있었다(재원생 대상 체크는 끈 채 그 옆에 알림만 — make-from-read.ts eventEnrolledHint) */
  enrolledHint?: boolean;
  /** 자료에서 읽은 신청 마감(../event-deadline.ts) — 칸 아래에 어디서 왔는지 · 왜 비웠는지 */
  deadline?: Deadline | null;
  step: 'pick' | 'info';
  /** 자료 기록 · 만든 AI 문장(공지 4종). 글자 · 사진만 넘기는 AI 틀(수업 살펴보기 · 학습노트 · 이모저모 · 입시정보)은 null — 그 화면의 AI 가 쓴다 */
  extract: Record<string, unknown> | null;
  used: AiUsed | null;
  /** [AI 에게 전할 말]에 넣을 자료 글(화면 메모리에만 — 기기 보관본에 넣지 않는 메모 원칙 그대로) */
  memo?: string;
  /** 통합 입시정보: 분류(posts.category) · [참고할 글](화면 메모리에만) */
  category?: string;
  reference?: string;
  /** AI 없이 가져온 글([직접 쓰기] — ../make-from-direct.ts): [메모로 칸 채우기] · 소식지 [메모로 일정 넣기] 칸에 넣어 둔다(화면 메모리에만) */
  fillMemo?: string;
  /** 자료로 만들기에서 "이름이 아닙니다"로 답한 낱말 — 자동 검사가 다시 묻지 않는다 */
  notNames?: string[];
  /** 자료에서 이름으로 정해진 낱말 — 이 글 어디에든 다시 나오면 자동 검사가 막는다(화면 메모리에만, 기기 · DB 에는 맞춰 보기용 값만) */
  names?: string[];
  /** 답하지 않아 가려서 넣은 낱말과 그 자리 — 본문 위 되돌리기 줄(../name-undo.ts, 화면 메모리에만) */
  hidden?: { words: string[]; body: HiddenText; memo: HiddenText };
  /** 넘겨받은 화면 주요 정보 맨 위 안내 한 줄 */
  note?: string;
  /** 자료로 만들기가 꺼낸 문서 속 그림(사진 후보 — 사진 칸 위 상자에서 고른 것만 얼굴 가리기를 거쳐 올린다, ../doc-images.ts) */
  docImages?: File[];
  /** 사진 후보마다 그림 갈래(docImages 차례 — 'text' 글자 중심이면 접힌 칸으로, null 이면 가리기 창에서 묻는다. ../make-from-read.ts MfImageKind) */
  docKinds?: (MfImageKind | null)[];
}

/** 자료로 만들기 → 글 만들기(주요 정보 또는 틀 고르기)로 이어 간다. 주소를 /admin/write/ 로 바꾼 뒤 부른다 */
export function mountWriteFrom(body: HTMLElement, ctx: AdminContext, handoff: WriteHandoff): Promise<void> {
  return mountWrite(body, ctx, handoff);
}

async function mountWrite(root: HTMLElement, ctx: AdminContext, handoff?: WriteHandoff): Promise<void> {
  const params = new URLSearchParams(location.search);
  const idParam = Number(params.get('id'));
  const fromParam = params.get('from');
  const fromType: PostType = fromParam === 'story' ? 'story' : fromParam === 'admission' ? 'admission' : 'notice';
  const isOwner = ctx.isOwner;
  // 통합 입시정보(입시정보 계획서 1-I W-E): 원장님만. 운영실이 ?from=admission 으로 오면 칸을 그리지 않고 막는다(서버도 owner_only 로 거절)
  if (fromType === 'admission' && !isOwner) {
    root.append(
      h('div', { class: 'adm-return-box', role: 'alert', 'data-adm-owner-only': '' }, h('p', { class: 'adm-return-box__t' }, '입시정보는 총괄 관리자만 씁니다.'), h('p', {}, '통합 입시정보 글은 총괄 관리자 계정으로만 만들 수 있습니다.')),
      h('a', { class: 'adm-btn', href: LIST_HREF.notice }, '공지사항 목록으로'),
    );
    return;
  }
  // AI 스위치(ai_limits.enabled, 관리자 점검 1218 F1): 글을 읽는 동안 함께 읽고 첫 그리기 전에 받는다. false 일 때만 aiOff — 못 읽으면 지금 화면 그대로
  const aiSwitch = readAiEnabled(ctx.supabase);
  let aiOff = false;
  /** 지금 틀의 걸음 목록(틀을 고르면 바뀐다 — 학급개설안내는 만들기 걸음이 더해짐). state 가 정해진 뒤에만 부른다. */
  /** 센터 관리자가 공개 설명회 안내 글을 고쳐 수정 요청으로 보내는 화면인가(묶음 ER — 글을 읽은 뒤 정해진다, asking()) */
  let askMode = false;
  const steps = (): StepDef[] => {
    const all = stepsFor(isOwner, state.template);
    // 수정 요청 화면: 마지막 걸음 이름은 "수정 요청"(확인 요청이 아니다 — PR #259 채점 권고 2)
    return askMode ? all.map((x) => (x.key === 'request' ? { ...x, label: EDIT_TEXT.stepLabel } : x)) : all;
  };

  let row: Row | null = null;
  if (Number.isInteger(idParam) && idParam > 0) {
    root.append(h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…'));
    const { data, error } = await ctx.supabase.from('posts').select('*').eq('id', idParam).maybeSingle();
    root.replaceChildren();
    if (error || !data) {
      root.append(
        notice(error ? `글을 불러오지 못했습니다. ${loadErrorText(error)}` : '글을 찾을 수 없습니다. 지워졌거나 권한이 없습니다.', 'error'),
        h('a', { class: 'adm-btn', href: fromParam === 'events' ? EVENTS_HREF : LIST_HREF[fromType] }, '목록으로'),
      );
      return;
    }
    row = data as Row;
    // 틀 없는 글 · 공개 글 · 원장님이 여는 확인 대기 글은 글쓰기 화면(고쳐서 공개 · 돌려보내기 · 내리기)이 맡는다.
    // 준비 중 틀(post-template.ts templateReady)의 글도 글쓰기 화면으로 — 거기서는 저장 · 확인 요청 · 공개 버튼이 없다.
    // 다만 소식지는 원장님이면 상태와 관계없이 여기서 연다(자료 입력 칸이 여기에만 있다 — template-gate.ts writeOpens).
    // 센터 이모저모(원장님 요구 2026-12-16): 이 화면에서 만든 임시저장 글(?misc=1)만 여기서 이어 쓴다
    const miscOpen = params.get('misc') === '1' && miscRow(row) && statusOf(row) === 'draft';
    if ((!writeOpens(row, isOwner) && !miscOpen) || !templateReady(row.template)) {
      location.replace(`${LIST_HREF[row.type as PostType] ?? LIST_HREF.notice}#edit-${row.id}`);
      return;
    }
  }
  // 설명회·간담회: 짝인 일정 한 줄(../event-pair.ts). 못 읽으면 고칠 수 없으므로 멈춘다.
  let eventRow: Record<string, unknown> | null = null;
  /** 신청 마감을 마지막으로 맞춰 본 행사 날짜(일시를 바꾸면 견준다). row 가 바뀌면(저장 · 다시 읽음) 저장된 값부터 다시 */
  let applySeen: (DeadlineSeen & { row: Record<string, unknown> | null }) | null = null;
  const hasEventTargetCols = (ev: Record<string, unknown> | null | undefined): boolean =>
    !!ev && Object.hasOwn(ev, 'target_grades') && Object.hasOwn(ev, 'enrolled_only');
  /**
   * 대상 학년 · 재원생 대상 칸(묶음 ET supabase/events-target.sql)이 DB 에 있는가. 'yes' 일 때만 두 입력을 열고 미리보기 · 저장에 넣는다.
   * 저장된 짝은 읽은 일정 줄에 두 칸이 있는지로, 새 글은 화면을 열 때 probeEventTargetCols 로 안다(칸 없음 · 읽기 실패 · 11초 넘김 → 'no').
   * 아는 동안('pending')도 잠근다 — "있다"고 치지 않는다(PR #250 재채점 막음 #1).
   */
  let eventCols: 'pending' | 'yes' | 'no' = 'pending';
  const targetLocked = (): boolean => eventCols !== 'yes';
  let eventTargetLostWarning = '';
  // 관리자 화면 문구: DB · 칸 이름 같은 개발 용어 없이(재채점 고칠 것 #1)
  const EVENT_TARGET_LOCKED_MSG = '대상 학년 · 재원생 대상은 아직 준비 중이라 지금은 고를 수 없습니다. 대상은 "대상 덧붙이는 말" 칸에 적어 주세요.';
  const EVENT_TARGET_PENDING_MSG = '대상 학년 · 재원생 대상을 고를 수 있는지 확인하는 중입니다.';
  const EVENT_TARGET_LOST_MSG = '대상 학년 · 재원생 대상은 아직 준비 중이라 저장되지 않았습니다. 대상은 "대상 덧붙이는 말" 칸에 적어 주세요.';
  const EVENT_HINT_TEXT = {
    memo: '메모에 "재원생"이 있습니다. 재원생만 대상이면 체크해 주세요.',
    source: '자료에 "재원생"이 있습니다. 재원생만 대상이면 체크해 주세요.',
  } as const;
  /** 자료 · 메모에 "재원생"이라는 말이 있었다: 재원생 대상 체크 옆 알림(체크는 켜지 않는다 — 막음 #3). 화면 메모리에만 */
  let enrolledHint: '' | 'memo' | 'source' = handoff?.enrolledHint ? 'source' : '';
  /** 자료 · 메모의 신청 마감(화면 메모리에만). 비운 까닭과 되묻기를 칸 아래에 보인다 */
  let deadline = handoff?.deadline ?? null;
  /** [채우기 되돌리기]로 돌아갈 마감 물음 */
  let deadlineBefore = deadline;
  if (row && row.template === 'event_notice') {
    root.append(h('p', { class: 'adm-count', role: 'status' }, '일정을 불러오는 중…'));
    const ev = await loadEvent(ctx.supabase, row.event_id);
    root.replaceChildren();
    if (ev.error || !ev.data) {
      root.append(notice(`일정을 불러오지 못했습니다. ${loadErrorText(ev.error)}`, 'error'), h('a', { class: 'adm-btn', href: fromParam === 'events' ? EVENTS_HREF : LIST_HREF.notice }, '목록으로'));
      return;
    }
    eventRow = ev.data;
    eventCols = hasEventTargetCols(eventRow) ? 'yes' : 'no';
  }
  // 새 글(틀 고르기 · 새 설명회 · 자료로 만들기 이어 쓰기): 두 칸이 있는지 화면을 열 때 함께 묻는다(첫 그리기 전 — 아래 끝에서 기다림)
  const colsProbe: Promise<boolean> | null = row === null && fromType !== 'admission' ? probeEventTargetCols(ctx.supabase) : null;
  const isEventRow = row !== null && row.template === 'event_notice';
  /**
   * 공개 글 수정 요청(묶음 ER — ../edit-request.ts): 공개 글을 열면 그 글의 요청을 함께 읽는다. 표가 없거나(off) 못 읽으면(error) 지금 화면 그대로.
   * 센터 관리자의 공개 설명회·간담회 안내 글(이 화면이 여는 센터 관리자의 공개 글은 이것뿐 — template-gate.ts writeOpens)은 칸이 열리고
   * 마지막 걸음이 [수정 요청 보내기]가 된다(글 · 일정은 반영 전까지 그대로).
   */
  let edit: EditLoad | null = null;
  let ereq: EditRequest | null = null;
  if (row && statusOf(row) === 'published') {
    edit = await loadEditRequest(ctx.supabase, row.id);
    ereq = edit.state === 'on' ? edit.req : null;
  }
  const asking = (): boolean => !isOwner && isEventRow && row !== null && statusOf(row) === 'published' && edit?.state === 'on';
  askMode = asking();
  /** 기기 보관본과 비교할 서버 기준: 설명회는 글 · 일정 두 줄의 고친 시각 */
  const stamp = (): string => (row ? (isEventRow ? `${str(row.updated_at)}|${str(eventRow?.updated_at)}` : str(row.updated_at)) : '');
  /** 보관본을 다시 쓸지(설명회는 일정 입력 값까지 비교 — 보관본의 틀 자료 옆 event) */
  const offer = (d: Draft): boolean => {
    if (!row) return Boolean(d.template);
    // 수정 요청 중이면 요청을 얹은 값과 견준다(요청과 같은 보관본은 다시 묻지 않음 — 막는 문제 4)
    const base = asking() && ereq ? withRequest(row, ereq) : row;
    const ev = asking() && ereq && eventRow ? eventWithRequest(eventRow, ereq) : eventRow;
    if (!isEventRow) return shouldOffer(d, base);
    const td = base.template_data && typeof base.template_data === 'object' ? (base.template_data as Record<string, unknown>) : {};
    return shouldOffer(d, { ...base, template_data: { ...td, topics: topicsOf(td), event: eventFormOf(ev) } });
  };

  /** 저장된 틀 자료의 가림 기록 */
  const checksOf = (td: unknown): PhotoCheck[] =>
    td && typeof td === 'object' && !Array.isArray(td) ? readPhotoChecks((td as Record<string, unknown>).photo_checks) : [];
  const fromRow = (r: Row, ev: Record<string, unknown> | null = eventRow): WState => ({
    template: isTemplateCode(r.template) ? r.template : miscRow(r) ? MISC : null,
    center_id: (r.center_id as string | null) ?? null,
    title: str(r.title),
    category: str(r.category),
    summary: str(r.summary),
    body: str(r.body),
    consent: r.consent_confirmed === true,
    pinned: r.pinned === true,
    templateData: r.template === 'event_notice' ? { topics: topicsOf(r.template_data) } : (r.template_data ?? null),
    event: r.template === 'event_notice' ? eventFormOf(ev) : { ...EMPTY_EVENT_FORM, target_grades: [] },
    cover: str(r.cover_url) || null,
    images: toImages(r.images),
    files: toFiles(r.attachments),
    checks: checksOf(r.template_data),
    coverPlain: coverPlainOf(r.template_data),
  });
  const draftEvent = (d: Draft): { templateData: unknown; event: EventForm } => {
    if (d.template !== 'event_notice') return { templateData: d.templateData ?? null, event: { ...EMPTY_EVENT_FORM, target_grades: [] } };
    const td = d.templateData && typeof d.templateData === 'object' ? (d.templateData as Record<string, unknown>) : {};
    return { templateData: { topics: topicsOf(td) }, event: toEventForm(td.event) };
  };
  const fromDraft = (d: Draft): WState => ({
    template: d.misc ? MISC : (d.template ?? null),
    // 센터 관리자는 기기 보관본에 적힌 센터가 맡은 센터일 때만 그대로(아니면 지금 보는 센터 — 보관본을 고쳐도 남의 센터로 보이지 않게)
    center_id: ownCenterOr(ctx, d.fields.center_id),
    title: d.fields.title,
    category: d.fields.category,
    summary: d.fields.summary,
    body: d.fields.body,
    consent: d.fields.consent,
    pinned: d.fields.pinned,
    ...draftEvent(d),
    cover: d.cover,
    images: d.images,
    files: d.files,
    checks: checksOf(d.templateData),
    coverPlain: coverPlainOf(d.templateData),
  });

  // ── 처음 상태: 서버 글 → 기기 보관본이 있으면 그것으로 이어 하기
  // 센터 관리자의 공개 짝(수정 요청): 공개 글 · 일정 위에 보낸 요청을 얹은 값으로 칸을 채운다(다시 고쳐 보내기). 지울 파일 기준(original)은 공개 글 그대로
  let state: WState = row
    ? asking() && ereq
      ? fromRow(withRequest(row, ereq), eventRow ? eventWithRequest(eventRow, ereq) : eventRow)
      : fromRow(row)
    : { template: null, center_id: ownCenterOr(ctx, ctx.scope), title: '', category: '', summary: '', body: '', consent: false, pinned: false, templateData: null, event: { ...EMPTY_EVENT_FORM, target_grades: [] }, cover: null, images: [], files: [], checks: [], coverPlain: false };
  /** 총괄 관리자의 새 공지 센터 칸을 골랐나(아래 centerChosen) */
  let centerPicked: boolean | null = null;
  let original = row && asking() ? mediaOf(row) : { cover: state.cover, images: state.images, files: state.files };
  /** 공개된 적이 있는 글에서 저장된 사진 · 대표 이미지를 [빼기]하면 사진 칸 아래 한 줄(저장하면 바로 지워짐 — review.ts MEDIA_DROP_TEXT) */
  let drops: ReturnType<typeof dropNotes> | null = null;
  const fresh = new Set<string>();
  /** 뺀 사진 묶음: 걸음을 옮겨 사진 칸을 새로 그려도 [되돌리기]가 남게 화면이 든다(저장하면 비움) */
  const photoUndo = createPhotoUndo<PhotoItem>();
  const forgetRemoved = () => {
    photos?.forgetRemoved();
    photoUndo.gone.length = 0;
    photoUndo.order = [];
  };
  /** 가리기 창에서 [글로 옮기기]를 고른 그림(사진으로 올리지 않음 — 화면 메모리에만, ../doc-images.ts TEXT_PIC_TEXT) */
  const textPics: File[] = [];
  let step: StepKey = row ? 'info' : 'pick';
  let resumed: Draft | null = null;
  /** 보관 뒤 서버 글이 바뀌었다: 어느 것으로 이어 할지 고를 때까지 칸을 그리지 않는다(W4) */
  let conflict: Draft | null = null;
  const typeOf = (): PostType => (row ? (row.type as PostType) : state.template ? tplDef(state.template).type : fromType);
  /**
   * 돌아갈 목록(← 목록으로 · 취소 · 메뉴 지금 위치): 설명회 화면에서 온 설명회 짝 글(?from=events — [새 설명회·간담회 만들기] 새 글,
   * [안내 글 열기] 저장된 글)은 설명회 목록, 그 밖(공지사항 목록에서 연 짝 글 포함)은 글 갈래 목록
   */
  const fromEvents = (): boolean => fromParam === 'events' && (row ? row.template : state.template) === 'event_notice';
  const listHref = (): string => (fromEvents() ? EVENTS_HREF : LIST_HREF[typeOf()]);
  /** 주소 끝에 붙여 설명회 화면에서 왔다는 것을 저장 · 새로 고침 뒤에도 남긴다 */
  const fromQuery = (): string => (fromEvents() ? '&from=events' : '');
  const keyNow = () => (row ? draftKey(ctx.admin.id, row.type as PostType, row.id) : writeKey(ctx.admin.id));
  const resume = (d: Draft) => {
    resumed = d;
    state = fromDraft(d);
    if (row) state.template = isTemplateCode(row.template) ? row.template : state.template;
    // 공개 글의 센터는 바꾸지 않는다(센터 칸이 잠겨 있다 — 보관본에 다른 센터가 적혀 있어도 서버 글의 센터, N3)
    if (centerLocked()) state.center_id = (row?.center_id as string | null) ?? null;
    for (const url of d.fresh) fresh.add(url);
    const saved = steps().find((s) => s.key === d.step)?.key;
    step = saved && saved !== 'pick' ? saved : 'info';
    // 센터를 고른 표시(통합은 center_id 없음이라 따로 — 원장 결정 2026-12-21 센터 고르기, PR #291 채점 막힘 2). 이 표시가 없는 옛 보관본은
    // 주요 정보 걸음을 넘겼으면 고른 뒤다
    if (d.centerPicked === true || step !== 'info') centerPicked = true;
    else if (d.centerPicked === false) centerPicked = false;
  };
  if (handoff) {
    // 자료로 만들기에서 넘어온 새 글: 기기 보관본(쓰던 글)은 make-from 화면이 먼저 물은 뒤 덮는다
    state = {
      ...state,
      template: handoff.template,
      center_id: handoff.template === 'admission_info' ? null : ownCenterOr(ctx, handoff.center_id),
      category: handoff.category ?? state.category,
      title: handoff.title,
      summary: handoff.summary,
      body: handoff.body,
      templateData: handoff.templateData,
      event: handoff.event ? { ...handoff.event, target_grades: [...handoff.event.target_grades] } : { ...EMPTY_EVENT_FORM, target_grades: [] },
    };
    step = handoff.template ? handoff.step : 'pick';
  } else {
    const d = loadDraft(keyNow());
    if (d && row && statusOf(row) !== 'draft' && !isOwner && !asking()) {
      // 운영실에게 확인 대기 · 공개가 된 글: 보관본은 고칠 수 없는 내용이라 쓰지 않고 지운다(요청한 글 카드에 서버 제목이 보이게, W3).
      // 원장님이 확인 대기 · 공개 글을 고치던 보관본(fixing)은 지우지 않고 아래에서 이어 쓰기를 묻는다(N1 — 새로 고침 · 충돌 뒤 다시 열기).
      clearDraft(keyNow());
    } else if (d && !row && !templateReady(d.template ?? null)) {
      // 준비 중 틀로 고쳐진 보관본(W1): 틀을 버리고 1걸음부터. 쓴 글자는 남긴다.
      resume(d);
      state.template = null;
      state.templateData = null;
      step = 'pick';
    } else if (d && offer(d)) {
      if (row && d.baseUpdatedAt && str(row.updated_at) && stamp() !== d.baseUpdatedAt) conflict = d;
      else resume(d);
    }
  }
  // 입시정보 [AI 로 쓰기](/admin/write/?from=admission, 원장님): 이어 할 보관본이 없는 새 글은 틀 고르기를 건너뛰고 입시정보 칸부터(통합 글 — 센터 없음)
  if (!row && !handoff && !resumed && fromType === 'admission' && isOwner) {
    state.template = 'admission_info';
    state.center_id = null;
    step = 'info';
  }
  // 주소로 받은 틀(?template=…, 설명회 화면 [새 설명회·간담회 만들기]): 이어 할 보관본이 없는 새 글은 그 틀이 골라진 채 주요 정보부터.
  // 이 역할의 틀 고르기에 있는 · 준비된 틀만 받는다(아니면 틀 고르기 그대로)
  const templateParam = params.get('template');
  if (!row && !handoff && !resumed && isTemplateCode(templateParam) && templateReady(templateParam) && templateGroups(isOwner).some((g) => g.codes.includes(templateParam))) {
    state.template = templateParam;
    if (canPickCenter(ctx) && TEMPLATES[templateParam].type === 'story' && state.center_id === null) state.center_id = ctx.scope;
    if (TEMPLATES[templateParam].type === 'admission') state.center_id = null;
    step = 'info';
  }
  // 센터 이모저모(?template=center_misc — 센터 이야기 목록 등에서 바로 여는 주소): 틀 고르기의 [센터 이모저모]와 같은 상태로 주요 정보부터
  if (!row && !handoff && !resumed && isMisc(templateParam)) {
    state.template = MISC;
    if (canPickCenter(ctx) && state.center_id === null) state.center_id = ctx.scope;
    step = 'info';
  }
  // 운영실의 확인 대기 글은 상태 안내(요청 취소)부터. 원장님이 여는 확인 대기 · 공개 소식지는 주요 정보부터 고친다.
  // 운영실이 여는 공개 설명회·간담회 안내 글도 상태 안내([내리기])부터(고칠 수 없음 — 마감은 설명회 화면).
  if (row && statusOf(row) === 'pending' && !isOwner) step = 'request';
  if (isEventRow && statusOf(row) === 'published' && !isOwner && !asking()) step = 'request';
  markNav();

  let dirty = resumed !== null || handoff !== undefined;
  /** 서버에 저장하지 않은 고침이 있다(나가기 전에 묻기 — guardLeave). 걸음 이동은 고침이 아니다. */
  let unsaved = resumed !== null || handoff !== undefined;
  let timer: number | undefined;
  let autosaveText = '';
  /** 고친 내용을 기기에 보관하지 못했다(저장소를 못 씀) — 창 닫기 경고 */
  let storeFailed = false;
  let stopStep: (() => void) | null = null;
  let afterRequest = false;
  /** 이 화면을 열 때 이미 공개된 글이었는가(원장님 [저장] 뒤 안내 글자) */
  const wasPublished = row !== null && statusOf(row) === 'published';
  const gate = confirmGate();
  /** 사람 이름 줄의 "이름이 아닙니다" 답(../publish-check.ts NotNameStore — 그 글에서 다시 묻지 않는다) */
  const names = notNameStore(ctx.supabase);
  /**
   * AI 만들기 걸음 상태(이 화면에만 — 메모는 기기에 보관하지 않는다, 계획서 1-F 끝 줄).
   * left: 이 글에서 남은 [다시 만들기] 횟수(서버 tries_left 가 오면 그것). used: [이 글 쓰기] · [직접 고쳐 쓰기]로 칸에 넣은 AI 문장.
   */
  const ai: {
    memo: string;
    again: string;
    attempts: number;
    left: number;
    runIds: (number | null)[];
    result: AiDone | null;
    lastRequest: AiRequest | null;
    busy: boolean;
    used: AiUsed | null;
    usedRequest: AiRequest | null;
    sourcesSaved: boolean;
    /** 사람 이름 물음(PR #89 4차): 답 · 보내기 전 물음 · 보낸 글에서 찾은 확실 이름 — 화면 메모리에만(collect() 에 넣지 않음) */
    answers: NameAnswers;
    asks: AskItem[];
    /** 다 답하기 전에 [AI 로 글 만들기]를 눌렀다(물음 상자 위 안내 줄을 보인다) */
    askFirst: boolean;
    names: string[];
    /** 자료로 만들기에서 온 문장(W-H) — 새로 고침 뒤에도 기기 보관본의 ai.from 으로 안다 */
    fromExtract: boolean;
    /**
     * 통신 끊김 · 시간 초과 뒤 되찾기(계획서 Kq7Vm2Rx9Tn4Wb8, ../ai-recover.ts) — 화면 메모리에만(collect() 에 넣지 않음).
     * started = 서버가 아직 만드는 중([AI 로 글 만들기]를 숨기고 [결과 불러오기]만), lost = 기록을 못 찾음([결과 불러오기]를 함께 보임).
     * request · names · allowTerms 는 끊긴 요청 그대로(맞대기 · 화면 재검사에 쓴다)
     */
    recover: AiRecover | null;
    /** 되찾은 뒤 결과 위 한 줄(불러옴 · 앞선 요청 걸림 · 실패) */
    recoverNotice: string;
  } = { memo: '', again: '', attempts: 0, left: AI_TRIES, runIds: [], result: null, lastRequest: null, busy: false, used: null, usedRequest: null, sourcesSaved: false, answers: noAnswers(), asks: [], askFirst: false, names: [], fromExtract: false, recover: null, recoverNotice: '' };
  /**
   * 입시정보(admission_info) 화면 메모리: 참고 자료(붙여 넣은 모집 요강 — 기기 보관본 · template_data 에 넣지 않음, 메모와 같은 원칙)와
   * [공개] 전 노란 표시 확인 칸(저장하지 않는 화면 확인 — 입시정보 계획서 1-F). 메모는 ai.memo 를 같이 쓴다.
   */
  const adm = { reference: '', refChecked: false };
  /**
   * 수업 살펴보기 AI 상태(화면 P5 — 화면 메모리에만: 새로 고침 뒤에는 처음부터). facts = 서버가 사진에서 읽은 자료표(가린 뒤), dropped = 선생님이 지운 줄,
   * questions · picks = 되묻기(물음 · 고른 답), memory = 이 화면에서 앞서 고른 답(같은 물음이 다시 오면 채움), sent = 글을 만든 답(다시 만들기에 그대로),
   * photos = 부를 때의 사진 차례([이미지 n] 맞춤), request · used = 기록(post_sources)에 남길 요청, autoTitle = 저장하려고 넣은 임시 제목('어떤 수업' 줄)
   */
  const look: {
    facts: LookFact[] | null;
    dropped: number[];
    questions: LookQuestion[] | null;
    picks: Record<string, LookPick>;
    memory: Record<string, LookPick>;
    filled: number;
    sent: LookAnswer[] | null;
    photos: string[];
    result: LookDone | null;
    request: LookRequest | null;
    used: LookRequest | null;
    again: string;
    autoTitle: string;
    /** 서버 알림: 이 글의 앞선 기록에 물음이 있었다(알림만) */
    askedBefore: boolean;
    /** 서버가 찾은 이름 의심(자료표 · 물음 글 · 확인 필요 응답) — 그 낱말이 요청에 남아 있는 동안 묻는다 */
    serverAsks: AskItem[];
  } = { facts: null, dropped: [], questions: null, picks: {}, memory: {}, filled: 0, sent: null, photos: [], result: null, request: null, used: null, again: '', autoTitle: '', askedBefore: false, serverAsks: [] };
  /** [참고] 빼기로 뺀 값(화면에 있는 동안 [빼기 되돌리기] — 새 AI 글을 넣으면 지움) */
  let conceptUndo: unknown = undefined;
  /**
   * [이 글 쓰기] · [AI 글을 고쳐 쓰기] 전의 글(미리보기 [AI 글 넣기 전으로 되돌리기] 한 번 — 관리자 점검 ai-side-1221 G10).
   * 화면 메모리에만 둔다(기기 보관본에 넣지 않음). 되돌리면 비운다.
   */
  let aiUndo: {
    title: string;
    summary: string;
    body: string;
    /** 수업 살펴보기: AI 가 [참고]를 넣기 전 값(틀 자료의 concept 한 칸만 — 반 표 · 사진 확인 등 다른 칸은 되돌리지 않는다) */
    concept?: { before: unknown };
    cover: string | null;
    coverAuto: boolean;
    /** AI 가 대표 사진으로 정한 주소(정하지 않았으면 없음). 되돌릴 때 대표가 아직 이 사진일 때만 앞 값으로 */
    coverSet?: string;
    used: AiUsed | null;
    usedRequest: AiRequest | null;
    sourcesSaved: boolean;
    lookUsed: LookRequest | null;
  } | null = null;
  /**
   * 방금 [AI 글 넣기 전으로 되돌리기]를 했다: 미리보기 옆 칸(되돌리기 단추 자리)에 한 줄로 알린다 — 화면 아래에 뜨는 알림(toast)은
   * 본문 칸 첫 줄을 덮었다(1221b G4). 화면 읽기 도구에는 걸음 알림 자리(announcer)로. 다시 AI 글을 넣으면 지운다
   */
  let aiUndone = false;
  /** 수업 살펴보기 · 학습노트 [이 글 쓰기]가 칸을 비우기 전에 이미 담아 두었다(useAi 가 다시 담지 않게) */
  let undoTaken = false;
  const takeUndo = (): void => {
    aiUndone = false;
    aiUndo = { title: state.title, summary: state.summary, body: state.body, cover: state.cover, coverAuto, used: ai.used, usedRequest: ai.usedRequest, sourcesSaved: ai.sourcesSaved, lookUsed: look.used };
  };
  /** 물음에 답하는 중이거나 만드는 중인가(나갈 때 한 번 알림 — 답 · 자료표는 화면 메모리에만) */
  /** 사진을 읽어 글을 만드는 틀(수업 살펴보기 · 학습노트 및 우수일기 — 관리자 점검 1220 (가) 1) */
  const isLook = (): boolean => isLookTemplate(state.template);
  const lookTpl = (): LookTemplate => (state.template === 'study_note' ? 'study_note' : isMisc(state.template) ? 'center_misc' : 'class_look');
  const lookActive = (): boolean => isLook() && (ai.busy || (look.questions !== null && look.result === null));
  let admPanel: AdmissionPanel | null = null;
  /**
   * 총괄 관리자의 새 공지(개강반 · 설명회 …) 센터 칸: 처음에는 "센터를 고르세요"이고 통합은 고르는 보기 하나(원장 결정 2026-12-21 —
   * 앞서는 통합이 기본값이라 고르지 않고 끝까지 가면 통합으로 공개됐다). 맨 위 "센터 선택"에서 센터를 골라 두고 들어오면 그 센터를 고른 것으로 본다.
   * null = 아직 칸을 만지지 않음(저장된 글 · 센터가 이미 있으면 고른 것). 입시정보(통합 전용) · 소식지(센터 필수 칸)는 그대로.
   * 값(centerPicked)은 보관본을 이어 쓸 때(resume)도 쓰므로 state 바로 아래에 둔다.
   */
  const centerChosen = (): boolean => centerPicked ?? (row !== null || state.center_id !== null);
  const centerMustPick = (): boolean => isOwner && !row && typeOf() === 'notice' && !isAdm() && !isNl() && canPickCenter(ctx);
  /** 센터 칸의 통합 보기 값(DB 에는 center_id null) */
  const HUB_VALUE = 'hub';
  /**
   * 자료로 만들기 기록(post_sources.input.extract — 가린 원문 · 사실 조각, W-H). 화면 메모리에만 둔다(메모와 같은 원칙 — 기기 보관본에 넣지 않음).
   * 저장된 글은 서버 기록에서 읽어 둔다 — AI 문장 기록을 다시 쓸 때(upsert) 자료 기록이 지워지지 않게 합친다.
   */
  let ext: Record<string, unknown> | null = handoff ? handoff.extract : null;
  /** 문서 속 그림 사진 후보(docPhotoBox). on = 고름 */
  // bad = 브라우저가 열지 못한 그림(썸네일 error) — 고를 수 없게 표시한다
  interface DocPic { file: File; url: string | null; on: boolean; bad?: boolean; kind: MfImageKind | null }
  /** 가리기 화면으로 보낸 사진 후보 — 가리기를 마치지 않고 닫으면 후보로 되돌린다 */
  const sentPics = new Map<File, DocPic>();
  let docPics: DocPic[] = (handoff?.docImages ?? []).map((file, i) => ({ file, url: null, on: false, kind: handoff?.docKinds?.[i] ?? null }));
  if (handoff?.used) {
    ai.used = handoff.used;
    ai.fromExtract = true;
  }
  for (const w of handoff?.notNames ?? []) names.set(w, true);
  names.confirm(handoff?.names ?? []);
  const hidden = handoff?.hidden ?? null;
  if (handoff?.memo) ai.memo = handoff.memo;
  if (handoff?.reference) adm.reference = handoff.reference;
  /** 넘겨받은 화면 맨 위 안내(주요 정보 걸음) */
  const handoffNote = handoff?.note ?? '';
  /**
   * 넘겨받은 자료 글([AI 에게 전할 말]) · 사진 후보는 화면 메모리에만 있다(기기 보관본 · 임시저장에 넣지 않는 메모 원칙) — 새로 고치거나 떠나면 사라진다.
   * 남아 있는 동안 주요 정보 맨 위에 한 줄 알리고, 새로 고치거나 떠나려 하면 브라우저가 한 번 묻는다(채점 #309 −3). 확인 요청을 보낸 뒤 · 소식지(사진 칸 없음)는 묻지 않는다.
   */
  // 소식지도 사진 후보 · 넘겨받은 자료 글(AI 소식 문장 자료)을 화면 메모리에만 두므로 같이 안내하고 떠나기 전에 묻는다(PR #315 — !isNl() 뺌)
  const handoffHeld = (): boolean => !afterRequest && (docPics.some((p) => !p.bad) || Boolean(handoff?.memo && ai.memo.trim()));
  // 이 화면에서 읽어 넣은 글([그림 글자 읽기] · [문서 올리기(PDF)] → [AI 에게 전할 말] 등) · PDF 속 그림 후보도 화면 메모리에만 — 같이 떠나기 전에 묻는다
  let readHeld = false;
  /** 화면 안 링크의 물음에 이미 [확인]으로 답함 — 브라우저가 같은 것을 또 묻지 않게 */
  let leaving = false;
  window.addEventListener('beforeunload', (e) => {
      // 틀을 고르기 전의 가져온 글자도 화면 메모리에만 — 메뉴 · 새로 고침으로 떠나도 묻는다(PR 398 채점 −1)
      if (leaving) return;
      if (!carried() && !handoffHeld() && !(readHeld && !afterRequest && (picMemo().trim() !== '' || docPics.some((p) => !p.bad)))) return;
      e.preventDefault();
      e.returnValue = '';
    });
  /**
   * 저장된 글: 이미 쓴 AI 문장 기록(post_sources)을 읽어 둔다 — 걸린 초안을 넣은 글이면 확인 요청 · 공개 전에 남은 문장을 본다(ai-sources.ts leftoverHits).
   * 읽지 못하면 aiLoadFailed — 요청 · 공개할 때 다시 읽고, 그래도 못 읽으면 막는다.
   */
  let aiLoadFailed = false;
  /**
   * 저장 전 새로 고침 · 이 기기 보관본으로 이어 하기: 보관본의 AI 문장(기록 번호 · 초안 · 통과 여부 · 걸린 곳)을 되살린다 —
   * 걸린 문장 남음 검사와 원본 기록이 새로 고침 뒤에도 그대로 되게. 서버 기록을 이미 읽었으면(sourcesSaved) 서버 것을 쓴다.
   */
  function restoreAi(d: Draft | null): void {
    if (!d || d.ai === undefined || ai.sourcesSaved) return;
    const fromExtract = (d.ai as { from?: unknown } | null)?.from === 'extract';
    // 설명회 글도 AI 문장을 보관한다(관리자 점검 1220 (가) 2 — 만들기 걸음을 열었다. 앞서는 자료로 만든 글만)
    const kept = readAiOutput(d.ai);
    if (!kept) return;
    ai.used = kept;
    ai.usedRequest = null;
    // 자료로 만든 글(W-H): 자료 원문은 보관하지 않았으므로 저장할 때 "자료 원문 기록 없음"으로 남긴다
    ai.fromExtract = fromExtract;
  }
  restoreAi(resumed);
  /**
   * 메모 채우기(W-C, ../editor/memo-fill.ts). memo · 표시의 원문 조각 · 되돌리기 값은 화면 메모리에만 둔다.
   * 기기 보관본에는 남은 노란 칸(칸 이름 · 값 · 짐작 종류)만 넣는다(collect() — 새로 고침 뒤에도 [맞음] 전에는 다음으로 가지 않게).
   */
  const fill: {
    memo: string;
    marks: Map<MarkKey, FillMark>;
    undo: { templateData: unknown; event: EventForm; title: string } | null;
    /** [노란 칸 모두 맞음]으로 확인한 칸(되돌리기용). 채우기 · 되돌리기를 다시 하면 비운다 */
    okAll: MarkKey[] | null;
    /** counts 가 있으면 결과 줄은 남은 노란 칸 수로 그릴 때마다 다시 만든다(paintFill — [맞음] · 고치기 뒤 줄어든다) */
    result: { text: string; notes: string[]; tone: 'ok' | 'error'; counts?: { filled: number; differs: number; cut: number; hadGuesses: boolean } } | null;
  } = { memo: '', marks: new Map(), undo: null, okAll: null, result: null };
  /** 소식지 W-D(../editor/newsletter.ts): 일정 메모 · 노란 칸 · 되돌리기 · 지난달 가져오기 상태 — 걸음을 오가도(패널을 다시 만들어도) 남는다 */
  let nlFill = nlFillState();
  function resetFill(): void {
    fill.memo = '';
    fill.marks = new Map();
    fill.undo = null;
    fill.okAll = null;
    fill.result = null;
    enrolledHint = '';
    nlFill = nlFillState();
    past.rows = null;
    past.say = '';
    past.error = '';
  }
  /**
   * AI 없이 가져온 글(handoff.fillMemo)을 그 틀의 메모 칸에 둔다 — 틀 고르기에서 틀을 바꾸면 resetFill 이 비우므로 다시 넣는다.
   * 소식지는 머리말이 짧은 첫 문단이라 자료 글 전체를 본문(머리말)에 두지 않는다(다른 틀로 바꾸면 본문으로 되돌린다).
   */
  function seedFill(): void {
    const memo = handoff?.fillMemo;
    if (!memo || !state.template) return;
    fill.memo = memo;
    nlFill.memo = memo;
    if (handoff.step !== 'pick') return;
    if (state.template === 'newsletter') {
      if (state.body === handoff.body) state.body = '';
    } else if (!state.body) state.body = handoff.body;
  }
  seedFill();
  /** 보관본의 남은 노란 칸을 되살린다(원문 조각 없이) */
  function restoreFill(d: Draft | null): void {
    names.addKeys(d?.nameKeys ?? []);
    for (const p of pendingFrom(d?.fill)) fill.marks.set(p.key, { state: 'guess', value: p.value, quote: '', guess: p.guess });
    // 소식지 일정의 노란 칸(nl.<자리>.<칸>)
    const nlMarks = nlMarksFrom(d?.fill);
    if (nlMarks.size) nlFill.marks = nlMarks;
  }
  /** 지난 학급개설안내에서 반 가져오기(W-C A6) — 열림 · 불러온 글 · 알림 */
  const past: { open: boolean; loading: boolean; error: string; say: string; rows: { id: number; title: string; date: string; classes: ClassRow[] }[] | null } = {
    open: false,
    loading: false,
    error: '',
    say: '',
    rows: null,
  };
  restoreFill(resumed);
  if (row && row.template !== 'event_notice') {
    const src = await loadAiSources(ctx.supabase, row.id);
    if (src.error) aiLoadFailed = true;
    else if (src.used) {
      ai.used = src.used;
      ai.sourcesSaved = true;
    }
    const saved = src.input && typeof src.input === 'object' ? (src.input as Record<string, unknown>).extract : undefined;
    if (saved && typeof saved === 'object') ext = saved as Record<string, unknown>;
  }
  /** 원장님이 확인 대기 · 공개 소식지를 고치는 중(임시저장 없음 — 임시저장은 방문자 화면에서 내리는 것) */
  const fixing = (): boolean => isOwner && row !== null && statusOf(row) !== 'draft';
  /** 원장님이 연 공개 글(설명회·간담회는 짝 칸에서 내린다) */
  const canUnpublish = (): boolean => isOwner && row !== null && statusOf(row) === 'published' && row.template !== 'event_notice';
  /**
   * 마지막 버튼: 원장님이 확인 대기 · 공개 글을 고칠 때는 [고쳐서 공개] 하나(글쓰기 화면 · 확인 대기 화면과 같은 이름 — 송도 샘플 2026-12-16,
   * 예전에는 공개 글이면 [저장]이었다). 공개 글을 고친 뒤 안내(다시 빌드 뒤 바뀜)는 그대로 wasPublished 로 가른다.
   */
  const fixLabel = (): string => ACTION_LABEL['fix-publish'];
  /** 공개 글은 센터 칸을 잠근다(공개 글의 센터를 바꿔 저장하는 길을 두지 않는다 — DB 는 원장님의 센터 변경을 막지 않는다, N3) */
  function centerLocked(): boolean {
    return row !== null && statusOf(row) === 'published';
  }
  /** 화면 제목: 원장님이 확인 대기 · 공개 글을 고칠 때는 "글 만들기"가 아니라 고치기(N9) */
  function screenTitle(): string {
    if (askMode) return '공개 글 수정 요청';
    if (!fixing()) return '글 만들기';
    return row && statusOf(row) === 'published' ? '공개 글 고치기' : '확인 대기 글 고치기';
  }
  function setScreenTitle(): void {
    const text = screenTitle();
    const h1 = document.querySelector<HTMLElement>('.adm-h1');
    if (h1 && h1.textContent !== text) h1.textContent = text;
    document.title = document.title.replace(/^(글 만들기|공개 글 고치기|확인 대기 글 고치기|공개 글 수정 요청)/, text);
  }

  /** 메모 채우기 표시가 가리키는 칸의 지금 값(칸이 없으면 null — 그 표시는 쓰지 않는다) */
  function markValue(key: MarkKey): string | null {
    // 설명회 제목은 글 제목(state.title — 관리자 점검 1220 (가) 7)
    if (key === EVENT_TITLE_KEY) return isEv() ? state.title.trim() : null;
    if (key.startsWith('ev.')) return isEv() ? eventValue(state.event, key.slice(3) as EventFillKey) : null;
    const m = /^(\d+)\.([a-z_]+)$/.exec(key);
    if (!m || state.template !== 'class_open') return null;
    const r = classesFrom(state.templateData)[Number(m[1])];
    return r ? classValue(r, m[2] as ClassMarkKey) : null;
  }
  /** 아직 [맞음]을 누르지 않은(값도 고치지 않은) 노란 칸 */
  const guessKeys = (): MarkKey[] => openGuesses(fill.marks, markValue);

  // ── 기기 보관
  function collect(): Draft {
    const pending = [...pendingOf(fill.marks, markValue), ...(isNl() && nl ? nl.pending() : [])];
    return {
      v: 1,
      savedAt: Date.now(),
      baseUpdatedAt: row ? stamp() || null : null,
      fields: {
        center_id: state.center_id,
        title: state.title,
        category: state.category,
        summary: state.summary,
        body: state.body,
        pinned: state.pinned,
        consent: state.consent,
      },
      template: dbTemplate(state.template),
      // 센터 이모저모(DB 틀 없음 — 보관본에는 표시만)
      ...(isMisc(state.template) ? { misc: true } : {}),
      // 총괄 관리자의 새 공지: 센터를 골랐나(통합 = center_id null 과 고르지 않음을 가름 — PR #291 채점 막힘 2)
      ...(centerMustPick() ? { centerPicked: centerChosen() } : {}),
      // 설명회·간담회: 틀 자료(다루는 내용) 옆에 일정 입력 값을 함께 보관한다(서버에는 일정 표로 따로 간다)
      templateData: isEv() ? { ...(tdata() ?? {}), event: { ...state.event } } : withPlain(withChecks(state.templateData)),
      cover: state.cover,
      images: state.images,
      files: state.files,
      fresh: [...fresh],
      ...(photos?.waiting() ? { photosLeft: photos.waiting() } : {}),
      step,
      // AI 문장: 초안 · 걸린 곳까지만(메모 · 보낸 자료는 보관하지 않음)
      ...(ai.used
        ? {
            ai: {
              run_id: ai.used.run_id,
              run_ids: ai.used.run_ids,
              title: ai.used.title,
              summary: ai.used.summary,
              body: ai.used.body,
              passed: ai.used.passed,
              hits: ai.used.hits,
              ...(ai.fromExtract ? { from: 'extract' } : {}),
              // 입시정보: 허용 낱말 · 출처(확인 상자 — 새로 고침 뒤에도). 참고 자료 원문 · 메모는 넣지 않는다
              ...(ai.used.allowed ? { allowed: ai.used.allowed } : {}),
            },
          }
        : {}),
      // 메모 채우기의 남은 노란 칸(메모 글자 · 원문 조각은 넣지 않는다)
      ...(pending.length ? { fill: pending } : {}),
      // 이름으로 정해진 낱말의 맞춰 보기용 값(이름 글자가 아님) — 새로 고침 뒤에도 막게
      ...(names.keys().length ? { nameKeys: names.keys() } : {}),
    };
  }
  function storeNow(): void {
    window.clearTimeout(timer);
    timer = undefined;
    if (!dirty || !state.template || conflict) return;
    // 공개 글: 원장님이 고칠 때(fixing) · 센터 관리자가 수정 요청으로 고칠 때(asking)만 보관한다(PR #259 채점 막는 문제 4)
    if (row && statusOf(row) !== 'draft' && !fixing() && !asking()) return;
    const d = collect();
    const keep = row ? offer(d) : true;
    const ok = keep ? saveDraft(keyNow(), d) : (clearDraft(keyNow()), false);
    storeFailed = keep && !ok;
    // 확인 요청 · 수정 요청을 보낸 뒤에는 "서버에는 저장 전"을 남기지 않는다(관리자 점검 1219 C-5)
    autosaveText = ok && !afterRequest ? `이 기기에 자동 보관 ${formatDateTime(new Date(d.savedAt).toISOString()).slice(-5)} · ${KEEP_NOTE}${((k) => keepMaskNote(k.masked, k.lines))(keepSafe(d))} · 서버에는 저장 전` : '';
    const el = root.querySelector('[data-autosave]');
    if (el) el.textContent = autosaveText;
  }
  function changed(): void {
    dirty = true;
    unsaved = true;
    drops?.update({ cover: state.cover, images: state.images, files: state.files }, publishedOnce(row) && !askMode);
    const err = root.querySelector<HTMLElement>('[data-post-error]');
    if (err) err.hidden = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(storeNow, AUTOSAVE_MS);
  }
  // 화면이 가려질 때 · 창을 닫을 때 · 로그아웃 직전 보관, 보관하지 못한 고친 내용이 있으면 창 닫기 경고(글쓰기 화면과 같은 조각)
  const stopStore = autoStore(storeNow, () => (dirty && storeFailed) || lookActive());
  // 화면을 다시 그리기 전(머리글 센터 선택) · 다른 탭 로그아웃: 쓰던 내용을 보관하고(로그아웃이면 보관하지 않음 — draft.ts) 감시를 끈다(N3).
  // 다시 그린 화면은 그 보관본으로 이어 쓰기를 묻는다.
  onUnmount(() => {
    storeNow();
    window.clearTimeout(timer);
    stopStore();
    stopStep?.();
    stopStep = null;
  });
  // 글 하나를 고치는 동안에는 머리글 센터 선택을 숨긴다(이 글의 센터는 화면의 센터 칸 · 요청할 글 카드에 보인다, N3 · N9)
  if (row) hideScope();
  setScreenTitle();

  function markNav(): void {
    markNavHref(listHref());
  }

  // ── 지금 글(미리보기 · 검사 · 저장이 같은 값을 쓴다)
  function current(): Post {
    const type = typeOf();
    autoFields();
    syncCategory();
    return {
      id: row?.id ?? 0,
      type,
      center_id: state.center_id,
      category: state.category || null,
      title: state.title.trim() || '(제목 없음)',
      summary: state.summary.trim() || null,
      body: state.body,
      cover_url: state.cover,
      images: state.images,
      attachments: state.files,
      pinned: state.pinned,
      status: statusOf(row),
      published_at: (row && str(row.published_at)) || new Date().toISOString(),
      updated_at: null,
      created_at: null,
      template: dbTemplate(state.template),
      template_data: tdata(),
    };
  }
  /** 미리보기 · 저장에 쓰는 일정 값: 대상 학년 · 재원생 대상이 잠긴 동안(targetLocked)은 두 칸을 비운 값 — 저장되지 않을 값을 있는 것처럼 보이지 않게 */
  function evOut(): EventForm {
    return targetLocked() ? { ...state.event, target_grades: [], enrolled_only: false } : state.event;
  }
  /**
   * 두 칸이 없다고 정해졌을 때(eventCols 'no'): 메모 · 자료 · 보관본에서 온 대상 학년은 지우지 않고 "대상 덧붙이는 말" 앞에 글자로 옮기고
   * (60자 한도는 저장 전 검사가 알린다), 재원생 대상은 끈다.
   */
  function dropEventTarget(): void {
    const g = formatTargetGrades(state.event.target_grades);
    const t = state.event.target.trim();
    if (g && !t.includes(g)) state.event.target = [g, t].filter(Boolean).join(' ');
    state.event = { ...state.event, target_grades: [], enrolled_only: false };
  }
  function settleEventCols(ok: boolean): void {
    if (eventCols !== 'pending') return;
    eventCols = ok ? 'yes' : 'no';
    if (!ok) dropEventTarget();
  }
  /** 미리보기에 그릴 글: 소식지는 정상수업 · 휴원을 고르지 않은 공휴일을 뺀다(방문자 화면이 어느 쪽으로도 지어내지 않게) */
  function previewPost(): Post {
    const p = current();
    if (isEv()) {
      // 설명회·간담회: 짝 일정을 함께 넘겨 방문자와 같은 일시 · 장소 · 대상 상자를 그린다(post-event.ts, 정원은 넘기지 않음)
      const v = validateEventForm(evOut(), state.title).values;
      const event = v ? previewEvent({ ...v, is_closed: eventRow?.is_closed === true }, { id: eventRow?.id, center_id: p.center_id }) : null;
      return { ...p, event } as Post;
    }
    // 수업 살펴보기: 확인 전 AI [참고]도 미리보기에는 그린다(읽고 확인하는 곳 — 저장 자료는 그대로, ../editor/look-concept.ts previewConcept)
    if (state.template === 'class_look') return { ...p, template_data: previewConcept(p.template_data ?? null) };
    return isNl() ? { ...p, template_data: nlPreviewData((p.template_data ?? null) as Record<string, unknown> | null) } : p;
  }
  /** 정상수업 · 휴원을 고르지 않은 공휴일 수 */
  function unsetHolidays(): number {
    return isNl() && nl ? nl.value().holidays.filter((x) => x.open === null).length : 0;
  }
  /**
   * 틀이 정하는 분류(센터 이야기의 요점 상자 틀 — 수업 살펴보기 · 우수 학습노트, 계획서 1-C). 분류 칸을 숨기고 이 값을 넣는다.
   * 틀 없는 직접 쓰기 글 · 그 밖의 틀은 null(지금처럼 고른다).
   */
  function autoCategory(): string | null {
    // 센터 이모저모: 분류가 곧 글의 꼴(칸을 숨기고 센터 이모저모로)
    return isMisc(state.template) ? DIRECT_STORY_CATEGORY : templateCategory(state.template);
  }
  function syncCategory(): void {
    const c = autoCategory();
    if (c !== null) state.category = c;
  }
  /** 사진이 가리기를 거치는 글(센터 이야기 · 공지 · 입시정보 — 사진 칸이 있는 글 모두)인가 — ../template-gate.ts maskedPhotos */
  function masked(): boolean {
    return maskedPhotos(typeOf(), dbTemplate(state.template));
  }
  /**
   * 틀 자료에 사진 가림 기록을 붙인다(센터 이야기 글, 사진이 있을 때만 — 사진 차례대로, 뺀 사진의 기록은 버림).
   * 사진이 없으면 붙이지 않는다(넣은 값이 없는 틀 자료는 지금처럼 null).
   */
  function withChecks(data: unknown): Record<string, unknown> | null {
    const base = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
    if (!masked() || !state.images.length) return base;
    const rest = { ...(base ?? {}) };
    delete rest.photo_checks;
    return { ...rest, photo_checks: orderChecks(state.images.map((i) => i.url), state.checks) };
  }
  /** 요점 상자 자료 가운데 입력 칸이 없는 정리 그림(points · timeline) — 다시 저장할 때 잃지 않게 */
  function factsVisuals(data: unknown): Record<string, unknown> {
    const r = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
    return Object.fromEntries(Object.entries(r).filter(([k]) => k === 'points' || k === 'timeline'));
  }
  /** 저장할 틀 자료: 반 목록 · 소식지 틀이면 그 자료, 요점 상자 틀이면 factsSaveData(아는 칸만, 넣은 값이 없거나 걸리면 null), 자료 없는 틀이면 null. 센터 이야기 글은 사진 가림 기록을 붙인다(withChecks) */
  function tdata(): Record<string, unknown> | null {
    const data = rawTdata();
    return withPlain(masked() ? withChecks(data) : data);
  }
  /** "사진 위에 제목 얹지 않기" 체크를 틀 자료에 적는다(센터 이야기 카드는 처음부터 얹지 않아 적지 않는다) */
  function withPlain(data: Record<string, unknown> | null): Record<string, unknown> | null {
    return withCoverPlain(data, state.coverPlain && typeOf() !== 'story');
  }
  /** 사진 칸 끝의 체크 하나 */
  function plainField(): HTMLElement | null {
    if (typeOf() === 'story') return null;
    return coverPlainField(state.coverPlain, typeOf() === 'admission', (on) => {
      state.coverPlain = on;
      changed();
    }).el;
  }
  function rawTdata(): Record<string, unknown> | null {
    if (!state.template || isMisc(state.template)) return null;
    // 입시정보: 입력 칸 값에서 빈 줄을 버리고 아는 칸만(../editor/admission-fields.ts admissionClean — 참고 자료 · 메모는 들어 있지 않다)
    if (state.template === 'admission_info') return admissionClean(admissionRaw(state.templateData)).data as unknown as Record<string, unknown>;
    // 입력 조각과 같은 손질(앞뒤 빈칸 · 빈 줄 뺌)을 거친 값으로 — 검사(problems)와 저장이 같은 값을 본다
    // 이 화면에 칸이 없는 정리 그림(points · timeline)은 연 값 그대로 함께 넣는다(다시 저장해도 잃지 않게)
    // 수업 살펴보기 [참고](template_data.concept — 칸 조각 밖 자료)는 손질 뒤에 다시 붙인다(../editor/look-concept.ts — 저장 때 사라지지 않게)
    if (isFactsTemplate(state.template)) {
      const value = factsValue(state.template, factsFrom(state.template, state.templateData));
      const saved = factsSaveData(state.template, { ...factsVisuals(state.templateData), ...value }) as Record<string, unknown> | null;
      return state.template === 'class_look' ? withConcept(saved, state.templateData) : saved;
    }
    const kind = TEMPLATES[state.template].data;
    if (kind === 'newsletter' && nl) return nl.data();
    // 설명회·간담회: 다루는 내용만(일정 칸은 events 표 — post-event-input.ts)
    if (kind === 'event_notice') return { topics: topicsOf(state.templateData).map((x) => x.trim()) };
    if (kind !== 'class_open' && kind !== 'newsletter') return null;
    const v = state.templateData;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  }

  // ── 소식지: 달 · 자동 제목/요약 · 같은 센터 · 같은 달 소식지
  const isNl = () => state.template !== null && tplDef(state.template).data === 'newsletter';
  /** 설명회·간담회 틀인가 */
  const isEv = () => state.template === 'event_notice';
  /**
   * 통합 입시정보 틀인가(입시정보 계획서 1-I W-E). 이 분기 안에서만 입시정보 칸 · 확인 상자를 그린다 —
   * 메모 채우기(W-C fillsMemo · pastBox) · 소식지(W-D isNl) · 설명회(isEv) · 자료로 만들기(W-H) 길은 isAdm() 일 때 지나지 않는다.
   */
  const isAdm = () => state.template === 'admission_info';
  /** AI 를 부르는 틀(요청 모양이 정해진 틀)이면 그 코드 */
  const aiTpl = (): AiRequestTemplate | null =>
    state.template === 'class_open' || state.template === 'event_notice' || state.template === 'admission_info' || state.template === 'general_notice' ? state.template : null;
  /** 일반 공지(메모 한 덩어리 → AI — 원장님 요구 2026-12-16) */
  const isGen = (): boolean => state.template === 'general_notice';
  /** 지금 칸 값으로 AI 요청 만들기(만들기 · 물음 다시 보기 · 기록 다시 만들기가 같은 값을 쓴다) */
  const aiRequest = (template: AiRequestTemplate, memo: string, again: string, answers = ai.answers) =>
    buildRequest({
      template,
      center_id: state.center_id,
      post_id: row?.id ?? null,
      templateData: tdata(),
      eventKind: state.event.kind,
      category: state.category,
      reference: adm.reference,
      memo,
      again,
      answers,
    });
  /** 입시정보 [임시저장]: 제목이 생기기 전(AI 문장을 넣기 전)에는 버튼을 두지 않는다(제목 칸은 미리보기 걸음에 있다 — 쓰던 내용은 이 기기에 자동 보관) */
  const canDraft = (): boolean => !fixing() && (!isAdm() || state.title.trim() !== '');
  let nl: NewsletterPanel | null = null;
  /** 같은 센터 · 같은 달에 이미 있는 다른 소식지(없으면 null) */
  let existing: Row | null = null;
  let existingKey = '';
  function nlMonth(): string {
    if (nl) return nl.value().month;
    return nlFrom(state.templateData, row && typeof row.newsletter_month === 'string' ? row.newsletter_month.slice(0, 7) : '').month;
  }
  /** 제목 · 요약은 자료에서 만든다(방문자 화면 · 목록과 같은 규칙, 입력 칸 없음) */
  function autoFields(): void {
    if (!isNl()) return;
    const month = nlMonth();
    const data = tdata();
    state.title = month ? newsletterTitle(month) : '';
    const events = data && Array.isArray(data.events) ? data.events : [];
    state.summary = month ? newsletterSummary({ month, events: events as never[] }, state.center_id ? ctx.centerName(state.center_id) : null) : '';
  }
  async function checkExisting(): Promise<Row | null> {
    const month = nlMonth();
    const center = state.center_id;
    const key = `${center}|${month}`;
    existingKey = key;
    existing = null;
    if (!isNl() || !month || !center) {
      drawExisting(null);
      return null;
    }
    const { data, error } = await ctx.supabase
      .from('posts')
      .select('id, status, published_at, return_reason, updated_at, title')
      .eq('template', 'newsletter')
      .eq('center_id', center)
      .eq('newsletter_month', `${month}-01`);
    if (existingKey !== key) return existing;
    if (error) {
      drawExisting(null, `같은 달 소식지가 있는지 확인하지 못했습니다. ${loadErrorText(error)}`);
      return null;
    }
    existing = ((data ?? []) as Row[]).find((r) => r.id !== row?.id) ?? null;
    drawExisting(existing);
    return existing;
  }
  function drawExisting(found: Row | null, error = ''): void {
    const slot = nl?.notice;
    if (!slot) return;
    if (error) {
      slot.replaceChildren(h('p', { class: 'adm-form__error', role: 'alert', 'data-nl-exists-error': '' }, error));
      return;
    }
    if (!found) {
      slot.replaceChildren();
      return;
    }
    const kind = existingKind(found);
    slot.replaceChildren(
      h(
        'div',
        { class: 'adm-return-box', role: 'status', 'data-nl-exists': kind },
        h('p', { class: 'adm-return-box__t' }, `${state.center_id ? ctx.centerName(state.center_id) : ''} ${monthLabel(nlMonth())} 소식지가 이미 있습니다(${EXISTING_LABEL[kind]}).`),
        h('p', {}, existingText(kind, isOwner)),
        h('a', { class: 'adm-btn adm-btn--small', href: `/admin/write/?id=${found.id}`, 'data-nl-exists-open': String(found.id) }, '그 소식지 열기'),
      ),
    );
  }

  /** 걸음을 넘기거나 저장하기 전 검사. final: 확인 요청 · 공개(동의 확인까지) */
  /** 같은 달 소식지가 있어 막을 때(위 안내 상자의 [그 소식지 열기]로 연다 — 이 화면은 저절로 열지 않는다) */
  const EXISTS_TEXT = (month: string) => `${monthLabel(month)} 소식지가 이미 있습니다. 새로 만들 수 없습니다. 위의 [그 소식지 열기]로 그 글을 여세요.`;
  /** 문제 한 줄: 소식지는 화면에 보이는 대로(일정은 날짜 · 내용으로) 부른다 */
  const lineOf = (p: TemplateProblem): string => (isNl() && nl ? nlProblemLine(p, nl.value()) : problemLine(p));
  function problems(final: boolean, draftOnly = false, forPreview = false, forMake = false): Problem | null {
    const type = typeOf();
    if (!state.template) return { message: '틀을 고르세요.', step: 'pick' };
    // 여러 센터를 맡은 센터 관리자가 "맡은 센터 전체"에서 시작한 새 글: 센터부터 고르게(센터 관리자는 통합 글을 쓰지 않는다 — DB 도 막음)
    if (!isOwner && type !== 'admission' && !state.center_id) return { message: '센터를 고르세요.', field: 'center_id', step: 'info' };
    // 총괄 관리자의 새 공지 · 설명회: 기본값(통합) 없이 고른 뒤에만 다음으로(원장 결정 2026-12-21 — 통합도 고르는 보기, 임시저장은 된다)
    if (!draftOnly && centerMustPick() && !centerChosen()) return { message: MAKE_TEXT.centerPick, field: 'center_id', step: 'info' };
    const soon = templateBlockText(dbTemplate(state.template));
    if (soon) return { message: soon, step: 'pick' };
    // 메모 채우기의 노란 칸(짐작 값)을 확인하기 전에는 다음 걸음 · 확인 요청 · 공개로 가지 않는다(임시저장은 된다)
    if (!draftOnly) {
      const open = guessKeys();
      if (open.length) return { message: FILL_TEXT.pending(open.length), field: `memo:${open[0]}`, step: 'info' };
      // 소식지 일정 메모의 노란 칸(W-D)
      const nlOpen = isNl() && nl ? nl.guesses() : 0;
      if (nlOpen) return { message: FILL_TEXT.pending(nlOpen), field: 'nl-guess', step: 'info' };
    }
    if (isNl()) {
      const month = nlMonth();
      if (!state.center_id) return { message: '센터를 고르세요.', field: 'center_id', step: 'info' };
      if (!month) return { message: '달을 고르세요.', field: 'month', step: 'info' };
      if (existing) return { message: EXISTS_TEXT(month), field: 'month', step: 'info' };
      if (draftOnly) return null;
      // 확인 요청 · 공개와 같은 관문(../template-gate.ts). 미리보기는 정상수업 · 휴원을 고르지 않은 공휴일만 남았으면 보인다(그 날은 미리보기에서 뺀다).
      const data = tdata();
      const gated = templateGate({ template: dbTemplate(state.template), template_data: forPreview ? nlPreviewData(data) : data, newsletter_month: `${month}-01` }, lineOf);
      if (!gated.ok) return { message: gated.message, field: 'newsletter', step: 'info' };
      return null;
    }
    if (isEv()) {
      // 설명회·간담회: DB 제약과 같은 일정 검사(../post-event-input.ts) — 임시저장도 일정 표에 들어가므로 같은 검사를 거친다
      // 만들기 걸음으로 갈 때는 빈 제목 · 빈 본문을 보지 않는다(AI 가 만들거나 그 걸음에서 직접 쓰는 길로 — 관리자 점검 1220 (가) 2). AI 가 꺼져 있으면 지금처럼 여기서 본다
      const aiMake = forMake && !aiOff;
      const first = validateEventForm(state.event, state.title).problems.filter((x) => !(aiMake && x.field === 'title' && !state.title.trim()))[0];
      if (first) return { message: first.message, field: first.field, step: 'info' };
      if (draftOnly) return null;
      if (!state.body.trim() && !aiMake) return { message: '본문(안내 문장)을 적으세요.', field: 'body', step: 'info' };
      const gated = templateGate({ template: dbTemplate(state.template), template_data: tdata() });
      if (!gated.ok) return { message: gated.message, field: 'topics', step: 'info' };
      return null;
    }
    if (isAdm()) {
      // 입시정보: 필수는 분류 · 주제 두 칸(1-C). 그 밖의 칸은 넣은 값이 틀릴 때만 막는다(임시저장도 — 틀린 자료는 저장되지 않으므로)
      if (!state.category) return { message: ADM_TEXT.categoryRequired, field: 'adm:category', step: 'info' };
      const bad = admissionProblem(admissionRaw(state.templateData), draftOnly);
      if (bad) return { message: bad.message, field: `adm:${bad.key}`, step: 'info' };
      // 제목은 AI 가 만들거나 미리보기에서 직접 넣는다(주요 정보 걸음에는 제목 칸이 없다 — 임시저장에도 제목은 있어야 한다)
      if (!forMake && !state.title.trim()) return { message: '제목을 적으세요.', field: 'title', step: 'preview' };
      if (draftOnly) return null;
    }
    // 만들기 걸음으로 갈 때는 제목을 보지 않는다(AI 가 만들거나 그 걸음에서 직접 쓰는 길로 간다 — 미리보기로 갈 때 본다)
    if (!forMake && !state.title.trim()) return { message: '제목을 적으세요.', field: 'title', step: 'info' };
    if (!scopeAllowed(type, state.center_id)) return { message: '센터를 고르세요.', field: 'center_id', step: 'info' };
    syncCategory();
    if (categoriesOf(type).length && !state.category) return { message: '분류를 고르세요.', field: 'category', step: 'info' };
    // 요점 상자 틀: W1 검사 그대로(post-template.ts validateFacts). 임시저장은 넣은 값이 있는데 걸릴 때만 막는다(걸린 자료는 저장되지 않아 넣은 값이 사라지므로).
    if (isFactsTemplate(state.template)) {
      const bad = firstFactsProblem(state.template, state.templateData);
      if (bad && (!draftOnly || factsFilled(state.template, factsFrom(state.template, state.templateData)))) return { message: bad, field: 'facts', step: 'info' };
    }
    if (draftOnly) return null;
    const def = tplDef(state.template);
    // 수업 살펴보기 · 학습노트: 본문은 AI 로 만들 수 있어 확인 요청 · 공개 때만 본다(미리보기 · 만들기 걸음으로 갈 때는 비어도 됨)
    const lookLater = isLook() && (forPreview || forMake);
    // 일반 공지: 만들기 걸음으로 갈 때는 빈 본문을 보지 않는다(AI 가 만들거나 그 걸음에서 직접 쓰는 길로 — 설명회와 같음). AI 가 꺼져 있으면 지금처럼 여기서 본다
    const genLater = isGen() && forMake && !aiOff;
    if (def.data === 'none' && !state.body.trim() && !lookLater && !genLater) return { message: '본문을 적으세요.', field: 'body', step: isLook() ? 'preview' : 'info' };
    // 사진 가림 관문(센터 이야기 — ../template-gate.ts photoGate): 확인 요청 · 공개 때만. 걸린 사진 칸으로 초점
    if (final) {
      const pg = photoGate({
        type,
        template: dbTemplate(state.template),
        images: state.images,
        cover_url: state.cover,
        template_data: tdata(),
        body: state.body,
        center_id: state.center_id,
        category: state.category,
        ...(row ? { author_id: row.author_id, requested_by: row.requested_by } : {}),
      });
      if (!pg.ok) {
        const field = pg.code === 'body' && pg.bodyLine ? `bodyline:${pg.bodyLine.start}:${pg.bodyLine.length}` : pg.code === 'cover' ? 'cover' : pg.index ? `photo:${pg.index}` : 'photos';
        return { message: pg.message, field, step: 'info' };
      }
    }
    // 본문을 넘기면 본문 [참고] 관문(안내 글자 · 빈 [참고] — ../editor/concept-body.ts)까지 본다. 막히면 주요 정보 걸음 본문 칸의 그 자리를 고른다.
    const gated = templateGate({ template: dbTemplate(state.template), template_data: tdata(), body: state.body, type: typeOf(), category: state.category }, undefined, { concept: !forPreview && !forMake });
    if (!gated.ok) {
      if (gated.kind === 'concept') return { message: gated.message, field: 'concept', step: 'preview' };
      if (gated.kind === 'concept_body') return { message: gated.message, field: `bodyline:${gated.start}:${gated.length}`, step: 'info' };
      return { message: gated.message, field: 'classes', step: 'info' };
    }
    if (final && needsConsent(state.category) && !state.consent) {
      return { message: consentNeededText(ACTION_LABEL[isOwner ? 'publish' : 'request']), field: 'consent_confirmed', step: 'info' };
    }
    return null;
  }

  // ── 화면 그리기
  /** 걸음을 넘길 때 화면 읽기 도구에 알리는 곳(한 번만 만들어 둔다 — 새로 넣은 알림 영역은 읽지 않는 도구가 있다) */
  const announcer = h('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite', 'data-step-announce': '' });
  document.querySelector('[data-step-announce]')?.remove();
  root.after(announcer);
  /** 3걸음 [사진]으로 2걸음에 왔다: 사진을 다 올려 본문에 넣으면 그 걸음으로 돌아간다(W11) */
  let returnTo: StepKey | null = null;
  /**
   * 걸음 표시 목록. 자료로 만들기에서 넘어온 글(handoff)은 그 화면과 같은 한 줄 걸음 — 자료 넣기 · 무엇을 만들까 · 확인(끝남) 뒤에
   * 이 화면 걸음(틀 고르기 뺌)(최종 걸어 보기 1222 G5). 틀 고르기로 돌아갔으면 이 화면 걸음 그대로.
   */
  function navSteps(): NavStep[] {
    return handoff && step !== 'pick' ? flowSteps(steps()) : steps();
  }
  /** 안내 글 속 "2단계 주요 정보"를 지금 걸음 줄의 번호로(자료로 만들기에서 오면 4단계 — 상황 따라가기 2026-12-24) */
  const infoAt = (text: string): string => text.replace('2단계 주요 정보', `${navSteps().findIndex((s) => s.key === 'info') + 1}단계 주요 정보`);
  function stepTitle(): string {
    const list = navSteps();
    const at = list.findIndex((s) => s.key === step);
    return `${list.length}단계 중 ${at + 1}단계 ${list[at].label}`;
  }
  function go(next: StepKey, focusField?: string): void {
    returnTo = null;
    storeNow();
    step = next;
    dirty = dirty || Boolean(state.template);
    draw(focusField);
    storeNow();
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (next === 'make') revealMake();
    // 새 걸음 제목으로 초점(걸린 칸이 있으면 그 칸 — fail 이 준다) + 알림(W5)
    announcer.textContent = stepTitle();
    if (!focusField) root.querySelector<HTMLElement>('[data-step-title]')?.focus({ preventScroll: true });
  }

  /**
   * 만들기 걸음 첫 화면에 [AI 로 글 만들기](없으면 [AI 글 없이 직접 쓰기])가 아래 고정 줄에 가리지 않게 필요한 만큼만 내린다
   * (관리자 점검 ai-side-1221 K1 — 360 에서 진한 [다음]이 먼저 보이던 것). 걸음 표시가 화면 위로 넘어가지 않을 만큼까지만.
   */
  function revealMake(): void {
    const scope = root.querySelector<HTMLElement>('[data-write-step="make"]');
    const target = scope?.querySelector<HTMLElement>('[data-action="ai-make"]') ?? scope?.querySelector<HTMLElement>('[data-action="ai-direct"]');
    const bar = scope?.querySelector<HTMLElement>('[data-post-actions]');
    if (!target || !bar) return;
    const need = target.getBoundingClientRect().bottom + 12 - Math.min(bar.getBoundingClientRect().top, window.innerHeight);
    if (need <= 0) return;
    const nav = root.querySelector<HTMLElement>('[data-step-nav]');
    const cap = nav ? Math.max(0, nav.getBoundingClientRect().top + window.scrollY - 8) : need;
    window.scrollTo({ top: Math.min(need, cap), behavior: 'instant' });
  }

  /** 자료로 만들기에서 글 종류 없이 넘어왔고 아직 고르지 않았다 — 가져온 글자 · 사진은 화면 메모리에만 있다(보관본은 틀을 골라야 남는다) */
  function carried(): boolean {
    return handoff !== undefined && step === 'pick' && !state.template && (state.body.trim() !== '' || docPics.length > 0);
  }
  /** 그때 이 화면을 떠나는 링크는 먼저 묻는다(말없이 빈 글이 열렸다 — 첫날 따라가기 2026-12-26) */
  function guardCarried<T extends HTMLElement>(a: T): T {
    a.addEventListener('click', (e) => {
      if (!carried()) return;
      if (!window.confirm(DIRECT_TEXT.leave)) return e.preventDefault();
      leaving = true;
      // 떠나지 않은 채 화면에 남았으면(새 창 열기 등) 다시 묻는다
      window.setTimeout(() => (leaving = false), 1500);
    });
    return a;
  }

  /**
   * 화면 밖으로 나가는 링크(← 목록으로 · 취소): 요점 상자 틀에서 서버에 저장하지 않은 내용이 있으면 먼저 묻는다(되돌리기 요구).
   * 쓰던 내용은 이 기기 보관본에 남으므로(../editor/draft.ts) 묻는 글도 그 사실을 말한다. 브라우저 뒤로 가기 · 창 닫기는 묻지 않는다(보관본이 남는다).
   */
  function guardLeave<T extends HTMLElement>(a: T): T {
    guardCarried(a);
    a.addEventListener('click', (e) => {
      if (carried()) return;
      // 수업 살펴보기 AI 를 만드는 중 · 물음에 답하는 중이면 그 알림 하나만(물음 답 · 자료표는 화면 메모리에만 — 보관본에 남지 않음)
      if (lookActive()) {
        if (!window.confirm(LOOK_TEXT.leave)) e.preventDefault();
        return;
      }
      if (!state.template || !isFactsTemplate(state.template) || !unsaved) return;
      if (!window.confirm(STORY_TEXT.leave)) e.preventDefault();
    });
    return a;
  }

  function draw(focusField?: string): void {
    stopStep?.();
    stopStep = null;
    document.querySelector('.adm-main')?.classList.toggle('adm-main--wide', step === 'preview' || (step === 'info' && isNl()));
    root.replaceChildren();
    const head = h('div', { class: 'adm-post-head' }, guardLeave(h('a', { class: 'adm-btn', href: listHref() }, '← 목록으로')));
    root.append(head, stepNav(), h('h2', { class: 'sr-only', tabindex: -1, 'data-step-title': '' }, stepTitle()));
    if (conflict) return drawConflict(conflict);
    const reason = returnReason(row);
    if (reason && step !== 'request') {
      root.append(h('div', { class: 'adm-return-box', role: 'note', 'data-return-reason': '' }, h('p', { class: 'adm-return-box__t' }, '돌려보낸 사유'), h('p', {}, reason)));
    }
    // 확인 요청 걸음으로 이어 쓸 때도 보인다(관리자 점검 1220 가-1 — 쓰다 둔 다른 글을 [확인 요청]으로 바로 보내지 않게). 요청을 보낸 뒤에는 빼다
    if (resumed && !(step === 'request' && afterRequest)) root.append(resumeBox());
    const eb = editBox();
    if (eb && !(afterRequest && asking())) root.append(eb);
    if (step === 'pick') drawPick();
    else if (step === 'info') drawInfo(focusField);
    else if (step === 'make') {
      drawMake();
      // 기다리지 않고 직접 쓰러 갔다가 응답이 오기 전에 돌아왔다
      if (ai.busy) showNoWait();
    }
    else if (step === 'preview') drawPreview();
    else drawRequest();
  }

  function stepNav(): HTMLElement {
    const list = navSteps();
    const at = list.findIndex((s) => s.key === step);
    // 공개 글의 수정 요청(asking)은 보내기 전까지 마지막 걸음을 끝남으로 표시하지 않는다(관리자 점검 1219 C-6)
    const finished = afterRequest || (row !== null && statusOf(row) !== 'draft' && !asking());
    return stepNavList({ label: `${screenTitle()} 단계`, steps: list, at, done: (i) => i < at || (finished && i === at) });
  }

  /**
   * 보관본과 서버 글의 다른 칸(E-1). 설명회 글은 틀 자료를 주제 목록끼리 견주고(보관본 틀 자료에 든 일정 입력 값은 빼고),
   * 일정 칸(날짜 · 시각 · 장소 · 정원 · 대상 …)을 따로 견준다(관리자 고침 3차 4 — 권고 8)
   */
  function conflictRows(d: Draft): DiffRow[] {
    if (!row) return [];
    const base = asking() && ereq ? withRequest(row, ereq) : row;
    if (!isEventRow) return keptDiffRows(base, d);
    const ev = asking() && ereq && eventRow ? eventWithRequest(eventRow, ereq) : eventRow;
    const mine = draftEvent(d);
    return [
      ...keptDiffRows({ ...base, template_data: withCoverPlain({ topics: topicsOf(base.template_data) }, coverPlainOf(base.template_data)) }, { ...d, templateData: withCoverPlain(mine.templateData, coverPlainOf(d.templateData)) }),
      ...keptEventRows(eventFormOf(ev), mine.event),
    ];
  }

  /** 보관 뒤 서버 글이 바뀌었다(다른 기기 · 다른 사람이 저장): 어느 것으로 이어 할지 먼저 묻는다(W4, 글쓰기 화면과 같게 묻고 시작) */
  function drawConflict(d: Draft): void {
    const choose = async (useLocal: boolean) => {
      conflict = null;
      if (useLocal) {
        resume(d);
        restoreAi(d);
        restoreFill(d);
        dirty = true;
      } else {
        clearDraft(keyNow());
        const inRow = new Set([original.cover, ...original.images.map((i) => i.url), ...original.files.map((f) => f.url)]);
        for (const url of d.fresh) if (!inRow.has(url)) await removeMedia(ctx.supabase, url);
      }
      go(step);
    };
    root.append(
      h(
        'div',
        { class: 'adm-local', role: 'region', 'aria-label': '이 기기에 남은 글', 'data-conflict': '' },
        h(
          'p',
          {},
          h('span', { class: 'adm-badge adm-badge--local' }, '이 기기에 남은 글'),
          ` ${formatDateTime(new Date(d.savedAt).toISOString())}에 이 기기에 자동 보관한 뒤 서버의 글이 바뀌었습니다(서버 ${formatDateTime(str(row?.updated_at))}).`,
        ),
        h('p', { class: 'adm-help' }, '어느 것으로 이어 할지 고르세요. 서버 글로 열면 이 기기에 남은 내용은 지웁니다.'),
        keepRestoreNote(d) ? h('p', { class: 'adm-help', 'data-keep-masked': '' }, keepRestoreNote(d)) : null,
        // E-1: 다른 칸(지금 서버 / 내 글)을 먼저 보인다 — 수정 요청의 바뀐 곳과 같은 부품
        row ? keptDiff(conflictRows(d)) : null,
        h(
          'div',
          { class: 'adm-form__actions' },
          h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-conflict-server': '', onclick: () => void choose(false) }, '서버 글로 열기'),
          h('button', { type: 'button', class: 'adm-btn', 'data-conflict-local': '', onclick: () => void choose(true) }, KEPT_TAGS.useMine),
        ),
      ),
    );
  }

  /** 누른 [새 ○○ 쓰기]의 글 종류(주소 from). 설명회 화면에서 연 글은 설명회·간담회·행사 */
  function clickedKind(): string | null {
    if (fromParam === 'events') return TEMPLATES.event_notice.label;
    return fromParam === 'notice' || fromParam === 'story' || fromParam === 'admission' ? POST_TYPE_LABEL[fromParam] : null;
  }
  /** 이어 쓰는 보관본의 글 종류(틀이 정함 — 설명회 틀은 설명회·간담회·행사). 틀이 없으면 모름 */
  function keptKind(): string | null {
    // 센터 이모저모 보관본(틀 없음 · misc 표시)은 센터 이야기
    if (resumed?.misc) return POST_TYPE_LABEL.story;
    const t = resumed?.template;
    if (!t || !(t in TEMPLATES)) return null;
    return t === 'event_notice' ? TEMPLATES.event_notice.label : POST_TYPE_LABEL[TEMPLATES[t].type];
  }

  function resumeBox(): HTMLElement {
    const at = resumed ? formatDateTime(new Date(resumed.savedAt).toISOString()) : '';
    const newer = row && resumed?.baseUpdatedAt && str(row.updated_at) !== resumed.baseUpdatedAt;
    const kindNote = row ? null : resumeKindNote(clickedKind(), keptKind());
    return h(
      'div',
      { class: 'adm-local', role: 'region', 'aria-label': '이 기기에 남은 글', 'data-resume': '' },
      h('p', {}, h('span', { class: 'adm-badge adm-badge--local' }, '이 기기에 남은 글'), ` ${at}에 자동 보관한 내용으로 이어 합니다.`),
      newer ? h('p', { class: 'adm-help' }, '그 뒤에 서버의 글이 바뀌었습니다. 이어 쓰고 저장하면 서버 내용을 덮어씁니다.') : null,
      keepRestoreNote(resumed) ? h('p', { class: 'adm-help', 'data-keep-masked': '' }, keepRestoreNote(resumed)) : null,
      photosLeftNote(resumed) ? h('p', { class: 'adm-form__error', 'data-photos-left': '' }, photosLeftNote(resumed)) : null,
      // 누른 [새 ○○ 쓰기]와 다른 종류의 글이면 알린다(관리자 점검 1220 가-1)
      kindNote ? h('p', { class: 'adm-help', 'data-resume-kind': '' }, kindNote) : null,
      // 새 글은 이 기기에 한 건만 남는다(관리자 점검 1219 C-1): 다른 틀을 쓰려고 버리지 않아도 되게, 서버에 임시저장한 뒤 새로 시작하는 길
      row ? null : h('p', { class: 'adm-help', 'data-resume-other-help': '' }, RESUME_OTHER.help),
      h(
        'div',
        { class: 'adm-form__actions' },
        row || fixing()
          ? null
          : h(
              'button',
              {
                type: 'button',
                class: 'adm-btn',
                'data-resume-other': '',
                onclick: async () => {
                  await saveDraftToServer();
                  // 저장이 됐으면(새 글 번호가 생기고 고친 것 없음) 빈 글 만들기로. 막혔으면 그 까닭이 화면에 남는다
                  if (row && !dirty) location.assign('/admin/write/');
                },
              },
              RESUME_OTHER.button,
            ),
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn',
            'data-resume-drop': '',
            onclick: async () => {
              if (!window.confirm('이 기기에 남은 내용을 버릴까요? 되돌릴 수 없습니다.')) return;
              window.clearTimeout(timer);
              dirty = false;
              clearDraft(keyNow());
              const inRow = new Set([original.cover, ...original.images.map((i) => i.url), ...original.files.map((f) => f.url)]);
              for (const url of fresh) if (!inRow.has(url)) await removeMedia(ctx.supabase, url);
              location.reload();
            },
          },
          '버리고 처음부터',
        ),
      ),
    );
  }

  /** 아래 고정 버튼 줄(버튼만) + 바로 위 안내 · 오류 · 자동 보관 표시. 글쓰기 화면과 같은 틀(.adm-post-actions). */
  function footer(buttons: HTMLElement[], note = ''): { notes: HTMLElement; bar: HTMLElement } {
    const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-post-error': '' });
    const autosave = h('p', { class: 'adm-autosave', 'aria-live': 'polite', 'data-autosave': '' }, afterRequest ? '' : autosaveText);
    const notes = h('div', { class: 'adm-post-notes', 'data-post-notes': '' }, note ? h('p', { class: 'adm-help', 'data-step-note': '' }, note) : null, errorBox, autosave);
    const bar = h('div', { class: 'adm-post-actions', 'data-post-actions': '' }, h('div', { class: 'adm-form__actions', 'data-count': String(buttons.length) }, buttons));
    return { notes, bar };
  }
  function mountFooter(scope: HTMLElement, f: { notes: HTMLElement; bar: HTMLElement }): void {
    scope.append(f.notes, f.bar);
  }
  const btn = (label: string, action: string, onclick: () => void, primary = false) =>
    h('button', { type: 'button', class: `adm-btn${primary ? ' adm-btn--primary' : ''}`, 'data-action': action, onclick }, label);

  function fail(message: string, focus?: HTMLElement | null): void {
    setBusy(false);
    showError(root.querySelector<HTMLElement>('[data-post-error]'), message, focus);
  }
  function setBusy(busy: boolean): void {
    busyIn(root, busy);
    // 물음을 기다리는 동안 막아 둔 [다음](syncHold)은 바쁨이 끝나도 그대로
    if (busy) return;
    holdFields(root, false);
    syncHold();
    root.querySelector('[data-ai-nowait]')?.remove();
    for (const r of root.querySelectorAll<HTMLElement>('[data-ai-direct-row]')) r.hidden = false;
  }
  /**
   * 진한 단추 한 종류 규칙(../ask-hold.ts): 만들기 걸음에서 이름 물음 · 되묻기가 답을 기다리는 동안 [AI 로 글 만들기] · [이 답으로 글 만들기] ·
   * [이 글 쓰기]는 옅게, 아래 [다음]은 막고 까닭을 물음 상자 안내 글로. 그릴 때 · 답할 때 · 메모로 물음이 바뀔 때 · 바쁨이 끝날 때 부른다.
   */
  function syncHold(): void {
    const scope = root.querySelector<HTMLElement>('[data-write-step="make"]');
    if (!scope) return;
    const lookOpen = scope.querySelector('[data-look-ask]') ? LOOK_ASK_HELP_ID : null;
    const next = scope.querySelector<HTMLButtonElement>('[data-post-actions] [data-action="next"]');
    applyHold(scope, holdOf(waitingAsk(scope), lookOpen), next);
    // AI 를 아직 쓰지 않은 동안 아래 [다음]은 진한 단추가 아니다(진한 단추는 [AI 로 글 만들기] — 관리자 점검 ai-side-1221 K1)
    if (next && !aiTried()) next.classList.remove('adm-btn--primary');
  }
  /** [직접 쓰기]로 갔다 — AI 에게 주려고 적은 글이 남아 있으면 본문 칸 위에서 옮길 수 있게 한다(carryBox) */
  let directOn = false;
  /**
   * AI 를 기다리는 동안(서버가 늦으면 2분 넘게 — ../ai-write.ts AI_WAIT_MS) 아무것도 못 하지 않게: [기다리지 않고 직접 쓰기].
   * 응답은 버리지 않는다 — 만들기 걸음에 두고 한 줄 알린다. 만들기 걸음으로 돌아오면 다시 이 줄을 보인다(두 번 부르지 않게 만들기 단추는 막힘).
   */
  function showNoWait(): void {
    const note = root.querySelector<HTMLElement>('[data-write-step="make"] [data-ai-busy]');
    if (!note) return;
    if (!note.textContent) note.textContent = AI_TEXT.busy;
    note.hidden = false;
    root.querySelector('[data-ai-nowait]')?.remove();
    // 같은 일을 하는 막힌 단추 · "누르세요" 안내는 기다리는 동안 숨긴다(끝나면 setBusy 가 되돌림)
    for (const r of root.querySelectorAll<HTMLElement>('[data-ai-direct-row]')) r.hidden = true;
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-action="ai-make"], [data-action="ai-recover"], [data-look-use], [data-look-skipall]')) b.disabled = true;
    note.after(
      h(
        'div',
        { class: 'adm-ai__direct', 'data-ai-nowait': '' },
        h('p', { class: 'adm-help' }, MAKE_TEXT.noWaitHelp),
        h('div', { class: 'adm-card__actions' }, btn(MAKE_TEXT.noWait, 'ai-nowait', () => {
          setBusy(false);
          goDirect();
        })),
      ),
    );
  }
  /** AI 응답이 왔는데 만들기 걸음을 떠나 있다: 쓰던 화면은 그대로 두고 한 줄 알린다 */
  const arrivedElsewhere = (): void => {
    if (!afterRequest) toast(MAKE_TEXT.arrived);
  };
  /**
   * AI 에게 주려고 적은 글([AI 에게 전할 말] · 입시정보 [하고 싶은 말] · [참고할 글])은 저장되지 않는다 —
   * AI 가 꺼졌거나 직접 쓰기로 온 때에 본문 칸 바로 위에서 가린 글로 옮길 수 있게 한다. 옮기기는 사람이 누를 때만(본문은 방문자에게 보인다).
   */
  function carryBox(body: () => string, put: (v: string) => void): { el: HTMLElement; paint: () => void } {
    const el = h('div', { class: 'adm-return-box', role: 'note', hidden: true, 'data-ai-carry': '' });
    const text = (): string =>
      [ai.memo, isAdm() ? adm.reference : '']
        .filter((x) => x.trim())
        .map((x) => maskMemo(x, Math.max(AI_INPUT_LIMITS.memo, x.length), ai.answers).text)
        .join('\n\n');
    const paint = (): void => {
      const t = aiOff || directOn ? text() : '';
      const on = t !== '' && ai.used === null && !body().includes(t);
      el.hidden = !on;
      if (!on) return el.replaceChildren();
      const n = [...t].length;
      el.replaceChildren(
        h('p', {}, aiOff && isAdm() ? MAKE_TEXT.carryOff(n) : MAKE_TEXT.carry(n)),
        h('div', { class: 'adm-card__actions' }, btn(MAKE_TEXT.carryBtn, 'ai-carry', () => {
          put(body().trim() ? `${body().trimEnd()}\n\n${t}` : t);
          paint();
          toast(MAKE_TEXT.carried);
        })),
      );
    };
    paint();
    return { el, paint };
  }
  /**
   * 답하지 않아 가려서 넣은 낱말(PR 380 재채점): 이름이 아니면 한 번 눌러 글 · 메모 · 칸에서 모두 되돌린다. 되돌린 낱말은 "이름이 아닙니다"로 답한 것과 같다.
   */
  function hiddenBox(): HTMLElement | null {
    if (!hidden?.words.length) return null;
    const box = h('div', { class: 'adm-return-box', role: 'group', 'aria-label': '가려서 넣은 낱말', 'data-hidden-names': '' });
    box.append(
      h('p', { tabindex: -1, 'data-hidden-title': '' }, DIRECT_TEXT.hidden(hidden.words.length)),
      h('div', { class: 'adm-card__actions' }, hidden.words.map((w) => h('button', { type: 'button', class: 'adm-btn', 'data-hidden-word': w, 'aria-label': DIRECT_TEXT.back(w), onclick: () => undoHidden(w) }, w))),
    );
    return box;
  }
  function undoHidden(word: string): void {
    if (!hidden) return;
    // 화면 칸의 값을 먼저 거둔다(다시 그리므로)
    if (photos) {
      state.images = photos.images();
      state.checks = photos.checks();
    }
    if (classes) state.templateData = { ...classes.data() };
    if (isNl() && nl) state.templateData = nl.data();
    let left = 0;
    if (state.body) {
      const b = restoreWord(state.body, hidden.body, word);
      state.body = b.text;
      hidden.body = b.hidden;
      left += b.left;
    }
    const memo = isNl() ? nlFill.memo : fill.memo;
    if (memo) {
      const m = restoreWord(memo, hidden.memo, word);
      fill.memo = nlFill.memo = m.text;
      hidden.memo = m.hidden;
    }
    // 칸으로 옮겨진 값(반 이름 · 일정 이름 · 장소 …): 같은 꼴로 가린 다른 낱말이 없을 때만
    const token = maskRosterName(word);
    if (!names.known().words.some((w) => w !== word && maskRosterName(w) === token)) {
      state.templateData = restoreDeep(state.templateData, token, word);
      state.event = restoreDeep(state.event, token, word);
      state.title = restoreDeep(state.title, token, word);
      state.summary = restoreDeep(state.summary, token, word);
    }
    names.set(word, true);
    hidden.words = hidden.words.filter((w) => w !== word);
    changed();
    draw();
    const say = DIRECT_TEXT.backDone(word, left);
    toast(say);
    announcer.textContent = say;
    const next = root.querySelector<HTMLElement>('[data-hidden-word]') ?? fieldEl('body');
    next?.focus({ preventScroll: true });
  }
  /** 이 글에서 AI 를 써 봤나(결과 · 되묻기 · 넣은 AI 글) — 아니면 만들기 걸음 [다음]은 [AI 글 없이 직접 쓰기]와 같은 길 */
  const aiTried = (): boolean => ai.used !== null || (isLook() ? look.result !== null || look.questions !== null : ai.result !== null);
  /**
   * AI 없이 쓰는 길(다섯 흐름 같음 — 관리자 점검 ai-side-1221 K2): 주요 정보의 본문 칸으로(본문을 이미 썼고 제목이 비었으면 제목 칸).
   * 오류 문구 없이 그 칸으로 초점만 옮긴다. 접힌 칸(개강반 · 입시정보의 본문 · 사진)은 펼친다.
   */
  function goDirect(): void {
    directOn = true;
    const target = state.body.trim() && !state.title.trim() && !isAdm() ? 'title' : 'body';
    go('info', target);
    fieldEl(target)?.scrollIntoView({ block: 'center', behavior: 'instant' });
  }
  /**
   * 만들기 걸음 아래 [다음]: AI 를 쓰지 않았고 본문을 아직 쓰지 않았으면 [AI 글 없이 직접 쓰기]와 같은 길, 아니면 지금처럼 검사 뒤 미리보기.
   * 개강반은 본문 없이 반 표만으로도 글이 되므로 제목을 넣었으면 미리보기로(주요 정보 [다음]이 다시 만들기 걸음으로 와 맴돌지 않게).
   */
  let unusedTold: number | null = null;
  function makeNext(): void {
    // AI 글이 나왔는데 [이 글 쓰기]를 누르지 않음: 말없이 AI 글을 버리지 않고 한 번 알린다(같은 글에 한 번 더 누르면 지금 글로 — 만들기 걷기 1226)
    const use = root.querySelector<HTMLElement>('[data-write-step="make"] [data-action="ai-use"]');
    const done = isLook() ? look.result : ai.result;
    const made = done && done.kind !== 'failed' ? done.run_id : null;
    // 지금 칸의 글이 이 AI 글이 아닐 때만(자료에서 넘어온 글 · 앞서 쓴 AI 글은 기록 번호가 다르다)
    if (use && made !== null && ai.used?.run_id !== made && unusedTold !== made) {
      unusedTold = made;
      return fail(MAKE_TEXT.unusedAsk, use);
    }
    const p = problems(false, false, true);
    const noBody = !state.body.trim() && (state.template !== 'class_open' || !state.title.trim());
    if (!aiTried() && (noBody || (p && (p.field === 'title' || p.field === 'body')))) return goDirect();
    if (p) return showProblem(p);
    go('preview');
  }
  /** 만들기 걸음 맨 아래(다섯 흐름 같은 자리 — [AI 로 글 만들기] 아래): AI 없이 쓰는 안내 한 줄 + 단추 */
  const directRow = (): HTMLElement =>
    h('div', { class: 'adm-ai__direct', 'data-ai-direct-row': '' }, h('p', { class: 'adm-help' }, MAKE_TEXT.directHelp), h('div', { class: 'adm-card__actions' }, btn(MAKE_TEXT.direct, 'ai-direct', goDirect)));
  /** 입시정보 [임시저장]은 제목이 생기기 전에도 보이고, 누르면 까닭을 알린다(관리자 점검 ai-side-1221 G6) */
  const draftBtn = (): HTMLButtonElement | null => (fixing() ? null : btn('임시저장', 'draft', () => (canDraft() ? void saveDraftToServer() : fail(ADM_TEXT.draftNeedsTitle))));
  /** 총괄 관리자에게만 보이는 상자(접힘): 실패는 "자세한 오류 정보", 통과 · 걸림은 "자세한 기록 정보" — 다섯 흐름 같은 꼴(관리자 점검 ai-side-1221 G7) */
  const ownerBox = (fail: boolean, lines: string[]): HTMLElement | null =>
    isOwner && lines.length
      ? h(
          'details',
          { class: 'adm-lock-note adm-ai__owner', 'data-ai-owner': fail ? 'fail' : 'run' },
          h('summary', {}, `${fail ? MAKE_TEXT.ownerFail : MAKE_TEXT.ownerRun} (${AI_TEXT.ownerOnly})`),
          ...lines.map((x) => h('p', {}, x)),
        )
      : null;
  /** 실패 상자 줄(코드 · 서버 설명 · 기록 번호 — 다섯 흐름 같은 내용) */
  const failLines = (r: { reason: AiFailReason; code?: string; message: string; run_id: number | null }): string[] =>
    [ownerHint(r), r.code ? AI_TEXT.code(r.code) : '', r.message ? AI_TEXT.serverSays(r.message) : '', r.run_id !== null ? AI_TEXT.runIds([r.run_id]) : ''].filter(Boolean);
  /** 평소 진한 보내기 · 쓰기 단추에 표시(물음을 기다리는 동안 옅게) */
  const holdBtn = <T extends HTMLElement>(b: T): T => (b.setAttribute(HOLD_PRIMARY, ''), b);
  /**
   * [이름입니다 · 고치러 가기]: 주요 정보 걸음에서 그 낱말이 실제로 든 칸(사진 설명 · 반 한 줄 설명 · 틀 칸 …)으로 초점 + 칸 아래 안내
   * (../publish-check.ts nameTarget). 못 찾으면 본문 칸에 "○○ 칸에 있는 낱말" 안내(항목 11).
   */
  function goNameFix(word: string, label: string): void {
    if (step !== 'info') go('info');
    const el = nameTarget(root, label, word);
    openFolds(el);
    const target = el ?? fieldEl('body');
    fail(nameFixText(word, nameField(label) || el ? '' : label), target);
  }
  /** 검사에 걸리면 그 걸음으로 가서 칸에 초점 */
  function showProblem(p: Problem): void {
    if (p.step !== step) go(p.step, p.field);
    const target = fieldEl(p.field);
    // 요점 상자 칸: 고치는 법은 칸 바로 아래에 있고 초점도 그 칸으로 간다 — 아래 오류 자리에는 같은 문장 대신 짧은 한 줄(story-fields.ts STORY_TEXT.above)
    const n = p.field === 'facts' && facts ? facts.badCount() : 0;
    fail(n > 0 ? STORY_TEXT.above(n) : p.message, target);
  }
  function fieldEl(field?: string): HTMLElement | null {
    const el = findField(field);
    // 접어 둔 [더 넣기] 안의 칸이면 먼저 펼친다(W-C A5 — 검사에 걸리면 자동 펼침)
    openFolds(el);
    return el;
  }
  function findField(field?: string): HTMLElement | null {
    if (!field) return null;
    // 노란 칸: 그 칸의 [맞음] 단추(접힌 반 칸이면 펼친 뒤)
    if (field.startsWith('memo:')) return markButton(field.slice(5));
    // 입시정보 칸(../editor/admission-fields.ts — 접힌 칸이면 펼친다)
    if (field.startsWith('adm:')) return admPanel?.find(field.slice(4)) ?? root.querySelector('[data-adm-fields]');
    if (field === 'classes') return classes?.reveal() ?? root.querySelector('[data-class-panel]');
    // [참고] 확인 관문: 미리보기 옆 확인 칸
    if (field === 'concept') return root.querySelector<HTMLElement>('[data-concept-ok]') ?? root.querySelector<HTMLElement>('[data-concept-check]');
    if (field === 'facts') return facts?.reveal()?.el ?? root.querySelector('[data-story-fields]');
    if (field === 'newsletter') return nl?.reveal() ?? root.querySelector('[data-nl-panel]');
    if (field === 'nl-guess') return nl?.revealGuess() ?? root.querySelector('[data-nl-panel]');
    if (field === 'month') return nl?.monthSelect ?? null;
    if (field === 'topics') return root.querySelector<HTMLElement>('[data-topic] input') ?? root.querySelector<HTMLElement>('[data-topics-add]');
    // 사진 가림 관문: 걸린 사진 칸의 [빼기], 사진 하나가 아니면 [사진 고르기]
    if (field.startsWith('photo:')) return photos?.focusItem(Number(field.slice(6))) ?? root.querySelector<HTMLElement>('[data-photos] .adm-file-btn');
    if (field === 'photos') return root.querySelector<HTMLElement>('[data-photos] .adm-file-btn');
    // 대표 이미지 관문: 대표로 고른 사진의 [대표 해제]
    // 사진 칸 밖의 대표(옛 AI 대표 이미지 등)는 AI 대표 이미지 칸의 [대표에서 빼기]
    if (field === 'cover') return root.querySelector<HTMLElement>('.adm-photo--cover [data-cover]') ?? root.querySelector<HTMLElement>('[data-ai-image-current]:not([hidden]) [data-ai-image="unset"]') ?? root.querySelector<HTMLElement>('[data-photos] .adm-file-btn');
    // 본문 그림 줄 관문: 본문 칸의 그 줄을 고른다
    if (field.startsWith('bodyline:')) {
      const [, start, length] = field.split(':').map(Number);
      const area = root.querySelector<HTMLTextAreaElement>('[data-write-step] textarea[data-field="body"]');
      area?.setSelectionRange(start, start + length);
      return area;
    }
    return root.querySelector<HTMLElement>(`[data-field="${field}"]`);
  }

  /**
   * 가리지 않은 사진(가림 기록 없음)을 글에서 뺀다 — 가리기 대상 틀로 바꾸기 전에 묻고(취소하면 false · 틀을 바꾸지 않음),
   * 확인하면 사진 · 대표 · 본문 [이미지 n] 번호를 맞추고, 이번에 올린 파일(원본 · 작은 판)은 저장을 기다리지 않고 보관함에서 지운다.
   */
  function dropUnmasked(): boolean {
    const done = new Set(state.checks.map((c) => c.url));
    const drop = state.images.filter((i) => !done.has(i.url));
    if (!drop.length) return true;
    if (!window.confirm(SWITCH_ASK(drop.length))) return false;
    const before = state.images.map((i) => i.url);
    state.images = state.images.filter((i) => done.has(i.url));
    state.body = remapImageRefs(state.body, before, state.images.map((i) => i.url));
    if (state.cover && drop.some((i) => i.url === state.cover)) state.cover = null;
    for (const img of drop) {
      for (const url of [img.url, img.thumb]) {
        if (!url || !fresh.has(url)) continue;
        fresh.delete(url);
        void removeMedia(ctx.supabase, url);
      }
    }
    return true;
  }

  // ── 1. 틀 고르기(시안 op-1)
  function drawPick(): void {
    const note = h('p', { class: 'adm-help', 'aria-live': 'polite', 'data-step-note': '' });
    const sayPicked = () => {
      note.textContent = state.template ? `${tplDef(state.template).label}${eulReul(tplDef(state.template).label)} 골랐습니다.` : PICK_NOTE;
    };
    const buttons: HTMLButtonElement[] = [];
    /** 틀 단추를 눌렀다(이모저모 카드도 같은 길 — 틀 값만 화면용 MISC) */
    const pickTpl = (code: WTemplate, type: PostType, b: HTMLButtonElement): void => {
      if (state.template !== code) {
        // 가리기 대상 글로 바꿀 때 가리지 않은 사진이 있으면: 묻고, 확인하면 글에서 빼고 보관함에서도 바로 지운다(PR #159 채점 A-a)
        if (maskedPhotos(type, dbTemplate(code)) && !dropUnmasked()) return;
        if (state.template && tplDef(state.template).type !== type) state.category = '';
        state.template = code;
        state.templateData = null;
        // 다른 틀로 바꾸면 메모 채우기 표시 · 되돌리기도 버린다(칸이 달라진다)
        resetFill();
        seedFill();
        if (canPickCenter(ctx) && type === 'story' && state.center_id === null) state.center_id = ctx.scope;
        // 통합 입시정보는 통합 글만(센터 없음 — posts_scope_check · 서버 admission_hub_only)
        if (type === 'admission') state.center_id = null;
      }
      for (const x of buttons) x.setAttribute('aria-pressed', String(x === b));
      sayPicked();
      markNav();
      changed();
      // W-C A1: 틀을 누르면 [다음] 없이 바로 주요 정보로(쓰던 제목 · 본문은 그대로).
      // 설명회는 대상 학년 · 재원생 대상 칸 확인이 끝난 뒤에 연다(막음 #1 — 확인 전에는 잠금, 11초 넘기면 잠금)
      if (code === 'event_notice' && eventCols === 'pending' && colsProbe) {
        void colsProbe.then((ok) => {
          settleEventCols(ok);
          if (isEv() && step === 'pick') go('info');
        });
      } else go('info');
    };
    // 통합 입시정보 틀은 원장님 틀 고르기에만(운영실에게는 묶음째 없다 — template-pick.ts templateGroups)
    // 센터 이야기 목록에서 왔으면(?from=story) 센터 이야기 묶음이 맨 위(관리자 점검 1218 F2)
    const groups = templateGroups(isOwner, fromType).map((g) => {
      const list = h(
          'ul',
          { class: 'adm-tpls' },
          g.codes.map((c) => TEMPLATES[c])
            .map((t) => {
              const ready = templateReady(t.code);
              const b = h(
                'button',
                {
                  type: 'button',
                  class: 'adm-tpl',
                  'aria-pressed': String(state.template === t.code),
                  disabled: !ready,
                  'data-template': t.code,
                  'data-ready': ready ? 'true' : 'false',
                  onclick: () => pickTpl(t.code, t.type, b),
                },
                h('span', { class: 'adm-tpl__t' }, t.label),
                // 분류 이름이 틀 이름과 같으면 오른쪽에 같은 글자를 두 번 보이지 않는다(관리자 점검 N3)
                t.categoryLabel && t.categoryLabel !== t.label ? h('span', { class: 'adm-tpl__where' }, t.categoryLabel) : null,
                // 닫힌 틀은 쓰는 법 설명 대신 닫힘 안내 한 줄만(아래)
                templateClosedText(t.code) ? null : h('span', { class: 'adm-tpl__d' }, TEMPLATE_DESC[t.code]),
                // 닫힌 틀(센터 입시정보)은 "준비 중"이 아니라 어디서 쓰는지를 한 줄로(계획서 1-A (2))
                ready ? null : templateClosedText(t.code) ? h('span', { class: 'adm-tpl__soon', 'data-closed': '' }, templateClosedText(t.code)) : h('span', { class: 'adm-tpl__soon', 'data-soon': '' }, SOON_TEXT),
              );
              buttons.push(b);
              return h('li', {}, b);
            }),
        );
      // 센터 이야기 묶음: 틀 단추 뒤에 [센터 이모저모](틀 없는 분류지만 이 화면에서 사진 + 한 줄로 AI 글 — 원장님 요구 2026-12-16),
      // 끝에 직접 쓰기 카드(관리자 점검 1218 F2 내신분석 · 내신 우수자): 틀이 없는 분류라 지금까지의 직접 쓰기 화면으로, 분류만 정해 둔다
      if (g.key === 'story') {
        const mb = h(
          'button',
          { type: 'button', class: 'adm-tpl', 'aria-pressed': String(isMisc(state.template)), 'data-template': MISC, 'data-ready': 'true', onclick: () => pickTpl(MISC, 'story', mb) },
          h('span', { class: 'adm-tpl__t' }, MISC_CARD.category),
          h('span', { class: 'adm-tpl__d' }, MISC_CARD.desc),
        );
        buttons.push(mb);
        list.append(h('li', {}, mb));
        list.append(
          ...DIRECT_STORY_CARDS.map((c) =>
            h(
              'li',
              {},
              guardCarried(
                h(
                  'a',
                  { class: 'adm-tpl', href: directStoryHref(c.category), 'data-direct-category': c.category },
                  h('span', { class: 'adm-tpl__t' }, c.category),
                  h('span', { class: 'adm-tpl__where' }, '직접 쓰기'),
                  h('span', { class: 'adm-tpl__d' }, c.desc),
                ),
              ),
            ),
          ),
        );
      }
      const id = `tpl-${g.key}`;
      // 지금 쓰지 않는 틀(준비 중 · 닫힘)은 접어 둔다 — 누를 수 없는 카드가 화면을 차지하지 않게
      if (g.fold) {
        return h(
          'details',
          { class: 'adm-fold adm-tpl-fold', 'data-tpl-group': g.key },
          h('summary', {}, g.title, h('span', { class: 'adm-fold__s' }, `${g.codes.length}개`)),
          h('div', { class: 'adm-fold__body' }, list),
        );
      }
      return h('section', { 'aria-labelledby': id, 'data-tpl-group': g.key }, h('h2', { class: 'adm-h2 adm-tpl-group', id }, g.title), list);
    });
    sayPicked();
    const scope = h('div', { 'data-write-step': 'pick' });
    scope.append(
      ...(carried() ? [h('div', { class: 'adm-local', role: 'note', 'data-carried': '' }, ...(handoffNote ? [h('p', {}, handoffNote)] : []), h('p', {}, DIRECT_TEXT.pick))] : []),
      h('p', { class: 'adm-intro' }, '어떤 글을 쓸지 고르세요. 틀을 누르면 바로 주요 정보를 넣습니다. 틀은 저장한 뒤에는 바꿀 수 없습니다.'),
      // 자료로 만들기(W-H): 메모 · 파일 · 사진을 먼저 넣고 틀은 AI 제안으로(새 글만)
      ...(row
        ? []
        : [h(
            'p',
            { class: 'adm-help adm-make-from-link', 'data-make-from-entry': '' },
            guardCarried(h('a', { class: 'adm-btn', href: makeFromHref(fromParam), 'data-make-from-link': '' }, MF_TEXT.writeLink)),
            h('span', {}, aiOff ? AI_OFF_TEXT.link : MF_TEXT.writeLinkHelp),
          )]),
      ...groups,
      h('p', { class: 'adm-help adm-tpl-direct' }, '틀 없이 쓰려면 ', guardCarried(h('a', { class: 'adm-btn', href: `${LIST_HREF[fromType]}#new`, 'data-direct': '' }, '직접 쓰기'))),
    );
    // 주요 정보에서 [이전]으로 돌아왔으면 고른 틀 그대로 앞으로 가는 단추(없으면 다음에 무엇을 누를지 모른다 — 만들기 걷기 1226)
    const forward = state.template && templateReady(state.template) ? btn('다음', 'next', () => go('info'), true) : null;
    const f = footer([guardLeave(h('a', { class: 'adm-btn', href: listHref(), 'data-action': 'cancel' }, '취소')), ...(forward ? [forward] : [])]);
    f.notes.prepend(note);
    root.append(scope);
    mountFooter(scope, f);
  }

  // ── 2. 주요 정보(시안 op-2). 틀마다 필요한 칸만. "더 전할 말"(AI 참고 메모)은 AI 걸음과 함께 넣는다.
  let classes: ClassPanel | null = null;
  let facts: StoryFields | null = null;
  let photos: Photos | null = null;
  /** AI 대표 이미지(W-J, 총괄 · 맡은 센터 글의 센터 관리자 — 사진 칸 안) */
  let aiCover: { busy: () => boolean; redraw: () => void } | null = null;
  /**
   * 지금 대표가 AI 글(cover_index)로 자동 지정한 것인가(Item 147 후속 — 화면 메모리만). 사람이 [대표로] · [대표 해제] · [빼기]로 바꾸면 false.
   * 대표가 있고 자동이 아니면(사람이 고름 · 저장된 글의 cover_url) AI 글을 써도 덮어쓰지 않는다
   */
  let coverAuto = false;
  const coverManual = () => state.cover !== null && !coverAuto;
  const photoBusy = () => Boolean(photos?.busy() || aiCover?.busy());

  function statusLine(): HTMLElement {
    const t = state.template ? tplDef(state.template) : null;
    // 지금 상태 그대로(원장님이 여는 확인 대기 · 공개 소식지를 "임시저장"으로 보이지 않게)
    // 마지막으로 고친 때는 글쓰기 화면 머리(posts.ts data-post-edited)와 같은 말(../review-ui.ts editedTime)
    const saved = row ? [STATUS_LABEL[statusOf(row)], editedTime(row)].filter(Boolean).join(' · ') : '저장 안 됨';
    return h(
      'p',
      { class: 'adm-status-line', 'data-status-line': '' },
      t ? h('span', { class: 'adm-badge' }, t.label) : null,
      // 영역 이름과 틀 분류 이름이 같으면 한 번만(입시정보 틀: "입시정보 · 입시정보" 가 되지 않게 — PR #124 채점 권고 2)
      h('span', {}, [...new Set([POST_TYPE_LABEL[typeOf()], t?.categoryLabel].filter(Boolean))].join(' · ')),
      row ? returnedBadge(row) : null,
      h('span', {}, saved),
    );
  }

  // ── 2. 주요 정보 — 메모 → 칸 채우기(W-C, 계획서 1-4 · 1-7). 학급개설안내 · 설명회만.
  const fillsMemo = (): boolean => state.template === 'class_open' || isEv();
  /** 칸 묶음마다 붙인 표시 자리(주요 정보를 그릴 때마다 새로) */
  const markSlots = new Map<MarkKey, { wrap: HTMLElement; current: () => string }>();
  function slotMark(key: MarkKey, wrap: HTMLElement, current: () => string): void {
    markSlots.set(key, { wrap, current });
    paintMark(key);
  }
  /** 칸 하나의 표시를 지금 값에 맞춰 다시 그린다(노란 칸 · 출처 · 다름 · 메모에 없음) */
  function paintMark(key: MarkKey): void {
    const slot = markSlots.get(key);
    if (!slot) return;
    for (const old of slot.wrap.querySelectorAll(':scope > [data-memo-mark]')) old.remove();
    const m = fill.marks.get(key);
    const st = m ? liveState(m, slot.current()) : null;
    if (!m || !st) {
      delete slot.wrap.dataset.memoState;
      return;
    }
    slot.wrap.dataset.memoState = st;
    slot.wrap.append(markEl(key, m, st, markLabel(key), { ok: () => confirmMark(key), fix: () => void focusMarkField(key), use: () => useMemoValue(key) }));
  }
  function paintMarks(): void {
    for (const key of markSlots.keys()) paintMark(key);
    paintFill();
  }
  /** [맞음]: 짐작 값을 확인했다 — 노란 칸을 걷고 다음 노란 칸(없으면 채우기 결과 줄)으로 초점 */
  function confirmMark(key: MarkKey): void {
    const m = fill.marks.get(key);
    if (!m) return;
    m.state = 'filled';
    paintMark(key);
    paintFill();
    changed();
    announcer.textContent = `${markLabel(key)}: ${FILL_TEXT.confirmed}`;
    const next = root.querySelector<HTMLElement>('[data-memo-ok]') ?? root.querySelector<HTMLElement>('[data-memo-result]');
    next?.focus();
  }
  /** [고치기] · 노란 칸 안내: 그 칸으로 초점(접힌 칸이면 펼친다) */
  function focusMarkField(key: MarkKey): HTMLElement | null {
    const m = /^(\d+)\.([a-z_]+)$/.exec(key);
    if (m) return classes?.focusField(Number(m[1]), m[2] as ClassMarkKey) ?? null;
    const el = root.querySelector<HTMLElement>(key === EVENT_TITLE_KEY ? '[data-field="title"]' : `[data-field="ev_${key.slice(3)}"]`);
    openFolds(el);
    el?.focus();
    return el;
  }
  /** 노란 칸의 [맞음] 단추(접힌 칸이면 먼저 펼친다). 없으면 그 칸. */
  function markButton(key: MarkKey): HTMLElement | null {
    const field = focusMarkField(key);
    const ok = root.querySelector<HTMLElement>(`[data-memo-ok="${key}"]`);
    openFolds(ok);
    return ok ?? field;
  }
  /** [메모 값 쓰기]: 손으로 넣은 값 대신 메모 값을 넣는다. 짐작 값이면 노란 칸으로 남아 [맞음]을 기다린다. */
  function useMemoValue(key: MarkKey): void {
    const m = fill.marks.get(key);
    if (!m || !m.value) return;
    const cm = /^(\d+)\.([a-z_]+)$/.exec(key);
    if (cm) {
      const rows = classesFrom(state.templateData);
      const r = rows[Number(cm[1])];
      if (!r) return;
      setClassValue(r, cm[2] as ClassMarkKey, m.value);
      state.templateData = classData(rows);
    } else if (key === EVENT_TITLE_KEY) {
      state.title = m.value;
    } else {
      state.event[key.slice(3) as EventFillKey] = m.value;
    }
    m.state = m.guess.length ? 'guess' : 'filled';
    changed();
    draw();
    const ok = root.querySelector<HTMLElement>(`[data-memo-ok="${key}"]`);
    if (ok) {
      openFolds(ok);
      ok.focus();
    } else focusMarkField(key);
  }
  /** [칸 채우기]: 메모를 규칙으로 읽어(AI 없음) 빈 칸만 채운다. 손으로 넣은 칸은 그대로 두고 다르면 표시만. */
  function runFill(): void {
    const base = kstDate();
    const say = (text: string, tone: 'ok' | 'error', notes: string[] = []) => {
      fill.result = { text, notes, tone };
    };
    if (photos?.busy()) {
      say('사진을 올리는 중입니다. 다 올라간 뒤 다시 누르세요.', 'error');
      return paintFill(true);
    }
    if (classes) state.templateData = { ...classes.data() };
    const before = {
      templateData: state.templateData === null || state.templateData === undefined ? null : structuredClone(state.templateData),
      event: { ...state.event, target_grades: [...state.event.target_grades] },
      title: state.title,
    };
    let plan: { filled: number; guesses: number; differs: number; notes: string[]; marks: Map<MarkKey, FillMark> };
    let cut = 0;
    if (isEv()) {
      // 신청 마감 줄의 날짜 · 시각을 행사 일시와 "서로 다른 값"으로 보지 않게 그 조각을 빼고 읽는다(하루 따라가기 2026-12-25)
      const ev = readEvent(withoutDeadline(fill.memo, base), { base });
      if (ev.read.status !== 'read') {
        say(ev.read.status === 'empty' ? MEMO_TEXT.empty : MEMO_TEXT.nothing, 'error');
        return paintFill(true);
      }
      cut = ev.read.cut;
      // 잠긴 동안은 대상 학년 · 재원생 대상을 건드리지 않는다(막음 #2) — 대상 글은 학년째 덧붙이는 말 칸에
      const dl = readDeadline(fill.memo, base, ev.date?.value || state.event.at.slice(0, 10));
      const p = planEventFill(state.event, ev, base, { targetLocked: targetLocked(), title: state.title, deadline: dl });
      if (p.filled) deadlineBefore = deadline;
      if (dl) deadline = dl.problem ? dl : null;
      state.event = p.next;
      // 제목도 메모의 행사 이름으로(빈 제목만 — 줄에서 떼어 냈으면 노란 칸, 못 찾으면 제목 칸에 무엇을 넣을지 알림)
      state.title = p.title;
      enrolledHint = p.enrolledHint ? 'memo' : '';
      plan = p;
    } else {
      const r = readClasses(fill.memo, { base });
      if (r.read.status !== 'read' || !r.classes.length) {
        say(r.read.status === 'empty' ? MEMO_TEXT.empty : MEMO_TEXT.nothing, 'error');
        return paintFill(true);
      }
      cut = r.read.cut;
      const p = planClassFill(classesFrom(state.templateData), r);
      state.templateData = classData(p.next);
      plan = p;
    }
    fill.marks = plan.marks;
    fill.okAll = null;
    // 되돌리기는 칸을 바꾼 채우기에만(아무것도 채우지 않았으면 앞의 되돌리기 값을 그대로 둔다)
    if (plan.filled) fill.undo = before;
    fill.result = { text: '', notes: plan.notes, tone: 'ok', counts: { filled: plan.filled, differs: plan.differs, cut, hadGuesses: plan.guesses > 0 } };
    changed();
    draw();
    root.querySelector<HTMLElement>('[data-memo-result]')?.focus();
  }
  /** [채우기 되돌리기]: 채우기 직전 값으로 한 번에 */
  function undoFill(): void {
    if (!fill.undo) return;
    state.templateData = fill.undo.templateData;
    state.event = { ...fill.undo.event };
    state.title = fill.undo.title;
    deadline = deadlineBefore;
    fill.undo = null;
    fill.okAll = null;
    fill.marks = new Map();
    fill.result = { text: FILL_TEXT.undone, notes: [], tone: 'ok' };
    changed();
    draw();
    root.querySelector<HTMLElement>('[data-memo-result]')?.focus();
  }
  /** [노란 칸 n곳 모두 맞음]: 남은 노란 칸을 한 번에 확인한다(어느 칸인지 기억해 되돌릴 수 있다) */
  function confirmAll(): void {
    const keys = guessKeys();
    if (!keys.length) return;
    for (const k of keys) {
      const m = fill.marks.get(k);
      if (m) m.state = 'filled';
    }
    fill.okAll = keys;
    paintMarks();
    changed();
    announcer.textContent = FILL_TEXT.okAllDone(keys.length);
    root.querySelector<HTMLElement>('[data-memo-ok-all-undo]')?.focus();
  }
  /** [모두 맞음 되돌리기]: 한 번에 확인한 칸 가운데 값이 그대로인 칸만 다시 노란 칸으로 */
  function undoConfirmAll(): void {
    for (const k of fill.okAll ?? []) {
      const m = fill.marks.get(k);
      if (m && m.state === 'filled' && m.guess.length) m.state = 'guess';
    }
    fill.okAll = null;
    paintMarks();
    changed();
    announcer.textContent = FILL_TEXT.okAllUndone;
    (root.querySelector<HTMLElement>('[data-memo-ok-all]') ?? root.querySelector<HTMLElement>('[data-memo-ok]'))?.focus();
  }
  /** 결과 줄 글자: 채우기 결과면 지금 남은 노란 칸 수로(0곳이 되면 끝난 상태 문구) */
  function resultText(r: NonNullable<typeof fill.result>): string {
    const c = r.counts;
    if (!c) return r.text;
    const left = guessKeys().length;
    return [c.filled || c.differs ? FILL_TEXT.result(c.filled, left, c.differs, c.hadGuesses) : FILL_TEXT.same, c.cut ? MEMO_TEXT.cut(c.cut) : ''].filter(Boolean).join(' ');
  }
  let fillResultSlot: HTMLElement | null = null;
  /** 채우기 결과 줄 · 칸에 넣지 않은 곳 목록을 다시 그린다(focus: 결과 줄로 초점) */
  function paintFill(focus = false): void {
    if (!fillResultSlot) return;
    const r = fill.result;
    const out: HTMLElement[] = [];
    if (r) {
      out.push(h('p', { class: r.tone === 'error' ? 'adm-form__error' : 'adm-memo-fill__result', role: 'status', tabindex: -1, 'data-memo-result': r.tone }, resultText(r)));
      const left = guessKeys().length;
      const again = (fill.okAll ?? []).some((k) => fill.marks.get(k)?.state === 'filled');
      if (left >= 2 || again) {
        out.push(
          h(
            'div',
            { class: 'adm-memo-fill__acts', 'data-memo-ok-all-box': '' },
            left >= 2 ? h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-memo-ok-all': String(left), onclick: confirmAll }, FILL_TEXT.okAll(left)) : null,
            again ? h('button', { type: 'button', class: 'adm-btn', 'data-memo-ok-all-undo': '', onclick: undoConfirmAll }, FILL_TEXT.okAllUndo) : null,
          ),
        );
      }
      if (r.notes.length) {
        out.push(
          h(
            'div',
            { class: 'adm-memo-notes', 'data-memo-notes': String(r.notes.length) },
            h('p', { class: 'adm-memo-notes__t' }, FILL_TEXT.unreadTitle),
            h('ul', {}, r.notes.map((n) => h('li', {}, n))),
          ),
        );
      }
    }
    fillResultSlot.replaceChildren(...out);
    if (focus) fillResultSlot.querySelector<HTMLElement>('[data-memo-result]')?.focus();
  }
  /** 메모 칸 · [칸 채우기] · [채우기 되돌리기] · 결과 */
  function memoBox(): HTMLElement {
    const id = uid('fillmemo');
    const area = h('textarea', { id, class: 'adm-input adm-textarea adm-textarea--short', rows: 4, 'data-field': 'fill_memo', autocomplete: 'off' });
    area.value = fill.memo;
    const personal = h('p', { class: 'adm-return-box adm-memo-fill__warn', role: 'status', 'data-memo-personal': '' });
    const showPersonal = () => {
      const n = fill.memo.trim() ? maskMemo(fill.memo).masked : 0;
      personal.hidden = n === 0;
      personal.textContent = n ? FILL_TEXT.personal(n) : '';
    };
    showPersonal();
    // 메모는 화면 상태에만 둔다(changed() 를 부르지 않는다 — 기기 보관본에 들어가지 않음)
    area.addEventListener('input', () => {
      fill.memo = area.value;
      showPersonal();
    });
    fillResultSlot = h('div', { class: 'adm-memo-fill__out', 'data-memo-result-box': '' });
    paintFill();
    return h(
      'section',
      { class: 'adm-section adm-memo-fill', 'aria-labelledby': 'write-memo', 'data-memo-fill': '' },
      h('h2', { class: 'adm-h2', id: 'write-memo' }, '메모로 칸 채우기'),
      field(FILL_TEXT.label, id, area, FILL_TEXT.help),
      personal,
      h(
        'div',
        { class: 'adm-memo-fill__acts' },
        h('button', { type: 'button', class: 'adm-btn', 'data-memo-fill-run': '', onclick: runFill }, FILL_TEXT.fill),
        fill.undo ? h('button', { type: 'button', class: 'adm-btn', 'data-memo-undo': '', onclick: undoFill }, FILL_TEXT.undo) : null,
      ),
      fillResultSlot,
      h('p', { class: 'adm-help' }, FILL_TEXT.keep),
    );
  }

  // ── 2. 주요 정보 — 지난 글에서 반 가져오기(W-C A6, 학급개설안내). 개강일은 비운다(지어내지 않음).
  let pastSlot: HTMLElement | null = null;
  async function loadPast(): Promise<void> {
    past.loading = true;
    past.error = '';
    paintPast();
    const sel = ctx.supabase.from('posts').select('id, title, status, updated_at, template_data').eq('template', 'class_open');
    const { data, error } = await (state.center_id ? sel.eq('center_id', state.center_id) : sel.is('center_id', null)).order('updated_at', { ascending: false }).limit(10);
    past.loading = false;
    if (error) past.error = `지난 글을 불러오지 못했습니다. ${loadErrorText(error)}`;
    else {
      past.rows = ((data ?? []) as Row[])
        .filter((r) => r.id !== row?.id)
        .map((r) => ({ id: r.id, title: str(r.title) || '(제목 없음)', date: str(r.updated_at), classes: classesFrom(r.template_data).filter((c) => c.name.trim() || c.subject.trim() || c.grade.trim()) }))
        .filter((r) => r.classes.length > 0);
    }
    paintPast();
  }
  /** 반 한 줄 요약(지난 글 목록) */
  const classLine = (c: ClassRow): string =>
    [c.name.trim() || '이름 없는 반', c.subject, c.grade, daysText(c.days), c.start_time ? `${c.start_time}${c.end_time ? `~${c.end_time}` : ''}` : ''].filter(Boolean).join(' · ');
  /** [이 반 다시 열기]: 개강일을 비운 반을 맨 뒤에(지금 반이 빈 반 하나뿐이면 그 자리에) */
  function reopenClass(c: ClassRow): void {
    if (classes) state.templateData = { ...classes.data() };
    const rows = classesFrom(state.templateData);
    const blank = (r: ClassRow) => JSON.stringify(classData([r])) === JSON.stringify(classData([emptyClass()]));
    const list = rows.length === 1 && blank(rows[0]) ? [] : rows;
    if (list.length >= MAX_CLASSES) {
      past.say = FILL_TEXT.pastFull;
      return paintPast(true);
    }
    // 빈 반 하나를 바꿔 넣으면 그 빈 반에 붙었던 표시(메모에 없음 등)는 버린다
    if (!list.length && rows.length) fill.marks = remapClassMarks(fill.marks, []);
    list.push(copyClass(c));
    state.templateData = classData(list);
    past.say = FILL_TEXT.pastAdded(c.name.trim(), list.length);
    changed();
    draw();
    root.querySelector<HTMLElement>('[data-past-say]')?.focus();
  }
  function paintPast(focusSay = false): void {
    if (!pastSlot) return;
    const listId = 'write-past-list';
    const toggle = h(
      'button',
      {
        type: 'button',
        class: 'adm-btn',
        'aria-expanded': String(past.open),
        'aria-controls': listId,
        'data-past-open': '',
        onclick: () => {
          past.open = !past.open;
          if (past.open && !past.rows && !past.loading) void loadPast();
          else paintPast();
          pastSlot?.querySelector<HTMLElement>('[data-past-open]')?.focus();
        },
      },
      past.open ? FILL_TEXT.pastClose : FILL_TEXT.pastOpen,
    );
    const body = h('div', { id: listId, class: 'adm-past', hidden: !past.open, 'data-past-list': '' });
    if (past.open) {
      body.append(h('p', { class: 'adm-help' }, FILL_TEXT.pastHelp));
      if (past.loading) body.append(h('p', { class: 'adm-count', role: 'status' }, FILL_TEXT.pastLoading));
      else if (past.error) body.append(h('p', { class: 'adm-form__error', role: 'alert' }, past.error));
      else if (past.rows && !past.rows.length) body.append(h('p', { class: 'adm-help', role: 'status', 'data-past-none': '' }, FILL_TEXT.pastNone));
      else if (past.rows) {
        body.append(
          h(
            'ul',
            { class: 'adm-past__posts' },
            past.rows.map((p) =>
              h(
                'li',
                { class: 'adm-past__post', 'data-past-post': String(p.id) },
                h('p', { class: 'adm-past__t' }, p.title, p.date ? h('span', { class: 'adm-past__d' }, ` ${formatDateTime(p.date)}`) : null),
                h(
                  'ul',
                  { class: 'adm-past__classes' },
                  p.classes.map((c, k) =>
                    h(
                      'li',
                      { class: 'adm-past__class' },
                      h('span', {}, classLine(c)),
                      h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-past-class': `${p.id}-${k}`, 'aria-label': `${c.name.trim() || '이름 없는 반'} ${FILL_TEXT.pastUse}`, onclick: () => reopenClass(c) }, FILL_TEXT.pastUse),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      }
    }
    pastSlot.replaceChildren(toggle, body, h('p', { class: 'adm-help adm-past__say', role: 'status', tabindex: -1, 'data-past-say': '', hidden: !past.say }, past.say));
    if (focusSay) pastSlot.querySelector<HTMLElement>('[data-past-say]')?.focus();
  }
  function pastBox(): HTMLElement {
    pastSlot = h('div', { class: 'adm-past-box', 'data-past': '' });
    paintPast();
    return pastSlot;
  }

  /** [더 넣기] 접기(W-C A5): 값이 있으면 펼쳐 둔다. 검사에 걸린 칸 · 노란 칸이 안에 있으면 fieldEl · markButton 이 펼친다. */
  function moreFold(key: string, summary: string, open: boolean, children: (HTMLElement | null)[]): HTMLDetailsElement {
    return h(
      'details',
      { class: 'adm-fold adm-more-fold', open, 'data-more': key },
      // '더 넣기'는 한 줄로 두고 좁은 폭에서는 오른쪽 요약 문구가 줄바꿈된다(채점 103 작음 1)
      h('summary', {}, h('span', { class: 'adm-more-fold__t' }, '더 넣기'), h('span', { class: 'adm-fold__s' }, summary)),
      h('div', { class: 'adm-fold__body' }, children),
    );
  }
  function openFolds(el: Element | null): void {
    let d = el?.closest('details') ?? null;
    while (d) {
      d.open = true;
      d = d.parentElement?.closest('details') ?? null;
    }
  }
  /** 사진 고르기 창을 연다 — 사진 칸이 접혀 있으면 먼저 펼친다(올리는 중 표시가 보이게) */
  function pickPhoto(): void {
    if (!photos) return;
    openFolds(photos.el);
    photos.pick(true);
  }

  /** 본문을 직접 쓴 글은 [다음]이 만들기 걸음(AI)을 건너뛴다. 수업 살펴보기는 사진 자리([이미지 n])만 있는 본문을 쓴 것으로 보지 않고, AI 를 써 본 글이면 결과가 있는 만들기 걸음을 그대로 지난다 */
  function skipsMake(): boolean {
    if (isEv() || isGen() || isAdm() || state.template === 'study_note' || isMisc(state.template)) return Boolean(state.body.trim());
    return state.template === 'class_look' && !aiTried() && Boolean(state.body.replace(/\[이미지\s*\d+\]/g, '').trim());
  }

  function drawInfo(focusField?: string): void {
    const type = typeOf();
    const def = tplDef(state.template as WTemplate);
    const form = h('form', { class: 'adm-form--page adm-post-form', novalidate: true, 'data-write-step': 'info' });
    form.addEventListener('submit', (e) => e.preventDefault());
    form.append(statusLine());
    // 가리기를 거치지 않은 사진이 있는 글: 맨 위에 한 번(무엇을 해야 하는지 — PR #159 채점 C-a)
    const unmasked = masked() ? state.images.filter((i) => !state.checks.some((c) => c.url === i.url)).length : 0;
    if (unmasked) form.append(h('p', { class: 'adm-lock-note', role: 'note', 'data-unmasked-note': String(unmasked) }, PHOTO_GATE_TEXT.oldPost(unmasked)));
    if (def.data === 'newsletter') {
      form.classList.add('adm-form--nl');
      return drawNewsletterInfo(form, focusField);
    }
    // 메모 먼저(W-C): 학급개설안내 · 설명회는 맨 위에 메모 칸 + [칸 채우기]
    markSlots.clear();
    fillResultSlot = null;
    pastSlot = null;
    // AI 꺼짐(F1): AI 를 붙인 틀은 맨 위에 한 번 — 직접 쓰기로 작성한다
    if (aiOff && hasMake(state.template)) form.append(aiOffBox(isAdm() ? AI_OFF_TEXT.writeAdmission : AI_OFF_TEXT.write));
    if (handoffNote) form.append(h('p', { class: 'adm-return-box', role: 'note', 'data-write-handoff-note': '' }, handoffNote));
    if (handoffHeld()) form.append(handoffKeepLine());
    // 자료로 만들기 고리(B2 · B3): 틀 고르기를 건너뛰는 AI 틀(입시정보 · ?template= 로 연 수업 살펴보기 · 학습노트 · 이모저모)에도 새 글이면 맨 위에
    const mfKind = row || handoff ? null : isMisc(state.template) ? 'center_misc' : state.template === 'class_look' || state.template === 'study_note' || state.template === 'admission_info' ? state.template : null;
    if (mfKind)
      form.append(
        h(
          'p',
          { class: 'adm-help adm-make-from-link', 'data-make-from-entry': mfKind },
          h('a', { class: 'adm-btn', href: makeFromHref(isAdm() ? 'admission' : 'story', mfKind), 'data-make-from-link': '' }, MF_TEXT.writeLink),
          h('span', {}, aiOff ? AI_OFF_TEXT.link : isAdm() ? MF_TEXT.writeLinkAdmission : MF_TEXT.writeLinkLook),
        ),
      );
    if (docReadOn()) form.append(docReadBox());
    if (fillsMemo()) form.append(memoBox());

    // 통합 입시정보: 분류 · 주제 · 하고 싶은 말 + [학교 · 일정 · 참고 글 더 넣기](../editor/admission-fields.ts). 센터 칸 · 제목 칸 · 분류 고르기 칸은 없다(통합 글, 제목은 AI)
    admPanel = null;
    if (isAdm()) {
      const panel = admissionFields({
        initial: state.templateData,
        category: state.category,
        memo: ai.memo,
        reference: adm.reference,
        aiOff,
        onData: (raw) => {
          state.templateData = raw;
          changed();
        },
        onCategory: (c) => {
          state.category = c;
          changed();
        },
        // 메모 · 참고 자료는 화면 메모리에만(changed() 를 부르지 않는다 — 기기 보관본에 들어가지 않음)
        onMemo: (m) => {
          ai.memo = m;
        },
        onReference: (r) => {
          adm.reference = r;
        },
      });
      admPanel = panel;
      form.append(panel.el);
    }

    if (isEv()) form.append(eventKindField());
    // 센터(총괄 관리자 · 여러 센터를 맡은 센터 관리자가 고른다. 센터 1곳이면 그 센터). 설명회·간담회 짝은 저장한 뒤 센터를 바꾸지 않는다(글 · 일정 두 줄이 같은 센터여야 한다).
    if (canPickCenter(ctx) && isEv() && row) {
      form.append(
        h(
          'div',
          { class: 'adm-field' },
          h('span', { class: 'adm-field__label' }, '센터'),
          h('p', { class: 'adm-input adm-input--static', 'data-ev-center': '' }, state.center_id ? ctx.centerName(state.center_id) : HUB_LABEL),
          h('p', { class: 'adm-help' }, PAIR_TEXT.centerLocked),
        ),
      );
    } else if (canPickCenter(ctx) && !isAdm()) {
      const id = uid('center');
      const hub = isOwner && type === 'notice';
      // 통합은 기본값이 아니라 고르는 보기(원장 결정 2026-12-21). 저장된 통합 글(row)은 통합이 골라진 채로 연다
      const pickFirst = hub && centerMustPick();
      const sel = h(
        'select',
        { id, class: 'adm-input', 'data-field': 'center_id' },
        hub && !pickFirst ? h('option', { value: '' }, HUB_LABEL) : h('option', { value: '' }, '센터를 고르세요'),
        pickFirst ? h('option', { value: HUB_VALUE }, HUB_LABEL) : null,
        pickableCenters(ctx).map((c) => h('option', { value: c.id }, centerLabel(c))),
      );
      sel.value = state.center_id ?? (pickFirst && centerChosen() ? HUB_VALUE : '');
      sel.disabled = centerLocked();
      sel.addEventListener('change', () => {
        if (pickFirst) centerPicked = sel.value !== '';
        state.center_id = sel.value && sel.value !== HUB_VALUE ? sel.value : null;
        // 지난 글 목록은 센터마다(다시 열면 새 센터 것으로 읽는다)
        past.rows = null;
        past.error = '';
        if (past.open) void loadPast();
        changed();
      });
      const help = centerLocked()
        ? LOCKED_CENTER_HELP
        : !isOwner
          ? isEv()
            ? MINE_EVENT_HELP
            : MINE_HELP
          : isEv()
            ? '통합을 고르면 통합 메인과 5개 센터 공지사항에 함께 보입니다. 통합 설명회의 마감 · 내리기는 총괄 관리자만 합니다. 저장한 뒤에는 센터를 바꿀 수 없습니다.'
            : type === 'notice'
              ? '통합을 고르면 통합 메인과 5개 센터 공지사항에 함께 보입니다.'
              : null;
      // 공지 · 설명회의 센터는 "통합"도 고르는 값이라 비움이 아니다 — 표시 없음(총괄 결정 D3 보고). 센터 관리자(여러 센터)는 통합이 없어 필수
      form.append(field('센터', id, sel, help, type === 'story' || !isOwner || pickFirst || undefined));
    }

    const titleId = uid('title');
    const title = h('input', { id: titleId, type: 'text', class: 'adm-input', maxlength: 200, value: state.title, 'data-field': 'title', enterkeyhint: 'next' });
    title.addEventListener('input', () => {
      state.title = title.value;
      if (isEv()) {
        paintMark(EVENT_TITLE_KEY);
        paintFill();
      }
      changed();
    });
    const aiTitle = hasMake(state.template) && !aiOff;
    // 입시정보는 제목 칸을 두지 않는다(필수 두 칸 + 메모만 — 제목은 AI 가 쓰고 미리보기에서 고친다)
    if (!isAdm()) {
      // 본문이 이미 있으면 [다음]이 만들기 걸음(AI)을 건너뛰어 제목을 바로 본다 — 그때는 "비워 두어도 됩니다"라고 하지 않는다(하루 따라가기 2026-12-25)
      const titleHelp = (): string => (isEv() ? (aiTitle && !skipsMake() ? AI_TEXT.eventTitleHelp : '안내 글과 일정에 같은 제목이 쓰입니다.') : aiTitle ? (skipsMake() ? AI_TEXT.titleNow : AI_TEXT.titleHelp) : '');
      const titleField = field('제목', titleId, title, titleHelp() || null, true);
      const titleLine = titleField.querySelector<HTMLElement>('.adm-help');
      if (titleLine) form.addEventListener('input', () => (titleLine.textContent = titleHelp()));
      form.append(titleField);
      // 설명회: 메모 채우기 표시(노란 칸 · 메모에 없음 + 무엇을 넣을지)
      if (isEv()) slotMark(EVENT_TITLE_KEY, titleField, () => state.title.trim());
    }
    const evFields = isEv() ? eventFields() : null;
    if (evFields) form.append(...evFields.main);

    // 분류(센터 이야기) + 동의 확인(내신 우수자). 수업 살펴보기 · 우수 학습노트는 틀이 분류를 정한다(칸 없음, 계획서 1-C)
    // 입시정보 분류는 위 입시정보 칸의 버튼 넷(분류 고르기 칸 없음)
    syncCategory();
    const auto = autoCategory();
    const cats = auto || isAdm() ? [] : categoriesOf(type);
    let consentBox: HTMLElement | null = null;
    if (auto) form.append(h('p', { class: 'adm-help', 'data-auto-category': auto }, STORY_TEXT.category(auto)));
    if (cats.length) {
      const id = uid('category');
      const sel = h('select', { id, class: 'adm-input', 'data-field': 'category' }, h('option', { value: '' }, '분류를 고르세요'), cats.map((c) => h('option', { value: c }, c)));
      if (state.category && !cats.includes(state.category)) sel.append(h('option', { value: state.category }, `${state.category} (목록에 없는 분류)`));
      sel.value = state.category;
      sel.addEventListener('change', () => {
        state.category = sel.value;
        if (consentBox) consentBox.hidden = !needsConsent(state.category);
        changed();
      });
      form.append(field('분류', id, sel, null, true));
    }

    // 학급개설안내: 반 목록(지금 있는 입력 조각, 시간은 고르는 칸)
    classes = null;
    if (def.data === 'class_open') {
      // 접힌 [더 넣기] 안(끝 시각 · 개강일)에 노란 칸 · 다른 값이 있는 반은 처음부터 펼친다
      const needsOpen = (i: number) =>
        (['end_time', 'start_date'] as const).some((k) => {
          const m = fill.marks.get(classMarkKey(i, k));
          const v = markValue(classMarkKey(i, k));
          const st = m && v !== null ? liveState(m, v) : null;
          return st === 'guess' || st === 'differs';
        });
      classes = classPanel({
        initial: state.templateData,
        pickTime: true,
        decorate: (r, i, key, wrap) => slotMark(classMarkKey(i, key), wrap, () => classValue(r, key)),
        openRows: needsOpen,
        // 반을 옮기거나 빼면 표시도 그 반을 따라간다(옆 반에 붙지 않게, 새 반은 표시 없음).
        // 복사본은 가져간 값의 표시를 같은 상태로 가져간다 — 노란 칸은 복사본에서도 [맞음]을 받아야 한다(개강일은 비우므로 표시 없음)
        onReorder: (order, copies) => {
          fill.marks = remapClassMarks(fill.marks, order, copies);
        },
        onChange: () => {
          state.templateData = classes ? { ...classes.data() } : null;
          paintMarks();
          changed();
        },
      });
      form.append(pastBox(), classes.el);
    }

    // 요점 상자 틀(일반 공지 · 수업 살펴보기 · 우수 학습노트): 틀별 칸 조각(../editor/story-fields.ts). 입력 값은 바로 state 에 둔다(기기 보관 · 미리보기 · 저장이 같은 값).
    facts = null;
    const factsTpl = state.template && isFactsTemplate(state.template) ? state.template : null;
    if (factsTpl) {
      const panel: StoryFields = storyFields({
        template: factsTpl,
        initial: state.templateData,
        onChange: () => {
          // 이 화면에 칸이 없는 정리 그림(points · timeline)은 연 그대로 둔다(글쓰기 화면 posts.ts factsBase 와 같음)
          // 칸 조각은 아는 칸만 돌려준다 — 수업 살펴보기 [참고](concept)는 앞 자료에서 옮긴다(../editor/look-concept.ts)
          state.templateData = keepConcept({ ...factsVisuals(state.templateData), ...panel.value() }, state.templateData);
          changed();
        },
      });
      facts = panel;
      form.append(panel.el);
    }
    // 본문(틀 요소 위에 보이는 글) + 서식 버튼 — 글쓰기 화면과 같은 조각(../editor/body-field.ts)
    const bodyBox = bodyField({
      value: state.body,
      required: (def.data === 'none' && !isLook()) || def.data === 'event_notice',
      rows: 10,
      help:
        def.data === 'class_open'
          ? `반 표 위에 보입니다. ${BODY_HELP}`
          : def.data === 'event_notice'
            ? `안내 문장을 씁니다. 일시 · 장소 · 대상은 위 일정 칸에 넣습니다. ${aiOff ? '' : `${AI_TEXT.eventBodyEmpty} `}${BODY_HELP}`
            : state.template === 'class_look'
              ? `${aiOff ? '' : `${LOOK_TEXT.bodyEmpty} `}${BODY_HELP} ${LOOK_CONCEPT_TEXT.bodyHelp}`
              : state.template === 'study_note' || isMisc(state.template)
                ? `${aiOff ? '' : `${LOOK_TEXT.bodyEmpty} `}${BODY_HELP}`
                : isGen()
                  ? `${aiOff ? '' : `${AI_TEXT.generalBodyEmpty} `}${BODY_HELP}`
                  : undefined,
      onEdit: () => {
        state.body = bodyArea.value;
        changed();
      },
      onPhoto: pickPhoto,
    });
    const bodyArea = bodyBox.area;
    bodyArea.addEventListener('input', () => {
      state.body = bodyArea.value;
      changed();
    });
    // 학급개설안내는 본문 · 사진을 [더 넣기]로 접는다(W-C A5). 그 밖의 틀은 지금 자리 그대로.
    // 입시정보도 접는다 — 본문은 AI 가 쓰고 미리보기에서 고친다(처음 화면에는 필수 두 칸 + 메모만, 1-C)
    const classMore = def.data === 'class_open' || isAdm();
    const carry = carryBox(
      () => bodyArea.value,
      (v) => {
        bodyArea.value = state.body = v;
        changed();
        bodyArea.focus();
      },
    );
    form.addEventListener('input', carry.paint);
    // 본문을 [더 넣기]로 접는 틀에서는 접기 밖(늘 보이는 자리)에
    const back = hiddenBox();
    if (back) form.append(back);
    if (!classMore) form.append(carry.el, bodyBox.el);

    // 사진(여러 장 · 대표 · 본문에 넣기) — 글쓰기 화면과 같은 조각. 센터 이야기 글(수업 살펴보기 · 학습노트 등)은 장마다 가리기 화면을 거쳐 올린다(masked).
    photos = photoManager({
      supabase: ctx.supabase,
      centerId: () => state.center_id,
      initial: state.images,
      cover: () => state.cover,
      setCover: (url) => {
        state.cover = url;
        coverAuto = false;
        // 사진을 대표로 바꾸면 AI 대표 표시([지금 대표 이미지(AI)])도 바로 내린다
        aiCover?.redraw();
        changed();
      },
      onFresh: (url) => fresh.add(url),
      masked: masked(),
      undo: photoUndo,
      body: { get: () => bodyArea.value, set: (v) => void (bodyArea.value = state.body = v) },
      // 공책 안내 한 줄(가리기 창)은 학습노트 · 우수일기 글에서만(../template-gate.ts notebookPost)
      notebook: () => notebookPost({ type: typeOf(), template: dbTemplate(state.template), category: state.category }),
      // 그림 갈래 물음(가리기 창 맨 위): 글자 중심 그림은 사진으로 넣지 않고 글로(원장님 요구 2026-12-22)
      onUnused: photosUnused,
      onTextImage: (file) => {
        textPics.push(file);
        drawTextPics();
      },
      initialChecks: state.checks,
      onChange: (before, after) => {
        state.images = photos?.images() ?? state.images;
        state.checks = photos?.checks() ?? state.checks;
        aiCover?.redraw();
        const next = remapImageRefs(bodyArea.value, before, after);
        if (next !== bodyArea.value) bodyArea.value = state.body = next;
        changed();
      },
      onInsert: (n) => {
        bodyBox.insertLine(imageRef(n), document.activeElement === bodyArea);
        toast(`본문에 [이미지 ${n}] 을 넣었습니다.`);
        if (returnTo && !photos?.busy()) go(returnTo);
      },
    });
    if (photos) {
      // 틀별 사진 도움말(post-template.ts TEMPLATE_PHOTOS — 일반 공지 "학원 · 수업 · 사람이 보이는 사진은 올리지 않습니다.")
      const help = templatePhotoHelp(dbTemplate(state.template));
      if (help) photos.el.querySelector('legend')?.after(h('p', { class: 'adm-help', 'data-photo-help': '' }, help));
      drops = dropNotes(() => original);
      photos.el.append(drops.photos, drops.cover);
      drops.update({ cover: state.cover, images: state.images, files: state.files }, publishedOnce(row) && !askMode);
    }
    // AI 대표 이미지(W-J): 총괄 관리자 · 맡은 센터 글의 센터 관리자에게 사진 칸 안에 붙인다(원장님 결정 2026-12-21 — 통합 · 남의 센터 글은 없음). 대표로 쓸 때만 올린다.
    aiCover = null;
    // 센터 이야기 글은 대표 이미지도 가린 사진에서만 고른다(AI 대표 이미지 없음 — 계획서 Kc7Lq2Wx9Tn4Rb8 7-1). 공지 · 입시정보는 사진은 가려도 AI 대표 이미지는 그대로
    if (photos && (isOwner || managesCenter(ctx.admin, state.center_id)) && !storyPhotos(typeOf(), dbTemplate(state.template)) && !aiOff) {
      const panel = aiCoverPanel({
        supabase: ctx.supabase,
        request: () => buildImageRequest({ center_id: state.center_id, post_id: row?.id ?? null, template: dbTemplate(state.template), category: state.category, title: state.title }),
        centerId: () => state.center_id,
        cover: () => state.cover,
        setCover: (url) => {
          state.cover = url;
          coverAuto = false;
          photos?.redraw();
          changed();
        },
        onFresh: (url) => fresh.add(url),
        // 사진 목록에 없는 대표 = AI 대표: 임시저장 · 걸음 이동 · 다시 열기에도 [지금 대표 이미지(AI)]를 그대로 보여 준다
        isPhotoCover: (url) => state.images.some((i) => i.url === url),
      });
      aiCover = panel;
      photos.el.append(panel.el);
    }
    const plain = photos ? plainField() : null;
    if (plain && photos) photos.el.append(plain);
    // 문서 속 그림(사진 후보)은 사진 칸 맨 위 — 후보가 남아 있으면 접힌 칸도 펼친다
    const pics = photos ? docPhotoBox() : null;
    if (pics && photos) photos.el.querySelector('legend')?.after(pics);
    textPicSlot = photos ? h('div', { 'data-text-pics-slot': '' }) : null;
    if (textPicSlot && photos) photos.el.querySelector('legend')?.after(textPicSlot);
    drawTextPics();
    const hasPhotos = state.images.length > 0 || Boolean(state.cover) || state.coverPlain || pics !== null;
    if (classMore) {
      form.append(moreFold(isAdm() ? 'admission_body' : 'class_open', '본문 · 사진', Boolean(state.body.trim()) || hasPhotos || aiOff || !carry.el.hidden, [carry.el, bodyBox.el, photos?.el ?? null]));
    } else if (evFields) {
      // 설명회 · 간담회: 끝 시각 · 신청 마감 · 다루는 내용 · 사진은 [더 넣기](값이 있거나 노란 칸 · 다른 값이 있으면 펼침). 정원은 접기 밖(B-5)
      const markOpen = Boolean(deadline?.problem) || (['end', 'apply'] as const).some((k) => {
        const m = fill.marks.get(eventMarkKey(k));
        const st = m ? liveState(m, eventValue(state.event, k)) : null;
        return st === 'guess' || st === 'differs';
      });
      const evOpen = Boolean(state.event.end.trim() || state.event.apply.trim()) || topicsOf(state.templateData).some((x) => x.trim()) || hasPhotos || markOpen;
      form.append(moreFold('event_notice', '끝 시각 · 신청 마감 · 다루는 내용 · 사진', evOpen, [...evFields.more, topicsPanel(), photos?.el ?? null]));
    } else {
      form.append(photos.el);
    }

    if (cats.length) {
      const consentId = uid('consent');
      const consent = h('input', { id: consentId, type: 'checkbox', class: 'adm-check__box', checked: state.consent, 'data-field': 'consent_confirmed' });
      consent.addEventListener('change', () => {
        state.consent = consent.checked;
        changed();
      });
      consentBox = h(
        'div',
        { class: 'adm-field adm-field--consent', 'data-consent': '' },
        h('label', { class: 'adm-check', for: consentId }, consent, CONSENT_LABEL),
        h('p', { class: 'adm-help' }, '학생 이름·사진·성적이 드러나는 글은 이 확인이 있어야 확인 요청·공개됩니다. 확인 전에는 임시저장만 됩니다.'),
      );
      consentBox.hidden = !needsConsent(state.category);
      form.append(consentBox);
    }

    const leave = (to: StepKey) => {
      state.images = photos?.images() ?? state.images;
      state.checks = photos?.checks() ?? state.checks;
      if (classes) state.templateData = { ...classes.data() };
      if (photoBusy()) return fail('사진을 올리는 중입니다. 다 올라간 뒤 다시 누르세요.');
      if (to === 'preview' || to === 'make') {
        const p = problems(false, false, true, to === 'make');
        if (p) return showProblem(p);
      }
      go(to);
    };
    // 원장님: 저장된 짝의 내리기 · 지우기(설명회·간담회)
    const manage = isEv() ? pairManage() : null;
    if (manage) form.append(manage);
    const buttons = [
      row ? null : btn('이전', 'prev', () => leave('pick')),
      draftBtn(),
      // 설명회·간담회·행사: 본문을 직접 썼으면 지금처럼 미리보기로(직접 쓰는 길 그대로), 비었으면 만들기 걸음(AI — 관리자 점검 1220 (가) 2)
      // 본문을 직접 쓴 설명회 · 학습노트는 만들기 걸음을 건너뛴다(직접 쓰기 길의 걸음 수 그대로 — PR #288 채점 감점 "걸음 +1")
      // 일반 공지도 같다(본문을 직접 썼으면 미리보기로 — 원장님 요구 2026-12-16)
      // 통합 입시정보도 같다: [AI 글 없이 직접 쓰기]로 본문을 쓴 뒤 [다음]이 방금 떠난 만들기 걸음으로 되돌아갔다(관리자 화면 걷기 12-23 4절 — 입시정보 쓰기 걸음)
      btn('다음', 'next', () => leave(hasMake(state.template) && !skipsMake() ? 'make' : 'preview'), true),
    ].filter((b): b is HTMLButtonElement => b !== null);
    root.append(form);
    mountFooter(form, footer(buttons));
    const target = fieldEl(focusField);
    if (target) target.focus({ preventScroll: true });
  }

  // ── 2. 주요 정보 — 설명회·간담회 일정 칸(계획서 1-J ②). 검사는 ../post-event-input.ts(DB 제약과 같은 검사).
  function eventKindField(): HTMLElement {
    const id = uid('evkind');
    const sel = h('select', { id, class: 'adm-input', 'data-field': 'ev_kind' }, EVENT_KINDS.map((k) => h('option', { value: k }, EVENT_KIND_LABEL[k])));
    sel.value = state.event.kind;
    sel.addEventListener('change', () => {
      state.event.kind = sel.value;
      changed();
    });
    return field('종류', id, sel, null, true);
  }

  /** 일정 칸: main 은 늘 보이는 칸(일시 · 장소 · 대상 학년 · 정원 · 대상 덧붙이는 말 · 재원생 대상), more 는 [더 넣기] 안(끝 시각 · 신청 마감 — W-C A5) */
  function eventFields(): { main: HTMLElement[]; more: HTMLElement[] } {
    type StrKey = 'kind' | 'at' | 'end' | 'apply' | 'location' | 'target' | 'capacity';
    const input = (key: StrKey, fieldKey: string, attrs: Record<string, unknown>) => {
      const id = uid(fieldKey);
      const el = h('input', { id, class: 'adm-input', 'data-field': fieldKey, value: state.event[key], ...attrs });
      el.addEventListener('input', () => {
        state.event[key] = el.value;
        if ((EVENT_FILL as readonly string[]).includes(key)) {
          paintMark(eventMarkKey(key as EventFillKey));
          paintFill();
        }
        changed();
      });
      return { id, el };
    };
    /** 메모 채우기 표시 자리(칸 묶음 아래) */
    const marked = (key: EventFillKey, wrap: HTMLElement) => {
      slotMark(eventMarkKey(key), wrap, () => eventValue(state.event, key));
      return wrap;
    };
    const at = input('at', 'ev_at', { type: 'datetime-local' });
    const atField = field('일시', at.id, at.el, '한국 시간 기준', true);
    const end = input('end', 'ev_end', { type: 'time' });
    // 끝 시각이 있으면 끝날 때까지는 지난 일정이 아니다(공개할 때 묻는 규칙과 같게)
    atField.append(eventAtNote(at.el, { end: () => (end.el.value ? fromKstInput(`${at.el.value.slice(0, 10)}T${end.el.value}`) : null), watch: [end.el] }));
    const apply = input('apply', 'ev_apply', { type: 'date' });
    const applyField = field('신청 마감', apply.id, apply.el, '날짜만 고르면 그날 23:59(한국 시간)까지 받습니다. 행사 당일을 고르면 시작 시각까지 받습니다. 비우면 시작 시각까지 받습니다.', false);
    const dl = deadline;
    if (dl) {
      // 지난 날 · 둘 이상이면 넣지 않고 되묻는다: 자료에 적힌 날짜를 사람이 눌러야 칸에 들어간다
      const note = h(
        'div',
        { class: dl.problem ? 'adm-return-box' : 'adm-help', 'data-ev-deadline-note': dl.problem || 'filled' },
        h('p', {}, dl.problem ? problemText(dl) : [DEADLINE_TEXT.filled(dl.quote), dl.timed ? DEADLINE_TEXT.timed : ''].filter(Boolean).join(' ')),
        dl.offers.length
          ? h(
              'div',
              { class: 'adm-form__actions' },
              dl.offers.map((day) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'adm-btn adm-btn--small',
                    'data-action': 'deadline-use',
                    onclick: () => {
                      apply.el.value = day;
                      apply.el.dispatchEvent(new Event('input', { bubbles: true }));
                      apply.el.focus({ preventScroll: true });
                    },
                  },
                  DEADLINE_TEXT.use(day, kstDate(), dl.problem === 'conflict'),
                ),
              ),
            )
          : null,
      );
      const paint = () => {
        const now = state.event.apply;
        note.hidden = dl.value ? now !== dl.value : Boolean(now);
      };
      paint();
      apply.el.addEventListener('input', paint);
      applyField.append(note);
    }
    // 행사 날짜를 바꿨는데 신청 마감이 옛 날짜 기준 그대로이거나 새 날짜보다 늦으면 일시 칸 바로 아래에서 알린다(막지 않음 · [확인했습니다]로 닫음 — 총괄 결정 2026-12-25)
    const applyNote = h('div', { role: 'status', 'data-ev-apply-check': '' });
    const syncApplyNote = () => {
      if (!applySeen || applySeen.row !== eventRow) {
        const was = eventRow ? eventFormOf(eventRow) : state.event;
        applySeen = { row: eventRow, day: was.at.slice(0, 10), apply: was.apply };
      }
      const why = staleDeadline(applySeen, state.event.at.slice(0, 10), state.event.apply);
      const text = why ? DEADLINE_TEXT.check(why, state.event.apply) : '';
      if ((applyNote.querySelector('p')?.textContent ?? '') === text) return;
      applyNote.dataset.evApplyCheck = why;
      applyNote.replaceChildren(
        ...(why
          ? [
              h(
                'div',
                { class: 'adm-lock-note' },
                h('p', {}, text),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'adm-btn adm-btn--small',
                    'data-action': 'apply-checked',
                    onclick: () => {
                      if (applySeen) Object.assign(applySeen, { day: state.event.at.slice(0, 10), apply: state.event.apply, ok: state.event.at.slice(0, 10) });
                      syncApplyNote();
                      at.el.focus({ preventScroll: true });
                    },
                  },
                  DEADLINE_TEXT.checked,
                ),
              ),
            ]
          : []),
      );
    };
    syncApplyNote();
    for (const el of [at.el, apply.el]) el.addEventListener('input', syncApplyNote);
    atField.append(applyNote);
    const loc = input('location', 'ev_location', { type: 'text', maxlength: EVENT_LIMITS.location });
    const target = input('target', 'ev_target', { type: 'text', maxlength: EVENT_LIMITS.target, placeholder: '예: 학부모' });
    const cap = input('capacity', 'ev_capacity', { type: 'number', inputmode: 'numeric', min: EVENT_LIMITS.capacityMin, max: EVENT_LIMITS.capacityMax, step: 1 });
    const gradesPick = targetGradesPicker({
      label: '대상 학년',
      help: '해당하는 학년을 모두 고릅니다. 비워 두면 모든 학년 대상으로 보입니다.',
      fieldKey: 'ev_target_grades',
      // 잠긴 동안은 눌린 학년을 보이지 않는다(저장되지 않을 값을 있는 것처럼 보이지 않게 — 막음 #1)
      value: targetLocked() ? [] : state.event.target_grades,
      disabled: targetLocked(),
      onChange: (next) => {
        state.event.target_grades = next;
        changed();
      },
    });
    const enrolledId = uid('ev_enrolled_only');
    const enrolledBox = h('input', {
      id: enrolledId,
      type: 'checkbox',
      class: 'adm-check__box',
      'data-field': 'ev_enrolled_only',
      checked: !targetLocked() && state.event.enrolled_only,
      disabled: targetLocked() ? true : undefined,
    });
    // 메모 · 자료에 "재원생"이 있으면 체크는 끈 채 옆에 알림만(관리자가 고른다 — 막음 #3). 잠긴 동안은 알림도 내지 않는다
    const hintId = uid('ev_enrolled_hint');
    const hint = h(
      'p',
      { id: hintId, class: 'adm-help', role: 'status', 'data-ev-enrolled-hint': '' },
      enrolledHint === 'source' ? EVENT_HINT_TEXT.source : EVENT_HINT_TEXT.memo,
    );
    const syncHint = () => {
      hint.hidden = targetLocked() || !enrolledHint || enrolledBox.checked;
      if (hint.hidden) enrolledBox.removeAttribute('aria-describedby');
      else enrolledBox.setAttribute('aria-describedby', hintId);
    };
    syncHint();
    enrolledBox.addEventListener('change', () => {
      state.event.enrolled_only = enrolledBox.checked;
      syncHint();
      changed();
    });
    const enrolledWrap = h(
      'div',
      { class: 'adm-field' },
      h('label', { class: 'adm-check', for: enrolledId }, enrolledBox, h('span', {}, '재원생 대상')),
      hint,
      h('p', { class: 'adm-help' }, '켜면 홈페이지에 "재원생 중심의 설명회(간담회·행사)입니다" 안내가 눈에 띄게 보입니다.'),
    );
    // 잠긴 이유 한 줄(대상 학년 위 — 두 칸을 함께 설명한다)
    const lockNote = targetLocked()
      ? h(
          'p',
          { class: 'adm-notice adm-notice--empty', role: 'status', 'data-ev-target-db-missing': eventCols === 'pending' ? 'pending' : 'missing' },
          eventCols === 'pending' ? EVENT_TARGET_PENDING_MSG : EVENT_TARGET_LOCKED_MSG,
        )
      : null;
    return {
      main: [
        marked('at', atField),
        // 장소 · 대상 학년 · 대상 덧붙이는 말 · 끝 시각 · 신청 마감 · 정원은 비워도 된다(post-event-input.ts validateEventForm)
        marked('location', field('장소', loc.id, loc.el, `${EVENT_LIMITS.location}자까지`, false)),
        ...(lockNote ? [lockNote] : []),
        gradesPick.el,
        // 정원은 대상 학년 바로 아래(관리자 점검 1219 B-5 — 자동 마감에 쓰이는데 [자세히] 안에 접혀 있어 놓쳤다)
        marked('capacity', field('정원', cap.id, cap.el, capacityHelp(eventRow), false)),
        marked('target', field('대상 덧붙이는 말', target.id, target.el, `선택 · 예: 학부모 (${EVENT_LIMITS.target}자까지)`, false)),
        enrolledWrap,
      ],
      more: [
        marked('end', field('끝 시각', end.id, end.el, '같은 날 끝나는 시각. 비우면 시작 시각만 보입니다.', false)),
        marked('apply', applyField),
      ],
    };
  }

  /**
   * 정원 칸 도움말 한 줄(관리자 점검 1219 B-5): "비우면 정원 없이 받습니다 · 넣으면 차는 순간 저절로 마감됩니다." + 방문자에게 안 보임.
   * 묶음 SX(정원 자동 마감)는 운영 DB 에 적용됨(2026-12-18) — 새 글은 그 문장. 읽은 일정 줄에 묶음 칸이 없는 DB 면 닫히지 않는다고 적는다.
   */
  function capacityHelp(ev: Record<string, unknown> | null): string {
    const tail = '방문자에게는 보이지 않고, 설명회 화면에 "신청 n / 정원 m"으로 보입니다.';
    if (ev && !hasSeatsBundle(ev)) return `비우면 정원 없이 받습니다. 넣어도 차는 순간 저절로 닫히지는 않습니다. ${tail}`;
    return `비우면 정원 없이 받습니다 · 넣으면 차는 순간 저절로 마감됩니다. ${tail}`;
  }

  /** 다루는 내용(0~10줄, 줄마다 60자) — 틀 자료 template_data.topics */
  function topicsPanel(): HTMLElement {
    const list = h('ol', { class: 'adm-topics', 'data-topics': '' });
    const add = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-topics-add': '' }, '줄 더하기');
    const read = (): string[] => [...list.querySelectorAll<HTMLInputElement>('[data-topic] input')].map((x) => x.value);
    const sync = () => {
      state.templateData = { topics: read() };
      add.disabled = read().length >= TOPICS_MAX;
      changed();
    };
    const row = (value: string) => {
      const id = uid('topic');
      const inp = h('input', { id, type: 'text', class: 'adm-input', maxlength: TOPIC_MAX, value });
      inp.addEventListener('input', sync);
      const li = h(
        'li',
        { class: 'adm-topic', 'data-topic': '' },
        h('label', { class: 'sr-only', for: id }, '다루는 내용 한 줄'),
        inp,
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn adm-btn--small',
            'data-topic-remove': '',
            'aria-label': '이 줄 빼기',
            onclick: () => {
              li.remove();
              sync();
              (list.querySelector<HTMLElement>('[data-topic] input') ?? add).focus();
            },
          },
          '빼기',
        ),
      );
      return li;
    };
    for (const t of topicsOf(state.templateData)) list.append(row(t));
    add.disabled = list.children.length >= TOPICS_MAX;
    add.addEventListener('click', () => {
      if (list.children.length >= TOPICS_MAX) return;
      const li = row('');
      list.append(li);
      sync();
      li.querySelector('input')?.focus();
    });
    return h(
      'fieldset',
      { class: 'adm-field adm-fieldset', 'data-field': 'topics' },
      h('legend', {}, '다루는 내용'),
      h('p', { class: 'adm-help' }, `안내 글 본문 아래 목록으로 보입니다. 한 줄 ${TOPIC_MAX}자, ${TOPICS_MAX}줄까지. 없으면 비워 둡니다.`),
      list,
      add,
    );
  }

  /** 저장된 짝의 내리기(공개) · 지우기(원장님) — 짝 함수(../event-pair.ts)를 부른다 */
  function pairManage(): HTMLElement | null {
    if (!row || !eventRow) return null;
    const published = statusOf(row) === 'published';
    const common = (row.center_id ?? null) === null;
    const canUnpublish = published && (isOwner || !common);
    if (!canUnpublish && !isOwner) return null;
    return h(
      'section',
      { class: 'adm-section adm-pair-manage', 'aria-labelledby': 'write-pair', 'data-pair-manage': '' },
      h('h2', { class: 'adm-h2', id: 'write-pair' }, '일정 · 안내 글 함께'),
      h('p', { class: 'adm-help' }, PAIR_TEXT.together),
      h(
        'div',
        { class: 'adm-card__actions' },
        canUnpublish ? h('button', { type: 'button', class: 'adm-btn', 'data-action': 'unpublish', onclick: () => void pairStatus('unpublish') }, ACTION_LABEL.unpublish) : null,
        isOwner ? h('button', { type: 'button', class: 'adm-btn adm-btn--danger', 'data-action': 'delete', onclick: () => void removePair() }, ACTION_LABEL.delete) : null,
      ),
    );
  }

  /**
   * 소식지 W-D [지난달 소식지 가져오기]: 같은 센터의 소식지 가운데 고른 달보다 앞선 가장 늦은 달 한 건(이 글은 뺀다).
   * 읽기만 한다(저장 · 상태는 건드리지 않음). 걸러 고르는 일은 받은 줄로도 다시 한다(조건이 빠져도 앞선 달만 쓰게).
   */
  async function loadPrevNewsletter(month: string): Promise<PrevLoad> {
    const center = state.center_id;
    if (!month || !center) return { error: NL_FILL_TEXT.prevNeed };
    const first = `${month}-01`;
    const { data, error } = await ctx.supabase
      .from('posts')
      .select('id, newsletter_month, template_data')
      .eq('template', 'newsletter')
      .eq('center_id', center)
      .lt('newsletter_month', first)
      .order('newsletter_month', { ascending: false })
      .limit(3);
    if (error) return { error: NL_FILL_TEXT.prevError(loadErrorText(error)) };
    const best = ((data ?? []) as Row[])
      .filter((r) => r.id !== row?.id && typeof r.newsletter_month === 'string' && r.newsletter_month < first)
      .sort((a, b) => String(b.newsletter_month).localeCompare(String(a.newsletter_month)))[0];
    return best ? { month: String(best.newsletter_month).slice(0, 7), data: best.template_data } : null;
  }

  // ── 2. 소식지 AI 소식 문장 · 머리말 · 사진 칸(원장님 요구 2026-12-22 "1. 소식 문장까지 알아서. 사진도 필요하면 알아서 인물사진은 확인 후 얼굴 가림")
  // 서버는 ai-write newsletter 틀(PR #310 — 비밀 값 AI_WRITE_TEMPLATES 에 newsletter 를 넣기 전에는 닫힘 → 직접 쓰기 안내). 요청 · 응답은 ../ai-newsletter.ts.
  /** 걸음을 오가도(패널을 다시 그려도) 남는 소식지 AI 상태. memo · 물음 답은 화면 메모리에만(기기 보관본에 넣지 않음) */
  const nlAi: {
    memo: string;
    again: string;
    busy: boolean;
    result: NlResult | null;
    /** 처음 부른 뒤 받은 물음(한 번만 묻는다) · 고른 답(null = 건너뛰기) */
    questions: LookQuestion[] | null;
    picks: Record<string, string | null>;
    answers: LookAnswer[] | null;
    asks: AskItem[];
    note: string;
    /** [이 문장 쓰기] 전 머리말 · 소식지 자료(한 번 되돌리기) · 넣은 직후 값(그 뒤 고쳤으면 되돌리기 전에 묻는다) */
    undo: { body: string; templateData: unknown } | null;
    after: { body: string; templateData: unknown } | null;
  } = { memo: '', again: '', busy: false, result: null, questions: null, picks: {}, answers: null, asks: [], note: '', undo: null, after: null };
  /** 자료로 만들기에서 넘겨받은 자료 글(가린 글 — 자료 기록 extract.text) */
  const nlSource = (): string => (ext && typeof ext.text === 'string' ? ext.text : '');
  let nlAiSlot: HTMLElement | null = null;

  async function runNlAi(stepName: NlStep): Promise<void> {
    if (nlAi.busy || !nl) return;
    const input = nl.value();
    nlAi.note = '';
    if (!state.center_id) nlAi.note = NL_AI_TEXT.noCenter;
    else if (!input.month) nlAi.note = NL_AI_TEXT.noMonth;
    else if (!nlHasMaterial(input, nlSource(), nlAi.memo)) nlAi.note = NL_AI_TEXT.noMaterial;
    if (nlAi.note) return paintNlAi(true);
    const built = buildNlRequest({
      center_id: state.center_id,
      post_id: row?.id ?? null,
      step: stepName,
      input,
      source: nlSource(),
      memo: nlAi.memo,
      answers: nlAi.answers ?? undefined,
      again: nlAi.again,
      names: ai.answers,
    });
    // 화면이 찾은 이름 의심에 답이 없으면 부르지 않고 먼저 묻는다(다른 틀과 같은 상자)
    if (built.asks.length) {
      nlAi.asks = built.asks;
      ai.asks = built.asks;
      nlAi.note = NL_AI_TEXT.confirm;
      return paintNlAi(true);
    }
    nlAi.asks = [];
    nlAi.busy = true;
    paintNlAi();
    const r = await callNl(ctx.supabase, built.request);
    nlAi.busy = false;
    if (r.kind === 'questions') {
      // 물음은 처음 한 번만 — 답(또는 건너뛰기)을 붙여 step answers 로 부른다
      nlAi.questions = r.questions;
      nlAi.picks = {};
    } else if (r.kind === 'confirm') {
      nlAi.asks = r.asks;
      ai.asks = r.asks;
      nlAi.note = NL_AI_TEXT.confirm;
    }
    nlAi.result = r;
    paintNlAi(true);
  }

  /** AI 문장을 머리말 · 소식 카드에 넣는다(기존 카드는 제목 · 설명만, 새 소식은 카드 더함) */
  function useNlAi(): void {
    const r = nlAi.result;
    if (!r || r.kind !== 'draft' || r.state === 'rejected' || !nl) return;
    // 머리말 칸에 손으로 쓴 글이 있고 AI 머리말과 다르면 먼저 묻는다(PR #315 채점 권고 1 — 되돌리기는 아래 [넣기 전으로 되돌리기])
    const hand = introHandText(state.body);
    if (hand && hand !== r.intro.trim() && !window.confirm(NL_AI_TEXT.replaceAsk)) return;
    nlAi.undo = { body: state.body, templateData: state.templateData };
    const put = applyNews(nl.value(), r.news);
    state.templateData = { ...(state.templateData && typeof state.templateData === 'object' ? (state.templateData as Record<string, unknown>) : {}), ...nlData(put.input) };
    // 머리말은 AI 문장으로 바꾸되 넣어 둔 사진 줄([이미지 n])은 남긴다(PR #315 채점 −2)
    const intro = introWithImages(r.intro, state.body);
    state.body = intro.body;
    nlAi.note = [NL_AI_TEXT.used(put.changed, put.added), intro.kept ? NL_AI_TEXT.keptImages(intro.kept) : '', put.dropped ? NL_AI_TEXT.dropped(put.dropped) : ''].filter(Boolean).join(' ');
    nlAi.result = null;
    nlAi.after = { body: state.body, templateData: state.templateData };
    changed();
    draw();
    root.querySelector<HTMLElement>('[data-nl-ai-note]')?.focus({ preventScroll: false });
  }

  /** [넣기 전으로 되돌리기]: [이 문장 쓰기] 전 머리말 · 소식지 자료로(한 번) */
  function undoNlAi(): void {
    const u = nlAi.undo;
    if (!u) return;
    const now = { body: state.body, templateData: state.templateData };
    if (nlAi.after && JSON.stringify(nlAi.after) !== JSON.stringify(now) && !window.confirm(NL_AI_TEXT.undoAsk)) return;
    state.body = u.body;
    state.templateData = u.templateData;
    nlAi.undo = null;
    nlAi.after = null;
    nlAi.note = NL_AI_TEXT.undone;
    changed();
    draw();
    root.querySelector<HTMLElement>('[data-nl-ai-note]')?.focus({ preventScroll: false });
  }

  function nlQuestionBox(qs: readonly LookQuestion[]): HTMLElement {
    const box = h(
      'section',
      { class: 'adm-return-box adm-nl-ai__ask', role: 'group', 'aria-labelledby': 'nl-ai-ask-h', 'data-nl-ai-ask': String(qs.length) },
      h('h3', { class: 'adm-return-box__t', id: 'nl-ai-ask-h', tabindex: -1 }, NL_AI_TEXT.askTitle(qs.length)),
      h('p', { class: 'adm-help' }, NL_AI_TEXT.askHelp),
    );
    qs.forEach((q) => {
      const id = uid('nlq');
      const own = h('input', { id, class: 'adm-input', type: 'text', maxlength: NL_AI_LIMITS.answer, 'data-nl-ai-own': q.id });
      const v = nlAi.picks[q.id];
      if (typeof v === 'string' && !q.choices.includes(v)) own.value = v;
      const choices = q.choices.map((c) => {
        const b = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'aria-pressed': String(v === c), 'data-nl-ai-choice': c }, c);
        b.addEventListener('click', () => {
          nlAi.picks[q.id] = c;
          own.value = '';
          paintNlAi();
        });
        return b;
      });
      own.addEventListener('input', () => {
        nlAi.picks[q.id] = own.value;
      });
      const skip = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'aria-pressed': String(v === null), 'data-nl-ai-skip': q.id }, NL_AI_TEXT.askSkip);
      skip.addEventListener('click', () => {
        nlAi.picks[q.id] = null;
        own.value = '';
        paintNlAi();
      });
      box.append(
        h(
          'div',
          { class: 'adm-nl-ai__q', 'data-nl-ai-q': q.id },
          h('p', { class: 'adm-nl-ai__qt' }, q.text),
          choices.length ? h('div', { class: 'adm-nl-ai__choices' }, ...choices) : null,
          field(NL_AI_TEXT.askOwn, id, own, null),
          h('p', { class: 'adm-nl-ai__skip' }, skip),
        ),
      );
    });
    const send = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-nl-ai-answer': '' }, NL_AI_TEXT.askSend);
    send.addEventListener('click', () => {
      nlAi.answers = nlAnswers(qs, nlAi.picks);
      nlAi.questions = null;
      void runNlAi('answers');
    });
    const skipAll = h('button', { type: 'button', class: 'adm-btn', 'data-nl-ai-skip-all': '' }, NL_AI_TEXT.askSkipAll);
    skipAll.addEventListener('click', () => {
      nlAi.answers = nlAnswers(qs, {});
      nlAi.questions = null;
      void runNlAi('answers');
    });
    box.append(h('div', { class: 'adm-form__actions' }, skipAll, send));
    return box;
  }

  function nlDraftBox(r: Extract<NlResult, { kind: 'draft' }>): HTMLElement {
    const t = NL_AI_TEXT;
    const cardsNow = nl?.value().cards ?? [];
    const box = h(
      'section',
      { class: 'adm-section adm-nl-ai__result', 'aria-labelledby': 'nl-ai-r', 'data-nl-ai-result': r.state },
      h('h3', { class: 'adm-h3', id: 'nl-ai-r', tabindex: -1 }, t.resultTitle),
      h('p', { class: 'adm-nl-ai__label' }, t.intro),
      h('p', { class: 'adm-nl-ai__intro', 'data-nl-ai-intro': '' }, r.intro),
      h(
        'ul',
        { class: 'adm-nl-ai__news', 'data-nl-ai-news': String(r.news.length) },
        r.news.map((n) =>
          h(
            'li',
            { 'data-nl-ai-card': n.card === null ? 'new' : String(n.card) },
            h('p', { class: 'adm-nl-ai__label' }, n.card === null ? t.newsNew : `${t.newsCard(n.card)}${cardsNow[n.card - 1]?.title ? ` · ${cardsNow[n.card - 1].title}` : ''}`),
            h('p', { class: 'adm-nl-ai__nt' }, n.title),
            h('p', {}, n.desc),
          ),
        ),
      ),
    );
    if (r.state === 'rejected') {
      box.append(
        h('p', { class: 'adm-return-box', role: 'alert', 'data-nl-ai-rejected': String(r.hits.length) }, t.rejected),
        h('ul', { class: 'adm-help' }, r.hits.map((x) => h('li', {}, `${x.why || x.rule}${x.match ? ` — "${x.match}"` : ''}`))),
      );
      return box;
    }
    if (r.state === 'names') box.append(h('p', { class: 'adm-lock-note', role: 'note', 'data-nl-ai-names': r.names.join(' ') }, t.names(r.names.join(', '))));
    box.append(h('p', { class: 'adm-form__actions' }, h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-nl-ai-use': '', onclick: useNlAi }, r.state === 'names' ? t.useNames : t.use)));
    return box;
  }

  /** AI 소식 문장 칸 다시 그리기(결과 · 물음 · 알림). focus = 결과 제목으로 초점 */
  function paintNlAi(focus = false): void {
    if (!nlAiSlot) return;
    const t = NL_AI_TEXT;
    const parts: (HTMLElement | null)[] = [];
    if (nlAi.busy) parts.push(h('p', { class: 'adm-help', role: 'status', 'data-nl-ai-wait': '' }, t.wait));
    if (nlAi.note) parts.push(h('p', { class: 'adm-return-box', role: 'status', tabindex: -1, 'data-nl-ai-note': '' }, nlAi.note));
    if (nlAi.undo && !nlAi.busy) parts.push(h('p', { class: 'adm-form__actions' }, h('button', { type: 'button', class: 'adm-btn', 'data-nl-ai-undo': '', onclick: undoNlAi }, t.undo)));
    if (nlAi.asks.length) parts.push(nameAsk('input', nlAi.asks));
    const r = nlAi.result;
    if (!nlAi.busy && nlAi.questions) parts.push(nlQuestionBox(nlAi.questions));
    else if (!nlAi.busy && r?.kind === 'draft') parts.push(nlDraftBox(r));
    else if (!nlAi.busy && r?.kind === 'failed')
      parts.push(h('p', { class: 'adm-return-box', role: 'alert', 'data-ai-fail': r.reason, 'data-nl-ai-fail': r.code ?? r.reason }, r.reason === 'off' ? t.off : failText(r)));
    nlAiSlot.replaceChildren(...parts.filter((x): x is HTMLElement => x !== null));
    root.querySelectorAll<HTMLButtonElement>('[data-nl-ai-make], [data-nl-ai-again]').forEach((b) => (b.disabled = nlAi.busy));
    if (focus) nlAiSlot.querySelector<HTMLElement>('#nl-ai-ask-h, #nl-ai-r, [data-nl-ai-note], [data-nl-ai-fail]')?.focus({ preventScroll: false });
  }

  function nlAiSection(): HTMLElement {
    const t = NL_AI_TEXT;
    const memoId = uid('nlmemo');
    const memo = h('textarea', { id: memoId, class: 'adm-input adm-textarea adm-textarea--short', rows: 3, maxlength: NL_AI_LIMITS.memo, 'data-nl-ai-memo': '' });
    memo.value = nlAi.memo;
    memo.addEventListener('input', () => {
      nlAi.memo = memo.value;
    });
    const src = nlSource();
    const make = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-nl-ai-make': '' }, t.make);
    make.addEventListener('click', () => {
      nlAi.answers = null;
      nlAi.questions = null;
      void runNlAi('first');
    });
    // 다시 만들기: 처음 걸음 뒤에만(물음은 다시 묻지 않음 — 답한 것이 있으면 함께 보낸다)
    const againId = uid('nlagain');
    const again = h('input', { id: againId, class: 'adm-input', type: 'text', maxlength: NL_AI_LIMITS.again, 'data-nl-ai-again-reason': '' });
    again.value = nlAi.again;
    again.addEventListener('input', () => {
      nlAi.again = again.value;
    });
    const againBtn = h('button', { type: 'button', class: 'adm-btn', 'data-nl-ai-again': '' }, t.again);
    againBtn.addEventListener('click', () => void runNlAi('again'));
    const showAgain = nlAi.result?.kind === 'draft';
    nlAiSlot = h('div', { class: 'adm-nl-ai__out', 'aria-live': 'polite', 'data-nl-ai-out': '' });
    const sec = h(
      'section',
      { class: 'adm-section adm-nl-ai', 'aria-labelledby': 'nl-ai-h', 'data-nl-ai': '' },
      h('h2', { class: 'adm-h2', id: 'nl-ai-h' }, t.title),
      h('p', { class: 'adm-help' }, t.help),
      src.trim() ? h('p', { class: 'adm-help', 'data-nl-ai-source': String(src.length) }, t.source(src.length)) : null,
      field(t.memo, memoId, memo, t.memoHelp, false),
      showAgain ? field(t.againLabel, againId, again, null, false) : null,
      h('p', { class: 'adm-form__actions' }, showAgain ? againBtn : null, make),
      nlAiSlot,
    );
    paintNlAi();
    return sec;
  }

  /** 머리말(posts.body — 방문자 화면에서 소식지 위 문단). 사진 칸 [본문에 넣기]도 여기에 [이미지 n] 줄을 넣는다 */
  function nlIntroBox(): { el: HTMLElement; area: HTMLTextAreaElement } {
    const id = uid('nlintro');
    const area = h('textarea', { id, class: 'adm-input adm-textarea adm-textarea--short', rows: 4, 'data-field': 'body', 'data-nl-intro': '' });
    area.value = state.body;
    area.addEventListener('input', () => {
      state.body = area.value;
      changed();
    });
    return { el: field(NL_AI_TEXT.introField, id, area, NL_AI_TEXT.introHelp, false), area };
  }

  /** 소식지 사진 칸: 다른 공지와 같은 조각 — 장마다 얼굴 가리기를 거쳐 올린다(masked), 글자 중심 그림은 [글로 옮기기] */
  function nlPhotos(introArea: HTMLTextAreaElement): HTMLElement | null {
    photos = photoManager({
      supabase: ctx.supabase,
      centerId: () => state.center_id,
      initial: state.images,
      cover: () => state.cover,
      setCover: (url) => {
        state.cover = url;
        coverAuto = false;
        changed();
      },
      onFresh: (url) => fresh.add(url),
      masked: masked(),
      undo: photoUndo,
      body: { get: () => introArea.value, set: (v) => void (introArea.value = state.body = v) },
      notebook: () => false,
      onUnused: photosUnused,
      onTextImage: (file) => {
        textPics.push(file);
        drawTextPics();
      },
      initialChecks: state.checks,
      onChange: (before, after) => {
        state.images = photos?.images() ?? state.images;
        state.checks = photos?.checks() ?? state.checks;
        const next = remapImageRefs(introArea.value, before, after);
        if (next !== introArea.value) introArea.value = state.body = next;
        changed();
      },
      onInsert: (n) => {
        const v = introArea.value.replace(/\s+$/, '');
        introArea.value = state.body = `${v}${v ? '\n\n' : ''}${imageRef(n)}`;
        changed();
        toast(`머리말에 [이미지 ${n}] 을 넣었습니다.`);
      },
    });
    if (!photos) return null;
    drops = dropNotes(() => original);
    photos.el.append(drops.photos, drops.cover, ...[plainField()].filter((x): x is HTMLElement => x !== null));
    drops.update({ cover: state.cover, images: state.images, files: state.files }, publishedOnce(row) && !askMode);
    textPicSlot = h('div', { 'data-text-pics-slot': '' });
    photos.el.querySelector('legend')?.after(textPicSlot);
    drawTextPics();
    // 자료로 만들기에서 넘어온 사진 후보(문서 속 그림 · 넣은 사진) — 다른 공지와 같은 상자
    const pics = docPhotoBox();
    if (pics) photos.el.querySelector('legend')?.after(pics);
    return photos.el;
  }

  // ── 2. 주요 정보 — 소식지(시안 op-newsletter). 제목 · 본문 · 사진 칸 없음(제목 · 요약은 자료에서 만든다).
  /** 넘겨받은 자료 · 사진 후보가 화면 메모리에만 있다는 한 줄(handoffHeld — 소식지 · 다른 틀 같은 줄) */
  function handoffKeepLine(): HTMLElement {
    return h('p', { class: 'adm-help', role: 'note', 'data-write-handoff-keep': '' }, HANDOFF_KEEP_TEXT);
  }

  function drawNewsletterInfo(form: HTMLFormElement, focusField?: string): void {
    // 센터: 센터 1곳만 맡은 센터 관리자는 그 센터(고정 글자), 총괄 · 여러 센터를 맡은 센터 관리자는 고른다(소식지는 센터마다 — 통합 없음)
    let centerField: HTMLElement;
    if (canPickCenter(ctx)) {
      const id = uid('center');
      const sel = h(
        'select',
        { id, class: 'adm-input', 'data-field': 'center_id' },
        h('option', { value: '' }, '센터를 고르세요'),
        pickableCenters(ctx).map((c) => h('option', { value: c.id }, centerLabel(c))),
      );
      sel.value = state.center_id ?? '';
      sel.disabled = centerLocked();
      sel.addEventListener('change', () => {
        state.center_id = sel.value || null;
        changed();
        void checkExisting();
      });
      // 잠긴 센터 칸: 옆 달 칸과 높이가 어긋나지 않게 도움말 줄 대신 이름 옆에 짧게(전체 문구는 title)
      if (centerLocked()) sel.title = LOCKED_CENTER_HELP;
      centerField = h(
        'div',
        { class: 'adm-field' },
        h('label', { for: id }, '센터', centerLocked() ? h('span', { class: 'adm-req', 'data-center-locked': '' }, ' (잠김)') : h('span', { class: 'adm-req' }, ' (필수)')),
        sel,
      );
    } else {
      centerField = h(
        'div',
        { class: 'adm-field' },
        h('span', { class: 'adm-field__label' }, '센터'),
        h('p', { class: 'adm-input adm-input--static', 'data-nl-center': '' }, state.center_id ? ctx.centerName(state.center_id) : ''),
      );
    }
    classes = null;
    facts = null;
    photos = null;
    aiCover = null;
    drops = null;
    textPicSlot = null;
    nl = newsletterPanel({
      initial: state.templateData,
      rowMonth: row && typeof row.newsletter_month === 'string' ? row.newsletter_month : null,
      centerField,
      onChange: () => {
        state.templateData = nl ? nl.data() : state.templateData;
        autoFields();
        changed();
      },
      onMonth: () => void checkExisting(),
      fill: nlFill,
      loadPrev: loadPrevNewsletter,
    });
    if (handoffNote) form.append(h('p', { class: 'adm-return-box', role: 'note', 'data-write-handoff-note': '' }, handoffNote));
    if (handoffHeld()) form.append(handoffKeepLine());
    const back = hiddenBox();
    if (back) form.append(back);
    form.append(nl.el);
    // AI 소식 문장 · 머리말 · 사진 칸(원장님 요구 2026-12-22). AI 가 꺼져 있으면 AI 칸 없이 직접 쓴다
    const intro = nlIntroBox();
    if (!aiOff) form.append(nlAiSection());
    form.append(h('section', { class: 'adm-section', 'aria-labelledby': 'nl-intro-h', 'data-nl-body': '' }, h('h2', { class: 'adm-h2', id: 'nl-intro-h' }, '머리말 · 사진'), intro.el, nlPhotos(intro.area)));
    const leave = (to: StepKey) => {
      if (nl) state.templateData = nl.data();
      if (to === 'preview') {
        const p = problems(false, false, true);
        if (p) return showProblem(p);
      }
      go(to);
    };
    const buttons = [
      row ? null : btn('이전', 'prev', () => leave('pick')),
      fixing() ? null : btn('임시저장', 'draft', () => void saveDraftToServer()),
      btn('다음', 'next', () => leave('preview'), true),
    ].filter((b): b is HTMLButtonElement => b !== null);
    root.append(form);
    mountFooter(form, footer(buttons, NL_TEXT.noAi));
    drawExisting(existing);
    void checkExisting();
    const target = fieldEl(focusField);
    if (target) target.focus({ preventScroll: true });
  }

  // ── 2½. 만들기(AI, 계획서 1-B · 1-F). 메모 → [AI 로 글 만들기] → 결과(통과 · 걸림 · 실패) → [이 글 쓰기]로 미리보기.
  /** AI 꺼짐 안내 상자(관리자 점검 1218 F1) */
  const aiOffBox = (text: string): HTMLElement =>
    h('div', { class: 'adm-return-box', role: 'note', 'data-ai-off': '' }, h('p', { class: 'adm-return-box__t' }, AI_OFF_TEXT.title), h('p', {}, text), isOwner ? null : h('p', {}, AI_OFF_TEXT.when));

  /** AI 꺼짐의 만들기 걸음: 메모 · 남은 횟수 · AI 단추 없이 안내와 [직접 쓰기](주요 정보 본문 칸)만. [다음]은 미리보기 */
  function drawAiOff(): void {
    const scope = h('div', { class: 'adm-ai', 'data-write-step': 'make' });
    scope.append(
      statusLine(),
      h(
        'section',
        { class: 'adm-section', 'aria-labelledby': 'write-ai' },
        h('h2', { class: 'adm-h2', id: 'write-ai' }, AI_OFF_TEXT.direct),
        aiOffBox(AI_OFF_TEXT.make),
        h('div', { class: 'adm-card__actions' }, btn(AI_OFF_TEXT.direct, 'ai-direct', goDirect)),
      ),
    );
    root.append(scope);
    mountFooter(scope, footer([btn('이전', 'prev', () => go('info')), draftBtn(), btn('다음', 'next', makeNext, true)].filter((b): b is HTMLButtonElement => b !== null)));
  }

  function drawMake(): void {
    if (aiOff) return drawAiOff();
    if (isLook()) return drawLookMake();
    const scope = h('div', { class: 'adm-ai', 'data-write-step': 'make' });
    const memoId = uid('memo');
    const memo = h('textarea', { id: memoId, class: 'adm-input adm-textarea adm-textarea--short', rows: 5, maxlength: AI_INPUT_LIMITS.memo, 'data-field': 'memo' });
    memo.value = ai.memo;
    const maskedNote = h('p', { class: 'adm-help', 'aria-live': 'polite', 'data-ai-masked': '' });
    const showMasked = () => {
      // 입시정보: 메모 · 참고 자료 · 칸에서 가릴 곳을 모두 센다(메모 · 참고 자료는 주요 정보 걸음에서 넣는다)
      const tpl = aiTpl();
      const n = isAdm() && tpl ? aiRequest(tpl, ai.memo, '').masked : maskMemo(ai.memo).masked;
      maskedNote.textContent = n ? AI_TEXT.masked(n) : '';
    };
    showMasked();
    // 메모는 화면 상태에만 둔다(changed() 를 부르지 않는다 — 기기 보관본에 들어가지 않음)
    memo.addEventListener('input', () => {
      ai.memo = memo.value;
      showMasked();
      refreshAsks();
    });
    const r = ai.result;
    const last = r && r.kind !== 'failed';
    // 보내기 전 물음 자리: 다 답하기 전에 [AI 로 글 만들기]를 누르면 상자 위에 보이는 한 줄 + 첫 물음으로 초점(단추는 잠그지 않음 — PR #89 5차)
    const askSlot = h('div', { 'data-ai-ask-slot': '' });
    const fillAsks = () => {
      const first = ai.askFirst && openAsks(ai.asks, ai.answers).length > 0;
      if (!first) ai.askFirst = false;
      askSlot.replaceChildren(
        ...[first ? h('p', { class: 'adm-return-box', role: 'alert', 'data-ai-ask-first': '' }, AI_TEXT.askFirst) : null, ai.asks.length ? nameAsk('input', ai.asks) : null].filter(
          (x): x is HTMLElement => x !== null,
        ),
      );
      syncHold();
    };
    // 메모 · 고칠 점을 고치면 물음을 바로 다시 본다: 지운 낱말의 물음은 사라지고, 답은 낱말이 그대로 남아 있을 때만 남긴다
    const refreshAsks = () => {
      const tpl = aiTpl();
      if (!ai.asks.length || !tpl) return;
      const lastOk = ai.result !== null && ai.result.kind !== 'failed';
      const { asks, names } = aiRequest(tpl, ai.memo, lastOk ? ai.again : '');
      const raw = [ai.memo, lastOk ? ai.again : '', JSON.stringify(tdata() ?? ''), isAdm() ? adm.reference : ''].join('\n').replace(/\s+/g, '');
      // 서버만 찾은 물음(확인 필요 — 문맥 없음)은 낱말이 글에 남아 있을 때만 둔다
      const server = ai.asks.filter((x) => !x.before && !x.after && !asks.some((y) => y.key === x.key) && raw.includes(x.key));
      ai.asks = [...asks, ...server];
      ai.names = names;
      const outKeys = new Set(ai.result && ai.result.kind !== 'failed' ? ai.result.asks.map((x) => x.key) : []);
      const keep = (k: string) => raw.includes(k) || outKeys.has(k);
      ai.answers = { names: ai.answers.names.filter(keep), notNames: ai.answers.notNames.filter(keep) };
      fillAsks();
    };
    fillAsks();
    scope.append(
      statusLine(),
      h(
        'section',
        { class: 'adm-section', 'aria-labelledby': 'write-ai' },
        h('h2', { class: 'adm-h2', id: 'write-ai' }, AI_TEXT.section),
        h('p', { class: 'adm-help', 'data-ai-intro': '' }, isAdm() ? ADM_TEXT.aiIntro : isEv() ? AI_TEXT.eventIntro : isGen() ? AI_TEXT.generalIntro : AI_TEXT.intro),
        // 입시정보: 하고 싶은 말 · 참고 자료는 주요 정보 걸음의 입시정보 칸에 있다(같은 화면 메모리 — 두 곳에 칸을 두지 않음)
        isAdm()
          ? h('p', { class: 'adm-help', 'data-adm-memo-where': '' }, ADM_TEXT.memoWhere, ' ', h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-goto': 'info', onclick: () => go('info', 'adm:memo') }, '주요 정보 고치기'))
          : // 일반 공지는 비우면 만들지 않는다(generalNoMemo) — 칸 이름도 (필수)(마지막 훑어보기 1221b G2). 다른 틀은 (선택)
            field(AI_TEXT.memoLabel, memoId, memo, AI_TEXT.memoHelp, isGen()),
        maskedNote,
        h('p', { class: 'adm-help', 'data-ai-tries': String(ai.left) }, AI_TEXT.tries(ai.left)),
        askSlot,
      ),
    );
    // 끊긴 요청을 되찾은 뒤 한 줄(결과 위) · 결과 · [결과 불러오기](서버 기록만 읽음 — AI 를 부르지 않음)
    if (ai.recoverNotice) scope.append(h('p', { class: 'adm-progress__t', role: 'status', 'data-ai-recover-notice': '' }, ai.recoverNotice));
    if (r) scope.append(aiResult(r));
    const rc = ai.recover;
    if (rc) {
      scope.append(
        h(
          'div',
          { class: 'adm-ai__make', 'data-ai-recover': rc.kind },
          h('p', { class: rc.kind === 'started' ? 'adm-return-box' : 'adm-help', role: 'status', 'data-ai-recover-note': '' }, rc.note),
          h(
            'button',
            // 만드는 중이고 결과 상자의 진한 단추([이 글 쓰기])가 없을 때만 진하게(진한 단추 하나)
            { type: 'button', class: `adm-btn${rc.kind === 'started' && (!r || r.kind === 'failed') ? ' adm-btn--primary' : ''}`, 'data-action': 'ai-recover', onclick: () => void checkRecover() },
            AI_TEXT.recoverBtn,
          ),
        ),
      );
    }
    // 만들기 · 다시 만들기 버튼: 남은 횟수가 있고, 지금 다시 눌러도 되는 상태일 때만. 앞선 요청을 서버가 아직 만드는 중이면 숨긴다(두 번 과금 막음)
    const blocked = (r?.kind === 'failed' && !canRetry(r.reason)) || rc?.kind === 'started';
    if (ai.left > 0 && !blocked) {
      const box = h('div', { class: 'adm-ai__make' });
      if (last) {
        const againId = uid('again');
        const again = h('input', { id: againId, type: 'text', class: 'adm-input', maxlength: AI_INPUT_LIMITS.againReason, value: ai.again, 'data-field': 'again_reason', enterkeyhint: 'go' });
        again.addEventListener('input', () => {
          ai.again = again.value;
          refreshAsks();
        });
        box.append(field(AI_TEXT.againLabel, againId, again, AI_TEXT.againHelp, false));
      }
      box.append(
        h(
          'button',
          { type: 'button', class: `adm-btn${r ? '' : ' adm-btn--primary'}`, 'data-action': 'ai-make', 'data-ai-make': last ? 'again' : 'first', ...(r ? {} : { [HOLD_PRIMARY]: '' }), onclick: () => void runAi() },
          last ? AI_TEXT.again(ai.left) : AI_TEXT.make,
        ),
        h('p', { class: 'adm-count', role: 'status', 'data-ai-busy': '', hidden: true }, AI_TEXT.busy),
      );
      scope.append(box);
    }
    scope.append(directRow());
    root.append(scope);
    mountFooter(scope, footer([btn('이전', 'prev', () => go('info')), draftBtn(), btn('다음', 'next', makeNext, aiTried())].filter((b): b is HTMLButtonElement => b !== null)));
    syncHold();
  }

  // ── 2½-L. 수업 살펴보기 만들기(AI — 계획서 Kc7Lq2Wx9Tn4Rb8 4 · 6절, 화면 P5). 서버 약속은 ../ai-look.ts(handler.ts "수업 살펴보기" 표).
  //   [AI 로 글 만들기](부르기 전 프로그램 검사 · 임시저장) → (자료가 모자라면) 되묻기 상자 → 답하거나 건너뛰기 → 글 → [이 글 쓰기](사진 차례 맞춤 · [참고]) → 미리보기
  /** 가린 사진만 AI 로(가림 기록이 없는 사진 수 — 서버도 photo_checks 와 대조한다) */
  const lookUnmasked = (): number => {
    const done = new Set(state.checks.map((c) => c.url));
    return state.images.filter((i) => !done.has(i.url)).length;
  };
  /** 부르기 전에 저장(가림 기록 · post_id — 서버 필수). 이미 서버와 같으면 그대로 */
  async function lookSaved(): Promise<boolean> {
    if (row && !unsaved) return true;
    // 제목은 DB 필수 — 비었으면 '어떤 수업'(학습노트는 '좋은 점') 줄을 임시 제목으로 둔다(AI 글을 넣으면 바뀐다, 넣은 글이라 지어내지 않음)
    if (!state.title.trim()) {
      const lesson = lookFirstLine();
      state.title = typeof lesson === 'string' ? lesson.slice(0, 200) : '';
      look.autoTitle = state.title;
    }
    const p = problems(false, true);
    if (p) {
      showProblem(p);
      return false;
    }
    if (photoBusy()) {
      fail('사진을 올리는 중입니다. 다 올라간 뒤 다시 누르세요.');
      return false;
    }
    const note = root.querySelector<HTMLElement>('[data-ai-busy]');
    if (note) {
      note.textContent = lookText(lookTpl()).saving;
      note.hidden = false;
    }
    setBusy(true);
    const saved = await save('draft');
    setBusy(false);
    return saved !== null;
  }

  /** 첫 줄(수업 살펴보기 '어떤 수업' · 학습노트 '좋은 점') */
  function lookFirstLine(): unknown {
    // 센터 이모저모: AI 에게 전할 말 첫 줄(../ai-look.ts splitMiscMemo — 서버 data.line)
    if (isMisc(state.template)) return splitMiscMemo(ai.memo).line;
    return state.template === 'study_note'
      ? factsValue('study_note', factsFrom('study_note', state.templateData)).strength
      : factsValue('class_look', factsFrom('class_look', state.templateData)).lesson;
  }
  /** 사진 수가 AI 로 보낼 수 있는 범위 밖인가(수업 살펴보기는 모자랄 때만, 학습노트는 1~6장) */
  function lookPhotosOff(n: number): boolean {
    const r = lookPhotoRange(lookTpl());
    return n < r.min || (lookPhotoCapped(lookTpl()) && n > r.max);
  }

  function drawLookMake(): void {
    const t = lookText(lookTpl());
    const scope = h('div', { class: 'adm-ai', 'data-write-step': 'make', 'data-look-make': '' });
    const memoId = uid('memo');
    const memo = h('textarea', { id: memoId, class: 'adm-input adm-textarea adm-textarea--short', rows: 5, maxlength: AI_INPUT_LIMITS.memo, 'data-field': 'memo' });
    memo.value = ai.memo;
    const maskedNote = h('p', { class: 'adm-help', 'aria-live': 'polite', 'data-ai-masked': '' });
    const showMasked = () => {
      const n = buildLookRequest({ template: lookTpl(), center_id: state.center_id, post_id: null, step: 'first', templateData: state.templateData, photos: [], memo: ai.memo }).masked;
      maskedNote.textContent = n ? AI_TEXT.masked(n) : '';
    };
    showMasked();
    const askSlot = h('div', { 'data-ai-ask-slot': '' });
    const fillAsks = () => {
      const first = ai.askFirst && openAsks(ai.asks, ai.answers).length > 0;
      if (!first) ai.askFirst = false;
      askSlot.replaceChildren(
        ...[first ? h('p', { class: 'adm-return-box', role: 'alert', 'data-ai-ask-first': '' }, AI_TEXT.askFirst) : null, ai.asks.length ? nameAsk('input', ai.asks, look.questions && !look.result ? LOOK_TEXT.nameDoneAnswers : LOOK_TEXT.nameDone) : null].filter(
          (x): x is HTMLElement => x !== null,
        ),
      );
      syncHold();
    };
    memo.addEventListener('input', () => {
      ai.memo = memo.value;
      showMasked();
      thin.hidden = lookLines(state.templateData, ai.memo, lookTpl()) > 0 || isMisc(state.template);
    });
    fillAsks();
    const lines = lookLines(state.templateData, ai.memo, lookTpl());
    // 센터 이모저모는 칸이 메모 하나라 "자료 적음" 줄을 두지 않는다(첫 줄 안내는 칸 도움말 — 360 첫 화면에 [AI 로 글 만들기]가 보이게)
    const thin = h('p', { class: 'adm-lock-note', 'data-look-thin': '', hidden: lines > 0 || isMisc(state.template) }, t.thin);
    const photosN = (photos?.images() ?? state.images).length;
    // 사진이 모자라면(관리자 점검 1220 (가) 8) "사진 n장으로 글을 만듭니다" · [AI 로 글 만들기] 대신 처음부터 모자란 까닭과 사진 칸으로 가는 단추
    const fewPhotos = lookPhotosOff(photosN);
    scope.append(
      statusLine(),
      h(
        'section',
        { class: 'adm-section', 'aria-labelledby': 'write-ai' },
        h('h2', { class: 'adm-h2', id: 'write-ai' }, t.section),
        fewPhotos
          ? h(
              'div',
              { class: 'adm-return-box', 'data-look-few': String(photosN) },
              h('p', {}, t.needPhotos(photosN)),
              docPics.some((p) => !p.bad) ? h('p', { class: 'adm-help', 'data-look-few-pics': '' }, DOC_PHOTO_TEXT.waiting(docPics.filter((p) => !p.bad).length)) : null,
              h('div', { class: 'adm-card__actions' }, btn(t.goPhotos, 'look-photos-go', () => go('info', 'photos'), true)),
            )
          : h('p', { class: 'adm-help', 'data-ai-intro': '' }, t.intro(photosN, lines)),
        thin,
        // 센터 이모저모는 첫 줄(한 줄)이 없으면 만들지 않는다(needLesson) — (필수). 수업 살펴보기 · 학습노트는 (선택)(1221b G2)
        field(t.memoLabel, memoId, memo, t.memoHelp, isMisc(state.template)),
        maskedNote,
        h('p', { class: 'adm-help', 'data-ai-tries': String(ai.left) }, t.tries(ai.left)),
        askSlot,
      ),
    );
    const r = look.result;
    if (look.questions && !r) {
      if (look.askedBefore && !look.filled) scope.append(h('p', { class: 'adm-help', 'data-look-asked-before': '' }, t.askedServer));
      scope.append(
        questionBox({
          questions: look.questions,
          picks: () => look.picks,
          filled: look.filled,
          onPick: (id, pick) => {
            if (pick) look.picks[id] = pick;
            else delete look.picks[id];
          },
          onUse: () => void runLook('answers'),
          onSkipAll: () => void runLook('answers', true),
        }),
      );
    }
    if (r) scope.append(lookResult(r));
    // 만들기 · 다시 만들기: 물음에 답하는 중이 아니고, 남은 횟수가 있고, 지금 다시 눌러도 되는 상태일 때만
    const blocked = r?.kind === 'failed' && !canRetry(r.reason) && !lookRestart(r.code);
    const box = h('div', { class: 'adm-ai__make' });
    if (!(look.questions && !r) && ai.left > 0 && !blocked && !fewPhotos) {
      const drafted = r?.kind === 'draft';
      const canAgain = drafted && look.facts !== null;
      if (drafted) {
        const againId = uid('again');
        const again = h('input', { id: againId, type: 'text', class: 'adm-input', maxlength: AI_INPUT_LIMITS.againReason, value: look.again, 'data-field': 'again_reason', enterkeyhint: 'go' });
        again.addEventListener('input', () => {
          look.again = again.value;
        });
        box.append(field(t.againLabel, againId, again, canAgain ? t.againHelp : t.restartHelp, false));
      } else if (r?.kind === 'failed' && lookRestart(r.code)) box.append(h('p', { class: 'adm-help' }, t.restartHelp));
      box.append(
        h(
          'button',
          {
            type: 'button',
            class: `adm-btn${r ? '' : ' adm-btn--primary'}`,
            ...(r ? {} : { [HOLD_PRIMARY]: '' }),
            'data-action': 'ai-make',
            'data-ai-make': canAgain ? 'again' : 'first',
            onclick: () => void runLook(canAgain ? 'again' : 'first'),
          },
          canAgain ? t.again(ai.left) : drafted || (r?.kind === 'failed' && lookRestart(r.code)) ? t.restart : t.make,
        ),
      );
    }
    box.append(h('p', { class: 'adm-count', role: 'status', 'data-ai-busy': '', hidden: true }, t.busy));
    // AI 없이 쓰는 줄은 어느 상황(처음 · 물음 · 고장 · 걸림)이든 맨 아래 한 곳(다섯 흐름 같음 — 관리자 점검 ai-side-1221 G3)
    scope.append(box, directRow());
    root.append(scope);
    mountFooter(scope, footer([btn('이전', 'prev', () => go('info')), draftBtn(), btn('다음', 'next', makeNext, aiTried())].filter((b): b is HTMLButtonElement => b !== null)));
    // 되묻기 · 이름 물음이 답을 기다리는 동안 [다음]은 옅게 · 막힘(../ask-hold.ts — 자료로 만들기 [읽기]와 같은 방식)
    syncHold();
  }

  /** 결과 칸: 글(통과 · 이름 물음 · 걸림) · 실패 */
  function lookResult(r: LookDone): HTMLElement {
    const t = lookText(lookTpl());
    const box = h('section', { class: 'adm-section adm-ai__result', 'aria-labelledby': 'write-ai-r', 'data-ai-result': r.kind === 'failed' ? `failed-${r.reason}` : r.kind === 'draft' ? r.state : r.kind });
    const add = (...xs: (HTMLElement | null)[]) => box.append(...xs.filter((x): x is HTMLElement => x !== null));
    if (r.kind === 'failed') {
      add(
        h('h2', { class: 'adm-h2', id: 'write-ai-r', tabindex: -1, 'data-ai-result-title': '' }, t.failTitle),
        h('p', { class: 'adm-return-box', role: 'alert', 'data-ai-fail': r.reason, 'data-look-code': r.code ?? '' }, lookFailText(r) ?? failText(r)),
        ownerBox(true, failLines(r)),
        // AI 없이 쓰는 단추는 만들기 걸음 맨 아래 한 곳(directRow — 다섯 흐름 같은 자리 · 이름, 관리자 점검 ai-side-1221 G3)
        lookPhotoFix(r.code) ? h('div', { class: 'adm-card__actions' }, btn(t.fixPhotos, 'look-photos', () => go('info', 'photos'))) : null,
      );
      return box;
    }
    if (r.kind !== 'draft') return box;
    const asks = r.state === 'names' ? draftAsks(r.hits) : [];
    const openN = asks.filter((x) => answerOf(ai.answers, x.key) === null).length;
    const yesN = asks.filter((x) => answerOf(ai.answers, x.key) === 'yes').length;
    const usable = r.state === 'passed' || (r.state === 'names' && openN === 0 && yesN === 0);
    const bodyShort = r.warns.find((x) => x.rule === 'look_body_short');
    const unsupported = r.warns.filter((x) => x.rule === 'look_unsupported');
    const imgs = photos?.images() ?? state.images;
    const placed = lookPlace(r.draft.body, look.photos, imgs.map((i) => i.url));
    add(
      h('h2', { class: 'adm-h2', id: 'write-ai-r', tabindex: -1, 'data-ai-result-title': '' }, t.resultTitle),
      r.state === 'passed' ? h('p', { class: 'adm-progress__t', role: 'status', 'data-ai-passed': '' }, t.passed) : null,
      r.state === 'rejected'
        ? h(
            'div',
            { 'data-ai-hits': String(r.hits.length) },
            h('p', { class: 'adm-progress__t', role: 'status' }, t.rejected(r.hits.length)),
            h('ul', { class: 'adm-check-hits' }, r.hits.map((x) => h('li', { 'data-ai-hit': x.rule }, hitLine(x), x.sentence ? h('span', { class: 'adm-ai__sentence' }, ` 문장: "${x.sentence}"`) : null))),
            h('p', { class: 'adm-help' }, t.rejectedHelp),
          )
        : null,
      asks.length
        ? h(
            'div',
            { class: 'adm-help', 'data-look-names': String(asks.length) },
            h('p', {}, yesN ? t.namesYes : t.names(asks.length)),
            askBox({
              kind: 'output',
              items: asks,
              text: { title: AI_TEXT.outAskTitle, help: AI_TEXT.outAskHelp, yes: AI_TEXT.outYes, no: AI_TEXT.askNo, askedYes: AI_TEXT.outAskedYes, askedNo: AI_TEXT.outAskedNo, change: AI_TEXT.askChange, left: AI_TEXT.askLeft, done: AI_TEXT.passed, where: AI_TEXT.askWhere },
              answers: () => ai.answers,
              onAnswer: (key, v) => {
                ai.answers = setAnswer(ai.answers, key, v);
                draw();
                focusAsk(root, 'output', key);
                return 'outside';
              },
            }),
          )
        : null,
      r.short ? h('p', { class: 'adm-lock-note', role: 'note', 'data-look-short': '' }, t.short) : null,
      !r.short && bodyShort ? h('p', { class: 'adm-lock-note', role: 'note', 'data-look-body-short': bodyShort.match }, t.bodyShort(bodyShort.match || `${lookBodyLength(r.draft.body)}자`)) : null,
      unsupported.length ? h('p', { class: 'adm-help', 'data-look-unsupported': String(unsupported.length) }, t.unsupported(unsupported.length)) : null,
      r.toneWarns.length
        ? h(
            'div',
            { class: 'adm-ai__tone-warns', 'data-ai-tone-warns': String(r.toneWarns.length) },
            h('p', { class: 'adm-progress__t' }, AI_TEXT.toneWarns(r.toneWarns.length)),
            h('ul', { class: 'adm-check-hits' }, r.toneWarns.map((x) => h('li', { 'data-ai-tone-warn': x.rule }, hitLine(x)))),
          )
        : null,
      lookDraftView(r.draft, placed.body, imgs),
      placed.unplaced ? h('p', { class: 'adm-help', 'data-look-unplaced': String(placed.unplaced) }, t.unplaced(placed.unplaced)) : null,
      r.draft.concept ? h('p', { class: 'adm-lock-note', 'data-look-concept': '' }, t.concept) : null,
      lookFactsView(),
      usable ? h('p', { class: 'adm-help' }, t.useHelp) : null,
      h(
        'div',
        { class: 'adm-card__actions' },
        usable
          ? holdBtn(btn(t.use, 'ai-use', () => lookUse(r, true), true))
          : r.state === 'names' && openN > 0
            ? holdBtn(btn(t.use, 'ai-use', () => (toast(AI_TEXT.outAskFirst), focusAsk(root, 'output', null)), true))
            : btn(t.fixDraft, 'ai-fix', () => lookUse(r, false)),
      ),
      ownerBox(false, [AI_TEXT.runIds(ai.runIds), r.mode ? AI_TEXT.mode(r.mode) : ''].filter(Boolean)),
    );
    return box;
  }

  /** AI 가 쓴 글 보기: 제목 · 요약 · 본문(묶음 줄은 작은 사진 줄로 — 번호 대신 그림) · [참고] 제목 */
  function lookDraftView(d: LookDraft, body: string, imgs: readonly PostImage[]): HTMLElement {
    // 문단(빈 줄)마다, 묶음 줄 [이미지 a b] 은 작은 사진 줄로(지금 사진 차례 — 번호는 맞춘 뒤 값), 나머지 줄은 글로
    const view = h('div', { class: 'adm-look-body', 'data-look-body': '' });
    for (const block of body.split(/\n{2,}/)) {
      let text: string[] = [];
      const flush = () => {
        if (text.join('').trim()) view.append(h('p', {}, text.join('\n').trim()));
        text = [];
      };
      for (const line of block.split('\n')) {
        const ns = lookGroups(line)[0];
        if (!ns) {
          text.push(line);
          continue;
        }
        flush();
        view.append(
          h(
            'div',
            { class: 'adm-look-group', 'data-look-group': ns.join(' ') },
            ns.map((n) => {
              const img = imgs[n - 1];
              return img ? h('img', { src: img.thumb ?? img.url, alt: `사진 ${n}`, width: 72, height: 72, loading: 'lazy' }) : h('span', { class: 'adm-help' }, `사진 ${n}`);
            }),
          ),
        );
      }
      flush();
    }
    return h(
      'dl',
      { class: 'adm-dl', 'data-ai-draft': '' },
      h('dt', {}, '제목'),
      h('dd', {}, d.title),
      h('dt', {}, '요약'),
      h('dd', {}, d.summary || '—'),
      h('dt', {}, '본문'),
      h('dd', {}, view),
      ...(d.concept ? [h('dt', {}, '[참고]'), h('dd', { 'data-look-concept-title': '' }, typeof d.concept.title === 'string' ? d.concept.title : '')] : []),
      ...lookCoverRow(d, imgs),
    );
  }

  /** 대표 사진 줄(사진 2장 이상일 때만): 사람이 고른 대표가 있으면 그대로 둔다는 안내, 없으면 AI 가 고른 사진 작은 그림 + 번호 */
  function lookCoverRow(d: LookDraft, imgs: readonly PostImage[]): HTMLElement[] {
    const t = LOOK_TEXT;
    if (imgs.length < 2) return [];
    if (coverManual()) return [h('dt', {}, t.coverLabel), h('dd', { 'data-look-cover': 'keep' }, t.coverKeep)];
    const url = resolveLookCover(d.cover_index, look.photos, imgs.map((i) => i.url));
    const at = url ? imgs.findIndex((i) => i.url === url) : -1;
    if (at < 0) return [];
    const img = imgs[at];
    return [
      h('dt', {}, t.coverLabel),
      h(
        'dd',
        { 'data-look-cover': String(at + 1) },
        h('img', { src: img.thumb ?? img.url, alt: `대표 사진 ${at + 1}`, width: 72, height: 72, loading: 'lazy' }),
        h('p', { class: 'adm-help' }, t.coverAuto(at + 1)),
      ),
    ];
  }

  /** AI 가 사진에서 읽은 줄(접힘) — 줄마다 [빼기]/[되살리기]. 뺀 줄은 다시 만들 때 보내지 않는다 */
  function lookFactsView(): HTMLElement | null {
    const facts = look.facts;
    if (!facts || !facts.length) return null;
    const t = lookText(lookTpl());
    const list = h('ul', { class: 'adm-look-facts' });
    facts.forEach((f, i) => {
      const off = look.dropped.includes(i);
      const text = [f.scene, f.tools.join(' · '), f.printed, f.handwriting].filter((x) => x.trim()).join(' / ');
      list.append(
        h(
          'li',
          { 'data-look-fact': String(i), 'data-look-fact-off': off ? 'true' : 'false' },
          h('span', {}, `사진 ${f.photo}: `, off ? h('del', {}, text) : text),
          ' ',
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn adm-btn--small',
              'data-look-fact-drop': String(i),
              'aria-pressed': String(off),
              onclick: () => {
                look.dropped = off ? look.dropped.filter((x) => x !== i) : [...look.dropped, i];
                draw();
                root.querySelector<HTMLElement>(`[data-look-fact-drop="${i}"]`)?.focus();
              },
            },
            off ? STORY_TEXT.undo : t.factDrop,
          ),
        ),
      );
    });
    return h(
      'details',
      { class: 'adm-look-facts-box', 'data-look-facts': String(facts.length), ...(look.dropped.length ? { open: '' } : {}) },
      h('summary', {}, t.facts(facts.length)),
      h('p', { class: 'adm-help' }, t.factsHelp),
      list,
    );
  }

  /** 서버 부르기(처음 · 답 · 다시). 물음에 다 답했는지 · 사진 · 저장은 부르기 전에 프로그램이 본다(횟수를 쓰지 않음) */
  async function runLook(kind: LookStep, skipAll = false): Promise<void> {
    if (ai.busy) return;
    if (photos) {
      state.images = photos.images();
      state.checks = photos.checks();
    }
    const t = lookText(lookTpl());
    const lesson = lookFirstLine();
    // 센터 이모저모의 한 줄은 만들기 걸음의 AI 에게 전할 말 칸에 있다(부르지 않고 그 칸으로 — 횟수를 쓰지 않음)
    if (typeof lesson !== 'string' || !lesson) return isMisc(state.template) ? fail(t.needLesson, root.querySelector<HTMLElement>('[data-field="memo"]')) : showProblem({ message: t.needLesson, field: 'facts', step: 'info' });
    if (lookPhotosOff(state.images.length)) return showProblem({ message: t.needPhotos(state.images.length), field: 'photos', step: 'info' });
    const unmasked = lookUnmasked();
    if (unmasked) return showProblem({ message: t.unmasked(unmasked), field: 'photos', step: 'info' });
    let call: LookStep = kind;
    // 앞서 읽은 자료표가 없으면(화면을 다시 열었거나 서버가 처음부터를 요청) 처음부터
    if (call !== 'first' && look.facts === null) call = 'first';
    const answers = call === 'answers' && look.questions ? answersOf(look.questions, look.picks, skipAll) : call === 'again' ? (look.sent ?? undefined) : undefined;
    if (!(await lookSaved())) return;
    const facts = look.facts?.filter((_, i) => !look.dropped.includes(i));
    const { request, names, asks } = buildLookRequest({
      template: lookTpl(),
      center_id: state.center_id,
      post_id: row?.id ?? null,
      step: call,
      templateData: state.templateData,
      photos: state.images.map((i) => i.url),
      memo: ai.memo,
      again: call === 'again' ? look.again : '',
      facts,
      answers,
      names: ai.answers,
    });
    // 사람 이름 의심에 모두 답해야 보낸다(다른 틀과 같음 — 횟수를 쓰지 않음). 서버가 찾은 의심(자료표 · 물음 글 · 확인 필요 응답)은
    // 그 낱말이 이번 요청 글에 남아 있으면 함께 묻는다(어느 걸음에서 와도 같은 상자 — 실제 AI 2판 F5-2). 답은 name_answers 로 다시 실어 보낸다
    const sent = JSON.stringify(request).replace(/\s+/g, '');
    const server = look.serverAsks.filter((x) => sent.includes(x.key) && !asks.some((y) => y.key === x.key));
    ai.asks = [...asks, ...server];
    ai.names = names;
    if (openAsks(ai.asks, ai.answers).length) {
      ai.askFirst = true;
      draw();
      return focusAsk(root, 'input', null);
    }
    ai.busy = true;
    setBusy(true);
    const busyNote = root.querySelector<HTMLElement>('[data-ai-busy]');
    if (busyNote) {
      busyNote.textContent = call === 'first' ? t.busy : t.busyAnswers;
      busyNote.hidden = false;
    }
    root.querySelectorAll<HTMLButtonElement>('[data-look-use], [data-look-skipall]').forEach((b) => (b.disabled = true));
    showNoWait();
    const result = await callLook(ctx.supabase, request, state.checks);
    ai.busy = false;
    // 기다리지 않고 직접 쓰는 중이면 그 화면의 잠금(저장 중 등)을 건드리지 않는다
    if (step === 'make') setBusy(false);
    if (result.kind === 'confirm') {
      ai.asks = [...ai.asks, ...result.asks.filter((x) => !ai.asks.some((y) => y.key === x.key))];
      look.serverAsks = [...look.serverAsks, ...result.asks.filter((x) => !look.serverAsks.some((y) => y.key === x.key))];
      if (step !== 'make') return arrivedElsewhere();
      draw();
      toast(AI_TEXT.askServer);
      return focusAsk(root, 'input', null);
    }
    if (result.kind === 'failed') {
      if (typeof result.tries_left === 'number') ai.left = result.tries_left;
      if (lookRestart(result.code)) {
        look.facts = null;
        look.questions = null;
        look.sent = null;
      }
      look.result = result;
    } else {
      ai.attempts += 1;
      ai.runIds.push(result.run_id);
      ai.left = result.tries_left ?? Math.max(0, AI_TRIES - ai.attempts);
      look.photos = request.data.photos;
      look.request = request;
      if (call === 'first') {
        look.facts = result.facts;
        look.dropped = [];
      }
      if (result.kind === 'questions') {
        const { picks, filled } = rememberPicks(result.questions, look.memory);
        look.questions = result.questions;
        look.picks = picks;
        look.filled = filled;
        look.askedBefore = result.asked_before;
        // 자료표 · 물음 글의 이름 의심은 답 걸음 전에 묻는다(물음 상자 위 이름 물음 상자)
        look.serverAsks = [...look.serverAsks, ...result.nameAsks.filter((x) => !look.serverAsks.some((y) => y.key === x.key))];
        ai.asks = [...ai.asks, ...result.nameAsks.filter((x) => !ai.asks.some((y) => y.key === x.key))];
        look.result = null;
        look.sent = null;
      } else {
        if (call === 'answers' && look.questions && answers) {
          // 고른 답을 기억해 둔다(같은 물음이 다시 오면 채움 — 같은 것을 두 번 묻지 않게)
          for (const q of look.questions) if (look.picks[q.id]) look.memory[questionKey(q.text)] = { ...look.picks[q.id] };
          look.sent = answers;
        }
        if (call === 'first') look.sent = null;
        look.questions = null;
        look.result = result;
        look.again = '';
      }
    }
    if (step !== 'make') return arrivedElsewhere();
    draw();
    root.querySelector<HTMLElement>(look.questions && !look.result ? '[data-look-ask-title]' : '[data-ai-result-title]')?.focus();
  }

  /** [이 글 쓰기] · [직접 고쳐 쓰기]: 지금 사진 차례로 [이미지 n] 을 맞추고 [참고]를 틀 자료에 넣은 뒤 제목 · 요약 · 본문 칸으로(useAi) */
  function lookUse(r: Extract<LookDone, { kind: 'draft' }>, passed: boolean): void {
    const title = state.title === look.autoTitle ? '' : state.title;
    const has = [title, state.summary, state.body].some((x) => x.trim());
    if (has && !window.confirm(LOOK_TEXT.replaceAsk)) return;
    takeUndo();
    undoTaken = true;
    const imgs = (photos?.images() ?? state.images).map((i) => i.url);
    const placed = lookPlace(r.draft.body, look.photos, imgs);
    if (lookTpl() === 'class_look') {
      if (aiUndo) aiUndo.concept = { before: (state.templateData as Record<string, unknown> | null)?.concept };
      state.templateData = withLookConcept(state.templateData, r.draft.concept);
    }
    conceptUndo = undefined;
    // 대표 사진(Item 147 후속): 사람이 고른 대표 · 저장된 글의 대표는 그대로, 비었거나 앞서 자동 지정한 것이면 AI 가 고른 사진(주소로 맞춤)
    if (!coverManual()) {
      const cover = resolveLookCover(r.draft.cover_index, look.photos, imgs);
      if (cover) {
        if (aiUndo && cover !== state.cover) aiUndo.coverSet = cover;
        state.cover = cover;
        coverAuto = true;
        photos?.redraw();
      }
    }
    const draft = { title: r.draft.title, summary: r.draft.summary, body: placed.body };
    const hits = passed ? [] : savedHits(r.hits, ai.answers.names);
    // 바꿀지 이미 물었으므로 useAi 가 다시 묻지 않게 칸을 비우고 넘긴다
    state.title = '';
    state.summary = '';
    state.body = '';
    look.used = look.request;
    useAi(draft, passed, hits, passed ? draft : savedDraft(draft, r.hits, ai.answers.names));
  }

  /** 만들기 결과 칸: 통과 · 걸림(1~2번째 / 3번째) · 실패 */
  /** 사람 이름 물음 상자(../ai-ask.ts). input = 보내기 전(메모 칸 아래, 상자만 다시 그림), output = AI 가 쓴 문장(답하면 결과를 다시 계산해 다시 그림) */
  function nameAsk(kind: 'input' | 'output', items: readonly AskItem[], done?: string): HTMLElement {
    const t = AI_TEXT;
    const text = kind === 'input'
      ? { title: t.askTitle, help: t.askHelp, yes: t.askYes, no: t.askNo, askedYes: t.askedYes, askedNo: t.askedNo, change: t.askChange, left: t.askLeft, done: done ?? t.askDone, where: t.askWhere }
      : { title: t.outAskTitle, help: t.outAskHelp, yes: t.outYes, no: t.askNo, askedYes: t.outAskedYes, askedNo: t.outAskedNo, change: t.askChange, left: t.askLeft, done: t.passed, where: t.askWhere };
    return askBox({
      kind,
      items,
      text,
      answers: () => ai.answers,
      onDrawn: syncHold,
      onAnswer: (key, v) => {
        ai.answers = setAnswer(ai.answers, key, v);
        if (kind === 'input') {
          // 다 답하면 "먼저 답해 주세요" 줄을 걷는다
          if (!openAsks(ai.asks, ai.answers).length) {
            ai.askFirst = false;
            root.querySelector('[data-ai-ask-first]')?.remove();
          }
          return 'self';
        }
        if (!ai.result || ai.result.kind === 'failed') return 'self';
        ai.result = applyAnswers(ai.result, ai.names, ai.answers);
        draw();
        focusAsk(root, 'output', key);
        return 'outside';
      },
    });
  }

  function aiResult(r: AiDone): HTMLElement {
    const box = h('section', { class: 'adm-section adm-ai__result', 'aria-labelledby': 'write-ai-r', 'data-ai-result': r.kind === 'failed' ? `failed-${r.reason}` : r.kind });
    const title = h('h2', { class: 'adm-h2', id: 'write-ai-r', tabindex: -1, 'data-ai-result-title': '' }, r.kind === 'failed' ? AI_TEXT.failTitle : AI_TEXT.resultTitle);
    box.append(title);
    const add = (...xs: (HTMLElement | null)[]) => box.append(...xs.filter((x): x is HTMLElement => x !== null));
    if (r.kind === 'failed') {
      // [AI 글 없이 직접 쓰기]는 만들기 걸음 맨 아래 한 곳(directRow)
      add(h('p', { class: 'adm-return-box', role: 'alert', 'data-ai-fail': r.reason }, failText(r)), ownerBox(true, failLines(r)));
      return box;
    }
    // 의심(사람 이름일 수 있음)은 낱말마다 묻는다(PR #89 4차): "이름입니다"면 걸림으로, "이름이 아닙니다"면 알림이 사라진다
    const warnBox = (warns: typeof r.warns) =>
      r.asks.length
        ? h(
            'div',
            { class: 'adm-help', 'data-ai-warns': String(warns.length) },
            warns.length ? h('p', {}, AI_TEXT.warns(warns.length)) : null,
            nameAsk('output', r.asks),
          )
        : null;
    // 말투 경고(docs/19 toneCheck warn): 노란 표시로 참고만 — 이름 물음(asks) · [이 글 쓰기] · 공개 잠금 조건에 넣지 않는다(PR #118 권고)
    const toneWarnBox = (list: typeof r.toneWarns) =>
      list.length
        ? h(
            'div',
            { class: 'adm-ai__tone-warns', 'data-ai-tone-warns': String(list.length) },
            h('p', { class: 'adm-progress__t' }, AI_TEXT.toneWarns(list.length)),
            h(
              'ul',
              { class: 'adm-check-hits' },
              list.map((x) => h('li', { 'data-ai-tone-warn': String(x.rule) }, hitLine(x), x.sentence ? h('span', { class: 'adm-ai__sentence' }, ` 문장: "${x.sentence}"`) : null)),
            ),
          )
        : null;
    const dl = h('dl', { class: 'adm-dl', 'data-ai-draft': '' }, h('dt', {}, '제목'), h('dd', {}, r.draft.title), h('dt', {}, '요약'), h('dd', {}, r.draft.summary || '—'), h('dt', {}, '본문'), h('dd', {}, r.draft.body));
    // 입시정보: AI 가 입력에서 가져다 쓴 이름 · 값(1-F — 결과 아래)
    const allowedBox = isAdm() ? aiAllowedBox({ allowed: r.allowed, where: 'make', level: 3 }) : null;
    if (r.kind === 'passed') {
      add(
        h('p', { class: 'adm-progress__t', role: 'status', 'data-ai-passed': '' }, AI_TEXT.passed),
        warnBox(r.warns),
        toneWarnBox(r.toneWarns),
        dl,
        allowedBox,
        h('p', { class: 'adm-help' }, AI_TEXT.useHelp),
        h('div', { class: 'adm-card__actions' }, holdBtn(btn(AI_TEXT.use, 'ai-use', () => (openAsks(r.asks, ai.answers).length ? (toast(AI_TEXT.outAskFirst), focusAsk(root, 'output', null)) : useAi(r.draft, true)), true))),
        ownerBox(false, [r.run_id !== null ? AI_TEXT.runIds([r.run_id]) : '', r.mode ? AI_TEXT.mode(r.mode) : ''].filter(Boolean)),
      );
      return box;
    }
    const final = ai.left === 0;
    add(
      final ? h('p', { class: 'adm-return-box', role: 'alert', 'data-ai-final': '' }, AI_TEXT.finalFail) : null,
      h(
        'div',
        { 'data-ai-hits': String(r.hits.length) },
        h('p', { class: 'adm-progress__t', role: final ? undefined : 'status' }, AI_TEXT.rejected(r.hits.length)),
        h(
          'ul',
          { class: 'adm-check-hits' },
          r.hits.map((x) => h('li', { 'data-ai-hit': String(x.rule) }, hitLine(x), x.sentence ? h('span', { class: 'adm-ai__sentence' }, ` 문장: "${x.sentence}"`) : null)),
        ),
      ),
      final ? null : h('p', { class: 'adm-help' }, AI_TEXT.rejectedHelp),
      warnBox(r.warns),
      toneWarnBox(r.toneWarns),
      dl,
      allowedBox,
      h('div', { class: 'adm-card__actions' }, btn(AI_TEXT.fixDraft, 'ai-fix', () => (openAsks(r.asks, ai.answers).length ? (toast(AI_TEXT.outAskFirst), focusAsk(root, 'output', null)) : useAi(r.draft, false, savedHits(r.hits, ai.answers.names), savedDraft(r.draft, r.hits, ai.answers.names))))),
      ownerBox(false, final ? [AI_TEXT.runIds(ai.runIds)] : r.run_id !== null ? [AI_TEXT.runIds([r.run_id])] : []),
    );
    return box;
  }

  /** 서버 함수 부르기(계획서 1-B). 부르는 동안 버튼을 잠그고 "만드는 중"을 보인다(두 번 누름 방지). */
  async function runAi(): Promise<void> {
    const tpl = aiTpl();
    if (ai.busy || !tpl) return;
    if (classes) state.templateData = { ...classes.data() };
    const lastOk = ai.result !== null && ai.result.kind !== 'failed';
    // 입시정보: 분류 · 주제 · 학교 · 일정(무엇 · 덧붙임만) · 요점 · 참고 자료 — 날짜 · 시간 · 출처는 보내지 않는다(../ai-write.ts aiData)
    // 일반 공지는 메모가 자료의 전부다 — 비었으면 부르지 않고 메모 칸으로(서버 general_no_memo · 횟수를 쓰지 않음)
    if (tpl === 'general_notice' && !ai.memo.trim()) return fail(AI_TEXT.generalNoMemo, root.querySelector<HTMLElement>('[data-field="memo"]'));
    const { request, names, asks, allowTerms } = aiRequest(tpl, ai.memo, lastOk ? ai.again : '');
    // 사람 이름 의심에 모두 답해야 보낸다(PR #89 4차) — 답하지 않은 낱말이 있으면 묻고 멈춘다(횟수를 쓰지 않음)
    ai.asks = asks;
    ai.names = names;
    if (openAsks(asks, ai.answers).length) {
      ai.askFirst = true;
      draw();
      return focusAsk(root, 'input', null);
    }
    ai.busy = true;
    setBusy(true);
    const busyNote = root.querySelector<HTMLElement>('[data-ai-busy]');
    if (busyNote) busyNote.hidden = false;
    showNoWait();
    const sent = { request, names, allowTerms };
    // 부르기 전에 최근 기록을 먼저 본다(읽기만 — 계획서 Kq7Vm2Rx9Tn4Wb8 4-1 ②): 앞선 요청을 서버가 아직 만드는 중이면 부르지 않고 기다리게,
    // 이 화면이 받지 못한 같은 요청의 글이 있으면 부르지 않고 그 글을 쓴다. 걸림 · 실패로 끝난 줄은 횟수만 맞추고 그대로 부른다
    const before = takeRecovered(await findRecent(sent), sent);
    if (before === 'passed' || before === 'started' || ai.left === 0) return endRecover(before);
    ai.recover = null;
    // 입시정보 · 학급개설안내는 서버와 같은 문맥(허용 낱말 · 학사 낱말 · 입시정보는 일반어 · 틀 길이)으로 화면에서 다시 검사한다(PR #118 권고 1)
    const result = await callAiWrite(ctx.supabase, request, names, undefined, ai.answers, recoverOpts(tpl, allowTerms));
    ai.recoverNotice = '';
    // 응답을 받지 못함(통신 오류 · 시간 초과 — 기록 번호 없음): 서버는 만들었을 수 있으니 기록을 한 번 읽어 본다(4-1 ①)
    if (result.kind === 'failed' && result.run_id === null && (result.reason === 'timeout' || result.reason === 'error')) {
      if (busyNote) busyNote.textContent = AI_TEXT.recoverChecking;
      const found = await findRecent(sent);
      const after = takeRecovered(found, sent);
      if (after === 'passed' || after === 'started') return endRecover(after);
      // 앞선 요청이 걸림 · 실패로 끝남: 상단 안내 · 맞춘 남은 횟수 · [AI 로 글 만들기]만 — 이 504 실패 상자는 안내와 겹치므로 내린다(PR #206 채점 권고 1)
      if (after === 'other') {
        ai.result = null;
        endRecover('other');
        return void root.querySelector<HTMLElement>('[data-action="ai-make"]')?.focus();
      }
      // 기록이 없거나(기록 시작 전에 끊김) 읽지 못함: 실패 화면 그대로 + [결과 불러오기]
      if (after === 'none') ai.recover = { kind: 'lost', note: found.status === 'error' ? AI_TEXT.recoverError : AI_TEXT.recoverNone, ...sent };
    }
    ai.busy = false;
    if (result.kind === 'confirm') {
      // 서버가 더 찾은 의심: 물음에 더하고 멈춘다(AI 를 부르지 않았고 횟수도 쓰지 않음)
      ai.asks = [...ai.asks, ...result.asks.filter((x) => !ai.asks.some((y) => y.key === x.key))];
      if (step !== 'make') return arrivedElsewhere();
      setBusy(false);
      draw();
      toast(AI_TEXT.askServer);
      return focusAsk(root, 'input', null);
    }
    if (result.kind !== 'failed') {
      ai.attempts += 1;
      ai.runIds.push(result.run_id);
      ai.left = result.tries_left ?? Math.max(0, AI_TRIES - ai.attempts);
      ai.lastRequest = request;
      ai.again = '';
    } else if (typeof result.tries_left === 'number') {
      // 실패에도 서버가 그 글의 남은 횟수를 준다(저장 전 글은 null)
      ai.left = result.tries_left;
    }
    ai.result = result;
    if (step !== 'make') return arrivedElsewhere();
    setBusy(false);
    draw();
    root.querySelector<HTMLElement>('[data-ai-result-title]')?.focus();
  }

  // ── 끊긴 요청 되찾기(계획서 Kq7Vm2Rx9Tn4Wb8 — ../ai-recover.ts). 학급개설안내 · 입시정보(같은 길의 설명회 포함). 서버 기록을 읽기만 한다.
  /** 화면 재검사 문맥(callAiWrite 와 같은 값) */
  const recoverOpts = (tpl: AiRequestTemplate, allowTerms: AllowSource[]) =>
    tpl === 'admission_info' || tpl === 'class_open' || tpl === 'general_notice' || tpl === 'event_notice' ? { template: tpl, allowTerms } : undefined;
  /** 이 사람 · 이 틀 · 이 센터 · 이 글의 최근 기록(이 화면이 받은 기록 번호는 빼고) */
  const findRecent = (s: Pick<AiRecover, 'request' | 'names' | 'allowTerms'>): Promise<RecoverFound> =>
    checkRecentAiRun(ctx.supabase, { userId: ctx.admin.id, request: s.request, seenRunIds: ai.runIds, names: s.names, answers: ai.answers, opts: recoverOpts(s.request.template, s.allowTerms) });
  /**
   * 기록 판정을 화면 상태에 반영한다. passed = 되찾은 글을 결과로(횟수 · 기록 번호도 받은 것처럼), started = 기다림 상태,
   * other = 앞선 요청이 걸림 · 실패로 끝남(초안 없이 기록 번호 · 남은 횟수만), none = 반영할 것 없음(읽지 못함 포함)
   */
  function takeRecovered(found: RecoverFound, s: Pick<AiRecover, 'request' | 'names' | 'allowTerms'>): 'passed' | 'started' | 'other' | 'none' {
    const sent = { request: s.request, names: s.names, allowTerms: s.allowTerms };
    if (found.status === 'passed') {
      ai.attempts += 1;
      ai.runIds.push(found.run_id);
      ai.left = found.tries_left ?? Math.max(0, AI_TRIES - ai.attempts);
      ai.lastRequest = s.request;
      ai.again = '';
      ai.result = found.result;
      ai.recover = null;
      ai.recoverNotice = AI_TEXT.recoverPassed;
      return 'passed';
    }
    if (found.status === 'started') {
      ai.recover = { kind: 'started', note: AI_TEXT.recoverStarted, ...sent };
      // "다시 누르세요" 실패 상자는 지금 다시 누를 수 없으므로 내린다
      if (ai.result?.kind === 'failed') ai.result = null;
      ai.recoverNotice = '';
      return 'started';
    }
    if (found.status === 'finished_other') {
      ai.runIds.push(found.run_id);
      // 걸림은 횟수를 쓴 시도(정상 응답의 걸림과 같게), 실패는 세지 않는다 — 저장된 글은 서버 기록 수로 맞춘다
      if (found.outcome === 'rejected') ai.attempts += 1;
      ai.left = found.tries_left ?? Math.max(0, AI_TRIES - ai.attempts);
      ai.recover = null;
      ai.recoverNotice = found.outcome === 'rejected' ? AI_TEXT.recoverRejected : AI_TEXT.recoverFailed;
      return 'other';
    }
    return 'none';
  }
  /** 되찾기로 끝낼 때: 잠금을 풀고 다시 그린 뒤 초점(되찾은 글 → 결과 제목, 기다림 → [결과 불러오기]) */
  function endRecover(kind: 'passed' | 'started' | 'other' | 'none'): void {
    ai.busy = false;
    if (step !== 'make') return arrivedElsewhere();
    setBusy(false);
    draw();
    const target = kind === 'started' ? '[data-action="ai-recover"]' : '[data-ai-result-title]';
    root.querySelector<HTMLElement>(target)?.focus();
  }
  /** [결과 불러오기]: 서버 함수를 부르지 않고 기록만 다시 읽는다(비용 0 — 4-1 ③) */
  async function checkRecover(): Promise<void> {
    const rc = ai.recover;
    if (ai.busy || !rc) return;
    ai.busy = true;
    setBusy(true);
    const note = root.querySelector<HTMLElement>('[data-ai-recover-note]');
    if (note) note.textContent = AI_TEXT.recoverChecking;
    const found = await findRecent(rc);
    const got = takeRecovered(found, rc);
    // 아직 없음 · 읽지 못함: 기다림이 풀려 [AI 로 글 만들기]가 다시 보인다(3분 지난 started 도 여기로)
    if (got === 'none') ai.recover = { kind: 'lost', note: found.status === 'error' ? AI_TEXT.recoverError : AI_TEXT.recoverNone, request: rc.request, names: rc.names, allowTerms: rc.allowTerms };
    endRecover(got === 'none' ? 'started' : got);
  }

  /**
   * AI 문장을 제목 · 요약 · 본문 칸에 넣고 미리보기로. 칸에 다른 글이 있으면 먼저 묻는다.
   * record = 기록(기기 보관본 · post_sources.ai_output)에 남길 꼴 — 걸린 초안은 이름 자리를 "[이름]" 으로 바꾼 것(savedDraft, PR #89 6차). 없으면 draft 그대로
   */
  function useAi(draft: { title: string; summary: string; body: string }, passed: boolean, hits: AiUsed['hits'] = [], record: { title: string; summary: string; body: string } = draft): void {
    const has = [state.title, state.summary, state.body].some((x) => x.trim());
    const same = state.title === draft.title && state.summary === draft.summary && state.body === draft.body;
    // 자료에서 넘어온 글 그대로면(사람이 고치지 않음) 묻지 않는다 — 덮어쓴 뒤에도 [되돌리기]가 있다(만들기 걷기 1226)
    const untouched = Boolean(handoff?.extract) && state.title === handoff?.title && state.summary === handoff.summary && state.body === handoff.body;
    if (has && !same && !untouched && !window.confirm(AI_TEXT.replaceAsk)) return;
    if (!undoTaken) takeUndo();
    undoTaken = false;
    state.title = draft.title;
    state.summary = draft.summary;
    state.body = draft.body;
    const runId = isLook() ? (look.result && look.result.kind !== 'failed' ? look.result.run_id : null) : ai.result && ai.result.kind !== 'failed' ? ai.result.run_id : null;
    // 입시정보: 화면 재검사의 허용 낱말 · 출처를 함께 둔다(확인 상자 · post_sources.ai_output.allowed — 1-F)
    const allowed = isAdm() && ai.result && ai.result.kind !== 'failed' ? ai.result.allowed : null;
    ai.used = { run_id: runId, run_ids: [...ai.runIds], title: record.title, summary: record.summary, body: record.body, passed, hits: passed ? [] : hits, ...(allowed ? { allowed: [...allowed] } : {}) };
    ai.usedRequest = ai.lastRequest;
    ai.sourcesSaved = false;
    // 새 문장을 넣으면 노란 표시 확인은 다시 받는다
    adm.refChecked = false;
    changed();
    go('preview');
  }

  /**
   * 미리보기 [AI 글 넣기 전으로 되돌리기](한 번): [이 글 쓰기]가 덮어쓴 칸만 넣기 전으로 — 제목 · 요약 · 본문 · AI 문장 기록,
   * 수업 살펴보기는 [참고] 한 칸과 AI 가 정한 대표 사진(아직 그 사진일 때만). 그 뒤 사람이 고친 반 표 · 사진 · 다른 칸은 그대로(PR #291 채점 막힘 1)
   */
  function undoAi(): void {
    const u = aiUndo;
    if (!u) return;
    // 대표 사진은 AI 가 고른 사진이 아직 대표일 때만 되돌린다 — 확인 창도 그때만 대표 사진을 말한다
    const urls = (photos?.images() ?? state.images).map((i) => i.url);
    const coverBack = u.coverSet !== undefined && state.cover === u.coverSet && (u.cover === null || urls.includes(u.cover));
    if (!window.confirm(MAKE_TEXT.undoAsk(!!u.concept, coverBack))) return;
    state.title = u.title;
    state.summary = u.summary;
    state.body = u.body;
    if (u.concept) {
      const td = { ...((state.templateData as Record<string, unknown> | null) ?? {}) };
      if (u.concept.before === undefined) delete td.concept;
      else td.concept = u.concept.before;
      state.templateData = td;
    }
    if (coverBack) {
      state.cover = u.cover;
      coverAuto = u.coverAuto;
      photos?.redraw();
    }
    ai.used = u.used;
    ai.usedRequest = u.usedRequest;
    ai.sourcesSaved = u.sourcesSaved;
    look.used = u.lookUsed;
    aiUndo = null;
    aiUndone = true;
    conceptUndo = undefined;
    changed();
    draw();
    announcer.textContent = MAKE_TEXT.undone;
    root.querySelector<HTMLElement>('[data-write-step="preview"] [data-field="title"]')?.focus();
  }

  /**
   * 문서 속 그림 사진 후보(자료로 만들기 — ../doc-images.ts): 고른 그림만 사진 칸(addFiles mask)으로 넘겨 장마다 얼굴 가리기를 거쳐 올린다.
   * 고르지 않으면 아무것도 올리지 않는다. 후보는 화면 메모리에만(기기 보관본 · 서버에 두지 않음) — 이 화면을 떠나면 사라진다.
   */
  /** [글로 옮기기]를 고른 그림 상자 자리(사진 칸 맨 위) */
  let textPicSlot: HTMLElement | null = null;
  /**
   * 그림 글자 읽기(그 자리에서 — 원장님 요구 2026-12-22 "<개떡같이 올려도 찰떡같이>", ../text-pic-read.ts):
   *   closed = 서버 읽기가 닫힘(판 꺼짐 · files_closed · 함수 없음) → 지금 안내([자료로 만들기] 고리) 그대로. off = 읽는 중 AI 스위치 꺼짐.
   *   note = 읽은 뒤 결과 한 줄(그림 상자가 비어도 남는다), undo = 넣기 전 칸 값(한 번 되돌리기), after = 넣은 직후 값(그 뒤 고쳤으면 되돌리기 전에 묻는다).
   */
  type PicSnap = { title: string; summary: string; body: string; memo: string; event: EventForm; templateData: unknown };
  const picRead: { from: 'pic' | 'doc'; busy: boolean; closed: boolean; off: boolean; error: string; note: string; undo: PicSnap | null; after: PicSnap | null } = {
    from: 'pic',
    busy: false,
    closed: false,
    off: false,
    error: '',
    note: '',
    undo: null,
    after: null,
  };
  const picTarget = () => textPicTarget(state.template);
  const picMemo = (): string => (picTarget() === 'reference' ? adm.reference : picTarget() === 'nl' ? nlAi.memo : ai.memo);
  const setPicMemo = (v: string): void => {
    if (picTarget() === 'reference') adm.reference = v;
    else if (picTarget() === 'nl') nlAi.memo = v;
    else ai.memo = v;
  };
  const picSnap = (): PicSnap => ({
    title: state.title,
    summary: state.summary,
    body: state.body,
    memo: picMemo(),
    event: { ...state.event, target_grades: [...state.event.target_grades] },
    templateData: state.templateData,
  });
  function putPicSnap(s: PicSnap): void {
    state.title = s.title;
    state.summary = s.summary;
    state.body = s.body;
    setPicMemo(s.memo);
    state.event = { ...s.event, target_grades: [...s.event.target_grades] };
    state.templateData = s.templateData;
  }

  /** 보내기 전에 멈춘 그림(그림마다 고르기) · 그림을 준비하는 동안의 한 줄 */
  let picAsk: PictureLook | null = null;
  async function readPics(asked?: { look: PictureLook; pick: PdfPick }): Promise<void> {
    if (picRead.busy || !textPics.length) return;
    picAsk = null;
    picRead.busy = true;
    picRead.from = 'pic';
    picRead.error = '';
    picRead.note = '';
    drawTextPics();
    const r = await readTextPics(ctx, textPics, {
      centerId: state.center_id,
      postId: row?.id ?? null,
      template: state.template,
      asked,
      wait: (text) => {
        const b = textPicSlot?.querySelector('[data-text-pics-read]');
        if (b) b.textContent = text;
      },
      stopped: () => !root.isConnected,
    });
    picRead.busy = false;
    if (r.kind === 'ask') {
      picAsk = r.look;
      drawTextPics();
      return textPicSlot?.querySelector<HTMLElement>('#pdf-face-h')?.focus();
    }
    picRead.from = 'pic';
    if (r.kind === 'closed' || r.kind === 'off') {
      picRead.closed = r.kind === 'closed';
      picRead.off = r.kind === 'off';
      drawTextPics();
      textPicSlot?.querySelector<HTMLElement>('[data-text-pics]')?.focus();
      return;
    }
    if (r.kind === 'none') picRead.error = [TEXT_PIC_READ.none, r.skipped ? TEXT_PIC_READ.left(r.skipped) : ''].filter(Boolean).join(' ');
    else if (r.kind === 'failed') picRead.error = r.message || MF_FAIL.error;
    else {
      const where = TEXT_PIC_WHERE[picTarget()];
      const extra = [r.skipped ? TEXT_PIC_READ.left(r.skipped) : '', r.unread ? TEXT_PIC_READ.oneOnly(r.unread) : ''];
      if (applyRead(r, TEXT_PIC_READ.done(r.sent, where), TEXT_PIC_READ.empty, extra)) {
        // 읽은 그림은 상자에서 내린다(올리지 않은 그대로 — 화면 메모리에서도 지움)
        textPics.length = 0;
        changed();
        draw();
        root.querySelector<HTMLElement>('[data-text-pics-done]')?.focus();
        return;
      }
    }
    drawTextPics();
    textPicSlot?.querySelector<HTMLElement>('[data-text-pics-error]')?.focus();
  }

  /** 읽은 결과를 칸에 넣는다(넣었으면 true — 되돌리기 값 · 결과 한 줄). 넣을 것이 없으면 picRead.error */
  function applyRead(r: Extract<TextPicRead, { kind: 'done' }>, doneText: string, emptyText: string, more: readonly string[]): boolean {
    const d = r.result;
    const tdata = state.templateData && typeof state.templateData === 'object' ? (state.templateData as Record<string, unknown>) : {};
    const before = picSnap();
    const fill = textPicFill(d.extracted, d.passed, state.template, {
      title: state.title,
      summary: state.summary,
      body: state.body,
      memo: before.memo,
      event: state.template === 'event_notice' ? state.event : null,
      classes: Array.isArray(tdata.classes) ? tdata.classes : [],
    }, kstDate());
    const extra = [!d.passed ? TEXT_PIC_READ.partial : '', ...more, fill.cutAt ? TEXT_PIC_READ.cut(fill.cutAt) : ''];
    if (!fill.changed) {
      picRead.error = [emptyText, ...extra].filter(Boolean).join(' ');
      return false;
    }
    state.title = fill.title;
    state.summary = fill.summary;
    state.body = fill.body;
    setPicMemo(fill.memo);
    if (fill.event) state.event = fill.event;
    if (fill.classes) state.templateData = { ...tdata, classes: fill.classes };
    picRead.undo = before;
    picRead.after = picSnap();
    picRead.note = [doneText, ...extra].filter(Boolean).join(' ');
    if (picTarget() !== 'body') readHeld = true;
    return true;
  }

  /** [문서 올리기(PDF)]: 수업 살펴보기 · 학습노트 · 센터 이모저모 새 글 · 임시저장 글(AI 가 켜져 있을 때) */
  const docReadOn = (): boolean => isLook() && !aiOff && !afterRequest;
  /** 그림이 든 쪽이 있어 보내기 전에 멈춘 PDF(쪽마다 고르기) · 쪽을 그리는 동안의 진행 한 줄 */
  let docAsk: { file: File; look: PdfLook } | null = null;
  let docWait = '';
  function docReadBox(): HTMLElement {
    const t = TEXT_PIC_DOC;
    const where = TEXT_PIC_WHERE[picTarget()];
    const input = h('input', { type: 'file', accept: '.pdf,application/pdf', hidden: true, 'data-doc-read-input': '' }) as HTMLInputElement;
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      input.value = '';
      if (f) void readDoc(f);
    });
    const btn = h(
      'button',
      { type: 'button', class: 'adm-btn', 'data-doc-read': '', disabled: picRead.busy || picRead.closed, 'aria-busy': picRead.busy && picRead.from === 'doc' ? 'true' : 'false', onclick: () => input.click() },
      picRead.busy && picRead.from === 'doc' ? t.reading : t.button,
    );
    const mine = picRead.from === 'doc';
    return h(
      'div',
      { class: 'adm-field', 'data-doc-read-box': '' },
      h('p', { class: 'adm-help', 'data-doc-read-help': '' }, picRead.closed ? t.closed(where) : t.help(where)),
      h('p', { class: 'adm-form__actions' }, btn, input),
      mine && picRead.busy ? h('p', { class: 'adm-help', role: 'status', 'data-doc-read-wait': '' }, docWait) : null,
      docAsk && !picRead.busy ? docAskBox(docAsk) : null,
      mine && picRead.error ? h('p', { class: 'adm-lock-note', role: 'alert', tabindex: -1, 'data-doc-read-error': '' }, picRead.error) : null,
      mine ? readDoneBox() : null,
    );
  }

  const docAskBox = (a: NonNullable<typeof docAsk>): HTMLElement => pdfPickBox(a.look, a.file.name, false, (v) => void readDoc(a.file, v));

  async function readDoc(f: File, answer?: PdfPick): Promise<void> {
    if (picRead.busy) return;
    docAsk = null;
    docWait = '';
    picRead.from = 'doc';
    picRead.error = '';
    picRead.note = '';
    const p = pickFile(f);
    if (p.kind !== 'pdf') {
      picRead.error = p.kind === 'bad' && p.code === 'size' ? MF_TEXT.tooBig : TEXT_PIC_DOC.notPdf;
      return docRedraw('[data-doc-read-error]');
    }
    picRead.busy = true;
    docRedraw();
    // PDF 속 그림 → 사진 후보(가리기를 거쳐야 올라감) · 글자 → 같은 ai-extract 한 번. 그림 꺼내기가 실패해도 글자 읽기는 한다
    const [r, pics] = await Promise.all([
      readPdf(ctx, f, {
        centerId: state.center_id,
        postId: row?.id ?? null,
        template: state.template,
        answer,
        wait: (text) => {
          docWait = text;
          const p = root.querySelector('[data-doc-read-wait]');
          if (p) p.textContent = text;
        },
        stopped: () => !root.isConnected,
      }),
      f.arrayBuffer().then(async (b) => (await import('../pdf-images')).extractPdfImages(new Uint8Array(b))).catch(() => null),
    ]);
    picRead.busy = false;
    if (r.kind === 'ask') {
      // 사진 후보도 답한 뒤에 넣는다(두 번 들어가지 않게)
      docAsk = { file: f, look: r.look };
      return docRedraw('#pdf-face-h');
    }
    // 그림 갈래(글자 · 사진)는 서버에 보내지 않았으니 모름(null) — 고르면 가리기 창이 묻는다
    const got = (pics?.images ?? []).slice(0, Math.max(0, DOC_IMAGE_LIMITS.count - docPics.length));
    if (got.length) {
      docPics = [...docPics, ...got.map((p, i) => ({ file: new File([p.bytes as BlobPart], docImageName(f.name, i + 1, p.type), { type: p.type }), url: null, on: false, kind: null }))];
      readHeld = true;
    }
    const picLine = got.length ? TEXT_PIC_DOC.pics(got.length, pics?.pagesLeft ?? 0) : '';
    if (r.kind === 'closed' || r.kind === 'off') {
      picRead.closed = true;
      picRead.error = [TEXT_PIC_DOC.closed(TEXT_PIC_WHERE[picTarget()]), picLine].filter(Boolean).join(' ');
    } else if (r.kind === 'failed') picRead.error = [r.message || MF_FAIL.error, picLine].filter(Boolean).join(' ');
    else if (r.kind === 'none') picRead.error = TEXT_PIC_DOC.empty;
    else if (applyRead(r, TEXT_PIC_DOC.done(TEXT_PIC_WHERE[picTarget()]), TEXT_PIC_DOC.empty, [r.note ?? '', picLine])) {
      changed();
      draw();
      root.querySelector<HTMLElement>('[data-text-pics-done]')?.focus();
      return;
    } else if (picLine) picRead.error = `${picRead.error} ${picLine}`;
    if (got.length) {
      changed();
      draw();
    } else docRedraw();
    root.querySelector<HTMLElement>('[data-doc-read-error]')?.focus();
  }

  function docRedraw(focus?: string): void {
    root.querySelector('[data-doc-read-box]')?.replaceWith(docReadBox());
    if (focus) root.querySelector<HTMLElement>(focus)?.focus();
  }

  function undoPics(): void {
    const u = picRead.undo;
    if (!u) return;
    if (picRead.after && JSON.stringify(picRead.after) !== JSON.stringify(picSnap()) && !window.confirm(TEXT_PIC_READ.undoAsk)) return;
    putPicSnap(u);
    picRead.undo = null;
    picRead.after = null;
    picRead.note = picRead.from === 'doc' ? TEXT_PIC_DOC.undone : TEXT_PIC_READ.undone;
    changed();
    draw();
    root.querySelector<HTMLElement>('[data-text-pics-done]')?.focus();
  }

  /** 읽어 넣은 뒤 결과 한 줄 · [넣기 전으로 되돌리기] · [지우기] — 그림이면 사진 칸 상자, PDF 면 [문서 올리기] 아래 */
  function readDoneBox(): HTMLElement | null {
    if (!picRead.note) return null;
    return h(
      'section',
      { class: 'adm-return-box', role: 'status', tabindex: -1, 'data-text-pics-done': picRead.from },
      h('p', { class: 'adm-help' }, picRead.note),
      h(
        'p',
        { class: 'adm-help' },
        picRead.undo ? h('button', { type: 'button', class: 'adm-btn', 'data-text-pics-undo': '', onclick: undoPics }, TEXT_PIC_READ.undo) : null,
        ' ',
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn',
            'data-text-pics-done-clear': '',
            onclick: () => {
              picRead.note = '';
              picRead.undo = null;
              picRead.after = null;
              if (picRead.from === 'doc') docRedraw();
              else drawTextPics();
            },
          },
          TEXT_PIC_TEXT.clear,
        ),
      ),
    );
  }

  /** 글로 옮길 그림 상자: 몇 장인지와 글로 옮기는 길(AI 가 켜져 있으면 [그림 글자 읽기] — 서버가 닫혀 있으면 [자료로 만들기], 꺼져 있으면 본문에 직접) */
  function drawTextPics(): void {
    if (!textPicSlot) return;
    const done = picRead.from === 'pic' ? readDoneBox() : null;
    if (!textPics.length) {
      textPicSlot.replaceChildren(...(done ? [done] : []));
      return;
    }
    const reader =
      picRead.closed || picRead.off
        ? null
        : {
            help: h(
              'div',
              {},
              h('p', { class: 'adm-help', 'data-text-pics-help': '' }, TEXT_PIC_READ.help(TEXT_PIC_WHERE[picTarget()])),
              picRead.error ? h('p', { class: 'adm-lock-note', role: 'alert', tabindex: -1, 'data-text-pics-error': '' }, picRead.error) : null,
            ),
            button: h(
              'button',
              { type: 'button', class: picAsk ? 'adm-btn' : 'adm-btn adm-btn--primary', 'data-text-pics-read': '', disabled: picRead.busy, 'aria-busy': picRead.busy ? 'true' : 'false', onclick: () => void readPics() },
              picRead.busy ? TEXT_PIC_READ.reading : TEXT_PIC_READ.read,
            ),
          };
    const box = textPicNote(textPics.length, {
      aiOff: aiOff || picRead.off,
      href: makeFromHref(typeOf(), isMisc(state.template) ? 'center_misc' : (state.template ?? '')),
      onClear: () => {
        textPics.length = 0;
        picAsk = null;
        picRead.error = '';
        drawTextPics();
      },
      reader,
    });
    box.tabIndex = -1;
    const ask = reader && !picRead.busy ? picAsk : null;
    const pick = ask ? pdfPickBox(ask, '', false, (v) => void readPics({ look: ask, pick: v }), ask.items.map((x) => x.name)) : null;
    textPicSlot.replaceChildren(...(done ? [done] : []), box, ...(pick ? [pick] : []));
  }

  /** 사진 후보 상자를 다시 그린다(후보가 없으면 자리만 남긴다 — 되돌아오는 후보를 그 자리에) */
  function drawDocPics(): void {
    root.querySelector('[data-doc-pics], [data-doc-pics-slot]')?.replaceWith(docPhotoBox() ?? h('div', { hidden: true, 'data-doc-pics-slot': '' }));
  }
  /** 가리기를 마치지 않은 사진: 후보에서 온 것은 후보로 되돌리고 알린다(말없이 사라지지 않게 — PR 380 채점) */
  function photosUnused(files: readonly File[]): void {
    const back = files.flatMap((f) => sentPics.get(f) ?? []);
    if (!back.length) return;
    for (const p of back) sentPics.delete(p.file);
    docPics = [...docPics, ...back];
    drawDocPics();
    const note = root.querySelector<HTMLElement>('[data-doc-pics-note]');
    if (note) note.textContent = DOC_PHOTO_TEXT.back(back.length);
    // 되돌아온 후보 옆에 초점을 둔다(가리기 창을 연 단추는 다시 그리며 사라졌다 — PR 403 채점)
    if (!document.activeElement || document.activeElement === document.body) root.querySelector<HTMLElement>('[data-doc-pics-use]:not(:disabled)')?.focus({ preventScroll: true });
  }

  function docPhotoBox(): HTMLElement | null {
    if (!docPics.length) return null;
    const t = DOC_PHOTO_TEXT;
    const use = h('button', { type: 'button', class: 'adm-btn', 'data-doc-pics-use': '' }, t.use);
    // 사진으로 볼 그림(글자 중심 그림 빼고)을 한 번에 — 고르기만 하고 올리지는 않는다(얼굴 가리기는 장마다 그대로)
    const photosOnly = () => docPics.filter((p) => !p.bad && p.kind !== 'text');
    const all = h('button', { type: 'button', class: 'adm-btn', 'data-doc-pics-all': '' }, t.all);
    all.addEventListener('click', () => {
      const on = photosOnly().some((p) => !p.on);
      for (const p of photosOnly()) p.on = on;
      for (const cb of box.querySelectorAll<HTMLInputElement>('[data-doc-pic]')) cb.checked = docPics[Number(cb.dataset.docPic)]?.on ?? false;
      sync();
    });
    const note = h('p', { class: 'adm-help', role: 'status', 'aria-live': 'polite', 'data-doc-pics-note': '' });
    const title = h('h3', { class: 'adm-doc-pics__t', id: 'doc-pics-h' });
    // 모두 열 수 없는 그림일 때 한 줄(role=status — 그림을 열어 보고 나서야 알 수 있어 늦게 바뀐다)
    const empty = h('p', { class: 'adm-lock-note', role: 'status', 'data-doc-pics-empty': '', hidden: true });
    // 고르는 법 도움말 — 쓸 그림이 없으면 숨긴다(잠긴 단추와 어긋나지 않게, PR #295 채점)
    const help = h('p', { class: 'adm-help', 'data-doc-pics-help': '' }, t.help);
    const box = h('section', { class: 'adm-doc-pics', 'aria-labelledby': 'doc-pics-h' });
    // 장 수는 쓸 수 있는 그림만 센다(열 수 없는 그림은 빼고)
    const sync = () => {
      const n = docPics.filter((p) => p.on).length;
      use.textContent = n ? t.useN(n) : t.use;
      if (n) note.textContent = '';
      const usable = docPics.filter((p) => !p.bad).length;
      title.textContent = t.title(usable);
      box.dataset.docPics = String(usable);
      use.disabled = usable === 0;
      all.hidden = photosOnly().length < 2;
      all.textContent = photosOnly().every((p) => p.on) ? t.allOff : t.all;
      empty.hidden = usable > 0;
      help.hidden = usable === 0;
      empty.textContent = usable ? '' : t.noneUsable(docPics.length);
    };
    const list = h('ul', { class: 'adm-doc-pics__list' });
    // 글자 중심 그림(AI 갈래 text): 사진 후보에서 기본으로 빼 접힌 칸에 둔다 — 펼쳐 고르면 사진으로도 넣을 수 있다(원장님 요구 2026-12-22)
    const textN = docPics.filter((p) => p.kind === 'text').length;
    const textList = h('ul', { class: 'adm-doc-pics__list' });
    const textFold = textN
      ? h(
          'details',
          { class: 'adm-doc-pics__text', 'data-doc-pics-text': String(textN) },
          h('summary', {}, t.textFold(textN)),
          h('p', { class: 'adm-help' }, t.textHelp),
          textList,
        )
      : null;
    docPics.forEach((p, i) => {
      if (!p.url) {
        try {
          p.url = URL.createObjectURL(p.file);
        } catch {
          // 썸네일만 못 볼 뿐
        }
      }
      const id = uid('docpic');
      const cb = h('input', { type: 'checkbox', id, class: 'adm-check__box', 'data-doc-pic': String(i) });
      cb.checked = p.on;
      cb.addEventListener('change', () => {
        p.on = cb.checked;
        sync();
      });
      const name = h('span', { class: 'adm-doc-pics__name' }, cb, ` ${t.alt} ${i + 1}`);
      const img = h('img', { src: p.url ?? '', alt: '' });
      const label = h('label', { for: id, class: 'adm-doc-pics__item' }, img, name);
      // 열 수 없는 그림(깨진 그림 등): 빈 썸네일 대신 빈 칸, 고르지 못하게 하고 그 까닭을 적는다(고른 뒤 "휴대폰 사진첩" 안내가 나오지 않게 — #292 채점 감점)
      const markBad = () => {
        if (cb.disabled) return;
        p.bad = true;
        p.on = false;
        cb.checked = false;
        cb.disabled = true;
        img.replaceWith(h('span', { class: 'adm-doc-pics__none', 'aria-hidden': 'true' }));
        label.append(h('span', { class: 'adm-doc-pics__bad', 'data-doc-pic-bad': '' }, t.bad));
        sync();
      };
      img.addEventListener('error', markBad, { once: true });
      if (p.kind === 'text') label.append(h('span', { class: 'adm-doc-pics__kind', 'data-doc-pic-kind': 'text' }, t.textBadge));
      (p.kind === 'text' ? textList : list).append(h('li', {}, label));
      if (p.bad || !p.url) markBad();
    });
    use.addEventListener('click', () => {
      const picked = docPics.filter((p) => p.on && !p.bad);
      if (!picked.length) {
        note.textContent = t.none;
        return;
      }
      if (!photos) return;
      docPics = docPics.filter((p) => !p.on);
      for (const p of picked) if (p.url) URL.revokeObjectURL(p.url);
      // AI 가 갈래를 알려 준 그림은 가리기 창에서 다시 묻지 않는다(모르는 그림만 "글로 옮기겠습니까, 사진으로 넣겠습니까?")
      for (const p of picked) sentPics.set(p.file, { ...p, url: null });
      photos.addFiles(picked.map((p) => p.file), { mask: true, kindKnown: picked.map((p) => p.kind !== null) });
      drawDocPics();
    });
    sync();
    box.append(title, empty, help, list, ...(textFold ? [textFold] : []), h('p', { class: 'adm-form__actions' }, all, use), note);
    return box;
  }

  /** AI 문장을 쓴 글의 운영실 원본(post_sources) 기록. 실패하면 오류 글자를 돌려준다. */
  async function writeSources(): Promise<string | null> {
    if (!ai.used || ai.sourcesSaved || !row) return null;
    // 새로 고침으로 보낸 요청을 잃었으면(보관본에 넣지 않음) 지금 주요 정보로 다시 만든다.
    // 메모는 기기에 보관하지 않으므로 서버 기록(ai_runs.memo_masked · 가린 뒤 글)에서 다시 읽고, 못 읽으면 "메모 기록 없음"을 남긴다
    let used: AiUsed = ai.used;
    let request = ai.usedRequest;
    if (ai.fromExtract && !request) {
      // 자료로 만든 글(W-H): 자료 기록(가린 원문 · 사실 조각)과 넣은 문장. 새로 고침으로 자료 원문을 잃었으면 그 사실만 남긴다
      const { error } = await ctx.supabase.from('post_sources').upsert(
        {
          post_id: row.id,
          input: { template: dbTemplate(state.template), extract: ext ?? { lost: true } },
          memo: null,
          ai_output: { run_id: used.run_id, run_ids: used.run_ids, title: used.title, summary: used.summary, body: used.body, passed: used.passed, hits: used.hits, from: 'extract' },
        },
        { onConflict: 'post_id' },
      );
      if (error) return errorText(error);
      ai.sourcesSaved = true;
      return null;
    }
    if (isLook()) {
      // 수업 살펴보기 · 학습노트: 넣은 글을 만든 요청(사진 주소 · 가린 칸 · 자료표 · 답). 새로 고침으로 잃었으면 지금 칸 값으로 다시 만들고 메모는 서버 기록에서
      let lr = look.used;
      if (!lr) {
        lr = buildLookRequest({ template: lookTpl(), center_id: state.center_id, post_id: row.id, step: 'first', templateData: state.templateData, photos: state.images.map((i) => i.url), memo: '' }).request;
        const memo = await serverMemo(ai.used.run_id);
        if (memo === null) used = { ...ai.used, memo_lost: true };
        else lr = { ...lr, memo };
      }
      const { error } = await ctx.supabase.from('post_sources').upsert(
        { post_id: row.id, input: { template: lr.template, data: lr.data, step: lr.step }, memo: lr.memo || null, ai_output: { run_id: used.run_id, run_ids: used.run_ids, title: used.title, summary: used.summary, body: used.body, passed: used.passed, hits: used.hits, ...(used.memo_lost ? { memo_lost: true } : {}) } },
        { onConflict: 'post_id' },
      );
      if (error) return errorText(error);
      ai.sourcesSaved = true;
      return null;
    }
    if (!request) {
      request = rebuildRequest();
      if (!request) return AI_TEXT.sourcesNoInput;
      const memo = await serverMemo(ai.used.run_id);
      if (memo === null) used = { ...ai.used, memo_lost: true };
      else request.memo = memo;
    }
    const record = sourcesRow(row.id, request, used);
    // 자료로 만든 글에 AI 문장을 다시 만들었으면 자료 기록을 지우지 않고 함께 둔다(W-H)
    if (ext) record.input = { ...(record.input as Record<string, unknown>), extract: ext };
    const { error } = await ctx.supabase.from('post_sources').upsert(record, { onConflict: 'post_id' });
    if (error) return errorText(error);
    ai.sourcesSaved = true;
    return null;
  }
  // 서버가 기록한 가린 뒤 메모 — 읽지 못하면 null(기록 없음 · 권한 · 연결 오류)
  async function serverMemo(id: number | null): Promise<string | null> {
    if (id === null) return null;
    const { data, error } = await ctx.supabase.from('ai_runs').select('memo_masked').eq('id', id).maybeSingle();
    if (error || !data) return null;
    const memo = (data as { memo_masked?: unknown }).memo_masked;
    return typeof memo === 'string' ? memo : '';
  }
  // 설명회도 AI 문장을 쓴 글이면 원본 기록을 남긴다(관리자 점검 1220 (가) 2 — 앞서는 자료로 만든 글만)
  const needsSources = (): boolean => ai.used !== null && !ai.sourcesSaved;
  const rebuildRequest = (): AiRequest | null => {
    const tpl = aiTpl();
    // 입시정보의 참고 자료는 화면 메모리에만 있어 새로 고침 뒤에는 빈 글로 다시 만든다(메모와 같은 원칙)
    return tpl ? aiRequest(tpl, '', '', noAnswers()).request : null;
  };
  /** 걸린 초안에서 지금 글에 그대로 남은 문장(통과한 문장 · 직접 쓴 글은 빈 목록) */
  const aiLeft = () => leftoverHits(ai.used, { title: state.title, summary: state.summary, body: state.body }, noteKeepText(tdata()));
  /** 걸린 초안을 넣은 글인가(확인 칸에 "걸렸던 문장" 줄을 보일지) */
  const aiWatched = (): boolean => ai.used !== null && !ai.used.passed && ai.used.hits.length > 0;

  // ── 3. 미리보기와 고치기(시안 op-4). 실제 글과 같은 그리기 코드(방문자 글 페이지 iframe). "다시 만들기"(AI)는 넣지 않는다.
  function drawPreview(): void {
    const scope = h('div', { class: 'adm-review' });
    const pane = previewPane(previewPost());
    let refresh: number | undefined;
    // 고친 뒤 0.4초 쉬면 다시 그린다. 다 그렸는지는 iframe 의 data-preview-drawn 신호(../editor/preview.ts)
    const redraw = () => {
      window.clearTimeout(refresh);
      refresh = window.setTimeout(() => redrawPreview(pane, previewPost()), 400);
    };
    const edit = (label: string, key: 'title' | 'summary', help: string | null, rows: number) => {
      const id = uid(key);
      const el =
        key === 'title'
          ? h('input', { id, type: 'text', class: 'adm-input', maxlength: 200, value: state.title, 'data-field': 'title' })
          : h('textarea', { id, class: 'adm-input adm-textarea adm-textarea--short', rows, maxlength: 300, 'data-field': key });
      if (el instanceof HTMLTextAreaElement) el.value = state[key];
      el.addEventListener('input', () => {
        state[key] = el.value;
        changed();
        redraw();
      });
      return field(label, id, el, help, key === 'title');
    };
    const def = tplDef(state.template as WTemplate);
    // 본문: 주요 정보 걸음과 같은 서식 버튼 조각. [사진]은 사진 칸이 있는 주요 정보 걸음으로 가서 고르기 창을 연다(다 올리면 본문 끝에 넣고 이 걸음으로 돌아온다).
    const bodyBox = bodyField({
      value: state.body,
      required: def.data === 'none',
      rows: 10,
      onEdit: () => {
        state.body = bodyBox.area.value;
        changed();
        redraw();
      },
      onPhoto: () => {
        go('info');
        returnTo = 'preview';
        pickPhoto();
      },
    });
    bodyBox.area.addEventListener('input', () => {
      state.body = bodyBox.area.value;
      changed();
      redraw();
    });
    // 소식지: 고칠 문장이 없다(제목 · 요약은 자료에서 만든다). 자료는 2걸음에서 고친다.
    const nlSide = () =>
      h(
        'div',
        { class: 'adm-review__side' },
        h(
          'section',
          { class: 'adm-section', 'aria-labelledby': 'write-edit', 'data-nl-preview-side': '' },
          h('h2', { class: 'adm-h2', id: 'write-edit' }, '소식지'),
          h('p', { class: 'adm-help adm-write-side-help' }, NL_TEXT.noAi),
          h(
            'dl',
            { class: 'adm-dl' },
            h('dt', {}, '제목'),
            h('dd', { 'data-nl-auto-title': '' }, state.title),
            h('dt', {}, '요약'),
            h('dd', { 'data-nl-auto-summary': '' }, state.summary),
          ),
          h('p', { class: 'adm-help' }, '제목 · 요약은 넣은 값에서 만듭니다.'),
          unsetHolidays()
            ? h('p', { class: 'adm-lock-note', 'data-nl-preview-unset': String(unsetHolidays()) }, `정상수업 · 휴원을 고르지 않은 공휴일 ${unsetHolidays()}일은 미리보기에 넣지 않았습니다. ${fixing() ? fixLabel() : ACTION_LABEL[isOwner ? 'publish' : 'request']} 전에 고르세요.`)
            : null,
          h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-goto': 'info', onclick: () => go('info') }, '주요 정보 고치기'),
        ),
      );
    const side = isNl() ? nlSide() : h(
      'div',
      { class: 'adm-review__side' },
      h(
        'section',
        { class: 'adm-section', 'aria-labelledby': 'write-edit' },
        h('h2', { class: 'adm-h2', id: 'write-edit' }, '글 고치기'),
        h('p', { class: 'adm-help adm-write-side-help' }, '여기서 고치면 미리보기에 바로 보입니다.'),
        edit('제목', 'title', null, 1),
        edit('요약', 'summary', '목록과 검색 결과 설명에 쓰입니다. 비우면 본문 앞부분을 씁니다.', 2),
        bodyBox.el,
        h(
          'p',
          { class: 'adm-help' },
          infoAt(
            def.data === 'class_open'
              ? '반 정보(표) · 사진은 2단계 주요 정보에서 고칩니다.'
              : isAdm()
                ? ADM_TEXT.previewHelp
                : state.template && isFactsTemplate(state.template)
                  ? '글 맨 위 상자 · 목록 · 사진은 2단계 주요 정보에서 고칩니다.'
                  : '사진은 2단계 주요 정보에서 고칩니다.',
          ),
        ),
        aiUndo
          ? h(
              'div',
              { class: 'adm-ai__direct', 'data-ai-undo': '' },
              // undoAi 가 되돌리는 것만 적는다: [참고]는 수업 살펴보기, 대표 사진은 사진을 읽어 만드는 틀(1221b G3)
              h('p', { class: 'adm-help' }, MAKE_TEXT.undoHelp(state.template === 'class_look' ? ' · [참고] · AI 가 고른 대표 사진' : isLook() ? ' · AI 가 고른 대표 사진' : '')),
              h('div', {}, h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-action': 'ai-undo', onclick: undoAi }, MAKE_TEXT.undo)),
            )
          : aiUndone
            ? h('p', { class: 'adm-help', 'data-ai-undone': '' }, MAKE_TEXT.undone)
            : null,
        h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-goto': 'info', onclick: () => go('info') }, '주요 정보 고치기'),
      ),
      isEv() ? eventSummary() : null,
    );
    // 수업 살펴보기: AI 가 쓴 [참고] 확인 칸(옆 칸 맨 위 — ../editor/look-concept.ts). 확인 · 풀기 · 빼기 · 글 고치기 · 카드만 빼기는 저장 자료를 바꾸고 미리보기를 다시 그린다
    const conceptBox =
      state.template === 'class_look'
        ? conceptCheckBox({
            templateData: state.templateData,
            onChange: (next, why) => {
              // 빼기는 뺀 값을 화면에 남겨 [빼기 되돌리기]로 되살린다(#176 채점 권고 2)
              if (why === 'drop') conceptUndo = (state.templateData as Record<string, unknown> | null)?.concept;
              state.templateData = next;
              changed();
              draw();
              // 고치기 · 카드 빼기는 확인 표시가 풀린다(다시 확인 — ../editor/look-concept.ts editConcept · dropCard)
              if (why === 'drop') toast(LOOK_CONCEPT_TEXT.dropped);
              else if (why === 'edit') toast(LOOK_CONCEPT_TEXT.edited);
              else if (why === 'card') toast(LOOK_CONCEPT_TEXT.cardDropped);
              root.querySelector<HTMLElement>(why === 'drop' ? '[data-concept-undo-btn]' : '[data-concept-ok]')?.focus();
            },
          })
        : null;
    if (conceptBox) side.prepend(conceptBox.el);
    else if (state.template === 'class_look' && conceptUndo !== undefined) {
      side.prepend(
        conceptUndoBox(() => {
          state.templateData = restoreConcept(state.templateData, conceptUndo);
          conceptUndo = undefined;
          changed();
          draw();
          toast(LOOK_CONCEPT_TEXT.restored);
          root.querySelector<HTMLElement>('[data-concept-ok]')?.focus();
        }),
      );
    }
    scope.append(h('div', { class: 'adm-write-main' }, pane ?? notice('미리보기를 보려면 센터를 먼저 고르세요.', 'error')), side);
    const wrap = h('div', { 'data-write-step': 'preview' }, scope);
    // [참고]를 확인하기 전이면 아래 [다음] 바로 위에 까닭(누르기 전에 안다)
    const conceptWait = state.template === 'class_look' && problems(false)?.field === 'concept';
    root.append(wrap);
    mountFooter(
      wrap,
      footer([
        btn('이전', 'prev', () => go(hasMake(state.template) ? 'make' : 'info')),
        ...(fixing() || asking() ? [] : [btn('임시저장', 'draft', () => void saveDraftToServer())]),
        btn('다음', 'next', () => {
          const p = problems(false);
          if (!p) return go('request');
          showProblem(p);
          // [참고] 확인 전: 확인 칸으로 데려간다(관리자 점검 ai-side-1221 G5 — 칸이 화면 위쪽에 있어 누른 뒤 무엇이 막혔는지 보이게)
          if (p.field === 'concept') fieldEl('concept')?.scrollIntoView({ block: 'center', behavior: 'instant' });
        }, true),
      ], isNl() ? '' : conceptWait ? MAKE_TEXT.conceptWait : '고친 문장은 확인 요청 때 같은 자동 검사를 다시 거칩니다.'),
    );
    // 입시정보: AI 가 쓴 이름 · 값 확인 + [문장에서 찾기](미리보기 iframe 에 밑줄 — 저장하지 않음, 1-F)
    if (isAdm() && ai.used?.allowed) {
      side.append(aiAllowedBox({ allowed: ai.used.allowed, where: 'preview', frame: () => pane?.querySelector<HTMLIFrameElement>('iframe[data-preview-frame]') ?? null }));
    }
    const stop = stopStep;
    stopStep = () => {
      stop?.();
      window.clearTimeout(refresh);
      delete window.__weizPostPreview;
    };
  }

  /**
   * 설명회·간담회 일정 값(미리보기 옆). 방문자와 같은 일시 · 장소 · 대상 상자는 미리보기 iframe 안에 그려진다(previewPost → post-event.ts).
   * 이 목록은 관리자만 보는 값(신청 마감 시각 · 정원)까지 함께 확인하는 곳이다.
   */
  function eventPreview(): { label: string; value: string }[] {
    const ev = evOut();
    const v = validateEventForm(ev, state.title).values;
    // 요일까지(날짜를 잘못 넣은 것을 여기서 알아보게 — 확인 대기 · 설명회 목록과 같은 꼴)
    const when = (iso: string | null | undefined) => (iso ? formatEventAt(iso) : '');
    const kind = isEventKind(ev.kind) ? ev.kind : 'briefing';
    return [
      { label: '종류', value: EVENT_KIND_LABEL[kind] ?? '' },
      { label: '일시', value: v ? `${when(v.event_at)}${ev.end ? ` – ${ev.end}` : ''}` : '' },
      // 비운 칸은 비웠다고 적는다 — 시작 시각만 보이면 정한 마감처럼 읽힌다(하루 따라가기 2026-12-25)
      { label: '신청 마감', value: v ? (v.apply_until ? when(v.apply_until) : DEADLINE_TEXT.empty(when(v.event_at))) : '' },
      { label: '장소', value: ev.location.trim() },
      { label: '대상', value: eventTargetText(ev) ?? '' },
      // 잠긴 동안은 "아니요"로도 적지 않는다(고른 값처럼 보이지 않게 — 줄을 뺀다)
      ...(targetLocked() ? [] : [{ label: '재원생 대상', value: ev.enrolled_only ? enrolledNoticeText(kind) : '아니요' }]),
      { label: '정원(관리자만)', value: ev.capacity.trim() },
    ];
  }
  function eventSummary(): HTMLElement {
    const dl = h('dl', { class: 'adm-dl', 'data-ev-summary': '' });
    for (const x of eventPreview()) dl.append(h('dt', {}, x.label), h('dd', {}, x.value || '—'));
    const topics = topicsOf(state.templateData).filter((t) => t.trim());
    return h(
      'section',
      { class: 'adm-section', 'aria-labelledby': 'write-ev' },
      h('h2', { class: 'adm-h2', id: 'write-ev' }, '일정'),
      dl,
      topics.length ? h('div', {}, h('p', { class: 'adm-help' }, '다루는 내용'), h('ul', { class: 'adm-check-hits' }, topics.map((t) => h('li', {}, t)))) : null,
      h('p', { class: 'adm-help' }, infoAt('일정 값은 2단계 주요 정보에서 고칩니다.')),
    );
  }

  // ── 4. 확인 요청(시안 op-5). 자동 검사 결과 → [확인 요청](원장님은 [공개]).
  function drawRequest(): void {
    const scope = h('div', { 'data-write-step': 'request' });
    root.append(scope);
    if (row && statusOf(row) !== 'draft' && (!(fixing() || asking()) || afterRequest)) return asking() ? drawAskDone(scope) : drawDone(scope);

    const report = h('div', { class: 'adm-section', 'data-write-check': 'loading' }, h('p', { class: 'adm-count', role: 'status' }, '검사하는 중…'));
    scope.append(
      h('section', { class: 'adm-section', 'aria-labelledby': 'write-check' }, h('h2', { class: 'adm-h2', id: 'write-check' }, '자동 검사'), report),
      h('section', { class: 'adm-section', 'aria-labelledby': 'write-sum' }, h('h2', { class: 'adm-h2', id: 'write-sum' }, fixing() ? '고칠 글' : asking() ? '수정 요청할 글' : isOwner ? '공개할 글' : '요청할 글'), summaryCard(false)),
    );
    if (!isOwner && !fixing() && !asking()) scope.prepend(h('p', { class: 'adm-intro', 'data-request-next': '' }, '[확인 요청]을 누르면 총괄 관리자에게 갑니다. 총괄 관리자가 공개해야 사이트에 보이고, 고칠 것이 있으면 사유와 함께 돌아옵니다.'));
    // 센터 관리자의 공개 짝: 수정 요청을 보내지 않고 내릴 수도 있다(지금처럼 짝 [내리기])
    if (asking()) {
      const manage = pairManage();
      if (manage) scope.append(manage);
    }
    // 입시정보: [공개] 직전에 같은 확인 상자 + 노란 표시가 있으면 확인 칸(누르지 않으면 공개하지 않음 — submit, 1-F)
    if (isAdm() && ai.used?.allowed) {
      scope.append(
        aiAllowedBox({
          allowed: ai.used.allowed,
          where: 'request',
          confirm: {
            checked: adm.refChecked,
            onChange: (v) => {
              adm.refChecked = v;
              if (v) root.querySelector<HTMLElement>('[data-post-error]')?.setAttribute('hidden', '');
            },
          },
        }),
      );
    }
    const final = fixing() ? 'fix-publish' : isOwner ? 'publish' : 'request';
    mountFooter(
      scope,
      footer([
        btn('이전', 'prev', () => go('preview')),
        ...(fixing() || asking() ? [] : [btn('임시저장', 'draft', () => void saveDraftToServer())]),
        // 원장님 공개 글(소식지 · 입시정보): 글쓰기 화면(posts.ts 공개 글 [내리기] [고쳐서 공개])과 같게 [내리기]. 설명회·간담회는 짝 칸(pairManage)에서 내린다
        ...(canUnpublish() ? [btn(ACTION_LABEL.unpublish, 'unpublish', () => void unpublish())] : []),
        asking()
          ? btn(ereq?.status === 'returned' ? EDIT_TEXT.resend : EDIT_TEXT.send, 'edit-request', () => void submit(), true)
          : btn(final === 'fix-publish' ? fixLabel() : ACTION_LABEL[final], final, () => void submit(), true),
      ]),
    );
    // 총괄이 여기서 공개할 때도(새 글 · 임시저장 · 확인 대기 글) 확인 대기 화면과 같은 사진 확인을 거친다(../review-ui.ts photoUnseen)
    photoSeen =
      photoSeenNeeded({ isOwner, masked: masked(), images: state.images, published: row && statusOf(row) === 'published' ? toImages(row.images) : null })
        ? photoReview({ images: state.images, template_data: tdata(), body: state.body, center_id: state.center_id, author_id: row?.author_id, requested_by: row?.requested_by, category: state.category })
        : null;
    if (photoSeen) scope.querySelector('[data-post-notes]')?.before(photoSeen.el);
    void runCheck().then(({ hits, p }) => drawReport(report, hits, p));
  }
  /** 사진 확인 칸(총괄이 공개할 때 — ../review-ui.ts photoSeenNeeded) */
  let photoSeen: ReturnType<typeof photoReview> = null;

  async function runCheck(): Promise<{ hits: CheckHit[]; p: Problem | null }> {
    // 설명회·간담회: 일정의 글자 칸(장소 · 대상)도 같은 자동 검사(일정 제목은 글 제목과 같은 값이라 한 번만 본다)
    const evFields = isEv() ? eventCheckTexts({ location: state.event.location, target: state.event.target }).filter((f) => f.label !== '일정 제목') : [];
    const fields = [...postCheckFields({ ...current(), template_data: tdata() }), ...evFields];
    // AI 칸 이름 물음에서 "이름이 아닙니다"로 답한 낱말은 이 글에서 다시 묻지 않는다(같은 답으로 기록)
    for (const w of ai.answers.notNames) names.set(w, true);
    names.confirm(ai.answers.names);
    // 본문 "## [참고]" 소제목은 [참고] 상자로 그리는 글(수업 살펴보기)에서만 대괄호 확인에서 뺀다
    const hits = [...publishCheck(fields, { allowPhones: await centerPhones(ctx.supabase), allowConceptHeading: conceptPost(current()) }), ...(await nameHits(fields, names, row?.id))];
    // 일정 날짜가 이미 지났으면 한 번 묻는다(연도를 잘못 고른 채 공개하는 실수). 공개 중인 일정의 날짜를 그대로 두면 묻지 않는다
    if (isEv()) hits.push(...pastEventHits(validateEventForm(evOut(), state.title).values as Record<string, unknown> | null, eventRow && statusOf(eventRow) === 'published' ? eventRow : null));
    return { hits, p: problems(true) };
  }

  function drawReport(report: HTMLElement, hits: CheckHit[], p: Problem | null): void {
    const month = isNl() ? nlMonth() : '';
    const tcheck = validateTemplate({ template: dbTemplate(state.template), template_data: tdata(), newsletter_month: month ? `${month}-01` : null });
    const redraw = () =>
      void runCheck().then((x) => {
        drawReport(report, x.hits, x.p);
        // 낱말에 모두 답했으면 단추 위 "사람 이름으로 보이는 낱말이 있어 …" 줄을 지운다(항목 10)
        clearNameBlocked(root.querySelector<HTMLElement>('[data-post-error]'), x.hits);
      });
    const fix = (x: CheckHit) => goNameFix(x.match, x.field);
    const items: HTMLElement[] = [checkList(hits, { names: nameUi(names, { postId: () => row?.id, redraw, fix, failed: (t) => fail(t) }) })];
    if (tcheck.kind === 'class_open' || tcheck.kind === 'newsletter') {
      const what = tcheck.kind === 'class_open' ? '반 목록' : '소식지 자료';
      items.push(
        h(
          'ul',
          { class: 'adm-progress adm-progress--more' },
          h(
            'li',
            { 'data-state': tcheck.ok ? 'done' : 'bad', 'data-check-kind': 'template' },
            h('span', { class: 'adm-progress__ic', 'aria-hidden': 'true' }, tcheck.ok ? '✓' : '!'),
            h(
              'div',
              {},
              h('p', { class: 'adm-progress__t' }, tcheck.ok ? `${what} 맞음` : `${what}에서 맞지 않는 곳 ${tcheck.problems.length}건`),
              tcheck.ok ? null : h('ul', { class: 'adm-check-hits' }, tcheck.problems.map((x) => h('li', { 'data-check-hit': '' }, lineOf(x)))),
            ),
          ),
        ),
      );
    }
    if (isEv()) {
      const g = templateGate({ template: dbTemplate(state.template), template_data: tdata() });
      items.push(
        h(
          'ul',
          { class: 'adm-progress adm-progress--more' },
          h(
            'li',
            { 'data-state': g.ok ? 'done' : 'bad', 'data-check-kind': 'template' },
            h('span', { class: 'adm-progress__ic', 'aria-hidden': 'true' }, g.ok ? '✓' : '!'),
            h(
              'div',
              {},
              h('p', { class: 'adm-progress__t' }, g.ok ? '다루는 내용 맞음' : `다루는 내용에서 맞지 않는 곳 ${g.problems.length}건`),
              g.ok ? null : h('ul', { class: 'adm-check-hits' }, g.problems.map((x) => h('li', { 'data-check-hit': '' }, problemLine(x)))),
            ),
          ),
        ),
      );
    }
    // AI 초안에서 걸렸던 문장(걸린 초안을 [직접 고쳐 쓰기]로 넣은 글만): 그대로 남았으면 요청 · 공개를 막는다
    const left = aiLeft();
    // 같은 문장에 여러 곳이 걸렸으면 문장을 한 줄로 모아 센다(PR #288 재채점 권고 1)
    const leftRows = leftGroups(left);
    if (aiWatched()) {
      items.push(
        h(
          'ul',
          { class: 'adm-progress adm-progress--more' },
          h(
            'li',
            { 'data-state': left.length ? 'bad' : 'done', 'data-check-kind': 'ai-left', 'data-ai-left-count': String(leftRows.length) },
            h('span', { class: 'adm-progress__ic', 'aria-hidden': 'true' }, left.length ? '!' : '✓'),
            h(
              'div',
              {},
              h('p', { class: 'adm-progress__t' }, left.length ? LEFT_TEXT.bad(leftRows.length) : LEFT_TEXT.ok),
              left.length ? h('ul', { class: 'adm-check-hits' }, leftRows.map((x) => h('li', { 'data-ai-left': x.rules.join(' ') }, x.line))) : null,
            ),
          ),
        ),
      );
    }
    if (p && p.field !== 'classes' && p.field !== 'newsletter' && p.field !== 'topics') items.push(h('p', { class: 'adm-form__error', 'data-write-problem': '' }, p.message));
    const blocked = hits.some(blocks) || p !== null || left.length > 0;
    report.dataset.writeCheck = blocked ? 'blocked' : hits.length ? 'confirm' : 'ok';
    report.replaceChildren(...items);
  }

  async function submit(): Promise<void> {
    const err = root.querySelector<HTMLElement>('[data-post-error]');
    if (err) err.hidden = true;
    if (isNl()) await checkExisting();
    const p = problems(true);
    if (p) return showProblem(p);
    setBusy(true);
    const { hits } = await runCheck();
    const report = root.querySelector<HTMLElement>('[data-write-check]');
    if (report) drawReport(report, hits, null);
    const action = fixing() ? 'fix-publish' : isOwner ? 'publish' : 'request';
    const label = fixing() ? fixLabel() : '';
    // 걸린 AI 초안의 문장이 그대로 남았으면 막는다(운영실 확인 요청 · 원장님 공개 · 고쳐서 공개 모두). 기록을 읽지 못했으면 다시 읽는다.
    // 대괄호 확인(한 번 더 누르면 진행)보다 먼저 본다 — 막는 검사를 넘긴 뒤에 확인을 묻는다.
    const act = label || ACTION_LABEL[action];
    if (aiLoadFailed && row) {
      const src = await loadAiSources(ctx.supabase, row.id);
      if (src.error) return fail(LEFT_TEXT.loadFailed(act, loadErrorText(src.error)));
      aiLoadFailed = false;
      if (src.used && !ai.used) {
        ai.used = src.used;
        ai.sourcesSaved = true;
      }
      if (report) drawReport(report, hits, null);
    }
    if (aiLeft().length) {
      fail(LEFT_TEXT.blocked(act));
      report?.scrollIntoView({ block: 'start' });
      return;
    }
    // 입시정보: 참고 자료에서만 찾은 값(노란 표시)이 있으면 확인 칸을 눌러야 공개한다(화면 확인 — 저장하지 않음, 입시정보 계획서 1-F)
    if (isAdm() && needsRefConfirm(ai.used?.allowed) && !adm.refChecked) {
      return fail(ALLOWED_TEXT.confirmFirst, root.querySelector<HTMLElement>('[data-allowed-confirm]'));
    }
    if (!gate.pass(hits)) {
      fail(asking() ? requestVerdictText(hits, isOwner).replace('확인 요청하지', '수정 요청을 보내지') : requestVerdictText(hits, isOwner));
      report?.scrollIntoView({ block: 'start' });
      return;
    }
    const unseen = photoUnseen(photoSeen, act);
    if (unseen) return fail(unseen.message, unseen.focus);
    // 센터 관리자의 공개 짝: 공개 글 · 일정은 그대로 두고 바뀐 칸만 수정 요청으로(묶음 ER)
    if (asking()) return sendEditRequest();
    // AI 문장을 쓴 글: 운영실은 임시저장 글에만 원본 기록을 쓸 수 있다(post_sources 정책) — 임시저장 → 기록 → 확인 요청
    if (needsSources() && !isOwner && (!row || statusOf(row) === 'draft')) {
      const first = await save('draft');
      if (!first) return;
      const srcErr = await writeSources();
      if (srcErr) {
        draw();
        fail(AI_TEXT.sourcesFailedRequest(srcErr));
        return;
      }
      setBusy(true);
    }
    // "이름이 아닙니다" 답: 운영실은 임시저장 글에만 기록할 수 있다 — 새 글이면 먼저 임시저장(답은 기록 실패여도 이 화면에서 지킨다)
    if (names.dirty() && !row && !(await save('draft'))) return;
    const nameErr = await names.save(row?.id);
    const saved = await save(action);
    if (!saved) return;
    // 원장님은 상태와 관계없이 쓸 수 있다(공개한 뒤 기록)
    const srcErr = await writeSources();
    afterRequest = true;
    const doneText = action === 'fix-publish' && wasPublished ? `${DONE_TEXT['fix-publish']} ${SAVED_FIX_TEXT}` : DONE_TEXT[action];
    // 확인 대기 화면의 [고쳐서 공개]로 왔으면 그 목록으로 돌아간다(글쓰기 화면과 같게).
    // 저장되지 않은 칸 · 기록 실패 알림이 있으면 옮기지 않고 이 화면에 남긴다(알림이 사라지지 않게 — 막음 #2)
    if (action === 'fix-publish' && params.get('from') === 'review' && !eventTargetLostWarning && !srcErr && !nameErr) {
      toast(doneText);
      location.assign('/admin/review/');
      return;
    }
    draw();
    focusDone();
    // 완료 화면 맨 위 상자가 같은 말을 하므로 떠 있는 알림(toast)은 띄우지 않는다 — 360 에서 상태 줄 · 요청한 글 제목을 가렸다(재작업 #94 8).
    // 화면 읽기 도구에는 걸음 알림 자리(한 번 만든 알림 영역)로 알린다.
    announcer.textContent = doneText;
    // 원본 기록 · "이름이 아닙니다" 답 기록 실패는 함께 알린다(항목 12 — 글쓰기 화면과 같은 안내)
    const notes = [
      srcErr ? AI_TEXT.sourcesFailed(srcErr) : '',
      nameErr ? NAME_TEXT.saveFailed(nameErr) : '',
      eventTargetLostWarning,
    ].filter(Boolean);
    eventTargetLostWarning = '';
    if (notes.length) {
      fail(notes.join(' '));
      toast(notes.join(' '), 'error');
    }
  }

  /**
   * 수정 요청 상자(걸음마다 맨 위). 센터 관리자: 공개 짝이면 "고친 내용은 수정 요청으로" 안내, 보낸 요청이 있으면 상태(수정 요청 중 · 돌려보냄과 사유) + [수정 요청 거두기].
   * 총괄 관리자: 열린 요청이 있으면 안내 + [수정 요청 보기](확인 대기 화면).
   */
  function editBox(): HTMLElement | null {
    if (!row || edit?.state !== 'on') return null;
    if (isOwner) {
      if (!ereq || ereq.status !== 'open') return null;
      return h(
        'div',
        { class: 'adm-return-box', role: 'note', 'data-edit-owner-note': '' },
        h('p', { class: 'adm-return-box__t' }, EDIT_TEXT.open),
        h('p', {}, EDIT_TEXT.ownerNote),
        h('a', { class: 'adm-btn adm-btn--small', href: `/admin/review/#edit-${row.id}`, 'data-edit-open': String(row.id) }, EDIT_TEXT.ownerOpen),
      );
    }
    if (!asking()) return null;
    if (!ereq) return h('div', { class: 'adm-return-box', role: 'note', 'data-edit-box': 'none' }, h('p', {}, EDIT_TEXT.managerNote));
    const returned = ereq.status === 'returned';
    const when = ereq.requested_at ? `요청 ${formatDateTime(ereq.requested_at)}` : '';
    return h(
      'div',
      { class: 'adm-return-box', role: 'note', 'data-edit-box': ereq.status },
      h('p', { class: 'adm-return-box__t' }, returned ? `수정 요청 ${EDIT_TEXT.returned}` : EDIT_TEXT.open, when ? h('span', { class: 'adm-help' }, ` · ${when}`) : null),
      returned && ereq.return_reason ? h('p', { 'data-edit-reason': '' }, `돌려보낸 사유: ${ereq.return_reason}`) : null,
      h('p', {}, returned ? EDIT_TEXT.returnedNote : EDIT_TEXT.openNote),
      // 요청에 일정 날짜 · 장소 변경이 있으면 반영 뒤 신청자 연락 안내(관리자 점검 1219 B-3)
      !returned && eventRow && ereq.event_values ? movedNote(ctx.supabase, String(eventRow.id ?? ''), movedFields(eventRow, ereq.event_values), MOVED_TEXT.manager) : null,
      h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-action': 'edit-withdraw', onclick: () => void withdrawRequest() }, EDIT_TEXT.withdraw),
    );
  }

  /** 센터 관리자의 공개 짝 [수정 요청 보내기]: 공개 글 · 일정과 다른 칸만 보낸다. 공개 글의 파일은 그대로(반영할 때 총괄 쪽이 정리) */
  async function sendEditRequest(): Promise<void> {
    if (!row || !eventRow) return;
    const checked = validateEventForm(evOut(), state.title);
    if (!checked.values) return fail(checked.problems[0]?.message ?? '일정 칸을 확인하세요.', fieldEl(checked.problems[0]?.field));
    const post = postPayload({
      type: 'notice',
      center_id: (row.center_id as string | null) ?? null,
      category: state.category,
      title: state.title,
      summary: state.summary,
      body: state.body,
      cover: state.cover,
      images: state.images,
      files: state.files,
      pinned: state.pinned,
      consent: false,
      needsConsent: false,
      status: 'published',
      template_data: tdata(),
    });
    const pv = postChanges(row, post);
    const evAll = eventPayload(checked.values, null);
    // 대상 학년 · 재원생 대상 칸이 없는 DB(묶음 ET 전)에서는 두 칸을 보내지 않는다(그 칸은 지금 화면에서도 잠겨 있다)
    if (targetLocked()) {
      delete evAll.target_grades;
      delete evAll.enrolled_only;
    }
    const ev = eventChanges(eventRow, evAll);
    if (!Object.keys(pv).length && !Object.keys(ev).length) return fail(EDIT_TEXT.noChange);
    holdFields(root, true);
    const res = await submitEditRequest(ctx.supabase, row, pv, Object.keys(ev).length ? ev : null, ereq);
    if (res.error) {
      storeNow();
      // 보관이 된 때만 "이 기기에 남아 있습니다"(못 했으면 화면에만 있다고 — 거짓 안내 없게, 막는 문제 4)
      const kept = !storeFailed && loadDraft(keyNow()) !== null;
      return fail(failKeptText(errorText(res.error), kept));
    }
    const prev = ereq ? mediaOf(withRequest(row, ereq)) : null;
    forgetRemoved();
    for (const url of mediaAfterSubmit(original, prev, { cover: state.cover, images: state.images, files: state.files }, fresh)) await removeMedia(ctx.supabase, url);
    fresh.clear();
    window.clearTimeout(timer);
    clearDraft(keyNow());
    dirty = false;
    unsaved = false;
    resumed = null;
    const again = await loadEditRequest(ctx.supabase, row.id);
    if (again.state === 'on') {
      edit = again;
      ereq = again.req;
    }
    afterRequest = true;
    autosaveText = '';
    draw();
    focusDone();
    announcer.textContent = EDIT_TEXT.sent;
  }

  /** 요청 · 공개 뒤: 누른 단추가 사라져 초점이 문서 처음으로 돌아가던 것 — 완료 상자 제목으로 옮긴다(자판 · 화면 읽기 도구, 관리자 걷기 1226) */
  function focusDone(): void {
    const t = root.querySelector<HTMLElement>('[data-write-done] .adm-done-box__t');
    if (!t) return;
    t.tabIndex = -1;
    t.focus();
  }

  /** [수정 요청 거두기]: 요청 줄을 지우고 요청에만 있던 파일을 지운 뒤 공개 글 값으로 다시 연다 */
  async function withdrawRequest(): Promise<void> {
    if (!row || !ereq) return;
    if (!window.confirm(EDIT_TEXT.withdrawConfirm)) return;
    setBusy(true);
    const err = await withdrawEditRequest(ctx.supabase, ereq);
    if (err) return fail(errorText(err));
    const live = new Set([original.cover, ...original.images.map((i) => i.url), ...original.files.map((f) => f.url)]);
    for (const url of [...mediaAfterWithdraw(original, mediaOf(withRequest(row, ereq))), ...[...fresh].filter((u) => !live.has(u))]) await removeMedia(ctx.supabase, url);
    fresh.clear();
    window.clearTimeout(timer);
    clearDraft(keyNow());
    ereq = null;
    state = fromRow(row);
    dirty = false;
    unsaved = false;
    resumed = null;
    afterRequest = false;
    setBusy(false);
    toast(EDIT_TEXT.withdrawn);
    go('info');
  }

  /** 수정 요청을 보낸 뒤: 상태 안내 + 요청한 글 + [내리기](짝) + 목록으로 */
  function drawAskDone(scope: HTMLElement): void {
    scope.append(
      statusLine(),
      h(
        'div',
        { class: 'adm-done-box', role: 'status', 'data-write-done': 'edit-request' },
        h('p', { class: 'adm-done-box__t' }, '수정 요청을 보냈습니다'),
        h('p', {}, EDIT_TEXT.openNote),
        // 보낸 바로 그 화면에서 알린다 — 앞서는 글을 다시 열어야만 보였다(하루 따라가기 2026-12-25)
        eventRow && ereq?.event_values ? movedNote(ctx.supabase, String(eventRow.id ?? ''), movedFields(eventRow, ereq.event_values), MOVED_TEXT.manager) : null,
        ereq ? h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-action': 'edit-withdraw', onclick: () => void withdrawRequest() }, EDIT_TEXT.withdraw) : null,
      ),
      h('section', { class: 'adm-section', 'aria-labelledby': 'write-sum' }, h('h2', { class: 'adm-h2', id: 'write-sum' }, '수정 요청한 글'), summaryCard(false)),
    );
    const manage = pairManage();
    if (manage) scope.append(manage);
    mountFooter(
      scope,
      footer([
        h('a', { class: 'adm-btn', href: listHref(), 'data-action': 'list' }, fromEvents() ? EVENTS_LIST_LABEL : `${POST_TYPE_LABEL[typeOf()]} 목록으로`),
        btn('더 고치기', 'edit-more', () => {
          afterRequest = false;
          go('info');
        }, true),
      ]),
    );
  }

  // ── 요청 뒤(시안 op-5): 상태 안내 + 목록으로 · 새 글 만들기
  function drawDone(scope: HTMLElement): void {
    const st = statusOf(row);
    const published = st === 'published';
    const type = typeOf();
    const savedFix = afterRequest && wasPublished;
    // 상태 줄(상태 · 마지막으로 고친 때): 다른 걸음과 같은 자리 — 고쳐서 공개 · 확인 요청 뒤 서버가 돌려준 시각으로 바로 바뀐다
    scope.append(statusLine());
    if (afterRequest) {
      scope.append(
        h(
          'div',
          { class: 'adm-done-box', role: 'status', 'data-write-done': st },
          h('p', { class: 'adm-done-box__t' }, published ? (savedFix ? '고쳐서 공개했습니다' : '공개했습니다') : '총괄 관리자에게 확인을 요청했습니다'),
          h(
            'p',
            {},
            published
              ? savedFix
                ? SAVED_FIX_TEXT
                : SITE_TEXT.now
              : isEv()
                ? `총괄 관리자가 공개하면 안내 글은 홈페이지 ${POST_TYPE_LABEL[type]}에, 일정은 설명회·간담회·행사 일정 목록에 함께 올라갑니다. 돌려보내면 사유와 함께 둘 다 임시저장으로 돌아옵니다.`
                : `총괄 관리자가 공개하면 홈페이지 ${POST_TYPE_LABEL[type]}에 올라갑니다. 돌려보내면 사유와 함께 이 글이 임시저장으로 돌아옵니다.`,
          ),
          // 방금 공개한 글이 방문자에게 어떻게 보이는지 바로(글 목록 카드의 단추와 같은 이름 · 주소)
          published && row ? h('a', { class: 'adm-btn adm-btn--small', href: postPath({ id: row.id, type, center_id: (row.center_id as string | null) ?? null }), target: '_blank', rel: 'noopener', 'data-action': 'view-site' }, '사이트에서 보기') : null,
        ),
      );
    }
    if (!published) {
      const s = (v: unknown) => (typeof v === 'string' && v ? formatDateTime(v) : '');
      scope.append(
        h(
          'section',
          { class: 'adm-section', 'aria-labelledby': 'write-st' },
          h('h2', { class: 'adm-h2', id: 'write-st' }, '이 글의 상태'),
          h(
            'ol',
            { class: 'adm-progress adm-progress--steps', 'data-write-status': st },
            stateItem('done', '✓', '임시저장', s(row?.created_at)),
            stateItem('now', '2', STATUS_LABEL.pending, `${s(row?.requested_at) ? `${s(row?.requested_at)} 요청 · ` : ''}이 동안에는 고칠 수 없습니다`, true),
            stateItem('todo', '3', '공개', '총괄 관리자만 공개할 수 있습니다'),
          ),
        ),
      );
    }
    scope.append(
      h('section', { class: 'adm-section', 'aria-labelledby': 'write-sum' }, h('h2', { class: 'adm-h2', id: 'write-sum' }, published ? '공개한 글' : '요청한 글'), summaryCard(!published)),
    );
    // 설명회·간담회: 공개 짝의 [내리기] · 원장님 [지우기](짝 함수). 마감은 설명회 화면에서.
    if (isEv()) {
      const manage = pairManage();
      if (manage) scope.append(manage);
      if (published && !isOwner) {
        // 통합(5개 센터) 짝은 운영실이 내리기 · 마감도 못 한다(RLS can_manage(null)) — 사실대로 다른 안내
        const note = (row?.center_id ?? null) === null ? RULE_TEXT.eventCommonLocked : RULE_TEXT.eventPublishedLocked;
        scope.append(h('p', { class: 'adm-lock-note', role: 'note', 'data-lock-note': '' }, note));
      }
    }
    mountFooter(
      scope,
      footer([
        h('a', { class: 'adm-btn', href: listHref(), 'data-action': 'list' }, fromEvents() ? EVENTS_LIST_LABEL : `${POST_TYPE_LABEL[type]} 목록으로`),
        h('a', { class: 'adm-btn adm-btn--primary', href: fromEvents() ? EVENTS_NEW_HREF : `/admin/write/?from=${type}`, 'data-action': 'new' }, fromEvents() ? '새 설명회·간담회·행사 만들기' : '새 글 만들기'),
      ]),
    );
  }

  function stateItem(kind: 'done' | 'now' | 'todo', ic: string, title: string, desc: string, now = false): HTMLElement {
    return h(
      'li',
      { 'data-state': kind },
      h('span', { class: 'adm-progress__ic', 'aria-hidden': 'true' }, ic),
      h('div', {}, h('p', { class: 'adm-progress__t' }, title, now ? h('span', { class: 'sr-only' }, ' (지금)') : null), desc ? h('p', { class: 'adm-help' }, desc) : null),
    );
  }

  function summaryCard(withCancel: boolean): HTMLElement {
    const t = state.template ? tplDef(state.template) : null;
    const st = statusOf(row);
    const meta = [POST_TYPE_LABEL[typeOf()], state.category || t?.categoryLabel, typeOf() === 'admission' ? '' : state.center_id ? ctx.centerName(state.center_id) : '통합'].filter(Boolean).join(' · ');
    return h(
      'div',
      { class: 'adm-card', 'data-write-card': '' },
      h('p', { class: 'adm-badges' }, statusBadge(st, row ? undefined : '새 글'), t ? h('span', { class: 'adm-badge' }, t.label) : null),
      h('p', { class: 'adm-card__title' }, state.title.trim() || '(제목 없음)'),
      h('p', { class: 'adm-card__meta' }, meta),
      withCancel && st === 'pending'
        ? h('div', { class: 'adm-card__actions' }, h('button', { type: 'button', class: 'adm-btn', 'data-action': 'cancel', onclick: () => void cancel() }, ACTION_LABEL.cancel))
        : null,
    );
  }

  // ── 서버 저장(글쓰기 화면과 같은 값 · 같은 조건)
  async function saveDraftToServer(): Promise<void> {
    if (photos) {
      state.images = photos.images();
      state.checks = photos.checks();
    }
    if (classes) state.templateData = { ...classes.data() };
    // 달과 일정의 달이 어긋난 소식지(12월 소식지 · 일정은 모두 2월)는 저장하기 전에 한 번 묻는다. 답하면 이 함수를 다시 부른다
    if (isNl() && nlMonth() && monthMismatch(nlFrom(state.templateData).events.map((e) => e.start), nlMonth())) {
      if (step !== 'info') go('info');
      if (nl?.askMonth(() => void saveDraftToServer())) return;
    }
    if (isNl()) await checkExisting();
    const p = problems(false, true);
    if (p) return showProblem(p);
    if (photoBusy()) return fail('사진을 올리는 중입니다. 다 올라간 뒤 다시 누르세요.');
    setBusy(true);
    const saved = await save('draft');
    if (!saved) return;
    // 이름으로 정해진 낱말의 값 · "이름이 아닙니다" 답: 다시 열어도 막고 다시 묻지 않게
    const nameErr = names.dirty() ? await names.save(row?.id) : null;
    const srcErr = await writeSources();
    const lostMsg = eventTargetLostWarning;
    eventTargetLostWarning = '';
    if (lostMsg) {
      toast(lostMsg, 'error');
      draw();
      fail(lostMsg);
    } else {
      toast(DONE_TEXT.draft);
      draw();
    }
    if (srcErr) fail(AI_TEXT.sourcesFailed(srcErr));
    else if (nameErr) fail(NAME_TEXT.saveFailed(nameErr));
  }

  async function save(action: 'draft' | 'request' | 'publish' | 'fix-publish'): Promise<Row | null> {
    // 준비 중 틀은 어느 길로 와도 저장하지 않는다(W1 — problems 와 같은 함수)
    const soon = templateBlockText(dbTemplate(state.template));
    if (soon) {
      fail(soon);
      return null;
    }
    // 저장이 도는 동안 칸을 잠근다 — 푸는 곳은 setBusy(false)(실패) · draw(새로 그림)
    holdFields(root, true);
    if (isEv()) return saveEvent(action);
    const type = typeOf();
    syncCategory();
    const needs = needsConsent(state.category);
    autoFields();
    const month = isNl() ? nlMonth() : '';
    const payload = {
      ...postPayload({
        type,
        center_id: state.center_id,
        category: state.category,
        title: state.title,
        summary: state.summary,
        body: state.body,
        cover: state.cover,
        images: state.images,
        files: state.files,
        pinned: state.pinned,
        consent: state.consent,
        needsConsent: needs,
        status: nextStatus(action) ?? 'draft',
        template_data: tdata(),
      }),
      // 소식지의 달(그 달 1일, DB 제약 posts_newsletter_check · 유일 색인 posts_newsletter_month_uq). 소식지가 아닌 글에는 보내지 않는다.
      ...(month ? { newsletter_month: `${month}-01` } : {}),
    };
    // 틀은 새 글에서만 보낸다(고칠 때 template 칸을 보내지 않아 트리거 posts_template_lock 과 어긋나지 않는다).
    const result = row ? await updatePostIfSame(ctx.supabase, row, payload) : await insertPost(ctx.supabase, { uid: ctx.admin.id, key: keyNow() }, { ...payload, template: dbTemplate(state.template) });
    if (result.error) {
      storeNow();
      // 같은 센터 · 같은 달 소식지(유일 색인): 그 사이 다른 곳에서 만들었다. DB 오류 문구 대신 그 글을 여는 안내를 보인다.
      if (result.error.code === '23505' && isNl()) {
        if (step !== 'info') go('info');
        await checkExisting();
        fail(`${EXISTS_TEXT(month)} 쓰던 내용은 이 기기에 남아 있습니다.`, nl?.monthSelect);
        return null;
      }
      fail(`${errorText(result.error)} 쓰던 내용은 이 기기에 남아 있습니다.`);
      return null;
    }
    return afterSave(result.data as Row);
  }

  /** 서버 저장 뒤 공통: 빠진 파일 정리 · 기기 보관본 지움 · 서버 값으로 다시 채움 */
  async function afterSave(saved: Row): Promise<Row> {
    forgetRemoved();
    await cleanupMedia(ctx.supabase, original, state, fresh);
    fresh.clear();
    window.clearTimeout(timer);
    clearDraft(keyNow());
    if (!row) clearDraft(writeKey(ctx.admin.id));
    row = saved;
    clearDraft(keyNow());
    hideScope();
    dirty = false;
    unsaved = false;
    resumed = null;
    autosaveText = '';
    state = fromRow(saved);
    original = { cover: state.cover, images: state.images, files: state.files };
    history.replaceState(null, '', `/admin/write/?id=${saved.id}${fromQuery()}${isMisc(state.template) ? '&misc=1' : ''}`);
    return saved;
  }

  /** 바로 앞 짝 고치기 요청이 서버에 닿지 못한 채(응답 없음) 끝났는지 */
  let pairLost = false;

  /** 글 · 일정 두 줄을 다시 읽는다(짝 함수 뒤 — 두 줄의 updated_at 이 바뀐다) */
  async function reloadPair(id: number): Promise<{ post: Row; event: Record<string, unknown> } | null> {
    const p = await ctx.supabase.from('posts').select('*').eq('id', id).maybeSingle();
    if (p.error || !p.data) return null;
    const e = await loadEvent(ctx.supabase, (p.data as Row).event_id);
    if (e.error || !e.data) return null;
    return { post: p.data as Row, event: e.data };
  }

  /**
   * 설명회·간담회 저장(../event-pair.ts). 새 짝: event_notice_create(상태까지 한 번에). 저장된 짝: event_notice_update(두 줄의 내용 + 상태를
   * 한 거래로, 두 줄의 읽은 updated_at 조건). 실패하면 두 줄 모두 그대로다(일정만 · 글만 바뀌는 길이 없다). 성공하면 두 줄을 다시 읽는다.
   */
  async function saveEvent(action: 'draft' | 'request' | 'publish' | 'fix-publish'): Promise<Row | null> {
    const next = nextStatus(action) ?? 'draft';
    const checked = validateEventForm(evOut(), state.title);
    if (!checked.values) {
      fail(checked.problems[0]?.message ?? '일정 칸을 확인하세요.', fieldEl(checked.problems[0]?.field));
      return null;
    }
    const common = { common: (row ? (row.center_id ?? null) : state.center_id) === null, isOwner };
    const post = {
      ...postPayload({
        type: 'notice',
        center_id: row ? ((row.center_id as string | null) ?? null) : state.center_id,
        category: state.category,
        title: state.title,
        summary: state.summary,
        body: state.body,
        cover: state.cover,
        images: state.images,
        files: state.files,
        pinned: state.pinned,
        consent: false,
        needsConsent: false,
        status: row ? statusOf(row) : next,
        template_data: tdata(),
      }),
    };
    if (!row) {
      const ev = eventPayload(checked.values, state.center_id);
      const created = await createPair(ctx.supabase, ev, post, next, { uid: ctx.admin.id, key: keyNow() });
      if (created.error || created.id === null) {
        storeNow();
        fail(`${pairErrorText(created.error, common)} 쓰던 내용은 이 기기에 남아 있습니다.`);
        return null;
      }
      const again = await reloadPair(created.id);
      if (!again) {
        // 만들기는 끝났다: 같은 글을 두 번 만들지 않게 보관본을 지우고 그 글 주소로 연다
        clearDraft(writeKey(ctx.admin.id));
        dirty = false;
        location.assign(`/admin/write/?id=${created.id}${fromQuery()}`);
        return null;
      }
      eventRow = again.event;
      // 답을 잃은 앞 요청이 만들어 둔 짝인데 그 뒤 칸을 고쳤으면: 새로 만들지 않고 그 짝을 고친다
      if (created.found && !samePair(again, ev, post, next)) {
        clearDraft(writeKey(ctx.admin.id));
        row = again.post;
        history.replaceState(null, '', `/admin/write/?id=${row.id}${fromQuery()}`);
        return saveEvent(action);
      }
      const missingCols = !hasEventTargetCols(again.event);
      if (missingCols) eventCols = 'no';
      eventTargetLostWarning =
        missingCols && (checked.values.target_grades.length > 0 || checked.values.enrolled_only) ? EVENT_TARGET_LOST_MSG : '';
      return afterSave(again.post);
    }
    // 저장된 짝: 일정 칸 + 안내 글 칸 + 상태를 event_notice_update 한 번(한 거래). 실패하면 두 줄 모두 그대로다.
    // 상태: 확인 요청(pending) · 공개(published)로 바뀔 때만 보낸다. 임시저장은 상태 그대로(null — 지금 상태를 바꾸지 않던 동작과 같다).
    // 센터는 보내지 않는다(함수도 센터를 바꾸지 않는다).
    const from = statusOf(row);
    const to = next !== from && next !== 'draft' ? next : null;
    const err = await updatePair(ctx.supabase, row, eventRow ?? {}, eventPayload(checked.values, null), post, to);
    if (err) {
      storeNow();
      // 응답을 잃은 요청 뒤의 충돌은 이 기기의 앞 요청이 저장된 것일 수 있다(pairUpdateErrorText afterLost)
      const afterLost = pairLost;
      pairLost = isLostRequest(err);
      fail(`${pairUpdateErrorText(err, { ...common, afterLost })} 쓰던 내용은 이 기기에 남아 있습니다.`);
      return null;
    }
    pairLost = false;
    const again = await reloadPair(row.id);
    if (!again) {
      fail('저장했지만 다시 읽지 못했습니다. 목록에서 다시 여세요.');
      return null;
    }
    const filled = eventRow?.is_closed === false && again.event.is_closed === true && again.event.closed_reason === 'full';
    eventRow = again.event;
    const missingCols = !hasEventTargetCols(again.event);
    if (missingCols) eventCols = 'no';
    eventTargetLostWarning =
      [missingCols && (checked.values.target_grades.length > 0 || checked.values.enrolled_only) ? EVENT_TARGET_LOST_MSG : '', filled ? PAIR_TEXT.filled : ''].filter(Boolean).join(' ');
    return afterSave(again.post);
  }

  /** 짝 상태만 바꾸기(요청 취소 · 내리기) — event_notice_set_status */
  async function pairStatus(action: 'cancel' | 'unpublish'): Promise<void> {
    if (!row || !eventRow) return;
    if (action === 'unpublish' && !window.confirm(UNPUBLISH_CONFIRM.pair)) return;
    setBusy(true);
    const err = await setPairStatus(ctx.supabase, row, eventRow, action);
    const again = await reloadPair(row.id);
    if (err) {
      if (again) {
        row = again.post;
        eventRow = again.event;
      }
      return fail(pairErrorText(err, { common: (row.center_id ?? null) === null, isOwner }));
    }
    if (!again) return fail('바꿨지만 다시 읽지 못했습니다. 목록에서 다시 여세요.');
    row = again.post;
    eventRow = again.event;
    state = fromRow(row);
    afterRequest = false;
    clearDraft(keyNow());
    toast(DONE_TEXT[action]);
    go('info');
  }

  /** 짝 지우기(원장님) — event_notice_delete. 신청이 있으면 DB 가 거절한다(내리기를 쓴다). */
  async function removePair(): Promise<void> {
    if (!row || !isOwner) return;
    if (!window.confirm('이 안내 글과 일정을 함께 지울까요? 되돌릴 수 없습니다.')) return;
    setBusy(true);
    const err = await deletePair(ctx.supabase, row.id);
    if (err) return fail(pairErrorText(err, { common: (row.center_id ?? null) === null, isOwner }));
    window.clearTimeout(timer);
    dirty = false;
    clearDraft(keyNow());
    const all = new Set([original.cover, ...original.images.map((i) => i.url), ...original.files.map((f) => f.url), ...fresh]);
    for (const url of all) if (url) await removeMedia(ctx.supabase, url);
    toast(DONE_TEXT.delete);
    location.assign(listHref());
  }

  /** 원장님이 공개 글을 내린다(임시저장으로, 글쓰기 화면 posts.ts 의 [내리기]와 같은 요청 — 상태만 바꾼다. 고친 내용은 저장하지 않는다) */
  async function unpublish(): Promise<void> {
    if (!row || !canUnpublish()) return;
    if (!window.confirm(`${UNPUBLISH_CONFIRM.post} 이 화면에서 고친 내용은 저장하지 않습니다.`)) return;
    setBusy(true);
    const result = await updatePostIfSame(ctx.supabase, row, statusPayload('unpublish'));
    if (result.error) return fail(errorText(result.error));
    row = result.data as Row;
    state = fromRow(row);
    dirty = false;
    clearDraft(keyNow());
    afterRequest = false;
    toast(DONE_TEXT.unpublish);
    go('info');
  }

  async function cancel(): Promise<void> {
    if (!row) return;
    if (isEv()) return pairStatus('cancel');
    setBusy(true);
    const result = await updatePostIfSame(ctx.supabase, row, statusPayload('cancel'));
    if (result.error) return fail(errorText(result.error));
    row = result.data as Row;
    state = fromRow(row);
    afterRequest = false;
    toast(DONE_TEXT.cancel);
    go('info');
  }

  aiOff = (await aiSwitch) === false;
  // 대상 학년 · 재원생 대상 칸 확인(막음 #1): 설명회 화면이면 첫 그리기 전에 기다린다(11초 · 실패면 잠금).
  // 틀 고르기부터 여는 새 글은 기다리지 않고, 답이 오면 그때 설명회 칸을 다시 그린다(그동안은 잠금)
  if (colsProbe && isEv()) {
    root.append(h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…'));
    settleEventCols(await colsProbe);
    root.replaceChildren();
  } else if (colsProbe) {
    void colsProbe.then((ok) => {
      settleEventCols(ok);
      if (isEv() && step === 'info') draw();
    });
  } else if (eventCols === 'no') dropEventTarget();
  draw();
  // 확인 대기 [이름입니다 · 고치러 가기]로 열었으면: 주요 정보 걸음의 그 칸으로 초점 + 칸 아래 안내(자동 검사 줄의 고치러 가기와 같음)
  const nameFix = row ? readNameFix(location.search) : null;
  if (nameFix) goNameFix(nameFix.word, nameFix.field);
  // 자료로 만들기에서 넘어온 글: 바로 이 기기에 보관한다(새로 고침해도 칸 · 문장은 남는다. 자료 원문은 넣지 않는다 — collect)
  if (handoff) storeNow();
  if (row && statusOf(row) === 'pending' && !isOwner) {
    // 운영실이 확인 대기 글을 열었다: 상태 안내만(고칠 수 없음 — 요청 취소하고 고치기)
    root.querySelector('[data-write-step]')?.prepend(h('p', { class: 'adm-lock-note', role: 'note' }, RULE_TEXT.pendingLocked));
  }
}

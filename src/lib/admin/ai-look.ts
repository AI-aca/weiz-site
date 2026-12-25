/**
 * 수업 살펴보기(class_look) AI 호출부 — 화면 P5(수업 살펴보기 계획서 Kc7Lq2Wx9Tn4Rb8 4 · 6절). 서버 약속은 supabase/functions/ai-write/handler.ts
 * 머리말 "수업 살펴보기" 표 하나만 본다. 다른 틀(학급개설안내 · 입시정보)의 호출부 ./ai-write.ts 는 그대로 두고 실패 읽기 · 이름 가리기만 같이 쓴다.
 *
 * - 요청: step first(사진 + 메모) → (물음이 오면) answers(답 · 자료표, 글자만) → again(고칠 점, 글자만). 사진은 주소만(posts.images 차례 그대로) —
 *   서버가 그 글의 가림 기록(photo_checks)과 대조한 뒤 읽는다. 화면은 부르기 전에 글을 저장해 가림 기록을 서버에 둔다(look-make 쪽).
 * - 가리기: 어떤 수업 · 한 일 · 메모 · 고칠 점 · 물음 답을 ../ai-guard.ts maskInput 으로 가린 뒤 보낸다(서버도 다시 가린다).
 *   사람 이름 의심은 보내기 전에 묻는다(이름 물음 상자 ../ai-ask.ts — 다른 틀과 같은 답 NameAnswers).
 * - 응답 읽기: questions · draft(통과) · draft(이름 물음) · draft(불합격) · 입력 이름 확인 · 실패. 약속 모양이 아니면 error(문장을 지어 채우지 않는다).
 *   class_look 을 모르는 옛 서버 · 꺼진 스위치는 ./ai-write.ts readResponse 의 실패(off · input · error …)로 읽힌다 — 화면은 [직접 쓰기로 계속].
 * - 물음 답(LookPick)은 화면 메모리에만 둔다(메모와 같은 원칙). 같은 물음 글이 다시 오면 앞서 고른 답을 채운다(rememberPicks).
 * - 프롬프트(지시 글)는 이 파일에 없다(서버 함수에만 — check 규칙 ai-prompt-marker).
 * - 학습노트 및 우수일기(study_note — 관리자 점검 1220 (가) 1)도 같은 길이다. 요청 data 는 { strength(좋은 점), subject, unit(단원), practice[], photos, facts?, answers? }
 *   이고 사진은 1~6장(STUDY_NOTE_AI), [참고] 개념 상자는 없다. 문구는 NOTE_TEXT(같은 열쇠는 LOOK_TEXT 를 쓴다).
 * - 센터 이모저모(center_misc — 원장님 요구 2026-12-16)도 같은 길이다. 화면 칸은 "AI 에게 전할 말" 하나 — 첫 줄(60자까지)이 data.line(어떤 일이었는지),
 *   나머지 줄이 memo 로 간다(splitMiscMemo). 사진은 1~8장(CENTER_MISC_AI), [참고]는 없다. 문구는 MISC_TEXT. 화면 재검사(noteRecheck)는 학습노트와 같다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { sendAi } from './ai-gate.ts';
import { euroRo } from '../josa.ts';
import { AI_INPUT_LIMITS, CLASS_LOOK_LIMITS, maskInput } from '../ai-guard.ts';
import { AI_FUNCTION, AI_WAIT_MS, MAKE_TEXT, maskMemo, noAnswers, readResponse, type AiResult, type AskItem, type NameAnswers } from './ai-write.ts';
import { imageGroupRef, placedRefs, remapImageRefs } from './editor/format.ts';
import { NOTE_RULE_WHY, noteRuleHits } from './note-rules.ts';

type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

export type LookStep = 'first' | 'answers' | 'again';
/** 사진을 읽어 글을 만드는 틀(서버 look-request.ts LOOK_TEMPLATES 와 같은 값) */
export type LookTemplate = 'class_look' | 'study_note' | 'center_misc';
export const isLookTemplate = (t: unknown): t is LookTemplate => t === 'class_look' || t === 'study_note' || t === 'center_misc';
/** 학습노트 AI 사진 수 · 입력 상한(서버 look-request.ts STUDY_NOTE_LIMITS · NOTE_INPUT 과 같은 값) */
export const STUDY_NOTE_AI = { photosMin: 1, photosMax: 6, strength: 60, unit: 40, practice: 4, practiceLine: 60 } as const;
/** 센터 이모저모 AI 사진 수 · 한 줄 상한(서버 look-request.ts CENTER_MISC_LIMITS · MISC_INPUT 과 같은 값) */
export const CENTER_MISC_AI = { photosMin: 1, photosMax: 8, line: 60 } as const;
/** 틀마다 AI 에 보낼 수 있는 사진 수 */
export const lookPhotoRange = (t: LookTemplate): { min: number; max: number } =>
  t === 'study_note'
    ? { min: STUDY_NOTE_AI.photosMin, max: STUDY_NOTE_AI.photosMax }
    : t === 'center_misc'
      ? { min: CENTER_MISC_AI.photosMin, max: CENTER_MISC_AI.photosMax }
      : { min: CLASS_LOOK_LIMITS.photosMin, max: CLASS_LOOK_LIMITS.photosMax };
/** 사진 수에 위 한도도 있는 틀(수업 살펴보기는 모자랄 때만 막는다 — 많으면 서버가 앞에서부터 고른다) */
export const lookPhotoCapped = (t: LookTemplate): boolean => t !== 'class_look';
/**
 * 센터 이모저모 메모 나누기: 첫 줄(빈 줄 건너뜀, 60자까지) = 어떤 일이었는지(서버 data.line), 나머지(첫 줄의 넘친 글자 포함) = 메모.
 * 화면 칸은 하나("AI 에게 전할 말")라 사람이 나눌 일이 없다.
 */
export function splitMiscMemo(memo: string): { line: string; rest: string } {
  const lines = memo.split('\n');
  const at = lines.findIndex((x) => x.trim() !== '');
  if (at < 0) return { line: '', rest: '' };
  const first = lines[at].trim();
  const line = first.slice(0, CENTER_MISC_AI.line).trim();
  const over = first.slice(CENTER_MISC_AI.line).trim();
  const rest = [over, ...lines.slice(at + 1)].join('\n').trim();
  return { line, rest };
}

/** 자료표 한 줄(서버 facts — 호출 1 이 사진에서 읽은 것, 가린 뒤). 선생님이 지운 줄은 다음 걸음에 보내지 않는다 */
export interface LookFact {
  photo: number;
  scene: string;
  tools: string[];
  printed: string;
  handwriting: string;
}
export interface LookQuestion {
  id: string;
  text: string;
  choices: string[];
}
/** 서버로 보내는 물음 답(answer null = 모름 · 건너뛰기) */
export interface LookAnswer {
  id: string;
  question: string;
  answer: string | null;
}
/** 화면에서 고른 답: pick = 고르는 답 글, text = 한 줄 답, skip = 모름 · 건너뛰기 */
export interface LookPick {
  pick?: string;
  text?: string;
  skip?: boolean;
}

export interface LookHit {
  rule: string;
  field: string;
  where: string;
  sentence: string;
  match: string;
  why: string;
  level: 'block' | 'warn';
}
export interface LookDraft {
  title: string;
  summary: string;
  /** posts.body 로 넣을 글(사진 묶음 줄 [이미지 a b] 포함, 번호 = 부를 때의 사진 차례) */
  body: string;
  /** template_data.concept 로 넣을 [참고](서버 모양 그대로) 또는 null */
  concept: Rec | null;
  /** 대표 사진 번호(1부터, 부를 때의 사진 차례). cover_index 를 모르는 옛 서버 응답이면 없음 — resolveLookCover 가 1번으로 본다 */
  cover_index?: number;
}

interface LookCommon {
  run_id: number | null;
  facts: LookFact[];
  tries_left: number | null;
  asked_before: boolean;
  mode?: string;
}
export type LookResult =
  /** nameAsks = 서버가 자료표 · 물음 글에서 찾은 이름 의심(name_suspects — 답 걸음 전에 묻는다, 실제 AI 2판 F5-2) */
  | ({ kind: 'questions'; questions: LookQuestion[]; nameAsks: AskItem[] } & LookCommon)
  | ({
      kind: 'draft';
      /** passed = 통과, names = 걸린 것이 이름 물음뿐(낱말마다 답하면 쓸 수 있음), rejected = 막는 걸림 */
      state: 'passed' | 'names' | 'rejected';
      draft: LookDraft;
      hits: LookHit[];
      warns: LookHit[];
      toneWarns: LookHit[];
      short: boolean;
      shortMessage: string;
    } & LookCommon)
  /** 보내기 전 입력(어떤 수업 · 한 일 · 메모 · 답 · 자료표)에 답 없는 이름 의심 — AI 를 부르지 않았고 횟수도 쓰지 않음 */
  | { kind: 'confirm'; asks: AskItem[]; message: string }
  | Extract<AiResult, { kind: 'failed' }>;
export type LookDone = Exclude<LookResult, { kind: 'confirm' }>;

// ── 화면 문구(말투 기준 docs/19 — 합니다체) ─────────────────────

export const LOOK_TEXT = {
  section: 'AI 로 글 만들기',
  intro: (photos: number, lines: number) =>
    `사진 ${photos}장${lines ? ` · 한 일 · 메모 ${lines}줄` : ''}${euroRo(lines ? '줄' : '장')} 글을 만듭니다. 자료가 모자라면 AI 가 먼저 묻습니다(최대 3개). AI 는 사진과 넣은 글에 없는 것을 지어 쓰지 않습니다.`,
  thin: '한 일이나 메모를 한 줄이라도 넣으면 물음이 줄고 글이 길어집니다.',
  memoLabel: MAKE_TEXT.memoLabel,
  memoHelp: `사진에 안 보이는 것(결과 · 학생들이 알게 된 것)을 몇 줄로 적습니다. ${AI_INPUT_LIMITS.memo}자까지. 학생 이름 · 전화번호는 적지 마세요. 이 기기에 보관하지 않습니다.`,
  make: 'AI 로 글 만들기',
  direct: MAKE_TEXT.direct,
  directHelp: MAKE_TEXT.directHelp,
  busy: '사진을 읽고 글을 만드는 중입니다(최대 2분).',
  busyAnswers: '답을 넣어 글을 만드는 중입니다(최대 2분).',
  saving: '사진 가림 기록을 서버에 두려고 먼저 임시저장합니다.',
  bodyEmpty: '비워 두면 다음 걸음에서 AI 로 만들 수 있습니다.',
  needLesson: '"어떤 수업이었나요?"를 한 줄 넣어 주세요.',
  /** 가린 사진이 모자라면 만들기 걸음이 처음부터 이 줄과 [사진 올리러 가기]만 보인다(관리자 점검 1220 (가) 8 — 누른 뒤에야 돌려보내지 않게) */
  needPhotos: (n: number) => `수업 사진을 ${CLASS_LOOK_LIMITS.photosMin}장 이상 올려야 AI 로 만들 수 있습니다. 지금 ${n}장입니다.`,
  goPhotos: '사진 올리러 가기',
  unmasked: (n: number) => `가리기를 거치지 않은 사진 ${n}장이 있어 AI 로 보내지 않습니다. 주요 정보의 사진 칸에서 가린 뒤 다시 누르세요.`,
  fixPhotos: '사진 고치기',
  // 되묻기
  askTitle: (n: number) => `글을 쓰기 전에 ${n}가지만 확인합니다`,
  askHelp: '사진과 메모만으로는 알 수 없는 곳입니다. 고르거나 한 줄로 답하고, 모르면 건너뛰세요. 화면을 새로 고침하면 고른 답이 사라집니다.',
  askLeft: (n: number) => (n ? `남은 물음 ${n}개` : '모두 답했습니다. [이 답으로 글 만들기]를 누르세요.'),
  askedServer: '이 글에서 전에도 물음을 받은 기록이 있습니다. 화면을 다시 열면 앞서 고른 답은 남지 않아 다시 묻습니다.',
  /** 이름 물음 상자(../ai-ask.ts) 완료 줄 — 이 걸음의 단추 이름(#178 채점 권고 1) */
  nameDone: '모두 답했습니다. [AI 로 글 만들기]를 누르면 보냅니다.',
  nameDoneAnswers: '모두 답했습니다. [이 답으로 글 만들기]를 누르면 보냅니다.',
  askBefore: '이 글에서 앞서 받은 물음이 다시 왔습니다. 앞서 고른 답을 채워 두었습니다.',
  ownLine: '직접 한 줄로',
  ownLabel: '한 줄 답',
  skip: '모름 · 건너뛰기',
  skipped: '건너뜀',
  useAnswers: '이 답으로 글 만들기',
  skipAll: '모두 건너뛰고 짧게 만들기',
  skipNote: '건너뛴 곳은 빼고, 있는 사진 · 메모만으로 짧게 만듭니다.',
  answerFirst: '답하지 않은 물음이 있습니다. 고르거나 건너뛰어 주세요.',
  /** [이 답으로 글 만들기] 바로 위 줄 — 누르기 전에 남은 물음 번호를 보인다(관리자 점검 ai-side-1221 G9) */
  askOpenNos: (nos: readonly number[]) =>
    nos.length ? `아직 답하지 않은 물음: ${nos.map((n) => `${n}번`).join(' · ')} — 고르거나 [모름 · 건너뛰기]를 누르세요.` : '모두 답했습니다. [이 답으로 글 만들기]를 누르세요.',
  /** 답하지 않은 물음 카드 머리 표시 */
  askOpenMark: '답하지 않음',
  // 결과
  resultTitle: 'AI 가 쓴 글',
  failTitle: '글을 만들지 못했습니다',
  passed: MAKE_TEXT.passed,
  short: '자료가 적어 짧게 만들었습니다. 한 일 · 메모를 더 넣고 다시 만들면 길어집니다.',
  bodyShort: (n: string) => `글이 짧습니다(${n}). 한 일이나 메모를 한두 줄 더 넣고 [다시 만들기]를 누르면 길어질 수 있습니다.`,
  unsupported: (n: number) => `넣은 자료에서 찾지 못한 낱말 ${n}곳 — 맞는지 읽어 보세요(쓰기는 막지 않습니다).`,
  names: (n: number) => `사람 이름일 수 있는 낱말 ${n}개 — 이름인지 답해 주세요. 모두 "이름 아님"이면 이 글을 쓸 수 있습니다.`,
  namesYes: '이름이라고 답한 낱말이 든 문장은 쓸 수 없습니다. 고칠 점을 적어 다시 만들거나 [AI 글을 고쳐 쓰기]로 고치세요.',
  rejected: (n: number) => `자동 검사에 걸린 곳 ${n}건`,
  rejectedHelp: '걸린 문장과 이유를 보고 고칠 점을 적어 다시 만들거나, [AI 글을 고쳐 쓰기]로 직접 고치세요.',
  unplaced: (n: number) => `사진 ${n}장은 같은 장면이거나 글에 맞지 않아 본문에 넣지 않았습니다(사진 칸에는 남아 있고 글 아래에 붙습니다).`,
  concept: 'AI 가 쓴 [참고]가 있습니다. 미리보기에서 읽고 "읽었고 맞습니다"를 눌러야 확인 요청 · 공개할 수 있습니다.',
  facts: (n: number) => `AI 가 사진에서 읽은 것 ${n}줄`,
  factsHelp: '틀린 줄은 [빼기]를 누르면 다시 만들 때 보내지 않습니다.',
  factDrop: '빼기',
  factDropped: '뺀 줄',
  use: '이 글 쓰기',
  useHelp: '[이 글 쓰기]를 누르면 제목 · 요약 · 본문과 [참고]에 넣고 미리보기로 갑니다. 미리보기에서 고칠 수 있습니다.',
  coverLabel: '대표 사진',
  coverAuto: (n: number) => `사진 ${n}번(AI 가 글과 가장 어울리는 사진으로 고름). [이 글 쓰기]를 누르면 대표로 지정합니다. 주요 정보의 사진 칸 [대표로]로 언제든 바꿀 수 있습니다.`,
  coverKeep: '이미 고른 대표 사진을 그대로 둡니다. 바꾸려면 주요 정보의 사진 칸에서 [대표로]를 누르세요.',
  fixDraft: MAKE_TEXT.fix,
  again: (left: number) => `고칠 점 적고 다시 만들기(남은 ${left}번)`,
  againLabel: '고칠 점',
  againHelp: `다시 만들 때 AI 가 참고합니다. ${AI_INPUT_LIMITS.againReason}자까지. 사진은 다시 보내지 않습니다.`,
  restart: '처음부터 다시 만들기',
  restartHelp: '앞서 읽은 자료가 없어(화면을 다시 열었거나 서버가 처음부터를 요청) 사진부터 다시 읽습니다. 횟수 1번을 씁니다.',
  tries: (left: number) => `이 글에서 남은 횟수 ${left}번`,
  replaceAsk: '지금 제목 · 요약 · 본문 칸의 글을 AI 가 쓴 글로 바꿀까요?',
  leave: 'AI 가 글을 만드는 중이거나 물음에 답하는 중입니다. 나가면 물음 답과 AI 가 읽은 자료가 사라지고, 다시 만들면 횟수를 더 씁니다. 나갈까요?',
  /** 서버 코드별 쉬운 말(handler.ts 머리말 "실패" 줄) */
  code: {
    look_photo_url: '가리기를 거치지 않은 사진이 있어 보내지 않았습니다. 사진 칸에서 다시 올려 가린 뒤 눌러 주세요.',
    look_photo_unchecked: '가리기를 거치지 않은 사진이 있어 보내지 않았습니다. 사진 칸에서 가린 뒤 다시 눌러 주세요.',
    look_photo_big: '사진 파일이 너무 커서 보내지 못했습니다. 사진 칸에서 그 사진을 빼고 다시 올려 주세요.',
    look_photo_type: '읽을 수 없는 사진 파일이 있습니다. 사진 칸에서 다시 올려 주세요.',
    look_photo_twice: '같은 사진이 두 번 들어 있습니다. 사진 칸에서 하나를 빼 주세요.',
    look_post_required: '글을 먼저 임시저장해야 AI 로 만들 수 있습니다. [임시저장]을 누른 뒤 다시 눌러 주세요.',
    look_center_only: '센터를 고른 글만 AI 로 만들 수 있습니다.',
    restart: '앞서 읽은 자료가 맞지 않아 처음부터 다시 만들어야 합니다. [처음부터 다시 만들기]를 눌러 주세요.',
    note_center_only: '센터를 고른 글만 AI 로 만들 수 있습니다.',
    misc_center_only: '센터를 고른 글만 AI 로 만들 수 있습니다.',
  },
} as const;

/** 학습노트 및 우수일기 만들기 걸음 문구(관리자 점검 1220 (가) 1). 여기 없는 열쇠는 LOOK_TEXT 를 쓴다 */
export const NOTE_TEXT = {
  intro: (photos: number, lines: number) =>
    `노트 사진 ${photos}장 · 좋은 점${lines ? ` · 따라 하기 · 메모 ${lines}줄` : ''}${euroRo(lines ? '줄' : '점')} 짧은 글을 만듭니다. AI 가 노트에 적힌 내용을 읽어 무엇을 어떻게 정리했는지, 좋은 점, 집에서 따라 하기를 씁니다. 노트에 없는 내용 · 점수 · 학생 정보는 쓰지 않고, 사진 속 이름 · 학교는 옮기지 않습니다.`,
  thin: '노트 글씨가 잘 보이게 찍은 사진일수록 글이 정확해집니다. 메모에 노트에서 꼭 다룰 점을 적어도 됩니다.',
  memoHelp: `노트 사진에 안 보이는 것(이 노트를 고른 까닭 · 정리한 과정)을 몇 줄로 적습니다. ${AI_INPUT_LIMITS.memo}자까지. 학생 이름 · 학교 · 점수는 적지 마세요. 이 기기에 보관하지 않습니다.`,
  busy: '노트 사진을 읽고 글을 만드는 중입니다(최대 2분).',
  saving: '노트 사진 가림 기록을 서버에 두려고 먼저 임시저장합니다.',
  needLesson: '"이 노트의 좋은 점은 무엇인가요?"를 한 줄 넣어 주세요.',
  needPhotos: (n: number) =>
    n > STUDY_NOTE_AI.photosMax
      ? `노트 사진은 ${STUDY_NOTE_AI.photosMax}장까지 AI 에 보냅니다. 지금 ${n}장입니다. 글에 쓸 사진만 남겨 주세요.`
      : `가린 노트 사진을 ${STUDY_NOTE_AI.photosMin}장 이상 올려야 AI 로 만들 수 있습니다. 지금 ${n}장입니다.`,
  short: '자료가 적어 짧게 만들었습니다. 좋은 점 · 메모를 더 넣고 다시 만들면 내용이 늘어납니다.',
  useHelp: '[이 글 쓰기]를 누르면 제목 · 요약 · 본문 칸에 넣고 미리보기로 갑니다. 미리보기에서 고칠 수 있습니다.',
  facts: (n: number) => `AI 가 노트 사진에서 읽은 것 ${n}줄`,
} as const;
/** 센터 이모저모 만들기 걸음 문구(원장님 요구 2026-12-16 — 사진 + 한 줄). 여기 없는 열쇠는 LOOK_TEXT 를 쓴다 */
export const MISC_TEXT = {
  intro: (photos: number, lines: number) =>
    `사진 ${photos}장${lines ? ` · AI 에게 전할 말 ${lines}줄` : ''}${euroRo(lines ? '줄' : '장')} 짧은 글을 만듭니다. 자료가 모자라면 AI 가 먼저 묻습니다(최대 3개, 건너뛸 수 있음). AI 는 사진과 넣은 글에 없는 날짜 · 숫자 · 이름 · 학교는 쓰지 않습니다.`,
  thin: 'AI 에게 전할 말 첫 줄에 무슨 일이었는지 한 줄을 적어 주세요(예: 겨울 맞이 교실 꾸미기). 둘째 줄부터는 더 전할 말을 적어도 됩니다.',
  memoHelp: `첫 줄은 무슨 일이었는지 한 줄(${CENTER_MISC_AI.line}자까지), 둘째 줄부터는 사진에 안 보이는 것을 몇 줄로 적습니다. 모두 ${AI_INPUT_LIMITS.memo}자까지. 학생 이름 · 전화번호는 적지 마세요. 이 기기에 보관하지 않습니다.`,
  busy: '사진을 읽고 짧은 글을 만드는 중입니다(최대 2분).',
  needLesson: 'AI 에게 전할 말 첫 줄에 무슨 일이었는지 한 줄을 적어 주세요.',
  needPhotos: (n: number) =>
    n > CENTER_MISC_AI.photosMax
      ? `사진은 ${CENTER_MISC_AI.photosMax}장까지 AI 에 보냅니다. 지금 ${n}장입니다. 글에 쓸 사진만 남겨 주세요.`
      : `가린 사진을 ${CENTER_MISC_AI.photosMin}장 이상 올려야 AI 로 만들 수 있습니다. 지금 ${n}장입니다.`,
  short: '자료가 적어 짧게 만들었습니다. AI 에게 전할 말을 한두 줄 더 넣고 다시 만들면 내용이 늘어납니다.',
  bodyShort: (n: string) => `글이 짧습니다(${n}). AI 에게 전할 말을 한두 줄 더 넣고 [다시 만들기]를 누르면 길어질 수 있습니다.`,
  useHelp: '[이 글 쓰기]를 누르면 제목 · 요약 · 본문 칸에 넣고 미리보기로 갑니다. 미리보기에서 고칠 수 있습니다.',
} as const;
/** 틀에 맞는 만들기 걸음 문구 */
export const lookText = (t: LookTemplate) => (t === 'study_note' ? { ...LOOK_TEXT, ...NOTE_TEXT } : t === 'center_misc' ? { ...LOOK_TEXT, ...MISC_TEXT } : LOOK_TEXT);

/** 처음부터 다시(자료표 · 물음 걸음이 깨짐) 코드 */
const RESTART_CODES = ['look_bad_facts', 'look_no_facts', 'look_bad_step', 'look_bad_answers', 'look_no_answers'];
/** 사진 칸으로 가야 고쳐지는 코드 */
const PHOTO_CODES = ['look_photo_url', 'look_photo_unchecked', 'look_photo_big', 'look_photo_type', 'look_photo_twice'];
export const lookRestart = (code: string | undefined): boolean => code !== undefined && RESTART_CODES.includes(code);
export const lookPhotoFix = (code: string | undefined): boolean => code !== undefined && PHOTO_CODES.includes(code);

/** 실패 결과의 수업 살펴보기 전용 문구(없으면 null — 다른 틀과 같은 ./ai-write.ts failText 를 쓴다). look_photo_read · look_no_reader 는 서버 문구 그대로 */
export function lookFailText(r: { reason: string; code?: string; message: string }): string | null {
  const c = r.code;
  if (!c) return null;
  if (lookRestart(c)) return LOOK_TEXT.code.restart;
  if (c === 'look_photo_read' || c === 'look_no_reader') return r.message || null;
  const t = (LOOK_TEXT.code as Record<string, string>)[c];
  return typeof t === 'string' ? t : null;
}

// ── 요청 만들기 ─────────────────────────────────────────

export interface LookInput {
  /** 없으면 수업 살펴보기 */
  template?: LookTemplate;
  center_id: string | null;
  post_id: number | null;
  step: LookStep;
  /** 틀 자료(lesson · subject · grade · activities — 화면 칸 그대로, 빈 줄 포함) */
  templateData: unknown;
  /** posts.images 차례 그대로의 사진 주소 */
  photos: readonly string[];
  memo: string;
  again?: string;
  facts?: readonly LookFact[];
  answers?: readonly LookAnswer[];
  names?: NameAnswers;
}
export interface LookRequest {
  template: LookTemplate;
  center_id: string | null;
  post_id: number | null;
  step: LookStep;
  /** 수업 살펴보기: lesson · grade · activities / 학습노트: strength · unit · practice */
  data: {
    lesson?: string;
    strength?: string;
    subject: string;
    grade?: string;
    activities?: string[];
    unit?: string;
    practice?: string[];
    /** 센터 이모저모: 무슨 일이었는지 한 줄(메모 첫 줄) */
    line?: string;
    photos: string[];
    facts?: LookFact[];
    answers?: LookAnswer[];
  };
  memo: string;
  again_reason?: string;
  screen_masked?: number;
  name_answers?: { names: string[]; not_names: string[] };
}

/** 틀 자료에서 한 일 줄(화면 칸 그대로 — 서버 이름 물음 item 이 빈 줄 포함 번호) */
export function lookActivities(templateData: unknown): string[] {
  return strs(obj(templateData).activities).slice(0, 6);
}
/** 학습노트 틀 자료의 집에서 따라 하기 줄(화면 칸 그대로) */
export function notePractice(templateData: unknown): string[] {
  return strs(obj(templateData).practice).slice(0, STUDY_NOTE_AI.practice);
}
/** 한 일(학습노트는 따라 하기) · 메모를 합친 줄 수(빈 줄 빼고) — 처음 걸음 안내 · "자료 적음" 한 줄 */
export function lookLines(templateData: unknown, memo: string, template: LookTemplate = 'class_look'): number {
  const lines = template === 'study_note' ? notePractice(templateData) : template === 'center_misc' ? [] : lookActivities(templateData);
  return [...lines, ...memo.split('\n')].filter((x) => x.trim() !== '').length;
}

/**
 * 요청 만들기. 모든 칸에서 확실 이름을 먼저 모아 모든 칸에서 가린다(./ai-write.ts buildRequest 와 같은 방법).
 * asks = 답과 상관없이 찾은 의심(이름 물음 상자), names = 확실 이름.
 */
export function buildLookRequest(o: LookInput): { request: LookRequest; masked: number; names: string[]; asks: AskItem[] } {
  const answers = o.names ?? noAnswers();
  const d = obj(o.templateData);
  const note = o.template === 'study_note';
  const misc = o.template === 'center_misc';
  // 센터 이모저모: 메모 첫 줄이 한 줄(서버 data.line — 근거 m1), 나머지가 메모
  const split = misc ? splitMiscMemo(o.memo) : null;
  const memoText = split ? split.rest : o.memo;
  // 학습노트: 좋은 점이 첫 줄(서버 근거 m1), 단원 한 칸, 따라 하기 줄이 한 일 자리
  const lesson = split ? split.line : str(note ? d.strength : d.lesson).slice(0, 60);
  const acts = misc ? [] : (note ? notePractice(o.templateData) : lookActivities(o.templateData)).map((x) => x.slice(0, 60));
  const unitRaw = note ? str(d.unit).slice(0, STUDY_NOTE_AI.unit) : '';
  const answerTexts = (o.answers ?? []).map((a) => (a.answer ?? '').slice(0, 60));
  const texts = [lesson, ...acts, unitRaw, memoText.slice(0, AI_INPUT_LIMITS.memo), (o.again ?? '').slice(0, AI_INPUT_LIMITS.againReason), ...answerTexts];
  const known = [...new Set(texts.flatMap((t) => maskInput(t, { asked: answers.names, notNames: answers.notNames }).names))];
  const one = (text: string, limit: number, field: string, item?: number) => {
    const m = maskMemo(text, limit, answers, field, known);
    return { ...m, asks: item === undefined ? m.asks : m.asks.map((a) => ({ ...a, item })) };
  };
  const l = one(lesson, 60, misc ? 'line' : note ? 'strength' : 'lesson');
  const a = acts.map((x, i) => (x.trim() ? one(x, 60, note ? 'practice' : 'activity', i) : { text: '', masked: 0, names: [] as string[], asks: [] as AskItem[] }));
  const u = unitRaw.trim() ? one(unitRaw, STUDY_NOTE_AI.unit, 'unit') : { text: '', masked: 0, names: [] as string[], asks: [] as AskItem[] };
  const memo = one(memoText, AI_INPUT_LIMITS.memo, 'memo');
  const again = o.again ? one(o.again, AI_INPUT_LIMITS.againReason, 'again') : null;
  const ans = (o.answers ?? []).map((x, i) => {
    if (x.answer === null) return { out: x, masked: 0, names: [] as string[], asks: [] as AskItem[] };
    const m = one(x.answer, 60, 'answer', i);
    return { out: { ...x, answer: m.text }, masked: m.masked, names: m.names, asks: m.asks };
  });
  const subject = str(d.subject) === '수학' || str(d.subject) === '과학' ? str(d.subject) : '';
  const request: LookRequest = {
    template: misc ? 'center_misc' : note ? 'study_note' : 'class_look',
    center_id: o.center_id,
    post_id: o.post_id,
    step: o.step,
    data: misc
      ? { line: l.text, subject: '', photos: [...o.photos] }
      : note
      ? { strength: l.text, subject, unit: u.text, practice: a.map((x) => x.text).filter((x) => x.trim() !== ''), photos: [...o.photos] }
      : { lesson: l.text, subject, grade: str(d.grade).trim().slice(0, 20), activities: a.map((x) => x.text), photos: [...o.photos] },
    memo: memo.text,
  };
  if (o.step !== 'first') request.data.facts = (o.facts ?? []).map((f) => ({ ...f, tools: [...f.tools] }));
  if (o.answers && o.answers.length) request.data.answers = ans.map((x) => x.out);
  if (again && again.text) request.again_reason = again.text;
  const masked = l.masked + u.masked + a.reduce((n, x) => n + x.masked, 0) + memo.masked + (again?.masked ?? 0) + ans.reduce((n, x) => n + x.masked, 0);
  if (masked > 0) request.screen_masked = masked;
  const seen = new Set<string>();
  const asks = [...l.asks, ...u.asks, ...a.flatMap((x) => x.asks), ...memo.asks, ...(again?.asks ?? []), ...ans.flatMap((x) => x.asks)].filter((x) => (seen.has(x.key) ? false : (seen.add(x.key), true)));
  // 이 요청 글(자료표 포함)에 나오는 낱말의 답만 서버로(50개까지 — 서버 상한)
  const raw = [...texts, ...(o.answers ?? []).map((x) => x.question), JSON.stringify(o.facts ?? [])].join('\n').replace(/\s+/g, '');
  const inText = (k: string) => seen.has(k) || raw.includes(k);
  const yes = answers.names.filter(inText).slice(0, 50);
  const no = answers.notNames.filter(inText).slice(0, 50);
  if (yes.length || no.length) request.name_answers = { names: yes, not_names: no };
  const names = [...new Set([...l.names, ...u.names, ...a.flatMap((x) => x.names), ...memo.names, ...(again?.names ?? []), ...ans.flatMap((x) => x.names)])];
  return { request, masked, names, asks };
}

// ── 응답 읽기 ───────────────────────────────────────────

function factsOf(v: unknown): LookFact[] {
  return (Array.isArray(v) ? v : []).flatMap((x) => {
    const f = obj(x);
    const photo = int(f.photo);
    if (photo === null) return [];
    return [{ photo, scene: str(f.scene), tools: strs(f.tools), printed: str(f.printed), handwriting: str(f.handwriting) }];
  });
}
function questionsOf(v: unknown): LookQuestion[] | null {
  if (!Array.isArray(v) || !v.length) return null;
  const qs = v.map(obj).filter((q) => /^q[1-3]$/.test(str(q.id)) && str(q.text).trim() !== '');
  if (qs.length !== v.length) return null;
  return qs.map((q) => ({ id: str(q.id), text: str(q.text), choices: strs(q.choices).filter((c) => c.trim() !== '').slice(0, 4) }));
}
function lookHits(v: unknown, level?: 'block' | 'warn'): LookHit[] {
  return (Array.isArray(v) ? v : []).map((x) => {
    const o = obj(x);
    const lv: LookHit['level'] = level ?? (o.level === 'warn' ? 'warn' : 'block');
    return { rule: str(o.rule), field: str(o.field), where: str(o.where), sentence: str(o.sentence), match: str(o.match), why: str(o.why), level: lv };
  });
}
function draftOf(v: unknown): LookDraft | null {
  const o = obj(v);
  if (typeof o.title !== 'string' || typeof o.body !== 'string') return null;
  const c = o.concept;
  const ci = int(o.cover_index);
  return {
    title: o.title,
    summary: str(o.summary),
    body: o.body,
    concept: c && typeof c === 'object' && !Array.isArray(c) ? (c as Rec) : null,
    ...(ci !== null && ci >= 1 ? { cover_index: ci } : {}),
  };
}
const commonOf = (o: Rec): LookCommon => ({
  run_id: int(o.run_id),
  facts: factsOf(o.facts),
  tries_left: int(o.tries_left),
  asked_before: o.asked_before === true,
  ...(str(o.mode) ? { mode: str(o.mode) } : {}),
});
/** 자료표 · 물음 글의 이름 의심(name_suspects { field: fact | question, item, word }) → 이름 물음(문맥은 그 줄) */
function listAsks(v: unknown, facts: readonly LookFact[], questions: readonly LookQuestion[]): AskItem[] {
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : []).flatMap((x) => {
    const s = obj(x);
    const word = str(s.word).trim();
    const field = str(s.field) === 'question' ? 'question' : str(s.field) === 'fact' ? 'fact' : '';
    const key = word.replace(/\s+/g, '');
    if (!word || !field || seen.has(key)) return [];
    seen.add(key);
    const item = int(s.item);
    const f = field === 'fact' && item !== null ? facts[item] : undefined;
    const line = field === 'question' ? (item !== null ? (questions[item]?.text ?? '') : '') : f ? [f.scene, f.tools.join(' '), f.printed, f.handwriting].join(' ') : '';
    const at = line.indexOf(word);
    return [{ key, word, field, ...(item !== null ? { item } : {}), before: at > 0 ? line.slice(Math.max(0, at - 16), at) : '', after: at >= 0 ? line.slice(at + word.length, at + word.length + 16) : '', why: '' }];
  });
}
const BAD: Extract<AiResult, { kind: 'failed' }> = { kind: 'failed', reason: 'error', message: '응답 모양이 약속과 다릅니다.', run_id: null, status: 200 };

/** 함수 응답 본문 → 화면 결과(서버 약속 handler.ts "수업 살펴보기" 표). 모양이 다르면 error */
export function readLookResponse(body: unknown, status: number | null = 200): LookResult {
  const o = obj(body);
  if (status !== 401 && o.kind === 'questions' && o.ok === true) {
    const questions = questionsOf(o.questions);
    if (!questions) return { ...BAD, run_id: int(o.run_id) };
    const common = commonOf(o);
    return { kind: 'questions', questions, nameAsks: listAsks(o.name_suspects, common.facts, questions), ...common };
  }
  if (status !== 401 && o.kind === 'draft') {
    const passed = o.ok === true;
    const draft = passed ? draftOf(o) : draftOf(o.draft);
    if (!draft) return { ...BAD, run_id: int(o.run_id) };
    const state = passed ? 'passed' : o.reason === 'confirm' ? 'names' : o.reason === 'rejected' ? 'rejected' : null;
    if (!state) return { ...BAD, run_id: int(o.run_id) };
    const hits = passed ? [] : lookHits(o.hits, 'block');
    const warns = passed ? lookHits(obj(o.checks).hits, 'warn') : lookHits(o.warns, 'warn');
    return {
      kind: 'draft',
      state,
      draft,
      hits,
      warns,
      toneWarns: lookHits(o.tone_warns, 'warn'),
      short: o.short === true,
      shortMessage: str(o.short_message),
      ...commonOf(o),
    };
  }
  // 그 밖(입력 이름 확인 · 실패 · 로그인 · 함수 없음)은 다른 틀과 같은 읽기. 옛 서버가 class_look 을 글 모양으로 답하면(kind 없음) 약속 밖 → error
  const r = readResponse(body, status);
  if (r.kind === 'confirm') return r;
  if (r.kind === 'failed') return r;
  return { ...BAD, run_id: r.run_id };
}

/** 학습노트 요청의 선생님 글(사람이 넣은 칸 · 메모 · 물음 답) — 서버 teacherSources 와 같은 칸 */
function noteTeacherText(request: LookRequest): string {
  const d = request.data;
  return [d.strength ?? '', d.line ?? '', d.unit ?? '', ...(d.practice ?? []), request.memo ?? '', ...(d.answers ?? []).map((a) => a.answer ?? '')].join('\n');
}
/** 걸린 낱말이 든 문장 하나(걸린 문장 남음 검사가 그 문장을 찾는다) */
function sentenceWith(text: string, match: string): string {
  const parts = text.split(/\n+|(?<=[.?!。])\s+/u).map((x) => x.trim());
  return parts.find((x) => x.includes(match)) ?? text.trim();
}

/**
 * 학습노트 화면 재검사(PR #288 채점 B1): 서버와 같은 규칙(./note-rules.ts)으로 AI 글의 학교 · 반 · 등급 · 점수 · 등수를 다시 본다.
 * 서버가 놓친 것(옛 서버 등)이 있으면 막는 걸림으로 더하고 결과를 rejected 로 바꾼다 — [이 글 쓰기]는 없고 [직접 고쳐 쓰기]로 넣으면
 * 그 문장을 고치기 전에는 확인 요청 · 공개가 막힌다(걸린 문장 남음 관문). 수업 살펴보기 · 다른 결과는 그대로.
 */
export function noteRecheck(r: LookResult, request: LookRequest): LookResult {
  if ((request.template !== 'study_note' && request.template !== 'center_misc') || r.kind !== 'draft') return r;
  const teacher = noteTeacherText(request);
  const have = new Set(r.hits.map((x) => `${x.rule}\n${x.match}`));
  const added: LookHit[] = [];
  for (const field of ['title', 'summary', 'body'] as const) {
    const text = r.draft[field];
    for (const x of noteRuleHits(text, teacher)) {
      const key = `${x.rule}\n${x.match}`;
      if (have.has(key)) continue;
      have.add(key);
      added.push({ rule: x.rule, field, where: field, sentence: sentenceWith(text, x.match), match: x.match, why: request.template === 'center_misc' ? NOTE_RULE_WHY[x.rule].replace('노트 사진', '사진') : NOTE_RULE_WHY[x.rule], level: 'block' });
    }
  }
  if (!added.length) return r;
  return { ...r, state: 'rejected', hits: [...r.hits, ...added] };
}

/** 서버 함수를 불러 결과로 나눈다. 던지지 않는다(./ai-write.ts callAiWrite 와 같은 방법). checks = 사진의 가림 기록 — 기록이 없는 사진은 문(./ai-gate.ts)이 뺀다 */
export async function callLook(supabase: SupabaseClient, request: LookRequest, checks: unknown, waitMs: number = AI_WAIT_MS): Promise<LookResult> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, waitMs);
  const late = (): LookResult => ({ kind: 'failed', reason: 'timeout', message: `${Math.round(waitMs / 1000)}초 동안 응답이 없었습니다.`, run_id: null, status: null });
  try {
    const { data, error } = await sendAi(supabase, AI_FUNCTION, request, { checks, signal: ctrl.signal });
    if (!error) return noteRecheck(readLookResponse(data, 200), request);
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      let body: unknown = null;
      try {
        body = await context.clone().json();
      } catch {
        // JSON 이 아닌 오류 본문: 상태 번호로만 나눈다
      }
      return readLookResponse(body, context.status);
    }
    if (timedOut) return late();
    return { kind: 'failed', reason: 'error', message: (error as { message?: string }).message ?? '', run_id: null, status: null };
  } catch (e) {
    if (timedOut) return late();
    return { kind: 'failed', reason: 'error', message: e instanceof Error ? e.message : '', run_id: null, status: null };
  } finally {
    clearTimeout(timer);
  }
}

// ── 물음 답 ─────────────────────────────────────────────

/** 답한 물음인가(고름 · 한 줄 · 건너뜀) */
export const picked = (p: LookPick | undefined): boolean => Boolean(p && (p.skip || (p.pick ?? '').trim() || (p.text ?? '').trim()));
/** 남은 물음 */
export const openQuestions = (qs: readonly LookQuestion[], picks: Readonly<Record<string, LookPick>>): LookQuestion[] => qs.filter((q) => !picked(picks[q.id]));
/** 한 줄 답 칸이 열려 있나: [직접 한 줄로]를 눌렀거나, 고르는 답이 없는 물음(처음부터 연다 — 누를 단추가 그것뿐). 건너뛴 동안은 닫는다 */
export const ownOpen = (q: LookQuestion, p: LookPick | undefined): boolean => !p?.skip && (p?.text !== undefined || q.choices.length === 0);
/** 되묻기 상자 안내 글 id — 상자가 열린 동안 막힌 아래 [다음]이 까닭으로 읽는다(자료로 만들기 mf-before-help 와 같은 방식) */
export const LOOK_ASK_HELP_ID = 'look-ask-help';
/** 서버로 보낼 답(한 줄 답이 고른 답보다 앞선다, 60자). skipAll 이면 모두 null */
export function answersOf(qs: readonly LookQuestion[], picks: Readonly<Record<string, LookPick>>, skipAll = false): LookAnswer[] {
  return qs.map((q) => {
    const p = picks[q.id];
    const text = (p?.text ?? '').trim() || (p?.pick ?? '').trim();
    return { id: q.id, question: q.text, answer: skipAll || !p || p.skip || !text ? null : text.slice(0, 60) };
  });
}
/**
 * 같은 물음 글이 다시 오면 앞서 고른 답을 채운다(같은 것을 두 번 묻지 않게 — 화면 메모리 안에서). memory 열쇠는 물음 글(빈칸 뺀 꼴).
 * 돌려주는 picks 는 새 물음 번호 열쇠, filled = 채운 수.
 */
export function rememberPicks(qs: readonly LookQuestion[], memory: Readonly<Record<string, LookPick>>): { picks: Record<string, LookPick>; filled: number } {
  const picks: Record<string, LookPick> = {};
  let filled = 0;
  for (const q of qs) {
    const m = memory[questionKey(q.text)];
    if (!picked(m)) continue;
    // 고른 답 글이 새 물음의 고르는 답에 없으면 한 줄 답으로 옮긴다
    picks[q.id] = m!.pick && !q.choices.includes(m!.pick) ? { text: m!.pick } : { ...m };
    filled += 1;
  }
  return { picks, filled };
}
export const questionKey = (text: string): string => text.replace(/\s+/g, '');

// ── 넣기 ───────────────────────────────────────────────

/**
 * AI 글 본문을 지금 사진 차례에 맞춘다(부른 뒤 사진 차례를 바꾸거나 뺐어도 [이미지 n] 이 어긋나지 않게 — ./editor/format.ts remapImageRefs).
 * unplaced = 지금 사진 가운데 본문에 놓이지 않은 장 수(같은 장면 · 맞지 않는 사진 — 방문자 화면은 글 아래에 붙인다).
 */
export function lookPlace(body: string, photosAtCall: readonly string[], photosNow: readonly string[]): { body: string; unplaced: number } {
  const next = remapImageRefs(body, photosAtCall, photosNow);
  const placed = placedRefs(next);
  const unplaced = photosNow.filter((_, i) => !placed.has(i + 1)).length;
  return { body: next, unplaced };
}

/**
 * AI 가 고른 대표 사진(cover_index — 부를 때 사진 차례 1부터)을 지금 사진 주소로 맞춘다(Item 147 후속, 원장님 2026-12-17).
 * - 지금 사진이 2장 미만이면 null(고를 것이 없다 — 자동 지정은 여러 장일 때만).
 * - 번호가 없거나 1..부를 때 사진 수 밖이면 1번(서버와 같은 기준).
 * - 부른 뒤 차례를 바꿨으면 주소로 따라가고, 그 사진을 뺐으면 지금 1번 사진.
 */
export function resolveLookCover(coverIndex: number | undefined, photosAtCall: readonly string[], photosNow: readonly string[]): string | null {
  if (photosNow.length < 2) return null;
  const n = coverIndex !== undefined && Number.isInteger(coverIndex) && coverIndex >= 1 && coverIndex <= photosAtCall.length ? coverIndex : 1;
  const picked = photosAtCall[n - 1];
  return picked !== undefined && photosNow.includes(picked) ? picked : photosNow[0];
}

/** 본문의 묶음 줄 목록(결과 칸 사진 미리보기 — 번호 1부터) */
export function lookGroups(body: string): number[][] {
  const out: number[][] = [];
  for (const line of body.split('\n')) {
    const m = /^\s*\[이미지\s*(\d+(?:(?:\s*,\s*|\s+)\d+)*)\s*\]\s*$/.exec(line);
    if (m) out.push(m[1].split(/[\s,]+/).filter(Boolean).map(Number));
  }
  return out;
}
export { imageGroupRef };

/** AI [참고]를 틀 자료에 넣는다(확인 표시는 늘 지운다 — 새 글은 다시 확인). concept 가 null 이면 [참고]를 뺀다 */
export function withLookConcept(templateData: unknown, concept: Rec | null): Rec {
  const r = { ...obj(templateData) };
  if (!concept) {
    delete r.concept;
    return r;
  }
  const c: Rec = { ...concept, ai: true };
  delete c.checked_by_teacher;
  return { ...r, concept: c };
}

/** 본문 글자 수(사진 묶음 줄 · 빈 줄 빼고, 띄어쓰기 포함) — 결과 칸 안내 */
export function lookBodyLength(body: string): number {
  return body
    .split('\n')
    .filter((l) => !/^\s*\[이미지[^\]]*\]\s*$/.test(l))
    .join('')
    .length;
}

/** 이름 물음(글 쪽, state names): 걸린 낱말 → 물음 꼴(ai-ask 상자 — 문맥은 걸린 문장) */
export function draftAsks(hits: readonly LookHit[]): AskItem[] {
  const seen = new Set<string>();
  return hits
    .filter((h) => h.rule === 'name_suspect' && h.match.trim() !== '')
    .flatMap((h) => {
      const key = h.match.replace(/\s+/g, '');
      if (seen.has(key)) return [];
      seen.add(key);
      const at = h.sentence.indexOf(h.match);
      const field = h.field === 'concept' ? 'concept' : h.field || 'body';
      return [{ key, word: h.match, field, before: at > 0 ? h.sentence.slice(Math.max(0, at - 16), at) : '', after: at >= 0 ? h.sentence.slice(at + h.match.length, at + h.match.length + 16) : '', why: h.why }];
    });
}

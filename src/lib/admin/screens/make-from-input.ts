/**
 * 자료로 만들기 ① 자료 넣기(계획서 Rk5Tv9Lm3Qx7Wd2 B · Mf8Qz3Lk6Rt2Wn9 4 · 6 · 7절 P6) — screens/make-from.ts 가 부른다.
 *
 *   서버 판 확인: 화면을 열면 빈 요청 {} 을 한 번 보낸다(탭마다 한 번 — sessionStorage). 서버는 요청 검사에서 바로 돌려주므로
 *     AI · 기록(ai_runs) · 횟수를 쓰지 않는다. 기다리는 동안에도 입력 칸은 바로 쓸 수 있다.
 *     new(#166 든 판) = 여러 파일 · 워드 40,000자 · 무엇을 만들까요 · 반 표 프로그램 읽기,
 *     old(지금 운영 — build 없음) · 확인 실패 = 지금 화면 그대로(파일 하나) + "지금은 파일을 하나씩만 읽습니다.",
 *     off(mode_off) = 꺼짐 안내 + [직접 쓰기].
 *   여러 파일(new): 고른 자료 목록 — 줄마다 이름 · 크기 · [위로] [아래로] [자료 빼기], "파일 n/6", 워드 · 한글은 이 기기에서 글자로, PDF · 사진은 파일째.
 *     차례 그대로 AI 에 간다. 상한은 ../make-from-files.ts(서버 request.ts 와 같음).
 *   보내기 전 되묻기: 글자 자료가 짧거나 규칙 읽기로 아무것도 못 읽으면 한 번만 "빠진 것만 알려 주세요" + 그 틀 필수 칸 → [넣고 읽기] · [이대로 읽기].
 *     열린 동안 아래 고정 줄 [자료 읽기]는 흐리게(막음) — 주 단추는 상자의 [넣고 읽기] 하나.
 *   수업 살펴보기 · 학습노트를 고르면 보내지 않고 글 만들기 화면(사진 얼굴 가리기)으로 안내한다.
 *   사람 이름 물음은 글 만들기 화면과 같은 상자 · 같은 글자(../ai-ask.ts askBox + ../ai-write.ts AI_TEXT).
 *   엑셀 · CSV 에 학생 이름 · 연락처로 보이는 열이 있으면(../sheet-people.ts findPeople) 자료 줄에서 "AI 에 보내지 않을 열"을 체크로 확정한다 —
 *     확정하기 전에는 [자료 읽기]도 글 만들기로 넘기기도 하지 않는다. 뺀다고 한 열만 빠지고 나머지는 그대로 간다(총괄 결정 12-24).
 *   문서 속 그림의 얼굴 찾기가 애매하면(../doc-images.ts faceVerdict unsure — 총괄 결정 12-23) 보내기 전에 그림을 작게 보이며 묻는다:
 *     [사람이 없습니다] = 그 그림을 글자 읽기에만 보낸다(사진으로 싣는 길은 지금처럼 얼굴 가리기 — write.ts docPhotoBox),
 *     [사람이 있습니다] · 답하지 않고 다시 [자료 읽기] = 지금처럼 읽지 않고 사진 후보. 답은 자료 기록(extract.face_answers)에 남는다.
 */
import type { AdminContext } from '../boot';
import { h, uid } from '../dom';
import { setFieldError } from '../field-error';
import { DOC_ERROR_TEXT, DOC_WARNING_TEXT } from '../doc-extract';
import { HWP_ERROR_TEXT } from '../hwp-extract';
import { DOC_IMAGE_LIMITS, DOC_PHOTO_TEXT, FACE_ASK_TEXT, FACE_FAIL_TEXT, docImageName, docImagesLine, extractDocImages, faceVerdict, pdfImagesLine, pickDocReads, type DocImagesResult, type FaceVerdict } from '../doc-images';
import { runExtract } from '../file-extract';
import { ENCODING_LABEL, TEXT_DECODE_MESSAGE, cutText, decodeText } from '../text-decode';
import { MAX_EDGE, resizeImage } from '../media';
import { AI_TEXT, AI_WAIT_MS, openAsks, setAnswer, type AskItem, type NameAnswers } from '../ai-write';
import { askBox, focusAsk, revealAbove } from '../ai-ask';
import { HOLD_PRIMARY, applyHold, holdOf, waitingAsk } from '../ask-hold';
import { kstDate } from '../editor/memo-fill';
import {
  MF_FAIL,
  MF_LIMITS,
  MF_TEXT,
  MF_DAILY,
  gateHref,
  gateLabel,
  gateWhere,
  badTypeText,
  isGated,
  kindChoices,
  pickFile,
  readExtractResponse,
  serverLevel,
  templateLabel,
  type DocFormat,
  type HangulFormat,
  type MfGated,
  type MfResult,
  type ServerLevel,
  type SourceKind,
} from '../make-from-read';
import { serverKindHint } from '../make-from-read';
import { readMemo } from '../memo-parse';
import { nameShaped } from '../make-from-direct';
import { PDF_TEXT_WORDS, partial, type PdfText } from '../pdf-text';
import { PDF_SEND_TEXT, type PdfAnswer, type PdfFaceCheck } from '../pdf-send';
import type { PdfReady } from '../pdf-pages';
import { LIST_WHY, applyDocPeople, columnNames, docPeople } from '../name-list';
import { SHEET_ERROR_TEXT, applyPeople, type SheetDraft } from '../sheet-extract';
import { PEOPLE_TEXT, type PeopleColumn } from '../sheet-people';
import { MF_FILES_TEXT, addBlock, countText, carryTexts, docFormat, filesOf, isDoc, joinTexts, maskSource, moveItem, sendBlock, tabTables, withoutItem, type MfItem } from '../make-from-files';
import { MF_ASK_TEXT, askLines, beforeAsks, daysChoice, readDays, tooThin, type AskField } from '../make-from-ask';
import { readClassTable } from '../make-from-classes';
import type { TemplateCode } from '../../post-template';

import { AI_OFF_TEXT } from '../ai-switch';

export const EXTRACT_FUNCTION = 'ai-extract';
/** 서버 판 확인 기다림 상한(넘으면 옛 화면) */
export const PROBE_WAIT_MS = 8000;
const LEVEL_KEY = 'weiz.admin.mf-level';

export type Done = Extract<MfResult, { kind: 'done' }>;

export interface Chosen extends MfItem {
  file: File;
  note?: string;
  /** 뽑을 때 빼고 읽은 것(머리글 · 잘림 등 — 그림은 docImages 줄로 따로) */
  warnings?: string[];
  /** 문서 속 그림을 읽지 않음 */
  images?: boolean;
  /** PDF: 이 기기에서 뽑은 글자의 상태(글자는 text) — 못 뽑았으면 까닭 */
  pdf?: PdfText;
  /** 문서 속 그림(사진 후보 — 글 만들기 사진 칸에서 고른다, ../doc-images.ts). 글자가 있을 만한 그림만 문서당 몇 장 AI 가 함께 읽는다(pickDocReads) */
  pics?: DocImagesResult;
  /** 옛 판(하나씩)에서 이 파일이 바꾼 앞 파일 이름(말없이 바뀌지 않게 알린다) */
  replaced?: string;
  /** 한글 파일 형식(파일 앞머리로 고른 것) */
  format?: HangulFormat;
  /** 엑셀에서 학생 이름 · 연락처로 보이는 열과 사용자의 체크(화면 메모리에만) */
  people?: PeopleChoice;
}
export interface PeopleChoice {
  draft: SheetDraft;
  list: readonly PeopleColumn[];
  /** AI 에 보내지 않을 후보 id */
  drop: readonly string[];
  /** [빼고 넣기]를 눌러 확정했다 */
  done: boolean;
  /** 글자 상한 */
  max: number;
  /** 모두 빼면 남는 것이 없다는 안내 */
  error: string;
  /** 문서(한글 · 워드 · 텍스트)의 표에서 고르는 것이면 뽑은 글 그대로(화면 메모리에만) */
  doc?: string;
}
/** 확정한 문서 표의 열 이름들: out = 뺀 열의 이름(표 밖에 또 있으면 묻고 가린다), plain = 이름 열이 아니라고 체크를 푼 애매한 열의 낱말 */
export function peopleWords(items: readonly Chosen[]): { out: string[]; plain: string[] } {
  const docs = items.flatMap((c) => (c.people?.doc !== undefined && c.people.done ? [c.people] : []));
  const pick = (f: (p: PeopleChoice, x: PeopleColumn) => boolean) => docs.flatMap((p) => columnNames(p.draft.sheets, p.list.filter((x) => f(p, x))));
  const out = pick((p, x) => p.drop.includes(x.id));
  return { out, plain: pick((p, x) => !p.drop.includes(x.id) && !x.sure).filter((w) => !out.includes(w)) };
}
/** 글자를 이 기기에서 뽑지 못한 PDF(스캔 · 글자 정보 없음) */
export const unreadPdfs = (items: readonly Chosen[]): Chosen[] => items.filter((c) => c.kind === 'pdf' && !c.text);
/** 이 기기에서 다 읽지 못한 PDF(스캔 · 일부 쪽만 스캔 · 60쪽 넘음) — AI 가 읽으면 더 나오는 것 */
export const pdfsForAi = (items: readonly Chosen[]): Chosen[] => items.filter((c) => c.kind === 'pdf' && (!c.text || partial(c.pdf)));
/** 일부 쪽만 읽은 PDF 마다 못 읽은 쪽 한 줄. ai = 첫 PDF 는 AI 가 읽었다(글자로 넣은 둘째 PDF 만) */
export const pdfGaps = (items: readonly Chosen[], ai: boolean): string[] => items.filter((c) => !ai || c.kind !== 'pdf').flatMap((c) => PDF_TEXT_WORDS.gaps(c.name, c.pdf) || []);
/** 이 기기에서 읽은 글자(문서 · PDF · 메모 · 되묻기 답) — [직접 쓰기]가 가져가는 글 */
export const directText = (st: Pick<InputState, 'items' | 'memo' | 'beforeValues'>): string => [carryTexts(st.items, st.memo), askLines(st.beforeValues)].filter((x) => x.trim()).join('\n');
/** 보내지 않을 열을 아직 확정하지 않은 자료 자리(없으면 -1) */
export const peopleOpen = (items: readonly Chosen[]): number => items.findIndex((c) => c.people && !c.people.done);

/** 고른 파일 하나의 "하는 중". heic: 아이폰 사진 바꾸기(그동안 고르기 단추도 막는다) */
export interface Working {
  name: string;
  heic: boolean;
}

export interface InputState {
  items: Chosen[];
  memo: string;
  /**
   * 고른 뒤 아직 목록에 들어가지 않은 파일(읽는 중 · 바꾸는 중 · 차례를 기다리는 중) — "하는 중"은 여기 한 곳에서만 센다.
   * 하나라도 있으면 [자료 읽기] · 되묻기 단추 · 글 만들기로 넘기는 관문 단추를 모두 막는다(그 파일이 말없이 빠지지 않게 — PR 340 증분 채점).
   */
  working: readonly Working[];
  /** 넣지 못한 파일마다 까닭 한 줄. 하는 중인 파일이 없을 때 새로 고르면 비운다(기다리던 다음 파일은 지우지 않는다 — PR 342 채점 −2) */
  fileErrors: readonly string[];
  busy: boolean;
  error: string;
  answers: NameAnswers;
  /** 칸 이름이라 묻지 않고 "이름이 아닙니다"로 답해 둔 낱말(label-words.ts) */
  labels: string[];
  asks: AskItem[];
  level: ServerLevel | 'checking';
  /** 무엇을 만들까요(빈 값 = 모름, AI 가 고름) */
  kindHint: string;
  /** 보내기 전 되묻기: none(아직) · open(보이는 중) · done(한 번 보였음 — 다시 묻지 않음) */
  before: 'none' | 'open' | 'done';
  beforeValues: Record<string, string>;
  /** 보낸 자료 글(가린 뒤, 파일만이면 '') — 원문 나란히 보기 */
  sent: string;
  source: SourceKind;
  /** 워드 하나가 아닌 글자 자료면 그 모양(자료 기록 file — 한글 · 텍스트 · 여러 문서 · 긴 메모) */
  file: DocFormat | null;
  /** 프로그램이 읽은 반 표 안내(넘침 · 못 읽은 표) — ③ 에 보인다 */
  classNotes: string[];
  /** 이름 물음을 연 단추: 'direct' = [직접 쓰기] · 관문(답하지 않은 낱말은 가려서 넣는다), 'read' = [자료 읽기](모두 답해야 보낸다) */
  askFor: 'read' | 'direct';
  /** [직접 쓰기]로 이미 보인 물음(낱말들) — 같은 물음을 두 번 막지 않는다 */
  directSeen: string;
  /** 이름 물음에 다 답하기 전에 [자료 읽기]를 다시 눌렀다(글 만들기와 같은 알림 띠) */
  askFirst: boolean;
  /** AI 스위치가 꺼짐(ai_limits.enabled = false — ../ai-switch.ts, 관리자 점검 1218 F1). 못 읽으면 false(지금 화면 그대로) */
  aiOff: boolean;
  /** 메모 칸에 붙여 넣은 글이 상한을 넘어 잘렸다는 안내(빈 글 = 없음) */
  memoNote: string;
  /**
   * 보낸 파일 차례의 열쇠(사진 · PDF = 자료 id, 문서 속 그림 = "id#n") — 응답 그림 갈래(image_kinds)를 사진 후보에 맞춘다(fileKind).
   * 화면 메모리에만.
   */
  fileKeys: string[];
  /** 문서 속 그림 가운데 얼굴 자동 찾기에 걸려 AI 에 보내지 않은 그림 열쇠(사람 사진 — 사진 후보, 얼굴 가리기를 거친다) */
  faceKeys: string[];
  /**
   * 문서 속 그림을 빼고 글자 · 표만 읽은 까닭 — ② · ③ 에 "그림 속 글자는 읽지 못했습니다"('' = 뺀 것 없음).
   * closed: 파일 읽기가 닫힌 서버(files_closed) · 옛 판, face: 얼굴 확인 프로그램이 열리지 않아 [그림 빼고 읽기]를 고름
   */
  picsUnread: '' | 'closed' | 'face';
  /** picsUnread 가 face 일 때 빼고 읽은 그림 수 — 다른 문서의 그림은 실렸을 수 있어 몇 장인지 적는다 */
  picsSkipped: number;
  /** 관문에서 [AI 로 PDF 읽고 넘기기]로 읽는 중인 사진 글 종류('' = 보통 읽기) — 읽히면 ② 를 거치지 않고 그 글 만들기로 */
  gateRead: MfGated | '';
  /** 얼굴이 있는지 확인하지 못한 쪽이 있어 보내기 전에 멈춘 PDF(id = 자료) */
  pdfAsk: { id: string; check: PdfFaceCheck; canDrop: boolean } | null;
  /** 그 물음의 답(자료 id → 답) */
  pdfAnswers: Record<string, PdfAnswer>;
  /** 얼굴 때문에 빼고 보낸 쪽을 말하는 줄('' = 뺀 쪽 없음) — ② · ③ · 넘겨받은 글 만들기 화면 */
  pdfNote: string;
  /** 얼굴 확인을 하지 못해 멈춘 문서 그림(열쇠) — ① 에 까닭 · [다시 시도] · [그림 빼고 읽기] */
  faceFailed: string[];
  /** [그림 빼고 읽기]로 빼기로 한 문서 그림(열쇠) — 확인하지 못했으므로 보내지 않는다 */
  faceSkipped: string[];
  /** 얼굴인지 애매해 물은 문서 그림(물은 차례, 화면 메모리에만 — 작은 그림 주소 포함) */
  faceAsks: FaceAsk[];
  /** 애매한 그림에 한 답(열쇠 → 답) */
  faceAnswers: Record<string, FaceAnswer>;
  /** 답 기록(그림 이름 · 답 · 누가 · 때) — 글 만들기로 넘길 때 자료 기록 extract.face_answers 로(post_sources.input, DB 칸 그대로) */
  faceLog: FaceLogEntry[];
}

export type FaceAnswer = 'person' | 'none';
export interface FaceAsk {
  key: string;
  name: string;
  url: string;
}
export interface FaceLogEntry {
  key: string;
  picture: string;
  answer: FaceAnswer;
  by: string;
  at: string;
}

export const emptyInput = (answers: NameAnswers): InputState => ({
  items: [],
  memo: '',
  working: [],
  fileErrors: [],
  busy: false,
  error: '',
  answers,
  labels: [],
  asks: [],
  level: 'checking',
  kindHint: '',
  before: 'none',
  beforeValues: {},
  sent: '',
  source: 'memo',
  file: null,
  classNotes: [],
  askFor: 'read',
  directSeen: '',
  askFirst: false,
  aiOff: false,
  memoNote: '',
  fileKeys: [],
  faceKeys: [],
  picsUnread: '',
  picsSkipped: 0,
  gateRead: '',
  pdfAsk: null,
  pdfAnswers: {},
  pdfNote: '',
  faceFailed: [],
  faceSkipped: [],
  faceAsks: [],
  faceAnswers: {},
  faceLog: [],
});

/** PDF 를 보내기 직전: 얼굴이 있는 쪽을 뺀 파일 · 물을 것(../pdf-pages.ts — 이때 처음 받는다). wait = 진행 한 줄 */
export async function pdfToSend(file: Blob, o: { answer?: PdfAnswer; wait?(text: string): void; stopped?(): boolean }): Promise<PdfReady> {
  const { readyPdf } = await import('../pdf-pages');
  return readyPdf(file, { answer: o.answer, stopped: o.stopped, progress: (n, of) => o.wait?.(PDF_SEND_TEXT.looking(n, of)), packing: () => o.wait?.(PDF_SEND_TEXT.packing) });
}

/** 얼굴이 있는지 확인하지 못한 PDF: 까닭 · [이 PDF 에 학생 얼굴 사진이 없습니다] · [확인하지 못한 쪽만 빼고 보내기] */
export function pdfAskBox(a: { check: PdfFaceCheck; canDrop: boolean }, name: string, off: boolean, onAnswer: (v: PdfAnswer) => void): HTMLElement {
  const button = (v: PdfAnswer, label: string, more: Record<string, string> = {}) =>
    h('button', { type: 'button', class: 'adm-btn', 'data-pdf-face-answer': v, 'data-mf-busy': '', disabled: off, onclick: () => onAnswer(v), ...more }, label);
  return h(
    'section',
    { class: 'adm-return-box', role: 'group', 'aria-labelledby': 'pdf-face-h', 'data-pdf-face-ask': '' },
    h('h3', { class: 'adm-return-box__t', id: 'pdf-face-h', tabindex: -1 }, PDF_SEND_TEXT.askTitle),
    h('p', {}, `${name}: ${PDF_SEND_TEXT.ask(a.check)}`),
    h('p', { class: 'adm-help', id: 'pdf-face-help' }, PDF_SEND_TEXT.sureHelp(a.check.faces.length > 0)),
    h('div', { class: 'adm-form__actions' }, a.canDrop ? button('drop', PDF_SEND_TEXT.drop) : null, button('sure', a.check.faces.length ? PDF_SEND_TEXT.sureRest : PDF_SEND_TEXT.sure, { 'aria-describedby': 'pdf-face-help' })),
  );
}

/** 얼굴 자동 찾기(가리기 창과 같은 도구 — ../editor/mask/detect.ts). 찾으면 true(애매도 true — 묻지 않는 곳은 지금처럼 막는다), 없으면 false, 찾기가 실패하거나 늦으면 null */
export async function faceIn(blob: Blob): Promise<boolean | null> {
  const v = await faceCheck(blob);
  return v === null ? null : v !== 'none';
}

/** 얼굴 자동 찾기 + 나누기(../doc-images.ts faceVerdict: none · face · unsure). 찾기가 실패하거나 늦으면 null */
export async function faceCheck(blob: Blob): Promise<FaceVerdict | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), FACE_WAIT_MS);
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    canvas.getContext('2d')?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const { detectFaces } = await import('../editor/mask/detect');
    const boxes = await Promise.race([
      detectFaces(canvas, stop.signal),
      new Promise<never>((_, reject) => stop.signal.addEventListener('abort', () => reject(new Error('timeout')), { once: true })),
    ]);
    const size = { width: canvas.width, height: canvas.height };
    canvas.width = canvas.height = 0;
    return faceVerdict(boxes, size);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
/** 브라우저가 열 수 있는 그림인가(얼굴 확인 실패가 프로그램 탓인지 그림 탓인지 가른다) */
async function opens(blob: Blob): Promise<boolean> {
  try {
    (await createImageBitmap(blob)).close();
    return true;
  } catch {
    return false;
  }
}
/** 문서 그림 한 장의 얼굴 찾기를 기다리는 최대 시간(첫 장은 찾기 도구 받기 포함) */
const FACE_WAIT_MS = 20_000;

export interface InputHost {
  ctx: AdminContext;
  root: HTMLElement;
  announcer: HTMLElement;
  centerId: string | null;
  st: InputState;
  /** [직접 쓰기] 주소(들어온 목록을 따른다 — ?from=, ../make-from-read.ts makeFromBack) */
  writeHref: string;
  draw(focus?: string): void;
  errorLine(): HTMLElement;
  showError(message: string, field?: HTMLElement | null): void;
  /** 읽기가 끝남(② 로) */
  onDone(r: Done): void;
  /** 글 만들기 화면으로 떠났다 — 늦게 온 응답 · 스위치가 그 화면을 다시 그리지 않게 */
  gone(): boolean;
  /** [직접 쓰기]: 이 기기에서 읽은 글자 · 사진을 AI 없이 글 만들기로 가져간다(../make-from-direct.ts) */
  onDirect(): void;
  /** 관문 종류(수업 살펴보기 · 학습노트 · 센터 이모저모)를 ① 에서 고르고 [글 만들기에서 … 쓰기]: 읽지 않고 넣은 자료를 넘긴다 */
  onGate(t: MfGated): void;
}

/**
 * 관문 상자: 사진 얼굴 가리기가 있는 화면으로(읽은 글자 · 사진은 넘기지 않음 — 화면에 그렇게 적는다).
 * pass 를 주면 그 글을 넘기는 길(② · ③ 센터 이모저모 — make-from-handoff.ts): 안내 글을 바꾸고 링크를 누를 때 onGo 를 부른다.
 */
export function gateBox(t: MfGated, primary = true, pass: { note: string; onGo: (e: Event) => void } | null = null, pics = 0, pdf: { read: boolean; part: readonly string[]; unread: readonly string[]; send: string; onAi: () => void } | null = null, wait = false): HTMLElement {
  const label = gateLabel(t);
  const where = gateWhere(t);
  return h(
    'div',
    { class: 'adm-return-box', role: 'note', 'data-mf-gate': t },
    h('p', { class: 'adm-return-box__t' }, MF_TEXT.gate(label, where)),
    pass
      ? h('p', { class: 'adm-help', 'data-mf-gate-pass': '' }, pass.note)
      : h('p', { class: 'adm-help', 'data-mf-gate-notext': '' }, MF_TEXT.gateNoText),
    // 사진 후보(넣은 사진 · 캡처 · 문서 속 그림)도 넘어가지 않는다 — 말없이 사라지지 않게
    pics ? h('p', { class: 'adm-help', 'data-mf-gate-pics': String(pics) }, DOC_PHOTO_TEXT.gated(pics, label)) : null,
    pdf?.read ? h('p', { class: 'adm-help', 'data-mf-gate-pdf': 'read' }, PDF_TEXT_WORDS.gateRead) : null,
    ...(pdf?.part ?? []).map((line) => h('p', { class: 'adm-mf-warn', 'data-mf-gate-pdf': 'part' }, line)),
    pdf?.unread.length ? h('p', { class: 'adm-mf-warn', 'data-mf-gate-pdf': 'unread' }, PDF_TEXT_WORDS.gateNot(pdf.unread)) : null,
    // 누르면 실제로 보내는 것을 단추 바로 위에 그대로(PR 391 채점 (나))
    pdf?.send ? h('p', { class: 'adm-help', id: 'mf-gate-send', 'data-mf-gate-send': '' }, pdf.send) : null,
    pdf?.send
      ? h('p', {}, h('button', { type: 'button', class: 'adm-btn', disabled: wait, 'aria-describedby': 'mf-gate-send', 'data-mf-gate-ai': t, 'data-mf-busy': '', onclick: pdf.onAi }, PDF_TEXT_WORDS.gateAi))
      : null,
    h(
      'p',
      {},
      wait
        ? h('button', { type: 'button', class: `adm-btn${primary ? ' adm-btn--primary' : ''}`, disabled: true, 'aria-describedby': 'mf-gate-wait', 'data-mf-gate-go': t }, MF_TEXT.gateGo(label, where))
        : h('a', { class: `adm-btn${primary ? ' adm-btn--primary' : ''}`, href: gateHref(t), 'data-mf-gate-go': t, ...(pass ? { onclick: pass.onGo } : {}) }, MF_TEXT.gateGo(label, where)),
    ),
    wait ? h('p', { class: 'adm-help', id: 'mf-gate-wait', 'data-mf-gate-wait': '' }, MF_TEXT.gateWait) : null,
  );
}

const sizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

/** 파일 → base64(머리 "data:…;base64," 뗀 것) */
export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error ?? new Error('read'));
    r.readAsDataURL(blob);
  });
}

/** 서버 함수 부르기(던지지 않는다). raw = 응답 본문 그대로(판 확인용) */
async function invoke(ctx: AdminContext, body: Record<string, unknown>, waitMs: number): Promise<{ raw: unknown; status: number | null; timedOut: boolean }> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, waitMs);
  try {
    const { data, error } = await ctx.supabase.functions.invoke(EXTRACT_FUNCTION, { body, signal: ctrl.signal });
    if (!error) return { raw: data, status: 200, timedOut };
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      let parsed: unknown = null;
      try {
        parsed = await context.clone().json();
      } catch {
        // JSON 이 아닌 오류 본문: 상태 번호로만 나눈다
      }
      return { raw: parsed, status: context.status, timedOut };
    }
    return { raw: null, status: null, timedOut };
  } catch {
    return { raw: null, status: null, timedOut };
  } finally {
    clearTimeout(timer);
  }
}

/** 서버 판 확인(AI · 기록 없음 — 탭마다 한 번 기억). 글 만들기 화면의 그림 글자 읽기(text-pic-call.ts)도 같이 쓴다 */
export const readLevel = async (ctx: AdminContext): Promise<ServerLevel> => (await probeLevel(ctx)).level;

/** answered: 서버가 판을 답했다(끊김 · 늦음 · 오류면 false — 그때 level 은 어림한 old) */
async function probeLevel(ctx: AdminContext): Promise<{ level: ServerLevel; answered: boolean }> {
  try {
    const v = sessionStorage.getItem(LEVEL_KEY);
    if (v === 'new' || v === 'old' || v === 'off') return { level: v, answered: true };
  } catch {
    // 저장소를 못 쓰면 매번 확인
  }
  const r = await invoke(ctx, {}, PROBE_WAIT_MS);
  const level = serverLevel(r.raw);
  // 함수가 바르게 답한 것(200)만 판으로 친다 — 꺼짐(mode_off) · 옛 판도 200 이다. 오류(401 · 503 …)는 JSON 본문이 있어도 판이 아니다(PR 347 채점 −2)
  const answered = r.status === 200 && Boolean(r.raw && typeof r.raw === 'object');
  // 답한 판만 기억한다(끊김 · 늦음 · 오류는 다음 읽기 때 다시 확인)
  if (answered) {
    try {
      sessionStorage.setItem(LEVEL_KEY, level);
    } catch {
      // 저장소를 못 쓰면 기억하지 않음
    }
  }
  return { level, answered };
}

export async function callExtract(ctx: AdminContext, body: Record<string, unknown>): Promise<MfResult> {
  const r = await invoke(ctx, body, AI_WAIT_MS);
  if (r.status !== null) return readExtractResponse(r.raw, r.status);
  return { kind: 'failed', reason: r.timedOut ? 'timeout' : 'error', message: r.timedOut ? MF_FAIL.timeout : MF_FAIL.error };
}

/** 잘림 안내는 뽑은 결과 한 줄에 이미 있다 — 그림은 docImages 줄로, 나머지 경고(머리글 · 각주 등)만 */
const otherWarnings = (warnings: readonly string[], chars: number, limit: number) =>
  warnings.filter((w) => w !== DOC_WARNING_TEXT.truncated(limit, chars) && w !== DOC_WARNING_TEXT.mediaExcluded);

/** 되묻기 칸 입력 모양 → <input type> */
export const INPUT_TYPE: Readonly<Record<AskField['input'], string>> = { date: 'date', time: 'time', month: 'month', grade: 'text', days: 'text', subject: 'text', text: 'text', notice_kind: 'text', adm_category: 'text' };
export const INPUT_HELP: Partial<Record<AskField['input'], string>> = { grade: '예: 초5', days: '예: 화, 목 · 화목', subject: '수학 · 과학 가운데 하나(글 만들기는 이 둘만 받습니다)', notice_kind: '예: 휴원 · 일정 변경 · 행사 · 안내', adm_category: '영재학교 · 과학고 · 영재교육원 · 일반 가운데 하나' };

/** 요일 칸 아래 알림 자리(처음에는 숨김). 고쳐 쓰면 지운다 */
export function daysError(input: HTMLInputElement, key: string): HTMLElement {
  const el = h('div', { id: `${input.id}-e`, role: 'alert', hidden: true, 'data-mf-days-error': key });
  input.addEventListener('input', () => {
    el.hidden = true;
    el.replaceChildren();
    input.removeAttribute('aria-invalid');
  });
  return el;
}
/** 되묻기 답의 요일 칸을 요일로 읽을 수 있는지. 못 읽으면 그 칸에서 알리고 초점을 옮긴 뒤 false */
export function daysOk(root: HTMLElement, attr: string, values: Readonly<Record<string, string>>): boolean {
  const bad = Object.keys(values).filter((k) => k.endsWith('.days') && values[k].trim() && !readDays(values[k]));
  for (const k of bad) {
    const input = root.querySelector<HTMLInputElement>(`[${attr}="${k}"]`);
    const el = root.querySelector<HTMLElement>(`[data-mf-days-error="${k}"]`);
    // 다른 종류로 바꿔 화면에 없는 칸의 답은 막지 않는다
    if (!input || !el) continue;
    const two = daysChoice(values[k]);
    el.replaceChildren(h('p', { class: 'adm-form__error' }, two ? two.ask : MF_ASK_TEXT.daysBad));
    if (two) {
      // "화-목"은 뜻이 둘 — 고르면 칸에 그 요일을 적어 준다(사람이 보고 [넣고 읽기] · [칸에 넣기])
      const pick = (name: string, days: string[], label: string) =>
        h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-mf-days-pick': name, onclick: () => {
          input.value = days.join(', ');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.focus();
        } }, label);
      el.append(h('div', { class: 'adm-form__actions' }, pick('list', two.list, two.list.join(' · ')), pick('range', two.range, two.range.join(' · '))));
    }
    el.hidden = false;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    return false;
  }
  return true;
}

export function makeInput(host: InputHost): { drawInput(): void; redraw(): void; goOff(fromRead?: boolean): void; probe(): Promise<void> } {
  const { ctx, root, announcer, st } = host;
  const choices = kindChoices(host.centerId, ctx.isOwner);
  /** 관문 틀은 센터 이야기 — 센터가 정해졌을 때만 고르기에 보인다 */
  const gated: MfGated[] = host.centerId ? ['class_look', 'study_note', MF_DAILY] : [];
  // 글 만들기 화면의 [자료로 만들기] 고리(?kind=)로 왔으면 그 종류를 골라 둔다(고를 수 있는 종류만)
  const kindParam = new URLSearchParams(location.search).get('kind') ?? '';
  if (!st.kindHint && ((choices as readonly string[]).includes(kindParam) || (gated as readonly string[]).includes(kindParam))) st.kindHint = kindParam;
  /** 자료 읽기를 지금 쓸 수 없다(AI 스위치 꺼짐 · 서버 판 꺼짐) — 읽기 · 되묻기 단추를 그리지도 받지도 않는다. 파일 고르기 · 메모는 그대로(이 기기에서만 읽어 [직접 쓰기]로) */
  const closed = () => st.aiOff || st.level === 'off';
  // 꺼짐이면 서버에 보내지 않으므로 서버 판의 상한(파일 하나 · 12,000자)을 따르지 않는다
  const rules = (): ServerLevel => (st.level === 'new' || closed() ? 'new' : 'old');
  const limit = () => (rules() === 'new' ? MF_LIMITS.docxWide : MF_LIMITS.docx);
  let seq = 0;
  /** 고른 차례대로 하나씩(앞 파일이 끝난 뒤 다음) — 동시에 읽다 앞 것을 버리지 않는다 */
  let queue: Promise<void> = Promise.resolve();
  const working = () => st.working.length > 0;
  const finish = (w: Working) => {
    st.working = st.working.filter((x) => x !== w);
  };

  /** 다시 그리되 메모 칸 초점 · 글자 자리는 지킨다(판 확인이 늦게 와도 쓰던 것이 끊기지 않게) */
  /**
   * 다시 그린 뒤에도 같은 칸 · 단추를 찾을 이름: 그 마디의 data-* 값(만들 때마다 바뀌는 uid id 는 쓰지 않는다) + 물음 줄 · 파일 줄 안이면 그 줄.
   * 판 확인(checking → old · new)이 늦게 와 다시 그려도 되묻기 칸 · 물음 단추에 있던 초점과 글자 자리가 남게(고치기 전부터 — PR 333 보고).
   */
  function focusKey(a: Element): string | null {
    const own = (el: Element) =>
      [...el.attributes]
        .filter((x) => x.name.startsWith('data-') && x.name !== 'data-mf-busy')
        .map((x) => `[${x.name}="${CSS.escape(x.value)}"]`)
        .join('');
    const self = own(a) || (a.id && !a.id.startsWith('adm-') ? `#${CSS.escape(a.id)}` : '');
    if (!self) return null;
    const row = a.parentElement?.closest('[data-ai-ask-item], [data-mf-face-item], [data-mf-item]');
    return row && root.contains(row) ? `${own(row)} ${a.localName}${self}` : `${a.localName}${self}`;
  }

  function redraw(): void {
    const a = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
    const inside = Boolean(a && root.contains(a));
    const key = a && inside ? focusKey(a) : null;
    const typed = a && inside && (a.localName === 'textarea' || (a.localName === 'input' && /^(text|search|tel|url|email|password|)$/.test(a.type)));
    const sel = typed ? { s: a.selectionStart, e: a.selectionEnd } : null;
    // 칸 아래 오류 글(메모 칸)은 다시 그리면 사라지고 상자에만 남았다 — 같은 칸에 다시 붙인다. 이미 고친 오류(상자 · 칸 글 모두 없음)는 되살리지 않는다
    const wrong = [...root.querySelectorAll('[aria-invalid="true"]')].find((x) => x.parentElement?.querySelector('[data-field-error]'));
    const wrongKey = wrong ? focusKey(wrong) : null;
    if (st.error && !wrong && root.querySelector<HTMLElement>('[data-mf-error]')?.hidden) st.error = '';
    host.draw();
    const again = wrongKey && st.error ? root.querySelector<HTMLElement>(wrongKey) : null;
    if (again && setFieldError(again, st.error)) {
      const box = root.querySelector<HTMLElement>('[data-mf-error]');
      if (box) {
        box.hidden = true;
        box.textContent = '';
      }
    }
    const m = key ? root.querySelector<HTMLInputElement | HTMLTextAreaElement>(key) : null;
    if (m) {
      m.focus({ preventScroll: true });
      if (sel && sel.s !== null && sel.e !== null && 'setSelectionRange' in m) {
        try {
          m.setSelectionRange(sel.s, sel.e);
        } catch {
          // 글자 자리를 받지 않는 칸(date 등)
        }
      }
    } else if (inside && !root.contains(document.activeElement)) {
      // 누르던 칸 · 단추(되묻기 상자 등)가 꺼짐으로 사라졌다: 초점을 잃지 않게 꺼짐 안내로
      root.querySelector<HTMLElement>('[data-ai-off], [data-mf-off]')?.focus({ preventScroll: true });
    }
  }

  /**
   * AI 가 꺼졌다(늦은 스위치 응답 · 서버 ai_off · 읽는 도중 꺼진 뒤 실패): 꺼짐 화면으로 바꾼다(적어 둔 메모 · 되묻기 답은 그대로).
   * fromRead: [자료 읽기] · [넣고 읽기]를 눌러 단추가 잠기며 초점이 몸통으로 빠졌으면 꺼짐 안내로 옮긴다(PR #252 권고 #1).
   * 초점이 메모 칸 등에 남아 안내를 읽지 않으면 화면 읽기에 알린다(권고 #2).
   */
  function goOff(fromRead = false): void {
    if (host.gone()) return;
    st.aiOff = true;
    st.error = '';
    redraw();
    const box = root.querySelector<HTMLElement>('[data-ai-off]');
    if (!box) return;
    const a = document.activeElement;
    if (fromRead && (!a || a === document.body)) box.focus({ preventScroll: true });
    if (document.activeElement !== box) announcer.textContent = [...box.querySelectorAll('p')].map((p) => p.textContent).join(' ');
  }

  /** 지금 하는(마지막으로 한) 판 확인과, 서버가 판을 답했는지 */
  let probing: Promise<void> | null = null;
  let levelKnown = false;
  const probe = (): Promise<void> => (probing = probeOnce());

  /**
   * 판을 알 때까지 기다린다 — 자료를 뽑기 전 · 보내기 전에.
   * 판 확인이 끝나기 전에 올리고 [자료 읽기]를 누르면 옛 판으로 보고 문서 속 그림 · 고른 종류 · 반 표를 말없이 뺐다(실제 시험 12-24 F14 — 판 확인 2.7초).
   * 답이 없었으면 한 번 더 확인하고, 그래도 없으면 옛 판으로 간다.
   */
  async function levelReady(): Promise<void> {
    if (levelKnown || closed()) return;
    if (probing && st.level === 'checking') await probing;
    if (!levelKnown) await probe();
  }

  async function probeOnce(): Promise<void> {
    const { level, answered } = await probeLevel(ctx);
    levelKnown = answered;
    if (level === st.level) return;
    st.level = level;
    if (host.gone()) return;
    if (!root.querySelector('[data-mf-stage="input"]') || st.busy) return;
    redraw();
  }

  function showFileError(...messages: string[]): void {
    // 옛 화면(하나만)은 지금처럼 고른 것을 비우고, 여러 파일 화면은 고른 목록을 둔다
    if (rules() === 'old') st.items = [];
    st.busy = false;
    st.fileErrors = messages;
    host.draw('[data-mf-pick-file]');
  }

  /** 옛 판: 이번에 고른 파일이 바꿀 앞 파일 이름(choose 가 처음에 잡아 둔다 — 문서는 읽기 전에 목록을 비우므로) */
  let replacing: string | undefined;
  function add(chosen: Chosen): void {
    // 문서의 표에 이름 · 연락처로 보이는 열이 있으면 엑셀처럼 넣지 않을 열을 확인한다(처음에 모두 체크)
    const doc = isDoc(chosen.kind) && !chosen.people && chosen.text ? docPeople(chosen.text) : null;
    const c: Chosen = doc?.list.length ? { ...chosen, people: { draft: { sheets: doc.sheets, warnings: [], unread: [] }, list: doc.list, drop: doc.list.map((x) => x.id), done: false, max: 0, error: '', doc: chosen.text } } : chosen;
    if (rules() === 'old') {
      st.items = [replacing && replacing !== c.name ? { ...c, replaced: replacing } : c];
      replacing = undefined;
    } else st.items = [...st.items, c];
  }

  const isHeic = (f: File): boolean => {
    const p = pickFile(f);
    return p.kind === 'bad' && (p.code === 'heic' || p.code === 'convert');
  };

  /**
   * 아이폰 HEIC · GIF · BMP · AVIF 를 이 기기에서 올릴 수 있는 사진(WebP · JPG)으로 바꾼다 — 브라우저가 열 수 있을 때만(HEIC 는 아이폰 · 맥 사파리). 움직이는 그림은 첫 장면.
   * 사진을 보낼 때 쓰는 것과 같은 줄이기(../media.ts resizeImage)라 위치 정보도 남지 않는다. 못 열면 null(안내).
   */
  async function openPhoto(f: File): Promise<File | null> {
    if (f.size <= 0 || f.size > MF_LIMITS.fileBytes) return null;
    try {
      const r = await resizeImage(f);
      return new File([r.blob], `${f.name.replace(/\.(?:hei[cf]|gif|bmp|avif)$/i, '')}.${r.ext}`, { type: r.type });
    } catch {
      return null;
    }
  }

  /** 이어서 고른 파일 수(하는 중인 파일이 없을 때 새로 고르면 다시 센다) — 둘 이상이면 까닭 앞에 파일 이름을 적는다 */
  let picks = 0;
  /** 못 넣은 파일의 까닭을 앞 파일 것 뒤에 덧붙여 보인다 */
  function failFile(name: string, why: string): void {
    showFileError(...st.fileErrors, picks > 1 ? MF_TEXT.notAdded(name, why) : why);
  }

  /** 고른 파일들을 차례에 세운다. 여러 개면 앞 파일이 막힌 곳에서 멈추고 그 까닭을 보인다 */
  function chooseAll(files: readonly File[]): void {
    const jobs = files.map((f) => ({ f, w: { name: f.name, heic: isHeic(f) } }));
    const waiting = working();
    if (!waiting) st.fileErrors = [];
    picks = (waiting ? picks : 0) + jobs.length;
    st.working = [...st.working, ...jobs.map((j) => j.w)];
    // 앞 파일을 기다려야 하면 이 파일도 기다리는 중임을 바로 보인다
    if (waiting) host.draw();
    queue = queue.then(async () => {
      for (const { f, w } of jobs) {
        const failed = st.fileErrors.length;
        try {
          await choose(f, w);
        } catch {
          finish(w);
          failFile(f.name, MF_TEXT.fileUnread);
        }
        finish(w);
        if (st.fileErrors.length > failed) break;
      }
      const rest = jobs.filter((j) => st.working.includes(j.w));
      if (!rest.length) return;
      for (const j of rest) {
        finish(j.w);
        failFile(j.w.name, MF_TEXT.notTried);
      }
    });
  }

  /**
   * 둘째 PDF: 서버는 PDF 하나만 통째로 읽는다. 글자가 있는 PDF 면 이 기기에서 글자를 뽑아 글자 자료로 함께 넣는다(AI 부르기 수는 그대로).
   * 글자가 없으면(스캔) 넣지 않고 까닭과 할 일을 말한다.
   */
  async function secondPdf(f: File, job: Working, fail: (message: string) => void): Promise<void> {
    const textBlock = addBlock(st.items, 'txt', Boolean(st.memo.trim()), 'new');
    if (textBlock) return fail(MF_FILES_TEXT[textBlock]);
    host.draw();
    announcer.textContent = MF_TEXT.picking(f.name);
    const { extractPdfImages, readPdfText } = await import('../pdf-images');
    const bytes = new Uint8Array(await f.arrayBuffer());
    const pdf = await readPdfText(bytes);
    if (pdf.state !== 'text') return fail(pdf.state === 'locked' ? PDF_TEXT_WORDS.locked : PDF_TEXT_WORDS.secondNot(pdf.state));
    const pics = await extractPdfImages(bytes);
    const c = cutText(pdf.text, limit());
    add({ id: `mf${++seq}`, name: f.name, size: f.size, kind: 'txt', file: f, text: c.text, pdf, pics, note: `${PDF_TEXT_WORDS.second(pdf)}${c.cut ? ` 뒷부분은 ${limit().toLocaleString('en-US')}자에서 잘렸습니다.` : ''}` });
    finish(job);
    st.asks = [];
    st.before = st.before === 'open' ? 'none' : st.before;
    // 둘째 PDF 의 표에도 이름 열이 있으면 다른 문서처럼 먼저 고르게 한다
    const last = st.items.length - 1;
    if (peopleOpen(st.items) === last) showPeople(last);
    else host.draw(`[data-mf-item="${last}"] [data-mf-drop]`);
    announcer.textContent = `${MF_TEXT.chosen}: ${f.name}`;
  }

  async function choose(picked: File, job: Working): Promise<void> {
    st.error = '';
    if (!levelKnown) {
      // 글자 상한 · 함께 넣기 · 그림 읽기가 서버 판에 달렸다: 읽는 중으로 보이며 판을 기다린다
      host.draw();
      announcer.textContent = MF_TEXT.picking(picked.name);
      await levelReady();
    }
    replacing = rules() === 'old' ? st.items[0]?.name : undefined;
    let f = picked;
    let p = pickFile(f);
    let note: string | undefined;
    /** 끝(못 읽음): 하는 중에서 빼고 까닭을 보인다 */
    const fail = (message: string) => {
      finish(job);
      failFile(picked.name, message);
    };
    if (p.kind === 'bad' && (p.code === 'heic' || p.code === 'convert')) {
      const heic = p.code === 'heic';
      if (f.size > MF_LIMITS.fileBytes) return fail(MF_TEXT.tooBig);
      host.draw();
      announcer.textContent = MF_TEXT.heicPicking(f.name);
      const photo = await openPhoto(f);
      if (photo) {
        f = photo;
        p = pickFile(f);
        note = heic ? MF_TEXT.heicDone : MF_TEXT.convertDone;
      }
    }
    if (p.kind === 'bad') return fail(p.code === 'size' ? MF_TEXT.tooBig : p.code === 'empty' ? MF_TEXT.empty : p.code === 'heic' ? MF_TEXT.heic : p.code === 'convert' ? MF_TEXT.convertFail : badTypeText(f.name));
    if (rules() === 'new') {
      const block = addBlock(st.items, p.kind, Boolean(st.memo.trim()), 'new');
      if (block === 'pdf') return secondPdf(f, job, fail);
      if (block) return fail(MF_FILES_TEXT[block]);
    }
    const id = `mf${++seq}`;
    if (p.kind === 'txt') {
      // 텍스트: 글자 깨짐 없이(BOM · UTF-8 · UTF-16 · CP949 — ../text-decode.ts). 모르면 읽지 않고 쉬운 안내. 상한은 워드와 같다
      const r = decodeText(new Uint8Array(await f.arrayBuffer()));
      if (!r.ok) return fail(TEXT_DECODE_MESSAGE[r.code]);
      const max = limit();
      const c = cutText(tabTables(r.text), max);
      if (rules() === 'old') st.items = [];
      add({ id, name: f.name, size: f.size, kind: 'txt', file: f, text: c.text, note: MF_TEXT.txtRead(ENCODING_LABEL[r.encoding], c.length, c.cut, max) });
    } else if (p.kind === 'sheet') {
      // 엑셀 · CSV: 이 기기에서 표 글자만(../sheet-extract.ts) — 숨긴 줄 · 학생 이름 열은 빼고 알린다
      if (rules() === 'old') st.items = [];
      host.draw();
      announcer.textContent = MF_TEXT.picking(f.name);
      const max = limit();
      const r = await runExtract('sheet', new Uint8Array(await f.arrayBuffer()), undefined, max);
      if (r === 'timeout') return fail(SHEET_ERROR_TEXT.too_complex);
      if (!r.ok) return fail(r.message);
      const base = { id, name: f.name, size: f.size, kind: 'sheet' as const, file: f, text: r.text };
      // 후보가 있으면 확정할 때 글과 안내를 만든다(peopleDone)
      if (r.people.length) add({ ...base, people: { draft: r.draft, list: r.people, drop: r.people.filter((x) => x.sure).map((x) => x.id), done: false, max, error: '' } });
      else add({ ...base, warnings: otherWarnings(r.warnings, r.stats.charCount, max), note: MF_TEXT.sheetRead(r.stats, max) });
    } else if (p.kind === 'docx' || p.kind === 'hwp') {
      // 읽는 중 표시(뽑기는 일꾼 스레드 — 화면이 굳지 않는다). 그 사이 고른 파일은 이 파일이 끝난 뒤 이어서 읽는다
      if (rules() === 'old') st.items = [];
      host.draw();
      announcer.textContent = MF_TEXT.picking(f.name);
      const bytes = new Uint8Array(await f.arrayBuffer());
      const max = limit();
      const wide = max === MF_LIMITS.docx ? undefined : max;
      // 이름은 .docx 인데 속은 한글(또는 그 반대)인 파일도 앞머리로 다시 고른다
      const doc = p.kind === 'docx' ? await runExtract('docx', bytes, undefined, wide) : null;
      if (doc === 'timeout') return fail(MF_TEXT.tooComplex);
      const docIsHangul = doc && !doc.ok && (doc.code === 'unsupported_hwp' || doc.code === 'unsupported_ole2');
      const hwp = p.kind === 'hwp' || docIsHangul ? await runExtract('hwp', bytes, undefined, wide) : null;
      if (hwp === 'timeout') return fail(MF_TEXT.tooComplex);
      // 문서 속 그림(사진 후보): 글자를 읽은 형식으로 꺼낸다(AI 에 보내지 않음)
      const picsOf = async (format: 'docx' | 'hwpx' | 'hwp') => extractDocImages(bytes, format);
      if (hwp?.ok) {
        const pics = await picsOf(hwp.format);
        add({
          pics,
          id,
          name: f.name,
          size: f.size,
          kind: 'hwp',
          format: hwp.format,
          file: f,
          text: hwp.text,
          warnings: otherWarnings(hwp.warnings, hwp.stats.charCount, max),
          images: hwp.warnings.includes(DOC_WARNING_TEXT.mediaExcluded),
          note: MF_TEXT.hwpRead(hwp.format, hwp.stats, max),
        });
      } else if (hwp && p.kind === 'hwp') {
        // 한글이라 했는데 속이 워드면 워드로 읽는다
        const asDoc = hwp.code === 'not_hwp' ? await runExtract('docx', bytes, undefined, wide) : null;
        if (asDoc === 'timeout') return fail(MF_TEXT.tooComplex);
        if (!asDoc?.ok) return fail(HWP_ERROR_TEXT[hwp.code] ?? MF_TEXT.hwp);
        const pics = await picsOf('docx');
        add({ ...docxChosen(id, f, asDoc.text, asDoc.stats, asDoc.warnings, max), pics });
      } else if (doc && !doc.ok) {
        return fail(hwp && hwp.code !== 'not_hwp' ? HWP_ERROR_TEXT[hwp.code] : (DOC_ERROR_TEXT[doc.code] ?? doc.message));
      } else if (doc?.ok) {
        const pics = await picsOf('docx');
        add({ ...docxChosen(id, f, doc.text, doc.stats, doc.warnings, max), pics });
      }
    } else if (p.kind === 'pdf') {
      // PDF 속 그림(사진 후보 — ../pdf-images.ts): PDF 는 파일로 보내 AI 가 읽고, 꺼낸 그림은 AI 에 다시 보내지 않는다
      if (rules() === 'old') st.items = [];
      host.draw();
      announcer.textContent = MF_TEXT.picking(f.name);
      // 글자도 이 기기에서 뽑아 둔다(../pdf-text.ts) — AI 에는 파일째 가고, AI 없이 가져갈 때([직접 쓰기] · 사진 글 관문)만 쓴다
      const { extractPdfImages, readPdfText } = await import('../pdf-images');
      const bytes = new Uint8Array(await f.arrayBuffer());
      const pdf = await readPdfText(bytes);
      if (pdf.state === 'locked') return fail(PDF_TEXT_WORDS.locked);
      const pics = await extractPdfImages(bytes);
      add({ id, name: f.name, size: f.size, kind: 'pdf', file: f, pics, pdf, ...(pdf.text ? { text: pdf.text } : {}) });
    } else {
      add({ id, name: f.name, size: f.size, kind: p.kind, file: f, ...(note ? { note } : {}) });
    }
    finish(job);
    st.asks = [];
    st.before = st.before === 'open' ? 'none' : st.before;
    const last = st.items.length - 1;
    if (peopleOpen(st.items) === last) showPeople(last);
    else host.draw(`[data-mf-item="${last}"] [data-mf-drop]`);
    // 앞서 넣지 못한 파일이 있으면 까닭도 함께 알린다(이 알림이 앞 알림을 덮으므로)
    announcer.textContent = [`${MF_TEXT.chosen}: ${f.name}`, ...st.fileErrors].join('. ');
  }

  /** 보내지 않을 열 고르기 상자를 그리고 초점을 옮긴다(단추가 아래 고정 줄에 가리지 않게) */
  function showPeople(i: number): void {
    host.draw(`#mf-people-h-${st.items[i].id}`);
    const t = root.querySelector<HTMLElement>(`#mf-people-h-${st.items[i].id}`);
    revealAbove(t, t?.closest<HTMLElement>('[data-mf-people]'));
  }

  const setPeople = (c: Chosen, people: Partial<PeopleChoice>, rest: Partial<Chosen> = {}): void => {
    st.items = st.items.map((x) => (x.id === c.id && x.people ? { ...x, ...rest, people: { ...x.people, ...people } } : x));
  };

  /** 체크를 확정한다: 고른 열만 뺀 글을 다시 만든다(이름 물음 · 되묻기는 새 글로 다시) */
  function peopleDone(c: Chosen, i: number): void {
    const p = st.items.find((x) => x.id === c.id)?.people;
    if (!p) return;
    if (p.doc !== undefined) {
      const text = applyDocPeople(p.doc, p.list.filter((x) => p.drop.includes(x.id)));
      if (!text.trim()) {
        setPeople(c, { error: PEOPLE_TEXT.docEmpty });
        showPeople(i);
        return;
      }
      setPeople(c, { done: true, error: '' }, { text });
      return peopleSaid(p, i);
    }
    const r = applyPeople(p.draft, p.list.filter((x) => p.drop.includes(x.id)), p.max);
    if (!r.ok) {
      setPeople(c, { error: r.message });
      showPeople(i);
      return;
    }
    setPeople(c, { done: true, error: '' }, { text: r.text, warnings: otherWarnings(r.warnings, r.stats.charCount, p.max), note: MF_TEXT.sheetRead(r.stats, p.max) });
    peopleSaid(p, i);
  }

  function peopleSaid(p: PeopleChoice, i: number): void {
    st.asks = [];
    st.error = '';
    host.draw(`[data-mf-item="${i}"] [data-mf-people-change]`);
    announcer.textContent = peopleLines({ ...p, done: true }).join(' ');
  }

  const peopleName = (p: PeopleChoice, x: PeopleColumn): string => p.doc !== undefined ? `${p.draft.sheets.length > 1 ? `${p.draft.sheets[x.sheet].name} ` : ''}${PEOPLE_TEXT.name(x)}` : PEOPLE_TEXT.name(x, p.draft.sheets.length > 1 ? p.draft.sheets[x.sheet].name : '');
  /** 확정한 뒤 한 말 — 보내는 글과 같다 */
  function peopleLines(p: PeopleChoice): string[] {
    const names = (on: boolean) => p.list.filter((x) => p.drop.includes(x.id) === on).map((x) => peopleName(p, x));
    return [...(names(true).length ? [(closed() ? PEOPLE_TEXT.offDropped : PEOPLE_TEXT.dropped)(names(true))] : []), ...(names(false).length ? [PEOPLE_TEXT.kept(names(false))] : [])];
  }

  /** 엑셀에서 AI 에 보내지 않을 열 고르기: 열마다 머리 · 첫 값 세 개와 체크, 한 번 눌러 확정 */
  function peopleBox(c: Chosen, i: number): HTMLElement | null {
    const p = c.people;
    if (!p) return null;
    if (p.done) {
      return h(
        'div',
        { class: 'adm-ask', 'data-mf-people-done': String(p.drop.length) },
        ...peopleLines(p).map((t) => h('p', { class: 'adm-ask__ans' }, t)),
        h('div', { class: 'adm-ask__btns' }, h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-mf-people-change': '', 'aria-label': `${c.name}: ${PEOPLE_TEXT.change}`, onclick: () => {
          setPeople(c, { done: false });
          showPeople(i);
        } }, PEOPLE_TEXT.change)),
      );
    }
    const title = `mf-people-h-${c.id}`;
    const go = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-mf-people-ok': '', onclick: () => peopleDone(c, i) }, PEOPLE_TEXT.drop(p.drop.length));
    return h(
      'section',
      { class: 'adm-ask', role: 'group', 'aria-labelledby': title, 'data-mf-people': String(p.list.length) },
      h('h3', { class: 'adm-ask__title', id: title, tabindex: -1 }, closed() ? PEOPLE_TEXT.offTitle : PEOPLE_TEXT.title),
      h('p', { class: 'adm-help', id: `${title}-help`, 'data-mf-people-help': '' }, PEOPLE_TEXT.help),
      h(
        'ul',
        { class: 'adm-ask__list' },
        p.list.map((x, n) => {
          const id = `mf-people-${c.id}-${n}`;
          const box = h('input', { id, type: 'checkbox', class: 'adm-check__box', checked: p.drop.includes(x.id), 'data-mf-people-col': String(n), 'aria-describedby': `${id}-v` });
          box.addEventListener('change', () => {
            const now = st.items.find((y) => y.id === c.id)?.people?.drop ?? [];
            const drop = box.checked ? [...now, x.id] : now.filter((y) => y !== x.id);
            setPeople(c, { drop, error: '' });
            go.textContent = PEOPLE_TEXT.drop(drop.length);
            go.closest('[data-mf-people]')?.querySelector('[data-mf-people-error]')?.remove();
          });
          return h(
            'li',
            { class: 'adm-ask__item', 'data-mf-people-sure': x.sure ? '1' : '0' },
            h('label', { class: 'adm-check', for: id }, box, h('strong', {}, peopleName(p, x))),
            h('div', { id: `${id}-v` }, h('p', { class: 'adm-ask__ctx', 'data-mf-people-samples': '' }, PEOPLE_TEXT.samples(x)), x.sure ? null : h('p', { class: 'adm-mf-warn', 'data-mf-people-unsure': '' }, p.doc !== undefined ? PEOPLE_TEXT.docUnsure : PEOPLE_TEXT.unsure)),
          );
        }),
      ),
      p.error ? h('p', { class: 'adm-form__error', role: 'alert', 'data-mf-people-error': '' }, p.error) : null,
      h('div', { class: 'adm-ask__btns' }, go),
    );
  }

  function docxChosen(id: string, f: File, text: string, s: { charCount: number; tableCount: number; truncated: boolean }, warnings: string[], max: number): Chosen {
    return {
      id,
      name: f.name,
      size: f.size,
      kind: 'docx',
      file: f,
      text,
      warnings: otherWarnings(warnings, s.charCount, max),
      images: warnings.includes(DOC_WARNING_TEXT.mediaExcluded),
      note: `글자 ${s.charCount.toLocaleString('en-US')}자 · 표 ${s.tableCount}개${s.truncated ? ` · 뒷부분은 ${max.toLocaleString('en-US')}자에서 잘렸습니다` : ''}`,
    };
  }

  /** 물은 그림의 자료가 아직 목록에 있는가(뺀 자료의 물음은 보이지 않는다) */
  function liveFace(a: { key: string }): boolean {
    return st.items.some((c) => a.key.startsWith(`${c.id}#`));
  }

  /** 얼굴 확인 프로그램이 열리지 않아 멈춤: 까닭과 [다시 시도] · [그림 빼고 읽기]. 어느 쪽도 확인하지 못한 그림은 보내지 않는다 */
  function faceFailBox(n: number): HTMLElement {
    const go = (skip: boolean) => () => {
      // 앞서 빼기로 한 그림에 더한다 — 이번 것으로 바꾸면 문서를 하나 더 넣었을 때 앞 그림과 새 그림이 번갈아 멈춘다(PR 348 채점 −2)
      st.faceSkipped = skip ? [...new Set([...st.faceSkipped, ...st.faceFailed])] : [];
      void read();
    };
    return h(
      'section',
      { class: 'adm-return-box', role: 'group', 'aria-labelledby': 'mf-face-fail-h', 'data-mf-face-fail': String(n) },
      h('h3', { class: 'adm-return-box__t', id: 'mf-face-fail-h', tabindex: -1 }, FACE_FAIL_TEXT.title),
      h('p', {}, FACE_FAIL_TEXT.why(n)),
      h('p', { class: 'adm-help' }, FACE_FAIL_TEXT.help),
      h(
        'div',
        { class: 'adm-form__actions' },
        h('button', { type: 'button', class: 'adm-btn', 'data-mf-face-retry': '', 'data-mf-busy': '', disabled: working(), onclick: go(false) }, FACE_FAIL_TEXT.retry),
        h('button', { type: 'button', class: 'adm-btn', 'data-mf-face-skip': '', 'data-mf-busy': '', disabled: working(), onclick: go(true) }, FACE_FAIL_TEXT.skip),
      ),
    );
  }

  /** [그림 빼고 읽기]로 뺀 그림이 있는 동안(서버 오류 뒤 등): 몇 장을 빼는지와 [그림 다시 확인] — 눌러도 얼굴 확인을 거친 그림만 보낸다(PR 350 채점 −1) */
  function faceSkipNote(): HTMLElement | null {
    const n = st.faceSkipped.filter((key) => liveFace({ key })).length;
    if (!n) return null;
    const recheck = () => {
      st.faceSkipped = [];
      void read();
    };
    return h(
      'section',
      { class: 'adm-return-box', role: 'group', 'aria-labelledby': 'mf-face-skipped-p', 'data-mf-face-skipped': String(n) },
      h('p', { id: 'mf-face-skipped-p' }, FACE_FAIL_TEXT.skipped(n)),
      h('div', { class: 'adm-form__actions' }, h('button', { type: 'button', class: 'adm-btn', 'data-mf-face-recheck': '', 'data-mf-busy': '', disabled: working(), onclick: recheck }, FACE_FAIL_TEXT.recheck)),
    );
  }

  /** 다시 그려 sel 로 초점을 옮기고, 그 단추 줄이 아래 고정 줄에 가리지 않게 굴린다(../ai-ask.ts revealAbove) */
  function showFace(sel: string): void {
    host.draw(sel);
    const el = root.querySelector<HTMLElement>(sel);
    revealAbove(el?.parentElement ?? el, root.querySelector<HTMLElement>('[data-mf-face-ask]'));
  }

  /** 애매한 그림 물음 상자: 그림을 작게 보이며 "이 그림에 사람 얼굴이 있나요?" — 사람 이름 물음 상자(../ai-ask.ts)와 같은 모양 */
  function faceAskBox(items: readonly FaceAsk[]): HTMLElement {
    const open = items.filter((x) => !st.faceAnswers[x.key]).length;
    const answer = (x: FaceAsk, v: FaceAnswer | null) => {
      if (v) st.faceAnswers = { ...st.faceAnswers, [x.key]: v };
      else {
        const rest = { ...st.faceAnswers };
        delete rest[x.key];
        st.faceAnswers = rest;
      }
      // 기록: 그림마다 마지막 답(누가 · 언제 · 어느 그림) — 답을 거두면 지운다
      st.faceLog = [...st.faceLog.filter((e) => e.key !== x.key), ...(v ? [{ key: x.key, picture: x.name, answer: v, by: ctx.admin.id, at: new Date().toISOString() }] : [])];
      showFace(v ? `[data-mf-face-item="${x.key}"] [data-mf-face-change]` : `[data-mf-face-item="${x.key}"] [data-mf-face-yes]`);
      if (v) announcer.textContent = v === 'none' ? FACE_ASK_TEXT.answeredNo : FACE_ASK_TEXT.answeredYes;
    };
    return h(
      'section',
      { class: 'adm-ask', role: 'group', 'aria-labelledby': 'mf-face-h', 'data-mf-face-ask': String(open) },
      h('h3', { class: 'adm-ask__title', id: 'mf-face-h' }, FACE_ASK_TEXT.title),
      h('p', { class: 'adm-help' }, FACE_ASK_TEXT.help(MF_TEXT.read)),
      h('p', { class: 'adm-ask__left', role: 'status' }, open ? FACE_ASK_TEXT.left(open) : FACE_ASK_TEXT.done(MF_TEXT.read)),
      h(
        'ul',
        { class: 'adm-ask__list' },
        items.map((x) => {
          const a = st.faceAnswers[x.key] ?? null;
          const qId = `mf-face-q-${x.key.replace(/[^\w-]/g, '-')}`;
          const btn = (label: string, attr: string, v: FaceAnswer | null, primary = false) =>
            h('button', { type: 'button', class: `adm-btn${primary ? ' adm-btn--primary' : ''}`, [attr]: '', 'aria-describedby': qId, onclick: () => answer(x, v) }, label);
          return h(
            'li',
            { class: 'adm-ask__item', 'data-mf-face-item': x.key, 'data-mf-face-answer': a ?? '' },
            h('img', { class: 'adm-mf-face__img', src: x.url, alt: FACE_ASK_TEXT.alt(x.name) }),
            h('p', { class: 'adm-ask__word', id: qId }, x.name),
            a === null
              ? h('div', { class: 'adm-ask__btns' }, btn(FACE_ASK_TEXT.yes, 'data-mf-face-yes', 'person'), btn(FACE_ASK_TEXT.no, 'data-mf-face-no', 'none'))
              : h(
                  'div',
                  { class: 'adm-ask__btns' },
                  h('p', { class: 'adm-ask__ans', 'data-mf-face-done': a }, a === 'none' ? FACE_ASK_TEXT.answeredNo : FACE_ASK_TEXT.answeredYes),
                  btn(FACE_ASK_TEXT.change, 'data-mf-face-change', null),
                ),
          );
        }),
      ),
    );
  }

  function askPanel(): HTMLElement {
    // 글 만들기 화면(write.ts nameAsk 'input')과 같은 상자 · 같은 글자 — 끝 줄만 이 화면 단추 이름
    const direct = st.askFor === 'direct';
    return askBox({
      kind: 'input',
      items: st.asks,
      text: {
        title: AI_TEXT.askTitle,
        help: direct ? MF_TEXT.directAskHelp : AI_TEXT.askHelp,
        yes: direct ? MF_TEXT.directAskYes : AI_TEXT.askYes,
        no: AI_TEXT.askNo,
        askedYes: direct ? MF_TEXT.directAskedYes : AI_TEXT.askedYes,
        askedNo: direct ? MF_TEXT.directAskedNo : AI_TEXT.askedNo,
        allYes: AI_TEXT.askAllYes,
        change: AI_TEXT.askChange,
        left: direct ? MF_TEXT.directAskLeft : AI_TEXT.askLeft,
        done: direct ? MF_TEXT.directAskDone : `모두 답했습니다. [${MF_TEXT.read}]를 누르면 보냅니다.`,
        where: () => '자료에서 찾음',
      },
      answers: () => st.answers,
      onDrawn: syncHold,
      onAnswer: (key, v) => {
        st.answers = setAnswer(st.answers, key, v);
        // 다 답하면 "먼저 답해 주세요" 띠를 걷는다(글 만들기 write.ts nameAsk 와 같음)
        if (!openAsks(st.asks, st.answers).length) {
          st.askFirst = false;
          root.querySelector('[data-ai-ask-first]')?.remove();
        }
        return 'self';
      },
    });
  }

  /** 사진 글 관문의 PDF 줄: 다 읽은 PDF · 일부 쪽만 읽은 PDF · 못 읽은 PDF · [AI 로 PDF 읽고 넘기기]가 보내는 것(read 의 gate 와 같은 셈) */
  function gatePdf(): Parameters<typeof gateBox>[4] {
    const read1 = st.items.filter((c) => c.pdf && c.text);
    const wide = rules() === 'new';
    const docs = st.items.filter((c) => isDoc(c.kind));
    const texts = wide && (docs.length > 0 || Boolean(st.memo.trim()));
    return {
      read: read1.some((c) => !partial(c.pdf)),
      part: read1.flatMap((c) => (c.pdf && partial(c.pdf) ? PDF_TEXT_WORDS.gatePart(c.name, c.pdf) : [])),
      unread: unreadPdfs(st.items).map((c) => c.name),
      send: pdfsForAi(st.items).length
        ? PDF_TEXT_WORDS.gateSend({
            docs: wide && docs.length > 0,
            memo: wide && Boolean(st.memo.trim()),
            asked: texts && Boolean(askLines(st.beforeValues)),
            docPics: texts && docs.some((c) => pickDocReads(c.pics?.images ?? [], 1).length > 0),
            photos: st.items.some((c) => c.kind === 'image'),
          })
        : '',
      onAi: () => isGated(st.kindHint) && void read(false, st.kindHint),
    };
  }

  function hintField(): HTMLElement {
    const id = uid('mfhint');
    const sel = h(
      'select',
      { id, class: 'adm-input', 'aria-describedby': `${id}-help`, 'data-mf-hint': '' },
      h('option', { value: '' }, closed() ? MF_TEXT.kindOff : '모름(AI 가 고름)'),
      ...choices.map((t) => h('option', { value: t }, templateLabel(t))),
      ...gated.map((t) => h('option', { value: t }, `${gateLabel(t)} — ${gateWhere(t)}에서 씀`)),
    );
    sel.value = st.kindHint;
    const gate = h('div', { 'data-mf-gate-slot': '' });
    // 관문 종류: 읽지 않고 넣은 자료(메모 · 문서 글자 · 사진 · 문서 속 그림)를 그 화면으로 넘긴다(원장님 요구 2026-12-22 — B1)
    const gatePics = () => Math.min(st.items.reduce((s, c) => s + (c.kind === 'image' ? 1 : (c.pics?.images.length ?? 0)), 0), DOC_IMAGE_LIMITS.count);
    const fillGate = () =>
      gate.replaceChildren(
        ...[
          // 꺼짐이면 [직접 쓰기] 하나로 간다(그 화면의 [AI 에게 전할 말] 칸이 없다)
          isGated(st.kindHint) && !closed()
            ? gateBox(
                st.kindHint,
                true,
                {
                  note: MF_TEXT.gateNoText,
                  onGo: (e) => {
                    e.preventDefault();
                    // 엑셀에서 보내지 않을 열을 확정하기 전에는 글을 넘기지 않는다
                    if (askPeople() || askDirect()) return;
                    if (isGated(st.kindHint)) host.onGate(st.kindHint);
                  },
                },
                gatePics(),
                gatePdf(),
                working(),
              )
            : null,
        ].filter((x): x is HTMLElement => x !== null),
      );
    fillGate();
    sel.addEventListener('change', () => {
      st.kindHint = sel.value;
      st.gateRead = '';
      fillGate();
      // 사진 글을 고르면 사진은 AI 에 보내지 않는다 — 자료 줄도 고른 종류에 맞춘다
      for (const c of st.items) {
        const p = root.querySelector(`[data-mf-chosen-send="${c.id}"]`);
        if (p) p.textContent = sendNote(c);
      }
      // 막힌 [자료 읽기]의 까닭도 고른 종류에 맞춘다
      root.querySelector('[data-mf-read-wait]')?.replaceWith(readWaitLine());
      // 되묻기 칸은 고른 틀에 따라 바뀐다
      if (st.before === 'open') {
        root.querySelector('[data-mf-before]')?.replaceWith(beforeBox());
      }
    });
    return h(
      'div',
      { class: 'adm-field' },
      // 고르지 않아도 된다(모름 = AI 가 고름) — 관리자 화면 칸 표시 규칙 D3
      h('label', { for: id }, MF_TEXT.kindTitle, h('span', { class: 'adm-req' }, ' (선택)')),
      sel,
      h('p', { class: 'adm-help', id: `${id}-help` }, closed() ? MF_TEXT.kindOffHelp : '모르면 비워 두세요. AI 가 자료를 보고 고릅니다.'),
      gate,
    );
  }

  /** 파일을 읽거나 바꾸는 동안 [자료 읽기]가 막힌 까닭(단추 바로 위) */
  function readWaitLine(): HTMLElement {
    const t = st.kindHint;
    return h('p', { class: 'adm-help', id: 'mf-read-wait', 'data-mf-read-wait': '' }, MF_TEXT.readWait(st.working.some((w) => w.heic), isGated(t) ? MF_TEXT.gateGo(gateLabel(t), gateWhere(t)) : ''));
  }

  /** 읽기 전 되묻기 칸: 종류를 골랐으면 그 틀의 칸, "모름"이면 지금 자료 글에 없는 것만 */
  function beforeFields(): AskField[] {
    const t = st.kindHint && !isGated(st.kindHint) ? (st.kindHint as TemplateCode) : null;
    return beforeAsks(t, t ? null : readMemo(carryTexts(st.items, st.memo), { base: kstDate() }));
  }

  function beforeBox(): HTMLElement {
    const fields = beforeFields();
    const box = h(
      'section',
      { class: 'adm-return-box', role: 'group', 'aria-labelledby': 'mf-before-h', 'data-mf-before': String(fields.length) },
      h('h3', { class: 'adm-return-box__t', id: 'mf-before-h', tabindex: -1 }, MF_ASK_TEXT.title),
      h('p', { class: 'adm-help', id: 'mf-before-help' }, MF_ASK_TEXT.help),
    );
    if (!st.kindHint) box.append(h('p', { class: 'adm-help', 'data-mf-before-pick': '' }, MF_ASK_TEXT.pick));
    for (const f of fields) {
      const id = uid('mfb');
      const input = h('input', { id, class: 'adm-input', type: INPUT_TYPE[f.input], 'data-mf-before-field': f.key, ...(INPUT_HELP[f.input] ? { 'aria-describedby': `${id}-h` } : {}) });
      input.value = st.beforeValues[f.key] ?? '';
      input.addEventListener('input', () => {
        st.beforeValues[f.key] = input.value;
      });
      box.append(
        h('div', { class: 'adm-field' }, h('label', { for: id }, f.label, h('span', { class: 'adm-req' }, ' (선택)')), input, INPUT_HELP[f.input] ? h('p', { class: 'adm-help', id: `${id}-h` }, INPUT_HELP[f.input]) : null, f.input === 'days' ? daysError(input, f.key) : null),
      );
    }
    box.append(
      h(
        'div',
        { class: 'adm-form__actions' },
        h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-mf-before-send': '', 'data-mf-busy': '', disabled: working(), onclick: () => void beforeDone(true) }, MF_ASK_TEXT.send),
        h('button', { type: 'button', class: 'adm-btn', 'data-mf-before-skip': '', 'data-mf-busy': '', disabled: working(), onclick: () => void beforeDone(false) }, MF_ASK_TEXT.skip),
      ),
    );
    return box;
  }

  /** 되묻기 끝(한 번만): 넣은 값은 보낼 글 끝에 "날짜: …" 줄로 */
  async function beforeDone(useValues: boolean): Promise<void> {
    // 늦은 꺼짐 응답 뒤(PR #251 채점 권고 #2): 보내지 않고, 적은 답도 지우지 않는다
    if (st.busy || working() || closed()) return;
    if (!useValues) st.beforeValues = {};
    if (!daysOk(root, 'data-mf-before-field', st.beforeValues)) return;
    // "월수" · "월요일 수요일"도 "월, 수"로 적어 보낸다(보낸 글의 "요일: …" 줄)
    for (const [k, v] of Object.entries(st.beforeValues)) if (k.endsWith('.days')) st.beforeValues[k] = readDays(v)?.join(', ') ?? '';
    st.before = 'done';
    return read();
  }

  /** 꺼짐: 자료 줄마다 이 기기에서 읽은 것 · 읽지 못하는 것과 할 일(AI 가 읽는다는 말을 쓰지 않는다) */
  function offLines(c: Chosen): HTMLElement[] {
    const pics = c.pics?.images.length ?? 0;
    // PDF: 글자를 뽑았으면 몇 자인지, 못 뽑았으면 까닭과 할 일
    const warn = c.kind === 'pdf' && !c.text ? PDF_TEXT_WORDS.offNot(c.pdf?.state ?? 'failed') : '';
    return [isDoc(c.kind) ? MF_TEXT.offDoc : c.kind === 'pdf' ? warn || (c.pdf ? PDF_TEXT_WORDS.read(c.pdf) : '') : MF_TEXT.offImage, pics ? MF_TEXT.offPics(pics) : '']
      .filter(Boolean)
      .map((t) => h('p', { class: t === warn ? 'adm-mf-warn' : 'adm-help', 'data-mf-off-line': c.kind }, t));
  }

  /** 이 자료에서 AI 에 보내는 것 한 줄 */
  function sendNote(c: Chosen): string {
    if (c.kind === 'image') return `${isGated(st.kindHint) ? MF_TEXT.photoGated : `${MF_TEXT.photoNote} ${MF_TEXT.fileNote}`} ${MF_TEXT.photoPick}`;
    if ((c.kind === 'docx' || c.kind === 'hwp') && rules() === 'new' && c.pics?.images.length) return MF_TEXT.docPicsNote(c.kind === 'docx' ? '워드' : '한글');
    if (c.kind === 'docx') return MF_TEXT.docxNote;
    if (c.kind === 'hwp') return MF_TEXT.hwpNote;
    if (c.kind === 'txt') return c.pdf ? MF_TEXT.pdfTextNote : MF_TEXT.txtNote;
    return c.kind === 'sheet' ? MF_TEXT.sheetNote : `${MF_TEXT.pdfNote} ${MF_TEXT.fileNote}`;
  }

  function itemRow(c: Chosen, i: number): HTMLElement {
    const off = closed();
    const many = rules() === 'new' && st.items.length > 1;
    const small = (label: string, attr: string, onclick: () => void, disabled = false) =>
      h('button', { type: 'button', class: 'adm-btn adm-btn--small', [attr]: '', disabled, 'aria-label': `${c.name}: ${label}`, onclick }, label);
    const moveTo = (d: -1 | 1) => () => {
      st.items = moveItem(st.items, i, d);
      st.asks = [];
      host.draw(`[data-mf-item="${i + d}"] [data-mf-${d < 0 ? 'up' : 'down'}]`);
      announcer.textContent = `${c.name}: ${i + d + 1}번째`;
    };
    return h(
      'div',
      { class: 'adm-mf-chosen', 'data-mf-chosen': c.kind, 'data-mf-item': String(i) },
      h('p', {}, h('strong', {}, rules() === 'new' ? `${i + 1}. ` : `${MF_TEXT.chosen}: `), `${c.name} (${sizeText(c.size)})`),
      c.replaced ? h('p', { class: 'adm-mf-warn', role: 'status', 'data-mf-replaced': '' }, MF_TEXT.replaced(c.replaced)) : null,
      c.note ? h('p', { class: 'adm-help', 'data-mf-chosen-note': '' }, c.note) : null,
      peopleBox(c, i),
      c.warnings?.length ? h('ul', { class: 'adm-help', 'data-mf-chosen-warn': String(c.warnings.length) }, c.warnings.map((w) => h('li', {}, w))) : null,
      ...(off ? offLines(c) : []),
      !off && c.pics && (c.pics.images.length || c.images || c.kind === 'pdf') ? h('p', { class: 'adm-help', 'data-mf-doc-pics': String(c.pics.images.length) }, c.kind === 'pdf' ? pdfImagesLine(c.pics) : docImagesLine(c.pics, rules() === 'new')) : null,
      // 위 그림 줄이 꺼낸 그림 · 읽는 상한을 이미 말했으면 같은 말을 되풀이하지 않는다(최종 걸어 보기 1222 G8)
      c.images && !off ? h('p', { class: 'adm-help', 'data-mf-doc-images': '' }, c.pics?.images.length || rules() === 'old' ? MF_FILES_TEXT.docImagesMore : MF_FILES_TEXT.docImages) : null,
      c.kind === 'hwp' ? h('p', { class: 'adm-help', 'data-mf-hwp-skip': '' }, c.pics?.images.length ? MF_TEXT.hwpSkipPics : MF_TEXT.hwpSkip) : null,
      off ? null : h('p', { class: 'adm-help', 'data-mf-chosen-send': c.id }, sendNote(c)),
      c.kind === 'docx' || c.kind === 'hwp' || c.kind === 'txt' ? null : h('p', { class: 'adm-mf-warn' }, `${MF_TEXT.privacy}.`),
      h(
        'div',
        { class: 'adm-form__actions adm-mf-item-acts' },
        many ? small(MF_FILES_TEXT.up, 'data-mf-up', moveTo(-1), i === 0) : null,
        many ? small(MF_FILES_TEXT.down, 'data-mf-down', moveTo(1), i === st.items.length - 1) : null,
        small(MF_TEXT.drop, 'data-mf-drop', () => {
          st.items = withoutItem(st.items, i);
          st.error = '';
          if (!working()) st.fileErrors = [];
          st.asks = [];
          host.draw(st.items.length ? `[data-mf-item="${Math.min(i, st.items.length - 1)}"] [data-mf-drop]` : '[data-mf-pick-file]');
          announcer.textContent = `${c.name}: 뺐습니다`;
        }),
      ),
    );
  }

  /**
   * 메모 칸(글자 수 · 도움말 포함) — 꺼짐 화면에서도 같은 칸을 둔다(복사해 옮기게).
   * 상한은 문서 글자 상한(limit — 새 판 40,000 · 옛 판 12,000). maxlength 로 말없이 자르지 않고, 넘게 붙여 넣으면 앞부분만 두고 잘랐다고 알린다.
   */
  function memoField(): HTMLElement {
    const memoId = uid('mfmemo');
    const memo = h('textarea', {
      id: memoId,
      class: 'adm-input adm-textarea',
      rows: 6,
      'aria-describedby': `${memoId}-help`,
      'data-mf-memo': '',
    });
    memo.value = st.memo;
    const countText = () => `${[...st.memo].length.toLocaleString('en-US')} / ${limit().toLocaleString('en-US')}자`;
    const count = h('p', { class: 'adm-help', 'aria-live': 'polite', 'data-mf-count': '' }, countText());
    const cutNote = h('p', { class: 'adm-mf-warn', role: 'status', 'data-mf-memo-cut': '', hidden: !st.memoNote }, st.memoNote);
    memo.addEventListener('input', () => {
      const c = cutText(memo.value, limit());
      if (c.cut) {
        memo.value = c.text;
        st.memoNote = MF_TEXT.memoCut(c.length, limit());
        cutNote.textContent = st.memoNote;
        cutNote.hidden = false;
      } else if (st.memoNote && c.length < limit()) {
        // 다른 글로 바꿔 상한 안이면 잘림 안내를 거둔다
        st.memoNote = '';
        cutNote.textContent = '';
        cutNote.hidden = true;
      }
      st.memo = memo.value;
      count.textContent = countText();
      // 글을 바꾸면 이름 답은 그대로 두고 물음만 다시 찾는다(보낼 때)
      st.asks = [];
      root.querySelector('[data-ai-ask="input"]')?.remove();
    });
    return h('div', { class: 'adm-field' }, h('label', { for: memoId }, MF_TEXT.memo), memo, h('p', { class: 'adm-help', id: `${memoId}-help` }, MF_TEXT.memoHelp), count, cutNote);
  }

  /** 꺼짐 화면: 되묻기에 적어 둔 답(읽기 전용 — 메모와 함께 복사해 옮기게) */
  function keptAnswers(text: string): HTMLElement {
    const id = uid('mfkept');
    const box = h('textarea', { id, class: 'adm-input adm-textarea', rows: Math.max(2, text.split('\n').length), readonly: true, 'aria-describedby': `${id}-help`, 'data-mf-before-keep': '' });
    box.value = text;
    return h('div', { class: 'adm-field' }, h('label', { for: id }, MF_ASK_TEXT.kept), box, h('p', { class: 'adm-help', id: `${id}-help` }, MF_ASK_TEXT.keptHelp));
  }

  /** 넣은 자료가 있나(파일 · 메모 · 되묻기 답 · 읽는 중인 파일) */
  const hasMaterial = (): boolean => st.items.length > 0 || working() || Boolean(st.memo.trim()) || Boolean(askLines(st.beforeValues));

  /**
   * [직접 쓰기]: 넣은 자료가 있으면 이 기기에서 읽은 글자 · 사진을 가지고 간다(꺼짐 · 하루 상한 · 오류 · 늦음 — 어느 때든 같은 길, AI 를 부르지 않음).
   * 자료가 없으면 링크 그대로. 응답을 기다리는 중에도 갈 수 있다(늦게 온 응답은 host.gone 이 버린다).
   */
  function goDirect(e: Event): void {
    if (!hasMaterial()) return;
    e.preventDefault();
    if (working()) return host.showError(MF_TEXT.directWait);
    if (askPeople() || askDirect()) return;
    host.onDirect();
  }

  /**
   * AI 없이 글자를 가져가기 전에 사람 이름인지 묻는다([자료 읽기]와 같은 상자). 처음 누르면 물음을 보이고 true, 다시 누르면 답하지 않은 낱말은 가린 채 간다
   * (가리기는 ../make-from-direct.ts maskForBody — 묻지 않고 떠나는 길이 있어도 이름이 그대로 나가지 않는다).
   */
  function askDirect(): boolean {
    const words = peopleWords(st.items);
    const m = maskSource(directText(st), MF_LIMITS.docxWide, st.answers, st.labels, words.out, words.plain);
    st.answers = m.answers;
    st.labels = m.labels;
    // 이름 꼴이 아닌 의심("월 20일" · 이미 가린 꼴)은 이 길에서 바꾸지 않으므로 묻지 않는다
    st.asks = m.asks.filter((x) => x.why === LIST_WHY || nameShaped(x.key));
    const open = openAsks(st.asks, st.answers).map((x) => x.key).join(' ');
    if (!open || st.directSeen === open || (st.directSeen && open.split(' ').every((k) => st.directSeen.split(' ').includes(k)))) return false;
    st.directSeen = open;
    st.askFor = 'direct';
    st.askFirst = false;
    st.error = '';
    host.draw();
    focusAsk(root, 'input', null);
    announcer.textContent = MF_TEXT.directAskHelp;
    return true;
  }
  const directLink = (primary: boolean): HTMLElement => h('a', { class: `adm-btn${primary ? ' adm-btn--primary' : ''}`, href: host.writeHref, 'data-mf-direct': '', onclick: goDirect }, MF_TEXT.directLink);

  function drawInput(): void {
    const scope = h('div', { 'data-mf-stage': 'input', 'data-mf-level': st.level });
    scope.append(h('h2', { class: 'adm-h2', tabindex: -1, 'data-mf-title': '' }, `① ${MF_TEXT.steps[0]}`));
    const aiClosed = closed();
    const kept = aiClosed ? askLines(st.beforeValues) : '';
    if (aiClosed) {
      // 자료 읽기 꺼짐(서버 판 확인) · AI 스위치 꺼짐(F1): 처음부터 꺼짐(PR #249)이든 늦은 꺼짐 응답(PR #251 채점 권고 #2 · #3)이든 같은 모양 —
      // 꺼짐 안내 → 종류 · 파일 · 메모(이 기기에서만 읽는다) → [직접 쓰기]로 읽은 글자 · 사진을 가지고 글 만들기로(AI 꺼짐 걷기 2026-12-25).
      // 지금 쓸 수 없는 것(AI 설명 · 읽기 · 되묻기 단추)은 그리지 않는다
      scope.append(
          st.aiOff
            ? h('div', { class: 'adm-return-box', role: 'note', tabindex: -1, 'data-ai-off': '' }, h('p', { class: 'adm-return-box__t' }, AI_OFF_TEXT.title), h('p', {}, hasMaterial() ? AI_OFF_TEXT.makeFromKeep : AI_OFF_TEXT.makeFrom), ctx.isOwner ? null : h('p', {}, AI_OFF_TEXT.when))
            : h('div', { class: 'adm-return-box', role: 'note', tabindex: -1, 'data-mf-off': '' }, h('p', { class: 'adm-return-box__t' }, MF_TEXT.offTitle), h('p', {}, hasMaterial() ? AI_OFF_TEXT.makeFromKeep : AI_OFF_TEXT.makeFrom)),
      );
    }
    const wide = rules() === 'new';
    const fileInput = h('input', {
      type: 'file',
      class: 'sr-only',
      tabindex: -1,
      'aria-hidden': 'true',
      // HEIC 는 이 칸에만: [사진/캡처]는 목록에 없어야 아이폰이 JPG 로 바꿔 준다
      accept:
        '.docx,.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.gif,.bmp,.avif,.hwp,.hwpx,.txt,.xlsx,.xlsm,.csv,.tsv,application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif,image/bmp,image/avif,text/plain,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      multiple: wide,
      'data-mf-file': '',
    });
    const photoInput = h('input', {
      type: 'file',
      class: 'sr-only',
      tabindex: -1,
      'aria-hidden': 'true',
      accept: 'image/jpeg,image/png,image/webp',
      capture: 'environment',
      multiple: wide,
      'data-mf-photo': '',
    });
    const onPick = (input: HTMLInputElement) => () => {
      const files = [...(input.files ?? [])];
      input.value = '';
      chooseAll(rules() === 'new' ? files : files.slice(0, 1));
    };
    fileInput.addEventListener('change', onPick(fileInput));
    photoInput.addEventListener('change', onPick(photoInput));
    const files = filesOf(st.items).length;
    const levelLine =
      rules() === 'old' && st.level === 'old'
        ? h('p', { class: 'adm-help', 'data-mf-one': '' }, MF_TEXT.oneFile)
        : wide && !aiClosed
          ? h('p', { class: 'adm-help', role: 'status', 'data-mf-count-files': String(files) }, countText(st.items, Boolean(st.memo.trim())))
          : null;
    const hasItems = st.items.length > 0;
    scope.append(
      ...[
        aiClosed ? null : h('p', { class: 'adm-intro' }, MF_TEXT.intro),
        hintField(),
        h(
          'section',
          { class: 'adm-mf-pick', 'aria-label': '파일 · 사진' },
          h(
            'div',
            { class: 'adm-form__actions adm-mf-btns' },
            h('button', { type: 'button', class: 'adm-btn', 'data-mf-pick-file': '', disabled: st.working.some((w) => w.heic), onclick: () => fileInput.click() }, wide && hasItems ? `${MF_TEXT.file}(${MF_FILES_TEXT.more})` : MF_TEXT.file),
            h('button', { type: 'button', class: 'adm-btn', 'data-mf-pick-photo': '', disabled: st.working.some((w) => w.heic), onclick: () => photoInput.click() }, MF_TEXT.photo),
          ),
          fileInput,
          photoInput,
          h('p', { class: 'adm-help', 'data-mf-file-help': '' }, MF_TEXT.fileHelp),
          levelLine,
          aiClosed ? null : h('p', { class: 'adm-mf-warn', 'data-mf-privacy': '' }, `PDF · 사진: ${MF_TEXT.privacy}.`),
          ...st.working.map((w) => h('div', { class: 'adm-mf-chosen', 'data-mf-picking': '' }, h('p', { role: 'status' }, (w.heic ? MF_TEXT.heicPicking : MF_TEXT.picking)(w.name)))),
          st.fileErrors.length ? h('div', { role: 'alert', 'data-mf-file-error': '' }, st.fileErrors.map((m) => h('p', { class: 'adm-form__error' }, m))) : null,
          ...(working() && rules() === 'old' ? [] : st.items.map((c, i) => itemRow(c, i))),
        ),
        memoField(),
        rules() === 'old' && hasItems && st.memo.trim() ? h('p', { class: 'adm-help', 'data-mf-both': '' }, MF_TEXT.memoAndFile) : null,
        kept ? keptAnswers(kept) : null,
        h('p', { class: 'adm-help' }, aiClosed ? MF_TEXT.directCarry : MF_TEXT.sourceKeep),
      ].filter((x): x is HTMLElement => x !== null),
    );
    if (aiClosed) {
      if (st.askFor === 'direct' && st.asks.length) scope.append(askPanel());
      scope.append(host.errorLine(), h('div', { class: 'adm-form__actions adm-mf-actions' }, directLink(true)));
      root.append(scope);
      return;
    }
    if (st.before === 'open') scope.append(beforeBox());
    if (st.askFirst && openAsks(st.asks, st.answers).length) scope.append(h('p', { class: 'adm-return-box', role: 'alert', 'data-ai-ask-first': '' }, AI_TEXT.askFirst));
    if (openAsks(st.asks, st.answers).length || st.asks.length) scope.append(askPanel());
    const faceItems = st.faceAsks.filter(liveFace);
    if (faceItems.length) scope.append(faceAskBox(faceItems));
    const failed = st.faceFailed.filter((key) => liveFace({ key })).length;
    const skipNote = failed ? null : faceSkipNote();
    const ask = st.pdfAsk;
    const asked = ask && st.items.find((c) => c.id === ask.id);
    if (ask && asked)
      scope.append(
        pdfAskBox(ask, asked.name, working(), (v) => {
          st.pdfAnswers[ask.id] = v;
          void read(false, st.gateRead);
        }),
      );
    if (failed) scope.append(faceFailBox(failed));
    else if (skipNote) scope.append(skipNote);
    scope.append(host.errorLine());
    // 주 단추는 다른 걸음처럼 아래 고정 줄(통합 점검 4번 — ③ 과 같은 .adm-post-actions)
    scope.append(
      h(
        'div',
        { class: 'adm-post-actions', 'data-post-actions': '' },
        // 고정 줄에는 단추만 두지만, 막혀 있는 동안에는 까닭이 단추와 함께 보여야 해서 이 줄만 잠깐 둔다
        working() ? readWaitLine() : null,
        h(
          'div',
          { class: 'adm-form__actions', 'data-count': '2' },
          // 다른 관리자 화면처럼 [보조(왼쪽)] [주 단추(오른쪽)](꺼짐이면 위에서 [직접 쓰기] 하나만 그리고 끝난다)
          directLink(false),
          h(
            'button',
            {
              type: 'button',
              class: st.before === 'open' ? 'adm-btn' : 'adm-btn adm-btn--primary',
              'data-mf-read': '',
              'data-mf-busy': '',
              // 이름 물음이 답을 기다리는 동안 옅게(누르면 "먼저 답해 주세요" — ../ask-hold.ts)
              ...(st.before === 'open' ? {} : { [HOLD_PRIMARY]: '' }),
              disabled: st.busy || working() || st.before === 'open',
              // 막힌 까닭을 읽게: 위 되묻기 상자 안내([넣고 읽기] · [이대로 읽기])와 잇는다
              'aria-describedby': [st.before === 'open' ? 'mf-before-help' : '', working() ? 'mf-read-wait' : ''].filter(Boolean).join(' ') || undefined,
              onclick: () => void read(),
            },
            MF_TEXT.read,
          ),
        ),
      ),
    );
    root.append(scope);
    syncHold();
  }

  /** 진한 단추 한 종류 규칙(../ask-hold.ts): 이름 물음이 답을 기다리는 동안 [읽기]는 옅게(글 만들기 [AI 로 글 만들기]와 같음) */
  function syncHold(): void {
    applyHold(root, holdOf(waitingAsk(root) ?? root.querySelector('[data-mf-people-help]')?.id ?? null), null);
  }

  /** 보내지 않을 열을 확정하지 않은 엑셀이 있으면 그 상자로 데려가고 true */
  function askPeople(): boolean {
    const i = peopleOpen(st.items);
    if (i < 0) return false;
    showPeople(i);
    const doc = st.items[i].people?.doc !== undefined;
    host.showError(closed() ? (doc ? PEOPLE_TEXT.docOffFirst : PEOPLE_TEXT.offFirst) : doc ? PEOPLE_TEXT.docFirst : PEOPLE_TEXT.first);
    root.querySelector<HTMLElement>(`#mf-people-h-${st.items[i].id}`)?.focus();
    return true;
  }

  /** 기다리는 줄의 글(PDF 쪽을 보는 동안) */
  function waitText(text: string): void {
    const p = root.querySelector('[data-mf-wait]');
    if (p) p.textContent = text;
  }

  function busy(): void {
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-mf-busy]')) b.disabled = true;
    root.querySelector('[data-mf-wait]')?.remove();
    root.querySelector('[data-mf-error]')?.before(h('p', { class: 'adm-help', role: 'status', 'data-mf-wait': '' }, MF_TEXT.reading));
  }

  /** 짧은 글자 자료면 한 번만 되묻기를 연다(열었으면 true). 이 기기에서 읽은 PDF 글자에 답이 있으면 묻지 않는다 */
  function openBefore(text: string): boolean {
    if (st.before !== 'none' || !tooThin(st.items.some((c) => c.kind === 'pdf' && c.text) ? carryTexts(st.items, st.memo) : text, { base: kstDate() })) return false;
    // 종류는 모르지만 날짜 · 시각 · 장소 · 대상이 메모에 다 있으면 물을 것이 없다
    if (!beforeFields().length) return false;
    st.before = 'open';
    host.draw();
    const box = root.querySelector<HTMLElement>('[data-mf-before]');
    const el = root.querySelector<HTMLElement>('[data-mf-before] [data-mf-before-field], #mf-before-h');
    el?.focus({ preventScroll: true });
    revealAbove(el, box);
    return true;
  }

  /** gate: 사진 글 관문의 [AI 로 PDF 읽고 넘기기] — 사진은 빼고(얼굴 가리기를 거칠 것) 읽은 뒤 그 글 만들기 화면으로 */
  async function read(waited = false, from: MfGated | '' = ''): Promise<void> {
    // 파일을 읽거나 바꾸는 중에는 어느 단추로도(되묻기 [넣고 읽기] 포함) 읽기를 시작하지 않는다
    if (st.busy || working() || closed()) return;
    st.error = '';
    // 이름 물음에 답한 뒤 [자료 읽기]를 눌러도 관문에서 시작한 읽기를 잇는다
    const gate = from || (st.gateRead && st.gateRead === st.kindHint && pdfsForAi(st.items).length ? st.gateRead : '');
    st.gateRead = gate;
    st.pdfAsk = null;
    if (isGated(st.kindHint) && !gate) {
      // 수업 살펴보기 · 학습노트: 보내지 않는다(사진 얼굴 가리기가 있는 글 만들기로)
      root.querySelector<HTMLElement>('[data-mf-gate-go]')?.focus();
      return host.showError(MF_TEXT.gateBlocked(MF_TEXT.gateGo(gateLabel(st.kindHint), gateWhere(st.kindHint))));
    }
    const lvl = rules();
    const memoOn = Boolean(st.memo.trim());
    // 옛 화면: 고른 파일이 있으면 그 파일만(지금처럼), 없으면 메모
    const items = lvl === 'old' ? st.items.slice(0, 1) : gate ? st.items.filter((c) => c.kind !== 'image') : st.items;
    const oldFile = lvl === 'old' && items.length ? items[0] : null;
    const block = sendBlock(items, lvl === 'new' && memoOn, lvl);
    if (block && block !== 'too_long') return host.showError(MF_FILES_TEXT[block]);
    const texts = oldFile ? (isDoc(oldFile.kind) ? joinTexts([oldFile], '') : null) : joinTexts(items, st.memo);
    const files = oldFile ? (oldFile.kind === 'pdf' || oldFile.kind === 'image' ? [oldFile] : []) : (filesOf(items) as Chosen[]);
    if (!texts && !files.length) return host.showError(MF_TEXT.noInput, root.querySelector<HTMLElement>('[data-mf-memo]'));
    if (block === 'too_long' && lvl === 'new') return host.showError(MF_FILES_TEXT.too_long);
    if (askPeople()) return;
    if (!gate && texts && openBefore(texts.text)) return;

    let raw = texts ? texts.text : '';
    const lines = askLines(st.beforeValues);
    if (texts && lines) raw = `${raw.trimEnd()}\n${lines}`;
    const source: SourceKind = texts ? texts.source : files.some((f) => f.kind === 'pdf') ? 'pdf' : 'image';
    const request: Record<string, unknown> = { center_id: host.centerId, post_id: null, source };
    let sent = '';
    if (texts) {
      const max = texts.source === 'docx' ? limit() : MF_LIMITS.memo;
      // 문서 · 메모 · 되묻기 답을 합쳐 상한을 넘으면 말없이 자르지 않고 멈춘다
      if ([...raw].length > max) return host.showError(MF_FILES_TEXT.too_long);
      const words = peopleWords(st.items);
      const m = maskSource(raw, max, st.answers, st.labels, words.out, words.plain);
      st.answers = m.answers;
      st.labels = m.labels;
      // 물음이 이미 보이는데 다시 눌렀으면 위에 "먼저 답해 주세요" 띠
      const shown = st.askFor === 'read' && openAsks(st.asks, st.answers).length > 0;
      st.askFor = 'read';
      st.asks = m.asks;
      st.askFirst = shown && openAsks(m.asks, st.answers).length > 0;
      if (openAsks(m.asks, st.answers).length) {
        // 보내기 전에 사람 이름인지 묻는다(답은 화면 메모리에만)
        host.draw();
        focusAsk(root, 'input', null);
        return;
      }
      if (!m.text.trim()) return host.showError(MF_TEXT.noInput);
      Object.assign(request, { text: m.text, screen_masked: m.masked, name_answers: { names: st.answers.names, not_names: st.answers.notNames } });
      sent = m.text;
    }
    if (!levelKnown && !waited) {
      // 판을 모르는 채 보내지 않는다: 판이 오면 처음부터 다시 고른다(물음에 한 답 · 되묻기 답은 그대로)
      st.busy = true;
      busy();
      await levelReady();
      st.busy = false;
      if (host.gone()) return;
      if (closed()) {
        redraw();
        root.querySelector<HTMLElement>('[data-ai-off], [data-mf-off]')?.focus({ preventScroll: true });
        return;
      }
      return read(true, gate);
    }
    // 반 표는 프로그램이 읽는다(새 판만 — 옛 판은 반 칸을 비우라는 말을 모른다)
    const classes = lvl === 'new' && texts ? readClassTable(sent, { base: kstDate(), limit: limit() }) : null;
    if (classes?.classes.length) request.classes_read = true;
    if (lvl === 'new' && st.kindHint) request.kind_hint = serverKindHint(st.kindHint);
    st.busy = true;
    busy();
    const out: { mime: string; data: string }[] = [];
    const keys: string[] = [];
    const faces: string[] = [];
    const unsure: FaceAsk[] = [];
    /** 얼굴 확인을 하지 못한 그림 · 그 가운데 빼기로 한 그림 */
    const failed: string[] = [];
    let skipped = 0;
    let total = 0;
    st.pdfNote = '';
    if (files.length) {
      try {
        for (const c of files) {
          let blob: Blob = c.file;
          let mime = c.kind === 'pdf' ? 'application/pdf' : c.file.type;
          if (c.kind === 'image') {
            const prepared = await resizeImage(c.file);
            blob = prepared.blob;
            mime = prepared.type;
          }
          if (c.kind === 'pdf') {
            // 얼굴이 있는 쪽은 빼고, 확인하지 못한 쪽이 있으면 보내지 않고 묻는다(PR 391 채점 (다))
            const ready = await pdfToSend(c.file, { answer: st.pdfAnswers[c.id], wait: waitText, stopped: host.gone });
            if (host.gone()) return;
            if (ready.kind === 'ask') {
              st.busy = false;
              st.pdfAsk = { id: c.id, check: ready.check, canDrop: ready.canDrop };
              host.draw('#pdf-face-h');
              revealAbove(root.querySelector<HTMLElement>('[data-pdf-face-ask] .adm-form__actions'), root.querySelector<HTMLElement>('#pdf-face-h'));
              return;
            }
            if (ready.kind === 'none') return showFileError(ready.message);
            blob = ready.blob;
            st.pdfNote = ready.note;
            waitText(MF_TEXT.reading);
          }
          total += blob.size;
          if (total > MF_LIMITS.filesBytes) return showFileError(files.length > 1 ? MF_FILES_TEXT.total : MF_TEXT.tooBig);
          out.push({ mime, data: await toBase64(blob) });
          keys.push(c.id);
        }
      } catch {
        return showFileError(MF_TEXT.fileUnread);
      }
    }
    // 문서 속 그림 글자 읽기(원장님 요구 2026-12-22): 글자가 있을 만한 그림만 문서당 몇 장, 같은 부르기에 함께(서버 상한 안 — 사람이 넣은 파일이 먼저).
    // 얼굴을 찾은 그림은 보내지 않고(사람 사진 — 사진 후보로 가려 올린다), 찾기가 실패한 그림도 보내지 않는다(말없이 빼지 않고 보내기 전에 알린다)
    if (lvl === 'new' && texts) {
      for (const c of items) {
        // PDF 는 파일로 보낸다 — 꺼낸 그림(사진 후보)은 다시 보내지 않는다
        const imgs = c.kind === 'pdf' ? [] : (c.pics?.images ?? []);
        const room = MF_LIMITS.filesWithText - out.length;
        if (!imgs.length || room <= 0) continue;
        for (const i of pickDocReads(imgs, room)) {
          const key = `${c.id}#${i}`;
          if (st.faceSkipped.includes(key)) {
            skipped += 1;
            continue;
          }
          // 한 장에서 프로그램이 열리지 않았으면 나머지도 확인하지 못한 것으로(장마다 20초씩 기다리지 않게)
          if (failed.length) {
            failed.push(key);
            continue;
          }
          const blob = new Blob([imgs[i].bytes as BlobPart], { type: imgs[i].type });
          const v = await faceCheck(blob);
          if (v === null && (await opens(blob))) {
            failed.push(key);
            continue;
          }
          // 애매한 그림(faceVerdict unsure): 처음이면 보내기 전에 묻는다(총괄 결정 12-23 — 프로그램이 혼자 정하지 않음, 얼굴 막이 기준은 그대로)
          if (v === 'unsure' && !st.faceAnswers[key] && !st.faceAsks.some((a) => a.key === key)) {
            unsure.push({ key, name: docImageName(c.name, i + 1, imgs[i].type), url: URL.createObjectURL(blob) });
          }
          // 보내는 것은 찾은 얼굴이 없거나 "사람이 없습니다"로 답한 그림만 — 글자 읽기에만 쓴다(사진으로 넣으면 지금처럼 가리기를 거친다)
          const send = v === 'none' || (v === 'unsure' && st.faceAnswers[key] === 'none');
          // 얼굴 · 사람이 있다고 답함 · 답하지 않고 넘김: 지금처럼 보내지 않고 사진 후보(사람 사진 — 가림 길). 열 수 없는 그림(null)은 지금처럼 보내지도 묶지도 않음
          if (v === 'face' || (v === 'unsure' && !send)) faces.push(key);
          if (!send) continue;
          try {
            const prepared = await resizeImage(blob);
            if (total + prepared.blob.size > MF_LIMITS.filesBytes) continue;
            total += prepared.blob.size;
            out.push({ mime: prepared.type, data: await toBase64(prepared.blob) });
            keys.push(key);
          } catch {
            // 열지 못한 그림은 보내지 않는다(사진 후보에서도 열 수 없는 그림으로 보인다)
          }
        }
      }
    }
    st.faceFailed = failed;
    if (failed.length) {
      // 보내지 않고 멈춘다: 까닭을 보이고 [다시 시도] · [그림 빼고 읽기]를 고르게(PR 347 채점 −2). 애매한 그림 물음은 다시 읽을 때 새로 만든다
      for (const a of unsure) URL.revokeObjectURL(a.url);
      st.busy = false;
      host.draw('#mf-face-fail-h');
      const t = root.querySelector<HTMLElement>('#mf-face-fail-h');
      revealAbove(root.querySelector<HTMLElement>('[data-mf-face-fail] .adm-form__actions'), t);
      return;
    }
    if (unsure.length) {
      // 이번에는 보내지 않는다 — 답한 뒤(또는 답하지 않고) [자료 읽기]를 다시 누른다(사람 이름 물음과 같은 차례)
      for (const a of st.faceAsks) if (!liveFace(a)) URL.revokeObjectURL(a.url);
      st.faceAsks = [...st.faceAsks.filter(liveFace), ...unsure];
      st.busy = false;
      showFace('[data-mf-face-answer=""] [data-mf-face-yes]');
      return;
    }
    if (out.length) {
      if (lvl === 'new') request.files = out;
      else request.file = out[0];
    }
    st.fileKeys = keys;
    st.faceKeys = faces;
    // 옛 판: 문서 속 그림을 보내지 못했다 — 말없이 빼지 않는다
    st.picsUnread = lvl === 'old' && oldFile && oldFile.kind !== 'pdf' && pickDocReads(oldFile.pics?.images ?? [], 1).length ? 'closed' : skipped ? 'face' : '';
    st.picsSkipped = skipped;
    st.sent = sent;
    st.source = source;
    st.file = oldFile
      ? oldFile.kind === 'hwp'
        ? (oldFile.format ?? null)
        : oldFile.kind === 'txt' || oldFile.kind === 'sheet'
          ? oldFile.kind
          : null
      : texts?.source === 'docx'
        ? docFormat(items, st.memo, items.find((c) => c.kind === 'hwp')?.format ?? null)
        : null;
    if (host.gone()) return;
    let r = await callExtract(ctx, request);
    if (host.gone()) return;
    // 파일 읽기가 닫힌 서버(files_closed — 서버 판 확인은 build 만 보고 파일 열림은 모른다): 사람이 넣은 파일 없이 문서 속 그림만 붙였으면
    // 통째로 실패시키지 않고 그림을 빼고 글자 · 표만 한 번 더 읽는다(PR #312 채점 권고 1). 서버는 AI 를 부르기 전에 거절하므로 횟수는 한 번 그대로
    if (r.kind === 'failed' && r.filesClosed && keys.length && keys.every((k) => k.includes('#')) && !closed()) {
      delete request.files;
      st.fileKeys = [];
      st.picsUnread = 'closed';
      r = await callExtract(ctx, request);
      if (host.gone()) return;
      if (r.kind !== 'done') st.picsUnread = '';
    }
    st.busy = false;
    // 스위치 읽기가 늦어 놓친 꺼짐을 서버가 알려 왔거나, 읽는 도중 꺼짐이 왔는데 서버가 다른 오류(500 · 통신)로 끝났다:
    // 오류 줄 · 다시 살아난 [자료 읽기] 대신 꺼짐 화면(PR #252 권고 #3 — 눌러도 반응 없는 단추를 남기지 않는다)
    if (r.kind === 'failed' ? r.aiOff || st.aiOff : r.kind === 'confirm' && st.aiOff) return goOff(true);
    if (r.kind === 'failed') {
      // 이미 고른 알림(그림을 빼고 읽는 중이었다)은 치운다 — 남기면 그 단추가 같은 알림을 한 번 더 띄운다(PR 348 채점 −1). 고른 것은 그대로라 [자료 읽기]로 이어진다
      // 그 자리에는 뺀 그림 수와 [그림 다시 확인]을 둔다(그 사이 얼굴 확인이 되살아났으면 그림까지 읽을 수 있게)
      const note = faceSkipNote();
      // [그림 다시 확인]으로 그림을 보낸 뒤 또 오류가 나면 뺀 그림이 없으므로, 앞서 띄운 "빼고 읽습니다" 안내도 치운다(PR 353 채점 −1)
      const old = root.querySelector('[data-mf-face-fail], [data-mf-face-skipped]');
      if (note) old?.replaceWith(note);
      else old?.remove();
      host.showError(r.message);
      // 못 읽어도 넣은 것은 그대로 가져갈 수 있다 — [직접 쓰기]가 무엇을 하는지 오류 줄 바로 아래에
      root.querySelector('[data-mf-carry]')?.remove();
      root.querySelector('[data-mf-error]')?.after(h('p', { class: 'adm-help', 'data-mf-carry': '' }, MF_TEXT.directCarry));
      return;
    }
    if (r.kind === 'confirm') {
      // 서버가 더 찾은 이름 의심: 보낸 글에서 앞뒤 문맥을 붙여 묻는다
      const t = st.sent;
      st.asks = r.words.map((w) => ({
        key: w.word.replace(/\s+/g, ''),
        word: w.word,
        field: 'memo',
        before: w.index >= 0 ? t.slice(Math.max(0, w.index - 16), w.index) : '',
        after: w.index >= 0 ? t.slice(w.end, w.end + 16) : '',
        why: '',
      }));
      host.draw();
      host.showError(AI_TEXT.askServer);
      focusAsk(root, 'input', null);
      return;
    }
    // 프로그램이 읽은 반을 넣는다(AI 는 반 칸을 비웠다)
    st.classNotes = classes ? classes.notes : [];
    const done: Done = classes?.classes.length && !r.extracted.facts.classes.length ? { ...r, extracted: { ...r.extracted, facts: { ...r.extracted.facts, classes: classes.classes } } } : r;
    host.onDone(done);
  }

  return { drawInput, redraw, goOff, probe };
}

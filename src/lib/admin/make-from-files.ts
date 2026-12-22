/**
 * 자료로 만들기 — 고른 자료 목록(파일 여러 개 · 계획서 Mf8Qz3Lk6Rt2Wn9 4절 · P6). 화면(screens/make-from-input.ts)이 쓰고 단위 시험(__tests__/make-from.test.ts)이 본다.
 *
 *   - 워드 · 한글은 이 기기에서 뽑은 글자로, PDF · 사진은 파일째로 보낸다. 글자 자료는 한 글로 잇는다("== 문서 n ==" 줄 — 파일 이름은 넣지 않음).
 *   - 서버 상한(supabase/functions/ai-extract/request.ts): 파일만이면 1~6개, 글자 자료와 함께면 5개, PDF 1개, 워드 · 한글 글자 합 40,000자.
 *   - 옛 서버 판(파일 하나만 — serverLevel 'old')에서는 자료를 하나만 고른다(지금 화면과 같음).
 *   - 차례는 사람이 [위로] · [아래로]로 바꾼다(끌어 옮기기 없음 — 키보드 · 화면 읽기 도구로 다 됨). 차례 그대로 AI 에 간다.
 * 화면 · DOM · 서버에 기대지 않는 순수 함수.
 */
import { MF_LIMITS, MF_TEXT, type ServerLevel } from './make-from-read.ts';
import { DOC_READ } from './doc-images.ts';

export type MfFileKind = 'docx' | 'hwp' | 'txt' | 'pdf' | 'image';

export interface MfItem {
  /** 화면 안 열쇠(파일 이름이 같아도 구별) */
  id: string;
  kind: MfFileKind;
  name: string;
  size: number;
  /** 워드 · 한글 · 텍스트에서 뽑은 글자 */
  text?: string;
}

export type MfBlock = 'one' | 'files' | 'with_text' | 'pdf' | 'too_long';

export const MF_FILES_TEXT = {
  one: `${MF_TEXT.oneFile} 다른 파일을 읽으려면 먼저 [자료 빼기]를 누르세요.`,
  files: `파일(PDF · 사진)은 한 번에 ${MF_LIMITS.files}개까지입니다.`,
  with_text: `워드 · 한글 · 텍스트 · 메모와 함께 보낼 때 파일(PDF · 사진)은 ${MF_LIMITS.filesWithText}개까지입니다.`,
  pdf: 'PDF 는 한 번에 1개만 읽습니다. 여러 PDF 는 하나로 묶어 올려 주세요.',
  too_long: `워드 · 한글 · 텍스트 글자를 합쳐 ${MF_LIMITS.docxWide.toLocaleString('en-US')}자까지입니다. 파일을 빼거나 두 번에 나눠 만들어 주세요.`,
  total: '파일은 모두 합쳐 10MB까지입니다. 파일 수나 크기를 줄여 다시 올려 주세요.',
  count: (n: number, max: number) => `파일 ${n}/${max}`,
  more: '더 고르기',
  up: '위로',
  down: '아래로',
  /** 워드 · 한글 속 그림(원장님 요구 2026-12-22 — 글자가 있을 만한 그림만 함께 읽음. 고르는 기준 · 사진 후보는 ../doc-images.ts) */
  docImages: `문서 속 그림 가운데 글자가 있을 만한 그림은 문서당 ${DOC_READ.perDoc}장까지 AI 가 함께 읽습니다(아주 작은 그림 · 선 · 얼굴이 보이는 그림은 빼고). 다른 그림의 글자가 필요하면 그 그림을 [사진/캡처]로 따로 올려 주세요. 학생 얼굴이 든 사진은 올리지 마세요.`,
} as const;

const isFile = (k: MfFileKind) => k === 'pdf' || k === 'image';
/** 이 기기에서 글자로 읽는 자료(워드 · 한글 · 텍스트) */
const isDoc = (k: MfFileKind) => k === 'docx' || k === 'hwp' || k === 'txt';

/** PDF · 사진 상한(글자 자료와 함께면 5, 아니면 6) */
export const fileMax = (items: readonly MfItem[], memo: boolean): number => (memo || items.some((x) => isDoc(x.kind)) ? MF_LIMITS.filesWithText : MF_LIMITS.files);

/** 이 종류를 더 고를 수 있나(막히면 까닭). 옛 판은 하나만 */
export function addBlock(items: readonly MfItem[], kind: MfFileKind, memo: boolean, level: ServerLevel): MfBlock | null {
  if (level !== 'new') return items.length ? 'one' : null;
  const files = items.filter((x) => isFile(x.kind));
  if (kind === 'pdf' && files.some((x) => x.kind === 'pdf')) return 'pdf';
  const textAfter = memo || isDoc(kind) || items.some((x) => isDoc(x.kind));
  const n = files.length + (isFile(kind) ? 1 : 0);
  if (n > (textAfter ? MF_LIMITS.filesWithText : MF_LIMITS.files)) return textAfter ? 'with_text' : 'files';
  return null;
}

/** 보내기 전 다시 보기(메모를 나중에 쓴 경우 · 글자 합) */
export function sendBlock(items: readonly MfItem[], memo: boolean, level: ServerLevel): MfBlock | null {
  if (level !== 'new' && items.length > 1) return 'one';
  const files = items.filter((x) => isFile(x.kind));
  if (files.filter((x) => x.kind === 'pdf').length > MF_LIMITS.pdf) return 'pdf';
  const texty = memo || items.some((x) => isDoc(x.kind));
  if (files.length > (texty ? MF_LIMITS.filesWithText : MF_LIMITS.files)) return texty ? 'with_text' : 'files';
  const max = level === 'new' ? MF_LIMITS.docxWide : MF_LIMITS.docx;
  if (items.filter((x) => isDoc(x.kind)).reduce((n, x) => n + [...(x.text ?? '')].length, 0) > max) return 'too_long';
  return null;
}

/** 차례 바꾸기(i 를 d 만큼 — 끝을 넘으면 그대로) */
export function moveItem<T>(items: readonly T[], i: number, d: -1 | 1): T[] {
  const j = i + d;
  if (i < 0 || i >= items.length || j < 0 || j >= items.length) return [...items];
  const out = [...items];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export const withoutItem = <T>(items: readonly T[], i: number): T[] => items.filter((_, k) => k !== i);

/**
 * 보낼 글자: 워드 · 한글 · 텍스트가 있으면 source 'docx'(문서가 하나이고 메모가 없으면 뽑은 글 그대로, 아니면 "== 문서 n ==" · "== 메모 ==" 줄로 이음),
 * 없으면 메모(source 'memo' — 서버 메모 상한 MF_LIMITS.memo 를 넘는 긴 메모는 글자 자료 'docx' 로). 둘 다 없으면 null.
 */
export function joinTexts(items: readonly MfItem[], memo: string): { source: 'docx' | 'memo'; text: string } | null {
  const docs = items.filter((x) => isDoc(x.kind));
  const m = memo.trim();
  if (!docs.length) return m ? { source: [...memo].length > MF_LIMITS.memo ? 'docx' : 'memo', text: memo } : null;
  if (docs.length === 1 && !m) return { source: 'docx', text: docs[0].text ?? '' };
  const parts = docs.map((d, i) => `== 문서 ${i + 1} ==\n${(d.text ?? '').trim()}`);
  if (m) parts.push(`== 메모 ==\n${m}`);
  return { source: 'docx', text: parts.join('\n\n') };
}

/** 파일째 보낼 것(PDF · 사진) — 목록 차례 그대로 */
export const filesOf = (items: readonly MfItem[]): MfItem[] => items.filter((x) => isFile(x.kind));

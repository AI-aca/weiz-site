/**
 * 자료로 만들기 — 고른 자료 목록(파일 여러 개 · 계획서 Mf8Qz3Lk6Rt2Wn9 4절 · P6). 화면(screens/make-from-input.ts)이 쓰고 단위 시험(__tests__/make-from.test.ts)이 본다.
 *
 *   - 워드 · 한글은 이 기기에서 뽑은 글자로, PDF · 사진은 파일째로 보낸다. 글자 자료는 한 글로 잇는다("== 문서 n ==" 줄 — 파일 이름은 넣지 않음).
 *   - 서버 상한(supabase/functions/ai-extract/request.ts): 파일만이면 1~6개, 글자 자료와 함께면 5개, PDF 1개, 워드 · 한글 글자 합 40,000자.
 *   - 옛 서버 판(파일 하나만 — serverLevel 'old')에서는 자료를 하나만 고른다(지금 화면과 같음).
 *   - 차례는 사람이 [위로] · [아래로]로 바꾼다(끌어 옮기기 없음 — 키보드 · 화면 읽기 도구로 다 됨). 차례 그대로 AI 에 간다.
 * 화면 · DOM · 서버에 기대지 않는 순수 함수.
 */
import { answerOf, askKey, listAsk, maskMemo, setAnswer, type AskItem, type NameAnswers } from './ai-write.ts';
import { labelWords } from './label-words.ts';
import { MF_LIMITS, MF_TEXT, type DocFormat, type HangulFormat, type ServerLevel } from './make-from-read.ts';
import { DOC_READ } from './doc-images.ts';
import { LIST_WHY, hasName, hideNames, listNames } from './name-list.ts';

export type MfFileKind = 'docx' | 'hwp' | 'txt' | 'sheet' | 'pdf' | 'image';

export interface MfItem {
  /** 화면 안 열쇠(파일 이름이 같아도 구별) */
  id: string;
  kind: MfFileKind;
  name: string;
  size: number;
  /** 워드 · 한글 · 텍스트에서 뽑은 글자. PDF 는 이 기기에서 뽑은 글자(./pdf-text.ts) — AI 에는 파일째 가고, AI 없이 가져가는 길에서만 쓴다 */
  text?: string;
}

export type MfBlock = 'one' | 'files' | 'with_text' | 'pdf' | 'too_long';

export const MF_FILES_TEXT = {
  one: `${MF_TEXT.oneFile} 다른 파일을 읽으려면 먼저 [자료 빼기]를 누르세요.`,
  files: `파일(PDF · 사진)은 한 번에 ${MF_LIMITS.files}개까지입니다.`,
  with_text: `워드 · 한글 · 엑셀 · 텍스트 · 메모와 함께 보낼 때 파일(PDF · 사진)은 ${MF_LIMITS.filesWithText}개까지입니다.`,
  pdf: 'PDF 는 한 번에 1개만 읽습니다. 여러 PDF 는 하나로 묶어 올려 주세요.',
  too_long: `워드 · 한글 · 엑셀 · 텍스트 글자를 합쳐 ${MF_LIMITS.docxWide.toLocaleString('en-US')}자까지입니다. 파일을 빼거나 두 번에 나눠 만들어 주세요.`,
  total: '파일은 모두 합쳐 10MB까지입니다. 파일 수나 크기를 줄여 다시 올려 주세요.',
  /** 셈 줄(최종 걸어 보기 1222 G1): 상한은 PDF · 사진에만 걸리므로 그 이름으로 세고, 워드 · 한글 · 텍스트는 따로 "문서 n개" — 넣었는데 0으로 보이지 않게 */
  count: (n: number, max: number, docs = 0) => `PDF · 사진 ${n}/${max}${docs ? ` · 문서 ${docs}개` : ''}`,
  more: '더 고르기',
  up: '위로',
  down: '아래로',
  /** 워드 · 한글 속 그림(원장님 요구 2026-12-22 — 글자가 있을 만한 그림만 함께 읽음. 고르는 기준 · 사진 후보는 ../doc-images.ts) */
  /** 바로 위 "문서 속 그림 n장을 꺼냈습니다 …" 줄이 이미 읽는 그림 · 상한을 말할 때는 되풀이하지 않고 남은 말만(최종 걸어 보기 1222 G8) */
  docImagesMore: '다른 그림의 글자가 필요하면 그 그림을 [사진/캡처]로 따로 올려 주세요. 학생 얼굴이 든 사진은 올리지 마세요.',
  docImages: `문서 속 그림 가운데 글자가 있을 만한 그림은 문서당 ${DOC_READ.perDoc}장까지 보내기 전에 보여 드리고, 넣기로 고른 그림만 AI 가 함께 읽습니다(아주 작은 그림 · 선은 빼고). 다른 그림의 글자가 필요하면 그 그림을 [사진/캡처]로 따로 올려 주세요. 학생 얼굴이 든 사진은 올리지 마세요.`,
} as const;

const isFile = (k: MfFileKind) => k === 'pdf' || k === 'image';
/** 이 기기에서 글자로 읽는 자료(워드 · 한글 · 텍스트 · 엑셀) */
export const isDoc = (k: MfFileKind) => k === 'docx' || k === 'hwp' || k === 'txt' || k === 'sheet';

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
 * 엑셀 · 표에서 복사해 붙인 글(칸 사이가 탭인 줄이 둘 이상 이어지고 칸 수가 같음) → 표 줄(| 칸 |) — 메모 · 텍스트 파일의 표도 워드 표처럼 읽히게(반 칸 · 본문 표).
 * 칸 수가 다르거나 한 줄뿐이면 그대로 둔다(탭으로 들여 쓴 글을 표로 만들지 않는다).
 */
export function tabTables(text: string): string {
  if (!text.includes('\t')) return text;
  const lines = text.split('\n');
  const cells = lines.map((l) => (/^\t*$/.test(l.trimEnd()) ? [] : l.replace(/\r$/, '').split('\t').map((c) => c.trim().replace(/\|/g, '\\|'))));
  const out: string[] = [];
  for (let i = 0; i < lines.length; ) {
    let j = i;
    while (j < lines.length && cells[j].length === cells[i].length && cells[j].length > 1) j++;
    // 머리 줄의 칸이 모두 차 있어야 표로 본다
    if (j - i < 2 || cells[i].some((c) => !c)) {
      out.push(lines[i]);
      i++;
      continue;
    }
    const row = (r: readonly string[]) => `| ${r.join(' | ')} |`;
    if (out.length && out.at(-1)?.trim()) out.push('');
    out.push(row(cells[i]), row(cells[i].map(() => '---')), ...cells.slice(i + 1, j).map(row));
    if (j < lines.length && lines[j].trim()) out.push('');
    i = j;
  }
  return out.join('\n');
}

/**
 * 이 기기에서 읽은 글자 모두(AI 없이 가져가는 길 — [직접 쓰기] · 사진 글 관문): 문서에 PDF 글자까지. AI 에 보낼 글자는 joinTexts(PDF 는 파일째 가므로 뺀다).
 */
export const carryTexts = (items: readonly MfItem[], memo: string): string => joinTexts(items.map((x) => (x.kind === 'pdf' && x.text ? { ...x, kind: 'txt' as const } : x)), memo)?.text ?? '';

/** 표의 머리 아래 줄(| --- | --- |) */
const TABLE_LINE = /^\|(?: ?-{3,} ?\|)+$/m;

/**
 * 보낼 글자: 워드 · 한글 · 텍스트가 있으면 source 'docx'(문서가 하나이고 메모가 없으면 뽑은 글 그대로, 아니면 "== 문서 n ==" · "== 메모 ==" 줄로 이음),
 * 없으면 메모(source 'memo' — 서버 메모 상한 MF_LIMITS.memo 를 넘는 긴 메모와 표가 든 메모는 글자 자료 'docx' 로: 표 줄을 텍스트 파일처럼 읽게). 둘 다 없으면 null.
 */
export function joinTexts(items: readonly MfItem[], pasted: string): { source: 'docx' | 'memo'; text: string } | null {
  const docs = items.filter((x) => isDoc(x.kind));
  const memo = tabTables(pasted);
  const m = memo.trim();
  if (!docs.length) return m ? { source: [...memo].length > MF_LIMITS.memo || TABLE_LINE.test(memo) ? 'docx' : 'memo', text: memo } : null;
  if (docs.length === 1 && !m) return { source: 'docx', text: docs[0].text ?? '' };
  const parts = docs.map((d, i) => `== 문서 ${i + 1} ==\n${(d.text ?? '').trim()}`);
  if (m) parts.push(`== 메모 ==\n${m}`);
  return { source: 'docx', text: parts.join('\n\n') };
}

/** 셈 줄 글자(화면 make-from-input.ts — PDF · 사진 n/상한, 문서가 있으면 " · 문서 n개") */
export const countText = (items: readonly MfItem[], memo: boolean): string =>
  MF_FILES_TEXT.count(items.filter((x) => isFile(x.kind)).length, fileMax(items, memo), items.filter((x) => isDoc(x.kind)).length);

/**
 * 보낸 글자 자료의 모양(자료 기록 file — 이름표). 워드 하나면 null("워드"), 한글 하나면 그 형식, 텍스트 하나면 'txt', 엑셀 하나면 'sheet',
 * 문서가 둘 이상이거나 문서 + 메모면 'mixed', 문서 없이 메모만이면 'memo'(긴 메모도 글자 길로 가므로). 글자가 없으면 null.
 */
export function docFormat(items: readonly MfItem[], memo: string, hangul: HangulFormat | null = null): DocFormat | null {
  const docs = items.filter((x) => isDoc(x.kind));
  if (!docs.length) return memo.trim() ? 'memo' : null;
  // 글자로 읽은 둘째 PDF 는 텍스트 파일이 아니다
  if (docs.length > 1 || memo.trim() || /\.pdf$/i.test(docs[0].name)) return 'mixed';
  return docs[0].kind === 'txt' || docs[0].kind === 'sheet' ? docs[0].kind : docs[0].kind === 'hwp' ? hangul : null;
}

/** 파일째 보낼 것(PDF · 사진) — 목록 차례 그대로 */
export const filesOf = (items: readonly MfItem[]): MfItem[] => items.filter((x) => isFile(x.kind));

/**
 * 보낼 글자 자료 가리기 + 물을 이름. 자료의 칸 이름("장소:" · "정원 | 20명")은 묻지 않고 "이름이 아닙니다"로 답해 둔다(label-words.ts).
 * 이름이 늘어선 자리의 낱말(참가자 줄 · 이름 열 — ./name-list.ts)도 묻는다. more: 문서 표에서 뺀 열의 이름 — 표 밖의 글에 또 있으면 묻는다.
 * plain: 사람이 이름 열이 아니라고 한 열의 낱말 — 묻지 않는다.
 * labels: 앞서 이렇게 답해 둔 낱말 — 자료를 고쳤을 수 있으므로 먼저 거두고 다시 본다(사람이 한 답은 그대로).
 */
export function maskSource(raw: string, max: number, before: NameAnswers, labels: readonly string[], more: readonly string[] = [], plain: readonly string[] = []) {
  let answers = before;
  for (const w of labels) answers = setAnswer(answers, w, null);
  const now = [...labelWords(raw), ...plain.map(askKey)].filter((w, i, all) => all.indexOf(w) === i && answerOf(answers, w) === null);
  for (const w of now) answers = setAnswer(answers, w, 'no');
  const m = maskMemo(raw, max, answers, 'memo');
  const shown = maskMemo(raw, max).text;
  const listed = [...listNames(raw), ...more.filter((w) => hasName(raw, w))].map((w) => listAsk(shown, w, 'memo', LIST_WHY)).filter((x): x is AskItem => x !== null);
  const asks = [...m.asks, ...listed].filter((x, i, all) => !now.includes(x.key) && all.findIndex((y) => y.key === x.key) === i);
  // "이름입니다"로 답한 낱말은 다른 글자에 붙여 쓴 자리("금상이하은")까지 가려서 보낸다
  const rest = hideNames(m.text, answers.names, () => '[이름]');
  return { text: rest.text, masked: m.masked + rest.masked, asks, answers, labels: now };
}

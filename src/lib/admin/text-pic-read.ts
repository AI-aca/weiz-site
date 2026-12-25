/**
 * 글 만들기 화면에 직접 올린 글자 중심 그림([글로 옮기기]를 고른 그림)을 그 자리에서 읽어 칸 · 본문에 넣기
 * (원장님 요구 2026-12-22 "<개떡같이 올려도 찰떡같이>" · "문장 중심 사진(이미지)이면 문장으로 올려야죠!").
 *
 *   읽기: 자료로 만들기와 같은 서버 함수(ai-extract)를 한 번 부른다 — 그림 파일만(files), 글 종류 힌트(kind_hint).
 *     얼굴 자동 찾기에 걸린 그림 · 찾기가 실패한 그림은 보내지 않는다(screens/text-pic-call.ts — make-from-input.ts faceIn 과 같은 도구).
 *   넣는 곳(글 종류마다 — 자료로 만들기에서 넘겨받을 때와 같은 자리):
 *     공지(일반 · 개강반 · 설명회) 등   → 비어 있는 제목 · 요약 칸, 본문 끝에 덧붙임. 설명회는 비어 있는 일정 칸, 개강반은 반이 없을 때 반 칸.
 *     수업 살펴보기 · 학습노트 · 이모저모 → [AI 에게 전할 말](그 화면의 AI 가 글을 쓴다 — make-from-pass.ts passSource 와 같은 글)
 *     통합 입시정보                       → [참고할 글]
 *     소식지                              → 소식지 AI 의 [AI 에게 전할 말]
 *   이미 쓴 칸은 덮지 않는다(본문 · 메모는 끝에 덧붙인다). 한 번 되돌리기(screens/write.ts)가 넣기 전으로 돌린다.
 *
 * 화면 · DOM · 서버에 기대지 않는 순수 함수(node --test: __tests__/text-pic-read.test.ts).
 */
import { composeText, classRows, eventDeadline, eventForm, type MfExtracted } from './make-from-read.ts';
import type { ClassRow } from '../post-template.ts';
import { PASS_MEMO_MAX, PASS_REFERENCE_MAX, passSource } from './make-from-pass.ts';
import { cutText } from './text-decode.ts';
import { DOC_IMAGE_LIMITS } from './doc-images.ts';
import { EMPTY_EVENT_FORM, type EventForm } from './post-event-input.ts';

export type TextPicTarget = 'body' | 'memo' | 'reference' | 'nl';

/** 글 종류(write.ts state.template) → 읽은 글을 넣을 곳 */
export function textPicTarget(template: string | null): TextPicTarget {
  if (template === 'class_look' || template === 'study_note' || template === 'center_misc') return 'memo';
  if (template === 'admission_info') return 'reference';
  if (template === 'newsletter') return 'nl';
  return 'body';
}

/** 넣을 곳 이름(안내 문구) */
export const TEXT_PIC_WHERE: Readonly<Record<TextPicTarget, string>> = {
  body: '비어 있는 칸과 본문 끝',
  memo: '[AI 에게 전할 말]',
  reference: '[참고할 글]',
  nl: '소식지 [AI 에게 전할 말]',
};

export const TEXT_PIC_READ = {
  /** 상자 안내(AI 가 켜져 있고 읽을 수 있을 때) */
  help: (where: string) =>
    `[그림 글자 읽기]를 누르면 AI 가 이 화면에서 그림의 글자를 읽어 ${where}에 넣습니다. 사람 얼굴이 찾아진 그림은 보내지 않습니다. 그림 속 이름 · 전화번호는 가리지 못하니 그런 그림은 본문에 직접 적어 주세요.`,
  read: '그림 글자 읽기',
  reading: '그림의 글자를 읽는 중입니다…',
  /** 읽어 넣음 */
  done: (n: number, where: string) => `그림 ${n}장의 글자를 읽어 ${where}에 넣었습니다. 맞는지 확인하고 고쳐 주세요.`,
  /** 걸린 문장이 있어 문장은 빼고 표 · 날짜만 넣음 */
  partial: '검사에 걸린 문장은 넣지 않고 표 · 날짜만 넣었습니다.',
  /** 읽었지만 넣을 글이 없음 */
  empty: '그림에서 넣을 글자를 찾지 못했습니다. 그림에 적힌 내용은 직접 적어 주세요.',
  /** 얼굴이 찾아져(또는 찾기 실패) 보내지 않은 그림 */
  faces: (n: number) => `사람 얼굴이 찾아졌거나 얼굴 찾기를 끝내지 못한 그림 ${n}장은 보내지 않았습니다.`,
  /** 모두 보내지 않음 */
  none: '보낼 수 있는 그림이 없어 읽지 않았습니다. 그림에 적힌 내용은 직접 적어 주세요.',
  /** 옛 서버(파일 하나만 받음) */
  oneOnly: (n: number) => `지금 서버는 그림을 한 번에 한 장만 읽어 첫 그림만 읽었습니다(남은 ${n}장은 읽지 않음).`,
  /** 칸 상한을 넘어 자름 */
  cut: (max: number) => `넣을 칸이 ${max.toLocaleString('en-US')}자까지라 뒤를 잘랐습니다.`,
  undo: '넣기 전으로 되돌리기',
  undone: '그림 글자를 넣기 전으로 되돌렸습니다.',
  undoAsk: '그림 글자를 넣은 뒤 고친 내용도 넣기 전으로 돌아갑니다. 되돌리겠습니까?',
} as const;

/**
 * [문서 올리기(PDF)] — 수업 살펴보기 · 학습노트 · 센터 이모저모 글 만들기 화면에서 PDF 를 바로 읽기(원장님 요구 2026-12-22, 자료로 만들기를 거치지 않음).
 * 자료로 만들기의 관문(종류를 골라 둔 길)은 PDF 글자를 넘기지 못한다(PASS_TEXT.gatePdf) — 이 단추가 같은 ai-extract 부르기 한 번으로 읽는다.
 */
export const TEXT_PIC_DOC = {
  button: '문서 올리기(PDF)',
  help: (where: string) =>
    `PDF 를 올리면 AI 가 이 화면에서 글자를 읽어 ${where}에 넣고, PDF 속 그림은 사진 칸의 사진 후보로 둡니다(사진은 고른 장마다 얼굴 가리기를 거쳐 올라갑니다). PDF 는 이 기기에서 먼저 사람 얼굴을 찾아, 얼굴이 있는 쪽은 빼고 AI 에 보냅니다. 이름 · 전화번호는 가리지 못하니 그런 PDF 는 올리지 말고 직접 적어 주세요. 한글 · 워드 · 사진은 [자료로 만들기]로 올립니다.`,
  reading: 'PDF 를 읽는 중입니다…',
  done: (where: string) => `PDF 의 글자를 읽어 ${where}에 넣었습니다. 맞는지 확인하고 고쳐 주세요.`,
  /** left: 후보 상한을 채워 보지 않은 뒤쪽 수(pdf-images.ts pagesLeft — 자료로 만들기 pdfImagesLine 과 같은 알림, 채점 #320 −2) */
  pics: (n: number, left = 0) =>
    `PDF 속 그림 ${n}장을 사진 칸의 사진 후보에 두었습니다(고른 장만 얼굴 가리기를 거쳐 올라갑니다).${left > 0 ? ` 그림 ${DOC_IMAGE_LIMITS.count}장을 채워 뒤 ${left}쪽은 보지 않았습니다.` : ''}`,
  empty: 'PDF 에서 넣을 글자를 찾지 못했습니다. 내용을 직접 적어 주세요.',
  closed: (where: string) => `지금은 이 화면에서 PDF 를 읽을 수 없습니다. PDF 의 내용을 ${where}에 직접 적어 주세요.`,
  notPdf: 'PDF 파일만 올릴 수 있습니다. 한글 · 워드 · 사진은 [자료로 만들기]로 올려 주세요.',
  undone: 'PDF 글자를 넣기 전으로 되돌렸습니다.',
} as const;

/** 지금 칸 값(넣기 전) */
export interface TextPicCurrent {
  title: string;
  summary: string;
  body: string;
  memo: string;
  event: EventForm | null;
  classes: readonly unknown[];
}

export interface TextPicFill {
  title: string;
  summary: string;
  body: string;
  memo: string;
  event: EventForm | null;
  /** 개강반: 넣을 반(없으면 null — 지금 반 그대로) */
  classes: ClassRow[] | null;
  /** 바뀐 것이 있나 */
  changed: boolean;
  /** 칸 상한으로 자름(그 상한) */
  cutAt: number | null;
}

const joinEnd = (cur: string, add: string): string => (cur.trim() ? `${cur.trimEnd()}\n\n${add}` : add);

/** 설명회 일정: 비어 있는 칸만 읽은 값으로(이미 적은 칸 · 고른 학년 · 재원생 체크는 그대로) */
function fillEvent(cur: EventForm, read: EventForm): EventForm {
  const out: EventForm = { ...cur, target_grades: [...cur.target_grades] };
  for (const k of ['apply', 'location', 'target', 'capacity'] as const) if (!cur[k].trim() && read[k].trim()) out[k] = read[k];
  // 끝 시각은 시작 일시와 짝 — 시작 일시를 읽어 넣을 때만 함께(이미 적은 일시에 다른 날의 끝 시각을 붙이지 않는다)
  if (!cur.at.trim() && read.at.trim()) {
    out.at = read.at;
    if (!cur.end.trim()) out.end = read.end;
  }
  if (!cur.target_grades.length && read.target_grades.length) out.target_grades = [...read.target_grades];
  return out;
}

/**
 * 읽은 결과를 넣은 칸 값. passed = 문장 검사 통과(아니면 문장은 빼고 표 · 날짜만 — composeText).
 * template = 지금 글 종류(write.ts state.template). base = 오늘(YYYY-MM-DD) — 신청 마감의 연도 없는 날짜를 읽는 기준(없으면 마감은 읽지 않음).
 */
export function textPicFill(x: MfExtracted, passed: boolean, template: string | null, cur: TextPicCurrent, base = ''): TextPicFill {
  const target = textPicTarget(template);
  const out: TextPicFill = { title: cur.title, summary: cur.summary, body: cur.body, memo: cur.memo, event: cur.event, classes: null, changed: false, cutAt: null };
  if (target !== 'body') {
    const src = passSource(x, '', passed);
    if (!src.trim()) return out;
    const max = target === 'reference' ? PASS_REFERENCE_MAX : PASS_MEMO_MAX;
    const c = cutText(joinEnd(cur.memo, src), max);
    out.memo = c.text;
    out.cutAt = c.cut ? max : null;
    out.changed = out.memo !== cur.memo;
    return out;
  }
  const rows = template === 'class_open' && !cur.classes.length ? classRows(x) : [];
  const t = composeText(x, passed, { dates: true });
  if (!cur.title.trim() && t.title.trim()) out.title = t.title.trim();
  if (!cur.summary.trim() && t.summary.trim()) out.summary = t.summary.trim();
  if (t.body.trim()) out.body = joinEnd(cur.body, t.body.trim());
  if (template === 'event_notice' && cur.event) out.event = fillEvent(cur.event, eventForm(x, { ...EMPTY_EVENT_FORM, target_grades: [] }, base ? eventDeadline(x, '', base) : null));
  if (rows.length) out.classes = rows;
  out.changed =
    out.title !== cur.title || out.summary !== cur.summary || out.body !== cur.body || out.classes !== null || JSON.stringify(out.event) !== JSON.stringify(cur.event);
  return out;
}

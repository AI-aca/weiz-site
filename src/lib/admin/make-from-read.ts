/**
 * 자료로 만들기(W-H, 계획서 Rw7Kp3Nx9Bq2Lt5 1-5 · 1-7 · 1-10)의 순수 조각 — 화면(screens/make-from.ts)이 쓰고 단위 시험(__tests__/make-from.test.ts)이 본다.
 *
 *   - 고른 파일 나누기(.docx · .hwp/.hwpx · .pdf · 사진 · 10MB 상한). 워드 · 한글은 이 기기에서 글자 · 표만 뽑아 글자로 보낸다
 *   - 서버 함수 ai-extract 응답 읽기(supabase/functions/ai-extract/handler.ts 머리말의 응답 약속 — 성공 · 불합격 · 확인 필요 · 실패). 모양을 믿지 않고 다시 고른다.
 *   - AI 제안(kind_suggest) → 글 틀(소식지 · 자유 글은 일반 공지로)
 *   - 칸(facts) → 반 칸 · 설명회 일정 칸, 문장 · 표 → 제목 · 요약 · 본문(본문 문법은 src/lib/post-body.ts)
 *   - 원장님 확인 화면에 남길 자료 기록(post_sources.input.extract — 가린 원문 + 칸마다 "자료의 어디서")
 * 서버 함수 폴더를 import 하지 않는다(영역 밖) — 필요한 문구는 여기에 같은 뜻으로 둔다.
 */
import { FACT_LINE_MAX, NOTICE_KINDS, TEMPLATES, templateReady, validateGeneralNotice, type ClassRow, type TemplateCode } from '../post-template.ts';
import type { EventForm } from './post-event-input.ts';
import type { EventKind } from '../post-event.ts';
import { extractTargetGrades, mentionsEnrolled } from './editor/grade-pick.ts';
import { scopeAllowed } from '../posts.ts';
import { euroRo } from '../josa.ts';
import { readDeadline, type Deadline } from './event-deadline.ts';

// ── 파일 ─────────────────────────────────────────────

/** 서버 함수와 같은 상한(supabase/functions/ai-extract/config.ts) */
export const MF_LIMITS = {
  fileBytes: 10 * 1024 * 1024,
  /**
   * 서버가 메모(source 'memo')로 받는 상한. 화면 메모 칸은 문서 상한(docx · docxWide)까지 받고, 이보다 길면 글자 자료(source 'docx')로 보낸다
   * — 서버는 memo · docx 를 같은 글자 자료로 읽고 상한만 다르다(ai-extract config.ts TEXT_MAX · isTextSource, 원장님 요구 2026-12-22 TXT 붙여넣기)
   */
  memo: 1000,
  /** 옛 서버 판(파일 하나 · 워드 12,000자) */
  docx: 12_000,
  /** 새 서버 판(#162 · #166 — config.ts TEXT_MAX.docx) */
  docxWide: 40_000,
  /** 파일만이면 1~6개, 글자 자료(메모 · 워드 · 한글)와 함께면 5개, PDF 는 1개, 줄인 뒤 합 10MB(request.ts FILES_MAX · FILES_WITH_TEXT_MAX) */
  files: 6,
  filesWithText: 5,
  pdf: 1,
  filesBytes: 10 * 1024 * 1024,
} as const;

export type SourceKind = 'memo' | 'docx' | 'pdf' | 'image';

export type FilePick = { kind: 'docx' | 'hwp' | 'txt' | 'sheet' | 'pdf' | 'image'; mime: string } | { kind: 'bad'; code: 'type' | 'size' | 'empty' | 'heic' | 'convert' };

/** 한글 파일 형식(hwp-extract.ts HwpFormat 과 같은 값) */
export type HangulFormat = 'hwp' | 'hwpx';
/** 글자 길('docx')로 보낸 자료의 실제 모양: 한글 파일 · 텍스트 파일 · 여러 문서나 문서 + 메모 · 긴 메모(최종 걸어 보기 1222 G3 — TXT 가 "워드"로 보이지 않게) */
export type DocFormat = HangulFormat | 'txt' | 'sheet' | 'mixed' | 'memo';

const EXT = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
const IMAGE_MIME: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** 고른 파일을 나눈다(이름의 확장자 · 형식 · 크기). 한글(.hwp · .hwpx)은 워드처럼 이 기기에서 읽는다(형식은 파일 앞머리로 다시 고른다) */
export function pickFile(f: { name: string; type: string; size: number }): FilePick {
  const ext = EXT(f.name);
  // 아이폰 HEIC: [파일] 앱에서 고르면 원본 그대로 온다(사진 보관함에서 [사진/캡처]로 고르면 JPEG 로 바뀜 — 계획서 6절)
  // 화면이 이 기기에서 바꿔 본다(screens/make-from-input.ts openPhoto) — 못 열면 안내
  if (ext === 'heic' || ext === 'heif' || /^image\/hei[cf]/i.test(f.type)) return { kind: 'bad', code: 'heic' };
  // GIF · BMP · AVIF: 서버가 받지 않는 그림 — 화면이 이 기기에서 사진으로 바꿔 넣는다(HEIC 와 같은 길)
  if (/^(?:gif|bmp|avif)$/.test(ext) || /^image\/(?:gif|bmp|avif)$/i.test(f.type)) return { kind: 'bad', code: f.size > 0 ? 'convert' : 'empty' };
  let pick: FilePick;
  if (ext === 'hwp' || ext === 'hwpx' || /hwp/i.test(f.type)) pick = { kind: 'hwp', mime: 'hwp' };
  else if (ext === 'docx' || f.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') pick = { kind: 'docx', mime: 'docx' };
  else if (ext === 'pdf' || f.type === 'application/pdf') pick = { kind: 'pdf', mime: 'application/pdf' };
  // 엑셀 · CSV: 이 기기에서 표 글자로 읽는다(./sheet-extract.ts). 확장자가 먼저 — 윈도우는 .csv 를 옛 엑셀 형식(vnd.ms-excel)으로 알린다
  else if (/^(?:xlsx|xlsm|csv|tsv)$/.test(ext) || f.type === 'text/csv' || f.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') pick = { kind: 'sheet', mime: 'sheet' };
  // 텍스트(.txt — 메모장 등): 워드처럼 이 기기에서 글자로 읽는다(글자 깨짐 판별은 ./text-decode.ts)
  else if (ext === 'txt' || f.type === 'text/plain') pick = { kind: 'txt', mime: 'text/plain' };
  else if (IMAGE_MIME[ext] || /^image\/(jpeg|png|webp)$/.test(f.type)) pick = { kind: 'image', mime: IMAGE_MIME[ext] ?? f.type };
  else return { kind: 'bad', code: 'type' };
  if (f.size <= 0) return { kind: 'bad', code: 'empty' };
  if (f.size > MF_LIMITS.fileBytes) return { kind: 'bad', code: 'size' };
  return pick;
}

// ── 화면 문구(계획서 1-7 "안내 문구") ─────────────────────

/** 은 · 는(끝 글자 받침으로) */
const topic = (w: string): string => {
  const c = w.trim().charCodeAt(w.trim().length - 1) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 !== 0 ? '은' : '는';
};

/** 자료로 만들기 → 글 만들기 한 줄 걸음의 앞 세 걸음(열쇠는 글 만들기 걸음과 겹치지 않게 mf-) */
export const MF_FLOW_KEYS = ['mf-input', 'mf-kind', 'mf-check'] as const;

/**
 * 자료로 만들기와 넘어간 글 만들기 화면이 같은 걸음 표시를 쓴다(최종 걸어 보기 1222 G5 — 두 벌이던 "5단계" · "5단계 중 2단계").
 * 자료 넣기 · 무엇을 만들까 · 확인 + 글 만들기 걸음에서 틀 고르기를 뺀 것(자료로 만들기가 틀을 정한다).
 */
export function flowSteps<T extends { key: string; label: string }>(write: readonly T[]): { key: string; label: string; skip?: boolean }[] {
  const rest: { key: string; label: string; skip?: boolean }[] = write.filter((s) => s.key !== 'pick').map((s) => ({ key: s.key, label: s.label }));
  // 걸음 수는 글 종류와 상관없이 같다(PR #323 채점 G5 −1): 만들기 걸음이 없는 틀(소식지)은 그 자리를 "건너뜀"으로 남긴다.
  // 종류는 ② 에서 정해지거나 바뀌므로, 줄이 6 · 7 로 바뀌면 흐름 가운데에서 번호가 바뀐다.
  if (!rest.some((s) => s.key === 'make')) rest.splice(Math.max(0, rest.findIndex((s) => s.key === 'preview')), 0, { key: 'make', label: MF_TEXT.makeStep, skip: true });
  return [...MF_FLOW_KEYS.map((key, i) => ({ key, label: MF_TEXT.steps[i] })), ...rest];
}

export const MF_TEXT = {
  title: '자료로 만들기',
  intro: '메모 · 텍스트 · 워드 · 한글 · 엑셀 · PDF · 사진을 넣으면 AI 가 글 종류를 고르고 칸을 채웁니다. 자료에 있는 값만 넣고, 짐작한 값은 노란 칸으로 보입니다.',
  /** 이 화면의 세 걸음. 뒤 걸음(주요 정보 · 만들기 · 미리보기 · 확인 요청)은 글 만들기 화면 것을 그대로 잇는다(flowSteps) */
  steps: ['자료 넣기', '무엇을 만들까', '확인'],
  /** 만들기 걸음이 없는 틀(소식지)에서 자리만 지키는 걸음 이름(글 만들기 화면 stepsFor 의 만들기와 같은 말) */
  makeStep: '만들기',
  file: '파일 고르기',
  fileHelp: '워드(.docx) · 한글(.hwp · .hwpx) · 엑셀(.xlsx · .csv) · 텍스트(.txt) · PDF · 사진(JPG · PNG · WEBP · GIF), 10MB까지.',
  photo: '사진/캡처',
  memo: '메모 붙여넣기',
  memoHelp: '핵심 정보를 적거나 붙여 넣으세요. 대충 써도 됩니다. 긴 글(문서 · 텍스트 파일 내용)도 붙여 넣을 수 있습니다. 학생 이름 · 전화번호는 적지 마세요.',
  /** 파일을 고른 뒤 결과 한 줄이 나오기 전(이 기기에서 뽑는 중) */
  picking: (name: string) => `${name} 파일을 읽는 중입니다.`,
  /** 아이폰 HEIC 를 이 기기에서 바꾸는 중(끝날 때까지 [자료 읽기] · [파일 고르기] · [사진/캡처]가 막힌다 — 까닭은 단추 옆 readWait) */
  heicPicking: (name: string) => `${name} 사진을 올릴 수 있게 바꾸는 중입니다.`,
  /** 막힌 [자료 읽기] 바로 위 한 줄. go = 자료를 읽지 않는 종류(수업 살펴보기 등)에서 대신 누를 단추 이름 */
  readWait: (heic: boolean, go = '') => `${heic ? '사진을 바꾸는 중입니다.' : '파일을 읽는 중입니다.'} 끝나면 ${go ? `위의 [${go}]` : '[자료 읽기]'}를 누를 수 있습니다.`,
  /** 고른 파일을 읽거나 바꾸는 동안 막힌 관문 단추(글 만들기로 넘기기) */
  gateWait: '고른 파일을 읽거나 바꾸는 중입니다. 끝나면 이 단추를 누를 수 있습니다.',
  /** 뽑기가 기다림 상한을 넘음 */
  tooComplex: '파일이 너무 복잡해 읽지 못했습니다. [파일] → [PDF로 저장]한 뒤 올려 주세요.',
  fileUnread: '파일을 읽지 못했습니다. 다시 올려 주세요.',
  /** 여러 파일을 이어서 고른 때: 넣지 못한 파일의 이름과 까닭(다음 파일이 들어가도 남는다 — PR 342 채점 −2) */
  notAdded: (name: string, why: string) => `${name}: ${why}`,
  /** 한꺼번에 고른 것 가운데 앞 파일이 막혀 읽지 않은 파일 */
  notTried: '앞 파일을 넣지 못해 이 파일은 읽지 않았습니다. 다시 골라 주세요.',
  /** 한글 파일을 읽지 못했을 때만(까닭 글이 없을 때 쓰는 기본 안내) */
  hwp: '한글 파일을 읽지 못했습니다. 한글에서 [파일] → [PDF로 저장]한 뒤 올려 주세요.',
  badType: '워드(.docx) · 한글(.hwp · .hwpx) · 엑셀(.xlsx · .csv) · 텍스트(.txt) · PDF · 사진(JPG · PNG · WEBP · GIF) 파일만 올릴 수 있습니다.',
  /** 형식은 알지만 읽지 못하는 파일: 무엇으로 저장해 올리면 되는지 */
  badTypeSave: (what: string, how: string) => `${what} 파일은 바로 읽지 못합니다. ${how} 올려 주세요.`,
  convertDone: '그림을 올릴 수 있는 사진으로 바꿔 넣었습니다. 움직이는 그림이면 첫 장면만 읽습니다.',
  convertFail: '그림을 열지 못해 넣지 못했습니다. 화면을 캡처하거나 JPG · PNG 로 저장해 올려 주세요.',
  tooBig: '파일은 10MB까지입니다. 파일 크기를 줄여 다시 올려 주세요.',
  empty: '파일이 비어 있습니다.',
  heic: '이 기기에서는 아이폰 사진(HEIC)을 열지 못해 넣지 못했습니다. 아이폰에서 [사진/캡처] 단추로 사진 보관함에서 고르면 JPG 로 바뀌어 올라갑니다.',
  /** [파일] 앱에서 고른 HEIC 를 이 기기(아이폰 · 맥 사파리)가 열어 올릴 수 있는 사진으로 바꿔 넣음 */
  heicDone: '아이폰 사진(HEIC)을 이 기기에서 올릴 수 있는 사진으로 바꿔 넣었습니다.',
  /** 옛 판 서버(파일 하나만) — 원장님 · 선생님이 읽는 글이라 쉬운 말로 */
  oneFile: '지금은 파일을 하나씩만 읽습니다.',
  /** 자료 읽기가 꺼져 있음(mode_off) */
  offTitle: '자료 읽기가 지금 꺼져 있습니다.',
  /** 사진 가리기가 있는 화면으로 안내(수업 살펴보기 · 학습노트 → 글 만들기, 센터 이모저모 → 센터 이야기 글쓰기 — #162 채점 조건 ②) */
  gate: (label: string, where = '글 만들기') => `${label}${topic(label)} 사진 얼굴 가리기를 거쳐야 해서 ${where} 화면에서 씁니다.`,
  gateGo: (label: string, where = '글 만들기') => `${where}에서 ${label} 쓰기`,
  /** 관문 아래 한 줄: 읽은 글자 · 사진은 넘어가지 않는다(다시 써야 함을 미리 알림) */
  gateNoText: '자료의 글자는 그 화면의 [AI 에게 전할 말]로, 넣은 사진 · 문서 속 그림은 사진 후보로 넘어갑니다. 사진은 고른 장마다 얼굴 가리기를 거쳐 올라갑니다.',
  /** [자료 읽기]를 눌러 막혔을 때 아래 알림(관문 글은 위 상자에만 — 같은 글 두 번 금지) */
  gateBlocked: (go: string) => `이 종류는 여기서 자료를 읽지 않습니다. 위 [${go}]를 누르면 넣은 자료를 그 화면으로 넘깁니다.`,
  privacy: '학생 이름 · 전화번호가 든 자료는 올리지 마세요',
  docxNote: '워드 파일은 이 기기에서 글자 · 표만 뽑아 보냅니다. 파일 자체는 보내지 않습니다.',
  hwpNote: '한글 파일은 이 기기에서 글자 · 표만 뽑아 보냅니다. 파일 자체는 보내지 않습니다.',
  /** 문서 속 그림을 꺼낸 워드 · 한글(새 서버 판): 위 그림 줄(docImagesLine)과 어긋나지 않게 — 글자 · 표만 보낸다고 하지 않는다(PR #312 채점) */
  docPicsNote: (what: '워드' | '한글') => `${what} 파일 자체는 보내지 않습니다. 이 기기에서 뽑은 글자 · 표와, 위에 적은 대로 글자가 있을 만한 그림만 보냅니다.`,
  /** 파일 읽기가 닫힌 서버(files_closed)라 문서 속 그림을 빼고 글자 · 표만 다시 읽었다(PR #312 채점 권고 1) */
  picsUnread: '그림 속 글자는 읽지 못했습니다. 지금 서버는 그림 · 파일 읽기를 열지 않아 문서의 글자 · 표만 읽었습니다. 그림에만 있던 날짜 · 시간 · 장소는 칸에 직접 넣어 주세요.',
  /** 얼굴 확인 프로그램이 열리지 않아 그림을 빼고 읽음([그림 빼고 읽기]). 다른 문서의 그림은 읽었을 수 있어 뺀 수만 말한다(PR 350 채점 −1) */
  picsUnreadFace: (n: number) => `문서 속 그림 ${n}장의 글자는 읽지 못했습니다. 얼굴 확인 프로그램이 열리지 않아 그 그림은 보내지 않았습니다. 그 그림에만 있던 날짜 · 시간 · 장소는 칸에 직접 넣어 주세요. [처음부터 다시]를 누르면 그림까지 다시 읽어 볼 수 있습니다.`,
  txtNote: '텍스트 파일은 이 기기에서 글자만 읽어 보냅니다. 파일 자체는 보내지 않습니다.',
  /** 둘째 PDF(글자만 함께 — ./pdf-text.ts) */
  pdfTextNote: '이 PDF 는 이 기기에서 뽑은 글자만 보냅니다. 파일 자체는 보내지 않습니다.',
  sheetNote: '엑셀 파일은 이 기기에서 칸의 글자만 뽑아 보냅니다. 파일 자체는 보내지 않습니다.',
  /** 엑셀 · CSV 읽은 결과 한 줄 */
  sheetRead: (s: { sheetCount: number; tableCount: number; charCount: number; truncated: boolean }, limit: number) =>
    `엑셀에서 시트 ${s.sheetCount}개 · 표 ${s.tableCount}개 · 글자 ${s.charCount.toLocaleString('en-US')}자를 읽었습니다.${s.truncated ? ` 뒷부분은 ${limit.toLocaleString('en-US')}자에서 잘렸습니다.` : ''}`,
  /** 텍스트 파일 읽은 결과 한 줄(인코딩 이름 · 글자 수 · 잘림) */
  txtRead: (encoding: string, chars: number, cut: boolean, limit: number) =>
    `텍스트(${encoding})에서 글자 ${chars.toLocaleString('en-US')}자를 읽었습니다.${cut ? ` 뒷부분은 ${limit.toLocaleString('en-US')}자에서 잘렸습니다.` : ''}`,
  /** 메모 칸에 붙여 넣은 글이 상한을 넘어 잘림(말없이 자르지 않는다) */
  memoCut: (chars: number, limit: number) =>
    `붙여 넣은 글 ${chars.toLocaleString('en-US')}자 가운데 앞 ${limit.toLocaleString('en-US')}자만 넣었습니다. 나머지는 .txt 파일로 저장해 [파일 고르기]로 올리거나 두 번에 나눠 만들어 주세요.`,
  /** 한글 파일에서 늘 읽지 않는 것(조용히 빠뜨리지 않게 늘 보인다 — hwp-extract.ts 머리말 3). 실제로 뺀 머리글 · 메모와 되살리지 못한 번호 등은 경고 줄로 */
  hwpSkip: '그림 · 수식 · 차트는 읽지 않습니다. 머리글 · 각주 · 메모처럼 뺀 것이 있으면 따로 알립니다.',
  /** 문서 속 그림을 꺼낸 한글 파일: 위 그림 줄과 어긋나지 않게 "그림"을 뺀다(최종 걸어 보기 1222 G8) */
  hwpSkipPics: '수식 · 차트는 읽지 않습니다. 머리글 · 각주 · 메모처럼 뺀 것이 있으면 따로 알립니다.',
  /** 뽑은 결과 한 줄 */
  hwpRead: (format: HangulFormat, s: { paragraphCount: number; headingCount?: number; tableCount: number; charCount: number; truncated: boolean }, limit: number = MF_LIMITS.docx) =>
    `${hangulLabel(format)}에서 ${s.headingCount ? `제목 ${s.headingCount.toLocaleString('en-US')}개 · ` : ''}문단 ${s.paragraphCount.toLocaleString('en-US')}개 · 표 ${s.tableCount}개 · 글자 ${s.charCount.toLocaleString('en-US')}자를 읽었습니다.${s.truncated ? ` 뒷부분은 ${limit.toLocaleString('en-US')}자에서 잘렸습니다.` : ''}`,
  fileNote: 'PDF · 사진은 읽는 데만 쓰고 보관하지 않습니다.',
  /** 사진 글(관문)을 골랐을 때의 사진 줄 — [AI 로 PDF 읽고 넘기기]도 사진은 보내지 않는다 */
  photoGated: '이 사진은 AI 에 보내지 않고 사진 후보로만 넘깁니다.',
  /** 첫 PDF: AI 에 보내기 전에 하는 일(../pdf-pages.ts readyPdf) */
  pdfNote: 'AI 에 보내기 전에 이 기기에서 사람 얼굴을 찾아, 얼굴이 있는 쪽은 빼고 보냅니다.',
  photoNote: '사진은 긴 변 1600px 로 줄여 보냅니다.',
  /** 사진 · 캡처도 글 만들기 사진 칸의 사진 후보로(고른 것만 얼굴 가리기를 거쳐 올림 — screens/write.ts docPhotoBox) */
  photoPick: '다음 화면(글 만들기) 사진 칸에서 이 사진을 사진 후보로 고를 수 있습니다(글자만 넘기는 [센터 이야기로 넘기기]로는 넘어가지 않습니다). 고르면 얼굴을 가린 그림만 올립니다.',
  /** 옛 판(파일 하나씩): 새로 고른 파일이 앞 파일을 바꿨을 때 */
  replaced: (name: string) => `앞에 고른 자료(${name})는 뺐습니다. 지금은 파일을 하나씩만 읽습니다. 여러 장이면 한 장씩 따로 만들거나 다른 장의 내용을 메모 칸에 적어 주세요.`,
  chosen: '고른 자료',
  drop: '자료 빼기',
  read: '자료 읽기',
  reading: '자료를 읽는 중입니다(최대 2분). 기다리지 않으려면 [직접 쓰기]를 누르세요.',
  noInput: '파일을 고르거나 메모를 붙여 넣어 주세요.',
  memoAndFile: '파일을 골랐으면 그 파일을 읽습니다. 메모만 보내려면 [자료 빼기]를 누르세요.',
  kindTitle: '무엇을 만들까요?',
  kindSuggest: (label: string) => `AI 제안: ${label}`,
  kindKeep: '이대로',
  kindOther: '다른 종류',
  /** ② [다른 종류] 아래 사진 글(수업 살펴보기 · 학습노트 · 센터 이모저모) 묶음 — ① 관문과 같은 글 만들기 화면 */
  lookTitle: '사진 글로 만들기',
  kindChosen: (label: string) => `${label}${euroRo(label)} 만듭니다.`,
  newsletter: '소식지는 [직접 쓰기]의 소식지 틀에서 일정 메모로 채웁니다. 이 자료는 일반 공지로 만듭니다.',
  /** AI 가 입시정보로 보았지만 통합 입시정보를 고를 수 없는 사람(센터 관리자) — 말없이 일반 공지로 바꾸지 않는다(글 종류 × 자료 표 12-23) */
  admissionOwner: 'AI 는 입시정보 자료로 보았습니다. 통합 입시정보는 총괄 관리자만 쓰는 글이라 이 자료는 일반 공지로 만듭니다. 입시정보 글이 필요하면 총괄 관리자에게 자료를 전해 주세요.',
  /** 소식지(자료로 만들기 C2): 일정 · 표는 소식지 칸으로, 머리말 · 카드 설명 문장은 다음 화면의 [AI 로 소식 문장 만들기](PR #315 — 자료 글을 함께 넘김) */
  nlNote: '자료의 일정은 주요 일정으로, 표는 소식 카드로 넣습니다. 머리말과 카드 설명 문장은 다음 화면의 [AI 로 소식 문장 만들기]로 씁니다. 이 자료의 글도 함께 넘어갑니다.',
  checkTitle: '확인',
  checkHelp: '노란 칸은 짐작했거나 파일에서 읽은 값입니다. 맞으면 [맞음], 아니면 [비우고 직접 넣기]를 누르세요.',
  ok: '맞음',
  clear: '비우고 직접 넣기',
  cleared: '비웠습니다. 다음 걸음에서 직접 넣어 주세요.',
  confirmed: '확인함',
  where: '자료의 어디서',
  whereShort: (q: string) => `자료: "${q}"`,
  fileCheck: '파일에서 읽은 값이라 자료와 맞대 보지 못했습니다. 원본과 같은지 확인하세요.',
  pending: (n: number) => `노란 칸 ${n}곳을 아직 확인하지 않았습니다. 맞으면 [맞음]을, 아니면 [비우고 직접 넣기]를 누르세요.`,
  omittedTitle: (n: number) => `글에 넣지 않은 것 ${n}가지`,
  omittedNone: '글에 넣지 않은 것: 없음',
  blankedTitle: (n: number) => `비워 둔 곳 ${n}곳`,
  warnTitle: '다른 기관 이름',
  rejected: '만든 문장이 자동 검사에 걸려 제목 · 요점 · 문단은 넣지 않았습니다. 칸 · 표만 넣었습니다. 다음 걸음에서 문장을 직접 써 주세요.',
  rejectedHits: '걸린 곳',
  madeTitle: '만든 글',
  points: '요점',
  sections: '소제목 · 문단',
  tables: '표',
  dates: '일정',
  classN: (n: number) => `반 ${n}`,
  event: '설명회·간담회·행사 일정',
  noTitle: '(제목 없음 — 다음 걸음에서 넣어 주세요)',
  next: '이어서 글 만들기',
  restart: '처음부터 다시',
  restartAsk: '읽은 결과를 버리고 자료 넣기부터 다시 할까요?',
  /** 도중에 직접 쓰기로 넘어가기(들어가기 전 기본은 directLink [직접 쓰기] — 통합 점검 3번) */
  direct: '직접 쓰기로 계속',
  directHelp: '[직접 쓰기로 계속]은 만든 제목 · 요점 · 문단 · 표를 본문 칸에 넣고 틀 고르기부터 직접 씁니다(칸 값은 넣지 않습니다).',
  draftAsk: '이 기기에 쓰던 글(서버에 저장 전)이 있습니다. 자료로 만든 글로 바꾸면 그 글은 이 기기에서 사라집니다. 바꿀까요?',
  sourceTitle: '자료 원문(가린 뒤)',
  sourceKeep: '자료 원문은 이 기기에 보관하지 않습니다. 저장할 때 총괄 관리자 확인용으로 가린 글자만 함께 저장합니다.',
  writeLink: '자료로 만들기',
  writeLinkHelp: '메모 · 워드 · 한글 · 엑셀 · PDF · 사진을 넣으면 글 종류와 칸을 먼저 채워 줍니다.',
  /** 수업 살펴보기 · 학습노트 · 센터 이모저모 · 통합 입시정보 글 만들기 주요 정보 맨 위(원장님 요구 2026-12-22 — B2 · B3) */
  writeLinkLook: '한글 · 워드 · 엑셀 · 텍스트 파일 · 사진을 올려 시작합니다. 읽은 글자는 [AI 에게 전할 말]로, 사진은 사진 후보(얼굴 가리기를 거침)로 이 화면에 가져옵니다.',
  writeLinkAdmission: '모집 요강 · 안내문(한글 · 워드 · 엑셀 · PDF · 텍스트 · 사진)을 올려 시작합니다. 읽은 분류 · 일정 · 요점은 칸으로, 자료 글은 [참고할 글]로 이 화면에 가져옵니다.',
  directLink: '직접 쓰기',
  /** 넣은 자료가 있을 때 [직접 쓰기] 위 한 줄(AI 없이 가져가는 것 — make-from-direct.ts) */
  directCarry: '[직접 쓰기]를 누르면 이 기기에서 읽은 글자와 사진을 글 만들기로 가져갑니다(AI 를 쓰지 않습니다).',
  /** [직접 쓰기] 전 이름 물음(글자를 이 기기에서 본문으로 옮긴다 — AI 에 보내지 않으므로 "보냅니다"라고 쓰지 않는다) */
  directAskHelp: '아래 낱말이 사람 이름이면 가려서(예: 김O현) 넣습니다. 이름이 아니면 [이름이 아닙니다]를 눌러 주세요. 답하지 않은 낱말은 가려서 넣습니다. 다 보았으면 [직접 쓰기]를 다시 눌러 주세요.',
  directAskYes: '이름입니다 · 가려서 넣습니다',
  directAskedYes: '답: 이름 — 가려서 넣습니다',
  directAskedNo: '답: 이름 아님 — 그대로 넣습니다',
  directAskLeft: (n: number) => `답하지 않은 낱말 ${n}개 — 이대로 [직접 쓰기]를 누르면 가려서 넣습니다`,
  directAskDone: '모두 답했습니다. [직접 쓰기]를 누르면 넣습니다.',
  directWait: '파일을 읽는 중입니다. 끝나면 [직접 쓰기]를 다시 눌러 주세요.',
  /** AI 꺼짐: 무엇을 만들까요의 빈 값 · 도움말 */
  kindOff: '모름(다음 화면에서 고름)',
  kindOffHelp: '모르면 비워 두세요. 다음 화면에서 글 종류를 고릅니다.',
  /** AI 꺼짐: 자료 줄 — 이 기기에서 읽은 것 · 못 읽는 것과 할 일 */
  offDoc: '이 기기에서 글자 · 표만 읽었습니다. 아무 곳에도 보내지 않았습니다.',
  offImage: '사진 속 글자는 지금 읽지 못합니다. 필요한 글자는 아래 메모 칸에 적어 주세요. 사진은 글 만들기의 사진 후보로 가져갑니다.',
  offPics: (n: number) => `문서 속 그림 ${n}장은 글 만들기의 사진 후보로 가져갑니다. 그림 속 글자는 지금 읽지 못합니다.`,
} as const;

/**
 * 자료로 만들기에 들어온 목록(?from=, 글 만들기 틀 고르기의 [자료로 만들기]가 넘긴다): 메뉴의 지금 위치 · [← 글 만들기]가 그 목록을 따른다.
 * from 이 없으면(주소를 직접 연 경우) 글 만들기(?from 없음 = 공지사항)와 같게 공지사항(관리자 점검 F5)
 */
export const MAKE_FROM_LIST: Readonly<Record<string, string>> = { notice: '/admin/notices/', story: '/admin/stories/', admission: '/admin/admission/' };
const knownFrom = (from: string | null): from is string => from !== null && Object.hasOwn(MAKE_FROM_LIST, from);
export const makeFromList = (from: string | null): string => (knownFrom(from) ? MAKE_FROM_LIST[from] : MAKE_FROM_LIST.notice);
export const makeFromHref = (from: string | null, kind = ''): string => {
  const q = [knownFrom(from) ? `from=${from}` : '', kind ? `kind=${encodeURIComponent(kind)}` : ''].filter(Boolean).join('&');
  return `/admin/make-from/${q ? `?${q}` : ''}`;
};
export const makeFromBack = (from: string | null): string => (knownFrom(from) ? `/admin/write/?from=${from}` : '/admin/write/');

/** 받지 않는 형식의 안내: 흔한 옛 형식은 무엇으로 저장하면 되는지까지 */
const SAVE_AS: Readonly<Record<string, readonly [string, string]>> = {
  doc: ['옛 워드(.doc)', '워드에서 [다른 이름으로 저장] → Word 문서(.docx)로 저장해'],
  xls: ['옛 엑셀(.xls)', '엑셀에서 [다른 이름으로 저장] → Excel 통합 문서(.xlsx)로 저장해'],
  ppt: ['파워포인트', 'PDF로 저장해'],
  pptx: ['파워포인트', 'PDF로 저장해'],
};
export function badTypeText(name: string): string {
  const s = SAVE_AS[EXT(name)];
  return s ? MF_TEXT.badTypeSave(...s) : MF_TEXT.badType;
}

/** 한글 파일 이름표: 한글(.hwp) · 한글(.hwpx) */
export function hangulLabel(format: HangulFormat): string {
  return format === 'hwpx' ? '한글(.hwpx)' : '한글(.hwp)';
}

/** 서버 실패 이유 → 운영실 문구(ai-extract errors.ts FAIL_MESSAGE 와 같은 뜻) */
export const MF_FAIL: Readonly<Record<string, string>> = {
  off: '지금은 자료 읽기를 쓸 수 없습니다. [직접 쓰기]로 칸에 직접 넣어 주세요.',
  key: '지금은 자료 읽기를 쓸 수 없습니다. [직접 쓰기]로 칸에 직접 넣어 주세요.',
  billing: '지금은 자료 읽기를 쓸 수 없습니다. [직접 쓰기]로 칸에 직접 넣어 주세요.',
  limit_ours: '오늘 자료 읽기 횟수를 다 썼습니다. 밤 12시가 지나면 다시 쓸 수 있습니다. 지금 쓰려면 [직접 쓰기]를 누르세요.',
  limit_google: '요청이 몰려 잠시 쓸 수 없습니다. 잠시 뒤 다시 누르거나 [직접 쓰기]로 넣어 주세요.',
  timeout: '응답이 늦어 멈췄습니다. 다시 누르거나 [직접 쓰기]로 넣어 주세요.',
  blocked: '자료에 개인정보로 보이는 내용이 있어 읽지 못했습니다. 학생 이름 · 전화번호를 지운 자료로 다시 올려 주세요.',
  input: '보낸 자료를 확인해 주세요.',
  auth: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
  error: '자료를 읽지 못했습니다. 다시 누르거나 [직접 쓰기]로 넣어 주세요.',
};

/** 파일 읽기가 닫혀 있을 때(ai-extract handler.ts files_closed 와 같은 문구) */
export const MF_FILES_CLOSED = 'PDF · 사진 읽기는 아직 열지 않았습니다. 메모로 붙여 넣거나 칸에 직접 넣어 주세요.';

/** 빈칸 이유(ai-extract verify.ts PROBLEM_TEXT 와 같은 뜻) */
export const MF_PROBLEM: Readonly<Record<string, string>> = {
  no_quote: '자료의 어느 글자에서 읽었는지가 없어 비워 두었습니다.',
  not_in_source: '자료에 없는 글자라 비워 두었습니다.',
  unreadable: '자료 글자에서 이 값을 다시 읽지 못해 비워 두었습니다.',
  ambiguous: '자료 글자에 값이 둘 이상 있어 비워 두었습니다.',
  mismatch: '자료 글자에서 다시 읽은 값과 달라 비워 두었습니다.',
  other_subject: '우리 센터 과목(수학 · 과학)이 아니어서 비워 두었습니다.',
  privacy: '개인정보로 보이는 내용이라 비워 두었습니다.',
  too_long: '너무 길어 비워 두었습니다.',
  hidden: '보이지 않는 글자가 들어 있어 비워 두었습니다.',
  banned: '쓰지 않는 문구가 들어 있어 비워 두었습니다.',
  hq_result: '본사 · 전국 실적으로 보이는 내용이라 비워 두었습니다.',
  format: '서식 · 주소 · 이모지 같은 글자가 들어 있어 비워 두었습니다.',
  principle: '자료에 없는 숫자 · 날짜 · 학년 · 학교 같은 글자가 들어 있어 비워 두었습니다.',
  /** 파일 자료의 이름 의심(#166 — 서버 verify.ts PROBLEM_TEXT.pending_name 과 같은 글). 물음에 "이름이 아닙니다"면 채운다 */
  pending_name: '사람 이름인지 확인할 낱말이 있어 비워 두었습니다. 이름이 아니라고 답하면 채웁니다.',
};
export const problemText = (p: string): string => MF_PROBLEM[p] ?? '확인이 필요해 비워 두었습니다.';

/** 짐작 표시(서버 GuessKind) → 짧은 말 · 긴 설명("메모" 대신 "자료") */
export const MF_GUESS: Readonly<Record<string, { short: string; long: string }>> = {
  year: {
    short: '연도 짐작',
    long: '자료에 연도가 없어 오늘 뒤 가장 가까운 날로 읽었습니다.',
  },
  pm: {
    short: '오후로 읽음',
    long: '자료에 오전 · 오후가 없어 오후로 읽었습니다.',
  },
  am: {
    short: '오전으로 읽음',
    long: '오후로 읽으면 끝 시간이 시작보다 앞서 오전으로 읽었습니다.',
  },
  approx: { short: '어림한 값', long: '"쯤" 처럼 어림해 적은 값입니다.' },
  shared: {
    short: '여러 반 공통',
    long: '여러 반 앞에 한 번 적힌 값이라 이 반에도 넣었습니다.',
  },
  prep: {
    short: '예비 학년',
    long: '"예비" 학년입니다. 수업할 때의 학년이 맞는지 확인하세요.',
  },
  weekday: {
    short: '요일 다름',
    long: '자료에 적힌 요일과 날짜의 요일이 다릅니다.',
  },
};

// ── 응답 읽기 ───────────────────────────────────────────

export type FieldStatus = 'ok' | 'guess' | 'check' | 'empty';
export interface MfField {
  value: string | string[];
  quote: string;
  status: FieldStatus;
  guess: string[];
  problem: string | null;
}
export const CLASS_KEYS = ['name', 'subject', 'grade', 'days', 'start_time', 'end_time', 'start_date'] as const;
export const EVENT_KEYS = ['date', 'end_date', 'start_time', 'end_time', 'place', 'target', 'capacity'] as const;
export type ClassKey = (typeof CLASS_KEYS)[number];
export type EventKey = (typeof EVENT_KEYS)[number];
export const CLASS_LABEL: Readonly<Record<ClassKey, string>> = {
  name: '반 이름',
  subject: '과목',
  grade: '학년',
  days: '요일',
  start_time: '시작 시각',
  end_time: '끝 시각',
  start_date: '개강일',
};
export const EVENT_LABEL: Readonly<Record<EventKey, string>> = {
  date: '날짜',
  end_date: '끝 날짜',
  start_time: '시작 시각',
  end_time: '끝 시각',
  place: '장소',
  target: '대상',
  capacity: '정원',
};

/** 표 하나. file_cells = 글자 + 파일 자료에서 글자 자료에 없어 파일에서 읽은 것으로 본 칸 [줄, 칸](머리는 줄 -1, #166) — 있을 때만 */
export interface MfTable {
  caption: string;
  head: string[];
  rows: string[][];
  file_cells?: [number, number][];
}

export interface MfExtracted {
  kind_suggest: string;
  title: string;
  /** file_quotes = 글자 자료에 없어 파일에서 읽은 것으로 본 자료 글자(#166 — 있을 때만, 노란 칸) */
  points: { text: string; quotes: string[]; file_quotes?: string[] }[];
  sections: { heading: string; paragraphs: string[]; quotes: string[]; file_quotes?: string[] }[];
  tables: MfTable[];
  facts: {
    classes: Record<ClassKey, MfField>[];
    event: Record<EventKey, MfField> | null;
    /** end_date: 범위 일정의 끝 날짜(서버 verify.ts rangeEnd — 실제 시험 12-23 F6 "2/9~2/11"). 예전 결과에는 없다(없으면 빈 칸) */
    dates: { date: MfField; end_date?: MfField; label: MfField }[];
    /** 일반 공지 알림 종류 — 서버 칸이 아니라 화면이 넣는다(되묻기 답 · 자료 글자 낱말). 없으면 없음 */
    notice_kind?: MfField;
    /** 통합 입시정보 분류 · 어떤 내용 — 서버 칸이 아니라 화면이 넣는다(되묻기 답). 없으면 없음 */
    adm_category?: MfField;
    adm_topic?: MfField;
  };
  omitted: string[];
}

export interface MfHit {
  rule: string;
  field: string;
  sentence: string;
  match: string;
  why: string;
}

/** 검사에 걸려 뺀 문장(#166 dropped). hidden = 개인정보 · 이름 · 본사 실적 · 보이지 않는 글자 — 글자를 보이지 않는다(text · match 빈 글) */
export interface MfDropped {
  where: string;
  text: string;
  rule: string;
  match: string;
  why: string;
  hidden: boolean;
}
/** 파일 자료의 이름 의심(#166 name_suspects): 비워 둔 곳 · 물을 낱말 · "이름이 아닙니다"면 넣을 문장(text) 또는 칸(field) */
export interface MfNameSuspect {
  where: string;
  words: string[];
  text: string;
  field: MfField | null;
}
/** 상한을 넘어 글에 넣지 않은 표 · 표 줄 · 반(#166 extra) */
export interface MfExtra {
  tables: MfTable[];
  rows: { table: number; rows: string[][] }[];
  classes: Record<ClassKey, MfField>[];
}
/** 자료 글자로 허용한 낱말(#166 checks.allowed — 학사 낱말 · 숫자 · 학년 · 학교) */
export interface MfAllowed {
  field: string;
  match: string;
  token: string;
  source: string;
  fromReference: boolean;
}
/** 서버 verify.ts HIDDEN_DROP_RULES 와 같다 */
export const MF_HIDDEN_DROP_RULES: ReadonlySet<string> = new Set(['privacy', 'person_name', 'hq_result', 'hidden']);

export type MfResult =
  | {
      kind: 'done';
      /** 문장까지 검사를 통과했나(false = rejected — 칸 · 표만 쓴다) */
      passed: boolean;
      run_id: number | null;
      extracted: MfExtracted;
      warns: { where: string; match: string }[];
      blanked: { where: string; problem: string }[];
      hits: MfHit[];
      /** 아래 넷은 #166 서버 응답의 새 칸. 지금 설치된 서버(옛 응답)면 빈 목록 */
      dropped: MfDropped[];
      name_suspects: MfNameSuspect[];
      extra: MfExtra;
      allowed: MfAllowed[];
      /**
       * 그림 갈래(보낸 files 차례 그대로 — 서버 ai-extract/image-kinds.ts, 2026-12-22 판부터): 'text' 글자 중심(포스터 · 안내문 · 표) ·
       * 'photo' 사진 · null 모름(PDF · 옛 서버 · AI 가 적지 않음). 옛 서버면 빈 목록.
       */
      image_kinds: (MfImageKind | null)[];
    }
  | { kind: 'confirm'; words: { word: string; index: number; end: number }[] }
  /** aiOff: 서버가 AI 스위치 꺼짐(code ai_off)으로 거절했다 — 화면은 꺼짐 안내로 바꾸고 적어 둔 메모 · 답을 남긴다 */
  | { kind: 'failed'; reason: string; message: string; aiOff?: true; filesClosed?: true };

/** 그림 갈래(서버 ai-extract/image-kinds.ts 와 같은 값) */
export type MfImageKind = 'text' | 'photo';
/** 응답 image_kinds → 목록(모르는 값은 null, 목록이 아니면 빈 목록 — 옛 서버) */
export function readImageKinds(v: unknown): (MfImageKind | null)[] {
  return Array.isArray(v) ? v.map((k) => (k === 'text' || k === 'photo' ? k : null)) : [];
}

/**
 * 사진 후보의 그림 갈래: 얼굴 자동 찾기에 걸려 보내지 않은 문서 그림은 사진(사람), 보낸 그림은 응답 image_kinds(보낸 차례 fileKeys),
 * 그 밖(보내지 않음 · 옛 서버 · AI 가 적지 않음)은 모름(null — 가리기 창에서 묻는다).
 */
export function fileKind(sent: { fileKeys: readonly string[]; faceKeys: readonly string[] }, kinds: readonly (MfImageKind | null)[] | undefined, key: string): MfImageKind | null {
  if (sent.faceKeys.includes(key)) return 'photo';
  const i = sent.fileKeys.indexOf(key);
  return i >= 0 ? (kinds?.[i] ?? null) : null;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strs = (v: unknown): string[] => arr(v).filter((x): x is string => typeof x === 'string');
const STATUSES: readonly FieldStatus[] = ['ok', 'guess', 'check', 'empty'];

function field(v: unknown): MfField {
  const o = rec(v);
  const status = STATUSES.includes(o.status as FieldStatus) ? (o.status as FieldStatus) : 'empty';
  const value = Array.isArray(o.value) ? strs(o.value) : str(o.value);
  const empty = status === 'empty' || (Array.isArray(value) ? value.length === 0 : value.trim() === '');
  return {
    value: empty ? (Array.isArray(value) ? [] : '') : value,
    quote: str(o.quote),
    status: empty ? 'empty' : status,
    guess: strs(o.guess),
    problem: typeof o.problem === 'string' ? o.problem : null,
  };
}
function fieldsOf<K extends string>(v: unknown, keys: readonly K[]): Record<K, MfField> {
  const o = rec(v);
  return Object.fromEntries(keys.map((k) => [k, field(o[k])])) as Record<K, MfField>;
}
/** 자료 글자 목록(빈 글 뺌). 없으면 없음(옛 응답과 같은 모양) */
const fileQuotes = (v: unknown): { file_quotes?: string[] } => {
  const q = strs(v).filter((x) => x.trim());
  return q.length ? { file_quotes: q } : {};
};
/** [줄, 칸] 목록(머리 줄 -1 · 표 크기 안만). 없으면 없음 */
function fileCells(v: unknown, rows: number, cols: number): { file_cells?: [number, number][] } {
  const out = arr(v)
    .map((p) => arr(p))
    .filter((p): p is [number, number] => p.length === 2 && Number.isInteger(p[0]) && Number.isInteger(p[1]))
    .filter(([r, c]) => r >= -1 && r < rows && c >= 0 && c < cols);
  return out.length ? { file_cells: out } : {};
}
function tableOf(t: unknown): MfTable {
  const o = rec(t);
  const head = strs(o.head);
  const rows = arr(o.rows).map(strs);
  return { caption: str(o.caption), head, rows, ...fileCells(o.file_cells, rows.length, head.length) };
}

export function readExtracted(v: unknown): MfExtracted {
  const o = rec(v);
  const f = rec(o.facts);
  const ev = f.event && typeof f.event === 'object' ? fieldsOf(f.event, EVENT_KEYS) : null;
  return {
    kind_suggest: str(o.kind_suggest) || 'free',
    title: str(o.title),
    points: arr(o.points)
      .map((p) => ({ text: str(rec(p).text), quotes: strs(rec(p).quotes), ...fileQuotes(rec(p).file_quotes) }))
      .filter((p) => p.text.trim()),
    sections: arr(o.sections)
      .map((s) => ({
        heading: str(rec(s).heading),
        paragraphs: strs(rec(s).paragraphs).filter((x) => x.trim()),
        quotes: strs(rec(s).quotes),
        ...fileQuotes(rec(s).file_quotes),
      }))
      .filter((s) => s.heading.trim() || s.paragraphs.length),
    tables: arr(o.tables)
      .map(tableOf)
      .filter((t) => t.head.length > 0),
    facts: {
      classes: arr(f.classes).map((c) => fieldsOf(c, CLASS_KEYS)),
      event: ev && Object.values(ev).some((x) => x.status !== 'empty' || x.problem) ? ev : null,
      dates: arr(f.dates).map((d) => ({
        date: field(rec(d).date),
        end_date: field(rec(d).end_date),
        label: field(rec(d).label),
      })),
    },
    omitted: strs(o.omitted).filter((x) => x.trim()),
  };
}

/** 뺀 문장(#166). 감출 걸림이면 글자를 서버가 보냈어도 비운다 */
export function readDropped(v: unknown): MfDropped[] {
  return arr(v)
    .map((d) => {
      const o = rec(d);
      const rule = str(o.rule);
      const hidden = MF_HIDDEN_DROP_RULES.has(rule);
      return { where: str(o.where), text: hidden ? '' : str(o.text), rule, match: hidden ? '' : str(o.match), why: str(o.why), hidden };
    })
    .filter((d) => d.where && d.rule);
}
/** 이름 의심(#166). 낱말이 없는 것은 뺀다 */
export function readNameSuspects(v: unknown): MfNameSuspect[] {
  return arr(v)
    .map((n) => {
      const o = rec(n);
      return { where: str(o.where), words: strs(o.words).filter((w) => w.trim()), text: str(o.text), field: o.field && typeof o.field === 'object' ? field(o.field) : null };
    })
    .filter((n) => n.where && n.words.length);
}
/** 넣지 않은 표 · 줄 · 반(#166) */
export function readExtra(v: unknown): MfExtra {
  const o = rec(v);
  return {
    tables: arr(o.tables)
      .map(tableOf)
      .filter((t) => t.head.length > 0),
    rows: arr(o.rows)
      .map((r) => ({ table: typeof rec(r).table === 'number' ? (rec(r).table as number) : -1, rows: arr(rec(r).rows).map(strs) }))
      .filter((r) => r.table >= 0 && r.rows.length),
    classes: arr(o.classes).map((c) => fieldsOf(c, CLASS_KEYS)),
  };
}
function readAllowedList(v: unknown): MfAllowed[] {
  return arr(v)
    .map((a) => {
      const o = rec(a);
      return { field: str(o.field), match: str(o.match), token: str(o.token), source: str(o.source), fromReference: o.fromReference === true };
    })
    .filter((a) => a.token);
}

/** 응답 본문 → 결과. status = HTTP 상태(함수 오류일 때) */
export function readExtractResponse(body: unknown, status: number | null = 200): MfResult {
  const o = rec(body);
  const failed = (reason: string, message?: string): MfResult => ({
    kind: 'failed',
    reason,
    message: message || MF_FAIL[reason] || MF_FAIL.error,
  });
  if (status === 401) return failed('auth');
  if (status === 404) return failed('off');
  if (o.ok === true || o.reason === 'rejected') {
    if (!o.extracted || typeof o.extracted !== 'object') return failed('error');
    const hits = arr(o.hits).map((x) => ({
      rule: str(rec(x).rule),
      field: str(rec(x).field),
      sentence: str(rec(x).sentence),
      match: str(rec(x).match),
      why: str(rec(x).why),
    }));
    return {
      kind: 'done',
      passed: o.ok === true,
      run_id: typeof o.run_id === 'number' ? o.run_id : null,
      extracted: readExtracted(o.extracted),
      warns: arr(o.warns)
        .map((w) => ({ where: str(rec(w).where), match: str(rec(w).match) }))
        .filter((w) => w.match),
      blanked: arr(o.blanked).map((b) => ({
        where: str(rec(b).where),
        problem: str(rec(b).problem),
      })),
      hits: o.ok === true ? [] : hits,
      dropped: readDropped(o.dropped),
      name_suspects: readNameSuspects(o.name_suspects),
      extra: readExtra(o.extra),
      allowed: readAllowedList(o.allowed ?? rec(o.checks).allowed),
      image_kinds: readImageKinds(o.image_kinds),
    };
  }
  if (o.reason === 'confirm') {
    const words = arr(o.suspects)
      .map((s) => {
        const r = rec(s);
        const index = typeof r.index === 'number' ? r.index : -1;
        return {
          word: str(r.text),
          index,
          end: typeof r.end === 'number' ? r.end : index + str(r.text).length,
        };
      })
      .filter((s) => s.word);
    return { kind: 'confirm', words };
  }
  const reason = typeof o.reason === 'string' && o.reason in MF_FAIL ? o.reason : 'error';
  // 파일 읽기가 닫힘: 일반 off 문구로 덮지 않고 메모 · 직접 넣기 안내
  //   filesClosed: 화면이 문서 속 그림만 붙였다면 그림을 빼고 글자만 한 번 더 읽는다(make-from-input.ts read)
  if (o.code === 'files_closed') return { kind: 'failed', reason: 'off', message: str(o.message) || MF_FILES_CLOSED, filesClosed: true };
  // AI 스위치 꺼짐(ai_limits.enabled = false): 화면의 스위치 읽기가 늦어(4초 넘김) 놓쳤어도 여기서 꺼짐 화면으로 잇는다
  if (o.code === 'ai_off') return { kind: 'failed', reason, message: MF_FAIL[reason] || MF_FAIL.error, aiOff: true };
  // 요청 값 오류는 서버 문구(정해진 문구만 온다)를 그대로
  return failed(reason, reason === 'input' ? str(o.message) : undefined);
}

// ── 서버 판 ─────────────────────────────────────────────

/**
 * 여러 파일 · 워드 40,000자를 받는 서버 판(서버 검사 #166 이 든 첫 판 — supabase/functions/ai-extract/config.ts BUILD).
 * 판 이름은 'ai-extract-build-YYYY-MM-DD-x' 꼴이라 글자 차례가 곧 판 차례다.
 */
export const MF_MIN_BUILD = 'ai-extract-build-2026-12-16-b';
export type ServerLevel = 'new' | 'old' | 'off';

/**
 * 판 확인 응답(빈 요청 {} — 서버는 요청 검사에서 바로 돌려주고 AI · 기록 · 횟수를 쓰지 않는다) → 화면 모양.
 *   off = 자료 읽기 꺼짐(mode_off), new = 여러 파일 화면, old = 지금 화면(파일 하나). 모양을 모르거나 실패면 old.
 */
export function serverLevel(body: unknown): ServerLevel {
  if (!body || typeof body !== 'object') return 'old';
  const o = body as Record<string, unknown>;
  if (o.code === 'mode_off') return 'off';
  return typeof o.build === 'string' && /^ai-extract-build-/.test(o.build) && o.build >= MF_MIN_BUILD ? 'new' : 'old';
}

// ── 글 종류 ─────────────────────────────────────────────

/** 자료로 만들 수 있는 틀(실적 소식은 빼고, 닫힌 틀은 빼고). 소식지는 일정 · 표만(C2). 수업 살펴보기 · 학습노트 · 센터 이모저모는 사진 가리기가 있는 화면으로 안내(MF_GATED) */
export const MF_KINDS: readonly TemplateCode[] = ['class_open', 'event_notice', 'general_notice', 'admission_story', 'newsletter', 'admission_info'];
/** 통합 입시정보(원장님만 — 글 만들기 화면과 같은 권한, 서버 ai-write 도 owner_only). AI 제안 낱말은 서버 KINDS 의 admission_story */
export const MF_ADMISSION = 'admission_info' as const;
/** 화면 종류 → 서버 kind_hint 낱말(서버 KINDS 에 admission_info 가 없다 — ai-extract config.ts) */
export const serverKindHint = (k: string): string => (k === MF_ADMISSION ? 'admission_story' : k);

/** 센터 이모저모(틀 없는 센터 이야기 — posts.ts STORY_CATEGORIES). 틀 이름이 아니라 관문 값 — 서버 제안 낱말과 같다(ai-extract config.ts KINDS center_misc) */
export const MF_DAILY = 'center_misc';
/** 자료로 만들기에서 만들지 않고 사진 얼굴 가리기가 있는 화면으로 보내는 것(#162 채점 조건 ②, 총괄 결정 2026-12-17 (가)) */
export const MF_GATED = ['class_look', 'study_note', MF_DAILY] as const;
export type MfGated = (typeof MF_GATED)[number];
export const isGated = (kind: string): kind is MfGated => (MF_GATED as readonly string[]).includes(kind);
/** 관문 주소(읽은 자료는 넘기지 않는다). 센터 이모저모는 센터 이야기 글쓰기(틀 없음) */
export const gateHref = (t: MfGated): string => `/admin/write/?template=${t}`;
/** 관문 이름 · 그 화면 이름(센터 이모저모도 글 만들기 화면의 AI — write.ts MISC. 원장님 요구 2026-12-22: 자료의 글자 · 사진을 넘긴다) */
export const gateLabel = (t: MfGated): string => (t === MF_DAILY ? '센터 이모저모' : TEMPLATES[t].label);
export const gateWhere = (t: MfGated): string => (isGated(t) ? '글 만들기' : '');

/** 이 범위에서 고를 수 있는 틀(준비된 틀 · 센터 이야기 틀은 센터가 정해졌을 때만 — posts.ts scopeAllowed) */
export function kindChoices(centerId: string | null, owner = false): TemplateCode[] {
  return MF_KINDS.filter((c) => (c === MF_ADMISSION ? owner && templateReady(c) : templateReady(c) && scopeAllowed(TEMPLATES[c].type, centerId)));
}

/** AI 제안 → 틀(소식지 · 자유 글 · 고를 수 없는 틀은 일반 공지) */
export function kindToTemplate(kind: string, choices: readonly TemplateCode[]): { template: TemplateCode; note: string | null } {
  if (kind === 'newsletter' && !choices.includes('newsletter')) return { template: 'general_notice', note: MF_TEXT.newsletter };
  if (isGated(kind)) return { template: 'general_notice', note: MF_TEXT.gate(gateLabel(kind), gateWhere(kind)) };
  // AI 가 입시정보로 본 자료: 원장님이면 통합 입시정보 틀로(일반 공지로 바꾸지 않는다 — 12-16 실제 시험 F10)
  if (kind === 'admission_story' && choices.includes(MF_ADMISSION)) return { template: MF_ADMISSION, note: null };
  if (kind === 'admission_story') return { template: 'general_notice', note: MF_TEXT.admissionOwner };
  const t = (choices as readonly string[]).includes(kind) ? (kind as TemplateCode) : 'general_notice';
  return { template: t, note: null };
}

export const templateLabel = (t: TemplateCode): string => TEMPLATES[t].label;
/** 제안 이름(서버 낱말 → 한글 이름. 자유 글은 따로) */
export function kindLabel(kind: string): string {
  if (kind === 'free') return '자유 글(일반 공지)';
  if (isGated(kind)) return gateLabel(kind);
  return kind in TEMPLATES ? TEMPLATES[kind as TemplateCode].label : '일반 공지';
}

// ── 일반 공지 알림 상자(원장님 요구 2026-12-22 — 읽은 내용으로 글 맨 위 상자 채우기) ──

/**
 * 일반 공지 글 맨 위 알림 상자로 옮길 읽은 칸(서버는 틀과 상관없이 facts.event 를 돌려준다 — ai-extract prompt.ts 스키마).
 * 날짜 · 끝 날짜 · 시각 · 끝 시각 · 장소 · 대상. 정원은 상자에 칸이 없어 옮기지 않는다.
 */
export const GENERAL_EV_KEYS: readonly EventKey[] = ['date', 'end_date', 'start_time', 'end_time', 'place', 'target'];
export const GENERAL_BOX_TITLE = '글 맨 위 알림 상자';

/**
 * 쉬는 낱말을 부정하는 말("휴강 없이 정상 수업" · "휴원하지 않습니다" · "쉬지 않고" · "정상 운영") — 이때는 휴원으로 정하지 않는다(채점 #308 −4: 뜻이 반대).
 * 쉬는 낱말 뒤 6자 안의 없이 · 없습니다 · 하지 않 · 은 없, 또는 "정상 수업 · 운영 · 진행 · 등원"이 있으면 부정으로 본다.
 */
export const REST_DENIED = /(휴원|휴강|휴무|쉬는 날|쉼)[^.\n]{0,6}?(없이|없습니다|없어|없고|없음|하지 않|하지 않고|은 없|는 없)|쉬지 않|쉬지 않고|문을 닫지 않|정상\s*(수업|운영|진행|등원)/;

/** 자료 글자의 낱말로 알림 종류 고르기(AI 를 부르지 않음). 읽기 전 되묻기 답 줄("알림 종류: 안내")이 먼저. 뚜렷하지 않으면 ''(되묻기가 묻는다).
 * 쉬는 낱말을 부정하면(REST_DENIED) 휴원으로 정하지 않고 비워 둔다 — 되묻기가 "무슨 알림인가요"를 묻는다. */
export function generalKindFrom(text: string): (typeof NOTICE_KINDS)[number] | '' {
  const line = /^알림 종류: *(.+)$/m.exec(text);
  if (line) return noticeKindOf(line[1]);
  const t = text.replace(/\s+/g, ' ');
  if (/휴원|휴강|쉽니다|쉬어 갑니다|문을 닫/.test(t)) return REST_DENIED.test(t) ? '' : '휴원';
  if (/(일정|시간|시간표|날짜|요일)[^.\n]{0,12}(변경|바뀝|바뀌|달라집|조정)|변경 안내|변경됩니다/.test(t)) return '일정 변경';
  if (/행사|축제|체험|대회|발표회/.test(t)) return '행사';
  return '';
}

const NOTICE_KIND_SET: ReadonlySet<string> = new Set(NOTICE_KINDS);
/** 사람이 적은 알림 종류 → 상자 값(휴원 · 일정 변경 · 행사 · 안내 · 그 밖 가운데 — 낱말이 들어 있으면 그것, 아니면 '') */
export function noticeKindOf(v: string): (typeof NOTICE_KINDS)[number] | '' {
  const s = v.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (NOTICE_KIND_SET.has(s)) return s as (typeof NOTICE_KINDS)[number];
  if (/휴원|휴강|쉼|쉬/.test(s)) return '휴원';
  if (/일정|변경|바뀜|바뀝|바뀌/.test(s)) return '일정 변경';
  if (/행사|축제|체험|대회/.test(s)) return '행사';
  if (/안내|알림/.test(s)) return '안내';
  return '그 밖';
}

/** 학부모님이 할 일로 옮길 요점(요청 · 준비 낱말이 든 읽은 요점 — 글을 새로 짓지 않는다), 3줄 · 줄마다 상자 상한 안만 */
export function generalTodos(x: MfExtracted): string[] {
  return x.points
    .map((p) => p.text.replace(/\s+/g, ' ').trim())
    .filter((t) => t && [...t].length <= FACT_LINE_MAX && /주세요|바랍니다|부탁드립니다|준비|지참|제출|신청|챙겨/.test(t))
    .slice(0, 3);
}

/**
 * 일반 공지 틀 자료(글 맨 위 알림 상자 — post-template.ts validateGeneralNotice 꼴). 비운 칸(empty) · 상자 규칙에 맞지 않는 값은 넣지 않는다
 * (한 칸씩 넣어 보고 검사를 통과한 것만 — 날짜 꼴 · 끝 날짜가 앞 · 끝 시각이 앞이면 그 칸을 뺀다). 넣을 것이 없으면 null.
 * 날짜: 읽은 일정 날짜(facts.event.date)가 없고 날짜 줄(facts.dates)이 꼭 하나면 그 날짜. 알림 종류: 되묻기 답(notice_kind) → 자료 낱말. 할 일: generalTodos.
 */
export function generalFacts(x: MfExtracted, text: string): Record<string, unknown> | null {
  const ev = x.facts.event;
  const v = (f: MfField | undefined) => (f && f.status !== 'empty' && typeof f.value === 'string' ? f.value.trim() : '');
  const oneDate = x.facts.dates.length === 1 ? v(x.facts.dates[0].date) : '';
  // 날짜 줄 하나가 범위면 끝 날짜도(읽은 일정 끝 날짜가 없을 때만 — 시작 날짜와 같은 줄에서)
  const oneEnd = oneDate && !v(ev?.date) ? v(x.facts.dates[0].end_date) : '';
  const want: [string, string][] = [
    ['kind', noticeKindOf(v(x.facts.notice_kind)) || generalKindFrom(text)],
    ['start_date', v(ev?.date) || oneDate],
    ['end_date', v(ev?.end_date) || oneEnd],
    ['start_time', v(ev?.start_time)],
    ['end_time', v(ev?.end_time)],
    ['target', v(ev?.target)],
    ['place', v(ev?.place)],
  ];
  const out: Record<string, unknown> = {};
  const todos = generalTodos(x);
  for (const [k, val] of [...want, ['todos', todos] as [string, string[]]]) {
    if (!val.length) continue;
    const next = { ...out, [k]: val };
    if (validateGeneralNotice(next).ok) out[k] = val;
  }
  return Object.keys(out).length ? out : null;
}

// ── 노란 칸 ─────────────────────────────────────────────

/** 확인이 필요한 칸의 열쇠(c.0.start_date · ev.date · d.0.date) */
export function yellowKeys(x: MfExtracted, template: TemplateCode): string[] {
  const out: string[] = [];
  const need = (f: MfField) => f.status === 'guess' || f.status === 'check';
  if (template === 'class_open') x.facts.classes.forEach((c, i) => CLASS_KEYS.forEach((k) => need(c[k]) && out.push(`c.${i}.${k}`)));
  if (template === 'event_notice' && x.facts.event) EVENT_KEYS.forEach((k) => x.facts.event && need(x.facts.event[k]) && out.push(`ev.${k}`));
  // 일반 공지: 알림 상자로 옮길 칸도 짐작 · 파일 값이면 확인을 받는다
  if (template === 'general_notice' && x.facts.event) GENERAL_EV_KEYS.forEach((k) => x.facts.event && need(x.facts.event[k]) && out.push(`ev.${k}`));
  x.facts.dates.forEach((d, i) => {
    if (need(d.date)) out.push(`d.${i}.date`);
    if (d.end_date && need(d.end_date)) out.push(`d.${i}.end_date`);
    if (need(d.label)) out.push(`d.${i}.label`);
  });
  return out;
}

/**
 * 파일에서 읽은 것으로 본 요점 · 소제목 · 표 칸의 열쇠(글자 + 파일 자료, #166 file_quotes · file_cells): p.0 · s.1 · t.0.2.1(표 · 줄 · 칸, 머리 줄 -1).
 * 확인 화면(P7)이 칸 노란 표시와 같게 "확인 필요"로 보이고 [확인]을 받는다. 칸 노란 표시(yellowKeys)와 따로 두어 지금 화면의 다음 단계 막음에는 들지 않는다.
 * passed false(불합격)면 문장(요점 · 소제목)은 글에 넣지 않으므로 표 칸만.
 */
export function fileYellowKeys(x: MfExtracted, passed = true): string[] {
  const out: string[] = [];
  if (passed) {
    x.points.forEach((p, i) => p.file_quotes?.length && out.push(`p.${i}`));
    x.sections.forEach((s, i) => s.file_quotes?.length && out.push(`s.${i}`));
  }
  x.tables.forEach((t, i) => t.file_cells?.forEach(([r, c]) => out.push(`t.${i}.${r}.${c}`)));
  return out;
}

/** 열쇠 → 칸(없으면 null) */
export function fieldAt(x: MfExtracted, key: string): MfField | null {
  const p = key.split('.');
  if (p[0] === 'c') return x.facts.classes[Number(p[1])]?.[p[2] as ClassKey] ?? null;
  if (p[0] === 'ev') return x.facts.event?.[p[1] as EventKey] ?? null;
  if (p[0] === 'gn') return x.facts.notice_kind ?? null;
  if (p[0] === 'ad') return (p[1] === 'category' ? x.facts.adm_category : x.facts.adm_topic) ?? null;
  if (p[0] === 'd') {
    const d = x.facts.dates[Number(p[1])];
    if (!d) return null;
    return p[2] === 'label' ? d.label : p[2] === 'end_date' ? (d.end_date ?? null) : d.date;
  }
  return null;
}
export function fieldLabel(key: string): string {
  const p = key.split('.');
  if (p[0] === 'c') return `${MF_TEXT.classN(Number(p[1]) + 1)} ${CLASS_LABEL[p[2] as ClassKey] ?? p[2]}`;
  if (p[0] === 'ev') return EVENT_LABEL[p[1] as EventKey] ?? p[1];
  if (p[0] === 'gn') return '알림 종류';
  if (p[0] === 'ad') return p[1] === 'category' ? '분류' : '어떤 내용';
  if (p[0] === 'd') return `${MF_TEXT.dates} ${Number(p[1]) + 1} ${p[2] === 'label' ? '내용' : p[2] === 'end_date' ? '끝 날짜' : '날짜'}`;
  if (p[0] === 'p') return `요점 ${Number(p[1]) + 1}`;
  if (p[0] === 's') return `소제목 ${Number(p[1]) + 1}`;
  if (p[0] === 'nl') return p[1] === 'e' ? `소식지 일정 ${Number(p[2]) + 1}` : `소식 카드 ${Number(p[2]) + 1}`;
  if (p[0] === 't') return Number(p[2]) < 0 ? `표 ${Number(p[1]) + 1} 머리 ${Number(p[3]) + 1}칸` : `표 ${Number(p[1]) + 1} ${Number(p[2]) + 1}줄 ${Number(p[3]) + 1}칸`;
  return key;
}

/** [비우고 직접 넣기]: 칸을 빈칸으로(새 객체 — 원래 결과는 그대로) */
export function clearField(x: MfExtracted, key: string): MfExtracted {
  const next: MfExtracted = structuredClone(x);
  const f = fieldAt(next, key);
  if (f) {
    f.value = Array.isArray(f.value) ? [] : '';
    f.status = 'empty';
    f.guess = [];
    f.problem = null;
  }
  return next;
}

/** 서버 blanked 의 where(facts.classes.0.start_date · title · points.1 …) → 사람이 읽는 말 */
export function whereLabel(where: string): string {
  const m = /^facts\.classes\.(\d+)\.([a-z_]+)$/.exec(where);
  if (m) return `${MF_TEXT.classN(Number(m[1]) + 1)} ${CLASS_LABEL[m[2] as ClassKey] ?? m[2]}`;
  const e = /^facts\.event\.([a-z_]+)$/.exec(where);
  if (e) return `일정 ${EVENT_LABEL[e[1] as EventKey] ?? e[1]}`;
  const d = /^facts\.dates\.(\d+)\.(date|label)$/.exec(where);
  if (d) return `${MF_TEXT.dates} ${Number(d[1]) + 1} ${d[2] === 'label' ? '내용' : '날짜'}`;
  const t = /^tables\.(\d+)/.exec(where);
  if (t) return `표 ${Number(t[1]) + 1}`;
  const para = /^sections\.(\d+)\.paragraphs\.(\d+)/.exec(where);
  if (para) return `소제목 ${Number(para[1]) + 1} 문단 ${Number(para[2]) + 1}`;
  const s = /^(points|sections)\.(\d+)/.exec(where);
  if (s) return `${s[1] === 'points' ? '요점' : '소제목'} ${Number(s[2]) + 1}`;
  if (where.startsWith('title')) return '제목';
  if (where.startsWith('omitted')) return '글에 넣지 않은 것';
  return where;
}

// ── 글 조립 ─────────────────────────────────────────────

const val = (f: MfField): string => (Array.isArray(f.value) ? f.value.join(',') : f.value).trim();
const cell = (s: string) => s.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
const SUMMARY_MAX = 120;

/** 표 하나 → 본문 표 문법(| 머리 | … |, 나눔 줄, 자료 줄 — post-body.ts) */
export function tableText(t: { caption: string; head: string[]; rows: string[][] }): string {
  const n = t.head.length;
  const line = (cells: string[]) => `| ${Array.from({ length: n }, (_, i) => cell(cells[i] ?? '')).join(' | ')} |`;
  return [t.caption.trim() ? `### ${t.caption.trim()}` : '', line(t.head), `| ${Array.from({ length: n }, () => '---').join(' | ')} |`, ...t.rows.map(line)]
    .filter(Boolean)
    .join('\n');
}

/** 일정(facts.dates) → 본문 표. 빈 줄은 뺀다. 범위 일정은 "시작 ~ 끝"(끝 날짜 칸이 있을 때) */
export function datesTable(x: MfExtracted): string {
  const when = (d: MfExtracted['facts']['dates'][number]) => {
    const s = val(d.date);
    const e = d.end_date && d.end_date.status !== 'empty' ? val(d.end_date) : '';
    return s && e ? `${s} ~ ${e}` : s;
  };
  const rows = x.facts.dates.map((d) => [when(d), val(d.label)]).filter(([a, b]) => a || b);
  return rows.length ? tableText({ caption: MF_TEXT.dates, head: ['날짜', '내용'], rows }) : '';
}

export interface Composed {
  title: string;
  summary: string;
  body: string;
}

/** 제목 · 요약 · 본문. passed = 문장 검사 통과(아니면 문장은 넣지 않고 표 · 일정만) */
export function composeText(x: MfExtracted, passed: boolean, opts: { dates?: boolean } = {}): Composed {
  const parts: string[] = [];
  let summary = '';
  if (passed) {
    const first = x.points[0]?.text.trim() ?? '';
    if ([...first].length <= SUMMARY_MAX) summary = first;
    const rest = summary ? x.points.slice(1) : x.points;
    if (rest.length) parts.push(rest.map((p) => `- ${p.text.trim()}`).join('\n'));
    for (const s of x.sections) parts.push([s.heading.trim() ? `## ${s.heading.trim()}` : '', ...s.paragraphs.map((p) => p.trim())].filter(Boolean).join('\n\n'));
  }
  for (const t of x.tables) parts.push(tableText(t));
  if (opts.dates !== false) {
    const d = datesTable(x);
    if (d) parts.push(d);
  }
  return {
    title: passed ? x.title.trim() : '',
    summary,
    body: parts.filter(Boolean).join('\n\n'),
  };
}

/** 반 칸(빈칸은 빈 값) */
export function classRows(x: MfExtracted): ClassRow[] {
  return x.facts.classes
    .map((c) => ({
      name: val(c.name),
      subject: val(c.subject),
      grade: val(c.grade),
      days: Array.isArray(c.days.value) ? [...c.days.value] : val(c.days) ? val(c.days).split(',') : [],
      start_time: val(c.start_time),
      end_time: val(c.end_time),
      start_date: val(c.start_date),
      desc: '',
    }))
    .filter((r) => Object.entries(r).some(([k, v]) => k !== 'desc' && (Array.isArray(v) ? v.length : v)));
}

/**
 * 신청 마감(서버 AI 는 이 값을 돌려주지 않는다 — "글에 넣지 않은 것"에만 남아 방문자가 행사 시작까지 신청할 수 있었다):
 * 보낸 자료 글에서 이 기기가 읽고, 글자를 못 뽑은 자료(PDF · 사진)는 AI 가 돌려준 글에서 읽는다.
 */
export function eventDeadline(x: MfExtracted, sourceText: string, base: string): Deadline | null {
  const e = x.facts.event;
  const date = e ? val(e.date) : '';
  const made = [...x.omitted, ...x.points.map((p) => p.text), ...x.sections.flatMap((s) => s.paragraphs), ...x.tables.flatMap((t) => t.rows.map((r) => r.join(' | ')))].join('\n');
  return readDeadline(sourceText, base, date) ?? readDeadline(made, base, date);
}

/** 설명회 일정 칸(일시는 날짜와 시작 시각이 둘 다 있을 때만 — 지어내지 않는다) */
export function eventForm(x: MfExtracted, empty: EventForm, deadline: Deadline | null = null): EventForm {
  const e = x.facts.event;
  if (!e) return { ...empty, apply: deadline?.value || empty.apply, target_grades: [...empty.target_grades] };
  const date = val(e.date);
  const start = val(e.start_time);
  const rawTarget = val(e.target);
  const split = extractTargetGrades(rawTarget);
  return {
    ...empty,
    at: date && start ? `${date}T${start}` : '',
    end: date && start ? val(e.end_time) : '',
    apply: deadline?.value ?? '',
    location: val(e.place),
    target: split.rest,
    target_grades: split.grades,
    // 재원생 대상은 자료에서 켜지 않는다(부정문 · 섞인 글을 가를 수 없다) — eventEnrolledHint 로 알림만
    enrolled_only: false,
    capacity: /^\d+$/.test(val(e.capacity)) ? val(e.capacity) : '',
  };
}

/**
 * 설명회 · 간담회 · 행사 가운데 무엇인가(자료 글자로 고른다 — AI 를 부르지 않는다). 앞서는 늘 설명회로 들어가 간담회 · 행사 자료도 고쳐야 했다.
 *   제목에 설명회 · 간담회 가운데 하나만 있으면 그것 → 아니면 자료 원문 · 만든 글에 하나만 있으면 그것 → 둘 다 있으면 설명회(지금과 같음) → 둘 다 없으면 행사.
 *   "설명회는 없습니다 · 설명회를 열지 않습니다"처럼 하지 않는다는 말이나 "지난 설명회"는 세지 않는다(kindMention).
 */
export function eventKindFrom(x: MfExtracted, sourceText: string): EventKind {
  const one = (s: string): EventKind | 'both' | null => {
    const b = kindMention(s, '설명회');
    const m = kindMention(s, '간담회');
    return b && m ? 'both' : b ? 'briefing' : m ? 'meeting' : null;
  };
  const t = one(x.title);
  if (t === 'briefing' || t === 'meeting') return t;
  const e = x.facts.event;
  const all = [sourceText, x.title, ...x.points.map((p) => p.text), ...x.sections.flatMap((s) => [s.heading, ...s.paragraphs]), ...(e ? Object.values(e).map(val) : [])].join('\n');
  const s = one(all);
  if (s === 'meeting') return 'meeting';
  return s ? 'briefing' : 'other';
}

/**
 * 종류 낱말 바로 뒤가 "는 없습니다 · 를 열지 않습니다 · 는 취소 · 가 아닌"처럼 그 낱말을 두고 하지 않는다고 맺는 꼴일 때만 하지 않는다는 말이다.
 * 낱말에서 떨어진 "빠짐없이 · 늦지 않게 · 남지 않았습니다 · 신청 없이"는 한다는 문장이라 세게 둔다(전체 돌아보기 1221 고치면 좋은 것 2).
 *   낱말 + (은 · 는 · 이 · 가 · 을 · 를 · 도)? + (낱말 하나: 따로 · 일정은 · 이번에 …)? + (없습 · 없음 · 없어 · 없다 · 열/열리/하/갖/진행하/개최하 지 않 · 아닙 · 아닌 · 아니고 · 취소)
 *   또는 낱말 바로 뒤 "없이"(설명회 없이 — "별도 신청 없이"처럼 떨어진 것은 셈).
 *   채점 고정 묶음(make-from.test.ts 21건)만 맞추고, 그 밖의 꼴은 알려진 한계로 둔다(종류는 사람이 바꿀 수 있다).
 */
const KIND_NOT = /^(?:(?:은|는|이|가|을|를|도)?\s*(?:\S{1,4}\s+)?(?:없습|없음|없어|없다|(?:열|열리|하|갖|진행하|개최하)지\s*않|아닙|아닌|아니고|취소)|\s*없이)/;

/** 그 낱말이 "한다"는 뜻으로 한 번이라도 쓰였는가(하지 않는다는 말 · "지난 …"은 빼고) */
export function kindMention(s: string, word: string): boolean {
  for (let i = s.indexOf(word); i >= 0; i = s.indexOf(word, i + word.length)) {
    if (KIND_NOT.test(s.slice(i + word.length)) || /지난\s*$/.test(s.slice(Math.max(0, i - 4), i))) continue;
    return true;
  }
  return false;
}

/** 자료(보낸 원문 · 뽑은 대상)에 "재원생"이라는 말이 있는가 — 글 만들기 화면이 재원생 대상 체크 옆에 알림만 보인다(체크는 켜지 않음) */
export function eventEnrolledHint(x: MfExtracted, sourceText: string): boolean {
  const t = x.facts.event?.target;
  return mentionsEnrolled(`${sourceText} ${t ? val(t) : ''}`);
}

// ── 원장님 확인용 기록 ─────────────────────────────────────

export interface ExtractFact {
  label: string;
  value: string;
  quote: string;
}

/** post_sources.input.extract 모양(review 화면 · source-view.ts 가 읽는다) */
export interface ExtractRecord {
  v: 1;
  /** 서버에 보낸 자료 종류. 한글 파일은 워드와 같은 글자 길('docx')로 보낸다(서버 함수 · DB 그대로) */
  source: SourceKind;
  /** 워드 하나가 아닌 글자 자료면 그 모양(한글 · 텍스트 · 여러 문서 · 긴 메모) — 원장님 확인 화면이 "워드"가 아니라 그 이름으로 보인다(editor/source-view.ts) */
  file?: DocFormat;
  /** 가린 자료 글(파일이면 '') */
  text: string;
  run_id: number | null;
  facts: ExtractFact[];
  omitted: string[];
  /** 얼굴인지 애매해 물은 문서 그림의 답(screens/make-from-input.ts faceAskBox). none = 사람이 없음(글자 읽기에만 보냄) · person = 사람이 있음 */
  face_answers?: FaceAnswerRecord[];
}

export interface FaceAnswerRecord {
  picture: string;
  answer: 'none' | 'person';
  by: string;
  at: string;
}

/** 자료 기록에 남길 그림 답: 지금 목록에 있는 자료의 답만, 그림 이름 · 답 · 누가 · 때 */
export function faceAnswersOf(log: readonly (FaceAnswerRecord & { key: string })[], items: readonly { id: string }[]): FaceAnswerRecord[] {
  return log.filter((e) => items.some((c) => e.key.startsWith(`${c.id}#`))).map(({ picture, answer, by, at }) => ({ picture, answer, by, at }));
}

/** 원문에 남길 "사실 조각": 채운 칸(값 + 자료 글자)과 요점 · 소제목의 자료 글자 */
export function extractFacts(x: MfExtracted, template: TemplateCode | null, passed: boolean): ExtractFact[] {
  const out: ExtractFact[] = [];
  const push = (label: string, f: MfField) => {
    const v = val(f);
    if (f.status !== 'empty' && v && f.quote.trim()) out.push({ label, value: v, quote: f.quote.trim() });
  };
  if (template === 'class_open') x.facts.classes.forEach((c, i) => CLASS_KEYS.forEach((k) => push(`${MF_TEXT.classN(i + 1)} ${CLASS_LABEL[k]}`, c[k])));
  if (template === 'event_notice' && x.facts.event) EVENT_KEYS.forEach((k) => x.facts.event && push(`일정 ${EVENT_LABEL[k]}`, x.facts.event[k]));
  if (template === 'general_notice' && x.facts.event) GENERAL_EV_KEYS.forEach((k) => x.facts.event && push(`알림 상자 ${EVENT_LABEL[k]}`, x.facts.event[k]));
  x.facts.dates.forEach((d, i) => {
    push(`${MF_TEXT.dates} ${i + 1} 날짜`, d.date);
    if (d.end_date) push(`${MF_TEXT.dates} ${i + 1} 끝 날짜`, d.end_date);
    push(`${MF_TEXT.dates} ${i + 1} 내용`, d.label);
  });
  if (passed) {
    x.points.forEach((p, i) => p.quotes.forEach((q) => q.trim() && out.push({ label: `요점 ${i + 1}`, value: p.text, quote: q.trim() })));
    x.sections.forEach((s, i) =>
      s.quotes.forEach(
        (q) =>
          q.trim() &&
          out.push({
            label: `소제목 ${i + 1}`,
            value: s.heading || s.paragraphs[0] || '',
            quote: q.trim(),
          }),
      ),
    );
  }
  return out.slice(0, 80);
}

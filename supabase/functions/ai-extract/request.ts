/**
 * ai-extract 요청 검사 · 가리기(계획서 Rw7Kp3Nx9Bq2Lt5.md 1-5 "받을 형식" · "개인정보"). 순수 모듈.
 *
 * 요청 { center_id, post_id?, source, text?, file?, files?, kind_hint?, classes_read?, screen_masked?, name_answers? }
 *   center_id     센터 코드 | null(통합 — 원장님만)
 *   post_id       저장된 글 번호 | null(저장 전). 자료 읽기는 글 1건당 횟수에 들지 않는다(묶음 AE) — 글의 센터만 맞대 본다
 *   source        'memo' | 'docx' | 'pdf' | 'image' — 글자가 있으면 글자 종류(memo · docx), 파일만이면 PDF 가 있으면 'pdf', 사진만이면 'image'
 *   text          memo · docx 일 때 글자(memo 1,000자 · docx 40,000자 — config.ts TEXT_MAX, 넘으면 자르지 않고 거절)
 *   files         파일 목록 [{ mime, data }] — mime 은 application/pdf · image/jpeg · image/png · image/webp,
 *                 data 는 base64(줄바꿈 없음, "data:…;base64," 머리는 mime 이 같을 때만 떼어 읽는다). 차례 그대로 AI 에 붙인다.
 *                 파일만이면 1~6개(FILES_MAX), 글자와 함께면 0~5개(FILES_WITH_TEXT_MAX), PDF 는 1개까지. 디코드 합계 10MB 까지.
 *                 파일 머리 바이트(PDF · JPEG · PNG · WEBP 표시)가 mime 과 다르면 거절. 파일 이름은 받지 않는다(기록에 남지 않게).
 *   file          옛 모양(파일 하나) — files 가 없을 때만 읽고 [file] 과 같게 본다(화면 · 함수 설치 차례가 어긋나도 되게).
 *   kind_hint     운영실이 미리 고른 글 종류(선택, config.ts KINDS)
 *   classes_read  화면이 자료 표에서 반 칸을 이미 읽었나(선택 true — 계획서 Mf8Qz3Lk6Rt2Wn9 3절 C). true 면 AI 에 반 칸을 비우라고 한다(출력 토큰 절약)
 *   screen_masked 화면이 보내기 전에 먼저 가린 곳 수(선택, 기록용 — ai-write 와 같음)
 *   name_answers  사람 이름 의심에 사람이 한 답(선택, ai-write 와 같은 모양 { names, not_names })
 *
 * 개인정보: 글자 자료(memo · docx)는 AI 에 보내기 전에 maskInput(전화 · 이메일 · 주민번호 · 호칭 붙은 이름)으로 가린다.
 * 답 없는 사람 이름 의심이 남으면 handler 가 AI 를 부르지 않고 "확인 필요"(reason confirm)로 답한다.
 * 파일(pdf · image)은 글자를 먼저 뽑을 수 없어 가리지 못한다 — AI 응답에서 개인정보 모양이 나온 칸을 비운다(verify.ts).
 */
import { maskInput, type NameSuspect } from '../_shared/ai-guard.ts';
import { stripHidden } from '../_shared/text-guard.ts';
import {
  FILE_MAX_BASE64,
  FILE_MAX_BYTES,
  FILE_MIME,
  FILES_MAX,
  FILES_WITH_TEXT_MAX,
  isKind,
  isTextSource,
  PDF_MAX,
  SOURCE_TYPES,
  TEXT_MAX,
  type Kind,
  type SourceType,
} from './config.ts';

export interface NameAnswers {
  names: string[];
  not_names: string[];
}

export interface InlineFile {
  mime: string;
  /** base64(머리 뗀 것). AI 요청에만 싣고 기록 · 응답에 넣지 않는다 */
  data: string;
  /** 디코드한 바이트 수 */
  bytes: number;
}

export interface ExtractRequest {
  center_id: string | null;
  post_id: number | null;
  source: SourceType;
  /** memo · docx 글자(파일만이면 '') */
  text: string;
  /** 붙인 파일(차례 그대로, 없으면 빈 목록) */
  files: InlineFile[];
  kind_hint: Kind | null;
  /** 화면이 반 칸을 이미 읽었나 */
  classes_read: boolean;
  screen_masked: number;
  name_answers: NameAnswers;
}

/** 답 칸마다 낱말 수 · 낱말 글자 수 상한(ai-write 와 같음) */
export const ANSWER_MAX = 50;
export const ANSWER_WORD_MAX = 20;
/** 화면이 먼저 가린 곳 수 상한 — 넘거나 정수가 아니면 0(기록용 값이라 요청을 실패시키지 않는다) */
export const SCREEN_MASKED_MAX = 10000;

/** 요청 검사 실패 코드 → 운영실 문구 */
export const INPUT_MESSAGE: Readonly<Record<string, string>> = {
  bad_body: '보낸 내용을 읽지 못했습니다.',
  body_too_large: '보낸 내용이 너무 큽니다. 파일은 10MB까지입니다.',
  bad_center: '센터 값이 올바르지 않습니다.',
  bad_post: '글 번호가 올바르지 않습니다.',
  bad_source: '자료 종류는 메모 · 워드 · PDF · 사진 가운데 하나입니다.',
  bad_text: '자료 글자를 보내야 합니다.',
  empty_text: '자료가 비어 있습니다. 내용을 적거나 붙여 넣어 주세요.',
  memo_too_long: `메모는 ${TEXT_MAX.memo.toLocaleString('en-US')}자까지입니다.`,
  docx_too_long: `워드에서 뽑은 글자는 ${TEXT_MAX.docx.toLocaleString('en-US')}자까지입니다.`,
  bad_file: '파일을 읽지 못했습니다. 다시 올려 주세요.',
  bad_file_type: 'PDF · JPG · PNG · WEBP 파일만 올릴 수 있습니다. 한글(.hwp) 파일은 [파일] → [PDF로 저장]한 뒤 올려 주세요.',
  file_too_large: '파일은 10MB까지입니다. 파일 크기를 줄여 다시 올려 주세요.',
  file_empty: '파일이 비어 있습니다.',
  file_mismatch: '파일 내용이 형식과 다릅니다. 파일을 다시 저장해 올려 주세요.',
  too_many_files: `파일은 한 번에 ${FILES_MAX}개까지, 글자 자료와 함께면 ${FILES_WITH_TEXT_MAX}개까지입니다.`,
  too_many_pdfs: `PDF 는 한 번에 ${PDF_MAX}개까지입니다. 여러 PDF 는 하나로 묶어 올려 주세요.`,
  files_too_large: '파일은 모두 합쳐 10MB까지입니다. 파일 수나 크기를 줄여 다시 올려 주세요.',
  source_mismatch: '자료 종류와 붙인 파일이 맞지 않습니다.',
  bad_classes_read: '반 칸 읽음 표시가 올바르지 않습니다.',
  bad_kind: '글 종류 값이 올바르지 않습니다.',
  bad_answers: '사람 이름 확인 답이 올바르지 않습니다.',
  unknown_center: '없는 센터입니다.',
  unknown_post: '글을 찾지 못했습니다. 저장한 뒤 다시 해 주세요.',
  post_mismatch: '글의 센터가 요청과 다릅니다.',
  db_23514: '보낸 내용이 너무 깁니다.',
  db_23502: '보낸 내용에 빠진 값이 있습니다.',
};

export type ParseResult = { ok: true; value: ExtractRequest } | { ok: false; code: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const CENTER_RE = /^[a-z0-9_-]{1,40}$/;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/** 한글 · 점자 채움 문자(ai-guard FILLER_RE 와 같은 글자 — 그 파일은 내보내지 않는다) */
const FILLER_RE = /[\u115F\u1160\u3164\uFFA0\u2800]/gu;

/**
 * 글자 수(코드 포인트). NFC 로 맞추고 보이지 않는 글자 · 채움 문자를 지운 뒤 센다(maskInput 과 같은 정리, 가리기는 하지 않는다 —
 * 가린 표시 "[전화번호]" 로 늘어난 글자를 세지 않게, 그리고 상한을 넘는 큰 글을 가리기 전에 거절하려고).
 */
export const cleanLength = (s: string) => [...stripHidden(s.normalize('NFC')).replace(FILLER_RE, '')].length;

/** 원래 글(UTF-16)이 상한의 2배를 넘으면 정리 전에 바로 거절한다(보이지 않는 글자로 부풀린 큰 글을 정리 · 가리기에 넣지 않게) */
export const RAW_TEXT_FACTOR = 2;

const screenMasked = (v: unknown): number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= SCREEN_MASKED_MAX ? v : 0;

/** 답 낱말 정리: 보이지 않는 글자 · 빈칸을 지우고 NFC(ai-write request.ts 와 같음) */
const answerWord = (s: string) => s.normalize('NFC').replace(/[\s­ᅟᅠ᠎​-‏‪-‮⁠-⁯ㅤ﻿ﾠ]/gu, '');

function nameAnswers(v: unknown): NameAnswers | null {
  if (v === undefined || v === null) return { names: [], not_names: [] };
  if (!isRecord(v)) return null;
  const list = (x: unknown): string[] | null => {
    if (x === undefined || x === null) return [];
    if (!Array.isArray(x) || x.length > ANSWER_MAX) return null;
    const out: string[] = [];
    for (const w of x) {
      if (typeof w !== 'string') return null;
      const t = answerWord(w);
      if (t === '' || [...t].length > ANSWER_WORD_MAX) return null;
      if (!out.includes(t)) out.push(t);
    }
    return out;
  };
  const names = list(v.names);
  const not_names = list(v.not_names);
  if (!names || !not_names) return null;
  // 같은 낱말에 두 답이 오면 "이름입니다"를 따른다(모르면 가림)
  return { names, not_names: not_names.filter((w) => !names.includes(w)) };
}

/** base64 앞 몇 글자만 디코드(파일 머리 표시 확인용) */
function headBytes(b64: string, n: number): number[] {
  const take = b64.slice(0, Math.ceil(n / 3) * 4);
  const bin = atob(take);
  return [...bin.slice(0, n)].map((c) => c.charCodeAt(0));
}

/** 파일 머리 바이트가 mime 과 맞나(PDF "%PDF-" · JPEG FF D8 FF · PNG 89 50 4E 47 0D 0A 1A 0A · WEBP "RIFF"…"WEBP") */
export function magicMatches(mime: string, head: readonly number[]): boolean {
  const ascii = (from: number, s: string) => [...s].every((c, i) => head[from + i] === c.charCodeAt(0));
  switch (mime) {
    case 'application/pdf':
      return ascii(0, '%PDF-');
    case 'image/jpeg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case 'image/png':
      return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => head[i] === b);
    case 'image/webp':
      return ascii(0, 'RIFF') && ascii(8, 'WEBP');
    default:
      return false;
  }
}

/** 파일 칸 검사. 크기는 글자 수로 먼저 본다(큰 글자를 정규식 · 디코드에 넣기 전에) */
function parseFile(v: unknown): InlineFile | { code: string } {
  if (!isRecord(v)) return { code: 'bad_file' };
  const mime = typeof v.mime === 'string' ? v.mime.trim().toLowerCase() : '';
  if (!(mime in FILE_MIME)) return { code: 'bad_file_type' };
  if (typeof v.data !== 'string') return { code: 'bad_file' };
  let data = v.data;
  const head = /^data:([a-z/+.-]+);base64,/i.exec(data.slice(0, 80));
  if (head) {
    if (head[1].toLowerCase() !== mime) return { code: 'file_mismatch' };
    data = data.slice(head[0].length);
  }
  if (data.length === 0) return { code: 'file_empty' };
  if (data.length > FILE_MAX_BASE64) return { code: 'file_too_large' };
  if (data.length % 4 !== 0 || !BASE64_RE.test(data)) return { code: 'bad_file' };
  const pad = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  const bytes = (data.length / 4) * 3 - pad;
  if (bytes <= 0) return { code: 'file_empty' };
  if (bytes > FILE_MAX_BYTES) return { code: 'file_too_large' };
  let first: number[];
  try {
    first = headBytes(data, 12);
  } catch {
    return { code: 'bad_file' };
  }
  if (!magicMatches(mime, first)) return { code: 'file_mismatch' };
  return { mime, data, bytes };
}

/**
 * 파일 목록 칸: files(목록)가 있으면 그것, 없으면 옛 file(하나). 수 · PDF 수 · 합친 크기를 본다.
 * 수는 파일 하나하나를 읽기 전에 먼저 본다(큰 목록을 디코드에 넣지 않게).
 */
function parseFiles(body: Record<string, unknown>, withText: boolean): InlineFile[] | { code: string } {
  let raw: unknown[];
  if (body.files !== undefined && body.files !== null) {
    if (!Array.isArray(body.files)) return { code: 'bad_file' };
    raw = body.files;
  } else if (body.file !== undefined && body.file !== null) {
    raw = [body.file];
  } else {
    raw = [];
  }
  if (raw.length > (withText ? FILES_WITH_TEXT_MAX : FILES_MAX)) return { code: 'too_many_files' };
  const out: InlineFile[] = [];
  let total = 0;
  for (const v of raw) {
    const f = parseFile(v);
    if ('code' in f) return f;
    total += f.bytes;
    if (total > FILE_MAX_BYTES) return { code: raw.length > 1 ? 'files_too_large' : 'file_too_large' };
    out.push(f);
  }
  if (out.filter((f) => FILE_MIME[f.mime] === 'pdf').length > PDF_MAX) return { code: 'too_many_pdfs' };
  return out;
}

/** 파일만 보낸 요청의 자료 종류: PDF 가 있으면 'pdf', 사진만이면 'image' */
export const fileSourceOf = (files: readonly InlineFile[]): 'pdf' | 'image' => (files.some((f) => FILE_MIME[f.mime] === 'pdf') ? 'pdf' : 'image');

/** 요청 본문 검사. 모르는 칸(파일 이름 등)은 버린다. */
export function parseRequest(body: unknown): ParseResult {
  if (!isRecord(body)) return { ok: false, code: 'bad_body' };
  const fail = (code: string): ParseResult => ({ ok: false, code });

  let center_id: string | null = null;
  if (body.center_id !== null && body.center_id !== undefined) {
    if (typeof body.center_id !== 'string' || !CENTER_RE.test(body.center_id)) return fail('bad_center');
    center_id = body.center_id;
  }

  let post_id: number | null = null;
  if (body.post_id !== null && body.post_id !== undefined) {
    if (typeof body.post_id !== 'number' || !Number.isSafeInteger(body.post_id) || body.post_id <= 0) return fail('bad_post');
    post_id = body.post_id;
  }

  const source = body.source;
  if (typeof source !== 'string' || !(SOURCE_TYPES as readonly string[]).includes(source)) return fail('bad_source');
  const src = source as SourceType;

  let kind_hint: Kind | null = null;
  if (body.kind_hint !== null && body.kind_hint !== undefined) {
    if (!isKind(body.kind_hint)) return fail('bad_kind');
    kind_hint = body.kind_hint;
  }

  let classes_read = false;
  if (body.classes_read !== null && body.classes_read !== undefined) {
    if (typeof body.classes_read !== 'boolean') return fail('bad_classes_read');
    classes_read = body.classes_read;
  }

  const name_answers = nameAnswers(body.name_answers);
  if (!name_answers) return fail('bad_answers');
  const screen_masked = screenMasked(body.screen_masked);
  const base = { center_id, post_id, source: src, kind_hint, classes_read, screen_masked, name_answers };

  if (isTextSource(src)) {
    const text = body.text;
    if (typeof text !== 'string') return fail('bad_text');
    if (text.length > TEXT_MAX[src] * RAW_TEXT_FACTOR) return fail(`${src}_too_long`);
    const n = cleanLength(text);
    if (n === 0 || text.trim() === '') return fail('empty_text');
    if (n > TEXT_MAX[src]) return fail(`${src}_too_long`);
    const files = parseFiles(body, true);
    if ('code' in files) return fail(files.code);
    return { ok: true, value: { ...base, text, files } };
  }

  const files = parseFiles(body, false);
  if ('code' in files) return fail(files.code);
  if (files.length === 0) return fail('bad_file');
  // 파일 하나면 지금처럼 형식이 자료 종류와 같아야 한다. 여럿이면 자료 종류는 묶음의 종류(PDF 가 있으면 pdf)와 같아야 한다
  if (files.length === 1 && FILE_MIME[files[0].mime] !== src) return fail('bad_file_type');
  if (fileSourceOf(files) !== src) return fail('source_mismatch');
  return { ok: true, value: { ...base, text: '', files } };
}

// ── 가리기 ──────────────────────────────────────────────

/** 입력에서 본 사람 이름 의심(자료 글 기준 자리) */
export interface InputSuspect extends NameSuspect {
  field: 'text';
}

export interface MaskedSource {
  source: SourceType;
  /** 가린 자료 글(파일이면 '') — AI 에 보내고 quote 를 맞대는 기준 */
  text: string;
  /** 가린 곳 수(서버 + 화면 screen_masked) */
  masked: number;
  /** "확실" 사람 이름 — 출력 검사(knownNames)에만 쓰고 기록 · 응답에 넣지 않는다 */
  names: string[];
  /** "이름입니다" 답 낱말 */
  asked: string[];
  /** "이름이 아닙니다" 답 낱말 */
  notNames: string[];
  /** 답 없는 의심 — 하나라도 있으면 AI 를 부르지 않는다 */
  suspects: InputSuspect[];
}

/**
 * 글자 자료를 가린다(ai-write maskRequest 와 같은 규칙, 칸이 하나뿐). 파일은 가릴 글이 없다(text '').
 * 가린 뒤 글의 앞뒤 빈칸은 지운다 — suspects 자리도 trim 뒤 글 기준.
 */
export function maskSource(req: ExtractRequest): MaskedSource {
  const asked = req.name_answers.names;
  const notNames = req.name_answers.not_names;
  if (!isTextSource(req.source)) {
    return { source: req.source, text: '', masked: req.screen_masked, names: [], asked: [...asked], notNames: [...notNames], suspects: [] };
  }
  const r = maskInput(req.text, { asked, notNames });
  const lead = r.text.length - r.text.trimStart().length;
  const suspects: InputSuspect[] = r.suspects.map((s) => ({ ...s, index: s.index - lead, end: s.end - lead, field: 'text' as const }));
  return {
    source: req.source,
    text: r.text.trim(),
    masked: r.masked + req.screen_masked,
    names: r.names,
    asked: [...asked],
    notNames: [...notNames],
    suspects,
  };
}

/**
 * 글 만들기 화면의 [글로 옮기기] 그림을 그 자리에서 읽는 서버 부르기(자료로 만들기와 같은 ai-extract — 부르기 한 번).
 * 넣는 곳 · 문구는 ../text-pic-read.ts(순수). 이 파일은 얼굴 찾기 · 줄이기 · 보내기만.
 *
 *   보내지 않는 그림: 얼굴 자동 찾기(가리기 창과 같은 도구)에 얼굴이 찾아진 그림, 찾기가 실패하거나 늦은 그림.
 *   서버가 닫혀 있으면(판 확인 off · files_closed · 함수 없음 404) closed — 화면은 지금 안내([자료로 만들기] 고리) 그대로.
 *   원본 파일 · 파일 이름은 보내지 않는다(줄인 그림 바이트만 — 자료로 만들기와 같음).
 */
import type { AdminContext } from '../boot';
import { resizeImage } from '../media';
import { MF_FAIL, MF_LIMITS, MF_TEXT, serverKindHint, type MfResult } from '../make-from-read';
import type { PdfLook } from '../pdf-pages';
import type { PdfPick } from '../pdf-send';
import { callExtract, faceIn, pdfToSend, readLevel, toBase64 } from './make-from-input';

/** 서버 config.ts KINDS(글 종류 힌트로 받는 값) */
const HINTS = new Set(['class_open', 'event_notice', 'newsletter', 'general_notice', 'admission_story', 'class_look', 'study_note', 'center_misc']);

export type TextPicRead =
  | { kind: 'done'; result: Extract<MfResult, { kind: 'done' }>; sent: number; skipped: number; unread: number; note?: string }
  /** PDF: 그림이 든 쪽이 있어 보내지 않고 쪽마다 고르게 한다 */
  | { kind: 'ask'; look: PdfLook }
  | { kind: 'none'; skipped: number }
  | { kind: 'closed' }
  | { kind: 'off' }
  | { kind: 'failed'; message: string };

/** 그림 읽기에는 PDF 물음이 없다 */
export type PicRead = Exclude<TextPicRead, { kind: 'ask' }>;

export async function readTextPics(ctx: AdminContext, files: readonly File[], o: { centerId: string | null; postId: number | null; template: string | null }): Promise<PicRead> {
  const level = await readLevel(ctx);
  if (level === 'off') return { kind: 'closed' };
  const out: { mime: string; data: string }[] = [];
  let skipped = 0;
  let total = 0;
  for (const f of files.slice(0, MF_LIMITS.files)) {
    // 얼굴이 찾아진 그림 · 찾기를 끝내지 못한 그림은 보내지 않는다
    if ((await faceIn(f)) !== false) {
      skipped++;
      continue;
    }
    try {
      const p = await resizeImage(f);
      if (total + p.blob.size > MF_LIMITS.filesBytes) {
        skipped++;
        continue;
      }
      total += p.blob.size;
      out.push({ mime: p.type, data: await toBase64(p.blob) });
    } catch {
      skipped++;
    }
  }
  skipped += Math.max(0, files.length - MF_LIMITS.files);
  if (!out.length) return { kind: 'none', skipped };
  const request: Record<string, unknown> = { center_id: o.centerId, post_id: o.postId, source: 'image' };
  const hint = o.template ? serverKindHint(o.template) : '';
  let unread = 0;
  if (level === 'new') {
    request.files = out;
    if (HINTS.has(hint)) request.kind_hint = hint;
  } else {
    // 옛 판: 파일 하나만 받는다(file) — 첫 그림만 읽고 남은 수를 알린다
    request.file = out[0];
    unread = out.length - 1;
  }
  return answer(await callExtract(ctx, request), out.length - unread, skipped, unread);
}

function answer(r: MfResult, sent: number, skipped: number, unread: number): PicRead {
  if (r.kind === 'done') return { kind: 'done', result: r, sent, skipped, unread };
  if (r.kind === 'confirm') return { kind: 'failed', message: MF_FAIL.error };
  if (r.aiOff) return { kind: 'off' };
  if (r.filesClosed || r.reason === 'off') return { kind: 'closed' };
  return { kind: 'failed', message: r.message };
}

/**
 * [문서 올리기(PDF)]: PDF 하나를 자료로 만들기와 같은 모양으로 보낸다(source pdf — 새 판 files 한 장 + kind_hint, 옛 판 file). 파일 이름은 보내지 않는다.
 * 그림이 든 쪽이 있으면 사람이 쪽마다 고른 뒤(answer)에만 보낸다(../pdf-pages.ts).
 * 꺼낸 PDF 속 그림은 따로 보내지 않는다(화면이 사진 후보로 꺼내 가리기를 거친다 — ../pdf-images.ts).
 */
export async function readPdf(
  ctx: AdminContext,
  file: File,
  o: { centerId: string | null; postId: number | null; template: string | null; answer?: PdfPick; wait?(text: string): void; stopped?(): boolean },
): Promise<TextPicRead> {
  if (file.size > MF_LIMITS.fileBytes) return { kind: 'failed', message: MF_TEXT.tooBig };
  const level = await readLevel(ctx);
  if (level === 'off') return { kind: 'closed' };
  let one: { mime: string; data: string };
  let note = '';
  try {
    const ready = await pdfToSend(file, o);
    if (ready.kind === 'ask') return ready;
    if (ready.kind === 'none') return { kind: 'failed', message: ready.message };
    note = ready.note;
    if (o.stopped?.()) return { kind: 'failed', message: MF_FAIL.error };
    one = { mime: 'application/pdf', data: await toBase64(ready.blob) };
  } catch {
    return { kind: 'failed', message: MF_TEXT.fileUnread };
  }
  const request: Record<string, unknown> = { center_id: o.centerId, post_id: o.postId, source: 'pdf' };
  const hint = o.template ? serverKindHint(o.template) : '';
  if (level === 'new') {
    request.files = [one];
    if (HINTS.has(hint)) request.kind_hint = hint;
  } else request.file = one;
  const r = answer(await callExtract(ctx, request), 1, 0, 0);
  return r.kind === 'done' ? { ...r, note } : r;
}

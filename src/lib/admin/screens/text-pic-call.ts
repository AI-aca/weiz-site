/**
 * 글 만들기 화면의 [글로 옮기기] 그림을 그 자리에서 읽는 서버 부르기(자료로 만들기와 같은 ai-extract — 부르기 한 번).
 * 넣는 곳 · 문구는 ../text-pic-read.ts(순수). 이 파일은 보고 고르게 하기 · 보내기만.
 *
 *   그림은 사람이 고르기 화면(../pdf-pick.ts)에서 넣기로 고른 것만 AI 로 나가는 문(../ai-gate.ts)을 지난다. 얼굴이 찾아진 그림은 처음부터 뺀다.
 *   서버가 닫혀 있으면(판 확인 off · files_closed · 함수 없음 404) closed — 화면은 지금 안내([자료로 만들기] 고리) 그대로.
 *   원본 파일 · 파일 이름은 보내지 않는다(줄인 그림 바이트만 — 자료로 만들기와 같음).
 */
import type { AdminContext } from '../boot';
import { seenBy, type AiPicture } from '../ai-gate';
import { MF_FAIL, MF_LIMITS, MF_TEXT, serverKindHint, type MfResult } from '../make-from-read';
import type { PdfLook } from '../pdf-pages';
import type { PdfPick } from '../pdf-send';
import { confirmPictures, needsPick, type PictureLook } from '../picture-look';
import { callExtract, pdfToSend, picturesToSend, readLevel } from './make-from-input';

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

/** 그림: 보내지 않고 그림마다 고르게 한다 */
export type PicAsk = { kind: 'ask'; look: PictureLook };
export type PicRead = Exclude<TextPicRead, { kind: 'ask' }>;

/** look · answer: 고르기 화면에서 [확인하고 보내기]로 고른 것. 없으면 보내지 않고 고르게 한다(ask) */
export async function readTextPics(
  ctx: AdminContext,
  files: readonly File[],
  o: { centerId: string | null; postId: number | null; template: string | null; asked?: { look: PictureLook; pick: PdfPick }; wait?(text: string): void; stopped?(): boolean },
): Promise<PicRead | PicAsk> {
  const level = await readLevel(ctx);
  if (level === 'off') return { kind: 'closed' };
  const some = files.slice(0, MF_LIMITS.files);
  // 고른 뒤 그림이 바뀌었으면 다시 본다
  const same = o.asked && o.asked.look.items.length === some.length && o.asked.look.items.every((x, i) => x.blob === some[i]) ? o.asked : null;
  const look = same?.look ?? (await picturesToSend(some.map((f, i) => ({ key: String(i), name: f.name, blob: f })), o));
  if (o.stopped?.()) return { kind: 'failed', message: MF_FAIL.error };
  if (needsPick(look, same?.pick)) return { kind: 'ask', look };
  let total = 0;
  const pictures = confirmPictures(look, same?.pick).filter((p) => !seenBy(p.blob) || (total += p.blob.size) <= MF_LIMITS.filesBytes);
  const picked = pictures.filter((p) => seenBy(p.blob)).length;
  const skipped = files.length - picked;
  if (!picked) return { kind: 'none', skipped };
  const request: Record<string, unknown> = { center_id: o.centerId, post_id: o.postId, source: 'image' };
  const hint = o.template ? serverKindHint(o.template) : '';
  if (level === 'new' && HINTS.has(hint)) request.kind_hint = hint;
  // 옛 판: 파일 하나만 받는다(file) — 첫 그림만 읽고 남은 수를 알린다
  const r = await callExtract(ctx, request, { pictures, one: level !== 'new' });
  return answer(r.result, r.sent.length, skipped, picked - r.sent.length);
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
  let one: AiPicture;
  let note = '';
  try {
    const ready = await pdfToSend(file, o);
    if (ready.kind === 'ask') return ready;
    if (ready.kind === 'none') return { kind: 'failed', message: ready.message };
    note = ready.note;
    if (o.stopped?.()) return { kind: 'failed', message: MF_FAIL.error };
    one = { key: 'pdf', blob: ready.blob, mime: 'application/pdf' };
  } catch {
    return { kind: 'failed', message: MF_TEXT.fileUnread };
  }
  const request: Record<string, unknown> = { center_id: o.centerId, post_id: o.postId, source: 'pdf' };
  const hint = o.template ? serverKindHint(o.template) : '';
  if (level === 'new' && HINTS.has(hint)) request.kind_hint = hint;
  const r = answer((await callExtract(ctx, request, { pictures: [one], one: level !== 'new' })).result, 1, 0, 0);
  return r.kind === 'done' ? { ...r, note } : r;
}

/**
 * 파일 뽑기를 일꾼 스레드(file-extract-worker.ts)에서 돌리는 화면 쪽 조각 — screens/make-from.ts 가 쓴다.
 *
 * - 일꾼이 있으면 그쪽에서 뽑고(화면이 굳지 않음), 일꾼을 못 만들거나 일꾼이 실패하면 이 스레드에서 같은 함수로 뽑는다.
 * - 기다림 상한(EXTRACT_WAIT_MS): 넘으면 일꾼을 끝내고 'timeout' — 화면은 "너무 복잡해 읽지 못했습니다" 안내.
 *   한글 뽑기 자체에도 작업 시간 상한(hwp-extract.ts HWP_LIMITS.millis 4초)이 있어 보통은 그 안내가 먼저 온다.
 */
import { extractDocx, type DocExtractResult } from './doc-extract';
import { extractHwp, type HwpExtractResult } from './hwp-extract';
import { extractSheet, type SheetExtractResult } from './sheet-extract';

export const EXTRACT_WAIT_MS = 15_000;

export type ExtractKind = 'docx' | 'hwp' | 'sheet';
type Result<K> = K extends 'hwp' ? HwpExtractResult : K extends 'sheet' ? SheetExtractResult : DocExtractResult;

let seq = 0;

/** 뽑기. 기다림 상한을 넘으면 'timeout' */
export async function runExtract<K extends ExtractKind>(kind: K, bytes: Uint8Array, waitMs = EXTRACT_WAIT_MS, maxOutputChars?: number): Promise<Result<K> | 'timeout'> {
  // maxOutputChars: 뽑은 글자 상한(새 서버 판은 40,000 — make-from-read.ts MF_LIMITS.docxWide). 주지 않으면 doc-extract 기본(12,000)
  const opts = maxOutputChars ? { maxOutputChars } : {};
  const here = () => (kind === 'hwp' ? extractHwp(bytes, opts) : kind === 'sheet' ? extractSheet(bytes, opts) : extractDocx(bytes, opts)) as Promise<Result<K>>;
  let worker: Worker;
  try {
    if (typeof Worker !== 'function') return await here();
    worker = new Worker(new URL('./file-extract-worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return here();
  }
  const id = ++seq;
  const answer = await new Promise<Result<K> | 'timeout' | 'failed'>((resolve) => {
    const timer = setTimeout(() => resolve('timeout'), waitMs);
    worker.addEventListener('message', (e: MessageEvent<{ id: number; result?: Result<K>; error?: boolean }>) => {
      if (e.data?.id !== id) return;
      clearTimeout(timer);
      resolve(e.data.error || !e.data.result ? 'failed' : e.data.result);
    });
    worker.addEventListener('error', () => {
      clearTimeout(timer);
      resolve('failed');
    });
    worker.postMessage({ id, kind, bytes, maxOutputChars });
  });
  worker.terminate();
  // 일꾼을 띄우지 못한 브라우저(모듈 일꾼 미지원 등): 이 스레드에서 — 한글 뽑기는 작업 시간 상한이 있다
  return answer === 'failed' ? here() : answer;
}

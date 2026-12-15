/**
 * 자료로 만들기의 파일 뽑기 일꾼(Web Worker) — 워드(doc-extract.ts) · 한글(hwp-extract.ts) 뽑기를 화면 스레드 밖에서 돌린다.
 * 무거운 파일이어도 화면은 굳지 않고 "읽는 중" 표시가 돈다. 뽑는 방식은 두 모듈 그대로다(여기서는 부르기만).
 * 부르는 쪽: file-extract.ts runExtract
 */
import { extractDocx } from './doc-extract';
import { extractHwp } from './hwp-extract';

interface Job {
  id: number;
  kind: 'docx' | 'hwp';
  bytes: Uint8Array;
}

self.addEventListener('message', (e: MessageEvent<Job>) => {
  const { id, kind, bytes } = e.data;
  void (kind === 'hwp' ? extractHwp(bytes) : extractDocx(bytes)).then(
    (result) => self.postMessage({ id, result }),
    () => self.postMessage({ id, error: true }),
  );
});

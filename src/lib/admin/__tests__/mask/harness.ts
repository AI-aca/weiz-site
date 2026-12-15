/**
 * 사진 가리기 시험 쪽의 스크립트(시험 전용, 운영 빌드에 들지 않는다).
 * 주소 물음표 값:
 *   detect=none(기본) | found | zero | fail | hang | slow — 자동 찾기 흉내(접점 시험)
 *   delegate=CPU — 실제 찾기를 CPU 로만(측정용)
 *   detect=real — 실제 찾기(detect.ts, 같이 둔 MediaPipe 파일을 이 시험 서버의 public/ 에서 받는다). 측정값은 window.__mask.stats()
 *   timeout=밀리초 — 자동 찾기 기다리는 시간
 * [이 사진 올리기]를 마치면 가린 그림을 /__upload 로 보낸다(시험 서버가 받아 둔다 — 실제 보관함이 아님).
 * window.__mask 로 화소 검사에 쓰는 함수를 내준다.
 */
import '../../../../styles/tokens.css';
import '../../../../styles/global.css';
import { openMaskTool, type DetectFaces } from '../../editor/mask/tool.ts';
import { encodeCanvas, loadPhoto, renderMasked, releaseCanvas } from '../../editor/mask/export.ts';
import { covers, drawMarks } from '../../editor/mask/stickers.ts';
import type { Box } from '../../editor/mask/geometry.ts';
import { detectFaces, detectStats, releaseDetector, setDelegateOrder } from '../../editor/mask/detect.ts';

const params = new URLSearchParams(location.search);
const mode = params.get('detect') ?? 'none';
const timeout = Number(params.get('timeout') ?? 30000);
if (params.get('delegate') === 'CPU') setDelegateOrder(['CPU']);

declare global {
  interface Window {
    __mask: {
      outcomes: Record<string, unknown>[];
      fakeBoxes: Box[] | null;
      loadPhoto: typeof loadPhoto;
      renderMasked: typeof renderMasked;
      drawMarks: typeof drawMarks;
      covers: typeof covers;
      releaseCanvas: typeof releaseCanvas;
      encodeCanvas: typeof encodeCanvas;
      stats: typeof detectStats;
      release: typeof releaseDetector;
      /** 찾기만 따로(정확도 · 시간 재기 — 가리기 화면 없이) */
      detectFaces: typeof detectFaces;
    };
  }
}

window.__mask = { outcomes: [], fakeBoxes: null, loadPhoto, renderMasked, drawMarks, covers, releaseCanvas, encodeCanvas, stats: detectStats, release: releaseDetector, detectFaces };

/** 자동 찾기 흉내: 사진 크기에 대한 비율로 얼굴 두 곳(시험 장면의 1 · 3번째 얼굴 자리) */
const fakeDetect: DetectFaces = async (canvas) => {
  if (mode === 'fail') throw new Error('모델을 받지 못함(흉내)');
  if (mode === 'hang') return new Promise<Box[]>(() => {});
  if (mode === 'slow') await new Promise((r) => setTimeout(r, 1500));
  if (mode === 'zero') return [];
  if (window.__mask.fakeBoxes) return window.__mask.fakeBoxes;
  const { width: w, height: h } = canvas;
  const s = Math.min(w, h);
  return [
    { x: 0.2 * w - 0.075 * s, y: 0.42 * h - 0.075 * s, width: 0.15 * s, height: 0.15 * s, score: 0.8 },
    { x: 0.64 * w - 0.072 * s, y: 0.43 * h - 0.072 * s, width: 0.144 * s, height: 0.144 * s, score: 0.6 },
  ];
};

const input = document.querySelector<HTMLInputElement>('[data-harness-file]')!;
const list = document.querySelector<HTMLOListElement>('[data-harness-results]')!;

input.addEventListener('change', async () => {
  const files = [...(input.files ?? [])];
  input.value = '';
  for (const [i, file] of files.entries()) {
    const outcome = await openMaskTool(file, {
      index: i + 1,
      total: files.length,
      // real: 비워서 tool.ts 의 실제 찾기(동적 import)를 쓴다
      detect: mode === 'none' ? null : mode === 'real' ? undefined : fakeDetect,
      detectTimeoutMs: timeout,
      opener: input,
    });
    const li = document.createElement('li');
    if (outcome.status === 'done') {
      const { prepared, ...rest } = outcome;
      const res = await fetch('/__upload', {
        method: 'POST',
        headers: { 'content-type': prepared.type, 'x-mask-record': JSON.stringify(outcome.record) },
        body: prepared.blob,
      });
      window.__mask.outcomes.push({ ...rest });
      li.textContent = `${file.name}: 올림(${res.status}) ${prepared.width}×${prepared.height} ${prepared.type} ${prepared.blob.size}바이트 · ${JSON.stringify(outcome.record)}`;
    } else {
      window.__mask.outcomes.push(outcome);
      li.textContent = `${file.name}: ${outcome.status === 'error' ? `열지 못함 — ${outcome.message}` : outcome.status === 'cancel' ? '닫음' : outcome.status === 'skip' ? '건너뜀' : '그만둠'}`;
    }
    list.append(li);
    // 그만두기: 남은 장은 열지 않는다
    if (outcome.status === 'stop') break;
  }
});

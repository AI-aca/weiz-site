/**
 * 글 만들기 "사진" 칸 안의 AI 대표 이미지 조각(W-J). 총괄 관리자와, 맡은 센터 글을 쓰는 센터 관리자에게 붙는다(원장님 결정 2026-12-21 —
 * screens/write.ts 가 managesCenter 로 고른다. 서버 ai-image 도 센터 관리자는 맡은 센터 글만 받고(not_own_center), 하루 상한은 DB 가 센다).
 *
 *   [AI 대표 이미지 만들기] → (서버: 그림 + 자동 검사) → 화면 가장자리 네이비 검사(checkEdgeNavy) → 미리보기
 *   → [이 이미지 대표로 쓰기]: 그때만 1600px WebP 로 줄여 올리고 대표(cover_url)로 정한다
 *   → [다시 만들기](남은 횟수) · [쓰지 않기]: 아무것도 올리지 않는다
 * 글 1건당 3번: 저장된 글은 서버가 센 남은 수(tries_left), 저장 전 글은 이 화면에서 센 수.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { h, toast } from '../dom';
import {
  MAX_IMAGE_TRIES,
  IMAGE_POST_LIMIT_TEXT,
  base64ToBlob,
  blobPixels,
  callAiImage,
  checkEdgeNavy,
  rejectedText,
  triesText,
  uploadCover,
  type ImageRequest,
} from '../ai-image';

export interface AiCoverOptions {
  supabase: SupabaseClient;
  request: () => ImageRequest;
  centerId: () => string | null;
  cover: () => string | null;
  setCover: (url: string | null) => void;
  /** 새로 올린 파일 주소(글을 저장하지 않고 버리면 지운다) */
  onFresh: (url: string) => void;
  /**
   * 대표 주소가 사진 목록의 사진인가. 주면 "사진 목록에 없는 대표 = AI 대표"로 보고 임시저장 · 걸음 이동 · 다시 열기에도
   * [지금 대표 이미지(AI)]를 그대로 보여 준다. 없으면 이 조각이 이번에 정한 주소만 AI 대표로 본다.
   */
  isPhotoCover?: (url: string) => boolean;
}

export const AI_COVER_TEXT = {
  title: 'AI 대표 이미지',
  help: `네이비 바탕 정물 그림(1K, 가로 3:2)을 만들어 대표 이미지로 쓸 수 있습니다. 사람 · 글자 · 로고는 넣지 않고, 자동 검사를 통과한 그림만 보여 줍니다. 글 1건당 ${MAX_IMAGE_TRIES}번까지 만들 수 있습니다.`,
  make: 'AI 대표 이미지 만들기',
  again: '다시 만들기',
  use: '이 이미지 대표로 쓰기',
  cancel: '쓰지 않기',
  unset: '대표에서 빼기',
  making: '그림을 만드는 중입니다(최대 2분).',
  uploading: '대표 이미지로 올리는 중입니다.',
  passed: '자동 검사를 통과했습니다. 그림을 보고 [이 이미지 대표로 쓰기]를 누르세요.',
  used: '대표 이미지로 정했습니다. 글을 저장해야 반영됩니다.',
  cancelled: '만든 그림을 쓰지 않았습니다.',
  edge: rejectedText(['edge']),
  current: '지금 대표 이미지(AI)',
  previewAlt: 'AI 가 만든 대표 이미지 미리보기',
} as const;

export function aiCoverPanel(o: AiCoverOptions): { el: HTMLElement; busy: () => boolean; redraw: () => void } {
  let used = 0;
  let left: number | null = o.request().post_id === null ? MAX_IMAGE_TRIES : null;
  let busy = false;
  let made: { blob: Blob; url: string; width: number; height: number } | null = null;
  /** 이 조각이 대표로 정한 주소(사진 목록에 없는 대표를 보여 주려고) */
  let mine: string | null = null;

  const status = h('p', { class: 'adm-help adm-aicover__status', role: 'status', 'aria-live': 'polite', 'data-ai-image-status': '' });
  const tries = h('p', { class: 'adm-help', 'data-ai-image-tries': '' });
  const makeBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-ai-image': 'make' }, AI_COVER_TEXT.make);
  const img = h('img', { class: 'adm-aicover__img', alt: AI_COVER_TEXT.previewAlt, 'data-ai-image-preview-img': '' });
  const useBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-ai-image': 'use' }, AI_COVER_TEXT.use);
  const againBtn = h('button', { type: 'button', class: 'adm-btn', 'data-ai-image': 'again' }, AI_COVER_TEXT.again);
  const cancelBtn = h('button', { type: 'button', class: 'adm-btn', 'data-ai-image': 'cancel' }, AI_COVER_TEXT.cancel);
  const preview = h('div', { class: 'adm-aicover__preview', 'data-ai-image-preview': '' }, img, h('div', { class: 'adm-form__actions' }, useBtn, againBtn, cancelBtn));
  const currentImg = h('img', { class: 'adm-thumb', alt: '', width: 96, height: 64 });
  const unsetBtn = h('button', { type: 'button', class: 'adm-btn', 'data-ai-image': 'unset' }, AI_COVER_TEXT.unset);
  const current = h('div', { class: 'adm-photo__head', 'data-ai-image-current': '' }, currentImg, h('div', { class: 'adm-photo__info' }, h('p', { class: 'adm-photo__name' }, AI_COVER_TEXT.current), unsetBtn));
  const el = h(
    'div',
    { class: 'adm-aicover', 'data-ai-image-panel': '' },
    h('p', { class: 'adm-aicover__title' }, AI_COVER_TEXT.title),
    h('p', { class: 'adm-help' }, AI_COVER_TEXT.help),
    current,
    tries,
    makeBtn,
    preview,
    status,
  );

  const say = (text: string, tone: 'ok' | 'error' = 'ok') => {
    status.textContent = text;
    status.classList.toggle('adm-photo__state--error', tone === 'error');
  };

  const clearMade = () => {
    if (made) URL.revokeObjectURL(made.url);
    made = null;
    img.removeAttribute('src');
  };

  /** 지금 대표가 AI 대표인가(사진 목록에 없는 대표 — isPhotoCover 가 없으면 이 조각이 정한 주소만) */
  const aiIsCover = (cover: string | null): cover is string => Boolean(cover && (o.isPhotoCover ? !o.isPhotoCover(cover) : cover === mine));

  function draw(): void {
    const cover = o.cover();
    const showCurrent = aiIsCover(cover);
    current.hidden = !showCurrent;
    if (showCurrent && cover) currentImg.src = cover;
    const none = left !== null && left <= 0;
    tries.textContent = left === null ? '' : triesText(left);
    tries.hidden = left === null;
    tries.dataset.aiImageTries = left === null ? '' : String(left);
    preview.hidden = !made;
    makeBtn.hidden = Boolean(made);
    makeBtn.disabled = busy || none;
    againBtn.textContent = left === null ? AI_COVER_TEXT.again : `${AI_COVER_TEXT.again}(${triesText(left)})`;
    againBtn.disabled = busy || none;
    useBtn.disabled = busy;
    cancelBtn.disabled = busy;
    unsetBtn.disabled = busy;
    el.toggleAttribute('data-busy', busy);
  }

  async function make(): Promise<void> {
    if (busy) return;
    busy = true;
    clearMade();
    say(AI_COVER_TEXT.making);
    draw();
    const req = o.request();
    const r = await callAiImage(o.supabase, req);
    busy = false;
    if (r.run_id !== null || r.kind !== 'failed') used += 1;
    if (r.tries_left !== null) left = r.tries_left;
    else if (req.post_id === null) left = Math.max(0, MAX_IMAGE_TRIES - used);
    if (r.kind === 'failed' && r.code === 'limit_post') left = 0;

    if (r.kind === 'passed') {
      try {
        const blob = base64ToBlob(r.image.data, r.image.mime);
        const edge = checkEdgeNavy(await blobPixels(blob));
        el.dataset.aiImageEdge = `${edge.r},${edge.g},${edge.b}`;
        if (!edge.ok) {
          say(AI_COVER_TEXT.edge, 'error');
          el.dataset.aiImageResult = 'rejected';
        } else {
          made = { blob, url: URL.createObjectURL(blob), width: r.image.width, height: r.image.height };
          img.src = made.url;
          img.width = r.image.width;
          img.height = r.image.height;
          say(AI_COVER_TEXT.passed);
          el.dataset.aiImageResult = 'passed';
        }
      } catch {
        say(rejectedText(['shape']), 'error');
        el.dataset.aiImageResult = 'rejected';
      }
    } else if (r.kind === 'rejected') {
      say(r.message, 'error');
      el.dataset.aiImageResult = 'rejected';
    } else {
      say(r.code === 'limit_post' ? IMAGE_POST_LIMIT_TEXT : r.message, 'error');
      el.dataset.aiImageResult = 'failed';
    }
    if (left !== null && left <= 0 && !made && r.kind !== 'failed') say(`${status.textContent} ${IMAGE_POST_LIMIT_TEXT}`, 'error');
    draw();
    if (made) useBtn.focus({ preventScroll: true });
  }

  async function use(): Promise<void> {
    if (busy || !made) return;
    busy = true;
    say(AI_COVER_TEXT.uploading);
    draw();
    try {
      const up = await uploadCover(o.supabase, made.blob, o.centerId());
      o.onFresh(up.url);
      mine = up.url;
      o.setCover(up.url);
      clearMade();
      say(AI_COVER_TEXT.used);
      toast(AI_COVER_TEXT.used);
      el.dataset.aiImageResult = 'used';
    } catch (e) {
      say(e instanceof Error ? e.message : '대표 이미지를 올리지 못했습니다.', 'error');
    } finally {
      busy = false;
      draw();
    }
  }

  makeBtn.addEventListener('click', () => void make());
  againBtn.addEventListener('click', () => void make());
  useBtn.addEventListener('click', () => void use());
  cancelBtn.addEventListener('click', () => {
    clearMade();
    say(AI_COVER_TEXT.cancelled);
    el.dataset.aiImageResult = 'cancelled';
    draw();
    makeBtn.focus({ preventScroll: true });
  });
  unsetBtn.addEventListener('click', () => {
    if (aiIsCover(o.cover())) o.setCover(null);
    mine = null;
    draw();
  });

  draw();
  return { el, busy: () => busy, redraw: draw };
}

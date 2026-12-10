/**
 * 사진 가리기 화면(계획서 1-B, M1 손으로 가리기).
 *
 * openMaskTool(file) 이 화면 전체 대화상자를 열고, 사람이 얼굴(노란 스티커)과 이름(진회색 네모)을 가린 뒤
 * [이 사진 올리기]를 누르면 가림을 화소에 새긴 한 장(WebP, 안 되면 JPEG)과 가림 기록을 돌려준다.
 *   - 이 화면은 네트워크를 쓰지 않는다. 올리기는 부른 쪽(사진 칸, M3)이 돌려받은 prepared 로 media.ts uploadPrepared 를 부른다.
 *   - 원본 파일 · 가리기 전 캔버스는 기기 메모리에만 있고 닫으면 비운다. 기기 보관(localStorage)에도 넣지 않는다.
 *   - 자동 찾기(M2)는 options.detect(= detectFaces(canvas): Promise<Box[]>)로 받는다. 없거나 실패하면 손으로 가리기만 된다.
 *
 * 조작: 사진을 누르면 고른 도구(얼굴 · 네모)를 그 자리에 놓는다. 놓인 것을 끌면 옮기고, 모서리 동그라미를 끌면 크기.
 * 크기 막대 · [크게 보기](2배 · 3배, 화살표로 둘러보기) · [되돌리기](20번) · [고른 것 빼기].
 * 키보드: 사진 칸에서 Enter = 가운데에 놓기, 놓인 것에서 화살표 = 옮기기(Shift 크게) · + - = 크기 · Delete = 빼기 ·
 * Enter = 자동으로 놓인 것 확인. Ctrl+Z = 되돌리기. Esc = 닫기.
 *
 * 올리기 막는 장치: 확인 표시 전에는 올라가지 않는다(눌러도 안내). 가린 곳 0곳이면 확인 문구가 "얼굴과 이름이 없습니다"로 바뀐다.
 * 자동으로 놓고 손대지 않은 스티커가 있으면 한 번 더 묻는다.
 */
import './mask.css';
import { h, uid } from '../../dom.ts';
import type { Prepared } from '../../media.ts';
import {
  DRAG_THRESHOLD,
  PERCENT_MAX,
  PERCENT_MIN,
  TOUCH_RADIUS,
  ZOOMS,
  facesFromBoxes,
  fitView,
  handleCorner,
  cornerPoint,
  hitMark,
  hitsHandle,
  moveMark,
  nudgeStep,
  panView,
  placeMark,
  pushUndo,
  resizeMark,
  scaleMark,
  setSizePercent,
  sizePercent,
  toImage,
  toScreen,
  viewCenter,
  zoomView,
  copyMarks,
  type Box,
  type Corner,
  type Mark,
  type MarkKind,
  type Point,
  type Size,
  type StickerVariant,
  type View,
} from './geometry.ts';
import { drawMark } from './stickers.ts';
import { exportMasked, loadPhoto, releaseCanvas, type Photo } from './export.ts';
import {
  CLOSE_ASK,
  DETECT_TEXT,
  NEED_CONFIRM,
  confirmLabel,
  countLine,
  markName,
  maskRecord,
  pendingAsk,
  pendingAuto,
  pendingLine,
  sizeText,
  type MaskRecord,
} from './record.ts';

/** 자동 찾기(M2 detect.ts). 사진 캔버스를 읽기만 하고 어디에도 보내지 않는다. 얼굴 네모(사진 화소)를 돌려준다. */
export type DetectFaces = (canvas: HTMLCanvasElement) => Promise<Box[]>;

export interface MaskToolOptions {
  /** 여러 장을 차례로 가릴 때 지금 몇째 장인지(1부터)와 모두 몇 장인지. 한 장이면 비운다. */
  index?: number;
  total?: number;
  detect?: DetectFaces | null;
  /** 자동 찾기를 기다리는 최대 시간(ms). 넘으면 손으로 가리기로 안내한다. */
  detectTimeoutMs?: number;
  /** 닫은 뒤 초점을 돌려줄 요소 */
  opener?: HTMLElement | null;
}

export type MaskOutcome =
  /** marks: 가린 자리(사진 화소). 기기 안 확인용이고 저장하지 않는다 — 글에는 record(숫자)만 남긴다. */
  | { status: 'done'; prepared: Prepared; record: MaskRecord; marks: Mark[] }
  | { status: 'cancel' }
  | { status: 'error'; message: string };

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS: Record<string, string[]> = {
  face: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8.5 14.5c1.9 2 5.1 2 7 0', 'M9 9.5v.5', 'M15 9.5v.5'],
  rect: ['M3.5 7.5h17v9h-17z'],
  undo: ['M9 7 4.5 11.5 9 16', 'M5 11.5h9.5a5 5 0 0 1 0 10H12'],
  left: ['M15 5l-7 7 7 7'],
  right: ['M9 5l7 7-7 7'],
  up: ['M5 15l7-7 7 7'],
  down: ['M5 9l7 7 7-7'],
};

function icon(name: keyof typeof ICONS): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'adm-mask__icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
  }
  return svg;
}

/** 넓은 화면(사진 · 도구 좌우 배치) */
const wide = () => window.matchMedia('(min-width: 1024px)').matches;

type Gesture =
  | { type: 'move'; id: number; start: Mark; from: Point; screen: Point; changed: boolean; wasAuto: boolean }
  | { type: 'resize'; id: number; start: Mark; corner: Corner; changed: boolean }
  | { type: 'empty'; screen: Point; view: View; moved: boolean };

/** 가리기 화면을 연다. 사람이 [이 사진 올리기]를 마치거나 닫으면 끝난다. */
export function openMaskTool(file: Blob, options: MaskToolOptions = {}): Promise<MaskOutcome> {
  return new Promise((resolve) => {
    const opener = options.opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    let outcome: MaskOutcome = { status: 'cancel' };
    let photo: Photo | null = null;
    let marks: Mark[] = [];
    let selected: number | null = null;
    let tool: MarkKind = 'face';
    let undoStack: Mark[][] = [];
    let nextId = 1;
    let nextVariant = 0;
    let zoomIndex = 0;
    let view: View = { scale: 1, ox: 0, oy: 0 };
    let stageSize: Size = { width: 0, height: 0 };
    let gesture: Gesture | null = null;
    let busy = false;
    let closed = false;
    let ask: 'auto' | 'close' | null = null;
    /** 확인 칸에 표시했을 때의 문구 종류(가린 곳 있음 · 없음). 문구가 바뀌면 표시를 푼다. */
    let checkedNone: boolean | null = null;
    let detectNote = '';
    /** 화살표 키로 이어서 옮길 때 되돌리기를 한 번만 쌓는다. */
    let keyRun: { id: number; at: number } | null = null;
    let sliderRun = false;
    let frame = 0;

    const titleId = uid('mask-title');
    const sizeId = uid('mask-size');
    const confirmId = uid('mask-confirm');
    const many = (options.total ?? 1) > 1;

    // ---- 화면 만들기 ----
    const canvas = h('canvas', { class: 'adm-mask__canvas', 'aria-hidden': 'true' });
    const markLayer = h('div', { class: 'adm-mask__marks' });
    const loading = h('p', { class: 'adm-mask__loading', role: 'status' }, '사진을 여는 중입니다…');
    const stage = h(
      'div',
      {
        class: 'adm-mask__stage',
        tabindex: '0',
        role: 'group',
        'aria-roledescription': '사진 가리기 칸',
        'aria-label': '사진. 누른 자리에 가림을 놓습니다. 키보드는 Enter 로 가운데에 놓습니다.',
        'data-mask-stage': '',
      },
      canvas,
      markLayer,
      loading,
    );

    const panButton = (name: 'left' | 'right' | 'up' | 'down', label: string, dx: number, dy: number) =>
      h(
        'button',
        { type: 'button', class: 'adm-btn adm-btn--small adm-btn--icon', 'aria-label': label, 'data-mask-pan': name, onclick: () => pan(dx, dy) },
        icon(name),
      );
    const panLabel = h('p', { class: 'adm-mask__pan-label' });
    const panRow = h(
      'div',
      { class: 'adm-mask__pan', role: 'group', 'aria-label': '크게 본 사진 둘러보기', hidden: true },
      panLabel,
      panButton('left', '왼쪽 보기', 1, 0),
      panButton('up', '위쪽 보기', 0, 1),
      panButton('down', '아래쪽 보기', 0, -1),
      panButton('right', '오른쪽 보기', -1, 0),
    );

    const countEl = h('p', { class: 'adm-mask__count', 'data-mask-count': '' });
    const pendingEl = h('p', { class: 'adm-mask__pending', 'data-mask-pending': '' });
    const noteEl = h('p', { class: 'adm-mask__note', 'data-mask-note': '' });
    const status = h('div', { class: 'adm-mask__status', role: 'status', 'aria-live': 'polite' }, countEl, pendingEl, noteEl);

    const toolButton = (kind: MarkKind, label: string) =>
      h(
        'button',
        { type: 'button', class: 'adm-btn adm-btn--small', 'aria-pressed': 'false', 'data-mask-tool': kind, onclick: () => setTool(kind) },
        icon(kind),
        label,
      );
    const faceBtn = toolButton('face', '얼굴');
    const rectBtn = toolButton('rect', '네모');
    const undoBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-mask-undo': '', onclick: () => doUndo() }, icon('undo'), '되돌리기');
    const tools = h('div', { class: 'adm-mask__tools', role: 'group', 'aria-label': '누르면 놓을 것' }, faceBtn, rectBtn, undoBtn);
    const toolHelp = h('p', { class: 'adm-help' }, '얼굴은 스티커로, 이름표 · 글자는 네모로 가립니다. 놓인 것을 끌면 옮겨지고, 모서리 동그라미를 끌면 크기가 바뀝니다.');

    const range = h('input', {
      id: sizeId,
      type: 'range',
      class: 'adm-mask__range',
      min: String(PERCENT_MIN),
      max: String(PERCENT_MAX),
      step: '1',
      value: '12',
      disabled: true,
      'data-mask-size': '',
    });
    const sizeLabel = h('label', { for: sizeId }, '크기');
    const sizeRow = h('div', { class: 'adm-mask__size' }, sizeLabel, range);

    const removeBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-mask-remove': '', onclick: () => removeSelected() }, '고른 것 빼기');
    const zoomBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-mask-zoom': '', onclick: () => cycleZoom() }, '크게 보기');
    const row = h('div', { class: 'adm-mask__row' }, removeBtn, zoomBtn);

    const guide = h(
      'details',
      { class: 'adm-mask__guide' },
      h('summary', {}, '무엇을 가리나요?'),
      h(
        'ul',
        {},
        h('li', {}, '얼굴: 정면 · 옆얼굴 · 고개 숙인 얼굴, 거울이나 화면에 비친 얼굴까지. 조금이라도 보이면 가립니다.'),
        h('li', {}, '선생님 얼굴도 학생과 같이 가립니다.'),
        h('li', {}, '뒷머리만 보이는 사람은 가리지 않아도 됩니다.'),
        h('li', {}, '이름: 이름표 · 교재 · 노트 · 가방의 이름, 학교 이름, 교복 이름표, 칠판이나 화면의 학생 이름은 네모로 가립니다.'),
        h('li', {}, '작은 얼굴은 [크게 보기]로 키워서 찾으세요.'),
      ),
    );

    const checkbox = h('input', { id: confirmId, type: 'checkbox', class: 'adm-check__box', 'data-mask-confirm': '' });
    const checkText = h('span', {});
    const confirmBox = h('div', { class: 'adm-mask__confirm' }, h('label', { class: 'adm-check', for: confirmId }, checkbox, checkText));
    const msg = h('p', { class: 'adm-mask__msg', 'aria-live': 'assertive', 'data-mask-msg': '' });
    const askText = h('p', {});
    const askYes = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-mask-ask-yes': '', onclick: () => answerAsk(true) });
    const askNo = h('button', { type: 'button', class: 'adm-btn', 'data-mask-ask-no': '', onclick: () => answerAsk(false) });
    const askBox = h('div', { class: 'adm-mask__ask', role: 'alertdialog', 'aria-label': '확인', hidden: true, 'data-mask-ask': '' }, askText, h('div', { class: 'adm-mask__ask-buttons' }, askNo, askYes));
    const uploadBtn = h(
      'button',
      { type: 'button', class: 'adm-btn adm-btn--primary adm-btn--block adm-mask__upload', 'aria-disabled': 'true', 'data-mask-upload': '', onclick: () => tryUpload() },
      '이 사진 올리기',
    );

    const panel = h('div', { class: 'adm-mask__panel', hidden: true }, status, tools, toolHelp, sizeRow, row, guide, confirmBox, msg, askBox, uploadBtn);
    const viewBox = h('div', { class: 'adm-mask__view' }, stage, panRow);
    const body = h('div', { class: 'adm-mask__body' }, viewBox, panel);
    const closeBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-mask-close': '', onclick: () => requestClose() }, '닫기');
    const dialog = h(
      'dialog',
      { class: 'adm-dialog adm-mask', 'aria-labelledby': titleId, 'data-mask-dialog': '' },
      h(
        'div',
        { class: 'adm-dialog__head adm-mask__head' },
        h('h2', { class: 'adm-dialog__title adm-mask__title', id: titleId }, '사진 가리기', many ? h('span', { class: 'adm-mask__step' }, `${options.index ?? 1}/${options.total}장`) : null),
        closeBtn,
      ),
      body,
    );

    // ---- 상태 ----
    const size = (): Size => ({ width: photo?.width ?? 1, height: photo?.height ?? 1 });
    const current = (): Mark | null => marks.find((m) => m.id === selected) ?? null;
    const zoom = () => ZOOMS[zoomIndex];

    const saveUndo = () => {
      undoStack = pushUndo(undoStack, marks);
    };
    const replace = (m: Mark) => {
      marks = marks.map((x) => (x.id === m.id ? m : x));
    };

    function setMsg(text: string): void {
      msg.textContent = text;
    }

    function setTool(kind: MarkKind): void {
      tool = kind;
      sync();
    }

    /** 사진 칸 크기를 다시 재고 화면 배율을 맞춘다. */
    function layout(): void {
      if (!photo || closed) return;
      const img = size();
      if (wide()) {
        stage.style.removeProperty('height');
      } else {
        const w = stage.clientWidth || viewBox.clientWidth;
        const natural = (w * img.height) / img.width;
        const maxH = Math.max(200, Math.round(window.innerHeight * 0.56));
        stage.style.height = `${Math.round(Math.min(natural, maxH))}px`;
      }
      const next = { width: Math.max(1, stage.clientWidth), height: Math.max(1, stage.clientHeight) };
      const focus = stageSize.width > 1 ? viewCenter(view, stageSize, img) : { x: img.width / 2, y: img.height / 2 };
      stageSize = next;
      view = zoom() === 1 ? fitView(img, stageSize) : zoomView(img, stageSize, zoom(), focus);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(stageSize.width * dpr);
      canvas.height = Math.round(stageSize.height * dpr);
      canvas.style.width = `${stageSize.width}px`;
      canvas.style.height = `${stageSize.height}px`;
      render();
    }

    function token(name: string, fallback: string): string {
      return getComputedStyle(dialog).getPropertyValue(name).trim() || fallback;
    }

    /** 가림 버튼(키보드 · 화면 읽기용)은 바로, 사진 칸 그림은 다음 화면 갱신 때 그린다. */
    function render(): void {
      if (!photo || closed) return;
      placeMarkButtons();
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        draw();
      });
    }

    function draw(): void {
      if (!photo || closed) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dpr = canvas.width / Math.max(1, stageSize.width);
      const ink = token('--c-ink', 'black');
      const surface = token('--c-surface', 'white');
      const accent = token('--c-accent', 'black');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = token('--c-bg-alt', 'white');
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.ox, dpr * view.oy);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(photo.canvas, 0, 0);
      for (const m of marks) drawMark(ctx, m);
      // 표시(화면에만, 사진에 새기지 않음): 자동 = 점선, 고른 것 = 굵은 테두리 + 크기 손잡이
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const outline = (m: Mark, pad: number) => {
        const a = toScreen({ x: m.cx - m.w / 2, y: m.cy - m.h / 2 }, view);
        const w = m.w * view.scale;
        const hgt = m.h * view.scale;
        ctx.beginPath();
        if (m.kind === 'face') ctx.arc(a.x + w / 2, a.y + hgt / 2, w / 2 + pad, 0, Math.PI * 2);
        else ctx.rect(a.x - pad, a.y - pad, w + pad * 2, hgt + pad * 2);
      };
      for (const m of marks) {
        if (!m.auto || m.id === selected) continue;
        outline(m, 4);
        ctx.setLineDash([]);
        ctx.lineWidth = 5;
        ctx.strokeStyle = surface;
        ctx.stroke();
        ctx.setLineDash([7, 5]);
        ctx.lineWidth = 3;
        ctx.strokeStyle = accent;
        ctx.stroke();
      }
      ctx.setLineDash([]);
      const sel = current();
      if (sel) {
        outline(sel, 4);
        ctx.lineWidth = 6;
        ctx.strokeStyle = surface;
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.strokeStyle = ink;
        ctx.stroke();
        const c = toScreen(cornerPoint(sel, handleCorner(sel, size())), view);
        ctx.beginPath();
        ctx.arc(c.x, c.y, 10, 0, Math.PI * 2);
        ctx.fillStyle = surface;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = ink;
        ctx.stroke();
      }
    }

    /** 놓인 것마다 키보드 · 화면 읽기용 버튼(사진 위 같은 자리) */
    function placeMarkButtons(): void {
      const have = new Map<number, HTMLButtonElement>();
      for (const el of markLayer.querySelectorAll<HTMLButtonElement>('[data-mark-id]')) have.set(Number(el.dataset.markId), el);
      for (const [id, el] of have) if (!marks.some((m) => m.id === id)) el.remove();
      for (const m of marks) {
        let el = have.get(m.id);
        if (!el) {
          el = h('button', { type: 'button', class: 'adm-mask__mark', 'data-mark-id': String(m.id) });
          el.addEventListener('focus', () => {
            if (selected !== m.id) {
              selected = m.id;
              ensureVisible(m.id);
              sync();
            }
          });
          el.addEventListener('keydown', (e) => markKey(e, m.id));
          el.addEventListener('click', () => confirmAuto(m.id));
          markLayer.append(el);
        }
        const a = toScreen({ x: m.cx - m.w / 2, y: m.cy - m.h / 2 }, view);
        el.style.left = `${Math.round(a.x)}px`;
        el.style.top = `${Math.round(a.y)}px`;
        el.style.width = `${Math.max(1, Math.round(m.w * view.scale))}px`;
        el.style.height = `${Math.max(1, Math.round(m.h * view.scale))}px`;
        el.setAttribute('aria-label', markName(marks, m));
        el.setAttribute('aria-pressed', String(m.id === selected));
      }
      // Tab 순서를 놓인 순서로(되돌리기로 가운데 것이 돌아온 경우). 순서가 같으면 건드리지 않는다 —
      // 요소를 다시 붙이면 그 요소의 초점이 빠져 키보드로 이어서 옮길 수 없게 된다.
      const order = [...markLayer.children].map((el) => Number((el as HTMLElement).dataset.markId));
      if (order.join() !== marks.map((m) => m.id).join()) {
        const active = document.activeElement;
        for (const m of marks) {
          const el = markLayer.querySelector(`[data-mark-id="${m.id}"]`);
          if (el) markLayer.append(el);
        }
        if (active instanceof HTMLElement && markLayer.contains(active)) active.focus({ preventScroll: true });
      }
    }

    /** 글자 · 버튼 상태를 지금 상태에 맞춘다. */
    function sync(): void {
      const sel = current();
      const pend = pendingAuto(marks);
      countEl.textContent = countLine(marks);
      pendingEl.textContent = pend > 0 ? pendingLine(pend) : '';
      noteEl.textContent = detectNote;
      faceBtn.setAttribute('aria-pressed', String(tool === 'face'));
      rectBtn.setAttribute('aria-pressed', String(tool === 'rect'));
      undoBtn.disabled = busy || undoStack.length === 0;
      removeBtn.disabled = busy || !sel;
      range.disabled = busy || !sel;
      if (sel) {
        const p = sizePercent(sel, size());
        range.value = String(p);
        range.setAttribute('aria-valuetext', sizeText(p));
      }
      sizeLabel.textContent = sel?.kind === 'rect' ? '네모 크기' : '크기';
      faceBtn.disabled = busy;
      rectBtn.disabled = busy;
      zoomBtn.disabled = busy;
      zoomBtn.textContent = zoom() === 1 ? '크게 보기' : zoom() === 2 ? '더 크게 보기' : '원래 크기로';
      zoomBtn.setAttribute('aria-label', zoom() === 1 ? '크게 보기(2배)' : zoom() === 2 ? '더 크게 보기(3배)' : '원래 크기로 보기');
      panRow.hidden = zoom() === 1;
      panLabel.textContent = `${zoom()}배로 보는 중 · 사진을 끌거나 화살표로 둘러보세요`;
      // 확인 문구가 바뀌면(가린 곳 있음 ↔ 없음) 표시를 푼다 — 다른 내용에 표시한 것이 되지 않게
      const none = marks.length === 0;
      if (checkbox.checked && checkedNone !== null && checkedNone !== none) {
        checkbox.checked = false;
        checkedNone = null;
      }
      checkText.textContent = confirmLabel(marks);
      checkbox.disabled = busy;
      closeBtn.disabled = busy;
      uploadBtn.setAttribute('aria-disabled', String(busy || !checkbox.checked));
      uploadBtn.textContent = busy ? '사진을 만드는 중…' : '이 사진 올리기';
      askYes.disabled = busy;
      askNo.disabled = busy;
      render();
    }

    function ensureVisible(id: number): void {
      const m = marks.find((x) => x.id === id);
      if (!m || zoom() === 1) return;
      const p = toScreen({ x: m.cx, y: m.cy }, view);
      if (p.x >= 0 && p.y >= 0 && p.x <= stageSize.width && p.y <= stageSize.height) return;
      view = zoomView(size(), stageSize, zoom(), { x: m.cx, y: m.cy });
    }

    function addMark(kind: MarkKind, at: Point): Mark {
      saveUndo();
      const variant = (kind === 'face' ? nextVariant % 3 : 0) as StickerVariant;
      if (kind === 'face') nextVariant += 1;
      const m = placeMark(kind, at, size(), nextId, variant);
      nextId += 1;
      marks = [...marks, m];
      selected = m.id;
      setMsg('');
      return m;
    }

    function confirmAuto(id: number): void {
      const m = marks.find((x) => x.id === id);
      if (m?.auto) {
        replace({ ...m, auto: false });
        sync();
      }
    }

    function removeSelected(): void {
      const sel = current();
      if (!sel || busy) return;
      const i = marks.indexOf(sel);
      // 지운 가림의 버튼 · 꺼지는 [고른 것 빼기]에 있던 초점이 사라지지 않게 미리 본다
      const fromMark = markLayer.contains(document.activeElement);
      const fromButton = document.activeElement === removeBtn;
      saveUndo();
      marks = marks.filter((m) => m.id !== sel.id);
      selected = null;
      sync();
      // 놓인 것에서 Delete 로 지웠으면 이웃한 것으로, [고른 것 빼기]로 지웠으면 사진 칸으로 초점
      if (fromMark || fromButton) {
        const next = fromMark ? marks[Math.min(i, marks.length - 1)] : null;
        const el = next ? markLayer.querySelector<HTMLElement>(`[data-mark-id="${next.id}"]`) : null;
        (el ?? stage).focus({ preventScroll: true });
      }
    }

    function doUndo(): void {
      if (busy || undoStack.length === 0) return;
      marks = copyMarks(undoStack[undoStack.length - 1]);
      undoStack = undoStack.slice(0, -1);
      if (!marks.some((m) => m.id === selected)) selected = null;
      keyRun = null;
      setMsg('');
      sync();
    }

    function cycleZoom(): void {
      if (!photo) return;
      const img = size();
      const sel = current();
      const focus = sel ? { x: sel.cx, y: sel.cy } : viewCenter(view, stageSize, img);
      zoomIndex = (zoomIndex + 1) % ZOOMS.length;
      view = zoom() === 1 ? fitView(img, stageSize) : zoomView(img, stageSize, zoom(), focus);
      sync();
    }

    /** 화살표 버튼: 칸의 40%씩 */
    function pan(dx: number, dy: number): void {
      view = panView(view, dx * stageSize.width * 0.4, dy * stageSize.height * 0.4, size(), stageSize);
      render();
    }

    // ---- 손가락 · 마우스 ----
    const local = (e: PointerEvent): Point => {
      const r = stage.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    stage.addEventListener('pointerdown', (e) => {
      if (!photo || busy || gesture || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      stage.setPointerCapture(e.pointerId);
      const sp = local(e);
      const ip = toImage(sp, view);
      const tol = TOUCH_RADIUS / view.scale;
      const sel = current();
      if (sel) {
        const corner = handleCorner(sel, size());
        if (hitsHandle(sel, corner, ip, tol)) {
          gesture = { type: 'resize', id: sel.id, start: { ...sel }, corner, changed: false };
          return;
        }
      }
      const hit = hitMark(marks, ip, tol);
      if (hit) {
        selected = hit.id;
        gesture = { type: 'move', id: hit.id, start: { ...hit }, from: ip, screen: sp, changed: false, wasAuto: hit.auto };
        sync();
        return;
      }
      gesture = { type: 'empty', screen: sp, view, moved: false };
    });

    stage.addEventListener('pointermove', (e) => {
      if (!gesture || !photo) return;
      const sp = local(e);
      const ip = toImage(sp, view);
      if (gesture.type === 'move') {
        if (!gesture.changed && Math.hypot(sp.x - gesture.screen.x, sp.y - gesture.screen.y) < DRAG_THRESHOLD) return;
        if (!gesture.changed) {
          saveUndo();
          gesture.changed = true;
        }
        replace({ ...moveMark(gesture.start, ip.x - gesture.from.x, ip.y - gesture.from.y, size()), auto: false });
        render();
      } else if (gesture.type === 'resize') {
        if (!gesture.changed) {
          saveUndo();
          gesture.changed = true;
        }
        replace({ ...resizeMark(gesture.start, gesture.corner, ip, size()), auto: false });
        render();
      } else {
        const dx = sp.x - gesture.screen.x;
        const dy = sp.y - gesture.screen.y;
        if (!gesture.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        gesture.moved = true;
        if (zoom() > 1) {
          view = panView(gesture.view, dx, dy, size(), stageSize);
          render();
        }
      }
    });

    const endGesture = (e: PointerEvent, cancelled: boolean) => {
      if (!gesture) return;
      const g = gesture;
      gesture = null;
      if (stage.hasPointerCapture(e.pointerId)) stage.releasePointerCapture(e.pointerId);
      if (cancelled) {
        sync();
        return;
      }
      if (g.type === 'empty' && !g.moved) {
        addMark(tool, toImage(local(e), view));
      } else if (g.type === 'move' && !g.changed && g.wasAuto) {
        // 자동으로 놓인 것을 한 번 누름 = 확인
        replace({ ...g.start, auto: false });
      }
      sync();
    };
    stage.addEventListener('pointerup', (e) => endGesture(e, false));
    stage.addEventListener('pointercancel', (e) => endGesture(e, true));
    stage.addEventListener('contextmenu', (e) => e.preventDefault());

    // ---- 키보드 ----
    stage.addEventListener('keydown', (e) => {
      if (!photo || busy || e.target !== stage) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const m = addMark(tool, viewCenter(view, stageSize, size()));
        sync();
        markLayer.querySelector<HTMLElement>(`[data-mark-id="${m.id}"]`)?.focus({ preventScroll: true });
        return;
      }
      const dirs: Record<string, [number, number]> = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
      if (dirs[e.key] && zoom() > 1) {
        e.preventDefault();
        const [dx, dy] = dirs[e.key];
        view = panView(view, dx * stageSize.width * 0.15, dy * stageSize.height * 0.15, size(), stageSize);
        render();
      }
    });

    function markKey(e: KeyboardEvent, id: number): void {
      const m = marks.find((x) => x.id === id);
      if (!m || busy) return;
      const img = size();
      const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      let next: Mark | null = null;
      if (dirs[e.key]) {
        const step = nudgeStep(img, e.shiftKey);
        next = moveMark(m, dirs[e.key][0] * step, dirs[e.key][1] * step, img);
      } else if (e.key === '+' || e.key === '=') {
        next = scaleMark(m, 1.1, img);
      } else if (e.key === '-' || e.key === '_') {
        next = scaleMark(m, 1 / 1.1, img);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        selected = id;
        removeSelected();
        return;
      } else {
        return;
      }
      e.preventDefault();
      // 이어 누르는 화살표 · 크기 키는 되돌리기 한 번으로 묶는다(1초 안)
      const now = performance.now();
      if (!keyRun || keyRun.id !== id || now - keyRun.at > 1000) saveUndo();
      keyRun = { id, at: now };
      replace({ ...next, auto: false });
      ensureVisible(id);
      sync();
    }

    dialog.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !(e.target instanceof HTMLInputElement && e.target.type !== 'range')) {
        e.preventDefault();
        doUndo();
      }
    });

    // ---- 크기 막대 ----
    range.addEventListener('input', () => {
      const sel = current();
      if (!sel) return;
      if (!sliderRun) {
        saveUndo();
        sliderRun = true;
      }
      replace({ ...setSizePercent(sel, Number(range.value), size()), auto: false });
      range.setAttribute('aria-valuetext', sizeText(Number(range.value)));
      undoBtn.disabled = false;
      render();
      pendingEl.textContent = pendingAuto(marks) > 0 ? pendingLine(pendingAuto(marks)) : '';
    });
    range.addEventListener('change', () => {
      sliderRun = false;
      sync();
    });

    // ---- 확인 · 올리기 · 닫기 ----
    checkbox.addEventListener('change', () => {
      checkedNone = checkbox.checked ? marks.length === 0 : null;
      if (checkbox.checked) setMsg('');
      sync();
    });

    function showAsk(kind: 'auto' | 'close'): void {
      ask = kind;
      if (kind === 'auto') {
        askText.textContent = pendingAsk(pendingAuto(marks));
        askYes.textContent = '그대로 올리기';
        askNo.textContent = '돌아가서 확인';
      } else {
        askText.textContent = CLOSE_ASK;
        askYes.textContent = '닫기';
        askNo.textContent = '계속 가리기';
      }
      askBox.hidden = false;
      askBox.scrollIntoView({ block: 'nearest' });
      askNo.focus({ preventScroll: true });
    }

    function hideAsk(): void {
      ask = null;
      askBox.hidden = true;
    }

    function answerAsk(yes: boolean): void {
      const kind = ask;
      hideAsk();
      if (!yes) {
        (kind === 'close' ? closeBtn : uploadBtn).focus({ preventScroll: true });
        return;
      }
      if (kind === 'auto') void upload();
      else finish({ status: 'cancel' });
    }

    function tryUpload(): void {
      if (busy || !photo) return;
      if (!checkbox.checked) {
        setMsg(NEED_CONFIRM);
        checkbox.focus({ preventScroll: true });
        confirmBox.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (pendingAuto(marks) > 0) {
        showAsk('auto');
        return;
      }
      void upload();
    }

    async function upload(): Promise<void> {
      if (!photo || busy) return;
      busy = true;
      setMsg('');
      sync();
      try {
        const prepared = await exportMasked(photo, marks);
        finish({ status: 'done', prepared, record: maskRecord(marks), marks: copyMarks(marks) });
      } catch (err) {
        busy = false;
        setMsg(err instanceof Error ? err.message : '가린 사진을 만들지 못했습니다. 다시 눌러 보세요.');
        sync();
      }
    }

    function requestClose(): void {
      if (busy) return;
      if (!photo || marks.length === 0) {
        finish(outcome.status === 'error' ? outcome : { status: 'cancel' });
        return;
      }
      showAsk('close');
    }

    function finish(result: MaskOutcome): void {
      if (closed) return;
      outcome = result;
      dialog.close();
    }

    dialog.addEventListener('cancel', (e) => {
      // Esc: 가린 것이 있으면 한 번 묻는다
      e.preventDefault();
      if (ask) {
        answerAsk(false);
        return;
      }
      requestClose();
    });

    const resizeObserver = new ResizeObserver(() => layout());

    dialog.addEventListener('close', () => {
      closed = true;
      resizeObserver.disconnect();
      if (frame) cancelAnimationFrame(frame);
      // 원본 화소를 메모리에서 비운다
      if (photo) releaseCanvas(photo.canvas);
      photo = null;
      releaseCanvas(canvas);
      marks = [];
      undoStack = [];
      dialog.remove();
      opener?.focus({ preventScroll: true });
      resolve(outcome);
    });

    document.body.append(dialog);
    dialog.showModal();

    // ---- 사진 읽기 · 자동 찾기 ----
    void (async () => {
      try {
        const loaded = await loadPhoto(file);
        if (closed) {
          releaseCanvas(loaded.canvas);
          return;
        }
        photo = loaded;
        loading.remove();
        panel.hidden = false;
        resizeObserver.observe(stage);
        layout();
        sync();
        if (options.detect) await runDetect(options.detect);
      } catch (err) {
        if (closed) return;
        const message = err instanceof Error && err.message ? err.message : '이 사진은 열 수 없습니다.';
        outcome = { status: 'error', message };
        body.replaceChildren(h('p', { class: 'adm-notice adm-notice--error adm-mask__error', role: 'alert', 'data-mask-error': '' }, message));
        body.classList.add('adm-mask__body--error');
        closeBtn.focus();
      }
    })();

    async function runDetect(detect: DetectFaces): Promise<void> {
      if (!photo) return;
      detectNote = DETECT_TEXT.running;
      sync();
      const timeout = options.detectTimeoutMs ?? 30000;
      let timer = 0;
      try {
        const boxes = await Promise.race([
          detect(photo.canvas),
          new Promise<never>((_, reject) => {
            timer = window.setTimeout(() => reject(new Error('timeout')), timeout);
          }),
        ]);
        if (closed || !photo) return;
        const found = facesFromBoxes(Array.isArray(boxes) ? boxes : [], size(), marks, nextId, nextVariant);
        if (found.length) {
          saveUndo();
          marks = [...marks, ...found];
          nextId += found.length;
          nextVariant += found.length;
          detectNote = DETECT_TEXT.found(found.length);
        } else {
          detectNote = DETECT_TEXT.zero;
        }
      } catch {
        if (closed) return;
        detectNote = DETECT_TEXT.failed;
      } finally {
        window.clearTimeout(timer);
      }
      sync();
    }

    // 화면 회전 등으로 크기가 바뀌면 다시 맞춘다
    const onResize = () => layout();
    window.addEventListener('resize', onResize);
    dialog.addEventListener('close', () => window.removeEventListener('resize', onResize));
  });
}

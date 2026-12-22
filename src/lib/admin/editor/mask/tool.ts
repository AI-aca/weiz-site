/**
 * 사진 가리기 화면(계획서 1-B, M1 손으로 가리기).
 *
 * openMaskTool(file) 이 화면 전체 대화상자를 열고, 사람이 얼굴(노란 스티커)과 이름(진회색 네모)을 가린 뒤
 * [이 사진 올리기]를 누르면 가림을 화소에 새긴 한 장(WebP, 안 되면 JPEG)과 가림 기록을 돌려준다.
 *   - 이 화면은 네트워크를 쓰지 않는다. 올리기는 부른 쪽(사진 칸, M3)이 돌려받은 prepared 로 media.ts uploadPrepared 를 부른다.
 *   - 원본 파일 · 가리기 전 캔버스는 기기 메모리에만 있고 닫으면 비운다. 기기 보관(localStorage)에도 넣지 않는다.
 *   - 자동 찾기(M2)는 options.detect(= detectFaces(canvas): Promise<Box[]>)로 받는다. 비우면(undefined) 실제 찾기(detect.ts)를
 *     처음 쓸 때만 동적으로 받고, null 이면 찾지 않는다(시험은 가짜 흉내를 넘긴다). 실패하거나 시간이 넘으면 손으로 가리기만 된다.
 *
 * 조작: 사진을 누르면 고른 도구(얼굴 · 네모)를 그 자리에 놓는다. 놓인 것을 끌면 옮기고, 모서리 동그라미를 끌면 크기.
 * 크기 막대 · [크게 보기](2배 · 3배, 화살표로 둘러보기) · [되돌리기](20번) · [고른 것 빼기].
 * 키보드: 사진 칸에서 Enter = 가운데에 놓기, 놓인 것에서 화살표 = 옮기기 · Shift + 화살표 = 크기(네모는 → ← 가로, ↓ ↑ 세로) ·
 * + - = 크기 · Delete = 빼기 · Enter = 자동으로 놓인 것 확인. Ctrl+Z = 되돌리기. Esc = 닫기.
 * 손가락은 한 개만 따라간다(pointerId). 두 번째 손가락이 닿으면 빈 곳 누르기(놓기)는 취소한다. 사진 밖 여백을 누르면 아무 일도 없다.
 *
 * 올리기 관문은 한 곳(record.ts uploadBlock)이다. upload() 가 맨 앞에서 확인 표시 · 확인 뒤 바뀐 곳 없음 · 물음 답함 ·
 * 자동 찾기 끝남을 모두 다시 보고, 버튼 상태는 그 결과를 보여 줄 뿐이다. 확인 표시 뒤 가린 곳이 바뀌면 표시를 풀고 다시 확인받는다.
 * 가린 곳 0곳이면 확인 문구가 "얼굴과 이름이 없습니다"로 바뀐다. 자동으로 놓고 손대지 않은 스티커가 있으면 한 번 더 묻는다.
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
  handlePoint,
  handleScreen,
  cornerPoint,
  hitMark,
  insideImage,
  resizeBy,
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
  ANSWER_FIRST,
  BATCH_TEXT,
  CLOSE_ASK,
  KIND_ASK,
  NOTEBOOK_ASK,
  DETECT_TEXT,
  DETECT_TIMEOUT_MS,
  DETECT_WAIT,
  NEED_CONFIRM,
  RECHECK,
  askState,
  markSignature,
  uploadBlock,
  type UploadBlock,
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

/**
 * 자동 찾기(M2 detect.ts). 사진 캔버스를 읽기만 하고 어디에도 보내지 않는다. 얼굴 네모(사진 화소)를 돌려준다.
 * signal: 시간이 넘었거나 화면을 닫아 결과를 더 기다리지 않을 때 끊긴다(아직 찾기 전이면 찾지 않고 끝내라는 뜻).
 */
export type DetectFaces = (canvas: HTMLCanvasElement, signal?: AbortSignal) => Promise<Box[]>;

export interface MaskToolOptions {
  /**
   * 여러 장을 차례로 가릴 때 지금 몇째 장인지(1부터)와 모두 몇 장인지. 한 장이면 비운다.
   * 여러 장이면 머리의 [닫기] 대신 [그만두기](남은 장 모두 · 결과 stop), 아래에 [이 사진 건너뛰기](결과 skip)를 둔다.
   */
  index?: number;
  total?: number;
  /** 자동 찾기. 비우면 실제 찾기(detect.ts, 동적 import), null 이면 찾지 않음, 함수면 그것(시험 흉내) */
  detect?: DetectFaces | null;
  /** 자동 찾기를 기다리는 최대 시간(ms). 넘으면 손으로 가리기로 안내한다. */
  detectTimeoutMs?: number;
  /** 닫은 뒤 초점을 돌려줄 요소 */
  opener?: HTMLElement | null;
  /**
   * 공책 사진 글(학습노트 및 우수일기 — template-gate.ts notebookPost)이면 확인 칸 위에 공책 안내 한 줄(data-mask-notebook, record.ts NOTEBOOK_ASK)을 둔다.
   * 그 밖 글 갈래에서는 두지 않는다. 막지 않는 안내일 뿐 — 확인 칸 · 올리기 관문(blocked)은 이 값과 관계없이 같다.
   */
  notebook?: boolean;
  /**
   * 그림 갈래 물음(record.ts KIND_ASK)을 맨 위에 둔다 — AI 가 갈래를 알려 주지 않은 그림. [글로 옮기기]는 { status: 'text' }로 끝난다(올리지 않음).
   */
  kindAsk?: boolean;
}

export type MaskOutcome =
  /** marks: 가린 자리(사진 화소). 기기 안 확인용이고 저장하지 않는다 — 글에는 record(숫자)만 남긴다. */
  | { status: 'done'; prepared: Prepared; record: MaskRecord; marks: Mark[] }
  | { status: 'cancel' }
  /** 여러 장: 이 사진만 건너뜀 · 남은 사진 모두 그만둠 */
  | { status: 'skip' }
  | { status: 'stop' }
  /** 그림 갈래 물음에서 [글로 옮기기]: 사진으로 올리지 않는다 */
  | { status: 'text' }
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
  | { type: 'move'; pointerId: number; id: number; start: Mark; from: Point; screen: Point; changed: boolean; wasAuto: boolean }
  /** grab: 누른 자리와 모양 꼭짓점의 차이(손잡이가 바깥에 떠 있어도 누르는 순간 크기가 튀지 않게) */
  /** 손잡이는 DRAG_THRESHOLD 넘게 끌어야 크기를 바꾼다. 그냥 누르면 보통 누르기(고르기 · 놓기)로 본다 — 작은 배율에서 바깥 손잡이가
   *  옆 얼굴 근처에 있어도 그 얼굴에 놓는 누르기를 빼앗지 않게. */
  | { type: 'resize'; pointerId: number; id: number; start: Mark; corner: Corner; grab: Point; screen: Point; changed: boolean }
  | { type: 'empty'; pointerId: number; screen: Point; view: View; moved: boolean };

/** 그려진 손잡이 둘레(화면 px). 이 안을 끌지 않고 누르면 아무 일도 없다. */
const HANDLE_CORE = 12;

/** 실제 자동 찾기: detect.ts 와 같이 둔 라이브러리 · 모델을 처음 쓸 때만 받는다(관리자 첫 화면 · 방문자 화면에 들지 않게 동적 import). */
const realDetect: DetectFaces = async (canvas, signal) => (await import('./detect.ts')).detectFaces(canvas, signal);

/** 사진 칸 가장 낮은 높이(휴대폰). 아주 긴 가로 사진도 손가락으로 누를 칸이 남게. */
const STAGE_MIN_H = 200;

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
    /** 닫기 물음이 묻는 닫는 방법(닫기 · 건너뛰기 · 그만두기) */
    let closeAs: 'cancel' | 'skip' | 'stop' = 'cancel';
    /** 확인 칸에 표시했을 때의 가린 모양(markSignature). 모양이 바뀌면 표시를 풀고 다시 확인받는다. */
    let checkedFor: string | null = null;
    /** 물음을 띄웠을 때의 상태(askState: 가린 모양 + 미확인 자동). 바뀌면 물음을 닫는다(지난 내용을 묻는 물음이 남지 않게). */
    let askFor: string | null = null;
    /** 물음을 띄웠을 때의 가린 모양(그대로 올리기 답을 이번 올리기 한 번에 넘길 때 씀) */
    let askSig: string | null = null;
    /** 가린 곳이 바뀌어 확인 표시를 풀었음(다시 표시할 때까지 "다시 확인" 문구로 안내) */
    let recheck = false;
    /** 자동 찾기가 도는 중(올리기 막음)과, 끝나거나 시간이 넘을 때 풀리는 약속(닫을 때 그림을 이 뒤에 비운다) */
    let detecting = false;
    let detectSettled: Promise<void> | null = null;
    let detectStop: AbortController | null = null;
    /** 사진 칸에 닿아 있는 손가락 · 마우스 */
    const pointers = new Set<number>();
    let detectNote = '';
    /** 화살표 키로 이어서 옮길 때 되돌리기를 한 번만 쌓는다. */
    let keyRun: { id: number; at: number } | null = null;
    let sliderRun = false;
    let frame = 0;

    const titleId = uid('mask-title');
    const sizeId = uid('mask-size');
    const confirmId = uid('mask-confirm');
    const many = (options.total ?? 1) > 1;
    /** 이 장 뒤에 남은 장 수(여러 장일 때) */
    const left = () => (many ? Math.max(0, (options.total ?? 1) - (options.index ?? 1)) : 0);
    const detect = options.detect === undefined ? realDetect : options.detect;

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
        'aria-label': '사진. 누른 자리에 가림을 놓습니다. 키보드는 Enter 로 가운데에 놓습니다. 놓인 것에서 화살표로 옮기고 Shift + 화살표로 크기를 바꿉니다.',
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
    const toolHelp = h(
      'div',
      { class: 'adm-mask__help' },
      h('p', { class: 'adm-help' }, '얼굴은 스티커로, 이름표 · 글자는 네모로 가립니다. 놓인 것을 끌면 옮겨지고, 바깥 동그라미를 끌면 크기가 바뀝니다.'),
      h('p', { class: 'adm-help', 'data-mask-keys': '' }, '키보드: 화살표로 옮기고, Shift + 화살표로 크기를 바꿉니다(네모는 → ← 가로, ↓ ↑ 세로). 점선 스티커는 Enter(확인)로 확인하고 Delete(빼기)로 뺍니다.'),
    );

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
      h('summary', {}, '가릴 것'),
      h(
        'ul',
        {},
        h('li', {}, '얼굴: 정면 · 옆얼굴 · 고개 숙인 얼굴, 거울이나 화면에 비친 얼굴까지. 조금이라도 보이면 가립니다.'),
        h('li', {}, '선생님 얼굴도 학생과 같이 가립니다.'),
        h('li', {}, '뒷머리만 보이는 사람은 가리지 않아도 됩니다.'),
        h('li', {}, '이름: 이름표 · 교재 · 노트 · 가방의 이름, 학교 이름, 교복 이름표는 네모로 가립니다. 칠판이나 화면의 학생 이름도 네모로 가립니다.'),
        h('li', {}, '작은 얼굴은 [크게 보기]로 키워서 찾아 주세요.'),
      ),
    );

    const checkbox = h('input', { id: confirmId, type: 'checkbox', class: 'adm-check__box', 'data-mask-confirm': '' });
    const checkText = h('span', {});
    const notebookEl = h('p', { class: 'adm-mask__notebook', hidden: options.notebook !== true, 'data-mask-notebook': '' }, NOTEBOOK_ASK);
    const confirmBox = h('div', { class: 'adm-mask__confirm' }, notebookEl, h('label', { class: 'adm-check', for: confirmId }, checkbox, checkText));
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

    const skipBtn = many
      ? h('button', { type: 'button', class: 'adm-btn adm-btn--block adm-mask__skip', 'data-mask-skip': '', onclick: () => requestClose('skip') }, BATCH_TEXT.skip)
      : null;
    // 확인 칸 · 안내 · 물음 · [이 사진 올리기]는 화면 아래에 붙여 둔다(휴대폰에서 장마다 내리지 않아도 보이게 — PR #159 채점 B-a)
    const foot = h('div', { class: 'adm-mask__foot', 'data-mask-foot': '' }, msg, askBox, confirmBox, uploadBtn);
    // 자동 찾기가 도는 동안은 숨겨 두고, 얼굴을 찾은 그림(사람 사진)에는 묻지 않는다(runDetect 끝 — PR #311 채점 −1)
    const kindBox = options.kindAsk
      ? h(
          'div',
          { class: 'adm-mask__kind', role: 'group', 'aria-label': KIND_ASK.question, hidden: Boolean(detect), 'data-mask-kind': '' },
          h('p', { class: 'adm-mask__kind-q' }, KIND_ASK.question),
          h('p', { class: 'adm-help' }, KIND_ASK.help),
          h(
            'div',
            { class: 'adm-mask__kind-buttons' },
            h('button', { type: 'button', class: 'adm-btn', 'data-mask-kind-text': '', onclick: () => chooseText() }, KIND_ASK.text),
            h('button', { type: 'button', class: 'adm-btn', 'data-mask-kind-photo': '', onclick: () => choosePhoto() }, KIND_ASK.photo),
          ),
        )
      : null;
    const panel = h('div', { class: 'adm-mask__panel', hidden: true }, kindBox, status, tools, toolHelp, sizeRow, row, guide, skipBtn, foot);
    const viewBox = h('div', { class: 'adm-mask__view' }, stage, panRow);
    const body = h('div', { class: 'adm-mask__body' }, viewBox, panel);
    const closeBtn = h(
      'button',
      { type: 'button', class: 'adm-btn adm-btn--small', 'data-mask-close': many ? 'stop' : '', onclick: () => requestClose(many ? 'stop' : 'cancel') },
      many ? BATCH_TEXT.stop : '닫기',
    );
    const dialog = h(
      'dialog',
      { class: 'adm-dialog adm-mask', 'aria-labelledby': titleId, 'data-mask-dialog': '' },
      h(
        'div',
        { class: 'adm-dialog__head adm-mask__head' },
        h('h2', { class: 'adm-dialog__title adm-mask__title', id: titleId }, '사진 가리기', many ? h('span', { class: 'adm-mask__step', 'data-mask-step': '' }, `${options.total}장 중 ${options.index ?? 1}번째`) : null),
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

    /** 바뀐 때만 넣는다 — 안내 칸(role=status, aria-live)은 글자 노드를 바꿀 때마다 화면 읽기 도구가 다시 읽는다 */
    function setText(el: HTMLElement, text: string): void {
      if (el.textContent !== text) el.textContent = text;
    }

    function setTool(kind: MarkKind): void {
      tool = kind;
      sync();
    }

    /** 사진 칸 크기를 다시 재고 화면 배율을 맞춘다. */
    /** focus: 크게 볼 때 칸 가운데에 둘 자리(사진 화소). 없으면 지금 보는 가운데. */
    function layout(focusAt?: Point): void {
      if (!photo || closed) return;
      const img = size();
      if (wide()) {
        stage.style.removeProperty('height');
      } else {
        const w = stage.clientWidth || viewBox.clientWidth;
        const natural = (w * img.height) / img.width;
        const maxH = Math.max(STAGE_MIN_H, Math.round(window.innerHeight * 0.56));
        stage.style.height = `${Math.round(Math.max(STAGE_MIN_H, Math.min(natural, maxH)))}px`;
      }
      const next = { width: Math.max(1, stage.clientWidth), height: Math.max(1, stage.clientHeight) };
      const focus = focusAt ?? (stageSize.width > 1 ? viewCenter(view, stageSize, img) : { x: img.width / 2, y: img.height / 2 });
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
      // 표시(화면에만, 사진에 새기지 않음): 자동(확인 안 함) = 점선, 고른 것 = 굵은 테두리 + 크기 손잡이.
      // 고른 것이 확인 안 한 자동이면 점선을 고른 테두리 바깥에 한 겹 더 그린다(키보드 초점이 있어도 "아직 확인 안 함"이 모양으로 보이게 — 색만으로 가르지 않음)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const outline = (m: Mark, pad: number) => {
        const a = toScreen({ x: m.cx - m.w / 2, y: m.cy - m.h / 2 }, view);
        const w = m.w * view.scale;
        const hgt = m.h * view.scale;
        ctx.beginPath();
        if (m.kind === 'face') ctx.arc(a.x + w / 2, a.y + hgt / 2, w / 2 + pad, 0, Math.PI * 2);
        else ctx.rect(a.x - pad, a.y - pad, w + pad * 2, hgt + pad * 2);
      };
      const dashed = (m: Mark, pad: number) => {
        outline(m, pad);
        ctx.setLineDash([]);
        ctx.lineWidth = 5;
        ctx.strokeStyle = surface;
        ctx.stroke();
        ctx.setLineDash([7, 5]);
        ctx.lineWidth = 3;
        ctx.strokeStyle = accent;
        ctx.stroke();
        ctx.setLineDash([]);
      };
      for (const m of marks) if (m.auto && m.id !== selected) dashed(m, 4);
      const sel = current();
      if (sel) {
        outline(sel, 4);
        ctx.lineWidth = 6;
        ctx.strokeStyle = surface;
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.strokeStyle = ink;
        ctx.stroke();
        if (sel.auto) dashed(sel, 12);
        // 크기 손잡이: 가림 바깥에 띄워 그린다(작은 스티커를 덮지 않게). 테두리에서 손잡이까지 짧은 선.
        const { corner, point: c } = handleScreen(sel, size(), view, stageSize);
        // 시험 · 화면 읽기 도구가 손잡이 자리를 알 수 있게(화면 px, 사진 칸 기준)
        stage.dataset.handle = `${Math.round(c.x)},${Math.round(c.y)}`;
        const rim = toScreen(handlePoint(sel, corner, Infinity), view);
        ctx.beginPath();
        ctx.moveTo(rim.x, rim.y);
        ctx.lineTo(c.x, c.y);
        ctx.lineWidth = 2;
        ctx.strokeStyle = ink;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(c.x, c.y, 9, 0, Math.PI * 2);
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
      setText(countEl, countLine(marks));
      setText(pendingEl, pend > 0 ? pendingLine(pend) : '');
      setText(noteEl, detectNote);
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
      panLabel.textContent = `${zoom()}배로 보는 중 · 사진을 끌거나 화살표로 둘러봐 주세요`;
      const sig = markSignature(marks);
      // 확인 표시 뒤 가린 곳이 바뀌면(놓기 · 빼기 · 옮기기 · 크기 · 되돌리기 · 자동 추가) 표시를 풀고 다시 확인받는다
      if (checkbox.checked && checkedFor !== sig) {
        checkbox.checked = false;
        checkedFor = null;
        recheck = true;
        setMsg(RECHECK);
      }
      // 떠 있는 물음이 지난 내용을 묻게 되면 닫는다(가린 곳이 바뀜 · 확인 표시가 풀림 · 자동 스티커를 모두 확인함)
      // 한 규칙: 가린 곳 상태(모양 · 미확인 자동)가 물음을 띄울 때와 달라지면 물음을 닫는다. 자동 물음은 확인 표시가 풀려도 닫는다.
      if (ask && (askFor !== askState(marks) || (ask === 'auto' && !checkbox.checked))) hideAsk();
      if (!sel || closed) delete stage.dataset.handle;
      checkText.textContent = confirmLabel(marks);
      checkbox.disabled = busy;
      closeBtn.disabled = busy;
      if (skipBtn) skipBtn.disabled = busy;
      const block = blocked();
      // 버튼은 관문 결과를 보여 줄 뿐이다. 물음이 떠 있으면 주 버튼 강조는 물음의 버튼 하나만.
      uploadBtn.setAttribute('aria-disabled', String(block !== null && block !== 'auto'));
      uploadBtn.classList.toggle('adm-btn--primary', !ask);
      uploadBtn.textContent = busy ? '사진을 만드는 중…' : detecting ? '얼굴을 찾는 중…' : '이 사진 올리기';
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
      // 올리는 중에는 받지 않는다(이미 만든 그림과 기록이 어긋나지 않게)
      if (busy) return;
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
      // 둘러보기 화살표 줄이 나타나거나 사라지면 사진 칸 크기가 바뀐다(넓은 화면). 바로 다시 재서 화면 배율 · 손잡이 자리가
      // 지난 칸 크기에 머물지 않게 한다(누른 자리가 엇나가지 않게).
      sync();
      layout(focus);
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
      if (!photo || busy || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      pointers.add(e.pointerId);
      if (gesture) {
        // 두 번째 손가락: 따라가지 않는다. 빈 곳 누르기(스티커 놓기)는 취소한다(두 손가락 확대 시도에 스티커가 찍히지 않게).
        if (gesture.type === 'empty') gesture.moved = true;
        return;
      }
      stage.setPointerCapture(e.pointerId);
      const sp = local(e);
      const ip = toImage(sp, view);
      const tol = TOUCH_RADIUS / view.scale;
      const sel = current();
      if (sel) {
        const { corner, point } = handleScreen(sel, size(), view, stageSize);
        const hp = toImage(point, view);
        if (hitsHandle(sel, hp, ip, tol)) {
          const cp = cornerPoint(sel, corner);
          gesture = { type: 'resize', pointerId: e.pointerId, id: sel.id, start: { ...sel }, corner, grab: { x: ip.x - cp.x, y: ip.y - cp.y }, screen: sp, changed: false };
          return;
        }
      }
      const hit = hitMark(marks, ip, tol);
      if (hit) {
        selected = hit.id;
        gesture = { type: 'move', pointerId: e.pointerId, id: hit.id, start: { ...hit }, from: ip, screen: sp, changed: false, wasAuto: hit.auto };
        sync();
        return;
      }
      gesture = { type: 'empty', pointerId: e.pointerId, screen: sp, view, moved: pointers.size > 1 };
    });

    stage.addEventListener('pointermove', (e) => {
      if (!gesture || !photo || e.pointerId !== gesture.pointerId) return;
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
        if (!gesture.changed && Math.hypot(sp.x - gesture.screen.x, sp.y - gesture.screen.y) < DRAG_THRESHOLD) return;
        if (!gesture.changed) {
          saveUndo();
          gesture.changed = true;
        }
        replace({ ...resizeMark(gesture.start, gesture.corner, { x: ip.x - gesture.grab.x, y: ip.y - gesture.grab.y }, size()), auto: false });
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
      pointers.delete(e.pointerId);
      if (!gesture || e.pointerId !== gesture.pointerId) return;
      const g = gesture;
      gesture = null;
      if (stage.hasPointerCapture(e.pointerId)) stage.releasePointerCapture(e.pointerId);
      if (cancelled) {
        sync();
        return;
      }
      if (g.type === 'resize' && !g.changed) {
        // 손잡이 닿는 자리를 끌지 않고 누름: 그려진 손잡이 위면 아무 일도 없고, 그 둘레(옆 얼굴일 수 있음)면 보통 누르기 —
        // 놓인 것이면 고르고, 사진 안 빈 곳이면 놓는다
        const sp = local(e);
        const ip = toImage(sp, view);
        const hp = handleScreen(g.start, size(), view, stageSize).point;
        if (Math.hypot(sp.x - hp.x, sp.y - hp.y) > HANDLE_CORE) {
          const hit = hitMark(marks, ip, TOUCH_RADIUS / view.scale);
          if (hit && hit.id !== g.id) selected = hit.id;
          else if (!hit && insideImage(ip, size())) addMark(tool, ip);
        }
      } else if (g.type === 'empty' && !g.moved) {
        // 사진 밖 여백(가운데 맞춤으로 생긴 빈 곳)을 누르면 아무 일도 없다
        const ip = toImage(local(e), view);
        if (insideImage(ip, size())) addMark(tool, ip);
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
      if (dirs[e.key] && e.shiftKey) {
        // Shift + 화살표 = 크기. 네모는 → ← 가로, ↓ ↑ 세로 따로. 얼굴은 → ↓ 크게, ← ↑ 작게.
        const step = nudgeStep(img, false) * 2;
        const [dx, dy] = dirs[e.key];
        next = m.kind === 'rect' ? resizeBy(m, dx * step, dy * step, img) : resizeBy(m, (dx + dy) * step, 0, img);
      } else if (dirs[e.key]) {
        const step = nudgeStep(img, false);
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
      // 글자 칸이 아니면(확인 칸 · 크기 막대 · 버튼 포함) Ctrl+Z = 되돌리기
      const typing = e.target instanceof HTMLInputElement && !['range', 'checkbox'].includes(e.target.type);
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) {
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
      setText(pendingEl, pendingAuto(marks) > 0 ? pendingLine(pendingAuto(marks)) : '');
    });
    range.addEventListener('change', () => {
      sliderRun = false;
      sync();
    });

    // ---- 확인 · 올리기 · 닫기 ----
    checkbox.addEventListener('change', () => {
      checkedFor = checkbox.checked ? markSignature(marks) : null;
      if (checkbox.checked) {
        recheck = false;
        setMsg('');
      }
      sync();
    });

    /** 올리기 관문 — 올리기로 가는 모든 길이 이것 하나를 거친다 */
    /** acceptedFor: 이번 올리기 한 번에만 쓰는 "그대로 올리기" 답(그 물음의 가린 모양). 남겨 두지 않는다. */
    function blocked(acceptedFor: string | null = null): UploadBlock | null {
      return uploadBlock({
        loaded: Boolean(photo),
        busy,
        detecting,
        askOpen: ask !== null,
        checked: checkbox.checked,
        checkedFor,
        current: markSignature(marks),
        pendingAuto: pendingAuto(marks),
        autoAcceptedFor: acceptedFor,
      });
    }

    /** 막힌 까닭을 쉬운 말로 알리고, 고칠 자리로 초점을 옮긴다. */
    function explain(block: UploadBlock): void {
      if (block === 'unchecked' || block === 'changed') {
        setMsg(block === 'changed' || recheck ? RECHECK : NEED_CONFIRM);
        checkbox.focus({ preventScroll: true });
        confirmBox.scrollIntoView({ block: 'nearest' });
      } else if (block === 'ask') {
        setMsg(ANSWER_FIRST);
        askNo.focus({ preventScroll: true });
        askBox.scrollIntoView({ block: 'nearest' });
      } else if (block === 'detecting') {
        setMsg(DETECT_WAIT);
      } else if (block === 'auto') {
        setMsg(pendingAsk(pendingAuto(marks)));
      }
    }

    function showAsk(kind: 'auto' | 'close'): void {
      ask = kind;
      askFor = askState(marks);
      askSig = markSignature(marks);
      if (kind === 'auto') {
        askText.textContent = pendingAsk(pendingAuto(marks));
        askYes.textContent = '그대로 올리기';
        askNo.textContent = '돌아가서 확인';
      } else {
        askText.textContent =
          closeAs === 'skip' ? BATCH_TEXT.skipAsk : closeAs === 'stop' ? (marks.length ? BATCH_TEXT.stopAsk : BATCH_TEXT.stopAskPlain(left())) : CLOSE_ASK;
        askYes.textContent = closeAs === 'skip' ? '건너뛰기' : closeAs === 'stop' ? '그만두기' : '닫기';
        askNo.textContent = '계속 가리기';
      }
      askBox.hidden = false;
      sync();
      askBox.scrollIntoView({ block: 'nearest' });
      askNo.focus({ preventScroll: true });
    }

    function hideAsk(): void {
      ask = null;
      askFor = null;
      askSig = null;
      askBox.hidden = true;
    }

    function answerAsk(yes: boolean): void {
      const kind = ask;
      // 닫힌(지난) 물음의 답은 아무 일도 하지 않는다
      if (!kind) return;
      const answeredFor = askSig;
      hideAsk();
      if (!yes) {
        sync();
        if (kind === 'auto') backToCheck();
        else (kind === 'close' ? (closeAs === 'skip' && skipBtn ? skipBtn : closeBtn) : uploadBtn).focus({ preventScroll: true });
        return;
      }
      if (kind === 'auto') {
        // 그 물음이 물은 모양 그대로 올리겠다는 답. 이번 올리기 한 번에만 넘기고 어디에도 남기지 않는다 —
        // 관문에 막히거나(끄는 중 모양이 바뀜 등) 만들기가 실패하면 답도 사라져, 다음 올리기는 다시 묻는다.
        void upload(answeredFor);
      } else finish({ status: closeAs });
    }

    /**
     * [돌아가서 확인]: 사진 칸이 보이게 올리고(작은 화면에서는 아래 [이 사진 올리기]까지 내려가 있어 사진이 화면 밖에 있다),
     * 확인 안 한 첫 점선 스티커에 초점을 둔다 — 화면 읽기 도구는 "…자동으로 놓음 — 확인 필요"를 읽고, 키보드는 바로 Enter(확인) · Delete(빼기) · Tab(다음 것).
     * 점선 스티커가 없으면(그사이 모두 확인됨) 사진 칸에 초점.
     */
    function backToCheck(): void {
      const first = marks.find((m) => m.auto);
      const el = first ? markLayer.querySelector<HTMLElement>(`[data-mark-id="${first.id}"]`) : null;
      (el ?? stage).focus({ preventScroll: true });
      stage.scrollIntoView({ block: 'start', inline: 'nearest' });
    }

    function tryUpload(): void {
      const block = blocked();
      if (block === 'auto') {
        showAsk('auto');
        return;
      }
      if (block) {
        explain(block);
        return;
      }
      void upload();
    }

    async function upload(acceptedFor: string | null = null): Promise<void> {
      // 관문: 어떤 길로 왔든 조건을 모두 다시 본다
      const block = blocked(acceptedFor);
      if (block) {
        explain(block);
        sync();
        return;
      }
      if (!photo) return;
      busy = true;
      setMsg('');
      sync();
      try {
        const prepared = await exportMasked(photo, marks);
        finish({ status: 'done', prepared, record: maskRecord(marks), marks: copyMarks(marks) });
      } catch (err) {
        busy = false;
        setMsg(err instanceof Error ? err.message : '가린 사진을 만들지 못했습니다. 다시 눌러 주세요.');
        sync();
      }
    }

    /** 닫기(한 장) · 건너뛰기 · 그만두기(여러 장). 가린 것이 있으면 한 번 묻는다. 사진을 열지 못한 장은 오류 결과 그대로(부른 쪽이 실패로 표시). */
    function requestClose(kind: 'cancel' | 'skip' | 'stop' = many ? 'stop' : 'cancel'): void {
      if (busy) return;
      closeAs = kind;
      // 가린 곳이 없어도 [그만두기] · Esc 로 남은 장까지 버릴 때는 한 번 묻는다(PR #159 채점 B-b)
      if (!photo || (marks.length === 0 && !(kind === 'stop' && left() > 0))) {
        finish(outcome.status === 'error' ? outcome : { status: kind });
        return;
      }
      showAsk('close');
    }

    /** 그림 갈래 물음: 글로 옮김 — 가린 것이 있어도 묻지 않는다(올리지 않으므로 가린 내용이 쓰일 곳이 없다) */
    function chooseText(): void {
      if (busy) return;
      finish({ status: 'text' });
    }
    /** 그림 갈래 물음: 사진으로 — 물음을 접고 가리기를 잇는다 */
    function choosePhoto(): void {
      if (!kindBox) return;
      kindBox.hidden = true;
      stage.focus({ preventScroll: true });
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
      // 원본 화소를 메모리에서 비운다. 자동 찾기가 그 그림을 읽는 중이면 찾기가 끝나거나 시간이 넘은 뒤에 비운다.
      const original = photo?.canvas;
      photo = null;
      detectStop?.abort();
      if (original) {
        if (detecting && detectSettled) void detectSettled.then(() => releaseCanvas(original));
        else releaseCanvas(original);
      }
      releaseCanvas(canvas);
      // 실제 찾기 도구는 다음 장을 위해 잠시 두었다가, 다음 장의 찾기가 없으면 푼다(detect.ts releaseSoon)
      if (detect === realDetect) void import('./detect.ts').then((m) => m.releaseSoon());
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
        if (detect) await runDetect(detect);
      } catch (err) {
        if (closed) return;
        const message = err instanceof Error && err.message ? err.message : '이 사진은 열 수 없습니다.';
        outcome = { status: 'error', message };
        body.replaceChildren(h('p', { class: 'adm-notice adm-notice--error adm-mask__error', role: 'alert', 'data-mask-error': '' }, message));
        body.classList.add('adm-mask__body--error');
        // 여러 장: 이 장만 못 열었다 — 닫으면 다음 장으로 간다(부른 쪽이 이 장을 실패로 표시)
        if (many) closeBtn.textContent = '다음 사진으로';
        closeBtn.focus();
      }
    })();

    async function runDetect(detect: DetectFaces): Promise<void> {
      if (!photo) return;
      detectNote = DETECT_TEXT.running;
      detecting = true;
      sync();
      const timeout = options.detectTimeoutMs ?? DETECT_TIMEOUT_MS;
      let timer = 0;
      // 시간이 넘거나 화면을 닫으면 끊는다 — 찾기 도구가 아직 내려받는 중이면 받기는 이어 가되(다음 장에서 씀) 이 사진은 찾지 않는다
      const stop = new AbortController();
      detectStop = stop;
      let faces = 0;
      try {
        const source = photo.canvas;
        const race = Promise.race([
          Promise.resolve().then(() => detect(source, stop.signal)),
          new Promise<never>((_, reject) => {
            timer = window.setTimeout(() => reject(new Error('timeout')), timeout);
          }),
        ]);
        detectSettled = race.then(
          () => {},
          () => {},
        );
        const boxes = await race;
        if (closed || !photo) return;
        const found = facesFromBoxes(Array.isArray(boxes) ? boxes : [], size(), marks, nextId, nextVariant);
        faces = facesFromBoxes(Array.isArray(boxes) ? boxes : [], size(), [], nextId, nextVariant).length;
        if (found.length) {
          saveUndo();
          marks = [...marks, ...found];
          nextId += found.length;
          nextVariant += found.length;
          detectNote = DETECT_TEXT.found(found.length);
        } else {
          // 찾은 곳이 있는데 모두 이미 가려져 있으면(찾는 동안 손으로 가림) "찾지 못했습니다"가 아니다
          const seen = facesFromBoxes(Array.isArray(boxes) ? boxes : [], size(), [], nextId, nextVariant).length;
          detectNote = seen > 0 ? DETECT_TEXT.covered(seen) : DETECT_TEXT.zero;
        }
      } catch {
        if (closed) return;
        detectNote = DETECT_TEXT.failed;
      } finally {
        window.clearTimeout(timer);
        stop.abort();
        detectStop = null;
        detecting = false;
      }
      if (closed) return;
      // 그림 갈래 물음: 얼굴을 찾았으면 사람 사진 — 묻지 않고 뺀다. 못 찾았거나 찾기가 실패했으면 이제 보인다
      if (kindBox) {
        if (faces > 0) kindBox.remove();
        else kindBox.hidden = false;
      }
      // 찾는 중 안내(올리기 막음)가 풀렸으면 지운다
      if (msg.textContent === DETECT_WAIT) setMsg('');
      sync();
    }

    // 화면 회전 등으로 크기가 바뀌면 다시 맞춘다
    const onResize = () => layout();
    window.addEventListener('resize', onResize);
    dialog.addEventListener('close', () => window.removeEventListener('resize', onResize));
  });
}

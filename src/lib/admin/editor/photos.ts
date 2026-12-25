/**
 * 글쓰기의 "사진" 칸 — 여러 장 고르기 · 순서 바꾸기 · 빼기 · 대표 이미지 고르기 · 장마다 설명(alt) · 진행 표시 · 실패 시 다시 시도.
 * 사진은 고르는 즉시 한 장씩 차례로 줄여(media.ts: 긴 변 1600px WebP, 메타데이터 없음) media 보관함에 올린다.
 * 휴대폰 메모리를 아끼려고 한 번에 한 장만 줄인다. 한 장이 실패해도 나머지는 계속 올리고, 실패한 장은 [다시 시도].
 * 본문에 넣은 사진은 본문의 "[이미지 N]" 줄로 그 자리에 보이고, 넣지 않은 사진은 본문 아래에 순서대로 붙는다(post-body.ts).
 * 사진마다 긴 변 800px 작은 판을 같이 만들어 원본 옆 이름으로 올린다(media.ts makeThumb · thumbPath, 글의 사진 자료 thumb).
 *
 * 가리기 모드(masked — 센터 이야기 글, 계획서 Kc7Lq2Wx9Tn4Rb8 9절): 고른 사진은 파일 바로 올리기 길이 없다.
 *   장마다 차례로 가리기 화면(mask/tool.ts openMaskTool — 자동 찾기가 얼굴에 스티커를 미리 놓음 → 사람이 고치고 확인)을 열고,
 *   [이 사진 올리기]로 돌려받은 가린 그림(가림이 화소에 새겨진 한 장)만 올린다. 원본 파일은 이 기기 메모리에만 있다가 가리기 뒤 버린다.
 *   여러 장이면 "5장 중 2번째" · [이 사진 건너뛰기] · [그만두기]. 사진마다 가림 기록(record.ts PhotoCheck)을 들고,
 *   checks() 가 사진 차례대로 돌려준다(글 저장 때 template_data.photo_checks). 기록이 없는 사진(옛 글)은 "가리기 안 거침" 표시 · 대표로 고를 수 없음.
 *
 * [바꾸기](사진마다): 파일 한 장을 골라 [사진 고르기]와 같은 길(가리기 모드면 같은 가리기 화면 · 같은 관문)로 올린 뒤 그 칸의 파일만 바꾼다.
 *   순서 · 설명 · 본문 [이미지 n] · 대표 표시는 그대로(photo-swap.ts). 가리기 화면을 닫거나 올리기에 실패하면 아무것도 바뀌지 않는다.
 *   옛 파일은 목록에서 빠지므로 저장할 때 [빼기]와 같은 규칙으로 지워진다(review.ts mediaToRemove). 새 파일은 onFresh 로 알린다.
 *   바꾸는 동안(가리기 화면이 없는 공지 글도) [사진 고르기(여러 장)] · 서식 줄 [사진]은 막힌다 — 바꾸기가 끝나면(성공 · 실패 · 닫기) 다시 열린다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PostImage } from '../../posts';
import { h, uid } from '../dom';
import { AI_PHOTO_MAX_BYTES, fitBytes, isImageFile, makeThumb, resizeImage, uploadPrepared, type Prepared } from '../media';
import { NONE_BADGE, TEXT_PIC_TEXT, WHUB_BADGE, badgeText, photoCheck, type MaskRecord, type PhotoCheck } from './mask/record';
import type { DetectFaces } from './mask/tool';
import { swapRefs } from './format';
import { createPhotoUndo, goneNames, placeOf, restoreBody, syncOrder, type PhotoUndo } from './photo-undo';
import { swapCover, swapImage } from './photo-swap';

export interface PhotoItem {
  key: string;
  url: string | null;
  alt: string;
  width?: number;
  height?: number;
  /** masking: 가리기 화면을 기다림(가리기 모드) */
  status: 'ready' | 'masking' | 'working' | 'failed';
  step: string;
  error: string;
  file?: File;
  prepared?: Prepared;
  /** 작은 판(만들기 전 undefined, 필요 없으면 null) */
  small?: Prepared | null;
  /** 올린 작은 판 주소 */
  thumb?: string;
  /** 가림 기록(가리기 모드에서 가리기를 거친 사진) */
  check?: MaskRecord;
  /** 고르는 중에 보이는 썸네일(기기 안 주소). 가리기 모드에서는 가린 뒤 그림만(원본은 보이지 않음) */
  local?: string;
  /** 다 올리면 본문 커서 자리에 넣는다(서식 줄의 [사진] 버튼으로 고른 경우) */
  autoInsert: boolean;
  /** [바꾸기] 진행 단계(가리는 중 · 올리는 중). 그동안 옛 사진은 그대로 있다 */
  swap?: string;
  /** [바꾸기] 실패 글자(옛 사진은 그대로) */
  swapError?: string;
  /** 가리기 모드가 아니어도 가리기 화면을 거쳐 올린다(문서 속 그림 — addFiles) */
  mustMask?: boolean;
  /** AI 가 그림 갈래를 이미 알려 준 그림(자료로 만들기 — 가리기 창의 갈래 물음을 띄우지 않는다) */
  kindKnown?: boolean;
}

export interface PhotosOptions {
  supabase: SupabaseClient;
  centerId: () => string | null;
  initial: readonly PostImage[];
  cover: () => string | null;
  setCover: (url: string | null) => void;
  /** 새로 올린 파일 주소(저장하지 않고 버리면 지운다) */
  onFresh: (url: string) => void;
  /** 올라간 사진 목록(순서)이나 설명이 바뀜. before/after 는 주소 목록(본문 [이미지 N] 번호 맞추기용) */
  onChange: (before: string[], after: string[]) => void;
  /** 본문 커서 자리에 [이미지 n] 넣기 */
  onInsert: (n: number) => void;
  /** 가리기 화면을 거쳐서만 올린다(센터 이야기 — ../template-gate.ts maskedPhotos) */
  masked?: boolean;
  /** 본문 글(사진을 뺀 뒤 [되돌리기]가 본문의 [이미지 N] 자리까지 되살리게). 없으면 사진만 되살린다 */
  body?: { get: () => string; set: (v: string) => void };
  /** 뺀 사진 묶음. 화면이 들고 있으면(글 만들기 — 걸음을 옮기면 사진 칸을 새로 그린다) 다시 그려도 [되돌리기]가 남는다 */
  undo?: PhotoUndo<PhotoItem>;
  /** 저장된 가림 기록(글의 template_data.photo_checks) */
  initialChecks?: readonly PhotoCheck[];
  /** W-HUB 가 보낸 내신 우수자 그림인가(가리기 대상 아님 — ../template-gate.ts whubImage). 배지만 다르게, [대표로]는 된다 */
  whub?: (url: string) => boolean;
  /** 자동 찾기. 비우면 실제 찾기(가리기 화면 기본값) */
  detect?: DetectFaces | null;
  /** 공책 사진 글인가(가리기 창의 공책 안내 한 줄 — ../template-gate.ts notebookPost). 가리기 창을 열 때마다 본다(분류를 바꿀 수 있음) */
  notebook?: () => boolean;
  /**
   * 가리기 창 맨 위의 그림 갈래 물음(mask/record.ts KIND_ASK)에서 [글로 옮기기]를 고른 그림(사진으로 올리지 않음).
   * 주면 가리기 창마다 물음을 띄운다 — AI 가 갈래를 알려 주지 않은 그림(원장님 요구 2026-12-22 "문장 중심 사진이면 문장으로").
   */
  onTextImage?: (file: File) => void;
  /** 가리기 화면을 마치지 않고 닫아 올리지 않은 원본 파일들(사진 후보로 되돌리는 데 쓴다) */
  onUnused?: (files: readonly File[]) => void;
}

export interface Photos {
  el: HTMLElement;
  images(): PostImage[];
  /** 가림 기록(올라간 사진 차례대로, 기록이 있는 사진만) */
  checks(): PhotoCheck[];
  /** n번째(1부터) 올라간 사진 칸을 화면에 보이고 그 칸의 첫 버튼에 초점. 없으면 null */
  focusItem(n: number): HTMLElement | null;
  /** 파일 고르기 창을 연다. insert 면 다 올린 뒤 본문 커서 자리에 넣는다. */
  pick(insert: boolean): void;
  /**
   * 파일을 사진 칸에 더한다. mask 면 가리기 모드가 아닌 글에서도 장마다 얼굴 가리기 화면을 거쳐 가린 그림만 올린다
   * (자료로 만들기의 문서 속 그림 — 사람이 나온 사진일 수 있다, ../doc-images.ts). 가리기 화면을 닫으면 그 장은 올리지 않는다.
   * kindKnown[i] 가 true 인 장은 AI 가 갈래를 알려 준 그림이라 가리기 창의 그림 갈래 물음을 띄우지 않는다.
   */
  addFiles(files: readonly File[], o: { mask: boolean; kindKnown?: readonly boolean[] }): void;
  busy(): boolean;
  /** 골랐지만 아직 올라가지 않은 사진 수(가리기 기다림 · 올리는 중 · 실패해 다시 시도할 수 있는 것) — 화면이 닫히면 사라진다 */
  waiting(): number;
  redraw(): void;
  /** 저장이 끝나 뺀 파일이 지워지기 직전에 부른다: 뺀 사진의 [되돌리기]를 거둔다(지워진 파일을 되살리지 않게) */
  forgetRemoved(): void;
}

/**
 * 가리기 창에서 [글로 옮기기]를 고른 그림 상자(글쓰기 · 직접 쓰기 화면의 사진 칸 위): 몇 장인지와 글로 옮기는 길 —
 * AI 가 켜져 있으면 [자료로 만들기] 고리(href), 꺼져 있으면 본문에 직접 적으라는 한 줄.
 * reader 를 주면(글 만들기 화면 — 그 자리에서 읽기, screens/text-pic-call.ts) 고리 대신 그 안내 · 단추를 넣는다.
 */
export function textPicNote(n: number, o: { aiOff: boolean; href: string; onClear: () => void; reader?: { help: HTMLElement; button: HTMLElement } | null }): HTMLElement {
  const t = TEXT_PIC_TEXT;
  const reader = o.aiOff ? null : (o.reader ?? null);
  return h(
    'section',
    { class: 'adm-return-box', role: 'status', 'data-text-pics': String(n) },
    h('p', { class: 'adm-doc-pics__t' }, t.title(n)),
    reader ? reader.help : h('p', { class: 'adm-help' }, o.aiOff ? t.off : t.ai),
    h(
      'p',
      { class: 'adm-help' },
      reader ? reader.button : o.aiOff ? null : h('a', { class: 'adm-btn', href: o.href, 'data-text-pics-link': '' }, t.link),
      ' ',
      h('button', { type: 'button', class: 'adm-btn', 'data-text-pics-clear': '', onclick: o.onClear }, t.clear),
    ),
  );
}

let seq = 0;

const MASKED_HELP =
  '여러 장을 한 번에 고르면 한 장씩 차례로 가리기 화면이 열립니다. 자동 찾기가 얼굴에 스티커를 미리 놓으니, 빠진 얼굴과 이름을 더 가리고 확인한 뒤 올려 주세요. 가린 그림만 올라가고 원본은 이 기기를 떠나지 않습니다. ';
const UNCHECKED_BADGE = '가리기 안 거침';
const UNCHECKED_NOTE = '가리기를 거치지 않은 사진입니다. [빼기]로 빼고 [사진 고르기]로 다시 올려 주세요. 이대로는 확인 요청 · 공개할 수 없습니다.';
/** [바꾸기] 중에 [사진 고르기]를 부르면(서식 줄 [사진] 등) 알리는 글자 */
const PICK_LOCKED = '사진을 바꾸는 중입니다. 다 바뀐 뒤 다시 골라 주세요.';

type Item = PhotoItem;

export function photoManager(o: PhotosOptions): Photos {
  const masked = o.masked === true;
  const saved = new Map((o.initialChecks ?? []).map((c) => [c.url, c] as const));
  const undo = o.undo ?? createPhotoUndo<PhotoItem>();
  const items: Item[] = o.initial.map((img) => ({
    key: undo.keys.get(img.url) ?? `p${(seq += 1)}`,
    url: img.url,
    alt: img.alt,
    width: img.width,
    height: img.height,
    thumb: img.thumb,
    check: saved.get(img.url),
    status: 'ready',
    step: '',
    error: '',
    autoInsert: false,
  }));
  let running = false;
  let maskRunning = false;
  let pickInsert = false;
  /** 지금 올리는 묶음의 장 수(진행 표시용, 다 끝나면 0) */
  let batch = 0;

  const ready = () => items.filter((it) => it.status === 'ready' && it.url);
  const readyUrls = () => ready().map((it) => it.url!);
  const images = (): PostImage[] =>
    ready().map((it) => ({ url: it.url!, alt: it.alt.trim(), width: it.width, height: it.height, ...(it.thumb ? { thumb: it.thumb } : {}) }));
  const checks = (): PhotoCheck[] => ready().flatMap((it) => (it.check ? [photoCheck(it.url!, it.check)] : []));
  /** 가리기 모드에서 대표로 고를 수 있는 사진인가 */
  const coverable = (it: Item) => !masked || Boolean(it.check);

  const list = h('ul', { class: 'adm-photos', 'aria-label': '올린 사진' });
  const inputId = uid('photos');
  const input = h('input', { id: inputId, type: 'file', accept: 'image/*', multiple: true, class: 'adm-file-input', 'data-photo-input': '' });
  const pickLabel = h('label', { for: inputId, class: 'adm-btn adm-file-btn', 'data-photo-pick': '' }, '사진 고르기(여러 장)');
  const progress = h('p', { class: 'adm-help adm-photos__progress', role: 'status', 'aria-live': 'polite' });
  // [바꾸기]: 한 장만 고르는 따로 둔 입력 · 바꾼 뒤 알림 한 줄(다시 그려도 지워지지 않게 진행 표시와 따로)
  const swapInput = h('input', { type: 'file', accept: 'image/*', class: 'adm-file-input', tabindex: -1, 'aria-hidden': 'true', 'data-photo-swap-input': '' });
  const swapNote = h('p', { class: 'adm-help', role: 'status', 'aria-live': 'polite', 'data-photo-swap-note': '' });
  // 뺀 사진마다 한 줄 + [되돌리기](저장하거나 화면을 떠나기 전까지) — 휴대폰에서 [바꾸기] 옆 [빼기]를 잘못 누르면 가리기부터 다시 해야 했다
  const removedBox = h('div', { class: 'adm-undo adm-undo--photos', role: 'group', 'aria-label': '뺀 사진 되돌리기', hidden: true, 'data-photo-removed': '' });
  /** [바꾸기]를 누른 사진(파일 고르기 창이 열린 동안) */
  let swapTarget: Item | null = null;
  const el = h(
    'fieldset',
    { class: 'adm-fieldset', 'data-photos': '' },
    h('legend', {}, '사진'),
    h(
      'p',
      { class: 'adm-help', 'data-photos-help': masked ? 'masked' : '' },
      masked ? MASKED_HELP : '여러 장을 한 번에 고를 수 있습니다. 올릴 때 긴 변 1600px 로 줄이고 위치 정보 등은 지웁니다. ',
      '[본문에 넣기]를 누르면 본문 커서 자리에 "[이미지 번호]" 줄이 들어가 그 자리에 보입니다. 넣지 않은 사진은 본문 아래에 순서대로 붙습니다.',
    ),
    list,
    removedBox,
    pickLabel,
    input,
    swapInput,
    progress,
    swapNote,
  );

  /** 올라간 사진 목록이 바뀌는 일을 하고, 바뀌었으면 알린다. */
  const mutate = (fn: () => void) => {
    const before = readyUrls();
    fn();
    const after = readyUrls();
    o.onChange(before, after);
    draw();
  };

  input.addEventListener('change', () => {
    const picked = [...(input.files ?? [])];
    input.value = '';
    if (swapping()) return; // 바꾸는 중에는 막혀 있다(막히기 직전에 열린 고르기 창 등)
    const insert = pickInsert;
    pickInsert = false;
    addPicked(picked, insert, false, input);
  });

  /** 고른 파일을 칸에 더하고 가리기(가리기 모드 · mustMask) 또는 올리기를 시작한다 */
  function addPicked(picked: readonly File[], insert: boolean, mustMask: boolean, opener: HTMLElement | null, kindKnown: readonly boolean[] = []): void {
    const maskIt = masked || mustMask;
    for (const [n, file] of picked.entries()) {
      const item: Item = {
        key: `p${(seq += 1)}`,
        url: null,
        alt: '',
        status: maskIt ? 'masking' : 'working',
        step: maskIt ? '가리기 기다리는 중' : '기다리는 중',
        error: '',
        file,
        autoInsert: insert,
        ...(mustMask ? { mustMask: true } : {}),
        ...(kindKnown[n] ? { kindKnown: true } : {}),
      };
      if (!isImageFile(file)) {
        item.status = 'failed';
        item.error = '사진 파일이 아닙니다(JPG·PNG·WebP).';
        item.file = undefined;
      } else if (!maskIt) {
        try {
          item.local = URL.createObjectURL(file);
        } catch {
          // 썸네일만 못 볼 뿐
        }
      }
      items.push(item);
      if (item.status === 'working') batch += 1;
    }
    draw();
    if (maskIt) void maskAll(opener);
    else void run();
  }

  /** 가리기를 기다리는 사진을 차례로 가리기 화면에 연다(한 번에 한 장). 다 가린 장은 바로 올리기(run)로 넘긴다. */
  async function maskAll(opener: HTMLElement | null): Promise<void> {
    if (maskRunning) return;
    maskRunning = true;
    let last: Item | null = null;
    try {
      const { openMaskTool } = await import('./mask/tool');
      let index = 0;
      for (;;) {
        const item = items.find((it) => it.status === 'masking');
        if (!item || !item.file) break;
        index += 1;
        // 모두 몇 장: 이미 가린(건너뛴) 장 + 지금 장부터 남은 장
        const total = index - 1 + items.filter((it) => it.status === 'masking').length;
        item.step = '가리는 중';
        last = item;
        maskNow = { index, total };
        draw();
        const out = await openMaskTool(item.file, {
          ...(total > 1 ? { index, total } : {}),
          ...(o.detect !== undefined ? { detect: o.detect } : {}),
          notebook: o.notebook?.() === true,
          ...(o.onTextImage && !item.kindKnown ? { kindAsk: true } : {}),
          opener: opener && document.contains(opener) ? opener : list,
        });
        if (out.status === 'text') {
          // 글로 옮길 그림: 사진 칸에서 빼고 글쓰기 화면에 넘긴다(올리지 않음)
          const file = item.file;
          items.splice(items.indexOf(item), 1);
          draw();
          if (file instanceof File) o.onTextImage?.(file);
        } else if (out.status === 'done') {
          item.prepared = out.prepared;
          item.check = out.record;
          item.width = out.prepared.width;
          item.height = out.prepared.height;
          // 원본은 버린다(가린 그림만 남김) — 썸네일도 가린 그림
          item.file = undefined;
          try {
            item.local = URL.createObjectURL(out.prepared.blob);
          } catch {
            // 썸네일만 못 볼 뿐
          }
          item.status = 'working';
          item.step = '기다리는 중';
          batch += 1;
          draw();
          void run();
        } else if (out.status === 'error') {
          item.status = 'failed';
          item.error = out.message;
          draw();
        } else {
          // 건너뛰기 · 닫기: 이 장만 뺀다. 그만두기: 가리지 않은 장을 모두 뺀다
          const drop = out.status === 'stop' ? items.filter((it) => it.status === 'masking') : [item];
          for (const it of drop) items.splice(items.indexOf(it), 1);
          draw();
          o.onUnused?.(drop.flatMap((it) => (it.file instanceof File ? [it.file] : [])));
          if (out.status === 'stop') break;
        }
      }
    } catch (err) {
      // 가리기 화면을 받지 못함(연결 끊김 등): 기다리던 장을 실패로 — [다시 시도]가 다시 연다
      for (const it of items.filter((x) => x.status === 'masking')) {
        it.status = 'failed';
        it.error = err instanceof Error && err.message ? `가리기 화면을 열지 못했습니다. ${err.message}` : '가리기 화면을 열지 못했습니다.';
      }
    } finally {
      maskRunning = false;
      maskNow = null;
      draw();
      landFocus(last);
    }
  }
  /**
   * 가리기 창을 닫은 뒤 초점이 아무 데도 없으면 방금 가린 사진 칸으로, 뺐으면 [사진 고르기]로(PR 403 채점: 창을 연 단추가 다시 그리며 사라져 문서 처음부터 Tab 38~61번).
   * 올리는 동안에는 칸의 단추가 꺼져 있어 칸 자체에 둔다 — Enter 를 한 번 더 눌러도 아무 일이 없다.
   */
  function landFocus(item: Item | null): void {
    if (document.activeElement && document.activeElement !== document.body) return;
    const li = item && list.querySelector<HTMLElement>(`[data-key="${item.key}"]`);
    (li ?? input).focus({ preventScroll: true });
  }
  /** 지금 가리는 장(진행 표시용) */
  let maskNow: { index: number; total: number } | null = null;

  async function run(): Promise<void> {
    if (running) return;
    running = true;
    try {
      for (;;) {
        const item = items.find((it) => it.status === 'working');
        if (!item) break;
        try {
          if (!item.prepared) {
            item.step = '줄이는 중';
            draw();
            item.prepared = await resizeImage(item.file!);
          }
          if (masked && item.check && item.prepared.blob.size > AI_PHOTO_MAX_BYTES) {
            // 서버 AI 는 사진 한 장 2MB 까지만 읽는다(PR #157) — 가린 그림을 화질을 낮춰 다시 만든다
            item.step = '줄이는 중';
            draw();
            item.prepared = await fitBytes(item.prepared);
          }
          if (item.small === undefined) {
            // 작은 판(800px): 만들지 못해도 원본은 올린다
            item.small = await makeThumb(item.prepared).catch(() => null);
          }
          item.step = '올리는 중';
          draw();
          const up = await uploadPrepared(o.supabase, item.prepared, o.centerId(), 'posts', item.small);
          if (!items.includes(item)) continue; // 올리는 사이에 뺐다
          o.onFresh(up.url);
          if (up.thumb) o.onFresh(up.thumb);
          mutate(() => {
            item.url = up.url;
            item.thumb = up.thumb;
            item.width = up.width;
            item.height = up.height;
            item.status = 'ready';
            item.step = '';
            item.prepared = undefined;
            item.small = undefined;
            item.file = undefined;
          });
          if (item.autoInsert) {
            item.autoInsert = false;
            o.onInsert(ready().indexOf(item) + 1);
          }
        } catch (err) {
          item.status = 'failed';
          item.error = err instanceof Error ? err.message : String(err);
          draw();
        }
      }
    } finally {
      running = false;
      draw();
    }
  }

  function retry(item: Item): void {
    if (!item.file && !item.prepared) return;
    // 가리기 모드에서 가리기 전에 멈춘 장: 가리기 화면을 다시 연다
    if ((masked || item.mustMask) && !item.prepared) {
      item.status = 'masking';
      item.step = '가리기 기다리는 중';
      item.error = '';
      draw();
      void maskAll(list.querySelector<HTMLElement>(`[data-key="${item.key}"] [data-retry]`));
      return;
    }
    item.status = 'working';
    item.step = '기다리는 중';
    item.error = '';
    batch += 1;
    draw();
    void run();
  }

  function forgetRemoved(): void {
    for (const g of undo.gone) if (g.item.local) URL.revokeObjectURL(g.item.local);
    undo.gone.length = 0;
    undo.order = [];
    drawRemoved();
  }

  const keepOrder = () => {
    undo.order = syncOrder(undo.order, items.map((it) => it.key), undo.gone.map((g) => g.key));
  };

  function drawRemoved(): void {
    removedBox.hidden = undo.gone.length === 0;
    const names = goneNames(undo, ready().map((it) => it.key));
    removedBox.replaceChildren(
      ...undo.gone.map((g, i) => {
        const id = uid('removed');
        const thumb = g.item.local ?? g.item.thumb ?? g.url;
        return h(
          'div',
          { class: 'adm-undo__row', 'data-photo-gone': g.key },
          h('img', { class: 'adm-thumb adm-thumb--small', src: thumb, alt: '', width: 48, height: 36 }),
          h('p', { class: 'adm-undo__text', id, 'data-photo-removed-text': '' }, `${names[i].name}을 뺐습니다.${names[i].alt ? ` (${names[i].alt})` : ''}`),
          h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'aria-label': undo.gone.length > 1 ? `${names[i].name} 되돌리기` : '되돌리기', 'aria-describedby': id, 'data-photo-undo': '', onclick: () => restore(g.key) }, '되돌리기'),
        );
      }),
      ...(undo.gone.length ? [h('p', { class: 'adm-help', 'data-photo-removed-help': '' }, '글을 저장하거나 이 화면을 떠나면 되돌릴 수 없습니다.')] : []),
    );
  }

  function remove(item: Item): void {
    const n = ready().indexOf(item) + 1;
    const cover = Boolean(item.url && o.cover() === item.url);
    const before = o.body?.get() ?? '';
    const urlsBefore = readyUrls();
    keepOrder();
    mutate(() => {
      items.splice(items.indexOf(item), 1);
      if (cover) o.setCover(null);
    });
    // 다 올라간 사진만 되돌린다(실패한 칸은 되살릴 그림이 없다)
    if (item.status !== 'ready' || n < 1) {
      if (item.local) URL.revokeObjectURL(item.local);
      return;
    }
    undo.gone.push({ key: item.key, item, url: item.url!, cover, before, after: o.body?.get() ?? '', urlsBefore, urlsAfter: readyUrls() });
    drawRemoved();
    removedBox.querySelector<HTMLElement>(`[data-photo-gone="${item.key}"] [data-photo-undo]`)?.focus();
  }

  /** [되돌리기]: 뺀 자리에 다시 넣고, 대표 · 본문의 [이미지 N] 자리도 그대로 되살린다(그 사이 본문을 고쳤으면 본문은 번호만 맞춘다). 다른 뺀 사진은 그대로 남는다 */
  function restore(key: string): void {
    const k = undo.gone.findIndex((g) => g.key === key);
    if (k < 0) return;
    const { item, cover } = undo.gone[k];
    keepOrder();
    const text = restoreBody(undo.gone, k, o.body?.get() ?? '', readyUrls());
    mutate(() => {
      items.splice(placeOf(undo.order, items.map((it) => it.key), key), 0, item);
      if (cover && !o.cover()) o.setCover(item.url);
    });
    if (text !== null && o.body && o.body.get() !== text) {
      o.body.set(text);
      o.onChange(readyUrls(), readyUrls());
    }
    drawRemoved();
    const li = list.querySelector<HTMLElement>(`[data-key="${item.key}"]`);
    li?.querySelector<HTMLElement>('[data-remove]')?.focus();
  }

  function move(item: Item, dir: -1 | 1): void {
    const i = items.indexOf(item);
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    mutate(() => {
      [items[i], items[j]] = [items[j], items[i]];
    });
  }

  swapInput.addEventListener('change', () => {
    const file = swapInput.files?.[0];
    swapInput.value = '';
    const item = swapTarget;
    swapTarget = null;
    if (file && item && items.includes(item)) void swap(item, file);
  });

  const swapButton = (item: Item) => list.querySelector<HTMLElement>(`[data-key="${item.key}"] [data-swap]`);
  /** 바꾼 뒤(또는 그만둔 뒤) 초점은 그 사진 칸의 [바꾸기]로 */
  const focusSwap = (item: Item) => {
    const li = list.querySelector<HTMLElement>(`[data-key="${item.key}"]`);
    (li?.querySelector<HTMLElement>('[data-swap]:not(:disabled)') ?? li?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus();
  };

  /**
   * [바꾸기]: 한 장을 [사진 고르기]와 같은 길로 올리고(가리기 모드면 같은 가리기 화면 — 확인한 가린 그림만) 그 칸의 파일만 바꾼다.
   * 가리기 화면을 닫거나(확인 없이) 줄이기 · 올리기에 실패하면 아무것도 바꾸지 않는다(옛 사진 그대로).
   */
  async function swap(item: Item, file: File): Promise<void> {
    item.swapError = '';
    swapNote.textContent = '';
    if (!isImageFile(file)) {
      item.swapError = '사진 파일이 아닙니다(JPG·PNG·WebP).';
      draw();
      focusSwap(item);
      return;
    }
    try {
      let prepared: Prepared;
      let check: MaskRecord | undefined;
      if (masked) {
        item.swap = '가리는 중';
        draw();
        const { openMaskTool } = await import('./mask/tool');
        const out = await openMaskTool(file, {
          ...(o.detect !== undefined ? { detect: o.detect } : {}),
          notebook: o.notebook?.() === true,
          opener: swapButton(item) ?? list,
        });
        if (out.status !== 'done') {
          if (out.status === 'error') item.swapError = out.message;
          return;
        }
        // 원본 파일은 여기서 끝(가린 그림만 올린다)
        prepared = out.prepared;
        check = out.record;
        if (prepared.blob.size > AI_PHOTO_MAX_BYTES) {
          item.swap = '줄이는 중';
          draw();
          prepared = await fitBytes(prepared);
        }
      } else {
        item.swap = '줄이는 중';
        draw();
        prepared = await resizeImage(file);
      }
      const small = await makeThumb(prepared).catch(() => null);
      item.swap = '올리는 중';
      draw();
      const up = await uploadPrepared(o.supabase, prepared, o.centerId(), 'posts', small);
      o.onFresh(up.url);
      if (up.thumb) o.onFresh(up.thumb);
      if (!items.includes(item) || !item.url) return; // 올리는 사이에 뺐다 — 새 파일은 저장 때 정리(fresh)
      const oldUrl = item.url;
      const before = swapRefs(readyUrls(), oldUrl, up.url);
      const next = swapImage({ url: oldUrl, alt: item.alt, thumb: item.thumb, width: item.width, height: item.height }, up);
      item.url = next.url;
      item.thumb = next.thumb;
      item.width = next.width;
      item.height = next.height;
      item.check = check;
      if (item.local) URL.revokeObjectURL(item.local);
      try {
        item.local = URL.createObjectURL(prepared.blob);
      } catch {
        item.local = undefined;
      }
      const cover = o.cover();
      const nextCover = swapCover(cover, oldUrl, up.url);
      if (nextCover !== cover) o.setCover(nextCover);
      o.onChange(before, readyUrls());
      swapNote.textContent = `${ready().indexOf(item) + 1}번 사진을 바꿨습니다. 저장하면 반영됩니다.`;
    } catch (err) {
      item.swapError = err instanceof Error && err.message ? err.message : String(err);
    } finally {
      item.swap = undefined;
      if (swapNote.textContent === PICK_LOCKED) swapNote.textContent = '';
      draw();
      focusSwap(item);
    }
  }

  /** 단추 수(data-count) — 여섯이면 휴대폰에서 두 칸 줄로 놓는다(하나만 외따로 줄바꿈되지 않게, AdminLayout .adm-photo__actions) */
  const counted = (el: HTMLElement) => {
    el.dataset.count = String(el.children.length);
    return el;
  };
  const busy = () => items.some((it) => it.status === 'working' || it.status === 'masking' || Boolean(it.swap));
  /** [바꾸기]가 진행 중인가(그동안 [사진 고르기]를 막는다 — 보통 올리기 중에는 더 골라 줄 세울 수 있다) */
  const swapping = () => items.some((it) => Boolean(it.swap));
  let pickLocked = false;

  function draw(): void {
    const readyList = ready();
    for (const it of readyList) undo.keys.set(it.url!, it.key);
    const cover = o.cover();
    // 다시 그려도 누르던 버튼·입력 칸에 포커스를 둔다(키보드·화면 읽기 사용자가 자리를 잃지 않게).
    const active = document.activeElement instanceof HTMLElement && list.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = active?.closest<HTMLElement>('[data-key]')?.dataset.key;
    const focusAttr = active ? ['data-insert', 'data-cover', 'data-retry', 'data-swap', 'data-remove', 'data-alt', 'data-move'].find((a) => active.hasAttribute(a)) : undefined;
    const focusMove = active?.getAttribute('data-move');
    // [사진 고르기]: 바꾸는 동안 입력을 막는다(막힌 입력의 이름표는 눌러도 창이 열리지 않는다). 끝나면 원래대로.
    // 바뀔 때만 건드린다 — 고칠 수 없는 글(posts.ts plan.locked)이 막아 둔 입력을 다시 그리기가 풀지 않게
    const locked = swapping();
    if (locked !== pickLocked) {
      pickLocked = locked;
      input.disabled = locked;
      if (locked) pickLabel.setAttribute('aria-disabled', 'true');
      else pickLabel.removeAttribute('aria-disabled');
    }
    list.replaceChildren(
      ...items.map((item, i) => {
        const n = readyList.indexOf(item) + 1;
        const label = n > 0 ? `${n}번 사진` : `${i + 1}번째 칸 사진`;
        const altId = uid('alt');
        const isCover = item.url !== null && item.url === cover;
        const thumb = item.local ?? item.thumb ?? item.url;
        // 가리기 모드: 기록 배지(얼굴 3 · 이름 1 가림 / 가린 곳 없음 — 올린 관리자 확인 / 가리기 안 거침)
        const fromWhub = Boolean(item.url && o.whub?.(item.url));
        const checkState = !masked || item.status !== 'ready' ? null : item.check ? (item.check.none ? 'none' : 'masked') : fromWhub ? 'whub' : 'missing';
        const state =
          item.status === 'working' || item.status === 'masking'
            ? h('p', { class: 'adm-photo__state' }, `${item.step}…`)
            : item.status === 'failed'
              ? h('p', { class: 'adm-photo__state adm-photo__state--error' }, `실패: ${item.error}`)
              : item.swap
                ? h('p', { class: 'adm-photo__state', 'data-swap-state': '' }, `바꾸기: ${item.swap}…`)
                : item.swapError
                  ? h('p', { class: 'adm-photo__state adm-photo__state--error', 'data-swap-state': 'error' }, `바꾸지 못했습니다(지금 사진 그대로): ${item.swapError}`)
                  : null;
        const alt = h('input', { id: altId, type: 'text', class: 'adm-input', value: item.alt, maxlength: 200, 'data-alt': '' });
        alt.addEventListener('input', () => {
          item.alt = alt.value;
          o.onChange(readyUrls(), readyUrls());
        });
        return h(
          'li',
          { class: `adm-photo${isCover ? ' adm-photo--cover' : ''}`, tabindex: -1, 'data-key': item.key, 'data-status': item.status, ...(checkState ? { 'data-photo-check': checkState } : {}) },
          h(
            'div',
            { class: 'adm-photo__head' },
            thumb ? h('img', { class: 'adm-thumb', src: thumb, alt: '', width: 96, height: 72 }) : h('span', { class: 'adm-thumb' }),
            h(
              'div',
              { class: 'adm-photo__info' },
              h('p', { class: 'adm-photo__name' }, n > 0 ? `[이미지 ${n}]` : '올리기 전', isCover ? h('span', { class: 'adm-badge adm-badge--on' }, '대표') : null),
              checkState
                ? h(
                    'p',
                    { class: `adm-photo__check adm-photo__check--${checkState}`, 'data-photo-badge': checkState },
                    item.check ? (item.check.none ? NONE_BADGE : badgeText(item.check)) : fromWhub ? WHUB_BADGE : UNCHECKED_BADGE,
                  )
                : null,
              checkState === 'missing' ? h('p', { class: 'adm-photo__state adm-photo__state--error' }, UNCHECKED_NOTE) : null,
              state,
            ),
          ),
          item.status === 'ready'
            ? h('div', { class: 'adm-field' }, h('label', { for: altId }, `${label} 설명`), alt)
            : null,
          counted(h(
            'div',
            { class: 'adm-form__actions adm-photo__actions' },
            item.status === 'ready'
              ? h('button', { type: 'button', class: 'adm-btn', 'data-insert': '', onclick: () => o.onInsert(n) }, '본문에 넣기')
              : null,
            item.status === 'ready' && (coverable(item) || fromWhub || isCover)
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'adm-btn',
                    'aria-pressed': String(isCover),
                    'data-cover': '',
                    onclick: () => {
                      o.setCover(isCover ? null : item.url);
                      draw();
                    },
                  },
                  isCover ? '대표 해제' : '대표로',
                )
              : null,
            item.status === 'failed' && (item.file || item.prepared)
              ? h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-retry': '', onclick: () => retry(item) }, '다시 시도')
              : null,
            h('button', { type: 'button', class: 'adm-btn', 'aria-label': `${label} 위로`, 'data-move': '-1', disabled: i === 0, onclick: () => move(item, -1) }, '위로'),
            h('button', { type: 'button', class: 'adm-btn', 'aria-label': `${label} 아래로`, 'data-move': '1', disabled: i === items.length - 1, onclick: () => move(item, 1) }, '아래로'),
            item.status === 'ready'
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'adm-btn',
                    'aria-label': `${label} 바꾸기`,
                    'data-swap': '',
                    // 올리는 중 · 가리는 중에는 못 누른다(가리기 화면은 한 번에 하나)
                    disabled: busy(),
                    onclick: () => {
                      swapTarget = item;
                      swapInput.click();
                    },
                  },
                  '바꾸기',
                )
              : null,
            h('button', { type: 'button', class: 'adm-btn', 'aria-label': `${label} 빼기`, 'data-remove': '', disabled: item.status === 'working' || Boolean(item.swap), onclick: () => remove(item) }, '빼기'),
          )),
        );
      }),
    );
    if (focusKey && active?.matches('[data-key]')) {
      list.querySelector<HTMLElement>(`[data-key="${focusKey}"]`)?.focus({ preventScroll: true });
    } else if (focusKey && focusAttr) {
      const li = list.querySelector<HTMLElement>(`[data-key="${focusKey}"]`);
      const sel = focusAttr === 'data-move' ? `[data-move="${focusMove}"]` : `[${focusAttr}]`;
      const target = li?.querySelector<HTMLElement>(`${sel}:not(:disabled)`) ?? li?.querySelector<HTMLElement>('button:not(:disabled)');
      target?.focus({ preventScroll: true });
    }
    const working = items.filter((it) => it.status === 'working').length;
    const failed = items.filter((it) => it.status === 'failed').length;
    if (!working) batch = 0;
    progress.textContent = maskNow
      ? `사진 가리는 중… ${maskNow.total}장 중 ${maskNow.index}번째${working ? ` · 올리는 중 ${working}장` : ''}`
      : working
      ? `사진 올리는 중… ${batch}장 중 ${batch - working}장 끝남`
      : failed
        ? `${failed}장을 올리지 못했습니다. [다시 시도]를 누르거나 [빼기]로 지우세요.`
        : items.length
          ? `사진 ${readyList.length}장`
          : '';
  }

  draw();
  drawRemoved();

  return {
    el,
    images,
    checks,
    focusItem(n) {
      const item = ready()[n - 1];
      const li = item ? list.querySelector<HTMLElement>(`[data-key="${item.key}"]`) : null;
      if (!li) return null;
      return li.querySelector<HTMLElement>('[data-remove]') ?? li;
    },
    pick(insert) {
      if (swapping()) {
        swapNote.textContent = PICK_LOCKED;
        return;
      }
      pickInsert = insert;
      input.click();
    },
    addFiles(files, opt) {
      if (swapping()) {
        swapNote.textContent = PICK_LOCKED;
        return;
      }
      addPicked(files, false, opt.mask, null, opt.kindKnown);
    },
    busy,
    waiting: () => items.filter((it) => it.status !== 'ready' && Boolean(it.file || it.prepared)).length,
    redraw: draw,
    forgetRemoved,
  };
}

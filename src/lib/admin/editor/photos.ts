/**
 * 글쓰기의 "사진" 칸 — 여러 장 고르기 · 순서 바꾸기 · 빼기 · 대표 이미지 고르기 · 장마다 설명(alt) · 진행 표시 · 실패 시 다시 시도.
 * 사진은 고르는 즉시 한 장씩 차례로 줄여(media.ts: 긴 변 1600px WebP, 메타데이터 없음) media 보관함에 올린다.
 * 휴대폰 메모리를 아끼려고 한 번에 한 장만 줄인다. 한 장이 실패해도 나머지는 계속 올리고, 실패한 장은 [다시 시도].
 * 본문에 넣은 사진은 본문의 "[이미지 N]" 줄로 그 자리에 보이고, 넣지 않은 사진은 본문 아래에 순서대로 붙는다(post-body.ts).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PostImage } from '../../posts';
import { h, uid } from '../dom';
import { isImageFile, resizeImage, uploadPrepared, type Prepared } from '../media';

interface Item {
  key: string;
  url: string | null;
  alt: string;
  width?: number;
  height?: number;
  status: 'ready' | 'working' | 'failed';
  step: string;
  error: string;
  file?: File;
  prepared?: Prepared;
  /** 고르는 중에 보이는 썸네일(기기 안 주소) */
  local?: string;
  /** 다 올리면 본문 커서 자리에 넣는다(서식 줄의 [사진] 버튼으로 고른 경우) */
  autoInsert: boolean;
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
}

export interface Photos {
  el: HTMLElement;
  images(): PostImage[];
  /** 파일 고르기 창을 연다. insert 면 다 올린 뒤 본문 커서 자리에 넣는다. */
  pick(insert: boolean): void;
  busy(): boolean;
  redraw(): void;
}

let seq = 0;

export function photoManager(o: PhotosOptions): Photos {
  const items: Item[] = o.initial.map((img) => ({
    key: `p${(seq += 1)}`,
    url: img.url,
    alt: img.alt,
    width: img.width,
    height: img.height,
    status: 'ready',
    step: '',
    error: '',
    autoInsert: false,
  }));
  let running = false;
  let pickInsert = false;
  /** 지금 올리는 묶음의 장 수(진행 표시용, 다 끝나면 0) */
  let batch = 0;

  const ready = () => items.filter((it) => it.status === 'ready' && it.url);
  const readyUrls = () => ready().map((it) => it.url!);
  const images = (): PostImage[] => ready().map((it) => ({ url: it.url!, alt: it.alt.trim(), width: it.width, height: it.height }));

  const list = h('ul', { class: 'adm-photos', 'aria-label': '올린 사진' });
  const inputId = uid('photos');
  const input = h('input', { id: inputId, type: 'file', accept: 'image/*', multiple: true, class: 'adm-file-input', 'data-photo-input': '' });
  const progress = h('p', { class: 'adm-help adm-photos__progress', role: 'status', 'aria-live': 'polite' });
  const el = h(
    'fieldset',
    { class: 'adm-fieldset', 'data-photos': '' },
    h('legend', {}, '사진'),
    h(
      'p',
      { class: 'adm-help' },
      '여러 장을 한 번에 고를 수 있습니다. 올릴 때 긴 변 1600px 로 줄이고 위치 정보 등은 지웁니다. ',
      '[본문에 넣기]를 누르면 본문 커서 자리에 "[이미지 번호]" 줄이 들어가 그 자리에 보입니다. 넣지 않은 사진은 본문 아래에 순서대로 붙습니다.',
    ),
    list,
    h('label', { for: inputId, class: 'adm-btn adm-file-btn' }, '사진 고르기(여러 장)'),
    input,
    progress,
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
    const insert = pickInsert;
    pickInsert = false;
    for (const file of picked) {
      const item: Item = { key: `p${(seq += 1)}`, url: null, alt: '', status: 'working', step: '기다리는 중', error: '', file, autoInsert: insert };
      if (!isImageFile(file)) {
        item.status = 'failed';
        item.error = '사진 파일이 아닙니다(JPG·PNG·WebP).';
        item.file = undefined;
      } else {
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
    void run();
  });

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
          item.step = '올리는 중';
          draw();
          const up = await uploadPrepared(o.supabase, item.prepared, o.centerId(), 'posts');
          if (!items.includes(item)) continue; // 올리는 사이에 뺐다
          o.onFresh(up.url);
          mutate(() => {
            item.url = up.url;
            item.width = up.width;
            item.height = up.height;
            item.status = 'ready';
            item.step = '';
            item.prepared = undefined;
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
    item.status = 'working';
    item.step = '기다리는 중';
    item.error = '';
    batch += 1;
    draw();
    void run();
  }

  function remove(item: Item): void {
    mutate(() => {
      items.splice(items.indexOf(item), 1);
      if (item.url && o.cover() === item.url) o.setCover(null);
    });
    if (item.local) URL.revokeObjectURL(item.local);
  }

  function move(item: Item, dir: -1 | 1): void {
    const i = items.indexOf(item);
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    mutate(() => {
      [items[i], items[j]] = [items[j], items[i]];
    });
  }

  function draw(): void {
    const readyList = ready();
    const cover = o.cover();
    // 다시 그려도 누르던 버튼·입력 칸에 포커스를 둔다(키보드·화면 읽기 사용자가 자리를 잃지 않게).
    const active = document.activeElement instanceof HTMLElement && list.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = active?.closest<HTMLElement>('[data-key]')?.dataset.key;
    const focusAttr = active ? ['data-insert', 'data-cover', 'data-retry', 'data-remove', 'data-alt', 'data-move'].find((a) => active.hasAttribute(a)) : undefined;
    const focusMove = active?.getAttribute('data-move');
    list.replaceChildren(
      ...items.map((item, i) => {
        const n = readyList.indexOf(item) + 1;
        const label = n > 0 ? `${n}번 사진` : `${i + 1}번째 칸 사진`;
        const altId = uid('alt');
        const isCover = item.url !== null && item.url === cover;
        const thumb = item.local ?? item.url;
        const state =
          item.status === 'working'
            ? h('p', { class: 'adm-photo__state' }, `${item.step}…`)
            : item.status === 'failed'
              ? h('p', { class: 'adm-photo__state adm-photo__state--error' }, `실패: ${item.error}`)
              : null;
        const alt = h('input', { id: altId, type: 'text', class: 'adm-input', value: item.alt, maxlength: 200, 'data-alt': '' });
        alt.addEventListener('input', () => {
          item.alt = alt.value;
          o.onChange(readyUrls(), readyUrls());
        });
        return h(
          'li',
          { class: `adm-photo${isCover ? ' adm-photo--cover' : ''}`, 'data-key': item.key, 'data-status': item.status },
          h(
            'div',
            { class: 'adm-photo__head' },
            thumb ? h('img', { class: 'adm-thumb', src: thumb, alt: '', width: 96, height: 72 }) : h('span', { class: 'adm-thumb' }),
            h(
              'div',
              { class: 'adm-photo__info' },
              h('p', { class: 'adm-photo__name' }, n > 0 ? `[이미지 ${n}]` : '올리기 전', isCover ? h('span', { class: 'adm-badge adm-badge--on' }, '대표') : null),
              state,
            ),
          ),
          item.status === 'ready'
            ? h('div', { class: 'adm-field' }, h('label', { for: altId }, `${label} 설명`), alt)
            : null,
          h(
            'div',
            { class: 'adm-form__actions' },
            item.status === 'ready'
              ? h('button', { type: 'button', class: 'adm-btn', 'data-insert': '', onclick: () => o.onInsert(n) }, '본문에 넣기')
              : null,
            item.status === 'ready'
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
            h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': `${label} 앞으로`, 'data-move': '-1', disabled: i === 0, onclick: () => move(item, -1) }, '↑'),
            h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': `${label} 뒤로`, 'data-move': '1', disabled: i === items.length - 1, onclick: () => move(item, 1) }, '↓'),
            h('button', { type: 'button', class: 'adm-btn', 'data-remove': '', disabled: item.status === 'working', onclick: () => remove(item) }, '빼기'),
          ),
        );
      }),
    );
    if (focusKey && focusAttr) {
      const li = list.querySelector<HTMLElement>(`[data-key="${focusKey}"]`);
      const sel = focusAttr === 'data-move' ? `[data-move="${focusMove}"]` : `[${focusAttr}]`;
      const target = li?.querySelector<HTMLElement>(`${sel}:not(:disabled)`) ?? li?.querySelector<HTMLElement>('button:not(:disabled)');
      target?.focus({ preventScroll: true });
    }
    const working = items.filter((it) => it.status === 'working').length;
    const failed = items.filter((it) => it.status === 'failed').length;
    if (!working) batch = 0;
    progress.textContent = working
      ? `사진 올리는 중… ${batch}장 중 ${batch - working}장 끝남`
      : failed
        ? `${failed}장을 올리지 못했습니다. [다시 시도]를 누르거나 [빼기]로 지우세요.`
        : items.length
          ? `사진 ${readyList.length}장`
          : '';
  }

  draw();

  return {
    el,
    images,
    pick(insert) {
      pickInsert = insert;
      input.click();
    },
    busy: () => items.some((it) => it.status === 'working'),
    redraw: draw,
  };
}

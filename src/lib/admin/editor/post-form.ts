/**
 * 글쓰기 화면(screens/posts.ts)과 글 만들기 화면(screens/write.ts)이 함께 쓰는 조각 — 같은 일을 두 곳에 복사하지 않게(2026-12-07, 채점 J9 · W8).
 *   - field(): 이름 + 입력 칸 + 도움말
 *   - showError() · setBusy(): 버튼 줄 위 오류 문구 · 걸린 칸 표시(aria-invalid) · 초점, 버튼 잠금
 *   - postPayload(): 서버에 보내는 글 값(새 글 insert · 고치기 update 같은 칸)
 *   - cleanupMedia(): 저장 뒤 글에서 빠진 옛 파일 · 저장하지 않은 새 파일 정리(공개된 적이 있는 글도 바로 지움 — review.ts mediaToRemove)
 *   - autoStore(): 기기 보관 때(화면이 가려질 때 · 창을 닫을 때 · 로그아웃 직전) + 보관하지 못했을 때 창 닫기 경고, 해제
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { h } from '../dom';
import { revealBox, scrollIntoBand, showFieldErrors } from '../field-error';
import { removeMedia } from '../media';
import { draftsStopped } from './draft';
import { MEDIA_DROP_TEXT, mediaToRemove, type MediaSet } from '../review';
import type { PostFile, PostImage, PostType } from '../../posts';

/**
 * required: true = (필수), false = (선택), 없음 = 표시 없음(검사로 정해지지 않는 칸 — 고르는 칸이 늘 값을 갖는 경우 등).
 * 표시 모양은 하나(총괄 결정 D3): 이름표 뒤 작은 회색 adm-req.
 */
export function field(label: string, id: string, control: HTMLElement, help: string | null, required?: boolean): HTMLElement {
  return h(
    'div',
    { class: 'adm-field' },
    h('label', { for: id }, label, required === undefined ? null : h('span', { class: 'adm-req' }, required ? ' (필수)' : ' (선택)')),
    control,
    help ? h('p', { class: 'adm-help' }, help) : null,
  );
}

/** 버튼(data-action) 잠금 · 풀기 */
export function setBusy(scope: ParentNode, busy: boolean): void {
  for (const b of scope.querySelectorAll<HTMLButtonElement>('[data-action]')) b.disabled = busy;
}

/** 저장하는 동안 자동 보관 줄에 보이는 말 */
export const SAVING_TEXT = '서버에 저장하는 중입니다. 끝날 때까지 칸을 잠급니다.';
/**
 * 저장하는 동안 쓰는 칸을 잠근다(inert) · 푼다. 느린 통신에서 저장이 도는 사이 고친 글자가 저장이 끝나며 앞 값으로 덮여 사라지던 것(나쁜 통신 걷기 2026-12-26).
 * 단추 줄 · 자동 보관 줄 · 오류 상자는 잠그지 않는다(읽어 주기 · 상태 알림).
 */
export function holdFields(scope: HTMLElement, on: boolean): void {
  const line = scope.querySelector<HTMLElement>('[data-autosave]');
  if (!on) {
    for (const el of scope.querySelectorAll<HTMLElement>('[data-held]')) {
      el.inert = false;
      delete el.dataset.held;
    }
    if (line?.textContent === SAVING_TEXT) line.textContent = line.dataset.before ?? '';
    return;
  }
  const KEEP = '[data-post-actions], [data-autosave], [data-post-error]';
  const lock = (box: Element): void => {
    for (const el of box.children) {
      if (!(el instanceof HTMLElement) || el.matches(KEEP) || el.inert) continue;
      if (el.querySelector(KEEP)) lock(el);
      else {
        el.inert = true;
        el.dataset.held = '';
      }
    }
  };
  lock(scope);
  if (line && line.textContent !== SAVING_TEXT) {
    line.dataset.before = line.textContent ?? '';
    line.textContent = SAVING_TEXT;
  }
}

/**
 * 오류 문구를 버튼 줄 위 상자에 보이고, 걸린 칸이 있으면 그 칸 바로 아래에도 같은 글(aria-invalid · aria-describedby — 고치면 사라짐) 후 초점.
 * 아래 고정 버튼 줄에 가리지 않게 칸과 칸 아래 글을(칸이 없으면 상자를) 화면 안으로(../field-error.ts, 총괄 결정 2026-12-15).
 * fields: 칸 오류가 여럿이면 [칸, 글] 목록(한 번에 모두 — 첫 칸으로 초점). 주면 focus · message 대신 쓴다.
 * 상자 글이 칸 글 하나와 같으면 상자는 숨기고(칸 글만), 칸을 고치면 상자에서 그 칸 글을 뺀다(PR #149 후속).
 * 반 목록(학급개설안내) 칸은 반 묶음이 칸마다 그린 글(editor/classes.ts)을 그대로 쓴다.
 */
export function showError(box: HTMLElement | null, message: string, focus?: HTMLElement | null, fields?: [HTMLElement | null | undefined, string][]): void {
  if (box) {
    box.textContent = message;
    box.hidden = false;
  }
  const list = fields ?? (focus ? [[focus, message] as [HTMLElement, string]] : []);
  if (showFieldErrors(list, { box })) return;
  if (focus) {
    // 입력 칸이 아닌 곳(단추 등): 초점만
    focus.focus({ preventScroll: true });
    scrollIntoBand(focus);
  } else revealBox(box);
}

export interface PostValues {
  type: PostType;
  center_id: string | null;
  category: string | null;
  title: string;
  summary: string;
  body: string;
  cover: string | null;
  images: PostImage[];
  files: PostFile[];
  pinned: boolean;
  /** 동의 확인 칸 값(needsConsent 가 거짓이면 false 로 보낸다) */
  consent: boolean;
  needsConsent: boolean;
  status: string;
  template_data: Record<string, unknown> | null;
}

/** 서버에 보내는 글 값. 틀(template)은 새 글에서만 따로 붙인다(트리거 posts_template_lock). */
export function postPayload(v: PostValues): Record<string, unknown> {
  return {
    type: v.type,
    center_id: v.center_id,
    category: v.category || null,
    title: v.title.trim(),
    summary: v.summary.trim() || null,
    body: v.body.replace(/\s+$/, ''),
    cover_url: v.cover,
    images: v.images,
    attachments: v.files,
    pinned: v.pinned,
    consent_confirmed: v.needsConsent ? v.consent : false,
    status: v.status,
    template_data: v.template_data,
  };
}

export { mediaToRemove, type MediaSet } from '../review';

/**
 * 공개된 적이 있는 글에서 저장된 파일을 [빼기]했을 때 그 칸 아래 한 줄(MEDIA_DROP_TEXT). 칸마다 하나(사진 · 대표 이미지 · 첨부).
 * originalOf: 서버에 저장된 값(저장 뒤 바뀌므로 함수). update(지금 칸 값, 공개된 적 있음): 저장하면 실제로 지워질 옛 파일(mediaToRemove 와 같은 판단)이 그 칸에 있을 때만 보인다 — 되돌리면 다시 숨김.
 */
export function dropNotes(originalOf: () => MediaSet): { photos: HTMLElement; cover: HTMLElement; files: HTMLElement; update: (now: MediaSet, once: boolean) => void } {
  const note = (kind: string) => h('p', { class: 'adm-help', role: 'status', 'data-media-drop': kind, hidden: true }, MEDIA_DROP_TEXT);
  const el = { photos: note('photos'), cover: note('cover'), files: note('files') };
  const update = (now: MediaSet, once: boolean) => {
    const original = originalOf();
    const gone = new Set(once ? mediaToRemove(original, now, []) : []);
    el.photos.hidden = !original.images.some((i) => gone.has(i.url));
    el.cover.hidden = !(original.cover && gone.has(original.cover) && !original.images.some((i) => i.url === original.cover));
    el.files.hidden = !original.files.some((f) => gone.has(f.url));
  };
  return { ...el, update };
}

/** 저장 뒤: mediaToRemove 의 파일을 보관함에서 지운다(실패해도 저장은 끝났다) */
export async function cleanupMedia(supabase: SupabaseClient, original: MediaSet, kept: MediaSet, fresh: Iterable<string>): Promise<void> {
  for (const url of mediaToRemove(original, kept, fresh)) await removeMedia(supabase, url);
}

/** 로그아웃 직전에 화면이 쓰던 내용을 보관하게 하는 신호(boot.ts logout 이 보낸다 — 건수를 세기 전에) */
export const FLUSH_EVENT = 'weiz:draft-flush';

/**
 * 기기 보관 때: 화면이 가려질 때(전화 · 앱 전환) · 창을 닫을 때 · 로그아웃 직전 store() 를 부른다.
 * 창을 닫을 때 unsaved() 가 참이면(고친 내용이 있는데 기기에 보관하지 못함 — 사생활 보호 모드 등) 브라우저 경고를 띄운다(docs/08 임시저장).
 * 로그아웃 중(보관본을 지운 뒤)에는 경고하지 않는다. 돌려주는 함수로 모두 해제한다.
 */
export function autoStore(store: () => void, unsaved: () => boolean): () => void {
  const onHide = () => {
    if (document.visibilityState === 'hidden') store();
  };
  const onPageHide = () => store();
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    store();
    if (unsaved() && !draftsStopped()) e.preventDefault();
  };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener(FLUSH_EVENT, onPageHide);
  return () => {
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('beforeunload', onBeforeUnload);
    window.removeEventListener(FLUSH_EVENT, onPageHide);
  };
}

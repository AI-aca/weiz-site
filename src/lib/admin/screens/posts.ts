/**
 * 글 관리(공지사항 · 센터 이야기 · 입시정보) — 원장님 결정(2026-11-30), docs/08 "글".
 *
 * - 목록: 분류·상태로 거르기. 카드마다 발행(공개 중)/임시저장(비공개) 표시와 대표 이미지, 이 기기에 저장 안 한 글 표시.
 * - 글쓰기(주소 #new, #edit-번호): 제목 · 분류 · 요약 · 본문(서식 버튼: 소제목 · 굵게 · 목록 · 번호 · 링크 · 사진) ·
 *   사진 여러 장(editor/photos.ts: 순서 · 빼기 · 대표 · 설명 · 진행 · 다시 시도) · 대표 이미지 · 첨부(PDF) · 상단 고정 · 동의 확인 ·
 *   미리보기(방문자 화면과 같은 모양, editor/preview.ts) · 임시저장 · 발행 · 발행 취소 · 삭제.
 * - 쓰는 중에는 이 기기에 자동 보관한다(editor/draft.ts). 서버에는 버튼을 누를 때만 저장한다(이유는 draft.ts).
 * - 저장은 posts 표에 행 하나를 넣거나 고치는 것뿐이다(외부 도구도 같은 방법으로 글을 올릴 수 있게, 화면에만 있는 가공 없음).
 *   발행 시각·수정 시각은 DB 트리거가 넣는다. 권한은 RLS(can_manage)가 지킨다: 센터 관리자는 자기 센터 글만,
 *   통합 글(입시정보·통합 공지, center_id null)은 통합 관리자만. 화면도 권한에 맞는 선택지만 보여 준다.
 * - 저장하면 글에서 빠진 옛 파일을 지운다(실패해도 글 저장은 유지). 저장하지 않고 나간 글의 새 파일은 기기 보관본이 쓰므로 남기고,
 *   보관본을 [버리기]하면 지운다.
 */
import type { AdminContext, Mount } from '../boot';
import { clear, errorText, formatDate, formatDateTime, h, notice, toast, uid } from '../dom';
import { removeMedia, uploadMedia } from '../media';
import {
  CONSENT_LABEL,
  POST_TYPE_LABEL,
  categoriesOf,
  needsConsent,
  postPath,
  scopeAllowed,
  toFiles,
  toImages,
  type Post,
  type PostFile,
  type PostType,
} from '../../posts';
import { clearDraft, draftIds, draftKey, loadDraft, saveDraft, shouldOffer, type Draft } from '../editor/draft';
import { imageRef, insertLine, insertLink, normalizeUrl, remapImageRefs, toggleBold, toggleLines, type Edit } from '../editor/format';
import { photoManager } from '../editor/photos';
import { openPreview } from '../editor/preview';
import { followKeyboard } from '../editor/viewport';

type Row = Record<string, unknown> & { id: number };

const PAGE = 20;
const LIST_COLUMNS = 'id,type,center_id,category,title,status,pinned,cover_url,published_at,updated_at,created_at';

const STATUS_OPTIONS = [
  { value: '', label: '전체' },
  { value: 'draft', label: '임시저장(비공개)' },
  { value: 'published', label: '발행(공개 중)' },
] as const;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const BODY_HELP =
  '그냥 쓰면 됩니다. 빈 줄로 문단을 나눕니다. 위 버튼으로 소제목·굵게·목록·링크·사진을 넣을 수 있습니다' +
  '(## 소제목, **굵게**, - 목록, [글자](주소), [이미지 1]). HTML 태그는 글자 그대로 보입니다.';

/** 자동 보관 간격(입력이 멈춘 뒤) */
const AUTOSAVE_MS = 600;

export function postsScreen(type: PostType): Mount {
  return (body: HTMLElement, ctx: AdminContext) => mountPosts(body, ctx, type);
}

function mountPosts(body: HTMLElement, ctx: AdminContext, type: PostType): void {
  const noun = POST_TYPE_LABEL[type];
  const categories = categoriesOf(type);
  /** 지금 편집 화면을 떠날 때 할 일(확인창 · 정리). false 면 떠나지 않는다. */
  let leaveEditor: (() => Promise<boolean>) | null = null;
  /** 방금 저장한 행(새 글 저장 뒤 #edit-번호 로 옮길 때 다시 조회하지 않는다) */
  let justSaved: Row | null = null;
  const keyOf = (id: number | null) => draftKey(ctx.admin.id, type, id);

  const route = async () => {
    if (leaveEditor && !(await leaveEditor())) return;
    leaveEditor = null;
    clear(body);
    const hash = location.hash;
    if (hash === '#new') return openEditor(null);
    const m = /^#edit-(\d+)$/.exec(hash);
    if (m) {
      const saved = justSaved;
      justSaved = null;
      return saved && saved.id === Number(m[1]) ? openEditor(saved) : loadAndEdit(Number(m[1]));
    }
    renderList();
  };

  window.addEventListener('hashchange', () => void route());
  void route();

  // ── 목록 ─────────────────────────────────────────────

  function renderList(): void {
    const filters = { category: '', status: '' };
    let rows: Row[] = [];
    const list = h('ul', { class: 'adm-list', 'aria-live': 'polite' });
    const more = h('button', { type: 'button', class: 'adm-btn adm-more', hidden: true }, '더 보기');
    const status = h('p', { class: 'adm-count', role: 'status' });
    const local = new Set(draftIds(ctx.admin.id, type));

    const select = (label: string, options: readonly { value: string; label: string }[], key: keyof typeof filters) => {
      const id = uid(key);
      const el = h(
        'select',
        {
          id,
          class: 'adm-input',
          onchange: (e: Event) => {
            filters[key] = (e.target as HTMLSelectElement).value;
            void load(true);
          },
        },
        options.map((o) => h('option', { value: o.value }, o.label)),
      );
      return h('div', { class: 'adm-filter' }, h('label', { for: id }, label), el);
    };

    const newDraft = local.has(null) ? loadDraft(keyOf(null)) : null;
    body.append(
      h('p', { class: 'adm-intro' }, introText()),
      h(
        'div',
        { class: 'adm-toolbar' },
        h('a', { class: 'adm-btn adm-btn--primary', href: '#new' }, `새 ${noun} 쓰기`),
        categories.length
          ? select('분류', [{ value: '', label: '전체' }, ...categories.map((c) => ({ value: c, label: c }))], 'category')
          : null,
        select('상태', STATUS_OPTIONS, 'status'),
      ),
      ...(newDraft && shouldOffer(newDraft, null)
        ? [h(
            'div',
            { class: 'adm-local', 'data-local-new': '' },
            h('p', {}, h('span', { class: 'adm-badge adm-badge--local' }, '이 기기에만 있음'), ` 쓰던 새 글: ${newDraft.fields.title.trim() || '(제목 없음)'}`),
            h('p', { class: 'adm-help' }, `${formatDateTime(new Date(newDraft.savedAt).toISOString())} 자동 보관. 서버에 저장하지 않았습니다.`),
            h('a', { class: 'adm-btn', href: '#new' }, '이어 쓰기'),
          )]
        : []),
      status,
      list,
      more,
    );
    more.addEventListener('click', () => void load(false));

    async function load(reset: boolean): Promise<void> {
      if (reset) {
        rows = [];
        clear(list);
        status.textContent = '불러오는 중…';
      }
      more.disabled = true;
      let q = ctx.supabase.from('posts').select(LIST_COLUMNS).eq('type', type);
      if (type === 'admission') q = q.is('center_id', null);
      else if (ctx.scope) q = q.eq('center_id', ctx.scope);
      if (filters.category) q = q.eq('category', filters.category);
      if (filters.status) q = q.eq('status', filters.status);
      const from = rows.length;
      const { data, error } = await q
        .order('pinned', { ascending: false })
        .order('updated_at', { ascending: false })
        .range(from, from + PAGE - 1);
      more.disabled = false;
      if (error) {
        status.textContent = '';
        list.replaceChildren(h('li', {}, notice(`목록을 불러오지 못했습니다. ${errorText(error)}`, 'error')));
        more.hidden = true;
        return;
      }
      const page = (data ?? []) as Row[];
      rows = rows.concat(page);
      more.hidden = page.length < PAGE;
      clear(list);
      if (rows.length === 0) {
        status.textContent = '';
        list.append(h('li', {}, notice(`조건에 맞는 ${noun} 글이 없습니다.`)));
        return;
      }
      const drafts = rows.filter((r) => r.status !== 'published').length;
      status.textContent = `${rows.length}건${more.hidden ? '' : ' (더 있음)'} · 임시저장 ${drafts}건`;
      for (const row of rows) list.append(card(row, local.has(row.id)));
    }

    void load(true);
  }

  function introText(): string {
    if (type === 'admission') return '입시정보는 통합 메인과 /admission/ 에 보입니다. 통합 관리자만 씁니다.';
    if (type === 'notice') {
      return ctx.isOwner
        ? '센터를 "통합"으로 고르면 통합 메인과 5개 센터 공지사항에 함께 보입니다.'
        : '우리 센터 공지사항에 보입니다. 통합 공지는 통합 관리자가 씁니다.';
    }
    return '센터 메인의 "센터 이야기" 칸과 목록에 보입니다. 학생이 드러나는 글(내신 우수자)은 본인·학부모 동의를 받은 뒤 발행합니다.';
  }

  function card(row: Row, hasLocal: boolean): HTMLElement {
    const published = row.status === 'published';
    const cover = str(row.cover_url);
    const badges = [
      str(row.category),
      row.pinned === true ? '상단 고정' : '',
      type !== 'admission' && !ctx.scope ? ctx.centerName(row.center_id as string | null) : '',
    ].filter(Boolean);
    const href = published ? postPath({ id: row.id, type, center_id: (row.center_id as string | null) ?? null }) : null;
    return h(
      'li',
      { class: `adm-card adm-post-card${published ? '' : ' adm-card--draft'}`, 'data-post-id': String(row.id), 'data-status': published ? 'published' : 'draft' },
      cover
        ? h('img', { class: 'adm-thumb adm-post-card__thumb', src: cover, alt: '', width: 96, height: 72, loading: 'lazy' })
        : h('span', { class: 'adm-thumb adm-post-card__thumb', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'adm-post-card__main' },
        h(
          'p',
          { class: 'adm-badges' },
          published
            ? h('span', { class: 'adm-badge adm-badge--on' }, '발행 · 공개 중')
            : h('span', { class: 'adm-badge adm-badge--draft' }, '임시저장 · 비공개'),
          hasLocal ? h('span', { class: 'adm-badge adm-badge--local' }, '이 기기에 저장 안 한 수정') : null,
          badges.map((b) => h('span', { class: 'adm-badge' }, b)),
        ),
        h('p', { class: 'adm-card__title' }, str(row.title) || '(제목 없음)'),
        h(
          'p',
          { class: 'adm-card__meta' },
          published ? `발행 ${formatDate(str(row.published_at))} · ` : '',
          `수정 ${formatDateTime(str(row.updated_at))}`,
        ),
        h(
          'div',
          { class: 'adm-card__actions' },
          h('a', { class: 'adm-btn', href: `#edit-${row.id}` }, '수정'),
          href ? h('a', { class: 'adm-btn', href, target: '_blank', rel: 'noopener' }, '사이트에서 보기') : null,
        ),
      ),
    );
  }

  // ── 글쓰기 ───────────────────────────────────────────

  async function loadAndEdit(id: number): Promise<void> {
    body.append(h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…'));
    const { data, error } = await ctx.supabase.from('posts').select('*').eq('id', id).eq('type', type).maybeSingle();
    clear(body);
    if (error || !data) {
      body.append(
        notice(error ? `글을 불러오지 못했습니다. ${errorText(error)}` : '글을 찾을 수 없습니다. 삭제되었거나 권한이 없습니다.', 'error'),
        h('a', { class: 'adm-btn', href: '#' }, '목록으로'),
      );
      return;
    }
    openEditor(data as Row);
  }

  /** restore 를 주면 기기 보관본으로 칸을 채운다(이어 쓰기). */
  function openEditor(row: Row | null, restore: Draft | null = null): void {
    const isNew = row === null;
    const key = keyOf(row?.id ?? null);
    const original = {
      cover: row ? str(row.cover_url) || null : null,
      images: row ? toImages(row.images) : [],
      files: row ? toFiles(row.attachments) : [],
    };
    const start = restore
      ? {
          center_id: restore.fields.center_id,
          title: restore.fields.title,
          category: restore.fields.category,
          summary: restore.fields.summary,
          body: restore.fields.body,
          pinned: restore.fields.pinned,
          consent: restore.fields.consent,
          cover: restore.cover,
          images: restore.images,
          files: restore.files,
        }
      : {
          center_id: row ? ((row.center_id as string | null) ?? null) : null,
          title: row ? str(row.title) : '',
          category: row ? str(row.category) : '',
          summary: row ? str(row.summary) : '',
          body: row ? str(row.body) : '',
          pinned: row?.pinned === true,
          consent: row?.consent_confirmed === true,
          cover: original.cover,
          images: original.images,
          files: original.files,
        };
    let cover: string | null = start.cover;
    let files: PostFile[] = start.files.map((f) => ({ ...f }));
    /** 이번 편집에서 새로 올렸고 아직 서버 글에 들어가지 않은 파일 */
    const fresh = new Set<string>(restore?.fresh ?? []);
    let dirty = restore !== null;
    let savedLocally = false;
    const status: 'draft' | 'published' = row?.status === 'published' ? 'published' : 'draft';

    const form = h('form', { class: 'adm-form--page adm-post-form', novalidate: true, 'data-post-form': '' });
    form.addEventListener('submit', (e) => e.preventDefault());

    // ── 머리: 목록으로 · 상태
    const head = h(
      'div',
      { class: 'adm-post-head' },
      h('a', { class: 'adm-btn', href: '#' }, '← 목록으로'),
      h(
        'p',
        { class: 'adm-post-state', 'data-post-state': '' },
        status === 'published'
          ? h('span', { class: 'adm-badge adm-badge--on' }, '발행 · 공개 중')
          : h('span', { class: 'adm-badge adm-badge--draft' }, isNew ? '새 글 · 비공개' : '임시저장 · 비공개'),
        row && status === 'published' && row.published_at ? ` 발행 ${formatDateTime(str(row.published_at))}` : '',
      ),
    );

    // ── 기기 보관본이 있으면 이어 쓸지 묻기
    let banner: HTMLElement | null = null;
    const stored = restore ? null : loadDraft(key);
    if (stored && shouldOffer(stored, row)) {
      const newerOnServer = row && stored.baseUpdatedAt && str(row.updated_at) && str(row.updated_at) !== stored.baseUpdatedAt;
      banner = h(
        'div',
        { class: 'adm-local', role: 'region', 'aria-label': '이 기기에 남은 글', 'data-restore': '' },
        h('p', {}, h('span', { class: 'adm-badge adm-badge--local' }, '이 기기에 남은 글'), ` ${formatDateTime(new Date(stored.savedAt).toISOString())}에 자동 보관한 내용이 있습니다.`),
        newerOnServer ? h('p', { class: 'adm-help' }, '그 뒤에 서버의 글이 바뀌었습니다. 이어 쓰고 저장하면 서버 내용을 덮어씁니다.') : null,
        h(
          'div',
          { class: 'adm-form__actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn adm-btn--primary',
              'data-restore-use': '',
              onclick: () => {
                teardown();
                clear(body);
                openEditor(row, stored);
              },
            },
            '이어 쓰기',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn',
              'data-restore-drop': '',
              onclick: async () => {
                if (!window.confirm('이 기기에 남은 글을 버릴까요? 되돌릴 수 없습니다.')) return;
                clearDraft(key);
                banner?.remove();
                const inRow = new Set([original.cover, ...original.images.map((i) => i.url), ...original.files.map((f) => f.url)]);
                for (const url of stored.fresh) if (!inRow.has(url)) await removeMedia(ctx.supabase, url);
              },
            },
            '버리기',
          ),
        ),
      );
    }

    // ── 센터(통합 관리자만 고른다. 센터 관리자는 자기 센터로 정해짐)
    let centerSelect: HTMLSelectElement | null = null;
    if (type !== 'admission' && ctx.isOwner) {
      const id = uid('center');
      centerSelect = h(
        'select',
        { id, class: 'adm-input', 'data-field': 'center_id' },
        type === 'notice' ? h('option', { value: '' }, '통합 (5개 센터 공통)') : h('option', { value: '' }, '센터를 고르세요'),
        ctx.centers.map((c) => h('option', { value: c.id }, c.name)),
      );
      centerSelect.value = row || restore ? (start.center_id ?? '') : (ctx.scope ?? '');
      form.append(field('센터', id, centerSelect, type === 'notice' ? '통합을 고르면 통합 메인과 5개 센터 공지사항에 함께 보입니다.' : null));
    }
    const centerId = (): string | null => {
      if (type === 'admission') return null;
      if (!ctx.isOwner) return ctx.admin.center_id;
      return centerSelect?.value || null;
    };

    // ── 제목
    const titleId = uid('title');
    const title = h('input', { id: titleId, type: 'text', class: 'adm-input', maxlength: 200, value: start.title, 'data-field': 'title', enterkeyhint: 'next' });
    form.append(field('제목', titleId, title, null, true));

    // ── 분류
    let category: HTMLSelectElement | null = null;
    if (categories.length) {
      const id = uid('category');
      category = h(
        'select',
        { id, class: 'adm-input', 'data-field': 'category' },
        h('option', { value: '' }, '분류를 고르세요'),
        categories.map((c) => h('option', { value: c }, c)),
      );
      const current = start.category;
      if (current && !categories.includes(current)) category.append(h('option', { value: current }, `${current} (목록에 없는 분류)`));
      category.value = current;
      form.append(field('분류', id, category, null, true));
    }

    // ── 본문 + 서식 버튼
    const bodyId = uid('body');
    const bodyArea = h('textarea', {
      id: bodyId,
      class: 'adm-input adm-textarea adm-textarea--body',
      rows: 14,
      'data-field': 'body',
      'aria-describedby': `${bodyId}-help`,
    });
    bodyArea.value = start.body;

    const applyEdit = (edit: Edit, focus = true) => {
      bodyArea.value = edit.value;
      if (focus) bodyArea.focus({ preventScroll: true });
      bodyArea.setSelectionRange(edit.start, edit.end);
      changed();
    };

    const linkText = h('input', { id: uid('ltext'), type: 'text', class: 'adm-input', maxlength: 200, 'data-link-text': '' });
    const linkUrl = h('input', { id: uid('lurl'), type: 'url', inputmode: 'url', class: 'adm-input', autocomplete: 'url', placeholder: 'https://', 'data-link-url': '' });
    const linkError = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });
    let linkRange: [number, number] = [0, 0];
    const linkPanel = h(
      'div',
      { class: 'adm-link-panel', hidden: true, 'data-link-panel': '' },
      h('div', { class: 'adm-field' }, h('label', { for: linkText.id }, '링크로 보일 글자'), linkText),
      h('div', { class: 'adm-field' }, h('label', { for: linkUrl.id }, '주소'), linkUrl),
      linkError,
      h(
        'div',
        { class: 'adm-form__actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn adm-btn--primary',
            'data-link-insert': '',
            onclick: () => {
              const url = normalizeUrl(linkUrl.value);
              if (!url) {
                linkError.textContent = '주소를 확인하세요. 인터넷 주소(https://…)만 넣을 수 있습니다.';
                linkError.hidden = false;
                linkUrl.focus();
                return;
              }
              linkPanel.hidden = true;
              applyEdit(insertLink(bodyArea.value, linkRange[0], linkRange[1], linkText.value, url));
            },
          },
          '링크 넣기',
        ),
        h('button', { type: 'button', class: 'adm-btn', onclick: () => ((linkPanel.hidden = true), bodyArea.focus()) }, '취소'),
      ),
    );

    const fmt = (label: string, name: string, run: () => void) => {
      const b = h('button', { type: 'button', class: 'adm-btn adm-fmt', 'data-format': name }, label);
      // 누르는 동안 본문 칸의 포커스(휴대폰 키보드)와 선택을 유지한다.
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.addEventListener('click', run);
      return b;
    };
    const sel = (): [number, number] => [bodyArea.selectionStart ?? bodyArea.value.length, bodyArea.selectionEnd ?? bodyArea.value.length];
    const toolbar = h(
      'div',
      { class: 'adm-fmtbar', role: 'toolbar', 'aria-label': '본문 서식', 'aria-controls': bodyId },
      fmt('소제목', 'heading', () => applyEdit(toggleLines(bodyArea.value, ...sel(), 'heading', '소제목'))),
      fmt('굵게', 'bold', () => applyEdit(toggleBold(bodyArea.value, ...sel(), '굵게 할 글자'))),
      fmt('• 목록', 'bullet', () => applyEdit(toggleLines(bodyArea.value, ...sel(), 'bullet', '항목'))),
      fmt('1. 목록', 'ordered', () => applyEdit(toggleLines(bodyArea.value, ...sel(), 'ordered', '항목'))),
      fmt('링크', 'link', () => {
        linkRange = sel();
        linkText.value = bodyArea.value.slice(...linkRange).split('\n')[0];
        linkUrl.value = '';
        linkError.hidden = true;
        linkPanel.hidden = false;
        (linkText.value ? linkUrl : linkText).focus();
      }),
      fmt('사진', 'photo', () => photos.pick(true)),
    );
    form.append(
      h(
        'div',
        { class: 'adm-field adm-field--body' },
        h('label', { for: bodyId }, '본문'),
        toolbar,
        linkPanel,
        bodyArea,
        h('p', { class: 'adm-help', id: `${bodyId}-help` }, BODY_HELP),
      ),
    );

    // ── 사진 여러 장
    const photos = photoManager({
      supabase: ctx.supabase,
      centerId,
      initial: start.images,
      cover: () => cover,
      setCover: (url) => {
        cover = url;
        drawCover();
        changed();
      },
      onFresh: (url) => fresh.add(url),
      onChange: (before, after) => {
        const next = remapImageRefs(bodyArea.value, before, after);
        if (next !== bodyArea.value) bodyArea.value = next;
        changed();
      },
      onInsert: (n) => {
        const [, end] = sel();
        applyEdit(insertLine(bodyArea.value, end, imageRef(n)), document.activeElement === bodyArea);
        toast(`본문에 [이미지 ${n}] 을 넣었습니다.`);
      },
    });
    form.append(photos.el);

    // ── 대표 이미지(사진 칸의 [대표로] 또는 따로 올리기)
    const coverBox = h('div', { class: 'adm-media', 'data-cover-box': '' });
    const coverId = uid('cover');
    const coverInput = h('input', { id: coverId, type: 'file', accept: 'image/*', class: 'adm-file-input' });
    const coverState = h('p', { class: 'adm-help', role: 'status' });
    coverInput.addEventListener('change', async () => {
      const file = coverInput.files?.[0];
      coverInput.value = '';
      if (!file) return;
      coverState.textContent = '올리는 중…';
      try {
        const up = await uploadMedia(ctx.supabase, file, centerId(), 'posts');
        fresh.add(up.url);
        cover = up.url;
        coverState.textContent = '올렸습니다. 저장해야 글에 반영됩니다.';
        drawCover();
        photos.redraw();
        changed();
      } catch (err) {
        coverState.textContent = err instanceof Error ? err.message : String(err);
      }
    });
    function drawCover(): void {
      coverBox.replaceChildren(
        cover
          ? h(
              'div',
              { class: 'adm-media__item adm-media__item--row' },
              h('img', { class: 'adm-thumb', src: cover, alt: '대표 이미지', width: 96, height: 72 }),
              h(
                'button',
                {
                  type: 'button',
                  class: 'adm-btn',
                  onclick: () => {
                    cover = null;
                    drawCover();
                    photos.redraw();
                    changed();
                  },
                },
                '대표 이미지 빼기',
              ),
            )
          : h('p', { class: 'adm-help' }, '대표 이미지가 없습니다. 목록 카드와 글 맨 위에는 분류별 기본 그림이 보입니다.'),
      );
    }
    drawCover();
    form.append(
      h(
        'fieldset',
        { class: 'adm-fieldset' },
        h('legend', {}, '대표 이미지'),
        h('p', { class: 'adm-help' }, '목록 카드 · 글 맨 위 · 공유 미리보기에 크게 보입니다. 위 사진 칸에서 [대표로]를 누르거나 따로 올리세요. 본문에 넣은 사진을 대표로 고르면 글 맨 위와 본문에 두 번 보입니다.'),
        coverBox,
        h('label', { for: coverId, class: 'adm-btn adm-file-btn' }, '대표 이미지 따로 올리기'),
        coverInput,
        coverState,
      ),
    );

    // ── 요약(선택)
    const summaryId = uid('summary');
    const summary = h('textarea', { id: summaryId, class: 'adm-input adm-textarea adm-textarea--short', rows: 2, maxlength: 300, 'data-field': 'summary' });
    summary.value = start.summary;
    form.append(field('요약(선택)', summaryId, summary, '목록과 검색 결과 설명에 쓰입니다. 비우면 본문 앞부분을 씁니다.'));

    // ── 첨부(PDF)
    const fileList = h('ul', { class: 'adm-media-list', 'aria-label': '첨부 파일' });
    const filesId = uid('files');
    const filesInput = h('input', { id: filesId, type: 'file', accept: 'application/pdf', multiple: true, class: 'adm-file-input' });
    const filesState = h('p', { class: 'adm-help', role: 'status' });
    filesInput.addEventListener('change', async () => {
      const picked = [...(filesInput.files ?? [])];
      filesInput.value = '';
      const failed: string[] = [];
      for (const [i, file] of picked.entries()) {
        if (!(file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
          failed.push(`${file.name}: PDF 파일만 첨부할 수 있습니다.`);
          continue;
        }
        filesState.textContent = `올리는 중… (${i + 1}/${picked.length})`;
        try {
          const up = await uploadMedia(ctx.supabase, file, centerId(), 'posts');
          fresh.add(up.url);
          files.push({ url: up.url, name: file.name });
          drawFiles();
          changed();
        } catch (err) {
          failed.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      filesState.textContent = failed.length ? `올리지 못한 파일 — ${failed.join(' / ')} 다시 골라 주세요.` : picked.length ? '올렸습니다.' : '';
    });
    function drawFiles(): void {
      fileList.replaceChildren(
        ...files.map((f, i) => {
          const nameId = uid('fname');
          const name = h('input', { id: nameId, type: 'text', class: 'adm-input', value: f.name, maxlength: 120 });
          name.addEventListener('input', () => {
            f.name = name.value.trim() || '첨부 파일';
          });
          return h(
            'li',
            { class: 'adm-media__item' },
            h('div', { class: 'adm-field' }, h('label', { for: nameId }, `첨부 ${i + 1} 이름`), name),
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn',
                onclick: () => {
                  files = files.filter((_, k) => k !== i);
                  drawFiles();
                  changed();
                },
              },
              '빼기',
            ),
          );
        }),
      );
    }
    drawFiles();
    form.append(
      h(
        'fieldset',
        { class: 'adm-fieldset' },
        h('legend', {}, '첨부 파일(PDF)'),
        fileList,
        h('label', { for: filesId, class: 'adm-btn adm-file-btn' }, 'PDF 올리기'),
        filesInput,
        filesState,
      ),
    );

    // ── 상단 고정 · 동의 확인
    const pinnedId = uid('pinned');
    const pinned = h('input', { id: pinnedId, type: 'checkbox', class: 'adm-check__box', checked: start.pinned, 'data-field': 'pinned' });
    form.append(h('div', { class: 'adm-field' }, h('label', { class: 'adm-check', for: pinnedId }, pinned, '목록 맨 위에 고정')));

    const consentId = uid('consent');
    const consent = h('input', { id: consentId, type: 'checkbox', class: 'adm-check__box', checked: start.consent, 'data-field': 'consent_confirmed' });
    const consentBox = h(
      'div',
      { class: 'adm-field adm-field--consent', 'data-consent': '' },
      h('label', { class: 'adm-check', for: consentId }, consent, CONSENT_LABEL),
      h('p', { class: 'adm-help' }, '학생 이름·사진·성적이 드러나는 글은 이 확인이 있어야 발행됩니다. 확인 전에는 임시저장만 됩니다.'),
    );
    const syncConsent = () => (consentBox.hidden = !needsConsent(category?.value));
    category?.addEventListener('change', syncConsent);
    syncConsent();
    form.append(consentBox);

    // ── 아래 고정 버튼 줄: 미리보기 · 임시저장 · 발행(저장) · 발행 취소 + 자동 보관 표시 + 오류
    const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-post-error': '' });
    const autosave = h('p', { class: 'adm-autosave', 'aria-live': 'polite', 'data-autosave': '' });
    const actions = h('div', { class: 'adm-form__actions' });
    const previewBtn = h('button', { type: 'button', class: 'adm-btn', 'data-action': 'preview', onclick: () => preview() }, '미리보기');
    const buttons = [
      previewBtn,
      status === 'published'
        ? h('button', { type: 'button', class: 'adm-btn', 'data-action': 'unpublish', onclick: () => void save('draft') }, '발행 취소')
        : h('button', { type: 'button', class: 'adm-btn', 'data-action': 'draft', onclick: () => void save('draft') }, '임시저장'),
      status === 'published'
        ? h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-action': 'save', onclick: () => void save('published') }, '저장')
        : h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-action': 'publish', onclick: () => void save('published') }, '발행'),
    ];
    actions.replaceChildren(...buttons);
    const bar = h('div', { class: 'adm-post-actions', 'data-post-actions': '' }, errorBox, actions, autosave);
    form.append(bar);
    if (row) {
      form.append(
        h(
          'div',
          { class: 'adm-post-danger' },
          h('button', { type: 'button', class: 'adm-btn adm-btn--danger', 'data-action': 'delete', onclick: () => void remove() }, '이 글 삭제'),
        ),
      );
    }
    body.append(head, ...(banner ? [banner] : []), form);
    const stopKeyboard = followKeyboard(bar);

    // ── 자동 보관(이 기기)
    let timer: number | undefined;
    const collect = (): Draft => ({
      v: 1,
      savedAt: Date.now(),
      baseUpdatedAt: row ? str(row.updated_at) || null : null,
      fields: {
        center_id: centerId(),
        title: title.value,
        category: category?.value ?? '',
        summary: summary.value,
        body: bodyArea.value,
        pinned: pinned.checked,
        consent: consent.checked,
      },
      cover,
      images: photos.images(),
      files,
      fresh: [...fresh],
    });
    const storeNow = () => {
      window.clearTimeout(timer);
      timer = undefined;
      if (!dirty) return;
      const draft = collect();
      savedLocally = shouldOffer(draft, row) ? saveDraft(key, draft) : (clearDraft(key), false);
      autosave.textContent = savedLocally
        ? `이 기기에 자동 보관 ${formatDateTime(new Date(draft.savedAt).toISOString()).slice(-5)} · 서버에는 저장 전`
        : '';
    };
    function changed(): void {
      dirty = true;
      errorBox.hidden = true;
      window.clearTimeout(timer);
      timer = window.setTimeout(storeNow, AUTOSAVE_MS);
    }
    form.addEventListener('input', (e) => {
      if ((e.target as HTMLElement).closest('[data-link-panel]')) return;
      changed();
    });
    form.addEventListener('change', (e) => {
      if ((e.target as HTMLElement).matches('input[type=file]')) return;
      changed();
    });
    const onHide = () => {
      if (document.visibilityState === 'hidden') storeNow();
    };
    const onPageHide = () => storeNow();
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      storeNow();
      if (dirty) e.preventDefault();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    function teardown(): void {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      stopKeyboard();
    }
    if (restore) storeNow();

    const setBusy = (busy: boolean) => {
      for (const b of form.querySelectorAll<HTMLButtonElement>('[data-action]')) b.disabled = busy;
    };
    const fail = (message: string, focus?: HTMLElement | null) => {
      errorBox.textContent = message;
      errorBox.hidden = false;
      setBusy(false);
      if (focus) {
        focus.setAttribute('aria-invalid', 'true');
        focus.addEventListener('input', () => focus.removeAttribute('aria-invalid'), { once: true });
        focus.addEventListener('change', () => focus.removeAttribute('aria-invalid'), { once: true });
        focus.focus();
      }
    };

    function current(): Post {
      return {
        id: row?.id ?? 0,
        type,
        center_id: centerId(),
        category: category?.value || null,
        title: title.value.trim() || '(제목 없음)',
        summary: summary.value.trim() || null,
        body: bodyArea.value,
        cover_url: cover,
        images: photos.images(),
        attachments: files,
        pinned: pinned.checked,
        status,
        published_at: (row && str(row.published_at)) || new Date().toISOString(),
        updated_at: null,
        created_at: null,
      };
    }

    function preview(): void {
      if (!openPreview(current(), previewBtn)) fail('미리보기를 보려면 센터를 먼저 고르세요.', centerSelect);
    }

    async function save(next: 'draft' | 'published'): Promise<void> {
      errorBox.hidden = true;
      const center = centerId();
      const t = title.value.trim();
      if (!t) return fail('제목을 입력하세요.', title);
      if (!scopeAllowed(type, center)) return fail('센터를 고르세요.', centerSelect);
      if (category && !category.value) return fail('분류를 고르세요.', category);
      if (photos.busy()) return fail('사진을 올리는 중입니다. 다 올라간 뒤 다시 누르세요.');
      const needs = needsConsent(category?.value);
      if (next === 'published' && needs && !consent.checked) return fail(`발행하려면 확인이 필요합니다: ${CONSENT_LABEL}`, consent);
      if (next === 'draft' && status === 'published' && !window.confirm('발행을 취소할까요? 방문자 화면에서 이 글이 빠집니다.')) return;

      setBusy(true);
      storeNow();
      const images = photos.images();
      const payload = {
        type,
        center_id: center,
        category: category?.value || null,
        title: t,
        summary: summary.value.trim() || null,
        body: bodyArea.value.replace(/\s+$/, ''),
        cover_url: cover,
        images,
        attachments: files,
        pinned: pinned.checked,
        consent_confirmed: needs ? consent.checked : false,
        status: next,
      };
      const result = row
        ? await ctx.supabase.from('posts').update(payload).eq('id', row.id).select('*').single()
        : await ctx.supabase.from('posts').insert(payload).select('*').single();
      if (result.error) return fail(`${errorText(result.error)} 쓰던 내용은 이 기기에 남아 있습니다.`);

      // 글에서 빠진 옛 파일 · 저장하지 않은 새 파일 정리(실패해도 저장은 끝났다)
      const kept = new Set([cover, ...images.map((i) => i.url), ...files.map((f) => f.url)].filter(Boolean));
      const old = [original.cover, ...original.images.map((i) => i.url), ...original.files.map((f) => f.url), ...fresh];
      for (const url of new Set(old)) if (url && !kept.has(url)) await removeMedia(ctx.supabase, url);
      fresh.clear();
      dirty = false;
      clearDraft(key);
      teardown();
      leaveEditor = null;

      const saved = result.data as Row;
      toast(next === 'published' ? (status === 'published' ? '저장했습니다.' : '발행했습니다. 사이트에 바로 보입니다.') : status === 'published' ? '발행을 취소했습니다.' : '임시저장했습니다. 방문자에게는 보이지 않습니다.');
      if (location.hash === `#edit-${saved.id}`) {
        clear(body);
        openEditor(saved);
      } else {
        justSaved = saved;
        location.hash = `#edit-${saved.id}`;
      }
    }

    async function remove(): Promise<void> {
      if (!row) return;
      if (!window.confirm(`이 ${noun} 글을 삭제할까요? 되돌릴 수 없습니다.`)) return;
      const { error } = await ctx.supabase.from('posts').delete().eq('id', row.id);
      if (error) return fail(errorText(error));
      const all = new Set([original.cover, cover, ...original.images.map((i) => i.url), ...photos.images().map((i) => i.url), ...original.files.map((f) => f.url), ...files.map((f) => f.url), ...fresh]);
      for (const url of all) if (url) await removeMedia(ctx.supabase, url);
      fresh.clear();
      dirty = false;
      clearDraft(key);
      teardown();
      leaveEditor = null;
      toast('삭제했습니다.');
      location.hash = '';
    }

    leaveEditor = async () => {
      storeNow();
      if (dirty) {
        const text = savedLocally
          ? '서버에 저장하지 않은 내용이 있습니다. 쓰던 내용은 이 기기에 남아 다음에 이어 쓸 수 있습니다. 목록으로 갈까요?'
          : '저장하지 않은 내용이 있습니다. 목록으로 가면 사라집니다. 갈까요?';
        if (!window.confirm(text)) {
          history.replaceState(null, '', row ? `#edit-${row.id}` : '#new');
          return false;
        }
      }
      // 기기에 남긴 글이 쓰는 파일은 두고(이어 쓰기), 그렇지 않으면 이번에 올린 파일을 지운다.
      if (!savedLocally) for (const url of fresh) await removeMedia(ctx.supabase, url);
      teardown();
      return true;
    };
  }
}

function field(label: string, id: string, control: HTMLElement, help: string | null, required = false): HTMLElement {
  return h(
    'div',
    { class: 'adm-field' },
    h('label', { for: id }, label, required ? h('span', { class: 'adm-req' }, ' (필수)') : null),
    control,
    help ? h('p', { class: 'adm-help' }, help) : null,
  );
}

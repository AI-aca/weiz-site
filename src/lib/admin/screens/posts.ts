/**
 * 글 관리(공지사항 · 센터 이야기 · 입시정보) — 원장님 결정(2026-11-30), docs/08 "글".
 *
 * - 목록: 분류·상태로 거르기, 임시저장/발행 표시. 종류는 메뉴가 정한다.
 * - 글쓰기(주소 #new, #edit-번호): 제목 · 분류 · 요약 · 본문(제한된 마크다운) + 미리보기 · 대표 이미지 ·
 *   본문 이미지 여러 장(설명 · 순서 · 본문에 넣기) · 첨부(PDF) · 상단 고정 · 동의 확인 · 임시저장 · 발행 · 발행 취소 · 삭제.
 * - 저장은 posts 표에 행 하나를 넣거나 고치는 것뿐이다(외부 도구도 같은 방법으로 글을 올릴 수 있게, 화면에만 있는 가공 없음).
 *   발행 시각·수정 시각은 DB 트리거가 넣는다. 권한은 RLS(can_manage)가 지킨다: 센터 관리자는 자기 센터 글만,
 *   통합 글(입시정보·통합 공지, center_id null)은 통합 관리자만.
 * - 이미지는 고르는 즉시 올린다(긴 변 2000px WebP, media.ts). 저장하지 않고 나가면 새로 올린 파일을 지우고,
 *   저장하면 글에서 빠진 옛 파일을 지운다(실패해도 글 저장은 유지).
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
  type PostFile,
  type PostImage,
  type PostType,
} from '../../posts';
import { renderBody } from '../../post-body';

type Row = Record<string, unknown> & { id: number };

const PAGE = 20;
const LIST_COLUMNS = 'id,type,center_id,category,title,status,pinned,published_at,updated_at,created_at';

const STATUS_OPTIONS = [
  { value: '', label: '전체' },
  { value: 'draft', label: '임시저장' },
  { value: 'published', label: '발행' },
] as const;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const BODY_HELP =
  '빈 줄로 문단을 나눕니다. ## 소제목, - 목록, **굵게**, [글자](https://주소) 링크를 쓸 수 있습니다. ' +
  'HTML 태그는 글자 그대로 보입니다. 이미지는 아래 "본문 이미지"에서 올린 뒤 [본문에 넣기]를 누르세요.';

export function postsScreen(type: PostType): Mount {
  return (body: HTMLElement, ctx: AdminContext) => mountPosts(body, ctx, type);
}

function mountPosts(body: HTMLElement, ctx: AdminContext, type: PostType): void {
  const noun = POST_TYPE_LABEL[type];
  const categories = categoriesOf(type);
  /** 지금 편집 화면에서 저장 전 정리할 일(새로 올린 파일 지우기) */
  let leaveEditor: (() => Promise<boolean>) | null = null;
  /** 방금 저장한 행(새 글 저장 뒤 #edit-번호 로 옮길 때 다시 조회하지 않는다) */
  let justSaved: Row | null = null;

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

    body.append(
      h('p', { class: 'adm-intro' }, introText()),
      h(
        'div',
        { class: 'adm-toolbar' },
        h('a', { class: 'adm-btn adm-btn--primary', href: '#new' }, `새 ${noun}`),
        categories.length
          ? select('분류', [{ value: '', label: '전체' }, ...categories.map((c) => ({ value: c, label: c }))], 'category')
          : null,
        select('상태', STATUS_OPTIONS, 'status'),
      ),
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
      status.textContent = `${rows.length}건${more.hidden ? '' : ' (더 있음)'}`;
      for (const row of rows) list.append(card(row));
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

  function card(row: Row): HTMLElement {
    const published = row.status === 'published';
    const badges = [
      published ? '발행' : '임시저장',
      str(row.category),
      row.pinned === true ? '상단 고정' : '',
      type !== 'admission' && !ctx.scope ? ctx.centerName(row.center_id as string | null) : '',
    ].filter(Boolean);
    const href = published ? postPath({ id: row.id, type, center_id: (row.center_id as string | null) ?? null }) : null;
    return h(
      'li',
      { class: `adm-card${published ? '' : ' adm-card--muted'}`, 'data-post-id': String(row.id) },
      h('p', { class: 'adm-card__title' }, str(row.title) || '(제목 없음)'),
      h('p', { class: 'adm-badges' }, badges.map((b) => h('span', { class: 'adm-badge' }, b))),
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

  function openEditor(row: Row | null): void {
    const isNew = row === null;
    const original = {
      cover: row ? str(row.cover_url) || null : null,
      images: row ? toImages(row.images) : [],
      files: row ? toFiles(row.attachments) : [],
    };
    let cover: string | null = original.cover;
    let images: PostImage[] = [...original.images];
    let files: PostFile[] = [...original.files];
    /** 이번 편집에서 새로 올린 파일(저장하지 않고 나가면 지운다) */
    const fresh = new Set<string>();
    let dirty = false;
    const status: 'draft' | 'published' = row?.status === 'published' ? 'published' : 'draft';

    const form = h('form', { class: 'adm-form--page adm-post-form', novalidate: true });
    form.addEventListener('input', () => (dirty = true));
    const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });

    const head = h(
      'div',
      { class: 'adm-post-head' },
      h('a', { class: 'adm-btn', href: '#' }, '← 목록으로'),
      h('p', { class: 'adm-post-state', 'data-post-state': '' }),
    );
    const stateText = () =>
      head.querySelector<HTMLElement>('[data-post-state]')!.replaceChildren(
        h('span', { class: 'adm-badge' }, status === 'published' ? '발행됨' : isNew ? '새 글' : '임시저장'),
        row && status === 'published' && row.published_at ? ` 발행 ${formatDateTime(str(row.published_at))}` : '',
      );
    stateText();

    // 센터
    let centerSelect: HTMLSelectElement | null = null;
    if (type !== 'admission' && ctx.isOwner) {
      const id = uid('center');
      centerSelect = h(
        'select',
        { id, class: 'adm-input', 'data-field': 'center_id' },
        type === 'notice' ? h('option', { value: '' }, '통합 (5개 센터 공통)') : h('option', { value: '' }, '센터를 고르세요'),
        ctx.centers.map((c) => h('option', { value: c.id }, c.name)),
      );
      centerSelect.value = row ? str(row.center_id) : (ctx.scope ?? '');
      form.append(field('센터', id, centerSelect, type === 'notice' ? '통합을 고르면 통합 메인과 5개 센터 공지사항에 함께 보입니다.' : null));
    }
    const centerId = (): string | null => {
      if (type === 'admission') return null;
      if (!ctx.isOwner) return ctx.admin.center_id;
      return centerSelect?.value || null;
    };

    // 제목
    const titleId = uid('title');
    const title = h('input', { id: titleId, type: 'text', class: 'adm-input', maxlength: 200, value: row ? str(row.title) : '', 'data-field': 'title' });
    form.append(field('제목', titleId, title, null, true));

    // 분류
    let category: HTMLSelectElement | null = null;
    if (categories.length) {
      const id = uid('category');
      category = h(
        'select',
        { id, class: 'adm-input', 'data-field': 'category' },
        h('option', { value: '' }, '분류를 고르세요'),
        categories.map((c) => h('option', { value: c }, c)),
      );
      const current = row ? str(row.category) : '';
      if (current && !categories.includes(current)) category.append(h('option', { value: current }, `${current} (목록에 없는 분류)`));
      category.value = current;
      form.append(field('분류', id, category, null, true));
    }

    // 요약
    const summaryId = uid('summary');
    const summary = h('textarea', { id: summaryId, class: 'adm-input adm-textarea adm-textarea--short', rows: 2, maxlength: 300, 'data-field': 'summary' });
    summary.value = row ? str(row.summary) : '';
    form.append(field('요약', summaryId, summary, '목록과 검색 결과 설명에 쓰입니다. 비우면 본문 앞부분을 씁니다.'));

    // 본문 + 미리보기
    const bodyId = uid('body');
    const bodyArea = h('textarea', { id: bodyId, class: 'adm-input adm-textarea adm-textarea--body', rows: 14, 'data-field': 'body', 'aria-describedby': `${bodyId}-help` });
    bodyArea.value = row ? str(row.body) : '';
    const preview = h('div', { class: 'adm-preview', hidden: true, 'data-preview': '' });
    const previewBtn = h('button', { type: 'button', class: 'adm-btn', 'aria-expanded': 'false', 'data-preview-toggle': '' }, '미리보기');
    previewBtn.addEventListener('click', () => {
      const open = preview.hidden;
      preview.hidden = !open;
      previewBtn.setAttribute('aria-expanded', String(open));
      previewBtn.textContent = open ? '미리보기 닫기' : '미리보기';
      if (open) drawPreview();
    });
    bodyArea.addEventListener('input', () => {
      if (!preview.hidden) drawPreview();
    });
    form.append(
      h(
        'div',
        { class: 'adm-field' },
        h('label', { for: bodyId }, '본문'),
        bodyArea,
        h('p', { class: 'adm-help', id: `${bodyId}-help` }, BODY_HELP),
        h('div', { class: 'adm-form__actions' }, previewBtn),
        preview,
      ),
    );

    function drawPreview(): void {
      const t = title.value.trim() || '(제목 없음)';
      const bodyEl = h('div', { class: 'adm-preview__body' });
      const gallery = h('div', { class: 'adm-preview__body' });
      renderBody(bodyEl, gallery, bodyArea.value, images);
      const parts: (HTMLElement | null)[] = [
        h('p', { class: 'adm-help' }, '미리보기 — 방문자 화면과 같은 규칙으로 그립니다.'),
        category?.value ? h('p', { class: 'adm-preview__meta' }, category.value) : null,
        h('p', { class: 'adm-preview__title' }, t),
        cover ? h('img', { class: 'adm-preview__cover', src: cover, alt: '' }) : null,
        bodyEl,
        gallery,
      ];
      preview.replaceChildren(...parts.filter((el): el is HTMLElement => el !== null));
    }

    // 대표 이미지
    const coverBox = h('div', { class: 'adm-media' });
    const coverId = uid('cover');
    const coverInput = h('input', { id: coverId, type: 'file', accept: 'image/*', class: 'adm-file' });
    const coverState = h('p', { class: 'adm-help', role: 'status' });
    coverInput.addEventListener('change', async () => {
      const file = coverInput.files?.[0];
      if (!file) return;
      coverState.textContent = '올리는 중…';
      try {
        const up = await uploadMedia(ctx.supabase, file, centerId(), 'posts');
        fresh.add(up.url);
        cover = up.url;
        dirty = true;
        coverState.textContent = '올렸습니다. 저장해야 글에 반영됩니다.';
        drawCover();
      } catch (err) {
        coverState.textContent = err instanceof Error ? err.message : String(err);
      }
      coverInput.value = '';
    });
    const drawCover = () => {
      coverBox.replaceChildren(
        cover
          ? h(
              'div',
              { class: 'adm-media__item' },
              h('img', { class: 'adm-thumb', src: cover, alt: '대표 이미지 미리보기', width: 96, height: 64 }),
              h('button', { type: 'button', class: 'adm-btn', onclick: () => ((cover = null), (dirty = true), drawCover()) }, '대표 이미지 빼기'),
            )
          : h('p', { class: 'adm-help' }, '대표 이미지가 없습니다. 카드에는 빈 바탕이 보입니다.'),
      );
    };
    drawCover();
    form.append(
      h(
        'fieldset',
        { class: 'adm-fieldset' },
        h('legend', {}, '대표 이미지'),
        coverBox,
        h('label', { for: coverId, class: 'adm-insert__label' }, '이미지 고르기'),
        coverInput,
        coverState,
        h('p', { class: 'adm-help' }, '목록 카드와 공유 미리보기에 쓰입니다. 올릴 때 긴 변 2000px WebP 로 바뀝니다.'),
      ),
    );

    // 본문 이미지
    const imageList = h('ul', { class: 'adm-media-list', 'aria-label': '본문 이미지' });
    const imagesId = uid('images');
    const imagesInput = h('input', { id: imagesId, type: 'file', accept: 'image/*', multiple: true, class: 'adm-file' });
    const imagesState = h('p', { class: 'adm-help', role: 'status' });
    imagesInput.addEventListener('change', async () => {
      const picked = [...(imagesInput.files ?? [])];
      imagesInput.value = '';
      for (const [i, file] of picked.entries()) {
        imagesState.textContent = `올리는 중… (${i + 1}/${picked.length})`;
        try {
          const up = await uploadMedia(ctx.supabase, file, centerId(), 'posts');
          fresh.add(up.url);
          images.push({ url: up.url, alt: '', width: up.width, height: up.height });
          dirty = true;
          drawImages();
        } catch (err) {
          imagesState.textContent = err instanceof Error ? err.message : String(err);
          return;
        }
      }
      imagesState.textContent = picked.length ? '올렸습니다. 각 이미지에 설명을 적어 주세요.' : '';
    });
    const drawImages = () => {
      imageList.replaceChildren(
        ...images.map((img, i) => {
          const altId = uid('alt');
          const alt = h('input', { id: altId, type: 'text', class: 'adm-input', value: img.alt, maxlength: 200 });
          alt.addEventListener('input', () => (img.alt = alt.value.trim()));
          const move = (dir: -1 | 1) => {
            const j = i + dir;
            [images[i], images[j]] = [images[j], images[i]];
            dirty = true;
            drawImages();
          };
          return h(
            'li',
            { class: 'adm-media__item adm-media__item--image' },
            h('img', { class: 'adm-thumb', src: img.url, alt: `본문 이미지 ${i + 1}`, width: 96, height: 64 }),
            h('div', { class: 'adm-field' }, h('label', { for: altId }, `${i + 1}번 이미지 설명`), alt),
            h(
              'div',
              { class: 'adm-form__actions' },
              h('button', { type: 'button', class: 'adm-btn', onclick: () => insertImage(img) }, '본문에 넣기'),
              h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': `${i + 1}번 이미지 위로`, disabled: i === 0, onclick: () => move(-1) }, '↑'),
              h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': `${i + 1}번 이미지 아래로`, disabled: i === images.length - 1, onclick: () => move(1) }, '↓'),
              h('button', { type: 'button', class: 'adm-btn', onclick: () => ((images = images.filter((_, k) => k !== i)), (dirty = true), drawImages()) }, '빼기'),
            ),
          );
        }),
      );
    };
    const insertImage = (img: PostImage) => {
      const line = `![${img.alt.replace(/[[\]\n]/g, ' ')}](${img.url})`;
      const at = bodyArea.selectionEnd ?? bodyArea.value.length;
      const before = bodyArea.value.slice(0, at);
      const after = bodyArea.value.slice(at);
      const lead = before && !before.endsWith('\n') ? '\n' : '';
      bodyArea.value = `${before}${lead}${line}\n${after}`;
      dirty = true;
      imagesState.textContent = '본문에 이미지 줄을 넣었습니다. 본문에 넣지 않은 이미지는 본문 아래에 순서대로 붙습니다.';
      if (!preview.hidden) drawPreview();
    };
    drawImages();
    form.append(
      h(
        'fieldset',
        { class: 'adm-fieldset' },
        h('legend', {}, '본문 이미지'),
        imageList,
        h('label', { for: imagesId, class: 'adm-insert__label' }, '이미지 올리기(여러 장 가능)'),
        imagesInput,
        imagesState,
      ),
    );

    // 첨부(PDF)
    const fileList = h('ul', { class: 'adm-media-list', 'aria-label': '첨부 파일' });
    const filesId = uid('files');
    const filesInput = h('input', { id: filesId, type: 'file', accept: 'application/pdf', multiple: true, class: 'adm-file' });
    const filesState = h('p', { class: 'adm-help', role: 'status' });
    filesInput.addEventListener('change', async () => {
      const picked = [...(filesInput.files ?? [])];
      filesInput.value = '';
      for (const file of picked) {
        if (!(file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
          filesState.textContent = 'PDF 파일만 첨부할 수 있습니다.';
          return;
        }
        filesState.textContent = '올리는 중…';
        try {
          const up = await uploadMedia(ctx.supabase, file, centerId(), 'posts');
          fresh.add(up.url);
          files.push({ url: up.url, name: file.name });
          dirty = true;
          drawFiles();
        } catch (err) {
          filesState.textContent = err instanceof Error ? err.message : String(err);
          return;
        }
      }
      filesState.textContent = picked.length ? '올렸습니다.' : '';
    });
    const drawFiles = () => {
      fileList.replaceChildren(
        ...files.map((f, i) => {
          const nameId = uid('fname');
          const name = h('input', { id: nameId, type: 'text', class: 'adm-input', value: f.name, maxlength: 120 });
          name.addEventListener('input', () => (f.name = name.value.trim() || '첨부 파일'));
          return h(
            'li',
            { class: 'adm-media__item' },
            h('div', { class: 'adm-field' }, h('label', { for: nameId }, `첨부 ${i + 1} 이름`), name),
            h('button', { type: 'button', class: 'adm-btn', onclick: () => ((files = files.filter((_, k) => k !== i)), (dirty = true), drawFiles()) }, '빼기'),
          );
        }),
      );
    };
    drawFiles();
    form.append(
      h(
        'fieldset',
        { class: 'adm-fieldset' },
        h('legend', {}, '첨부 파일(PDF)'),
        fileList,
        h('label', { for: filesId, class: 'adm-insert__label' }, 'PDF 올리기'),
        filesInput,
        filesState,
      ),
    );

    // 상단 고정 · 동의 확인
    const pinnedId = uid('pinned');
    const pinned = h('input', { id: pinnedId, type: 'checkbox', class: 'adm-check__box', checked: row?.pinned === true, 'data-field': 'pinned' });
    form.append(h('div', { class: 'adm-field' }, h('label', { class: 'adm-check', for: pinnedId }, pinned, '목록 맨 위에 고정')));

    const consentId = uid('consent');
    const consent = h('input', { id: consentId, type: 'checkbox', class: 'adm-check__box', checked: row?.consent_confirmed === true, 'data-field': 'consent_confirmed' });
    const consentBox = h(
      'div',
      { class: 'adm-field adm-field--consent', 'data-consent': '' },
      h('label', { class: 'adm-check', for: consentId }, consent, CONSENT_LABEL),
      h('p', { class: 'adm-help' }, '학생 이름·사진·성적이 드러나는 글은 이 확인이 있어야 발행됩니다.'),
    );
    const syncConsent = () => (consentBox.hidden = !needsConsent(category?.value));
    category?.addEventListener('change', syncConsent);
    syncConsent();
    form.append(consentBox);

    // 버튼
    const actions = h('div', { class: 'adm-form__actions adm-post-actions' });
    const drawActions = () => {
      const buttons: (HTMLElement | null)[] = [
        status === 'published'
          ? h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-action': 'save', onclick: () => void save('published') }, '저장')
          : h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-action': 'publish', onclick: () => void save('published') }, '발행'),
        status === 'published'
          ? h('button', { type: 'button', class: 'adm-btn', 'data-action': 'unpublish', onclick: () => void save('draft') }, '발행 취소')
          : h('button', { type: 'button', class: 'adm-btn', 'data-action': 'draft', onclick: () => void save('draft') }, '임시저장'),
        row ? h('button', { type: 'button', class: 'adm-btn adm-btn--danger', 'data-action': 'delete', onclick: () => void remove() }, '삭제') : null,
      ];
      actions.replaceChildren(...buttons.filter((el): el is HTMLElement => el !== null));
    };
    drawActions();
    form.append(errorBox, actions);
    body.append(head, form);

    const fail = (message: string) => {
      errorBox.textContent = message;
      errorBox.hidden = false;
      errorBox.scrollIntoView({ block: 'nearest' });
      for (const b of actions.querySelectorAll('button')) b.disabled = false;
    };

    async function save(next: 'draft' | 'published'): Promise<void> {
      errorBox.hidden = true;
      const center = centerId();
      const t = title.value.trim();
      if (!t) return fail('제목을 입력하세요.');
      if (!scopeAllowed(type, center)) return fail('센터를 고르세요.');
      if (category && !category.value) return fail('분류를 고르세요.');
      const needs = needsConsent(category?.value);
      if (next === 'published' && needs && !consent.checked) return fail(`발행하려면 확인이 필요합니다: ${CONSENT_LABEL}`);
      if (next === 'draft' && status === 'published' && !window.confirm('발행을 취소할까요? 방문자 화면에서 이 글이 빠집니다.')) return;

      for (const b of actions.querySelectorAll('button')) b.disabled = true;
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
      if (result.error) return fail(errorText(result.error));

      // 글에서 빠진 옛 파일 정리(실패해도 저장은 끝났다)
      const kept = new Set([cover, ...images.map((i) => i.url), ...files.map((f) => f.url)].filter(Boolean));
      const old = [original.cover, ...original.images.map((i) => i.url), ...original.files.map((f) => f.url)];
      for (const url of old) if (url && !kept.has(url)) await removeMedia(ctx.supabase, url);
      fresh.clear();
      dirty = false;
      leaveEditor = null;

      const saved = result.data as Row;
      toast(next === 'published' ? (status === 'published' ? '저장했습니다.' : '발행했습니다. 사이트에 바로 보입니다.') : status === 'published' ? '발행을 취소했습니다.' : '임시저장했습니다.');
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
      const all = new Set([original.cover, cover, ...original.images.map((i) => i.url), ...images.map((i) => i.url), ...original.files.map((f) => f.url), ...files.map((f) => f.url)]);
      for (const url of all) if (url) await removeMedia(ctx.supabase, url);
      fresh.clear();
      dirty = false;
      leaveEditor = null;
      toast('삭제했습니다.');
      location.hash = '';
    }

    leaveEditor = async () => {
      if (dirty && !window.confirm('저장하지 않은 내용이 있습니다. 목록으로 갈까요?')) {
        history.replaceState(null, '', row ? `#edit-${row.id}` : '#new');
        return false;
      }
      for (const url of fresh) await removeMedia(ctx.supabase, url);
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

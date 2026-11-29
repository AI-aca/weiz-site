/**
 * 목록 + 편집 대화상자로 이뤄진 관리 화면을 설정 하나로 만든다.
 * 강좌·공지·설명회·합격 실적·시간표·내신분석·후기가 이 엔진을 쓴다(docs/08 메뉴).
 * 센터 범위: 센터 관리자는 자기 센터로 고정, 통합 관리자는 머리글의 센터 선택을 따른다.
 */
import type { AdminContext } from './boot';
import { clear, errorText, fromKstInput, h, notice, toKstInput, toast, uid } from './dom';
import type { Option } from './labels';
import { type MediaKind, removeMedia, uploadMedia } from './media';

export type Row = Record<string, unknown> & { id: string };

interface FieldBase {
  name: string;
  label: string;
  required?: boolean;
  help?: string;
  /** 통합 관리자에게만 보이는 칸 */
  ownerOnly?: boolean;
}

export type Field =
  | (FieldBase & { type: 'text'; placeholder?: string; datalist?: readonly string[]; maxLength?: number })
  | (FieldBase & { type: 'textarea'; placeholder?: string; rows?: number; imageInsert?: boolean })
  | (FieldBase & { type: 'number'; min?: number; placeholder?: string })
  | (FieldBase & { type: 'select'; options: readonly Option[]; emptyLabel?: string; defaultValue?: string })
  | (FieldBase & { type: 'checkbox'; defaultValue?: boolean })
  | (FieldBase & { type: 'datetime' })
  | (FieldBase & { type: 'file'; kind: MediaKind; accept: string });

export interface CardView {
  title: string;
  badges?: string[];
  meta?: string[];
}

export interface Filter {
  column: string;
  label: string;
  options: readonly Option[];
}

export interface ResourceConfig {
  table: string;
  /** 대화상자 제목 등에 쓰는 이름(예: 공지) */
  noun: string;
  /** center_id 가 null(통합)일 수 있는 표: 공지·설명회 */
  allowCommon?: boolean;
  order: { column: string; ascending: boolean }[];
  fields: Field[];
  card: (row: Row, ctx: AdminContext) => CardView;
  emptyText: string;
  filters?: Filter[];
  pageSize?: number;
  /** 같은 센터·같은 그룹 안에서 위/아래 순서 바꾸기(강좌) */
  reorder?: { column: string; groupBy: string };
  /** 새로 등록할 때만 확인 체크(후기 작성자 동의) */
  createConsent?: string;
  /** 저장 직전 값 보정 */
  beforeSave?: (payload: Record<string, unknown>, isNew: boolean) => void;
  /** 목록 위 안내 문단 */
  intro?: string;
}

const DEFAULT_PAGE = 20;

export function mountResource(body: HTMLElement, ctx: AdminContext, config: ResourceConfig): void {
  const pageSize = config.pageSize ?? DEFAULT_PAGE;
  const filterValues: Record<string, string> = {};
  let rows: Row[] = [];
  let loading = false;

  const list = h('ul', { class: 'adm-list', 'aria-live': 'polite' });
  const more = h('button', { type: 'button', class: 'adm-btn adm-more', hidden: true }, '더 보기');
  const status = h('p', { class: 'adm-count', role: 'status' });

  const toolbar = h(
    'div',
    { class: 'adm-toolbar' },
    h('button', { type: 'button', class: 'adm-btn adm-btn--primary', onclick: () => openEditor(null) }, `새 ${config.noun}`),
    (config.filters ?? []).map((f) => {
      const id = uid('filter');
      const select = h(
        'select',
        {
          id,
          class: 'adm-input',
          onchange: (e: Event) => {
            filterValues[f.column] = (e.target as HTMLSelectElement).value;
            void load(true);
          },
        },
        h('option', { value: '' }, '전체'),
        f.options.map((o) => h('option', { value: o.value }, o.label)),
      );
      return h('div', { class: 'adm-filter' }, h('label', { for: id }, f.label), select);
    }),
  );

  if (config.intro) body.append(h('p', { class: 'adm-intro' }, config.intro));
  body.append(toolbar, status, list, more);
  more.addEventListener('click', () => void load(false));

  function scopedQuery() {
    let query = ctx.supabase.from(config.table).select('*');
    if (ctx.scope) query = query.eq('center_id', ctx.scope);
    for (const [column, value] of Object.entries(filterValues)) if (value) query = query.eq(column, value);
    for (const o of config.order) query = query.order(o.column, { ascending: o.ascending, nullsFirst: false });
    return query;
  }

  async function load(reset: boolean): Promise<void> {
    if (loading) return;
    loading = true;
    more.disabled = true;
    if (reset) {
      rows = [];
      clear(list);
      status.textContent = '불러오는 중…';
    }
    const from = rows.length;
    const { data, error } = await scopedQuery().range(from, from + pageSize - 1);
    loading = false;
    more.disabled = false;
    if (error) {
      status.textContent = '';
      list.replaceChildren(h('li', {}, notice(`목록을 불러오지 못했습니다. ${errorText(error)}`, 'error')));
      more.hidden = true;
      return;
    }
    const page = (data ?? []) as Row[];
    rows = rows.concat(page);
    more.hidden = page.length < pageSize;
    renderList();
  }

  function renderList(): void {
    clear(list);
    if (rows.length === 0) {
      status.textContent = '';
      list.append(h('li', {}, notice(config.emptyText)));
      return;
    }
    status.textContent = `${rows.length}건${more.hidden ? '' : ' (더 있음)'}`;
    rows.forEach((row, index) => list.append(renderCard(row, index)));
  }

  function canReorder(row: Row, index: number, dir: -1 | 1): boolean {
    if (!config.reorder || !ctx.scope) return false;
    const neighbor = rows[index + dir];
    return Boolean(neighbor) && neighbor[config.reorder.groupBy] === row[config.reorder.groupBy];
  }

  function renderCard(row: Row, index: number): HTMLElement {
    const view = config.card(row, ctx);
    const hidden = row.is_visible === false;
    const badges = [...(view.badges ?? [])];
    if (!ctx.scope) badges.unshift(ctx.centerName(row.center_id as string | null));
    if (hidden) badges.push('숨김');

    const actions = h(
      'div',
      { class: 'adm-card__actions' },
      h('button', { type: 'button', class: 'adm-btn', onclick: () => openEditor(row) }, '수정'),
      'is_visible' in row
        ? h(
            'button',
            { type: 'button', class: 'adm-btn', onclick: () => void toggleVisible(row) },
            hidden ? '보이기' : '숨기기',
          )
        : null,
      config.reorder && ctx.scope
        ? [
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn adm-btn--icon',
                'aria-label': `${view.title} 위로`,
                disabled: !canReorder(row, index, -1),
                onclick: () => void move(index, -1),
              },
              '↑',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn adm-btn--icon',
                'aria-label': `${view.title} 아래로`,
                disabled: !canReorder(row, index, 1),
                onclick: () => void move(index, 1),
              },
              '↓',
            ),
          ]
        : null,
    );

    return h(
      'li',
      { class: `adm-card${hidden ? ' adm-card--muted' : ''}` },
      h('p', { class: 'adm-card__title' }, view.title || '(제목 없음)'),
      badges.length ? h('p', { class: 'adm-badges' }, badges.map((b) => h('span', { class: 'adm-badge' }, b))) : null,
      (view.meta ?? []).filter(Boolean).map((m) => h('p', { class: 'adm-card__meta' }, m)),
      actions,
    );
  }

  async function toggleVisible(row: Row): Promise<void> {
    const next = row.is_visible === false;
    const { error } = await ctx.supabase.from(config.table).update({ is_visible: next }).eq('id', row.id);
    if (error) {
      toast(errorText(error), 'error');
      return;
    }
    row.is_visible = next;
    renderList();
    toast(next ? '화면에 보이게 했습니다.' : '숨겼습니다. 방문자 화면에서 빠집니다.');
  }

  /** 같은 그룹 안에서 순서를 바꾸고, 그룹 전체를 10 간격으로 다시 매긴다(기본값 0 이 겹친 경우 대비). */
  async function move(index: number, dir: -1 | 1): Promise<void> {
    const reorder = config.reorder;
    if (!reorder || !canReorder(rows[index], index, dir)) return;
    const group = rows[index][reorder.groupBy];
    const target = index + dir;
    [rows[index], rows[target]] = [rows[target], rows[index]];
    const members = rows.filter((r) => r[reorder.groupBy] === group);
    const changes = members
      .map((r, i) => ({ row: r, value: (i + 1) * 10 }))
      .filter(({ row, value }) => row[reorder.column] !== value);
    for (const { row, value } of changes) {
      const { error } = await ctx.supabase.from(config.table).update({ [reorder.column]: value }).eq('id', row.id);
      if (error) {
        toast(errorText(error), 'error');
        await load(true);
        return;
      }
      row[reorder.column] = value;
    }
    renderList();
    toast('순서를 바꿨습니다.');
  }

  // ── 편집 대화상자 ─────────────────────────────────────

  function openEditor(row: Row | null): void {
    const isNew = row === null;
    const dialog = h('dialog', { class: 'adm-dialog', 'aria-labelledby': uid('dlg') });
    const titleId = dialog.getAttribute('aria-labelledby') ?? '';
    const form = h('form', { class: 'adm-form', novalidate: true });
    const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });
    const controls = new Map<string, () => Promise<unknown>>();
    const fileState = new Map<string, { input: HTMLInputElement; old: string | null; remove: HTMLInputElement | null }>();

    // 센터 칸
    let centerSelect: HTMLSelectElement | null = null;
    const currentCenter = (): string | null => {
      if (!ctx.isOwner) return ctx.admin.center_id;
      if (centerSelect) return centerSelect.value || null;
      return ctx.scope;
    };
    if (ctx.isOwner) {
      const id = uid('center');
      const initial = row ? ((row.center_id as string | null) ?? '') : (ctx.scope ?? '');
      centerSelect = h(
        'select',
        { id, class: 'adm-input', required: !config.allowCommon },
        config.allowCommon ? h('option', { value: '' }, '통합 (5개 센터 공통)') : h('option', { value: '' }, '센터를 고르세요'),
        ctx.centers.map((c) => h('option', { value: c.id }, c.name)),
      );
      centerSelect.value = initial;
      form.append(
        h(
          'div',
          { class: 'adm-field' },
          h('label', { for: id }, '센터'),
          centerSelect,
          config.allowCommon
            ? h('p', { class: 'adm-help' }, '통합을 고르면 통합 메인과 5개 센터 페이지에 함께 표시됩니다.')
            : null,
        ),
      );
    }

    for (const field of config.fields) {
      if (field.ownerOnly && !ctx.isOwner) continue;
      const id = uid(field.name);
      const value = row ? row[field.name] : undefined;
      const help = field.help ? h('p', { class: 'adm-help', id: `${id}-help` }, field.help) : null;
      const describedBy = field.help ? `${id}-help` : null;
      const label = h('label', { for: id }, field.label, field.required ? h('span', { class: 'adm-req' }, ' (필수)') : null);

      switch (field.type) {
        case 'text': {
          const listId = field.datalist ? `${id}-list` : null;
          const input = h('input', {
            id, 'data-field': field.name,
            type: 'text',
            class: 'adm-input',
            value: (value as string | null) ?? '',
            required: field.required,
            placeholder: field.placeholder,
            maxlength: field.maxLength,
            list: listId,
            'aria-describedby': describedBy,
          });
          form.append(
            h(
              'div',
              { class: 'adm-field' },
              label,
              input,
              listId ? h('datalist', { id: listId }, (field.datalist ?? []).map((v) => h('option', { value: v }))) : null,
              help,
            ),
          );
          controls.set(field.name, async () => input.value.trim() || null);
          break;
        }
        case 'textarea': {
          const area = h('textarea', {
            id, 'data-field': field.name,
            class: 'adm-input adm-textarea',
            rows: field.rows ?? 8,
            required: field.required,
            placeholder: field.placeholder,
            'aria-describedby': describedBy,
          });
          area.value = (value as string | null) ?? '';
          const extra = field.imageInsert ? imageInsertControl(area, currentCenter) : null;
          form.append(h('div', { class: 'adm-field' }, label, area, extra, help));
          controls.set(field.name, async () => area.value.trim() || null);
          break;
        }
        case 'number': {
          const input = h('input', {
            id, 'data-field': field.name,
            type: 'number',
            inputmode: 'numeric',
            class: 'adm-input',
            value: value === null || value === undefined ? '' : String(value),
            min: field.min,
            required: field.required,
            placeholder: field.placeholder,
            'aria-describedby': describedBy,
          });
          form.append(h('div', { class: 'adm-field' }, label, input, help));
          controls.set(field.name, async () => {
            if (input.value.trim() === '') return null;
            const n = Number(input.value);
            if (!Number.isInteger(n)) throw new Error(`${field.label}: 정수로 입력하세요.`);
            if (field.min !== undefined && n < field.min) throw new Error(`${field.label}: ${field.min} 이상이어야 합니다.`);
            return n;
          });
          break;
        }
        case 'select': {
          const select = h(
            'select',
            { id, 'data-field': field.name, class: 'adm-input', required: field.required, 'aria-describedby': describedBy },
            field.required ? null : h('option', { value: '' }, field.emptyLabel ?? '선택 안 함'),
            field.options.map((o) => h('option', { value: o.value }, o.label)),
          );
          select.value = (value as string | null) ?? field.defaultValue ?? (field.required ? field.options[0]?.value ?? '' : '');
          form.append(h('div', { class: 'adm-field' }, label, select, help));
          controls.set(field.name, async () => select.value || null);
          break;
        }
        case 'checkbox': {
          const input = h('input', {
            id, 'data-field': field.name,
            type: 'checkbox',
            class: 'adm-check__box',
            checked: row ? value === true : (field.defaultValue ?? false),
            'aria-describedby': describedBy,
          });
          form.append(h('div', { class: 'adm-field' }, h('label', { class: 'adm-check', for: id }, input, field.label), help));
          controls.set(field.name, async () => input.checked);
          break;
        }
        case 'datetime': {
          const input = h('input', {
            id, 'data-field': field.name,
            type: 'datetime-local',
            class: 'adm-input',
            value: toKstInput(value as string | null),
            required: field.required,
            'aria-describedby': describedBy,
          });
          form.append(h('div', { class: 'adm-field' }, label, input, h('p', { class: 'adm-help' }, '한국 시간 기준'), help));
          controls.set(field.name, async () => (input.value ? fromKstInput(input.value) : null));
          break;
        }
        case 'file': {
          const old = (value as string | null) ?? null;
          const input = h('input', { id, 'data-field': field.name, type: 'file', class: 'adm-file', accept: field.accept, 'aria-describedby': describedBy });
          const removeId = uid('rm');
          const remove = old ? h('input', { id: removeId, type: 'checkbox', class: 'adm-check__box' }) : null;
          form.append(
            h(
              'div',
              { class: 'adm-field' },
              label,
              old
                ? h(
                    'p',
                    { class: 'adm-help' },
                    '현재 파일: ',
                    h('a', { href: old, target: '_blank', rel: 'noopener', class: 'adm-link' }, '새 창에서 보기'),
                  )
                : null,
              input,
              remove ? h('label', { class: 'adm-check', for: removeId }, remove, '현재 파일 지우기') : null,
              h('p', { class: 'adm-help' }, '이미지는 올릴 때 긴 변 2000px WebP 로 자동 변환됩니다. PDF 는 그대로 올라갑니다(최대 10MB).'),
              help,
            ),
          );
          fileState.set(field.name, { input, old, remove });
          controls.set(field.name, async () => {
            const file = input.files?.[0];
            if (file) return uploadMedia(ctx.supabase, file, currentCenter(), field.kind);
            if (remove?.checked) return null;
            return old;
          });
          break;
        }
      }
    }

    let consent: HTMLInputElement | null = null;
    if (isNew && config.createConsent) {
      const id = uid('consent');
      consent = h('input', { id, type: 'checkbox', class: 'adm-check__box', required: true });
      form.append(h('div', { class: 'adm-field adm-field--consent' }, h('label', { class: 'adm-check', for: id }, consent, config.createConsent)));
    }

    const saveBtn = h('button', { type: 'submit', class: 'adm-btn adm-btn--primary' }, '저장');
    const footer = h(
      'div',
      { class: 'adm-dialog__footer' },
      saveBtn,
      h('button', { type: 'button', class: 'adm-btn', onclick: () => dialog.close() }, '취소'),
      !isNew
        ? h('button', { type: 'button', class: 'adm-btn adm-btn--danger', onclick: () => void remove() }, '삭제')
        : null,
    );

    dialog.append(
      h(
        'div',
        { class: 'adm-dialog__head' },
        h('h2', { id: titleId, class: 'adm-dialog__title' }, isNew ? `새 ${config.noun}` : `${config.noun} 수정`),
        h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': '닫기', onclick: () => dialog.close() }, '×'),
      ),
      form,
    );
    form.append(errorBox, footer);
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();

    const fail = (message: string) => {
      errorBox.textContent = message;
      errorBox.hidden = false;
      saveBtn.disabled = false;
      saveBtn.textContent = '저장';
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorBox.hidden = true;

      const missing = config.fields.filter((f) => {
        if (!f.required || f.type === 'checkbox' || f.type === 'file') return false;
        const el = form.querySelector<HTMLInputElement>(`[data-field="${f.name}"]`);
        return el ? el.value.trim() === '' : false;
      });
      if (missing.length) return fail(`필수 칸을 채우세요: ${missing.map((f) => f.label).join(', ')}`);
      if (ctx.isOwner && !config.allowCommon && !currentCenter()) return fail('센터를 고르세요.');
      if (consent && !consent.checked) return fail(`확인이 필요합니다: ${config.createConsent}`);

      saveBtn.disabled = true;
      saveBtn.textContent = '저장 중…';
      const payload: Record<string, unknown> = { center_id: currentCenter() };
      try {
        for (const [name, read] of controls) payload[name] = await read();
      } catch (err) {
        return fail(err instanceof Error ? err.message : String(err));
      }
      config.beforeSave?.(payload, isNew);

      const result = isNew
        ? await ctx.supabase.from(config.table).insert(payload)
        : await ctx.supabase.from(config.table).update(payload).eq('id', row.id);
      if (result.error) return fail(errorText(result.error));

      for (const [name, state] of fileState) {
        if (state.old && payload[name] !== state.old) await removeMedia(ctx.supabase, state.old);
      }
      dialog.close();
      toast('저장했습니다.');
      await load(true);
    });

    async function remove(): Promise<void> {
      if (!row) return;
      if (!window.confirm(`이 ${config.noun}을(를) 삭제할까요? 되돌릴 수 없습니다.`)) return;
      const { error } = await ctx.supabase.from(config.table).delete().eq('id', row.id);
      if (error) return fail(errorText(error));
      for (const [, state] of fileState) if (state.old) await removeMedia(ctx.supabase, state.old);
      dialog.close();
      toast('삭제했습니다.');
      await load(true);
    }
  }

  /** 본문에 이미지를 올려 마크다운 줄(![설명](주소))로 넣는다. 공지 '이미지 첨부'(docs/08). */
  function imageInsertControl(area: HTMLTextAreaElement, center: () => string | null): HTMLElement {
    const id = uid('img');
    const input = h('input', { id, type: 'file', accept: 'image/*', class: 'adm-file' });
    const state = h('p', { class: 'adm-help', role: 'status' });
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      state.textContent = '이미지를 올리는 중…';
      try {
        const url = await uploadMedia(ctx.supabase, file, center(), 'photos');
        const line = `![이미지](${url})`;
        const at = area.selectionEnd ?? area.value.length;
        const before = area.value.slice(0, at);
        const after = area.value.slice(at);
        const lead = before && !before.endsWith('\n') ? '\n' : '';
        area.value = `${before}${lead}${line}\n${after}`;
        state.textContent = '본문에 이미지를 넣었습니다. 저장해야 반영됩니다.';
      } catch (err) {
        state.textContent = err instanceof Error ? err.message : String(err);
      }
      input.value = '';
    });
    return h('div', { class: 'adm-insert' }, h('label', { for: id, class: 'adm-insert__label' }, '본문에 이미지 넣기'), input, state);
  }

  void load(true);
}

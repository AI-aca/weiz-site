/**
 * 방문자 제출함(예약함·수강신청) 공통 화면. docs/08: 예약함이 가장 중요, 모바일 카드형.
 * - 목록: 최신순, 상태 필터, 연락처 일부 가림(010-****-1234)
 * - 상세: 전체 연락처 + 전화 걸기(tel:), 상태 변경(누르면 바로 저장), 관리자 메모
 * - CSV 내보내기: 통합 관리자만, 확인창 후
 * - 지우기(설정 remove — 예약함, ./inquiry-delete.ts): 상세 맨 아래 작은 단추, 확인창 후
 */
import type { AdminContext } from './boot';
import { downloadCsv, toCsv } from './csv';
import { clear, emptyText, errorText, formatPhone, h, loadErrorText, maskPhone, notice, telHref, toast, uid } from './dom';
import { euroRo } from '../josa';
import { revealBox } from './field-error';
import { labelOf, type Option } from './labels';

export type Submission = Record<string, unknown> & { id: string; status: string; parent_phone: string; student_name: string };

export interface SubmissionFilter {
  column: string;
  label: string;
  options: Option[];
}

export interface SubmissionConfig {
  table: string;
  noun: string;
  select: string;
  /** 센터 범위를 거는 칸(수강신청은 강좌를 거친다: courses.center_id) */
  centerColumn: string;
  statuses: readonly Option[];
  filters: (ctx: AdminContext) => Promise<SubmissionFilter[]>;
  centerOf: (row: Submission) => string | null;
  /** badges: 상태 꼬리표 뒤에 붙는 내용 꼬리표(예약함: 관심 분야) — 상태와 구분되게 테두리 없는 옅은 바탕(adm-badge--soft) */
  card: (row: Submission) => { subtitle: string; meta: string[]; badges: string[] };
  /** 값이 Node 면 그대로 넣는다(꼬리표 등). 글은 h() 가 글자로 넣으므로 이스케이프된다 */
  details: (row: Submission, ctx: AdminContext) => [string, string | Node][];
  memoColumn?: string;
  csv: { header: string[]; row: (r: Submission, ctx: AdminContext) => unknown[]; filename: string };
  /** 상태 꼬리표 모양(총괄 결정 D2). 값 → 꼬리표 덧붙임 클래스(adm-badge--wait 등). 없으면 기본 꼬리표 */
  statusTone?: Readonly<Record<string, string>>;
  /** 상세 창 맨 아래 작은 지우기 단추(예약함 — ./inquiry-delete.ts). can 이 false 면 단추가 없다 */
  remove?: SubmissionRemove;
}

export interface SubmissionRemove {
  label: string;
  can: (row: Submission, ctx: AdminContext) => boolean;
  /** 한 번 더 묻는 확인 창 글(window.confirm — 관리자 화면의 다른 지우기와 같은 확인 창) */
  confirm: (row: Submission) => string;
  /** ok: 창을 닫고 알림 띠에 message · 목록 다시 읽기. 실패: 단추 아래 message, reload 면 뒤 목록을 다시 읽고 단추를 끈다(이미 지워짐) */
  run: (row: Submission, ctx: AdminContext) => Promise<{ ok: true; message: string } | { ok: false; message: string; reload?: boolean }>;
}

const PAGE = 20;
const CSV_LIMIT = 5000;

export function mountSubmissions(body: HTMLElement, ctx: AdminContext, config: SubmissionConfig): void {
  const params = new URLSearchParams(location.search);
  const initialStatus = params.get('status');
  let status = config.statuses.some((s) => s.value === initialStatus) ? (initialStatus as string) : '';
  const filterValues: Record<string, string> = {};
  let rows: Submission[] = [];
  let loading = false;

  // 목록 화면 차례(총괄 결정 D4): 단추 줄 → 거르기 줄(칩 · 고르기) → 건수 → 목록. 단추 줄은 CSV 내보내기(통합 관리자만)
  const newRow = h('div', { class: 'adm-toolbar', 'data-list-new': '' });
  const chips = h('div', { class: 'adm-chips', role: 'group', 'aria-label': '상태로 거르기', 'data-list-filter': '' });
  const filterBox = h('div', { class: 'adm-toolbar', 'data-list-filter': '' });
  const count = h('p', { class: 'adm-count', role: 'status' });
  const list = h('ul', { class: 'adm-list' });
  const more = h('button', { type: 'button', class: 'adm-btn adm-more', hidden: true }, '더 보기');
  if (ctx.isOwner) {
    newRow.append(h('button', { type: 'button', class: 'adm-btn', onclick: () => void exportCsv() }, '엑셀용 파일 내려받기'));
    body.append(newRow);
  }
  body.append(chips, filterBox, count, list, more);
  more.addEventListener('click', () => void load(false));

  function renderChips(): void {
    clear(chips);
    for (const option of [{ value: '', label: '전체' }, ...config.statuses]) {
      chips.append(
        h(
          'button',
          {
            type: 'button',
            class: 'adm-chip',
            'aria-pressed': String(status === option.value),
            onclick: () => {
              status = option.value;
              renderChips();
              void load(true);
            },
          },
          option.label,
        ),
      );
    }
  }

  async function setupFilters(): Promise<void> {
    const filters = await config.filters(ctx);
    for (const f of filters) {
      const id = uid('filter');
      filterBox.append(
        h(
          'div',
          { class: 'adm-filter' },
          h('label', { for: id }, f.label),
          h(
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
          ),
        ),
      );
    }
  }

  function query() {
    let q = ctx.supabase.from(config.table).select(config.select);
    if (ctx.scope) q = q.eq(config.centerColumn, ctx.scope);
    if (status) q = q.eq('status', status);
    for (const [column, value] of Object.entries(filterValues)) if (value) q = q.eq(column, value);
    return q.order('created_at', { ascending: false });
  }

  async function load(reset: boolean): Promise<void> {
    if (loading) return;
    loading = true;
    more.disabled = true;
    if (reset) {
      rows = [];
      clear(list);
      count.textContent = '불러오는 중…';
    }
    const from = rows.length;
    const { data, error } = await query().range(from, from + PAGE - 1);
    loading = false;
    more.disabled = false;
    if (error) {
      count.textContent = '';
      list.replaceChildren(h('li', {}, notice(`목록을 불러오지 못했습니다. ${loadErrorText(error)}`, 'error')));
      more.hidden = true;
      return;
    }
    const page = (data ?? []) as unknown as Submission[];
    rows = rows.concat(page);
    more.hidden = page.length < PAGE;
    renderList();
  }

  function renderList(): void {
    clear(list);
    if (rows.length === 0) {
      count.textContent = '';
      const filtered = status !== '' || Object.values(filterValues).some(Boolean);
      list.append(h('li', {}, notice(emptyText(config.noun, filtered))));
      return;
    }
    count.textContent = `${rows.length}건${more.hidden ? '' : ' (더 있음)'}`;
    for (const row of rows) list.append(renderCard(row));
  }

  /** 상태 꼬리표 — 목록 카드와 상세 창이 같은 모양(총괄 결정 D2) */
  function statusBadge(value: string): HTMLElement {
    const tone = config.statusTone?.[value];
    return h('span', { class: `adm-badge${tone ? ` ${tone}` : ''}`, 'data-status-badge': value }, labelOf(config.statuses, value));
  }

  function renderCard(row: Submission): HTMLElement {
    const view = config.card(row);
    return h(
      'li',
      {},
      h(
        'button',
        {
          type: 'button',
          class: `adm-card adm-card--button${row.status === 'new' ? ' adm-card--new' : ''}`,
          'aria-haspopup': 'dialog',
          'data-row-id': row.id,
          onclick: () => openDetail(row),
        },
        // 꼬리표 줄을 제목 위에(총괄 결정 D1 — 모든 목록 카드 같은 차례)
        h(
          'span',
          { class: 'adm-badges' },
          statusBadge(row.status),
          ctx.scope ? null : h('span', { class: 'adm-badge' }, ctx.centerName(config.centerOf(row))),
          view.badges.map((b) => h('span', { class: 'adm-badge adm-badge--soft' }, b)),
        ),
        h('span', { class: 'adm-card__title' }, `${row.student_name} · ${view.subtitle}`),
        h('span', { class: 'adm-card__meta' }, maskPhone(row.parent_phone)),
        view.meta.filter(Boolean).map((m) => h('span', { class: 'adm-card__meta' }, m)),
      ),
    );
  }

  function openDetail(row: Submission): void {
    const titleId = uid('dlg');
    const dialog = h('dialog', { class: 'adm-dialog', 'aria-labelledby': titleId });
    const tel = telHref(row.parent_phone);

    const statusGroup = h('div', { class: 'adm-chips', role: 'group', 'aria-labelledby': `${titleId}-st` });
    const statusNow = h('p', { class: 'adm-badges', 'data-detail-status': '' });
    // 서버가 상태 바꾸기를 거절한 글: 상태 단추 바로 아래(알림 띠는 열린 창 뒤에 깔려 보이지 않는다 — PR #149 후속, 메모 저장과 같은 방식)
    const statusError = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-status-error': '' });
    // 바꾼 결과도 창 안에(알림 띠는 창 뒤라 보이지도 읽히지도 않는다)
    const statusDone = h('p', { class: 'adm-help', role: 'status', hidden: true, 'data-status-done': '' });
    const renderStatus = () => {
      statusNow.replaceChildren(statusBadge(row.status));
      clear(statusGroup);
      for (const option of config.statuses) {
        statusGroup.append(
          h(
            'button',
            {
              type: 'button',
              class: 'adm-chip',
              'aria-pressed': String(row.status === option.value),
              onclick: () => void changeStatus(option.value),
            },
            option.label,
          ),
        );
      }
    };

    async function changeStatus(value: string): Promise<void> {
      if (value === row.status) return;
      statusError.hidden = true;
      statusDone.hidden = true;
      const { error } = await ctx.supabase.from(config.table).update({ status: value }).eq('id', row.id);
      if (error) {
        statusError.textContent = errorText(error);
        statusError.hidden = false;
        revealBox(statusError);
        return;
      }
      row.status = value;
      renderStatus();
      renderList();
      const label = labelOf(config.statuses, value);
      statusDone.textContent = `상태를 "${label}"${euroRo(label)} 바꿨습니다.`;
      statusDone.hidden = false;
    }

    let memoBlock: HTMLElement | null = null;
    const memoColumn = config.memoColumn;
    if (memoColumn) {
      const id = uid('memo');
      const area = h('textarea', { id, class: 'adm-input adm-textarea', rows: 4 });
      area.value = typeof row[memoColumn] === 'string' ? (row[memoColumn] as string) : '';
      const save = h('button', { type: 'button', class: 'adm-btn' }, '메모 저장');
      // 서버가 거절한 글: [메모 저장] 바로 아래(단추 가까이 — 총괄 결정 2026-12-15, 4초 뒤 사라지는 알림 띠 대신)
      const memoError = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-memo-error': '' });
      const memoDone = h('p', { class: 'adm-help', role: 'status', hidden: true, 'data-memo-done': '' });
      save.addEventListener('click', async () => {
        memoError.hidden = true;
        memoDone.hidden = true;
        save.disabled = true;
        const value = area.value.trim() || null;
        const { error } = await ctx.supabase.from(config.table).update({ [memoColumn]: value }).eq('id', row.id);
        save.disabled = false;
        if (error) {
          memoError.textContent = errorText(error);
          memoError.hidden = false;
          revealBox(memoError);
          return;
        }
        row[memoColumn] = value;
        memoDone.textContent = '메모를 저장했습니다.';
        memoDone.hidden = false;
      });
      memoBlock = h(
        'div',
        { class: 'adm-field' },
        // 비우면 null 로 저장(아래 메모 저장) — (선택)(총괄 결정 D3)
        h('label', { for: id }, '관리자 메모', h('span', { class: 'adm-req' }, ' (선택)')),
        area,
        h('p', { class: 'adm-help' }, '방문자에게는 보이지 않습니다.'),
        save,
        memoError,
        memoDone,
      );
    }

    /** 맨 아래 작은 [이 ○○ 지우기]: 확인 창 → 지우기 → 창 닫고 목록 · 건수 다시 읽기. 실패 글은 단추 바로 아래 */
    let removed = false;
    function removeBlock(): HTMLElement | null {
      const remove = config.remove;
      if (!remove || !remove.can(row, ctx)) return null;
      const removeError = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-delete-error': '' });
      const btn = h('button', { type: 'button', class: 'adm-btn adm-btn--small adm-btn--danger', 'data-delete-row': '' }, remove.label);
      btn.addEventListener('click', async () => {
        removeError.hidden = true;
        if (!window.confirm(remove.confirm(row))) return;
        btn.disabled = true;
        const result = await remove.run(row, ctx);
        if (result.ok) {
          removed = true;
          dialog.close();
          toast(result.message);
          await load(true);
          return;
        }
        // 이미 지워진 줄이면 단추를 끈 채로 두고 뒤 목록을 다시 읽는다(창은 열어 둬 글을 읽게)
        btn.disabled = result.reload === true;
        removeError.textContent = result.message;
        removeError.hidden = false;
        revealBox(removeError);
        if (result.reload) void load(true);
      });
      return h('div', { class: 'adm-detail__remove', 'data-delete-block': '' }, btn, removeError);
    }

    dialog.append(
      h(
        'div',
        { class: 'adm-dialog__head' },
        h('h2', { id: titleId, class: 'adm-dialog__title' }, `${row.student_name} ${config.noun}`),
        h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': '닫기', onclick: () => dialog.close() }, '×'),
      ),
      h(
        'div',
        { class: 'adm-detail' },
        statusNow,
        tel
          ? h('a', { class: 'adm-btn adm-btn--primary adm-btn--block adm-call', href: tel }, `전화 걸기 ${formatPhone(row.parent_phone)}`)
          : h('p', { class: 'adm-notice' }, `연락처: ${row.parent_phone || '—'}`),
        h('p', { class: 'adm-detail__label', id: `${titleId}-st` }, '상태 (누르면 바로 저장)'),
        statusGroup,
        statusError,
        statusDone,
        h(
          'dl',
          { class: 'adm-dl' },
          config.details(row, ctx).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v || '—')]),
        ),
        memoBlock,
        removeBlock(),
      ),
    );
    renderStatus();

    dialog.addEventListener('close', () => {
      dialog.remove();
      // 지운 줄: 카드가 곧 사라지므로 건수 줄로 초점을 돌려준다(목록을 다시 그린 뒤에도 남는 곳)
      if (removed) {
        count.tabIndex = -1;
        count.focus();
        return;
      }
      // 상태를 바꾸면 목록이 다시 그려져 연 카드가 바뀐다 — 같은 줄의 새 카드로 초점을 돌려준다(없으면 건수 줄)
      const back = list.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(row.id)}"]`);
      if (back) back.focus();
      else if (!document.activeElement || document.activeElement === document.body) {
        count.tabIndex = -1;
        count.focus();
      }
    });
    document.body.append(dialog);
    dialog.showModal();
  }

  async function exportCsv(): Promise<void> {
    if (!ctx.isOwner) return;
    const where = ctx.scope ? ctx.centerName(ctx.scope) : '5개 센터 전체';
    const ok = window.confirm(
      `${where} ${config.noun} 목록(지금 고른 조건대로)을 엑셀에서 열 수 있는 파일로 내려받습니다.\n개인정보가 들어 있습니다. 파일은 업무용 기기에만 저장하고, 쓴 뒤에는 지우세요.\n계속할까요?`,
    );
    if (!ok) return;
    const all: Submission[] = [];
    for (let from = 0; from < CSV_LIMIT; from += 1000) {
      const { data, error } = await query().range(from, from + 999);
      if (error) {
        toast(`내려받을 목록을 불러오지 못했습니다. ${loadErrorText(error)}`, 'error');
        return;
      }
      const page = (data ?? []) as unknown as Submission[];
      all.push(...page);
      if (page.length < 1000) break;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsv(`${config.csv.filename}-${ctx.scope ?? 'all'}-${stamp}.csv`, toCsv(config.csv.header, all.map((r) => config.csv.row(r, ctx))));
    toast(`${all.length}건을 내려받았습니다.`);
  }

  renderChips();
  void setupFilters();
  void load(true);
}

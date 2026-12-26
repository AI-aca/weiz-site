/**
 * 목록 + 편집 대화상자로 이뤄진 관리 화면을 설정 하나로 만든다.
 * 설명회·합격 실적이 이 엔진을 쓴다(docs/08 메뉴). 글(공지사항·센터 이야기·입시정보)은 screens/posts.ts.
 * 센터 범위: 센터 관리자는 자기 센터로 고정, 통합 관리자는 머리글의 센터 선택을 따른다.
 * 확인 흐름(supabase/review-flow.sql, ./review.ts):
 *   - 설명회(review: 'events'): 글과 같은 전이표. status 칸(임시저장 · 확인 대기 · 공개)을 보내고, is_visible 은 트리거가 맞춘다.
 *     운영실은 임시저장 · 확인 요청 · 요청 취소 · 내리기, 원장님은 공개 · 고쳐서 공개 · 돌려보내기(사유) · 내리기.
 *   - 실적(review: 'results'): 확인 대기 상태가 없다. 운영실은 숨긴 줄만 넣고 고치며 공개 줄은 내리기만, 공개는 원장님만(is_visible).
 *   - 고칠 때는 읽은 값과 같을 때만 저장한다(이 두 표에는 updated_at 이 없어 모든 칸을 조건으로 건다. 긴 내용은 저장 직전에 다시 읽어 비교 — save.ts). 바뀌었으면 덮어쓰지 않고 알린다.
 *   - DB 가 거절하면 트리거의 한국어 문구를 그대로 보여 준다(dom.ts errorText).
 */
import { ACCESS_TEXT, accessLostText } from './access';
import type { AdminContext } from './boot';
import { HUB_LABEL, canPickCenter, centerLabel, mineWhenAll, pickableCenters } from './my-centers';
import { eventAtNote } from './event-at-note';
import { clear, emptyNotice, errorRow, errorText, fromKstInput, h, loadErrorText, toKstInput, toast, uid } from './dom';
import type { Option } from './labels';
import { centerPhones, confirmGate, hitLine, pastEventHits, publishCheck, verdictText, type CheckField } from './publish-check';
import { updateRowIfSame } from './save';
import { revealBox, showFieldErrors } from './field-error';
import { eulReul } from '../josa';
import { DONE_TEXT, UNPUBLISH_CONFIRM, reasonFieldset, returnedBadge, reviewTimes, statusBadge } from './review-ui';
import {
  ACTION_LABEL,
  EVENT_TEXT,
  RULE_TEXT,
  nextStatus,
  postPlan,
  resultPlan,
  returnReason,
  sendsContent,
  statusOf,
  statusPayload,
  type PostAction,
} from './review';

export type Row = Record<string, unknown> & { id: string };

interface FieldBase {
  name: string;
  label: string;
  required?: boolean;
  /** 필수 칸이 비었을 때 칸 바로 아래 글(칸 이름이 든 글 — 없으면 "필수 칸을 채우세요.") */
  missing?: string;
  help?: string;
  /** 통합 관리자에게만 보이는 칸 */
  ownerOnly?: boolean;
}

export type Field =
  | (FieldBase & { type: 'text'; placeholder?: string; datalist?: readonly string[]; maxLength?: number })
  | (FieldBase & { type: 'textarea'; placeholder?: string; rows?: number })
  | (FieldBase & { type: 'number'; min?: number; placeholder?: string })
  | (FieldBase & { type: 'select'; options: readonly Option[]; emptyLabel?: string; defaultValue?: string })
  | (FieldBase & { type: 'checkbox'; defaultValue?: boolean })
  | (FieldBase & { type: 'datetime' });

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
  /** 대화상자 제목 등에 쓰는 이름(예: 공지) — 창 제목은 "○○ 고치기"(관리자 동사는 고치기, 통합 점검 2 3-4) */
  noun: string;
  /** 고치기 창 제목에만 쓰는 이름(없으면 noun). 설명회 일정은 화면 묶음 이름 "설명회·간담회·행사 고치기"(다듬기 12, 목록 · 빈 목록 글은 noun "일정") */
  editTitleNoun?: string;
  /** center_id 가 null(통합)일 수 있는 표: 설명회 */
  allowCommon?: boolean;
  order: { column: string; ascending: boolean }[];
  fields: Field[];
  card: (row: Row, ctx: AdminContext) => CardView;
  filters?: Filter[];
  pageSize?: number;
  /** 목록 위 안내 문단 */
  intro?: string;
  /** 확인 흐름: 설명회(status 칸) / 실적(is_visible 잠금). 없으면 예전처럼 저장만. */
  review?: 'events' | 'results';
  /** 목록 머리의 [새 …] 대신 보낼 곳(설명회: 글 만들기 — 일정과 안내 글을 함께 만든다) */
  newLink?: { href: string; label: string; note?: string };
  /** 한 쪽을 읽은 뒤 카드에 쓸 덧붙임 자료를 읽는다(설명회: 짝 안내 글 · 신청 수) */
  enrich?: (rows: Row[], ctx: AdminContext) => Promise<void>;
  /** 카드 덧붙임: 줄 · 버튼, editHref 를 주면 [고치기] 대신 그 주소로 간다(짝 일정 → 안내 글). reload: 목록 다시 읽기 */
  cardExtra?: (row: Row, ctx: AdminContext, reload: () => Promise<void>) => { lines?: (HTMLElement | null)[]; actions?: (HTMLElement | null)[]; editHref?: string | null; editLabel?: string };
}

const DEFAULT_PAGE = 20;

/**
 * 공개 버튼 자동 검사(publish-check.ts)가 보는 칸: 화면 설정의 글자 칸(text · textarea) 그대로.
 * 설명회는 제목 · 장소 · 내용, 실적은 카테고리 · 학교. 목록 화면(이 파일)과 확인 대기 화면(screens/review.ts)이 함께 쓴다.
 */
export function checkFields(config: Pick<ResourceConfig, 'fields'>, values: Readonly<Record<string, unknown>>): CheckField[] {
  return config.fields
    .filter((f) => f.type === 'text' || f.type === 'textarea')
    .map((f) => ({ label: f.label, text: typeof values[f.name] === 'string' ? (values[f.name] as string) : null }));
}

/** 확인 대기 화면(screens/review.ts)의 [고쳐서 공개]로 열렸는가. 처리 뒤 확인 대기 목록으로 돌아간다. */
const fromReview = (): boolean => new URLSearchParams(location.search).get('from') === 'review';

export function mountResource(body: HTMLElement, ctx: AdminContext, config: ResourceConfig): void {
  const pageSize = config.pageSize ?? DEFAULT_PAGE;
  const filterValues: Record<string, string> = {};
  let rows: Row[] = [];
  /**
   * 읽기 차례 번호: 늘 마지막 요청만 그린다. 전에는 읽는 중이면 새 요청을 버려(if (loading) return) 읽는 사이 거르기를 바꾸거나
   * 저장 뒤 다시 읽기가 겹치면 화면이 앞 거르기 목록으로 남았다(글 목록 posts.ts · 활동 로그 logs.ts 와 같은 꼴, 점검 229 권고 1)
   */
  let loading = 0;
  /** 창을 닫은 뒤 목록을 다시 그리면 돌려줄 초점(같은 줄 카드의 [고치기] · 새 줄이면 새로 만들기 단추) */
  let refocus: (() => void) | null = null;

  const list = h('ul', { class: 'adm-list', 'aria-live': 'polite' });
  const more = h('button', { type: 'button', class: 'adm-btn adm-more', hidden: true }, '더 보기');
  const status = h('p', { class: 'adm-count', role: 'status' });

  // 목록 화면 차례(총괄 결정 D4): 머리말 → 새로 만들기 단추 줄 → 거르기 줄 → 건수 → 목록
  const newRow = h(
    'div',
    { class: 'adm-toolbar', 'data-list-new': '' },
    config.newLink
      ? h('a', { class: 'adm-btn adm-btn--primary', href: config.newLink.href, 'data-new-link': '' }, config.newLink.label)
      : h('button', { type: 'button', class: 'adm-btn adm-btn--primary', onclick: () => openEditor(null) }, `새 ${config.noun}`),
  );
  const filterEls = (config.filters ?? []).map((f) => {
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
  });
  const filterRow = filterEls.length ? h('div', { class: 'adm-toolbar', 'data-list-filter': '' }, filterEls) : null;

  if (config.intro) body.append(h('p', { class: 'adm-intro' }, config.intro));
  if (config.newLink?.note) body.append(h('p', { class: 'adm-intro', 'data-new-note': '' }, config.newLink.note));
  body.append(newRow);
  if (filterRow) body.append(filterRow);
  body.append(status, list, more);
  more.addEventListener('click', () => void load(false));

  function scopedQuery() {
    let query = ctx.supabase.from(config.table).select('*');
    if (ctx.scope) query = query.eq('center_id', ctx.scope);
    else if (mineWhenAll(ctx)) query = query.in('center_id', mineWhenAll(ctx) as string[]);
    for (const [column, value] of Object.entries(filterValues)) if (value) query = query.eq(column, value);
    for (const o of config.order) query = query.order(o.column, { ascending: o.ascending, nullsFirst: false });
    return query;
  }

  async function load(reset: boolean): Promise<void> {
    const ticket = ++loading;
    more.disabled = true;
    if (reset) {
      rows = [];
      clear(list);
      status.textContent = '불러오는 중…';
    }
    const from = rows.length;
    const { data, error } = await scopedQuery().range(from, from + pageSize - 1);
    if (ticket !== loading) return; // 새로 읽는 중 — 늦게 온 앞 응답은 버린다
    more.disabled = false;
    if (error) {
      status.textContent = '';
      list.replaceChildren(errorRow(`목록을 불러오지 못했습니다. ${loadErrorText(error)}`, () => void load(true)));
      more.hidden = true;
      return;
    }
    const page = (data ?? []) as Row[];
    if (config.enrich) await config.enrich(page, ctx);
    if (ticket !== loading) return;
    rows = rows.concat(page);
    more.hidden = page.length < pageSize;
    renderList();
  }

  function renderList(): void {
    clear(list);
    if (rows.length === 0) {
      status.textContent = '';
      list.append(h('li', {}, emptyNotice(config.noun, Object.values(filterValues).some(Boolean), config.newLink ? `위 [${config.newLink.label}]로 ${config.noun}${eulReul(config.noun)} 만드세요.` : '')));
      return;
    }
    status.textContent = `${rows.length}건${more.hidden ? '' : ' (더 있음)'}`;
    rows.forEach((row) => list.append(renderCard(row)));
    const back = refocus;
    refocus = null;
    back?.();
  }

  function renderCard(row: Row): HTMLElement {
    const view = config.card(row, ctx);
    const badges = [...(view.badges ?? [])];
    if (!ctx.scope) badges.unshift(ctx.centerName(row.center_id as string | null));
    const state = stateOf(row);
    const reason = config.review === 'events' ? returnReason(row) : null;
    const extra = config.cardExtra?.(row, ctx, () => load(true)) ?? {};

    const actions = h(
      'div',
      { class: 'adm-card__actions' },
      extra.editHref
        ? h('a', { class: 'adm-btn', 'data-row-edit': '', href: extra.editHref }, extra.editLabel ?? '열기')
        : h('button', { type: 'button', class: 'adm-btn', 'data-row-edit': '', onclick: () => openEditor(row) }, state.locked ? '열어 보기' : '고치기'),
      ...(extra.actions ?? []),
      state.toggle
        ? h(
            'button',
            { type: 'button', class: 'adm-btn', 'data-row-action': state.toggle, onclick: () => void toggleVisible(row, state.toggle === 'publish') },
            ACTION_LABEL[state.toggle],
          )
        : null,
    );

    return h(
      'li',
      { class: `adm-card${state.muted ? ' adm-card--muted' : ''}${state.status === 'pending' ? ' adm-card--wait' : ''}`, 'data-row-id': row.id, 'data-status': state.status ?? '' },
      // 꼬리표 줄을 제목 위에(총괄 결정 D1)
      h(
        'p',
        { class: 'adm-badges' },
        state.badge,
        reason ? returnedBadge(row) : null,
        badges.map((b) => h('span', { class: 'adm-badge' }, b)),
      ),
      h('p', { class: 'adm-card__title' }, view.title || '(제목 없음)'),
      (view.meta ?? []).filter(Boolean).map((m) => h('p', { class: 'adm-card__meta' }, m)),
      state.times.length ? h('p', { class: 'adm-card__meta', 'data-row-times': '' }, state.times.join(' · ')) : null,
      reason ? h('p', { class: 'adm-return', 'data-return-reason': '' }, `돌려보낸 사유: ${reason}`) : null,
      ...(extra.lines ?? []),
      actions,
    );
  }

  /** 카드에 보일 상태 표시 · 상태 버튼(실적만) · 잠김 여부 */
  function stateOf(row: Row): {
    status: ReturnType<typeof statusOf> | null;
    badge: HTMLElement | null;
    toggle: 'publish' | 'unpublish' | null;
    locked: boolean;
    muted: boolean;
    times: string[];
  } {
    const role = ctx.isOwner ? 'owner' : 'manager';
    if (config.review === 'events') {
      const st = statusOf(row);
      return {
        status: st,
        badge: statusBadge(st, undefined, { 'data-state-badge': st }),
        toggle: null,
        locked: postPlan(role, row, EVENT_TEXT).locked,
        muted: st !== 'published',
        times: reviewTimes(row),
      };
    }
    if (config.review === 'results') {
      const plan = resultPlan(role, row);
      return {
        status: null,
        badge: h('span', { class: `adm-badge${plan.label === '공개' ? ' adm-badge--on' : ''}`, 'data-state-badge': plan.label }, plan.label),
        toggle: plan.toggle,
        locked: plan.locked,
        muted: plan.label !== '공개',
        times: [],
      };
    }
    const hidden = row.is_visible === false;
    return { status: null, badge: hidden ? h('span', { class: 'adm-badge' }, '숨김') : null, toggle: null, locked: false, muted: hidden, times: [] };
  }

  /**
   * 고치기: 읽은 값 그대로일 때만 저장한다(../save.ts updateRowIfSame — 모든 칸, 긴 내용은 다시 읽어 비교).
   * 0줄이 바뀌면 그 사이 다른 곳에서 바뀐 것이다.
   */
  function updateRow(row: Row, values: Record<string, unknown>): Promise<{ message?: string; code?: string } | null> {
    return updateRowIfSame(ctx.supabase, config.table, row, values);
  }

  /**
   * 공개 버튼 자동 검사(publish-check.ts): 글자 칸(설명회: 제목 · 장소 · 내용 / 실적: 카테고리 · 학교).
   * 걸리면 공개하지 않을 이유 문구(걸린 칸 · 문장 · 이유), 통과면 null.
   * 대괄호 글자만 걸렸으면 같은 줄(scope)을 같은 내용으로 한 번 더 누를 때 통과.
   */
  const gate = confirmGate();
  /** 이 창에는 끝 시각 칸이 없다 — 시작 시각을 그대로 두었으면 저장된 끝 시각까지 본다(오늘 하는 중인 일정을 지났다고 묻지 않게) */
  const sameStart = (a: unknown, b: unknown): boolean => typeof a === 'string' && typeof b === 'string' && Date.parse(a) === Date.parse(b);
  const withEnd = (values: Record<string, unknown>, saved: Row | null): Record<string, unknown> => (sameStart(values.event_at, saved?.event_at) ? { ...values, ends_at: saved?.ends_at ?? null } : values);
  async function blockedBy(values: Record<string, unknown>, scope: string, action: 'publish' | 'save' = 'publish', row: Row | null = null): Promise<string | null> {
    // 일정: 이미 지난 날짜로 공개하는 실수를 한 번 묻는다(공개 중인 일정의 날짜를 그대로 두면 묻지 않음)
    const past = config.review === 'events' ? pastEventHits(withEnd(values, row), row && statusOf(row) === 'published' ? row : null) : [];
    const hits = [...publishCheck(checkFields(config, values), { allowPhones: await centerPhones(ctx.supabase) }), ...past];
    // 지난 날짜만 걸렸으면 문구에 날짜가 이미 있다(같은 말을 두 번 하지 않는다)
    const lines = hits.filter((x) => x.kind !== 'past_event').map(hitLine).join(' / ');
    return gate.pass(hits, scope) ? null : [verdictText(hits, action), lines].filter(Boolean).join(' ');
  }

  async function toggleVisible(row: Row, next: boolean): Promise<void> {
    if (!next && !window.confirm(UNPUBLISH_CONFIRM.event)) return;
    const blocked = next ? await blockedBy(row, `list-${String(row.id)}`) : null;
    if (blocked) {
      toast(blocked, 'error');
      return;
    }
    const error = await updateRow(row, { is_visible: next });
    if (error) {
      toast(errorText(error), 'error');
      return;
    }
    toast(next ? '공개했습니다. 사이트에 바로 보입니다.' : '내렸습니다. 방문자 화면에서 빠집니다.');
    await load(true);
  }

  // ── 편집 대화상자 ─────────────────────────────────────

  function openEditor(row: Row | null): void {
    const isNew = row === null;
    const dialog = h('dialog', { class: 'adm-dialog', 'aria-labelledby': uid('dlg') });
    const titleId = dialog.getAttribute('aria-labelledby') ?? '';
    const form = h('form', { class: 'adm-form', novalidate: true });
    const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });
    const controls = new Map<string, () => Promise<unknown>>();

    // 센터 칸(총괄 관리자는 5개 센터 · 통합, 여러 센터를 맡은 센터 관리자는 맡은 센터 가운데 — 센터 1곳이면 칸 없이 그 센터)
    let centerSelect: HTMLSelectElement | null = null;
    const allowCommon = config.allowCommon && ctx.isOwner;
    const currentCenter = (): string | null => {
      if (centerSelect) return centerSelect.value || null;
      if (!ctx.isOwner) return ctx.admin.center_id;
      return ctx.scope;
    };
    if (canPickCenter(ctx)) {
      const id = uid('center');
      const initial = row ? ((row.center_id as string | null) ?? '') : (ctx.scope ?? '');
      centerSelect = h(
        'select',
        { id, class: 'adm-input', required: !allowCommon },
        allowCommon ? h('option', { value: '' }, HUB_LABEL) : h('option', { value: '' }, '센터를 고르세요'),
        pickableCenters(ctx).map((c) => h('option', { value: c.id }, centerLabel(c))),
      );
      centerSelect.value = initial;
      form.append(
        h(
          'div',
          { class: 'adm-field' },
          h('label', { for: id }, '센터'),
          centerSelect,
          allowCommon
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
      // 필수가 아닌 칸은 비우면 null 로 저장된다(아래 controls) — (선택). 체크 칸은 이 이름표를 쓰지 않는다(총괄 결정 D3)
      const label = h('label', { for: id }, field.label, h('span', { class: 'adm-req' }, field.required ? ' (필수)' : ' (선택)'));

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
          form.append(h('div', { class: 'adm-field' }, label, area, help));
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
            if (!Number.isInteger(n)) throw new Error(`${field.label}: 소수점 없는 숫자로 적으세요.`);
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
          form.append(h('div', { class: 'adm-field' }, label, input, h('p', { class: 'adm-help' }, '한국 시간 기준'), eventAtNote(input, { end: () => (sameStart(fromKstInput(input.value), row?.event_at) ? ((row?.ends_at as string | null) ?? null) : null) }), help));
          controls.set(field.name, async () => (input.value ? fromKstInput(input.value) : null));
          break;
        }
      }
    }

    // ── 확인 흐름(설명회 · 실적): 역할 × 상태별 버튼 · 고칠 수 없는 이유 · 돌려보낼 때 사유
    const role = ctx.isOwner ? 'owner' : 'manager';
    const evPlan = config.review === 'events' ? postPlan(role, row, EVENT_TEXT) : null;
    const resPlan = config.review === 'results' ? resultPlan(role, row) : null;
    const locked = evPlan?.locked ?? resPlan?.locked ?? false;
    const note = evPlan?.lockNote ?? resPlan?.note ?? null;
    if (evPlan && row) {
      const st = evPlan.status;
      const reason = returnReason(row);
      form.prepend(
        h('p', { class: 'adm-badges', 'data-dialog-state': st }, statusBadge(st), returnedBadge(row)),
        ...(reason
          ? [h('div', { class: 'adm-return-box', role: 'note', 'data-return-reason': '' }, h('p', { class: 'adm-return-box__t' }, '돌려보낸 사유'), h('p', {}, reason))]
          : []),
      );
    }
    if (note) form.prepend(h('p', { class: 'adm-lock-note', role: 'note', 'data-lock-note': '' }, note));
    let reasonInput: HTMLInputElement | null = null;
    if (evPlan?.actions.includes('return')) {
      const reasonBox = reasonFieldset();
      reasonInput = reasonBox.input;
      form.append(reasonBox.field);
    }
    if (locked) {
      for (const el of form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea')) el.disabled = true;
    }

    const saveBtn = h('button', { type: 'submit', class: 'adm-btn adm-btn--primary', 'data-action': 'save' }, '저장');
    const actionButtons: HTMLButtonElement[] = evPlan
      ? evPlan.actions.map((a) =>
          h('button', { type: 'button', class: `adm-btn${a === evPlan.primary ? ' adm-btn--primary' : ''}`, 'data-action': a, onclick: () => void act(a) }, ACTION_LABEL[a]),
        )
      : resPlan && locked
        ? [h('button', { type: 'button', class: 'adm-btn', 'data-action': 'unpublish', onclick: () => void unpublishResult() }, ACTION_LABEL.unpublish)]
        : resPlan && ctx.isOwner && row && row.is_visible !== true
          ? // 원장님: 숨긴 줄(운영실이 넣은 줄)은 고친 뒤 바로 공개할 수 있다(확인 대기 화면의 [고쳐서 공개]).
            [
              saveBtn,
              h('button', { type: 'button', class: 'adm-btn', 'data-action': 'fix-publish', onclick: () => void fixPublishResult() }, ACTION_LABEL['fix-publish']),
            ]
          : [saveBtn];
    const canDelete = evPlan ? evPlan.canDelete : resPlan ? resPlan.canDelete : !isNew;
    const deleteNote = evPlan?.deleteNote ?? resPlan?.deleteNote ?? null;
    const footer = h(
      'div',
      { class: 'adm-dialog__footer' },
      actionButtons,
      h('button', { type: 'button', class: 'adm-btn', onclick: () => dialog.close() }, '취소'),
      canDelete && !isNew ? h('button', { type: 'button', class: 'adm-btn adm-btn--danger', 'data-action': 'delete', onclick: () => void remove() }, ACTION_LABEL.delete) : null,
    );

    dialog.append(
      h(
        'div',
        { class: 'adm-dialog__head' },
        // 잠긴 창(목록 단추 [열어 보기] — 칸을 고칠 수 없음)은 "… 보기", 고칠 수 있는 창은 "… 고치기"(PR #278 채점 권고 R2)
        h('h2', { id: titleId, class: 'adm-dialog__title' }, isNew ? `새 ${config.noun}` : `${config.editTitleNoun ?? config.noun} ${locked ? '보기' : '고치기'}`),
        h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': '닫기', onclick: () => dialog.close() }, '×'),
      ),
      form,
    );
    form.append(errorBox, footer, ...(deleteNote && !isNew ? [h('p', { class: 'adm-help', 'data-delete-note': '' }, deleteNote)] : []));
    // 닫은 뒤 초점: 같은 줄 카드의 [수정](저장해 목록을 다시 그리면 새 카드의 것), 새 줄 · 지운 줄이면 새로 만들기 단추
    const back = () => {
      const card = row ? list.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(String(row.id))}"] [data-row-edit]`) : null;
      (card ?? newRow.querySelector<HTMLElement>('.adm-btn--primary'))?.focus();
    };
    dialog.addEventListener('close', () => {
      dialog.remove();
      back();
    });
    document.body.append(dialog);
    dialog.showModal();

    const busy = (on: boolean) => {
      for (const b of footer.querySelectorAll<HTMLButtonElement>('[data-action]')) b.disabled = on;
    };
    /**
     * 묶음 상자(단추 줄 위)에 글. 걸린 칸이 있으면 칸 바로 아래에도 · 첫 칸으로 초점, 없으면 상자를 화면 안으로(./field-error.ts).
     * summary: 칸을 고칠 때 남은 칸으로 상자 글을 다시 만드는 법(고친 칸 글이 상자에 남지 않게 — PR #149 후속)
     */
    const fail = (message: string, focus?: HTMLElement | null, fields?: [HTMLElement | null, string][], summary?: (left: string[]) => string) => {
      errorBox.textContent = message;
      errorBox.hidden = false;
      busy(false);
      if (!showFieldErrors(fields ?? [[focus, message]], { box: errorBox, summary })) revealBox(errorBox);
    };
    const fieldEl = (name: string) => form.querySelector<HTMLElement>(`[data-field="${name}"]`);

    /** 칸 값을 모아 요청 값을 만든다. 틀리면 null(칸 오류를 한 번에 모두 보인 뒤). */
    async function collect(): Promise<Record<string, unknown> | null> {
      const missing = config.fields.filter((f) => {
        if (!f.required || f.type === 'checkbox') return false;
        const el = form.querySelector<HTMLInputElement>(`[data-field="${f.name}"]`);
        return el ? el.value.trim() === '' : false;
      });
      // 칸 아래 글은 칸 이름이 든 글(제목을 입력하세요. · 일시를 입력하세요.), 상자는 "필수 칸을 채우세요: 제목, 일시" 그대로
      const missingText = (f: Field) => f.missing ?? '필수 칸을 채우세요.';
      const bad: [HTMLElement | null, string][] = missing.map((f) => [fieldEl(f.name), missingText(f)]);
      const say: string[] = missing.length ? [`필수 칸을 채우세요: ${missing.map((f) => f.label).join(', ')}`] : [];
      // 센터를 고르는 사람(총괄 · 여러 센터)이 비웠고 통합을 받지 않으면(센터 관리자는 통합 없음)
      if (centerSelect && !allowCommon && !currentCenter()) {
        bad.unshift([centerSelect, '센터를 고르세요.']);
        say.unshift('센터를 고르세요.');
      }
      const payload: Record<string, unknown> = { center_id: currentCenter() };
      for (const [name, read] of controls) {
        try {
          payload[name] = await read();
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          bad.push([fieldEl(name), message]);
          say.push(message);
        }
      }
      if (say.length) {
        // 칸을 고치면 남은 칸만으로 상자 글을 다시 만든다(빈 필수 칸은 "필수 칸을 채우세요: 남은 칸", 그 밖은 칸 글 그대로)
        const summary = (left: string[]) => {
          const still = missing.filter((f) => left.includes(missingText(f)) && fieldEl(f.name)?.getAttribute('aria-invalid') === 'true');
          const rest = left.filter((m) => !missing.some((f) => missingText(f) === m));
          // 처음과 같은 차례: 센터 → 빈 필수 칸 → 숫자 칸
          const center = rest.filter((m) => m === '센터를 고르세요.');
          const after = rest.filter((m) => m !== '센터를 고르세요.');
          return [...center, ...(still.length ? [`필수 칸을 채우세요: ${still.map((f) => f.label).join(', ')}`] : []), ...new Set(after)].join(' ');
        };
        fail(say.join(' '), null, bad, summary);
        return null;
      }
      return payload;
    }

    async function finish(message: string): Promise<void> {
      dialog.close();
      toast(message);
      if (fromReview()) {
        location.assign('/admin/review/');
        return;
      }
      refocus = back;
      await load(true);
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (evPlan || locked) return;
      errorBox.hidden = true;
      busy(true);
      const payload = await collect();
      if (!payload) return;
      // 저장한 뒤에도 방문자에게 보이는 줄(원장님이 공개 중인 실적을 고쳐 저장 등)은 공개 버튼과 같은 자동 검사를 거친다.
      if ((payload.is_visible ?? row?.is_visible) === true) {
        // 실제 동작이 저장이므로 확인 문구도 "그대로 저장합니다"
        const blocked = await blockedBy(payload, `edit-${String(row?.id ?? 'new')}`, 'save');
        if (blocked) return fail(blocked);
      }
      const error = isNew ? (await ctx.supabase.from(config.table).insert(payload)).error : await updateRow(row, payload);
      if (error) return fail(errorText(error));
      await finish('저장했습니다.');
    });

    /** 설명회 버튼: 내용과 함께 저장(임시저장 · 확인 요청 · 공개 · 고쳐서 공개) 또는 상태만(요청 취소 · 내리기 · 돌려보내기 · 확인 대기 공개) */
    async function act(action: PostAction): Promise<void> {
      if (!evPlan) return;
      errorBox.hidden = true;
      let values: Record<string, unknown>;
      if (sendsContent(action, evPlan.status)) {
        busy(true);
        const payload = await collect();
        if (!payload) return;
        values = { ...payload, status: nextStatus(action) };
      } else {
        if (!row) return;
        let why = '';
        if (action === 'return') {
          why = reasonInput?.value.trim() ?? '';
          if (!why) return fail(RULE_TEXT.reasonRequired, reasonInput);
        }
        if (action === 'unpublish' && !window.confirm(UNPUBLISH_CONFIRM.event)) return;
        busy(true);
        values = statusPayload(action, why);
      }
      // 공개 · 고쳐서 공개: 저장 전 자동 검사(내용과 함께 보내면 보낼 내용, 상태만 바꾸면 지금 줄의 내용)
      if (nextStatus(action) === 'published') {
        const blocked = await blockedBy(sendsContent(action, evPlan.status) ? values : (row ?? values), `edit-${String(row?.id ?? 'new')}`, 'publish', row);
        if (blocked) return fail(blocked);
      }
      const error = isNew ? (await ctx.supabase.from(config.table).insert(values)).error : await updateRow(row, values);
      if (error) return fail(errorText(error));
      await finish(DONE_TEXT[action]);
    }

    /** 실적 고쳐서 공개(원장님, 숨긴 줄): 칸 값 + is_visible = true. 저장 전 자동 검사. */
    async function fixPublishResult(): Promise<void> {
      if (!row) return;
      errorBox.hidden = true;
      busy(true);
      const payload = await collect();
      if (!payload) return;
      const blocked = await blockedBy(payload, `edit-${String(row.id)}`);
      if (blocked) return fail(blocked);
      const error = await updateRow(row, { ...payload, is_visible: true });
      if (error) return fail(errorText(error));
      await finish('고쳐서 공개했습니다.');
    }

    async function unpublishResult(): Promise<void> {
      if (!row || !window.confirm(UNPUBLISH_CONFIRM.event)) return;
      busy(true);
      const error = await updateRow(row, { is_visible: false });
      if (error) return fail(errorText(error));
      await finish('내렸습니다. 방문자 화면에서 빠집니다.');
    }

    async function remove(): Promise<void> {
      if (!row) return;
      if (!window.confirm(`이 ${config.noun}${eulReul(config.noun)} 지울까요? 되돌릴 수 없습니다.`)) return;
      const { data, error } = await ctx.supabase.from(config.table).delete().eq('id', row.id).select('id');
      if (error) return fail(errorText(error));
      if (data?.length === 0) return fail((await accessLostText(ctx.supabase, typeof row.center_id === 'string' ? row.center_id : null)) ?? ACCESS_TEXT.notDeleted);
      await finish('지웠습니다.');
    }
  }

  /** 주소 #edit-{id}: 그 줄의 편집 대화상자를 연다(확인 대기 화면의 [고쳐서 공개]에서 온다). */
  async function openFromHash(): Promise<void> {
    const m = /^#edit-([\w-]+)$/.exec(location.hash);
    if (!m) return;
    const { data, error } = await ctx.supabase.from(config.table).select('*').eq('id', m[1]).maybeSingle();
    if (error || !data) {
      toast(error ? `불러오지 못했습니다. ${loadErrorText(error)}` : '찾을 수 없습니다. 이미 지워졌을 수 있습니다.', 'error');
      return;
    }
    const row = data as Row;
    if (config.enrich) await config.enrich([row], ctx);
    const href = config.cardExtra?.(row, ctx, () => load(true)).editHref;
    if (href) {
      location.replace(href);
      return;
    }
    openEditor(row);
  }

  void load(true).then(openFromHash);
}

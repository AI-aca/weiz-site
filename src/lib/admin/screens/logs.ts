/**
 * 활동 로그 화면 — /admin/logs/, 총괄 관리자만(Item 155, 원장님 승인 2026-12-17 1안: 관리자 활동만 · 방문자 예약 접수 제외 · 보관 기한 없음).
 *
 * - 메뉴: 설정 묶음 맨 아래(nav.ts, ownerOnly). 센터 관리자는 메뉴가 없고(boot.ts 가 지움) 주소로 와도 boot(ownerOnly)가 막는다.
 *   DB 도 막는다(supabase/audit-logs.sql — 읽기 정책 is_owner() 하나: 센터 관리자 · 비활성 총괄 0줄, 방문자 권한 없음).
 * - 거르기: 기간(오늘 · 최근 7일 기본 · 최근 30일 · 전체 · 직접 선택) · 종류 · 대상 · 센터(통합 포함) · 관리자(시스템 포함). 머리글 센터 선택은
 *   숨기고 이 화면의 센터 고르기 하나만(확인 대기 화면과 같음, 처음 값은 머리글 선택).
 * - 목록: 최신순 30줄씩, [더 보기]는 마지막 줄의 시각 · 번호 다음부터(그 사이 새 기록이 쌓여도 겹치거나 빠지지 않음).
 *   휴대폰은 둥근 카드(꼬리표 · 시각 → 요약 · 상세 → 관리자), 1024px 이상은 표(시각 | 관리자 | 센터 | 종류 | 내용 — 상세는 내용 칸 아래 펼침).
 * - 요약 · 이름 · 부가 정보는 모두 글자로만 넣는다(h() — textContent). 개인정보는 DB 가 처음부터 적지 않는다(실명 · 연락처 · 메모 원문 없음).
 * - 기록은 고치거나 지울 수 없다(단추 없음 — DB 도 42501).
 */
import { centerLabel } from '../my-centers';
import { hideScope, type AdminContext, type Mount } from '../boot';
import { emptyNotice, formatDateTime, h, loadErrorText, notice, uid } from '../dom';
import {
  CATEGORY_OPTIONS,
  CATEGORY_SHORT,
  DEFAULT_PERIOD,
  LOG_COLUMNS,
  PAGE_SIZE,
  PERIOD_OPTIONS,
  ROLE_LABEL,
  TARGET_OPTIONS,
  countText,
  cursorFilter,
  detailLines,
  logsErrorText,
  periodRange,
  periodText,
  type LogRow,
  type Period,
} from '../logs';

/** 센터 고르기의 "통합(공통)" 값 — center_id 가 비어 있는 기록(통합 글 · 계정 · AI 상한 등) */
const COMMON = '__common';
/** 관리자 고르기의 "시스템" 값 — actor_role = system(W-HUB 수신 · 권한 요청 등) */
const SYSTEM = '__system';

interface Filters {
  period: Period;
  from: string;
  to: string;
  category: string;
  target: string;
  center: string;
  actor: string;
}

const initial = (ctx: AdminContext): Filters => ({ period: DEFAULT_PERIOD, from: '', to: '', category: '', target: '', center: ctx.scope ?? '', actor: '' });

export const logsScreen: Mount = (body, ctx) => {
  hideScope();
  let filters = initial(ctx);
  let rows: LogRow[] = [];
  let total: number | null = null;
  let loading = 0;

  const select = (label: string, key: keyof Filters, options: { value: string; label: string }[], allLabel = '전체') => {
    const id = uid('log');
    const el = h(
      'select',
      { id, class: 'adm-input', [`data-log-${key}`]: '' },
      allLabel ? h('option', { value: '' }, allLabel) : null,
      options.map((o) => h('option', { value: o.value }, o.label)),
    );
    el.value = filters[key];
    el.addEventListener('change', () => {
      filters = { ...filters, [key]: el.value };
      if (key === 'period') syncCustom();
      void load(true);
    });
    return { el, box: h('div', { class: 'adm-filter' }, h('label', { for: id }, label), el) };
  };
  const dateInput = (label: string, key: 'from' | 'to') => {
    const id = uid('log');
    const el = h('input', { id, type: 'date', class: 'adm-input', [`data-log-${key}`]: '' });
    el.addEventListener('change', () => {
      filters = { ...filters, [key]: el.value };
      void load(true);
    });
    return { el, box: h('div', { class: 'adm-filter adm-logs-filters__date' }, h('label', { for: id }, label), el) };
  };

  const period = select('기간', 'period', [...PERIOD_OPTIONS], '');
  const from = dateInput('시작일', 'from');
  const to = dateInput('종료일', 'to');
  const category = select('종류', 'category', [...CATEGORY_OPTIONS]);
  const target = select('대상', 'target', [...TARGET_OPTIONS]);
  const center = select('센터', 'center', [{ value: COMMON, label: '통합(공통)' }, ...ctx.centers.map((c) => ({ value: c.id, label: centerLabel(c) }))]);
  const actor = select('관리자', 'actor', [{ value: SYSTEM, label: '시스템' }]);
  const syncCustom = () => {
    const on = filters.period === 'custom';
    from.box.hidden = !on;
    to.box.hidden = !on;
  };
  syncCustom();

  const refresh = h('button', { type: 'button', class: 'adm-btn', 'data-log-refresh': '', onclick: () => void load(true) }, '새로 고침');
  const reset = h(
    'button',
    {
      type: 'button',
      class: 'adm-btn',
      'data-log-reset': '',
      onclick: () => {
        filters = initial(ctx);
        for (const [key, s] of [['period', period], ['category', category], ['target', target], ['center', center], ['actor', actor]] as const) s.el.value = filters[key];
        from.el.value = '';
        to.el.value = '';
        syncCustom();
        void load(true);
      },
    },
    '조건 지우기',
  );

  const count = h('p', { class: 'adm-count', role: 'status', 'data-log-count': '' }, '불러오는 중…');
  const tbody = h('tbody', {});
  const table = h(
    'table',
    { class: 'adm-logs', 'data-log-table': '' },
    h('caption', { class: 'sr-only' }, '활동 로그(최신순)'),
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        ['시각', '관리자', '센터', '종류', '내용'].map((t) => h('th', { scope: 'col' }, t)),
      ),
    ),
    tbody,
  );
  const wrap = h('div', { class: 'adm-logs-wrap', 'data-log-list': '' }, table);
  const empty = h('div', { 'data-log-empty': '' });
  const more = h('button', { type: 'button', class: 'adm-btn adm-more', hidden: true, 'data-log-more': '' }, '더 보기');
  more.addEventListener('click', () => void load(false));

  body.append(
    h('p', { class: 'adm-intro' }, '관리자가 한 일(글 · 일정 · 예약 상태 · 실적 · 센터 정보 · 관리자 계정 · AI 실행)의 기록입니다. 총괄 관리자만 봅니다. 방문자의 예약 접수는 예약함에서 봅니다. 기록은 고치거나 지울 수 없고, 학생 이름 · 연락처 · 메모 내용은 남기지 않습니다.'),
    h(
      'div',
      { class: 'adm-logs-filters', role: 'group', 'aria-label': '활동 로그 거르기', 'data-log-filters': '' },
      period.box,
      from.box,
      to.box,
      category.box,
      target.box,
      center.box,
      actor.box,
      h('div', { class: 'adm-logs-filters__actions' }, refresh, reset),
    ),
    count,
    empty,
    wrap,
    more,
  );

  // 관리자 고르기: 관리자 계정 목록(활성 · 비활성 모두 — 지난 기록의 사람도 고를 수 있게). 못 읽으면 전체 · 시스템만
  void ctx.supabase
    .from('admins')
    .select('id,name,role')
    .order('name')
    .then(({ data }) => {
      const list = (data ?? []) as { id: string; name: string; role: string }[];
      actor.el.append(...list.map((a) => h('option', { value: a.id }, `${a.name} (${ROLE_LABEL[a.role] ?? a.role})`)));
      actor.el.value = filters.actor;
    });

  function query(after: LogRow | null) {
    const range = periodRange(filters.period, Date.now(), filters.from, filters.to);
    if ('error' in range) return { error: range.error };
    let q = ctx.supabase.from('audit_logs').select(LOG_COLUMNS, after ? undefined : { count: 'exact' });
    if (range.from) q = q.gte('created_at', range.from);
    if (range.to) q = q.lt('created_at', range.to);
    if (filters.category) q = q.eq('category', filters.category);
    if (filters.target) q = q.eq('target_type', filters.target);
    if (filters.center === COMMON) q = q.is('center_id', null);
    else if (filters.center) q = q.eq('center_id', filters.center);
    if (filters.actor === SYSTEM) q = q.eq('actor_role', 'system');
    else if (filters.actor) q = q.eq('actor_id', filters.actor);
    if (after) {
      const cursor = cursorFilter(after);
      if (!cursor) return { error: '다음 기록을 찾지 못했습니다. 새로 고침하세요.' };
      q = q.or(cursor);
    }
    return { q: q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(PAGE_SIZE) };
  }

  const isFiltered = () => filters.period !== 'all' || Boolean(filters.category || filters.target || filters.center || filters.actor);

  async function load(resetList: boolean): Promise<void> {
    const ticket = ++loading;
    more.disabled = true;
    if (resetList) {
      rows = [];
      total = null;
      tbody.replaceChildren();
      empty.replaceChildren();
      wrap.hidden = true;
      more.hidden = true;
      count.textContent = '불러오는 중…';
    }
    const built = query(resetList ? null : (rows.at(-1) ?? null));
    if ('error' in built) {
      count.textContent = '';
      empty.replaceChildren(notice(built.error ?? '', 'error'));
      more.disabled = false;
      return;
    }
    const { data, error, count: n } = await built.q;
    if (ticket !== loading) return; // 거르기를 바꿔 새로 읽는 중 — 늦게 온 앞 응답은 버린다
    more.disabled = false;
    if (error) {
      count.textContent = '';
      wrap.hidden = rows.length === 0;
      more.hidden = true;
      const special = logsErrorText(error);
      empty.replaceChildren(notice(special ?? `활동 로그를 불러오지 못했습니다. ${loadErrorText(error)}`, 'error'));
      return;
    }
    const page = (data ?? []) as unknown as LogRow[];
    if (resetList) total = typeof n === 'number' ? n : null;
    rows = rows.concat(page);
    tbody.append(...page.map((r) => rowEl(r, ctx)));
    wrap.hidden = rows.length === 0;
    more.hidden = page.length < PAGE_SIZE || (total !== null && rows.length >= total);
    if (rows.length === 0) {
      count.textContent = '';
      empty.replaceChildren(emptyNotice('활동 로그', isFiltered()));
      return;
    }
    empty.replaceChildren();
    count.textContent = countText(periodText(filters.period, filters.from, filters.to), total, rows.length);
  }

  void load(true);
};

function rowEl(row: LogRow, ctx: AdminContext): HTMLElement {
  const role = ROLE_LABEL[row.actor_role] ?? row.actor_role;
  return h(
    'tr',
    { 'data-log-row': String(row.id), 'data-log-action': row.action },
    h('td', { class: 'adm-logs__time' }, h('time', { datetime: row.created_at }, formatDateTime(row.created_at))),
    h('td', { class: 'adm-logs__actor' }, h('span', { class: 'adm-logs__name' }, row.actor_name), h('span', { class: 'adm-logs__role' }, role)),
    h('td', { class: 'adm-logs__center' }, h('span', { class: 'adm-badge' }, ctx.centerName(row.center_id))),
    h('td', { class: 'adm-logs__kind' }, h('span', { class: 'adm-badge adm-badge--soft', 'data-log-category': row.category }, CATEGORY_SHORT[row.category] ?? row.category)),
    h(
      'td',
      { class: 'adm-logs__summary' },
      h('p', { class: 'adm-logs__text' }, row.summary),
      h(
        'details',
        { class: 'adm-fold adm-logs__fold' },
        h('summary', {}, '자세히'),
        h(
          'dl',
          { class: 'adm-dl' },
          detailLines(row, (id) => ctx.centerName(id)).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]),
        ),
      ),
    ),
  );
}

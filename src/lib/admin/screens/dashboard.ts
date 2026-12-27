/**
 * 대시보드(docs/08 첫 화면): 새 예약 n건, 이번 주 설명회. 수강신청 건수는 뺐다(원장님 결정 2026-11-30).
 * 확인 흐름(2단계-나, 시안 dir-dashboard):
 *   - 원장님(통합 관리자): 첫 칸 "확인 대기 N건" + [확인 대기 열기], "확인 대기 · 오래된 순" 3건 + [확인 대기 N건 모두 보기].
 *     확인 대기는 머리글의 센터 선택과 상관없이 5개 센터 전부(확인 대기 메뉴 건수와 같은 수).
 *   - 운영실(센터 관리자): 자기 센터의 "확인 대기 N건" · "돌려보냄 N건". 건수가 있으면 그 글이 보이는 목록으로 가는 단추를 종류마다
 *     (공지사항 · 센터 이야기 · 설명회·간담회 — review-queue.ts centerReviewCounts, 관리자 점검 F7). 센터 관리자는 확인 대기 화면에 못 들어간다.
 *   이번 주 설명회 카드마다 [설명회·간담회에서 보기](그 일정 열기, 관리자 점검 N4).
 * 조회수 많은 글(Item 156, 원장님 승인 2026-12-17): 이번 주 설명회 아래에 공개 글 5건(조회 1회 이상, 많은 순).
 *   원장님은 머리글 센터 선택을 따르고(전체면 통합 글 포함 모두), 운영실은 자기 센터 글만(RLS 도 같은 범위). 위 요약 칸 수는 그대로.
 * 이번 달 예약 · 센터별(Item 166 가-13): 건수 칸 바로 아래 표 — 센터마다 종류별 건수 · 합계 · 새 예약(아직 상태를 바꾸지 않은 건).
 *   이번 달 = 한국 시간 1일 0시부터 접수, 취소도 세고 숨긴 예약은 세지 않는다(새 예약 건수 칸과 같은 규칙). 원장님은 머리글 센터 선택을 따르고
 *   (전체면 다섯 센터 모두 + 합계 줄), 운영실은 자기 센터 한 줄(ctx.scope · RLS 같은 범위). 줄 칸(center_id · kind · status)만 읽어 화면에서 센다.
 * 새 예약 기준 하나(관리자 점검 1219 A-3): 위 "새 예약" 칸과 표의 "새 예약" 칸 모두 "처리 전(상태 새 예약) · 접수 달과 관계없이 · 숨긴 예약 빼고".
 *   표의 종류 · 합계 칸만 이번 달 접수다. 표의 새 예약 칸은 처리 전 줄의 center_id 만 따로 읽어 센터별로 센다(합계 줄 = 위 칸 숫자). 무엇을 센 것인지 작은 글로.
 * 권한을 기다리는 사람(총괄 결정 2026-12-26): 총괄 관리자에게만 요약 칸 바로 아래 "권한을 기다리는 사람 n명" + [관리자 계정에서 승인하기]. 0명이면 아무것도 없음.
 *   요청 표(admin_approvals)는 브라우저에서 읽을 수 없어 관리자 계정 화면과 같은 함수(invite-admin list)로 센다 — 새 DB 규칙 없음. 센터 관리자는 부르지 않는다.
 * 이번 주 설명회 카드(B-2): 신청 수 · 정원 · 마감(설명회 화면 · 예약함과 같은 count head — ../event-pair.ts applyCount, 글은 ../inbox-more.ts seatLine).
 */
import type { AdminContext } from '../boot';
import { managedCenters } from '../my-centers';
import { emptyText, formatDateTime, formatEventAt, h, loadErrorText, notice } from '../dom';
import { centerReviewCounts, loadQueue, queueCard, type CountPlace } from '../review-queue';
import { readTopViews, viewsCount, type TopView } from '../post-views';
import { HIDDEN_COLUMN, hiddenColumnReady } from '../inquiry-hide';
import { POST_TYPE_LABEL, type PostType } from '../../posts';
import { kstMonthRange } from '../inquiry-find';
import { INQUIRY_KIND } from '../labels';
import { countOpenRequests } from '../edit-request';
import { applyCount } from '../event-pair';
import { seatLine } from '../inbox-more';
import { loadDraft, writeKey } from '../editor/draft-store';
import { callAccounts, type AccountList } from '../accounts';

/** 대시보드 확인 대기 목록에 보이는 건수(시안: 오래된 순 3건) */
const QUEUE_PREVIEW = 3;

/** 이번 주(한국 시간 월요일 0시 ~ 다음 월요일 0시) 구간을 ISO 로 돌려준다. */
export function kstWeekRange(now = new Date()): { start: string; end: string } {
  const kstMs = now.getTime() + 9 * 3600_000;
  const kst = new Date(kstMs);
  const day = (kst.getUTCDay() + 6) % 7; // 월=0 … 일=6
  const mondayKst = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() - day);
  const start = new Date(mondayKst - 9 * 3600_000);
  const end = new Date(start.getTime() + 7 * 86400_000);
  return { start: start.toISOString(), end: end.toISOString() };
}

type StatLink = { href: string; text: string; primary?: boolean };

function stat(label: string, value: string, link: StatLink | StatLink[] | null, extra = '', note: string | null = null): HTMLElement {
  const links = link === null ? [] : Array.isArray(link) ? link : [link];
  const btn = (l: StatLink) => h('a', { class: `adm-btn${l.primary ? ' adm-btn--primary' : ''}`, href: l.href }, l.text);
  return h(
    'div',
    { class: `adm-stat${extra}`, 'data-stat': label },
    h('p', { class: 'adm-stat__label' }, label),
    h('p', { class: 'adm-stat__value' }, value),
    links.length > 1 ? h('div', { class: 'adm-stat__links', 'data-stat-links': '' }, links.map(btn)) : links.length ? btn(links[0]) : null,
    note ? h('p', { class: 'adm-help', 'data-stat-note': '' }, note) : null,
  );
}

/** 센터 관리자 건수 카드의 가는 길: 종류마다 그 글이 보이는 목록(0건 · 볼 화면이 없는 종류는 단추 없음) */
const placeLinks = (at: CountPlace[]): StatLink[] => at.flatMap((p) => (p.href ? [{ href: p.href, text: `${p.label} ${p.n}건 보기` }] : []));
/** 센터 관리자가 볼 화면이 없는 종류(옛 실적 표의 숨긴 줄)는 글로만 알린다 */
const placeNote = (at: CountPlace[]): string | null => {
  const off = at.filter((p) => !p.href);
  return off.length ? off.map((p) => `${p.label} ${p.n}건은 총괄 관리자가 확인합니다.`).join(' ') : null;
};

const countText = (n: number | null) => (n === null ? '—' : `${n}건`);

/** 관리자 글 목록 주소(src/pages/admin) */
const POST_LIST: Readonly<Record<PostType, string>> = { notice: '/admin/notices/', story: '/admin/stories/', admission: '/admin/admission/' };

/** 조회수 많은 글 한 줄: 센터 · 종류 꼬리표 → 제목 → 조회수 → [글 관리에서 보기] */
function viewCard(item: TopView, ctx: AdminContext): HTMLElement {
  return h(
    'li',
    { class: 'adm-card', 'data-top-view': String(item.id) },
    h(
      'p',
      { class: 'adm-badges' },
      item.type === 'admission' ? null : h('span', { class: 'adm-badge' }, ctx.centerName(item.centerId)),
      h('span', { class: 'adm-badge' }, POST_TYPE_LABEL[item.type]),
    ),
    h('p', { class: 'adm-card__title' }, item.title),
    h('p', { class: 'adm-card__meta', 'data-views': String(item.views) }, viewsCount(item.views)),
    h('div', { class: 'adm-card__actions' }, h('a', { class: 'adm-btn', href: `${POST_LIST[item.type]}#edit-${item.id}` }, '글 관리에서 보기')),
  );
}

/** 이번 달 요약에서 한 번에 읽는 줄 수 · 최대(넘으면 안내) */
const MONTH_PAGE = 1000;
const MONTH_MAX = 20000;

type MonthRow = { center_id: string | null; kind: string | null; status: string | null };

/** 위 "새 예약" 칸의 작은 글(A-3 — 표의 새 예약 칸과 같은 기준) */
export const NEW_NOTE = '아직 처리 상태를 바꾸지 않은 예약입니다(접수한 달과 관계없이, 숨긴 예약 빼고).';

export const MONTH_TEXT = {
  title: (label: string) => `이번 달 예약 · 센터별(${label})`,
  help: '종류 · 합계 칸은 이번 달 1일부터 접수한 예약입니다(취소한 예약도 세고, 숨긴 예약은 세지 않음). 새 예약 칸은 접수한 달과 관계없이 아직 처리 상태를 바꾸지 않은 예약이라 위 "새 예약" 숫자와 같습니다.',
  center: '센터',
  total: '합계',
  fresh: '새 예약(전체 기간)',
  /** 표 상자(좁으면 옆으로 밀림 — 키보드로도 밀 수 있게 초점을 받는다) 이름. 칸 제목과 다르게(같은 이름 영역 둘 — axe landmark-unique) */
  tableLabel: '센터별 예약 건수 표',
  all: '전체',
  error: '이번 달 예약을 불러오지 못했습니다.',
  capped: (n: number) => `건수가 많아 앞 ${n}건만 셌습니다.`,
} as const;

/**
 * 이번 달 예약 줄(center_id · kind · status)을 다 읽는다. range 가 null 이면 처리 전(status=new) 줄의 center_id 만 접수 달과 관계없이(A-3 표의 새 예약 칸).
 * 숨김 칸이 없는 DB(묶음 HV 미적용)면 칸 없이 다시
 */
async function readMonth(ctx: AdminContext, range: { gte: string; lt: string } | null, hiddenReady: () => Promise<boolean | null>): Promise<{ rows: MonthRow[]; capped: boolean } | { error: { message?: string; code?: string } }> {
  const read = async (withHidden: boolean) => {
    const rows: MonthRow[] = [];
    for (let from = 0; from < MONTH_MAX; from += MONTH_PAGE) {
      let q = range
        ? ctx.supabase.from('inquiries').select('center_id,kind,status').gte('created_at', range.gte).lt('created_at', range.lt)
        : ctx.supabase.from('inquiries').select('center_id').eq('status', 'new');
      if (ctx.scope) q = q.eq('center_id', ctx.scope);
      if (withHidden) q = q.is(HIDDEN_COLUMN, null);
      const { data, error } = await q.order('created_at', { ascending: false }).range(from, from + MONTH_PAGE - 1);
      if (error) return { error };
      const page = (data ?? []) as MonthRow[];
      rows.push(...page);
      if (page.length < MONTH_PAGE) return { rows, capped: false };
    }
    return { rows, capped: true };
  };
  const first = await read(true);
  if (!('error' in first)) return first;
  return (await hiddenReady()) === false ? read(false) : first;
}

/** 센터별 표: 줄 = 센터(범위 안), 칸 = 종류별 · 합계 · 새 예약. 센터가 둘 이상이면 맨 아래 합계 줄 */
function monthTable(rows: MonthRow[], fresh: MonthRow[], ctx: AdminContext, label: string): HTMLElement {
  // 여러 센터를 맡은 센터 관리자가 "맡은 센터 전체"를 보면 맡은 센터 줄만(Item 166)
  const centers = ctx.scope ? [ctx.scope] : ctx.isOwner ? ctx.centers.map((c) => c.id) : ctx.centers.map((c) => c.id).filter((id) => managedCenters(ctx.admin).includes(id));
  const kinds = INQUIRY_KIND.map((k) => k.value);
  const tally = (pick: (r: MonthRow) => boolean) => {
    const of = rows.filter(pick);
    return [...kinds.map((k) => of.filter((r) => r.kind === k).length), of.length, fresh.filter(pick).length];
  };
  const line = (name: string, nums: number[], id: string | null, foot = false) =>
    h(
      'tr',
      foot ? { 'data-month-total': '' } : { 'data-month-center': id ?? '' },
      h('th', { scope: 'row' }, name),
      nums.map((n, i) => h('td', i === nums.length - 1 && n > 0 ? { 'data-month-new': String(n), class: 'adm-month__new' } : {}, String(n))),
    );
  const body = centers.map((id) => line(ctx.centerName(id), tally((r) => r.center_id === id), id));
  return h(
    'div',
    { class: 'adm-month-wrap', role: 'region', 'aria-label': MONTH_TEXT.tableLabel, tabindex: 0 },
    h(
      'table',
      { class: 'adm-month', 'data-month-table': '' },
      h('caption', { class: 'sr-only' }, MONTH_TEXT.title(label)),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, MONTH_TEXT.center), INQUIRY_KIND.map((k) => h('th', { scope: 'col' }, k.label)), h('th', { scope: 'col' }, MONTH_TEXT.total), h('th', { scope: 'col' }, MONTH_TEXT.fresh))),
      h('tbody', {}, body),
      centers.length > 1 ? h('tfoot', {}, line(MONTH_TEXT.all, tally(() => true), null, true)) : null,
    ),
  );
}

/** 글 만들기에서 쓰다 둔 새 글(이 기기에만) — 첫 화면에서 바로 잇는다. 앞서는 글 목록에 들어가야만 보였다(하루 따라가기 2026-12-25) */
function keptBox(ctx: AdminContext): HTMLElement | null {
  const d = loadDraft(writeKey(ctx.admin.id));
  if (!d) return null;
  return h(
    'div',
    { class: 'adm-local', 'data-dashboard-kept': '' },
    h('p', {}, h('span', { class: 'adm-badge adm-badge--local' }, '이 기기에만 있음'), ` 쓰다 둔 새 글: ${d.fields.title.trim() || '(제목 없음)'}`),
    h('p', { class: 'adm-help' }, `${formatDateTime(new Date(d.savedAt).toISOString())} 자동 보관. 서버에 저장하지 않았습니다.`),
    h('a', { class: 'adm-btn', href: '/admin/write/' }, '이어 하기'),
  );
}

/** 처음 온 센터 관리자(쓴 글 0건)에게만: 첫 화면이 숫자뿐이라 무엇부터 할지 알 수 없었다(첫날 따라가기 2026-12-26). 못 세면 보이지 않는다.
 * 예약만 맡아 글을 쓰지 않는 직원은 [닫기]로 치운다 — 닫은 것은 그 사람 번호로 이 기기에 적는다(같은 기기를 쓰는 다른 직원에게는 보인다) */
const FIRST_CLOSED = 'weiz.admin.first-closed:';
async function firstBox(ctx: AdminContext, after: HTMLElement): Promise<HTMLElement | null> {
  const key = FIRST_CLOSED + ctx.admin.id;
  try {
    if (window.localStorage.getItem(key)) return null;
  } catch {
    // 저장소를 못 쓰면 닫아도 다음에 다시 보인다
  }
  const { count, error } = await ctx.supabase.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', ctx.admin.id);
  if (error || count !== 0) return null;
  const close = h('button', { type: 'button', class: 'adm-btn', 'data-first-close': '' }, '닫기');
  const box = h(
    'section',
    { class: 'adm-local', 'aria-labelledby': 'adm-first', 'data-dashboard-first': '' },
    h('h2', { id: 'adm-first', class: 'adm-h2' }, '처음 오셨나요?'),
    h('p', {}, '글: 글을 쓰고 [확인 요청]을 누르면 총괄 관리자가 확인해 사이트에 공개합니다.'),
    h('p', {}, '예약: 예약함에서 새 예약에 전화한 뒤 상태를 [연락함]이나 [예약확정]으로 바꿉니다.'),
    h('div', { class: 'adm-form__actions' }, h('a', { class: 'adm-btn', href: '/admin/write/?from=notice' }, '첫 글 쓰기'), close),
    h('p', {}, '첫 글을 저장하거나 [닫기]를 누르면 이 안내는 이 기기에서 다시 보이지 않습니다.'),
  );
  close.addEventListener('click', () => {
    try {
      window.localStorage.setItem(key, '1');
    } catch {
      // 이번에만 닫힌다
    }
    box.remove();
    after.tabIndex = -1;
    after.focus({ preventScroll: true });
  });
  return box;
}

/** 공개된 글이 하나도 없는 첫날의 총괄 관리자에게만: 방문자에게 지금 무엇이 보이고 무엇부터 할지(첫날 걷기 2026-12-26). 못 세면 보이지 않는다 */
async function openBox(ctx: AdminContext): Promise<HTMLElement | null> {
  const { count, error } = await ctx.supabase.from('posts').select('id', { count: 'exact', head: true }).eq('status', 'published');
  if (error || count !== 0) return null;
  return h(
    'section',
    { class: 'adm-local', 'aria-labelledby': 'adm-open', 'data-dashboard-open': '' },
    h('h2', { id: 'adm-open', class: 'adm-h2' }, '사이트에 공개된 글이 없습니다'),
    h('p', {}, '방문자에게는 공지사항 · 센터 이야기 · 입시정보 자리에 "준비 중입니다"가 보입니다.'),
    h('p', {}, '글 만들기에서 글을 써서 공개하세요. 센터 관리자가 [확인 요청]한 글은 확인 대기에 모입니다.'),
    h('a', { class: 'adm-btn', href: '/admin/write/' }, '첫 글 쓰기'),
    h('p', {}, '글을 하나라도 공개하면 이 안내는 사라집니다.'),
  );
}

/** 권한을 기다리는 사람(총괄 관리자만). 느린 함수라 다른 칸을 붙잡지 않게 따로 부르고, 셀 수 없으면 0명으로 보이지 않게 그렇게 적는다 */
async function waitingBox(ctx: AdminContext): Promise<HTMLElement | null> {
  const box = (n: string, line: string, help: string | null, link: string) =>
    h(
      'div',
      { class: 'adm-local', role: 'status', 'data-dashboard-access': n },
      h('p', {}, line),
      help ? h('p', {}, help) : null,
      h('a', { class: 'adm-btn', href: '/admin/accounts/' }, link),
    );
  try {
    const { pending } = await callAccounts<Partial<AccountList>>(ctx.supabase, { action: 'list' });
    if (!Array.isArray(pending)) throw new Error('pending 없음');
    if (!pending.length) return null;
    return box(String(pending.length), `권한을 기다리는 사람 ${pending.length}명`, '권한과 센터를 정해 승인해야 그 사람이 관리자 화면에 들어올 수 있습니다.', '관리자 계정에서 승인하기');
  } catch (e) {
    console.warn('권한 요청 수를 읽지 못함:', e);
    return box('unknown', '권한을 기다리는 사람이 있는지 확인하지 못했습니다.', null, '관리자 계정 열기');
  }
}

export async function dashboardScreen(body: HTMLElement, ctx: AdminContext): Promise<void> {
  const stats = h('div', { class: 'adm-stats' }, h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…'));
  const queueBox = ctx.isOwner
    ? h('section', { class: 'adm-section', 'aria-labelledby': 'adm-queue', 'data-dashboard-queue': '' }, h('h2', { id: 'adm-queue', class: 'adm-h2' }, '확인 대기 · 오래된 순'))
    : null;
  const weekBox = h('section', { class: 'adm-section', 'aria-labelledby': 'adm-week' }, h('h2', { id: 'adm-week', class: 'adm-h2' }, '이번 주 일정'));
  const viewsBox = h(
    'section',
    { class: 'adm-section', 'aria-labelledby': 'adm-views', 'data-dashboard-views': '' },
    h('h2', { id: 'adm-views', class: 'adm-h2' }, '조회수 많은 글'),
  );
  const month = kstMonthRange(Date.now());
  const monthBox = h(
    'section',
    { class: 'adm-section', 'aria-labelledby': 'adm-month', 'data-dashboard-month': '' },
    h('h2', { id: 'adm-month', class: 'adm-h2' }, MONTH_TEXT.title(month.label)),
    h('p', { class: 'adm-help' }, MONTH_TEXT.help),
    h('p', { class: 'adm-count', role: 'status', 'data-month-loading': '' }, '불러오는 중…'),
  );
  const kept = keptBox(ctx);
  if (ctx.isOwner) {
    void waitingBox(ctx).then((box) => box && stats.after(box));
    void openBox(ctx).then((box) => box && stats.before(box));
  } else void firstBox(ctx, stats).then((box) => box && stats.before(box));
  body.append(...(kept ? [kept] : []), stats, monthBox, ...(queueBox ? [queueBox] : []), weekBox, viewsBox);

  // 새 예약 수: 숨긴 예약은 빼고 센다(Item 160 숨기기). 숨김 칸이 없는 DB(묶음 HV 미적용)면 칸 없이 다시 센다 — 건수는 HEAD 라 오류 글이 비므로
  // 실패하면 칸이 있는지 한 번 물어본다(../inquiry-hide.ts hiddenColumnReady)
  // 숨김 칸이 있는지는 한 번만 묻는다(새 예약 건수 · 이번 달 표가 같이 쓴다)
  // 예약함에서 상태를 바꾸고 [뒤로]로 돌아오면 브라우저가 옛 화면을 그대로 되살린다 — 옛 건수가 남지 않게 다시 읽는다
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && body.isConnected) location.reload();
  });
  let hiddenAsk: Promise<boolean | null> | null = null;
  const hiddenReady = () => (hiddenAsk ??= hiddenColumnReady(ctx.supabase));
  const countNew = (withHidden: boolean) => {
    let q = ctx.supabase.from('inquiries').select('id', { count: 'exact', head: true }).eq('status', 'new');
    if (ctx.scope) q = q.eq('center_id', ctx.scope);
    return withHidden ? q.is(HIDDEN_COLUMN, null) : q;
  };
  const inquiries = (async () => {
    const first = await countNew(true);
    if (!first.error) return first;
    return (await hiddenReady()) === false ? countNew(false) : first;
  })();

  const { start, end } = kstWeekRange();
  // 정원 · 마감 칸(묶음 SX 의 closed_reason 등)은 DB 마다 달라 * 로 읽는다(설명회 화면과 같게)
  let events = ctx.supabase.from('events').select('*').gte('event_at', start).lt('event_at', end).order('event_at');
  if (ctx.scope) events = events.or(`center_id.eq.${ctx.scope},center_id.is.null`);
  else if (!ctx.isOwner && managedCenters(ctx.admin).length) events = events.or(`center_id.in.(${managedCenters(ctx.admin).join(',')}),center_id.is.null`);

  // 이번 달 요약은 다른 칸을 기다리지 않고 따로 그린다(못 읽으면 이 칸에만 안내)
  void Promise.all([readMonth(ctx, month, hiddenReady), readMonth(ctx, null, hiddenReady)]).then(([m, fresh]) => {
    monthBox.querySelector('[data-month-loading]')?.remove();
    if ('error' in m || 'error' in fresh) {
      monthBox.append(notice(`${MONTH_TEXT.error} ${loadErrorText('error' in m ? m.error : 'error' in fresh ? fresh.error : {})}`, 'error'));
      return;
    }
    monthBox.append(monthTable(m.rows, fresh.rows, ctx, month.label));
    if (m.capped) monthBox.append(h('p', { class: 'adm-help' }, MONTH_TEXT.capped(m.rows.length)));
  });

  // 공개 글 수정 요청(묶음 ER): 알림이 없으므로 확인 대기 숫자 · 목록에 함께 보인다(표가 없는 DB 는 0)
  const [inq, ev, queue, edits, own, top] = await Promise.all([
    inquiries,
    events,
    ctx.isOwner ? loadQueue(ctx.supabase) : null,
    ctx.isOwner ? countOpenRequests(ctx.supabase) : null,
    !ctx.isOwner && ctx.admin.center_id ? centerReviewCounts(ctx.supabase, ctx.scope ? [ctx.scope] : managedCenters(ctx.admin)) : null,
    readTopViews(ctx.supabase, ctx.scope),
  ]);

  // 조회수 많은 글: 못 읽으면 이 칸에만 안내(다른 칸은 그대로)
  if (top.error) {
    viewsBox.append(notice(`조회수를 불러오지 못했습니다. ${loadErrorText(top.error)}`, 'error'));
  } else if (top.items.length === 0) {
    viewsBox.append(notice(emptyText('조회수가 쌓인 글', false)));
  } else {
    viewsBox.append(h('ul', { class: 'adm-list' }, top.items.map((item) => viewCard(item, ctx))));
  }

  const inqCount = inq.error || inq.count === null ? null : inq.count;
  const inquiryStat = stat('새 예약', countText(inqCount), { href: '/admin/inquiries/?status=new', text: '예약함 열기' }, '', NEW_NOTE);
  if (queue) {
    const n = queue.error || edits === null ? null : queue.items.length + edits;
    stats.replaceChildren(stat('확인 대기', countText(n), { href: '/admin/review/', text: '확인 대기 열기', primary: true }, ' adm-stat--wait'), inquiryStat);
  } else if (own) {
    stats.replaceChildren(
      inquiryStat,
      stat('확인 대기', countText(own.pending), placeLinks(own.pendingAt), '', placeNote(own.pendingAt)),
      stat('돌려보냄', countText(own.returned), placeLinks(own.returnedAt), '', placeNote(own.returnedAt)),
    );
  } else {
    stats.replaceChildren(inquiryStat);
  }
  if (inq.error) {
    stats.append(notice(`건수를 불러오지 못했습니다. ${loadErrorText(inq.error as { message?: string })}`, 'error'));
  }

  if (queueBox && queue) {
    if (queue.error) {
      queueBox.append(notice(`확인 대기를 불러오지 못했습니다. ${loadErrorText(queue.error)}`, 'error'));
    } else if (queue.items.length === 0 && !edits) {
      // "아직 …" 대신(처리 끝난 대기열 · 주 단위 목록 — 총괄 결정, 재작업 2)
      queueBox.append(notice(edits === null ? '확인을 기다리는 글이 없습니다. 공개 글 수정 요청 건수는 불러오지 못했습니다.' : '확인을 기다리는 글이 없습니다.'));
    } else if (queue.items.length === 0) {
      queueBox.append(editLine(edits ?? 0));
    } else {
      queueBox.append(
        h('ul', { class: 'adm-list' }, queue.items.slice(0, QUEUE_PREVIEW).map((item) => queueCard(item, ctx))),
        ...(edits ? [editLine(edits)] : []),
        h('a', { class: 'adm-btn adm-more', href: '/admin/review/' }, `확인 대기 ${queue.items.length + (edits ?? 0)}건 모두 보기`),
      );
    }
  }

  if (ev.error) {
    weekBox.append(notice(`일정을 불러오지 못했습니다. ${loadErrorText(ev.error)}`, 'error'));
    return;
  }
  const rows = (ev.data ?? []) as { id: string; title: string; event_at: string; location: string | null; center_id: string | null; capacity?: unknown; is_closed?: unknown; closed_reason?: unknown }[];
  if (rows.length === 0) {
    weekBox.append(notice('이번 주 일정이 없습니다.'));
    return;
  }
  // 신청 수(취소 · 불참 빼고) — 못 세면 "신청 —"
  const applied = await Promise.all(rows.map((r) => applyCount(ctx.supabase, r.id)));
  const seat = (r: (typeof rows)[number], i: number) =>
    seatLine({ capacity: typeof r.capacity === 'number' ? r.capacity : null, count: applied[i] ?? null, closed: r.is_closed === true, reason: typeof r.closed_reason === 'string' ? r.closed_reason : null });
  weekBox.append(
    h(
      'ul',
      { class: 'adm-list' },
      rows.map((r, i) =>
        h(
          'li',
          { class: 'adm-card', 'data-week-event': r.id },
          // 꼬리표 줄을 제목 위에(총괄 결정 D1). 마감이면 꼬리표로도(B-2)
          h('p', { class: 'adm-badges' }, h('span', { class: 'adm-badge' }, ctx.centerName(r.center_id)), r.is_closed === true ? h('span', { class: 'adm-badge adm-badge--wait', 'data-week-closed': '' }, '마감') : null),
          h('p', { class: 'adm-card__title' }, r.title),
          h('p', { class: 'adm-card__meta' }, formatEventAt(r.event_at)),
          r.location ? h('p', { class: 'adm-card__meta' }, r.location) : null,
          h('p', { class: 'adm-card__meta', 'data-week-seat': '' }, seat(r, i)),
          // 그 일정 열기(설명회·간담회 목록의 #edit-{id} — 안내 글이 있는 일정은 글 만들기 화면으로 이어진다, resource.ts openFromHash)
          h('div', { class: 'adm-card__actions' }, h('a', { class: 'adm-btn', href: `/admin/events/#edit-${r.id}`, 'data-week-open': r.id }, '설명회·간담회·행사에서 보기')),
        ),
      ),
    ),
  );
}

/** 대시보드 확인 대기 칸의 수정 요청 한 줄(건수 + 확인 대기 화면으로) */
function editLine(n: number): HTMLElement {
  return h(
    'p',
    { class: 'adm-lock-note', role: 'note', 'data-dash-edit': String(n) },
    `공개 글 수정 요청 ${n}건이 확인을 기다립니다. `,
    h('a', { class: 'adm-btn adm-btn--small', href: '/admin/review/' }, '수정 요청 보기'),
  );
}

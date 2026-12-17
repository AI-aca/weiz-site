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
 */
import type { AdminContext } from '../boot';
import { emptyText, formatDateTime, h, loadErrorText, notice } from '../dom';
import { centerReviewCounts, loadQueue, queueCard, type CountPlace } from '../review-queue';
import { readTopViews, viewsCount, type TopView } from '../post-views';
import { HIDDEN_COLUMN, hiddenColumnReady } from '../inquiry-hide';
import { POST_TYPE_LABEL, type PostType } from '../../posts';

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

export async function dashboardScreen(body: HTMLElement, ctx: AdminContext): Promise<void> {
  const stats = h('div', { class: 'adm-stats' }, h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…'));
  const queueBox = ctx.isOwner
    ? h('section', { class: 'adm-section', 'aria-labelledby': 'adm-queue', 'data-dashboard-queue': '' }, h('h2', { id: 'adm-queue', class: 'adm-h2' }, '확인 대기 · 오래된 순'))
    : null;
  const weekBox = h('section', { class: 'adm-section', 'aria-labelledby': 'adm-week' }, h('h2', { id: 'adm-week', class: 'adm-h2' }, '이번 주 설명회'));
  const viewsBox = h(
    'section',
    { class: 'adm-section', 'aria-labelledby': 'adm-views', 'data-dashboard-views': '' },
    h('h2', { id: 'adm-views', class: 'adm-h2' }, '조회수 많은 글'),
  );
  body.append(stats, ...(queueBox ? [queueBox] : []), weekBox, viewsBox);

  // 새 예약 수: 숨긴 예약은 빼고 센다(Item 160 숨기기). 숨김 칸이 없는 DB(묶음 HV 미적용)면 칸 없이 다시 센다 — 건수는 HEAD 라 오류 글이 비므로
  // 실패하면 칸이 있는지 한 번 물어본다(../inquiry-hide.ts hiddenColumnReady)
  const countNew = (withHidden: boolean) => {
    let q = ctx.supabase.from('inquiries').select('id', { count: 'exact', head: true }).eq('status', 'new');
    if (ctx.scope) q = q.eq('center_id', ctx.scope);
    return withHidden ? q.is(HIDDEN_COLUMN, null) : q;
  };
  const inquiries = (async () => {
    const first = await countNew(true);
    if (!first.error) return first;
    return (await hiddenColumnReady(ctx.supabase)) === false ? countNew(false) : first;
  })();

  const { start, end } = kstWeekRange();
  let events = ctx.supabase.from('events').select('id,title,event_at,location,center_id').gte('event_at', start).lt('event_at', end).order('event_at');
  if (ctx.scope) events = events.or(`center_id.eq.${ctx.scope},center_id.is.null`);

  const [inq, ev, queue, own, top] = await Promise.all([
    inquiries,
    events,
    ctx.isOwner ? loadQueue(ctx.supabase) : null,
    !ctx.isOwner && ctx.admin.center_id ? centerReviewCounts(ctx.supabase, ctx.admin.center_id) : null,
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
  const inquiryStat = stat('새 예약', countText(inqCount), { href: '/admin/inquiries/?status=new', text: '예약함 열기' });
  if (queue) {
    const n = queue.error ? null : queue.items.length;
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
    } else if (queue.items.length === 0) {
      // "아직 …" 대신(처리 끝난 대기열 · 주 단위 목록 — 총괄 결정, 재작업 2)
      queueBox.append(notice('확인을 기다리는 글이 없습니다.'));
    } else {
      queueBox.append(
        h('ul', { class: 'adm-list' }, queue.items.slice(0, QUEUE_PREVIEW).map((item) => queueCard(item, ctx))),
        h('a', { class: 'adm-btn adm-more', href: '/admin/review/' }, `확인 대기 ${queue.items.length}건 모두 보기`),
      );
    }
  }

  if (ev.error) {
    weekBox.append(notice(`설명회를 불러오지 못했습니다. ${loadErrorText(ev.error)}`, 'error'));
    return;
  }
  const rows = (ev.data ?? []) as { id: string; title: string; event_at: string; location: string | null; center_id: string | null }[];
  if (rows.length === 0) {
    weekBox.append(notice('이번 주 설명회가 없습니다.'));
    return;
  }
  weekBox.append(
    h(
      'ul',
      { class: 'adm-list' },
      rows.map((r) =>
        h(
          'li',
          { class: 'adm-card' },
          // 꼬리표 줄을 제목 위에(총괄 결정 D1)
          h('p', { class: 'adm-badges' }, h('span', { class: 'adm-badge' }, ctx.centerName(r.center_id))),
          h('p', { class: 'adm-card__title' }, r.title),
          h('p', { class: 'adm-card__meta' }, formatDateTime(r.event_at)),
          r.location ? h('p', { class: 'adm-card__meta' }, r.location) : null,
          // 그 일정 열기(설명회·간담회 목록의 #edit-{id} — 안내 글이 있는 일정은 글 만들기 화면으로 이어진다, resource.ts openFromHash)
          h('div', { class: 'adm-card__actions' }, h('a', { class: 'adm-btn', href: `/admin/events/#edit-${r.id}`, 'data-week-open': r.id }, '설명회·간담회에서 보기')),
        ),
      ),
    ),
  );
}

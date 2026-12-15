/**
 * 대시보드(docs/08 첫 화면): 새 예약 n건, 이번 주 설명회. 수강신청 건수는 뺐다(원장님 결정 2026-11-30).
 * 확인 흐름(2단계-나, 시안 dir-dashboard):
 *   - 원장님(통합 관리자): 첫 칸 "확인 대기 N건" + [확인 대기 열기], "확인 대기 · 오래된 순" 3건 + [확인 대기 N건 모두 보기].
 *     확인 대기는 머리글의 센터 선택과 상관없이 5개 센터 전부(확인 대기 메뉴 건수와 같은 수).
 *   - 운영실(센터 관리자): 자기 센터의 "확인 대기 N건" · "돌려보냄 N건".
 */
import type { AdminContext } from '../boot';
import { errorText, formatDateTime, h, notice } from '../dom';
import { centerReviewCounts, loadQueue, queueCard } from '../review-queue';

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

function stat(label: string, value: string, link: { href: string; text: string; primary?: boolean } | null, extra = ''): HTMLElement {
  return h(
    'div',
    { class: `adm-stat${extra}`, 'data-stat': label },
    h('p', { class: 'adm-stat__label' }, label),
    h('p', { class: 'adm-stat__value' }, value),
    link ? h('a', { class: `adm-btn${link.primary ? ' adm-btn--primary' : ''}`, href: link.href }, link.text) : null,
  );
}

const countText = (n: number | null) => (n === null ? '—' : `${n}건`);

export async function dashboardScreen(body: HTMLElement, ctx: AdminContext): Promise<void> {
  const stats = h('div', { class: 'adm-stats' }, h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…'));
  const queueBox = ctx.isOwner
    ? h('section', { class: 'adm-section', 'aria-labelledby': 'adm-queue', 'data-dashboard-queue': '' }, h('h2', { id: 'adm-queue', class: 'adm-h2' }, '확인 대기 · 오래된 순'))
    : null;
  const weekBox = h('section', { class: 'adm-section', 'aria-labelledby': 'adm-week' }, h('h2', { id: 'adm-week', class: 'adm-h2' }, '이번 주 설명회'));
  body.append(stats, ...(queueBox ? [queueBox] : []), weekBox);

  let inquiries = ctx.supabase.from('inquiries').select('id', { count: 'exact', head: true }).eq('status', 'new');
  if (ctx.scope) inquiries = inquiries.eq('center_id', ctx.scope);

  const { start, end } = kstWeekRange();
  let events = ctx.supabase.from('events').select('id,title,event_at,location,center_id').gte('event_at', start).lt('event_at', end).order('event_at');
  if (ctx.scope) events = events.or(`center_id.eq.${ctx.scope},center_id.is.null`);

  const [inq, ev, queue, own] = await Promise.all([
    inquiries,
    events,
    ctx.isOwner ? loadQueue(ctx.supabase) : null,
    !ctx.isOwner && ctx.admin.center_id ? centerReviewCounts(ctx.supabase, ctx.admin.center_id) : null,
  ]);

  const inqCount = inq.error || inq.count === null ? null : inq.count;
  const inquiryStat = stat('새 예약', countText(inqCount), { href: '/admin/inquiries/?status=new', text: '예약함 열기' });
  if (queue) {
    const n = queue.error ? null : queue.items.length;
    stats.replaceChildren(stat('확인 대기', countText(n), { href: '/admin/review/', text: '확인 대기 열기', primary: true }, ' adm-stat--wait'), inquiryStat);
  } else if (own) {
    stats.replaceChildren(inquiryStat, stat('확인 대기', countText(own.pending), null), stat('돌려보냄', countText(own.returned), null));
  } else {
    stats.replaceChildren(inquiryStat);
  }
  if (inq.error) {
    stats.append(notice(`건수를 불러오지 못했습니다. ${errorText(inq.error as { message?: string })}`, 'error'));
  }

  if (queueBox && queue) {
    if (queue.error) {
      queueBox.append(notice(`확인 대기를 불러오지 못했습니다. ${errorText(queue.error)}`, 'error'));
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
    weekBox.append(notice(`설명회를 불러오지 못했습니다. ${errorText(ev.error)}`, 'error'));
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
        ),
      ),
    ),
  );
}

/** 대시보드(docs/08 첫 화면): 새 예약 n건, 새 수강신청 n건, 이번 주 설명회 */
import type { AdminContext } from '../boot';
import { errorText, formatDateTime, h, notice } from '../dom';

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

function stat(label: string, value: string, href: string, linkText: string): HTMLElement {
  return h(
    'div',
    { class: 'adm-stat' },
    h('p', { class: 'adm-stat__label' }, label),
    h('p', { class: 'adm-stat__value' }, value),
    h('a', { class: 'adm-btn', href }, linkText),
  );
}

export async function dashboardScreen(body: HTMLElement, ctx: AdminContext): Promise<void> {
  const stats = h('div', { class: 'adm-stats' }, h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…'));
  const weekBox = h('section', { class: 'adm-section', 'aria-labelledby': 'adm-week' }, h('h2', { id: 'adm-week', class: 'adm-h2' }, '이번 주 설명회'));
  body.append(stats, weekBox);

  let inquiries = ctx.supabase.from('inquiries').select('id', { count: 'exact', head: true }).eq('status', 'new');
  if (ctx.scope) inquiries = inquiries.eq('center_id', ctx.scope);

  let applications = ctx.supabase
    .from('course_applications')
    .select('id, courses!inner(center_id)', { count: 'exact', head: true })
    .eq('status', 'new');
  if (ctx.scope) applications = applications.eq('courses.center_id', ctx.scope);

  const { start, end } = kstWeekRange();
  let events = ctx.supabase.from('events').select('id,title,event_at,location,center_id').gte('event_at', start).lt('event_at', end).order('event_at');
  if (ctx.scope) events = events.or(`center_id.eq.${ctx.scope},center_id.is.null`);

  const [inq, app, ev] = await Promise.all([inquiries, applications, events]);

  const count = (r: { count: number | null; error: unknown }) => (r.error || r.count === null ? '—' : `${r.count}건`);
  stats.replaceChildren(
    stat('새 예약', count(inq), '/admin/inquiries/?status=new', '예약함 열기'),
    stat('새 수강신청', count(app), '/admin/applications/?status=new', '수강신청 열기'),
  );
  if (inq.error || app.error) {
    stats.append(notice(`건수를 불러오지 못했습니다. ${errorText((inq.error ?? app.error) as { message?: string })}`, 'error'));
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
          h('p', { class: 'adm-card__title' }, r.title),
          h('p', { class: 'adm-badges' }, h('span', { class: 'adm-badge' }, ctx.centerName(r.center_id))),
          h('p', { class: 'adm-card__meta' }, formatDateTime(r.event_at)),
          r.location ? h('p', { class: 'adm-card__meta' }, r.location) : null,
        ),
      ),
    ),
  );
}

/**
 * 설명회 화면(/admin/events/) — 5단계 ⑤ 마감 · 신청 수(계획서 Ev5nT8qLw2Rk7Xc 1-J ⑤, supabase/event-notice.sql).
 * 목록 엔진은 ../resource.ts(eventsConfig, screens/content.ts) 그대로, 카드에 덧붙인다:
 *   - "신청 n / 정원 m"(취소 제외, count head 조회 — 신청자 칸은 읽지 않는다). n ≥ m 이면 "정원 다 참"(표시만 — 자동으로 닫지 않는다).
 *   - [마감] / [마감 풀기]: is_closed 만 보낸다(updated_at 조건). 운영실도 공개 · 확인 대기 일정에서 누를 수 있다(5B). 통합 일정은 원장님만.
 *   - 짝(안내 글이 있는 일정): [안내 글 열기]는 글 만들기 화면, 공개 짝의 [내리기]는 event_notice_set_status(두 줄 함께).
 *     짝 일정의 내용 · 상태는 이 화면의 대화상자로 바꾸지 않는다(한쪽만 바꾸면 DB 짝 규칙이 거절).
 *   - [새 설명회] 대신 글 만들기(설명회·간담회 틀)로 보낸다. 안내 글 없는 옛 일정은 지금 대화상자 그대로.
 *   - [신청자 보기](Item 166 가-7): 그 일정으로 거른 예약함(/admin/inquiries/?event=<id> — screens/inbox-find.ts). 센터 관리자는 예약함 범위대로 자기 센터 신청만 본다.
 * DB 거절은 사유별 문구(../event-pair.ts pairErrorText).
 */
import type { AdminContext, Mount } from '../boot';
import { h, toast } from '../dom';
import { PAIR_TEXT, applyCount, applyLine, isFull, pairErrorText, pairPosts, setClosed, setPairStatus } from '../event-pair';
import { mountResource, type ResourceConfig, type Row } from '../resource';
import { ACTION_LABEL, statusOf } from '../review';
import { DONE_TEXT } from '../review-ui';
import { eventsConfig } from './content';

/** 일정 카드의 신청자 보기 단추 이름 */
export const APPLICANTS_TEXT = '신청자 보기';

export const CLOSE_TEXT = {
  close: '마감',
  reopen: '마감 풀기',
  closed: '마감했습니다. 방문자는 더 신청할 수 없습니다.',
  reopened: '마감을 풀었습니다. 신청 기간 안이면 다시 받습니다.',
} as const;

export function eventsScreenConfig(): ResourceConfig {
  const posts = new Map<string, Row>();
  const counts = new Map<string, number | null>();
  const fromReview = new URLSearchParams(location.search).get('from') === 'review';

  async function enrich(rows: Row[], ctx: AdminContext): Promise<void> {
    const ids = rows.map((r) => String(r.id));
    const [pair, ...ns] = await Promise.all([pairPosts(ctx.supabase, ids), ...ids.map((id) => applyCount(ctx.supabase, id))]);
    for (const [k, v] of pair.map) posts.set(k, v as Row);
    ids.forEach((id, i) => counts.set(id, ns[i] ?? null));
  }

  function cardExtra(row: Row, ctx: AdminContext, reload: () => Promise<void>) {
    const id = String(row.id);
    const post = posts.get(id) ?? null;
    const common = (row.center_id ?? null) === null;
    const canAct = ctx.isOwner || !common;
    const n = counts.get(id) ?? null;
    const full = isFull(n, row.capacity);
    const closed = row.is_closed === true;
    const errOpts = { common, isOwner: ctx.isOwner };

    const toggleClose = async (btn: HTMLButtonElement) => {
      const next = !closed;
      if (next && !window.confirm('마감할까요? 방문자는 더 신청할 수 없습니다.')) return;
      btn.disabled = true;
      const { error } = await setClosed(ctx.supabase, row, next);
      btn.disabled = false;
      if (error) {
        toast(pairErrorText(error, errOpts), 'error');
        return;
      }
      toast(next ? CLOSE_TEXT.closed : CLOSE_TEXT.reopened);
      await reload();
    };
    const unpublishPair = async (btn: HTMLButtonElement) => {
      if (!post) return;
      if (!window.confirm('내릴까요? 안내 글과 일정이 함께 방문자 화면에서 빠집니다.')) return;
      btn.disabled = true;
      const err = await setPairStatus(ctx.supabase, post, row, 'unpublish');
      btn.disabled = false;
      if (err) {
        toast(pairErrorText(err, errOpts), 'error');
        return;
      }
      toast(DONE_TEXT.unpublish);
      await reload();
    };

    const closeBtn = canAct
      ? h('button', { type: 'button', class: 'adm-btn', 'data-row-action': closed ? 'reopen' : 'close', onclick: (e: Event) => void toggleClose(e.currentTarget as HTMLButtonElement) }, closed ? CLOSE_TEXT.reopen : CLOSE_TEXT.close)
      : null;
    const unpublishBtn =
      post && canAct && statusOf(row) === 'published'
        ? h('button', { type: 'button', class: 'adm-btn', 'data-row-action': 'unpublish-pair', onclick: (e: Event) => void unpublishPair(e.currentTarget as HTMLButtonElement) }, ACTION_LABEL.unpublish)
        : null;

    return {
      lines: [
        h(
          'p',
          { class: 'adm-badges', 'data-apply': id },
          h('span', { class: 'adm-badge', 'data-apply-count': n === null ? '' : String(n) }, applyLine(n, row.capacity)),
          full ? h('span', { class: 'adm-badge adm-badge--wait', 'data-full': '' }, PAIR_TEXT.full) : null,
          post ? null : h('span', { class: 'adm-badge', 'data-standalone': '' }, PAIR_TEXT.standalone),
        ),
        full && !closed ? h('p', { class: 'adm-help', 'data-full-help': '' }, PAIR_TEXT.fullHelp) : null,
        common && !ctx.isOwner ? h('p', { class: 'adm-help' }, PAIR_TEXT.commonOwner) : null,
      ],
      actions: [
        h('a', { class: 'adm-btn', href: `/admin/inquiries/?event=${encodeURIComponent(id)}`, 'data-applicants': id }, APPLICANTS_TEXT),
        closeBtn,
        unpublishBtn,
      ],
      editHref: post ? `/admin/write/?id=${String(post.id)}&from=${fromReview ? 'review' : 'events'}` : null,
      editLabel: '안내 글 열기',
    };
  }

  return {
    ...eventsConfig,
    newLink: {
      // 설명회·간담회 틀이 골라진 채 주요 정보 걸음으로(재작업 2). ← 목록으로는 설명회 목록(write.ts listHref)
      href: '/admin/write/?from=events&template=event_notice',
      label: '새 설명회·간담회 만들기',
      note: '설명회·간담회는 글 만들기의 "설명회·간담회" 틀로 일정과 안내 글을 함께 만듭니다. 정원이 차도 저절로 닫히지 않습니다. 신청 수를 보고 [마감]을 누르세요.',
    },
    enrich,
    cardExtra,
  };
}

export const eventsScreen: Mount = (body, ctx) => mountResource(body, ctx, eventsScreenConfig());

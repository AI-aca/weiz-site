/**
 * 설명회 화면(/admin/events/) — 5단계 ⑤ 마감 · 신청 수(계획서 Ev5nT8qLw2Rk7Xc 1-J ⑤, supabase/event-notice.sql).
 * 목록 엔진은 ../resource.ts(eventsConfig, screens/content.ts) 그대로, 카드에 덧붙인다:
 *   - "신청 n / 정원 m"(취소 · 불참 제외, count head 조회 — 신청자 칸은 읽지 않는다). n ≥ m 이면 "정원 다 참".
 *   - 정원 자동 마감(묶음 SX, supabase/seats-export.sql): 묶음이 있는 DB(일정 줄에 closed_reason 칸)는 정원을 채운 신청으로 DB 가 닫는다 —
 *     카드 꼬리표 "정원이 차서 자동 마감"(content.ts). [마감 풀기] 뒤에는 정원을 넘겨 받는다(over_capacity_ok, 다시 닫으려면 [마감]).
 *     묶음이 없는 DB 는 예전처럼 손으로만 닫는다("정원이 차도 저절로 닫히지 않습니다" 안내).
 *   - [마감] / [마감 풀기]: is_closed 만 보낸다(updated_at 조건). 운영실도 공개 · 확인 대기 일정에서 누를 수 있다(5B). 통합 일정은 원장님만.
 *   - 짝(안내 글이 있는 일정): [안내 글 열기]는 글 만들기 화면, 공개 짝의 [내리기]는 event_notice_set_status(두 줄 함께).
 *     짝 일정의 내용 · 상태는 이 화면의 대화상자로 바꾸지 않는다(한쪽만 바꾸면 DB 짝 규칙이 거절).
 *   - [새 설명회] 대신 글 만들기(설명회·간담회 틀)로 보낸다. 안내 글 없는 옛 일정은 지금 대화상자 그대로.
 *   - [신청자 보기](Item 166 가-7): 그 일정으로 거른 예약함(/admin/inquiries/?event=<id> — screens/inbox-find.ts). 센터 관리자는 예약함 범위대로 자기 센터 신청만 본다.
 * DB 거절은 사유별 문구(../event-pair.ts pairErrorText).
 */
import { accessLostText } from '../access';
import type { AdminContext, Mount } from '../boot';
import { h, toast } from '../dom';
import { loadEditRequests, type EditRequest } from '../edit-request';
import { managesCenter } from '../my-centers';
import { PAIR_TEXT, REOPEN_RULE, applyCount, applyLine, hasSeatsBundle, isFull, pairErrorText, pairPosts, setClosed, setPairStatus } from '../event-pair';
import { mountResource, type ResourceConfig, type Row } from '../resource';
import { UNPUBLISH_CONFIRM, editBadge } from '../review-ui';
import { ACTION_LABEL, statusOf } from '../review';
import { DONE_TEXT } from '../review-ui';
import { eventsConfig } from './content';

/** 일정 카드의 신청자 보기 단추 이름 */
export const APPLICANTS_TEXT = '신청자 보기';

/** 목록 위 안내(묶음 SX 유무에 따라 끝 문장이 다르다 — 목록을 읽은 뒤 맞춘다) */
export const EVENTS_NOTE = {
  base: '설명회·간담회·행사는 글 만들기의 "설명회·간담회·행사" 틀로 일정과 안내 글을 함께 만듭니다.',
  manual: '정원이 차도 저절로 닫히지 않습니다. 신청 수를 보고 [마감]을 누르세요.',
  auto: `정원을 채우는 신청이 들어오면 저절로 마감됩니다. ${REOPEN_RULE}`,
} as const;

export const CLOSE_TEXT = {
  close: '마감',
  reopen: '마감 풀기',
  closed: '마감했습니다. 방문자는 더 신청할 수 없습니다.',
  reopened: '마감을 풀었습니다. 신청 기간 안이면 다시 받습니다.',
} as const;

export function eventsScreenConfig(): ResourceConfig {
  const posts = new Map<string, Row>();
  const counts = new Map<string, number | null>();
  /** 안내 글의 공개 글 수정 요청(글 번호 → 요청) — 대시보드 [돌려보냄 n건 보기]가 이 목록으로 온다(하루 따라가기 2026-12-25) */
  const edits = new Map<number, EditRequest>();
  const fromReview = new URLSearchParams(location.search).get('from') === 'review';

  async function enrich(rows: Row[], ctx: AdminContext): Promise<void> {
    const ids = rows.map((r) => String(r.id));
    const [pair, ...ns] = await Promise.all([pairPosts(ctx.supabase, ids), ...ids.map((id) => applyCount(ctx.supabase, id))]);
    for (const [k, v] of pair.map) posts.set(k, v as Row);
    const reqs = await loadEditRequests(ctx.supabase, [...pair.map.values()].map((p) => Number((p as Row).id)));
    edits.clear();
    for (const [k, v] of reqs ?? []) edits.set(k, v);
    ids.forEach((id, i) => counts.set(id, ns[i] ?? null));
    // 묶음 유무는 읽은 줄에 closed_reason 칸이 있는지로(빈 목록이면 앞 문장만 둔다)
    const note = document.querySelector<HTMLElement>('[data-new-note]');
    if (note && rows.length) note.textContent = `${EVENTS_NOTE.base} ${hasSeatsBundle(rows[0]) ? EVENTS_NOTE.auto : EVENTS_NOTE.manual}`;
  }

  function cardExtra(row: Row, ctx: AdminContext, reload: () => Promise<void>) {
    const id = String(row.id);
    const post = posts.get(id) ?? null;
    const common = (row.center_id ?? null) === null;
    // 통합 일정은 총괄만, 센터 일정은 그 센터를 맡은 사람만(여러 센터 관리자의 남의 센터 공개 일정에 단추가 뜨지 않게 — PR #257 채점 막음 2)
    const canAct = ctx.isOwner || managesCenter(ctx.admin, (row.center_id as string | null) ?? null);
    const n = counts.get(id) ?? null;
    const edit = post ? (edits.get(Number(post.id)) ?? null) : null;
    const full = isFull(n, row.capacity);
    const closed = row.is_closed === true;
    const seats = hasSeatsBundle(row);
    // 마감을 푼 채 정원이 찬 일정(자리가 남은 채 풀었으면 다시 차는 순간 DB 가 또 닫으므로 안내하지 않는다)
    const over = seats && full && !closed && row.over_capacity_ok === true;
    const errOpts = { common, isOwner: ctx.isOwner };

    const toggleClose = async (btn: HTMLButtonElement) => {
      const next = !closed;
      if (next && !window.confirm('마감할까요? 방문자는 더 신청할 수 없습니다.')) return;
      btn.disabled = true;
      const { error } = await setClosed(ctx.supabase, row, next);
      btn.disabled = false;
      if (error) {
        // 0줄: 다른 곳에서 먼저 바뀐 것과 권한이 거두어진 것을 가린다
        const lost = error.code ? null : await accessLostText(ctx.supabase, (row.center_id as string | null) ?? null);
        toast(lost ?? pairErrorText(error, errOpts), 'error');
        return;
      }
      toast(next ? CLOSE_TEXT.closed : CLOSE_TEXT.reopened);
      await reload();
    };
    const unpublishPair = async (btn: HTMLButtonElement) => {
      if (!post) return;
      if (!window.confirm(UNPUBLISH_CONFIRM.pair)) return;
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
          editBadge(edit),
          h('span', { class: 'adm-badge', 'data-apply-count': n === null ? '' : String(n) }, applyLine(n, row.capacity)),
          full ? h('span', { class: 'adm-badge adm-badge--wait', 'data-full': '' }, PAIR_TEXT.full) : null,
          post ? null : h('span', { class: 'adm-badge', 'data-standalone': '' }, PAIR_TEXT.standalone),
        ),
        edit?.status === 'returned' && edit.return_reason ? h('p', { class: 'adm-return', 'data-edit-return-reason': '' }, `수정 요청을 돌려보낸 사유: ${edit.return_reason}`) : null,
        // 묶음 없는 DB: 손으로 닫으라는 안내. 묶음 있는 DB: 마감을 풀어 넘겨 받는 중 · 자동 마감된 일정의 [마감 풀기] 안내
        full && !closed && !seats ? h('p', { class: 'adm-help', 'data-full-help': '' }, PAIR_TEXT.fullHelp) : null,
        over ? h('p', { class: 'adm-help', 'data-over-help': '' }, PAIR_TEXT.overCapacity) : null,
        closed && row.closed_reason === 'full' && canAct
          ? h('p', { class: 'adm-help', 'data-reopen-help': '' }, PAIR_TEXT.reopenHelp)
          : null,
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
      label: '새 설명회·간담회·행사 만들기',
      note: EVENTS_NOTE.base,
    },
    enrich,
    cardExtra,
  };
}

export const eventsScreen: Mount = (body, ctx) => mountResource(body, ctx, eventsScreenConfig());

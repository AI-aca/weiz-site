/**
 * 총괄 관리자 확인 대기 화면(/admin/review/)의 "공개 글 수정 요청"(Item 166 — 묶음 ER supabase/edit-requests.sql, ../edit-request.ts).
 *
 * - 목록 칸(editRequestSection): 확인 대기 목록 위에 열린 수정 요청(오래된 순). 표가 없는 DB(적용 전)에서는 칸을 그리지 않는다(지금 화면 그대로).
 * - 확인(주소 #edit-글번호, openEditRequest): 공개 글의 지금 값과 요청한 값을 칸마다 "지금 / 바꾼 뒤"로 나란히(좁은 화면은 위아래).
 *   제목 · 분류 · 요약 · 본문(바뀐 줄 표시) · 대표 이미지 · 사진 · 첨부 · 맨 위 고정 · 동의 확인 · 틀 내용, 설명회 안내 글이면 일정(날짜 · 시각 · 장소 · 정원 …).
 *   바꾼 뒤 글로 새 글 확인 대기 화면(screens/review.ts)과 같은 검사를 모두 거친다(PR #259 채점 막는 문제 1):
 *   금지 문구 · 개인정보(설명회 일정 칸 포함) · 대괄호 · 명단, 사람 이름(답한 낱말은 post_sources), 틀 자료 · [참고],
 *   센터 이야기 사진 가림 관문(photoGate) + 사진을 본 확인 칸(photoReview), 동의 확인, 일정 입력 검사(validateEventRow), 준비 중 틀.
 *   검사가 막으면 [반영]하지 않는다(고칠 곳은 [돌려보내기]로 알린다 — 수정 요청은 이 화면에서 고치지 않는다). 대괄호 확인은 한 번 더 누르면 진행.
 *   요청을 만든 뒤 공개 글 · 일정이 바뀌었으면(총괄이 직접 고침 등) 안내 + "다시 보았습니다" 확인 칸을 골라야 반영한다(막는 문제 2 — DB 도 같은 확인).
 *   반영할 때 이 화면에서 본 글 · 일정 시각을 보낸다(그 사이 바뀌었으면 DB 가 거절). 요청한 사람 이름을 보인다(총괄만 보는 화면 — 총괄 결정 2026-12-18).
 *   반영하면 공개 글에서 빠진 옛 사진 · 첨부를 보관함에서 지운다(글 편집 화면에서 [빼기] 뒤 저장한 것과 같다). 반영 · 돌려보내기 뒤 메뉴 건수를 새로 센다.
 * 반영 · 돌려보내기 권한은 DB 함수가 다시 확인한다(총괄만 — 함수 안의 is_owner()). 개인정보 모양 · 새 사진 가림 기록은 DB 도 다시 막는다(post_edit_guard).
 */
import type { AdminContext } from '../boot';
import { errorText, formatDateTime, h, loadErrorText, notice, toast, uid } from '../dom';
import { removeMedia } from '../media';
import { openPreview } from '../editor/preview';
import {
  centerPhones,
  checkList,
  clearNameBlocked,
  conceptPost,
  confirmGate,
  nameHits,
  nameUi,
  notNameStore,
  postCheckFields,
  publishCheck,
  rosterSummary,
  verdictText,
  type CheckField,
  type CheckHit,
} from '../publish-check';
import { PHOTO_REVIEW_TEXT, photoReview, reasonInput as makeReasonInput } from '../review-ui';
import { RULE_TEXT, REASON_MAX } from '../review';
import { refreshNavCount } from '../review-queue';
import { loadEvent, previewEvent } from '../event-pair';
import { MOVED_TEXT, movedFields, movedNote } from '../event-moved';
import { eventCheckTexts, validateEventRow } from '../post-event-input';
import { CONSENT_LABEL, POST_TYPE_LABEL, needsConsent, toFiles, toImages, toPost, type Post, type PostType } from '../../posts';
import { templateBlockText } from '../../post-template';
import { bodyImageLines, maskedPhotos, photoGate, templateGate } from '../template-gate';
import {
  EDIT_TEXT,
  applyEditRequest,
  eventWithRequest,
  diffRows,
  lineMarks,
  loadEditRequest,
  loadOpenRequests,
  mediaAfterApply,
  mediaOf,
  returnEditRequest,
  staleRequest,
  closeOnlyChange,
  loadEventLogs,
  withRequest,
  type DiffRow,
  type EditRequest,
} from '../edit-request';

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const KIND: Record<string, string> = { briefing: '설명회', meeting: '간담회', other: '그 밖의 행사' };

/** 확인 대기 목록 위 "공개 글 수정 요청" 칸. 표가 없으면(적용 전) null 을 돌려받은 자리에 아무것도 그리지 않는다 */
export function editRequestSection(ctx: AdminContext): HTMLElement {
  const list = h('ul', { class: 'adm-list', 'data-edit-list': '' });
  const count = h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…');
  const sec = h(
    'section',
    { class: 'adm-section', 'aria-labelledby': 'edit-req-h', 'data-edit-section': '', hidden: true },
    h('h2', { class: 'adm-h2', id: 'edit-req-h' }, '공개 글 수정 요청'),
    h('p', { class: 'adm-help' }, '센터 관리자가 공개된 글을 고쳐 보낸 것입니다. 반영하기 전까지 방문자에게는 지금 글이 그대로 보입니다.'),
    count,
    list,
  );
  void (async () => {
    const got = await loadOpenRequests(ctx.supabase);
    if (got.state === 'off') return sec.remove();
    sec.hidden = false;
    if (got.state === 'error') {
      count.textContent = '';
      list.replaceChildren(h('li', {}, notice(`수정 요청을 불러오지 못했습니다. ${loadErrorText(got.error)}`, 'error')));
      return;
    }
    if (!got.items.length) {
      count.textContent = '';
      list.replaceChildren(h('li', {}, notice('수정 요청이 없습니다.')));
      return;
    }
    const ids = got.items.map((r) => r.post_id);
    const [{ data }, names] = await Promise.all([
      ctx.supabase.from('posts').select('id,type,center_id,title,status,updated_at,template,event_id').in('id', ids),
      adminNames(ctx, got.items.map((r) => r.requested_by)),
    ]);
    const posts = new Map(((data ?? []) as Row[]).map((p) => [Number(p.id), p]));
    // 설명회 안내 글은 짝 일정 시각도 본다(일정만 바뀐 요청도 "요청 뒤 공개 글이 바뀜" — PR #259 재채점 권고 2). 마감만 바뀐 것은 빼고(권고 1)
    const evIds = [...posts.values()].filter((p) => p.template === 'event_notice' && str(p.event_id)).map((p) => str(p.event_id));
    const evRes = evIds.length ? await ctx.supabase.from('events').select('id,updated_at,is_closed,closed_reason,closed_at').in('id', evIds) : { data: [], error: null };
    const events = new Map(((evRes.data ?? []) as Row[]).map((e) => [str(e.id), e]));
    const eventOf = (p: Row | null): Row | null => (p && p.template === 'event_notice' ? (events.get(str(p.event_id)) ?? { id: p.event_id, updated_at: null }) : null);
    const needLogs = got.items.filter((r) => {
      const p = posts.get(r.post_id) ?? null;
      return p && eventOf(p) && staleRequest(p, r, eventOf(p)) && !staleRequest(p, r);
    });
    const since = needLogs.map((r) => r.base_event_updated_at ?? '').sort()[0] || null;
    const logs = needLogs.length ? await loadEventLogs(ctx.supabase, [...new Set(needLogs.map((r) => str(posts.get(r.post_id)?.event_id)))], since) : [];
    const staleOf = (p: Row | null, r: EditRequest): boolean => {
      if (!p) return false;
      const ev = eventOf(p);
      return staleRequest(p, r, ev) && !closeOnlyChange(p, r, ev, logs);
    };
    count.textContent = `${got.items.length}건`;
    list.replaceChildren(
      ...got.items.map((r) => {
        const p = posts.get(r.post_id) ?? null;
        const type = str(p?.type) as PostType;
        return h(
          'li',
          { class: 'adm-card', 'data-edit-item': String(r.post_id) },
          h(
            'p',
            { class: 'adm-badges' },
            h('span', { class: 'adm-badge adm-badge--wait' }, EDIT_TEXT.open),
            h('span', { class: 'adm-badge' }, POST_TYPE_LABEL[type] ?? '글'),
            h('span', { class: 'adm-badge' }, ctx.centerName((p?.center_id as string | null) ?? null)),
            p && str(p.status) !== 'published' ? h('span', { class: 'adm-badge adm-badge--draft' }, '공개 중 아님') : null,
          ),
          h('p', { class: 'adm-card__title' }, str(p?.title) || `글 ${r.post_id}`),
          h('p', { class: 'adm-card__meta', 'data-edit-from': '' }, [requestLine(names, r), staleOf(p, r) ? '요청 뒤 공개 글이 바뀜' : ''].filter(Boolean).join(' · ')),
          h('div', { class: 'adm-card__actions' }, h('a', { class: 'adm-btn adm-btn--primary', href: `#edit-${r.post_id}` }, '바뀐 곳 보기')),
        );
      }),
    );
  })();
  return sec;
}

/** #edit-글번호: 전 · 후 견주기 + [반영] [돌려보내기] */
export async function openEditRequest(body: HTMLElement, ctx: AdminContext, postId: number, back: () => void): Promise<void> {
  body.append(h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…'));
  const [p, er] = await Promise.all([ctx.supabase.from('posts').select('*').eq('id', postId).maybeSingle(), loadEditRequest(ctx.supabase, postId)]);
  body.replaceChildren();
  const backLink = h('a', { class: 'adm-btn', href: '#' }, '← 확인 대기 목록');
  if (p.error || !p.data) {
    body.append(backLink, notice(p.error ? `글을 불러오지 못했습니다. ${loadErrorText(p.error)}` : '글을 찾을 수 없습니다. 삭제되었거나 권한이 없습니다.', 'error'));
    return;
  }
  if (er.state !== 'on' || !er.req || er.req.status !== 'open') {
    const why = er.state === 'error' ? `수정 요청을 불러오지 못했습니다. ${loadErrorText(er.error)}` : '열린 수정 요청이 없습니다. 거둬졌거나 이미 반영 · 돌려보냈습니다.';
    body.append(backLink, notice(why, er.state === 'error' ? 'error' : 'empty'));
    return;
  }
  const post = p.data as Row;
  const req: EditRequest = er.req;
  let event: Row | null = null;
  if (post.template === 'event_notice') {
    const ev = await loadEvent(ctx.supabase, post.event_id);
    if (ev.error || !ev.data) {
      body.append(backLink, notice(`일정을 불러오지 못했습니다. ${loadErrorText(ev.error)}`, 'error'));
      return;
    }
    event = ev.data as Row;
  }
  const after = withRequest(post, req);
  const eventAfter = event ? eventWithRequest(event, req) : null;
  const rows = diffRows(post, event, req);
  const published = str(post.status) === 'published';
  const type = str(post.type) as PostType;
  const [names, phones, logs] = await Promise.all([
    adminNames(ctx, [req.requested_by]),
    centerPhones(ctx.supabase),
    // 일정만 바뀌었으면 그 사이 기록을 읽어 마감 · 마감 풀기뿐인지 본다(PR #259 재채점 권고 1)
    event && staleRequest(post, req, event) && !staleRequest(post, req) ? loadEventLogs(ctx.supabase, [str(event.id)], req.base_event_updated_at) : Promise.resolve(null),
  ]);
  // 마감뿐이면 "요청 뒤 바뀜" 확인을 묻지 않는다. DB 반영 함수는 일정 시각이 다르면 "다시 보았음"을 받아야 하므로 그때는 화면이 대신 보낸다
  const closeOnly = closeOnlyChange(post, req, event, logs);
  const stale = staleRequest(post, req, event) && !closeOnly;

  const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-edit-error': '' });
  const fail = (m: string, focus?: HTMLElement | null) => {
    setBusy(false);
    errorBox.textContent = m;
    errorBox.hidden = false;
    (focus ?? errorBox).scrollIntoView?.({ block: 'center' });
    focus?.focus();
  };
  const report = h('div', { class: 'adm-section', 'data-edit-check': 'loading' }, h('p', { class: 'adm-count', role: 'status' }, '검사하는 중…'));
  const gateBox = h('div', { 'data-edit-gates': 'loading' });
  const staleId = uid('edit-stale');
  const staleBox = stale ? (h('input', { id: staleId, type: 'checkbox', class: 'adm-check__box', 'data-edit-stale-ok': '' }) as HTMLInputElement) : null;
  const reasonId = uid('edit-reason');
  const reason = makeReasonInput(reasonId);
  const gate = confirmGate();
  const applyBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-action': 'edit-apply', disabled: !published, onclick: () => void apply() }, EDIT_TEXT.apply);
  const returnBtn = h('button', { type: 'button', class: 'adm-btn', 'data-action': 'edit-return', onclick: () => void sendBack() }, EDIT_TEXT.return);
  // 바꾼 뒤 미리보기: 설명회 안내 글은 바꾼 뒤 일정 상자까지(확인 대기 화면 previewPane 과 같은 꼴 — PR #259 채점 권고 2)
  const previewPost = (): Post => (eventAfter ? ({ ...toPost({ ...after, status: 'published' }), event: previewEvent(eventAfter) } as Post) : toPost({ ...after, status: 'published' }));
  const previewBtn: HTMLButtonElement = h('button', { type: 'button', class: 'adm-btn', 'data-action': 'edit-preview', onclick: () => void openPreview(previewPost(), previewBtn) }, '바꾼 뒤 미리보기') as HTMLButtonElement;
  const setBusy = (busy: boolean) => {
    for (const b of [applyBtn, returnBtn, previewBtn]) b.disabled = busy || (b === applyBtn && !published);
    body.toggleAttribute('aria-busy', busy);
  };

  const parts: (HTMLElement | null)[] = [
    backLink,
    h(
      'div',
      { class: 'adm-post-head' },
      h('p', { class: 'adm-badges' }, h('span', { class: 'adm-badge adm-badge--wait' }, EDIT_TEXT.open), h('span', { class: 'adm-badge' }, POST_TYPE_LABEL[type] ?? '글'), h('span', { class: 'adm-badge' }, ctx.centerName((post.center_id as string | null) ?? null))),
      h('h2', { class: 'adm-h2', 'data-edit-title': '' }, str(post.title)),
      h('p', { class: 'adm-help', 'data-edit-from': '' }, requestLine(names, req)),
    ),
    !published ? h('p', { class: 'adm-lock-note', role: 'note', 'data-edit-unpublished': '' }, EDIT_TEXT.pausedOwner) : null,
    stale ? h('p', { class: 'adm-lock-note', role: 'note', 'data-edit-stale': '' }, EDIT_TEXT.stale) : null,
    closeOnly ? h('p', { class: 'adm-help', role: 'note', 'data-edit-close-only': '' }, EDIT_TEXT.closeOnly) : null,
    h(
      'section',
      { class: 'adm-section', 'aria-labelledby': 'edit-diff-h' },
      h('h2', { class: 'adm-h2', id: 'edit-diff-h' }, `바뀐 곳 ${rows.length}곳`),
      rows.length ? h('div', { class: 'adm-diff', 'data-edit-diff': '' }, rows.map(diffBlock)) : notice('지금 공개 글과 다른 곳이 없습니다(그 사이 같은 값으로 고쳐졌습니다). 반영해도 바뀌는 것이 없습니다.'),
    ),
    h('section', { class: 'adm-section', 'aria-labelledby': 'edit-check-h' }, h('h2', { class: 'adm-h2', id: 'edit-check-h' }, '바꾼 뒤 글 자동 검사'), report, gateBox),
    staleBox ? h('div', { class: 'adm-field', 'data-edit-stale-field': '' }, h('label', { class: 'adm-check', for: staleId }, staleBox, h('span', {}, EDIT_TEXT.staleConfirm))) : null,
    h(
      'div',
      { class: 'adm-field', 'data-return-field': '' },
      h('label', { for: reasonId }, '돌려보낼 때 사유(한 줄)'),
      reason,
      h('p', { class: 'adm-help', id: `${reasonId}-help` }, `센터 관리자의 글 화면에 그대로 보입니다. ${REASON_MAX}자까지.`),
    ),
    errorBox,
    h('div', { class: 'adm-form__actions adm-edit-actions', 'data-count': '3' }, previewBtn, returnBtn, applyBtn),
  ];
  body.append(...parts.filter((el): el is HTMLElement => el !== null));

  // ── 검사(새 글 확인 대기 화면 screens/review.ts 와 같은 관문) ──
  const fields: CheckField[] = postCheckFields({ ...after, images: toImages(after.images), attachments: toFiles(after.attachments) });
  if (eventAfter) {
    // 짝 일정 글자 칸(일정 제목은 글 제목과 다를 때만) + 일정 설명 — 방문자 일정 상자에 보이는 글자
    fields.push(...eventCheckTexts(eventAfter).filter((x) => x.label !== '일정 제목' || x.text !== str(after.title)));
    fields.push({ label: '일정 설명', text: str(eventAfter.body) || null });
  }
  const runCheck = (): CheckHit[] => publishCheck(fields, { allowPhones: phones, allowConceptHeading: conceptPost(after) });
  const roster = rosterSummary(fields.find((x) => x.label === '본문')?.text);
  // 사람 이름: 답한 낱말(이름 아님)은 글의 post_sources 에 남긴다. 센터 관리자가 고칠 곳은 [돌려보내기]로
  const names2 = notNameStore(ctx.supabase);
  let nameList: CheckHit[] | null = null;
  const withNames = async (): Promise<CheckHit[]> => {
    nameList = await nameHits(fields, names2, postId);
    return [...runCheck(), ...nameList];
  };
  const ui = nameUi(names2, {
    postId: () => postId,
    redraw: () =>
      void withNames().then((hits) => {
        showList(hits);
        clearNameBlocked(errorBox, hits);
      }),
    fix: () => fail(EDIT_TEXT.nameFix),
    failed: (t) => fail(t),
  });
  const showList = (hits: CheckHit[]) => {
    report.dataset.editCheck = hits.length ? 'hits' : 'ok';
    report.replaceChildren(checkList(hits, { roster, names: ui, namesNone: true }));
  };
  void withNames().then(showList);
  const fillGates = () => gateBox.replaceWith(gateBoxEl());
  // 틀 자료 · [참고] · 사진 가림 · 동의 · 일정 입력: 막는 것이 있으면 검사 칸 아래 한 줄씩
  const afterPost = toPost({ ...after, status: 'published' });
  const tcheck = templateGate({ ...afterPost, newsletter_month: str(post.newsletter_month) || null });
  const gateInput = { ...afterPost, author_id: post.author_id, requested_by: req.requested_by };
  const photoView = maskedPhotos(post.type, post.template) ? photoReview(gateInput, { openMissing: true }) : null;
  // 이미 공개된 사진(가림 기록이 없는 옛 센터 이야기 포함)은 막지 않는다 — DB post_edit_guard 와 같게, 총괄은 사진 확인 칸에서 보고 확인(PR #259 재채점 권고 6)
  const kept = { images: toImages(post.images).map((i) => i.url), body: bodyImageLines(post.body).map((b) => b.url), cover: str(post.cover_url) || null };
  const pg = photoGate({ ...gateInput, kept });
  const soon = templateBlockText(post.template);
  const consentMissing = needsConsent(str(after.category)) && after.consent_confirmed !== true;
  const eventBad = eventAfter ? validateEventRow(eventAfter)[0] ?? null : null;
  const blocks = [
    soon,
    !tcheck.ok ? tcheck.message : null,
    !pg.ok ? pg.message : null,
    consentMissing ? `동의 확인이 없습니다: ${CONSENT_LABEL}` : null,
    eventBad ? `일정: ${eventBad.message}` : null,
  ].filter((x): x is string => !!x);
  function gateBoxEl(): HTMLElement {
    return h(
      'div',
      { 'data-edit-gates': blocks.length ? 'bad' : 'ok' },
      blocks.length ? h('ul', { class: 'adm-check-hits' }, blocks.map((m) => h('li', { 'data-edit-gate': '' }, m))) : null,
      photoView ? photoView.el : null,
    );
  }

  fillGates();
  // 공개된 설명회의 날짜 · 장소가 바뀌면 이미 신청한 학부모에게 따로 연락(관리자 점검 1219 B-3 — 예약 알림 방식 미정이라 화면은 알리지 않는다)
  const moved = event && eventAfter && published ? movedNote(ctx.supabase, str(event.id), movedFields(event, eventAfter), MOVED_TEXT.owner) : null;
  if (moved) errorBox.before(moved);

  async function apply(): Promise<void> {
    errorBox.hidden = true;
    if (!published) return fail(EDIT_TEXT.pausedOwner);
    if (soon) return fail(soon);
    setBusy(true);
    const hits = nameList ? [...runCheck(), ...nameList] : await withNames();
    showList(hits);
    if (!gate.pass(hits)) return fail(verdictText(hits).replace('공개하지 않았습니다', '반영하지 않았습니다').replace('그대로 공개합니다', '그대로 반영합니다'));
    if (!tcheck.ok) return fail(`${tcheck.message} ${EDIT_TEXT.fixByReturn}`);
    if (!pg.ok) return fail(`${pg.message} ${EDIT_TEXT.fixByReturn}`);
    const unopened = photoView?.unopened();
    if (unopened) return fail(unopened.message, unopened.button);
    if (photoView?.confirm && !photoView.confirm.checked) return fail(`${EDIT_TEXT.apply}하려면 확인이 필요합니다: ${PHOTO_REVIEW_TEXT.confirm}`, photoView.confirm);
    if (consentMissing) return fail(`${EDIT_TEXT.apply}하려면 확인이 필요합니다: ${CONSENT_LABEL} ${EDIT_TEXT.fixByReturn}`);
    if (eventBad) return fail(`일정을 고친 뒤 ${EDIT_TEXT.apply}하세요: ${eventBad.message} ${EDIT_TEXT.fixByReturn}`);
    if (staleBox && !staleBox.checked) return fail(EDIT_TEXT.staleNeeds, staleBox);
    if (!window.confirm(EDIT_TEXT.applyConfirm)) return setBusy(false);
    const err = await applyEditRequest(ctx.supabase, req, post, event, stale || closeOnly);
    if (err) return fail(errorText(err));
    // 공개 글에서 빠진 옛 사진 · 첨부(반영으로 글에서 빠짐)는 지운다 — 글 편집 화면의 [빼기] 뒤 저장과 같다
    for (const url of mediaAfterApply(mediaOf(post), mediaOf(after))) await removeMedia(ctx.supabase, url);
    toast(EDIT_TEXT.applied);
    void refreshNavCount(ctx.supabase);
    back();
  }

  async function sendBack(): Promise<void> {
    errorBox.hidden = true;
    const why = reason.value.trim();
    if (!why) return fail(RULE_TEXT.reasonRequired, reason);
    setBusy(true);
    const err = await returnEditRequest(ctx.supabase, req, why);
    if (err) return fail(errorText(err));
    toast(EDIT_TEXT.returnedDone);
    void refreshNavCount(ctx.supabase);
    back();
  }

}

// ── 요청한 사람 ─────────────────────────────────────

/**
 * 요청한 관리자 이름(총괄만 보는 화면 — 총괄은 관리자 목록을 읽는다, admins RLS admins_self: is_owner()).
 * 못 읽거나 없는 계정이면 이름 없이 "센터 관리자"(센터 관리자에게는 이 화면이 없다 — 남의 이름을 보이지 않음).
 */
async function adminNames(ctx: AdminContext, ids: (string | null)[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (!want.length || !ctx.isOwner) return new Map();
  const { data, error } = await ctx.supabase.from('admins').select('id,name').in('id', want);
  if (error || !Array.isArray(data)) return new Map();
  return new Map((data as Row[]).filter((r) => str(r.name)).map((r) => [str(r.id), str(r.name)]));
}

function requestLine(names: Map<string, string>, r: EditRequest): string {
  const who = (r.requested_by && names.get(r.requested_by)) || '센터 관리자';
  return `${who} · ${formatDateTime(r.requested_at)} 요청`;
}

// ── 칸 하나의 전 · 후 ─────────────────────────────────

function diffBlock(d: DiffRow): HTMLElement {
  const side = (which: 'before' | 'after', label: string, content: HTMLElement) =>
    h('div', { class: 'adm-diff__side', 'data-side': which }, h('p', { class: 'adm-diff__tag' }, label), content);
  const [b, a] = d.kind === 'long' ? longPair(str(d.before), str(d.after)) : [valueView(d, d.before), valueView(d, d.after)];
  return h(
    'section',
    { class: 'adm-diff__row', 'data-diff': d.key },
    h('h3', { class: 'adm-diff__label' }, d.label),
    h('div', { class: 'adm-diff__pair' }, side('before', '지금', b), side('after', '바꾼 뒤', a)),
  );
}

const EMPTY = '(비어 있음)';

function valueView(d: DiffRow, v: unknown): HTMLElement {
  switch (d.kind) {
    case 'bool':
      return h('p', {}, v === true ? '예' : '아니요');
    case 'datetime':
      return h('p', {}, typeof v === 'string' && v ? formatDateTime(v) : EMPTY);
    case 'list':
      return h('p', {}, Array.isArray(v) && v.length ? v.join(', ') : '제한 없음');
    case 'cover':
      return typeof v === 'string' && v ? h('img', { class: 'adm-diff__img', src: v, alt: '대표 이미지', width: 120, height: 90, loading: 'lazy' }) : h('p', {}, EMPTY);
    case 'images': {
      const imgs = toImages(v);
      if (!imgs.length) return h('p', {}, '사진 없음');
      return h(
        'div',
        {},
        h('p', { class: 'adm-help' }, `사진 ${imgs.length}장`),
        h('ul', { class: 'adm-diff__imgs' }, imgs.map((i) => h('li', {}, h('img', { class: 'adm-diff__img', src: i.thumb || i.url, alt: i.alt || '사진', width: 96, height: 72, loading: 'lazy' })))),
      );
    }
    case 'files': {
      const files = toFiles(v);
      return files.length ? h('ul', { class: 'adm-diff__files' }, files.map((f) => h('li', {}, f.name))) : h('p', {}, '첨부 없음');
    }
    case 'template': {
      const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
      const topics = o && Array.isArray(o.topics) ? o.topics.filter((x): x is string => typeof x === 'string') : null;
      if (topics) return topics.length ? h('ul', { class: 'adm-diff__files' }, topics.map((t) => h('li', {}, t))) : h('p', {}, EMPTY);
      return h('p', {}, o ? '표 · 목록 내용이 바뀌었습니다. [바꾼 뒤 미리보기]로 확인하세요.' : EMPTY);
    }
    default: {
      if (d.key === 'event.kind' && typeof v === 'string') return h('p', {}, KIND[v] ?? v);
      if (d.key === 'event.capacity') return h('p', {}, v === null || v === '' || v === undefined ? '정원 없음' : `${v}명`);
      const t = v === null || v === undefined ? '' : String(v);
      return h('p', { class: 'adm-diff__text' }, t || EMPTY);
    }
  }
}

/** 본문: 줄마다, 지금 쪽에서 빠진 줄 · 바꾼 뒤 쪽에 새로 든 줄을 표시(글자로도 "빠짐 · 새로" — 색만으로 알리지 않는다) */
function longPair(before: string, after: string): [HTMLElement, HTMLElement] {
  const m = lineMarks(before, after);
  const box = (lines: { text: string; mark: boolean }[], mark: string, cls: string) =>
    h(
      'div',
      { class: 'adm-diff__long' },
      lines.map((l) =>
        h('p', { class: `adm-diff__line${l.mark ? ` ${cls}` : ''}`, ...(l.mark ? { 'data-mark': mark } : {}) }, l.mark ? h('span', { class: 'sr-only' }, `${mark}: `) : null, l.text || ' '),
      ),
    );
  return [
    before ? box(m.before.map((l) => ({ text: l.text, mark: l.gone })), '빠짐', 'adm-diff__line--gone') : h('p', {}, EMPTY),
    after ? box(m.after.map((l) => ({ text: l.text, mark: l.added })), '새로', 'adm-diff__line--added') : h('p', {}, EMPTY),
  ];
}

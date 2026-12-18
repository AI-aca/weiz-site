/**
 * 총괄 관리자 확인 대기 화면(/admin/review/)의 "공개 글 수정 요청"(Item 166 — 묶음 ER supabase/edit-requests.sql, ../edit-request.ts).
 *
 * - 목록 칸(editRequestSection): 확인 대기 목록 위에 열린 수정 요청(오래된 순). 표가 없는 DB(적용 전)에서는 칸을 그리지 않는다(지금 화면 그대로).
 * - 확인(주소 #edit-글번호, openEditRequest): 공개 글의 지금 값과 요청한 값을 칸마다 "지금 / 바꾼 뒤"로 나란히(좁은 화면은 위아래).
 *   제목 · 분류 · 요약 · 본문(바뀐 줄 표시) · 대표 이미지 · 사진 · 첨부 · 맨 위 고정 · 동의 확인 · 틀 내용, 설명회 안내 글이면 일정(날짜 · 시각 · 장소 · 정원 …).
 *   바꾼 뒤 글로 공개 전 자동 검사를 돌려 보이고, [반영](검사가 막으면 안 됨 — 대괄호 확인은 한 번 더 누르면 진행) · [돌려보내기](사유 한 줄).
 *   반영하면 공개 글에서 빠진 옛 사진 · 첨부를 보관함에서 지운다(글 편집 화면에서 [빼기] 뒤 저장한 것과 같다).
 * 반영 · 돌려보내기 권한은 DB 함수가 다시 확인한다(총괄만 — 함수 안의 is_owner()).
 */
import type { AdminContext } from '../boot';
import { errorText, formatDateTime, h, loadErrorText, notice, toast, uid } from '../dom';
import { removeMedia } from '../media';
import { openPreview } from '../editor/preview';
import { centerPhones, checkList, confirmGate, postCheckFields, publishCheck, verdictText } from '../publish-check';
import { reasonInput as makeReasonInput } from '../review-ui';
import { RULE_TEXT, REASON_MAX } from '../review';
import { loadEvent } from '../event-pair';
import { POST_TYPE_LABEL, toFiles, toImages, toPost, type PostType } from '../../posts';
import {
  EDIT_TEXT,
  applyEditRequest,
  diffRows,
  lineMarks,
  loadEditRequest,
  loadOpenRequests,
  mediaAfterApply,
  mediaOf,
  returnEditRequest,
  staleRequest,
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
    const { data } = await ctx.supabase.from('posts').select('id,type,center_id,title,status,updated_at').in('id', ids);
    const posts = new Map(((data ?? []) as Row[]).map((p) => [Number(p.id), p]));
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
          h('p', { class: 'adm-card__meta' }, [`센터 관리자 · ${formatDateTime(r.requested_at)} 요청`, p && staleRequest(p, r) ? '요청 뒤 공개 글이 바뀜' : ''].filter(Boolean).join(' · ')),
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
  const rows = diffRows(post, event, req);
  const published = str(post.status) === 'published';
  const type = str(post.type) as PostType;

  const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-edit-error': '' });
  const fail = (m: string, focus?: HTMLElement | null) => {
    setBusy(false);
    errorBox.textContent = m;
    errorBox.hidden = false;
    (focus ?? errorBox).scrollIntoView?.({ block: 'center' });
    focus?.focus();
  };
  const report = h('div', { class: 'adm-section', 'data-edit-check': 'loading' }, h('p', { class: 'adm-count', role: 'status' }, '검사하는 중…'));
  const reasonId = uid('edit-reason');
  const reason = makeReasonInput(reasonId);
  const gate = confirmGate();
  const applyBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-action': 'edit-apply', disabled: !published, onclick: () => void apply() }, EDIT_TEXT.apply);
  const returnBtn = h('button', { type: 'button', class: 'adm-btn', 'data-action': 'edit-return', onclick: () => void sendBack() }, EDIT_TEXT.return);
  const previewBtn =
    post.template === 'event_notice'
      ? null
      : h('button', { type: 'button', class: 'adm-btn', 'data-action': 'edit-preview', onclick: () => void openPreview(toPost({ ...after, status: 'published' }), previewBtn as HTMLElement) }, '바꾼 뒤 미리보기');
  const setBusy = (busy: boolean) => {
    for (const b of [applyBtn, returnBtn, previewBtn]) if (b) b.disabled = busy || (b === applyBtn && !published);
    body.toggleAttribute('aria-busy', busy);
  };

  const parts: (HTMLElement | null)[] = [
    backLink,
    h(
      'div',
      { class: 'adm-post-head' },
      h('p', { class: 'adm-badges' }, h('span', { class: 'adm-badge adm-badge--wait' }, EDIT_TEXT.open), h('span', { class: 'adm-badge' }, POST_TYPE_LABEL[type] ?? '글'), h('span', { class: 'adm-badge' }, ctx.centerName((post.center_id as string | null) ?? null))),
      h('h2', { class: 'adm-h2', 'data-edit-title': '' }, str(post.title)),
      h('p', { class: 'adm-help' }, `센터 관리자 · ${formatDateTime(req.requested_at)} 요청`),
    ),
    !published ? h('p', { class: 'adm-lock-note', role: 'note', 'data-edit-unpublished': '' }, EDIT_TEXT.notPublished) : null,
    staleRequest(post, req) ? h('p', { class: 'adm-lock-note', role: 'note', 'data-edit-stale': '' }, EDIT_TEXT.stale) : null,
    h(
      'section',
      { class: 'adm-section', 'aria-labelledby': 'edit-diff-h' },
      h('h2', { class: 'adm-h2', id: 'edit-diff-h' }, `바뀐 곳 ${rows.length}곳`),
      rows.length ? h('div', { class: 'adm-diff', 'data-edit-diff': '' }, rows.map(diffBlock)) : notice('지금 공개 글과 다른 곳이 없습니다(그 사이 같은 값으로 고쳐졌습니다). 반영해도 바뀌는 것이 없습니다.'),
    ),
    h('section', { class: 'adm-section', 'aria-labelledby': 'edit-check-h' }, h('h2', { class: 'adm-h2', id: 'edit-check-h' }, '바꾼 뒤 글 자동 검사'), report),
    h(
      'div',
      { class: 'adm-field', 'data-return-field': '' },
      h('label', { for: reasonId }, '돌려보낼 때 사유(한 줄)'),
      reason,
      h('p', { class: 'adm-help', id: `${reasonId}-help` }, `센터 관리자의 글 화면에 그대로 보입니다. ${REASON_MAX}자까지.`),
    ),
    errorBox,
    h('div', { class: 'adm-form__actions adm-edit-actions', 'data-count': String(previewBtn ? 3 : 2) }, previewBtn, returnBtn, applyBtn),
  ];
  body.append(...parts.filter((el): el is HTMLElement => el !== null));

  const runCheck = async () => {
    const fields = postCheckFields({ ...after, images: toImages(after.images), attachments: toFiles(after.attachments) });
    const hits = publishCheck(fields, { allowPhones: await centerPhones(ctx.supabase) });
    report.dataset.editCheck = hits.length ? 'hits' : 'ok';
    report.replaceChildren(checkList(hits));
    return hits;
  };
  void runCheck();

  async function apply(): Promise<void> {
    errorBox.hidden = true;
    if (!published) return fail(EDIT_TEXT.notPublished);
    setBusy(true);
    const hits = await runCheck();
    if (!gate.pass(hits)) return fail(verdictText(hits).replace('공개하지 않았습니다', '반영하지 않았습니다').replace('그대로 공개합니다', '그대로 반영합니다'));
    if (!window.confirm(EDIT_TEXT.applyConfirm)) return setBusy(false);
    const err = await applyEditRequest(ctx.supabase, req);
    if (err) return fail(errorText(err));
    // 공개 글에서 빠진 옛 사진 · 첨부(반영으로 글에서 빠짐)는 지운다 — 글 편집 화면의 [빼기] 뒤 저장과 같다
    for (const url of mediaAfterApply(mediaOf(post), mediaOf(after))) await removeMedia(ctx.supabase, url);
    toast(EDIT_TEXT.applied);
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
    back();
  }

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

/**
 * 원장님 확인 대기 화면(2단계-나, 설계안 4-3절, 시안 dir-queue · dir-review) — /admin/review/, 통합 관리자만.
 *
 * - 목록(주소 #): 5개 센터의 확인 요청을 한 목록으로(./review-queue.ts). 종류 거르기(전체 · 공지사항 · 센터 이야기 · 일정 · 실적,
 *   입시정보는 있을 때만) · 센터 고르기 · 정렬(오래된 순 기본 / 최근 순).
 * - 확인(주소 #post-번호 · #event-id · #result-id): 요청 센터 · 요청 시각, 자동 검사 결과, 버튼.
 *   글은 실제 글과 같은 모양의 미리보기(editor/preview.ts, 휴대폰 폭 / PC 폭). 운영실 원본(post_sources)이 있으면 그것도 보인다.
 *   버튼은 2단계-가의 전이표(../review.ts postPlan)를 그대로 쓴다: [돌려보내기] [고쳐서 공개] [공개].
 *     [공개]: 저장 전 자동 검사(../publish-check.ts) → 상태만 보낸다(statusPayload). 걸리면 막고 걸린 문장을 보인다.
 *     [고쳐서 공개]: 그 글·일정·실적의 편집 화면을 연다(?from=review). 거기서 [고쳐서 공개]를 누르면 같은 검사를 다시 거치고 이 목록으로 돌아온다.
 *     [돌려보내기]: 사유 한 줄 필수(status + return_reason 만).
 *   실적은 확인 대기 상태·사유 칸이 없어(9단계) [고쳐서 공개] [공개]만 있다.
 * - 처리 뒤 목록으로 돌아가고 메뉴 건수를 다시 센다. 고칠 때는 읽은 뒤 바뀌지 않았을 때만 저장한다(../save.ts).
 * - AI 문장 표시(7단계 W4): post_sources.ai_output 이 있으면 "AI 가 쓴 글"(제목 · 요약 · 본문)을 지금 글과 나란히 보이고 칸마다 "지금 글과 같음 / 고침".
 *   걸린 초안을 넣은 글이면 걸렸던 규칙(저장된 줄)과 지금 글에 초안 그대로 남은 걸린 문장 수를 보이고, 남았으면 [공개]를 막는다(../ai-sources.ts leftoverHits).
 *   이 화면은 작은 모듈(../ai-sources.ts)만 가져온다 — 검사 모듈(ai-guard)을 받지 않는다(속도).
 *   점수 · 감점 사유는 8단계에서 채운다. 지금은 자리를 만들지 않는다.
 * - 설명회·간담회 안내 글(5단계): 짝 일정을 함께 읽어 글 미리보기 아래에 일정 값을 보이고, 자동 검사에 일정 글자 칸(제목 · 장소 · 대상)을 더한다.
 *   [공개] · [돌려보내기]는 event_notice_set_status(두 줄 updated_at 조건 — ../event-pair.ts), [고쳐서 공개]는 글 만들기 화면(?from=review).
 *   짝 일정 주소(#event-id)로 오면 안내 글(#post-번호)로 넘긴다.
 */
import { centerLabel } from '../my-centers';
import type { AdminContext, Mount } from '../boot';
import { emptyBox, emptyText, emptyTitle, errorText, formatDateTime, formatEventAt, h, keepWhub, loadErrorText, notice, toast, uid } from '../dom';
import { previewPane } from '../editor/preview';
import { centerPhones, checkList, clearNameBlocked, conceptPost, confirmGate, consentNeededText, nameFixQuery, nameHits, nameUi, notNameStore, pastEventHits, postCheckFields, publishCheck, rosterSummary, verdictText, type CheckField, type CheckHit } from '../publish-check';
import { KIND_LABEL, KIND_ORDER, loadQueue, queueCard, refreshNavCount, resultTitle, sortQueue, type QueueItem, type QueueKind } from '../review-queue';
import {
  ACTION_LABEL,
  EVENT_TEXT,
  RULE_TEXT,
  STATUS_LABEL,
  postPlan,
  statusOf,
  statusPayload,
  type PostAction,
} from '../review';
import { checkFields } from '../resource';
import { headRequest, requesterOf } from '../requester';
import { REVIEW_TEXT, inputLines, leftGroups, leftLine, leftoverHits, noteKeepText, readAiOutput, runIdsText } from '../ai-sources';
import { DONE_TEXT, photoReview, photoUnseen, reasonInput as makeReasonInput, sourceCompare } from '../review-ui';
import { readExtractRecord } from '../editor/source-view';
import { statusLanded, updatePostIfSame, updateRowIfSame, type SaveError } from '../save';
import { needsConsent, toPost, type Post, type PostType } from '../../posts';
import { TEMPLATES, problemLine, templateBlockText } from '../../post-template';
import { CONCEPT_GATE_TEXT, maskedPhotos, photoGate, templateGate } from '../template-gate';
import { revealBox, showFieldErrors } from '../field-error';
import { eventsConfig, resultsConfig } from './content';
import { editRequestSection, openEditRequest } from './edit-requests';
import { PAIR_TEXT, isLostRequest, loadEvent, pairErrorText, pairPosts, previewEvent, setPairStatus } from '../event-pair';
import { DEADLINE_TEXT } from '../event-deadline-text';
import { EVENT_KIND_LABEL, enrolledNoticeText, eventCheckTexts, eventTargetText, isEventKind, normalizeTargetGrades, topicsOf, validateEventRow } from '../post-event-input';

type Row = Record<string, unknown> & { id: string | number };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const ADMIN_LIST: Record<PostType, string> = { notice: '/admin/notices/', story: '/admin/stories/', admission: '/admin/admission/' };

let listening = false;

export const reviewScreen: Mount = (body, ctx) => {
  // 확인 대기는 이 화면의 센터 고르기를 쓴다(머리글의 센터 선택과 두 개가 겹치지 않게 숨긴다. 처음 값은 머리글 선택을 따른다).
  const scopeBox = document.querySelector<HTMLElement>('[data-admin-scope]');
  if (scopeBox) scopeBox.hidden = true;
  // 주소가 바뀔 때마다 새 칸에 그린다. 앞 화면이 아직 불러오는 중이면 그 칸은 이미 떼어져 있어 늦게 와도 화면에 붙지 않는다.
  const route = () => {
    const view = h('div', { class: 'adm-review-view adm-listwrap' });
    body.replaceChildren(view);
    // 공개 글 수정 요청(묶음 ER — ./edit-requests.ts): #edit-글번호
    const e = /^#edit-(\d+)$/.exec(location.hash);
    if (e) {
      setTitle('공개 글 수정 요청', false);
      void openEditRequest(view, ctx, Number(e[1]), () => {
        location.hash = '';
      });
      return;
    }
    const m = /^#(post|event|result)-([\w-]+)$/.exec(location.hash);
    if (m) void openItem(view, ctx, m[1] as 'post' | 'event' | 'result', m[2]);
    else void renderList(view, ctx);
  };
  if (!listening) {
    listening = true;
    window.addEventListener('hashchange', route);
  }
  route();
};

function setTitle(text: string, wide: boolean): void {
  const h1 = document.querySelector<HTMLElement>('.adm-h1');
  if (h1) h1.textContent = text;
  document.querySelector('.adm-main')?.classList.toggle('adm-main--wide', wide);
}

// ── 목록 ─────────────────────────────────────────────

async function renderList(body: HTMLElement, ctx: AdminContext): Promise<void> {
  setTitle('확인 대기', false);
  const filters = { kind: '' as '' | QueueKind, center: ctx.scope ?? '', order: 'old' as 'old' | 'new' };
  const chips = h('div', { class: 'adm-chips', role: 'group', 'aria-label': '종류', 'data-list-filter': '' });
  const count = h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…');
  const list = h('ul', { class: 'adm-list', 'aria-live': 'polite', 'data-queue-list': '' });

  const centerId = uid('center');
  const centerSelect = h(
    'select',
    { id: centerId, class: 'adm-input', 'data-queue-center': '' },
    h('option', { value: '' }, '전체'),
    ctx.centers.map((c) => h('option', { value: c.id }, centerLabel(c))),
  );
  centerSelect.value = filters.center;
  const orderId = uid('order');
  const orderSelect = h(
    'select',
    { id: orderId, class: 'adm-input', 'data-queue-order': '' },
    h('option', { value: 'old' }, '오래된 순'),
    h('option', { value: 'new' }, '최근 순'),
  );
  body.append(
    h('p', { class: 'adm-intro' }, keepWhub('센터 관리자가 확인을 요청한 글 · 일정, W-HUB(내신 분석 · 내신 우수자 글을 보내는 프로그램)에서 받은 글과 숨긴 실적입니다. 실적은 직접 숨긴 것도 함께 나옵니다. 공개 전에는 방문자 화면에 나오지 않습니다.')),
    // 공개 글 수정 요청(묶음 ER): 표가 있을 때만 보인다(적용 전 DB 에서는 칸이 스스로 빠진다)
    editRequestSection(ctx),
    // 목록 화면 차례(총괄 결정 D4): 머리말 → 거르기 줄 → 건수 → 목록(새로 만들기 단추 없음)
    chips,
    h(
      'div',
      { class: 'adm-toolbar', 'data-list-filter': '' },
      h('div', { class: 'adm-filter' }, h('label', { for: centerId }, '센터'), centerSelect),
      h('div', { class: 'adm-filter' }, h('label', { for: orderId }, '정렬'), orderSelect),
    ),
    count,
    list,
  );

  // 고르기 칸은 목록이 오기 전에도 누를 수 있다 — 고른 값을 먼저 적어 두고, 목록이 온 뒤 그 값으로 그린다
  let redraw = () => {};
  centerSelect.addEventListener('change', () => {
    filters.center = centerSelect.value;
    redraw();
  });
  orderSelect.addEventListener('change', () => {
    filters.order = orderSelect.value === 'new' ? 'new' : 'old';
    redraw();
  });

  const { items, error } = await loadQueue(ctx.supabase, { withText: true });
  if (error) {
    count.textContent = '';
    list.replaceChildren(h('li', {}, notice(`확인 대기를 불러오지 못했습니다. ${loadErrorText(error)}`, 'error')));
    return;
  }

  const draw = () => {
    const inCenter = items.filter((x) => !filters.center || x.centerId === filters.center);
    const kinds = KIND_ORDER.filter((k) => k !== 'admission' || inCenter.some((x) => x.kind === k));
    chips.replaceChildren(
      ...[{ key: '' as const, label: '전체', n: inCenter.length }, ...kinds.map((k) => ({ key: k, label: KIND_LABEL[k], n: inCenter.filter((x) => x.kind === k).length }))].map((c) =>
        h(
          'button',
          {
            type: 'button',
            class: 'adm-chip',
            'aria-pressed': String(filters.kind === c.key),
            'data-chip': c.key || 'all',
            onclick: () => {
              filters.kind = c.key;
              draw();
            },
          },
          `${c.label} ${c.n}`,
        ),
      ),
    );
    const shown: QueueItem[] = sortQueue(
      inCenter.filter((x) => !filters.kind || x.kind === filters.kind),
      filters.order,
    );
    // 빈 목록이면 건수 줄을 비운다(다른 목록과 같게). 거르지 않은 빈 목록은 "아직" 대신 처리 끝난 대기열 말(총괄 결정, 재작업 2)
    const filtered = Boolean(filters.kind || filters.center);
    count.textContent = shown.length ? `${shown.length}건` : '';
    list.replaceChildren(...(shown.length ? shown.map((x) => queueCard(x, ctx)) : [h('li', {}, emptyBox(emptyTitle('확인 대기', filtered), filtered ? emptyText('확인 대기', true) : '확인을 기다리는 글이 없습니다.'))]));
    markWarns();
  };
  // 글 카드의 참고 경고(이름 · 이름 의심 · 말투 — ../review-warnings.ts). 검사 모듈은 늦게 받아 목록 첫 그림을 늦추지 않는다.
  // 못 재면 목록 위에 노란 한 줄(경고 0건처럼 보이지 않게)
  let warnByItem: Map<string, string> | null = null;
  const markWarns = () => {
    if (!warnByItem) return;
    for (const card of list.querySelectorAll<HTMLElement>('[data-queue-item]')) {
      const text = warnByItem.get(card.dataset.queueItem ?? '');
      const slot = card.querySelector<HTMLElement>('[data-queue-warn]');
      if (!slot || !text) continue;
      slot.textContent = `참고 경고: ${text}`;
      slot.hidden = false;
    }
  };
  void import('../review-warnings')
    .then((m) => {
      const centerNames = ctx.centers.map((c) => c.name);
      warnByItem = new Map();
      for (const x of items) {
        if (!x.text) continue;
        const text = m.WARN_TEXT.card(m.reviewWarnings({ ...x.text, type: x.kind }, centerNames));
        if (text) warnByItem.set(`${x.kind}-${x.id}`, text);
      }
      markWarns();
    })
    .catch(() => {
      if (items.some((x) => x.text)) count.after(warnFailedLine('data-queue-warn-failed'));
    });
  redraw = draw;
  draw();
}

// ── 하나 확인 ─────────────────────────────────────────

const TABLE = { post: 'posts', event: 'events', result: 'results' } as const;

async function openItem(body: HTMLElement, ctx: AdminContext, part: 'post' | 'event' | 'result', id: string): Promise<void> {
  setTitle(part === 'post' ? '글 확인' : part === 'event' ? '일정 확인' : '실적 확인', true);
  const loading = h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…');
  body.append(loading);
  const [res, phones, source] = await Promise.all([
    ctx.supabase.from(TABLE[part]).select('*').eq('id', id).maybeSingle(),
    centerPhones(ctx.supabase),
    part === 'post' ? ctx.supabase.from('post_sources').select('input,memo,ai_output').eq('post_id', id).maybeSingle() : Promise.resolve(null),
  ]);
  loading.remove();
  const back = h('a', { class: 'adm-btn', href: '/admin/review/' }, '확인 대기 열기');
  if (res.error || !res.data) {
    body.append(notice(res.error ? `불러오지 못했습니다. ${loadErrorText(res.error)}` : '찾을 수 없습니다. 이미 지워졌을 수 있습니다.', 'error'), h('p', { class: 'adm-card__actions' }, back));
    return;
  }
  const row = res.data as Row;
  // 짝 일정이면 안내 글 확인으로(한 줄로 다룬다)
  if (part === 'event') {
    const pair = await pairPosts(ctx.supabase, [String(row.id)]);
    const post = pair.map.get(String(row.id));
    if (post) {
      location.replace(`#post-${String(post.id)}`);
      return;
    }
  }
  // 설명회·간담회 안내 글: 짝 일정
  let event: Row | null = null;
  if (part === 'post' && row.template === 'event_notice') {
    const ev = await loadEvent(ctx.supabase, row.event_id);
    if (ev.error || !ev.data) {
      body.append(notice(`일정을 불러오지 못했습니다. ${loadErrorText(ev.error)}`, 'error'), h('p', { class: 'adm-card__actions' }, back));
      return;
    }
    event = ev.data as Row;
  }
  // 자료로 만들기 기록(post_sources.input.extract — editor/source-view.ts). 없으면 null
  const extract = part === 'post' && source && !source.error ? readExtractRecord((source.data as { input?: unknown } | null)?.input) : null;
  const waiting = part === 'result' ? row.is_visible !== true : statusOf(row) === 'pending';

  // 머리 줄: 상태 · 센터 · 종류(분류) · 요청 줄("운영실 · … 요청" / "W-HUB 에서 받음 · …" / 요청한 사람이 없으면 "… 요청")
  const from = requesterOf(row);
  const kind: QueueKind = part === 'post' ? ((['notice', 'story', 'admission'] as const).find((t) => t === row.type) ?? 'notice') : part;
  const at = part === 'result' ? str(row.created_at) : str(row.requested_at);
  const stateLabel = part === 'result' ? (waiting ? '숨김' : '공개') : STATUS_LABEL[statusOf(row)];
  // 참고 경고가 있으면 머리 줄 아래 고리(360px 에서 경고는 미리보기 아래라 첫 화면에 보이지 않는다). 재고 나서 채운다
  const jump = h('p', { class: 'adm-warn-jump-line', hidden: true, 'data-review-warn-jump': '' });
  body.append(
    h(
      'p',
      { class: 'adm-status-line', 'data-review-head': '' },
      h('span', { class: `adm-badge${waiting ? ' adm-badge--wait' : ' adm-badge--on'}` }, stateLabel),
      h('span', { class: 'adm-badge' }, ctx.centerName(str(row.center_id) || null)),
      h('span', { class: 'adm-badge' }, KIND_LABEL[kind]),
      part === 'post' && str(row.category) ? h('span', { class: 'adm-badge' }, str(row.category)) : null,
      at ? h('span', { 'data-review-from': part === 'result' ? '' : from }, part === 'result' ? `입력 ${formatDateTime(at)}` : headRequest(from, formatDateTime(at))) : null,
      event ? h('span', { 'data-pair': '' }, PAIR_TEXT.queue) : null,
    ),
    jump,
  );
  if (!waiting) {
    body.append(notice('확인 대기가 아닙니다. 이미 처리되었습니다.'), h('p', { class: 'adm-card__actions' }, back));
    return;
  }

  // 자동 검사(공개 버튼을 누르면 한 번 더 돈다)
  // 검사 칸: 글은 postCheckFields, 일정 · 실적은 그 화면 설정(screens/content.ts)의 글자 칸 — 목록 화면과 같은 목록
  const fields: CheckField[] = part === 'post' ? postCheckFields(toPost(row)) : checkFields(part === 'event' ? eventsConfig : resultsConfig, row);
  // 짝 일정의 글자 칸(일정 제목은 글 제목과 다를 때만 — 같은 문장을 두 번 세지 않게)
  if (event) fields.push(...eventCheckTexts(event).filter((f) => f.label !== '일정 제목' || f.text !== str(row.title)));
  // 본문 "## [참고]" 소제목은 [참고] 상자로 그리는 글(수업 살펴보기)에서만 대괄호 확인에서 뺀다
  const runCheck = (): CheckHit[] => [
    ...publishCheck(fields, { allowPhones: phones, allowConceptHeading: part === 'post' && conceptPost(toPost(row)) }),
    ...pastEventHits(event ?? (part === 'event' ? row : null)),
  ];
  const gate = confirmGate();
  // 명단 글(내신 우수자 명단)이면 검사 칸 맨 위에 요약 한 줄(명단 몇 명 · 가린 이름 꼴 · 90점 미만)
  const roster = part === 'post' ? rosterSummary(fields.find((f) => f.label === '본문')?.text) : null;
  // 사람 이름 줄(글만, W-HUB 에서 받은 글은 그 흐름대로 참고 경고만): 검사 모듈을 늦게 받는다 — 그동안 "검사하는 중…", 다 재면 목록. [이름입니다 · 고치러 가기] = [고쳐서 공개]
  const names = part === 'post' && from !== 'whub' ? notNameStore(ctx.supabase) : null;
  let checkListEl: HTMLElement = names ? h('p', { class: 'adm-count', role: 'status', 'data-check-loading': '' }, '검사하는 중…') : checkList(runCheck(), { roster });
  const ui = names ? nameUi(names, { postId: () => row.id as number | string, redraw: () =>
          void withNames().then((hits) => {
            showList(hits);
            // 낱말에 모두 답했으면 단추 위 "사람 이름으로 보이는 낱말이 있어 …" 줄을 지운다(항목 10)
            clearNameBlocked(errorBox, hits);
          }), fix: (x) => void act('fix-publish', x), failed: (t) => fail(t) }) : null;
  // 글 내용은 이 화면에서 바뀌지 않으므로 이름 줄은 열 때 · 답할 때만 잰다([공개]는 잰 값을 바로 쓴다 — 아직 재는 중이면 기다린다)
  let nameList: CheckHit[] | null = names ? null : [];
  const withNames = async (): Promise<CheckHit[]> => {
    if (names) nameList = await nameHits(fields, names, row.id as number | string);
    return [...runCheck(), ...(nameList ?? [])];
  };
  const showList = (hits: CheckHit[]) => {
    // 이름 검사를 돈 글(names 가 있는 글)만 걸린 낱말이 없어도 "사람 이름으로 보이는 낱말 없음" 한 줄(다른 검사와 같은 꼴).
    // W-HUB 글 · 일정 · 실적은 이름 검사를 돌리지 않으므로 [공개]로 다시 그려도 이 줄을 넣지 않는다(#186 채점 막는 문제 1)
    const next = checkList(hits, { roster, names: ui, namesNone: Boolean(names) });
    checkListEl.replaceWith(next);
    checkListEl = next;
  };
  // 자동 검사 이름 줄에 보인 낱말(걸린 낱말 + "이름 아님" 답) — 아래 참고 경고에서는 같은 낱말을 다시 보이지 않는다
  const namesShown = names
    ? withNames().then((hits) => {
        showList(hits);
        return [...hits.map((x) => x.match).filter(Boolean), ...names.list()];
      })
    : null;
  // 참고 경고(글만): 사람 이름 의심 · 말투 — 공개를 막지 않는다. 검사 모듈은 늦게 받는다(../review-warnings.ts)
  const warnBox = part === 'post' ? h('div', { class: 'adm-review-warn', 'data-review-warn': 'loading' }, h('p', { class: 'adm-help' }, '참고 경고(사람 이름 · 말투)를 재는 중…')) : null;
  const checkBox = h(
    'section',
    { class: 'adm-section', tabindex: -1, 'aria-labelledby': 'adm-check-h', 'data-review-check': '' },
    h('h2', { id: 'adm-check-h', class: 'adm-h2' }, '자동 검사'),
    checkListEl,
    warnBox,
  );
  if (warnBox)
    void fillWarnings(warnBox, row, ctx.centers.map((c) => c.name), namesShown).then((n) => {
      if (!n) return;
      jump.replaceChildren(
        h(
          'button',
          {
            type: 'button',
            class: 'adm-warn-jump',
            onclick: () => {
              checkBox.scrollIntoView({ block: 'start' });
              checkBox.focus({ preventScroll: true });
            },
          },
          n,
        ),
      );
      jump.hidden = false;
    });

  // 내용: 글은 미리보기, 일정·실적은 칸 목록
  const main = h('div', { class: 'adm-review__main' });
  if (part === 'post') {
    // 설명회·간담회: 짝 일정을 함께 넘겨 방문자와 같은 일시 · 장소 · 대상 상자를 그린다(post-event.ts, 정원은 넘기지 않음)
    // [크게 보기]: 휴대폰에서 560px 칸 안을 내려 보지 않아도 글 끝(사진 · 표 · [참고])까지 보게(flow-fix-d (나))
    const pane = previewPane(event ? ({ ...toPost(row), event: previewEvent(event) } as Post) : toPost(row), { big: true });
    const made = pane ?? notice('센터가 정해지지 않은 글이라 미리보기를 열 수 없습니다.', 'error');
    // 요약: 목록 카드 · 검색 · 공유 설명에 쓰이는 글. 미리보기 본문에는 보이지 않으므로 따로 보인다(비면 짝 일정의 일시 · 장소 · 대상이나 본문 앞부분이 쓰인다 — post-description.ts postDescription)
    const summary = str(row.summary).trim();
    main.append(
      h(
        'section',
        { class: 'adm-section adm-review-summary', 'aria-labelledby': 'adm-sum-h', 'data-review-summary': summary ? 'filled' : 'empty' },
        h('h2', { id: 'adm-sum-h', class: 'adm-h2' }, '요약'),
        h('p', { class: 'adm-help' }, '목록 카드와 공유 · 검색 설명에 보이는 글입니다.'),
        h('p', { class: 'adm-review-summary__text' }, summary || `요약이 비어 있습니다. 목록 카드에는 요약 줄이 보이지 않고, 공유 · 검색 설명에는 ${event ? '일정의 일시 · 장소 · 대상이' : '본문 앞부분이'} 쓰입니다.`),
      ),
    );
    // 자료로 만든 글(W-H): 왼쪽 자료 원문(가린 뒤) · 오른쪽 만든 글. 자료 기록이 없는 글은 지금처럼 미리보기만
    main.append(extract ? sourceCompare(extract, made) : made);
    if (event) main.append(eventBox(event, row));
  } else {
    const dl = h('dl', { class: 'adm-dl', 'data-review-fields': '' });
    const pairs: [string, string][] =
      part === 'event'
        ? [
            ['제목', str(row.title)],
            ['일시', formatEventAt(str(row.event_at))],
            ['장소', str(row.location)],
            ['정원', typeof row.capacity === 'number' ? `${row.capacity}명` : ''],
            ['내용', str(row.body)],
          ]
        : [
            ['실적', resultTitle(row)],
            ['연도', typeof row.year === 'number' ? String(row.year) : ''],
            ['구분', str(row.category)],
            ['학교', str(row.school)],
            ['인원', typeof row.count === 'number' ? `${row.count}명` : ''],
          ];
    for (const [k, v] of pairs) dl.append(h('dt', {}, k), h('dd', {}, v || '—'));
    main.append(dl);
  }

  const side = h('div', { class: 'adm-review__side' }, checkBox);
  // 틀 자료(학급개설안내 반 목록 · 소식지 자료)가 모양에 맞지 않으면 방문자 화면은 본문만 그린다 → 무엇이 맞지 않는지 보이고 공개를 막는다.
  const post = part === 'post' ? toPost(row) : null;
  // 공개 · 고쳐서 공개 · 글 만들기와 같은 관문(../template-gate.ts)
  const tcheck = post ? templateGate({ ...post, newsletter_month: str(row.newsletter_month) || null }) : null;
  // 본문 [참고](안내 글자가 남음 · 빈 [참고] — ../editor/concept-body.ts)는 틀 자료가 아니다 — 따로 알린다(conceptBody)
  const conceptBody = tcheck && !tcheck.ok && tcheck.kind === 'concept_body' ? tcheck.message : '';
  const tbad = tcheck && !tcheck.ok && tcheck.kind !== 'concept_body' ? tcheck.problems : [];
  /** [글 만들기 화면에서 열기] — AI [참고] 확인 칸이 있는 화면(돌아오면 확인 대기로, &from=review) */
  const conceptOpen = () => h('a', { class: 'adm-btn adm-btn--small', href: `/admin/write/?id=${String(row.id)}&from=review`, 'data-concept-open': String(row.id) }, CONCEPT_GATE_TEXT.open);
  // 센터 이야기 글의 사진: 사진마다 가림 기록 배지 + [공개] 앞 확인 칸(../review-ui.ts photoReview, 계획서 Kc7Lq2Wx9Tn4Rb8 9-3)
  // 사진 칸 + 본문 그림 줄을 같이 띄운다. W-HUB 그림(서버가 넣은 글의 exams/ 그림)은 배지만, 그 그림뿐이면 확인 칸 없음
  const gateInput = post ? { ...post, author_id: row.author_id, requested_by: row.requested_by } : null;
  const photoView = gateInput && maskedPhotos(gateInput.type, gateInput.template) ? photoReview(gateInput) : null;
  if (photoView) side.append(photoView.el);
  if (conceptBody) side.append(h('p', { class: 'adm-lock-note', role: 'note', 'data-review-concept-body': '' }, `${conceptBody} [${ACTION_LABEL['fix-publish']}]로 고칠 수 있습니다.`));
  if (post?.template) {
    side.append(
      h(
        'section',
        { class: 'adm-section', 'aria-labelledby': 'adm-tpl-h', 'data-review-template': tbad.length ? 'bad' : 'ok' },
        h('h2', { id: 'adm-tpl-h', class: 'adm-h2' }, `글 틀 · ${TEMPLATES[post.template].label}`),
        tcheck && !tcheck.ok && tcheck.kind === 'concept'
          ? // AI [참고] 확인 전(template-gate.ts conceptGate): 확인 칸은 글 만들기 화면 미리보기에 있다 — 그 화면으로 바로 여는 단추
            h('div', { 'data-review-concept': 'waiting' }, h('p', {}, `${tcheck.message} ${CONCEPT_GATE_TEXT.elsewhere}`), conceptOpen())
          : tbad.length
          ? h('div', {}, h('p', {}, `틀 자료에서 맞지 않는 곳 ${tbad.length}건 — 방문자 화면에는 본문만 보입니다. 고쳐서 공개하세요.`), h('ul', { class: 'adm-check-hits' }, tbad.map((p) => h('li', {}, problemLine(p)))))
          : h('p', { class: 'adm-help' }, '틀 자료 모양이 맞습니다.'),
      ),
    );
  }
  // 운영실이 넣은 원본(post_sources, AI 단계부터 채워짐). 없으면 칸을 만들지 않는다.
  const src = source && !source.error ? (source.data as { input?: unknown; memo?: unknown; ai_output?: unknown } | null) : null;
  // AI 가 쓴 문장(7단계 W4): 지금 글과 나란히. 칸마다 같은지 · 운영실이 고쳤는지(바뀐 문단 표시는 8단계)
  // 원본 기록을 읽지 못하면(오류) 걸린 문장 남음을 알 수 없다 → [공개]를 막는다
  const sourceFailed = part === 'post' && source !== null && Boolean(source.error);
  const aiOut = readAiOutput(src?.ai_output);
  const aiLeft = aiOut ? leftGroups(leftoverHits(aiOut, { title: str(row.title), summary: str(row.summary), body: str(row.body) }, noteKeepText(row.template_data))) : [];
  if (aiOut) {
    const dl = h('dl', { class: 'adm-dl adm-ai__compare' });
    const pairs: [string, string, string][] = [
      ['제목', aiOut.title, str(row.title)],
      ['요약', aiOut.summary, str(row.summary)],
      ['본문', aiOut.body, str(row.body)],
    ];
    let allSame = true;
    for (const [label, said, now] of pairs) {
      const same = said.trim() === now.trim();
      if (!same) allSame = false;
      dl.append(
        h('dt', {}, label, h('span', { class: `adm-badge${same ? '' : ' adm-badge--wait'}`, 'data-ai-same': same ? 'same' : 'changed' }, same ? REVIEW_TEXT.same : REVIEW_TEXT.changed)),
        h('dd', { 'data-ai-said': label }, said || '—'),
      );
      if (!same) dl.append(h('dt', { class: 'adm-ai__now' }, REVIEW_TEXT.now), h('dd', { 'data-ai-now': label }, now || '—'));
    }
    side.append(
      h(
        'section',
        { class: 'adm-section', 'aria-labelledby': 'adm-ai-h', 'data-review-ai': aiOut.passed ? 'passed' : 'fixed' },
        h('h2', { id: 'adm-ai-h', class: 'adm-h2' }, REVIEW_TEXT.title),
        h('p', { class: 'adm-help', 'data-ai-note': allSame ? 'same' : 'changed' }, `${aiOut.passed ? REVIEW_TEXT.passed : REVIEW_TEXT.notPassed} ${allSame ? REVIEW_TEXT.allSame : REVIEW_TEXT.someChanged}`),
        aiOut.passed || !aiOut.hits.length
          ? null
          : h(
              'div',
              { 'data-ai-rules': String(aiOut.hits.length) },
              h('p', { class: 'adm-progress__t' }, REVIEW_TEXT.hitsTitle),
              h('ul', { class: 'adm-check-hits' }, aiOut.hits.map((x) => h('li', { 'data-ai-rule': x.rule }, leftLine(x)))),
              h(
                'p',
                { class: aiLeft.length ? 'adm-form__error' : 'adm-help', 'data-ai-left-count': String(aiLeft.length) },
                aiLeft.length ? REVIEW_TEXT.leftSome(aiLeft.length) : REVIEW_TEXT.leftNone,
              ),
            ),
        dl,
        aiOut.run_ids.length ? h('p', { class: 'adm-help', 'data-ai-runs': '' }, runIdsText(aiOut.run_ids)) : null,
      ),
    );
  }
  // 자료로 만든 글은 자료 원문을 위 나란히 보기가 보여 준다(여기에 칸 이름 그대로 늘어놓지 않는다)
  const shaped = extract ? [] : inputLines(src?.input);
  const input: [string, unknown][] = shaped
    ? shaped.map((x) => [x.label, x.value])
    : src && src.input && typeof src.input === 'object' ? Object.entries(src.input as Record<string, unknown>).filter(([, v]) => v !== null && v !== '') : [];
  // 메모가 빈 까닭(운영실이 새로 고쳐 사라짐)을 보여 준다 — 원장님이 "메모를 안 넣었나" 오해하지 않게
  const memoLost = !str(src?.memo) && aiOut?.memo_lost === true;
  if (input.length || str(src?.memo) || memoLost) {
    const dl = h('dl', { class: 'adm-dl' });
    for (const [k, v] of input) dl.append(h('dt', {}, k), h('dd', {}, typeof v === 'string' ? v : JSON.stringify(v)));
    if (str(src?.memo)) dl.append(h('dt', {}, '메모'), h('dd', {}, str(src?.memo)));
    else if (memoLost) dl.append(h('dt', {}, '메모'), h('dd', { 'data-memo-lost': '' }, REVIEW_TEXT.memoLost));
    side.append(h('section', { class: 'adm-section', 'aria-labelledby': 'adm-src-h', 'data-review-source': '' }, h('h2', { id: 'adm-src-h', class: 'adm-h2' }, '센터 관리자가 넣은 원본'), dl));
  }

  // 버튼: 글·일정은 2단계-가 전이표(원장님 × 확인 대기 = 돌려보내기 · 고쳐서 공개 · 공개). 옛 실적 표(results)는 공개만 —
  // /admin/results/ 는 9단계 학생별 줄(result_entries) 화면으로 바뀌어 옛 줄을 고치는 화면이 없다(옛 표는 9D 에서 지운다).
  const actions: PostAction[] = part === 'result' ? ['publish'] : postPlan('owner', row, part === 'event' ? EVENT_TEXT : undefined).actions;
  let reasonInput: HTMLInputElement | null = null;
  let fold: HTMLDetailsElement | null = null;
  if (actions.includes('return')) {
    const rid = uid('reason');
    reasonInput = makeReasonInput(rid);
    fold = h(
      'details',
      { class: 'adm-fold', 'data-return-field': '' },
      h('summary', {}, '돌려보낼 때 사유', h('span', { id: `${rid}-help` }, '센터 관리자에게 보입니다')),
      h('div', { class: 'adm-fold__body' }, h('div', { class: 'adm-field' }, h('label', { for: rid }, '사유 한 줄'), reasonInput)),
    );
    side.append(fold);
  }

  const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-post-error': '' });
  const buttons = actions.map((a) =>
    h('button', { type: 'button', class: `adm-btn${a === 'publish' ? ' adm-btn--primary' : ''}`, 'data-action': a, onclick: () => void act(a) }, ACTION_LABEL[a]),
  );
  // 아래 고정 줄에는 버튼만 둔다. 안내 · 막힘 · 확인 문구는 고정 줄 바로 위(본문 흐름)에 두어 휴대폰에서 고정 줄이 커지지 않게 한다.
  const notes = h(
    'div',
    { class: 'adm-post-notes', 'data-post-notes': '' },
    h('p', { class: 'adm-autosave' }, '공개 버튼을 누르면 같은 자동 검사를 한 번 더 돌린 뒤 공개합니다.'),
    errorBox,
  );
  const bar = h('div', { class: 'adm-post-actions', 'data-post-actions': '' }, h('div', { class: 'adm-form__actions', 'data-count': String(buttons.length) }, buttons));
  body.append(h('div', { class: extract ? 'adm-review adm-review--src' : 'adm-review' }, main, side), notes, bar);

  const setBusy = (on: boolean) => buttons.forEach((b) => (b.disabled = on));
  const fail = (message: string, focus?: HTMLElement | null) => {
    errorBox.textContent = message;
    errorBox.hidden = false;
    setBusy(false);
    // 걸린 칸(돌려보낼 때 사유)이 있으면 칸 바로 아래에도 같은 글 · 초점, 없으면 상자를 화면 안으로(../field-error.ts)
    if (!showFieldErrors([[focus, message]], { box: errorBox })) revealBox(errorBox);
  };

  // 앞 [공개] · [돌려보내기]의 응답을 받지 못했다(통신 끊김 · 10초 제한) — 서버에서는 됐을 수 있다
  let lost = false;
  /** 오류가 났지만 서버에서는 이미 됐는가(응답만 못 받음). 다시 읽어 확인한 것만 참 */
  const landed = async (err: SaveError, values: Record<string, unknown>): Promise<boolean> => {
    if (isLostRequest(err)) lost = true;
    return lost && (await statusLanded(ctx.supabase, row, values, { table: TABLE[part], event }));
  };

  async function act(action: PostAction, nameHit?: CheckHit): Promise<void> {
    errorBox.hidden = true;
    if (action === 'fix-publish') {
      // [이름입니다 · 고치러 가기]로 왔으면 낱말 · 칸을 주소에 붙인다(편집 화면이 열자마자 그 칸 · 안내를 보인다)
      const nf = nameHit?.match ? `&${nameFixQuery(nameHit)}` : '';
      // 설명회·간담회 안내 글은 글 만들기 화면(일정 칸이 거기에만 있다)
      if (event) {
        location.assign(`/admin/write/?id=${String(row.id)}&from=review${nf}`);
        return;
      }
      const path = part === 'post' ? ADMIN_LIST[kind as PostType] : part === 'event' ? '/admin/events/' : '/admin/results/';
      location.assign(`${path}?from=review${nf}#edit-${row.id}`);
      return;
    }
    let values: Record<string, unknown>;
    if (action === 'return') {
      const why = reasonInput?.value.trim() ?? '';
      if (!why) {
        if (fold) fold.open = true;
        return fail(RULE_TEXT.reasonRequired, reasonInput);
      }
      values = statusPayload('return', why);
    } else {
      // 준비 중 틀(post-template.ts templateReady)의 글은 공개하지 않는다(글 만들기 · 글쓰기 화면과 같은 함수)
      const soon = part === 'post' ? templateBlockText(row.template) : null;
      if (soon) return fail(soon);
      // 공개: 저장 전 자동 검사를 한 번 더. 금지 문구·개인정보는 막고, 대괄호 글자만 걸렸으면 한 번 더 눌러야 공개.
      const hits = nameList ? [...runCheck(), ...nameList] : await withNames();
      showList(hits);
      // 걸린 AI 초안의 문장이 그대로 남았으면 공개하지 않는다(글 만들기 화면 · 글 목록 편집기와 같은 비교). 대괄호 확인보다 먼저.
      if (aiLeft.length) return fail(REVIEW_TEXT.publishBlocked);
      if (sourceFailed) return fail(REVIEW_TEXT.sourceFailed);
      // 문구는 버튼 바로 위(고정 줄 밖)에 보이게 스크롤한다. 걸린 문장 목록은 검사 칸에 그대로 있다.
      if (!gate.pass(hits)) return fail(verdictText(hits));
      if (tcheck && !tcheck.ok && tcheck.kind === 'concept') {
        fail(`${tcheck.message} ${CONCEPT_GATE_TEXT.elsewhere}`);
        errorBox.append(' ', conceptOpen());
        return;
      }
      if (conceptBody) return fail(`${conceptBody} [${ACTION_LABEL['fix-publish']}]로 고칠 수 있습니다.`);
      if (tbad.length) return fail(`틀 자료를 고친 뒤 공개하세요: ${problemLine(tbad[0])}`);
      // 사진 가림 관문: 기록 없는 사진 · 가리지 않은 대표 · 사진 수는 [고쳐서 공개]로 고친다. 사진을 본 확인 칸
      if (post) {
        const pg = photoGate(gateInput ?? post);
        if (!pg.ok) return fail(`${pg.message} [${ACTION_LABEL['fix-publish']}]로 고칠 수 있습니다.`);
      }
      // "가린 곳 없음" 그림은 한 번 열어 봐야 한다(가린 곳이 있는 그림은 강제하지 않음)
      const unseen = photoUnseen(photoView, ACTION_LABEL.publish);
      if (unseen) return fail(unseen.message, unseen.focus);
      if (part === 'post' && needsConsent(str(row.category)) && row.consent_confirmed !== true) {
        return fail(consentNeededText(ACTION_LABEL.publish));
      }
      if (event) {
        const bad = validateEventRow(event)[0];
        if (bad) return fail(`일정을 고친 뒤 공개하세요: ${bad.message}`);
      }
      values = part === 'result' ? { is_visible: true } : statusPayload('publish');
    }
    setBusy(true);
    let error: SaveError | null;
    if (event) {
      // 짝: 두 줄을 한 거래로(event_notice_set_status). 한쪽만 바꾸면 DB 가 거절한다.
      const err = await setPairStatus(ctx.supabase, row, event, action === 'return' ? 'return' : 'publish', str(values.return_reason));
      if (err && !(await landed(err, values))) return fail(pairErrorText(err, { common: (row.center_id ?? null) === null, isOwner: true }));
      toast(DONE_TEXT[action]);
      void refreshNavCount(ctx.supabase);
      location.hash = '';
      return;
    }
    if (part === 'post') error = (await updatePostIfSame(ctx.supabase, row, values)).error;
    else error = await updateRowIfSame(ctx.supabase, TABLE[part], row, values);
    if (error && !(await landed(error, values))) return fail(errorText(error));
    toast(DONE_TEXT[action]);
    void refreshNavCount(ctx.supabase);
    location.hash = '';
  }
}

/** 검사 모듈을 받지 못했을 때(그 모듈 안 글자는 쓸 수 없다) */
const WARN_FAILED = '참고 경고를 재지 못했습니다. 화면을 새로 고침하세요.';

/** 노란 한 줄: 참고 경고를 재지 못함 */
function warnFailedLine(attr: string): HTMLElement {
  return h('p', { class: 'adm-warn-failed', role: 'status', [attr]: '' }, WARN_FAILED);
}

/**
 * 참고 경고(사람 이름 · 이름 의심 · 말투)를 재서 자동 검사 칸 아래에 그린다. 노란 표시(data-state warn), 공개를 막지 않는다.
 * 칸 이름(제목 · 요약 · 본문)과 걸린 낱말 · 문장 · 이유를 한 줄씩 보인다. 머리 줄 고리 글자를 돌려준다(경고 0건 · 실패면 '').
 */
/** 참고 경고 이름이 자동 검사 이름 줄의 낱말과 같은가(빈칸을 뺀 꼴에서 서로 들어 있음 — "김민준 학생" ↔ 김민준) */
function shownInCheck(word: string, shown: readonly string[]): boolean {
  const w = word.replace(/\s+/g, '');
  return shown.some((k) => k.length >= 2 && (w.includes(k) || k.includes(w)));
}

/**
 * shown 이 있으면(자동 검사 이름 줄을 돈 글) 그 줄에 나온 낱말은 참고 경고 사람 이름에서 뺀다 — 같은 낱말을 두 군데 보이지 않게.
 * 뺀 뒤 남은 것이 없으면 사람 이름 줄(확실 · 의심)을 그리지 않는다. 말투 줄은 그대로.
 */
async function fillWarnings(box: HTMLElement, row: Row, centerNames: string[], shown: Promise<string[]> | null = null): Promise<string> {
  let m: typeof import('../review-warnings');
  try {
    m = await import('../review-warnings');
  } catch {
    box.dataset.reviewWarn = 'failed';
    box.replaceChildren(warnFailedLine('data-review-warn-failed'));
    return '';
  }
  const all = m.reviewWarnings({ title: row.title, summary: row.summary, body: row.body, template: row.template, type: row.type, category: row.category }, centerNames);
  const inCheck = shown ? await shown : null;
  const w = inCheck ? { ...all, sure: all.sure.filter((x) => !shownInCheck(x.word, inCheck)), names: all.names.filter((x) => !shownInCheck(x.word, inCheck)) } : all;
  const item = (key: 'sure' | 'names' | 'tone', lines: string[], okText: string, badText: string, note: string) =>
    h(
      'li',
      { 'data-state': lines.length ? 'warn' : 'done', 'data-warn-kind': key, 'data-warn-count': String(lines.length) },
      h('span', { class: 'adm-progress__ic', 'aria-hidden': 'true' }, lines.length ? '?' : '✓'),
      h(
        'div',
        {},
        h('p', { class: 'adm-progress__t' }, lines.length ? badText : okText),
        lines.length ? h('p', { class: 'adm-help' }, note) : null,
        lines.length ? h('ul', { class: 'adm-check-hits' }, lines.map((t) => h('li', { 'data-warn-hit': key }, t))) : null,
      ),
    );
  const total = m.warnCount(w);
  box.dataset.reviewWarn = total ? 'warn' : 'ok';
  box.replaceChildren(
    h('p', { class: 'adm-help' }, m.WARN_TEXT.note),
    h(
      'ul',
      { class: 'adm-progress' },
      // 확실한 이름은 있을 때만 첫 묶음으로
      w.sure.length ? item('sure', w.sure.map(m.nameLine), '', m.WARN_TEXT.sure(w.sure.length), m.WARN_TEXT.sureNote) : null,
      inCheck && !w.names.length ? null : item('names', w.names.map(m.nameLine), w.sure.length ? m.WARN_TEXT.namesOkOther : m.WARN_TEXT.namesOk, m.WARN_TEXT.names(w.names.length), m.WARN_TEXT.namesNote),
      item('tone', w.tone.map(m.toneLine), m.WARN_TEXT.toneOk, m.WARN_TEXT.toneTitle(w), m.WARN_TEXT.toneNote),
    ),
  );
  return total ? m.WARN_TEXT.jump(total) : '';
}

/** 짝 일정 값(설명회·간담회 안내 글 확인). 정원은 관리자에게만 보이는 값이다. */
function eventBox(event: Row, post: Row): HTMLElement {
  const dl = h('dl', { class: 'adm-dl', 'data-review-event': '' });
  const end = str(event.ends_at) ? formatDateTime(str(event.ends_at)).slice(-5) : '';
  const kind = isEventKind(event.kind) ? event.kind : 'briefing';
  const target = eventTargetText({ target_grades: normalizeTargetGrades(event.target_grades), target: str(event.target) }) ?? '';
  const pairs: [string, string][] = [
    ['종류', isEventKind(event.kind) ? EVENT_KIND_LABEL[event.kind] : ''],
    ['일정 제목', str(event.title)],
    ['일시', `${formatEventAt(str(event.event_at))}${end ? ` – ${end}` : ''}`],
    ['신청 마감', str(event.apply_until) ? formatEventAt(str(event.apply_until)) : DEADLINE_TEXT.empty(formatEventAt(str(event.event_at)))],
    ['장소', str(event.location)],
    ['대상', target],
    // 재원생 대상 칸이 없는 DB(묶음 ET 적용 전)의 줄이면 "아니요"로도 적지 않는다(고른 값처럼 보이지 않게 — PR #250 재채점 막음 #1)
    ...(Object.hasOwn(event, 'enrolled_only') ? [['재원생 대상', event.enrolled_only === true ? enrolledNoticeText(kind) : '아니요'] as [string, string]] : []),
    ['정원(관리자만)', typeof event.capacity === 'number' ? String(event.capacity) : ''],
    ['마감', event.is_closed === true ? '마감함' : '받는 중'],
  ];
  for (const [k, v] of pairs) dl.append(h('dt', {}, k), h('dd', {}, v || '—'));
  const topics = topicsOf(post.template_data);
  return h(
    'section',
    { class: 'adm-section', 'aria-labelledby': 'adm-ev-h' },
    h('h2', { id: 'adm-ev-h', class: 'adm-h2' }, '함께 공개할 일정'),
    h('p', { class: 'adm-help' }, PAIR_TEXT.together),
    dl,
    topics.length ? h('div', {}, h('p', { class: 'adm-help' }, '다루는 내용'), h('ul', { class: 'adm-check-hits' }, topics.map((t) => h('li', {}, t)))) : null,
  );
}

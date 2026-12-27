/**
 * 글 관리(공지사항 · 센터 이야기 · 입시정보) — 원장님 결정(2026-11-30), docs/08 "글".
 *
 * - 목록: 분류·상태(임시저장 · 확인 대기 · 공개)로 거르기. 카드마다 상태 · 돌려보낸 사유 · 요청/확인 시각 · 대표 이미지 · 이 기기에 저장 안 한 글 표시.
 *   공개 글(또는 조회가 쌓인 글)은 메타 줄 끝에 "조회 N회"(Item 156 — post_views, ../post-views.ts. 방문자 화면에는 보이지 않음).
 * - 글쓰기(주소 #new, #edit-번호): 제목 · 분류 · 요약 · 본문(서식 버튼: 소제목 · 굵게 · 목록 · 번호 · 링크 · 사진) ·
 *   사진 여러 장(editor/photos.ts: 순서 · 빼기 · 대표 · 설명 · 진행 · 다시 시도) · 대표 이미지 · 첨부(PDF) · 상단 고정 · 동의 확인 ·
 *   미리보기(방문자 화면과 같은 모양, editor/preview.ts) · 확인 흐름 버튼(역할 × 상태, ../review.ts) · 지우기.
 * - 확인 흐름(supabase/review-flow.sql, docs/07·08): 운영실은 임시저장 · 확인 요청 · 요청 취소 · 내리기, 공개는 원장님만.
 *   DB 트리거가 거절하면 그 한국어 문구를 그대로 보여 준다(dom.ts errorText).
 * - 고칠 때는 "마지막으로 읽은 뒤 바뀌었는지"(updated_at)를 조건으로 저장한다. 그 사이 다른 곳에서 바뀌었으면 덮어쓰지 않고 알린다.
 * - 쓰는 중에는 이 기기에 자동 보관한다(editor/draft.ts). 서버에는 버튼을 누를 때만 저장한다(이유는 draft.ts).
 * - 저장은 posts 표에 행 하나를 넣거나 고치는 것뿐이다(외부 도구도 같은 방법으로 글을 올릴 수 있게, 화면에만 있는 가공 없음).
 *   공개 시각·수정 시각·요청/확인 시각·작성자는 DB 트리거가 넣는다. 권한은 RLS(can_manage)가 지킨다: 센터 관리자는 자기 센터 글만,
 *   통합 글(입시정보·통합 공지, center_id null)은 통합 관리자만. 화면도 권한에 맞는 선택지만 보여 준다.
 * - 저장하면 글에서 빠진 옛 파일을 지운다(실패해도 글 저장은 유지). 공개된 적이 있는 글도 바로 지운다(내려 달라는 요청 — review.ts mediaToRemove).
 *   저장하지 않고 나간 글의 새 파일은 기기 보관본이 쓰므로 남기고,
 *   보관본을 [버리기]하면 지운다.
 */
import { ACCESS_TEXT, accessLostText } from '../access';
import { type AdminContext, type Mount, hideScope, showScope } from '../boot';
import { stepNavList } from '../step-nav';
import { clear, emptyNotice, errorRow, errorText, formatDate, formatDateTime, h, loadErrorText, notice, toast, uid } from '../dom';
import { removeMedia, uploadMedia } from '../media';
import { HUB_LABEL, canPickCenter, centerLabel, mineWhenAll, pickableCenters } from '../my-centers';
import {
  CONSENT_LABEL,
  POST_TYPE_LABEL,
  categoriesOf,
  needsConsent,
  postPath,
  scopeAllowed,
  toFiles,
  toImages,
  type Post,
  type PostFile,
  type PostImage,
  type PostType,
} from '../../posts';
import { KEEP_NOTE, clearDraft, draftIds, draftKey, keepMaskNote, keepRestoreNote, keepSafe, loadDraft, photosLeftNote, resumeDraft, saveDraft, shouldOffer, writeKey, type Draft } from '../editor/draft';
import { bodyField } from '../editor/body-field';
import { coverPlainField } from '../editor/cover-plain-field';
import { coverPlainOf, withCoverPlain } from '../../cover-plain';
import { classPanel, type ClassPanel } from '../editor/classes';
import { validateConcept } from '../../post-concept';
import { TEMPLATES, conceptMode, factsSaveData, isFactsTemplate, isTemplateCode, templateBlockText, templatesFor, type TemplateCode } from '../../post-template';
import { storyFields, type StoryFields } from '../editor/story-fields';
import { autoStore, cleanupMedia, dropNotes, field, holdFields, postPayload, setBusy as busyIn, showError } from '../editor/post-form';
import { imageRef, remapImageRefs } from '../editor/format';
import { dropFresh } from '../editor/orphans';
import { photoManager, textPicNote } from '../editor/photos';
import { makeFromHref } from '../make-from-href';
import { openPreview } from '../editor/preview';
import { centerPhones, checkList, clearNameBlocked, conceptPost, confirmGate, consentNeededText, HONOR_CATEGORY, nameField, nameFixQuery, nameFixText, nameHits, nameTarget, NAME_TEXT, nameUi, notNameStore, readNameFix, postCheckFields, publishCheck, rosterNeedsFix, rosterSummary, rosterSummaryLine, verdictText, type CheckKind } from '../publish-check';
import { insertPost, updatePostIfSame } from '../save';
import { listThumb } from '../list-thumb';
import { readPostViews, viewsText } from '../post-views';
import { postDefaults } from '../../../data/visuals.json';
import type { DefaultPhotoTable } from '../../notice-photo';
import { LEFT_TEXT, leftGroups, leftoverHits, loadAiSources, noteKeepText } from '../ai-sources';
import { CONCEPT_GATE_TEXT, PHOTO_GATE_TEXT, conceptPending, maskedPhotos, notebookPost, photoGate, templateGate, whubImage, writeOpens, type PhotoGateResult } from '../template-gate';
import { orderChecks, readPhotoChecks } from '../editor/mask/record';
import { eulReul } from '../../josa';
import { HANDOFF_TEXT, handoffDraft, takeHandoff } from '../handoff-store';
import { presetCategory } from '../editor/template-pick';
import { AI_OFF_TEXT, readAiEnabled } from '../ai-switch';
import { rosterPanel } from '../editor/roster-input';
import { KEPT_TAGS, keptDiff } from '../editor/diff-view';
import { POST_FIND_MAX, POST_FIND_TEXT, postFindFilter } from '../post-find';
import { DONE_TEXT, UNPUBLISH_CONFIRM, editBadge, editedTime, photoReview, photoSeenNeeded, photoUnseen, reasonFieldset, returnedBadge, reviewTimes, statusBadge } from '../review-ui';
import {
  EDIT_TEXT,
  failKeptText,
  keptDiffRows,
  loadEditRequest,
  loadEditRequests,
  mediaAfterSubmit,
  mediaAfterGone,
  mediaOf,
  postChanges,
  submitEditRequest,
  withRequest,
  WITHDRAW_TEXT,
  withdrawEditRequest,
  TABLE as EDIT_TABLE,
  type EditLoad,
  type EditRequest,
} from '../edit-request';
import {
  ACTION_LABEL,
  RULE_TEXT,
  postPlan,
  publishedOnce,
  returnReason,
  nextStatus,
  sendsContent,
  statusOf,
  statusPayload,
  summaryHelp,
  type PostAction,
  type ReviewStatus,
} from '../review';

type Row = Record<string, unknown> & { id: number };
/** 글쓰기 화면 [확인 요청]에서 막는 검사(그 밖의 검사는 목록에 보이기만 하고 [공개] 때 막는다) */
const REQUEST_BLOCKS: ReadonlySet<CheckKind> = new Set<CheckKind>(['person_name', 'roster_name', 'roster_score']);

const PAGE = 20;
/** 공개 글 수정 요청의 걸음 이름(글 만들기 화면 screens/write.ts 의 수정 요청 걸음과 같은 말 — 틀 고르기는 이 화면에 없음) */
const ASK_STEPS = ['주요 정보', '미리보기', '수정 요청'] as const;
const LIST_COLUMNS =
  'id,type,center_id,category,title,status,pinned,cover_url,published_at,updated_at,created_at,requested_at,reviewed_at,return_reason,template';
/**
 * 목록 카드 그림 칸(../list-thumb.ts)에 더 받는 칸 — 종류마다 필요한 것만(Item 147 후속).
 * - 센터 이야기: images · body(글 안 첫 사진 · 내신분석 · 내신 우수자 본문 표 — 방문자 센터 이야기 목록 STORY_LIST_COLUMNS 와 같은 칸).
 * - 공지사항: summary(기본 사진 낱말 — notice-photo.ts photoKindOf) · event_id(설명회 · 간담회 짝 일정 종류 → 사진 종류).
 * - 입시정보: summary · body(본문 표 "표" 면 · 주제 사진 낱말 — card-table.ts admissionTable · notice-photo.ts admissionTopic, Item 159 2단계).
 *   모두 관리자가 글쓰기 화면에서 이미 읽는 칸이다(select('*') — 같은 RLS).
 */
const THUMB_COLUMNS: Readonly<Record<PostType, string>> = { story: ',images,body', notice: ',summary,event_id', admission: ',summary,body' };
/** 기본 사진 배정표(방문자 카드와 같은 표 — src/lib/images.ts) */
const PHOTO_TABLE = postDefaults as unknown as DefaultPhotoTable;

const STATUS_OPTIONS = [
  { value: '', label: '전체' },
  { value: 'draft', label: '임시저장' },
  { value: 'pending', label: '확인 대기' },
  { value: 'published', label: '공개' },
] as const;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** 자동 보관 간격(입력이 멈춘 뒤) */
const AUTOSAVE_MS = 600;

export function postsScreen(type: PostType): Mount {
  return (body: HTMLElement, ctx: AdminContext) => mountPosts(body, ctx, type);
}

function mountPosts(body: HTMLElement, ctx: AdminContext, type: PostType): void {
  const noun = POST_TYPE_LABEL[type];
  const categories = categoriesOf(type);
  /** 지금 편집 화면을 떠날 때 할 일(확인창 · 정리). false 면 떠나지 않는다. */
  let leaveEditor: (() => Promise<boolean>) | null = null;
  /** 방금 저장한 행(새 글 저장 뒤 #edit-번호 로 옮길 때 다시 조회하지 않는다) */
  let justSaved: Row | null = null;
  /** 저장 뒤 다시 연 편집 화면에서 보일 한 줄(이름 답 기록 실패 — 저장은 되었고 화면이 새로 그려지므로 건너 보낸다) */
  let carryNote: string | null = null;
  const keyOf = (id: number | null) => draftKey(ctx.admin.id, type, id);
  /** 새 글 분류 미리 정하기(글 만들기 첫 화면 [센터 이모저모] 카드 — ?category=, template-pick.ts directStoryHref). 한 번 쓰고 주소에서 뺀다 */
  let presetOnce: string | null = null;
  /** 목록 카드 기본 사진용 짝 일정 종류(events.id → kind, readEventKinds) */
  const eventKinds = new Map<string, string>();
  /** 글 번호 → 조회수(post_views 를 읽은 글만 열쇠가 있다 — 줄이 없으면 0. 못 읽은 글은 조회수 문구를 빼고 그린다) */
  const views = new Map<number, number>();
  /** 글 번호 → 공개 글 수정 요청(묶음 ER — ../edit-request.ts). null = 표가 없거나 못 읽음(목록 표시 없음 · 지금처럼) */
  let editReqs: Map<number, EditRequest> | null = null;
  /** 지금 편집 화면의 요청 읽기(저장 · 내리기 뒤 같은 글을 다시 그릴 때 그대로 쓴다 — 요청은 그 사이 바뀌지 않음, PR #259 채점 권고 3) */
  let lastEdit: { id: number; edit: EditLoad } | null = null;

  const route = async () => {
    if (leaveEditor && !(await leaveEditor())) return;
    leaveEditor = null;
    clear(body);
    const hash = location.hash;
    // 편집 화면에는 [센터] 칸이 따로 있어 머리글 센터 선택을 숨기고(바꾸면 편집 화면이 다시 그려진다), 목록으로 오면 다시 보인다(총괄 · 여러 센터를 맡은 센터 관리자)
    // 입시정보는 통합 글만이라(center_id 없음) 머리글 센터 선택을 어디에도 쓰지 않는다 — 목록에서도 숨긴다(관리자 점검 F9)
    if (hash === '#new' || /^#edit-\d+$/.test(hash) || type === 'admission') hideScope();
    else if (canPickCenter(ctx)) showScope();
    if (hash === '#new') {
      presetOnce = presetCategory(location.search, type);
      const q = new URLSearchParams(location.search);
      if (q.has('category')) {
        q.delete('category');
        const rest = q.toString();
        history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}${hash}`);
      }
      // 자료로 만들기(센터 이모저모)가 넘긴 제목 · 본문: 한 번 꺼내고 바로 지운다(../make-from-handoff.ts)
      const got = type === 'story' ? takeHandoff(ctx.admin.id) : null;
      return openEditor(null, got ? handoffDraft(got) : null, got !== null);
    }
    const m = /^#edit-(\d+)$/.exec(hash);
    if (m) {
      const saved = justSaved;
      justSaved = null;
      return saved && saved.id === Number(m[1]) ? openEditor(saved, null, false, lastEdit?.id === saved.id ? lastEdit.edit : null) : loadAndEdit(Number(m[1]));
    }
    renderList();
  };

  // 입시정보 [새 입시정보 AI 로 쓰기](관리자 점검 1218 F1): AI 스위치가 꺼짐(ai_limits.enabled = false)이면 그 단추를 숨기고
  // [새 입시정보 직접 쓰기]를 진한 단추로, 위에 꺼짐 안내 한 줄. 못 읽으면(null) 지금 화면 그대로(../ai-switch.ts)
  let aiOff = false;
  function applyAiOff(): void {
    const bar = body.querySelector('[data-list-new]');
    if (!aiOff || !bar || bar.previousElementSibling?.matches('[data-ai-off-row]')) return;
    bar.querySelector('[data-new-post="ai"]')?.remove();
    bar.querySelector('[data-new-post="direct"]')?.classList.add('adm-btn--primary');
    // 목록 머리는 넓은 화면에서 단추 줄 · 거르기 줄을 나란히 둔다 — 안내 상자는 한 줄을 다 쓰는 칸에 넣어 단추 줄과 나란히 서지 않게
    bar.before(h('div', { 'data-ai-off-row': '' }, h('div', { class: 'adm-return-box', role: 'note', 'data-ai-off': '' }, h('p', { class: 'adm-return-box__t' }, AI_OFF_TEXT.title), h('p', {}, AI_OFF_TEXT.admission))));
  }
  if (type === 'admission') {
    void readAiEnabled(ctx.supabase).then((on) => {
      aiOff = on === false;
      applyAiOff();
    });
  }

  window.addEventListener('hashchange', () => void route());
  void route();

  // ── 목록 ─────────────────────────────────────────────

  function renderList(): void {
    const filters = { category: '', status: '' };
    /** 찾는 말(운영 점검 1차 Item 166 가-9 — 제목 · 요약 · 본문 낱말, ../post-find.ts). [찾기](또는 Enter)를 눌러야 찾는다 */
    let findText = '';
    let rows: Row[] = [];
    const list = h('ul', { class: 'adm-list', 'aria-live': 'polite' });
    const more = h('button', { type: 'button', class: 'adm-btn adm-more', hidden: true }, '더 보기');
    const status = h('p', { class: 'adm-count', role: 'status' });
    const local = new Set(draftIds(ctx.admin.id, type));
    /** 읽기 차례 번호: 거르기를 빨리 바꾸면 늦게 온 앞 응답이 새 목록을 덮지 않게 마지막 요청만 그린다(활동 로그 logs.ts 와 같은 꼴, 점검 229 권고 1) */
    let loading = 0;

    const select = (label: string, options: readonly { value: string; label: string }[], key: keyof typeof filters) => {
      const id = uid(key);
      const el = h(
        'select',
        {
          id,
          class: 'adm-input',
          onchange: (e: Event) => {
            filters[key] = (e.target as HTMLSelectElement).value;
            void load(true);
          },
        },
        options.map((o) => h('option', { value: o.value }, o.label)),
      );
      return h('div', { class: 'adm-filter' }, h('label', { for: id }, label), el);
    };

    // 찾기 칸: 예약함 찾기 칸(screens/inbox-find.ts)과 같은 꼴 — 칸 이름 · 칸 + [찾기] · 도움말, 거르기 상자 맨 앞 한 줄 전체
    const findId = uid('find');
    const findHelpId = uid('find');
    const findInput = h('input', {
      id: findId,
      type: 'search',
      class: 'adm-input',
      autocomplete: 'off',
      spellcheck: 'false',
      enterkeyhint: 'search',
      maxlength: POST_FIND_MAX,
      placeholder: POST_FIND_TEXT.placeholder,
      'aria-describedby': findHelpId,
      'data-find-text': '',
    });
    const findForm = h(
      'form',
      { class: 'adm-filter adm-find', role: 'search', 'data-find-form': '' },
      h('label', { for: findId }, POST_FIND_TEXT.label),
      h('div', { class: 'adm-find__row' }, findInput, h('button', { type: 'submit', class: 'adm-btn', 'data-find-submit': '' }, POST_FIND_TEXT.submit)),
      h('p', { class: 'adm-help', id: findHelpId }, POST_FIND_TEXT.help),
    );
    findForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const next = findInput.value.trim().replace(/\s+/g, ' ');
      findInput.value = next;
      if (!next && !findText) return;
      findText = next;
      void load(true);
    });
    // 찾기 칸의 지우기(×)로 비우면 바로 전체로
    findInput.addEventListener('search', () => {
      if (!findInput.value && findText) {
        findText = '';
        void load(true);
      }
    });

    const newDraft = local.has(null) ? loadDraft(keyOf(null)) : null;
    // 글 만들기 화면(screens/write.ts)에서 쓰다 만 새 글(이 영역의 틀을 골랐을 때 — 입시정보는 통합 입시정보 틀 admission_info)
    const writeDraft = loadDraft(writeKey(ctx.admin.id));
    const writeType = writeDraft && isTemplateCode(writeDraft.template) ? TEMPLATES[writeDraft.template].type : null;
    body.append(
      h('p', { class: 'adm-intro' }, introText()),
      // 목록 화면 차례(총괄 결정 D4): 머리말 → 새로 만들기 단추 줄 → 거르기 줄 → 건수 → 목록
      h(
        'div',
        { class: 'adm-toolbar', 'data-list-new': '' },
        // 공지사항 · 센터 이야기의 새 글은 글 만들기 화면(틀 고르기부터).
        // 입시정보(총괄 관리자 화면)는 둘: [새 입시정보 AI 로 쓰기] → 글 만들기(입시정보 틀, 입시정보 계획서 1-C) · [새 입시정보 직접 쓰기] → 지금 글쓰기 화면(틀 없음)
        // 단추 이름은 다른 게시판과 같은 "새 ○○ …" 꼴(관리자 점검 F11)
        type === 'admission'
          ? h('a', { class: 'adm-btn adm-btn--primary', href: '/admin/write/?from=admission', 'data-new-post': 'ai' }, '새 입시정보 AI 로 쓰기')
          : h('a', { class: 'adm-btn adm-btn--primary', href: `/admin/write/?from=${type}`, 'data-new-post': '' }, `새 ${noun} 쓰기`),
        type === 'admission' ? h('a', { class: 'adm-btn', href: '#new', 'data-new-post': 'direct' }, '새 입시정보 직접 쓰기') : null,
      ),
      h(
        'div',
        { class: 'adm-find-box', 'data-list-filter': '' },
        findForm,
        categories.length
          ? select('분류', [{ value: '', label: '전체' }, ...categories.map((c) => ({ value: c, label: c }))], 'category')
          : null,
        select('상태', STATUS_OPTIONS, 'status'),
      ),
      ...(newDraft && shouldOffer(newDraft, null)
        ? [h(
            'div',
            { class: 'adm-local', 'data-local-new': '' },
            h('p', {}, h('span', { class: 'adm-badge adm-badge--local' }, '이 기기에만 있음'), ` 쓰던 새 글: ${newDraft.fields.title.trim() || '(제목 없음)'}`),
            h('p', { class: 'adm-help' }, `${formatDateTime(new Date(newDraft.savedAt).toISOString())} 자동 보관. 서버에 저장하지 않았습니다.`),
            h('a', { class: 'adm-btn', href: '#new' }, '이어 쓰기'),
          )]
        : []),
      ...(writeDraft && writeType === type
        ? [h(
            'div',
            { class: 'adm-local', 'data-local-write': '' },
            h('p', {}, h('span', { class: 'adm-badge adm-badge--local' }, '이 기기에만 있음'), ` 글 만들기에서 쓰던 새 글: ${writeDraft.fields.title.trim() || '(제목 없음)'}`),
            h('p', { class: 'adm-help' }, `${formatDateTime(new Date(writeDraft.savedAt).toISOString())} 자동 보관. 서버에 저장하지 않았습니다.`),
            h('a', { class: 'adm-btn', href: `/admin/write/?from=${type}` }, '이어 하기'),
          )]
        : []),
      status,
      list,
      more,
    );
    more.addEventListener('click', () => void load(false));

    async function load(reset: boolean): Promise<void> {
      const ticket = ++loading;
      if (reset) {
        rows = [];
        clear(list);
        status.textContent = findText ? POST_FIND_TEXT.searching : '불러오는 중…';
      }
      more.disabled = true;
      let q = ctx.supabase.from('posts').select(LIST_COLUMNS + THUMB_COLUMNS[type]).eq('type', type);
      if (type === 'admission') q = q.is('center_id', null);
      else if (ctx.scope) q = q.eq('center_id', ctx.scope);
      else if (mineWhenAll(ctx)) q = q.in('center_id', mineWhenAll(ctx) as string[]);
      if (filters.category) q = q.eq('category', filters.category);
      if (filters.status) q = q.eq('status', filters.status);
      const found = postFindFilter(findText);
      if (found) q = q.or(found);
      const from = rows.length;
      const { data, error } = await q
        .order('pinned', { ascending: false })
        .order('updated_at', { ascending: false })
        .range(from, from + PAGE - 1);
      if (ticket !== loading) return; // 거르기를 바꿔 새로 읽는 중 — 늦게 온 앞 응답은 버린다
      more.disabled = false;
      if (error) {
        status.textContent = '';
        list.replaceChildren(errorRow(`목록을 불러오지 못했습니다. ${loadErrorText(error)}`, () => void load(true)));
        more.hidden = true;
        return;
      }
      // 고르는 칸이 종류마다 달라(THUMB_COLUMNS) 칸 이름으로 줄 꼴을 짐작하지 못한다 — 줄은 Row 로 읽는다
      const page = (data ?? []) as unknown as Row[];
      rows = rows.concat(page);
      more.hidden = page.length < PAGE;
      clear(list);
      if (rows.length === 0) {
        const filtered = Boolean(filters.category || filters.status || findText);
        // 빈 목록: 건수 줄(role=status)은 눈에는 비우고 화면 읽기용 짧은 글만(예약함 빈 목록과 같은 꼴) — "찾는 중…" 뒤 결과가 읽히게
        status.replaceChildren(h('span', { class: 'sr-only', 'data-empty-status': '' }, `${filtered ? '맞는 ' : ''}${noun} 글 없음`));
        list.append(h('li', {}, emptyNotice(`${noun} 글`, filtered, type === 'admission' ? '위 [새 입시정보 직접 쓰기]로 글을 쓰세요.' : `위 [새 ${noun} 쓰기]로 글을 쓰세요.`)));
        return;
      }
      const drafts = rows.filter((r) => statusOf(r) === 'draft').length;
      const pending = rows.filter((r) => statusOf(r) === 'pending').length;
      await Promise.all([readEventKinds(page), readViews(page), readEditRequests(page)]);
      if (ticket !== loading) return; // 짝 일정 · 조회수를 읽는 사이 거르기가 바뀜 — 새 읽기가 그린다
      // 공개 글의 "수정 요청 중"도 총괄 확인을 기다리는 것 — 대시보드 "확인 대기"(review-queue.ts centerReviewCounts)와 같은 셈으로(PR 398 채점: 대시보드 1건인데 목록 위에는 0건)
      const edits = rows.filter((r) => statusOf(r) === 'published' && editReqs?.get(r.id)?.status === 'open').length;
      // 설명회 안내 글은 대시보드가 설명회 쪽으로 세므로(짝은 한 건) 몇 건인지 함께 적는다
      const pairs = rows.filter((r) => r.template === 'event_notice' && (statusOf(r) === 'pending' || (statusOf(r) === 'published' && editReqs?.get(r.id)?.status === 'open'))).length;
      let n = { drafts, waiting: pending + edits, edits, pairs };
      // 목록이 더 있으면 앞쪽 20건만 세지 않고 서버에 묻는다 — 뒤쪽 글이 기다리는 중이면 대시보드 1건 · 목록 0건으로 어긋났다
      if (!more.hidden && !filters.category && !filters.status && !findText) {
        const all = await countAll();
        if (ticket !== loading) return;
        n = all ?? n;
      }
      const incl = [n.edits ? `공개 글 수정 요청 ${n.edits}건` : '', n.pairs ? `설명회 안내 글 ${n.pairs}건` : ''].filter(Boolean).join(' · ');
      status.textContent = `${rows.length}건${more.hidden ? '' : ' (더 있음)'} · 임시저장 ${n.drafts}건 · 확인 대기 ${n.waiting}건${incl ? `(${incl} 포함)` : ''}`;
      for (const row of rows) list.append(card(row, local.has(row.id)));
    }

    applyAiOff();
    void load(true);
  }

  /** 이 게시판 · 이 센터의 임시저장 · 확인 대기를 모두 센다(목록이 여러 쪽일 때). 못 세면 null — 읽은 쪽만 센 수를 쓴다 */
  async function countAll(): Promise<{ drafts: number; waiting: number; edits: number; pairs: number } | null> {
    const mine = mineWhenAll(ctx);
    const read = (status: string) => {
      let q = ctx.supabase.from('posts').select('id,template', { count: 'exact' }).eq('type', type).eq('status', status);
      if (type === 'admission') q = q.is('center_id', null);
      else if (ctx.scope) q = q.eq('center_id', ctx.scope);
      else if (mine) q = q.in('center_id', mine);
      return q;
    };
    const open = type === 'admission' ? { data: [], error: null } : await ctx.supabase.from(EDIT_TABLE).select('post_id').eq('status', 'open').limit(1000);
    const ids = ((open.data ?? []) as { post_id: number }[]).map((r) => r.post_id);
    const [d, p, e] = await Promise.all([read('draft').limit(1), read('pending').limit(1000), ids.length ? read('published').in('id', ids).limit(1000) : null]);
    if (d.error || p.error || e?.error || d.count === null) return null;
    const asked = e?.data ?? [];
    const waiting = [...(p.data ?? []), ...asked];
    return { drafts: d.count, waiting: waiting.length, edits: asked.length, pairs: waiting.filter((r) => r.template === 'event_notice').length };
  }

  /** 이 쪽(최대 20건) 글의 조회수를 한 번에 읽는다(더 보기는 더한 쪽만). 실패해도 목록은 그대로 */
  async function readViews(page: Row[]): Promise<void> {
    const ids = page.map((r) => r.id);
    const got = await readPostViews(ctx.supabase, ids);
    if (!got) return;
    for (const id of ids) views.set(id, got.get(id) ?? 0);
  }

  /** 이 쪽 글의 공개 글 수정 요청(묶음 ER). 표가 없거나 못 읽으면 표시 없이 지금처럼(editReqs = null) */
  async function readEditRequests(page: Row[]): Promise<void> {
    if (type === 'admission') return;
    const got = await loadEditRequests(ctx.supabase, page.map((r) => r.id));
    if (!got) {
      editReqs = null;
      return;
    }
    editReqs ??= new Map();
    for (const r of page) editReqs.delete(r.id);
    for (const [id, req] of got) editReqs.set(id, req);
  }

  /** 공지 목록의 짝 일정 종류(설명회 · 간담회 → 그 사진, 모르면 행사 사진 — notice-photo.ts). 못 읽으면 행사 사진으로 둔다 */
  async function readEventKinds(page: Row[]): Promise<void> {
    if (type !== 'notice') return;
    const ids = [...new Set(page.filter((r) => !str(r.cover_url) && r.template === 'event_notice').map((r) => str(r.event_id)))].filter((id) => id && !eventKinds.has(id));
    if (ids.length === 0) return;
    const { data } = await ctx.supabase.from('events').select('id,kind').in('id', ids);
    for (const ev of (data ?? []) as { id: unknown; kind: unknown }[]) if (typeof ev.id === 'string' && typeof ev.kind === 'string') eventKinds.set(ev.id, ev.kind);
  }

  function introText(): string {
    if (type === 'admission') return '입시정보는 통합 메인과 홈페이지 입시정보 화면에 보입니다. 총괄 관리자만 씁니다.';
    if (type === 'notice') {
      return ctx.isOwner
        ? '센터를 "통합"으로 고르면 통합 메인과 5개 센터 공지사항에 함께 보입니다.'
        : '우리 센터 공지사항에 보입니다. 통합 공지는 총괄 관리자가 씁니다.';
    }
    return '센터 메인의 "센터 이야기" 칸과 목록에 보입니다. 학생이 드러나는 글(내신 우수자)은 본인·학부모 동의를 받은 뒤 공개합니다.';
  }

  /** 메타 줄 끝 "· 조회 N회": 공개 글은 0회도, 공개된 적 없는 임시저장 · 확인 대기 글은 조회가 쌓였을 때만(계획서 7-3) */
  function viewLine(row: Row, published: boolean): HTMLElement | null {
    const text = viewsText(views.get(row.id), published);
    return text === null ? null : h('span', { 'data-post-views': String(views.get(row.id)) }, ` · ${text}`);
  }

  function card(row: Row, hasLocal: boolean): HTMLElement {
    const st = statusOf(row);
    const published = st === 'published';
    const reason = returnReason(row);
    // 공개 글 수정 요청(묶음 ER): 센터 관리자도 공개 글을 열어 고쳐 보낼 수 있다(표가 없으면 지금처럼 "열어 보기")
    const ereq = editReqs?.get(row.id) ?? null;
    const locked = postPlan(ctx.isOwner ? 'owner' : 'manager', row).locked && !(published && editReqs !== null);
    const thumb = listThumb(row, type, PHOTO_TABLE, eventKinds.get(str(row.event_id)) ?? null);
    const badges = [
      str(row.category),
      row.pinned === true ? '상단 고정' : '',
      type !== 'admission' && !ctx.scope ? ctx.centerName(row.center_id as string | null) : '',
    ].filter(Boolean);
    const href = published ? postPath({ id: row.id, type, center_id: (row.center_id as string | null) ?? null }) : null;
    // 틀로 만든 임시저장 글(돌려보낸 글 포함)은 글 만들기 화면에서 "주요 정보"부터 다시 한다. 확인 대기 · 공개 글은 지금 글쓰기 화면.
    // 설명회·간담회 안내 글은 상태와 관계없이 글 만들기 화면(일정 칸 · 짝 함수 — template-gate.ts writeOpens)
    const editHref = (st === 'draft' && isTemplateCode(row.template)) || row.template === 'event_notice' || (row.template === 'admission_info' && ctx.isOwner) ? `/admin/write/?id=${row.id}` : `#edit-${row.id}`;
    return h(
      'li',
      { class: `adm-card adm-post-card${CARD_CLASS[st]}`, 'data-post-id': String(row.id), 'data-status': st },
      // 대표 이미지가 없어도 빈 네모가 아니게(../list-thumb.ts): 공지 · 입시정보는 방문자와 같은 기본 사진, 센터 이야기는 글 안 첫 사진 → 표 면 → 분류 면.
      // 분류는 옆 배지 줄에도 있어 면은 장식(aria-hidden)
      thumb.kind === 'img'
        ? h('img', { class: 'adm-thumb adm-post-card__thumb', src: thumb.src, alt: '', width: 96, height: 72, loading: 'lazy', 'data-thumb': 'img' })
        : h(
            'span',
            { class: `adm-thumb adm-post-card__thumb adm-post-card__face adm-post-card__face--${thumb.kind}`, 'aria-hidden': 'true', 'data-thumb': thumb.kind },
            thumb.kind === 'table' ? h('span', { class: 'adm-post-card__face-mark' }, '표') : null,
            h('span', { class: 'adm-post-card__face-text' }, thumb.label),
          ),
      h(
        'div',
        { class: 'adm-post-card__main' },
        h(
          'p',
          { class: 'adm-badges' },
          stateBadges(row),
          editBadge(ereq),
          hasLocal ? h('span', { class: 'adm-badge adm-badge--local' }, '이 기기에 저장 안 한 고친 내용') : null,
          badges.map((b) => h('span', { class: 'adm-badge' }, b)),
        ),
        h('p', { class: 'adm-card__title' }, str(row.title) || '(제목 없음)'),
        h(
          'p',
          { class: 'adm-card__meta', 'data-post-times': '' },
          [...reviewTimes(row, { fmt: formatDate, published: true }), `고침 ${formatDateTime(str(row.updated_at))}`].join(' · '),
          viewLine(row, published),
        ),
        reason ? h('p', { class: 'adm-return', 'data-return-reason': '' }, `돌려보낸 사유: ${reason}`) : null,
        ereq?.status === 'returned' && ereq.return_reason
          ? h('p', { class: 'adm-return', 'data-edit-return-reason': '' }, `수정 요청을 돌려보낸 사유: ${ereq.return_reason}`)
          : null,
      ),
      // 단추 줄은 카드 폭 전체(다른 목록 카드와 같은 자리 — 360 에서 대표 이미지 옆 좁은 단에 세로로 쌓이지 않게)
      h(
        'div',
        { class: 'adm-card__actions' },
        h('a', { class: 'adm-btn', href: editHref }, locked ? '열어 보기' : '고치기'),
        href ? h('a', { class: 'adm-btn', href, target: '_blank', rel: 'noopener' }, '사이트에서 보기') : null,
      ),
    );
  }

  // ── 글쓰기 ───────────────────────────────────────────

  async function loadAndEdit(id: number): Promise<void> {
    body.append(h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…'));
    const { data, error } = await ctx.supabase.from('posts').select('*').eq('id', id).eq('type', type).maybeSingle();
    // 공개 글 수정 요청(묶음 ER): 글과 함께 그 글의 요청을 읽는다. 표가 없으면(적용 전) off · 못 읽으면 error — 둘 다 지금 화면 그대로
    const edit: EditLoad | null = !error && data && type !== 'admission' ? await loadEditRequest(ctx.supabase, id) : null;
    clear(body);
    if (error || !data) {
      body.append(
        notice(error ? `글을 불러오지 못했습니다. ${loadErrorText(error)}` : '글을 찾을 수 없습니다. 지워졌거나 권한이 없습니다.', 'error'),
        h('a', { class: 'adm-btn', href: '#' }, '목록으로'),
      );
      return;
    }
    openEditor(data as Row, null, false, edit);
  }

  /** restore 를 주면 기기 보관본으로 칸을 채운다(이어 쓰기). fromMakeFrom = 자료로 만들기가 넘긴 글(맨 위 안내 한 줄) */
  function openEditor(row: Row | null, restore: Draft | null = null, fromMakeFrom = false, edit: EditLoad | null = null): void {
    // 소식지 자료는 글 만들기 화면에만 입력 칸이 있다. 그 화면이 여는 소식지(임시저장 · 원장님은 모든 상태)는 그리로 보낸다(template-gate.ts writeOpens).
    // 설명회·간담회 안내 글도 그 화면으로(글만 따로 바꾸면 DB 짝 규칙이 거절한다). 통합 입시정보 틀 글도 원장님은 그 화면으로(writeOpens)
    // 확인을 기다리는 AI [참고]가 있는 수업 살펴보기 글도(확인 칸이 그 화면 미리보기에만 있다 — template-gate.ts conceptPending)
    if (row && (row.template === 'newsletter' || row.template === 'event_notice' || row.template === 'admission_info' || conceptPending(row)) && writeOpens(row, ctx.isOwner)) {
      const review = new URLSearchParams(location.search).get('from') === 'review';
      const nf = readNameFix(location.search);
      location.replace(`/admin/write/?id=${row.id}${review ? '&from=review' : ''}${nf ? `&${nameFixQuery({ match: nf.word, field: nf.field })}` : ''}`);
      return;
    }
    lastEdit = row && edit ? { id: row.id, edit } : null;
    const key = keyOf(row?.id ?? null);
    const original = {
      cover: row ? str(row.cover_url) || null : null,
      images: row ? toImages(row.images) : [],
      files: row ? toFiles(row.attachments) : [],
    };
    // 공개 글 수정 요청(묶음 ER — ../edit-request.ts): 표가 있을 때(on)만. 센터 관리자가 공개 글을 열면 칸이 열리고 [수정 요청 보내기]로 요청 표에만 저장한다.
    // 칸의 처음 값은 공개 글 위에 보낸 요청을 얹은 값(다시 고쳐 보내기). 표가 없거나(off) 못 읽으면(error) 지금처럼 잠긴 채 [내리기]만.
    const editOn = edit?.state === 'on';
    const ereq: EditRequest | null = edit?.state === 'on' ? edit.req : null;
    const asking = editOn && !ctx.isOwner && row !== null && statusOf(row) === 'published';
    const reqRow: Row | null = row && asking ? withRequest(row, ereq) : row;
    // 공개된 적이 있는 글에서 저장된 파일을 [빼기]하면 그 칸 아래 한 줄(저장하면 바로 지워짐 — review.ts MEDIA_DROP_TEXT).
    // 수정 요청은 공개 글의 파일을 지우지 않으므로(반영할 때 지운다) 그 줄을 보이지 않는다
    const drops = dropNotes(() => original);
    const once = publishedOnce(row) && !asking;
    let dropsReady = false;
    const start = restore
      ? {
          center_id: restore.fields.center_id,
          title: restore.fields.title,
          category: restore.fields.category,
          summary: restore.fields.summary,
          body: restore.fields.body,
          pinned: restore.fields.pinned,
          consent: restore.fields.consent,
          template: restore.template ?? null,
          templateData: restore.templateData ?? null,
          cover: restore.cover,
          images: restore.images,
          files: restore.files,
        }
      : {
          center_id: reqRow ? ((reqRow.center_id as string | null) ?? null) : null,
          title: reqRow ? str(reqRow.title) : '',
          category: reqRow ? str(reqRow.category) : (presetOnce ?? ''),
          summary: reqRow ? str(reqRow.summary) : '',
          body: reqRow ? str(reqRow.body) : '',
          pinned: reqRow?.pinned === true,
          consent: reqRow?.consent_confirmed === true,
          template: reqRow && isTemplateCode(reqRow.template) ? reqRow.template : null,
          templateData: reqRow ? (reqRow.template_data ?? null) : null,
          cover: asking ? mediaOf(reqRow).cover : original.cover,
          images: asking ? mediaOf(reqRow).images : original.images,
          files: asking ? mediaOf(reqRow).files : original.files,
        };
    presetOnce = null;
    let cover: string | null = start.cover;
    let files: PostFile[] = start.files.map((f) => ({ ...f }));
    /** 이번 편집에서 새로 올렸고 아직 서버 글에 들어가지 않은 파일 */
    const fresh = new Set<string>(restore?.fresh ?? []);
    let dirty = restore !== null;
    let savedLocally = false;
    /** 본문 아래 명단 요약 한 줄(명단 글만 — syncRoster) */
    let rosterLine: HTMLElement | null = null;
    /** 고친 내용을 기기에 보관하지 못했다(저장소를 못 씀) — 창 닫기 경고 */
    let storeFailed = false;
    const status: ReviewStatus = statusOf(row);
    const plan = postPlan(ctx.isOwner ? 'owner' : 'manager', row);
    /** 내용 칸을 막는가: 센터 관리자의 공개 글도 수정 요청을 받을 수 있으면(묶음 ER) 연다 */
    const locked = plan.locked && !asking;
    const reason = returnReason(row);

    const form = h('form', { class: 'adm-form--page adm-post-form', novalidate: true, 'data-post-form': '' });
    form.addEventListener('submit', (e) => e.preventDefault());

    // ── 머리: 목록으로 · 상태 · 시각(DB 가 적은 값) · 마지막으로 고친 때 · 고칠 수 없는 이유 · 돌려보낸 사유
    //    저장(임시저장 · 확인 요청 · 고쳐서 공개)하면 done() 이 서버가 돌려준 줄로 다시 열어 마지막으로 고친 때가 바로 바뀐다(글 만들기 화면 상태 줄과 같은 말)
    const times = reviewTimes(row, { published: true });
    const edited = editedTime(row);
    const head = h(
      'div',
      { class: 'adm-post-head' },
      h('a', { class: 'adm-btn', href: '#' }, '← 목록으로'),
      h(
        'p',
        { class: 'adm-post-state', 'data-post-state': status },
        stateBadges(row),
        times.length ? h('span', { class: 'adm-post-state__times', 'data-post-times': '' }, times.join(' · ')) : null,
        edited ? h('span', { class: 'adm-post-state__times', 'data-post-edited': '' }, edited) : null,
      ),
    );
    const lockNote = plan.lockNote && !asking ? h('p', { class: 'adm-lock-note', role: 'note', 'data-lock-note': '' }, plan.lockNote) : null;
    // 수정 요청 상자: 센터 관리자 — 공개 글 안내 + 보낸 요청의 상태(수정 요청 중 / 돌려보냄과 사유) · [수정 요청 거두기],
    // 총괄 관리자 — 이 글에 수정 요청이 있다는 안내 + [수정 요청 보기](확인 대기 화면)
    const editBox = row && editOn ? editRequestBox(row, ereq) : null;
    const reasonNote = reason
      ? h(
          'div',
          { class: 'adm-return-box', role: 'note', 'data-return-reason': '' },
          h('p', { class: 'adm-return-box__t' }, '돌려보낸 사유'),
          h('p', {}, reason),
        )
      : null;

    /** 남은 글과 서버 글의 센터가 다르면 그 칸 하나(센터 이름으로) */
    const centerDiff = (server: Row, kept: Draft) => {
      const a = (server.center_id as string | null) ?? null;
      const b = kept.fields.center_id ?? null;
      if (type === 'admission' || a === b) return null;
      const name = (id: string | null) => (id ? (pickableCenters(ctx).find((c) => c.id === id)?.name ?? id) : '통합');
      return { key: 'post.center_id', label: '센터', kind: 'text' as const, before: name(a), after: name(b) };
    };
    // ── 기기 보관본이 있으면 이어 쓸지 묻기
    let banner: HTMLElement | null = null;
    const stored = restore ? null : loadDraft(key);
    if (stored && shouldOffer(stored, reqRow) && !locked) {
      const newerOnServer = row && stored.baseUpdatedAt && str(row.updated_at) && str(row.updated_at) !== stored.baseUpdatedAt;
      banner = h(
        'div',
        { class: 'adm-local', role: 'region', 'aria-label': '이 기기에 남은 글', 'data-restore': '' },
        h('p', {}, h('span', { class: 'adm-badge adm-badge--local' }, '이 기기에 남은 글'), ` ${formatDateTime(new Date(stored.savedAt).toISOString())}에 자동 보관한 내용이 있습니다.`),
        newerOnServer ? h('p', { class: 'adm-help' }, KEPT_TAGS.newer) : null,
        // 가린 이름 자리(관리자 고침 4차 가)
        keepRestoreNote(stored) ? h('p', { class: 'adm-help', 'data-keep-masked': '' }, keepRestoreNote(stored)) : null,
        photosLeftNote(stored) ? h('p', { class: 'adm-form__error', 'data-photos-left': '' }, photosLeftNote(stored)) : null,
        // E-1: 다른 사람(다른 기기)이 먼저 고친 글 — 덮어쓰기 전에 다른 칸(지금 서버 / 내 글)을 보이고 고르게 한다
        newerOnServer && reqRow ? keptDiff(keptDiffRows(reqRow, stored), centerDiff(reqRow, stored)) : null,
        h(
          'div',
          { class: 'adm-form__actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn adm-btn--primary',
              'data-restore-use': '',
              onclick: () => {
                if (!row) resumeDraft(key, stored);
                teardown();
                clear(body);
                openEditor(row, stored, false, edit);
              },
            },
            newerOnServer ? KEPT_TAGS.useMine : '이어 쓰기',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn',
              'data-restore-drop': '',
              onclick: async () => {
                if (!window.confirm('이 기기에 남은 글을 버릴까요? 되돌릴 수 없습니다.')) return;
                clearDraft(key);
                banner?.remove();
                await dropFresh(ctx.supabase, ctx.admin, stored.fresh);
              },
            },
            newerOnServer ? KEPT_TAGS.useServer : '버리기',
          ),
        ),
      );
    }

    // ── 센터(총괄 관리자는 5개 센터 · 통합, 여러 센터를 맡은 센터 관리자는 맡은 센터 가운데 고른다. 센터 1곳이면 그 센터로 정해짐)
    let centerSelect: HTMLSelectElement | null = null;
    const hubOption = type === 'notice' && ctx.isOwner;
    if (type !== 'admission' && canPickCenter(ctx)) {
      const id = uid('center');
      centerSelect = h(
        'select',
        { id, class: 'adm-input', 'data-field': 'center_id' },
        hubOption ? h('option', { value: '' }, HUB_LABEL) : h('option', { value: '' }, '센터를 고르세요'),
        pickableCenters(ctx).map((c) => h('option', { value: c.id }, centerLabel(c))),
      );
      centerSelect.value = row || restore ? (start.center_id ?? '') : (ctx.scope ?? '');
      // 공개 글 수정 요청: 센터는 요청 칸이 아니다(바꿔도 보내지 않음) — 글의 센터로 잠근다(PR #257 재채점 권고 2)
      if (asking) {
        centerSelect.value = (row?.center_id as string | null) ?? '';
        centerSelect.disabled = true;
        centerSelect.dataset.centerLocked = '';
      }
      // 여러 센터 관리자는 통합이 없어 센터가 꼭 있어야 한다(글 만들기 화면과 같게 (필수))
      form.append(field('센터', id, centerSelect, asking ? EDIT_TEXT.centerLocked : hubOption ? '통합을 고르면 통합 메인과 5개 센터 공지사항에 함께 보입니다.' : null, ctx.isOwner || asking ? undefined : true));
    }
    const centerId = (): string | null => {
      if (type === 'admission') return null;
      if (!centerSelect) return ctx.admin.center_id;
      return centerSelect.value || null;
    };

    // ── 제목
    const titleId = uid('title');
    const title = h('input', { id: titleId, type: 'text', class: 'adm-input', maxlength: 200, value: start.title, 'data-field': 'title', enterkeyhint: 'next' });
    form.append(field('제목', titleId, title, null, true));

    // ── 글 틀(설계안 3절): 틀 글의 새 글은 글 만들기 화면(screens/write.ts) 하나로 만든다(2026-12-07). 이 화면의 새 글은 틀 없이 쓴다.
    //    이미 틀이 있는 글(원장님 고쳐서 공개 등)은 틀 이름과 틀 자료 입력을 그대로 보인다. 틀은 바꿀 수 없다(DB 트리거 posts_template_lock — 원장님 포함).
    const template: TemplateCode | null = row && isTemplateCode(row.template) ? row.template : null;
    // 준비 중 틀(post-template.ts templateReady)의 글: 저장 · 확인 요청 · 공개 버튼을 두지 않는다(요청 취소 · 내리기 · 돌려보내기 · 지우기만).
    const soon = templateBlockText(template);
    if (template) {
      form.append(
        h(
          'div',
          { class: 'adm-field', 'data-template-fixed': template },
          h('p', {}, h('strong', {}, '글 틀'), ` ${TEMPLATES[template].label}`),
          h('p', { class: 'adm-help' }, '틀은 만든 뒤 바꿀 수 없습니다.'),
          soon ? h('p', { class: 'adm-lock-note', role: 'note', 'data-template-soon': '' }, soon) : null,
        ),
      );
    } else if (!row && type !== 'admission' && templatesFor(type).length) {
      // 입시정보 틀(admission_info)의 글 만들기 길은 목록 머리의 [AI 로 쓰기](/admin/write/?from=admission)
      form.append(
        h(
          'p',
          { class: 'adm-help adm-tpl-direct', 'data-template-note': '' },
          '개강반 같은 틀로 쓰려면 ',
          h('a', { class: 'adm-btn adm-btn--small', href: `/admin/write/?from=${type}` }, '글 만들기'),
        ),
      );
    }

    // ── 분류
    let category: HTMLSelectElement | null = null;
    if (categories.length) {
      const id = uid('category');
      category = h(
        'select',
        { id, class: 'adm-input', 'data-field': 'category' },
        h('option', { value: '' }, '분류를 고르세요'),
        categories.map((c) => h('option', { value: c }, c)),
      );
      const current = start.category;
      if (current && !categories.includes(current)) category.append(h('option', { value: current }, `${current} (목록에 없는 분류)`));
      category.value = current;
      form.append(field('분류', id, category, null, true));
    }

    // ── 요점 상자 틀(일반 공지 · 수업 살펴보기 · 우수 학습노트)의 틀 칸: 글 만들기 화면과 같은 조각(../editor/story-fields.ts).
    //    원장님이 확인 대기 · 공개 글을 고칠 때도 틀 칸(어떤 수업 · 학년 · 한 일 …)이 보인다(설명회 틀 글이 틀 화면으로 열리는 것과 같게).
    const factsTpl = template && isFactsTemplate(template) ? template : null;
    const facts: StoryFields | null = factsTpl ? storyFields({ template: factsTpl, initial: start.templateData, onChange: () => changed() }) : null;
    if (facts) form.append(facts.el);

    // ── 본문 + 서식 버튼(../editor/body-field.ts — 글 만들기 화면과 같은 조각)
    //    센터 이야기의 수업 살펴보기 글이면 [참고 넣기](../editor/concept-body.ts). AI 가 쓴 [참고](template_data.concept)가 있는 글은 넣지 않고 안내만.
    const bodyBox = bodyField({
      value: start.body,
      onEdit: () => changed(),
      onPhoto: () => photos.pick(true),
      concept:
        type === 'story'
          ? () => {
              if (!conceptMode({ type, template, category: category?.value || null })) return 'off';
              const td = start.templateData && typeof start.templateData === 'object' ? (start.templateData as Record<string, unknown>) : null;
              return td && validateConcept(td.concept) ? 'ai' : 'on';
            }
          : undefined,
    });
    const bodyArea = bodyBox.area;
    form.append(bodyBox.el);
    // 내신 우수자 명단 요약 한 줄(본문에 명단 블록이 있을 때만) — 확인 대기 화면 자동 검사와 같은 함수 · 같은 문구(rosterSummary). 본문을 고치면 changed() 가 다시 잰다
    rosterLine = h('p', { class: 'adm-help', hidden: true, 'data-edit-roster-summary': '' });
    bodyArea.after(rosterLine);
    syncRoster();
    // 내신 우수자 직접 쓰기: 명단 넣는 칸(../editor/roster-input.ts — 이름은 가린 꼴로만, 90점 미만 줄은 넣지 않음, 본문에는 명단 문법 그대로)
    const roster = type === 'story' && categories.includes(HONOR_CATEGORY)
      ? rosterPanel({
          getBody: () => bodyArea.value,
          setBody: (v) => {
            bodyArea.value = v;
            changed();
          },
        })
      : null;
    if (roster) {
      form.append(roster.el);
      const syncRosterPanel = () => {
        const want = category?.value === HONOR_CATEGORY;
        if (want && roster.el.hidden) roster.reload();
        roster.el.hidden = !want;
      };
      roster.el.hidden = true;
      category?.addEventListener('change', syncRosterPanel);
      syncRosterPanel();
    }

    // ── 학급개설안내: 반 목록(../editor/classes.ts). 틀을 고르면 보인다.
    let classes: ClassPanel | null = null;
    const classSlot = h('div', { 'data-class-slot': '' });
    form.append(classSlot);
    function syncTemplate(): void {
      const wants = template !== null && TEMPLATES[template].data === 'class_open';
      if (wants && !classes) {
        classes = classPanel({ initial: start.templateData, onChange: () => changed() });
        classSlot.replaceChildren(classes.el);
      } else if (!wants && classes) {
        classes = null;
        classSlot.replaceChildren();
      }
    }
    syncTemplate();
    /**
     * 저장할 틀 자료: 반 목록 틀이면 그 자료, 그 밖은 연 그대로(이 화면에는 소식지 · 요점 상자 입력 칸이 없다 — 원장님 고쳐서 공개 · 내리기에서
     * 자료가 지워지지 않게. 자료는 글 만들기 화면에서 고친다), 자료가 없으면 null.
     * 센터 이야기 글은 사진 가림 기록(photo_checks)을 사진 칸 차례대로 붙인다(사진이 없으면 뺀다 — 계획서 Kc7Lq2Wx9Tn4Rb8 9절).
     */
    const keptData =
      !(template !== null && TEMPLATES[template].data === 'class_open') && start.templateData && typeof start.templateData === 'object' && !Array.isArray(start.templateData)
        ? (start.templateData as Record<string, unknown>)
        : null;
    /** 사진이 가리기를 거치는 글(센터 이야기) */
    const masked = maskedPhotos(type, template);
    /**
     * 요점 상자 틀 자료: 틀 칸 값 + 이 화면에 칸이 없는 정리 그림(points · timeline)은 연 그대로. raw 면 칸에 보이는 그대로(기기 보관 —
     * 걸린 값도 잃지 않게), 아니면 검사를 거친 저장 값(post-template.ts factsSaveData — 걸리면 null, 저장 전에 act 가 막는다).
     */
    const factsBase = (raw: boolean): Record<string, unknown> | null => {
      if (!facts || !factsTpl) return null;
      // 칸 조각 밖 자료(요점 상자 그림 points · timeline, 수업 살펴보기 [참고] concept)는 저장해 둔 값을 그대로 옮긴다(저장 때 사라지지 않게)
      const visuals = Object.fromEntries(Object.entries(keptData ?? {}).filter(([k]) => k === 'points' || k === 'timeline' || k === 'concept'));
      return raw ? { ...visuals, ...facts.form() } : (factsSaveData(factsTpl, { ...visuals, ...facts.value() }) as Record<string, unknown> | null);
    };
    /** 대표 사진 위에 제목을 얹지 않기(공지사항 · 입시정보 — ../../cover-plain.ts) */
    let coverPlain = coverPlainOf(start.templateData);
    const templateData = (raw = false): Record<string, unknown> | null => withCoverPlain(maskedData(raw), coverPlain && type !== 'story');
    const maskedData = (raw: boolean): Record<string, unknown> | null => {
      const base = classes ? { ...classes.data() } : facts ? factsBase(raw) : keptData;
      if (!masked) return base;
      const rest: Record<string, unknown> = { ...(base ?? {}) };
      delete rest.photo_checks;
      const images = photos.images();
      if (images.length) rest.photo_checks = orderChecks(images.map((i) => i.url), photos.checks());
      return Object.keys(rest).length || base !== null ? rest : null;
    };

    /** 총괄 관리자가 공개할 글: 사진의 얼굴 · 이름이 가려졌는지 보았다고 묻는 칸(사진이 바뀌면 다시 그린다 — ../review-ui.ts photoSeenNeeded) */
    const photoSeenSlot = h('div', { 'data-photo-seen-slot': '' });
    let photoSeen: ReturnType<typeof photoReview> = null;
    function drawPhotoSeen(): void {
      const need = photoSeenNeeded({ isOwner: ctx.isOwner, masked, images: photos.images(), published: status === 'published' ? toImages(row?.images) : null });
      photoSeen = need ? photoReview({ ...gateRow(), images: photos.images(), template_data: templateData(), body: bodyArea.value, category: category?.value || null }) : null;
      photoSeenSlot.replaceChildren(...(photoSeen ? [photoSeen.el] : []));
    }

    // ── 사진 여러 장
    /** 가리기 창에서 [글로 옮기기]를 고른 그림 수(그림은 올리지 않는다 — editor/photos.ts textPicNote) */
    let textPicCount = 0;
    const textPicSlot = h('div', { 'data-text-pics-slot': '' });
    const drawTextPics = (): void => {
      textPicSlot.replaceChildren(
        ...(textPicCount
          ? [
              textPicNote(textPicCount, {
                aiOff,
                href: makeFromHref(type, ''),
                onClear: () => {
                  textPicCount = 0;
                  drawTextPics();
                },
              }),
            ]
          : []),
      );
    };
    const photos = photoManager({
      supabase: ctx.supabase,
      centerId,
      initial: start.images,
      cover: () => cover,
      setCover: (url) => {
        cover = url;
        drawCover();
        changed();
      },
      onFresh: (url) => fresh.add(url),
      masked,
      body: { get: () => bodyArea.value, set: (v) => void (bodyArea.value = v) },
      // 공책 사진 안내(가리기 창 data-mask-notebook)는 학습노트 · 우수일기 글에서만 — 분류를 바꿔도 고르는 그때 본다
      notebook: () => notebookPost({ type, template, category: category?.value || null }),
      // 그림 갈래 물음(가리기 창 맨 위 — 원장님 요구 2026-12-22): [글로 옮기기]는 올리지 않고 사진 칸 위에 한 상자
      onTextImage: () => {
        textPicCount += 1;
        drawTextPics();
      },
      initialChecks: readPhotoChecks(keptData?.photo_checks),
      // W-HUB 가 보낸 내신 우수자 그림(서버가 넣은 글의 exams/ 그림)은 가리기 대상이 아니다 — 배지만.
      // 사진 목록은 DB 에 저장돼 있던 것(original) 기준 — 기기 보관본(restore)으로 바뀐 목록의 사진은 W-HUB 그림으로 치지 않는다
      whub: (url) => Boolean(row && whubImage({ ...row, images: original.images }, url)),
      onChange: (before, after) => {
        const next = remapImageRefs(bodyArea.value, before, after);
        if (next !== bodyArea.value) bodyArea.value = next;
        changed();
        drawPhotoSeen();
      },
      onInsert: (n) => {
        bodyBox.insertLine(imageRef(n), document.activeElement === bodyArea);
        toast(`본문에 [이미지 ${n}] 을 넣었습니다.`);
      },
    });
    form.append(photos.el);
    photos.el.append(drops.photos);
    photos.el.querySelector('legend')?.after(textPicSlot);

    // ── 대표 이미지(사진 칸의 [대표로] 또는 따로 올리기)
    const coverBox = h('div', { class: 'adm-media', 'data-cover-box': '' });
    const coverId = uid('cover');
    const coverInput = h('input', { id: coverId, type: 'file', accept: 'image/*', class: 'adm-file-input' });
    const coverState = h('p', { class: 'adm-help', role: 'status' });
    coverInput.addEventListener('change', async () => {
      const file = coverInput.files?.[0];
      coverInput.value = '';
      if (!file) return;
      coverState.textContent = '올리는 중…';
      try {
        const up = await uploadMedia(ctx.supabase, file, centerId(), 'posts');
        fresh.add(up.url);
        cover = up.url;
        coverState.textContent = '올렸습니다. 저장해야 글에 반영됩니다.';
        drawCover();
        photos.redraw();
        changed();
      } catch (err) {
        coverState.textContent = err instanceof Error ? err.message : String(err);
      }
    });
    function drawCover(): void {
      coverBox.replaceChildren(
        cover
          ? h(
              'div',
              { class: 'adm-media__item adm-media__item--row' },
              h('img', { class: 'adm-thumb', src: cover, alt: '대표 이미지', width: 96, height: 72 }),
              h(
                'button',
                {
                  type: 'button',
                  class: 'adm-btn',
                  onclick: () => {
                    cover = null;
                    drawCover();
                    photos.redraw();
                    changed();
                  },
                },
                '대표 이미지 빼기',
              ),
            )
          : h('p', { class: 'adm-help' }, '대표 이미지가 없습니다. 목록 카드와 글 맨 위에는 분류별 기본 그림이 보입니다.'),
      );
    }
    drawCover();
    form.append(
      h(
        'fieldset',
        { class: 'adm-fieldset' },
        h('legend', {}, '대표 이미지'),
        h(
          'p',
          { class: 'adm-help' },
          masked
            ? '목록 카드 · 글 맨 위 · 공유 미리보기에 크게 보입니다. 위 사진 칸에서 가리기를 거친 사진의 [대표로]를 누르세요. 본문에 넣은 사진을 대표로 고르면 글 맨 위와 본문에 두 번 보입니다.'
            : '목록 카드 · 글 맨 위 · 공유 미리보기에 크게 보입니다. 위 사진 칸에서 [대표로]를 누르거나 따로 올리세요. 본문에 넣은 사진을 대표로 고르면 글 맨 위와 본문에 두 번 보입니다.',
        ),
        coverBox,
        // 센터 이야기 글은 따로 올리기 길이 없다(가리기를 거치지 않은 그림이 대표로 가지 않게)
        masked ? null : h('label', { for: coverId, class: 'adm-btn adm-file-btn' }, '대표 이미지 따로 올리기'),
        masked ? null : coverInput,
        coverState,
        drops.cover,
        type === 'story'
          ? null
          : coverPlainField(coverPlain, type === 'admission', (on) => {
              coverPlain = on;
              changed();
            }).el,
      ),
    );

    // ── 요약(비워도 됨 — 본문 앞부분을 쓴다)
    const summaryId = uid('summary');
    const summary = h('textarea', { id: summaryId, class: 'adm-input adm-textarea adm-textarea--short', rows: 2, maxlength: 300, 'data-field': 'summary' });
    summary.value = start.summary;
    form.append(field('요약', summaryId, summary, summaryHelp(template === 'event_notice'), false));

    // ── 첨부(PDF)
    const fileList = h('ul', { class: 'adm-media-list', 'aria-label': '첨부 파일' });
    const filesId = uid('files');
    const filesInput = h('input', { id: filesId, type: 'file', accept: 'application/pdf', multiple: true, class: 'adm-file-input' });
    const filesState = h('p', { class: 'adm-help', role: 'status' });
    filesInput.addEventListener('change', async () => {
      const picked = [...(filesInput.files ?? [])];
      filesInput.value = '';
      const failed: string[] = [];
      for (const [i, file] of picked.entries()) {
        if (!(file.type === 'application/pdf' || /\.pdf$/i.test(file.name))) {
          failed.push(`${file.name}: PDF 파일만 첨부할 수 있습니다.`);
          continue;
        }
        filesState.textContent = `올리는 중… (${i + 1}/${picked.length})`;
        try {
          const up = await uploadMedia(ctx.supabase, file, centerId(), 'posts');
          fresh.add(up.url);
          files.push({ url: up.url, name: file.name });
          drawFiles();
          changed();
        } catch (err) {
          failed.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      filesState.textContent = failed.length ? `올리지 못한 파일 — ${failed.join(' / ')} 다시 골라 주세요.` : picked.length ? '올렸습니다.' : '';
    });
    function drawFiles(): void {
      fileList.replaceChildren(
        ...files.map((f, i) => {
          const nameId = uid('fname');
          const name = h('input', { id: nameId, type: 'text', class: 'adm-input', value: f.name, maxlength: 120 });
          name.addEventListener('input', () => {
            f.name = name.value.trim() || '첨부 파일';
          });
          return h(
            'li',
            { class: 'adm-media__item' },
            h('div', { class: 'adm-field' }, h('label', { for: nameId }, `첨부 ${i + 1} 이름`), name),
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn',
                onclick: () => {
                  files = files.filter((_, k) => k !== i);
                  drawFiles();
                  changed();
                },
              },
              '빼기',
            ),
          );
        }),
      );
    }
    drawFiles();
    form.append(
      h(
        'fieldset',
        { class: 'adm-fieldset' },
        h('legend', {}, '첨부 파일(PDF)'),
        masked ? h('p', { class: 'adm-help', 'data-attach-help': '' }, PHOTO_GATE_TEXT.attach) : null,
        fileList,
        h('label', { for: filesId, class: 'adm-btn adm-file-btn' }, 'PDF 올리기'),
        filesInput,
        filesState,
        drops.files,
      ),
    );
    dropsReady = true;
    drops.update({ cover, images: photos.images(), files }, once);

    // ── 상단 고정 · 동의 확인
    const pinnedId = uid('pinned');
    // 수정 요청 화면: 맨 위 고정은 바꿀 수 없다(총괄만 — 묶음 ER, PR #259 채점 막는 문제 5)
    const pinned = h('input', { id: pinnedId, type: 'checkbox', class: 'adm-check__box', checked: start.pinned, 'data-field': 'pinned', disabled: asking, ...(asking ? { 'aria-describedby': `${pinnedId}-help` } : {}) });
    form.append(
      h(
        'div',
        { class: 'adm-field' },
        h('label', { class: 'adm-check', for: pinnedId }, pinned, '목록 맨 위에 고정'),
        asking ? h('p', { class: 'adm-help', id: `${pinnedId}-help`, 'data-pinned-locked': '' }, EDIT_TEXT.pinnedLocked) : null,
      ),
    );

    const consentId = uid('consent');
    const consent = h('input', { id: consentId, type: 'checkbox', class: 'adm-check__box', checked: start.consent, 'data-field': 'consent_confirmed' });
    const consentBox = h(
      'div',
      { class: 'adm-field adm-field--consent', 'data-consent': '' },
      h('label', { class: 'adm-check', for: consentId }, consent, CONSENT_LABEL),
      h('p', { class: 'adm-help' }, '학생 이름·사진·성적이 드러나는 글은 이 확인이 있어야 확인 요청·공개됩니다. 확인 전에는 임시저장만 됩니다.'),
    );
    const syncConsent = () => (consentBox.hidden = !needsConsent(category?.value));
    category?.addEventListener('change', syncConsent);
    // 분류를 수업 살펴보기로 바꾸면 [참고 넣기]가 보이고, 다른 분류로 바꾸면 숨는다
    category?.addEventListener('change', () => bodyBox.syncConcept());
    syncConsent();
    form.append(consentBox);

    // ── 돌려보낼 때 사유(원장님, 확인 대기 글). 운영실에 보인다.
    let reasonInput: HTMLInputElement | null = null;
    if (plan.actions.includes('return')) {
      const reasonBox = reasonFieldset();
      reasonInput = reasonBox.input;
      form.append(reasonBox.field);
    }

    // ── 아래 고정 버튼 줄: 미리보기 + 역할 × 상태별 버튼(../review.ts postPlan) + 자동 보관 표시 + 오류
    const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-post-error': '' });
    const autosave = h('p', { class: 'adm-autosave', 'aria-live': 'polite', 'data-autosave': '' });
    const shown0 = soon ? plan.actions.filter((a) => a === 'cancel' || a === 'unpublish' || a === 'return') : plan.actions;
    // 수정 요청(센터 관리자의 공개 글): 글 만들기 화면의 수정 요청 걸음과 같게 고정 줄은 [미리보기] [수정 요청 보내기] 둘, [내리기]는 글 아래 따로(관리자 점검 1219 C-4)
    const asideDown = asking && !soon && shown0.includes('unpublish');
    const shown = asideDown ? shown0.filter((a) => a !== 'unpublish') : shown0;
    const actions = h('div', { class: 'adm-form__actions', 'data-count': String(shown.length + 1) });
    const previewBtn = h('button', { type: 'button', class: 'adm-btn', 'data-action': 'preview', onclick: () => preview() }, '미리보기');
    const buttons = [
      previewBtn,
      ...shown.map((a) =>
        h('button', { type: 'button', class: `adm-btn${a === plan.primary ? ' adm-btn--primary' : ''}`, 'data-action': a, onclick: () => void act(a) }, ACTION_LABEL[a]),
      ),
    ];
    // 센터 관리자의 공개 글: [내리기] 옆에 [수정 요청 보내기](돌려보낸 요청이면 [고쳐서 다시 보내기]) — 확인 요청과 같은 검사를 거쳐 요청 표에만 저장
    if (asking && !soon) {
      buttons.push(
        h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-action': 'edit-request', onclick: () => void act('request') }, ereq?.status === 'returned' ? EDIT_TEXT.resend : EDIT_TEXT.send),
      );
      actions.dataset.count = String(buttons.length);
    }
    actions.replaceChildren(...buttons);
    // 아래 고정 줄에는 버튼만 둔다. 오류 · 확인 문구와 자동 보관 표시는 고정 줄 바로 위(본문 흐름)에 두어 휴대폰에서 고정 줄이 커지지 않게 한다.
    // 총괄이 여기서 공개할 때도(새 글 · 임시저장 · 확인 대기 글) 확인 대기 화면과 같은 사진 확인을 거친다(../review-ui.ts photoUnseen)
    form.append(photoSeenSlot);
    drawPhotoSeen();
    const notes = h('div', { class: 'adm-post-notes', 'data-post-notes': '' }, errorBox, autosave);
    const bar = h('div', { class: 'adm-post-actions', 'data-post-actions': '' }, actions);
    form.append(notes, bar);
    if (asideDown) {
      form.append(
        h(
          'section',
          { class: 'adm-section', 'aria-labelledby': 'post-down-h', 'data-unpublish-box': '' },
          h('h2', { class: 'adm-h2', id: 'post-down-h' }, '내리기'),
          h('p', { class: 'adm-help' }, '수정 요청을 보내지 않고 이 글을 방문자 화면에서 내릴 수도 있습니다.'),
          h('button', { type: 'button', class: 'adm-btn', 'data-action': 'unpublish', onclick: () => void act('unpublish') }, ACTION_LABEL.unpublish),
        ),
      );
    }
    if (row && (plan.canDelete || plan.deleteNote)) {
      form.append(
        h(
          'div',
          { class: 'adm-post-danger' },
          plan.canDelete
            ? h('button', { type: 'button', class: 'adm-btn adm-btn--danger', 'data-action': 'delete', onclick: () => void remove() }, ACTION_LABEL.delete)
            : h('p', { class: 'adm-help', 'data-delete-note': '' }, plan.deleteNote),
        ),
      );
    }
    // 고칠 수 없는 상태(운영실: 확인 대기 · 공개): 내용 칸과 사진·첨부 버튼을 막는다. 버튼 줄은 그대로.
    if (locked) {
      form.setAttribute('data-locked', '');
      for (const el of form.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, select, textarea, button')) {
        if (!el.closest('[data-post-actions]')) el.disabled = true;
      }
    }
    // 가리기를 거치지 않은 사진이 있는 옛 글: 글 맨 위에 한 번(무엇을 해야 하는지 — PR #159 채점 C-a)
    const oldCount = masked ? photos.images().filter((i) => !photos.checks().some((c) => c.url === i.url) && !(row && whubImage({ ...row, images: original.images }, i.url))).length : 0;
    const oldNote = oldCount ? h('p', { class: 'adm-lock-note', role: 'note', 'data-unmasked-note': String(oldCount) }, PHOTO_GATE_TEXT.oldPost(oldCount)) : null;
    // 자료로 만들기에서 넘겨받은 글: 맨 위 한 줄(닫을 수 있음). 사진 가리기 · 이름 검사 · 확인 요청 관문은 다른 글과 같다
    const handNote = fromMakeFrom
      ? h(
          'div',
          { class: 'adm-return-box', role: 'note', 'data-mf-handoff-note': '' },
          h('p', {}, HANDOFF_TEXT.note),
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn adm-btn--small',
              'data-mf-handoff-close': '',
              onclick: () => {
                handNote?.remove();
                title.focus();
              },
            },
            HANDOFF_TEXT.close,
          ),
        )
      : null;
    // 걸음 표시(C-4): 한 장 화면이라 누르는 걸음은 아니고, 글 만들기 화면 수정 요청과 같은 이름 · 꼴로 지금 할 일을 보인다
    const askSteps = asking
      ? stepNavList({ label: '공개 글 수정 요청 단계', steps: ASK_STEPS.map((label) => ({ key: label, label })), at: 0, done: () => false })
      : null;
    body.append(head, ...[askSteps, handNote, lockNote, editBox, reasonNote, oldNote, banner].filter((el): el is HTMLElement => el !== null), form);

    // ── 자동 보관(이 기기)
    let timer: number | undefined;
    const collect = (): Draft => ({
      v: 1,
      savedAt: Date.now(),
      baseUpdatedAt: row ? str(row.updated_at) || null : null,
      fields: {
        center_id: centerId(),
        title: title.value,
        category: category?.value ?? '',
        summary: summary.value,
        body: bodyArea.value,
        pinned: pinned.checked,
        consent: consent.checked,
      },
      template,
      templateData: templateData(true),
      cover,
      images: photos.images(),
      files,
      fresh: [...fresh],
      ...(photos.waiting() ? { photosLeft: photos.waiting() } : {}),
    });
    const storeNow = () => {
      window.clearTimeout(timer);
      timer = undefined;
      if (!dirty) return;
      const draft = collect();
      const keep = shouldOffer(draft, reqRow);
      savedLocally = keep ? saveDraft(key, draft) : (clearDraft(key), false);
      storeFailed = keep && !savedLocally;
      autosave.textContent = savedLocally
        ? `이 기기에 자동 보관 ${formatDateTime(new Date(draft.savedAt).toISOString()).slice(-5)} · ${KEEP_NOTE}${((k) => keepMaskNote(k.masked, k.lines))(keepSafe(draft))} · 서버에는 저장 전`
        : '';
    };
    function syncRoster(): void {
      if (!rosterLine) return;
      const s = rosterSummary(bodyArea.value);
      rosterLine.hidden = !s;
      rosterLine.textContent = s ? rosterSummaryLine(s) : '';
      rosterLine.dataset.state = rosterNeedsFix(s) ? 'warn' : 'done';
    }
    function changed(): void {
      syncRoster();
      dirty = true;
      errorBox.hidden = true;
      if (dropsReady) drops.update({ cover, images: photos.images(), files }, once);
      window.clearTimeout(timer);
      timer = window.setTimeout(storeNow, AUTOSAVE_MS);
    }
    form.addEventListener('input', (e) => {
      if ((e.target as HTMLElement).closest('[data-link-panel], [data-return-field], [data-photo-seen-slot]')) return;
      changed();
    });
    form.addEventListener('change', (e) => {
      if ((e.target as HTMLElement).matches('input[type=file]') || (e.target as HTMLElement).closest('[data-return-field], [data-photo-seen-slot]')) return;
      changed();
    });
    // 화면이 가려질 때 · 창을 닫을 때 · 로그아웃 직전 보관. 기기에 보관하지 못한 고친 내용이 있으면 창 닫기 경고(../editor/post-form.ts).
    const stopStore = autoStore(storeNow, () => dirty && storeFailed);
    // 실패 안내: 이 기기에 실제로 보관했을 때만 "이 기기에 남아 있습니다"(보관도 못 했으면 화면에만 있다고 — PR #259 재채점 권고 3),
    // 까닭과 같은 행동 하나만 권한다(PR #261 채점 권고 2 — failKeptText)
    const keptFail = (reason: string): string => {
      storeNow();
      return failKeptText(reason, !storeFailed && loadDraft(key) !== null);
    };
    function teardown(): void {
      window.clearTimeout(timer);
      stopStore();
    }
    if (restore) storeNow();

    const setBusy = (busy: boolean) => {
      busyIn(form, busy);
      // 저장이 도는 동안 칸을 잠근다(고친 글자가 저장이 끝나며 사라지지 않게)
      holdFields(form, busy);
    };
    // 아래 고정 버튼 줄에 가리지 않게 칸을 화면 가운데로 옮긴 뒤 초점을 준다(예: 맨 아래의 돌려보낼 때 사유 칸).
    const fail = (message: string, focus?: HTMLElement | null) => {
      setBusy(false);
      showError(errorBox, message, focus);
    };
    /** AI [참고] 확인 전(template-gate.ts conceptGate): 안내 + [글 만들기 화면에서 열기](저장된 글일 때) */
    const conceptFail = (message: string): void => {
      fail(`${message} ${CONCEPT_GATE_TEXT.elsewhere}`);
      if (row) errorBox.append(' ', h('a', { class: 'adm-btn adm-btn--small', href: `/admin/write/?id=${row.id}`, 'data-concept-open': String(row.id) }, CONCEPT_GATE_TEXT.open));
    };
    /** 틀 관문에서 막힘: AI [참고]는 위 안내, 본문 [참고](안내 글자 · 빈 [참고])는 본문 칸의 그 자리를 고르고 초점, 그 밖은 문구만 */
    const gateFail = (g: Exclude<ReturnType<typeof templateGate>, { ok: true }>, focus: HTMLElement | null = null): void => {
      if (g.kind === 'concept') return conceptFail(g.message);
      if (g.kind === 'concept_body') {
        bodyBox.select(g.start, g.length);
        return fail(g.message, bodyArea);
      }
      fail(g.message, focus);
    };

    function current(): Post {
      return {
        id: row?.id ?? 0,
        type,
        center_id: centerId(),
        category: category?.value || null,
        title: title.value.trim() || '(제목 없음)',
        summary: summary.value.trim() || null,
        body: bodyArea.value,
        cover_url: cover,
        images: photos.images(),
        attachments: files,
        pinned: pinned.checked,
        status,
        published_at: (row && str(row.published_at)) || new Date().toISOString(),
        updated_at: null,
        created_at: null,
        template,
        template_data: templateData(),
      };
    }

    function preview(): void {
      if (!openPreview(current(), previewBtn)) fail('미리보기를 보려면 센터를 먼저 고르세요.', centerSelect);
    }

    /**
     * 고치기: "마지막으로 읽은 뒤 바뀌었는지"를 조건(updated_at)으로 건다. 그 사이 다른 곳에서 저장했으면 0줄이 바뀌고
     * 덮어쓰지 않았다고 알린다(설계안 기술 부록 T11).
     */
    async function updateRow(values: Record<string, unknown>): Promise<{ data: Row | null; error: { message?: string; code?: string } | null }> {
      if (!row) return { data: null, error: null };
      return updatePostIfSame(ctx.supabase, row, values);
    }

    /**
     * 공개 버튼 자동 검사(../publish-check.ts): [공개] · [고쳐서 공개] 저장 전. 원장님이 고친 내용도 같은 검사를 거친다.
     * 걸리면 버튼 줄 바로 위에 어느 칸의 어느 문장이 왜 걸렸는지 보이고 true 를 돌려준다(저장하지 않음).
     * 대괄호 글자만 걸렸으면 같은 내용으로 한 번 더 누를 때 false(공개 진행).
     */
    const gate = confirmGate();
    /**
     * [이름입니다 · 고치러 가기]: 그 낱말이 실제로 든 칸으로 초점 + 칸 아래 안내(../publish-check.ts nameTarget). 사진 설명 · 반 한 줄 설명 ·
     * 틀 칸이면 그 칸, 못 찾으면 본문 칸에 "○○ 칸에 있는 낱말" 안내(항목 11).
     */
    function goNameFix(word: string, label: string): void {
      const el = nameTarget(form, label, word);
      fail(nameFixText(word, nameField(label) || el ? '' : label), el ?? bodyArea);
    }
    // 사람 이름 줄(../publish-check.ts nameHits): 확인 요청(request)에도 돈다 — 다른 검사는 지금처럼 공개 때만. redraw = 답한 뒤 목록만 다시 그림
    const names = notNameStore(ctx.supabase);
    const fixWord = row ? readNameFix(location.search)?.word : null;
    if (fixWord) names.confirm([fixWord]);
    /** 새 글에서 답을 기록하려고 먼저 임시저장으로 넣은 줄(다음 누름은 이 줄을 고친다 — 두 번 넣지 않게) */
    let made: Row | null = null;
    async function blocked(content: Parameters<typeof postCheckFields>[0] & { category?: unknown }, request = false, redraw = false): Promise<boolean> {
      form.querySelector('[data-check-report]')?.remove();
      const fields = postCheckFields(content);
      // 본문 "## [참고]" 소제목은 [참고] 상자로 그리는 글(수업 살펴보기)에서만 대괄호 확인에서 뺀다
      const allowConceptHeading = conceptPost({ type, template: content.template, category: content.category });
      // 목록은 실제로 돈 검사 그대로 그린다(확인 요청에도 공개 검사를 돌린다 — 돌지 않은 검사에 ✓ 를 그리지 않게).
      // 막는 것: 공개는 모두, 확인 요청은 사람 이름 · 명단 줄(이름 꼴 · 90점 미만)만 — 다른 검사는 지금처럼 [공개] 때 막는다(docs/08 "자동 검사 · 사람 이름").
      const hits = [...publishCheck(fields, { allowPhones: await centerPhones(ctx.supabase), allowConceptHeading }), ...(await nameHits(fields, names, row?.id))];
      const gating = request ? hits.filter((x) => REQUEST_BLOCKS.has(x.kind)) : hits;
      if (!redraw && gate.pass(gating)) return false;
      const fix = (x: { field: string; match: string }) => goNameFix(x.match, x.field);
      const ui = nameUi(names, { postId: () => row?.id, redraw: () => void blocked(content, request, true), fix, failed: fail });
      const report = h('div', { class: 'adm-check-report', 'data-check-report': '' }, h('p', { class: 'adm-check-report__t' }, '자동 검사'), checkList(hits, { names: ui }));
      notes.before(report);
      if (redraw) {
        // 낱말에 모두 답했으면 단추 위 "사람 이름으로 보이는 낱말이 있어 …" 줄을 지운다(항목 10)
        clearNameBlocked(errorBox, hits);
        return true;
      }
      // 문구(버튼 바로 위)로 스크롤한다. 걸린 문장 목록은 그 바로 위에 붙어 있다.
      fail(request ? verdictText(gating).replace('공개하지 않았습니다', asking ? '수정 요청을 보내지 않았습니다' : '확인 요청하지 않았습니다') : verdictText(hits));
      return true;
    }

    /**
     * 걸린 AI 초안의 문장이 그대로 남았는가(글 자동화 7단계 W4, ../ai-sources.ts leftoverHits). 남았으면 목록을 보이고 true.
     * 저장된 글만 본다(AI 문장 기록은 저장된 글에만 있다). 기록을 읽지 못하면 막는다.
     */
    async function aiLeftBlocked(now: { title: string; summary: string; body: string }, act: string): Promise<boolean> {
      form.querySelector('[data-ai-left-report]')?.remove();
      if (!row) return false;
      const src = await loadAiSources(ctx.supabase, row.id as number | string);
      if (src.error) {
        fail(LEFT_TEXT.loadFailed(act, loadErrorText(src.error)));
        return true;
      }
      const left = leftoverHits(src.used, now, noteKeepText(templateData()));
      if (!left.length) return false;
      // 같은 문장에 여러 곳이 걸렸으면 한 줄로(PR #288 재채점 권고 1). 목록은 알림 칸(막음 문구) 위에 넣는다.
      const rows = leftGroups(left);
      notes.before(
        h(
          'div',
          { class: 'adm-check-report', 'data-ai-left-report': String(rows.length) },
          h('p', { class: 'adm-check-report__t' }, LEFT_TEXT.listTitle),
          h('ul', { class: 'adm-check-hits' }, rows.map((x) => h('li', { 'data-ai-left': x.rules.join(' ') }, x.line))),
        ),
      );
      fail(LEFT_TEXT.blocked(act));
      return true;
    }

    /** 사진 관문에 넣는 저장된 글 값(W-HUB 그림 판정: 서버가 넣은 글인지 · 센터) */
    function gateRow() {
      return row ? { author_id: row.author_id, requested_by: row.requested_by, center_id: row.center_id } : { center_id: centerId() };
    }
    /** 사진 관문에 걸린 곳으로 초점: 사진 → 그 사진의 [빼기], 본문 그림 줄 → 본문 칸의 그 줄, 대표 → 대표 이미지 칸, 사진 수 → [사진 고르기] */
    function photoFocus(pg: Exclude<PhotoGateResult, { ok: true }>): HTMLElement | null {
      if (pg.code === 'body' && pg.bodyLine) {
        bodyArea.setSelectionRange(pg.bodyLine.start, pg.bodyLine.start + pg.bodyLine.length);
        return bodyArea;
      }
      if (pg.code === 'cover') return coverBox.querySelector<HTMLElement>('button') ?? coverBox;
      return (pg.index ? photos.focusItem(pg.index) : null) ?? photos.el.querySelector<HTMLElement>('.adm-file-btn');
    }

    /** 버튼 하나의 동작. 내용과 함께 저장하는 동작과 상태만 바꾸는 동작(../review.ts sendsContent)으로 나뉜다. */
    async function act(action: PostAction): Promise<void> {
      errorBox.hidden = true;
      // 안내 글의 동작 이름(센터 관리자의 공개 글은 확인 요청이 아니라 수정 요청)
      const actLabel = asking && action === 'request' ? EDIT_TEXT.send : ACTION_LABEL[action];
      if (!sendsContent(action, status)) return changeStatus(action);
      if (soon) return fail(soon);
      const next = nextStatus(action) ?? 'draft';
      const center = centerId();
      const t = title.value.trim();
      // 칸 오류는 한 번에 모두(칸마다 아래 글, 첫 칸으로 초점 — 총괄 결정 2026-12-15)
      const needs = needsConsent(category?.value);
      const bad: [HTMLElement | null, string][] = [];
      if (!t) bad.push([title, '제목을 적으세요.']);
      // 센터 관리자는 통합(센터 없음) 글을 쓰지 않는다 — 여러 센터를 맡았으면 저장 전에 고르게(DB 도 막음)
      if (!scopeAllowed(type, center) || (!ctx.isOwner && type !== 'admission' && !center)) bad.push([centerSelect, '센터를 고르세요.']);
      if (category && !category.value) bad.push([category, '분류를 고르세요.']);
      if (next !== 'draft' && needs && !consent.checked) bad.push([consent, consentNeededText(actLabel)]);
      if (bad.length) {
        setBusy(false);
        return showError(errorBox, bad.map(([, m]) => m).join(' '), null, bad);
      }
      if (photos.busy()) return fail('사진을 올리는 중입니다. 다 올라간 뒤 다시 누르세요.');
      // 요점 상자 틀 칸: 글 만들기 화면과 같은 검사(post-template.ts validateFacts). 임시저장은 넣은 값이 있는데 걸릴 때만 막는다(걸린 값은 저장되지 않아 사라지므로).
      if (facts && !facts.check().ok && (next !== 'draft' || facts.filled())) {
        const at = facts.reveal();
        return fail(at?.message ?? '틀 칸을 고치세요.', at?.el ?? null);
      }
      // 틀 자료(반 목록 · 소식지 자료)가 모양에 맞지 않으면 임시저장만 된다. 방문자 화면은 본문만 그리게 되므로 확인 요청 · 공개 전에 고친다.
      // 모든 저장 길이 같은 관문(../template-gate.ts)을 거친다. 소식지는 이 화면에 입력 칸이 없으므로 글 만들기 화면에서 고친다.
      // 본문 · 분류도 넘겨 본문 [참고] 관문(안내 글자가 남음 · 빈 [참고] — ../editor/concept-body.ts)까지 본다.
      const gated =
        next === 'draft'
          ? null
          : templateGate({ template, template_data: templateData(), newsletter_month: row?.newsletter_month, body: bodyArea.value, type, category: category?.value || null });
      if (gated && !gated.ok) {
        // AI [참고] 확인 전: 확인 칸은 글 만들기 화면에 있다 — 그 화면으로 바로 여는 단추를 붙인다(gateFail)
        if (gated.kind === 'concept' || gated.kind === 'concept_body') return gateFail(gated);
        const focus = gated.kind === 'class_open' ? (classes?.reveal() ?? null) : null;
        return fail(gated.kind === 'newsletter' && row ? `${gated.message} — 소식지 자료는 글 만들기 화면에서 고칩니다.` : gated.message, focus);
      }
      // 사진 가림 관문(센터 이야기 — ../template-gate.ts photoGate): 걸린 사진 칸으로 초점
      const pg = next === 'draft' ? null : photoGate({ ...gateRow(), type, template, category: category?.value || null, images: photos.images(), whub_images: original.images, cover_url: cover, template_data: templateData(), body: bodyArea.value });
      if (pg && !pg.ok) return fail(pg.message, photoFocus(pg));
      const unseen = next === 'published' ? photoUnseen(photoSeen, actLabel) : null;
      if (unseen) return fail(unseen.message, unseen.focus);

      setBusy(true);
      storeNow();
      const tdata = templateData();
      // 걸린 AI 초안 남음(막음)을 대괄호 확인(한 번 더 누르면 진행)보다 먼저 본다
      if (next !== 'draft' && (await aiLeftBlocked({ title: t, summary: summary.value, body: bodyArea.value }, actLabel))) return;
      if (next !== 'draft' && (await blocked({ title: t, summary: summary.value, body: bodyArea.value, images: photos.images(), attachments: files, template, template_data: tdata, category: category?.value || null }, next !== 'published'))) return;
      const images = photos.images();
      const payload = postPayload({
        type,
        center_id: center,
        category: category?.value || null,
        title: t,
        summary: summary.value,
        body: bodyArea.value,
        cover,
        images,
        files,
        pinned: pinned.checked,
        consent: consent.checked,
        needsConsent: needs,
        status: next,
        template_data: tdata,
      });
      // "이름이 아닙니다" 답은 글 번호가 있어야 기록된다(post_sources). 운영실은 임시저장 글에만 쓸 수 있으므로 새 글은 먼저 임시저장으로 넣고
      // 기록한 뒤 상태를 고친다. 기록이 실패하면 글은 그대로 저장하고 확인 대기에서 다시 묻는다(안전한 쪽).
      // 센터 관리자의 공개 글: 공개 글은 그대로 두고 고친 칸만 수정 요청으로 보낸다(묶음 ER)
      if (asking && row) return sendEditRequest(payload, images);
      let base = row ?? made;
      if (!base && names.dirty() && next !== 'draft') {
        const first = await insertPost(ctx.supabase, { uid: ctx.admin.id, key }, { ...payload, status: 'draft', template });
        if (first.error) return fail(keptFail(errorText(first.error)));
        base = made = first.data as Row;
      }
      const nameErr = await names.save(base?.id);
      // 틀은 새 글에서만 보낸다(고칠 때 template 칸을 보내지 않아 트리거 posts_template_lock 과 어긋나지 않는다).
      const result = base ? await updatePostIfSame(ctx.supabase, base, payload) : await insertPost(ctx.supabase, { uid: ctx.admin.id, key }, { ...payload, template });
      if (result.error) return fail(keptFail(errorText(result.error)));

      photos.forgetRemoved();
      await cleanupMedia(ctx.supabase, original, { cover, images, files }, fresh);
      fresh.clear();
      dirty = false;
      clearDraft(key);
      // "이름이 아닙니다" 답 기록 실패: 다른 화면(답할 때 · 글 만들기)과 같은 안내(항목 12). 글은 저장되었고 확인 대기에서 다시 묻는다.
      if (nameErr) carryNote = NAME_TEXT.saveFailed(nameErr);
      done(action, result.data as Row);
    }

    /** 상태만 바꾸기: 요청 취소 · 내리기 · 돌려보내기(사유) · 확인 대기 글 공개. 내용 칸은 보내지 않는다(트리거가 "내용 그대로"를 본다). */
    async function changeStatus(action: PostAction): Promise<void> {
      if (!row) return;
      let why = '';
      if (action === 'return') {
        why = reasonInput?.value.trim() ?? '';
        if (!why) return fail(RULE_TEXT.reasonRequired, reasonInput);
      }
      if (action === 'publish' && dirty) return fail(`고친 내용이 있습니다. [${ACTION_LABEL['fix-publish']}]${eulReul(ACTION_LABEL['fix-publish'])} 누르세요.`);
      if (action === 'unpublish' && !window.confirm(ereq?.status === 'open' ? EDIT_TEXT.unpublishWithRequest : UNPUBLISH_CONFIRM.post)) return;
      if (action === 'publish' && needsConsent(str(row.category)) && row.consent_confirmed !== true) {
        return fail(consentNeededText(ACTION_LABEL.publish), consent);
      }
      if (action === 'publish' && soon) return fail(soon);
      if (action === 'publish') {
        const saved = templateGate(row);
        if (!saved.ok) return gateFail(saved);
        const pg = photoGate({ ...gateRow(), type: row.type, template: row.template, category: row.category, images: row.images, cover_url: row.cover_url, template_data: row.template_data, body: row.body });
        if (!pg.ok) return fail(pg.message, photoFocus(pg));
        const unseen = photoUnseen(photoSeen, ACTION_LABEL.publish);
        if (unseen) return fail(unseen.message, unseen.focus);
      }
      setBusy(true);
      if (action === 'publish' && (await aiLeftBlocked({ title: str(row.title), summary: str(row.summary), body: str(row.body) }, ACTION_LABEL.publish))) return;
      if (action === 'publish' && (await blocked({ ...row, images: toImages(row.images), attachments: toFiles(row.attachments) }))) return;
      const result = await updateRow(statusPayload(action, why));
      if (result.error) return fail(errorText(result.error));
      done(action, result.data as Row);
    }

    /**
     * 센터 관리자의 공개 글 [수정 요청 보내기](묶음 ER): 확인 요청과 같은 검사를 거친 값에서 공개 글과 다른 칸만 보낸다.
     * 공개 글 · 공개 글의 파일은 그대로 둔다(반영할 때 바뀐다). 앞 요청에만 있던 파일 · 이번에 올렸지만 넣지 않은 파일만 지운다.
     */
    async function sendEditRequest(payload: Record<string, unknown>, images: PostImage[]): Promise<void> {
      if (!row) return;
      const values = postChanges(row, payload);
      if (!Object.keys(values).length) return fail(EDIT_TEXT.noChange);
      const res = await submitEditRequest(ctx.supabase, row, values, null, ereq);
      if (res.error) {
        return fail(keptFail(errorText(res.error)));
      }
      const prev = ereq ? mediaOf(withRequest(row, ereq)) : null;
      photos.forgetRemoved();
      for (const url of mediaAfterSubmit(original, prev, { cover, images, files }, fresh)) await removeMedia(ctx.supabase, url);
      fresh.clear();
      dirty = false;
      clearDraft(key);
      teardown();
      leaveEditor = null;
      toast(EDIT_TEXT.sent);
      clear(body);
      void loadAndEdit(row.id);
    }

    /** [수정 요청 거두기]: 요청 줄을 지우고 요청에만 있던 파일을 지운다(공개 글은 그대로) */
    async function withdrawRequest(): Promise<void> {
      if (!row || !ereq) return;
      if (!window.confirm(EDIT_TEXT.withdrawConfirm)) return;
      setBusy(true);
      const end = await withdrawEditRequest(ctx.supabase, ereq, row);
      if (end.error) return fail(errorText(end.error));
      for (const url of mediaAfterGone(original, mediaOf(withRequest(row, ereq)), fresh, end.post && mediaOf(end.post))) await removeMedia(ctx.supabase, url);
      fresh.clear();
      dirty = false;
      clearDraft(key);
      teardown();
      leaveEditor = null;
      toast(WITHDRAW_TEXT[end.how]);
      clear(body);
      void loadAndEdit(row.id);
    }

    /**
     * 수정 요청 상자(글 머리 아래). 센터 관리자: 공개 글이면 "고친 내용은 수정 요청으로" 안내, 보낸 요청이 있으면 상태(수정 요청 중 · 돌려보냄과 사유) +
     * [수정 요청 거두기]. 총괄 관리자: 열린 요청이 있으면 안내 + [수정 요청 보기](확인 대기 화면 — 전 · 후를 보고 반영 · 돌려보내기).
     */
    function editRequestBox(r: Row, req: EditRequest | null): HTMLElement | null {
      if (ctx.isOwner) {
        if (!req || req.status !== 'open') return null;
        return h(
          'div',
          { class: 'adm-return-box', role: 'note', 'data-edit-owner-note': '' },
          h('p', { class: 'adm-return-box__t' }, EDIT_TEXT.open),
          h('p', {}, EDIT_TEXT.ownerNote),
          statusOf(r) !== 'published' ? h('p', { 'data-edit-paused': '' }, EDIT_TEXT.pausedOwner) : null,
          h('a', { class: 'adm-btn adm-btn--small', href: `/admin/review/#edit-${r.id}`, 'data-edit-open': String(r.id) }, EDIT_TEXT.ownerOpen),
        );
      }
      if (!req) return asking ? h('div', { class: 'adm-return-box', role: 'note', 'data-edit-box': 'none' }, h('p', {}, EDIT_TEXT.managerNote)) : null;
      const returned = req.status === 'returned';
      const when = req.requested_at ? `요청 ${formatDateTime(req.requested_at)}` : '';
      return h(
        'div',
        { class: 'adm-return-box', role: 'note', 'data-edit-box': req.status },
        h('p', { class: 'adm-return-box__t' }, returned ? `수정 요청 ${EDIT_TEXT.returned}` : EDIT_TEXT.open, when ? h('span', { class: 'adm-help' }, ` · ${when}`) : null),
        returned && req.return_reason ? h('p', { 'data-edit-reason': '' }, `돌려보낸 사유: ${req.return_reason}`) : null,
        h('p', {}, returned ? EDIT_TEXT.returnedNote : EDIT_TEXT.openNote),
        // 글을 내려 둔 사이: 요청은 남고 반영만 막힌다(총괄 결정 2026-12-18) — 다시 공개되면 반영될 수 있음을 알린다
        statusOf(r) !== 'published' ? h('p', { 'data-edit-paused': '' }, EDIT_TEXT.pausedManager) : null,
        h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-action': 'edit-withdraw', onclick: () => void withdrawRequest() }, EDIT_TEXT.withdraw),
      );
    }

    function done(action: PostAction, saved: Row): void {
      teardown();
      leaveEditor = null;
      toast(DONE_TEXT[action]);
      // 확인 대기 화면의 [고쳐서 공개]로 왔으면 처리 뒤 확인 대기 목록으로 돌아간다.
      if (new URLSearchParams(location.search).get('from') === 'review' && (action === 'publish' || action === 'fix-publish' || action === 'return')) {
        location.assign('/admin/review/');
        return;
      }
      if (location.hash === `#edit-${saved.id}`) {
        clear(body);
        openEditor(saved, null, false, lastEdit?.id === saved.id ? lastEdit.edit : null);
      } else {
        justSaved = saved;
        location.hash = `#edit-${saved.id}`;
      }
    }

    async function remove(): Promise<void> {
      if (!row) return;
      if (!window.confirm(`이 ${noun} 글을 지울까요? 되돌릴 수 없습니다.`)) return;
      const { data, error } = await ctx.supabase.from('posts').delete().eq('id', row.id).select('id');
      if (error) return fail(errorText(error));
      // 0줄이면 글이 남아 있을 수 있다 — 아래에서 사진 · 첨부를 지우지 않는다
      if (data?.length === 0) return fail((await accessLostText(ctx.supabase, typeof row.center_id === 'string' ? row.center_id : null)) ?? ACCESS_TEXT.notDeleted);
      // 열린 수정 요청이 있던 글: 요청은 글과 함께 지워진다(on delete cascade) — 요청에만 있던 사진 · 첨부도 지운다(PR #259 채점 권고 1)
      const asked = ereq ? mediaOf(withRequest(row, ereq)) : null;
      const all = new Set([
        original.cover,
        cover,
        ...original.images.map((i) => i.url),
        ...photos.images().map((i) => i.url),
        ...original.files.map((f) => f.url),
        ...files.map((f) => f.url),
        ...fresh,
        ...(asked ? [asked.cover, ...asked.images.flatMap((i) => [i.url, i.thumb]), ...asked.files.map((f) => f.url)] : []),
      ]);
      for (const url of all) if (url) await removeMedia(ctx.supabase, url);
      fresh.clear();
      dirty = false;
      clearDraft(key);
      teardown();
      leaveEditor = null;
      toast(DONE_TEXT.delete);
      location.hash = '';
    }

    // 저장 전 화면에서 건너온 한 줄(이름 답 기록 실패)
    if (carryNote) {
      const note = carryNote;
      carryNote = null;
      requestAnimationFrame(() => fail(note));
    }
    // 확인 대기 [이름입니다 · 고치러 가기]로 열었으면: 그 칸으로 초점 + 칸 아래 안내(글 만들기 화면과 같은 문구). 틀 칸 · 사진 설명이면 본문 칸
    const nameFix = row ? readNameFix(location.search) : null;
    if (nameFix) requestAnimationFrame(() => goNameFix(nameFix.word, nameFix.field));

    leaveEditor = async () => {
      storeNow();
      if (dirty) {
        const text = savedLocally
          ? '서버에 저장하지 않은 내용이 있습니다. 쓰던 내용은 이 기기에 남아 다음에 이어 쓸 수 있습니다. 목록으로 갈까요?'
          : '저장하지 않은 내용이 있습니다. 목록으로 가면 사라집니다. 갈까요?';
        if (!window.confirm(text)) {
          history.replaceState(null, '', row ? `#edit-${row.id}` : '#new');
          return false;
        }
      }
      // 기기에 남긴 글이 쓰는 파일은 두고(이어 쓰기), 그렇지 않으면 이번에 올린 파일을 지운다.
      if (!savedLocally) await dropFresh(ctx.supabase, ctx.admin, fresh);
      teardown();
      return true;
    };
  }
}

const CARD_CLASS: Record<ReviewStatus, string> = { draft: ' adm-card--draft', pending: ' adm-card--wait', published: '' };

/** 상태 표시(../review-ui.ts): 공개 · 확인 대기 · 임시저장(새 글은 "새 글") + 돌려보냄 */
function stateBadges(row: Row | null): HTMLElement[] {
  const st = statusOf(row);
  const main = statusBadge(st, row ? undefined : '새 글', { 'data-state-badge': st });
  const returned = st === 'draft' ? returnedBadge(row) : null;
  return returned ? [main, returned] : [main];
}


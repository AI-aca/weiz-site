/**
 * 자료로 만들기(/admin/make-from/) — 계획서 Rw7Kp3Nx9Bq2Lt5 1-5(운영실 걸음) · 1-7(안내 문구 · 되돌리기) · 1-10 W-H.
 *
 *   ① 자료 넣기   [파일 고르기](.docx · .hwp · .hwpx · .pdf · 사진, 10MB) · [사진/캡처] · [메모 붙여넣기].
 *                 .docx 는 doc-extract.ts, .hwp · .hwpx 는 hwp-extract.ts 로 이 기기에서 글자 · 표를 뽑아 글자로 보낸다(파일은 보내지 않음 —
 *                 새 서버 판이면 글자가 있을 만한 문서 속 그림 몇 장을 같은 부르기에 함께, 파일 읽기가 닫혀 있으면 그림을 빼고 다시).
 *                 한글 글자는 서버에 워드와 같은 길(source 'docx')로 가고, 자료 기록에 file('hwp' · 'hwpx')을 남겨 확인 화면 이름표가 "한글"이 된다.
 *                 한글 파일을 읽지 못하면(암호 · 배포용 · 손상 · 옛 형식) 그 까닭과 "PDF로 저장" 안내만 보인다. 사진은 긴 변 1600px 로 줄여(media.ts resizeImage) 인라인.
 *                 글자 자료는 보내기 전에 가린다(ai-write.ts maskMemo — 서버와 같은 maskInput). 사람 이름 의심은 ai-ask.ts 물음 상자로 묻고 name_answers 와 함께 보낸다.
 *                 서버가 이름 확인(reason confirm)을 돌려줘도 같은 상자로 묻는다.
 *   ② 무엇을 만들까  AI 제안(kind_suggest)을 틀 이름으로 — [이대로] 또는 [다른 종류 ▾]. 소식지 제안은 일반 공지로 바꾸고 안내한다.
 *   ③ 확인         반 · 일정 칸과 "자료의 어디서"(quote). 짐작(guess) · 파일에서 읽음(check) 칸은 노란 칸(memo-fill 의 .adm-memo-mark--guess 모양)
 *                 — [맞음] 전에는 다음으로 가지 않는다. 글에 넣지 않은 것 · 비워 둔 곳 · 다른 기관 이름 · 걸린 문장 안내, 자료 원문(editor/source-view.ts).
 *                 되돌리기: [처음부터 다시](자료 다시 넣기) · [직접 쓰기로 바꾸기](만든 문장 · 표를 본문에 넣고 틀 고르기부터).
 *   ④ ⑤          [이어서 글 만들기] → 같은 페이지에서 글 만들기 화면(screens/write.ts mountWriteFrom)의 주요 정보로. 미리보기 · 확인 요청은 그 화면 그대로.
 *                 자료 원문(가린 뒤)과 사실 조각은 기기 저장소를 거치지 않고 메모리로 넘기며, 저장할 때 post_sources.input.extract 에 남는다(원장님 확인 화면 나란히 보기).
 * 서버 함수: supabase/functions/ai-extract(요청 · 응답 약속은 그 handler.ts 머리말). 응답 읽기 · 글 조립은 ../make-from-read.ts(순수, 단위 시험).
 * data-mf-stage · data-mf-* 로 시험한다(__tests__/make-from.e2e.mjs).
 */
import { markNavHref, onScopeLeave, onUnmount, type AdminContext, type Mount } from '../boot';
import { guardLeave } from '../leave-guard';
import { h, notice } from '../dom';
import { AI_TEXT, noAnswers, setAnswer, type AiUsed, type AskItem } from '../ai-write';
import { askBox, focusAsk, revealAbove } from '../ai-ask';
import { applyHold, holdOf, waitingAsk } from '../ask-hold';
import { FILL_TEXT } from '../editor/memo-fill';
import {
  FOLD_MIN,
  MF_CHECK_TEXT,
  MF_FIX_TEXT,
  classLine,
  classOf,
  classStates,
  fillAsks,
  withAskedLines,
  fixBlock,
  fixField,
  nameAsks,
  noticeFit,
  namesOpen,
  restoredWheres,
  stateLine,
  withExtras,
  withFixes,
  withNames,
  blockAfter,
  type MfBlock,
  readSchoolNames,
} from '../make-from-check';
import { MF_ASK_TEXT, missingAsks, missingKind } from '../make-from-ask';
import { MISMATCH_TEXT } from '../editor/newsletter';
import { MF_NL_TEXT, askedMonth, fillNlAsks, nlAsks, nlFromExtract, nlMismatch, pickMonth } from '../make-from-nl';
import { NL_KINDS } from '../../post-newsletter';
import { uid } from '../dom';
import { draftKey, loadDraft, shouldOffer, writeKey } from '../editor/draft';
import { HANDOFF_CATEGORY, HANDOFF_CATEGORIES, HANDOFF_TEXT, handoffText, putHandoff, type HandoffCategory } from '../make-from-handoff';
import { sourceView, type SourceView } from '../editor/source-view';
import { EMPTY_EVENT_FORM } from '../post-event-input';
import { PART_WAIT_TEXT, latePart } from '../late-part';
import type { WriteHandoff } from './write';
import { MISC, stepsFor } from './write-steps';
import { stepNavList } from '../step-nav';
import { PASS_MEMO_MAX, PASS_TEXT, admissionFrom, lessonFrom, passParts, passSource } from '../make-from-pass';
import { carryTexts } from '../make-from-files';
import { MF_ADMISSION, MF_LIMITS, eventDeadline, faceAnswersOf, fileKind, type MfGated, type MfImageKind } from '../make-from-read';
import { DOC_IMAGE_LIMITS, DOC_PHOTO_TEXT, docImageName } from '../doc-images';
import { readAiEnabled } from '../ai-switch';
import { directPass, maskForBody } from '../make-from-direct';
import { kstDate } from '../editor/memo-fill';
import { MF_CLASS_TEXT, withoutClassTables } from '../make-from-classes';
import { PDF_TEXT_WORDS } from '../pdf-text';
import { PICTURE_SEND_TEXT } from '../pdf-send';
import { INPUT_HELP, INPUT_TYPE, daysError, daysOk, directText, emptyInput, gateBox, makeInput, pdfGaps, pdfsForAi, peopleOpen, peopleWords, unreadPdfs, type Done, type InputState } from './make-from-input';
import {
  MF_DAILY,
  MF_GUESS,
  MF_TEXT,
  classRows,
  clearField,
  composeText,
  eventEnrolledHint,
  eventForm,
  eventKindFrom,
  extractFacts,
  fieldAt,
  fieldLabel,
  flowSteps,
  gateLabel,
  gateWhere,
  isGated,
  MF_GATED,
  kindChoices,
  kindLabel,
  kindToTemplate,
  problemText,
  templateLabel,
  whereLabel,
  yellowKeys,
  CLASS_KEYS,
  EVENT_KEYS,
  GENERAL_BOX_TITLE,
  GENERAL_EV_KEYS,
  generalFacts,
  type MfExtracted,
  makeFromBack,
  makeFromList,
  type MfField,
} from '../make-from-read';
import type { TemplateCode } from '../../post-template';
import { revealBox, showFieldErrors } from '../field-error';

export { EXTRACT_FUNCTION } from './make-from-input';

type Stage = 'input' | 'kind' | 'check';

export const makeFromScreen: Mount = (body, ctx) => mountMakeFrom(body, ctx);

/** 여러 센터를 맡은 센터 관리자가 "맡은 센터 전체"로 연 때(Item 166) */
export const MF_PICK_CENTER_TEXT = '위의 "센터 선택"에서 자료로 글을 만들 센터를 고르세요.';

function mountMakeFrom(root: HTMLElement, ctx: AdminContext): void {
  // 들어온 목록 메뉴를 지금 위치로(관리자 점검 F5): 글 만들기 틀 고르기의 [자료로 만들기]가 ?from= 을 넘긴다. 없으면 글 만들기와 같게 공지사항
  const from = new URLSearchParams(location.search).get('from');
  markNavHref(makeFromList(from));
  const writeHref = makeFromBack(from);
  // 지금 보는 센터(센터 1곳만 맡은 사람은 늘 그 센터). 여러 센터를 맡은 센터 관리자가 "맡은 센터 전체"면 센터부터 고르게
  //   (AI 자료 읽기는 센터 하나의 자료만 받는다 — 서버 함수 not_own_center)
  const centerId = ctx.scope;
  if (!ctx.isOwner && !centerId) {
    root.append(notice(MF_PICK_CENTER_TEXT));
    return;
  }
  const choices = kindChoices(centerId, ctx.isOwner);
  const st: InputState & {
    stage: Stage;
    done: Done | null;
    /** 확인 중인 칸(비우기를 반영한 복사본) */
    x: MfExtracted | null;
    confirmed: Set<string>;
    template: TemplateCode;
    note: string | null;
    say: string;
    /** 파일 자료 이름 물음(name_suspects 낱말마다) */
    names: AskItem[];
    /** [비우기]를 누른 칸(돌려받은 칸이어도 다시 채우지 않음) */
    cleared: Set<string>;
    /** [노란 칸 n곳 모두 맞음]으로 맞음이 된 칸(되돌리기) */
    okAll: string[] | null;
    /** ③ [이어서 글 만들기]를 막은 까닭(풀리면 맨 아래 오류 글을 지운다) */
    blockedBy: MfBlock | null;
    /** 펼친 반(반이 FOLD_MIN 개 이상일 때) */
    open: Set<number>;
    /** 반 보기: 모든 반 · 확인할 반(노란 칸 · 빈 필수 칸이 있는 반) */
    filter: 'all' | 'todo';
    /** 고쳐 넣은 뺀 문장(where → 글) · 고치는 중인 글 · 걸린 까닭 */
    fixed: Map<string, string>;
    fixDraft: Record<string, string>;
    fixError: Record<string, string>;
    /** 고쳐 넣기 검사의 학교 이름 목록(서버와 같은 줄). null = 아직 못 읽음(누를 때 다시 읽음) */
    schools: string[] | null;
    /** 넣기로 한 넣지 않은 표 · 줄(t.i · r.i) */
    extraOn: Set<string>;
    /** 빠진 칸 상자(틀마다 한 번): none · open · done */
    missing: 'none' | 'open' | 'done';
    missingValues: Record<string, string>;
    /** 되묻기 답 가운데 넣지 못한 것이 남음(소식지 — 상자를 닫지 않고 까닭을 보인다) */
    missingLeft: boolean;
    /** 소식지 달(자료로 정하지 못했을 때 고른 달) */
    nlMonth: string;
    /** 달이 일정과 어긋나는데 "그대로"로 답한 달 짝("2027-12|2027-02") */
    nlKept: string;
  } = {
    ...emptyInput(noAnswers()),
    stage: 'input',
    done: null,
    x: null,
    confirmed: new Set(),
    template: 'general_notice',
    note: null,
    say: '',
    names: [],
    cleared: new Set(),
    okAll: null,
    blockedBy: null,
    open: new Set(),
    filter: 'all',
    fixed: new Map(),
    fixDraft: {},
    fixError: {},
    schools: null,
    extraOn: new Set(),
    missing: 'none',
    missingValues: {},
    missingLeft: false,
    nlMonth: '',
    nlKept: '',
  };

  const announcer = h('p', {
    class: 'sr-only',
    role: 'status',
    'aria-live': 'polite',
    'data-mf-announce': '',
  });
  root.after(announcer);

  function steps(): HTMLElement {
    const at = st.stage === 'input' ? 0 : st.stage === 'kind' ? 1 : 2;
    // 넘어간 글 만들기 화면과 같은 한 줄 걸음(G5). 틀을 아직 모르면 만들기 걸음이 있는 틀로 본다(만들기 걸음이 없는 것은 소식지뿐)
    // 걸음 수는 종류와 상관없이 7(만들기 걸음이 없는 소식지는 그 자리를 건너뜀으로 — flowSteps)
    const list = flowSteps(stepsFor(ctx.isOwner, st.stage === 'input' ? MISC : st.template));
    return stepNavList({ label: `${MF_TEXT.title} 단계`, steps: list, at });
  }

  /** 글 만들기 화면으로 바꿨다(mountWriteHere) — 늦게 온 응답 · 스위치가 이 화면을 다시 그려 쓰던 글을 덮지 않게 */
  let gone = false;
  /** 센터 이야기 글쓰기로 제목 · 본문을 넘기며 떠남(passTo) */
  let handed = false;
  // 넣은 파일 · 메모 · 읽은 결과는 화면 메모리에만 있다 — 메뉴 · 새로 고침 · [← 글 만들기]로 떠나면 말없이 사라졌다(PR 398 채점 −1 과 같은 일, 만들기 걷기 1226)
  const held = (): boolean => !gone && !handed && (st.done !== null || input.hasMaterial());
  onUnmount(guardLeave(held));
  onScopeLeave(() => !held() || window.confirm(MF_TEXT.scopeAsk));
  function draw(focus?: string): void {
    if (gone) return;
    root.replaceChildren(h('div', { class: 'adm-post-head' }, h('a', { class: 'adm-btn', href: writeHref, 'data-mf-direct-top': '' }, '← 글 만들기')), steps());
    if (st.stage === 'input') input.drawInput();
    else if (st.stage === 'kind') drawKind();
    else drawCheck();
    if (focus) root.querySelector<HTMLElement>(focus)?.focus();
  }
  function go(stage: Stage): void {
    st.stage = stage;
    st.error = '';
    draw('[data-mf-title]');
    window.scrollTo({ top: 0, behavior: 'instant' });
    showMissing();
    announcer.textContent = `${MF_TEXT.steps[stage === 'input' ? 0 : stage === 'kind' ? 1 : 2]} 걸음`;
  }

  /** 빠진 것 상자의 단추가 아래 고정 줄에 가리지 않게(PR 340 채점 −1 — 상자가 화면보다 크면 제목만 보이면 그대로) */
  function showMissing(): void {
    revealAbove(root.querySelector<HTMLElement>('#mf-missing-h'), root.querySelector<HTMLElement>('[data-mf-missing]'));
  }

  const errorLine = () =>
    h(
      'p',
      {
        class: 'adm-form__error',
        role: 'alert',
        hidden: !st.error,
        'data-mf-error': '',
      },
      st.error,
    );
  /** field: 걸린 칸(메모)이 있으면 그 칸 바로 아래에도 같은 글 · 초점(../field-error.ts), 없으면 상자를 화면 안으로 */
  function showError(message: string, field?: HTMLElement | null): void {
    st.error = message;
    st.blockedBy = null;
    st.busy = false;
    const el = root.querySelector<HTMLElement>('[data-mf-error]');
    if (el) {
      el.textContent = message;
      el.hidden = !message;
      if (message && !showFieldErrors([[field, message]], { box: el })) revealBox(el);
    }
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-mf-busy]')) b.disabled = false;
    root.querySelector('[data-mf-wait]')?.remove();
  }

  // ── ① 자료 넣기(screens/make-from-input.ts) ───────────────
  const input = makeInput({
    ctx,
    root,
    announcer,
    centerId,
    st,
    writeHref,
    draw,
    errorLine,
    showError,
    onDone: (r) => {
      st.done = r;
      // 읽기 전 되묻기 답은 빈 칸에 넣어 둔다(읽은 뒤 다시 묻지 않게 — 일반 공지 알림 상자 · 설명회 칸)
      st.x = withAskedLines(r.extracted, st.sent, st.kindHint);
      st.confirmed = new Set();
      st.cleared = new Set();
      st.okAll = null;
      st.filter = 'all';
      st.names = nameAsks(r.name_suspects, whereLabel);
      resetFix();
      // 읽기 전 되묻기에서 고른 소식지 달은 읽은 뒤 다시 묻지 않는다
      st.nlMonth = askedMonth(st.sent);
      const k = kindToTemplate(r.extracted.kind_suggest, choices);
      st.template = k.template;
      st.note = k.note;
      // 사진 글 관문의 [AI 로 PDF 읽고 넘기기]: 종류를 이미 골랐으므로 바로 그 글 만들기로(취소하면 ② 에 남는다)
      const gate = st.gateRead;
      st.gateRead = '';
      // ① 에서 고른 종류 그대로 읽혔으면 ② 에서 같은 것을 다시 묻지 않고 ③ 으로(만들기 걷기 1226 — 종류마다 한 번 덜 누른다. 바꾸려면 ③ 의 [종류 바꾸기])
      const same = !gate && st.kindHint !== '' && k.template === st.kindHint && !k.note && !isGated(r.extracted.kind_suggest);
      if (same) openYellow();
      go(same ? 'check' : 'kind');
      if (gate) void passLook(gate, true);
    },
    onGate: (t) => void passLook(t, false),
    gone: () => gone,
    onDirect: () => void passDirect(),
  });

  function resetFix(): void {
    st.fixed = new Map();
    st.fixDraft = {};
    st.fixError = {};
    st.extraOn = new Set();
    st.missing = 'none';
    st.missingValues = {};
    st.missingLeft = false;
    st.nlMonth = '';
    st.nlKept = '';
  }

  /** 노란 칸이 있는 반만 처음에 펼친다(반이 적으면 모두 펼친 그대로) */
  function openYellow(): void {
    const x = cur();
    st.open = new Set(x ? classStates(x, st.template, st.confirmed).flatMap((s, i) => (s.yellow ? [i] : [])) : []);
  }

  /**
   * AI 가 수업 살펴보기 · 학습노트 · 센터 이모저모로 보았을 때: 사진 얼굴 가리기가 있는 화면으로 가는 길. 사진은 넘기지 않는다.
   * 센터 이모저모만 만든 제목 · 본문 글자를 넘긴다(PR D — ../make-from-handoff.ts). 수업 살펴보기 · 학습노트는 글자도 넘기지 않는다.
   */
  /** 파일 읽기가 닫힌 서버라 문서 속 그림을 빼고 읽었거나, 고르기 화면에서 뺀 그림이 있다(make-from-input.ts read) */
  function picsNote(): HTMLElement[] {
    return [
      ...(st.picsUnread ? [h('p', { class: 'adm-mf-warn', role: 'status', 'data-mf-pics-unread': st.picsUnread }, st.picsUnread === 'left' ? PICTURE_SEND_TEXT.left(st.picsSkipped, st.picsOver) : MF_TEXT.picsUnread)] : []),
      // 얼굴이 있어 빼고 보낸 PDF 쪽 · 글자로만 읽은 둘째 PDF 의 못 읽은 쪽
      ...[st.pdfNote, ...pdfGaps(st.items, true)].filter(Boolean).map((t) => h('p', { class: 'adm-mf-warn', role: 'status', 'data-mf-pdf-left': '' }, t)),
    ];
  }

  function gateNote(): HTMLElement | null {
    const k = st.done?.extracted.kind_suggest ?? '';
    if (!isGated(k)) return null;
    return gateBox(
      k,
      false,
      {
        note: gatePassText(),
        onGo: (e) => {
          e.preventDefault();
          void passLook(k, true);
        },
      },
      picCount(),
    );
  }

  /** 사진 글로 넘어가는 것 한 줄 — 넘길 때와 같은 셈(lookParts) */
  function gatePassText(): string {
    const from = lookParts().from;
    return from === 'ai' ? PASS_TEXT.gatePassAi : from === 'both' ? PASS_TEXT.gatePassBoth : PASS_TEXT.gatePass;
  }

  /** 글 만들기로 넘길 사진 후보 수(넣은 사진 · 캡처 + 문서 속 그림, 상한까지 — 넘길 때와 같은 셈) */
  function picCount(): number {
    const n = st.items.reduce((s, c) => s + (c.kind === 'image' ? 1 : (c.pics?.images.length ?? 0)), 0);
    return Math.min(n, DOC_IMAGE_LIMITS.count);
  }

  /**
   * 센터 이야기로 넘기는 링크를 누름(센터 이모저모 · 내신분석): 쓰던 새 센터 이야기 보관본이 있으면 먼저 묻고,
   * 제목 · 본문 · 분류만 이 탭에 잠깐 둔다(링크가 그 화면을 연다)
   */
  const passTo = (category: HandoffCategory) => (e: Event): void => {
    const d = st.done;
    const x = curAll();
    if (!d || !x) return;
    const kept = loadDraft(draftKey(ctx.admin.id, 'story', null));
    if (kept && shouldOffer(kept, null) && !window.confirm(MF_TEXT.draftAsk)) {
      e.preventDefault();
      return;
    }
    putHandoff(ctx.admin.id, { ...handoffText(x, d.passed), category, center_id: centerId });
    // 가지고 가는 길이라 떠나기 전 물음을 띄우지 않는다
    handed = true;
  };

  // ── ② 무엇을 만들까 ─────────────────────────────────
  function drawKind(): void {
    const d = st.done;
    if (!d) return go('input');
    const suggested = d.extracted.kind_suggest;
    const scope = h('div', { 'data-mf-stage': 'kind' });
    const pick = (t: TemplateCode) => {
      st.template = t;
      st.note = null;
      st.confirmed = new Set();
      st.okAll = null;
      st.missing = 'none';
      st.missingLeft = false;
      openYellow();
      go('check');
    };
    scope.append(
      h('h2', { class: 'adm-h2', tabindex: -1, 'data-mf-title': '' }, `② ${MF_TEXT.kindTitle}`),
      ...picsNote(),
      h(
        'div',
        { class: 'adm-mf-suggest', 'data-mf-suggest': suggested },
        h('p', { class: 'adm-mf-suggest__t' }, MF_TEXT.kindSuggest(kindLabel(suggested))),
        gateNote() ?? (st.note ? h('p', { class: 'adm-help', 'data-mf-kind-note': '' }, st.note) : null),
        h('p', { class: 'adm-help' }, MF_TEXT.kindChosen(templateLabel(st.template))),
        h(
          'div',
          { class: 'adm-form__actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn adm-btn--primary',
              'data-mf-keep': '',
              onclick: () => {
                openYellow();
                go('check');
              },
            },
            MF_TEXT.kindKeep,
          ),
        ),
      ),
      h(
        'details',
        { class: 'adm-fold', 'data-mf-other': '' },
        h('summary', {}, MF_TEXT.kindOther),
        h(
          'div',
          { class: 'adm-fold__body' },
          h(
            'ul',
            { class: 'adm-mf-kinds' },
            choices.map((t) =>
              h(
                'li',
                {},
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'adm-btn',
                    'aria-pressed': String(t === st.template),
                    'data-mf-kind': t,
                    onclick: () => pick(t),
                  },
                  templateLabel(t),
                ),
              ),
            ),
          ),
          // 사진 글(수업 살펴보기 · 학습노트 · 센터 이모저모): ① 관문 · ② 제안 관문과 같은 글 만들기 화면으로(글자 → AI 에게 전할 말, 사진 → 사진 후보 · 얼굴 가리기).
          // 어느 걸음에서 골라도 같은 화면 · 같은 넘김(최종 걸어 보기 1222 E2). 센터 이야기는 센터가 정해졌을 때만
          centerId
            ? h(
                'div',
                { 'data-mf-look-list': '' },
                h('p', { class: 'adm-help' }, h('strong', {}, MF_TEXT.lookTitle), ` — ${gatePassText()}`),
                h(
                  'ul',
                  { class: 'adm-mf-kinds' },
                  MF_GATED.map((t) =>
                    h(
                      'li',
                      {},
                      h(
                        'button',
                        { type: 'button', class: 'adm-btn', 'data-mf-pass-look': t, onclick: () => void passLook(t, true) },
                        `${gateLabel(t)} — ${gateWhere(t)}에서 쓰기`,
                      ),
                    ),
                  ),
                ),
              )
            : null,
          // 틀 없는 센터 이야기(내신분석): 제목 · 본문 글자만 센터 이야기 글쓰기로 넘긴다
          centerId
            ? h(
                'div',
                { 'data-mf-pass-list': '' },
                h('p', { class: 'adm-help' }, h('strong', {}, HANDOFF_TEXT.passTitle), ` — ${HANDOFF_TEXT.pass}`, picCount() ? ` ${DOC_PHOTO_TEXT.passNoPics(picCount(), '센터 이야기')}` : ''),
                h(
                  'ul',
                  { class: 'adm-mf-kinds' },
                  HANDOFF_CATEGORIES.filter((c) => c !== HANDOFF_CATEGORY).map((c) =>
                    h('li', {}, h('a', { class: 'adm-btn', href: '/admin/stories/#new', 'data-mf-pass': c, onclick: passTo(c) }, HANDOFF_TEXT.passGo(c))),
                  ),
                ),
              )
            : null,
        ),
      ),
      h(
        'div',
        { class: 'adm-form__actions adm-mf-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn',
            'data-mf-restart': '',
            onclick: restart,
          },
          MF_TEXT.restart,
        ),
      ),
    );
    root.append(scope);
  }

  function restart(): void {
    if (st.done && !window.confirm(MF_TEXT.restartAsk)) return;
    st.done = null;
    st.x = null;
    st.sent = '';
    st.asks = [];
    st.before = 'none';
    st.beforeValues = {};
    st.classNotes = [];
    st.picsUnread = '';
    st.picsSkipped = 0;
    st.picsOver = 0;
    st.picAsk = null;
    st.picAnswers = null;
    st.askFirst = false;
    st.confirmed = new Set();
    st.cleared = new Set();
    st.okAll = null;
    st.names = [];
    resetFix();
    go('input');
  }

  // ── ③ 확인 ───────────────────────────────────────
  /** 보이는 칸: 비우기를 반영한 칸에 이름 물음 답(이름 아님)으로 돌려받은 문장 · 칸을 넣은 것 */
  const named = (): MfExtracted | null => (st.x && st.done ? withNames(st.x, st.done.name_suspects, st.answers, st.cleared) : st.x);
  /** + 고쳐 넣은 문장 · 넣기로 한 표 · 줄(센터 이야기로 넘길 때 쓰는 그대로 — 해요체 문장도 남는다) */
  const curAll = (): MfExtracted | null => {
    const x = named();
    return x && st.done ? withExtras(withFixes(x, st.fixed).x, st.done.extra, st.extraOn) : x;
  };
  /**
   * 공지 틀로 만드는 글: AI 가 센터 이야기(수업 살펴보기 · 학습노트 · 센터 이모저모)로 읽어 해요체로 쓴 자료면(서버 ai-extract tone-v5 갈래)
   * 공지 말투 검사에 걸리는 요점 · 문단을 뺀다(noticeFit — 뺀 수는 ③ 화면 한 줄). 공지로 읽은 자료는 그대로.
   */
  const storyRead = (): boolean => Boolean(st.done && isGated(st.done.extracted.kind_suggest));
  const cur = (): MfExtracted | null => {
    const x = curAll();
    return x && storyRead() ? noticeFit(x).x : x;
  };
  /** 소식지 달: 고른 달, 없으면 자료에서 하나로 정해지는 달 */
  /** 달을 정하지 못한 까닭: 적힌 달과 일정의 달이 다름 · 여러 달이 비슷함 · 날짜 없음 */
  const monthAsk = (pm: ReturnType<typeof pickMonth>): string => (pm.said ? MF_NL_TEXT.saidOther(pm.said) : pm.choices.length ? MF_NL_TEXT.pickMonth : MF_NL_TEXT.noMonth);
  const nlMonthOf = (x: MfExtracted): string => st.nlMonth || pickMonth(x, st.sent).month;
  /** 고른 달이 일정과 어긋나고 아직 답하지 않음(넘기기 전에 답해야 한다) */
  const nlMonthOff = (x: MfExtracted) => {
    const month = nlMonthOf(x);
    const off = nlMismatch(x, month);
    return off && st.nlKept !== `${month}|${off.month}` ? off : null;
  };
  function setNlMonth(month: string): void {
    st.nlMonth = month;
    // 달이 바뀌면 빠진 것도 그 달로 다시 찾는다
    st.missing = 'none';
    st.missingValues = {};
    st.missingLeft = false;
    // 달이 바뀌면 일정이 바뀌므로 소식지 확인은 처음부터
    st.confirmed = new Set([...st.confirmed].filter((k) => !k.startsWith('nl.')));
    st.okAll = null;
    redrawTo('[data-mf-nl-month]');
  }
  const pending = (): string[] => {
    const x = cur();
    if (!x) return [];
    const keys = st.template === 'newsletter' ? nlFromExtract(x, nlMonthOf(x), st.sent).yellow : yellowKeys(x, st.template);
    return keys.filter((k) => !st.confirmed.has(k));
  };
  let view: SourceView | null = null;

  /** "자료의 어디서" 단추: 원문 나란히 보기의 그 자리로 */
  function whereBtn(quote: string, label: string): HTMLElement | null {
    if (!quote.trim()) return null;
    if (!st.sent) return h('span', { class: 'adm-mf-quote', 'data-mf-quote': '' }, MF_TEXT.whereShort(quote));
    return h(
      'button',
      {
        type: 'button',
        class: 'adm-mf-quote adm-mf-quote--btn',
        'data-mf-quote': '',
        onclick: () => view?.jumpQuote(quote),
      },
      // 화면 읽기: "반 1 요일 · 자료의 어디서: 자료: "화목"" (보이는 글자를 이름에 그대로 품는다)
      h('span', { class: 'sr-only' }, `${label} · ${MF_TEXT.where}: `),
      MF_TEXT.whereShort(quote),
    );
  }

  function fieldRow(key: string, f: MfField): HTMLElement {
    const label = fieldLabel(key);
    const v = Array.isArray(f.value) ? f.value.join(' · ') : f.value;
    const yellow = (f.status === 'guess' || f.status === 'check') && !st.confirmed.has(key);
    const row = h('div', {
      class: 'adm-mf-field',
      'data-mf-field': key,
      'data-memo-state': yellow ? 'guess' : f.status,
    });
    row.append(h('p', { class: 'adm-mf-field__l' }, label), h('p', { class: 'adm-mf-field__v' }, f.status === 'empty' ? '—' : v));
    if (f.status === 'empty') {
      row.append(
        h(
          'p',
          {
            class: 'adm-memo-mark adm-memo-mark--missing',
            'data-mf-empty': '',
          },
          f.problem ? problemText(f.problem) : '자료에 없어 비워 두었습니다.',
        ),
      );
      return row;
    }
    const where = whereBtn(f.quote, label);
    if (!yellow) {
      row.append(h('div', { class: 'adm-memo-mark' }, where, st.confirmed.has(key) ? h('span', { 'data-mf-confirmed': '' }, ` ${MF_TEXT.confirmed}`) : null));
      return row;
    }
    const short = f.status === 'check' && !f.guess.length ? '파일에서 읽음' : f.guess.map((g) => MF_GUESS[g]?.short ?? g).join(' · ');
    const long = [f.status === 'check' ? MF_TEXT.fileCheck : '', ...f.guess.map((g) => MF_GUESS[g]?.long ?? '')].filter(Boolean).join(' ');
    row.append(
      h(
        'div',
        {
          class: 'adm-memo-mark adm-memo-mark--guess',
          'data-memo-mark': 'guess',
          'data-mf-yellow': key,
        },
        h('p', { class: 'adm-memo-mark__t' }, h('strong', {}, short), ' ', long),
        where,
        h(
          'div',
          { class: 'adm-memo-mark__acts' },
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn adm-btn--small adm-btn--primary',
              'data-mf-ok': key,
              'aria-label': `${label}: ${MF_TEXT.ok}`,
              onclick: () => {
                st.confirmed.add(key);
                redrawCheck(key);
              },
            },
            MF_TEXT.ok,
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn adm-btn--small',
              'data-mf-clear': key,
              'aria-label': `${label}: ${MF_TEXT.clear}`,
              onclick: () => {
                if (st.x) st.x = clearField(st.x, key);
                st.cleared.add(key);
                st.say = `${label}: ${MF_TEXT.cleared}`;
                redrawCheck(key);
              },
            },
            MF_TEXT.clear,
          ),
        ),
      ),
    );
    return row;
  }

  /** 다시 그린 뒤 다음 노란 칸의 [맞음](없으면 [이어서 글 만들기])으로 초점 */
  function redrawCheck(key: string): void {
    const y = window.scrollY;
    // 다음 노란 칸이 접힌 반에 있으면 그 반을 펼친다(초점이 사라지지 않게)
    const n = classOf(pending()[0] ?? '');
    if (n !== null) st.open.add(n);
    draw();
    window.scrollTo({ top: y, behavior: 'instant' });
    const left = pending();
    if (st.say) {
      announcer.textContent = st.say;
      st.say = '';
    } else announcer.textContent = left.length ? MF_TEXT.pending(left.length) : `${fieldLabel(key)} ${MF_TEXT.confirmed}`;
    const next = left.length ? root.querySelector<HTMLElement>(`[data-mf-ok="${left[0]}"]`) : root.querySelector<HTMLElement>('[data-mf-next]');
    next?.focus({ preventScroll: true });
  }

  /** 파일 자료 이름 물음(수업 살펴보기 화면과 같은 상자 · 같은 글자 — AI 가 쓴 문장) */
  function namesBox(): HTMLElement {
    return askBox({
      kind: 'output',
      items: st.names,
      text: {
        title: AI_TEXT.outAskTitle,
        help: AI_TEXT.outAskHelp,
        yes: AI_TEXT.outYes,
        no: AI_TEXT.askNo,
        askedYes: AI_TEXT.outAskedYes,
        askedNo: AI_TEXT.outAskedNo,
        change: AI_TEXT.askChange,
        left: AI_TEXT.askLeft,
        done: AI_TEXT.passed,
        where: AI_TEXT.askWhere,
      },
      answers: () => st.answers,
      onAnswer: (key, v) => {
        st.answers = setAnswer(st.answers, key, v);
        // 답이 바뀌면 돌려받은 문장 · 칸이 들고 나므로 다시 그린다
        const y = window.scrollY;
        draw();
        window.scrollTo({ top: y, behavior: 'instant' });
        focusAsk(root, 'output', key);
        return 'outside';
      },
    });
  }

  /** [노란 칸 n곳 모두 맞음] · [모두 맞음 되돌리기](글 만들기 메모 채우기와 같은 글자 — editor/memo-fill.ts FILL_TEXT) */
  function okAllBox(): HTMLElement | null {
    const left = pending();
    const again = (st.okAll ?? []).some((k) => st.confirmed.has(k));
    if (left.length < 2 && !again) return null;
    return h(
      'div',
      { class: 'adm-form__actions', 'data-mf-ok-all-box': '' },
      left.length >= 2
        ? h(
            'button',
            {
              type: 'button',
              class: 'adm-btn adm-btn--primary',
              'data-mf-ok-all': String(left.length),
              onclick: () => {
                for (const k of left) st.confirmed.add(k);
                st.okAll = left;
                st.say = FILL_TEXT.okAllDone(left.length);
                redrawTo('[data-mf-ok-all-undo]');
              },
            },
            FILL_TEXT.okAll(left.length),
          )
        : null,
      again
        ? h(
            'button',
            {
              type: 'button',
              class: 'adm-btn',
              'data-mf-ok-all-undo': '',
              onclick: () => {
                for (const k of st.okAll ?? []) st.confirmed.delete(k);
                st.okAll = null;
                openYellow();
                st.say = FILL_TEXT.okAllUndone;
                redrawTo('[data-mf-ok-all]');
              },
            },
            FILL_TEXT.okAllUndo,
          )
        : null,
    );
  }

  /** 다시 그리고 자리 · 초점 · 알림 */
  function redrawTo(focus: string): void {
    const y = window.scrollY;
    draw();
    window.scrollTo({ top: y, behavior: 'instant' });
    root.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
    if (focus === '#mf-missing-h') showMissing();
    if (st.say) announcer.textContent = st.say;
    st.say = '';
  }

  /** 반 칸: 반이 FOLD_MIN 개 이상이면 반마다 접은 줄(노란 칸 · 빈 필수 칸 수) + [모든 반] · [확인할 반] */
  function classBlocks(x: MfExtracted): HTMLElement[] {
    const classes = x.facts.classes;
    const full = (i: number) => h('div', { class: 'adm-mf-fields' }, CLASS_KEYS.map((k) => fieldRow(`c.${i}.${k}`, classes[i][k])));
    if (classes.length < FOLD_MIN) return classes.flatMap((_, i) => [h('h4', { class: 'adm-mf-sub' }, MF_TEXT.classN(i + 1)), full(i)]);
    const states = classStates(x, st.template, st.confirmed);
    const todo = states.flatMap((s, i) => (s.yellow || s.empty ? [i] : []));
    const shown = st.filter === 'todo' ? todo : classes.map((_, i) => i);
    const filterBtn = (f: 'all' | 'todo', label: string) =>
      h(
        'button',
        {
          type: 'button',
          class: 'adm-btn adm-btn--small',
          'aria-pressed': String(st.filter === f),
          'data-mf-class-filter': f,
          onclick: () => {
            st.filter = f;
            redrawTo(`[data-mf-class-filter="${f}"]`);
          },
        },
        label,
      );
    const out: HTMLElement[] = [
      h(
        'div',
        { class: 'adm-form__actions', role: 'group', 'aria-label': MF_CHECK_TEXT.filterLabel, 'data-mf-class-filters': '' },
        filterBtn('all', MF_CHECK_TEXT.filterAll(classes.length)),
        filterBtn('todo', MF_CHECK_TEXT.filterTodo(todo.length)),
      ),
    ];
    if (!shown.length) out.push(h('p', { class: 'adm-help', 'data-mf-class-none': '' }, MF_CHECK_TEXT.filterNone));
    for (const i of shown) {
      const s = states[i];
      const fold = h(
        'details',
        { class: 'adm-fold', open: st.open.has(i), 'data-mf-class': String(i), 'data-mf-class-state': s.yellow ? 'yellow' : s.empty ? 'empty' : 'ok' },
        h(
          'summary',
          {},
          h('span', {}, classLine(classes[i], i)),
          h('span', { class: 'adm-fold__s', 'data-mf-class-line': '' }, stateLine(s)),
        ),
        h('div', { class: 'adm-fold__body' }, full(i)),
      );
      fold.addEventListener('toggle', () => {
        if ((fold as HTMLDetailsElement).open) st.open.add(i);
        else st.open.delete(i);
      });
      out.push(fold);
    }
    return out;
  }

  /** 고른 틀에서 읽은 뒤 물을 칸(소식지는 달 · 일정 · 카드 — make-from-nl.ts nlAsks) */
  const asksOf = (x: MfExtracted) => (st.template === 'newsletter' ? nlAsks(x, nlMonthOf(x), st.x?.tables.length) : missingAsks(x, st.template, readText()));

  /** [칸에 넣기] */
  function putMissing(): void {
    const before = cur();
    if (st.template !== 'newsletter' || !st.x || !before) {
      // 요일로 읽지 못하는 글은 받지 않고 그 칸에서 알린다(받아 놓고 다음 화면에서 막지 않게)
      if (!daysOk(root, 'data-mf-missing-field', st.missingValues)) return;
      if (st.x) st.x = fillAsks(st.x, st.missingValues);
      st.missing = 'done';
      st.say = MF_FIX_TEXT.missingDone;
      return redrawTo('[data-mf-title]');
    }
    const hadMonth = nlMonthOf(before);
    const r = fillNlAsks(st.x, st.missingValues, hadMonth);
    st.x = r.x;
    if (r.month) st.nlMonth = r.month;
    // 일정이 늘면 일정 차례가 바뀌므로 소식지 확인은 처음부터(달을 바꿀 때와 같음)
    st.confirmed = new Set([...st.confirmed].filter((k) => !k.startsWith('nl.')));
    st.okAll = null;
    st.missingValues = Object.fromEntries(r.left.map((k) => [k, st.missingValues[k]]));
    st.missingLeft = r.left.length > 0;
    // 넣지 못한 답이 있거나, 달이 이제 정해져 그 달 일정을 처음 물을 수 있으면 상자를 이어 보인다
    const now = cur();
    const more = Boolean(now && asksOf(now).items.length && (st.missingLeft || (!hadMonth && r.month)));
    st.missing = more ? 'open' : 'done';
    st.say = st.missingLeft ? MF_NL_TEXT.askLeft : MF_FIX_TEXT.missingDone;
    redrawTo(more ? '#mf-missing-h' : '[data-mf-title]');
  }

  /** 빠진 필수 칸 상자(틀마다 한 번 — [칸에 넣기] · [나중에 넣기]). 넣은 값은 사람이 쓴 값 */
  function missingBox(x: MfExtracted): HTMLElement | null {
    const m = asksOf(x);
    if (!m.items.length) return null;
    const box = h(
      'section',
      { class: 'adm-return-box', role: 'group', 'aria-labelledby': 'mf-missing-h', 'data-mf-missing': String(m.items.length) },
      h('h3', { class: 'adm-return-box__t', id: 'mf-missing-h', tabindex: -1 }, MF_ASK_TEXT.missing(m.items.length + m.more)),
      // 상자 안내 · 칸 이름표는 칸마다 실제 필수 여부(글 만들기 화면 · 검사와 같은 규칙)로 — 설명회 장소 · 대상은 (선택)(PR #321 채점 D1)
      h('p', { class: 'adm-help', 'data-mf-missing-help': missingKind(m.items) }, { required: MF_FIX_TEXT.missingHelp, optional: MF_FIX_TEXT.missingHelpOptional, mixed: MF_FIX_TEXT.missingHelpMixed }[missingKind(m.items)]),
    );
    // 자판(Tab)으로 단추에 오면 고정 줄 위로 굴린다. 손 · 마우스로 누를 때는 굴리지 않는다(누르는 자리가 밀리지 않게)
    box.addEventListener('focusin', (e) => {
      if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) revealAbove(e.target);
    });
    if (st.missingLeft) box.append(h('p', { class: 'adm-mf-warn', 'data-mf-missing-left': '' }, MF_NL_TEXT.askLeft));
    for (const f of m.items) {
      const id = uid('mfm');
      const help = f.hint ?? INPUT_HELP[f.input];
      const input = h('input', { id, class: 'adm-input', type: INPUT_TYPE[f.input], 'data-mf-missing-field': f.key, ...(help ? { 'aria-describedby': `${id}-h` } : {}) });
      input.value = st.missingValues[f.key] ?? '';
      input.addEventListener('input', () => {
        st.missingValues[f.key] = input.value;
      });
      box.append(
        h(
          'div',
          { class: 'adm-field' },
          // 칸마다 글 만들기 화면 · 검사와 같은 필수 여부(최종 걸어 보기 1222 G2 · PR #321 채점 D1)
          h('label', { for: id }, f.label, h('span', { class: 'adm-req', 'data-mf-missing-req': f.required ? 'required' : 'optional' }, f.required ? ' (필수)' : ' (선택)')),
          input,
          help ? h('p', { class: 'adm-help', id: `${id}-h` }, help) : null,
          f.input === 'days' ? daysError(input, f.key) : null,
        ),
      );
    }
    if (m.more) box.append(h('p', { class: 'adm-help', 'data-mf-missing-more': String(m.more) }, MF_ASK_TEXT.more(m.more)));
    box.append(
      h(
        'div',
        { class: 'adm-form__actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn adm-btn--primary',
            'data-mf-missing-put': '',
            onclick: putMissing,
          },
          MF_FIX_TEXT.missingPut,
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn',
            'data-mf-missing-later': '',
            onclick: () => {
              st.missing = 'done';
              redrawTo('[data-mf-title]');
            },
          },
          MF_ASK_TEXT.later,
        ),
      ),
    );
    return box;
  }

  /** 검사에 걸려 뺀 문장(#166 dropped): 고쳐 쓴 뒤 [고쳐 넣기] — 이 화면에서 같은 문장 검사 · 말투를 다시(AI 0번) */
  function fixBox(): HTMLElement | null {
    const d = st.done;
    const base = named();
    if (!d || !base || !d.passed || !d.dropped.length) return null;
    const open = d.dropped.map((x, j) => ({ x, j })).filter(({ x }) => !x.hidden && fixField(x.where));
    const hidden = d.dropped.filter((x) => x.hidden).length;
    const placed = withFixes(base, st.fixed).placed;
    const box = h(
      'section',
      { class: 'adm-section', 'aria-labelledby': 'mf-fix-h', 'data-mf-dropped': String(d.dropped.length) },
      h('h3', { class: 'adm-h2', id: 'mf-fix-h' }, MF_FIX_TEXT.title(d.dropped.length)),
    );
    if (open.length) box.append(h('p', { class: 'adm-help' }, MF_FIX_TEXT.help));
    for (const { x: item, j } of open) {
      const label = whereLabel(item.where);
      if (placed.has(item.where)) {
        box.append(
          h(
            'div',
            { class: 'adm-field', 'data-mf-fix-item': String(j) },
            h('p', { class: 'adm-help', tabindex: -1, 'data-mf-fixed': String(j) }, `${label}: ${MF_FIX_TEXT.putDone}`),
            h(
              'p',
              {},
              h(
                'button',
                {
                  type: 'button',
                  class: 'adm-btn adm-btn--small',
                  'data-mf-fix-out': String(j),
                  'aria-label': `${label}: ${MF_FIX_TEXT.putOut}`,
                  onclick: () => {
                    // 되돌리기: 글에서 빼고 고치던 글은 그대로 칸에 둔다
                    st.fixDraft[item.where] = st.fixed.get(item.where) ?? st.fixDraft[item.where] ?? item.text;
                    st.fixed.delete(item.where);
                    st.say = `${label}: ${MF_FIX_TEXT.putOutDone}`;
                    redrawTo(`[data-mf-fix-text="${j}"]`);
                  },
                },
                MF_FIX_TEXT.putOut,
              ),
            ),
          ),
        );
        continue;
      }
      const id = uid('mffix');
      const err = st.fixError[item.where] ?? '';
      const area = h('textarea', {
        id,
        class: 'adm-input adm-textarea',
        rows: 3,
        'aria-describedby': `${id}-why${err ? ` ${id}-err` : ''}`,
        'aria-invalid': err ? 'true' : undefined,
        'data-mf-fix-text': String(j),
      });
      area.value = st.fixDraft[item.where] ?? item.text;
      area.addEventListener('input', () => {
        st.fixDraft[item.where] = area.value;
      });
      box.append(
        h(
          'div',
          { class: 'adm-field', 'data-mf-fix-item': String(j) },
          h('label', { for: id }, label, h('span', { class: 'adm-req' }, ' (선택)')),
          h('p', { class: 'adm-help', id: `${id}-why` }, `걸린 까닭: ${item.why || item.rule}`),
          area,
          err ? h('p', { class: 'adm-field__error', id: `${id}-err`, 'data-mf-fix-error': String(j) }, err) : null,
          h(
            'p',
            {},
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn adm-btn--small',
                'data-mf-fix': String(j),
                'data-mf-busy': '',
                onclick: async (e: Event) => {
                  const text = (st.fixDraft[item.where] ?? item.text).replace(/\s+/g, ' ').trim();
                  // 학교 이름 목록: 서버와 같은 줄을 처음 누를 때 읽는다. 못 읽으면 막고 다음 누름에 다시 읽는다
                  if (st.schools === null && text) {
                    const btn = e.currentTarget as HTMLButtonElement | null;
                    if (btn) btn.disabled = true;
                    st.schools = await readSchoolNames(ctx.supabase).catch(() => null);
                    if (btn) btn.disabled = false;
                  }
                  const why = fixBlock(text, item.where, { sent: st.sent, answers: st.answers, schools: st.schools });
                  if (!why) {
                    st.fixed.set(item.where, text);
                    if (!withFixes(base, st.fixed).placed.has(item.where)) {
                      st.fixed.delete(item.where);
                      st.fixError[item.where] = MF_FIX_TEXT.noPlace;
                    } else delete st.fixError[item.where];
                  } else st.fixError[item.where] = why;
                  const ok = !st.fixError[item.where];
                  st.say = ok ? `${label}: ${MF_FIX_TEXT.putDone}` : st.fixError[item.where];
                  redrawTo(ok ? `[data-mf-fixed="${j}"]` : `[data-mf-fix-text="${j}"]`);
                },
              },
              MF_FIX_TEXT.put,
            ),
          ),
        ),
      );
    }
    if (hidden) box.append(h('p', { class: 'adm-help', 'data-mf-dropped-hidden': String(hidden) }, MF_FIX_TEXT.hidden(hidden)));
    return box;
  }

  /** 한도를 넘어 글에 넣지 않은 표 · 표 줄(#166 extra): [글에 넣기] · [넣은 것 빼기]. 반은 40개 상한이라 넣지 않고 알림만 */
  function extraBox(): HTMLElement | null {
    const d = st.done;
    if (!d || !st.x) return null;
    const e = d.extra;
    const rows = e.rows.map((r, i) => ({ r, i })).filter(({ r }) => Boolean(st.x?.tables[r.table]));
    if (!rows.length && !e.tables.length && !e.classes.length) return null;
    const toggle = (key: string, label: string) => {
      const on = st.extraOn.has(key);
      return h(
        'button',
        {
          type: 'button',
          class: 'adm-btn adm-btn--small',
          'aria-pressed': String(on),
          'aria-label': `${label}: ${on ? MF_FIX_TEXT.extraOut : MF_FIX_TEXT.extraPut}`,
          'data-mf-extra': key,
          onclick: () => {
            if (on) st.extraOn.delete(key);
            else st.extraOn.add(key);
            st.say = `${label}: ${on ? MF_FIX_TEXT.extraOut : MF_FIX_TEXT.extraPut}`;
            redrawTo(`[data-mf-extra="${key}"]`);
          },
        },
        on ? MF_FIX_TEXT.extraOut : MF_FIX_TEXT.extraPut,
      );
    };
    const items = [
      ...rows.map(({ r, i }) => {
        const label = MF_FIX_TEXT.extraRows(r.table, r.rows.length);
        return h('li', { class: 'adm-form__actions' }, h('span', {}, label), toggle(`r.${i}`, label));
      }),
      ...e.tables.map((t, i) => {
        const label = `${MF_FIX_TEXT.extraTable(i + 1, t.caption.trim())} · ${t.rows.length}줄`;
        return h('li', { class: 'adm-form__actions' }, h('span', {}, label), toggle(`t.${i}`, label));
      }),
    ];
    return h(
      'section',
      { class: 'adm-section', 'aria-labelledby': 'mf-extra-h', 'data-mf-extra-box': '' },
      h('h3', { class: 'adm-h2', id: 'mf-extra-h' }, MF_FIX_TEXT.extraTitle),
      items.length ? h('ul', { class: 'adm-check-hits' }, items) : null,
      e.classes.length ? h('p', { class: 'adm-help', 'data-mf-extra-classes': String(e.classes.length) }, MF_FIX_TEXT.extraClasses(e.classes.length)) : null,
    );
  }

  /** 소식지 칸: 달 · 주요 일정 · 소식 카드(make-from-nl.ts — AI 문장은 쓰지 않음). 노란 칸은 [맞음] */
  function nlSection(x: MfExtracted): HTMLElement[] {
    const pm = pickMonth(x, st.sent);
    const month = nlMonthOf(x);
    const nl = nlFromExtract(x, month, st.sent);
    const id = uid('mfnl');
    const monthInput = h('input', { id, class: 'adm-input', type: 'month', value: month, 'aria-describedby': `${id}-h`, 'data-mf-nl-month': '' });
    monthInput.addEventListener('change', () => setNlMonth(monthInput.value));
    const off = nlMonthOff(x);
    const ok = (key: string, why: string) =>
      st.confirmed.has(key)
        ? null
        : h(
            'div',
            { class: 'adm-memo-mark adm-memo-mark--guess', 'data-memo-mark': 'guess', 'data-mf-yellow': key },
            h('p', { class: 'adm-memo-mark__t' }, why),
            h(
              'div',
              { class: 'adm-memo-mark__acts' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'adm-btn adm-btn--small adm-btn--primary',
                  'data-mf-ok': key,
                  'aria-label': `${fieldLabel(key)}: ${MF_TEXT.ok}`,
                  onclick: () => {
                    st.confirmed.add(key);
                    redrawCheck(key);
                  },
                },
                MF_TEXT.ok,
              ),
            ),
          );
    const yellowOf = (prefix: string) => nl.yellow.filter((k) => k.startsWith(prefix));
    const kindWhy = (k: string) => {
      const kind = nl.data.events[Number(k.split('.')[2])]?.kind;
      return kind && kind !== 'event' ? MF_NL_TEXT.kindCheck(NL_KINDS[kind as keyof typeof NL_KINDS]) : MF_NL_TEXT.kindGuess;
    };
    const whyOf = (k: string) => (k.endsWith('.start') ? MF_FIX_TEXT.nlStart : k.endsWith('.title') ? MF_FIX_TEXT.nlTitle : k.endsWith('.kind') ? kindWhy(k) : MF_FIX_TEXT.nlCard);
    const out: HTMLElement[] = [
      h('p', { class: 'adm-help', 'data-mf-nl-note': '' }, MF_TEXT.nlNote),
      h(
        'div',
        { class: 'adm-field' },
        h('label', { for: id }, MF_FIX_TEXT.nlMonth, h('span', { class: 'adm-req' }, ' (필수)')),
        monthInput,
        h('p', { class: 'adm-help', id: `${id}-h`, 'data-mf-nl-month-help': month ? 'ok' : pm.choices.length ? 'pick' : 'none' }, month ? (pm.said && month === pm.month ? MF_NL_TEXT.saidMonth(pm.said) : '') : monthAsk(pm)),
      ),
      ...(off
        ? [
            h(
              'div',
              { class: 'adm-return-box', role: 'group', 'aria-labelledby': 'mf-month-off-h', 'data-mf-nl-month-off': off.month },
              h('p', { class: 'adm-return-box__t', id: 'mf-month-off-h', tabindex: -1 }, MISMATCH_TEXT.ask(off, month)),
              h('p', { class: 'adm-help' }, MF_NL_TEXT.offHelp),
              h(
                'div',
                { class: 'adm-form__actions' },
                h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-mf-nl-month-change': '', onclick: () => setNlMonth(off.month) }, MISMATCH_TEXT.change(off, month)),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'adm-btn',
                    'data-mf-nl-month-keep': '',
                    onclick: () => {
                      st.nlKept = `${month}|${off.month}`;
                      redrawTo('[data-mf-nl-month]');
                    },
                  },
                  MISMATCH_TEXT.keep(off, month),
                ),
              ),
            ),
          ]
        : []),
    ];
    if (month && !nl.holidaysKnown) out.push(h('p', { class: 'adm-help', 'data-mf-nl-holiday': '' }, MF_FIX_TEXT.nlHoliday));
    // 묻지 않고 넣은 것은 넣었다고 알린다(PR 401 채점). 비워 둔 공휴일은 다음 화면이 묻는다
    if (nl.rest.length) out.push(h('p', { class: 'adm-help', 'data-mf-nl-rest': 'set' }, MF_NL_TEXT.restSet(nl.rest.join(', '))));
    const restOpen = nl.data.holidays.filter((d) => d.open === null).map((d) => d.name);
    if (restOpen.length) out.push(h('p', { class: 'adm-help', 'data-mf-nl-rest': 'ask' }, MF_NL_TEXT.restAsk(restOpen.join(', '))));
    out.push(
      h('h4', { class: 'adm-mf-sub' }, MF_FIX_TEXT.nlEvents(nl.data.events.length)),
      h(
        'div',
        { class: 'adm-mf-fields' },
        nl.data.events.map((ev, i) => {
          const yellow = yellowOf(`nl.e.${i}.`).filter((k) => !st.confirmed.has(k));
          return h(
            'div',
            { class: 'adm-mf-field', 'data-mf-nl-event': String(i), 'data-memo-state': yellow.length ? 'guess' : 'ok' },
            h('p', { class: 'adm-mf-field__l' }, `${ev.start}${ev.end ? ` ~ ${ev.end}` : ''} · ${NL_KINDS[ev.kind as keyof typeof NL_KINDS] ?? ev.kind}`),
            h('p', { class: 'adm-mf-field__v' }, ev.title || '—'),
            // 내용이 빈 일정은 다음 화면 [다음]에서 막힌다 — 여기서 미리 알린다(최종 걸어 보기 1222 G6)
            ev.title ? null : h('p', { class: 'adm-mf-warn', 'data-mf-nl-empty': String(i) }, MF_NL_TEXT.emptyTitle),
            ...yellow.map((k) => ok(k, whyOf(k))),
          );
        }),
      ),
      h('h4', { class: 'adm-mf-sub' }, MF_FIX_TEXT.nlCards(nl.data.cards.length)),
      h(
        'div',
        { class: 'adm-mf-fields' },
        nl.data.cards.map((c, i) => {
          const yellow = yellowOf(`nl.c.${i}`).filter((k) => !st.confirmed.has(k));
          return h(
            'div',
            { class: 'adm-mf-field', 'data-mf-nl-card': String(i), 'data-memo-state': yellow.length ? 'guess' : 'ok' },
            h('p', { class: 'adm-mf-field__l' }, MF_TEXT.tables),
            h('p', { class: 'adm-mf-field__v' }, c.title || '—'),
            ...yellow.map((k) => ok(k, whyOf(k))),
          );
        }),
      ),
    );
    if (nl.left.length)
      out.push(
        h(
          'details',
          { class: 'adm-fold', 'data-mf-nl-left': String(nl.left.length) },
          h('summary', {}, MF_FIX_TEXT.nlLeft(nl.left.length)),
          h('div', { class: 'adm-fold__body' }, h('ul', { class: 'adm-check-hits' }, nl.left.map((t) => h('li', {}, t)))),
        ),
      );
    return out;
  }

  function drawCheck(): void {
    const d = st.done;
    const x = cur();
    if (!d || !x) return go('input');
    // [이어서 글 만들기]로 막힌 뒤 이름 물음에 다 답했거나 노란 칸을 다 확인했으면(소식지는 달을 고르면) 맨 아래 남은 오류 글을 지운다.
    // 아직 남았으면 노란 칸 수만 지금 값으로
    if (st.blockedBy && st.error) {
      const r = blockAfter(st.blockedBy, { names: namesOpen(st.names, st.answers), pending: pending().length, month: Boolean(nlMonthOf(x)) && !nlMonthOff(x) });
      if (r.clear) {
        st.error = '';
        st.blockedBy = null;
      } else if (r.pending !== null) st.error = MF_TEXT.pending(r.pending);
    }
    const scope = h('div', {
      'data-mf-stage': 'check',
      'data-mf-template': st.template,
    });
    const madeText = composeText(x, d.passed);
    // 개강반: 개설 반 칸으로 넘길 반 표는 본문 표에서 뺀다(방문자 글에 같은 반이 두 번 보이지 않게 — 넘길 때와 같은 판단)
    const cardOut = st.template === 'class_open' ? withoutClassTables(x, classRows(x).map((r) => r.name)) : { x, removed: 0 };
    scope.append(
      h('h2', { class: 'adm-h2', tabindex: -1, 'data-mf-title': '' }, `③ ${MF_TEXT.checkTitle}`),
      h(
        'p',
        { class: 'adm-status-line' },
        h('span', { class: 'adm-badge' }, templateLabel(st.template)),
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn adm-btn--small',
            'data-mf-rekind': '',
            onclick: () => go('kind'),
          },
          '종류 바꾸기',
        ),
      ),
      h('p', { class: 'adm-help' }, MF_TEXT.checkHelp),
      ...picsNote(),
    );
    const gate = gateNote();
    if (gate) scope.append(gate);
    // 소식지는 글 만들기에 사진 칸이 없다 — 사진 후보를 쓰지 않는다는 것을 미리 한 줄로(① 안내와 맞게)
    if (st.names.length) scope.append(namesBox());
    // 빠진 필수 칸(틀마다 한 번)
    if (st.missing === 'none') st.missing = asksOf(x).items.length ? 'open' : 'done';
    const miss = st.missing === 'open' ? missingBox(x) : null;
    if (miss) scope.append(miss);
    const okBox = okAllBox();
    if (okBox) scope.append(okBox);
    if (!d.passed) {
      scope.append(
        h(
          'div',
          {
            class: 'adm-return-box',
            role: 'note',
            'data-mf-rejected': String(d.hits.length),
          },
          h('p', { class: 'adm-return-box__t' }, MF_TEXT.rejected),
          d.hits.length
            ? h(
                'ul',
                { class: 'adm-check-hits' },
                d.hits.map((x2) => h('li', {}, x2.why || x2.rule)),
              )
            : null,
        ),
      );
    }
    if (d.warns.length) {
      scope.append(
        h(
          'div',
          {
            class: 'adm-return-box',
            role: 'note',
            'data-mf-warns': String(d.warns.length),
          },
          h('p', { class: 'adm-return-box__t' }, `${MF_TEXT.warnTitle}: 자료에 다른 기관 이름이 있습니다. 우리 센터 글에 다른 학원 이름을 쓰지 않습니다.`),
          h(
            'ul',
            { class: 'adm-check-hits' },
            [...new Set(d.warns.map((w) => w.match))].map((m) => h('li', {}, m)),
          ),
        ),
      );
    }

    // 칸: 학급개설안내는 반 칸, 설명회는 일정 칸, 모든 틀에 일정(날짜 목록 → 본문 표)
    const facts = h(
      'section',
      {
        class: 'adm-section',
        'aria-labelledby': 'mf-facts-h',
        'data-mf-facts': '',
      },
      h('h3', { class: 'adm-h2', id: 'mf-facts-h' }, '칸'),
    );
    let any = false;
    if (st.template === 'class_open' && x.facts.classes.length) {
      any = true;
      facts.append(...classBlocks(x));
    }
    // 프로그램이 반 표에서 읽은 반의 안내(넘침 · 못 읽은 줄 · 못 읽은 표 — 무엇을 하면 되는지까지)
    if (st.template === 'class_open' && st.classNotes.length) {
      facts.append(h('ul', { class: 'adm-help', 'data-mf-class-notes': String(st.classNotes.length) }, st.classNotes.map((n) => h('li', {}, n))));
    }
    if (st.template === 'event_notice' && x.facts.event) {
      any = true;
      const ev = x.facts.event;
      facts.append(
        h('h4', { class: 'adm-mf-sub' }, MF_TEXT.event),
        h(
          'div',
          { class: 'adm-mf-fields' },
          EVENT_KEYS.map((k) => fieldRow(`ev.${k}`, ev[k])),
        ),
      );
    }
    // 일반 공지: 글 맨 위 알림 상자로 넣을 칸(알림 종류 · 날짜 · 시각 · 장소 · 대상 · 할 일)
    if (st.template === 'general_notice') {
      const box = generalFacts(x, readText());
      const ev = x.facts.event;
      // 알림 종류: 되묻기 답이 있으면 그것, 없으면 자료 낱말로 고른 값(글 만들기 화면에서 고칠 수 있음), 둘 다 없으면 빈 칸
      const kindField: MfField = x.facts.notice_kind ?? { value: box?.kind ? String(box.kind) : '', quote: '', status: box?.kind ? 'ok' : 'empty', guess: [], problem: null };
      any = true;
      const todos = (box?.todos as string[] | undefined) ?? [];
      facts.append(
        h('h4', { class: 'adm-mf-sub', 'data-mf-general-box': box ? Object.keys(box).join(' ') : '' }, `${GENERAL_BOX_TITLE} — 글 맨 위에 넣습니다`),
        h(
          'div',
          { class: 'adm-mf-fields' },
          fieldRow('gn', kindField),
          ev ? GENERAL_EV_KEYS.map((k) => fieldRow(`ev.${k}`, ev[k])) : [],
        ),
      );
      if (todos.length) facts.append(h('ul', { class: 'adm-help', 'data-mf-general-todos': String(todos.length) }, todos.map((t) => h('li', {}, `할 일: ${t}`))));
    }
    // 통합 입시정보: 그 화면 칸으로 넣을 값(분류 · 어떤 내용 · 일정 · 요점). 학교 칸은 비워 둔다
    if (st.template === MF_ADMISSION) {
      any = true;
      const a = admissionFrom(x, readText(), st.done?.passed ?? false);
      const f = (key: string, v: string): MfField => fieldAt(x, key) ?? { value: v, quote: '', status: v ? 'ok' : 'empty', guess: [], problem: null };
      facts.append(
        h('h4', { class: 'adm-mf-sub', 'data-mf-admission': '' }, '입시정보 칸 — 글 만들기 주요 정보에 넣습니다'),
        h('div', { class: 'adm-mf-fields' }, fieldRow('ad.category', f('ad.category', a.category)), fieldRow('ad.topic', f('ad.topic', a.templateData.topic))),
      );
      const lines = [...a.templateData.schedules.map((s) => `일정: ${s.label} ${s.start_date}${s.end_date ? ` ~ ${s.end_date}` : ''}`), ...a.templateData.points.map((p) => `요점: ${p}`)];
      if (lines.length) facts.append(h('ul', { class: 'adm-help', 'data-mf-admission-lines': String(lines.length) }, lines.map((l) => h('li', {}, l))));
    }
    if (st.template === 'newsletter') {
      any = true;
      facts.append(...nlSection(x));
    }
    if (x.facts.dates.length && st.template !== 'newsletter') {
      any = true;
      facts.append(
        h('h4', { class: 'adm-mf-sub' }, `${MF_TEXT.dates} — 본문 표로 넣습니다`),
        h(
          'div',
          { class: 'adm-mf-fields' },
          x.facts.dates.flatMap((d, i) => [
            fieldRow(`d.${i}.date`, fieldAt(x, `d.${i}.date`)!),
            // 범위 일정의 끝 날짜(서버 rangeEnd — 실제 시험 12-23 F6). 빈 칸이면 줄을 그리지 않는다
            ...(d.end_date && d.end_date.status !== 'empty' ? [fieldRow(`d.${i}.end_date`, d.end_date)] : []),
            fieldRow(`d.${i}.label`, fieldAt(x, `d.${i}.label`)!),
          ]),
        ),
      );
    }
    if (!any) facts.append(h('p', { class: 'adm-help', 'data-mf-nofacts': '' }, '이 틀에 넣을 칸 값이 자료에 없습니다. 다음 걸음에서 필요한 칸을 직접 넣어 주세요.'));
    // 다른 틀에 맞는 칸이 있었으면 알린다(반 칸을 일반 공지로 만들 때 등 — 칸 값은 넣지 않는다)
    const unused = (st.template !== 'class_open' && x.facts.classes.length ? [`반 ${x.facts.classes.length}개`] : []).concat(
      st.template !== 'event_notice' && st.template !== 'general_notice' && x.facts.event ? ['설명회 일정'] : [],
    );
    if (unused.length)
      facts.append(
        h(
          'p',
          { class: 'adm-help', 'data-mf-unused': '' },
          `${unused.join(' · ')} 칸은 ${templateLabel(st.template)} 틀에 칸이 없어 넣지 않습니다. 필요하면 [종류 바꾸기]를 누르세요.`,
        ),
      );
    scope.append(facts);

    // 만든 글(제목 · 요점 · 소제목 · 표)
    const made = h(
      'section',
      {
        class: 'adm-section',
        'aria-labelledby': 'mf-made-h',
        'data-mf-made': '',
      },
      h('h3', { class: 'adm-h2', id: 'mf-made-h' }, MF_TEXT.madeTitle),
    );
    made.append(h('p', { class: 'adm-mf-title', 'data-mf-made-title': '' }, madeText.title || MF_TEXT.noTitle));
    if (d.passed && x.points.length) {
      made.append(
        h('h4', { class: 'adm-mf-sub' }, MF_TEXT.points),
        h(
          'ul',
          { class: 'adm-mf-points' },
          x.points.map((p, i) => h('li', {}, p.text, ' ', ...p.quotes.slice(0, 2).map((q) => whereBtn(q, `요점 ${i + 1}`)))),
        ),
      );
    }
    if (d.passed && x.sections.length) {
      made.append(h('h4', { class: 'adm-mf-sub' }, MF_TEXT.sections));
      x.sections.forEach((s, i) =>
        made.append(
          h(
            'div',
            { class: 'adm-mf-sec' },
            s.heading ? h('p', {}, h('strong', {}, s.heading)) : null,
            ...s.paragraphs.map((p) => h('p', {}, p)),
            ...s.quotes.slice(0, 2).map((q) => whereBtn(q, `소제목 ${i + 1}`)),
          ),
        ),
      );
    }
    if (cardOut.removed) made.append(h('p', { class: 'adm-help', 'data-mf-class-tables': String(cardOut.removed) }, MF_CLASS_TEXT.inCards(cardOut.removed)));
    if (cardOut.x.tables.length) {
      made.append(h('h4', { class: 'adm-mf-sub' }, MF_TEXT.tables));
      cardOut.x.tables.forEach((t, ti) => {
        made.append(
          h(
            'div',
            {
              class: 'adm-mf-table',
              role: 'region',
              tabindex: 0,
              // 표마다 다른 이름(같은 이름의 영역이 여럿이면 화면 읽기에서 구분이 안 됨)
              'aria-label': `${t.caption || MF_TEXT.tables} (${ti + 1})`,
            },
            h(
              'table',
              {},
              t.caption ? h('caption', {}, t.caption) : null,
              h(
                'thead',
                {},
                h(
                  'tr',
                  {},
                  // 비워 둔 머리 칸도 화면 읽기에 이름(칸 n)
                  t.head.map((c, ci) => h('th', { scope: 'col' }, c || h('span', { class: 'sr-only' }, `칸 ${ci + 1}`))),
                ),
              ),
              h(
                'tbody',
                {},
                t.rows.map((r) =>
                  h(
                    'tr',
                    {},
                    t.head.map((_, i) => h('td', {}, r[i] ?? '')),
                  ),
                ),
              ),
            ),
          ),
        );
      });
    }
    // 소식지는 AI 문장을 쓰지 않는다(만든 글 · 뺀 문장 · 넣지 않은 표 대신 소식지 칸)
    if (st.template !== 'newsletter') {
      const all = storyRead() ? curAll() : null;
      const moved = all ? noticeFit(all).moved : 0;
      if (moved) scope.append(h('p', { class: 'adm-mf-warn', role: 'status', 'data-mf-story-tone': String(moved) }, MF_CHECK_TEXT.storyTone(moved)));
      scope.append(made);
      const fix = fixBox();
      if (fix) scope.append(fix);
      const extra = extraBox();
      if (extra) scope.append(extra);
    }

    // 글에 넣지 않은 것 · 비워 둔 곳
    scope.append(
      x.omitted.length
        ? h(
            'details',
            { class: 'adm-fold', 'data-mf-omitted': String(x.omitted.length) },
            h('summary', {}, MF_TEXT.omittedTitle(x.omitted.length)),
            h(
              'div',
              { class: 'adm-fold__body' },
              h(
                'ul',
                { class: 'adm-check-hits' },
                x.omitted.map((o) => h('li', {}, o)),
              ),
            ),
          )
        : h('p', { class: 'adm-help', 'data-mf-omitted': '0' }, MF_TEXT.omittedNone),
    );
    // 이름 아님으로 답해 다시 넣은 자리는 "비워 둔 곳"에서 뺀다
    const back = st.x ? restoredWheres(st.x, d.name_suspects, st.answers, st.cleared) : new Set<string>();
    const blanked = d.blanked.filter((b) => !(b.problem === 'pending_name' && back.has(b.where)));
    if (blanked.length) {
      scope.append(
        h(
          'details',
          { class: 'adm-fold', 'data-mf-blanked': String(blanked.length) },
          h('summary', {}, MF_TEXT.blankedTitle(blanked.length)),
          h(
            'div',
            { class: 'adm-fold__body' },
            h(
              'ul',
              { class: 'adm-check-hits' },
              blanked.map((b) => h('li', {}, `${whereLabel(b.where)} — ${problemText(b.problem)}`)),
            ),
          ),
        ),
      );
    }

    // 자료 원문(가린 뒤) — "자료의 어디서" 단추가 이 상자 안 그 자리로
    view = sourceView(
      {
        v: 1,
        source: st.source,
        ...(st.file ? { file: st.file } : {}),
        text: st.sent,
        run_id: d.run_id,
        facts: extractFacts(x, st.template, d.passed),
        omitted: x.omitted,
      },
      { compact: true, headingLevel: 'h3' },
    );
    scope.append(view.el);

    const left = pending();
    scope.append(
      h(
        'div',
        { class: 'adm-post-notes', 'data-post-notes': '' },
        h('p', { class: 'adm-help', 'data-mf-pending': String(left.length) }, left.length ? MF_TEXT.pending(left.length) : '노란 칸을 모두 확인했습니다.'),
        h('p', { class: 'adm-help' }, MF_TEXT.directHelp),
        // 아래 고정 줄은 두 단추만(360px 에서 글자가 꺾이지 않게) — [처음부터 다시]는 바로 위에
        h('p', {}, h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-mf-restart': '', onclick: restart }, MF_TEXT.restart)),
        errorLine(),
      ),
      h(
        'div',
        { class: 'adm-post-actions', 'data-post-actions': '' },
        h(
          'div',
          { class: 'adm-form__actions', 'data-count': '2' },
          // 다른 관리자 화면처럼 [보조(왼쪽)] [주 단추(오른쪽)]
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn',
              'data-mf-to-direct': '',
              onclick: () => void handoff('direct'),
            },
            MF_TEXT.direct,
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn adm-btn--primary',
              'data-mf-next': '',
              onclick: () => void handoff('next'),
            },
            MF_TEXT.next,
          ),
        ),
      ),
    );
    root.append(scope);
    // 이름 물음이 답을 기다리는 동안 [다음]은 옅게 · 막고 까닭을 물음 안내로(../ask-hold.ts — 글 만들기 [다음]과 같음). 답하면 namesBox 가 다시 그린다
    applyHold(scope, holdOf(waitingAsk(scope)), scope.querySelector<HTMLButtonElement>('[data-mf-next]'));
  }

  /** 넘길 사진 후보: 넣은 사진 · 캡처 + 문서 속 그림, 넣은 차례 · 문서 안 차례 그대로, 모두 합쳐 상한까지(화면 메모리로만) */
  function candidates(): File[] {
    return candidateList().map((x) => x.file);
  }
  /**
   * 사진 후보와 그림 갈래(원장님 요구 2026-12-22 — 글자 중심 그림은 글로): 넣은 사진 · 문서 속 그림 차례 그대로.
   * 갈래는 읽은 응답(image_kinds)과 얼굴 자동 찾기(문서 그림)에서 — 모르면 null(가리기 창에서 묻는다).
   */
  function candidateList(): { file: File; kind: MfImageKind | null }[] {
    const kinds = st.done?.image_kinds;
    return st.items
      .flatMap((c) =>
        c.kind === 'image'
          ? [{ file: c.file, kind: fileKind(st, kinds, c.id) }]
          : (c.pics?.images ?? []).map((p, i) => ({ file: new File([p.bytes as BlobPart], docImageName(c.name, i + 1, p.type), { type: p.type }), kind: fileKind(st, kinds, `${c.id}#${i}`) })),
      )
      .slice(0, DOC_IMAGE_LIMITS.count);
  }

  /**
   * 읽은 뒤 글 만들기로 넘길 자료 글: 보낸 글(가린 뒤) + 이 기기에서 뽑은 PDF 글자(가림). PDF 는 파일째 보내므로 보낸 글에 없다 —
   * 문서와 함께 넣으면 PDF 내용이 말없이 빠졌다(글 종류 × 자료 표 2026-12-25). 이 기기에서 다 읽지 못한 PDF 가 섞였으면 AI 가 정리한 글을 덧붙인다.
   */
  function readText(): string {
    const src = sourceText();
    return [src, src && pdfsForAi(st.items).length ? passSource(curAll(), '', st.done?.passed ?? false) : ''].filter(Boolean).join('\n\n');
  }
  /** 자료에 적힌 글자만(AI 가 정리한 글 없이) */
  function sourceText(): string {
    const pdfs = st.items.filter((c) => c.kind === 'pdf' && c.text).map((c) => c.text ?? '');
    const local = pdfs.length ? maskForBody(pdfs.join('\n\n').slice(0, MF_LIMITS.docxWide), st.answers, peopleWords(st.items).out, () => '[이름]').text : '';
    return [st.sent, local].map((s) => s.trim()).filter(Boolean).join('\n\n');
  }
  /** 사진 글 · 일반 공지의 [AI 에게 전할 말]로 넘길 글과 그 바탕 */
  const lookParts = () => passParts(curAll(), sourceText(), { passed: st.done?.passed ?? false, pdf: pdfsForAi(st.items).length > 0, max: PASS_MEMO_MAX });

  /**
   * 글 만들기 화면의 코드를 받는다(처음에는 받지 않는다 — 2026-12-27). 자료를 만지기 시작하면 미리 받으므로 거의 바로 끝난다.
   * 넘길 값은 이것이 끝난 뒤에 읽는다: 받는 사이 고친 칸이 빠지지 않게. 받는 동안 다시 누른 것은 무시한다(두 번 넘기지 않게).
   */
  const writePart = latePart(() => import('./write'));
  for (const type of ['pointerdown', 'keydown'] as const) root.addEventListener(type, writePart.warm, { once: true, capture: true });
  let opening = false;
  async function openWrite(): Promise<boolean> {
    if (gone || opening) return false;
    if (writePart.now()) return true;
    opening = true;
    const wait = h('p', { class: 'adm-toast', role: 'status', 'data-mf-opening': '' }, PART_WAIT_TEXT.write);
    document.body.append(wait);
    const got = await writePart.get();
    wait.remove();
    opening = false;
    if (gone || !root.isConnected) return false;
    if (!got) showError(PART_WAIT_TEXT.writeFailed);
    return got !== null;
  }

  /** 쓰던 글 만들기 새 글이 이 기기에 있으면 먼저 묻는다(글 만들기 화면이 그 보관본을 덮는다). 취소면 false */
  function keepAsk(): boolean {
    const kept = loadDraft(writeKey(ctx.admin.id));
    return !(kept && (kept.template || kept.fields.title || kept.fields.body) && !window.confirm(MF_TEXT.draftAsk));
  }

  /** 넣은 자료에서 이름으로 정해진 낱말(답했거나 답하지 않아 가린 것) — 글 만들기의 자동 검사가 다시 나오면 막는다 */
  const knownNames = (): string[] => [...new Set([...st.answers.names, ...maskForBody(directText(st), st.answers, peopleWords(st.items).out).words])];

  /** 글 만들기 화면으로 바꾼다(주소는 들어온 목록을 따른다). openWrite 가 참을 준 뒤에만 부른다 */
  async function mountWriteHere(href: string, h0: WriteHandoff): Promise<void> {
    const write = writePart.now();
    if (!write) return;
    gone = true;
    history.replaceState(null, '', href);
    document.title = document.title.replace(MF_TEXT.title, '글 만들기');
    announcer.remove();
    root.replaceChildren();
    await write.mountWriteFrom(root, ctx, h0);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  /**
   * 수업 살펴보기 · 학습노트 · 센터 이모저모(원장님 요구 2026-12-22 — B1): 관문 대신 그 글 만들기 화면으로 넘긴다.
   * 글자 → [AI 에게 전할 말](읽은 뒤: 보낸 자료 글, 없으면 AI 가 정리한 글 / 읽기 전: 메모 · 문서 글자를 가린 뒤), 상한을 넘으면 잘랐다고 알림.
   * 사진 · 문서 속 그림 → 사진 후보(고른 장만 장마다 얼굴 가리기 — write.ts docPhotoBox · photos.addFiles mask). 필수 한 줄은 그 화면이 묻는다.
   */
  async function passLook(t: MfGated, after: boolean): Promise<void> {
    // 읽기 전 길: 고른 파일이 아직 읽히거나 바뀌는 중이면 넘기지 않는다(말없이 빠지지 않게)
    if (!after && (st.working.length || peopleOpen(st.items) >= 0)) return;
    if (!(await openWrite()) || (!after && (st.working.length || peopleOpen(st.items) >= 0)) || !keepAsk()) return;
    let src = '';
    let over = 0;
    if (!after) {
      const j = carryTexts(st.items, st.memo);
      // 물음은 관문 단추가 먼저 보였다(make-from-input.ts askDirect) — 답하지 않은 낱말은 가린다
      over = Math.max(0, j.length - MF_LIMITS.docxWide);
      src = j ? maskForBody(j.slice(0, MF_LIMITS.docxWide).trim(), st.answers, peopleWords(st.items).out, () => '[이름]').text : '';
    }
    const memo = after ? lookParts() : passParts(null, src, { passed: true, pdf: false, max: PASS_MEMO_MAX, over });
    const unread = after ? [] : unreadPdfs(st.items).map((c) => c.name);
    const docImages = candidates();
    const docKinds = candidateList().map((x) => x.kind);
    // 필수 한 줄(최종 걸어 보기 1222 E3): 수업 살펴보기 "어떤 수업"은 자료에서 채우고, 못 채우면 · 학습노트 "좋은 점"은 직접 넣으라고 한 번 알린다
    // 읽은 뒤(② 길)는 AI 가 정리한 글이 아니라 보낸 자료 글(st.sent)에서만 — 사진만 넣었으면 비우고 알린다(PR #321 채점 D2)
    const lesson = t === 'class_look' ? lessonFrom(after ? sourceText() : src) : '';
    const need = t === 'class_look' ? (lesson ? PASS_TEXT.lessonFilled : PASS_TEXT.lessonAsk) : t === 'study_note' ? PASS_TEXT.strengthAsk : '';
    await mountWriteHere('/admin/write/?from=story', {
      template: t === MF_DAILY ? MISC : t,
      center_id: centerId,
      title: '',
      summary: '',
      body: '',
      templateData: lesson ? { lesson } : null,
      event: null,
      step: 'info',
      extract: null,
      used: null,
      docImages,
      docKinds,
      memo: memo.text,
      names: knownNames(),
      note: [PASS_TEXT.note(docImages.length, memo.from), ...memo.notes, ...(after ? [st.pdfNote, st.picsUnread === 'left' ? PICTURE_SEND_TEXT.left(st.picsSkipped, st.picsOver) : ''] : []), unread.length ? PDF_TEXT_WORDS.notPassed(unread) : '', ...pdfGaps(st.items, after), need].filter(Boolean).join(' '),
    });
  }

  /**
   * [직접 쓰기](AI 꺼짐 걷기 2026-12-25): AI 가 읽지 못해도(꺼짐 · 하루 상한 · 오류 · 늦음) 이 기기에서 읽은 글자를 칸으로 가져간다(../make-from-direct.ts).
   * 종류를 골랐으면 그 글의 주요 정보로, 모르면 틀 고르기로(글자는 본문에). 사진 · 문서 속 그림은 사진 후보로만 — 얼굴 가리기를 건너뛰는 길 없음.
   */
  async function passDirect(): Promise<void> {
    if (!(await openWrite()) || !keepAsk()) return;
    const docImages = candidates();
    const p = directPass({
      kind: st.kindHint,
      text: directText(st),
      answers: st.answers,
      dropped: peopleWords(st.items).out,
      base: kstDate(),
      photos: docImages.length,
      unread: st.items.filter((c) => (c.kind === 'pdf' && !c.text) || c.kind === 'image').map((c) => c.name),
      gaps: pdfGaps(st.items, false),
    });
    const story = p.template === MF_DAILY || p.template === 'class_look' || p.template === 'study_note';
    await mountWriteHere(story ? '/admin/write/?from=story' : p.template === MF_ADMISSION ? '/admin/write/?from=admission' : writeHref, {
      template: p.template === MF_DAILY ? MISC : p.template,
      center_id: p.template === MF_ADMISSION ? null : centerId,
      title: '',
      summary: '',
      body: p.body,
      templateData: p.templateData,
      ...(p.category ? { category: p.category } : {}),
      event: p.eventKind ? { ...EMPTY_EVENT_FORM, kind: p.eventKind } : null,
      enrolledHint: p.enrolledHint,
      step: p.template ? 'info' : 'pick',
      extract: null,
      used: null,
      docImages,
      docKinds: candidateList().map((x) => x.kind),
      fillMemo: p.fillMemo,
      note: p.note,
      names: p.hiddenNames,
      hidden: { words: p.unanswered, body: p.bodyMarks, memo: p.memoMarks },
      notNames: st.answers.notNames.filter((w) => !st.labels.includes(w)),
    });
  }

  // ── ④ 글 만들기로 넘기기 ──────────────────────────────
  async function handoff(mode: 'next' | 'direct'): Promise<void> {
    if (!(await openWrite())) return;
    const d = st.done;
    const x = cur();
    if (!d || !x) return;
    if (mode === 'next' && st.template === 'newsletter' && !nlMonthOf(x)) {
      // 소식지는 달이 있어야 만든다(posts.newsletter_month)
      showError(monthAsk(pickMonth(x, st.sent)));
      st.blockedBy = 'month';
      root.querySelector<HTMLElement>('[data-mf-nl-month]')?.focus();
      return;
    }
    const off = mode === 'next' && st.template === 'newsletter' ? nlMonthOff(x) : null;
    if (off) {
      // 다른 달 일정은 넘기지 않으므로 달부터 정한다(12월 소식지 · 일정은 모두 2월 — 실제 시험 12-23)
      showError(MISMATCH_TEXT.ask(off, nlMonthOf(x)));
      st.blockedBy = 'month';
      const t = root.querySelector<HTMLElement>('#mf-month-off-h');
      t?.focus({ preventScroll: true });
      t?.scrollIntoView({ block: 'center' });
      return;
    }
    if (mode === 'next') {
      if (namesOpen(st.names, st.answers)) {
        showError(AI_TEXT.outAskFirst);
        st.blockedBy = 'names';
        focusAsk(root, 'output', null);
        return;
      }
      const left = pending();
      if (left.length) {
        // 막은 노란 칸이 접힌 반(또는 [확인할 반]에 없는 반)에 있으면 펼치고 그 칸으로
        const n = classOf(left[0]);
        if (n !== null && x.facts.classes.length >= FOLD_MIN && (!st.open.has(n) || !root.querySelector(`[data-mf-ok="${left[0]}"]`))) {
          st.open.add(n);
          if (!root.querySelector(`[data-mf-class="${n}"]`)) st.filter = 'all';
          const y = window.scrollY;
          draw();
          window.scrollTo({ top: y, behavior: 'instant' });
          announcer.textContent = MF_CHECK_TEXT.opened(MF_TEXT.classN(n + 1));
        }
        showError(MF_TEXT.pending(left.length));
        st.blockedBy = 'pending';
        const el = root.querySelector<HTMLElement>(`[data-mf-ok="${left[0]}"]`);
        el?.scrollIntoView({ block: 'center' });
        el?.focus({ preventScroll: true });
        return;
      }
    }
    // 이 기기에 쓰던 새 글이 있으면 먼저 묻는다(글 만들기 화면이 그 보관본을 덮는다)
    if (!keepAsk()) return;
    const template = mode === 'next' ? st.template : null;
    // 통합 입시정보(B3): 읽은 분류 · 어떤 내용 · 일정 · 요점은 칸으로, 자료 글은 [참고할 글]로 — 글은 그 화면의 AI 가 쓴다(통합 글 — 센터 없음)
    if (template === MF_ADMISSION) {
      const a = admissionFrom(x, sourceText(), d.passed, pdfsForAi(st.items).length > 0);
      await mountWriteHere('/admin/write/?from=admission', {
        template,
        center_id: null,
        title: '',
        summary: '',
        body: '',
        templateData: a.templateData,
        category: a.category,
        reference: a.reference,
        event: null,
        step: 'info',
        extract: null,
        used: null,
        docImages: candidates(),
        docKinds: candidateList().map((x) => x.kind),
        names: knownNames(),
        note: a.note,
      });
      return;
    }
    // 소식지: AI 문장 없이 소식지 자료만(제목 · 요약은 글 만들기 화면이 달 · 일정으로 만든다)
    const nl = template === 'newsletter' ? nlFromExtract(x, nlMonthOf(x), st.sent) : null;
    const rows = template === 'class_open' ? classRows(x) : [];
    // 개강반: 개설 반 칸으로 넘긴 반 표는 본문에 넣지 않는다(반이 아닌 표는 그대로)
    const bodyX = rows.length ? withoutClassTables(x, rows.map((r) => r.name)).x : x;
    const text = nl ? { title: '', summary: '', body: '' } : composeText(bodyX, d.passed, { dates: mode === 'next' });
    const used: AiUsed = {
      run_id: d.run_id,
      run_ids: [d.run_id],
      title: text.title,
      summary: text.summary,
      body: text.body,
      passed: d.passed,
      // 걸린 문장은 넣지 않았다 — 기록에는 규칙 · 이유만(문장 글자는 남기지 않는다)
      hits: d.hits.map((x2) => ({
        rule: x2.rule,
        field: x2.field,
        sentence: '',
        match: '',
        label: x2.why || x2.rule,
      })),
    };
    const faceAnswers = faceAnswersOf(st.faceLog, st.items);
    const extract = {
      v: 1,
      source: st.source,
      ...(st.file ? { file: st.file } : {}),
      text: st.sent,
      run_id: d.run_id,
      facts: extractFacts(x, template, d.passed),
      omitted: x.omitted,
      // 보내기 전에 사람이 보고 넣기로 고른 그림(누가 · 언제 · 어느 그림 — 총괄 결정 12-23 · PR 391). post_sources.input 은 jsonb — DB 칸 그대로
      ...(faceAnswers.length ? { face_answers: faceAnswers } : {}),
    };
    // 일반 공지(최종 걸어 보기 1222 G4): 그 화면의 [AI 로 글 만들기]는 [AI 에게 전할 말]만 읽는다 — 보낸 자료 글(가린 뒤)을 넣어 두어 다시 적지 않게(상한을 넘으면 자르고 알림)
    const deadline = template === 'event_notice' ? eventDeadline(x, readText(), kstDate()) : null;
    const gMemo = template === 'general_notice' ? passParts(x, sourceText(), { passed: d.passed, pdf: pdfsForAi(st.items).length > 0, max: PASS_MEMO_MAX }) : null;
    // 들어온 목록(?from=)을 글 만들기 주소에도 남긴다 — 메뉴 지금 위치 · 틀 고르기 차례 · [← 목록으로]가 그 목록을 따른다(관리자 점검 1218 N2)
    await mountWriteHere(writeHref, {
      template,
      center_id: centerId,
      title: text.title,
      summary: text.summary,
      body: text.body,
      templateData: nl ? nl.data : rows.length ? { classes: rows } : template === 'general_notice' ? generalFacts(x, readText()) : null,
      // 종류(설명회 · 간담회 · 행사)는 자료 글자로 고른다(eventKindFrom — AI 를 부르지 않음)
      event: template === 'event_notice' ? eventForm(x, { ...EMPTY_EVENT_FORM, kind: eventKindFrom(x, readText()) }, deadline) : null,
      deadline,
      enrolledHint: template === 'event_notice' && eventEnrolledHint(x, readText()),
      step: mode === 'next' ? 'info' : 'pick',
      extract,
      used,
      // 사진 후보: 넣은 사진 · 캡처(읽은 그 파일) + 문서 속 그림, 넣은 차례 · 문서 안 차례 그대로, 모두 합쳐 상한까지.
      // 화면 메모리로만 넘긴다(기기 보관본 · 서버에 두지 않음). 고른 것만 글 만들기 사진 칸에서 얼굴 가리기를 거쳐 올린다
      docImages: candidates(),
      docKinds: candidateList().map((x) => x.kind),
      ...(gMemo?.text ? { memo: gMemo.text, ...(gMemo.notes.length ? { note: gMemo.notes.join(' ') } : {}) } : {}),
    });
  }

  draw();
  // 서버 판 확인(탭마다 한 번, AI · 기록 없음) — 기다리는 동안에도 입력 칸은 바로 쓸 수 있다
  void input.probe();
  // AI 스위치(F1): 꺼짐(false)이면 자료 넣기 대신 꺼짐 안내와 [직접 쓰기]만(이미 메모 · 파일을 넣었으면 지우지 않고 맨 위 안내만). 못 읽으면(null) 지금 화면 그대로
  void readAiEnabled(ctx.supabase).then((on) => {
    if (on !== false) return;
    // 읽는 중(busy)이면 표시만 — 응답이 오면 read() 가 꺼짐 화면으로 정리한다(서버 오류로 끝나도)
    if (st.stage === 'input' && !st.busy) input.goOff();
    else st.aiOff = true;
  });
}

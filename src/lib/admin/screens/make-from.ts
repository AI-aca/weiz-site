/**
 * 자료로 만들기(/admin/make-from/) — 계획서 Rw7Kp3Nx9Bq2Lt5 1-5(운영실 걸음) · 1-7(안내 문구 · 되돌리기) · 1-10 W-H.
 *
 *   ① 자료 넣기   [파일 고르기](.docx · .hwp · .hwpx · .pdf · 사진, 10MB) · [사진/캡처] · [메모 붙여넣기].
 *                 .docx 는 doc-extract.ts, .hwp · .hwpx 는 hwp-extract.ts 로 이 기기에서 글자 · 표만 뽑아 글자로 보낸다(파일은 보내지 않음).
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
import type { AdminContext, Mount } from '../boot';
import { h, uid } from '../dom';
import { DOC_ERROR_TEXT, DOC_WARNING_TEXT } from '../doc-extract';
import { HWP_ERROR_TEXT } from '../hwp-extract';
import { runExtract } from '../file-extract';
import { resizeImage } from '../media';
import { AI_TEXT, AI_WAIT_MS, maskMemo, noAnswers, openAsks, setAnswer, type AiUsed, type AskItem, type NameAnswers } from '../ai-write';
import { askBox, focusAsk } from '../ai-ask';
import { loadDraft, writeKey } from '../editor/draft';
import { sourceView, type SourceView } from '../editor/source-view';
import { EMPTY_EVENT_FORM } from '../post-event-input';
import { mountWriteFrom } from './write';
import {
  MF_FAIL,
  MF_GUESS,
  MF_LIMITS,
  MF_TEXT,
  classRows,
  clearField,
  composeText,
  eventForm,
  extractFacts,
  fieldAt,
  fieldLabel,
  kindChoices,
  kindLabel,
  kindToTemplate,
  pickFile,
  problemText,
  readExtractResponse,
  templateLabel,
  whereLabel,
  yellowKeys,
  CLASS_KEYS,
  EVENT_KEYS,
  type MfExtracted,
  type MfField,
  type HangulFormat,
  type MfResult,
  type SourceKind,
} from '../make-from-read';
import type { TemplateCode } from '../../post-template';
import { revealBox, showFieldErrors } from '../field-error';

export const EXTRACT_FUNCTION = 'ai-extract';

type Stage = 'input' | 'kind' | 'check';
type Done = Extract<MfResult, { kind: 'done' }>;

interface Chosen {
  name: string;
  size: number;
  kind: 'docx' | 'hwp' | 'pdf' | 'image';
  file: File;
  /** .docx · 한글에서 뽑은 글자(표 · 제목 표시 포함) */
  text?: string;
  note?: string;
  /** 뽑을 때 빼고 읽은 것(머리글 · 그림 · 잘림 등) */
  warnings?: string[];
  /** 한글 파일 형식(파일 앞머리로 고른 것) */
  format?: HangulFormat;
}

/** 잘림 안내는 뽑은 결과 한 줄에 이미 있다 — 나머지 경고(머리글 · 그림 · 각주 등)만 */
const otherWarnings = (warnings: readonly string[], chars: number) => warnings.filter((w) => w !== DOC_WARNING_TEXT.truncated(MF_LIMITS.docx, chars));

const sizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

/** 파일 → base64(머리 "data:…;base64," 뗀 것) */
function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error ?? new Error('read'));
    r.readAsDataURL(blob);
  });
}

/** 서버 함수 부르기(던지지 않는다 — ai-write.ts callAiWrite 와 같은 나누기) */
async function callExtract(ctx: AdminContext, body: Record<string, unknown>, waitMs = AI_WAIT_MS): Promise<MfResult> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, waitMs);
  try {
    const { data, error } = await ctx.supabase.functions.invoke(EXTRACT_FUNCTION, { body, signal: ctrl.signal });
    if (!error) return readExtractResponse(data, 200);
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      let parsed: unknown = null;
      try {
        parsed = await context.clone().json();
      } catch {
        // JSON 이 아닌 오류 본문: 상태 번호로만 나눈다
      }
      return readExtractResponse(parsed, context.status);
    }
    return {
      kind: 'failed',
      reason: timedOut ? 'timeout' : 'error',
      message: timedOut ? MF_FAIL.timeout : MF_FAIL.error,
    };
  } catch {
    return {
      kind: 'failed',
      reason: timedOut ? 'timeout' : 'error',
      message: timedOut ? MF_FAIL.timeout : MF_FAIL.error,
    };
  } finally {
    clearTimeout(timer);
  }
}

export const makeFromScreen: Mount = (body, ctx) => mountMakeFrom(body, ctx);

function mountMakeFrom(root: HTMLElement, ctx: AdminContext): void {
  const centerId = ctx.isOwner ? ctx.scope : ctx.admin.center_id;
  const choices = kindChoices(centerId);
  const st: {
    stage: Stage;
    chosen: Chosen | null;
    memo: string;
    error: string;
    busy: boolean;
    answers: NameAnswers;
    asks: AskItem[];
    /** 보낸 자료 글(가린 뒤, 파일이면 '') — 원문 나란히 보기 */
    sent: string;
    source: SourceKind;
    /** 한글 파일에서 뽑은 글자면 그 형식(자료 기록 file) */
    file: HangulFormat | null;
    /** 지금 읽는 파일 이름(읽는 중 표시) */
    picking: string | null;
    /** 파일 안내(못 읽음 · 형식 · 크기) — 파일 단추 바로 아래 */
    fileError: string;
    done: Done | null;
    /** 확인 중인 칸(비우기를 반영한 복사본) */
    x: MfExtracted | null;
    confirmed: Set<string>;
    template: TemplateCode;
    note: string | null;
    say: string;
  } = {
    stage: 'input',
    chosen: null,
    memo: '',
    error: '',
    busy: false,
    answers: noAnswers(),
    asks: [],
    sent: '',
    source: 'memo',
    file: null,
    picking: null,
    fileError: '',
    done: null,
    x: null,
    confirmed: new Set(),
    template: 'general_notice',
    note: null,
    say: '',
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
    return h(
      'ol',
      {
        class: 'adm-steps',
        'aria-label': `${MF_TEXT.title} 단계`,
        'data-step-nav': '',
      },
      MF_TEXT.steps.map((label, i) =>
        h(
          'li',
          {
            'data-done': i < at,
            'aria-current': i === at ? 'step' : undefined,
          },
          label,
          i < at ? h('span', { class: 'sr-only' }, ' (끝남)') : null,
        ),
      ),
    );
  }

  function draw(focus?: string): void {
    root.replaceChildren(h('div', { class: 'adm-post-head' }, h('a', { class: 'adm-btn', href: '/admin/write/', 'data-mf-direct-top': '' }, '← 글 만들기')), steps());
    if (st.stage === 'input') drawInput();
    else if (st.stage === 'kind') drawKind();
    else drawCheck();
    if (focus) root.querySelector<HTMLElement>(focus)?.focus();
  }
  function go(stage: Stage): void {
    st.stage = stage;
    st.error = '';
    draw('[data-mf-title]');
    window.scrollTo({ top: 0, behavior: 'instant' });
    announcer.textContent = `${MF_TEXT.steps[stage === 'input' ? 0 : stage === 'kind' ? 1 : 2]} 걸음`;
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

  // ── ① 자료 넣기 ─────────────────────────────────────
  function drawInput(): void {
    const scope = h('div', { 'data-mf-stage': 'input' });
    const fileInput = h('input', {
      type: 'file',
      class: 'sr-only',
      tabindex: -1,
      'aria-hidden': 'true',
      accept: '.docx,.pdf,.jpg,.jpeg,.png,.webp,.hwp,.hwpx,application/pdf,image/jpeg,image/png,image/webp',
      'data-mf-file': '',
    });
    const photoInput = h('input', {
      type: 'file',
      class: 'sr-only',
      tabindex: -1,
      'aria-hidden': 'true',
      accept: 'image/jpeg,image/png,image/webp',
      capture: 'environment',
      'data-mf-photo': '',
    });
    const onPick = (input: HTMLInputElement) => () => {
      const f = input.files?.[0];
      input.value = '';
      if (f) void choose(f);
    };
    fileInput.addEventListener('change', onPick(fileInput));
    photoInput.addEventListener('change', onPick(photoInput));
    const memoId = uid('mfmemo');
    const memo = h('textarea', {
      id: memoId,
      class: 'adm-input adm-textarea',
      rows: 6,
      maxlength: MF_LIMITS.memo,
      'aria-describedby': `${memoId}-help`,
      'data-mf-memo': '',
    });
    memo.value = st.memo;
    const count = h(
      'p',
      { class: 'adm-help', 'aria-live': 'polite', 'data-mf-count': '' },
      `${[...st.memo].length.toLocaleString('en-US')} / ${MF_LIMITS.memo.toLocaleString('en-US')}자`,
    );
    memo.addEventListener('input', () => {
      st.memo = memo.value;
      count.textContent = `${[...st.memo].length.toLocaleString('en-US')} / ${MF_LIMITS.memo.toLocaleString('en-US')}자`;
      // 글을 바꾸면 이름 답은 그대로 두고 물음만 다시 찾는다(보낼 때)
      st.asks = [];
      root.querySelector('[data-ai-ask="input"]')?.remove();
    });
    const c = st.chosen;
    scope.append(
      ...[
        h('h2', { class: 'adm-h2', tabindex: -1, 'data-mf-title': '' }, `① ${MF_TEXT.steps[0]}`),
        h('p', { class: 'adm-intro' }, MF_TEXT.intro),
        h(
          'section',
          { class: 'adm-mf-pick', 'aria-label': '파일 · 사진' },
          h(
            'div',
            { class: 'adm-form__actions adm-mf-btns' },
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn',
                'data-mf-pick-file': '',
                onclick: () => fileInput.click(),
              },
              MF_TEXT.file,
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn',
                'data-mf-pick-photo': '',
                onclick: () => photoInput.click(),
              },
              MF_TEXT.photo,
            ),
          ),
          fileInput,
          photoInput,
          h('p', { class: 'adm-help', 'data-mf-file-help': '' }, MF_TEXT.fileHelp),
          h('p', { class: 'adm-mf-warn', 'data-mf-privacy': '' }, `PDF · 사진: ${MF_TEXT.privacy}.`),
          st.picking
            ? h('div', { class: 'adm-mf-chosen', 'data-mf-picking': '' }, h('p', { role: 'status' }, MF_TEXT.picking(st.picking)))
            : null,
          !st.picking && st.fileError ? h('p', { class: 'adm-form__error', role: 'alert', 'data-mf-file-error': '' }, st.fileError) : null,
          c && !st.picking
            ? h(
                'div',
                { class: 'adm-mf-chosen', 'data-mf-chosen': c.kind },
                h('p', {}, h('strong', {}, `${MF_TEXT.chosen}: `), `${c.name} (${sizeText(c.size)})`),
                c.note ? h('p', { class: 'adm-help', 'data-mf-chosen-note': '' }, c.note) : null,
                c.warnings?.length ? h('ul', { class: 'adm-help', 'data-mf-chosen-warn': String(c.warnings.length) }, c.warnings.map((w) => h('li', {}, w))) : null,
                c.kind === 'hwp' ? h('p', { class: 'adm-help', 'data-mf-hwp-skip': '' }, MF_TEXT.hwpSkip) : null,
                h(
                  'p',
                  { class: 'adm-help' },
                  c.kind === 'docx' ? MF_TEXT.docxNote : c.kind === 'hwp' ? MF_TEXT.hwpNote : c.kind === 'image' ? `${MF_TEXT.photoNote} ${MF_TEXT.fileNote}` : MF_TEXT.fileNote,
                ),
                c.kind === 'docx' || c.kind === 'hwp' ? null : h('p', { class: 'adm-mf-warn' }, `${MF_TEXT.privacy}.`),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'adm-btn adm-btn--small',
                    'data-mf-drop': '',
                    onclick: () => {
                      st.chosen = null;
                      st.error = '';
                      st.fileError = '';
                      draw('[data-mf-pick-file]');
                    },
                  },
                  MF_TEXT.drop,
                ),
              )
            : null,
        ),
        h('div', { class: 'adm-field' }, h('label', { for: memoId }, MF_TEXT.memo), memo, h('p', { class: 'adm-help', id: `${memoId}-help` }, MF_TEXT.memoHelp), count),
        c && st.memo.trim() ? h('p', { class: 'adm-help', 'data-mf-both': '' }, MF_TEXT.memoAndFile) : null,
        h('p', { class: 'adm-help' }, MF_TEXT.sourceKeep),
      ].filter((x): x is HTMLElement => x !== null),
    );
    const asks = openAsks(st.asks, st.answers).length || st.asks.length ? askPanel() : null;
    if (asks) scope.append(asks);
    scope.append(errorLine());
    scope.append(
      h(
        'div',
        { class: 'adm-form__actions adm-mf-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn adm-btn--primary',
            'data-mf-read': '',
            'data-mf-busy': '',
            disabled: st.busy || Boolean(st.picking),
            onclick: () => void read(),
          },
          MF_TEXT.read,
        ),
        h('a', { class: 'adm-btn', href: '/admin/write/', 'data-mf-direct': '' }, MF_TEXT.directLink),
      ),
    );
    root.append(scope);
  }

  /** 파일 안내는 파일 단추 바로 아래(고른 자료 자리)에 — 화면 읽기 도구에는 role=alert 로 */
  function showFileError(message: string): void {
    st.chosen = null;
    st.picking = null;
    st.busy = false;
    st.fileError = message;
    draw('[data-mf-pick-file]');
  }

  let pickSeq = 0;
  async function choose(f: File): Promise<void> {
    st.error = '';
    st.fileError = '';
    const p = pickFile(f);
    if (p.kind === 'bad') return showFileError(p.code === 'size' ? MF_TEXT.tooBig : p.code === 'empty' ? MF_TEXT.empty : p.code === 'heic' ? MF_TEXT.heic : MF_TEXT.badType);
    if (p.kind === 'docx' || p.kind === 'hwp') {
      // 읽는 중 표시(뽑기는 일꾼 스레드 — 화면이 굳지 않는다). 그 사이 다른 파일을 고르면 앞 결과는 버린다
      const token = ++pickSeq;
      st.chosen = null;
      st.picking = f.name;
      draw();
      announcer.textContent = MF_TEXT.picking(f.name);
      const bytes = new Uint8Array(await f.arrayBuffer());
      const stale = () => token !== pickSeq;
      const failed = (message: string) => {
        if (!stale()) showFileError(message);
      };
      // 이름은 .docx 인데 속은 한글(또는 그 반대)인 파일도 앞머리로 다시 고른다
      const doc = p.kind === 'docx' ? await runExtract('docx', bytes) : null;
      if (doc === 'timeout') return failed(MF_TEXT.tooComplex);
      const docIsHangul = doc && !doc.ok && (doc.code === 'unsupported_hwp' || doc.code === 'unsupported_ole2');
      const hwp = p.kind === 'hwp' || docIsHangul ? await runExtract('hwp', bytes) : null;
      if (hwp === 'timeout') return failed(MF_TEXT.tooComplex);
      if (stale()) return;
      st.picking = null;
      if (hwp?.ok) {
        st.chosen = {
          name: f.name,
          size: f.size,
          kind: 'hwp',
          format: hwp.format,
          file: f,
          text: hwp.text,
          warnings: otherWarnings(hwp.warnings, hwp.stats.charCount),
          note: MF_TEXT.hwpRead(hwp.format, hwp.stats),
        };
      } else if (hwp && p.kind === 'hwp') {
        // 한글이라 했는데 속이 워드면 워드로 읽는다
        const asDoc = hwp.code === 'not_hwp' ? await runExtract('docx', bytes) : null;
        if (asDoc === 'timeout') return failed(MF_TEXT.tooComplex);
        if (!asDoc?.ok) return failed(HWP_ERROR_TEXT[hwp.code] ?? MF_TEXT.hwp);
        st.chosen = docxChosen(f, asDoc.text, asDoc.stats, asDoc.warnings);
      } else if (doc && !doc.ok) {
        return failed(hwp && hwp.code !== 'not_hwp' ? HWP_ERROR_TEXT[hwp.code] : (DOC_ERROR_TEXT[doc.code] ?? doc.message));
      } else if (doc?.ok) {
        st.chosen = docxChosen(f, doc.text, doc.stats, doc.warnings);
      }
    } else {
      st.chosen = { name: f.name, size: f.size, kind: p.kind, file: f };
    }
    st.asks = [];
    draw('[data-mf-drop]');
  }

  function docxChosen(f: File, text: string, s: { charCount: number; tableCount: number; truncated: boolean }, warnings: string[]): Chosen {
    return {
      name: f.name,
      size: f.size,
      kind: 'docx',
      file: f,
      text,
      warnings: otherWarnings(warnings, s.charCount),
      note: `글자 ${s.charCount.toLocaleString('en-US')}자 · 표 ${s.tableCount}개${s.truncated ? ` · 뒷부분은 ${MF_LIMITS.docx.toLocaleString('en-US')}자에서 잘렸습니다` : ''}`,
    };
  }

  function askPanel(): HTMLElement {
    return askBox({
      kind: 'input',
      items: st.asks,
      text: {
        title: MF_TEXT.askTitle,
        help: MF_TEXT.askHelp,
        yes: AI_TEXT.askYes,
        no: AI_TEXT.askNo,
        askedYes: AI_TEXT.askedYes,
        askedNo: AI_TEXT.askedNo,
        change: AI_TEXT.askChange,
        left: AI_TEXT.askLeft,
        done: `모두 답했습니다. [${MF_TEXT.read}]를 누르면 보냅니다.`,
        where: () => '자료에서 찾음',
      },
      answers: () => st.answers,
      onAnswer: (key, v) => {
        st.answers = setAnswer(st.answers, key, v);
        return 'self';
      },
    });
  }

  async function read(): Promise<void> {
    if (st.busy) return;
    st.error = '';
    const c = st.chosen;
    let request: Record<string, unknown>;
    if (c && (c.kind === 'pdf' || c.kind === 'image')) {
      // PDF · 사진: 파일째(사진은 1600px 로 줄여서)
      st.busy = true;
      busy();
      let blob: Blob = c.file;
      let mime = c.kind === 'pdf' ? 'application/pdf' : c.file.type;
      try {
        if (c.kind === 'image') {
          const prepared = await resizeImage(c.file);
          blob = prepared.blob;
          mime = prepared.type;
        }
        if (blob.size > MF_LIMITS.fileBytes) return showFileError(MF_TEXT.tooBig);
        request = {
          center_id: centerId,
          post_id: null,
          source: c.kind,
          file: { mime, data: await toBase64(blob) },
        };
      } catch {
        return showFileError(MF_TEXT.fileUnread);
      }
      st.sent = '';
      st.source = c.kind;
      st.file = null;
    } else {
      // 워드 · 한글에서 뽑은 글자는 같은 글자 길(docx — 서버 함수 · DB 그대로)
      const source: SourceKind = c ? 'docx' : 'memo';
      const raw = c ? (c.text ?? '') : st.memo;
      if (!raw.trim()) return showError(MF_TEXT.noInput, c ? null : root.querySelector<HTMLElement>('[data-mf-memo]'));
      const m = maskMemo(raw, MF_LIMITS[source === 'docx' ? 'docx' : 'memo'], st.answers, 'memo');
      st.asks = m.asks;
      if (openAsks(m.asks, st.answers).length) {
        // 보내기 전에 사람 이름인지 묻는다(답은 화면 메모리에만)
        draw();
        focusAsk(root, 'input', null);
        return;
      }
      if (!m.text.trim()) return showError(MF_TEXT.noInput);
      request = {
        center_id: centerId,
        post_id: null,
        source,
        text: m.text,
        screen_masked: m.masked,
        name_answers: {
          names: st.answers.names,
          not_names: st.answers.notNames,
        },
      };
      st.sent = m.text;
      st.source = source;
      st.file = c?.kind === 'hwp' && c.format ? c.format : null;
      st.busy = true;
      busy();
    }
    const r = await callExtract(ctx, request);
    st.busy = false;
    if (r.kind === 'failed') return showError(r.message);
    if (r.kind === 'confirm') {
      // 서버가 더 찾은 이름 의심: 보낸 글에서 앞뒤 문맥을 붙여 묻는다
      const t = st.sent;
      st.asks = r.words.map((w) => ({
        key: w.word.replace(/\s+/g, ''),
        word: w.word,
        field: 'memo',
        before: w.index >= 0 ? t.slice(Math.max(0, w.index - 16), w.index) : '',
        after: w.index >= 0 ? t.slice(w.end, w.end + 16) : '',
        why: '',
      }));
      draw();
      showError(AI_TEXT.askServer);
      focusAsk(root, 'input', null);
      return;
    }
    st.done = r;
    st.x = r.extracted;
    st.confirmed = new Set();
    const k = kindToTemplate(r.extracted.kind_suggest, choices);
    st.template = k.template;
    st.note = k.note;
    go('kind');
  }

  function busy(): void {
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-mf-busy]')) b.disabled = true;
    root.querySelector('[data-mf-wait]')?.remove();
    root.querySelector('[data-mf-error]')?.before(h('p', { class: 'adm-help', role: 'status', 'data-mf-wait': '' }, MF_TEXT.reading));
  }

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
      go('check');
    };
    scope.append(
      h('h2', { class: 'adm-h2', tabindex: -1, 'data-mf-title': '' }, `② ${MF_TEXT.kindTitle}`),
      h(
        'div',
        { class: 'adm-mf-suggest', 'data-mf-suggest': suggested },
        h('p', { class: 'adm-mf-suggest__t' }, MF_TEXT.kindSuggest(kindLabel(suggested))),
        st.note ? h('p', { class: 'adm-help', 'data-mf-kind-note': '' }, st.note) : null,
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
              onclick: () => go('check'),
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
    st.confirmed = new Set();
    go('input');
  }

  // ── ③ 확인 ───────────────────────────────────────
  const pending = (): string[] => (st.x ? yellowKeys(st.x, st.template).filter((k) => !st.confirmed.has(k)) : []);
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

  function drawCheck(): void {
    const d = st.done;
    const x = st.x;
    if (!d || !x) return go('input');
    const scope = h('div', {
      'data-mf-stage': 'check',
      'data-mf-template': st.template,
    });
    const madeText = composeText(x, d.passed);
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
    );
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
    if (st.template === 'class_open') {
      x.facts.classes.forEach((c, i) => {
        any = true;
        facts.append(
          h('h4', { class: 'adm-mf-sub' }, MF_TEXT.classN(i + 1)),
          h(
            'div',
            { class: 'adm-mf-fields' },
            CLASS_KEYS.map((k) => fieldRow(`c.${i}.${k}`, c[k])),
          ),
        );
      });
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
    if (x.facts.dates.length) {
      any = true;
      facts.append(
        h('h4', { class: 'adm-mf-sub' }, `${MF_TEXT.dates} — 본문 표로 넣습니다`),
        h(
          'div',
          { class: 'adm-mf-fields' },
          x.facts.dates.flatMap((_, i) => [fieldRow(`d.${i}.date`, fieldAt(x, `d.${i}.date`)!), fieldRow(`d.${i}.label`, fieldAt(x, `d.${i}.label`)!)]),
        ),
      );
    }
    if (!any) facts.append(h('p', { class: 'adm-help', 'data-mf-nofacts': '' }, '이 틀에 넣을 칸 값이 자료에 없습니다. 다음 걸음에서 필요한 칸을 직접 넣어 주세요.'));
    // 다른 틀에 맞는 칸이 있었으면 알린다(반 칸을 일반 공지로 만들 때 등 — 칸 값은 넣지 않는다)
    const unused = (st.template !== 'class_open' && x.facts.classes.length ? [`반 ${x.facts.classes.length}개`] : []).concat(
      st.template !== 'event_notice' && x.facts.event ? ['설명회 일정'] : [],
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
    if (x.tables.length) {
      made.append(h('h4', { class: 'adm-mf-sub' }, MF_TEXT.tables));
      for (const t of x.tables) {
        made.append(
          h(
            'div',
            {
              class: 'adm-mf-table',
              role: 'region',
              tabindex: 0,
              'aria-label': t.caption || MF_TEXT.tables,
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
                  t.head.map((c) => h('th', { scope: 'col' }, c)),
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
      }
    }
    scope.append(made);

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
    if (d.blanked.length) {
      scope.append(
        h(
          'details',
          { class: 'adm-fold', 'data-mf-blanked': String(d.blanked.length) },
          h('summary', {}, MF_TEXT.blankedTitle(d.blanked.length)),
          h(
            'div',
            { class: 'adm-fold__body' },
            h(
              'ul',
              { class: 'adm-check-hits' },
              d.blanked.map((b) => h('li', {}, `${whereLabel(b.where)} — ${problemText(b.problem)}`)),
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
        ),
      ),
    );
    root.append(scope);
  }

  // ── ④ 글 만들기로 넘기기 ──────────────────────────────
  async function handoff(mode: 'next' | 'direct'): Promise<void> {
    const d = st.done;
    const x = st.x;
    if (!d || !x) return;
    if (mode === 'next') {
      const left = pending();
      if (left.length) {
        showError(MF_TEXT.pending(left.length));
        root.querySelector<HTMLElement>(`[data-mf-ok="${left[0]}"]`)?.focus();
        return;
      }
    }
    // 이 기기에 쓰던 새 글이 있으면 먼저 묻는다(글 만들기 화면이 그 보관본을 덮는다)
    const kept = loadDraft(writeKey(ctx.admin.id));
    if (kept && (kept.template || kept.fields.title || kept.fields.body) && !window.confirm(MF_TEXT.draftAsk)) return;
    const template = mode === 'next' ? st.template : null;
    const text = composeText(x, d.passed, { dates: mode === 'next' });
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
    const rows = template === 'class_open' ? classRows(x) : [];
    const extract = {
      v: 1,
      source: st.source,
      ...(st.file ? { file: st.file } : {}),
      text: st.sent,
      run_id: d.run_id,
      facts: extractFacts(x, template, d.passed),
      omitted: x.omitted,
    };
    history.replaceState(null, '', '/admin/write/');
    document.title = document.title.replace(MF_TEXT.title, '글 만들기');
    announcer.remove();
    root.replaceChildren();
    await mountWriteFrom(root, ctx, {
      template,
      center_id: centerId,
      title: text.title,
      summary: text.summary,
      body: text.body,
      templateData: rows.length ? { classes: rows } : null,
      event: template === 'event_notice' ? eventForm(x, EMPTY_EVENT_FORM) : null,
      step: mode === 'next' ? 'info' : 'pick',
      extract,
      used,
    });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  draw();
}

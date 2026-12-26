/**
 * 관리자 합격 실적 화면(글 자동화 9단계 ④, docs/08 "합격 실적"). 표: result_entries(학생별 줄) · result_settings(학년도 보기).
 * 읽기 · 쓰기는 ../result-entries.ts, 구분 이름 · 학년도 글자는 ../../results.ts(방문자와 같은 한 곳), 붙여넣기 해석은 ../result-paste.ts.
 *
 * - 목록: 보이는 센터 · 구분 · 공개 여부로 거른다. 실명은 rpc(result_entries_private)로 읽은 줄에만 보이고,
 *   다른 센터가 넣은 줄(권한 밖)은 가린 이름만 보인다.
 * - 권한(최종 판정은 DB 트리거 result_entries_guard): 운영실은 자기 센터의 숨긴 줄만 넣고 고치며 공개 줄은 숨기기만.
 *   공개 · 지우기 · 보일 센터 여러 곳 · 학년도 보기 설정은 원장님만. 화면은 할 수 있는 버튼만 보인다.
 * - 실명은 기기에 보관하지 않는다(localStorage · 자동 완성 기록 없음). 오류 문구에는 값을 넣지 않는다(entryErrorText).
 * - [엑셀용 파일 내려받기](Item 166 가-14): 총괄 관리자만(docs/08 — 예약함과 같은 규칙). 지금 거른 목록(보이는 센터 · 구분 · 공개 여부)을
 *   목록 카드에 보이는 칸만으로(내부 메모 없음 — ../result-csv.ts). 앞 여덟 칸은 붙여넣기 칸 순서(PASTE_COLUMNS)와 같다. 예약함과 같은 단추 이름 · 확인 창 · 알림 글(../csv.ts).
 *   기록(묶음 SX, ../export-log.ts): 기록 함수가 있는 DB 면 파일을 주기 전에 활동 로그 한 줄(result.export — 누가 · 몇 건 · 거른 조건, 학생 이름 없음).
 *   기록이 실패하면 파일을 주지 않는다. 함수가 없는 DB 는 지금처럼 기록 없이 내려받는다.
 * - 표가 없으면(운영 DB 적용 전) "준비 중입니다"(RESULTS_PREPARING)와 이유만 보인다.
 */
import { hideScope, type AdminContext } from '../boot';
import { accessLostText } from '../access';
import { canPickCenter, centerLabel, listedCenters, managesCenter, pickableCenters } from '../my-centers';
import { euroRo } from '../../josa';
import { CSV_BUTTON, csvConfirmText, csvDoneText, downloadCsv } from '../csv';
import { EXPORT_LOG_TEXT, exportReady, logExport, mayDownload } from '../export-log';
import { resultsCsv } from '../result-csv';
import { FIND_WAIT_MS, RESULT_FIND_TEXT, entryFindKey, findMatches } from '../result-find';
import { clear, emptyBox, emptyText, emptyTitle, h, notice, toast, uid } from '../dom';
import { clearFieldErrors, revealBox, showFieldErrors } from '../field-error';
import { centerPhones, confirmGate, hitLine, publishCheck, verdictText, type CheckField } from '../publish-check';
import {
  checkEntryInput,
  deleteEntry,
  INSERT_LOST_TEXT,
  insertEntries,
  maskName,
  readAdminEntries,
  readEntryPrivate,
  saveResultSettings,
  setEntriesVisible,
  updateEntry,
  type AdminEntry,
  type EntryInput,
  type EntryPatch,
  type EntryPrivate,
} from '../result-entries';
import { PASTE_COLUMNS, PASTE_MAX, YEARLESS_CATEGORIES, YEARLESS_TEXT, entryKey, inputKey, parsePaste, type PasteRow } from '../result-paste';
import {
  CATEGORY_INFO,
  PERIOD_KEYS,
  RESULT_CATEGORIES,
  RESULTS_PREPARING,
  SCOPE_ALL,
  compareYear,
  entryInScope,
  entryMarks,
  isResultCategory,
  originLabel,
  periodOptions,
  readResultSettings,
  yearShort,
  type PeriodKey,
  type ResultCategory,
  type ResultSettings,
  type ResultsFail,
} from '../../results';

const PAGE = 50;

/** 화면 문구(시험이 같은 글자로 확인한다) */
export const RESULTS_SCREEN_TEXT = {
  intro: '합격 한 건씩 넣습니다. 우리 5개 센터 실적만 넣습니다(본사 실적 입력 금지). 숫자는 공개한 실적을 세어 자동으로 냅니다. 방문자 화면에는 가린 이름만 보입니다.',
  managerIntro: '센터 관리자가 넣은 실적은 숨긴 채 저장됩니다. 공개는 총괄 관리자가 합니다.',
  missing: '합격 실적을 저장하는 자리가 서버에 아직 없습니다(준비 중). 준비가 끝나면 이 화면에서 학생별 실적을 넣을 수 있습니다.',
  unconfigured: '서버에 연결하는 설정이 빠져 있어 합격 실적을 읽을 수 없습니다.',
  loadError: '목록을 불러오지 못했습니다',
  loadErrorText: '잠시 뒤 다시 시도하세요.',
  // 빈 목록 두 가지(총괄 결정 D8 — dom.ts emptyText)
  empty: emptyText('합격 실적', false),
  emptyFiltered: emptyText('합격 실적', true),
  privateFail: '실명을 읽지 못했습니다. 가린 이름만 보입니다.',
  otherCenter: '다른 센터가 넣은 실적이라 가린 이름만 보입니다.',
  managerPublish: '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.',
  managerLocked: '공개 중인 실적은 총괄 관리자만 고칠 수 있습니다. 숨기기만 할 수 있습니다.',
  managerDelete: '지우기는 총괄 관리자만 할 수 있습니다.',
  centersHelp: '고른 센터 페이지마다 이 실적이 보이고 숫자에 들어갑니다. 통합 숫자에서는 한 번만 셉니다.',
  nameHelp: '실명은 관리자 화면에서만 보입니다.',
  nameUnknown: '실명을 읽지 못했습니다. 바꾸려면 새로 적으세요. 비워 두면 이름은 그대로입니다.',
  memoHelp: '방문자에게 보이지 않습니다.',
  dup: '같은 실적이 이미 있습니다',
  dupTail: '같은 학생이면 새로 넣지 말고 총괄 관리자에게 보일 센터 추가를 요청하세요. 다른 학생이면 같은 버튼을 한 번 더 누르면 그대로 저장합니다.',
  pasteHelp: `엑셀에서 아래 순서의 칸을 골라 복사한 뒤 붙여 넣으세요: ${PASTE_COLUMNS.join(' · ')}. 학년도를 모르는 옛 기록은 "2019 이전"처럼 적고, 연도가 없는 줄은 학년도 칸을 비웁니다(영재교육원 · 경시대회만). 표시 칸에는 우선선발이면 '우', 조기합격이면 '조'를 적습니다. 한 번에 ${PASTE_MAX}줄까지 넣습니다.`,
  pasteAtomic: '한 번에 저장합니다. 서버가 한 줄이라도 거절하면 아무 줄도 저장되지 않습니다.',
  pasteStale: '붙여 넣은 글이 바뀌었습니다. 다시 [미리보기]를 누르세요.',
  settingsIntro: '실적 페이지를 방문자에게 어떻게 보여 줄지 범위(통합 · 센터)마다 정합니다.',
  yearViewHelp: '끄면 합계는 역대 누적 한 가지만 보이고 기간 버튼이 없습니다(기본). 켜면 합계 위에 아래에서 고른 기간 버튼이 생깁니다.',
  currentYearHelp: '새 학년도 결과를 다 넣은 뒤 바꿉니다.',
  scopeHelp: '위 목록의 "보이는 센터"를 바꾸면 이 범위도 같이 바뀝니다. 고치고 저장하지 않은 설정이 있으면 그대로 둡니다.',
} as const;


type Visible = '' | 'shown' | 'hidden';
type YearMode = 'exact' | 'before' | 'none';

export async function resultsScreen(body: HTMLElement, ctx: AdminContext): Promise<void> {
  const T = RESULTS_SCREEN_TEXT;
  const isOwner = ctx.isOwner;
  const myCenter = ctx.admin.center_id;
  // 여러 센터를 맡은 센터 관리자는 맡은 센터 줄을 모두 다룬다(Item 166). 센터 1곳이면 지금과 같다
  const canManage = (e: AdminEntry) => managesCenter(ctx.admin, e.center_id);
  const multi = !isOwner && canPickCenter(ctx);
  const mine = pickableCenters(ctx);
  const gate = confirmGate();

  body.append(h('p', { class: 'adm-intro' }, T.intro, isOwner ? '' : ` ${T.managerIntro}`));
  const main = h('div', { class: 'adm-listwrap', 'data-results-main': '' });
  body.append(main);

  let entries: AdminEntry[] = [];
  let priv = new Map<string, EntryPrivate>();
  const filter = { center: (isOwner || multi ? ctx.scope : myCenter) ?? '', category: '' as ResultCategory | '', visible: '' as Visible };
  // 이 화면은 자기 거르기(보이는 센터)를 쓴다 — 머리글 센터 선택과 두 개가 겹치지 않게 숨긴다(확인 대기 화면과 같게, 관리자 점검 F9).
  // 처음 값만 머리글 선택을 따르고, 넣은 센터 · 학년도 보기 범위의 처음 값은 이 화면의 보이는 센터를 따른다.
  hideScope();
  let shown = PAGE;
  /** 이름 · 학교 찾기(D-1): 찾는 글자 · 줄마다 미리 만든 찾기 글자(실명 포함 — 화면 안에서만) */
  let query = '';
  let findKeys = new Map<string, string>();
  /** 창을 닫고 목록을 다시 그린 뒤 돌려줄 초점(같은 줄 카드의 [고치기] · 새 줄이면 [한 건 넣기] · 붙여넣기면 [여러 건 붙여넣기]) */
  let refocus: (() => void) | null = null;
  /** 학년도 보기 설정 범위를 목록 거르기(보이는 센터)에 맞춘다 — settingsSection 이 그릴 때 정한다(원장님 화면만) */
  let followScope: ((center: string) => void) | null = null;

  const status = h('p', { class: 'adm-count', role: 'status', 'data-results-count': '' });
  const bulk = h('div', { class: 'adm-res-bulk' });
  const list = h('ul', { class: 'adm-list', 'aria-live': 'polite', 'data-results-list': '' });
  const more = h('button', { type: 'button', class: 'adm-btn adm-more', hidden: true, onclick: () => ((shown += PAGE), renderList()) }, '더 보기');

  // ── 읽기 ────────────────────────────────────────────

  async function load(): Promise<void> {
    clear(main);
    main.append(h('p', { class: 'adm-count', role: 'status' }, '불러오는 중…'));
    const r = await readAdminEntries(ctx.supabase);
    if (!r.ok) return preparing(r.reason);
    entries = r.data;
    const p = await readEntryPrivate(ctx.supabase, null);
    priv = p.ok ? p.data : new Map();
    findKeys = new Map(entries.map((e) => [e.id, entryFindKey(e, priv.get(e.id)?.student_name ?? null)]));
    clear(main);
    if (!p.ok) main.append(notice(T.privateFail, 'error'));
    main.append(toolbar(), status, bulk, list, more);
    shown = PAGE;
    renderList();
    if (isOwner) main.append(settingsSection());
    const back = refocus;
    refocus = null;
    back?.();
  }

  function preparing(reason: ResultsFail): void {
    clear(main);
    const error = reason === 'error';
    main.append(
      h(
        'section',
        { class: 'adm-res-prep', 'data-results-preparing': reason, 'aria-labelledby': 'adm-res-prep-t' },
        h('h2', { class: 'adm-h2', id: 'adm-res-prep-t' }, error ? T.loadError : RESULTS_PREPARING),
        h('p', { class: 'adm-help' }, error ? T.loadErrorText : reason === 'missing' ? T.missing : T.unconfigured),
        error ? h('button', { type: 'button', class: 'adm-btn', onclick: () => void load() }, '다시 시도') : null,
      ),
    );
  }

  // ── 목록 ────────────────────────────────────────────

  function toolbar(): HTMLElement {
    const sel = (label: string, key: 'center' | 'category' | 'visible', options: [string, string][], attr: string) => {
      const id = uid(key);
      const select = h('select', { id, class: 'adm-input', [attr]: '' }, options.map(([v, l]) => h('option', { value: v }, l)));
      select.value = filter[key];
      select.addEventListener('change', () => {
        (filter as Record<string, string>)[key] = select.value;
        shown = PAGE;
        renderList();
        if (key === 'center') followScope?.(select.value);
      });
      return h('div', { class: 'adm-filter' }, h('label', { for: id }, label), select);
    };
    return h(
      'div',
      { class: 'adm-res-tools' },
      // 목록 화면 차례(총괄 결정 D4): 새로 만들기 단추 줄 → 거르기 줄 → 건수 → 목록
      h(
        'div',
        { class: 'adm-res-tools__btns', 'data-list-new': '' },
        h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-results-new': '', onclick: () => openEditor(null) }, '새 합격 실적 한 건 넣기'),
        h('button', { type: 'button', class: 'adm-btn', 'data-results-paste': '', onclick: () => openPaste() }, '새 합격 실적 여러 건 붙여넣기'),
        // 엑셀용 파일은 총괄 관리자만(docs/08 — 예약함과 같은 규칙, PR #253 채점 막는 문제 #1)
        isOwner ? h('button', { type: 'button', class: 'adm-btn', 'data-results-csv': '', onclick: () => void exportCsv() }, CSV_BUTTON) : null,
      ),
      h(
        'div',
        { class: 'adm-toolbar adm-res-filters', 'data-list-filter': '' },
        findBox(),
        sel('보이는 센터', 'center', [['', '전체'], ...listedCenters(ctx).map((c): [string, string] => [c.id, centerLabel(c)])], 'data-filter-center'),
        sel('구분', 'category', [['', '전체'], ...RESULT_CATEGORIES.map((c): [string, string] => [c, CATEGORY_INFO[c].label])], 'data-filter-category'),
        sel('공개 여부', 'visible', [['', '전체'], ['shown', '공개'], ['hidden', '숨김']], 'data-filter-visible'),
      ),
    );
  }

  /** 이름 · 학교로 찾기 칸(D-1). 적는 동안 0.15초 기다렸다 화면 안에서 거른다 — 요청 없음 */
  function findBox(): HTMLElement {
    const id = uid('res-find');
    const helpId = `${id}-help`;
    const input = h('input', { id, type: 'search', class: 'adm-input', value: query, placeholder: RESULT_FIND_TEXT.placeholder, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': helpId, 'data-results-find': '' }) as HTMLInputElement;
    let timer = 0;
    input.addEventListener('input', () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (input.value === query) return;
        query = input.value;
        shown = PAGE;
        renderList();
      }, FIND_WAIT_MS);
    });
    return h('div', { class: 'adm-filter adm-find adm-res-find' }, h('label', { for: id }, RESULT_FIND_TEXT.label), input, h('p', { class: 'adm-help', id: helpId }, isOwner ? `${RESULT_FIND_TEXT.help} ${RESULT_FIND_TEXT.helpCsv}` : RESULT_FIND_TEXT.help));
  }

  function filtered(): AdminEntry[] {
    return entries
      .filter((e) => (!filter.center || entryInScope(e, filter.center)) && (!filter.category || e.category === filter.category))
      .filter((e) => (filter.visible === 'shown' ? e.is_visible : filter.visible === 'hidden' ? !e.is_visible : true))
      .sort(
        (a, b) =>
          RESULT_CATEGORIES.indexOf(a.category) - RESULT_CATEGORIES.indexOf(b.category) ||
          compareYear(a, b) ||
          (a.institution < b.institution ? -1 : a.institution > b.institution ? 1 : 0) ||
          (a.masked_name < b.masked_name ? -1 : a.masked_name > b.masked_name ? 1 : 0) ||
          (a.id < b.id ? -1 : 1),
      );
  }

  function renderList(): void {
    const all = filtered();
    const q = query.trim();
    const rows = q ? all.filter((e) => findMatches(findKeys.get(e.id) ?? '', q)) : all;
    clear(list);
    clear(bulk);
    const on = rows.filter((e) => e.is_visible).length;
    status.textContent = rows.length ? `${q ? `${RESULT_FIND_TEXT.count(rows.length, all.length)} · ` : `${rows.length}건 · `}공개 ${on}건 · 숨김 ${rows.length - on}건` : '';
    if (!rows.length) list.append(h('li', {}, emptyBox(emptyTitle('합격 실적', Boolean(q && all.length) || entries.length > 0), q && all.length ? RESULT_FIND_TEXT.none(q) : entries.length ? T.emptyFiltered : T.empty)));
    for (const e of rows.slice(0, shown)) list.append(card(e));
    more.hidden = rows.length <= shown;
    const hidden = rows.filter((e) => !e.is_visible && canManage(e));
    if (isOwner && hidden.length) {
      bulk.append(h('button', { type: 'button', class: 'adm-btn', 'data-results-publish-all': String(hidden.length), onclick: () => void publishMany(hidden) }, `숨긴 ${hidden.length}건 모두 공개`));
    }
  }

  const nameOf = (e: AdminEntry) => priv.get(e.id)?.student_name ?? null;

  /** 지금 거른 목록을 엑셀용 파일로(총괄 관리자만 — 목록 카드에 보이는 칸만, ../result-csv.ts). 확인 창 · 알림은 예약함과 같은 글 */
  // 기록 함수가 있는지(총괄 관리자 화면을 열 때 한 번 — 늦거나 실패하면 unknown: 누를 때 기록을 시도하고 실패하면 파일을 주지 않는다)
  const exportState = isOwner ? exportReady(ctx.supabase, 'results', null) : null;
  async function exportCsv(): Promise<void> {
    if (!isOwner || !exportState) return;
    const rows = filtered();
    const where = filter.center ? ctx.centerName(filter.center) : '5개 센터 전체';
    // 확인 창을 띄운 때의 조건(내려받는 사이 거르기를 바꿔도 같은 조건으로 적는다)
    const conditions = { center: filter.center, category: filter.category, visible: filter.visible };
    const readiness = await exportState;
    const ask = csvConfirmText(where, '합격 실적');
    if (!window.confirm(readiness.state === 'ready' ? `${ask}\n${EXPORT_LOG_TEXT.notice}` : ask)) return;
    const file = resultsCsv({ isOwner, rows, nameOf, centerName: (id) => ctx.centerName(id), center: conditions.center });
    if (!file) return;
    if (readiness.state !== 'missing') {
      const result = await logExport(ctx.supabase, 'results', conditions.center || null, file.count, conditions);
      if (!mayDownload(result, isOwner)) {
        toast(result.ok ? EXPORT_LOG_TEXT.failed : result.message, 'error');
        return;
      }
    }
    downloadCsv(file.filename, file.csv);
    toast(csvDoneText(file.count));
  }
  const centerNames = (ids: readonly string[]) => ids.map((c) => ctx.centerName(c)).join(' · ');

  function card(e: AdminEntry): HTMLElement {
    const real = nameOf(e);
    const manage = canManage(e);
    const origin = originLabel(e);
    const actions: HTMLElement[] = [];
    if (manage) {
      const locked = !isOwner && e.is_visible;
      actions.push(h('button', { type: 'button', class: 'adm-btn', 'data-row-edit': '', onclick: () => openEditor(e) }, locked ? '열어 보기' : '고치기'));
      if (e.is_visible) actions.push(h('button', { type: 'button', class: 'adm-btn', 'data-row-action': 'unpublish', onclick: () => void setVisible(e, false) }, '숨기기'));
      else if (isOwner) actions.push(h('button', { type: 'button', class: 'adm-btn', 'data-row-action': 'publish', onclick: () => void setVisible(e, true) }, '공개'));
    }
    return h(
      'li',
      { class: `adm-card${e.is_visible ? '' : ' adm-card--muted'}`, 'data-entry-id': e.id, 'data-visible': String(e.is_visible) },
      // 꼬리표 줄을 제목 위에(총괄 결정 D1)
      h(
        'p',
        { class: 'adm-badges' },
        h('span', { class: `adm-badge${e.is_visible ? ' adm-badge--on' : ''}`, 'data-state-badge': e.is_visible ? '공개' : '숨김' }, e.is_visible ? '공개' : '숨김'),
        h('span', { class: 'adm-badge' }, CATEGORY_INFO[e.category].label),
        h('span', { class: 'adm-badge' }, yearShort(e)),
        entryMarks(e).map((m) => h('span', { class: 'adm-badge' }, m.long)),
      ),
      h('p', { class: 'adm-card__title', 'data-entry-name': '' }, real ?? e.masked_name),
      h('p', { class: 'adm-card__meta adm-res-inst' }, e.detail ? `${e.institution} · ${e.detail}` : e.institution),
      origin ? h('p', { class: 'adm-card__meta' }, `출신 ${origin}`) : null,
      real || !manage ? h('p', { class: 'adm-card__meta', 'data-entry-masked': '' }, real ? `방문자 화면: ${e.masked_name}` : T.otherCenter) : null,
      h('p', { class: 'adm-card__meta' }, `넣은 센터 ${ctx.centerName(e.center_id)}${e.center_ids.length > 1 ? ` · 보일 센터 ${centerNames(e.center_ids)}` : ''}`),
      actions.length ? h('div', { class: 'adm-card__actions' }, actions) : null,
    );
  }

  /** 공개 전 자동 검사(학교 · 세부 · 출신 학교 칸). 대괄호만이면 같은 버튼 한 번 더. 통과면 null */
  async function blockedBy(values: { institution: string; detail?: string | null; origin_school?: string | null }[], scope: string, action: 'publish' | 'save' = 'publish'): Promise<string | null> {
    const fields: CheckField[] = values.flatMap((v) => [
      { label: '합격 학교', text: v.institution },
      { label: '세부', text: v.detail ?? null },
      { label: '출신 학교', text: v.origin_school ?? null },
    ]);
    const hits = publishCheck(fields, { allowPhones: await centerPhones(ctx.supabase) });
    return gate.pass(hits, scope) ? null : `${verdictText(hits, action)} ${hits.map(hitLine).join(' / ')}`;
  }

  /** 고치지 못한 까닭: 0줄이면 겹침인지 권한이 거두어진 것인지 가른다(PR 393 채점 권고 3) */
  async function whyNot(r: { reason: string; message: string }, centerId: string | null): Promise<string> {
    return (r.reason === 'conflict' ? await accessLostText(ctx.supabase, centerId) : null) ?? r.message;
  }

  async function setVisible(e: AdminEntry, next: boolean): Promise<void> {
    if (!next && !window.confirm('숨길까요? 방문자 화면과 숫자에서 빠집니다.')) return;
    if (next) {
      const blocked = await blockedBy([e], `list-${e.id}`);
      if (blocked) return toast(blocked, 'error');
    }
    const r = await setEntriesVisible(ctx.supabase, [e.id], next);
    if (!r.ok) return toast(r.message, 'error');
    if (!r.data.length) return toast((await accessLostText(ctx.supabase, e.center_id)) ?? '바뀐 실적이 없습니다. 다시 열어 확인하세요.', 'error');
    toast(next ? '공개했습니다.' : '숨겼습니다. 방문자 화면과 숫자에서 빠집니다.');
    await load();
  }

  async function publishMany(rows: AdminEntry[]): Promise<void> {
    const blocked = await blockedBy(rows, `bulk-${rows.map((e) => e.id).join(',')}`);
    if (blocked) return toast(blocked, 'error');
    if (!window.confirm(`지금 목록의 숨긴 ${rows.length}건을 공개할까요?`)) return;
    const r = await setEntriesVisible(ctx.supabase, rows.map((e) => e.id), true);
    if (!r.ok) return toast(r.message, 'error');
    toast(r.data.length === rows.length ? `${r.data.length}건을 공개했습니다.` : `${rows.length}건 가운데 ${r.data.length}건을 공개했습니다. 나머지는 다시 열어 확인하세요.`, r.data.length === rows.length ? 'ok' : 'error');
    await load();
  }

  /** 같은 줄 후보(저장된 줄 가운데 자기 자신 빼고) */
  function duplicates(v: EntryInput, self: string | null): AdminEntry[] {
    const key = inputKey(v);
    return entries.filter((e) => e.id !== self && entryKey(e) === key);
  }

  // ── 한 줄 넣기 · 고치기 ─────────────────────────────

  /** mark: 필수 · 선택 표시(총괄 결정 D3 — 이름표 뒤 작은 회색 adm-req). 검사(checkEntryInput · check)로 정해지지 않는 칸은 표시 없음 */
  function field(label: string, control: HTMLElement, ...extra: (HTMLElement | null)[]): HTMLElement;
  function field(label: string, mark: 'req' | 'opt', control: HTMLElement, ...extra: (HTMLElement | null)[]): HTMLElement;
  function field(label: string, a: HTMLElement | 'req' | 'opt', ...rest: (HTMLElement | null)[]): HTMLElement {
    const mark = typeof a === 'string' ? a : null;
    const control = typeof a === 'string' ? (rest.shift() as HTMLElement) : a;
    const req = mark ? h('span', { class: 'adm-req' }, mark === 'req' ? ' (필수)' : ' (선택)') : null;
    return h('div', { class: 'adm-field' }, h('label', { for: control.id }, label, req), control, ...rest);
  }

  function openEditor(row: AdminEntry | null): void {
    const isNew = row === null;
    const p = row ? priv.get(row.id) ?? null : null;
    const locked = !!row && !isOwner && row.is_visible;
    const titleId = uid('dlg');
    const dialog = h('dialog', { class: 'adm-dialog', 'aria-labelledby': titleId, 'data-entry-dialog': row?.id ?? 'new' });
    const form = h('form', { class: 'adm-form', novalidate: true });
    const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });

    if (!isOwner) form.append(h('p', { class: 'adm-lock-note', role: 'note', 'data-lock-note': '' }, locked ? T.managerLocked : T.managerPublish));

    // 넣은 센터 · 보일 센터
    let centerSel: HTMLSelectElement | null = null;
    const centerBoxes = new Map<string, HTMLInputElement>();
    const ownCenter = () => (isOwner || (multi && !row) ? centerSel?.value ?? '' : (row?.center_id ?? myCenter ?? ''));
    if (isOwner) {
      centerSel = h('select', { id: uid('center'), class: 'adm-input', 'data-field': 'center_id' }, h('option', { value: '' }, '센터를 고르세요'), ctx.centers.map((c) => h('option', { value: c.id }, centerLabel(c))));
      centerSel.value = row?.center_id ?? filter.center;
      form.append(field('넣은 센터', 'req', centerSel));
      const fs = h('fieldset', { class: 'adm-fieldset', 'data-field': 'center_ids' }, h('legend', {}, '보일 센터'));
      for (const c of ctx.centers) {
        const box = h('input', { type: 'checkbox', class: 'adm-check__box', value: c.id, checked: row ? row.center_ids.includes(c.id) : false });
        centerBoxes.set(c.id, box);
        fs.append(h('label', { class: 'adm-check' }, box, centerLabel(c)));
      }
      fs.append(h('p', { class: 'adm-help' }, T.centersHelp));
      form.append(fs);
      const syncCenters = () => {
        for (const [id, box] of centerBoxes) {
          box.disabled = id === centerSel?.value;
          if (box.disabled) box.checked = true;
        }
      };
      centerSel.addEventListener('change', syncCenters);
      syncCenters();
    } else if (multi && !row) {
      // 여러 센터를 맡은 센터 관리자: 새 줄은 맡은 센터 중 하나로(보일 센터는 그 센터 하나 — DB 검사 result_entries_guard 와 같음)
      centerSel = h('select', { id: uid('center'), class: 'adm-input', 'data-field': 'center_id' }, h('option', { value: '' }, '센터를 고르세요'), mine.map((c) => h('option', { value: c.id }, centerLabel(c))));
      centerSel.value = mine.some((c) => c.id === filter.center) ? filter.center : '';
      form.append(field('넣은 센터', 'req', centerSel));
    } else {
      form.append(h('p', { class: 'adm-card__meta' }, `넣은 센터 ${ctx.centerName(ownCenter())}`));
    }

    const cat = h('select', { id: uid('cat'), class: 'adm-input', 'data-field': 'category' }, RESULT_CATEGORIES.map((c) => h('option', { value: c }, CATEGORY_INFO[c].label)));
    cat.value = row?.category ?? 'gifted_school';
    const instList = uid('inst-list');
    const inst = h('input', { id: uid('inst'), type: 'text', class: 'adm-input', 'data-field': 'institution', value: row?.institution ?? '', maxlength: 60, list: instList, autocomplete: 'off' });
    const datalist = h('datalist', { id: instList });
    const fillInst = () => {
      clear(datalist);
      for (const n of [...new Set(entries.filter((e) => e.category === cat.value).map((e) => e.institution))].sort()) datalist.append(h('option', { value: n }));
    };
    cat.addEventListener('change', fillInst);
    fillInst();
    const detail = h('input', { id: uid('detail'), type: 'text', class: 'adm-input', 'data-field': 'detail', value: row?.detail ?? '', maxlength: 40, autocomplete: 'off' });

    // 학년도: 숫자 + 표기(그 학년도 / 이전 묶음 / 연도 없음)
    const year = h('input', { id: uid('year'), type: 'number', inputmode: 'numeric', class: 'adm-input', 'data-field': 'school_year', min: 2000, max: 2100, value: row?.school_year ?? '' });
    const mode = h(
      'select',
      { id: uid('mode'), class: 'adm-input', 'data-field': 'year_mode' },
      h('option', { value: 'exact' }, '그 학년도'),
      h('option', { value: 'before' }, '그 학년도 이전(옛 기록 묶음)'),
      h('option', { value: 'none' }, '연도 없음'),
    );
    mode.value = row ? (row.school_year === null ? 'none' : row.year_before ? 'before' : 'exact') : 'exact';
    const syncYear = () => {
      year.disabled = locked || mode.value === 'none';
      if (mode.value === 'none') year.value = '';
    };
    mode.addEventListener('change', syncYear);

    // 이름: 저장 전 가린 이름 미리보기. 자동 완성 기록을 남기지 않는다.
    const name = h('input', { id: uid('name'), type: 'text', class: 'adm-input', 'data-field': 'student_name', value: p?.student_name ?? '', maxlength: 20, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': '' });
    const preview = h('p', { class: 'adm-help adm-res-mask', id: uid('mask'), 'aria-live': 'polite', 'data-mask-preview': '' });
    const nameHelp = h('p', { class: 'adm-help', id: uid('name-help') }, row && !p ? T.nameUnknown : T.nameHelp);
    name.setAttribute('aria-describedby', `${preview.id} ${nameHelp.id}`);
    const syncMask = () => {
      const m = maskName(name.value);
      preview.textContent = m ? `방문자 화면에는 「${m}」${euroRo(m)} 보입니다.` : row ? `방문자 화면: ${row.masked_name}` : '';
    };
    name.addEventListener('input', syncMask);
    syncMask();

    const origin = h('input', { id: uid('origin'), type: 'text', class: 'adm-input', 'data-field': 'origin_school', value: row?.origin_school ?? '', maxlength: 20, autocomplete: 'off' });
    const grade = h('select', { id: uid('grade'), class: 'adm-input', 'data-field': 'origin_grade' }, h('option', { value: '' }, '없음'), [1, 2, 3, 4, 5, 6].map((g) => h('option', { value: String(g) }, String(g))));
    grade.value = row?.origin_grade ? String(row.origin_grade) : '';
    const prio = h('input', { id: uid('prio'), type: 'checkbox', class: 'adm-check__box', 'data-field': 'is_priority', checked: row?.is_priority ?? false });
    const early = h('input', { id: uid('early'), type: 'checkbox', class: 'adm-check__box', 'data-field': 'is_early', checked: row?.is_early ?? false });
    const memo = h('textarea', { id: uid('memo'), class: 'adm-input adm-textarea adm-textarea--short', 'data-field': 'memo', rows: 3, maxlength: 300, autocomplete: 'off' });
    memo.value = p?.memo ?? '';

    form.append(
      field('구분', 'req', cat),
      field('합격 학교 · 기관 · 대회', 'req', inst, datalist),
      field('세부', 'opt', detail, h('p', { class: 'adm-help' }, '영재교육원 과정이나 상 이름 등. 없으면 비웁니다.')),
      h('fieldset', { class: 'adm-fieldset' }, h('legend', {}, '합격 학년도'), field('학년도', year), field('표기', mode)),
      field('이름(실명)', 'req', name, preview, nameHelp),
      h('div', { class: 'adm-res-pair' }, field('출신 학교', 'opt', origin), field('학년', 'opt', grade)),
      h('p', { class: 'adm-help' }, '학교 줄임 이름을 적습니다. 방문자 화면에는 학교 뒤에 학년 숫자를 붙여 보입니다.'),
      h('div', { class: 'adm-field' }, h('label', { class: 'adm-check', for: prio.id }, prio, '우선선발'), h('label', { class: 'adm-check', for: early.id }, early, '조기합격')),
    );
    if (!row || p) form.append(field('비고', 'opt', memo, h('p', { class: 'adm-help' }, T.memoHelp)));
    syncYear();
    if (locked) for (const el of form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea')) el.disabled = true;

    const btn = (label: string, action: string, onclick: () => void, primary = false) =>
      h('button', { type: 'button', class: `adm-btn${primary ? ' adm-btn--primary' : ''}`, 'data-action': action, onclick }, label);
    const buttons: HTMLButtonElement[] = [];
    if (locked) buttons.push(btn('숨기기', 'unpublish', () => void hideRow()));
    else if (isNew) {
      buttons.push(btn('숨긴 채 저장', 'save', () => void save(false), true));
      if (isOwner) buttons.push(btn('저장하고 공개', 'save-publish', () => void save(true)));
    } else {
      buttons.push(btn('저장', 'save', () => void save(null), true));
      if (isOwner) buttons.push(row.is_visible ? btn('숨기기', 'unpublish', () => void hideRow()) : btn('고쳐서 공개', 'fix-publish', () => void save(true)));
    }
    const footer = h(
      'div',
      { class: 'adm-dialog__footer' },
      buttons,
      h('button', { type: 'button', class: 'adm-btn', onclick: () => dialog.close() }, '취소'),
      isOwner && row ? btn('지우기', 'delete', () => void remove()) : null,
    );
    footer.querySelector('[data-action="delete"]')?.classList.add('adm-btn--danger');
    dialog.append(
      h(
        'div',
        { class: 'adm-dialog__head' },
        // 잠긴 줄([열어 보기] — 운영실이 공개 중인 줄을 연 창)은 "보기", 고칠 수 있는 창은 "고치기"(설명회 창과 같은 꼴 — 다듬기 14)
        h('h2', { id: titleId, class: 'adm-dialog__title' }, isNew ? '합격 실적 한 건 넣기' : locked ? '합격 실적 보기' : '합격 실적 고치기'),
        h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': '닫기', onclick: () => dialog.close() }, '×'),
      ),
      form,
    );
    form.append(errorBox, footer);
    if (!isOwner && row) form.append(h('p', { class: 'adm-help', 'data-delete-note': '' }, T.managerDelete));
    form.addEventListener('submit', (ev) => ev.preventDefault());
    const back = () => (main.querySelector<HTMLElement>(row ? `[data-entry-id="${CSS.escape(row.id)}"] [data-row-edit]` : '[data-results-new]') ?? main.querySelector<HTMLElement>('[data-results-new]'))?.focus();
    dialog.addEventListener('close', () => {
      dialog.remove();
      back();
    });
    document.body.append(dialog);
    dialog.showModal();

    const busy = (on: boolean) => footer.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((b) => (b.disabled = on));
    /** 묶음 상자(창 맨 아래 단추 위)에 글. 걸린 칸은 칸 바로 아래에도 · 첫 칸으로 초점, 칸이 없으면 상자를 화면 안으로(../field-error.ts) */
    const fail = (msg: string, fields: [HTMLElement | null, string][] = []) => {
      errorBox.textContent = msg;
      errorBox.hidden = false;
      busy(false);
      if (!showFieldErrors(fields, { box: errorBox })) revealBox(errorBox);
    };
    let dupOk: string | null = null;

    function collect(): EntryInput | string {
      const center = ownCenter();
      if (!center) return '넣은 센터를 고르세요.';
      const ids = isOwner ? [center, ...ctx.centers.map((c) => c.id).filter((id) => id !== center && centerBoxes.get(id)?.checked)] : row ? row.center_ids : [center];
      const m = mode.value as YearMode;
      const y = year.value.trim() === '' ? null : Number(year.value);
      if (m !== 'none' && y === null) return '학년도를 적거나 표기에서 "연도 없음"을 고르세요.';
      const category = cat.value as ResultCategory;
      if (isNew && m === 'none' && !YEARLESS_CATEGORIES.includes(category)) return YEARLESS_TEXT;
      return {
        center_id: center,
        center_ids: ids,
        category,
        institution: inst.value,
        detail: detail.value.trim() === '' ? null : detail.value,
        school_year: m === 'none' ? null : y,
        year_before: m === 'before',
        // 고칠 때 실명을 읽지 못했고 비워 두었으면 그대로(검사만 통과시키고 보내지 않는다)
        student_name: name.value.trim() === '' && row && !p ? '그대로' : name.value,
        origin_school: origin.value.trim() === '' ? null : origin.value,
        origin_grade: grade.value ? Number(grade.value) : null,
        is_priority: prio.checked,
        is_early: early.checked,
        memo: memo.value.trim() === '' ? null : memo.value,
      };
    }

    /** publish: true = 공개로, false = 숨긴 채(새 줄), null = 공개 여부 그대로(고치기) */
    /** 빈 필수 칸: 오류를 한 번에 모두 — 칸마다 바로 아래 글(aria-invalid · aria-describedby), 첫 칸으로 초점 · 칸과 글이 보이게 굴림(재작업 2 → 2026-12-15 총괄 결정) */
    function missingRequired(): boolean {
      const need: [HTMLElement, string][] = [];
      if (centerSel && !centerSel.value) need.push([centerSel, '넣은 센터를 고르세요.']);
      if (inst.value.trim() === '') need.push([inst, '합격 학교 · 기관 · 대회를 적으세요.']);
      if (mode.value !== 'none' && year.value.trim() === '') need.push([year, '학년도를 적거나 표기에서 "연도 없음"을 고르세요.']);
      // 고칠 때 실명을 읽지 못했으면 비워 둘 수 있다(이름 그대로)
      if (name.value.trim() === '' && !(row && !p)) need.push([name, '이름(실명)을 적으세요.']);
      clearFieldErrors(form);
      if (!need.length) return false;
      fail(need.map(([, msg]) => msg).join(' '), need);
      return true;
    }

    async function save(publish: boolean | null): Promise<void> {
      errorBox.hidden = true;
      busy(true);
      if (missingRequired()) return;
      const v = collect();
      // 연도 없음을 고를 수 없는 구분: 표기 칸 아래에
      if (typeof v === 'string') return fail(v, v === YEARLESS_TEXT ? [[mode, v]] : []);
      const problems = checkEntryInput(v, ctx.centers.map((c) => c.id));
      if (problems.length) return fail(problems.join(' '));
      const visibleAfter = publish ?? row?.is_visible ?? false;
      if (visibleAfter) {
        const blocked = await blockedBy([v], `edit-${row?.id ?? 'new'}`, publish ? 'publish' : 'save');
        if (blocked) return fail(blocked);
      }
      // 고칠 때 실명을 비워 두었으면(읽지 못함) 이름이 그대로라 같은 줄 찾기를 하지 않는다
      const keepName = !!row && !p && name.value.trim() === '';
      const dups = keepName ? [] : duplicates(v, row?.id ?? null);
      const dupKey = `${row?.id ?? 'new'}|${inputKey(v)}`;
      if (dups.length && dupOk !== dupKey) {
        dupOk = dupKey;
        return fail(`${T.dup}(${[...new Set(dups.map((d) => ctx.centerName(d.center_id)))].join(' · ')}). ${T.dupTail}`);
      }
      if (isNew) {
        const r = await insertEntries(ctx.supabase, [{ ...v, is_visible: publish === true }]);
        if (!r.ok) return fail(r.message);
        return done(publish ? '저장하고 공개했습니다.' : '숨긴 채 저장했습니다.');
      }
      const patch: EntryPatch = {
        category: v.category,
        institution: v.institution,
        detail: v.detail,
        school_year: v.school_year,
        year_before: v.year_before,
        origin_school: v.origin_school,
        origin_grade: v.origin_grade,
        is_priority: v.is_priority,
        is_early: v.is_early,
      };
      if (isOwner) Object.assign(patch, { center_id: v.center_id, center_ids: v.center_ids });
      if (p || name.value.trim() !== '') patch.student_name = v.student_name;
      if (p) patch.memo = v.memo ?? null;
      if (publish === true) patch.is_visible = true;
      const r = await updateEntry(ctx.supabase, row.id, patch, row.updated_at);
      if (!r.ok) return fail(await whyNot(r, row.center_id));
      return done(publish ? '고쳐서 공개했습니다.' : '저장했습니다.');
    }

    async function hideRow(): Promise<void> {
      if (!row || !window.confirm('숨길까요? 방문자 화면과 숫자에서 빠집니다.')) return;
      busy(true);
      const r = await updateEntry(ctx.supabase, row.id, { is_visible: false }, row.updated_at);
      if (!r.ok) return fail(await whyNot(r, row.center_id));
      return done('숨겼습니다. 방문자 화면과 숫자에서 빠집니다.');
    }

    async function remove(): Promise<void> {
      if (!row || !window.confirm('이 실적을 지울까요? 되돌릴 수 없습니다.')) return;
      busy(true);
      const r = await deleteEntry(ctx.supabase, row.id);
      if (!r.ok) return fail(r.message);
      if (r.data === 0) return fail((await accessLostText(ctx.supabase, row.center_id)) ?? '지운 실적이 없습니다. 이미 지워졌을 수 있습니다.');
      return done('지웠습니다.');
    }

    async function done(msg: string): Promise<void> {
      dialog.close();
      toast(msg);
      refocus = back;
      await load();
    }
  }

  // ── 여러 줄 붙여넣기 ────────────────────────────────

  function openPaste(): void {
    const titleId = uid('dlg');
    const dialog = h('dialog', { class: 'adm-dialog adm-res-paste', 'aria-labelledby': titleId, 'data-paste-dialog': '' });
    const form = h('form', { class: 'adm-form', novalidate: true });
    const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-paste-error': '' });
    let centerSel: HTMLSelectElement | null = null;
    if (isOwner) {
      centerSel = h('select', { id: uid('pc'), class: 'adm-input', 'data-field': 'center_id' }, h('option', { value: '' }, '센터를 고르세요'), ctx.centers.map((c) => h('option', { value: c.id }, centerLabel(c))));
      centerSel.value = filter.center;
      form.append(field('넣은 센터', 'req', centerSel, h('p', { class: 'adm-help' }, '붙여 넣은 줄은 모두 이 센터 실적으로 숨긴 채 저장됩니다. 보일 센터 추가 · 공개는 저장한 뒤 목록에서 합니다.')));
    } else if (multi) {
      centerSel = h('select', { id: uid('pc'), class: 'adm-input', 'data-field': 'center_id' }, h('option', { value: '' }, '센터를 고르세요'), mine.map((c) => h('option', { value: c.id }, centerLabel(c))));
      centerSel.value = mine.some((c) => c.id === filter.center) ? filter.center : '';
      form.append(field('넣은 센터', 'req', centerSel, h('p', { class: 'adm-help' }, '붙여 넣은 줄은 모두 이 센터 실적으로 숨긴 채 저장됩니다.')));
    } else {
      form.append(h('p', { class: 'adm-card__meta' }, `넣은 센터 ${ctx.centerName(myCenter)}`));
    }
    const area = h('textarea', { id: uid('paste'), class: 'adm-input adm-textarea', rows: 8, autocomplete: 'off', spellcheck: 'false', 'data-paste-input': '' });
    form.append(field('붙여 넣을 줄', 'req', area, h('p', { class: 'adm-help', 'data-paste-help': '' }, T.pasteHelp)));
    const previewBtn = h('button', { type: 'button', class: 'adm-btn', 'data-action': 'preview' }, '미리보기');
    const summary = h('p', { class: 'adm-count', role: 'status', 'data-paste-summary': '' });
    // 넓은 표는 가로 스크롤 상자 안에(키보드로도 옮길 수 있게 초점을 받는다)
    const table = h('div', { class: 'adm-res-table', 'data-paste-preview': '', role: 'region', 'aria-label': '붙여 넣은 줄 미리보기', tabindex: '0' });
    const atomic = h('p', { class: 'adm-help', 'data-paste-atomic': '' }, T.pasteAtomic);
    const saveBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-action': 'save', disabled: true }, '숨긴 채 저장');
    form.append(h('div', { class: 'adm-form__actions' }, previewBtn), summary, table, atomic);
    const footer = h('div', { class: 'adm-dialog__footer' }, saveBtn, h('button', { type: 'button', class: 'adm-btn', onclick: () => dialog.close() }, '취소'));
    form.append(errorBox, footer);
    form.addEventListener('submit', (ev) => ev.preventDefault());
    dialog.append(
      h(
        'div',
        { class: 'adm-dialog__head' },
        h('h2', { id: titleId, class: 'adm-dialog__title' }, '합격 실적 여러 건 붙여넣기'),
        h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': '닫기', onclick: () => dialog.close() }, '×'),
      ),
      form,
    );
    const back = () => main.querySelector<HTMLElement>('[data-results-paste]')?.focus();
    dialog.addEventListener('close', () => {
      dialog.remove();
      back();
    });
    document.body.append(dialog);
    dialog.showModal();

    let rows: PasteRow[] = [];
    const stale = () => {
      if (!rows.length) return;
      rows = [];
      saveBtn.disabled = true;
      saveBtn.textContent = '숨긴 채 저장';
      summary.textContent = T.pasteStale;
    };
    area.addEventListener('input', stale);
    centerSel?.addEventListener('change', stale);

    previewBtn.addEventListener('click', () => {
      errorBox.hidden = true;
      clear(table);
      rows = [];
      saveBtn.disabled = true;
      saveBtn.textContent = '숨긴 채 저장';
      const center = isOwner || multi ? centerSel?.value ?? '' : myCenter ?? '';
      // 칸 오류: 그 칸 바로 아래 글만(건수 줄에 같은 글을 또 쓰지 않는다 — PR #149 후속). 걸린 칸이 없을 때만 건수 줄에
      clearFieldErrors(form);
      const stop = (el: HTMLElement | null, msg: string) => {
        summary.textContent = showFieldErrors([[el, msg]]) ? '' : msg;
      };
      if (!center) return stop(centerSel, '넣은 센터를 고르세요.');
      const parsed = parsePaste(area.value, center, ctx.centers.map((c) => c.id));
      if (parsed.tooMany !== null) return stop(area, `${parsed.tooMany}줄입니다. 한 번에 ${PASTE_MAX}줄까지 넣을 수 있습니다. 나눠서 붙여 넣으세요.`);
      if (!parsed.rows.length) return stop(area, '붙여 넣은 줄이 없습니다.');
      rows = parsed.rows;
      // 같은 줄 후보: 저장된 줄 · 이번에 붙여 넣은 다른 줄(경고만, 저장은 막지 않는다)
      const seen = new Map<string, number>();
      const warn = new Map<number, string>();
      for (const r of rows) {
        if (r.problems.length) continue;
        const key = inputKey(r.input);
        const old = duplicates(r.input, null);
        if (old.length) warn.set(r.line, `${T.dup}(${[...new Set(old.map((d) => ctx.centerName(d.center_id)))].join(' · ')})`);
        else if (seen.has(key)) warn.set(r.line, `${seen.get(key)}번째 줄과 같습니다`);
        if (!seen.has(key)) seen.set(key, r.line);
      }
      const bad = rows.filter((r) => r.problems.length).length;
      summary.textContent = `${rows.length}줄 가운데 문제 ${bad}줄${warn.size ? ` · 같은 실적 후보 ${warn.size}줄` : ''}${bad ? '. 문제 줄을 고쳐 다시 붙여 넣으세요.' : ''}`;
      table.append(previewTable(rows, warn));
      if (!bad) {
        saveBtn.disabled = false;
        saveBtn.textContent = `숨긴 채 ${rows.length}건 저장`;
      }
    });

    saveBtn.addEventListener('click', async () => {
      if (!rows.length || rows.some((r) => r.problems.length)) return;
      errorBox.hidden = true;
      saveBtn.disabled = true;
      previewBtn.disabled = true;
      const n = rows.length;
      const r = await insertEntries(ctx.supabase, rows.map((x) => x.input));
      previewBtn.disabled = false;
      if (!r.ok) {
        saveBtn.disabled = false;
        errorBox.textContent = r.message === INSERT_LOST_TEXT.unsure || r.message === INSERT_LOST_TEXT.already ? r.message : `저장하지 못했습니다. 한 줄이라도 거절되면 아무것도 저장되지 않으므로 이번 ${n}건은 하나도 저장되지 않았습니다. 이유: ${r.message}`;
        errorBox.hidden = false;
        revealBox(errorBox);
        return;
      }
      dialog.close();
      toast(`${r.data.length}건을 숨긴 채 저장했습니다.`);
      refocus = back;
      await load();
    });
  }

  function previewTable(rows: PasteRow[], warn: Map<number, string>): HTMLElement {
    const head = ['줄', '확인', '구분', '합격 학교', '세부', '학년도', '이름 → 방문자 화면', '출신', '표시'];
    return h(
      'table',
      { class: 'adm-res-grid' },
      h('caption', { class: 'sr-only' }, '붙여 넣은 줄 미리보기'),
      h('thead', {}, h('tr', {}, head.map((t) => h('th', { scope: 'col' }, t)))),
      h(
        'tbody',
        {},
        rows.map((r) => {
          const v = r.input;
          const okCat = isResultCategory(v.category);
          const masked = maskName(v.student_name);
          const state = r.problems.length ? r.problems.join(' ') : (warn.get(r.line) ?? '통과');
          return h(
            'tr',
            { 'data-paste-row': String(r.line), 'data-state': r.problems.length ? 'bad' : warn.has(r.line) ? 'warn' : 'ok', class: r.problems.length ? 'adm-res-grid__bad' : '' },
            h('th', { scope: 'row' }, String(r.line)),
            h('td', { 'data-paste-check': '' }, state),
            h('td', {}, okCat ? CATEGORY_INFO[v.category].label : (r.cells[1] ?? '')),
            h('td', {}, v.institution),
            h('td', {}, v.detail ?? ''),
            h('td', {}, v.school_year === null ? '연도 없음' : yearShort({ school_year: v.school_year ?? null, year_before: v.year_before === true })),
            h('td', {}, masked ? `${v.student_name.trim()} → ${masked}` : ''),
            h('td', {}, originLabel({ origin_school: v.origin_school ?? null, origin_grade: v.origin_grade ?? null }) ?? ''),
            h('td', {}, entryMarks({ is_priority: v.is_priority === true, is_early: v.is_early === true }).map((m) => m.long).join(' · ')),
          );
        }),
      ),
    );
  }

  // ── 학년도 보기 설정(원장님) ─────────────────────────

  function settingsSection(): HTMLElement {
    const sec = h('section', { class: 'adm-section adm-res-set', 'aria-labelledby': 'adm-res-set-t', 'data-results-settings': '' });
    const inner = h('div', {});
    const scopeSel = h('select', { id: uid('scope'), class: 'adm-input', 'data-field': 'scope' }, h('option', { value: SCOPE_ALL }, '통합'), ctx.centers.map((c) => h('option', { value: c.id }, centerLabel(c))));
    scopeSel.value = filter.center || SCOPE_ALL;
    sec.append(
      h('h2', { class: 'adm-h2', id: 'adm-res-set-t' }, '학년도 보기 설정'),
      h('p', { class: 'adm-help' }, T.settingsIntro),
      field('범위', scopeSel, h('p', { class: 'adm-help', 'data-scope-help': '' }, T.scopeHelp)),
      inner,
    );
    // 범위가 위 목록 거르기와 따로 놀던 것(점검 240 참고): 보이는 센터를 바꾸면 범위도 따라간다. 고치고 저장하지 않은 설정이 있으면 지우지 않게 그대로 둔다
    let dirty = false;
    inner.addEventListener('change', () => (dirty = true));
    // 읽기 차례 번호: 범위를 빨리 바꾸면 늦게 온 앞 범위 설정이 새 범위 칸에 붙지 않게(전에는 두 양식이 같이 붙을 수 있었다)
    let reading = 0;
    const show = async () => {
      const ticket = ++reading;
      dirty = false;
      clear(inner);
      const r = await readResultSettings(ctx.supabase, scopeSel.value);
      if (ticket !== reading) return;
      if (!r.ok) {
        inner.append(h('p', { class: 'adm-help', 'data-settings-preparing': r.reason }, `${RESULTS_PREPARING} ${r.reason === 'missing' ? '설정을 저장하는 자리가 서버에 아직 없습니다(준비 중).' : '설정을 읽지 못했습니다.'}`));
        return;
      }
      inner.append(settingsForm(r.data, () => (dirty = false)));
    };
    scopeSel.addEventListener('change', () => void show());
    followScope = (center) => {
      const next = center || SCOPE_ALL;
      if (dirty || scopeSel.value === next) return;
      scopeSel.value = next;
      void show();
    };
    void show();
    return sec;
  }

  function settingsForm(s: ResultSettings, onSaved: () => void): HTMLElement {
    const now = new Date().getFullYear();
    const maxYear = Math.max(now + 1, ...entries.map((e) => e.school_year ?? 0));
    const years = Array.from({ length: maxYear - 2014 }, (_, i) => maxYear - i);
    const form = h('form', { class: 'adm-form adm-form--page', novalidate: true, 'data-settings-form': s.scope });
    const name = uid('yv');
    const on = h('input', { type: 'radio', name, value: 'on', checked: s.year_view });
    const off = h('input', { type: 'radio', name, value: 'off', checked: !s.year_view });
    const current = h('select', { id: uid('cy'), class: 'adm-input', 'data-field': 'current_year' }, years.map((y) => h('option', { value: String(y) }, `${y}학년도`)));
    current.value = String(s.current_year ?? maxYear);
    const from = h('select', { id: uid('rf'), class: 'adm-input', 'data-field': 'range_from' }, years.map((y) => h('option', { value: String(y) }, `${y}학년도`)));
    from.value = String(s.range_from ?? Number(current.value) - 2);
    const boxes = new Map<PeriodKey, HTMLInputElement>(PERIOD_KEYS.map((k) => [k, h('input', { type: 'checkbox', class: 'adm-check__box', value: k, checked: s.periods.includes(k), 'data-period': k })]));
    const hints = new Map<PeriodKey, HTMLElement>(PERIOD_KEYS.map((k) => [k, h('span', { class: 'adm-help' })]));
    const label: Record<PeriodKey, string> = { this_year: '올해 실적만', last_year: '지난해 실적만', range: '기간 묶음' };
    const pv = h('ul', { class: 'adm-res-pv', 'data-settings-preview': '' });
    const errorBox = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });

    const value = (): ResultSettings => ({
      scope: s.scope,
      year_view: on.checked,
      periods: PERIOD_KEYS.filter((k) => boxes.get(k)?.checked),
      current_year: Number(current.value),
      range_from: boxes.get('range')?.checked ? Number(from.value) : null,
    });
    const sync = () => {
      const y = Number(current.value);
      hints.get('this_year')!.textContent = ` (${y}학년도)`;
      hints.get('last_year')!.textContent = ` (${y - 1}학년도)`;
      hints.get('range')!.textContent = ` (${from.value}~${y}학년도)`;
      clear(pv);
      for (const o of periodOptions(value())) pv.append(h('li', {}, o.label));
    };
    for (const el of [on, off, current, from, ...boxes.values()]) el.addEventListener('change', sync);

    form.append(
      h(
        'fieldset',
        { class: 'adm-fieldset' },
        h('legend', {}, '학년도별로 보기'),
        h('div', { class: 'adm-nl-segs', role: 'radiogroup', 'aria-label': '학년도별로 보기' }, h('label', {}, off, '끔(역대 누적만)'), h('label', {}, on, '켬')),
        h('p', { class: 'adm-help' }, T.yearViewHelp),
      ),
      h(
        'fieldset',
        { class: 'adm-fieldset' },
        h('legend', {}, '켰을 때 보여 줄 기간'),
        h('label', { class: 'adm-check' }, h('input', { type: 'checkbox', class: 'adm-check__box', checked: true, disabled: true }), '역대 누적', h('span', { class: 'adm-help' }, ' (늘 보임, 첫 화면)')),
        PERIOD_KEYS.map((k) => h('label', { class: 'adm-check' }, boxes.get(k)!, label[k], hints.get(k)!)),
        field('올해로 볼 학년도', current, h('p', { class: 'adm-help' }, T.currentYearHelp)),
        field('기간 묶음 시작 학년도', from),
      ),
      h('section', { class: 'adm-res-pvbox', 'aria-label': '방문자에게 보이는 기간 버튼' }, h('p', { class: 'adm-res-pvbox__t' }, '방문자에게 보이는 기간 버튼'), pv),
      errorBox,
      h(
        'div',
        { class: 'adm-form__actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn adm-btn--primary',
            'data-action': 'save-settings',
            onclick: async (ev: Event) => {
              const b = ev.currentTarget as HTMLButtonElement;
              errorBox.hidden = true;
              clearFieldErrors(form);
              const v = value();
              if (v.range_from !== null && v.current_year !== null && v.range_from > v.current_year) {
                errorBox.textContent = '기간 묶음 시작은 올해 학년도보다 뒤일 수 없습니다.';
                errorBox.hidden = false;
                showFieldErrors([[from, errorBox.textContent]], { box: errorBox });
                return;
              }
              b.disabled = true;
              const r = await saveResultSettings(ctx.supabase, v);
              b.disabled = false;
              if (!r.ok) {
                errorBox.textContent = r.message;
                errorBox.hidden = false;
                revealBox(errorBox);
                return;
              }
              onSaved();
              toast('설정을 저장했습니다.');
            },
          },
          '설정 저장',
        ),
      ),
    );
    sync();
    return form;
  }

  await load();
}

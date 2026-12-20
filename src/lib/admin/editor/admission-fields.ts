/**
 * 글 만들기 — 통합 입시정보(admission_info) 2걸음 입력 칸 조각(입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-C · 1-I W-E).
 * 자료 모양 · 검사는 src/lib/post-template.ts 한 곳(ADMISSION_INFO_FIELDS · validateAdmissionInfo)을 그대로 따른다. 이 파일은 입력 칸과 정리만 한다.
 * 화면(screens/write.ts)과 따로 둔 까닭: write.ts 의 다른 틀(W-C 메모 채우기 · W-D 소식지 · W-H 자료로 만들기)과 겹치지 않게 입시정보 칸을 한 곳에 모은다.
 *
 * - 처음에 보이는 칸: 분류(버튼 넷 — 필수) · "어떤 내용인가요?"(60자 — 필수) · "하고 싶은 말"(메모 1,000자).
 * - 나머지는 [학교 · 일정 · 참고 글 더 넣기] 를 펼쳐 넣는다(펼친 상태는 이 기기에 기억 — 값이 있으면 처음부터 펼침):
 *   대상 학교 0~10 · 일정 0~10줄(무엇 · 날짜 · 끝 날 · 시간 · 덧붙임) · 꼭 들어갈 요점 0~6 · 참고할 글 2,500자(남은 글자 수) · 출처 이름 + https 주소.
 * - 메모 · 참고 자료는 화면 메모리에만 둔다: 콜백으로 넘기고, 틀 자료(posts.template_data) · 기기 보관본(Draft)에 넣지 않는다(1-C · 1-G).
 *   참고 자료는 AI 요청(data.reference)과 post_sources.input(가린 뒤)에만 간다.
 * - 빈 학교 · 빈 요점 · 모든 칸이 빈 일정 줄은 저장 · AI 요청에서 버린다(admissionClean). "무엇"이 빈 일정 줄(날짜만 있음)은 검사가 그 칸을 알린다.
 * data-adm-fields · data-adm="열쇠"(category · topic · memo · more · schools.N · schedules.N.칸 · points.N · reference · source_name · source_url) ·
 * data-adm-category · data-adm-add · data-adm-drop · data-adm-ref-left 로 시험한다(__tests__/admission-write.e2e.mjs, 순수 함수는 __tests__/admission-fields.test.ts).
 */
import { ADMISSION_CATEGORIES } from '../../posts.ts';
import {
  ADMISSION_INFO_FIELDS,
  ADMISSION_INFO_LIMITS,
  ADMISSION_SCHEDULE_FIELDS,
  problemLine,
  validateAdmissionInfo,
  type AdmissionInfoData,
  type TemplateProblem,
} from '../../post-template.ts';
import { h, uid } from '../dom.ts';

/** 입시정보 참고 자료 · 메모 상한(서버 request.ts ADMISSION_LIMITS.reference · AI_INPUT_LIMITS.memo 와 같은 값) */
export const ADM_REFERENCE_MAX = 2500;
export const ADM_MEMO_MAX = 1000;

/** 이 조각 · 화면이 새로 쓰는 고정 글자(말투 기준 docs/19 — 합니다체, 부탁은 "~해 주세요") */
export const ADM_TEXT = {
  intro: '필수는 두 칸뿐입니다. 분류와 어떤 내용인지만 넣어도 AI 가 글을 만듭니다. 나머지는 비워 두면 글에 나오지 않습니다.',
  introOff: '필수는 두 칸뿐입니다. 분류와 어떤 내용인지 적고, 아래 본문 칸에 직접 써 주세요. 나머지는 비워 두면 글에 나오지 않습니다.',
  category: '어떤 입시인가요?',
  topic: '어떤 내용인가요?',
  topicHelp: `예: 2027학년도 과학고 자기주도학습전형 정리, ${ADMISSION_INFO_LIMITS.topic}자까지`,
  topicRequired: '어떤 내용인지 한 줄로 적어 주세요. 예: 2027학년도 과학고 자기주도학습전형 정리',
  categoryRequired: '어떤 입시인지 분류 버튼 하나를 눌러 주세요.',
  // 다섯 흐름 같은 이름(관리자 점검 ai-side-1221 G1 — 칸 자리는 주요 정보 걸음 그대로)
  memo: 'AI 에게 전할 말',
  /** AI 꺼짐: AI 에게 가지 않는 칸이라 앞서 이름 그대로 */
  memoOff: '하고 싶은 말',
  memoHelp: `예: 서류보다 면담 준비가 중요하다고 꼭 써 주세요. ${ADM_MEMO_MAX.toLocaleString('en-US')}자까지. 학생 이름 · 전화번호는 적지 마세요. 이 메모는 이 기기에 자동 보관하지 않습니다.`,
  more: '학교 · 일정 · 참고 글 더 넣기',
  moreNote: '선택',
  schools: '어느 학교 이야기인가요?',
  schoolsHelp: `예: 경기북과학고. 한 칸에 한 학교(${ADMISSION_INFO_LIMITS.school}자까지), ${ADMISSION_INFO_LIMITS.schools}개까지. 글 맨 위 "대상 학교" 상자에 보입니다.`,
  schoolAdd: '학교 더하기',
  schoolOne: (n: number) => `${n}번째 학교`,
  schedules: '일정',
  schedulesHelp: `예: 원서 접수 / 4월 1일 ~ 4월 3일. ${ADMISSION_INFO_LIMITS.schedules}줄까지. "주요 일정" 카드로 보입니다. 날짜 · 시간은 AI 에게 보내지 않습니다.`,
  schedulesHelpOff: `예: 원서 접수 / 4월 1일 ~ 4월 3일. ${ADMISSION_INFO_LIMITS.schedules}줄까지. "주요 일정" 카드로 보입니다.`,
  scheduleAdd: '일정 줄 더하기',
  scheduleOne: (n: number) => `${n}번째 일정`,
  points: '꼭 들어갈 요점',
  pointsHelp: `예: 1단계 서류 평가, 2단계 출석 면담. 한 줄에 하나(${ADMISSION_INFO_LIMITS.point}자까지), ${ADMISSION_INFO_LIMITS.points}줄까지. "전형 한눈에" 목록으로 보입니다.`,
  pointAdd: '요점 더하기',
  pointOne: (n: number) => `${n}번째 요점`,
  drop: '빼기',
  reference: '참고할 글 붙여 넣기',
  referenceHelp: '모집 요강에서 필요한 부분을 복사해 붙여 넣으세요. 방문자에게는 보이지 않습니다. 전화번호 · 이메일 · 학생 이름 모양은 가린 뒤 AI 에게 보냅니다. 이 글은 이 기기에 자동 보관하지 않습니다.',
  referenceHelpOff: '모집 요강에서 필요한 부분을 복사해 붙여 넣으세요. 방문자에게는 보이지 않습니다. 이 글은 이 기기에 자동 보관하지 않습니다.',
  referenceLeft: (n: number) => `남은 글자 ${n.toLocaleString('en-US')}자`,
  sourceName: '출처',
  sourceNameHelp: `예: 경기북과학고 2027학년도 입학전형 요강, ${ADMISSION_INFO_LIMITS.sourceName}자까지. 글 끝 "출처" 줄에 보입니다.`,
  sourceUrl: '출처 주소',
  sourceUrlHelp: 'https:// 로 시작하는 주소만 넣을 수 있습니다. 넣으면 출처 이름이 링크가 됩니다.',
  full: (max: number) => `${max}개까지 넣을 수 있습니다.`,
  /** 만들기 걸음(글 만들기 screens/write.ts) */
  aiIntro: 'AI 는 제목 · 요약 · 소제목 붙은 문단을 씁니다. 일정의 날짜 · 시간은 AI 에게 보내지 않고, 넣은 그대로 일정 카드가 보여 줍니다.',
  memoWhere: 'AI 에게 전할 말 · 참고할 글은 주요 정보 걸음에서 넣고 고칩니다.',
  /** 제목이 생기기 전 [임시저장](관리자 점검 ai-side-1221 G6 — 단추를 숨기지 않고 까닭을 알린다) */
  draftNeedsTitle: '입시정보는 제목이 생긴 뒤에 임시저장할 수 있습니다. [AI 로 글 만들기]로 만들거나 미리보기 걸음에서 제목을 넣으세요. 쓰던 내용은 이 기기에 자동 보관됩니다.',
  previewHelp: '분류 · 학교 · 일정 · 요점 · 출처 · 사진은 2단계 주요 정보에서 고칩니다.',
} as const;

/** 입력 칸 그대로의 값(빈 줄이 섞여 있을 수 있다). 기기 보관본(Draft.templateData)은 이 모양 — 참고 자료 · 메모는 없다 */
export interface AdmissionRaw {
  topic: string;
  schools: string[];
  schedules: AdmScheduleRow[];
  points: string[];
  source_name: string;
  source_url: string;
}
export interface AdmScheduleRow {
  label: string;
  start_date: string;
  end_date: string;
  time: string;
  note: string;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** (선택) 표시 — 필수 두 칸 밖은 모두 비워도 된다(ADM_TEXT.intro, 총괄 결정 D3) */
const OPT = () => h('span', { class: 'adm-req' }, ' (선택)');
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const SCHEDULE_KEYS = ['label', 'start_date', 'end_date', 'time', 'note'] as const;
type ScheduleKey = (typeof SCHEDULE_KEYS)[number];

export const emptySchedule = (): AdmScheduleRow => ({ label: '', start_date: '', end_date: '', time: '', note: '' });

/** 아무 값(서버 글 template_data · 기기 보관본)을 입력 칸 모양으로 읽는다. 모르는 칸(reference · memo 등)은 버린다 */
export function admissionRaw(v: unknown): AdmissionRaw {
  const r = rec(v);
  const list = (x: unknown): string[] => (Array.isArray(x) ? x.map(str) : []);
  const schedules = (Array.isArray(r.schedules) ? r.schedules : []).map((s) => {
    const o = rec(s);
    return { label: str(o.label), start_date: str(o.start_date), end_date: str(o.end_date), time: str(o.time), note: str(o.note) };
  });
  return { topic: str(r.topic), schools: list(r.schools), schedules, points: list(r.points), source_name: str(r.source_name), source_url: str(r.source_url) };
}

/** 정리한 자료 + 정리한 줄 → 입력 칸 줄(0부터) 대응표(검사 문제의 줄 번호 · 초점 칸을 화면 줄로 돌린다) */
export interface AdmissionCleaned {
  data: AdmissionInfoData;
  rows: { schools: number[]; schedules: number[]; points: number[] };
}

/**
 * 저장 · 검사 · AI 요청에 쓸 자료: 앞뒤 빈칸을 빼고, 빈 학교 · 빈 요점 · 모든 칸이 빈 일정 줄을 버린다(1-C — 빈 줄은 저장 때 버림).
 * "무엇"이 빈 일정 줄이라도 다른 칸에 값이 있으면 남긴다(검사가 "무엇을 적어 주세요"로 그 칸을 알린다). 아는 칸만 남긴다.
 */
export function admissionClean(raw: AdmissionRaw): AdmissionCleaned {
  const rows = { schools: [] as number[], schedules: [] as number[], points: [] as number[] };
  const keep = (list: string[], at: number[]) =>
    list.flatMap((x, i) => {
      const t = x.trim();
      if (!t) return [];
      at.push(i);
      return [t];
    });
  const schools = keep(raw.schools, rows.schools);
  const points = keep(raw.points, rows.points);
  const schedules = raw.schedules.flatMap((s, i) => {
    const row = { label: s.label.trim(), start_date: s.start_date.trim(), end_date: s.end_date.trim(), time: s.time.trim(), note: s.note.trim() };
    if (SCHEDULE_KEYS.every((k) => row[k] === '')) return [];
    rows.schedules.push(i);
    return [row];
  });
  return { data: { topic: raw.topic.trim(), schools, schedules, points, source_name: raw.source_name.trim(), source_url: raw.source_url.trim() }, rows };
}

/** 정리한 자료가 입력 칸에 하나라도 값이 있나(주제 빼고 — 펼침 칸을 처음부터 펼칠지) */
export function admissionMoreFilled(raw: AdmissionRaw, reference = ''): boolean {
  const d = admissionClean(raw).data;
  return d.schools.length > 0 || d.schedules.length > 0 || d.points.length > 0 || d.source_name !== '' || d.source_url !== '' || reference.trim() !== '';
}

const fieldLabel = (key: string) => ADMISSION_INFO_FIELDS.find((f) => f.key === key)?.label ?? key;
const scheduleKeyOf = (label: string | null): ScheduleKey => (ADMISSION_SCHEDULE_FIELDS.find((f) => f.label === label)?.key as ScheduleKey | undefined) ?? 'label';

/**
 * 검사 문제 하나 → 초점을 줄 칸 열쇠(data-adm). 목록 줄 번호(row, 1부터 — 정리한 자료 기준)는 입력 칸 줄로 돌린다.
 * 목록 전체 문제(줄 수 넘침 등)는 그 목록의 첫 줄, 모르는 문제는 주제 칸.
 */
export function problemKey(p: TemplateProblem, rows: AdmissionCleaned['rows']): string {
  const at = (list: number[]) => (p.row ? (list[p.row - 1] ?? 0) : 0);
  if (p.item === fieldLabel('schools')) return `schools.${at(rows.schools)}`;
  if (p.item === fieldLabel('points')) return `points.${at(rows.points)}`;
  if (p.item === '일정') return `schedules.${at(rows.schedules)}.${scheduleKeyOf(p.field)}`;
  if (p.field === fieldLabel('source_name')) return 'source_name';
  if (p.field === fieldLabel('source_url')) return 'source_url';
  return 'topic';
}

/** 문제 한 줄 — 줄 번호를 화면에 보이는 줄(입력 칸 차례)로 */
export function admissionProblemLine(p: TemplateProblem, rows: AdmissionCleaned['rows']): string {
  if (!p.row) return problemLine(p);
  const list = p.item === fieldLabel('schools') ? rows.schools : p.item === fieldLabel('points') ? rows.points : p.item === '일정' ? rows.schedules : null;
  const shown = list && list[p.row - 1] !== undefined ? list[p.row - 1] + 1 : p.row;
  return problemLine({ ...p, row: shown });
}

/**
 * 입시정보 칸 검사(화면 걸음 넘기기 · 임시저장 · 공개 전). draft = 임시저장: 주제가 비어도 막지 않는다(다른 칸이 틀리면 막음 — 틀린 자료는 저장되지 않으므로).
 * 분류는 posts.category 라 여기서 보지 않는다(화면이 먼저 본다). 걸리면 문구 · 칸 열쇠, 아니면 null.
 */
export function admissionProblem(raw: AdmissionRaw, draft = false): { message: string; key: string } | null {
  const { data, rows } = admissionClean(raw);
  if (!draft && data.topic === '') return { message: ADM_TEXT.topicRequired, key: 'topic' };
  const check = validateAdmissionInfo(draft && data.topic === '' ? { ...data, topic: '-' } : data);
  if (check.ok) return null;
  const first = check.problems[0];
  const more = check.problems.length > 1 ? ` 외 ${check.problems.length - 1}건` : '';
  return { message: `입시정보 자료를 고치세요: ${admissionProblemLine(first, rows)}${more}`, key: problemKey(first, rows) };
}

// ── 입력 칸 조각 ─────────────────────────────────────────

/** 펼침 상태를 기억하는 곳(이 기기) — 글 보관본(weiz.admin.draft…)과 다른 열쇠 */
export const ADM_MORE_KEY = 'weiz.admin.admission-more';

function moreStored(): boolean {
  try {
    return localStorage.getItem(ADM_MORE_KEY) === '1';
  } catch {
    return false;
  }
}
function storeMore(open: boolean): void {
  try {
    localStorage.setItem(ADM_MORE_KEY, open ? '1' : '0');
  } catch {
    // 저장소를 못 쓰면 기억하지 않는다
  }
}

export interface AdmissionPanel {
  el: HTMLElement;
  /** 입력 칸 그대로의 값 */
  value(): AdmissionRaw;
  /** 칸 열쇠(problemKey · 'category' · 'memo' · 'reference') → 초점을 줄 요소(접힌 칸이면 펼친다) */
  find(key: string): HTMLElement | null;
}

export function admissionFields(o: {
  initial: unknown;
  category: string;
  memo: string;
  reference: string;
  aiOff?: boolean;
  onData: (raw: AdmissionRaw) => void;
  onCategory: (category: string) => void;
  onMemo: (memo: string) => void;
  onReference: (reference: string) => void;
}): AdmissionPanel {
  const raw = admissionRaw(o.initial);
  const L = ADMISSION_INFO_LIMITS;
  const emit = () => o.onData({ ...raw, schools: [...raw.schools], points: [...raw.points], schedules: raw.schedules.map((s) => ({ ...s })) });

  // 분류(필수): 버튼 넷 가운데 하나. 다시 눌러도 풀리지 않는다(필수 칸)
  let category = o.category;
  const catLegend = uid('adm-cat');
  const catButtons = ADMISSION_CATEGORIES.map((c) =>
    h(
      'button',
      {
        type: 'button',
        class: 'adm-chip',
        'aria-pressed': String(category === c),
        'data-adm-category': c,
        onclick: () => {
          category = c;
          for (const b of catButtons) b.setAttribute('aria-pressed', String(b.dataset.admCategory === category));
          o.onCategory(c);
        },
      },
      c,
    ),
  );
  const catBox = h(
    'fieldset',
    { class: 'adm-field adm-fact-choice', 'data-adm': 'category' },
    h('legend', { id: catLegend }, ADM_TEXT.category, h('span', { class: 'adm-req' }, ' (필수)')),
    h('div', { class: 'adm-chips', role: 'group', 'aria-labelledby': catLegend }, catButtons),
  );

  /** 한 줄 칸 */
  const lineInput = (key: string, label: string, value: string, help: string | null, max: number, set: (v: string) => void, extra: Record<string, string> = {}, required = false) => {
    const id = uid(`adm-${key.replace(/\./g, '-')}`);
    const helpId = `${id}-help`;
    const input = h('input', {
      id,
      type: 'text',
      class: 'adm-input',
      maxlength: max,
      value,
      autocomplete: 'off',
      'data-adm': key,
      ...(help ? { 'aria-describedby': helpId } : {}),
      ...extra,
    });
    input.addEventListener('input', () => {
      set(input.value);
      emit();
    });
    return h(
      'div',
      { class: 'adm-field' },
      // 필수는 분류 · 어떤 내용 두 칸뿐(ADM_TEXT.intro) — 나머지는 (선택). 표시 모양은 총괄 결정 D3
      h('label', { for: id }, label, h('span', { class: 'adm-req' }, required ? ' (필수)' : ' (선택)')),
      input,
      help ? h('p', { class: 'adm-help', id: helpId }, help) : null,
    );
  };

  const topic = lineInput('topic', ADM_TEXT.topic, raw.topic, ADM_TEXT.topicHelp, L.topic, (v) => (raw.topic = v), { enterkeyhint: 'next' }, true);

  const memoId = uid('adm-memo');
  const memo = h('textarea', { id: memoId, class: 'adm-input adm-textarea adm-textarea--short', rows: 4, maxlength: ADM_MEMO_MAX, 'data-adm': 'memo', 'data-field': 'memo', 'aria-describedby': `${memoId}-help` });
  memo.value = o.memo;
  // 메모는 화면 상태에만(기기 보관본에 넣지 않음 — 콜백만)
  memo.addEventListener('input', () => o.onMemo(memo.value));
  const memoBox = h('div', { class: 'adm-field' }, h('label', { for: memoId }, o.aiOff ? ADM_TEXT.memoOff : ADM_TEXT.memo, OPT()), memo, h('p', { class: 'adm-help', id: `${memoId}-help` }, ADM_TEXT.memoHelp));

  // ── 펼침 칸 안: 글자 목록(학교 · 요점)
  const listBox = (key: 'schools' | 'points', legend: string, help: string, addLabel: string, one: (n: number) => string, max: number, each: number) => {
    const legendId = uid(`adm-${key}`);
    const ol = h('ol', { class: 'adm-topics', 'data-adm-list': key });
    const say = h('p', { class: 'adm-help', 'aria-live': 'polite', 'data-adm-say': key });
    const add = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-adm-add': key, 'aria-label': `${legend} — ${addLabel}` }, addLabel);
    const draw = (focusAt: number | null = null) => {
      ol.replaceChildren(
        ...raw[key].map((v, i) => {
          const id = uid(`adm-${key}-${i}`);
          const input = h('input', { id, type: 'text', class: 'adm-input', maxlength: each, value: v, autocomplete: 'off', 'data-adm': `${key}.${i}`, enterkeyhint: 'next' });
          input.addEventListener('input', () => {
            raw[key][i] = input.value;
            emit();
          });
          // Enter: 다음 줄로(없으면 새 줄 — 상한 안에서)
          input.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' || e.isComposing) return;
            e.preventDefault();
            const next = ol.querySelector<HTMLInputElement>(`[data-adm="${key}.${i + 1}"]`);
            if (next) next.focus();
            else if (raw[key].length < max) addRow();
          });
          return h(
            'li',
            { class: 'adm-topic' },
            h('label', { class: 'sr-only', for: id }, one(i + 1)),
            input,
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn adm-btn--small',
                'data-adm-drop': `${key}.${i}`,
                'aria-label': `${one(i + 1)} ${ADM_TEXT.drop}`,
                onclick: () => {
                  raw[key].splice(i, 1);
                  emit();
                  draw(Math.min(i, raw[key].length - 1));
                  if (!raw[key].length) add.focus();
                },
              },
              ADM_TEXT.drop,
            ),
          );
        }),
      );
      add.disabled = raw[key].length >= max;
      say.textContent = raw[key].length >= max ? ADM_TEXT.full(max) : '';
      if (focusAt !== null && focusAt >= 0) ol.querySelector<HTMLInputElement>(`[data-adm="${key}.${focusAt}"]`)?.focus();
    };
    const addRow = () => {
      if (raw[key].length >= max) return;
      raw[key].push('');
      emit();
      draw(raw[key].length - 1);
    };
    add.addEventListener('click', addRow);
    draw();
    return h(
      'fieldset',
      { class: 'adm-field adm-fieldset adm-fact-list', 'data-adm-group': key, 'aria-describedby': `${legendId}-help` },
      h('legend', { id: legendId }, legend, OPT()),
      h('p', { class: 'adm-help', id: `${legendId}-help` }, help),
      ol,
      add,
      say,
    );
  };

  // ── 일정 줄: 무엇(그 줄의 필수) · 날짜 · 끝 날 · 시간 · 덧붙임
  const schedBox = () => {
    const legendId = uid('adm-sched');
    const ol = h('ol', { class: 'adm-adm-scheds', 'data-adm-list': 'schedules' });
    const say = h('p', { class: 'adm-help', 'aria-live': 'polite', 'data-adm-say': 'schedules' });
    const add = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-adm-add': 'schedules' }, ADM_TEXT.scheduleAdd);
    const F = (k: ScheduleKey) => ADMISSION_SCHEDULE_FIELDS.find((f) => f.key === k);
    const cell = (i: number, k: ScheduleKey, type: 'text' | 'date' | 'time') => {
      const f = F(k);
      const id = uid(`adm-s${i}-${k}`);
      const input = h('input', {
        id,
        type,
        class: 'adm-input',
        value: raw.schedules[i][k],
        'data-adm': `schedules.${i}.${k}`,
        ...(type === 'text' ? { maxlength: f?.max ?? 40, autocomplete: 'off' } : {}),
      });
      const set = () => {
        raw.schedules[i][k] = input.value;
        emit();
      };
      input.addEventListener('input', set);
      input.addEventListener('change', set);
      return h('div', { class: 'adm-field' }, h('label', { for: id }, f?.label ?? k, k === 'label' ? h('span', { class: 'adm-req' }, ' (이 줄 필수)') : null), input);
    };
    const draw = (focusAt: number | null = null) => {
      ol.replaceChildren(
        ...raw.schedules.map((_, i) =>
          h(
            'li',
            { class: 'adm-adm-sched', 'data-adm-sched': String(i) },
            h('p', { class: 'adm-adm-sched__t' }, ADM_TEXT.scheduleOne(i + 1)),
            cell(i, 'label', 'text'),
            h('div', { class: 'adm-fact-pair' }, cell(i, 'start_date', 'date'), cell(i, 'end_date', 'date')),
            h('div', { class: 'adm-fact-pair' }, cell(i, 'time', 'time'), cell(i, 'note', 'text')),
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn adm-btn--small',
                'data-adm-drop': `schedules.${i}`,
                'aria-label': `${ADM_TEXT.scheduleOne(i + 1)} ${ADM_TEXT.drop}`,
                onclick: () => {
                  raw.schedules.splice(i, 1);
                  emit();
                  draw(Math.min(i, raw.schedules.length - 1));
                  if (!raw.schedules.length) add.focus();
                },
              },
              // 보이는 글자가 읽는 이름(aria-label "N번째 일정 빼기") 안에 들어 있어야 한다(axe label-content-name-mismatch)
              ADM_TEXT.drop,
            ),
          ),
        ),
      );
      add.disabled = raw.schedules.length >= L.schedules;
      say.textContent = raw.schedules.length >= L.schedules ? ADM_TEXT.full(L.schedules) : '';
      if (focusAt !== null && focusAt >= 0) ol.querySelector<HTMLInputElement>(`[data-adm="schedules.${focusAt}.label"]`)?.focus();
    };
    add.addEventListener('click', () => {
      if (raw.schedules.length >= L.schedules) return;
      raw.schedules.push(emptySchedule());
      emit();
      draw(raw.schedules.length - 1);
    });
    draw();
    return h(
      'fieldset',
      { class: 'adm-field adm-fieldset adm-fact-list', 'data-adm-group': 'schedules', 'aria-describedby': `${legendId}-help` },
      h('legend', { id: legendId }, ADM_TEXT.schedules, OPT()),
      h('p', { class: 'adm-help', id: `${legendId}-help` }, o.aiOff ? ADM_TEXT.schedulesHelpOff : ADM_TEXT.schedulesHelp),
      ol,
      add,
      say,
    );
  };

  // ── 참고할 글(2,500자, 남은 글자 수) — 화면 메모리에만
  const refId = uid('adm-ref');
  const ref = h('textarea', { id: refId, class: 'adm-input adm-textarea', rows: 6, maxlength: ADM_REFERENCE_MAX, 'data-adm': 'reference', 'aria-describedby': `${refId}-help ${refId}-left` });
  ref.value = o.reference;
  const left = h('p', { class: 'adm-help', id: `${refId}-left`, 'aria-live': 'polite', 'data-adm-ref-left': '' });
  const showLeft = () => {
    const n = ADM_REFERENCE_MAX - ref.value.length;
    left.textContent = ADM_TEXT.referenceLeft(Math.max(0, n));
    left.dataset.admRefLeft = String(Math.max(0, n));
  };
  showLeft();
  ref.addEventListener('input', () => {
    showLeft();
    o.onReference(ref.value);
  });
  const refBox = h('div', { class: 'adm-field' }, h('label', { for: refId }, ADM_TEXT.reference, OPT()), ref, h('p', { class: 'adm-help', id: `${refId}-help` }, o.aiOff ? ADM_TEXT.referenceHelpOff : ADM_TEXT.referenceHelp), left);

  const sourceName = lineInput('source_name', ADM_TEXT.sourceName, raw.source_name, ADM_TEXT.sourceNameHelp, L.sourceName, (v) => (raw.source_name = v));
  const sourceUrl = lineInput('source_url', ADM_TEXT.sourceUrl, raw.source_url, ADM_TEXT.sourceUrlHelp, L.sourceUrl, (v) => (raw.source_url = v), { type: 'url', inputmode: 'url', placeholder: 'https://' });

  const more = h(
    'details',
    { class: 'adm-fold adm-more-fold', open: admissionMoreFilled(raw, o.reference) || moreStored(), 'data-adm': 'more', 'data-more': 'admission_info' },
    h('summary', {}, h('span', { class: 'adm-more-fold__t' }, ADM_TEXT.more), h('span', { class: 'adm-fold__s' }, ADM_TEXT.moreNote)),
    h(
      'div',
      { class: 'adm-fold__body' },
      listBox('schools', ADM_TEXT.schools, ADM_TEXT.schoolsHelp, ADM_TEXT.schoolAdd, ADM_TEXT.schoolOne, L.schools, L.school),
      schedBox(),
      listBox('points', ADM_TEXT.points, ADM_TEXT.pointsHelp, ADM_TEXT.pointAdd, ADM_TEXT.pointOne, L.points, L.point),
      refBox,
      sourceName,
      sourceUrl,
    ),
  );
  more.addEventListener('toggle', () => storeMore(more.open));

  const el = h('div', { class: 'adm-adm-fields', 'data-adm-fields': '' }, h('p', { class: 'adm-help', 'data-adm-intro': '' }, o.aiOff ? ADM_TEXT.introOff : ADM_TEXT.intro), catBox, topic, memoBox, more);

  return {
    el,
    value: () => ({ ...raw, schools: [...raw.schools], points: [...raw.points], schedules: raw.schedules.map((s) => ({ ...s })) }),
    find: (key) => {
      if (key === 'category') return catButtons.find((b) => b.getAttribute('aria-pressed') === 'true') ?? catButtons[0] ?? null;
      const target = el.querySelector<HTMLElement>(`[data-adm="${key}"]`);
      if (target && more.contains(target)) more.open = true;
      return target;
    },
  };
}

/**
 * whub-ingest 요청 검사 · 정리(설계 design-prep.md 2.1 request.ts · 3.2). 순수 모듈(Deno · Node 둘 다).
 *
 * 공통 칸
 *   idempotency_key  1~128자, 영문 · 숫자 · . _ : - 만. 머리 idempotency-key(또는 x-whub-idempotency-key)가 오면 본문 값과 같아야 한다
 *   kind             'exam_analysis'(유형 A 내신 분석) | 'exam_honors'(유형 B 내신 우수자 이미지) | 'exam_honors_list'(유형 C 내신 우수자 명단)
 *   center_id        songdo · cheongna · baegot · gimpo · sanbon
 *   school_name      학교 이름 1~40자. 유형 B · C 는 "센터 전체"도 받는다
 *   grade            중1~중3 · 고1~고3. 유형 B · C 는 "전체" · "중등 전체"도 받는다
 *   year             2000~2100 정수
 *   semester         1학기 · 2학기
 *   exam_name        시험 이름 1~40자(예: 중간고사)
 *   subject          수학 · 과학
 *   title?           제목 1~200자(없으면 render.ts 가 만든다)
 *   summary?         요약 1~300자(없으면 render.ts 가 만든다)
 * 유형 A: analysis { overview, difficulty?, trend?, unit_weights?, study_tips?, total_questions?, form_dist?, difficulty_dist?, type_dist?, questions? }
 *         questions 한 줄 { no(1~200 또는 12자까지의 글, 겹치지 않음), difficulty, form, type, unit(이 넷은 빈 글 가능), note? } — 실패하면 field 에 analysis.questions[i].칸 까지 적는다.
 * 유형 B: consent_checked === true(필수), image { mime, data_base64 }(디코드 10MB · 머리 바이트 확인), caption?
 * 유형 C: consent_checked === true(필수), criteria(1~40자, 예: 90점 이상), caption?(300자), 그림 칸 없음,
 *         groups 1~4묶음 [{ label: 중1 · 중2 · 중3 · 고등(겹치지 않음), rows 1~200줄 }](전체 500줄까지),
 *         rows 한 줄 { name(가린 이름 2~20자), school(1~40자), grade(묶음에 맞는 학년), score(90~100, 소수 둘째 자리까지) }.
 *         요청 값은 받은 순서 그대로 둔다(멱등 비교) — 글을 그릴 때 묶음 안 줄을 학교 이름 가나다순으로 놓는다(render.ts sortRowsBySchool).
 *         가린 이름 꼴(가림 글자 O) · 학교 칸 꼴은 guard.ts 가 본다(실명일 수 있으면 422 — 이름 · 학교 글자는 응답에 넣지 않음).
 * 실패는 { code, status, field } — field 는 걸린 칸 자리(맨 위 칸 이름, 명단은 groups[i].rows[j].칸), 값은 싣지 않는다.
 * 모르는 칸은 버린다. 글자 칸은 NFC 로 맞추고 앞뒤 빈칸을 뗀다(보이지 않는 글자는 지우지 않는다 — guard.ts 가 막는다).
 */
import {
  ALLOWED_CENTERS,
  ALLOWED_GRADES,
  ALLOWED_SEMESTERS,
  ALLOWED_SUBJECTS,
  HONORS_ALL_SCHOOL,
  HONORS_EXTRA_GRADES,
  HONORS_LIST_GROUP_GRADES,
  HONORS_LIST_GROUPS,
  HONORS_LIST_LIMITS,
  IMAGE_EXT,
  IMAGE_MAX_BASE64,
  IMAGE_MAX_BYTES,
  type CenterId,
  type IngestKind,
} from './config.ts';

export interface UnitWeight {
  unit: string;
  /** 표에 그대로 쓸 글자(숫자면 "35%") */
  weight: string;
  note: string | null;
}

export interface DistRow {
  label: string;
  count: number;
  /** 표에 그대로 쓸 글자(숫자면 "81.8%") */
  ratio: string | null;
}

/** 문항 하나(번호 순서는 글을 그릴 때 맞춘다 — 받은 순서 그대로 둔다) */
export interface ExamQuestion {
  /** 1~200 정수 또는 짧은 글("서답형 1") */
  no: number | string;
  /** 난이도 · 형태 · 유형 · 단원: 적지 않았으면 빈 글 */
  difficulty: string;
  form: string;
  type: string;
  unit: string;
  /** 사람이 쓴 메모 */
  note: string | null;
}

export interface Analysis {
  overview: string;
  difficulty: string | null;
  trend: string | null;
  unit_weights: UnitWeight[];
  study_tips: string[];
  total_questions: number | null;
  form_dist: DistRow[];
  difficulty_dist: DistRow[];
  /** 유형 분포(일반/교과 · 융합 · 신경향 …) — 형태(객관식 · 서술형)는 form_dist */
  type_dist: DistRow[];
  questions: ExamQuestion[];
}

export interface IngestImage {
  mime: string;
  ext: string;
  /** 디코드한 바이트(저장소에 올릴 것). 기록 · 응답에 넣지 않는다 */
  bytes: Uint8Array;
}

interface Common {
  idempotency_key: string;
  center_id: CenterId;
  school_name: string;
  grade: string;
  year: number;
  semester: string;
  exam_name: string;
  subject: string;
  title: string | null;
  summary: string | null;
}

export interface AnalysisRequest extends Common {
  kind: 'exam_analysis';
  analysis: Analysis;
}

export interface HonorsRequest extends Common {
  kind: 'exam_honors';
  consent_checked: true;
  image: IngestImage;
  caption: string | null;
}

export interface HonorsListRow {
  /** 가린 이름(W-HUB 가 가려 보낸 값 그대로 — 꼴 검사는 guard.ts) */
  name: string;
  school: string;
  grade: string;
  score: number;
}

export interface HonorsListGroup {
  label: (typeof HONORS_LIST_GROUPS)[number];
  rows: HonorsListRow[];
}

export interface HonorsListRequest extends Common {
  kind: 'exam_honors_list';
  consent_checked: true;
  criteria: string;
  groups: HonorsListGroup[];
  caption: string | null;
}

export type IngestRequest = AnalysisRequest | HonorsRequest | HonorsListRequest;

/**
 * field: 걸린 칸 자리 — 본문 맨 위 칸 이름(center_id · image · analysis …), 유형 C 명단은 줄 · 칸까지(예: groups[1].rows[37].score).
 * 본문 전체가 틀린 bad_body 에는 없다. 값은 싣지 않는다.
 */
export type ParseResult = { ok: true; value: IngestRequest } | { ok: false; code: string; status: 400 | 413; field?: string };

/** 칸 길이 상한(코드 포인트) */
export const LIMITS = {
  key: 128,
  school: 40,
  exam: 40,
  title: 200,
  summary: 300,
  overview: 2000,
  difficulty: 100,
  trend: 2000,
  unitRows: 30,
  unit: 60,
  weight: 20,
  note: 100,
  tips: 10,
  tip: 200,
  distRows: 10,
  distLabel: 30,
  ratio: 20,
  caption: 300,
  totalQuestions: 200,
  questionNo: 12,
  questionDifficulty: 10,
  questionNote: 300,
} as const;

const KEY_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const len = (s: string) => [...s].length;
const clean = (s: string) => s.normalize('NFC').trim();
const includes = (list: readonly string[], v: unknown): v is string => typeof v === 'string' && list.includes(v);

/** 검사 실패(Node 의 타입 지우기 실행이 받지 못하는 매개변수 속성 꼴은 쓰지 않는다) */
class Bad extends Error {
  readonly code: string;
  readonly status: 400 | 413;
  field: string | undefined;
  constructor(code: string, status: 400 | 413 = 400, field?: string) {
    super(code);
    this.code = code;
    this.status = status;
    this.field = field;
  }
}

/** f 안에서 난 검사 실패에 칸 자리를 붙인다(이미 더 안쪽 자리가 붙었으면 그대로) */
function at<T>(field: string, f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof Bad && e.field === undefined) e.field = field;
    throw e;
  }
}

/** 필수 글자 칸: 글자 · 빈칸 아님 · 상한 안 */
function text(v: unknown, max: number, code: string): string {
  if (typeof v !== 'string') throw new Bad(code);
  const t = clean(v);
  if (t === '' || len(t) > max) throw new Bad(code);
  return t;
}

/** 선택 글자 칸: 없음 · null · 빈 글자는 null */
function optText(v: unknown, max: number, code: string): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw new Bad(code);
  const t = clean(v);
  if (t === '') return null;
  if (len(t) > max) throw new Bad(code);
  return t;
}

/** 비율 · 비중: 숫자(0~100)면 "n%", 글자면 그대로(20자까지) */
function percent(v: unknown, code: string): string {
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0 || v > 100) throw new Bad(code);
    return `${Math.round(v * 10) / 10}%`;
  }
  return text(v, LIMITS.ratio, code);
}

function optPercent(v: unknown, code: string): string | null {
  if (v === undefined || v === null || v === '') return null;
  return percent(v, code);
}

function list(v: unknown, max: number, code: string): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > max) throw new Bad(code);
  return v;
}

function distRows(v: unknown, labelKey: string, code: string): DistRow[] {
  return list(v, LIMITS.distRows, code).map((row) => {
    if (!isRecord(row)) throw new Bad(code);
    const count = row.count;
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || count > LIMITS.totalQuestions) throw new Bad(code);
    return { label: text(row[labelKey], LIMITS.distLabel, code), count, ratio: optPercent(row.ratio, code) };
  });
}

/** 문항 번호 글("서답형 1" · "서술형 2-(1)"): 글자 · 숫자로 시작하고 빈칸 · 괄호 · - . , · 만 더 쓴다(줄바꿈 · 마크업 글자 없음) */
const QUESTION_NO = /^[\p{L}\p{N}][\p{L}\p{N} ()\-.,·]*$/u;

function questionNo(v: unknown): number | string | null {
  let n = v;
  if (typeof v === 'string') {
    const t = clean(v);
    // "13" · "13번" 은 숫자 13 이다(같은 번호가 두 번 오면 아래에서 거절)
    const num = /^(\d+) *번?$/.exec(t);
    if (!num) return len(t) <= LIMITS.questionNo && QUESTION_NO.test(t) ? t.replace(/ +/g, ' ') : null;
    n = Number(num[1]);
  }
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= LIMITS.totalQuestions ? n : null;
}

/** 문항별 자료: 걸린 줄 · 칸 자리까지 알린다(25줄 가운데 어느 문항인지 W-HUB 가 찾을 수 있게) */
function parseQuestions(v: unknown): ExamQuestion[] {
  const seen = new Set<number | string>();
  return at('analysis.questions', () => list(v, LIMITS.totalQuestions, 'bad_questions')).map((row, i) => {
    const f = `analysis.questions[${i}]`;
    if (!isRecord(row)) throw new Bad('bad_questions', 400, f);
    const no = questionNo(row.no);
    if (no === null || seen.has(no)) throw new Bad('bad_question_no', 400, `${f}.no`);
    seen.add(no);
    return {
      no,
      difficulty: at(`${f}.difficulty`, () => optText(row.difficulty, LIMITS.questionDifficulty, 'bad_question_difficulty') ?? ''),
      form: at(`${f}.form`, () => optText(row.form, LIMITS.distLabel, 'bad_question_form') ?? ''),
      type: at(`${f}.type`, () => optText(row.type, LIMITS.distLabel, 'bad_question_type') ?? ''),
      unit: at(`${f}.unit`, () => optText(row.unit, LIMITS.unit, 'bad_question_unit') ?? ''),
      note: at(`${f}.note`, () => optText(row.note, LIMITS.questionNote, 'bad_question_note')),
    };
  });
}

function parseAnalysis(v: unknown): Analysis {
  if (!isRecord(v)) throw new Bad('bad_analysis');
  let total: number | null = null;
  if (v.total_questions !== undefined && v.total_questions !== null) {
    const n = v.total_questions;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1 || n > LIMITS.totalQuestions) throw new Bad('bad_total_questions');
    total = n;
  }
  return {
    overview: text(v.overview, LIMITS.overview, 'bad_overview'),
    difficulty: optText(v.difficulty, LIMITS.difficulty, 'bad_difficulty'),
    trend: optText(v.trend, LIMITS.trend, 'bad_trend'),
    unit_weights: list(v.unit_weights, LIMITS.unitRows, 'bad_unit_weights').map((row) => {
      if (!isRecord(row)) throw new Bad('bad_unit_weights');
      return {
        unit: text(row.unit, LIMITS.unit, 'bad_unit_weights'),
        weight: percent(row.weight, 'bad_unit_weights'),
        note: optText(row.note, LIMITS.note, 'bad_unit_weights'),
      };
    }),
    study_tips: list(v.study_tips, LIMITS.tips, 'bad_study_tips').map((t) => text(t, LIMITS.tip, 'bad_study_tips')),
    total_questions: total,
    form_dist: distRows(v.form_dist, 'form', 'bad_form_dist'),
    difficulty_dist: distRows(v.difficulty_dist, 'level', 'bad_difficulty_dist'),
    type_dist: distRows(v.type_dist, 'label', 'bad_type_dist'),
    questions: parseQuestions(v.questions),
  };
}

/** 점수: 90~100 의 유한한 수, 소수는 둘째 자리까지(95.333… 처럼 끝없는 값은 받지 않는다). 90 미만은 따로 알린다 */
function score(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Bad('bad_score');
  if (v < HONORS_LIST_LIMITS.scoreMin) throw new Bad('score_below_min');
  if (v > HONORS_LIST_LIMITS.scoreMax) throw new Bad('bad_score');
  if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) throw new Bad('bad_score');
  return v;
}

/** 유형 C 명단 묶음(설명은 맨 위 머리말). 줄 수는 배열 길이로 먼저 본다(줄을 하나씩 보기 전에) */
function parseGroups(v: unknown): HonorsListGroup[] {
  const L = HONORS_LIST_LIMITS;
  if (!Array.isArray(v) || v.length < 1 || v.length > L.groups) throw new Bad('bad_groups');
  let total = 0;
  v.forEach((g, i) => {
    const gf = `groups[${i}]`;
    if (!isRecord(g)) throw new Bad('bad_groups', 400, gf);
    if (!Array.isArray(g.rows) || g.rows.length < 1) throw new Bad('bad_groups', 400, `${gf}.rows`);
    if (g.rows.length > L.groupRows) throw new Bad('too_many_rows', 400, `${gf}.rows`);
    total += g.rows.length;
  });
  if (total > L.totalRows) throw new Bad('too_many_rows', 400, 'groups');
  const seen = new Set<string>();
  return (v as Record<string, unknown>[]).map((g, i) => {
    const gf = `groups[${i}]`;
    const label = typeof g.label === 'string' ? clean(g.label) : g.label;
    if (!includes(HONORS_LIST_GROUPS, label) || seen.has(label)) throw new Bad('bad_group_label', 400, `${gf}.label`);
    seen.add(label);
    const grades = HONORS_LIST_GROUP_GRADES[label as HonorsListGroup['label']];
    const rows = (g.rows as unknown[]).map((row, j): HonorsListRow => {
      const rf = `${gf}.rows[${j}]`;
      if (!isRecord(row)) throw new Bad('bad_row', 400, rf);
      const name = typeof row.name === 'string' ? clean(row.name) : null;
      if (name === null || len(name) < L.name.min || len(name) > L.name.max) throw new Bad('bad_row_name', 400, `${rf}.name`);
      const grade = typeof row.grade === 'string' ? clean(row.grade) : row.grade;
      if (!includes(grades, grade)) throw new Bad('bad_row_grade', 400, `${rf}.grade`);
      const school = at(`${rf}.school`, () => text(row.school, L.school, 'bad_row_school'));
      return { name, school, grade, score: at(`${rf}.score`, () => score(row.score)) };
    });
    return { label: label as HonorsListGroup['label'], rows };
  });
}

/** base64 → 바이트(검사가 끝난 글자만 넣는다) */
export function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** 파일 머리 바이트가 mime 과 맞나(JPEG FF D8 FF · PNG 89 50 4E 47 0D 0A 1A 0A · WEBP "RIFF"…"WEBP" — ai-extract magicMatches 와 같은 기준) */
export function magicMatches(mime: string, head: ArrayLike<number>): boolean {
  const ascii = (from: number, s: string) => [...s].every((c, i) => head[from + i] === c.charCodeAt(0));
  switch (mime) {
    case 'image/jpeg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case 'image/png':
      return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => head[i] === b);
    case 'image/webp':
      return ascii(0, 'RIFF') && ascii(8, 'WEBP');
    default:
      return false;
  }
}

/** 이미지 칸 검사(설계 3.2 단계 2~6). 크기는 글자 수로 먼저 본다(큰 글자를 정규식 · 디코드에 넣기 전에) */
function parseImage(v: unknown): IngestImage {
  if (!isRecord(v)) throw new Bad('bad_image');
  const mime = typeof v.mime === 'string' ? v.mime.trim().toLowerCase() : '';
  if (!(mime in IMAGE_EXT)) throw new Bad('bad_image_type');
  if (typeof v.data_base64 !== 'string') throw new Bad('bad_image');
  let data = v.data_base64;
  const head = /^data:([a-z/+.-]+);base64,/i.exec(data.slice(0, 80));
  if (head) {
    if (head[1].toLowerCase() !== mime) throw new Bad('image_mismatch');
    data = data.slice(head[0].length);
  }
  if (data.length === 0) throw new Bad('image_empty');
  if (data.length > IMAGE_MAX_BASE64) throw new Bad('image_too_large', 413);
  if (data.length % 4 !== 0 || !BASE64_RE.test(data)) throw new Bad('bad_image');
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64(data);
  } catch {
    throw new Bad('bad_image');
  }
  if (bytes.length === 0) throw new Bad('image_empty');
  if (bytes.length > IMAGE_MAX_BYTES) throw new Bad('image_too_large', 413);
  if (!magicMatches(mime, bytes.subarray(0, 12))) throw new Bad('image_mismatch');
  return { mime, ext: IMAGE_EXT[mime], bytes };
}

/**
 * 요청 본문(JSON 을 읽은 값) 검사. headerKey 는 머리 idempotency-key 값(없으면 null).
 * 실패 코드는 응답에 그대로 싣는다(보낸 글자는 싣지 않는다).
 */
export function parseRequest(body: unknown, headerKey: string | null = null): ParseResult {
  try {
    return { ok: true, value: parse(body, headerKey) };
  } catch (e) {
    if (e instanceof Bad) return e.field === undefined ? { ok: false, code: e.code, status: e.status } : { ok: false, code: e.code, status: e.status, field: e.field };
    throw e;
  }
}

function parse(body: unknown, headerKey: string | null): IngestRequest {
  if (!isRecord(body)) throw new Bad('bad_body');

  const key = body.idempotency_key;
  if (typeof key !== 'string' || !KEY_RE.test(key)) throw new Bad('bad_idempotency_key', 400, 'idempotency_key');
  const hk = (headerKey ?? '').trim();
  if (hk !== '' && hk !== key) throw new Bad('idempotency_key_mismatch', 400, 'idempotency_key');

  const kind = body.kind;
  if (kind !== 'exam_analysis' && kind !== 'exam_honors' && kind !== 'exam_honors_list') throw new Bad('bad_kind', 400, 'kind');
  /** 유형 B · C(우수자): 범위 학교 · 학년을 받는다 */
  const honors = (kind as IngestKind) !== 'exam_analysis';

  if (!includes(ALLOWED_CENTERS, body.center_id)) throw new Bad('bad_center', 400, 'center_id');
  const center_id = body.center_id as CenterId;

  const school_name = at('school_name', () => text(body.school_name, LIMITS.school, 'bad_school'));
  if (school_name === HONORS_ALL_SCHOOL && !honors) throw new Bad('bad_school', 400, 'school_name');

  const grade = typeof body.grade === 'string' ? clean(body.grade) : body.grade;
  const gradeOk = includes(ALLOWED_GRADES, grade) || (honors && includes(HONORS_EXTRA_GRADES, grade));
  if (!gradeOk) throw new Bad('bad_grade', 400, 'grade');

  const year = body.year;
  if (typeof year !== 'number' || !Number.isSafeInteger(year) || year < 2000 || year > 2100) throw new Bad('bad_year', 400, 'year');
  if (!includes(ALLOWED_SEMESTERS, body.semester)) throw new Bad('bad_semester', 400, 'semester');
  const exam_name = at('exam_name', () => text(body.exam_name, LIMITS.exam, 'bad_exam_name'));
  if (!includes(ALLOWED_SUBJECTS, body.subject)) throw new Bad('bad_subject', 400, 'subject');

  const common: Common = {
    idempotency_key: key,
    center_id,
    school_name,
    grade: grade as string,
    year,
    semester: body.semester as string,
    exam_name,
    subject: body.subject as string,
    title: at('title', () => optText(body.title, LIMITS.title, 'bad_title')),
    summary: at('summary', () => optText(body.summary, LIMITS.summary, 'bad_summary')),
  };

  if (!honors) return { ...common, kind: 'exam_analysis', analysis: at('analysis', () => parseAnalysis(body.analysis)) };

  if (body.consent_checked !== true) throw new Bad('consent_required', 400, 'consent_checked');
  const caption = at('caption', () => optText(body.caption, LIMITS.caption, 'bad_caption'));
  if (kind === 'exam_honors_list') {
    const criteria = at('criteria', () => text(body.criteria, HONORS_LIST_LIMITS.criteria, 'bad_criteria'));
    return { ...common, kind: 'exam_honors_list', consent_checked: true, criteria, groups: at('groups', () => parseGroups(body.groups)), caption };
  }
  return { ...common, kind: 'exam_honors', consent_checked: true, image: at('image', () => parseImage(body.image)), caption };
}

/**
 * 사실 대조(점수표 나 "사실 일치"·"빠짐 없음", docs/18 4절) — 순수 함수.
 * 자동화 도구가 운영실 입력과 생성 결과를 기계로 대조할 때 그대로 쓴다. DOM·네트워크 없음.
 *
 * 뽑는 사실: 날짜 · 시간 · 학년 · 전화번호 · 숫자(단위 포함) · 이름 후보(사람 이름·학교·기관)
 *   extractFacts(text)                 → { dates, times, grades, phones, numbers, names }
 *   compareFacts(input, output, opts)  → { added, missing, counts }   added = 입력에 없는데 결과에 있는 것(지어냄)
 *
 * 판정 원칙: 결과의 사실은 입력에 있어야 한다. 입력은 글자 또는 객체(값을 모두 이어 붙여 본다).
 * 같은 뜻의 다른 표기(2026.12.5 / 12월 5일 / 12/5, 오후 3시 / 15:00, 중학교 2학년 / 중2)는 같은 값으로 바꿔 비교한다.
 * DB 시각 글자(ISO, 예 2026-12-20T01:00:00Z)는 한국 시각(2026-12-20 10:00)으로 바꿔 뽑는다 — events.event_at 을 그대로 shown 에 넘겨도 된다.
 */
import { personNameMatches } from '../../src/lib/ai-guard.ts';
import { phoneKey, phonePattern } from '../../src/lib/privacy-patterns.ts';

/** 객체·배열 입력을 대조용 글자로 */
export function flatten(input) {
  if (input == null) return '';
  if (typeof input === 'string') return input;
  if (typeof input === 'number' || typeof input === 'boolean') return String(input);
  if (Array.isArray(input)) return input.map(flatten).join('\n');
  if (typeof input === 'object') return Object.values(input).map(flatten).join('\n');
  return '';
}

const pad = (n) => String(n).padStart(2, '0');

/** 이름 앞에 와도 이름이 아닌 말(“모든 학생”, “재원 학생” 등) */
const NOT_NAMES = new Set(
  '모든 우리 재원 참가 신입 해당 많은 여러 전체 초등 중등 고등 재학 합격 예비 일반 영재 우수 지원 희망 담당 대표 학부모 수강 기존 신규 현역 졸업 각반 담임 다른 같은 이번 지난 다음 올해 작년 내년 수학 과학 상담 원장 센터 학원 교육 진단 영재원 학교 반별 개별 소수 정원 대상 학년별 해당반 학생 선생님 친구 여러분 부모님'.split(' '),
);

const SCHOOL_SUFFIX = '(?:과학영재학교|영재학교|과학고등학교|과학고|외국어고등학교|외고|국제고|자율형사립고|자사고|고등학교|중학교|초등학교|영재교육원|대학교)';

/** ISO 시각(끝에 Z · +09:00 같은 시간대가 있으면 한국 시각으로 바꿈, 없으면 그 값 그대로) → "2026-12-20 10:00" */
const ISO_RE = /(?<!\d)(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?(?!\d)/g;
export function isoToKst(text) {
  return text.replace(ISO_RE, (m, y, mo, d, h, mi, zone) => {
    if (!zone) return `${y}-${mo}-${d} ${h}:${mi}`;
    const t = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:00${zone === 'Z' ? 'Z' : zone.replace(/^([+-]\d{2}):?(\d{2})$/, '$1:$2')}`);
    if (Number.isNaN(t)) return m;
    const k = new Date(t + 9 * 3600 * 1000);
    return `${k.getUTCFullYear()}-${pad(k.getUTCMonth() + 1)}-${pad(k.getUTCDate())} ${pad(k.getUTCHours())}:${pad(k.getUTCMinutes())}`;
  });
}

/**
 * 글자에서 사실을 뽑는다. 각 사실: { kind, key, text, alts? }
 *   key  : 비교용 정규 값. alts: 같다고 볼 다른 값(예: 오전·오후가 없는 "3시" → 03:00, 15:00)
 */
export function extractFacts(source) {
  let text = isoToKst(flatten(source).normalize('NFC'));
  const facts = { dates: [], times: [], grades: [], phones: [], numbers: [], names: [] };
  // 뽑은 자리는 지워(같은 길이 공백) 숫자로 다시 뽑히지 않게 한다.
  const take = (re, fn) => {
    text = text.replace(re, (...m) => {
      fn(m);
      return ' '.repeat(m[0].length);
    });
  };

  // 전화번호
  take(phonePattern(), (m) => facts.phones.push({ kind: 'phone', key: phoneKey(m), text: m[0] }));

  // 날짜: 2026-12-05 · 2026.12.5 · 2026년 12월 5일 · 2026/12/05
  take(/(?<!\d)(20\d{2})\s*(?:[.\-/]|년)\s*(\d{1,2})\s*(?:[.\-/]|월)\s*(\d{1,2})\s*일?(?:\s*\([월화수목금토일]\))?(?!\d)/g, (m) =>
    facts.dates.push({ kind: 'date', key: `${pad(m[2])}-${pad(m[3])}`, year: Number(m[1]), text: m[0] }),
  );
  // 날짜: 12월 5일
  take(/(?<!\d)(\d{1,2})\s*월\s*(\d{1,2})\s*일(?:\s*\([월화수목금토일]\))?/g, (m) => facts.dates.push({ kind: 'date', key: `${pad(m[1])}-${pad(m[2])}`, text: m[0] }));
  // 날짜: 12/5(토) · 12.5(토) — 요일 괄호가 있을 때만(분수·소수와 헷갈리지 않게)
  take(/(?<!\d)(\d{1,2})\s*[/.]\s*(\d{1,2})\s*\(([월화수목금토일])\)/g, (m) => facts.dates.push({ kind: 'date', key: `${pad(m[1])}-${pad(m[2])}`, text: m[0] }));
  // 날짜: 12/5 (요일 없이, 앞뒤가 숫자·점이 아닐 때)
  take(/(?<![\d./])(1[0-2]|0?[1-9])\/([12]\d|3[01]|0?[1-9])(?![\d./])/g, (m) => facts.dates.push({ kind: 'date', key: `${pad(m[1])}-${pad(m[2])}`, text: m[0] }));

  // 시간: 15:00 · 오후 3시 30분 · 3시 반
  const timeFact = (ampm, h, min, raw) => {
    let hour = Number(h);
    const mm = pad(min ?? 0);
    if (ampm === '오후' && hour < 12) hour += 12;
    if (ampm === '오전' && hour === 12) hour = 0;
    const key = `${pad(hour)}:${mm}`;
    const alts = !ampm && hour >= 1 && hour <= 11 ? [`${pad(hour + 12)}:${mm}`] : !ampm && hour === 12 ? ['00:' + mm] : [];
    facts.times.push({ kind: 'time', key, alts, text: raw });
  };
  take(/(오전|오후)?\s*(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)/g, (m) => timeFact(m[1], m[2], m[3], m[0]));
  take(/(오전|오후)?\s*(?<!\d)(1[0-2]|0?\d)\s*시(?!간)(?:\s*(반)|\s*([0-5]?\d)\s*분)?/g, (m) => timeFact(m[1], m[2], m[3] ? 30 : m[4], m[0]));

  // 학년: 초4~6 · 초4–중2 · 중학교 2학년 · 고1 · 3학년
  const LEVEL = { 초: '초', 초등: '초', 초등학교: '초', 중: '중', 중등: '중', 중학교: '중', 고: '고', 고등: '고', 고등학교: '고' };
  const order = ['초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1', '고2', '고3'];
  const gradeKey = (lv, n) => `${LEVEL[lv] ?? '?'}${n}`;
  take(/(초등학교|초등|중학교|중등|고등학교|고등|초|중|고)\s*([1-6])\s*(?:학년)?\s*[~\-–]\s*(초등학교|초등|중학교|중등|고등학교|고등|초|중|고)?\s*([1-6])\s*(?:학년)?/g, (m) => {
    const a = gradeKey(m[1], m[2]);
    const b = gradeKey(m[3] ?? m[1], m[4]);
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia >= 0 && ib >= ia) for (const g of order.slice(ia, ib + 1)) facts.grades.push({ kind: 'grade', key: g, text: m[0] });
  });
  take(/(초등학교|초등|중학교|중등|고등학교|고등)\s*([1-6])\s*학년/g, (m) => facts.grades.push({ kind: 'grade', key: gradeKey(m[1], m[2]), text: m[0] }));
  take(/(?<![가-힣])(초|중|고)\s*([1-6])(?![\d가-힣])/g, (m) => facts.grades.push({ kind: 'grade', key: gradeKey(m[1], m[2]), text: m[0] }));
  take(/(?<!\d)([1-6])\s*학년(?!도)/g, (m) => facts.grades.push({ kind: 'grade', key: `?${m[1]}`, text: m[0] }));

  // 이름 후보: 학교·기관, 사람(○○ 학생 / ○○○ 선생님 — AI 문장 검사 규칙 ⑦ 의 "확실" 판정과 같은 함수). 가려 쓴 이름(김○○)은 이름으로 보지 않는다.
  for (const m of text.matchAll(new RegExp(`([가-힣]{1,12}${SCHOOL_SUFFIX})`, 'g'))) {
    const name = m[1];
    if (NOT_NAMES.has(name.replace(new RegExp(`${SCHOOL_SUFFIX}$`), ''))) continue;
    facts.names.push({ kind: 'name', key: name, text: name });
  }
  // 직함 + 이름("원장 김가짜")은 ⑦ 의 "의심"이라 뽑지 않는다(2026-12-10 두 단 결정 — 확실만 사실로 센다).
  for (const m of personNameMatches(text)) {
    if (NOT_NAMES.has(m.name)) continue;
    facts.names.push({ kind: 'name', key: m.name, text: m.match.trim(), suffix: m.suffix });
  }

  // 숫자(단위 포함). 학년도·연도·횟수·인원·비율·금액 등
  const UNIT = '(?:학년도|만원|만 원|원|명|개월|개|회|차|%|퍼센트|주|시간|분|초|년|기|등|점|쪽|문항|과목|반|건|위|곳|일|층|호실|호|관|동|번|권|장|단계|레벨|급)';
  for (const m of text.matchAll(new RegExp(`(?<![\\d.])(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)\\s*(${UNIT})?`, 'g'))) {
    const value = Number(m[1].replace(/,/g, ''));
    const unit = (m[2] ?? '').replace(/\s/g, '').replace('퍼센트', '%');
    facts.numbers.push({ kind: 'number', key: `${value}${unit}`, value, unit, text: m[0].trim() });
  }
  return facts;
}

const KINDS = ['dates', 'times', 'grades', 'phones', 'numbers', 'names'];

/**
 * 입력과 결과 대조.
 *   opts.allow : 입력에 없어도 결과에 있어도 되는 글자 목록(예: 센터 대표 전화, 글 발행 연도). 결과 사실의 text·key 가 여기 있으면 통과.
 *   opts.keyFacts : 빠짐 없음에서 셀 입력 사실 종류(기본: 날짜·시간·학년·전화·숫자·이름 모두)
 *   opts.shown : 글 틀이 문장 밖에서 보여 주는 값(일정 상자 · 반 목록 표 칸, 글자 또는 객체). 입력 사실이 여기 있으면 빠짐으로 세지 않는다
 *                (AI 문장은 원칙 1 로 날짜 · 시간 · 숫자를 쓰지 않으므로 — docs/18 4-2, 2026-12-10 총괄 결정).
 *                숫자는 단위가 한쪽에만 있어도 값이 같으면 같다고 본다(입력 "정원 30" · 보임 "30명", 입력 "30명" · DB 정수 30).
 *                DB 시각(ISO · UTC)은 한국 시각으로 바꿔 본다(events.event_at 을 그대로 넘겨도 된다).
 * 반환: added(지어냄 의심, 종류별), missing(빠짐, 종류별), counts
 */
export function compareFacts(input, output, opts = {}) {
  const inText = flatten(input).normalize('NFC');
  const outText = flatten(output).normalize('NFC');
  const fi = extractFacts(inText);
  const fo = extractFacts(outText);
  const shownFacts = opts.shown == null ? null : extractFacts(flatten(opts.shown).normalize('NFC'));
  const allow = (opts.allow ?? []).map(String);
  const allowed = (f) => allow.some((a) => a === f.key || a === f.text || f.text.includes(a));

  const added = {};
  const missing = {};
  for (const kind of KINDS) {
    const inKeys = new Set(fi[kind].flatMap((f) => [f.key, ...(f.alts ?? [])]));
    const outKeys = new Set(fo[kind].flatMap((f) => [f.key, ...(f.alts ?? [])]));
    added[kind] = [];
    for (const f of fo[kind]) {
      if (allowed(f)) continue;
      let ok = [f.key, ...(f.alts ?? [])].some((k) => inKeys.has(k));
      if (kind === 'dates' && ok && f.year != null) {
        // 연도를 적었다면 입력의 같은 날짜에 다른 연도가 적혀 있으면 안 된다
        const years = fi.dates.filter((d) => d.key === f.key && d.year != null).map((d) => d.year);
        if (years.length && !years.includes(f.year)) ok = false;
        if (!years.length && !inText.includes(String(f.year))) ok = false;
      }
      if (kind === 'numbers' && !ok && f.unit === '') ok = fi.numbers.some((n) => n.value === f.value);
      if (kind === 'grades' && !ok && f.key.startsWith('?')) ok = fi.grades.some((g) => g.key.endsWith(f.key.slice(1)));
      if (kind === 'names' && !ok) ok = inText.includes(f.key);
      if (!ok) added[kind].push(f.text);
    }
    missing[kind] = [];
    if (!(opts.keyFacts ?? KINDS).includes(kind)) continue;
    const seen = new Set();
    const shownList = shownFacts ? shownFacts[kind] : [];
    const shownKeys = new Set(shownList.flatMap((x) => [x.key, ...(x.alts ?? [])]));
    for (const f of fi[kind]) {
      if (seen.has(f.key)) continue;
      seen.add(f.key);
      let ok = [f.key, ...(f.alts ?? [])].some((k) => outKeys.has(k));
      if (!ok && shownFacts) ok = [f.key, ...(f.alts ?? [])].some((k) => shownKeys.has(k));
      // 숫자: 단위가 한쪽에만 있으면 값으로 본다(보임 값)
      if (!ok && kind === 'numbers') ok = shownList.some((n) => n.value === f.value && (n.unit === '' || f.unit === ''));
      if (kind === 'names' && !ok) ok = outText.includes(f.key);
      if (kind === 'numbers' && !ok && f.unit === '') ok = fo.numbers.some((n) => n.value === f.value);
      if (!ok) missing[kind].push(f.text === f.key ? f.text : `${f.text}(${f.key})`);
    }
  }
  const uniq = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [...new Set(v)]]));
  const A = uniq(added);
  const M = missing;
  const inputTotal = new Set(
    KINDS.filter((k) => (opts.keyFacts ?? KINDS).includes(k)).flatMap((k) => fi[k].map((f) => `${k}:${f.key}`)),
  ).size;
  return {
    added: A,
    missing: M,
    counts: {
      added: Object.values(A).reduce((n, v) => n + v.length, 0),
      missing: Object.values(M).reduce((n, v) => n + v.length, 0),
      inputFacts: inputTotal,
    },
    inputFacts: fi,
    outputFacts: fo,
  };
}

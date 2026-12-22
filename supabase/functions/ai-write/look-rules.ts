/**
 * 수업 살펴보기(class_look) 전용 글 규칙(PR #157 재작업 1 — 총괄 결정 B-1 · B-2 · B-5 · B-6 · B-7). 순수 모듈, look-check.ts 가 쓴다.
 * 공용 ai-guard 는 바꾸지 않는다(다른 틀 값 · 동작 그대로). 여기 규칙은 class_look 검사에만 걸린다.
 *
 * - 측정값 허용(B-1): aiTextCheck 가 숫자(digit)로 막은 자리 가운데, 선생님 글(어떤 수업 · 한 일 · 메모 · 물음 답)에 같은 숫자 + 같은 단위가 있는 것만 푼다.
 *   숫자 · 단위는 한 낱말로 본다(℃ · % · ㎤ · 소수점 30.5 · 비 1:3). 맞대기 전에 뒤 조사 · 어미(임을 · 였습니다 · 으로 · 마다 · 씩 …)를 뗀다.
 *   단위가 없는 숫자(가로 3)는 앞 낱말까지 같아야 푼다. 단위가 다르면(메모 50mL → 글 50g) 막는다.
 *   그대로 막는 것: 선생님 글에 없는 숫자, 날짜 · 요일 · 학년도 · 시각 단위(년 · 월 · 일 · 시 · 요일 · 학년 · 학기 · 교시 · 주 · 3:30), 3/2 · 3-2 · 3~4 꼴,
 *   자료표(사진에서 AI 가 읽은 값 — 지금처럼 aiTextCheck allowTerms 의 노란 확인 길만), 한글로 쓴 수(두 번).
 * - 합니다체 끝(B-2): 문장은 "…니다"로 끝나야 한다(반말 "밝아졌다." · 명사형 "비교함." 막음).
 * - 다른 기관 꼬리(B-5): 에듀 · 교육센터 · 교육원 · 러닝센터(닫힌 목록). 과학관 · 박물관 같은 견학 장소는 기관으로 막지 않고 B-7 경고로 본다.
 * - 본사 · 합격 · 실적(B-6): 숫자가 없어도 막는다.
 * - 근거 밖 도구 · 재료 · 결과 낱말(B-7): 닫힌 낱말 목록. 문장이 가리킨 근거 줄에도, 다른 선생님 글에도 없으면 경고(막지 않음).
 */

// ── 측정값(B-1) ─────────────────────────────────────────

/** 숫자 뒤 단위로 붙는 글자: 글자(한글 · 영문) + 기호 단위 */
const UNIT_CHARS = '\\p{L}℃℉%％‰°㎤㎠㎥㎡㎖㎗㎎㎏㎝㎜㎞㎛μµΩ';
/** 숫자 한 낱말: 30.5 · 1:3 · 1,000 + 바로 뒤 단위 글자 */
const MEASURE_RE = new RegExp(`(?<![\\p{N}.,:])(\\p{N}+(?:[.,:]\\p{N}+)*)([${UNIT_CHARS}]*)`, 'gu');
/** 뒤에서 떼는 조사 · 어미(긴 것 먼저). 한 번에 하나씩, 네 번까지 */
const TAILS = [
  '이었습니다', '였습니다', '이었으며', '였으며', '이었는데', '였는데', '입니다', '이었고', '였고', '이었다', '였다', '이므로', '이라서', '이라는', '라는',
  '이었던', '였던', '으로는', '으로도', '으로', '에서는', '에서', '에는', '에도', '로는', '로도', '까지', '부터', '마다', '만에', '동안', '보다', '처럼', '만큼',
  '정도', '가량', '남짓', '이상', '이하', '미만', '초과', '내외', '안팎', '이내', '임을', '임이', '이며', '이고', '이다', '이나', '에', '로', '씩', '째', '쯤',
  '만', '임', '인', '을', '를', '은', '는', '이', '가', '의', '와', '과', '도', '나',
].sort((a, b) => b.length - a.length);
/** 날짜 · 요일 · 학년도 · 시각 단위 — 선생님 글에 있어도 막는다 */
const DATE_UNITS = new Set(['년', '월', '일', '시', '요일', '학년', '학년도', '학기', '교시', '주', '주일', '주차']);
/** 시각 모양(3:30 · 10:05) — 비(1:3)와 가른다 */
const TIME_RE = /^\p{N}{1,2}:\p{N}{2}$/u;

/** 낱말 뒤 조사를 하나씩 뗀 꼴들(그대로 포함) */
function tailForms(unit: string): string[] {
  const out = [unit];
  let u = unit;
  for (let k = 0; k < 4 && u; k++) {
    const t = TAILS.find((x) => u.endsWith(x));
    if (!t) break;
    u = u.slice(0, -t.length);
    out.push(u);
  }
  return out;
}

/** 숫자 + 단위 꼴들. 날짜 단위가 하나라도 있으면 null(막음) */
function measureKeys(num: string, unitRun: string): { keys: string[]; bare: boolean } | null {
  if (TIME_RE.test(num)) return null;
  const units = tailForms(unitRun);
  if (units.some((u) => DATE_UNITS.has(u))) return null;
  const keys = [...new Set(units.map((u) => `${num}|${u}`))];
  // 비(1:3)는 단위가 없어도 한 낱말로 본다(앞 낱말 맞대기 없이)
  return { keys, bare: num.includes(':') ? false : units.includes('') };
}

/** 앞 낱말의 조사 하나만 뗀다(두 글자 이상 남을 때만 — "가로" · "높이"는 그대로) */
const stripParticle = (w: string) => {
  const t = TAILS.find((x) => w.endsWith(x) && [...w].length - [...x].length >= 2);
  return t ? w.slice(0, -t.length) : w;
};
/** index 앞 낱말(조사 뗀 꼴) */
function prevWord(text: string, index: number): string {
  const before = text.slice(0, index).replace(/[\s,·]+$/u, '');
  const m = /([\p{L}\p{N}]+)$/u.exec(before);
  return m ? stripParticle(m[1]) : '';
}

export interface TeacherMeasures {
  /** "숫자|단위" → 출처 */
  keys: Map<string, string>;
  /** 단위 없는 숫자 → 앞 낱말들 */
  bare: Map<string, Set<string>>;
}

/** 선생님 글(출처 · 글) → 맞댈 측정값 목록 */
export function teacherMeasures(sources: readonly { source: string; text: string }[]): TeacherMeasures {
  const keys = new Map<string, string>();
  const bare = new Map<string, Set<string>>();
  for (const s of sources) {
    const text = s.text.normalize('NFC');
    for (const m of text.matchAll(MEASURE_RE)) {
      const r = measureKeys(m[1], m[2]);
      if (!r) continue;
      for (const k of r.keys) if (!k.endsWith('|') && !keys.has(k)) keys.set(k, s.source);
      if (r.bare || m[2] === '') {
        const set = bare.get(m[1]) ?? new Set<string>();
        set.add(prevWord(text, m.index));
        bare.set(m[1], set);
        if (!keys.has(`${m[1]}|`)) keys.set(`${m[1]}|`, s.source);
      }
    }
  }
  return { keys, bare };
}

/**
 * aiTextCheck 의 숫자(digit) 걸림 하나를 선생님 측정값으로 풀 수 있는가. 걸린 문장 안의 같은 숫자 자리가 모두 허용이어야 푼다.
 * 풀면 { match: 문장의 낱말, token: "숫자단위", source }, 아니면 null.
 */
export function measureAllowed(sentence: string, match: string, t: TeacherMeasures): { match: string; token: string; source: string } | null {
  if (/[/~\-]/u.test(match)) return null;
  const s = sentence.normalize('NFC');
  let found: { match: string; token: string; source: string } | null = null;
  for (const m of s.matchAll(MEASURE_RE)) {
    if (m[1] !== match) continue;
    const r = measureKeys(m[1], m[2]);
    if (!r) return null;
    // 비(1:3)는 단위가 없어도 한 낱말 — "1:3|" 도 맞댄다
    const ratio = m[1].includes(':');
    // 조사를 가장 많이 뗀 꼴부터(token 은 "40도로"가 아니라 "40도")
    const unitKey = [...r.keys].reverse().find((k) => (!k.endsWith('|') || ratio) && t.keys.has(k));
    let ok: { token: string; source: string } | null = unitKey ? { token: unitKey.replace('|', ''), source: t.keys.get(unitKey) ?? '' } : null;
    if (!ok && r.bare) {
      const prev = prevWord(s, m.index);
      if (prev && t.bare.get(m[1])?.has(prev)) ok = { token: m[1], source: t.keys.get(`${m[1]}|`) ?? '' };
    }
    if (!ok) return null;
    found ??= { match: m[0], ...ok };
  }
  return found;
}

// ── 합니다체 끝(B-2) ─────────────────────────────────────

/** 문장 끝 문장부호 · 닫는 따옴표 · 괄호 */
const END_MARKS = /[.。?？!！"'”’)\]」』\s]+$/u;

/** 글을 문장으로 나눠 "…니다"로 끝나지 않는 문장들 */
export function notFormalEndings(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.normalize('NFC').split(/(?<=[.。?？!！])\s+|\n+/u)) {
    const s = raw.trim();
    if (!s) continue;
    if (!/니다$/u.test(s.replace(END_MARKS, ''))) out.push(s);
  }
  return out;
}

// ── 다른 기관 꼬리 더함(B-5) ──────────────────────────────

const EXTRA_ORG_RE = /(?<![가-힣A-Za-z0-9])([가-힣A-Za-z0-9]{2,20}?)(에듀|교육센터|교육원|러닝센터)(?![가-힣])/gu;
/** 기관이 아니라 일반 말로 쓰이는 앞말 */
const EXTRA_ORG_GENERIC = new Set(['우리', '다른', '같은', '해당', '지역', '평생', '공공', '수학', '과학', '영재', '과학영재', '수학영재', '정보영재', '청소년', '방과후']);
const squash = (s: string) => s.normalize('NFC').replace(/\s+/gu, '');

/** 에듀 · 교육센터 · 교육원 · 러닝센터 꼴 이름(우리 센터 이름 · 일반 앞말은 뺌) */
export function extraOrgs(text: string, ourNames: readonly string[]): string[] {
  const ours = ourNames.map(squash).filter(Boolean);
  const out: string[] = [];
  const t = text.normalize('NFC').replace(/(에듀|교육센터|교육원|러닝센터)(?=[가-힣])/gu, '$1 ');
  for (const m of t.matchAll(EXTRA_ORG_RE)) {
    if (EXTRA_ORG_GENERIC.has(m[1])) continue;
    if (ours.some((o) => o.includes(m[0]) || m[0].includes(o))) continue;
    if (!out.includes(m[0])) out.push(m[0]);
  }
  return out;
}

// ── 본사 · 합격 · 실적(B-6) ──────────────────────────────

/** 수업 살펴보기 글에 나오면 숫자가 없어도 막는 낱말 */
export const RESULT_WORD_RE = /본사|합격|실적/gu;

/**
 * 실적 주장(숫자 · "본사 · 합격 · 실적" 낱말이 없어도 — PR 310 채점 감점 −1 "서울대 진학생을 배출했습니다" · "경시대회 수상자가 나왔습니다").
 * 공용 aiTextCheck(_shared/ai-guard.ts)는 src/lib/ai-guard.ts 의 복사본이라 이 작업 범위(ai-write)에서 바꾸지 않고, ai-write 의 공개 글 틀이 함께 쓰는 이 규칙에 둔다:
 * 사진 세 틀 · 소식지(look_results) · 학급개설안내 · 설명회 · 일반 공지(handler.ts result_claim). 입시정보는 전형 · 합격자 발표 같은 말을 다루는 틀이라 뺀다.
 *
 * 막는 꼴(resultClaims) — PR 314 채점 막는 것 1(대학 이름 · 의대만으로 막아 "의대 입시 전략" 설명회 · "서울대공원" 공지가 불합격) 뒤:
 *   ① 실적 주장 낱말(진학생 · 수상자 · 인재를 배출 · 입상했습니다 · 금상을 받았습니다 …)
 *   ② 대학 · 학교 이름(서울대 · 의대 · 명문대 …)과 실적 낱말(합격 · 진학 · 입학 · 배출 · 입상 · 수상 · 붙었 · 들어갔 · 보냈 · 간 학생 · ○명 · ○등)이 한 문장에 함께
 *   ②는 대학 이름이 모두 입력에 있고 앞으로의 준비 · 목표 · 희망을 말하는 문장("의대 진학을 준비하는 학생에게 맞습니다")이면 묻지 않는다 — 이미 일어난 꼴(했 · 배출 · 갔 · ○명)이면 막는다.
 *   단, 걸린 낱말이 입력 글(소식지 · 사진 틀은 근거 자료)에 있으면 묻지 않는다(설명회 주제 "의대 입시 전략" · 메모 "경시대회 수상자 시상식"은 옮겨 써도 통과).
 *   대학 이름은 낱말 경계로 본다: 앞에 한글이 붙거나(회의대로 · 결의대회) 뒤에 조사 · "학교" 말고 한글이 붙으면(서울대공원) 대학 이름이 아니다.
 *   "이산화탄소를 배출" 같은 과학 말은 사람 낱말이 앞에 없어 ①에 걸리지 않고, 대학 이름이 없어 ②에도 걸리지 않는다.
 */
const CLAIM_WORD_RE =
  /진학생|진학자|합격자|합격생|수상자|입상자|우승자|(?:학생|인재|합격생|진학생|수상자)[을를]?\s*(?:다수\s*|많이\s*|여럿\s*)?배출|(?:수상|입상|우승)(?:했|하였|합니다|의\s*영예|\s*실적)|(?:금상|은상|동상|최우수상|우수상|장려상|특상)[을를]\s*(?:받|수상|차지)/gu;
/** 대학 · 학교 이름(낱말 경계 — 앞 한글 없음, 뒤는 끝 · 한글 아님 · 조사 · 학교/생) */
const SCHOOL_RE =
  /(?<![\p{Script=Hangul}A-Za-z])(?:서울대|연세대|고려대|명문대|의대|치대|한의대|약대|카이스트|KAIST|포스텍|POSTECH|과학고|영재고|외고|자사고)(?:학교)?(?=$|[^\p{Script=Hangul}]|에서|에게|으로|에|를|을|의|와|과|로|은|는|이|가|도|만|생|까지)/gu;
/** 대학 · 학교 이름과 한 문장에 있으면 실적 주장으로 보는 낱말 */
const SCHOOL_RESULT_RE = /합격|진학|입학|배출|입상|수상|붙었|붙은|들어갔|들어간|보냈|보낸|갔습니다|간\s*학생|[0-9]+\s*명|[0-9]+\s*등|전교\s*[0-9일]등|일등/u;

/**
 * 앞으로의 준비 · 목표 · 희망을 말하는 낱말(PR 314 재채점 막는 것 1 — "의대 진학을 준비하는 학생에게 맞습니다"가 막힘).
 * 대학 · 계열 이름이 모두 입력에 있고, 이 낱말이 있고, 이미 일어난 실적 꼴(PAST_RESULT_RE)이 없으면 ②로 묻지 않는다
 */
const FUTURE_RE = /준비|목표|희망|대비|위한|위해|하려는|하려고|하고자|꿈꾸|바라는|원하는|전략|방법|길을|길이|과정|전형/u;
/** 이미 일어난 실적 꼴(합격 · 진학 · 입학 · 입상 · 수상 · 우승을 했다 · 배출 · 갔다 · 붙었다 · 보냈다 · 나왔다 · 이뤘다 · 거뒀다 · ○명 · ○등) */
const PAST_RESULT_RE =
  /(?:합격|진학|입학|입상|수상|우승)(?:했|하였|한\s|한$|된|됐|하게\s*된|시켰|시킨)|배출|갔|간\s*학생|붙었|붙은|들어갔|들어간|보냈|보낸|나왔|나온|이뤘|이룬|이루었|거뒀|거둔|거두었|성과|실적|[0-9]+\s*명|[0-9]+\s*등|전교|일등/u;

const squashText = (s: string) => s.normalize('NFC').replace(/\s+/gu, '');
const claimSentences = (text: string) => text.normalize('NFC').split(/(?<=[.。?？!！])\s*|\n+/u).filter((s) => s.trim());

/** 실적 주장으로 걸린 낱말(입력 · 근거 글 sourceText 에 같은 글자가 있으면 뺀다). 글자 순서대로, 같은 낱말은 한 번 */
export function resultClaims(text: string, sourceText: string): string[] {
  const src = squashText(sourceText);
  const out: string[] = [];
  const push = (w: string) => {
    if (!src.includes(squashText(w)) && !out.includes(w)) out.push(w);
  };
  for (const s of claimSentences(text)) {
    for (const m of s.matchAll(CLAIM_WORD_RE)) push(m[0].trim());
    const schools = [...s.matchAll(SCHOOL_RE)].map((m) => m[0]);
    const result = SCHOOL_RESULT_RE.exec(s);
    // 대학 이름과 실적 낱말이 둘 다 입력에 있으면(같은 꼴을 옮김) 묻지 않는다 — 하나라도 입력에 없으면 대학 이름을 돌려준다.
    // 대학 이름이 모두 입력에 있고 앞으로의 준비 · 목표를 말하는 문장(이미 일어난 실적 꼴 없음)도 묻지 않는다(입력에 없는 대학을 끌어오면 그대로 막음)
    // 이미 일어난 실적 꼴이 있으면 그 꼴도 입력에 있어야 옮긴 것으로 본다("서울대 진학 전략" 주제로 "3명이 진학했습니다"는 막음)
    const schoolsInSource = schools.every((x) => src.includes(squashText(x)));
    const past = PAST_RESULT_RE.exec(s);
    const future = schoolsInSource && FUTURE_RE.test(s) && !past;
    const copied = schoolsInSource && src.includes(squashText(result?.[0] ?? '')) && (!past || src.includes(squashText(past[0])));
    if (result && schools.length && !future && !copied) {
      for (const x of schools) if (!out.includes(x)) out.push(x);
    }
  }
  return out;
}
export const RESULT_CLAIM_WHY = '진학 · 수상 · 배출처럼 실적으로 읽히는 표현입니다. 실적은 우리 센터 실적 자료(results)에서만 보입니다.';

// ── 근거 밖 도구 · 재료 · 결과 낱말(B-7) ────────────────────

/** 닫힌 낱말 목록(실험 기구 · 측정 도구 · 재료 · 결과물 · 견학 장소). 한 글자 낱말은 넣지 않는다(다른 낱말 안에 잘못 걸림) */
export const THING_WORDS = [
  '그래프', '보고서', '발표', '포스터', '모형', '전류계', '전압계', '온도계', '현미경', '돋보기', '비커', '플라스크', '시험관', '스포이트', '메스실린더', '눈금실린더',
  '저울', '초시계', '타이머', '각도기', '컴퍼스', '알코올램프', '가열기', '핫플레이트', '프리즘', '렌즈', '거울', '자석', '나침반', '전구', '전지', '전선', '스위치',
  '태블릿', '컴퓨터', '동영상', '영상', '리트머스', '지시약', '용수철', '깔때기', '거름종이', '유리 막대', '과학관', '박물관', '전시관', '견학', '로봇', '드론',
] as const;

/** 문장에 나온 목록 낱말 가운데 근거 글(가리킨 줄 + 선생님 글)에 없는 것 */
export function unsupportedThings(sentence: string, evidenceText: string): string[] {
  const s = squash(sentence);
  const e = squash(evidenceText);
  return THING_WORDS.map(squash).filter((w) => s.includes(w) && !e.includes(w));
}

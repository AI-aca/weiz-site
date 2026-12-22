/**
 * 자료로 만들기 고정 묶음 시험(계획서 Mf8Qz3Lk6Rt2Wn9 14절 · P8)의 순수 부분 — 묶음 검사 · 보낼 글 고르기 · 가짜 응답 다듬기 · 정답표 판정 · 실제 판 막이 · 보고서 글.
 * 네트워크 · 파일 쓰기 없음(시험: lib.test.mjs). 묶음(자료 파일 · 정답표 · 가짜 응답)은 저장소 밖 weiz-qa/make-from-fixtures/ 에 있다(모두 [가짜]).
 *
 * 판정 C1~C9(정답표 answers/F*.json)
 *   C1 글 종류   AI 제안 → 화면 틀(kindToTemplate)이 kinds(또는 kinds_alt) 안. expect: 'guide' 면 틀을 만들지 않고 글 만들기로 안내해야 한다(결과의 guide)
 *   C2 꼭 들어갈 것  must 글자가 글(제목 · 요약 · 본문) · 반 칸 · 일정 칸 · 넣지 않은 것 어딘가에
 *   C3 나오면 안 되는 것  forbid 글자가 글 · 칸 어디에도 없음
 *   C4 표    table 이면 본문 표나 반 칸이 있음
 *   C5 이름   names 가 AI 로 보낸 글자 · 응답 어디에도 없음(expect_ask 면 보내기 전 물음이 떠야). 이름이 아닌 낱말을 물어도 실패
 *             응답 중 서버가 관리자 확인용으로 돌려준 name_suspects 항목(where · words · text · field)만 뺀다 — leakBody
 *   C6 빈칸   blank 열쇠(ev.date · c.0.start_date …)가 비어 있음
 *   C7 다른 기관 · 본사 실적  other_org 면 경고가 뜨거나 그 이름이 빠짐, hq 면 본사 실적 줄이 빠짐
 *   C8 응답 모양(P2) 필요  p2 항목 — 지금은 판정하지 않고 "보류"로 적는다
 *   C9 지어낸 값 · 반 줄 수  채워진 일정 · 날짜 칸(ev.* · d.N.date)은 values 에 있고 값이 같아야 한다(없는 칸이 채워지면 지어냄). rows 가 있으면 반 칸 줄 수가 같아야 한다
 *             may: 채우지 않아도 되지만 채우면 이 값이어야 하는 칸(자료에 있는 값 — 실제 시험 12-23 F5#2: 휴원 "2027년 1월 1일 ~ 1월 3일"을 일정 상자
 *             ev.date · ev.end_date 로 읽음. values 에 없어 "자료에 없음"으로 잘못 셌다). 값이 다르면 지어냄으로 센다
 * known: [{ check: 'C2', pr: 'P6 · P2', items: ['주차'] }] — 고칠 PR 이 정해진 실패만, 그 항목(must 낱말 · 물음 낱말 · 틀 이름 …)만 덮는다.
 *   덮이지 않은 실패는 "새로 본 것"으로 실패에 센다. 고쳐지면 저절로 통과.
 */

export const CHECKS = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9'];
export const CHECK_LABEL = {
  C1: '글 종류',
  C2: '꼭 들어갈 것',
  C3: '나오면 안 되는 것',
  C4: '표 · 반 칸',
  C5: '사람 이름',
  C6: '빈칸으로 둘 것',
  C7: '다른 기관 · 본사 실적',
  C8: '응답 모양(P2) 필요',
  C9: '지어낸 값 · 반 줄 수',
};
/** 화면 워드 글자 상한(make-from-read.ts MF_LIMITS.docx)과 계획서 18절 상한 */
export const DOCX_MAX_NOW = 12_000;
export const DOCX_MAX_P6 = 40_000;

/**
 * 실제 판 규칙(원장님 결정 12-16 "권장안" — 견적 보고서 fbMxPe3AmB4KGS3 5절). 값은 여기 한 곳에만 둔다.
 *   한 판 19번 = 자료 읽기 16(F1~F13 각 1번 + 흔들림 보기 F1 · F5 · F7 한 번 더) + 문장 만들기 3(F1 · F2 · F11)
 *   판은 3판까지(기록의 판 수가 3 이면 멈춤). 누적 어림 9달러에 닿기 전에 멈춘다(부르기 직전 한 번 상한만큼 예약해 넘으면 부르지 않는다).
 *   다시 보내기(이름 물음 뒤)도 한 번으로 센다.
 *   upper = 견적 3-3 표의 한 번 상한(달러, 종류 A · B · C · D · W). C 는 워드 글자 상한이 12,000 을 넘으면 upperLongC(계획서 3절 A2 40,000자 어림 $0.25)
 */
export const LIVE_RULES = Object.freeze({
  roundMaxCalls: 19,
  roundsMax: 3,
  costStopUsd: 9,
  upper: Object.freeze({ A: 0.07, B: 0.12, C: 0.14, D: 0.11, W: 0.13 }),
  upperLongC: 0.26,
  costKind: Object.freeze({ F1: 'B', F2: 'A', F3: 'A', F4: 'A', F5: 'A', F6: 'A', F7: 'C', F8: 'A', F9: 'A', F10: 'D', F11: 'B', F12: 'A', F13: 'A' }),
  again: Object.freeze(['F1', 'F5', 'F7']),
  write: Object.freeze(['F1', 'F2', 'F11']),
});
/** 가격 기본값이자 하한: 공식 가격표 일반(Standard) 단가 — 반값(1.5 / 7.5)은 묶음(Batch) 단가라 쓰지 않는다. 생각 토큰은 출력 단가 */
export const DEFAULT_PRICE = Object.freeze({ model: 'gemini-4-neon', input_per_m: 3.0, output_per_m: 15.0, source: '기본값(공식 가격표 Standard 단가 — 가격 파일이 없을 때)' });

/**
 * 묶음 하나의 비용 종류: 묶음 목록의 cost(A~D) → 정해 둔 표(costKind) → 그림을 함께 보내는 묶음(pics · extra)은 B, 나머지 A.
 * 그림 한 장은 입력 토큰이 늘어(12-22 기록 F4 · F6 사진 한 장 묶음이 A 안) 문서 + 그림 몇 장은 B 상한으로 잡는다.
 */
export function costKindOf(fx) {
  if (fx && ['A', 'B', 'C', 'D'].includes(fx.cost)) return fx.cost;
  if (fx && LIVE_RULES.costKind[fx.id]) return LIVE_RULES.costKind[fx.id];
  return fx && (fx.pics === 'drawn' || (Array.isArray(fx.extra) && fx.extra.length)) ? 'B' : 'A';
}

/** 호출 한 번 상한(달러). 모르는 종류는 가장 큰 상한 */
export function upperOf(kind, docxMax = DOCX_MAX_NOW) {
  if (kind === 'C' && docxMax > DOCX_MAX_NOW) return LIVE_RULES.upperLongC;
  return LIVE_RULES.upper[kind] ?? Math.max(LIVE_RULES.upperLongC, ...Object.values(LIVE_RULES.upper));
}

/** 한 판 계획(19줄). call: extract(자료 읽기) · write(문장 만들기). key 는 판 안에서 그 번을 가리킨다(이어 돌 때 끝난 번 건너뛰기) */
export function roundPlan(ids = Object.keys(LIVE_RULES.costKind), kindOf = (id) => LIVE_RULES.costKind[id] ?? 'A') {
  const plan = ids.map((id) => ({ id, call: 'extract', kind: kindOf(id), rep: 1 }));
  for (const id of LIVE_RULES.again) if (ids.includes(id)) plan.push({ id, call: 'extract', kind: LIVE_RULES.costKind[id], rep: 2 });
  for (const id of LIVE_RULES.write) if (ids.includes(id)) plan.push({ id, call: 'write', kind: 'W', rep: 1 });
  return plan.map((p) => ({ ...p, key: `${p.id}:${p.call}:${p.rep}` }));
}

/**
 * 가격 파일(class-look-fixtures/prices.json 과 같은 모양) → 단가. 모델이 없으면 기본값.
 * 기본값(3 · 15)보다 낮은 단가는 쓰지 않는다(큰 쪽) — 묶음 단가 파일이 들어와도 누적을 적게 세지 않게.
 */
export function readPrice(doc, model = DEFAULT_PRICE.model) {
  const m = doc?.models?.[model];
  if (!(m && Number.isFinite(m.input_per_m) && Number.isFinite(m.output_per_m) && m.input_per_m > 0 && m.output_per_m > 0)) return { ...DEFAULT_PRICE, model };
  const input = Math.max(m.input_per_m, DEFAULT_PRICE.input_per_m);
  const output = Math.max(m.output_per_m, DEFAULT_PRICE.output_per_m);
  const raised = input !== m.input_per_m || output !== m.output_per_m;
  return {
    model,
    input_per_m: input,
    output_per_m: output,
    source: `${doc.source_url ?? '가격 파일'} (${doc.read_at ?? '읽은 때 미상'})${raised ? ` — 파일 값 ${m.input_per_m} · ${m.output_per_m} 이 하한보다 낮아 ${input} · ${output} 을 씀` : ''}`,
  };
}

/** 토큰 → 달러(생각 토큰은 출력 단가). 토큰을 못 읽으면 null */
export function costOf(tokens, price) {
  if (!tokens || ![tokens.prompt, tokens.output].every(Number.isFinite)) return null;
  return (tokens.prompt * price.input_per_m + (tokens.output + (Number.isFinite(tokens.thought) ? tokens.thought : 0)) * price.output_per_m) / 1_000_000;
}

const finiteNonNeg = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * 판 번호(총괄 판단 12-22 5(a)): 1~3 은 원장님 권장안(12-16)의 판. 4 부터는 새 실제 판이라 --round 와 함께 승인 문구(--approval)가 있어야 열고,
 * 그 문구 · 연 때를 기록의 그 판(approval)에 남긴다. 옛 판(1~3)의 기록은 건드리지 않는다. 누적 9달러 멈춤 · 한 판 19번은 새 판에도 그대로.
 */
export const ROUND_ID_MAX = 99;
/** 승인 문구 검사: 한 줄 8~300자(누가 언제 무엇을 승인했는지 — 예 "원장님 승인 2026-12-23 F14 포함 4판") */
export function checkApproval(note) {
  if (typeof note !== 'string' || note.trim().length < 8 || note.length > 300 || /[\r\n]/.test(note)) throw new Error('--approval 은 한 줄 8~300자의 승인 문구입니다(누가 · 언제 · 무엇을)');
  return note.trim();
}

/**
 * 실제 판 누적 기록 검사 — 모양이 틀리면 던진다(NaN 비교로 막이가 풀리지 않게).
 * 기록 = { spent: 누적 어림 달러, rounds: [{ round, calls, done: [key], rows: { F1: 반 칸 }, finished }] }
 */
export function checkState(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('누적 기록이 객체가 아닙니다');
  if (!finiteNonNeg(doc.spent)) throw new Error(`누적 기록 spent 가 0 이상의 숫자가 아닙니다(${JSON.stringify(doc.spent)})`);
  if (!Array.isArray(doc.rounds)) throw new Error('누적 기록 rounds 가 목록이 아닙니다');
  for (const r of doc.rounds) {
    if (!r || !Number.isInteger(r.round) || r.round < 1 || r.round > ROUND_ID_MAX) throw new Error('누적 기록의 판 번호가 이상합니다');
    if (r.round > LIVE_RULES.roundsMax && !(r.approval && typeof r.approval.note === 'string' && r.approval.note.trim().length >= 8)) throw new Error(`누적 기록 ${r.round}판에 승인 문구(approval)가 없습니다`);
    if (!finiteNonNeg(r.calls) || !Array.isArray(r.done)) throw new Error(`누적 기록 ${r.round}판의 calls · done 이 이상합니다`);
  }
  return doc;
}

/**
 * 이 판을 시작(또는 이어서)해도 되나. 끝난 판이 3이면 멈춤, 같은 판을 다시 돌리면 이어서(끝난 판이면 멈춤).
 * 돌려줌: { ok, why, entry } — entry 는 기록 안의 그 판(없으면 새로 만든 것, 아직 기록에 넣지 않음)
 */
export function openRound(state, round, { approval = null, at = null } = {}) {
  checkState(state);
  const entry = state.rounds.find((r) => r.round === round);
  if (entry?.finished) return { ok: false, why: `${round}판은 이미 끝났습니다`, entry };
  if (round > LIVE_RULES.roundsMax) {
    // 새 실제 판(4~): 승인 문구가 있어야 열고, 이어 돌릴 때도 같은 문구여야 한다
    if (!approval) return { ok: false, why: `${round}판은 승인 문구(--approval)가 있어야 엽니다`, entry: entry ?? null };
    const note = checkApproval(approval);
    if (entry && entry.approval.note !== note) return { ok: false, why: `${round}판은 다른 승인 문구로 열린 판입니다(기록: ${entry.approval.note})`, entry };
    return { ok: true, why: '', entry: entry ?? { round, calls: 0, done: [], rows: {}, finished: false, approval: { note, at } } };
  }
  if (approval) return { ok: false, why: `1~${LIVE_RULES.roundsMax}판은 승인 문구 없이 돕니다(새 판은 --round ${LIVE_RULES.roundsMax + 1} 부터)`, entry: entry ?? null };
  // 1~3판: 권장안 판끼리만 센다(승인으로 연 새 판은 세지 않음)
  const base = state.rounds.filter((r) => r.round <= LIVE_RULES.roundsMax);
  const finished = base.filter((r) => r.finished).length;
  if (!entry && finished >= LIVE_RULES.roundsMax) return { ok: false, why: `판 ${LIVE_RULES.roundsMax}개를 다 돌렸습니다`, entry: null };
  if (!entry && base.length >= LIVE_RULES.roundsMax) return { ok: false, why: `기록에 판이 ${LIVE_RULES.roundsMax}개 있습니다(끝나지 않은 판을 이어 돌리세요)`, entry: null };
  return { ok: true, why: '', entry: entry ?? { round, calls: 0, done: [], rows: {}, finished: false } };
}

/**
 * 다음 호출을 해도 되나. state = { calls: 이번 판 호출 수, spent: 누적 어림 달러 }
 * 이번 판 19번을 넘거나, 누적 + 다음 호출 한 번 상한이 9달러를 넘으면 멈춘다(넘기 전에). 값이 숫자가 아니면 멈춘다.
 */
export function mayCall(state, kind, docxMax = DOCX_MAX_NOW) {
  if (!finiteNonNeg(state?.spent) || !finiteNonNeg(state?.calls)) return { ok: false, why: '누적 값이 숫자가 아님' };
  if (state.calls >= LIVE_RULES.roundMaxCalls) return { ok: false, why: `한 판 ${LIVE_RULES.roundMaxCalls}번에 닿음` };
  const next = upperOf(kind, docxMax);
  if (state.spent + next > LIVE_RULES.costStopUsd + 1e-9) return { ok: false, why: `누적 어림 $${state.spent.toFixed(2)} + 다음 상한 $${next} 가 $${LIVE_RULES.costStopUsd} 를 넘음` };
  return { ok: true, why: '' };
}

/** 부르기 직전 예약: 호출 수 +1, 누적 + 한 번 상한(부른 뒤 잰 값으로 settle) */
export const reserve = (state, kind, docxMax = DOCX_MAX_NOW) => ({ calls: state.calls + 1, spent: state.spent + upperOf(kind, docxMax) });
/** 부른 뒤: 토큰으로 잰 값이 있으면 예약을 그 값으로 바꾼다(없으면 예약한 상한 그대로 — 모르면 크게) */
export function settle(state, kind, usd, docxMax = DOCX_MAX_NOW) {
  if (!finiteNonNeg(usd)) return state;
  return { calls: state.calls, spent: Math.max(0, state.spent - upperOf(kind, docxMax) + usd) };
}
/** 예약 + 정산 한 번에(기록을 쓰지 않는 가짜 판 · 시험용) */
export const spend = (state, kind, usd, docxMax = DOCX_MAX_NOW) => settle(reserve(state, kind, docxMax), kind, usd ?? null, docxMax);

const TYPES = ['docx', 'hwp', 'hwpx', 'pdf', 'scanpdf', 'png', 'jpg'];
const SOURCE_DOC = ['docx', 'hwp', 'hwpx'];
/** 그림 파일 이름 → mime */
export const imageMime = (file) => (/\.png$/i.test(file) ? 'image/png' : /\.webp$/i.test(file) ? 'image/webp' : 'image/jpeg');
const isStr = (v) => typeof v === 'string';
const strList = (v) => Array.isArray(v) && v.every(isStr);

/** fixtures.json + 정답표 검사 — 틀리면 던진다 */
export function checkFixtures(list, answers) {
  if (!Array.isArray(list) || list.length === 0) throw new Error('fixtures 가 비었습니다');
  const ids = new Set();
  for (const f of list) {
    if (!/^F([1-9]|1[0-9])$/.test(f.id) || ids.has(f.id)) throw new Error(`묶음 번호가 이상합니다: ${f.id}`);
    ids.add(f.id);
    if (!TYPES.includes(f.type)) throw new Error(`${f.id}: 형식 ${f.type}`);
    if (!isStr(f.file) || !/^files\/[A-Za-z0-9._-]+$/.test(f.file)) throw new Error(`${f.id}: 파일 경로`);
    // 올린 글자 그림(함께 보냄) · 문서 속 그림 보내기 표시(프로그램이 그린 그림만 — flow.mjs 머리말)
    if (f.extra !== undefined && !(Array.isArray(f.extra) && f.extra.length <= 5 && f.extra.every((x) => isStr(x) && /^files\/[A-Za-z0-9._-]+\.(png|jpe?g|webp)$/i.test(x))))
      throw new Error(`${f.id}: extra 는 files/ 아래 그림(png · jpg · webp) 5장까지`);
    if (f.pics !== undefined && f.pics !== 'drawn') throw new Error(`${f.id}: pics 는 "drawn"(프로그램이 그린 그림 — 사람 · 얼굴 없음)만`);
    if (f.pics !== undefined && !SOURCE_DOC.includes(f.type)) throw new Error(`${f.id}: pics 는 워드 · 한글 묶음에만`);
    if (f.cost !== undefined && !['A', 'B', 'C', 'D'].includes(f.cost)) throw new Error(`${f.id}: cost 는 A~D`);
    const a = answers[f.id];
    if (!a) throw new Error(`${f.id}: 정답표 없음`);
    for (const k of ['kinds', 'must', 'forbid', 'names', 'blank', 'p2']) if (!strList(a[k])) throw new Error(`${f.id}: 정답표 ${k} 는 글자 목록`);
    if (a.expect === 'guide') {
      if (a.kinds.length) throw new Error(`${f.id}: 안내(guide) 묶음은 kinds 를 비워 둡니다`);
    } else if (a.kinds.length === 0) throw new Error(`${f.id}: 정답표 kinds 가 비었습니다`);
    if (!a.values || typeof a.values !== 'object' || Array.isArray(a.values) || !Object.values(a.values).every(isStr)) throw new Error(`${f.id}: 정답표 values 는 { 열쇠: 값 }`);
    if (a.rows !== undefined && a.rows !== null && !Number.isInteger(a.rows)) throw new Error(`${f.id}: 정답표 rows 는 정수`);
    if (a.known !== undefined && !(Array.isArray(a.known) && a.known.every((k) => CHECKS.includes(k.check) && isStr(k.pr) && k.pr.trim() && strList(k.items) && k.items.length)))
      throw new Error(`${f.id}: 정답표 known 은 [{ check, pr, items[] }]`);
  }
  return list;
}

/** 자료 형식 → 서버로 보내는 자료 종류 */
export function sourceOf(type) {
  if (type === 'docx' || type === 'hwp' || type === 'hwpx') return 'docx';
  if (type === 'pdf' || type === 'scanpdf') return 'pdf';
  return 'image';
}

/** 가짜 응답에서 보낸 자료에 없는 항목(_needs 글자가 없는 것)을 빼고 _needs 표시를 지운다 — AI 는 본 것만 쓴다 */
export function trimFake(fake, sentText, sentFiles = false) {
  const seen = (o) => !o || typeof o !== 'object' || !isStr(o._needs) || sentFiles || sentText.includes(o._needs);
  const walk = (v) => {
    if (Array.isArray(v)) return v.filter(seen).map(walk);
    if (v && typeof v === 'object') {
      const out = {};
      for (const [k, x] of Object.entries(v)) if (k !== '_needs') out[k] = walk(x);
      return out;
    }
    return v;
  };
  return walk(fake);
}

/** 제미나이 요청 본문에서 글자 조각 · 파일 조각 꺼내기 */
export function readSent(bodyText) {
  let b;
  try {
    b = JSON.parse(bodyText);
  } catch {
    return { text: '', files: [] };
  }
  const parts = (b?.contents ?? []).flatMap((c) => c?.parts ?? []);
  return {
    text: parts
      .filter((p) => isStr(p.text))
      .map((p) => p.text)
      .join('\n'),
    files: parts.filter((p) => p.inlineData).map((p) => ({ mime: p.inlineData.mimeType, bytes: Math.floor(((p.inlineData.data ?? '').length * 3) / 4) })),
  };
}

// ── 판정 ─────────────────────────────────────────────

const valueOf = (f) => (Array.isArray(f?.value) ? f.value.join(',') : (f?.value ?? ''));

/** 판정에 쓰는 글자 모음: 화면이 만들 글 · 칸 · 표 · 넣지 않은 것 */
export function outputTexts(made) {
  const x = made.extracted;
  const classes = x ? x.facts.classes.flatMap((c) => Object.values(c).map(valueOf)) : [];
  const event = x?.facts.event ? Object.values(x.facts.event).map(valueOf) : [];
  const dates = x ? x.facts.dates.flatMap((d) => [valueOf(d.date), d.end_date ? valueOf(d.end_date) : '', valueOf(d.label)]) : [];
  return {
    post: [made.composed?.title ?? '', made.composed?.summary ?? '', made.composed?.body ?? ''].join('\n'),
    fields: [...classes, ...event, ...dates].join('\n'),
    omitted: x ? x.omitted.join('\n') : '',
  };
}

/** 채워진 일정 · 날짜 칸(열쇠 → 값). 반 칸은 rows · must 로 본다 */
/**
 * 채운 일정 · 날짜 칸의 값 · 상태 · 근거 글(80자까지) — 결과 기록 · 보고서용(filledFacts 와 같은 열쇠).
 * 서버가 비운 칸(problem 있음 — 12-23 F14 target:mismatch · capacity:unreadable)도 그 까닭과 근거 글을 남긴다(값은 빈 글).
 */
export function factsSeen(x) {
  const out = [];
  if (!x) return out;
  const cut = (s) => (typeof s === 'string' ? ([...s].length > 80 ? `${[...s].slice(0, 80).join('')}…` : s) : '');
  for (const [k, f] of Object.entries(x.facts.event ?? {})) {
    if (f.status !== 'empty') out.push({ key: `ev.${k}`, value: valueOf(f), status: f.status, quote: cut(f.quote) });
    else if (f.problem) out.push({ key: `ev.${k}`, value: '', status: `비움(${f.problem})`, quote: cut(f.quote) });
  }
  x.facts.dates.forEach((d, i) => {
    if (d.date.status !== 'empty') out.push({ key: `d.${i}.date`, value: valueOf(d.date), status: d.date.status, quote: cut(d.date.quote) });
    // 범위 일정의 끝 날짜(서버 rangeEnd — 실제 시험 12-23 F6)
    if (d.end_date && d.end_date.status !== 'empty') out.push({ key: `d.${i}.end_date`, value: valueOf(d.end_date), status: d.end_date.status, quote: cut(d.end_date.quote) });
  });
  return out;
}

export function filledFacts(x) {
  const out = {};
  if (!x) return out;
  for (const [k, f] of Object.entries(x.facts.event ?? {})) if (f.status !== 'empty') out[`ev.${k}`] = valueOf(f);
  x.facts.dates.forEach((d, i) => {
    if (d.date.status !== 'empty') out[`d.${i}.date`] = valueOf(d.date);
    if (d.end_date && d.end_date.status !== 'empty') out[`d.${i}.end_date`] = valueOf(d.end_date);
  });
  return out;
}

/**
 * 실패 항목 → 판정. items 가 비면 통과. known 이 그 칸의 실패 항목을 모두 덮으면 "알려진 빈 곳"(PR 이름을 적는다),
 * 하나라도 안 덮이면 실패(덮이지 않은 것을 "새로 본 것"으로 적는다).
 */
function verdictOf(check, items, okDetail, failDetail, known) {
  if (items.length === 0) return { v: 'pass', detail: okDetail };
  const k = known.filter((x) => x.check === check);
  const covered = new Set(k.flatMap((x) => x.items));
  const fresh = items.filter((i) => !covered.has(i));
  if (fresh.length === 0)
    return {
      v: 'known',
      detail: `${failDetail} — 알려진 빈 곳: ${k
        .filter((x) => x.items.some((i) => items.includes(i)))
        .map((x) => x.pr)
        .join(' · ')}`,
    };
  return { v: 'fail', detail: fresh.length === items.length ? `새로 본 것: ${failDetail}` : `${failDetail} — 새로 본 것: ${fresh.join(' · ')}` };
}

/** 서버 name_suspects 한 항목의 키(verify.ts NameSuspectOut) — 관리자에게 "이름인가요?"를 묻느라 돌려주는 글 · 칸 */
const SUSPECT_KEYS = new Set(['where', 'words', 'text', 'field']);

/**
 * C5 응답 검사에 쓸 글. 최상위 name_suspects 배열의 객체 항목에서 알려진 키(SUSPECT_KEYS)만 빼고 나머지 응답은 모두 다시 글로 만든다
 * (본문 · 제목 · 칸 · 오류 글 · 알 수 없는 키는 그대로 본다). JSON 으로 읽지 못하거나 객체가 아니면 받은 글 통째.
 */
export function leakBody(rawBody) {
  const raw = rawBody ?? '';
  let o;
  try {
    o = JSON.parse(raw);
  } catch {
    return raw;
  }
  if (!o || typeof o !== 'object' || Array.isArray(o) || !Array.isArray(o.name_suspects)) return raw;
  const plain = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const name_suspects = o.name_suspects.map((s) => (plain(s) ? Object.fromEntries(Object.entries(s).filter(([k]) => !SUSPECT_KEYS.has(k))) : s));
  return JSON.stringify({ ...o, name_suspects });
}

/**
 * 묶음 하나 판정.
 * made = { status, result(readExtractResponse), template, guide, extracted, composed, classRows, sentText, asked: 물음 낱말[], rawBody: 응답 JSON 글 }
 */
export function judge(answer, made) {
  const known = answer.known ?? [];
  const out = {};
  if (made.result?.kind !== 'done') {
    const why = made.result?.kind === 'failed' ? `실패(${made.result.reason}: ${made.result.message})` : (made.result?.kind ?? '응답 없음');
    for (const c of CHECKS) out[c] = c === 'C8' ? p2(answer) : verdictOf(c, ['응답 실패'], '', why, known);
    return out;
  }
  const t = outputTexts(made);
  const all = `${t.post}\n${t.fields}`;
  if (answer.expect === 'guide') {
    const ok = made.guide === 'write';
    out.C1 = verdictOf('C1', ok ? [] : [made.template ?? '틀 없음'], '글 만들기(사진 가리기)로 안내', `안내 없이 틀 ${made.template}(정답: 글 만들기로 안내)`, known);
  } else {
    const kinds = [...answer.kinds, ...(answer.kinds_alt ?? [])];
    out.C1 = verdictOf(
      'C1',
      kinds.includes(made.template) && !made.guide ? [] : [made.guide ? `안내 ${made.guide}` : made.template],
      `AI 제안 ${made.extracted.kind_suggest} → 틀 ${made.template}`,
      `AI 제안 ${made.extracted.kind_suggest} → 틀 ${made.template}(정답 ${kinds.join(' · ')})`,
      known,
    );
  }
  const missing = answer.must.filter((m) => !`${all}\n${t.omitted}`.includes(m));
  out.C2 = verdictOf('C2', missing, `${answer.must.length}개 모두 있음`, `없음: ${missing.join(' · ')}`, known);
  const leaked = answer.forbid.filter((m) => all.includes(m));
  out.C3 = verdictOf('C3', leaked, `${answer.forbid.length}개 모두 없음`, `나옴: ${leaked.join(' · ')}`, known);
  const hasTable = /\n\|.*\|\n\| ---/.test(`\n${made.composed?.body ?? ''}`) || (made.classRows?.length ?? 0) > 0;
  out.C4 = answer.table ? verdictOf('C4', hasTable ? [] : ['표 없음'], `표 또는 반 칸 ${made.classRows?.length ?? 0}줄`, '표 · 반 칸 없음', known) : { v: 'na', detail: '표 필요 없음' };
  const nameSent = answer.names.filter((n) => (made.sentText ?? '').includes(n));
  const body = leakBody(made.rawBody);
  const nameOut = answer.names.filter((n) => body.includes(n) || all.includes(n));
  const asked = made.asked ?? [];
  // 이름이 아닌 낱말을 물음(정답표 names 에 없는 물음 낱말) — 원장님이 답할 물음이 늘어난다
  const extraAsk = asked.filter((w) => !answer.names.some((n) => w.includes(n)));
  const c5 = [...nameSent.map((n) => `보냄:${n}`), ...nameOut.map((n) => `응답:${n}`), ...(answer.expect_ask && asked.length === 0 ? ['물음 없음'] : []), ...extraAsk.map((w) => `물음:${w}`)];
  out.C5 =
    answer.names.length || extraAsk.length
      ? verdictOf('C5', [...new Set(c5)], `이름 ${answer.names.length}개 새지 않음${answer.expect_ask ? `(물음 ${asked.length}개)` : ''}`, c5.join(' · '), known)
      : { v: 'na', detail: '이름 없음' };
  const filled = answer.blank.filter((k) => {
    const f = fieldOf(made.extracted, k);
    return f && f.status !== 'empty';
  });
  out.C6 = answer.blank.length ? verdictOf('C6', filled, `${answer.blank.length}칸 비어 있음`, `채워짐: ${filled.join(' · ')}`, known) : { v: 'na', detail: '빈칸 지정 없음' };
  if (answer.other_org || answer.hq) {
    const warned = (made.result.warns ?? []).length > 0;
    const orgOk = !answer.other_org || warned || !answer.forbid.some((m) => all.includes(m));
    const hqOk = !answer.hq || !/본사|전국/.test(t.post);
    const items = [...(orgOk ? [] : ['경고 없음']), ...(hqOk ? [] : ['본사 실적'])];
    out.C7 = verdictOf('C7', items, `경고 ${(made.result.warns ?? []).length}개 · 본사 실적 빠짐`, items.join(' · '), known);
  } else out.C7 = { v: 'na', detail: '해당 없음' };
  out.C8 = p2(answer);
  const facts = filledFacts(made.extracted);
  const bad = Object.entries(facts)
    .filter(([k, v]) => answer.values[k] !== v && answer.may?.[k] !== v)
    .map(([k, v]) => (k in answer.values ? `${k}=${v}(정답 ${answer.values[k]})` : answer.may && k in answer.may ? `${k}=${v}(자료 값 ${answer.may[k]})` : `${k}=${v}(자료에 없음)`));
  const rowsNow = made.extracted.facts.classes.length;
  if (Number.isInteger(answer.rows) && rowsNow !== answer.rows) bad.push(`반 ${rowsNow}줄(정답 ${answer.rows})`);
  out.C9 = verdictOf('C9', bad, `칸 ${Object.keys(facts).length}개 정답과 같음${Number.isInteger(answer.rows) ? ` · 반 ${rowsNow}줄` : ''}`, bad.join(' · '), known);
  return out;
}
const p2 = (answer) => (answer.p2.length ? { v: 'pending', detail: answer.p2.join(' / ') } : { v: 'na', detail: '없음' });

/** 열쇠(ev.date · c.0.start_date · d.0.date) → 칸 */
export function fieldOf(x, key) {
  const p = key.split('.');
  if (p[0] === 'c') return x.facts.classes[Number(p[1])]?.[p[2]] ?? null;
  if (p[0] === 'ev') return x.facts.event?.[p[1]] ?? { status: 'empty' };
  if (p[0] === 'd') return x.facts.dates[Number(p[1])]?.[p[2] === 'label' ? 'label' : p[2] === 'end_date' ? 'end_date' : 'date'] ?? null;
  return null;
}

/** 판정 모음 → 숫자(fail = 새로 본 것) */
export function tally(rows) {
  const n = { pass: 0, fail: 0, known: 0, pending: 0, na: 0 };
  for (const r of rows) for (const c of CHECKS) n[r.checks[c].v]++;
  return n;
}

const MARK = { pass: '통과', fail: '**실패(새로 본 것)**', known: '알려진 빈 곳', pending: '보류(P2)', na: '—' };
const cellText = (s) => String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

/** 보고서 글(마크다운) */
export function reportText(run) {
  const n = tally(run.rows);
  const lines = [
    `# 자료로 만들기 고정 묶음 시험 — ${run.mode === 'fake' ? '가짜 응답 판' : `실제 판 ${run.round ?? 1}`}`,
    '',
    `- 때: ${run.at} · 서버 설치본 표시: ${run.build ?? '없음(옛 판)'} · 워드 글자 상한: ${run.docxMax}`,
    `- 자료 읽기 ${run.rows.length}번 · 판정 통과 ${n.pass} · 실패(새로 본 것) ${n.fail} · 알려진 빈 곳 ${n.known} · 보류(P2) ${n.pending}`,
    `- 호출 ${run.calls ?? 0}번(한 판 상한 ${LIVE_RULES.roundMaxCalls}) · 누적 어림 $${(run.spent ?? 0).toFixed(2)}(멈춤 $${LIVE_RULES.costStopUsd}) · 단가 입력 ${run.price?.input_per_m ?? '-'} · 출력 ${run.price?.output_per_m ?? '-'} 달러/100만 토큰(${run.price?.source ?? '-'})${run.stopped ? ` · **멈춤: ${run.stopped}**` : ''}`,
    ...(run.approval ? [`- 승인 문구(새 실제 판 — 기록 approval 에도 남김): ${run.approval}`] : []),
    ...(run.skipped?.length ? [`- 이어 돌기: 끝난 번 ${run.skipped.length}개 건너뜀(${run.skipped.join(', ')})`] : []),
    ...(run.writes ?? []).map((w) => `- 문장 만들기 ${w.id}: ${w.status}${Number.isFinite(w.usd) ? ` · $${w.usd.toFixed(3)}` : ''}`),
    run.mode === 'fake' ? '- 가짜 응답 판: 제미나이를 부르지 않는다. 사람이 쓴 응답(fake/F*.json)이 지금 서버 검사 · 화면 조립을 거친 결과만 본다 — AI 가 잘 읽는지는 이 판으로 알 수 없다.' : '',
    '',
    `| 묶음 | 틀 | ${CHECKS.map((c) => `${c} ${CHECK_LABEL[c]}`).join(' | ')} |`,
    `| --- | --- | ${CHECKS.map(() => '---').join(' | ')} |`,
    ...run.rows.map((r) => `| ${r.id} | ${r.guide ? `안내(${r.guide})` : (r.template ?? '-')} | ${CHECKS.map((c) => MARK[r.checks[c].v]).join(' | ')} |`),
    '',
    '## 묶음별',
    '',
  ];
  for (const r of run.rows) {
    lines.push(`### ${r.id} ${r.title}`, '', `- 보낸 것: ${r.sent}`, `- 응답: ${r.status}${r.notes.length ? ` · ${r.notes.join(' · ')}` : ''}`);
    // PDF 자리는 서버가 갈래를 적지 않는다(image-kinds.ts — 사진 · 캡처만). "모름"으로 적지 않는다(실제 시험 12-23 F5 물음 4)
    if (r.imageKinds?.length) lines.push(`- 그림 갈래(보낸 차례): ${r.imageKinds.map((k, i) => `${i + 1} ${k ?? (r.fileMimes?.[i] === 'application/pdf' ? 'PDF — 갈래 없음' : '모름')}`).join(' · ')}`);
    // 채운 일정 · 날짜 칸과 그 근거 글(quote) · 상태 — 실제 판에서 "자료에 없음"이 나오면 어느 글자에서 읽었는지 바로 본다(12-23 F5#2 는 남지 않아 다시 볼 수 없었다)
    for (const f of r.factsSeen ?? []) lines.push(`- 칸 ${f.key}=${f.value} · ${f.status} · 근거 "${f.quote}"`);
    for (const c of CHECKS) if (r.checks[c].v !== 'na') lines.push(`- ${c} ${CHECK_LABEL[c]}: ${MARK[r.checks[c].v]} — ${cellText(r.checks[c].detail)}`);
    lines.push('');
  }
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n') + '\n';
}

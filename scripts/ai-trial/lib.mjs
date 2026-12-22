/**
 * 설명회 · 행사 · 학습노트 · 일반 공지 · 센터 이모저모 실제 AI 시험 도구의 순수 부분(12-21 판: 고정 묶음 4건 · 유료 호출 4번, 12-22 판: 6건 — fixtures.mjs).
 * 한 판 계획 · 막이(한 판 · 한 건 1번 · 누적 · 비용) · 요청 본문 · 응답 읽기 · 기계 판정 · 보고서 글. 네트워크 · 파일 쓰기 없음(시험: lib.test.mjs).
 * 상한 값: 아래 상수가 기본값이고, 판마다 trial.mjs 인자(--max-calls · --total-max · --cost-stop)로 바꾼 값은 limitsFor 가 한 곳에서 묶는다.
 * 장부 줄 다루기(예약 · 채우기 · 끊긴 줄 되살리기)와 단가 · 비용 셈은 수업 살펴보기 도구(../class-look-trial/lib.mjs)의 것을 그대로 쓴다 — 그 파일은 바꾸지 않는다.
 */
import { maskInput } from '../../supabase/functions/_shared/ai-guard.ts';
import { CALL_MAX_USD } from '../class-look-trial/lib.mjs';

/** 한 판 AI 호출 상한 기본값(고정 묶음 4건 × 1번). 실제 한 판 상한은 "이번 판에 고른 건 수"와 이 값(또는 --max-calls) 가운데 작은 쪽 */
export const ROUND_MAX_CALLS = 4;
/** 한 건 AI 호출 상한 — 되묻기가 나오면 "건너뛰고 짧게 만들기"(answers 걸음)는 호출 1번이 더 들므로 부르기 전에 멈춘다 */
export const CASE_MAX_CALLS = 1;
/**
 * 소식지 한 건 AI 호출 상한: 실제 AI 는 첫 걸음(first)에서 늘 물음을 낸다(12-22 기록) — 글을 보려면 답 걸음(answers)이 꼭 있어야 해서 2번.
 * 답은 묶음의 answers(물음 차례대로 글 — 자료에 이미 있는 사실만) 또는 null(그 물음 건너뜀 — 화면 "모두 건너뛰고 짧게 만들기"와 같음).
 */
export const NL_CASE_MAX_CALLS = 2;
/** 틀별 한 건 상한 */
export const caseMaxFor = (template) => (template === 'newsletter' ? NL_CASE_MAX_CALLS : CASE_MAX_CALLS);
/** 이번 판에 고른 건들이 쓸 수 있는 AI 호출 수(한 판 상한의 "고른 건" 몫 — 소식지는 2번) */
export const planCalls = (plan) => plan.reduce((n, p) => n + caseMaxFor(p.template), 0);
/** 누적 AI 호출 상한(이 장부 — 원장님 승인 유료 호출 4건). 더 부르려면 새 승인과 사람이 고친 장부가 있어야 한다 */
export const TOTAL_MAX_CALLS = 4;
/** 누적 어림 + 다음 한 번 상한($0.35)이 이 값을 넘으면 부르지 않는다(4 × $0.35 = $1.40 이 들어가는 값) */
export const COST_STOP_USD = 1.5;
export { CALL_MAX_USD };
/** 인자로 받는 값의 바깥 한계(잘못 친 값 막이 — 승인 범위는 총괄이 넘기는 값이 정한다) */
export const HARD_MAX_CALLS = 12;
export const HARD_COST_USD = 5;
/** 기본 상한(인자 없이 돌릴 때 — 12-21 판 값 그대로) */
export const DEFAULT_LIMITS = Object.freeze({ round: ROUND_MAX_CALLS, total: TOTAL_MAX_CALLS, cost: COST_STOP_USD });

/** 1~HARD_MAX_CALLS 정수 인자 */
export function callsArg(name, raw) {
  const s = String(raw ?? '').trim();
  const n = /^\d+$/.test(s) ? Number(s) : NaN;
  if (!Number.isSafeInteger(n) || n < 1 || n > HARD_MAX_CALLS) throw new Error(`${name} 는 1~${HARD_MAX_CALLS} 정수입니다: ${raw}`);
  return n;
}
/** 0 초과 HARD_COST_USD 이하 달러 인자 */
export function costArg(name, raw) {
  const s = String(raw ?? '').trim();
  const n = /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > HARD_COST_USD) throw new Error(`${name} 는 0 초과 ${HARD_COST_USD} 이하 달러입니다: ${raw}`);
  return n;
}

/**
 * 이번 판 상한: 한 판 = min(고른 건 수, --max-calls 또는 기본 4), 누적 = --total-max 또는 기본 4, 비용 멈춤 = --cost-stop 또는 기본 $1.5.
 * 고른 건이 0이면 한 판 0(부르지 않음).
 */
export function limitsFor({ selected, maxCalls = null, totalMax = null, costStop = null }) {
  return {
    round: Math.min(selected, maxCalls ?? DEFAULT_LIMITS.round),
    total: totalMax ?? DEFAULT_LIMITS.total,
    cost: costStop ?? DEFAULT_LIMITS.cost,
  };
}

/** 사람이 승인한 명령으로 되돌릴 것(도구는 직접 바꾸지 않는다) */
export const REVERT_LIST = [
  '운영 DB ai_limits: enabled 와 하루 상한 세 칸(per_user_day · per_center_day · total_day)을 시험 전에 적어 둔 값으로(보고서 "되돌리기" 절 SQL)',
  '비밀 값 AI_WRITE_TEMPLATES: 시험 전 값으로(event_notice · study_note · general_notice · center_misc · newsletter 가운데 시험 때 더한 것을 뺌) — 해시로 되돌린 값 확인',
  '비밀 값 AI_WRITE_MODE: 시험 전 값으로 — 해시로 확인',
  '임시 글 · 임시 일정 · 노트 · 이모저모 사진: 지우지 않고 남긴다(수업 살펴보기 시험 때 원장님 결정과 같게) — 다시 돌려 생긴 앞 글(상태 파일 abandoned)도 같다. 상태 임시저장(draft) 그대로인지만 확인',
  '운영 ai_runs 개수: 시험 전 · 뒤 개수 차이가 장부 호출 수와 같은지 맞대기(다르면 장부가 덜 센 것 — 더 돌리지 않고 보고)',
];

export const TEMPLATE_LABEL = { event_notice: '설명회 · 행사', study_note: '학습노트', general_notice: '일반 공지', center_misc: '센터 이모저모', newsletter: '소식지' };

/**
 * 한 판 계획: 묶음마다 1건. only = 묶음 번호 목록(고른 건만 · 그 차례대로). 없는 번호 · 같은 번호 두 번은 던진다.
 * only 가 없으면 묶음 파일 차례 전부.
 */
export function roundPlan(fixtures, only = null) {
  if (!only) return fixtures.map((f) => ({ key: f.id, fx: f.id, template: f.template }));
  const seen = new Set();
  return only.map((id) => {
    const f = fixtures.find((x) => x.id === id);
    if (!f) throw new Error(`--only 에 없는 건: ${id}(있는 건 ${fixtures.map((x) => x.id).join(',')})`);
    if (seen.has(id)) throw new Error(`--only 에 같은 건이 두 번: ${id}`);
    seen.add(id);
    return { key: f.id, fx: f.id, template: f.template };
  });
}

/**
 * 부르기 전 막이: 이번 판 · 이 건 · 누적 AI 호출 · 누적 어림 비용. 막히면 { ok: false, why, scope: 'case' | 'run' }
 * scope 'case' = 이 건만 멈추고 다음 건으로(되묻기 뒤 두 번째 호출), 'run' = 판 전체를 멈춘다.
 */
export function guard({ roundCalls, caseCalls, totalCalls, totalCost, caseMax = CASE_MAX_CALLS }, limits = DEFAULT_LIMITS) {
  const { round, total, cost } = limits;
  // 한 건 막이를 먼저 본다: 마지막 건의 되묻기 뒤 두 번째 호출이 한 판 막이로 잘못 표시되지 않게(그 건만 멈춤 — 판은 끝까지 감)
  if (caseCalls >= caseMax) return { ok: false, scope: 'case', why: `이 건 AI 호출 ${caseCalls}번 — 한 건 ${caseMax}번 상한(되묻기를 건너뛰고 짧게 만들려면 호출 1번이 더 필요 — 부르지 않음)` };
  if (roundCalls >= round) return { ok: false, scope: 'run', why: `이번 판 AI 호출 ${roundCalls}번 — 한 판 ${round}번 상한` };
  if (totalCalls >= total) return { ok: false, scope: 'run', why: `누적 AI 호출 ${totalCalls}번 — 누적 ${total}번 상한(승인된 유료 호출 수)` };
  if (totalCost + CALL_MAX_USD > cost) return { ok: false, scope: 'run', why: `누적 어림 비용 $${totalCost.toFixed(3)} + 다음 한 번 상한 $${CALL_MAX_USD} > $${cost} — 멈춤` };
  return { ok: true };
}

/** 메모 줄(가짜 판은 표시를 맨 앞에) */
const memoOf = (f, fakeMark) => [...(fakeMark && f.fake_mark ? [f.fake_mark] : []), ...f.memo].join('\n');

/**
 * 보내기 전 가리기(화면과 같은 maskInput — 이름 · 연락처 · 주소 꼴). 묶음에는 가릴 것이 없어야 하므로 가린 곳 수를 돌려 기록한다.
 * 돌려주는 값: { text, masked }
 */
export function maskText(s) {
  const m = maskInput(String(s ?? ''));
  return { text: m.text, masked: m.masked ?? 0 };
}

/**
 * 요청 본문(handler.ts · request.ts · look-request.ts 약속). 학습노트 · 이모저모는 첫 걸음(first)만 — 이 도구는 두 번째 걸음을 부르지 않는다.
 * 일반 공지: data {}(화면 ai-write.ts 와 같다 — 메모 한 덩어리만). 이모저모: data { line, subject: '', photos }(화면 ai-look.ts buildLookRequest —
 * "AI 에게 전할 말" 첫 줄이 line, 나머지가 메모).
 */
export function buildRequest({ f, centerId, postId, photos = [], fakeMark = false }) {
  const memo = maskText(memoOf(f, fakeMark));
  if (f.template === 'newsletter') {
    // 소식지: 화면 NlInput 의 일정 · 카드를 그대로(서버가 날짜 · 기간 · 표를 읽지 않는다) + 자료 글 · 메모. 첫 걸음만
    let masked = memo.masked;
    const m = (s) => {
      const r = maskText(s ?? '');
      masked += r.masked;
      return r.text;
    };
    const events = f.nl.events.map((e) => ({ ...e, title: m(e.title), target: m(e.target), note: m(e.note) }));
    const cards = f.nl.cards.map((c) => ({ ...c, title: m(c.title), target: m(c.target), desc: m(c.desc) }));
    const source = m(f.source.join('\n'));
    const body = { template: 'newsletter', center_id: centerId, post_id: postId, step: 'first', data: { month: f.nl.month, events, cards, source }, memo: memo.text };
    if (masked) body.screen_masked = masked;
    return body;
  }
  if (f.template === 'general_notice') {
    const body = { template: 'general_notice', center_id: centerId, post_id: postId, data: {}, memo: memo.text };
    if (memo.masked) body.screen_masked = memo.masked;
    return body;
  }
  if (f.template === 'center_misc') {
    const line = maskText(f.line);
    const masked = memo.masked + line.masked;
    const body = { template: 'center_misc', center_id: centerId, post_id: postId, step: 'first', data: { line: line.text, subject: '', photos: [...photos] }, memo: memo.text };
    if (masked) body.screen_masked = masked;
    return body;
  }
  if (f.template === 'event_notice') {
    const topics = f.topics.map((t) => maskText(t));
    const masked = memo.masked + topics.reduce((n, t) => n + t.masked, 0);
    const body = { template: 'event_notice', center_id: centerId, post_id: postId, data: { kind: f.kind, topics: topics.map((t) => t.text) }, memo: memo.text };
    if (masked) body.screen_masked = masked;
    return body;
  }
  const strength = maskText(f.strength);
  const masked = memo.masked + strength.masked;
  const body = { template: 'study_note', center_id: centerId, post_id: postId, step: 'first', data: { strength: strength.text, subject: f.subject, unit: '', practice: [], photos: [...photos] }, memo: memo.text };
  if (masked) body.screen_masked = masked;
  return body;
}

/**
 * 소식지 답 걸음(answers) 본문: 첫 걸음과 같은 자료 + 물음 답(물음 차례대로 묶음 f.answers[i], 없으면 null = 건너뜀).
 * 답 글자도 보내기 전에 가린다(maskText). 서버 newsletter-request.ts 약속: data.answers [{ id, question, answer | null }] 1~3개.
 */
export function nlAnswersBody(first, questions, f) {
  let masked = first.screen_masked ?? 0;
  const answers = questions.slice(0, 3).map((q, i) => {
    const raw = Array.isArray(f.answers) ? f.answers[i] : null;
    if (typeof raw !== 'string' || !raw.trim()) return { id: q.id, question: String(q.text ?? ''), answer: null };
    const m = maskText(raw);
    masked += m.masked;
    return { id: q.id, question: String(q.text ?? ''), answer: m.text };
  });
  const body = { ...first, step: 'answers', data: { ...first.data, answers } };
  if (masked) body.screen_masked = masked;
  return body;
}

/** 응답의 글(성공 · 불합격 · 글 이름 물음). event_notice 성공은 kind 가 없다 */
export function draftOf(res) {
  if (!res || typeof res !== 'object') return null;
  // 소식지: 머리말(intro = body) + 카드마다 제목 · 설명(news). 제목 · 요약은 화면이 자료로 만든다(응답에 없음)
  const nl = res.ok === true && Array.isArray(res.news) ? res : res.draft && Array.isArray(res.draft.news) ? res.draft : null;
  if (nl) return { title: '', summary: '', body: String(nl.intro ?? ''), news: nl.news, cover_index: null };
  const d = res.ok === true && typeof res.body === 'string' ? res : res.draft && typeof res.draft.body === 'string' ? res.draft : null;
  if (!d) return null;
  return { title: String(d.title ?? ''), summary: String(d.summary ?? ''), body: d.body, cover_index: d.cover_index ?? res.cover_index ?? null };
}

/** run_id null 로 끝나면 기록 시작(ai_run_begin) 전에 끝난 것이 확실한 실패 까닭(서버 handler.ts · look-handler.ts · errors.ts beginFailure) */
const PRE_RECORD_REASONS = ['input', 'confirm', 'off', 'limit_ours', 'auth'];
/**
 * reason 'error' 가운데 기록 시작 전에 끝난 것이 확실한 코드(관리자 · 센터 확인, 글 읽기, 사진 읽는 서버 없음, 비밀 값 없음, 기록 시작 실패).
 * 'internal'(index.ts 바깥 catch — 제미나이를 부른 뒤 응답 검사에서 난 예외도 이 모양)과 모르는 코드는 여기 없다 → AI 호출 1번으로 센다.
 */
const PRE_RECORD_ERROR_CODES = ['env_missing', 'db_read', 'not_admin', 'inactive_admin', 'owner_only', 'not_own_center', 'look_no_reader', 'ai_not_admin', 'db_42501', 'db_begin'];
const preRecordError = (code) => typeof code === 'string' && (PRE_RECORD_ERROR_CODES.includes(code) || /^db_begin_[0-9A-Z]{5}$/.test(code));

/**
 * 이 응답이 AI 호출(ai_runs 줄)로 셀 것인가. 세지 않는 것은 기록 시작 전에 끝난 것이 확실한 거절뿐이다(run_id null + 위 까닭 · 코드).
 * 서버가 AI 를 불렀을 수 있는 응답 — 내부 오류(internal) · 모르는 오류 코드 · 끊김(transport) · 시간 초과 · JSON 아닌 응답 — 은 1번으로 세고
 * 토큰을 모르므로 한 번 상한($0.35)으로 잡는다(PR #297 채점 B1: internal 을 세지 않아 다시 돌리면 장부 4 · 실제 5).
 */
export function countsAsAiCall(res) {
  if (!res || typeof res !== 'object') return true;
  if (typeof res.run_id === 'number') return true;
  if (res.ok !== false || res.run_id !== null) return true;
  if (PRE_RECORD_REASONS.includes(res.reason)) return false;
  if (res.reason === 'error' && preRecordError(res.code)) return false;
  return true;
}

/** 본문 글자 수(사진 묶음 줄 "[이미지 n]" 은 빼고, 띄어쓰기 포함) */
export function bodyLength(body) {
  return [
    ...String(body ?? '')
      .split('\n')
      .filter((l) => !/^\s*\[이미지[\s\d]+\]\s*$/.test(l))
      .join('\n')
      .replace(/\n{2,}/g, '\n')
      .trim(),
  ].length;
}

/** 걸린 곳 한 줄(막는 걸림 · 의심 · 말투 경고) */
const hitRow = (h, level) => ({ rule: h.rule, level: h.level ?? level, where: h.where ?? h.field ?? '', match: String(h.match ?? ''), sentence: String(h.sentence ?? '') });

/**
 * 기계 판정: 결과(통과 · 불합격 · 확인 필요 · 물음 · 멈춤) · 걸린 곳 · 본문 길이 · 짧게 안내.
 * passed = 글이 있고 서버가 통과(ok)했으며 막는 걸림이 없음. 내용 판단(지어냈는가 · 읽기 쉬운가)은 사람 몫이라 적지 않는다.
 */
export function judge(res) {
  const d = draftOf(res);
  const hits = [
    ...(Array.isArray(res?.hits) ? res.hits.map((h) => hitRow(h, 'block')) : []),
    ...(Array.isArray(res?.checks?.hits) ? res.checks.hits.map((h) => hitRow(h, 'warn')) : []),
    ...(Array.isArray(res?.warns) ? res.warns.map((h) => hitRow(h, 'warn')) : []),
    ...(Array.isArray(res?.tone_warns) ? res.tone_warns.map((h) => hitRow(h, 'warn')) : []),
  ];
  const blocks = hits.filter((h) => h.level !== 'warn');
  const outcome = !res
    ? '부르지 못함'
    : res.kind === 'questions'
      ? '물음'
      : res.ok === true
        ? '통과'
        : `${res.reason ?? '?'}${res.code ? `/${res.code}` : ''}`;
  const passed = !!d && res.ok === true && blocks.length === 0;
  return {
    outcome,
    passed,
    hits,
    blocks: blocks.length,
    bodyLength: d ? bodyLength(d.body) : null,
    titleLength: d ? [...d.title].length : null,
    summaryLength: d ? [...d.summary].length : null,
    short: res?.short === true,
    questions: Array.isArray(res?.questions) ? res.questions.map((q) => ({ id: q.id, text: q.text, choices: q.choices ?? [] })) : null,
  };
}

const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\n/g, ' ');

/** 한 건의 읽기 쉬운 .md */
export function caseMarkdown(rep) {
  const j = rep.judge ?? {};
  const out = [
    `# ${rep.key} — ${TEMPLATE_LABEL[rep.template] ?? rep.template}`,
    '',
    `- 보려는 것: ${rep.aim}`,
    `- 글 번호: ${rep.postId ?? '-'} · 결과 **${j.outcome ?? rep.outcome}** · AI 호출 ${rep.aiCalls}번 · 걸린 시간 ${rep.latencyMs}ms · 토큰(입력/출력/생각) ${rep.tokens.prompt}/${rep.tokens.output}/${rep.tokens.thought}${rep.tokensUnknown ? ' · **토큰 미확인**' : ''}`,
  ];
  if (rep.stopped) out.push(`- **멈춤**: ${rep.stopped}`);
  out.push('', '## 보낸 입력(가린 뒤)', '', '```json', JSON.stringify(rep.sent ?? null, null, 2), '```');
  if (rep.masked) out.push('', '서버 기록(ai_runs)의 가린 입력:', '', '```json', JSON.stringify(rep.masked, null, 2), '```');
  const d = rep.draft;
  if (d) {
    out.push('', '## 받은 글', '', `**제목** ${d.title}`, '', `**요약** ${d.summary}`, '', '**본문**', '', '```', d.body, '```');
    if (Array.isArray(d.news)) {
      out.push('', '**소식 카드**', '');
      for (const n of d.news) out.push(`- ${n.card === null ? '새 카드' : `카드 ${n.card}`} · ${n.title}: ${n.desc}`);
    }
    out.push('', `- 글자 수: 제목 ${j.titleLength} · 요약 ${j.summaryLength} · 본문 ${j.bodyLength}(사진 줄 빼고 띄어쓰기 포함)${j.short ? ' · 짧게 안내' : ''}`);
  }
  if (j.questions) {
    out.push('', '## 물음(되묻기)', '');
    for (const q of j.questions) out.push(`- ${q.id}: ${q.text}${q.choices.length ? ` [${q.choices.join(' / ')}]` : ''}`);
  }
  out.push('', '## 자동 검사', '', j.passed ? '- 막는 걸림 없음(서버 통과)' : `- 서버 결과: ${j.outcome}`);
  if (j.hits?.length) {
    out.push('', '| 규칙 | 단계 | 자리 | 낱말 | 문장 |', '|---|---|---|---|---|');
    for (const h of j.hits) out.push(`| ${cell(h.rule)} | ${h.level === 'warn' ? '경고' : '막음'} | ${cell(h.where)} | ${cell(h.match)} | ${cell(h.sentence)} |`);
  } else out.push('- 걸린 곳 없음');
  out.push('');
  return out.join('\n');
}

/** 판 요약 .md */
export function roundMarkdown({ mode, startedAt, rows, totals, price, stopped, revert, limits = DEFAULT_LIMITS, ledger = null }) {
  const lines = [
    `# AI 글 만들기 시험 (${mode === 'live' ? '실제' : '가짜'})`,
    '',
    `- 시작: ${startedAt}`,
    `- 모드: ${mode === 'live' ? '실제 AI(설치된 ai-write)' : '이 PC 가짜(handler.ts + 가짜 응답, 운영 DB · 저장소 · 네트워크 안 씀)'}`,
    `- AI 호출: 이번 판 ${totals.roundCalls}번 / 누적 ${totals.totalCalls}번(상한 한 판 ${limits.round} · 한 건 ${CASE_MAX_CALLS}(소식지 ${NL_CASE_MAX_CALLS}) · 누적 ${limits.total}${ledger ? ` — 장부 ${ledger}` : ''}), 서버 부름 ${totals.serverCalls}번`,
    `- 토큰: 입력 ${totals.tokens.prompt} · 출력 ${totals.tokens.output} · 생각 ${totals.tokens.thought}${totals.unknownTokenCalls ? ` · **토큰 미확인 ${totals.unknownTokenCalls}번**(한 번 $${CALL_MAX_USD} 로 셈)` : ''}`,
    `- 어림 비용: 누적 $${totals.totalCost.toFixed(4)}(멈춤 값 $${limits.cost}) — 단가 ${price.input_per_m}/${price.output_per_m}(1M 토큰당 입력/출력, ${price.source}${price.confirmed ? '' : ` · ${price.why}`})`,
    stopped ? `- **멈춤**: ${stopped}` : '- 멈춤: 없음',
    '',
    '| 건 | 틀 | 글 번호 | 결과 | AI 호출 | 토큰(입/출/생각) | 시간(ms) | 제목/요약/본문 글자 | 걸린 곳 | 메모 |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of rows) {
    const j = r.judge ?? {};
    const len = j.bodyLength === null || j.bodyLength === undefined ? '-' : `${j.titleLength}/${j.summaryLength}/${j.bodyLength}`;
    const hits = (j.hits ?? []).map((h) => `${h.rule}${h.level === 'warn' ? '(경고)' : ''}`);
    lines.push(`| ${r.key} | ${TEMPLATE_LABEL[r.template] ?? r.template} | ${r.postId ?? '-'} | ${cell(j.outcome ?? r.outcome)} | ${r.aiCalls} | ${r.tokens.prompt}/${r.tokens.output}/${r.tokens.thought} | ${r.latencyMs} | ${len} | ${cell([...new Set(hits)].join(', ') || '-')} | ${cell([r.stopped, ...(r.notes ?? [])].filter(Boolean).join(' · '))} |`);
  }
  lines.push('', '## 되돌릴 것(도구는 바꾸지 않음 — 사람이 승인한 명령으로)', '', ...revert.map((x, i) => `${i + 1}. ${x}`), '');
  return lines.join('\n');
}

/**
 * 화면 단추 시험 도구(scripts/screen-trial)의 순수 규칙 — 브라우저 · 네트워크 없이 시험한다(lib.test.mjs).
 * 총괄 지시 msg_e85e09679016 2번: 12-17 뒤로 관리자 화면 단추를 실제 서버에 대고 눌러 본 적이 없다(그날 화면 10초 제한이 AI 요청을 모두 끊고 서버는 돌며 과금).
 *
 * 여기 있는 것:
 *   - 인자(parseArgs): 실제 판은 --live · WEIZ_TRIAL_LIVE=yes · --approval "<승인 문구>" 셋이 다 있어야 한다.
 *   - 부르기 장부(SCREEN_RULES · mayCall · reserve · settle): 부르기 직전 상한만큼 예약해 쓰고 부른 뒤 잰 값으로 고친다(make-from-trial 과 같은 꼴). 한 판 3번 · 흐름마다 1번.
 *   - 요청 판정(fnKind · checkWrite): 어떤 서버 함수 요청이 AI 부르기인지, 어떤 DB 쓰기를 보낼지(임시저장 · 송도 · "[시험]" 제목만).
 *   - 가리기(scrub · firstLine): 비밀 값(계정 · 암호 · 토큰 · 키)과 토큰 모양 글자를 모든 출력에서 지운다.
 */
import { checkApproval } from '../make-from-trial/lib.mjs';

/** 시험 센터(이곳 밖 쓰기는 막는다) */
export const TRIAL_CENTER = 'songdo';
/** 시험 글 제목 머리 */
export const TRIAL_MARK = '[시험]';
/** 흐름 이름 */
export const FLOWS = Object.freeze(['a', 'b', 'c']);

/**
 * 부르기 규칙. upper = 한 번 상한 어림 달러(make-from-trial LIVE_RULES.upper 의 A · B · W 와 같은 값 — F6 사진 A, F14 그림 든 워드 B, 글 만들기 W).
 * costStopUsd = 이 도구 누적 장부의 멈춤 값(판을 넘어 쌓인다).
 */
export const SCREEN_RULES = Object.freeze({
  maxCallsPerRun: 3,
  maxCallsPerFlow: 1,
  costStopUsd: 2,
  upper: Object.freeze({ a: 0.07, b: 0.12, c: 0.13 }),
});

const finiteNonNeg = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** 인자 읽기. 실제 판 조건이 하나라도 빠지면 던진다(브라우저를 열기 전) */
export function parseArgs(argv, env = process.env) {
  const o = { live: false, approval: null, only: [...FLOWS], out: null, f6: null, f14: null, slowMs: 0 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${a} 뒤에 값이 없습니다`);
      return x;
    };
    if (a === '--live') o.live = true;
    else if (a === '--approval') o.approval = checkApproval(v());
    else if (a === '--only') o.only = v().split(',').map((s) => s.trim());
    else if (a === '--out') o.out = v();
    else if (a === '--fixtures') o.f6 = v();
    else if (a === '--fixtures-f14') o.f14 = v();
    else if (a === '--slow') o.slowMs = Number(v()) * 1000;
    else throw new Error(`모르는 인자 ${a}`);
  }
  if (!o.only.length || o.only.some((f) => !FLOWS.includes(f))) throw new Error(`--only 는 ${FLOWS.join(',')} 가운데서`);
  if (!Number.isInteger(o.slowMs) || o.slowMs < 0 || o.slowMs > 120_000) throw new Error('--slow 는 0~120(초)');
  if (o.live) {
    if (env.WEIZ_TRIAL_LIVE !== 'yes') throw new Error('실제 판은 --live 와 환경 값 WEIZ_TRIAL_LIVE=yes 가 둘 다 있어야 합니다');
    if (!o.approval) throw new Error('실제 판은 --approval "<누가 · 언제 · 무엇을 승인>" 이 있어야 합니다');
    if (o.slowMs) throw new Error('--slow 는 가짜 판에서만 씁니다');
  } else if (o.approval) throw new Error('--approval 은 실제 판(--live)에서만 씁니다');
  return o;
}

// ── 장부 ─────────────────────────────────────────────

/** 누적 장부 검사: { spent, runs: [{ at, approval, calls, flows: { a: n } }] } — 모양이 틀리면 던진다 */
export function checkLedger(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('장부가 객체가 아닙니다');
  if (!finiteNonNeg(doc.spent)) throw new Error('장부 spent 가 0 이상의 숫자가 아닙니다');
  if (!Array.isArray(doc.runs)) throw new Error('장부 runs 가 목록이 아닙니다');
  for (const r of doc.runs) {
    if (!r || typeof r !== 'object' || !finiteNonNeg(r.calls) || typeof r.at !== 'string' || !r.flows || typeof r.flows !== 'object') throw new Error('장부의 판 기록 모양이 이상합니다');
  }
  return doc;
}

/** 이번 부르기를 해도 되나: 한 판 3번 · 흐름마다 1번 · 누적 어림 + 이번 상한 ≤ 멈춤 값 */
export function mayCall(run, ledger, flow) {
  if (!FLOWS.includes(flow)) return { ok: false, why: `모르는 흐름 ${flow}` };
  if (!finiteNonNeg(ledger?.spent) || !finiteNonNeg(run?.calls)) return { ok: false, why: '장부 값이 숫자가 아님' };
  if (run.calls >= SCREEN_RULES.maxCallsPerRun) return { ok: false, why: `한 판 ${SCREEN_RULES.maxCallsPerRun}번에 닿음` };
  if ((run.flows[flow] ?? 0) >= SCREEN_RULES.maxCallsPerFlow) return { ok: false, why: `흐름 ${flow} 는 ${SCREEN_RULES.maxCallsPerFlow}번만 부른다` };
  const next = SCREEN_RULES.upper[flow];
  if (ledger.spent + next > SCREEN_RULES.costStopUsd + 1e-9) return { ok: false, why: `누적 어림 $${ledger.spent.toFixed(2)} + 이번 상한 $${next} 가 $${SCREEN_RULES.costStopUsd} 를 넘음` };
  return { ok: true, why: '' };
}
/** 부르기 직전: 판 호출 +1, 흐름 +1, 누적 + 상한(장부를 고쳐 돌려준다 — 부르는 쪽이 바로 파일에 쓴다) */
export function reserve(run, ledger, flow) {
  run.calls += 1;
  run.flows[flow] = (run.flows[flow] ?? 0) + 1;
  ledger.spent += SCREEN_RULES.upper[flow];
}
/** 부른 뒤: 잰 값(usd)이 있으면 예약한 상한을 그 값으로 바꾼다(모르면 상한 그대로 — 크게) */
export function settle(ledger, flow, usd) {
  if (!finiteNonNeg(usd)) return;
  ledger.spent = Math.max(0, ledger.spent - SCREEN_RULES.upper[flow] + usd);
}

// ── 요청 판정 ─────────────────────────────────────────

/**
 * 서버 함수 요청의 종류: 'probe'(자료 읽기 판 확인 — 빈 본문, AI · 기록 없음) · 'ai'(AI 를 부르는 요청 — 장부를 거친다) · 'other'(이 도구가 쓰지 않는 함수 — 막는다).
 * ai-extract 는 source 가 있어야 AI 를 부른다(make-from-input.ts readLevel 의 판 확인은 {}).
 */
export function fnKind(name, body) {
  if (name === 'ai-extract') return body && typeof body === 'object' && 'source' in body ? 'ai' : 'probe';
  if (name === 'ai-write' || name === 'ai-image') return 'ai';
  return 'other';
}

/** 읽기만 하는 DB 함수(보내도 되는 것) */
export const READ_RPC = Object.freeze(['media_referenced', 'inquiry_admin_ready', 'admin_export_check']);

const KST_MONTH = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
/** 소식지 시험 달: 고를 수 있는 마지막 달(오늘의 12달 뒤 — editor/newsletter.ts monthOptions). 그 센터 · 그 달 자리 하나를 시험 글이 차지하므로 가장 먼 달 */
export function trialMonth(now = new Date()) {
  const [y, m] = KST_MONTH(now).split('-').map(Number);
  const t = y * 12 + (m - 1) + 12;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

const marked = (t) => typeof t === 'string' && t.trimStart().startsWith(TRIAL_MARK);
const no = (why) => ({ ok: false, why, body: null });

/**
 * DB 쓰기(rest/v1) 한 건을 보낼지. 돌려줌 { ok, why, body } — body 가 있으면 그 본문으로 바꿔 보낸다(소식지 제목 머리만).
 * 보내는 것: posts 새 글(임시저장 · 송도 · "[시험]" 제목 — 소식지는 제목 칸이 없어 머리를 붙이고, 달은 trialMonth), 이 판이 만든 글의 고치기(임시저장 그대로) ·
 *   그 글의 post_sources(AI 원본 기록), DB 함수 event_notice_create(임시저장 · 송도 · "[시험]" 제목), 읽기 DB 함수.
 * 그 밖(공개 · 확인 요청 · 지우기 · 다른 표 · 다른 센터 · 다른 DB 함수)은 모두 막는다.
 * made = 이 판이 만든 글 번호 모음(문자열).
 */
export function checkWrite({ table, method, search, body, made = new Set(), now = new Date() }) {
  const p = new URLSearchParams(search ?? '');
  const idEq = (p.get('id') ?? '').replace(/^eq\./, '');
  if (method === 'GET' || method === 'HEAD') return { ok: true, why: '', body: null };
  const rpc = /^rpc\/(.+)$/.exec(table)?.[1] ?? null;
  if (rpc) {
    if (READ_RPC.includes(rpc)) return { ok: true, why: '', body: null };
    if (rpc !== 'event_notice_create') return no(`DB 함수 ${rpc} 는 시험에서 부르지 않음`);
    const post = body?.p_post ?? {};
    const ev = body?.p_event ?? {};
    if ((body?.p_status ?? 'draft') !== 'draft') return no(`event_notice_create 상태 ${body?.p_status} — 임시저장만`);
    if (post.center_id !== TRIAL_CENTER || ev.center_id !== TRIAL_CENTER) return no(`event_notice_create 센터 ${post.center_id}/${ev.center_id} — ${TRIAL_CENTER} 만`);
    if (!marked(post.title)) return no(`event_notice_create 제목이 "${TRIAL_MARK}"로 시작하지 않음`);
    return { ok: true, why: '', body: null };
  }
  if (table === 'posts') {
    if (method === 'POST') {
      if (Array.isArray(body)) return no('posts 여러 줄 넣기');
      if ((body?.status ?? 'draft') !== 'draft') return no(`posts 상태 ${body?.status} — 임시저장만`);
      if (body?.center_id !== TRIAL_CENTER) return no(`posts 센터 ${body?.center_id} — ${TRIAL_CENTER} 만`);
      if (body?.template === 'newsletter') {
        if (body.newsletter_month !== `${trialMonth(now)}-01`) return no(`소식지 달 ${body.newsletter_month} — 시험 달 ${trialMonth(now)}-01 만`);
        return { ok: true, why: '', body: marked(body.title) ? null : { ...body, title: `${TRIAL_MARK} ${body.title ?? ''}`.trim() } };
      }
      if (!marked(body?.title)) return no(`posts 제목이 "${TRIAL_MARK}"로 시작하지 않음`);
      return { ok: true, why: '', body: null };
    }
    if (method === 'PATCH') {
      if (!made.has(idEq)) return no(`이 판이 만들지 않은 글(${idEq || '번호 없음'}) 고치기`);
      if (body?.status !== undefined && body.status !== 'draft') return no(`posts 상태 ${body.status} — 임시저장만`);
      if (body?.center_id !== undefined && body.center_id !== TRIAL_CENTER) return no(`posts 센터 ${body.center_id}`);
      if (body?.title !== undefined && !marked(body.title)) {
        if (body?.template === 'newsletter' || body?.newsletter_month) return { ok: true, why: '', body: { ...body, title: `${TRIAL_MARK} ${body.title ?? ''}`.trim() } };
        return no(`posts 제목이 "${TRIAL_MARK}"로 시작하지 않음`);
      }
      return { ok: true, why: '', body: null };
    }
    return no(`posts ${method} — 지우기 등은 막음`);
  }
  if (table === 'post_sources') {
    if (method !== 'POST' && method !== 'PATCH') return no(`post_sources ${method}`);
    const rows = Array.isArray(body) ? body : [body];
    if (!rows.every((r) => r && made.has(String(r.post_id)))) return no('이 판이 만들지 않은 글의 post_sources');
    return { ok: true, why: '', body: null };
  }
  return no(`${table} ${method} — 시험에서 쓰지 않는 표`);
}

// ── 가리기 ─────────────────────────────────────────────

const JWT = /eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]*/g;
const BEARER = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const TOKEN_FIELD = /("?(?:access_token|refresh_token|provider_token|apikey|password)"?\s*[:=]\s*"?)[^"&\s,}]+/gi;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 글자에서 비밀 값(주어진 값 그대로)과 토큰 모양을 "[가림]"으로. 4자 미만 값은 넣지 않는다(흔한 글자를 지우지 않게) */
export function scrub(text, secrets = []) {
  let s = String(text ?? '');
  for (const v of secrets) if (typeof v === 'string' && v.length >= 4) s = s.replace(new RegExp(esc(v), 'g'), '[가림]');
  return s.replace(JWT, '[가림]').replace(BEARER, '$1 [가림]').replace(TOKEN_FIELD, '$1[가림]');
}
/** 오류는 첫 줄만(요청 · 응답 · 비밀 값이 여러 줄로 따라 나오지 않게) + 가리기 */
export const firstLine = (e, secrets = []) => scrub(String(e instanceof Error ? e.message : e).split(/\r?\n/)[0].slice(0, 200), secrets);

// ── 보고서 ─────────────────────────────────────────────

/** 걸음 기록 → 보고서 줄(report.md). 이미 가린 기록만 받는다 */
export function reportText(run) {
  const out = [
    `# 화면 단추 시험 — ${run.mode === 'live' ? '실제 판' : '가짜 판'} ${run.at}`,
    '',
    `- 화면 폭: 360 · 센터: ${TRIAL_CENTER} · 제목 머리: ${TRIAL_MARK} · 공개 · 확인 요청 없음`,
    `- AI 부르기: ${run.calls}번(한 판 상한 ${SCREEN_RULES.maxCallsPerRun}) · 누적 어림 $${run.spent.toFixed(2)}${run.approval ? ` · 승인: ${run.approval}` : ''}`,
    run.slowMs ? `- 가짜 응답 늦춤: ${run.slowMs / 1000}초` : '',
    run.stopped ? `- 멈춤: ${run.stopped}` : '',
    '',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
  for (const f of run.flows) {
    out.push(`## 흐름 ${f.flow} — ${f.title}`, '', `- 결과: ${f.outcome}${f.error ? ` — ${f.error}` : ''}`, `- 화면에 보인 것: ${f.shown}`);
    if (f.draft) out.push(`- 임시저장: 글 ${f.draft.id ?? '?'} · ${f.draft.title ?? ''}`);
    out.push('', '| # | 누른 것 · 한 일 | 시각 | 캡처 |', '|---|---|---|---|');
    f.steps.forEach((s, i) => out.push(`| ${i + 1} | ${s.what.replace(/\|/g, '/')} | ${s.at} | ${s.shot ?? ''} |`));
    out.push('', '| 요청 | 시작 | 끝 | 걸린 초 | HTTP | 결과 |', '|---|---|---|---|---|---|');
    for (const r of f.requests) {
      const cut = typeof r.cut === 'number' ? ` · **화면이 ${(r.cut / 1000).toFixed(1)}초에 먼저 끊음**` : '';
      out.push(`| ${r.name} | ${r.start} | ${r.end ?? ''} | ${r.ms === null ? '' : (r.ms / 1000).toFixed(1)} | ${r.status ?? ''} | ${r.note}${cut} |`);
    }
    if (f.text) out.push('', '보인 결과 글:', '', '```', f.text, '```');
    out.push('');
  }
  if (run.blocked.length) out.push('## 막은 요청', '', ...run.blocked.map((b) => `- ${b}`), '');
  return out.join('\n');
}

/**
 * 화면 단추 시험 도구(scripts/screen-trial)의 순수 규칙 — 브라우저 · 네트워크 없이 시험한다(lib.test.mjs).
 * 총괄 지시 msg_e85e09679016 2번: 12-17 뒤로 관리자 화면 단추를 실제 서버에 대고 눌러 본 적이 없다(그날 화면 10초 제한이 AI 요청을 모두 끊고 서버는 돌며 과금).
 *
 * 여기 있는 것:
 *   - 인자(parseArgs): 실제 판은 --live · WEIZ_TRIAL_LIVE=yes · --approval "<승인 문구>" 셋이 다 있어야 한다.
 *   - 부르기 장부(SCREEN_RULES · mayCall · reserve · settle): 부르기 직전 상한만큼 예약해 쓰고 부른 뒤 잰 값으로 고친다(make-from-trial 과 같은 꼴). 한 판 3번 · 흐름마다 1번.
 *   - 요청 판정(fnKind · checkRequest): 어떤 서버 함수 요청이 AI 부르기인지, 운영 서버로 가는 요청 가운데 무엇을 보낼지(허락한 것만 — 쓰기는 임시저장 · 송도 · "[시험]" 제목 · 이 판이 만든 글만).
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
  if (name === 'ai-write') return 'ai';
  return 'other';
}

/** 읽기만 하는 DB 함수(보내도 되는 것) */
export const READ_RPC = Object.freeze(['media_referenced', 'inquiry_admin_ready', 'admin_export_check']);

/**
 * 소식지 시험 글의 달: 자료에서 읽은 달 그대로(소식지 자료의 달과 같고, 일정이 모두 그 달 안). 맞으면 '', 아니면 막은 까닭.
 * 달 밖 일정이 하나라도 있으면 방문자 화면이 본문을 통째로 빼므로 그런 글은 만들지 않는다(12-23 글 128).
 */
export function newsletterMonthProblem(body) {
  const month = /^(\d{4}-(?:0[1-9]|1[0-2]))-01$/.exec(body?.newsletter_month ?? '')?.[1];
  const data = body?.template_data;
  if (!month || data?.month !== month) return `소식지 달 ${body?.newsletter_month} — 소식지 자료의 달(${data?.month ?? '없음'})과 다름`;
  const days = (Array.isArray(data.events) ? data.events : []).flatMap((e) => [e?.start, e?.end]).filter(Boolean);
  const out = days.filter((d) => !String(d).startsWith(`${month}-`));
  return out.length ? `소식지 달 ${month} 밖의 일정 ${out.join(', ')}` : '';
}

const marked = (t) => typeof t === 'string' && t.trimStart().startsWith(TRIAL_MARK);
const no = (why) => ({ ok: false, why, body: null });

/**
 * 운영 서버(Supabase) 주소로 가는 요청 한 건을 보낼지 — 허락한 것만 통과(PR 329 채점 −2, 총괄 지시 msg_47d6235fe4ec 1번).
 * 목록(방법 + 길 + 조건)에 없는 것은 모두 막는다. 목록은 세 흐름에서 지금 화면 코드가 실제로 내는 요청을 적어 둔 것이다(가짜 판 요청 기록, 12-23):
 *   - 로그인(auth): GET /auth/v1/user · POST /auth/v1/token?grant_type=refresh_token(세션 늘리기)만. 정보 바꾸기(PUT) · 나가기 · 그 밖은 막음
 *   - 읽기(rest GET · HEAD): READ_TABLES 의 표만(읽기 함수는 POST rpc/<READ_RPC>)
 *   - 쓰기(rest):
 *       POST posts(?select 만, 끼워 넣기 Prefer resolution 없음, 본문에 id 없음 — 임시저장 · 송도 · "[시험]" 제목, 소식지는 자료의 달 · 일정이 모두 그 달 · 제목 머리)
 *       PATCH posts?id=eq.<이 판이 만든 글>(나머지 조건은 eq. · is. 만, or · in 없음 — 상태 임시저장 · 센터 송도 · 소식지 달을 보내면 자료의 달 · 일정이 모두 그 달)
 *       POST post_sources(?on_conflict=post_id · select 만 — 줄마다 이 판이 만든 글)
 *       POST rpc/event_notice_create(임시저장 · 송도 · "[시험]" 제목)
 *   - 서버 함수: POST /functions/v1/ai-extract · ai-write 만(AI 부르기는 장부를 거친다 — gate.mjs)
 *   - 보관함: 공개 읽기(GET /storage/v1/object/public/…)만
 *   - 새 창 · 새 탭 · 워커의 요청도 같은 문을 지난다(gate.mjs 가 브라우저 문맥 전체에 건다)
 * req = { method, path(주소의 길), search(주소의 ? 부분), prefer(머리 값), body(JSON), made(이 판이 만든 글 번호) }.
 * 돌려줌 { ok, why, body(바꿔 보낼 본문 | null), kind('fn' — 서버 함수, gate 가 장부로 다룬다 | 'pass') }
 */
export function checkRequest({ method, path, search = '', prefer = '', body = null, made = new Set() }) {
  const m = String(method).toUpperCase();
  const p = new URLSearchParams(search);
  const keys = [...p.keys()];
  const pass = { ok: true, why: '', body: null, kind: 'pass' };
  const onlyKeys = (allowed) => keys.every((k) => allowed.includes(k));
  if (m === 'OPTIONS') return pass;
  // 서버 함수
  const fn = /^\/functions\/v1\/([a-z-]+)$/.exec(path)?.[1];
  if (fn) {
    if (m !== 'POST' || !FN_NAMES.includes(fn)) return no(`서버 함수 ${m} ${fn} — 목록 밖`);
    return { ...pass, kind: 'fn' };
  }
  // 로그인
  if (path.startsWith('/auth/v1/')) {
    if (m === 'GET' && path === '/auth/v1/user' && keys.length === 0) return pass;
    if (m === 'POST' && path === '/auth/v1/token' && p.get('grant_type') === 'refresh_token' && keys.length === 1) return pass;
    return no(`로그인 ${m} ${path} — 목록 밖`);
  }
  // 보관함
  if (path.startsWith('/storage/v1/')) {
    if ((m === 'GET' || m === 'HEAD') && path.startsWith('/storage/v1/object/public/')) return pass;
    return no(`보관함 ${m} ${path} — 공개 읽기만`);
  }
  const table = /^\/rest\/v1\/([a-z_]+(?:\/[a-z_]+)?)$/.exec(path)?.[1];
  if (!table) return no(`${m} ${path} — 목록 밖 길`);
  if (/resolution=/i.test(prefer) && !(table === 'post_sources' && p.get('on_conflict') === 'post_id')) return no(`${table} 끼워 넣기(Prefer ${prefer}) — 막음`);
  if (m === 'GET' || m === 'HEAD') return READ_TABLES.includes(table) ? pass : no(`${table} 읽기 — 목록 밖 표`);
  const rpc = /^rpc\/(.+)$/.exec(table)?.[1] ?? null;
  if (rpc) {
    if (m !== 'POST' || keys.length) return no(`DB 함수 ${rpc} ${m}${keys.length ? ' 조건' : ''} — 목록 밖`);
    if (READ_RPC.includes(rpc)) return pass;
    if (rpc !== 'event_notice_create') return no(`DB 함수 ${rpc} 는 시험에서 부르지 않음`);
    const post = body?.p_post ?? {};
    const ev = body?.p_event ?? {};
    if ((body?.p_status ?? 'draft') !== 'draft') return no(`event_notice_create 상태 ${body?.p_status} — 임시저장만`);
    if (post.center_id !== TRIAL_CENTER || ev.center_id !== TRIAL_CENTER) return no(`event_notice_create 센터 ${post.center_id}/${ev.center_id} — ${TRIAL_CENTER} 만`);
    if (!marked(post.title)) return no(`event_notice_create 제목이 "${TRIAL_MARK}"로 시작하지 않음`);
    return pass;
  }
  if (table === 'posts' && m === 'POST') {
    if (!onlyKeys(['select'])) return no(`posts 새 글 조건 ${keys.join(',')} — select 만`);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return no('posts 여러 줄 · 빈 본문 넣기');
    if ('id' in body) return no('posts 새 글에 글 번호(id) — 남의 줄을 덮을 수 있어 막음');
    if ((body.status ?? 'draft') !== 'draft') return no(`posts 상태 ${body.status} — 임시저장만`);
    if (body.center_id !== TRIAL_CENTER) return no(`posts 센터 ${body.center_id} — ${TRIAL_CENTER} 만`);
    if (body.template === 'newsletter') {
      const bad = newsletterMonthProblem(body);
      if (bad) return no(bad);
      return { ...pass, body: marked(body.title) ? null : { ...body, title: `${TRIAL_MARK} ${body.title ?? ''}`.trim() } };
    }
    if (!marked(body.title)) return no(`posts 제목이 "${TRIAL_MARK}"로 시작하지 않음`);
    return pass;
  }
  if (table === 'posts' && m === 'PATCH') {
    const id = /^eq\.(\d+)$/.exec(p.get('id') ?? '')?.[1];
    if (!id || p.getAll('id').length !== 1 || !made.has(id)) return no(`이 판이 만들지 않은 글(${p.get('id') ?? '번호 없음'}) 고치기`);
    if (!keys.every((k) => k === 'select' || (!['or', 'and', 'not'].includes(k) && p.getAll(k).every((v) => /^(eq|is)\./.test(v))))) return no(`posts 고치기 조건 ${keys.join(',')} — eq. · is. 만`);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return no('posts 고치기 본문');
    if ('id' in body) return no('posts 글 번호 바꾸기');
    if (body.status !== undefined && body.status !== 'draft') return no(`posts 상태 ${body.status} — 임시저장만`);
    if (body.center_id !== undefined && body.center_id !== TRIAL_CENTER) return no(`posts 센터 ${body.center_id}`);
    if (body.newsletter_month !== undefined && body.newsletter_month !== null && newsletterMonthProblem(body)) return no(newsletterMonthProblem(body));
    if (body.title !== undefined && !marked(body.title)) {
      if (body.template === 'newsletter' || body.newsletter_month) return { ...pass, body: { ...body, title: `${TRIAL_MARK} ${body.title ?? ''}`.trim() } };
      return no(`posts 제목이 "${TRIAL_MARK}"로 시작하지 않음`);
    }
    return pass;
  }
  if (table === 'post_sources' && m === 'POST') {
    if (!onlyKeys(['on_conflict', 'select', 'columns']) || (p.has('on_conflict') && p.get('on_conflict') !== 'post_id')) return no(`post_sources 조건 ${keys.join(',')}`);
    const rows = Array.isArray(body) ? body : [body];
    if (!rows.length || !rows.every((r) => r && typeof r === 'object' && !('id' in r) && made.has(String(r.post_id)))) return no('이 판이 만들지 않은 글의 post_sources');
    return pass;
  }
  return no(`${table} ${m} — 목록 밖`);
}

/** 서버 함수 목록(이 밖은 막음 — 계정 · AI 그림 등) */
export const FN_NAMES = Object.freeze(['ai-extract', 'ai-write']);
/** 읽어도 되는 표(세 흐름의 화면이 읽는 것 — 가짜 판 요청 기록) */
export const READ_TABLES = Object.freeze(['admin_centers', 'admins', 'ai_limits', 'ai_runs', 'centers', 'events', 'posts', 'post_sources']);

// ── 가리기 ─────────────────────────────────────────────

const JWT = /eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]*/g;
const BEARER = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const TOKEN_FIELD = /("?(?:access_token|refresh_token|provider_token|apikey|password)"?\s*[:=]\s*"?)[^"&\s,}]+/gi;
/** 메일 주소 · 전화번호 꼴(휴대전화 · 지역 번호 — 앞뒤가 숫자가 아닌 것만). 시험 자료는 가짜 묶음뿐이지만 보고서에 남기지 않는다 */
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const PHONE = /(?<![\d-])0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?![\d-])/g;

/**
 * 글자에서 비밀 값(주어진 값 그대로) · 토큰 모양은 "[가림]", 메일 주소는 "[메일]", 전화번호는 "[전화]"로. 4자 미만 비밀 값은 넣지 않는다(흔한 글자를 지우지 않게).
 * 자르기 전에 부른다 — 자른 뒤에 가리면 경계에 걸친 JWT · 비밀 값의 앞부분이 꼴에 맞지 않아 남는다(PR 333 채점 −1). 자를 때는 clip 을 쓴다.
 */
export function scrub(text, secrets = []) {
  return mask(text, secrets, { hide: '[가림]', mail: '[메일]', phone: '[전화]' });
}
/** scrub 의 속 — 가린 자리에 넣을 표시를 고른다(기호 번호를 셀 때는 표시 대신 NUL 을 넣고 센 뒤 뺀다) */
function mask(text, secrets, t) {
  let s = String(text ?? '');
  for (const v of secrets) if (typeof v === 'string' && v.length >= 4) s = s.split(v).join(t.hide);
  return s.replace(JWT, () => t.hide).replace(BEARER, (_, a) => `${a} ${t.hide}`).replace(TOKEN_FIELD, (_, a) => `${a}${t.hide}`).replace(EMAIL, () => t.mail).replace(PHONE, () => t.phone);
}
/** 먼저 가리고(scrub) 그다음 글자(코드 포인트) n 개로 자른다. 잘랐으면 끝에 mark */
export function clip(text, n, secrets = [], mark = '…') {
  const s = [...scrub(text, secrets)];
  return s.length > n ? `${s.slice(0, n).join('')}${mark}` : s.join('');
}
/** 오류는 첫 줄만(요청 · 응답 · 비밀 값이 여러 줄로 따라 나오지 않게) — 가린 뒤 200자 */
export const firstLine = (e, secrets = []) => clip(String(e instanceof Error ? e.message : e).split(/\r?\n/)[0], 200, secrets, '');

/**
 * 서버가 비운 칸(ai-extract 응답 blanked) → 결과 기록 줄 { where, problem, quote, marks }.
 * quote = 서버가 남긴 근거 글(80자까지 · 가림), marks = 근거 글 속 글자 · 숫자 · 빈칸이 아닌 기호와 그 번호(U+) — "~" · "～" · "∼", ":" · "：" 처럼
 * 눈으로 같아 보이는 모양 차이를 보려고(12-22 실제 시험 F14 target:mismatch — 까닭을 다시 볼 수 없었다).
 * AI 가 준 값은 서버가 응답에 돌려주지 않는다(빈 칸으로 비움 — 운영 기록 ai_runs.output_masked 에만 있다: 그래서 줄마다 run_id 를 함께 적는다).
 */
export function blankedOf(json, secrets = []) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.blanked)) return [];
  return json.blanked.slice(0, 40).map((b) => {
    const where = String(b?.where ?? '');
    const f = where.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), json.extracted);
    const raw = typeof f?.quote === 'string' ? f.quote : '';
    // 먼저 가리고 그다음 자른다(clip). 기호 번호는 가린 자리를 뺀 원문에서 센다 — 가린 값의 기호도, 가림 표시 "[가림]" 의 대괄호도 섞이지 않게(PR 334 채점 −1)
    const quote = clip(raw, 80, secrets);
    const bare = mask(raw, secrets, { hide: '\u0000', mail: '\u0000', phone: '\u0000' });
    const marks = [...new Set([...bare].filter((ch) => ch !== '\u0000' && !/[\p{L}\p{N}\s]/u.test(ch)))].map((ch) => `${ch} U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
    return { where: clip(where, 60, secrets, ''), problem: clip(String(b?.problem ?? ''), 40, secrets, ''), quote, marks };
  });
}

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
    // 서버가 비운 칸(실제 판에서 까닭을 다시 보려고 — blankedOf). AI 가 준 값은 응답에 없다: run_id 로 운영 기록을 볼 사람에게
    const blanks = f.requests.filter((r) => r.blanked?.length);
    if (blanks.length) {
      out.push('', '서버가 비운 칸:', '');
      for (const r of blanks) for (const b of r.blanked) out.push(`- ${r.name}${r.run_id ? `(run_id ${r.run_id})` : ''} · ${b.where}: ${b.problem} · 근거 글 "${b.quote}"${b.marks.length ? ` · 기호 ${b.marks.join(', ')}` : ''}`);
    }
    if (f.text) out.push('', '보인 결과 글:', '', '```', f.text, '```');
    out.push('');
  }
  if (run.blocked.length) out.push('## 막은 요청', '', ...run.blocked.map((b) => `- ${b}`), '');
  return out.join('\n');
}

/**
 * 실제 AI 시험 한 판 돌리기 — 설명회 · 행사(event_notice) · 학습노트(study_note) · 일반 공지(general_notice) · 센터 이모저모(center_misc) · 소식지(newsletter).
 *   12-21 판: E1 · E2 · N1 · N2(원장님 승인 2026-12-21, 유료 호출 4번 — 장부 live-ledger.json). 12-22 판: G1 · G2 · M1 · M2 · N1 · N2(fixtures.mjs).
 * 수업 살펴보기 도구(../class-look-trial/)와 같은 안전장치를 쓰고 그 도구의 동작 · 장부는 바꾸지 않는다(장부 줄 함수만 불러 씀).
 *
 *   node scripts/ai-trial/trial.mjs                                  이 PC 가짜 판(기본 — handler.ts + 가짜 응답, 운영 DB · 저장소 · 네트워크 안 씀)
 *   node scripts/ai-trial/trial.mjs --allow-missing-photos           가짜 판에서 아직 그리지 않은 노트 사진 자리를 빈 WebP 로 채움(실제 판은 받지 않음)
 *   WEIZ_TRIAL_LIVE=yes node scripts/ai-trial/trial.mjs --live --prices <가격표.json>
 *                                                                    설치된 ai-write 를 관리자 시험 계정으로 부름(실제 AI 호출 — 승인된 판만)
 *   --dir <폴더>   묶음 폴더(기본 ~/weiz-qa/ai-trial-1221 — photos/ · runs/ · 장부). 실제 판은 기본 폴더만 받는다
 *   --only G1,G2,M1,M2,N1,N2   이번 판에 돌릴 건(그 차례대로). 없는 번호는 멈춤. 실제 판은 꼭 적는다(인자 없이 묶음 전부를 부르지 않게)
 *   --max-calls N  한 판 상한 = min(고른 건 수, N). 없으면 min(고른 건 수, 4). 1~12
 *   --total-max N  누적 상한(이 장부). 기본 4. 1~12. 실제 판에서 바꾸려면 --ledger 도 적는다(앞 판 장부에 더해 세지 않게)
 *   --cost-stop X  비용 멈춤 값(달러). 기본 1.5. 0 초과 5 이하
 *   --ledger 이름  판 이름별 장부 · 상태(ledger-<이름>.json · state-<이름>.json, 결과 runs/live-<이름>/). 없으면 12-21 판 장부(live-ledger.json ·
 *                  live-state.json · runs/live/). 이름은 영문 소문자 · 숫자 · 붙임표 40자까지. 잠금(live.lock)은 판 이름과 상관없이 하나
 *
 * 막이(부르기 전마다): 한 판(위) · 한 건 1번 · 누적(이 장부) · "누적 어림 + 다음 한 번 상한($0.35) > 비용 멈춤 값". 값은 lib.mjs limitsFor 한 곳.
 *   되묻기(학습노트 물음)가 나오면 "모두 건너뛰고 짧게 만들기"는 호출 1번이 더 들어 한 건 1번을 넘으므로 부르지 않고 그 건을 멈추고 알린다
 *   (물음은 결과에 남긴다). 한 판 · 누적 · 비용 막이에 걸리면 판 전체를 멈춘다.
 *   소식지(L1 · L2)는 다르다: 실제 AI 는 첫 걸음에서 늘 물음을 내므로(12-22 기록) 답 걸음(answers)까지 한 건 2번 부른다(lib.mjs caseMaxFor ·
 *   nlAnswersBody — 답은 묶음 answers, 없으면 null = 건너뜀). 한 판 상한의 "고른 건" 몫도 소식지는 2번으로 센다(planCalls).
 * 장부(판 이름별 — 수업 살펴보기 장부와 따로): 부르기 "전에" 한 줄 예약(pending · $0.35)하고 끝난 뒤 토큰을 채운다. 끊긴 예약 줄은
 *   다음 실제 실행 시작에 그 글의 ai_runs 로 채우거나 "토큰 미확인($0.35)"으로 남긴다. 끝나지 않은 건은 새 임시 글로 시작한다(앞 글은 남김).
 * 동시 실행 잠금: 실제 판은 장부 폴더에 live.lock 을 만든 뒤 장부를 읽고, 끝나면(실패해도) 지운다. 파일이 이미 있으면 시작하지 않는다(끊겨 남은 잠금은 사람이 확인 뒤 지움).
 * AI 호출로 세지 않는 것은 기록 시작 전에 끝난 것이 확실한 거절뿐 — 내부 오류(internal) · 모르는 오류 · 끊김은 1번($0.35)으로 센다(lib.mjs countsAsAiCall).
 * 남기는 것: <묶음 폴더>/runs/<live | fake-시각>/ 에 건마다 JSON · .md, 판 요약 summary.json · summary.md. 화면 캡처는 capture.mjs.
 * 끝에(실패해도) 되돌릴 것 목록을 화면에 낸다. 스위치 · 상한 · 비밀 값은 이 도구가 바꾸지 않는다. 오류는 첫 줄만 찍는다.
 */
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL } from '../../supabase/functions/ai-write/config.ts';
import { answeredBy, answerPrice } from '../trial-price.mjs';
import { estimateCost, hasValidPrice, ledgerRound, ledgerSync, priceFor, reserveCall, resolvePending, settleCall } from '../class-look-trial/lib.mjs';
import { CENTER_ID, checkFixtures, FIXTURES, PHOTO_SHA256, PHOTO_TEMPLATES, photoName, photoSize } from './fixtures.mjs';
import { buildRequest, CALL_MAX_USD, callsArg, caseMarkdown, caseMaxFor, costArg, countsAsAiCall, draftOf, guard, judge, limitsFor, nlAnswersBody, planCalls, REVERT_LIST, roundMarkdown, roundPlan } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** 실제 판의 묶음 · 장부 · 상태 자리(한 곳 — 수업 살펴보기 장부 ~/weiz-qa/class-look-fixtures 와 따로) */
export const CANONICAL_DIR = path.join(os.homedir(), 'weiz-qa', 'ai-trial-1221');
/** 이 도구의 장부 판 번호(승인된 판이 하나라 늘 1) */
const ROUND = 1;
const PLACEHOLDER = new Uint8Array([0x52, 0x49, 0x46, 0x46, 6, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0]);
const STUDY_NOTE_CATEGORY = '학습노트 및 우수일기';
const EVENT_CATEGORY = '설명회·간담회·행사';
/** 일반 공지 분류(post-template.ts general_notice categoryLabel) · 센터 이모저모 분류(틀 없는 글 — handler.ts CENTER_MISC_CATEGORY) */
const GENERAL_CATEGORY = '일반 공지';
const MISC_CATEGORY = '센터 이모저모';
/** 소식지 분류(post-template.ts newsletter categoryLabel) */
const NEWSLETTER_CATEGORY = '소식지';
/** 판 이름(--ledger) 꼴 */
const LEDGER_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** 장부 · 상태 파일 · 실제 판 결과 폴더 이름(판 이름 없으면 12-21 판 이름 그대로) */
export function ledgerFiles(dir, name = null) {
  if (name === null) return { ledgerFile: path.join(dir, 'live-ledger.json'), stateFile: path.join(dir, 'live-state.json'), liveRun: 'live' };
  if (!LEDGER_RE.test(name)) throw new Error(`--ledger 이름은 영문 소문자 · 숫자 · 붙임표 40자까지입니다: ${name}`);
  return { ledgerFile: path.join(dir, `ledger-${name}.json`), stateFile: path.join(dir, `state-${name}.json`), liveRun: `live-${name}` };
}

function args(argv) {
  const o = { live: false, dir: CANONICAL_DIR, only: null, prices: null, allowMissing: false, maxCalls: null, totalMax: null, costStop: null, ledger: null };
  const next = (i, a) => {
    if (i >= argv.length) throw new Error(`${a} 뒤에 값이 없습니다`);
    return argv[i];
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--live') o.live = true;
    else if (a === '--max-calls') o.maxCalls = callsArg(a, next(++i, a));
    else if (a === '--total-max') o.totalMax = callsArg(a, next(++i, a));
    else if (a === '--cost-stop') o.costStop = costArg(a, next(++i, a));
    else if (a === '--ledger') o.ledger = next(++i, a);
    else if (a === '--dir') o.dir = path.resolve(argv[++i]);
    else if (a === '--only') o.only = next(++i, a).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--prices') o.prices = path.resolve(argv[++i]);
    else if (a === '--allow-missing-photos') o.allowMissing = true;
    else throw new Error(`모르는 인자: ${a}`);
  }
  return o;
}

const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);
const writeJson = (file, v) => writeFileSync(file, `${JSON.stringify(v, null, 2)}\n`);
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const firstLine = (s) => String(s ?? '').split(/\r?\n/)[0].slice(0, 200);
/** 실제 판 잠금 파일 이름(장부 폴더 안) */
export const LOCK_NAME = 'live.lock';

/** 잠금 잡기: 파일이 이미 있으면(다른 실제 판이 돌고 있거나 끊긴 판의 잠금) 던진다 — 장부를 읽기 전에 */
function takeLock(file) {
  let fd;
  try {
    fd = openSync(file, 'wx');
  } catch (e) {
    if (e?.code === 'EEXIST') throw new Error(`잠금 파일 ${file} 이 있습니다 — 다른 실제 판이 돌고 있습니다. 돌고 있는 판이 없음을 확인한 뒤(끊긴 판의 잠금) 그 파일을 지우고 다시`);
    throw e;
  }
  writeFileSync(fd, `${JSON.stringify({ pid: process.pid, at: new Date().toISOString() })}\n`);
  closeSync(fd);
}

const releaseLock = (file) => rmSync(file, { force: true });

export const photoFile = (dir, id) => path.join(dir, 'photos', photoName(id));

/** 실제 판: 가격 파일에 유효한 줄이 있어야 시작한다(없으면 던짐). 가격 문서에 모델 이름이 있는지는 다시 읽어 본다 */
/** 사진 막이: 바이트가 고정 목록(sums — 기본 fixtures.mjs PHOTO_SHA256)과 다르면 던진다 */
export function checkPhoto(sums, id, bytes) {
  const want = (sums ?? PHOTO_SHA256)[id];
  if (!want || createHash('sha256').update(bytes).digest('hex') !== want)
    throw new Error(`사진 막이: ${photoName(id)} 이 고정 목록(fixtures.mjs PHOTO_SHA256 — 프로그램이 그린 사진)과 다릅니다 — 실제 판은 올리지 않고 멈춤`);
}

async function pricing(o, fetchText) {
  if (!o.live) return { input_per_m: 0, output_per_m: 0, source: '가짜 판 — 토큰 없음', confirmed: true };
  const prices = o.prices ? readJson(o.prices, null) : null;
  if (!hasValidPrice(prices, MODEL)) throw new Error(`가격 파일(--prices)에 ${MODEL} 의 유효한 단가 줄이 없습니다 — 공식 가격 문서를 읽고 적은 뒤 다시`);
  let pageHasModel = null;
  try {
    const text = await fetchText(prices.source_url);
    pageHasModel = text === null ? null : text.includes(MODEL);
  } catch {
    pageHasModel = null;
  }
  return priceFor(prices, MODEL, pageHasModel);
}

const defaultFetchText = async (url) => {
  const r = await fetch(url);
  return r.ok ? r.text() : null;
};

const defaultBackend = async (o, centerId, env) =>
  o.live ? (await import('./backend-live.mjs')).liveBackend({ centerId, root: ROOT, env }) : (await import('./backend-local.mjs')).localBackend({ centerId });

/**
 * 한 판 돌리기. deps(시험용): env · makeBackend(o, centerId, env) · canonicalDir · fetchText · log · fixtures.
 * 돌려주는 값: { stopped, totals, rows, failed, runDir, missing? }. 실제 판 관문(환경 값 · 폴더 · 가격 · 장부)에 걸리면 던진다.
 */
export async function main(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const canonicalDir = deps.canonicalDir ?? CANONICAL_DIR;
  const log = deps.log ?? console.log;
  const o = args(argv);
  if (o.live && env.WEIZ_TRIAL_LIVE !== 'yes') throw new Error('실제 호출은 --live 와 환경 값 WEIZ_TRIAL_LIVE=yes 가 함께 있어야 합니다');
  if (o.live && o.allowMissing) throw new Error('실제 판에서는 --allow-missing-photos 를 쓰지 않습니다');
  if (o.live && !samePath(o.dir, canonicalDir)) throw new Error(`실제 판은 묶음 폴더 ${canonicalDir} 에서만 돌립니다(장부가 한 곳에 있어야 함)`);
  if (o.live && !o.only) throw new Error('실제 판은 --only 로 이번 판에 돌릴 건을 적어야 합니다(예: --only G1,G2,M1,M2,N1,N2)');
  if (o.live && o.ledger === null && (o.totalMax !== null || o.costStop !== null)) throw new Error('실제 판에서 누적 상한 · 비용 멈춤 값을 바꾸려면 --ledger 이름도 적습니다(12-21 판 장부에 더해 세지 않게)');
  const { ledgerFile, stateFile, liveRun } = ledgerFiles(canonicalDir, o.ledger);

  const fixtures = checkFixtures(deps.fixtures ?? FIXTURES);
  const centerId = deps.centerId ?? CENTER_ID;
  const plan = roundPlan(fixtures, o.only);
  const limits = limitsFor({ selected: planCalls(plan), maxCalls: o.maxCalls, totalMax: o.totalMax, costStop: o.costStop });
  const missing = plan.filter((p) => PHOTO_TEMPLATES.includes(p.template) && !existsSync(photoFile(o.dir, p.fx))).map((p) => p.fx);
  if (missing.length && !o.allowMissing) {
    console.error(`그리지 않은 사진 ${missing.length}장(${missing.join(', ')}) — node scripts/ai-trial/photos.mjs 로 그린 뒤 다시(가짜 판만 --allow-missing-photos)`);
    return { missing };
  }
  // 사진 막이(실제 판): 올릴 사진은 모두 고정 목록(PHOTO_SHA256)과 바이트가 같아야 한다 — 백엔드를 만들기 전에 보고, 올리기 직전에 한 번 더
  if (o.live) for (const p of plan) if (PHOTO_TEMPLATES.includes(p.template)) checkPhoto(deps.photoSha256, p.fx, readFileSync(photoFile(o.dir, p.fx)));

  if (o.live && existsSync(stateFile) && !existsSync(ledgerFile)) throw new Error(`${path.basename(stateFile)} 은 있는데 ${path.basename(ledgerFile)}(장부)이 없습니다 — 장부를 되살린 뒤 다시(호출 수를 0 부터 세지 않게)`);
  // 같은 장부로 두 판이 함께 돌지 않게(실제 판만): 장부 · 상태를 읽기 전에 잠금 파일을 만들고 끝나면(실패해도) 지운다
  const lockFile = path.join(canonicalDir, LOCK_NAME);
  if (o.live) {
    mkdirSync(canonicalDir, { recursive: true });
    takeLock(lockFile);
  }
  try {
    return await runRound({ o, deps, env, log, fixtures, centerId, plan, stateFile, ledgerFile, liveRun, limits });
  } finally {
    if (o.live) releaseLock(lockFile);
  }
}

/** 한 판(잠금 안). main 이 관문 · 잠금을 마친 뒤 부른다 */
async function runRound({ o, deps, env, log, fixtures, centerId, plan, stateFile, ledgerFile, liveRun, limits }) {
  const price = await pricing(o, deps.fetchText ?? defaultFetchText);
  // 2순위 모델이 답하면(응답 model) 그 모델 단가로 센다. 가격 문서를 확인하지 못했으면 1순위 단가 그대로
  const priceBook = o.live && o.prices && price.confirmed ? readJson(o.prices, null) : null;
  const backend = await (deps.makeBackend ?? defaultBackend)(o, centerId, env);
  const runDir = path.join(o.dir, 'runs', o.live ? liveRun : `fake-${stamp()}`);
  mkdirSync(runDir, { recursive: true });
  const state = o.live ? readJson(stateFile, { uploads: {}, posts: {}, events: {}, done: {} }) : { uploads: {}, posts: {}, events: {}, done: {} };
  const ledger = o.live ? readJson(ledgerFile, { calls: 0, cost: 0, entries: [] }) : { calls: 0, cost: 0, entries: [] };
  const saveState = () => o.live && writeJson(stateFile, state);
  const saveLedger = () => o.live && writeJson(ledgerFile, ledger);

  const totals = { roundCalls: 0, totalCalls: 0, serverCalls: 0, totalCost: 0, tokens: { prompt: 0, output: 0, thought: 0 }, unknownTokenCalls: 0 };
  const syncTotals = () => {
    ledgerSync(ledger);
    const r = ledgerRound(ledger, ROUND);
    Object.assign(totals, { roundCalls: r.calls, totalCalls: ledger.calls, totalCost: ledger.cost, unknownTokenCalls: r.unknown });
  };
  syncTotals();
  const rows = [];
  let stopped = null;
  let failed = false;
  const startedAt = new Date().toISOString();

  try {
    await backend.login();
    const lim = await backend.limits();
    log(`ai_limits(읽기만): ${JSON.stringify(lim)}`);
    log(`상한: 한 판 ${limits.round}번(고른 ${plan.length}건) · 한 건 1번 · 누적 ${limits.total}번 · 비용 멈춤 $${limits.cost}${o.live ? ` · 장부 ${path.basename(ledgerFile)}` : ''}`);
    if (o.live && !lim?.enabled) throw new Error('AI 사용 스위치(ai_limits.enabled)가 꺼져 있습니다 — 절차대로 켠 뒤 다시');
    log(`단가: ${price.input_per_m}/${price.output_per_m} (${price.source}${price.confirmed ? '' : ` · ${price.why}`})`);
    if (o.live && ledger.entries.some((e) => e.status === 'pending')) {
      const fixed = await resolvePending(ledger, (postId) => backend.runsForPost(postId), price);
      saveLedger();
      syncTotals();
      for (const x of fixed) log(`장부 예약 줄 ${x.key} ${x.label}: ${x.how === 'ai_runs' ? `ai_runs ${x.run_id} 로 채움` : `기록을 찾지 못함 — 토큰 미확인($${CALL_MAX_USD})으로 셈`}`);
    }

    /** 서버 한 번 부르기. 막이에 걸리면 null(판 막이는 stopped, 건 막이는 rep.stopped) */
    const call = async (rep, label, body) => {
      const g = guard({ ...totals, caseCalls: rep.aiCalls, caseMax: caseMaxFor(rep.template) }, limits);
      if (!g.ok) {
        if (g.scope === 'run') stopped = g.why;
        else rep.stopped = g.why;
        log(`알림: ${rep.key} ${label} — 부르지 않음: ${g.why}`);
        return null;
      }
      const reserved = reserveCall(ledger, { round: ROUND, key: rep.key, label, postId: rep.postId });
      saveLedger();
      syncTotals();
      const t0 = Date.now();
      const res = await backend.invoke(body);
      const ms = Date.now() - t0;
      totals.serverCalls += 1;
      const ai = countsAsAiCall(res);
      const entry = { label, ms, ai, sent: body, res };
      if (!ai) {
        settleCall(ledger, reserved, { ai: false });
      } else {
        const run = typeof res?.run_id === 'number' ? await backend.run(res.run_id) : null;
        const known = !!run && [run.tokens_prompt, run.tokens_output, run.tokens_thought].some((v) => typeof v === 'number');
        const tokens = { prompt: run?.tokens_prompt ?? 0, output: run?.tokens_output ?? 0, thought: run?.tokens_thought ?? 0 };
        const cost = known ? estimateCost(tokens, answerPrice(priceBook, res?.model, price, MODEL)) : o.live ? CALL_MAX_USD : 0;
        if (!known && o.live) rep.tokensUnknown = true;
        for (const k of Object.keys(tokens)) {
          totals.tokens[k] += tokens[k];
          rep.tokens[k] += tokens[k];
        }
        rep.aiCalls += 1;
        rep.masked = run ? { input_masked: run.input_masked, memo_masked: run.memo_masked } : rep.masked;
        entry.run = run ? { outcome: run.outcome, latency_ms: run.latency_ms, ...answeredBy(res, run.model), tokens } : null;
        entry.cost = cost;
        settleCall(ledger, reserved, { ai: true, runId: res?.run_id ?? null, tokens, known: known || !o.live, cost });
      }
      saveLedger();
      syncTotals();
      rep.latencyMs += ms;
      rep.calls.push(entry);
      return res;
    };

    for (const item of plan) {
      if (stopped) break;
      const f = fixtures.find((x) => x.id === item.fx);
      const sKey = `${ROUND}:${item.key}`;
      if (o.live && state.done[sKey]) {
        log(`${item.key}: 이미 끝남 — 건너뜀(글 ${state.posts[sKey]})`);
        continue;
      }
      // 판 막이에 이미 걸렸으면 임시 글 · 일정 · 사진도 만들지 않고 멈춘다(부르지 못할 건에 운영 쓰기를 하지 않게)
      const pre = guard({ ...totals, caseCalls: 0 }, limits);
      if (!pre.ok) {
        stopped = pre.why;
        log(`알림: ${item.key} — 부르지 않음: ${pre.why}`);
        break;
      }
      // 끝나지 않은 건은 앞 글을 다시 쓰지 않고 새 임시 글로(앞 글은 지우지 않고 abandoned 에 남김)
      if (state.posts[sKey]) {
        state.abandoned ??= {};
        (state.abandoned[sKey] ??= []).push(state.posts[sKey]);
        log(`${item.key}: 끝나지 않은 건 — 글 ${state.posts[sKey]} 은 두고 새 임시 글로 시작`);
        delete state.posts[sKey];
        saveState();
      }

      const rep = { key: item.key, template: f.template, aim: f.aim, postId: null, eventId: null, photos: [], calls: [], aiCalls: 0, tokens: { prompt: 0, output: 0, thought: 0 }, latencyMs: 0, outcome: '-', notes: [] };
      let photos = [];
      if (f.template === 'event_notice') {
        const made = await backend.createEventPost(f.event, { category: EVENT_CATEGORY, title: `[시험] ${f.id} ${f.event.title}`.slice(0, 200), summary: null, body: '', template_data: { topics: f.topics } });
        rep.postId = made.postId;
        rep.eventId = made.eventId;
        state.events[sKey] = made.eventId;
      } else if (f.template === 'general_notice') {
        // 일반 공지: 글 맨 위 상자(틀 자료)만 채운 임시 글. 서버는 메모만 AI 에 보낸다
        rep.postId = await backend.createPost({
          type: 'notice',
          center_id: centerId,
          category: GENERAL_CATEGORY,
          template: 'general_notice',
          title: `[시험] ${f.id} 일반 공지`,
          summary: null,
          body: '',
          images: [],
          status: 'draft',
          template_data: f.facts ?? null,
        });
      } else if (f.template === 'newsletter') {
        // 소식지: 입력 자료(NlInput)를 채운 임시 글 · 소식지 달(그 달 1일). 서버는 일정 · 카드 · 자료 글 · 메모를 요청에서 읽는다
        rep.postId = await backend.createPost({
          type: 'notice',
          center_id: centerId,
          category: NEWSLETTER_CATEGORY,
          template: 'newsletter',
          title: `[시험] ${f.id} 소식지`,
          summary: null,
          body: '',
          images: [],
          status: 'draft',
          newsletter_month: `${f.nl.month}-01`,
          template_data: f.nl,
        });
      } else {
        // 노트 · 이모저모 사진: 처음 한 번만 올리고 다시 돌리면 그 주소를 쓴다
        const file = photoFile(o.dir, f.id);
        if (!state.uploads[f.id]) {
          const bytes = existsSync(file) ? new Uint8Array(readFileSync(file)) : PLACEHOLDER;
          if (o.live) checkPhoto(deps.photoSha256, f.id, bytes);
          state.uploads[f.id] = await backend.upload(bytes);
          saveState();
        }
        photos = [state.uploads[f.id]];
        rep.photos = [{ url: photos[0], file: existsSync(file) ? file : null }];
        // 가림 기록: 프로그램으로 그린 노트 · 게시판 · 책꽂이라 얼굴 · 가릴 곳이 없다(관리자 화면이 남기는 photo_checks 와 같은 꼴)
        const checks = [{ url: photos[0], faces: 0, boxes: 0, auto: 0, none: true }];
        const size = photoSize(f);
        if (f.template === 'center_misc') {
          // 이모저모: 틀 없는 글(template null) · 분류 "센터 이모저모" — 서버가 이 둘로 글을 확인한다(아니면 post_mismatch)
          rep.postId = await backend.createPost({
            type: 'story',
            center_id: centerId,
            category: MISC_CATEGORY,
            template: null,
            title: `[시험] ${f.id} ${f.line}`.slice(0, 200),
            summary: null,
            body: '',
            images: [{ url: photos[0], alt: '[가짜] 센터 사진', width: size.width, height: size.height }],
            status: 'draft',
            template_data: { photo_checks: checks },
          });
        } else rep.postId = await backend.createPost({
          type: 'story',
          center_id: centerId,
          category: STUDY_NOTE_CATEGORY,
          template: 'study_note',
          title: `[시험] ${f.id} ${f.photo.heading}`.slice(0, 200),
          summary: null,
          body: '',
          images: [{ url: photos[0], alt: `[가짜] ${f.subject} 노트 사진`, width: size.width, height: size.height }],
          status: 'draft',
          template_data: { strength: f.strength, subject: f.subject, unit: '', practice: [], photo_checks: checks },
        });
      }
      state.posts[sKey] = rep.postId;
      saveState();

      const req = (extra = {}) => ({ ...buildRequest({ f, centerId, postId: rep.postId, photos, fakeMark: !o.live }), ...extra });
      rep.sent = req();
      let res = await call(rep, '호출 1', rep.sent);
      // 입력 이름 물음(기록 · AI 전 — 호출로 세지 않음): 묶음에는 사람 이름이 없으므로 모두 "이름 아님"으로 답하고 다시 보낸다
      if (res && res.reason === 'confirm' && res.run_id === null && Array.isArray(res.suspects) && res.suspects.length) {
        const words = [...new Set(res.suspects.map((s) => String(s.text ?? '').trim()).filter(Boolean))];
        rep.notes.push(`입력 이름 물음 ${words.length}개 — 모두 "이름 아님"으로 답함`);
        rep.sent = req({ name_answers: { names: [], not_names: words } });
        res = await call(rep, '호출 1(이름 답)', rep.sent);
      }
      // 되묻기: "모두 건너뛰고 짧게 만들기"는 answers 걸음 한 번 더 — 막이(한 건 1번)가 부르기 전에 막는다
      if (res && res.kind === 'questions' && f.template === 'newsletter' && Array.isArray(res.questions)) {
        // 소식지: 첫 걸음은 늘 물음(12-22 실제 기록) — 묶음 답(없으면 건너뜀)으로 답 걸음을 부른다(한 건 2번까지 — caseMaxFor)
        rep.questions = res.questions.map((q) => String(q.text ?? ''));
        const ansBody = nlAnswersBody(rep.sent, res.questions, f);
        rep.answered = ansBody.data.answers.map((a) => a.answer);
        const r2 = await call(rep, '호출 2(소식지 답 걸음)', ansBody);
        if (r2) res = r2;
        else rep.notes.push('소식지 물음이 나옴 — 답 걸음은 막이에 걸려 부르지 않음(물음은 결과에 남김)');
      } else if (res && res.kind === 'questions') {
        const answers = res.questions.map((q) => ({ id: q.id, question: q.text, answer: null }));
        const skipBody = { ...req(), step: 'answers', data: { ...req().data, facts: res.facts ?? [], answers } };
        const r2 = await call(rep, '호출 2(모두 건너뛰고 짧게 만들기)', skipBody);
        if (r2) res = r2;
        else rep.notes.push('되묻기가 나옴 — 건너뛰고 짧게 만들기는 부르지 않음(물음은 결과에 남김)');
      }

      const d = draftOf(res);
      rep.res = res;
      rep.draft = d;
      rep.judge = judge(res);
      rep.outcome = rep.judge.outcome;
      if (d) {
        const coverUrl = PHOTO_TEMPLATES.includes(f.template) && photos.length ? photos[Math.min(Math.max(1, Number(d.cover_index) || 1), photos.length) - 1] : null;
        rep.coverUrl = coverUrl;
        await backend.savePost(rep.postId, { title: `[시험] ${f.id} ${d.title}`.slice(0, 200), summary: d.summary || null, body: d.body, ...(coverUrl ? { cover_url: coverUrl } : {}) });
      }
      if (rep.stopped) log(`알림: ${rep.key} — ${rep.stopped}`);
      writeJson(path.join(runDir, `${item.key}.json`), { ...rep, fixture: f });
      writeFileSync(path.join(runDir, `${item.key}.md`), caseMarkdown(rep));
      rows.push(rep);
      if (o.live && !stopped) {
        state.done[sKey] = true;
        saveState();
      }
      log(`${item.key}: ${rep.outcome} · AI ${rep.aiCalls}번 · 글 ${rep.postId}`);
    }
  } catch (e) {
    stopped = stopped ?? `오류: ${firstLine(e?.message)}`;
    failed = true;
  } finally {
    syncTotals();
    const row = (r) => ({ key: r.key, template: r.template, postId: r.postId, eventId: r.eventId, outcome: r.outcome, aiCalls: r.aiCalls, tokens: r.tokens, latencyMs: r.latencyMs, judge: r.judge, stopped: r.stopped ?? null, notes: r.notes });
    const ledgerName = o.live ? path.basename(ledgerFile) : null;
    const summary = { mode: o.live ? 'live' : 'fake', startedAt, endedAt: new Date().toISOString(), model: MODEL, price, totals, limits, ledger: ledgerName, only: plan.map((p) => p.key), stopped, center_id: centerId, rows: rows.map(row) };
    writeJson(path.join(runDir, 'summary.json'), summary);
    writeFileSync(path.join(runDir, 'summary.md'), roundMarkdown({ mode: o.live ? 'live' : 'fake', startedAt, rows, totals, price, stopped, revert: REVERT_LIST, limits, ledger: ledgerName }));
    log(`\n결과: ${runDir}`);
    log(`AI 호출 이번 판 ${totals.roundCalls} · 누적 ${totals.totalCalls} · 어림 $${totals.totalCost.toFixed(4)}${stopped ? ` · 멈춤: ${stopped}` : ''}`);
    log('\n되돌릴 것(이 도구는 바꾸지 않음 — 사람이 승인한 명령으로):');
    REVERT_LIST.forEach((x, i) => log(`  ${i + 1}. ${x}`));
  }
  return { stopped, totals, rows, failed, runDir, limits };
}

// 명령으로 부를 때만 돌린다(시험은 main 을 불러 가짜 백엔드를 넣는다)
if (process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url))) {
  await main(process.argv.slice(2))
    .then((r) => {
      if (r.missing) process.exitCode = 2;
      else if (r.failed) process.exitCode = 1;
    })
    .catch((e) => {
      console.error(`멈춤: ${firstLine(e?.message)}`);
      process.exitCode = 1;
    });
}

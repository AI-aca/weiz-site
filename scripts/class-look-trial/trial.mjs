/**
 * 수업 살펴보기 실제 AI 시험 한 판(고정 묶음 F1~F6, 계획서 Kc7Lq2Wx9Tn4Rb8 11절) 돌리기.
 *
 *   node scripts/class-look-trial/trial.mjs                         이 PC 가짜 판(기본 — handler.ts + 가짜 응답, 운영 DB · 저장소 · 네트워크 안 씀)
 *   node scripts/class-look-trial/trial.mjs --allow-missing-photos  가짜 판에서 아직 없는 사진 자리를 빈 WebP 로 채움(실제 판에서는 받지 않음)
 *   WEIZ_TRIAL_LIVE=yes node scripts/class-look-trial/trial.mjs --live --round 1 --prices <가격표.json>
 *                                                                    설치된 ai-write 를 관리자 시험 계정으로 부름(실제 AI 호출 — 승인된 판만)
 *   --fixtures <폴더>  묶음 폴더(기본 ~/weiz-qa/class-look-fixtures — fixtures.json · photos/)
 *   --only F1,F5       일부 묶음만(번 키 F5-2 도 받음 — 그 번만 다시 부르기, 장부 · 상한 셈은 그대로)
 *
 * 세는 것: AI 호출(ai_runs 줄이 생긴 부름) 이번 판 · 누적(live-ledger.json), 토큰(ai_runs 기록), 어림 비용.
 *   부르기 전마다 막이: 한 판 14번 · 누적 42번 · "누적 어림 + 다음 한 번 상한($0.35) > $5.5"(한도 $6 — 값은 lib.mjs 한 곳). 넘으면 그 자리에서 멈춘다.
 *   토큰을 모르는 AI 호출은 한 번 상한($0.35)으로 센다. 같은 판을 다시 돌리면 그 판 호출 수가 장부에서 이어진다.
 *   장부는 부르기 "전에" 한 줄을 예약(pending · $0.35)해 적고 끝난 뒤 토큰을 채운다. 끊긴 채 남은 예약 줄은 다음 실제 실행 시작에
 *   그 글의 ai_runs 로 채우거나 "토큰 미확인($0.35)"으로 남긴다(1판에서 끊긴 호출 1번이 장부에서 빠짐).
 *   끝나지 않은 번(live-state done 아님)은 앞에서 만든 글을 다시 쓰지 않고 새 임시 글로 시작한다(1판 F5-2 가 앞선 물음 기록으로 오염됨).
 *   실제 판은 --prices(유효한 단가 줄)가 있어야 하고, 묶음 폴더는 기본 폴더(장부 자리 한 곳)만 받는다.
 * 남기는 것: <묶음 폴더>/runs/<live-N | fake-시각>/ 에 번마다 JSON · .md, 판 요약 summary.json · summary.md(이어 돌리면 앞선 번의 줄 · 합계와 합친다).
 *   실제 판은 만든 글을 임시 글(상태 draft 그대로)에 저장한다. 글 번호 · 올린 사진 주소는 live-state.json(다시 돌리면 그대로 씀).
 * 끝에(실패해도) 되돌릴 것 목록을 화면에 낸다. 스위치 · 상한 · 비밀 값은 이 도구가 바꾸지 않는다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL } from '../../supabase/functions/ai-write/config.ts';
import { answeredBy, answerPrice } from '../trial-price.mjs';
import {
  answerInputNames,
  CALL_MAX_USD,
  checkFixtures,
  countsAsAiCall,
  ledgerRound,
  ledgerSync,
  mergeSummaryRows,
  draftOf,
  estimateCost,
  guard,
  hasValidPrice,
  judge,
  lookRequest,
  missingPhotos,
  photoCheckRow,
  pickAnswers,
  priceFor,
  repMarkdown,
  reserveCall,
  resolvePending,
  REVERT_LIST,
  roundMarkdown,
  roundPlan,
  sentPhotos,
  settleCall,
  sumTokens,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** 실제 판의 묶음 · 장부 · 상태 자리(한 곳). 실제 판은 --fixtures 가 이 폴더일 때만 받는다(누적 장부가 0 부터 다시 시작하지 않게) */
export const CANONICAL_FIXTURES = path.join(os.homedir(), 'weiz-qa', 'class-look-fixtures');
const PLACEHOLDER = new Uint8Array([0x52, 0x49, 0x46, 0x46, 6, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0]);

function args(argv) {
  const o = { live: false, round: null, fixtures: CANONICAL_FIXTURES, only: null, prices: null, allowMissing: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--live') o.live = true;
    else if (a === '--round') o.round = Number(argv[++i]);
    else if (a === '--fixtures') o.fixtures = path.resolve(argv[++i]);
    else if (a === '--only') o.only = argv[++i].split(',').map((s) => s.trim());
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

/** 실제 판: 가격 파일에 유효한 줄이 있어야 시작한다(없으면 던짐). 가격 문서에 모델 이름이 있는지는 다시 읽어 본다 */
async function pricing(o, fetchText) {
  if (!o.live) return { input_per_m: 0, output_per_m: 0, source: '가짜 판 — 토큰 없음', confirmed: true };
  const prices = o.prices ? readJson(o.prices, null) : null;
  if (!hasValidPrice(prices, MODEL)) throw new Error(`가격 파일(--prices)에 ${MODEL} 의 유효한 단가 줄이 없습니다 — 공식 가격 문서를 읽고 적은 뒤 다시(절차서 1-4)`);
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

const defaultBackend = async (o, centerId) =>
  o.live ? (await import('./backend-live.mjs')).liveBackend({ centerId, root: ROOT }) : (await import('./backend-local.mjs')).localBackend({ centerId });

/**
 * 한 판 돌리기. deps(시험용): env · makeBackend(o, centerId) · canonicalDir · fetchText · log.
 * 돌려주는 값: { stopped, totals, rows, missing? }. 실제 판 관문(환경 값 · 판 번호 · 폴더 · 가격 · 장부)에 걸리면 던진다.
 */
export async function main(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const canonicalDir = deps.canonicalDir ?? CANONICAL_FIXTURES;
  const log = deps.log ?? console.log;
  const o = args(argv);
  if (o.live && env.WEIZ_TRIAL_LIVE !== 'yes') throw new Error('실제 호출은 --live 와 환경 값 WEIZ_TRIAL_LIVE=yes 가 함께 있어야 합니다');
  if (o.live && !(o.round >= 1 && o.round <= 3)) throw new Error('실제 판은 --round 1~3');
  if (o.live && o.allowMissing) throw new Error('실제 판에서는 --allow-missing-photos 를 쓰지 않습니다');
  if (o.live && !samePath(o.fixtures, canonicalDir)) throw new Error(`실제 판은 묶음 폴더 ${canonicalDir} 에서만 돌립니다(누적 장부가 한 곳에 있어야 함)`);

  const doc = checkFixtures(readJson(path.join(o.fixtures, 'fixtures.json'), null));
  const centerId = doc.center_id;
  const missing = missingPhotos(doc).filter((m) => !existsSync(photoFile(o.fixtures, m.fx, m.n)));
  if (missing.length && !o.allowMissing) {
    console.error(`빠진 사진 ${missing.length}장 — 채운 뒤 다시(가짜 판만 --allow-missing-photos):`);
    for (const m of missing) console.error(`  ${m.fx} 사진 ${m.n}: ${m.want}`);
    return { missing };
  }

  const stateFile = path.join(canonicalDir, 'live-state.json');
  const ledgerFile = path.join(canonicalDir, 'live-ledger.json');
  if (o.live && existsSync(stateFile) && !existsSync(ledgerFile)) throw new Error('live-state.json 은 있는데 live-ledger.json(누적 장부)이 없습니다 — 장부를 되살린 뒤 다시(누적 호출 수를 0 부터 세지 않게)');
  // 단가는 백엔드 · 로그인 전에(실제 판은 유효한 가격 줄이 없으면 여기서 멈춤)
  const price = await pricing(o, deps.fetchText ?? defaultFetchText);
  // 2순위 모델이 답하면(응답 model) 그 모델 단가로 센다. 가격 문서를 확인하지 못했으면 1순위 단가 그대로
  const priceBook = o.live && o.prices && price.confirmed ? readJson(o.prices, null) : null;
  const backend = await (deps.makeBackend ?? defaultBackend)(o, centerId);
  const round = o.live ? o.round : 0;
  const runDir = path.join(o.fixtures, 'runs', o.live ? `live-${round}` : `fake-${stamp()}`);
  mkdirSync(runDir, { recursive: true });
  const state = o.live ? readJson(stateFile, { uploads: {}, posts: {}, done: {} }) : { uploads: {}, posts: {}, done: {} };
  const ledger = o.live ? readJson(ledgerFile, { calls: 0, cost: 0, entries: [] }) : { calls: 0, cost: 0, entries: [] };
  const saveState = () => o.live && writeJson(stateFile, state);
  const saveLedger = () => o.live && writeJson(ledgerFile, ledger);

  // 같은 판을 끊긴 뒤 다시 돌려도 그 판의 호출 수 · 비용이 장부에서 이어진다(장부 줄에서 다시 센다 — 예약 줄 포함)
  const totals = { roundCalls: 0, totalCalls: 0, serverCalls: 0, roundCost: 0, totalCost: 0, tokens: { prompt: 0, output: 0, thought: 0 }, unknownTokenCalls: 0 };
  const syncTotals = () => {
    ledgerSync(ledger);
    const r = ledgerRound(ledger, round);
    Object.assign(totals, { roundCalls: r.calls, roundCost: r.cost, totalCalls: ledger.calls, totalCost: ledger.cost, unknownTokenCalls: r.unknown });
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
    if (o.live && !lim?.enabled) throw new Error('AI 사용 스위치(ai_limits.enabled)가 꺼져 있습니다 — 절차서대로 켠 뒤 다시');
    log(`단가: ${price.input_per_m}/${price.output_per_m} (${price.source}${price.confirmed ? '' : ` · ${price.why}`})`);
    // 끊긴 채 남은 예약 줄: 그 글의 ai_runs 로 채우거나 토큰 미확인($0.35)으로 남긴다(실제 판만 — 가짜 장부는 메모리)
    if (o.live && ledger.entries.some((e) => e.status === 'pending')) {
      const fixed = await resolvePending(ledger, (postId) => backend.runsForPost(postId), price);
      saveLedger();
      syncTotals();
      for (const x of fixed) log(`장부 예약 줄 ${x.key} ${x.label}: ${x.how === 'ai_runs' ? `ai_runs ${x.run_id} 로 채움` : `기록을 찾지 못함 — 토큰 미확인(${CALL_MAX_USD})으로 셈`}`);
    }

    const call = async (rep, label, body) => {
      const g = guard(totals);
      if (!g.ok) {
        stopped = g.why;
        return null;
      }
      // 부르기 전에 장부에 예약(끊겨도 그 호출이 장부에 남는다). 기록 전에 끝난 거절이면 settleCall 이 줄을 뺀다
      const reserved = reserveCall(ledger, { round, key: rep.key, label, postId: rep.postId });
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
        saveLedger();
        syncTotals();
      } else {
        const run = typeof res?.run_id === 'number' ? await backend.run(res.run_id) : null;
        // 토큰을 모르면(ai_runs 읽기 실패 · 서버 시간 초과로 기록 없음) 비용 0 이 아니라 보수적 한 번 값으로 센다(가짜 판은 0)
        const known = !!run && [run.tokens_prompt, run.tokens_output, run.tokens_thought].some((v) => typeof v === 'number');
        const tokens = { prompt: run?.tokens_prompt ?? 0, output: run?.tokens_output ?? 0, thought: run?.tokens_thought ?? 0 };
        const cost = known ? estimateCost(tokens, answerPrice(priceBook, res?.model, price, MODEL)) : o.live ? CALL_MAX_USD : 0;
        if (!known && o.live) entry.tokensUnknown = true;
        for (const k of Object.keys(tokens)) {
          totals.tokens[k] += tokens[k];
          rep.tokens[k] += tokens[k];
        }
        rep.aiCalls += 1;
        entry.masked = run ? { input_masked: run.input_masked, memo_masked: run.memo_masked } : null;
        entry.run = run ? { outcome: run.outcome, latency_ms: run.latency_ms, ...answeredBy(res, run.model), tokens } : null;
        entry.cost = known || o.live ? cost : 0;
        // 가짜 판은 토큰이 없어 비용 0(known 이 아니어도 막이 셈에 $0.35 를 쓰지 않는다)
        settleCall(ledger, reserved, { ai: true, runId: res?.run_id ?? null, tokens, known: known || !o.live, cost: entry.cost });
        saveLedger();
        syncTotals();
      }
      rep.latencyMs += ms;
      rep.calls.push(entry);
      rep.steps.push(label);
      return res;
    };

    for (const item of roundPlan(doc, o.only)) {
      if (stopped) break;
      const f = doc.fixtures.find((x) => x.id === item.fx);
      const sKey = `${round}:${item.key}`;
      if (o.live && state.done[sKey]) {
        log(`${item.key}: 이미 끝남 — 건너뜀(글 ${state.posts[sKey]})`);
        continue;
      }
      const photos = sentPhotos(f);
      // 사진 올리기(묶음마다 한 번, 판 · 번이 같이 씀)
      state.uploads[f.id] ??= {};
      for (const p of photos) {
        if (state.uploads[f.id][p.n]) continue;
        const file = photoFile(o.fixtures, f.id, p.n);
        const bytes = existsSync(file) ? new Uint8Array(readFileSync(file)) : PLACEHOLDER;
        state.uploads[f.id][p.n] = await backend.upload(bytes);
        saveState();
      }
      const urls = photos.map((p) => state.uploads[f.id][p.n]);
      const checks = photos.map((p, i) => photoCheckRow(urls[i], p));
      const baseData = { lesson: f.lesson, subject: f.subject ?? '', grade: f.grade ?? '', activities: f.activities, photo_checks: checks };

      // 임시 글: 끝나지 않은 번(done 아님)은 앞에서 만든 글을 다시 쓰지 않고 새 임시 글로 시작한다(앞선 물음 기록 · 글 1건 횟수가 섞이지 않게).
      // 앞의 글은 지우지 않고 남긴다(원장님 결정 — 상태 draft 그대로). 끝난 번은 위에서 건너뛰었다
      if (state.posts[sKey]) {
        state.abandoned ??= {};
        (state.abandoned[sKey] ??= []).push(state.posts[sKey]);
        log(`${item.key}: 끝나지 않은 번 — 글 ${state.posts[sKey]} 은 두고 새 임시 글로 시작`);
        delete state.posts[sKey];
        saveState();
      }
      let postId = null;
      {
        postId = await backend.createPost({
          type: 'story',
          center_id: centerId,
          category: '수업 살펴보기',
          template: 'class_look',
          title: `[시험] ${item.key} 판${round} ${f.lesson}`.slice(0, 200),
          summary: null,
          body: '',
          images: photos.map((p, i) => ({ url: urls[i], alt: `[가짜] 시험 사진 ${p.n}`, width: 1600, height: 1200 })),
          status: 'draft',
          template_data: baseData,
        });
        state.posts[sKey] = postId;
        saveState();
      }

      const rep = { key: item.key, lesson: f.lesson, postId, photoCount: urls.length, calls: [], steps: [], aiCalls: 0, tokens: { prompt: 0, output: 0, thought: 0 }, latencyMs: 0, outcome: '-' };
      const req = (extra) => lookRequest({ f, postId, centerId, photos: urls, fakeMark: !o.live, ...extra });

      // 서버 거절 확인(첫 번만, AI 를 부르지 않아야 함)
      let probe = null;
      if (item.probe) {
        const bad = item.probe.kind === 'too_many' ? [...urls, backend.fakeUrl(), backend.fakeUrl(), backend.fakeUrl()] : [...urls.slice(0, -1), backend.fakeUrl()];
        const r = await call(rep, `거절 확인(${item.probe.expect})`, { ...req(), data: { ...req().data, photos: bad } });
        if (r) probe = { ok: r.code === item.probe.expect && !countsAsAiCall(r), code: r.code ?? null };
      }

      let nameAnswers = null;
      let res = stopped ? null : await call(rep, '호출 1(first)', req());
      if (res && res.reason === 'confirm' && res.run_id === null && Array.isArray(res.suspects) && res.suspects.length) {
        nameAnswers = answerInputNames(f, res.suspects);
        rep.calls[rep.calls.length - 1].nameAnswers = nameAnswers;
        rep.calls[rep.calls.length - 1].nameWords = res.suspects.map((s) => s.text);
        res = await call(rep, '호출 1(first, 이름 답)', req({ nameAnswers }));
      }
      if (res && res.kind === 'questions') {
        if (item.answerMode === 'answer' || item.answerMode === 'skip') {
          const answers = pickAnswers(f, res.questions, item.answerMode);
          const label = `호출 2(answers · ${item.answerMode === 'skip' ? '모두 건너뜀' : '답함'})`;
          const facts = res.facts ?? [];
          let r2 = await call(rep, label, req({ step: 'answers', facts, answers, nameAnswers }));
          if (rep.calls.length) rep.calls[rep.calls.length - 1].answers = answers;
          // 답 걸음의 입력 이름 물음도 첫 걸음처럼 한 번 답하고 이어 간다(앞서 답한 것과 합침)
          if (r2 && r2.reason === 'confirm' && r2.run_id === null && Array.isArray(r2.suspects) && r2.suspects.length) {
            const more = answerInputNames(f, r2.suspects);
            nameAnswers = { names: [...new Set([...(nameAnswers?.names ?? []), ...more.names])], not_names: [...new Set([...(nameAnswers?.not_names ?? []), ...more.not_names])] };
            rep.calls[rep.calls.length - 1].nameAnswers = nameAnswers;
            rep.calls[rep.calls.length - 1].nameWords = r2.suspects.map((s) => s.text);
            r2 = await call(rep, `${label.slice(0, -1)}, 이름 답)`, req({ step: 'answers', facts, answers, nameAnswers }));
            if (rep.calls.length) rep.calls[rep.calls.length - 1].answers = answers;
          }
          if (r2) res = r2;
        } else {
          rep.steps.push('물음 받음 — 답하지 않음(되묻기 없이 완성이 목표인 묶음, 호출 아낌)');
        }
      }

      // 결과 저장(임시 글, 공개하지 않음)
      const d = draftOf(res);
      rep.outcome = !res ? '부르지 못함' : res.kind === 'questions' ? '물음' : res.ok ? '통과' : `${res.reason}${res.code ? `/${res.code}` : ''}`;
      if (d) {
        const tag = res.ok ? '[시험]' : res.reason === 'rejected' ? '[시험][불합격]' : '[시험][이름 물음]';
        await backend.savePost(postId, {
          title: `${tag} ${item.key} 판${round} ${d.title}`.slice(0, 200),
          summary: d.summary || null,
          body: d.body,
          template_data: { ...baseData, ...(d.concept ? { concept: d.concept } : {}) },
        });
      }
      rep.judge = judge({ f, calls: rep.calls, answerMode: item.answerMode, probe });
      if (!o.live && f.mixed) rep.judge.notes.unshift('예상된 실패(가짜 응답이 일부러 섞음 — 실제 판에서는 통과해야 함)');
      if (!o.live && rep.judge.repeat) rep.judge.notes.unshift('반복 사진 묶음은 예상된 실패(가짜 응답은 사진을 보지 않고 차례대로 묶음 — 실제 판에서는 통과해야 함)');
      rep.rules = [...new Set(rep.calls.flatMap((c) => [...(c.res?.hits ?? []), ...(c.res?.warns ?? [])].map((h) => `${h.rule}${h.level === 'warn' ? '(경고)' : ''}`)))];
      rep.nameWords = [...new Set(rep.calls.flatMap((c) => [...(c.nameWords ?? []), ...(c.res?.name_suspects ?? []).map((s) => s.word)]))];
      writeJson(path.join(runDir, `${item.key}.json`), rep);
      writeFileSync(path.join(runDir, `${item.key}.md`), repMarkdown(rep));
      rows.push(rep);
      if (o.live && !stopped) {
        state.done[sKey] = true;
        saveState();
      }
      log(`${item.key}: ${rep.outcome} · AI ${rep.aiCalls}번 · 글 ${postId}`);
    }
  } catch (e) {
    stopped = stopped ?? `오류: ${e.message}`;
    failed = true;
  } finally {
    // 이어 돌린 판: 앞선 summary.json 의 줄 · 서버 부름 · 시작 시각과 합친다(같은 번은 이번 것으로). 호출 수 · 비용은 장부에서
    const prev = readJson(path.join(runDir, 'summary.json'), null);
    const row = (r) => ({ key: r.key, postId: r.postId, steps: r.steps, outcome: r.outcome, aiCalls: r.aiCalls, tokens: r.tokens, latencyMs: r.latencyMs, rules: r.rules, nameWords: r.nameWords, judge: r.judge });
    const order = roundPlan(doc).map((x) => x.key);
    const merged = mergeSummaryRows(prev?.round === round ? prev.rows : [], rows.map(row), order);
    syncTotals();
    const allTotals = { ...totals, tokens: sumTokens(merged), serverCalls: totals.serverCalls + (prev?.round === round ? Number(prev.totals?.serverCalls ?? 0) : 0) };
    const runs = [...(prev?.round === round ? (prev.runs ?? [{ startedAt: prev.startedAt, endedAt: prev.endedAt, keys: (prev.rows ?? []).map((r) => r.key), stopped: prev.stopped ?? null }]) : []), { startedAt, endedAt: new Date().toISOString(), keys: rows.map((r) => r.key), stopped }];
    const firstStart = runs[0].startedAt;
    const summary = { round, mode: o.live ? 'live' : 'fake', startedAt: firstStart, endedAt: new Date().toISOString(), model: MODEL, price, totals: allTotals, stopped, runs, rows: merged };
    writeJson(path.join(runDir, 'summary.json'), summary);
    writeFileSync(path.join(runDir, 'summary.md'), roundMarkdown({ round, mode: o.live ? 'live' : 'fake', startedAt: runs.length > 1 ? `${firstStart} (이어 돌림 ${runs.length}번 — 마지막 ${startedAt})` : startedAt, rows: merged, totals: allTotals, price, stopped, revert: REVERT_LIST }));
    log(`\n결과: ${runDir}`);
    log(`AI 호출 이번 판 ${totals.roundCalls} · 누적 ${totals.totalCalls} · 어림 $${totals.totalCost.toFixed(4)}${stopped ? ` · 멈춤: ${stopped}` : ''}`);
    log('\n되돌릴 것(이 도구는 바꾸지 않음 — 사람이 승인한 명령으로):');
    REVERT_LIST.forEach((x, i) => log(`  ${i + 1}. ${x}`));
  }
  return { stopped, totals, rows, failed, runDir };
}

function photoFile(dir, fx, n) {
  return path.join(dir, 'photos', fx, `p${String(n).padStart(2, '0')}.webp`);
}

// 명령으로 부를 때만 돌린다(시험은 main 을 불러 가짜 백엔드를 넣는다)
if (process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url))) {
  await main(process.argv.slice(2))
    .then((r) => {
      if (r.missing) process.exitCode = 2;
      else if (r.failed) process.exitCode = 1;
    })
    .catch((e) => {
      console.error(`멈춤: ${e.message}`);
      process.exitCode = 1;
    });
}

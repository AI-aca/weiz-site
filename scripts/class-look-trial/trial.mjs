/**
 * 수업 살펴보기 실제 AI 시험 한 판(고정 묶음 F1~F6, 계획서 Kc7Lq2Wx9Tn4Rb8 11절) 돌리기.
 *
 *   node scripts/class-look-trial/trial.mjs                         이 PC 가짜 판(기본 — handler.ts + 가짜 응답, 운영 DB · 저장소 · 네트워크 안 씀)
 *   node scripts/class-look-trial/trial.mjs --allow-missing-photos  가짜 판에서 아직 없는 사진 자리를 빈 WebP 로 채움(실제 판에서는 받지 않음)
 *   WEIZ_TRIAL_LIVE=yes node scripts/class-look-trial/trial.mjs --live --round 1 --prices <가격표.json>
 *                                                                    설치된 ai-write 를 관리자 시험 계정으로 부름(실제 AI 호출 — 승인된 판만)
 *   --fixtures <폴더>  묶음 폴더(기본 ~/weiz-qa/class-look-fixtures — fixtures.json · photos/)
 *   --only F1,F5       일부 묶음만
 *
 * 세는 것: AI 호출(ai_runs 줄이 생긴 부름) 이번 판 · 누적(live-ledger.json), 토큰(ai_runs 기록), 어림 비용.
 *   부르기 전마다 막이: 한 판 14번 · 누적 42번 · 누적 어림 $2.5. 넘으면 그 자리에서 멈춘다.
 * 남기는 것: <묶음 폴더>/runs/<live-N | fake-시각>/ 에 번마다 JSON · .md, 판 요약 summary.json · summary.md.
 *   실제 판은 만든 글을 임시 글(상태 draft 그대로)에 저장한다. 글 번호 · 올린 사진 주소는 live-state.json(다시 돌리면 그대로 씀).
 * 끝에(실패해도) 되돌릴 것 목록을 화면에 낸다. 스위치 · 상한 · 비밀 값은 이 도구가 바꾸지 않는다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL } from '../../supabase/functions/ai-write/config.ts';
import {
  answerInputNames,
  checkFixtures,
  countsAsAiCall,
  draftOf,
  estimateCost,
  guard,
  judge,
  lookRequest,
  missingPhotos,
  photoCheckRow,
  pickAnswers,
  priceFor,
  repMarkdown,
  REVERT_LIST,
  roundMarkdown,
  roundPlan,
  sentPhotos,
} from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PLACEHOLDER = new Uint8Array([0x52, 0x49, 0x46, 0x46, 6, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0]);

function args(argv) {
  const o = { live: false, round: null, fixtures: path.join(os.homedir(), 'weiz-qa', 'class-look-fixtures'), only: null, prices: null, allowMissing: false };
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

async function pricing(o) {
  if (!o.live) return { input_per_m: 0, output_per_m: 0, source: '가짜 판 — 토큰 없음', confirmed: true };
  const prices = o.prices ? readJson(o.prices, null) : null;
  let pageHasModel = null;
  if (prices?.source_url) {
    try {
      const r = await fetch(prices.source_url);
      pageHasModel = r.ok ? (await r.text()).includes(MODEL) : null;
    } catch {
      pageHasModel = null;
    }
  }
  return priceFor(prices, MODEL, pageHasModel);
}

async function main() {
  const o = args(process.argv.slice(2));
  if (o.live && process.env.WEIZ_TRIAL_LIVE !== 'yes') throw new Error('실제 호출은 --live 와 환경 값 WEIZ_TRIAL_LIVE=yes 가 함께 있어야 합니다');
  if (o.live && !(o.round >= 1 && o.round <= 3)) throw new Error('실제 판은 --round 1~3');
  if (o.live && o.allowMissing) throw new Error('실제 판에서는 --allow-missing-photos 를 쓰지 않습니다');

  const doc = checkFixtures(readJson(path.join(o.fixtures, 'fixtures.json'), null));
  const centerId = doc.center_id;
  const missing = missingPhotos(doc).filter((m) => !existsSync(photoFile(o.fixtures, m.fx, m.n)));
  if (missing.length && !o.allowMissing) {
    console.error(`빠진 사진 ${missing.length}장 — 채운 뒤 다시(가짜 판만 --allow-missing-photos):`);
    for (const m of missing) console.error(`  ${m.fx} 사진 ${m.n}: ${m.want}`);
    process.exitCode = 2;
    return;
  }

  const backend = o.live ? (await import('./backend-live.mjs')).liveBackend({ centerId, root: ROOT }) : (await import('./backend-local.mjs')).localBackend({ centerId });
  const round = o.live ? o.round : 0;
  const runDir = path.join(o.fixtures, 'runs', o.live ? `live-${round}` : `fake-${stamp()}`);
  mkdirSync(runDir, { recursive: true });
  const stateFile = path.join(o.fixtures, 'live-state.json');
  const ledgerFile = path.join(o.fixtures, 'live-ledger.json');
  const state = o.live ? readJson(stateFile, { uploads: {}, posts: {}, done: {} }) : { uploads: {}, posts: {}, done: {} };
  const ledger = o.live ? readJson(ledgerFile, { calls: 0, cost: 0, entries: [] }) : { calls: 0, cost: 0, entries: [] };
  const saveState = () => o.live && writeJson(stateFile, state);
  const saveLedger = () => o.live && writeJson(ledgerFile, ledger);

  const totals = { roundCalls: 0, totalCalls: ledger.calls, serverCalls: 0, roundCost: 0, totalCost: ledger.cost, tokens: { prompt: 0, output: 0, thought: 0 } };
  const rows = [];
  let stopped = null;
  let price = { input_per_m: 0, output_per_m: 0, source: '미확인', confirmed: false };
  const startedAt = new Date().toISOString();

  try {
    await backend.login();
    const lim = await backend.limits();
    console.log(`ai_limits(읽기만): ${JSON.stringify(lim)}`);
    if (o.live && !lim?.enabled) throw new Error('AI 사용 스위치(ai_limits.enabled)가 꺼져 있습니다 — 절차서대로 켠 뒤 다시');
    price = await pricing(o);
    console.log(`단가: ${price.input_per_m}/${price.output_per_m} (${price.source}${price.confirmed ? '' : ` · ${price.why}`})`);

    const call = async (rep, label, body) => {
      const g = guard(totals);
      if (!g.ok) {
        stopped = g.why;
        return null;
      }
      const t0 = Date.now();
      const res = await backend.invoke(body);
      const ms = Date.now() - t0;
      totals.serverCalls += 1;
      const ai = countsAsAiCall(res);
      const entry = { label, ms, ai, sent: body, res };
      if (ai) {
        totals.roundCalls += 1;
        totals.totalCalls += 1;
        const run = typeof res?.run_id === 'number' ? await backend.run(res.run_id) : null;
        const tokens = { prompt: run?.tokens_prompt ?? 0, output: run?.tokens_output ?? 0, thought: run?.tokens_thought ?? 0 };
        const cost = estimateCost(tokens, price);
        totals.roundCost += cost;
        totals.totalCost += cost;
        for (const k of Object.keys(tokens)) {
          totals.tokens[k] += tokens[k];
          rep.tokens[k] += tokens[k];
        }
        rep.aiCalls += 1;
        entry.masked = run ? { input_masked: run.input_masked, memo_masked: run.memo_masked } : null;
        entry.run = run ? { outcome: run.outcome, latency_ms: run.latency_ms, model: run.model, tokens } : null;
        entry.cost = cost;
        ledger.calls = totals.totalCalls;
        ledger.cost = totals.totalCost;
        ledger.entries.push({ round, key: rep.key, label, run_id: res?.run_id ?? null, tokens, cost, at: new Date().toISOString() });
        saveLedger();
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
        console.log(`${item.key}: 이미 끝남 — 건너뜀(글 ${state.posts[sKey]})`);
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

      // 임시 글(있으면 그 글)
      let postId = state.posts[sKey] ?? null;
      if (postId && !(await backend.findPost(postId))) postId = null;
      if (!postId) {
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
          const r2 = await call(rep, `호출 2(answers · ${item.answerMode === 'skip' ? '모두 건너뜀' : '답함'})`, req({ step: 'answers', facts: res.facts ?? [], answers, nameAnswers }));
          if (rep.calls.length) rep.calls[rep.calls.length - 1].answers = answers;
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
      rep.rules = [...new Set(rep.calls.flatMap((c) => [...(c.res?.hits ?? []), ...(c.res?.warns ?? [])].map((h) => `${h.rule}${h.level === 'warn' ? '(경고)' : ''}`)))];
      rep.nameWords = [...new Set(rep.calls.flatMap((c) => [...(c.nameWords ?? []), ...(c.res?.name_suspects ?? []).map((s) => s.word)]))];
      writeJson(path.join(runDir, `${item.key}.json`), rep);
      writeFileSync(path.join(runDir, `${item.key}.md`), repMarkdown(rep));
      rows.push(rep);
      if (o.live && !stopped) {
        state.done[sKey] = true;
        saveState();
      }
      console.log(`${item.key}: ${rep.outcome} · AI ${rep.aiCalls}번 · 글 ${postId}`);
    }
  } catch (e) {
    stopped = stopped ?? `오류: ${e.message}`;
    process.exitCode = 1;
  } finally {
    const summary = { round, mode: o.live ? 'live' : 'fake', startedAt, endedAt: new Date().toISOString(), model: MODEL, price, totals, stopped, rows: rows.map((r) => ({ key: r.key, postId: r.postId, outcome: r.outcome, aiCalls: r.aiCalls, tokens: r.tokens, latencyMs: r.latencyMs, rules: r.rules, nameWords: r.nameWords, judge: r.judge })) };
    writeJson(path.join(runDir, 'summary.json'), summary);
    writeFileSync(path.join(runDir, 'summary.md'), roundMarkdown({ round, mode: o.live ? 'live' : 'fake', startedAt, rows, totals, price, stopped, revert: REVERT_LIST }));
    console.log(`\n결과: ${runDir}`);
    console.log(`AI 호출 이번 판 ${totals.roundCalls} · 누적 ${totals.totalCalls} · 어림 $${totals.totalCost.toFixed(4)}${stopped ? ` · 멈춤: ${stopped}` : ''}`);
    console.log('\n되돌릴 것(이 도구는 바꾸지 않음 — 사람이 승인한 명령으로):');
    REVERT_LIST.forEach((x, i) => console.log(`  ${i + 1}. ${x}`));
  }
}

function photoFile(dir, fx, n) {
  return path.join(dir, 'photos', fx, `p${String(n).padStart(2, '0')}.webp`);
}

await main().catch((e) => {
  console.error(`멈춤: ${e.message}`);
  process.exitCode = 1;
});

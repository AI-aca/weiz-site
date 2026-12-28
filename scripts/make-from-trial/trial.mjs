/**
 * 자료로 만들기 고정 묶음 시험(계획서 Mf8Qz3Lk6Rt2Wn9 14절 · P8, 원장님 결정 12-16 권장안 — 한 판 19번 · 3판 · 누적 9달러에서 멈춤).
 *
 *   node scripts/make-from-trial/trial.mjs [--fixtures <묶음 폴더>] [--only F1,F7] [--docx-max 12000|40000] [--prices <가격 파일>] [--out <폴더>] [--plan]
 *   실제 판(승인 뒤 총괄만): WEIZ_TRIAL_LIVE=yes node scripts/make-from-trial/trial.mjs --live --round 1
 *   1~3판(권장안)을 다 돈 뒤 새 실제 판: --round 4 --approval "<누가 · 언제 · 무엇을 승인>" — 문구가 기록의 그 판(approval)에 남고 옛 판은 그대로(lib.mjs openRound).
 *   그림 · PDF 를 보내는 묶음은 고정 폴더 · 고정 목록(sha256)을 지나야 한다(drawn.mjs). F14: --fixtures ~/weiz-qa/make-from-fixtures-f14
 *
 * 기본은 가짜 응답 판 — 네트워크 · 키 · DB 없음. 실제 판은 --live 와 WEIZ_TRIAL_LIVE=yes 가 둘 다 있어야 한다.
 * 묶음 폴더(기본 ~/weiz-qa/make-from-fixtures): fixtures.json · files/ · answers/ · fake/ · prices.json (저장소 밖, 모두 [가짜])
 * 결과: <묶음 폴더>/runs/<때>-<fake|live>-<글자 상한>/report.md · result.json.
 * 실제 판 누적 기록(판 · 호출 · 어림 달러 · 끝난 번)은 묶음 폴더와 따로 고정 경로 STATE_FILE 에 둔다 — 묶음 폴더를 바꿔도 0 부터 되지 않는다.
 *   호출마다 부르기 직전 한 번 상한만큼 예약해 쓰고(임시 파일 → 이름 바꾸기), 부른 뒤 잰 값으로 고쳐 쓴다 — 판 중간에 오류 · 강제 종료가 나도 쓴 돈이 남는다.
 *   같은 --round 를 다시 돌리면 끝난 번은 건너뛰고 이어서 돈다(호출 수 · 누적도 기록에서 이어짐). 끝난 판이 3이면 멈춘다.
 * 가격 파일이 깨진 JSON 이면 기본값으로 바꾸지 않고 멈춘다. 값이 기본(3 · 15)보다 낮으면 큰 쪽을 쓴다.
 * 판정에 실패(새로 본 것)가 있으면 끝 코드 1, 도구 오류 · 막이 멈춤은 2.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeBackend } from './backend-local.mjs';
import { CENTER_DEFAULT, runExtract, Stopped, writeRequest } from './flow.mjs';
import { drawnGuard, IMAGE_TYPES } from './drawn.mjs';
import { checkApproval, ROUND_ID_MAX } from './lib.mjs';
import { checkFixtures, checkState, costKindOf, costOf, factsSeen, imageMime, DOCX_MAX_NOW, judge, LIVE_RULES, mayCall, openRound, readPrice, reportText, reserve, roundPlan, settle, tally, upperOf } from './lib.mjs';
import { answeredBy, answerPrice } from '../trial-price.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** 실제 판 누적 기록(고정 경로 — 묶음 폴더 밖) */
export const STATE_FILE = path.join(os.homedir(), 'weiz-qa', 'make-from-live', 'state.json');

export function parseArgs(argv, env = process.env) {
  const o = { fixtures: path.join(os.homedir(), 'weiz-qa', 'make-from-fixtures'), only: null, docxMax: DOCX_MAX_NOW, out: null, prices: null, live: false, round: 1, approval: null, plan: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${a} 뒤에 값이 없습니다`);
      return x;
    };
    if (a === '--fixtures') o.fixtures = path.resolve(v());
    else if (a === '--only')
      o.only = v()
        .split(',')
        .map((s) => s.trim());
    else if (a === '--docx-max') o.docxMax = Number(v());
    else if (a === '--out') o.out = path.resolve(v());
    else if (a === '--prices') o.prices = path.resolve(v());
    else if (a === '--round') o.round = Number(v());
    else if (a === '--approval') o.approval = checkApproval(v());
    else if (a === '--live') o.live = true;
    else if (a === '--plan') o.plan = true;
    else throw new Error(`모르는 인자 ${a}`);
  }
  if (!Number.isInteger(o.docxMax) || o.docxMax < 1000 || o.docxMax > 40_000) throw new Error('--docx-max 는 1000~40000');
  if (!Number.isInteger(o.round) || o.round < 1 || o.round > ROUND_ID_MAX) throw new Error(`--round 는 1~${ROUND_ID_MAX}`);
  if (o.round > LIVE_RULES.roundsMax && !o.approval) throw new Error(`--round ${o.round} 은 새 실제 판이라 --approval "<승인 문구>" 가 함께 있어야 합니다(1~${LIVE_RULES.roundsMax}판은 권장안 판)`);
  if (o.round <= LIVE_RULES.roundsMax && o.approval) throw new Error(`--approval 은 --round ${LIVE_RULES.roundsMax + 1} 부터(새 실제 판)만 씁니다`);
  if (o.live && env.WEIZ_TRIAL_LIVE !== 'yes') throw new Error('실제 판은 --live 와 환경 값 WEIZ_TRIAL_LIVE=yes 가 둘 다 있어야 합니다');
  return o;
}

const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));

/** 누적 기록 읽기(없으면 빈 기록, 깨졌거나 모양이 틀리면 던진다) */
export async function loadState(file) {
  if (!existsSync(file)) return { spent: 0, rounds: [] };
  let doc;
  try {
    doc = await readJson(file);
  } catch {
    throw new Error(`누적 기록을 읽지 못했습니다(${file}) — 고치기 전에는 돌리지 않습니다`);
  }
  return checkState(doc);
}
/** 누적 기록 쓰기: 임시 파일 → 이름 바꾸기(쓰다 끊겨도 옛 기록이 남는다) */
export async function saveState(file, doc) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify(doc, null, 2) + '\n');
  await rename(tmp, file);
}

/**
 * 한 판 돌리기. backend: fakeBackend · liveBackend(또는 시험의 가짜). persist: 누적 기록을 쓰나(실제 판은 늘 참).
 * 돌려줌: run(보고서 재료) — 기록 · 보고서 파일은 persist 일 때 기록만 여기서 쓴다.
 */
export async function runTrial(o, { backend, stateFile = STATE_FILE, persist = backend.mode !== 'fake', log = console.log, drawn = {} } = {}) {
  const index = await readJson(path.join(o.fixtures, 'fixtures.json'));
  const answers = {};
  for (const f of index.fixtures) answers[f.id] = await readJson(path.join(o.fixtures, 'answers', `${f.id}.json`));
  const byId = Object.fromEntries(checkFixtures(index.fixtures, answers).map((f) => [f.id, f]));
  const ids = index.fixtures.map((f) => f.id).filter((id) => !o.only || o.only.includes(id));
  if (ids.length === 0) throw new Error('고른 묶음이 없습니다');
  const plan = roundPlan(ids, (id) => costKindOf(byId[id]));
  // 그림 막이(drawn.mjs): 그림을 보내는 묶음은 부르기 전에 모두 고정 폴더 · 고정 목록(sha256)을 지나야 한다(가짜 판도 같은 막이)
  const guard = drawnGuard({ root: o.fixtures, ...drawn });
  const readSent = async (fx, rel) => {
    const b = new Uint8Array(await readFile(path.join(o.fixtures, rel)));
    // 올린 그림(extra) · 통째로 가는 그림 · PDF · 그림을 보내는 문서(pics)만 — 글자만 가는 워드 · 한글은 거치지 않는다
    if (rel !== fx.file || IMAGE_TYPES.includes(fx.type) || fx.pics === 'drawn') guard.file(rel, b);
    return b;
  };
  for (const id of ids) for (const rel of [byId[id].file, ...(byId[id].extra ?? [])]) await readSent(byId[id], rel);
  const pricesFile = o.prices ?? path.join(o.fixtures, 'prices.json');
  const priceBook = existsSync(pricesFile) ? await readJson(pricesFile) : null;
  const price = readPrice(priceBook);
  // 2순위 모델이 답하면(응답 model) 그 모델 단가로 센다
  const priceOf = (r) => answerPrice(priceBook, r.body?.model, price, price.model);
  const at = new Date().toISOString();
  const base = { mode: backend.mode, round: o.round, approval: o.approval ?? null, at, build: null, docxMax: o.docxMax, price, rows: [], writes: [], skipped: [] };

  const saved = persist ? await loadState(stateFile) : { spent: 0, rounds: [] };
  const open = openRound(saved, o.round, { approval: o.approval ?? null, at });
  if (!open.ok) return { ...base, calls: open.entry?.calls ?? 0, spent: saved.spent, stopped: open.why };
  const entry = open.entry;
  if (!saved.rounds.includes(entry)) saved.rounds.push(entry);
  let state = { calls: entry.calls, spent: saved.spent };
  const save = async () => {
    entry.calls = state.calls;
    saved.spent = state.spent;
    if (persist) await saveState(stateFile, saved);
  };
  await backend.login();

  const run = { ...base, calls: state.calls, spent: state.spent, stopped: null };
  const first = {};
  const measured = backend.mode !== 'fake';
  for (const step of plan) {
    if (entry.done.includes(step.key)) {
      run.skipped.push(step.key);
      continue;
    }
    const fx = byId[step.id];
    if (step.call === 'write') {
      const req = writeRequest(entry.rows?.[step.id] ?? first[step.id]?.classRows);
      if (!backend.write) run.writes.push({ id: step.id, status: '부르지 않음(가짜 판은 문장 만들기를 세기만)' });
      else if (!req) run.writes.push({ id: step.id, status: '반 칸 없음 — 부르지 않음' });
      else {
        const gate = mayCall(state, 'W', o.docxMax);
        if (!gate.ok) {
          run.stopped = gate.why;
          break;
        }
        state = reserve(state, 'W', o.docxMax);
        await save();
        const r = await backend.write(req);
        const usd = measured ? costOf(r.tokens, priceOf(r)) : 0;
        state = settle(state, 'W', usd, o.docxMax);
        run.writes.push({ id: step.id, status: `${r.status} ${r.body?.ok === true ? 'ok' : (r.body?.reason ?? '')}`, usd, tokens: r.tokens, ...answeredBy(r.body) });
      }
      entry.done.push(step.key);
      await save();
      continue;
    }
    const fake = await readJson(path.join(o.fixtures, 'fake', `${step.id}.json`));
    const call = async (req) => {
      const gate = mayCall(state, step.kind, o.docxMax);
      if (!gate.ok) throw new Stopped(gate.why);
      state = reserve(state, step.kind, o.docxMax);
      await save();
      const r = await backend.extract(req, fake);
      const usd = measured ? costOf(r.tokens, priceOf(r)) : 0;
      state = settle(state, step.kind, usd, o.docxMax);
      await save();
      return { ...r, usd };
    };
    let made;
    try {
      const extras = [];
      for (const x of fx.extra ?? []) extras.push({ mime: imageMime(x), bytes: await readSent(fx, x) });
      made = await runExtract({ fx, answer: answers[step.id], bytes: await readSent(fx, fx.file), docxMax: o.docxMax, call, extras, allowPic: guard.pic });
    } catch (e) {
      if (!(e instanceof Stopped)) throw e;
      run.stopped = e.message;
      break;
    }
    if (step.rep === 1) {
      first[step.id] = made;
      entry.rows = { ...(entry.rows ?? {}), [step.id]: made.classRows ?? [] };
    }
    entry.done.push(step.key);
    await save();
    run.build ??= made.build;
    const checks = judge(answers[step.id], made);
    const id = step.rep > 1 ? `${step.id}#${step.rep}` : step.id;
    run.rows.push({
      id,
      title: fx.title,
      template: made.template ?? null,
      guide: made.guide ?? null,
      status: made.status,
      sent: made.sent,
      filesSent: made.filesSent ?? 0,
      imageKinds: made.imageKinds ?? [],
      fileMimes: made.fileMimes ?? [],
      factsSeen: made.result?.kind === 'done' ? factsSeen(made.result.extracted) : [],
      notes: made.notes,
      calls: made.calls,
      checks,
      composed: made.composed ?? null,
      // 서버가 뺀 문장: 자리 · 규칙만(문장 글자는 남기지 않음 — 2판에서 탈락 원인을 바로 보려고)
      dropped: (made.result?.kind === 'done' ? (made.result.dropped ?? []) : []).map((d) => ({ where: d.where, rule: d.rule })),
    });
    log(
      `${id} ${made.status} ${made.guide ? `안내(${made.guide})` : (made.template ?? '-')} ${Object.entries(checks)
        .map(([c, r]) => `${c}:${r.v}`)
        .join(' ')}`,
    );
  }
  if (!run.stopped && plan.every((p) => entry.done.includes(p.key))) entry.finished = true;
  await save();
  return { ...run, calls: state.calls, spent: state.spent };
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.plan) {
    const ids = o.only ?? Object.keys(LIVE_RULES.costKind);
    const plan = roundPlan(ids);
    console.log(plan.map((p) => `${p.key} ${p.kind} 상한 $${upperOf(p.kind, o.docxMax)}`).join('\n'));
    console.log(
      `한 판 ${plan.length}번 · 상한 합 $${plan.reduce((s, p) => s + upperOf(p.kind, o.docxMax), 0).toFixed(2)} · ${LIVE_RULES.roundsMax}판 · 멈춤 $${LIVE_RULES.costStopUsd} · 누적 기록 ${STATE_FILE}`,
    );
    return;
  }
  const backend = o.live ? (await import('./backend-live.mjs')).liveBackend({ root: ROOT }) : fakeBackend({ centerId: CENTER_DEFAULT });
  const run = await runTrial(o, { backend });
  const out = o.out ?? path.join(o.fixtures, 'runs', `${run.at.replace(/[:.]/g, '-')}-${backend.mode}-${o.docxMax}`);
  await mkdir(out, { recursive: true });
  await writeFile(path.join(out, 'report.md'), reportText(run));
  await writeFile(path.join(out, 'result.json'), JSON.stringify(run, null, 2) + '\n');
  const n = tally(run.rows);
  console.log(`호출 ${run.calls}번 · 누적 어림 $${run.spent.toFixed(2)}${run.stopped ? ` · 멈춤: ${run.stopped}` : ''}`);
  console.log(`통과 ${n.pass} · 실패(새로 본 것) ${n.fail} · 알려진 빈 곳 ${n.known} · 보류(P2) ${n.pending} → ${out}`);
  if (run.stopped) process.exitCode = 2;
  else if (n.fail) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((e) => {
    // 오류는 첫 줄만(요청 · 응답 · 비밀 값이 여러 줄로 따라 나오지 않게)
    console.error(String(e instanceof Error ? e.message : e).split(/\r?\n/)[0].slice(0, 200));
    process.exitCode = 2;
  });

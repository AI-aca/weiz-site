/**
 * 자료로 만들기 고정 묶음 시험(계획서 Mf8Qz3Lk6Rt2Wn9 14절 · P8, 원장님 결정 12-16 권장안 — 한 판 19번 · 누적 9달러에서 멈춤).
 *
 *   node scripts/make-from-trial/trial.mjs [--fixtures <묶음 폴더>] [--only F1,F7] [--docx-max 12000|40000] [--prices <가격 파일>] [--out <폴더>] [--plan]
 *   실제 판(승인 뒤 총괄만): WEIZ_TRIAL_LIVE=yes node scripts/make-from-trial/trial.mjs --live --round 1
 *
 * 기본은 가짜 응답 판 — 네트워크 · 키 · DB 없음. 실제 판은 --live 와 WEIZ_TRIAL_LIVE=yes 가 둘 다 있어야 한다.
 * 묶음 폴더(기본 ~/weiz-qa/make-from-fixtures): fixtures.json · files/ · answers/ · fake/ · prices.json (저장소 밖, 모두 [가짜])
 * 결과: <묶음 폴더>/runs/<때>-<fake|live>-<글자 상한>/report.md · result.json. 실제 판 누적(호출 · 어림 달러)은 runs/live-state.json.
 * 판정에 실패가 있으면 끝 코드 1, 도구 오류 · 막이 멈춤은 2.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fakeBackend } from './backend-local.mjs';
import { CENTER_DEFAULT, runExtract, Stopped, writeRequest } from './flow.mjs';
import { checkFixtures, costOf, DOCX_MAX_NOW, judge, LIVE_RULES, mayCall, readPrice, reportText, roundPlan, spend, tally } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function parseArgs(argv, env = process.env) {
  const o = {
    fixtures: path.join(os.homedir(), 'weiz-qa', 'make-from-fixtures'),
    only: null,
    docxMax: DOCX_MAX_NOW,
    out: null,
    prices: null,
    live: false,
    round: 1,
    plan: false,
  };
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
    else if (a === '--live') o.live = true;
    else if (a === '--plan') o.plan = true;
    else throw new Error(`모르는 인자 ${a}`);
  }
  if (!Number.isInteger(o.docxMax) || o.docxMax < 1000 || o.docxMax > 40_000) throw new Error('--docx-max 는 1000~40000');
  if (!Number.isInteger(o.round) || o.round < 1 || o.round > LIVE_RULES.roundsMax) throw new Error(`--round 는 1~${LIVE_RULES.roundsMax}`);
  if (o.live && env.WEIZ_TRIAL_LIVE !== 'yes') throw new Error('실제 판은 --live 와 환경 값 WEIZ_TRIAL_LIVE=yes 가 둘 다 있어야 합니다');
  return o;
}

const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const index = await readJson(path.join(o.fixtures, 'fixtures.json'));
  const answers = {};
  for (const f of index.fixtures) answers[f.id] = await readJson(path.join(o.fixtures, 'answers', `${f.id}.json`));
  const byId = Object.fromEntries(checkFixtures(index.fixtures, answers).map((f) => [f.id, f]));
  const ids = index.fixtures.map((f) => f.id).filter((id) => !o.only || o.only.includes(id));
  if (ids.length === 0) throw new Error('고른 묶음이 없습니다');
  const plan = roundPlan(ids);
  const pricesFile = o.prices ?? path.join(o.fixtures, 'prices.json');
  const price = readPrice(existsSync(pricesFile) ? await readJson(pricesFile) : null);
  if (o.plan) {
    console.log(plan.map((p) => `${p.id}${p.rep > 1 ? `#${p.rep}` : ''} ${p.call} ${p.kind} 상한 $${LIVE_RULES.upper[p.kind]}`).join('\n'));
    console.log(
      `한 판 ${plan.length}번 · 상한 합 $${plan.reduce((s, p) => s + LIVE_RULES.upper[p.kind], 0).toFixed(2)} · 멈춤 $${LIVE_RULES.costStopUsd} · 단가 ${price.input_per_m}/${price.output_per_m}(${price.source})`,
    );
    return;
  }

  const stateFile = path.join(o.fixtures, 'runs', 'live-state.json');
  const saved = o.live && existsSync(stateFile) ? await readJson(stateFile) : { spent: 0, rounds: [] };
  let state = { calls: 0, spent: saved.spent };
  const backend = o.live ? (await import('./backend-live.mjs')).liveBackend({ root: ROOT }) : fakeBackend({ centerId: CENTER_DEFAULT });
  await backend.login();

  const rows = [];
  const writes = [];
  const first = {};
  let build = null;
  let stopped = null;
  for (const step of plan) {
    const fx = byId[step.id];
    if (step.call === 'write') {
      const req = writeRequest(first[step.id]?.classRows);
      if (!backend.write)
        writes.push({
          id: step.id,
          status: '부르지 않음(가짜 판은 문장 만들기를 세기만)',
        });
      else if (!req) writes.push({ id: step.id, status: '반 칸 없음 — 부르지 않음' });
      else {
        const gate = mayCall(state, 'W');
        if (!gate.ok) {
          stopped = gate.why;
          break;
        }
        const r = await backend.write(req);
        const usd = costOf(r.tokens, price);
        state = spend(state, 'W', usd);
        writes.push({
          id: step.id,
          status: `${r.status} ${r.body?.ok === true ? 'ok' : (r.body?.reason ?? '')}`,
          usd,
          tokens: r.tokens,
        });
      }
      continue;
    }
    const fake = await readJson(path.join(o.fixtures, 'fake', `${step.id}.json`));
    const call = async (req) => {
      const gate = mayCall(state, step.kind);
      if (!gate.ok) throw new Stopped(gate.why);
      const r = await backend.extract(req, fake);
      const usd = o.live ? costOf(r.tokens, price) : 0;
      state = spend(state, step.kind, usd);
      return { ...r, usd };
    };
    let made;
    try {
      made = await runExtract({
        fx,
        answer: answers[step.id],
        bytes: new Uint8Array(await readFile(path.join(o.fixtures, fx.file))),
        docxMax: o.docxMax,
        call,
      });
    } catch (e) {
      if (!(e instanceof Stopped)) throw e;
      stopped = e.message;
      break;
    }
    if (step.rep === 1) first[step.id] = made;
    build ??= made.build;
    const checks = judge(answers[step.id], made);
    const id = step.rep > 1 ? `${step.id}#${step.rep}` : step.id;
    rows.push({
      id,
      title: fx.title,
      template: made.template ?? null,
      status: made.status,
      sent: made.sent,
      notes: made.notes,
      calls: made.calls,
      checks,
      composed: made.composed ?? null,
    });
    console.log(
      `${id} ${made.status} ${made.template ?? '-'} ${Object.entries(checks)
        .map(([c, r]) => `${c}:${r.v}`)
        .join(' ')}`,
    );
  }

  const at = new Date().toISOString();
  const run = {
    mode: backend.mode,
    round: o.round,
    at,
    build,
    docxMax: o.docxMax,
    price,
    calls: state.calls,
    spent: state.spent,
    stopped,
    rows,
    writes,
  };
  const out = o.out ?? path.join(o.fixtures, 'runs', `${at.replace(/[:.]/g, '-')}-${backend.mode}-${o.docxMax}`);
  await mkdir(out, { recursive: true });
  await writeFile(path.join(out, 'report.md'), reportText(run));
  await writeFile(path.join(out, 'result.json'), JSON.stringify(run, null, 2) + '\n');
  if (o.live)
    await writeFile(
      stateFile,
      JSON.stringify(
        {
          spent: state.spent,
          rounds: [...saved.rounds, { round: o.round, at, calls: state.calls, out }],
        },
        null,
        2,
      ) + '\n',
    );
  const n = tally(rows);
  console.log(`호출 ${state.calls}번 · 누적 어림 $${state.spent.toFixed(2)}${stopped ? ` · 멈춤: ${stopped}` : ''}`);
  console.log(`통과 ${n.pass} · 실패 ${n.fail} · 알려진 빈 곳 ${n.known} · 보류(P2) ${n.pending} → ${out}`);
  if (stopped) process.exitCode = 2;
  else if (n.fail) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 2;
  });

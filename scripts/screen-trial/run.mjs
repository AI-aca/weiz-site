/**
 * 화면 단추 시험 도구 — 관리자 화면(이 PC 에서 빌드한 dist)을 Playwright 로 열어 사람처럼 단추를 누른다(총괄 지시 msg_e85e09679016 2번).
 * 12-17 뒤로 실제 AI 시험은 모두 서버 함수를 직접 불렀다. 이 도구는 화면 단추 → 화면 연결(10초 · 160초 제한) → 서버까지 한 길로 본다.
 *
 * 가짜 판(기본 — 네트워크 · 키 · DB 없음):
 *   node scripts/build-fake.mjs
 *   PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 node scripts/screen-trial/run.mjs [--only a,b,c] [--slow 12|60] [--out <폴더>]
 *   Supabase 주소로 가는 요청은 모두 이 PC 안에서 답한다(가짜 로그인 · DB 는 관리자 화면 시험 도구 mock.mjs, 서버 함수는 저장소의 handler 를
 *   가짜 제미나이로). --slow 는 AI 응답만 그 초만큼 늦춘다(화면이 끊지 않고 진행 표시를 보이는지).
 *
 * 실제 판(원장님 승인 뒤 · 총괄만 — 이 도구를 만든 워커는 돌리지 않았다):
 *   1) 실제 프로젝트 주소로 빌드: PUBLIC_SUPABASE_URL · PUBLIC_SUPABASE_ANON_KEY 를 환경 값으로 두고 npm run build
 *   2) WEIZ_TRIAL_LIVE=yes WEIZ_TRIAL_EMAIL=… WEIZ_TRIAL_PASSWORD=… (+ 1의 두 값) node scripts/screen-trial/run.mjs --live --approval "<누가 · 언제 · 무엇을 승인>"
 *   시험 계정은 송도 센터 관리자(manager · songdo)여야 한다 — 아니면 브라우저를 열기 전에 멈춘다. 계정 값은 환경 값으로만 받고 어디에도 쓰지 않는다.
 *   세션은 이 PC 에서 암호 로그인으로 받아 브라우저 저장소에 넣는다(화면의 Google 로그인을 거치지 않음 — 저장 파일 없음).
 *   AI 부르기는 흐름마다 1번 · 한 판 3번 · 누적 어림 $2 에서 멈춤. 장부(STATE_FILE)는 부르기 직전 예약 · 부른 뒤 잰 값으로 고침.
 *   만드는 글: 송도 · 임시저장 · 제목 "[시험] …"(소식지는 제목 칸이 없어 문지기가 머리를 붙임, 달은 고를 수 있는 마지막 달). 공개 · 확인 요청 · 지우기 없음.
 *   만든 글은 지우지 않는다 — 결과의 글 번호를 보고 사람이 지운다(소식지 시험 글은 그 달 송도 소식지 자리를 차지한다).
 *
 * 결과: <out>/report.md · result.json · 캡처(<흐름>-<번호>.png). 기본 out = ~/weiz-qa/screen-trial/runs/<때>-<fake|live>[-slow<초>]
 * 끝 코드: 흐름이 하나라도 끝까지 가지 못하면 1, 도구 오류 · 막이 멈춤은 2.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawnGuard } from '../make-from-trial/drawn.mjs';
import { costOf, DEFAULT_PRICE, readPrice } from '../make-from-trial/lib.mjs';
import { installGate } from './gate.mjs';
import { FLOW_FNS, recorder } from './flows.mjs';
import { checkLedger, firstLine, parseArgs, reportText, TRIAL_CENTER } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const QA = path.join(os.homedir(), 'weiz-qa');
/** 실제 판 누적 장부(고정 경로 — 묶음 폴더 밖) */
export const STATE_FILE = path.join(QA, 'screen-trial-live', 'state.json');
/** 흐름 a · b 의 묶음(그림 막이의 고정 폴더 · 고정 목록에 있는 파일) */
export const FIXTURES = Object.freeze({
  f6: { root: path.join(QA, 'make-from-fixtures'), rel: 'files/F6-newsletter-photo.jpg', fake: 'fake/F6.json', mime: 'image/jpeg' },
  f14: { root: path.join(QA, 'make-from-fixtures-f14'), rel: 'files/F14-poster-docx.docx', fake: 'fake/F14.json', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
});

/** dist 에 이 Supabase 주소가 들어갔나(빌드가 가리키는 곳과 도구가 가리키는 곳이 같아야 한다) */
export function builtFor(url, dist = path.join(ROOT, 'dist')) {
  const dir = path.join(dist, '_astro');
  if (!existsSync(dir)) return false;
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
  return walk(dir).some((f) => readFileSync(f, 'utf8').includes(url));
}

/** 묶음 파일 읽기 + 그림 막이(고정 폴더 · sha256). 돌려줌 { name, mime, bytes, fake, guard(file) } */
export async function loadFixture(fx, drawn = {}) {
  const guard = drawnGuard({ root: fx.root, ...drawn });
  const bytes = new Uint8Array(await readFile(path.join(fx.root, fx.rel)));
  guard.file(fx.rel, bytes);
  const fake = existsSync(path.join(fx.root, fx.fake)) ? JSON.parse(await readFile(path.join(fx.root, fx.fake), 'utf8')) : null;
  return { name: `[시험] ${path.basename(fx.rel)}`, mime: fx.mime, rel: fx.rel, bytes, fake, check: (b) => guard.file(fx.rel, b) };
}

async function loadLedger(file) {
  if (!existsSync(file)) return { spent: 0, runs: [] };
  try {
    return checkLedger(JSON.parse(await readFile(file, 'utf8')));
  } catch {
    throw new Error(`장부를 읽지 못했습니다(${file}) — 고치기 전에는 돌리지 않습니다`);
  }
}
async function saveLedger(file, doc) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify(doc, null, 2) + '\n');
  await rename(tmp, file);
}

/** 가짜 판 서버 함수: ai-extract(묶음 가짜 응답을 돌려주는 가짜 제미나이 — make-from-trial/backend-local.mjs) · ai-write(가짜 모드) */
export async function fakeFns(answer, tables) {
  const { fakeBackend } = await import('../make-from-trial/backend-local.mjs');
  const { handle } = await import('../../supabase/functions/ai-write/handler.ts');
  const extract = fakeBackend({ centerId: TRIAL_CENTER });
  let run = 800;
  const writeDeps = {
    env: { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,general_notice' },
    userId: async () => 'u-trial',
    admin: async () => ({ role: 'manager', center_id: TRIAL_CENTER }),
    centerName: async (c) => (c === TRIAL_CENTER ? '송도센터' : null),
    post: async (id) => {
      const r = (tables.posts ?? []).find((x) => x.id === id);
      return r ? { center_id: r.center_id ?? null, template: r.template ?? null, category: r.category ?? null, photo_checks: null } : null;
    },
    schoolNames: async () => [],
    begin: async () => ({ data: { run_id: (run += 1), tries_left: 2 }, error: null }),
    finish: async () => ({ error: null }),
    fetch: async () => {
      throw new Error('가짜 판에서 실제 fetch 를 부름');
    },
    now: () => Date.now(),
    sleep: async () => {},
    log: () => {},
    askedBefore: async () => false,
  };
  return {
    'ai-extract': async (body) => {
      // 가짜 응답이 함수면 보낸 요청으로 고른다(시험 — 그림을 보냈는지에 따라 다른 답)
      const a = answer();
      const r = await extract.extract(body, (typeof a === 'function' ? a(body) : a) ?? {});
      return { http: r.status, body: r.body };
    },
    'ai-write': async (body) => {
      const r = await handle('POST', 'Bearer t', async () => body, writeDeps);
      return { http: r.status, body: r.body };
    },
  };
}

/** 실제 판 로그인(암호) — 세션은 메모리에만. 시험 계정이 송도 센터 관리자인지 본다 */
export async function liveLogin({ base, anon, email, password, fetchImpl = fetch }) {
  const r = await fetchImpl(`${base}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.access_token || !j?.user?.id) throw new Error(`시험 계정 로그인 실패(HTTP ${r.status})`);
  const a = await fetchImpl(`${base}/rest/v1/admins?select=role,center_id&id=eq.${encodeURIComponent(j.user.id)}`, { headers: { apikey: anon, Authorization: `Bearer ${j.access_token}` } });
  const row = a.ok ? (await a.json().catch(() => null))?.[0] : null;
  if (!row || row.role !== 'manager' || row.center_id !== TRIAL_CENTER) throw new Error(`시험 계정이 ${TRIAL_CENTER} 센터 관리자(manager)가 아닙니다 — 부르지 않고 멈춤`);
  const exp = Number(j.expires_at) || Math.floor(Date.now() / 1000) + Number(j.expires_in || 3600);
  return { session: { ...j, expires_at: exp }, secrets: [email, password, j.access_token, j.refresh_token, anon].filter(Boolean) };
}

/**
 * 한 판. o = parseArgs 결과 + { base(미리보기 주소), browser, supabaseUrl, fixtures: { f6, f14 }(loadFixture 결과), live?: { anon, session, secrets }, ledgerFile, out, log }
 * 돌려줌 run(보고서 재료). 가짜 판은 장부를 파일에 쓰지 않는다.
 */
export async function runScreenTrial(o) {
  const log = o.log ?? console.log;
  const mode = o.live ? 'live' : 'fake';
  const supabase = new URL(o.supabaseUrl).origin;
  const secrets = o.live?.secrets ?? [];
  const at = new Date().toISOString();
  // 가짜 판은 장부를 파일에 쓰지 않는다(시험은 o.ledgerDoc 로 누적 값을 줘 멈춤 값을 본다)
  const ledger = mode === 'live' ? await loadLedger(o.ledgerFile ?? STATE_FILE) : checkLedger(o.ledgerDoc ?? { spent: 0, runs: [] });
  const entry = { at, approval: o.approval ?? null, calls: 0, flows: {} };
  ledger.runs.push(entry);
  const save = async () => {
    if (mode === 'live') await saveLedger(o.ledgerFile ?? STATE_FILE, ledger);
  };
  await save();
  const price = readPrice(existsSync(path.join(FIXTURES.f6.root, 'prices.json')) ? JSON.parse(await readFile(path.join(FIXTURES.f6.root, 'prices.json'), 'utf8')) : null, DEFAULT_PRICE.model);
  const run = { mode, at, approval: entry.approval, slowMs: o.slowMs ?? 0, calls: 0, spent: ledger.spent, stopped: null, flows: [], blocked: [] };
  await mkdir(o.out, { recursive: true });
  const ref = new URL(o.supabaseUrl).hostname.split('.')[0];

  for (const flow of o.only) {
    const context = await o.browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul', serviceWorkers: 'block' });
    const page = await context.newPage();
    // 확인 창: 흐름이 받기로 한 것(ctx.acceptDialog)만 [확인], 나머지는 [취소] — 무엇이 떴는지는 걸음에 적는다
    const dialogs = { accept: false, seen: [] };
    page.on('dialog', (d) => {
      dialogs.seen.push(d.message().split(/\r?\n/)[0]);
      (dialogs.accept ? d.accept() : d.dismiss()).catch(() => {});
    });
    const tables = { posts: [], post_sources: [] };
    let answer = null;
    let fake = null;
    if (mode === 'fake') {
      const { MANAGER, mock, supabaseRef } = await import('../../src/lib/admin/__tests__/mock.mjs');
      // mock 은 가로챌 주소를 환경 값 PUBLIC_SUPABASE_URL 에서 읽는다(빌드한 주소와 같아야 한다 — main 의 builtFor)
      if ((await supabaseRef()) !== ref) throw new Error('PUBLIC_SUPABASE_URL 과 도구의 Supabase 주소가 다릅니다');
      await mock(page, ref, { admin: MANAGER, tables, keepInserts: true });
      fake = { fns: await fakeFns(() => answer, tables), slowMs: o.slowMs ?? 0, madeIds: () => tables.posts.filter((p) => String(p.title ?? '').startsWith('[시험]')).map((p) => p.id) };
    } else {
      const key = `sb-${ref}-auth-token`;
      await page.addInitScript(([k, v]) => window.localStorage.setItem(k, v), [key, JSON.stringify(o.live.session)]);
    }
    const gate = await installGate(page, {
      mode,
      supabase,
      site: new URL(o.base).origin,
      run: entry,
      ledger,
      saveLedger: save,
      secrets,
      fake,
      live: mode === 'live' ? { tokens: (id) => o.live.tokens(id), costOf: (t) => costOf(t, price) } : null,
    });
    const ctx = {
      page,
      base: o.base,
      out: o.out,
      secrets,
      files: o.fixtures,
      guard: (file) => file.check(file.bytes),
      dialogs,
    };
    const rec = recorder(ctx, flow);
    gate.setFlow(flow, rec);
    answer = flow === 'a' ? o.fixtures.f6?.fake : flow === 'b' ? o.fixtures.f14?.fake : null;
    try {
      await FLOW_FNS[flow](ctx, rec);
    } catch (e) {
      rec.outcome = '도구 오류';
      rec.error = firstLine(e, secrets);
      await rec.step(`도구 오류: ${rec.error}`).catch(() => {});
    }
    // 화면이 먼저 끊은 요청도 서버 답(끝 · HTTP · 걸린 시간)을 받을 때까지 — 마지막 흐름도 보고서에 서버 답이 남게(PR 329 채점 −1)
    await gate.settled();
    delete rec.step;
    run.flows.push(rec);
    run.blocked.push(...gate.state.blocked);
    log(`${flow} ${rec.outcome} · 요청 ${rec.requests.map((r) => `${r.name}:${r.status ?? '-'}${r.ms === null ? '' : `/${(r.ms / 1000).toFixed(1)}s`}`).join(' ')}`);
    await context.close();
  }
  run.calls = entry.calls;
  run.spent = ledger.spent;
  await save();
  await writeFile(path.join(o.out, 'report.md'), reportText(run));
  await writeFile(path.join(o.out, 'result.json'), JSON.stringify(run, null, 2) + '\n');
  return run;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const { chromium } = await import('playwright');
  const { startPreview } = await import('../../src/lib/admin/__tests__/mock.mjs');
  const env = process.env;
  const supabaseUrl = (env.PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  if (!supabaseUrl) throw new Error('PUBLIC_SUPABASE_URL 이 없습니다(가짜 판: http://127.0.0.1:54329 — node scripts/build-fake.mjs 로 빌드한 주소)');
  if (o.live && !/^https:\/\//.test(supabaseUrl)) throw new Error('실제 판의 PUBLIC_SUPABASE_URL 은 https 주소여야 합니다');
  if (!o.live && !/^http:\/\/127\.0\.0\.1:/.test(supabaseUrl)) throw new Error('가짜 판은 이 PC 주소(http://127.0.0.1:…)로 빌드한 dist 만 씁니다');
  if (!builtFor(supabaseUrl)) throw new Error(`dist 가 이 Supabase 주소로 빌드되지 않았습니다 — ${o.live ? '실제 프로젝트 주소로 npm run build' : 'node scripts/build-fake.mjs'} 를 먼저`);
  const fixtures = {};
  if (o.only.includes('a')) fixtures.f6 = await loadFixture(o.f6 ? { ...FIXTURES.f6, root: path.resolve(o.f6) } : FIXTURES.f6);
  if (o.only.includes('b')) fixtures.f14 = await loadFixture(o.f14 ? { ...FIXTURES.f14, root: path.resolve(o.f14) } : FIXTURES.f14);
  let live = null;
  if (o.live) {
    const anon = env.PUBLIC_SUPABASE_ANON_KEY;
    if (!anon || !env.WEIZ_TRIAL_EMAIL || !env.WEIZ_TRIAL_PASSWORD) throw new Error('PUBLIC_SUPABASE_ANON_KEY · WEIZ_TRIAL_EMAIL · WEIZ_TRIAL_PASSWORD 환경 값이 없습니다');
    const got = await liveLogin({ base: supabaseUrl, anon, email: env.WEIZ_TRIAL_EMAIL, password: env.WEIZ_TRIAL_PASSWORD });
    const tokens = async (runId) => {
      if (typeof runId !== 'number') return null;
      const r = await fetch(`${supabaseUrl}/rest/v1/ai_runs?select=tokens_prompt,tokens_output,tokens_thought&id=eq.${runId}`, { headers: { apikey: anon, Authorization: `Bearer ${got.session.access_token}` } });
      const row = r.ok ? (await r.json().catch(() => null))?.[0] : null;
      return row ? { prompt: row.tokens_prompt, output: row.tokens_output, thought: row.tokens_thought ?? 0 } : null;
    };
    live = { anon, session: got.session, secrets: got.secrets, tokens };
  }
  const out = path.resolve(o.out ?? path.join(QA, 'screen-trial', 'runs', `${new Date().toISOString().replace(/[:.]/g, '-')}-${o.live ? 'live' : 'fake'}${o.slowMs ? `-slow${o.slowMs / 1000}` : ''}`));
  const server = await startPreview(0);
  const browser = await chromium.launch({ args: ['--lang=ko-KR'] });
  try {
    const run = await runScreenTrial({ ...o, base: server.base, browser, supabaseUrl, fixtures, live, out });
    console.log(`AI 부르기 ${run.calls}번 · 누적 어림 $${run.spent.toFixed(2)} · 막은 요청 ${run.blocked.length}건 → ${out}`);
    if (run.flows.some((f) => f.outcome === '도구 오류')) process.exitCode = 2;
    else if (run.flows.some((f) => !f.outcome.startsWith('끝까지 감'))) process.exitCode = 1;
  } finally {
    await browser.close();
    server.kill();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((e) => {
    const env = process.env;
    console.error(firstLine(e, [env.WEIZ_TRIAL_EMAIL, env.WEIZ_TRIAL_PASSWORD, env.PUBLIC_SUPABASE_ANON_KEY]));
    process.exitCode = 2;
  });

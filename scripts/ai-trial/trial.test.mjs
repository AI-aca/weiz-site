/**
 * trial.mjs 연결 시험: 가짜 판 4건 끝까지(서버 흐름 handler.ts 그대로 · 가짜 응답) · 5번째 호출 막이 · 되묻기 뒤 두 번째 호출 막이 ·
 * 실제 판 관문(환경 값 · 폴더 · 가격) · 누적 장부 이어 세기 · 끊긴 예약 줄 되살리기.
 * 네트워크 · 운영 DB · 실제 AI 없음(실제 판 시험도 백엔드 · 가격 문서 읽기를 가짜로 넣는다). 임시 폴더만 쓴다.
 * 실행: node --test scripts/ai-trial/trial.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MODEL } from '../../supabase/functions/ai-write/config.ts';
import { localBackend } from './backend-local.mjs';
import { FIXTURES } from './fixtures.mjs';
import { CALL_MAX_USD } from './lib.mjs';
import { LOCK_NAME, main } from './trial.mjs';

const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 6, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0]);
const quiet = () => {};

function tmp({ photos = true, ledger, state } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-trial-'));
  if (photos) {
    mkdirSync(path.join(dir, 'photos'), { recursive: true });
    for (const id of ['N1', 'N2']) writeFileSync(path.join(dir, 'photos', `${id}.webp`), WEBP);
  }
  writeFileSync(path.join(dir, 'prices.json'), JSON.stringify({ source_url: 'https://example.invalid/pricing', read_at: '[가짜]', models: { [MODEL]: { input_per_m: 3, output_per_m: 15 } } }));
  if (ledger) writeFileSync(path.join(dir, 'live-ledger.json'), JSON.stringify(ledger));
  if (state) writeFileSync(path.join(dir, 'live-state.json'), JSON.stringify(state));
  return dir;
}

/** 진짜 가짜 길(handler.ts) 백엔드 — 부른 수를 센다 */
function local() {
  const box = { b: null };
  box.factory = async (_o, centerId) => (box.b = localBackend({ centerId }));
  return box;
}

const fake = (dir, box, extra = [], deps = {}) => main(['--dir', dir, ...extra], { canonicalDir: dir, makeBackend: box.factory, log: quiet, ...deps });

test('가짜 판: 4건 끝까지 — 설명회 2 · 학습노트 2 모두 통과, AI 4번, 건마다 JSON · .md 와 요약', async () => {
  const dir = tmp();
  const box = local();
  const r = await fake(dir, box);
  assert.equal(r.stopped, null);
  assert.deepEqual(r.rows.map((x) => [x.key, x.outcome, x.aiCalls]), [
    ['E1', '통과', 1],
    ['E2', '통과', 1],
    ['N1', '통과', 1],
    ['N2', '통과', 1],
  ]);
  assert.equal(r.totals.roundCalls, 4);
  assert.equal(box.b.counter.invokes, 4);
  for (const k of ['E1', 'E2', 'N1', 'N2']) {
    assert.ok(existsSync(path.join(r.runDir, `${k}.json`)) && existsSync(path.join(r.runDir, `${k}.md`)));
  }
  const s = JSON.parse(readFileSync(path.join(r.runDir, 'summary.json'), 'utf8'));
  assert.equal(s.rows.length, 4);
  // 임시 글: 상태 draft 그대로 · 받은 글이 저장됨 · 학습노트는 대표 사진
  for (const row of r.rows) {
    const p = box.b.post(row.postId);
    assert.equal(p.status, 'draft');
    assert.ok(p.body.length > 0 && p.title.startsWith('[시험] '));
    if (row.template === 'study_note') assert.equal(p.cover_url, row.photos[0].url);
    else assert.equal(box.b.event(p.event_id).status, 'draft');
  }
  // 가짜 판은 장부 파일을 쓰지 않는다
  assert.equal(existsSync(path.join(dir, 'live-ledger.json')), false);
});

test('가짜 판: 노트 사진이 없으면 부르지 않고 목록을 낸다(--allow-missing-photos 면 빈 WebP 로 진행)', async () => {
  const dir = tmp({ photos: false });
  const box = local();
  const r = await fake(dir, box);
  assert.deepEqual(r.missing, ['N1', 'N2']);
  assert.equal(box.b, null, '백엔드를 만들지 않음');
  const r2 = await fake(dir, local(), ['--allow-missing-photos']);
  assert.equal(r2.rows.length, 4);
});

test('상한 막이: 5번째 호출은 부르기 전에 멈춘다(건이 5개여도 서버는 4번만)', async () => {
  const dir = tmp();
  const box = local();
  const five = [...FIXTURES, { ...FIXTURES[1], id: 'E3' }];
  const r = await fake(dir, box, [], { fixtures: five });
  assert.match(r.stopped, /한 판 4번/);
  assert.equal(box.b.counter.invokes, 4);
  assert.equal(r.totals.roundCalls, 4);
  assert.deepEqual(r.rows.map((x) => x.key), ['E1', 'E2', 'N1', 'N2']);
});

test('되묻기: 건너뛰고 짧게 만들기(두 번째 호출)는 부르지 않고 그 건만 멈춘다 — 다음 건은 이어 간다', async () => {
  const dir = tmp();
  const box = local();
  const fx = FIXTURES.map((f) => (f.id === 'N1' ? { ...f, fake_mark: '[가짜:되묻기]' } : f));
  const r = await fake(dir, box, [], { fixtures: fx });
  const n1 = r.rows.find((x) => x.key === 'N1');
  assert.equal(n1.outcome, '물음');
  assert.equal(n1.aiCalls, 1);
  assert.match(n1.stopped, /한 건 1번/);
  assert.ok(n1.judge.questions.length >= 1, '물음은 결과에 남긴다');
  assert.equal(r.stopped, null);
  assert.equal(r.rows.find((x) => x.key === 'N2').outcome, '통과');
  assert.equal(box.b.counter.invokes, 4);
  assert.match(readFileSync(path.join(r.runDir, 'N1.md'), 'utf8'), /## 물음/);
});

test('가짜 판: 서버 틀이 닫혀 있으면(template_closed) AI 호출로 세지 않는다', async () => {
  const dir = tmp();
  const box = { b: null };
  box.factory = async (_o, centerId) => (box.b = localBackend({ centerId, templates: 'class_open' }));
  const r = await fake(dir, box);
  assert.deepEqual(r.rows.map((x) => x.outcome), ['off/template_closed', 'off/template_closed', 'off/template_closed', 'off/template_closed']);
  assert.equal(r.totals.roundCalls, 0);
});

// ── 실제 판 관문 · 장부(백엔드 · 가격 문서는 가짜) ──

function liveFake({ draft } = {}) {
  const b = { invokes: 0, made: 0, nextRun: 1, nextPost: 1, saved: [] };
  b.factory = async () => {
    b.made += 1;
    return {
      login: async () => true,
      limits: async () => ({ enabled: true }),
      upload: async () => `https://example.invalid/storage/v1/object/public/media/songdo/posts/2026/${crypto.randomUUID()}.webp`,
      createEventPost: async () => ({ postId: b.nextPost++, eventId: 'ev' }),
      createPost: async () => b.nextPost++,
      savePost: async (id, v) => b.saved.push({ id, ...v }),
      invoke: async () => {
        b.invokes += 1;
        return draft ?? { ok: true, run_id: b.nextRun++, title: 't', summary: 's', body: '[가짜] 본문' };
      },
      run: async () => ({ tokens_prompt: 1000, tokens_output: 100, tokens_thought: 100 }),
      runsForPost: async () => [{ id: 77, tokens_prompt: 500, tokens_output: 50, tokens_thought: 0 }],
    };
  };
  return b;
}

const LIVE_ENV = { WEIZ_TRIAL_LIVE: 'yes' };
const live = (dir, b, env = LIVE_ENV, extra = []) =>
  main(['--live', '--dir', dir, '--prices', path.join(dir, 'prices.json'), ...extra], { env, canonicalDir: dir, makeBackend: b.factory, fetchText: async () => `[가짜] ${MODEL}`, log: quiet });

test('실제 판 관문: 환경 값 없이 --live · 다른 폴더 · 가격 줄 없음 → 멈춤(백엔드를 만들지 않음)', async () => {
  const dir = tmp();
  const b = liveFake();
  await assert.rejects(live(dir, b, {}), /WEIZ_TRIAL_LIVE=yes/);
  await assert.rejects(main(['--live', '--dir', tmp(), '--prices', path.join(dir, 'prices.json')], { env: LIVE_ENV, canonicalDir: dir, makeBackend: b.factory, log: quiet }), /묶음 폴더/);
  writeFileSync(path.join(dir, 'prices.json'), JSON.stringify({ source_url: 'x', models: {} }));
  await assert.rejects(live(dir, b), /유효한 단가 줄/);
  await assert.rejects(live(dir, b, LIVE_ENV, ['--allow-missing-photos']), /allow-missing-photos/);
  assert.deepEqual([b.made, b.invokes], [0, 0]);
});

test('실제 판: 4번 부르고 장부에 4줄(토큰 · 비용) — 다시 돌리면 누적 4번이라 하나도 부르지 않는다', async () => {
  const dir = tmp();
  const b = liveFake();
  const r = await live(dir, b);
  assert.equal(b.invokes, 4);
  const ledger = JSON.parse(readFileSync(path.join(dir, 'live-ledger.json'), 'utf8'));
  assert.equal(ledger.entries.length, 4);
  assert.ok(ledger.entries.every((e) => e.status === 'done' && e.cost > 0 && e.cost < CALL_MAX_USD));
  assert.equal(r.totals.totalCalls, 4);
  // 다시: 끝난 건은 건너뛰고(state done), 끝나지 않은 건을 흉내 내도 누적 4번 막이
  const state = JSON.parse(readFileSync(path.join(dir, 'live-state.json'), 'utf8'));
  delete state.done['1:N2'];
  writeFileSync(path.join(dir, 'live-state.json'), JSON.stringify(state));
  const r2 = await live(dir, b);
  assert.equal(b.invokes, 4);
  assert.match(r2.stopped, /누적 AI 호출 4번|한 판 4번/);
});

test('실제 판: 누적 장부 3번이면 1번만 부르고 멈춘다', async () => {
  const entries = [1, 2, 3].map((n) => ({ round: 1, key: `X${n}`, label: '호출 1', post_id: n, run_id: n, status: 'done', tokens: { prompt: 1, output: 1, thought: 0 }, tokens_unknown: false, cost: 0.01 }));
  const dir = tmp({ ledger: { calls: 3, cost: 0.03, entries } });
  const b = liveFake();
  const r = await live(dir, b);
  assert.equal(b.invokes, 1);
  assert.match(r.stopped, /4번/);
});

test('실제 판: 끊겨 남은 예약 줄은 그 글의 ai_runs 로 채운 뒤 센다', async () => {
  const pending = { round: 1, key: 'E1', label: '호출 1', post_id: 5, run_id: null, status: 'pending', tokens: { prompt: 0, output: 0, thought: 0 }, tokens_unknown: true, cost: CALL_MAX_USD };
  const dir = tmp({ ledger: { calls: 1, cost: CALL_MAX_USD, entries: [pending] }, state: { uploads: {}, posts: { '1:E1': 5 }, events: {}, done: {} } });
  const b = liveFake();
  const r = await live(dir, b);
  const ledger = JSON.parse(readFileSync(path.join(dir, 'live-ledger.json'), 'utf8'));
  assert.equal(ledger.entries[0].status, 'done');
  assert.equal(ledger.entries[0].run_id, 77);
  assert.equal(ledger.entries[0].recovered, true);
  assert.equal(b.invokes, 3, '되살린 1줄 + 3번 = 4번');
  assert.equal(r.totals.totalCalls, 4);
  const state = JSON.parse(readFileSync(path.join(dir, 'live-state.json'), 'utf8'));
  assert.deepEqual(state.abandoned['1:E1'], [5], '끝나지 않은 건의 앞 글은 남기고 새 글로');
});

test('B1: 서버가 AI 를 부른 뒤 내부 오류(internal · run_id null)를 내도 호출 1번 · $0.35 로 센다 — 다시 돌려도 4번을 넘지 않는다', async () => {
  const dir = tmp();
  const b = liveFake();
  const base = b.factory;
  let n = 0;
  b.factory = async () => {
    const be = await base();
    const inv = be.invoke;
    // 서버 바깥 catch 응답(index.ts) — 제미나이를 부른 뒤 응답 검사에서 예외가 난 경우와 같은 모양
    be.invoke = async (body) => (++n === 1 ? (b.invokes++, { ok: false, reason: 'error', code: 'internal', message: 'x', run_id: null, tries_left: null, masked: null }) : inv(body));
    return be;
  };
  await live(dir, b);
  const ledger = JSON.parse(readFileSync(path.join(dir, 'live-ledger.json'), 'utf8'));
  assert.equal(ledger.entries.length, 4, 'internal 도 장부 1줄');
  const e1 = ledger.entries.find((e) => e.key === 'E1');
  assert.deepEqual([e1.status, e1.cost, e1.tokens_unknown], ['unknown', CALL_MAX_USD, true]);
  // 끝나지 않은 건을 흉내 내 다시 돌려도 서버는 더 부르지 않는다
  const state = JSON.parse(readFileSync(path.join(dir, 'live-state.json'), 'utf8'));
  delete state.done['1:N2'];
  writeFileSync(path.join(dir, 'live-state.json'), JSON.stringify(state));
  await live(dir, b);
  assert.equal(b.invokes, 4);
});

test('동시 실행 잠금: 잠금 파일이 있으면 실제 판은 백엔드를 만들지 않고 멈추고, 끝난 판은 잠금을 지운다', async () => {
  const dir = tmp();
  const b = liveFake();
  writeFileSync(path.join(dir, LOCK_NAME), '{"pid":1}\n');
  await assert.rejects(live(dir, b), /잠금 파일/);
  assert.deepEqual([b.made, b.invokes], [0, 0]);
  assert.ok(existsSync(path.join(dir, LOCK_NAME)), '남의 잠금은 지우지 않는다');
  rmSync(path.join(dir, LOCK_NAME));
  await live(dir, b);
  assert.equal(b.invokes, 4);
  assert.equal(existsSync(path.join(dir, LOCK_NAME)), false);
});

test('동시 실행 잠금: 두 판을 함께 돌려도 서버는 4번만 부른다', async () => {
  const dir = tmp();
  const b = liveFake();
  const r = await Promise.allSettled([live(dir, b), live(dir, b)]);
  assert.equal(r.filter((x) => x.status === 'rejected').length, 1);
  assert.equal(b.invokes, 4);
});

test('비용 멈춤 값 $1.5: 장부 어림이 $1.2 면(+$0.35 > $1.5) 하나도 부르지 않는다', async () => {
  const dir = tmp({ ledger: { calls: 0, cost: 1.2, entries: [] } });
  const b = liveFake();
  const r = await live(dir, b);
  assert.equal(b.invokes, 0);
  assert.match(r.stopped, /\$1\.5/);
});

test('마지막 건(N2)의 되묻기 뒤 두 번째 호출은 한 건 막이로 표시된다(판 멈춤 아님)', async () => {
  const dir = tmp();
  const box = local();
  const fx = FIXTURES.map((f) => (f.id === 'N2' ? { ...f, fake_mark: '[가짜:되묻기]' } : f));
  const r = await fake(dir, box, [], { fixtures: fx });
  assert.equal(r.stopped, null);
  const n2 = r.rows.find((x) => x.key === 'N2');
  assert.match(n2.stopped, /한 건 1번/);
  assert.equal(box.b.counter.invokes, 4);
});

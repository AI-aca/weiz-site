/**
 * trial.mjs 연결 시험: main 을 가짜 백엔드로 불러 실제 판 관문 · 막이 · 장부 이어 세기 · 토큰 미확인 비용 · 가짜 판 F6 표시를 지킨다.
 * 네트워크 · 운영 DB · 실제 AI 없음(백엔드 · 가격 문서 읽기 모두 가짜). 임시 폴더만 쓴다.
 * 실행: node --test scripts/class-look-trial/trial.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MODEL } from '../../supabase/functions/ai-write/config.ts';
import { CALL_MAX_USD, COST_STOP_USD } from './lib.mjs';
import { main } from './trial.mjs';

const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 6, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0]);

function setup({ ledger, state, mixed = false } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cl-trial-'));
  const f = {
    id: mixed ? 'F6' : 'F1',
    aim: '[가짜]',
    fake_mark: '[가짜:충분]',
    lesson: '[가짜] 시험 수업',
    subject: '과학',
    grade: '초5',
    activities: [],
    memo: ['[가짜] 메모'],
    photos: [1, 2, 3].map((n) => ({ n, kind: 'drawn', faces: 0, boxes: 0, truth: '[가짜]' })),
    ...(mixed ? { mixed: { names: ['김예시'], orgs: [], exaggeration: [] } } : {}),
  };
  writeFileSync(path.join(dir, 'fixtures.json'), JSON.stringify({ center_id: 'songdo', fixtures: [f] }));
  mkdirSync(path.join(dir, 'photos', f.id), { recursive: true });
  for (const n of [1, 2, 3]) writeFileSync(path.join(dir, 'photos', f.id, `p0${n}.webp`), WEBP);
  writeFileSync(path.join(dir, 'prices.json'), JSON.stringify({ source_url: 'https://example.invalid/pricing', read_at: '[가짜]', models: { [MODEL]: { input_per_m: 3, output_per_m: 15 } } }));
  if (ledger) writeFileSync(path.join(dir, 'live-ledger.json'), JSON.stringify(ledger));
  if (state) writeFileSync(path.join(dir, 'live-state.json'), JSON.stringify(state));
  return dir;
}

function fakeBackend({ tokens = { tokens_prompt: 1000, tokens_output: 100, tokens_thought: 100 }, draft } = {}) {
  const b = { invokes: 0, made: 0, nextRun: 1, nextPost: 1 };
  b.factory = async () => {
    b.made += 1;
    return {
      login: async () => true,
      limits: async () => ({ enabled: true }),
      upload: async () => `https://example.invalid/storage/v1/object/public/media/songdo/posts/2026/${crypto.randomUUID()}.webp`,
      fakeUrl: () => 'https://example.invalid/x.webp',
      findPost: async () => null,
      createPost: async () => b.nextPost++,
      savePost: async () => {},
      invoke: async () => {
        b.invokes += 1;
        return draft ?? { ok: true, kind: 'draft', run_id: b.nextRun++, title: 't', summary: 's', body: '[가짜] 본문', concept: null, parts: { steps: [] }, short: false };
      },
      run: async () => tokens,
    };
  };
  return b;
}

const LIVE_ENV = { WEIZ_TRIAL_LIVE: 'yes' };
const run = (dir, b, argv, env = LIVE_ENV) =>
  main(argv ?? ['--live', '--round', '1', '--fixtures', dir, '--prices', path.join(dir, 'prices.json')], {
    env,
    canonicalDir: dir,
    makeBackend: b.factory,
    fetchText: async () => `[가짜] ${MODEL}`,
    log: () => {},
  });

test('환경 값 없이 --live → 멈춤(백엔드를 만들지 않음)', async () => {
  const dir = setup();
  const b = fakeBackend();
  await assert.rejects(run(dir, b, undefined, {}), /WEIZ_TRIAL_LIVE=yes/);
  assert.deepEqual([b.made, b.invokes], [0, 0]);
});

test('누적 장부 41번이면 1번만 부르고 멈춤', async () => {
  const dir = setup({ ledger: { calls: 41, cost: 1, entries: [] }, state: { uploads: {}, posts: {}, done: {} } });
  const b = fakeBackend();
  const r = await run(dir, b);
  assert.equal(b.invokes, 1);
  assert.match(r.stopped, /42/);
  const ledger = JSON.parse(readFileSync(path.join(dir, 'live-ledger.json'), 'utf8'));
  assert.equal(ledger.calls, 42);
});

test('막이가 멈추라고 하면 부르지 않음(누적 비용 + 다음 한 번 상한 > 멈춤 값)', async () => {
  const dir = setup({ ledger: { calls: 3, cost: COST_STOP_USD - CALL_MAX_USD + 0.01, entries: [] }, state: { uploads: {}, posts: {}, done: {} } });
  const b = fakeBackend();
  const r = await run(dir, b);
  assert.equal(b.invokes, 0);
  assert.match(r.stopped, /5\.5/);
});

test('같은 판을 다시 돌려도 판 호출 수가 장부에서 이어짐(13번이면 1번만)', async () => {
  const entries = Array.from({ length: 13 }, () => ({ round: 1, cost: 0.01 }));
  const dir = setup({ ledger: { calls: 13, cost: 0.13, entries }, state: { uploads: {}, posts: {}, done: {} } });
  const b = fakeBackend();
  const r = await run(dir, b);
  assert.equal(b.invokes, 1);
  assert.match(r.stopped, /한 판 14번/);
});

test('live-state 는 있는데 장부가 없으면 멈춤 · 다른 묶음 폴더 · 가격 줄 없음도 멈춤', async () => {
  const dir = setup({ state: { uploads: {}, posts: {}, done: {} } });
  const b = fakeBackend();
  await assert.rejects(run(dir, b), /장부/);
  const dir2 = setup();
  await assert.rejects(
    main(['--live', '--round', '1', '--fixtures', dir2, '--prices', path.join(dir2, 'prices.json')], { env: LIVE_ENV, canonicalDir: dir, makeBackend: b.factory, log: () => {} }),
    /묶음 폴더/,
  );
  const dir3 = setup();
  writeFileSync(path.join(dir3, 'prices.json'), JSON.stringify({ source_url: 'https://example.invalid', models: {} }));
  await assert.rejects(run(dir3, b), /유효한 단가/);
  await assert.rejects(run(dir3, b, ['--live', '--round', '1', '--fixtures', dir3]), /유효한 단가/);
  assert.equal(b.invokes, 0);
});

test('토큰을 모르는 AI 호출은 보수적 한 번 값으로 세고 미확인으로 남김', async () => {
  const dir = setup({ ledger: { calls: 0, cost: 0, entries: [] } });
  const b = fakeBackend({ tokens: null });
  const r = await run(dir, b);
  assert.equal(b.invokes, 2);
  assert.equal(r.totals.unknownTokenCalls, 2);
  assert.ok(Math.abs(r.totals.totalCost - 2 * CALL_MAX_USD) < 1e-9);
  const md = readFileSync(path.join(r.runDir, 'summary.md'), 'utf8');
  assert.match(md, /토큰 미확인 2번/);
  const ledger = JSON.parse(readFileSync(path.join(dir, 'live-ledger.json'), 'utf8'));
  assert.equal(ledger.entries.filter((e) => e.tokens_unknown).length, 2);
});

test('가짜 판: F6 불합격 줄에 "예상된 실패" 표시, 장부 · 상태 파일을 쓰지 않음', async () => {
  const dir = setup({ mixed: true });
  const b = fakeBackend({ draft: { ok: false, reason: 'rejected', kind: 'draft', run_id: 1, draft: { title: 't', summary: 's', body: '김예시', parts: { steps: [] } }, hits: [{ rule: 'person_name', level: 'block' }] } });
  const r = await run(dir, b, ['--fixtures', dir], {});
  assert.equal(r.rows.length, 2);
  for (const row of r.rows) assert.match(row.judge.notes[0], /예상된 실패/);
  assert.match(readFileSync(path.join(r.runDir, 'summary.md'), 'utf8'), /예상된 실패/);
  assert.equal(existsSync(path.join(dir, 'live-ledger.json')), false);
});

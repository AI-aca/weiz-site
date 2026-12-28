/**
 * trial.mjs 연결 시험: main 을 가짜 백엔드로 불러 실제 판 관문 · 막이 · 장부 이어 세기 · 토큰 미확인 비용 · 가짜 판 F6 표시 ·
 * 끊긴 뒤 다시 돌리기(장부 예약 줄 · 새 임시 글 · 요약 합침)를 지킨다.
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

test('결과 파일: 실패한 부르기도 2순위를 불렀으면(시험 스위치 표시) 그 모델 · 표시를 적는다', async () => {
  const dir = setup({ ledger: { calls: 0, cost: 0, entries: [] } });
  const fallback = { model: 'gemini-helium', from_error: 'trial_skip_primary' };
  const b = fakeBackend({ draft: { ok: false, reason: 'error', code: 'trial_skip_primary', run_id: 1, fallback } });
  const r = await run(dir, b);
  const c = r.rows[0].calls[0];
  assert.deepEqual([c.run.model, c.run.fallback], ['gemini-helium', fallback], JSON.stringify(c.run));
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

test('끊긴 뒤 다시 돌리기(1판 F5-2 · 장부 빠짐 · summary 덮어씀): 예약 줄은 ai_runs 로 채움 · 끝나지 않은 번은 새 임시 글 · 요약은 앞선 번과 합침', async () => {
  const dir = setup({ ledger: { calls: 0, cost: 0, entries: [] } });
  const runsByPost = new Map();
  let nextRun = 1;
  let nextPost = 1;
  const created = [];
  const sentPosts = [];
  const backend = (killOn) => async () => {
    let n = 0;
    return {
      login: async () => true,
      limits: async () => ({ enabled: true }),
      upload: async () => `https://example.invalid/storage/v1/object/public/media/songdo/posts/2026/${crypto.randomUUID()}.webp`,
      fakeUrl: () => 'https://example.invalid/x.webp',
      findPost: async () => ({ id: 1 }),
      createPost: async () => {
        created.push(nextPost);
        return nextPost++;
      },
      savePost: async () => {},
      invoke: async (body) => {
        n += 1;
        sentPosts.push(body.post_id);
        // 서버는 기록을 남겼는데(ai_runs) 도구가 응답을 받기 전에 끊김
        const id = nextRun++;
        runsByPost.set(body.post_id, [...(runsByPost.get(body.post_id) ?? []), { id, tokens_prompt: 1000, tokens_output: 100, tokens_thought: 100 }]);
        if (n === killOn) throw new Error('끊김');
        return { ok: true, kind: 'draft', run_id: id, title: 't', summary: 's', body: '가'.repeat(560), concept: null, parts: { steps: [{ photos: [1] }, { photos: [2] }, { photos: [3] }] }, short: false };
      },
      run: async () => ({ tokens_prompt: 1000, tokens_output: 100, tokens_thought: 100 }),
      runsForPost: async (postId) => runsByPost.get(postId) ?? [],
    };
  };
  const argv = ['--live', '--round', '2', '--fixtures', dir, '--prices', path.join(dir, 'prices.json')];
  const opts = (killOn) => ({ env: LIVE_ENV, canonicalDir: dir, makeBackend: backend(killOn), fetchText: async () => `[가짜] ${MODEL}`, log: () => {} });

  // 1번째 실행: F1-1 은 끝, F1-2 는 부르는 중 끊김 → 장부에 예약 줄이 남는다(빠지지 않음)
  const r1 = await main(argv, opts(2));
  assert.equal(r1.failed, true);
  let ledger = JSON.parse(readFileSync(path.join(dir, 'live-ledger.json'), 'utf8'));
  assert.deepEqual(ledger.entries.map((e) => [e.key, e.status]), [['F1-1', 'done'], ['F1-2', 'pending']]);
  assert.equal(ledger.calls, 2);
  assert.ok(Math.abs(ledger.cost - (ledger.entries[0].cost + CALL_MAX_USD)) < 1e-12, '예약 줄은 $0.35 로 센다');
  const state1 = JSON.parse(readFileSync(path.join(dir, 'live-state.json'), 'utf8'));
  const oldPost = state1.posts['2:F1-2'];
  assert.ok(oldPost && !state1.done['2:F1-2']);
  let summary = JSON.parse(readFileSync(path.join(r1.runDir, 'summary.json'), 'utf8'));
  assert.deepEqual(summary.rows.map((r) => r.key), ['F1-1']);

  // 2번째 실행: 예약 줄을 그 글의 ai_runs 로 채우고, F1-2 는 새 임시 글로 다시
  const r2 = await main(argv, opts(0));
  assert.equal(r2.failed, false);
  ledger = JSON.parse(readFileSync(path.join(dir, 'live-ledger.json'), 'utf8'));
  assert.deepEqual(ledger.entries.map((e) => [e.key, e.status, e.run_id]), [['F1-1', 'done', 1], ['F1-2', 'done', 2], ['F1-2', 'done', 3]]);
  assert.equal(ledger.entries[1].recovered, true);
  assert.equal(ledger.calls, 3);
  const state2 = JSON.parse(readFileSync(path.join(dir, 'live-state.json'), 'utf8'));
  assert.notEqual(state2.posts['2:F1-2'], oldPost, '끝나지 않은 번은 앞의 글을 다시 쓰지 않는다');
  assert.deepEqual(state2.abandoned['2:F1-2'], [oldPost]);
  assert.equal(sentPosts.at(-1), state2.posts['2:F1-2']);
  assert.equal(state2.done['2:F1-2'], true);
  // 요약은 앞선 번(F1-1)의 줄과 합친다 — 호출 수 · 비용은 장부(이 판 3번)
  summary = JSON.parse(readFileSync(path.join(r2.runDir, 'summary.json'), 'utf8'));
  assert.deepEqual(summary.rows.map((r) => r.key), ['F1-1', 'F1-2']);
  assert.equal(summary.totals.roundCalls, 3);
  assert.equal(summary.runs.length, 2);
  assert.deepEqual(summary.totals.tokens, { prompt: 2000, output: 200, thought: 200 });
  const md = readFileSync(path.join(r2.runDir, 'summary.md'), 'utf8');
  assert.ok(md.includes('| F1-1 |') && md.includes('| F1-2 |') && md.includes('이어 돌림 2번'), md);
});

test('답 걸음에서 입력 이름 물음(name_confirm)이 오면 묶음으로 한 번 답하고 이어 감(앞선 답과 합침)', async () => {
  const dir = setup({ mixed: true });
  const fx = JSON.parse(readFileSync(path.join(dir, 'fixtures.json'), 'utf8'));
  fx.fixtures[0].answer_runs = ['answer', 'answer'];
  writeFileSync(path.join(dir, 'fixtures.json'), JSON.stringify(fx));
  const bodies = [];
  let nextRun = 1;
  const factory = async () => ({
    login: async () => true,
    limits: async () => ({ enabled: true }),
    upload: async () => `https://example.invalid/storage/v1/object/public/media/songdo/posts/2026/${crypto.randomUUID()}.webp`,
    fakeUrl: () => 'https://example.invalid/x.webp',
    findPost: async () => null,
    createPost: async () => 1,
    savePost: async () => {},
    invoke: async (body) => {
      bodies.push(body);
      if (body.step === 'first') return { ok: true, kind: 'questions', run_id: nextRun++, facts: [], questions: [{ id: 'q1', text: '[가짜] 무엇을 했나요?' }] };
      if (!body.name_answers) return { ok: false, reason: 'confirm', code: 'name_confirm', run_id: null, suspects: [{ text: '예시' }, { text: '막대' }] };
      return { ok: true, kind: 'draft', run_id: nextRun++, title: 't', summary: 's', body: '[가짜] 본문', concept: null, parts: { steps: [] }, short: false };
    },
    run: async () => ({ tokens_prompt: 1000, tokens_output: 100, tokens_thought: 100 }),
  });
  await main(['--fixtures', dir], { env: {}, canonicalDir: dir, makeBackend: factory, fetchText: async () => `[가짜] ${MODEL}`, log: () => {} });
  // 번마다 first → answers(이름 물음) → answers(이름 답) 3번, 두 번 = 6번
  assert.deepEqual(bodies.map((b) => [b.step, !!b.name_answers]), [
    ['first', false], ['answers', false], ['answers', true],
    ['first', false], ['answers', false], ['answers', true],
  ]);
  assert.deepEqual(bodies[2].name_answers, { names: ['예시'], not_names: ['막대'] });
  assert.deepEqual(bodies[2].data.answers, bodies[1].data.answers);
});

test('서버 내부 오류(internal · run_id null)도 장부에 1번 · 토큰 미확인($0.35)으로 남는다', async () => {
  const dir = setup();
  const b = fakeBackend({ draft: { ok: false, reason: 'error', code: 'internal', message: 'x', run_id: null, tries_left: null, masked: null } });
  await run(dir, b);
  const ledger = JSON.parse(readFileSync(path.join(dir, 'live-ledger.json'), 'utf8'));
  assert.equal(ledger.entries.length, b.invokes);
  assert.ok(b.invokes >= 1);
  assert.ok(ledger.entries.every((e) => e.status === 'unknown' && e.cost === CALL_MAX_USD && e.tokens_unknown === true));
});

/**
 * trial.mjs 연결 시험: 가짜 판 4건 끝까지(서버 흐름 handler.ts 그대로 · 가짜 응답) · 5번째 호출 막이 · 되묻기 뒤 두 번째 호출 막이 ·
 * 실제 판 관문(환경 값 · 폴더 · 가격) · 누적 장부 이어 세기 · 끊긴 예약 줄 되살리기.
 * 네트워크 · 운영 DB · 실제 AI 없음(실제 판 시험도 백엔드 · 가격 문서 읽기를 가짜로 넣는다). 임시 폴더만 쓴다.
 * 실행: node --test scripts/ai-trial/trial.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MODEL } from '../../supabase/functions/ai-write/config.ts';
import { localBackend } from './backend-local.mjs';
import { FIXTURES } from './fixtures.mjs';
import { CALL_MAX_USD } from './lib.mjs';
import { LOCK_NAME, main } from './trial.mjs';

const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 6, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0]);
/** 시험 사진(WEBP)의 고정 목록 — 실제 판 시험은 이 목록으로 사진 막이를 지난다 */
const WEBP_SUMS = Object.fromEntries(['N1', 'N2', 'M1', 'M2'].map((id) => [id, createHash('sha256').update(WEBP).digest('hex')]));
const quiet = () => {};

function tmp({ photos = true, ledger, state } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ai-trial-'));
  if (photos) {
    mkdirSync(path.join(dir, 'photos'), { recursive: true });
    for (const id of ['N1', 'N2', 'M1', 'M2']) writeFileSync(path.join(dir, 'photos', `${id}.webp`), WEBP);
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

/** 12-21 판 4건(따로 --only 를 주지 않은 시험은 이 판) */
const OLD_ONLY = ['--only', 'E1,E2,N1,N2'];
/** 12-22 판 6건 */
const NEW_ONLY = ['--only', 'G1,G2,M1,M2,N1,N2'];
const withOnly = (extra) => (extra.includes('--only') ? extra : [...OLD_ONLY, ...extra]);
const fake = (dir, box, extra = [], deps = {}) => main(['--dir', dir, ...withOnly(extra)], { canonicalDir: dir, makeBackend: box.factory, log: quiet, ...deps });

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
  const r = await fake(dir, box, ['--only', 'E1,E2,N1,N2,E3'], { fixtures: five });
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
  main(['--live', '--dir', dir, '--prices', path.join(dir, 'prices.json'), ...withOnly(extra)], { env, canonicalDir: dir, makeBackend: b.factory, fetchText: async () => `[가짜] ${MODEL}`, log: quiet, photoSha256: WEBP_SUMS });

test('실제 판 관문: 환경 값 없이 --live · 다른 폴더 · 가격 줄 없음 → 멈춤(백엔드를 만들지 않음)', async () => {
  const dir = tmp();
  const b = liveFake();
  await assert.rejects(live(dir, b, {}), /WEIZ_TRIAL_LIVE=yes/);
  await assert.rejects(main(['--live', '--dir', tmp(), '--prices', path.join(dir, 'prices.json'), ...OLD_ONLY], { env: LIVE_ENV, canonicalDir: dir, makeBackend: b.factory, log: quiet }), /묶음 폴더/);
  writeFileSync(path.join(dir, 'prices.json'), JSON.stringify({ source_url: 'x', models: {} }));
  await assert.rejects(live(dir, b), /유효한 단가 줄/);
  await assert.rejects(live(dir, b, LIVE_ENV, ['--allow-missing-photos']), /allow-missing-photos/);
  assert.deepEqual([b.made, b.invokes], [0, 0]);
});

test('결과 파일: 답한 모델 · 넘어간 표시(시험 스위치) — 실패한 부르기도 2순위 모델로 적는다', async () => {
  const fallback = { model: 'gemini-helium', from_error: 'trial_skip_primary' };
  for (const draft of [
    { ok: true, run_id: 1, title: 't', summary: 's', body: '[가짜] 본문', model: 'gemini-helium', fallback },
    { ok: false, reason: 'error', code: 'trial_skip_primary', run_id: 1, fallback },
  ]) {
    const r = await live(tmp(), liveFake({ draft }), LIVE_ENV, ['--only', 'E1']);
    const [c] = JSON.parse(readFileSync(path.join(r.runDir, 'E1.json'), 'utf8')).calls;
    assert.deepEqual([c.run.model, c.run.fallback], ['gemini-helium', fallback], JSON.stringify(c.run));
  }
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

test('소식지(L1 · L2): 첫 걸음 물음 뒤 답 걸음(answers)까지 부른다 — 한 건 2번, 한 판 상한은 소식지 2번씩 센다', async () => {
  const dir = tmp();
  const box = local();
  const r = await fake(dir, box, ['--only', 'L2,L1', '--max-calls', '4', '--total-max', '4']);
  assert.equal(r.stopped, null);
  assert.deepEqual(r.limits.round, 4, '고른 2건 × 2번');
  const l2 = r.rows.find((x) => x.key === 'L2');
  assert.equal(l2.aiCalls, 2, '물음(호출 1) → 답 걸음(호출 2)');
  assert.equal(l2.outcome, '통과');
  const saved = JSON.parse(readFileSync(path.join(r.runDir, 'L2.json'), 'utf8'));
  assert.equal(saved.calls[1].sent.step, 'answers');
  assert.ok(saved.calls[1].sent.data.answers.length >= 1 && saved.calls[1].sent.data.answers.every((a) => a.answer === null), '묶음 답이 없으면 건너뜀(null)');
  assert.ok(saved.questions.length >= 1);
  const l1 = r.rows.find((x) => x.key === 'L1');
  assert.equal(l1.aiCalls, 1, '물음 없이 글이 오면 한 번');
  assert.equal(r.totals.roundCalls, 3, 'AI 호출은 L2 두 번 + L1 한 번(이름 물음 다시 보내기는 세지 않음)');
  assert.ok(box.b.post(l2.postId).body.length > 0);
});

test('소식지 답 걸음도 한 판 상한 안에서만: --max-calls 1 이면 L2 는 물음만 받고 답 걸음은 부르지 않는다', async () => {
  const dir = tmp();
  const box = local();
  const r = await fake(dir, box, ['--only', 'L2', '--max-calls', '1', '--total-max', '4']);
  assert.equal(box.b.counter.invokes, 1);
  assert.match(r.stopped ?? '', /한 판 1번/);
});

// ── 12-22 판: 일반 공지 · 센터 이모저모 · 학습노트 다시 보기 6건, 새 인자(--max-calls · --total-max · --cost-stop · --ledger) ──

test('12-22 가짜 판: 6건(G1 · G2 · M1 · M2 · N1 · N2) --only 차례대로 끝까지 — 모두 통과, 서버 6번, 글 꼴은 관리자 화면과 같게', async () => {
  const dir = tmp();
  const box = local();
  const r = await fake(dir, box, [...NEW_ONLY, '--max-calls', '6', '--total-max', '6']);
  assert.equal(r.stopped, null);
  assert.deepEqual(r.rows.map((x) => [x.key, x.outcome, x.aiCalls]), [
    ['G1', '통과', 1],
    ['G2', '통과', 1],
    ['M1', '통과', 1],
    ['M2', '통과', 1],
    ['N1', '통과', 1],
    ['N2', '통과', 1],
  ]);
  assert.equal(box.b.counter.invokes, 6);
  assert.deepEqual(r.limits, { round: 6, total: 6, cost: 1.5 });
  for (const row of r.rows) {
    const p = box.b.post(row.postId);
    assert.equal(p.status, 'draft');
    assert.ok(p.body.length > 0 && p.title.startsWith('[시험] '));
    if (row.template === 'general_notice') assert.deepEqual([p.type, p.template, p.category], ['notice', 'general_notice', '일반 공지']);
    if (row.template === 'center_misc') {
      // 이모저모는 틀 없는 글 · 분류 "센터 이모저모"(서버 post_mismatch 를 피하는 꼴) · 대표 사진
      assert.deepEqual([p.type, p.template, p.category], ['story', null, '센터 이모저모']);
      assert.equal(p.cover_url, row.photos[0].url);
    }
  }
  const s = JSON.parse(readFileSync(path.join(r.runDir, 'summary.json'), 'utf8'));
  assert.deepEqual(s.only, ['G1', 'G2', 'M1', 'M2', 'N1', 'N2']);
  assert.match(readFileSync(path.join(r.runDir, 'summary.md'), 'utf8'), /한 판 6 · 한 건 1\(소식지 2\) · 누적 6/);
});

test('한 판 상한 = min(고른 건 수, --max-calls): 인자 없으면 6건 중 4번 · --max-calls 3 이면 3번 · 2건 고르고 --max-calls 6 이면 상한 2', async () => {
  const a = local();
  const r1 = await fake(tmp(), a, NEW_ONLY);
  assert.deepEqual([a.b.counter.invokes, r1.limits.round], [4, 4]);
  assert.match(r1.stopped, /한 판 4번/);
  assert.deepEqual(r1.rows.map((x) => x.key), ['G1', 'G2', 'M1', 'M2']);
  const b = local();
  const r2 = await fake(tmp(), b, [...NEW_ONLY, '--max-calls', '3', '--total-max', '6']);
  assert.deepEqual([b.b.counter.invokes, r2.limits.round], [3, 3]);
  assert.match(r2.stopped, /한 판 3번/);
  const c = local();
  const r3 = await fake(tmp(), c, ['--only', 'G1,G2', '--max-calls', '6', '--total-max', '6']);
  assert.deepEqual([c.b.counter.invokes, r3.limits.round, r3.stopped], [2, 2, null]);
});

test('실제 판 --ledger: 판 이름별 장부 · 상태 · 결과 폴더 — 12-21 장부(이미 4번)와 섞이지 않고 6번, 다시 돌리면 끝난 건은 건너뜀', async () => {
  const old = [1, 2, 3, 4].map((n) => ({ round: 1, key: ['E1', 'E2', 'N1', 'N2'][n - 1], label: '호출 1', post_id: n, run_id: n, status: 'done', tokens: { prompt: 1, output: 1, thought: 0 }, tokens_unknown: false, cost: 0.01 }));
  const dir = tmp({ ledger: { calls: 4, cost: 0.04, entries: old }, state: { uploads: {}, posts: { '1:N1': 3, '1:N2': 4 }, events: {}, done: { '1:N1': true, '1:N2': true } } });
  const before = readFileSync(path.join(dir, 'live-ledger.json'), 'utf8');
  const b = liveFake();
  const args = [...NEW_ONLY, '--ledger', 't1222', '--max-calls', '6', '--total-max', '6'];
  const r = await live(dir, b, LIVE_ENV, args);
  assert.equal(r.stopped, null);
  assert.equal(b.invokes, 6, '앞 판 상태의 N1 · N2 done 을 보지 않는다');
  const ledger = JSON.parse(readFileSync(path.join(dir, 'ledger-t1222.json'), 'utf8'));
  assert.deepEqual([ledger.calls, ledger.entries.map((e) => e.key)], [6, ['G1', 'G2', 'M1', 'M2', 'N1', 'N2']]);
  assert.equal(readFileSync(path.join(dir, 'live-ledger.json'), 'utf8'), before, '12-21 장부는 그대로');
  assert.equal(Object.keys(JSON.parse(readFileSync(path.join(dir, 'state-t1222.json'), 'utf8')).done).length, 6);
  assert.ok(existsSync(path.join(dir, 'runs', 'live-t1222', 'summary.md')));
  assert.equal(existsSync(path.join(dir, 'runs', 'live')), false, '12-21 판 결과 폴더(runs/live)에 쓰지 않음');
  await live(dir, b, LIVE_ENV, args);
  assert.equal(b.invokes, 6, '다시 돌려도 더 부르지 않음');
  // --ledger 없이(12-21 장부 4번) 같은 6건을 부르면 하나도 부르지 않는다
  const r3 = await live(dir, b, LIVE_ENV, [...NEW_ONLY, '--max-calls', '6']);
  assert.equal(b.invokes, 6);
  assert.match(r3.stopped, /누적 AI 호출 4번 — 누적 4번 상한/);
});

test('--total-max: 장부 4번에 누적 상한 5면 1번만 · 인자 없으면(기본 4) 하나도 부르지 않는다', async () => {
  const entries = [1, 2, 3, 4].map((n) => ({ round: 1, key: `X${n}`, label: '호출 1', post_id: n, run_id: n, status: 'done', tokens: { prompt: 1, output: 1, thought: 0 }, tokens_unknown: false, cost: 0.01 }));
  const dir = tmp();
  writeFileSync(path.join(dir, 'ledger-t.json'), JSON.stringify({ calls: 4, cost: 0.04, entries }));
  const b = liveFake();
  const r0 = await live(dir, b, LIVE_ENV, [...NEW_ONLY, '--ledger', 't', '--max-calls', '6']);
  assert.equal(b.invokes, 0);
  assert.match(r0.stopped, /누적 4번 상한/);
  const r = await live(dir, b, LIVE_ENV, [...NEW_ONLY, '--ledger', 't', '--max-calls', '6', '--total-max', '5']);
  assert.equal(b.invokes, 1);
  assert.match(r.stopped, /누적 AI 호출 5번 — 누적 5번 상한/);
});

test('--cost-stop: 장부 어림 $1.2 면 기본($1.5)은 하나도 안 부르고, $2 면 부른다', async () => {
  const dir = tmp();
  writeFileSync(path.join(dir, 'ledger-c.json'), JSON.stringify({ calls: 0, cost: 1.2, entries: [] }));
  const b = liveFake();
  const r0 = await live(dir, b, LIVE_ENV, ['--only', 'G1,G2', '--ledger', 'c']);
  assert.equal(b.invokes, 0);
  assert.match(r0.stopped, /> \$1\.5 — 멈춤/);
  const r = await live(dir, b, LIVE_ENV, ['--only', 'G1,G2', '--ledger', 'c', '--cost-stop', '2']);
  assert.deepEqual([b.invokes, r.stopped, r.limits.cost], [2, null, 2]);
});

test('사진 막이(채점 #320 −1): 실제 판은 올릴 사진이 고정 목록(sha256)과 같아야 한다 — 목록에 없거나 바뀐 사진이면 백엔드를 만들기 전에 멈춤', async () => {
  const dir = tmp();
  const b = liveFake();
  const run = (deps) =>
    main(['--live', '--dir', dir, '--prices', path.join(dir, 'prices.json'), ...NEW_ONLY, '--ledger', 'pm'], { env: LIVE_ENV, canonicalDir: dir, makeBackend: b.factory, fetchText: async () => MODEL, log: quiet, ...deps });
  // 기본 목록(저장소 — 그린 사진의 값): 시험 사진(WEBP)은 목록과 다르다
  await assert.rejects(run({}), /사진 막이: (N1|N2|M1|M2)\.webp/);
  // 목록은 맞는데 M1 파일이 바뀜(사람 사진으로 바꿔 넣은 경우)
  writeFileSync(path.join(dir, 'photos', 'M1.webp'), new Uint8Array([...WEBP, 1]));
  await assert.rejects(run({ photoSha256: WEBP_SUMS }), /사진 막이: M1\.webp/);
  assert.equal(b.made, 0, '백엔드(로그인 · 올리기)를 만들지 않았다');
  assert.equal(b.invokes, 0);
});

test('새 인자 관문: 실제 판 --only 없음 · --ledger 없이 누적 · 비용 값 바꿈 · 잘못된 값 → 멈춤(백엔드를 만들지 않음)', async () => {
  const dir = tmp();
  const b = liveFake();
  const raw = (extra, env = LIVE_ENV) => main(['--live', '--dir', dir, '--prices', path.join(dir, 'prices.json'), ...extra], { env, canonicalDir: dir, makeBackend: b.factory, fetchText: async () => MODEL, log: quiet, photoSha256: WEBP_SUMS });
  await assert.rejects(raw([]), /--only/);
  await assert.rejects(raw([...NEW_ONLY, '--total-max', '6']), /--ledger 이름도/);
  await assert.rejects(raw([...NEW_ONLY, '--cost-stop', '2']), /--ledger 이름도/);
  await assert.rejects(raw([...NEW_ONLY, '--ledger', 'A/../x']), /영문 소문자/);
  await assert.rejects(raw([...NEW_ONLY, '--ledger', 'ok', '--max-calls', '13']), /1~12 정수/);
  await assert.rejects(raw([...NEW_ONLY, '--ledger', 'ok', '--total-max', '0']), /1~12 정수/);
  await assert.rejects(raw([...NEW_ONLY, '--ledger', 'ok', '--cost-stop', '9']), /0 초과 5 이하/);
  await assert.rejects(raw(['--only', 'G1,X9', '--ledger', 'ok']), /없는 건: X9/);
  await assert.rejects(raw([...NEW_ONLY, '--ledger']), /뒤에 값이 없습니다/);
  assert.deepEqual([b.made, b.invokes], [0, 0]);
});

test('가짜 판: 이모저모 사진이 없으면 부르지 않고 목록을 낸다', async () => {
  const dir = tmp({ photos: false });
  const box = local();
  const r = await fake(dir, box, ['--only', 'G1,M1,M2']);
  assert.deepEqual(r.missing, ['M1', 'M2']);
  assert.equal(box.b, null);
});

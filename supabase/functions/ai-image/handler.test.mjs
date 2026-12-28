/**
 * ai-image 흐름 시험: 권한(원장님만) · 동작 방식(off/fake/live, 'real' 은 off) · 상한(하루 ai_limits image_* · 글 1건당 3번) ·
 * 품질 거절(사람 · 글자 · 로고 · 네이비 가장자리 · 비율) · 기록 보안(그림 base64 가 기록 · 서버 기록에 없음, 19,000바이트 안, mode fake/live).
 * 로그인 · DB · 기록 함수 · 제미나이는 모두 가짜(deps). 네트워크 · 키 없음. 실행: node --test supabase/functions/ai-image/*.test.mjs
 */
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { CHECK_MODEL, MAX_PER_POST, MODEL, PROMPT_VERSION, PURPOSE, RUN_TEMPLATE } from './config.ts';
import { FAKE_IMAGE_PNG } from './fake.ts';
import { beginFailure, bodyTooLargeResult, handle, INACTIVE_ADMIN_MESSAGE, LOG_MAX_BYTES, logBytes, NOT_OWN_CENTER_MESSAGE, OWNER_ONLY_MESSAGE, POST_LIMIT_MESSAGE } from './handler.ts';

const OWNER = 'u-owner';
const ADMINS = {
  [OWNER]: { role: 'owner', center_id: null, is_active: true },
  'u-songdo': { role: 'manager', center_id: 'songdo', is_active: true },
  // 더 맡은 센터(묶음 MC admin_centers): 대표 센터 송도 + 청라
  'u-multi': { role: 'manager', center_id: 'songdo', is_active: true, extra_center_ids: ['cheongna'] },
  'u-viewer': { role: 'viewer', center_id: 'songdo' },
  'u-off-owner': { role: 'owner', center_id: null, is_active: false },
};
const CENTERS = { songdo: '송도센터', cheongna: '청라센터' };
const POSTS = { 7: { center_id: 'songdo' }, 8: { center_id: 'cheongna' }, 9: { center_id: null } };
const NOW = Date.UTC(2026, 11, 12, 3, 0);

function world(over = {}) {
  const w = { begins: [], finishes: [], fetches: [], logs: [], runs: { 7: 0, 8: 0, 9: 0, ...(over.runs ?? {}) }, beginReply: { data: { run_id: 61, tries_left: null }, error: null }, finishReply: { error: null }, ...over };
  w.deps = {
    env: over.env ?? { AI_IMAGE_MODE: 'fake' },
    userId: async (h) => ({ 'Bearer t-owner': OWNER, 'Bearer t-songdo': 'u-songdo', 'Bearer t-multi': 'u-multi', 'Bearer t-viewer': 'u-viewer', 'Bearer t-off-owner': 'u-off-owner' })[h] ?? null,
    admin: async (id) => ADMINS[id] ?? null,
    centerName: async (c) => CENTERS[c] ?? null,
    post: async (p) => POSTS[p] ?? null,
    postImageRuns: async (p) => {
      if (over.countFails) throw new Error('db');
      return w.runs[p] ?? 0;
    },
    begin: async (args) => {
      w.begins.push(args);
      if (!w.beginReply.error && args.p_post_id !== null) w.runs[args.p_post_id] = (w.runs[args.p_post_id] ?? 0) + 1;
      return w.beginReply;
    },
    finish: async (args) => {
      w.finishes.push(args);
      return w.finishReply;
    },
    fetch: async (url, init) => {
      w.fetches.push({ url, init });
      return w.live(url, init);
    },
    now: () => NOW,
    sleep: async () => {},
    log: (code) => w.logs.push(code),
  };
  return w;
}

const run = (w, body = { center_id: 'songdo', post_id: 7, template: 'class_open', theme_hint: '[가짜] 겨울 수학 반' }, auth = 'Bearer t-owner') => handle('POST', auth, async () => body, w.deps);

test('권한: 비로그인 401 · 관리자 아님 거절 — 기록 · AI 호출 0', async () => {
  const w = world();
  assert.equal((await run(w, undefined, '')).status, 401);
  assert.equal((await run(w, undefined, 'Bearer nobody')).body.code, 'bad_token');
  // 옛 서버 응답(owner_only)을 화면이 읽을 수 있게 글은 남긴다(설치 전 · 뒤 섞일 때)
  assert.equal(OWNER_ONLY_MESSAGE, 'AI 대표 이미지 만들기는 총괄 관리자만 쓸 수 있습니다.', '옛 역할 이름(Item 131)');
  assert.equal((await run(w, undefined, 'Bearer t-viewer')).body.code, 'not_admin');
  assert.equal((await handle('GET', 'Bearer t-owner', async () => ({}), w.deps)).status, 405);
  assert.equal(w.begins.length + w.finishes.length + w.fetches.length, 0);
});

// 원장님 결정 2026-12-21: 센터 관리자도 자기 센터 글에서(하루 상한 · 글 1건당 3번 그대로) — 남의 센터 글 · 통합 글은 막음
test('권한: 센터 관리자는 자기 센터 글만 — 맡은 센터(대표 · 더 맡은)는 만들고 기록 역할 manager · 센터 그대로, 남의 센터 · 통합 · 글 센터가 다른 요청은 기록 · AI 호출 0', async () => {
  const w = world();
  const own = await run(w, { center_id: 'songdo', post_id: 7, template: 'class_open', theme_hint: '[가짜] 겨울 수학 반' }, 'Bearer t-songdo');
  assert.equal(own.body.ok, true, JSON.stringify(own.body));
  assert.equal(w.begins.length, 1);
  assert.deepEqual([w.begins[0].p_user_role, w.begins[0].p_center_id, w.begins[0].p_post_id], ['manager', 'songdo', 7], '하루 상한은 DB 가 사람 · 센터 · 전체로 센다');
  const extra = await run(w, { center_id: 'cheongna', post_id: 8, template: 'general_notice', theme_hint: '[가짜] 겨울 안내' }, 'Bearer t-multi');
  assert.equal(extra.body.ok, true, '더 맡은 센터');
  const n = w.begins.length;
  for (const [body, why] of [
    [{ center_id: 'cheongna', post_id: 8, template: 'general_notice', theme_hint: '[가짜] 안내' }, '남의 센터 글'],
    [{ center_id: null, post_id: 9, template: 'general_notice', theme_hint: '[가짜] 안내' }, '통합 글'],
    [{ center_id: null, post_id: null, template: 'general_notice', theme_hint: '[가짜] 안내' }, '저장 전 통합 글'],
  ]) {
    const r = await run(w, body, 'Bearer t-songdo');
    assert.deepEqual([r.body.ok, r.body.reason, r.body.code, r.body.message], [false, 'error', 'not_own_center', NOT_OWN_CENTER_MESSAGE], why);
  }
  // 자기 센터라고 보냈지만 글은 다른 센터: 글 확인에서 막힘
  assert.equal((await run(w, { center_id: 'songdo', post_id: 8, template: 'general_notice', theme_hint: '[가짜] 안내' }, 'Bearer t-songdo')).body.code, 'post_mismatch');
  assert.equal(w.begins.length, n, '막힌 요청은 기록 시작 0');
  assert.equal(NOT_OWN_CENTER_MESSAGE, '자기 센터 글에서만 AI 대표 이미지를 만들 수 있습니다.');
  // 하루 상한에 닿음: 총괄과 같은 reason · 글
  const lim = world({ beginReply: { data: null, error: { code: 'P0001', message: 'ai_limit_center' } } });
  const l = await run(lim, undefined, 'Bearer t-songdo');
  assert.deepEqual([l.body.reason, l.body.code], ['limit_ours', 'ai_limit_center']);
});

test('권한: 비활성 총괄(admins.is_active false — 묶음 GA)은 403 — 글 횟수 읽기 · 기록 · AI 호출 0(0초 차단)', async () => {
  const w = world();
  const r = await run(w, undefined, 'Bearer t-off-owner');
  assert.deepEqual([r.status, r.body.ok, r.body.reason, r.body.code, r.body.message], [403, false, 'error', 'inactive_admin', INACTIVE_ADMIN_MESSAGE]);
  assert.equal(w.begins.length + w.finishes.length + w.fetches.length, 0);
  assert.equal((await run(w)).body.ok, true, '활성 총괄은 그대로');
});

test('index.ts: admins 자기 줄을 읽을 때 is_active 도 읽는다(비활성 403 판정의 재료)', () => {
  const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  assert.match(src, /from\('admins'\)\.select\('role,center_id,is_active'\)/);
});

test('동작 방식: 값 없음 · 오타 · real → off(mode_off), live + 키 없음 → no_key, 모두 기록 0', async () => {
  for (const env of [{}, { AI_IMAGE_MODE: 'fakee' }, { AI_IMAGE_MODE: 'real' }, { AI_IMAGE_MODE: 'REAL' }]) {
    const w = world({ env });
    const r = await run(w);
    assert.equal(r.body.reason, 'off', JSON.stringify(env));
    assert.equal(r.body.code, 'mode_off');
    assert.equal(w.begins.length, 0);
  }
  const w = world({ env: { AI_IMAGE_MODE: 'live', GEMINI_API_KEY: ' ' } });
  assert.equal((await run(w)).body.code, 'no_key');
  assert.equal(w.begins.length, 0);
});

test('fake 통과: 그림 base64 + mime 반환 · 기록 시작 인자(purpose image · 모델 · mode fake) · 마침 passed · 그림은 기록에 없음', async () => {
  const w = world();
  const r = await run(w);
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(r.body.mode, 'fake');
  assert.equal(r.body.image.mime, 'image/png');
  assert.equal(r.body.image.data, FAKE_IMAGE_PNG);
  assert.deepEqual([r.body.image.width, r.body.image.height], [48, 32]);
  assert.equal(r.body.tries_left, MAX_PER_POST - 1);
  assert.equal(r.body.theme, 'math');
  assert.equal(r.body.checks.passed, true);
  const b = w.begins[0];
  assert.equal(b.p_purpose, PURPOSE);
  assert.equal(b.p_purpose, 'image');
  assert.equal(b.p_model, MODEL);
  assert.equal(b.p_template, RUN_TEMPLATE);
  assert.equal(b.p_prompt_version, PROMPT_VERSION);
  assert.equal(b.p_mode, 'fake');
  assert.equal(b.p_post_id, 7);
  assert.equal(b.p_input_masked.theme, 'math');
  assert.equal(b.p_input_masked.check_model, CHECK_MODEL);
  assert.ok(!JSON.stringify(b).includes('겨울'), '힌트 글자가 기록에 남음');
  const f = w.finishes[0];
  assert.equal(f.p_outcome, 'passed');
  assert.equal(f.p_run_id, 61);
  assert.deepEqual(f.p_output_masked, { mime: 'image/png', width: 48, height: 32, bytes: 222 });
  for (const v of [...w.begins, ...w.finishes, w.logs]) {
    const s = JSON.stringify(v);
    assert.ok(!s.includes(FAKE_IMAGE_PNG.slice(0, 40)), '그림 base64 가 기록에 들어감');
    assert.ok(logBytes(v) <= LOG_MAX_BYTES, `기록 크기 ${logBytes(v)}`);
  }
  assert.equal(w.fetches.length, 0, 'fake 는 deps.fetch 를 부르지 않는다');
});

test('상한: 글 1건당 3번 — 세 번째에 tries_left 0, 네 번째는 limit_post(기록 시작 · AI 호출 없음)', async () => {
  const w = world();
  const lefts = [];
  for (let i = 0; i < 3; i++) lefts.push((await run(w)).body.tries_left);
  assert.deepEqual(lefts, [2, 1, 0]);
  const r = await run(w);
  assert.equal(r.body.reason, 'limit_ours');
  assert.equal(r.body.code, 'limit_post');
  assert.equal(r.body.message, POST_LIMIT_MESSAGE);
  assert.equal(r.body.tries_left, 0);
  assert.equal(w.begins.length, 3);
  // 불합격도 한 번으로 센다
  const w2 = world({ runs: { 7: 2 } });
  const rj = await run(w2, { center_id: 'songdo', post_id: 7, theme_hint: '[가짜:글자]' });
  assert.equal(rj.body.reason, 'rejected');
  assert.equal(rj.body.tries_left, 0);
  assert.equal((await run(w2)).body.code, 'limit_post');
});

test('상한: 저장 전 글(post_id null)은 tries_left null · 글 세기 안 함, 세기 실패는 db_read', async () => {
  const w = world({ countFails: true });
  const r = await run(w, { center_id: 'songdo', post_id: null });
  assert.equal(r.body.ok, true);
  assert.equal(r.body.tries_left, null);
  const r2 = await run(w);
  assert.equal(r2.body.code, 'db_read');
  assert.equal(w.begins.length, 1);
});

test('상한: 하루 상한(ai_run_begin 오류) → reason 매핑 · DB 글 새지 않음', async () => {
  const cases = [
    [{ message: 'ai_off' }, 'off', 'ai_off'],
    [{ message: 'ai_limit_user' }, 'limit_ours', 'ai_limit_user'],
    [{ message: 'ai_limit_center' }, 'limit_ours', 'ai_limit_center'],
    [{ message: 'ai_limit_total' }, 'limit_ours', 'ai_limit_total'],
    [{ message: 'ai_bad_purpose', code: '22023' }, 'error', 'ai_bad_purpose'],
    [{ code: '23514', message: 'new row violates check constraint "ai_runs_mode_chk" DETAIL 비밀' }, 'input', 'db_23514'],
  ];
  for (const [err, reason, code] of cases) {
    assert.deepEqual(beginFailure(err), { reason, code });
    const w = world({ beginReply: { data: null, error: err } });
    const r = await run(w);
    assert.equal(r.body.reason, reason);
    assert.equal(r.body.code, code);
    assert.ok(!JSON.stringify(r.body).includes('비밀'));
    assert.equal(w.finishes.length, 0);
  }
});

test('품질 거절: [가짜:사람] · [가짜:글자] · [가짜:로고] · [가짜:색틀림] → rejected + outcome rejected + 그림 미반환', async () => {
  for (const [mark, flag] of [
    ['사람', 'person'],
    ['글자', 'text'],
    ['로고', 'logo'],
    ['색틀림', 'edge'],
  ]) {
    const w = world();
    const r = await run(w, { center_id: 'songdo', post_id: 7, theme_hint: `[가짜:${mark}] 글` });
    assert.equal(r.body.ok, false);
    assert.equal(r.body.reason, 'rejected');
    assert.equal(r.body.code, 'quality_failed');
    assert.deepEqual(r.body.flags, [flag]);
    assert.equal('image' in r.body, false, '불합격인데 그림을 돌려줌');
    assert.ok(!JSON.stringify(r.body).includes('iVBOR'));
    assert.equal(w.finishes[0].p_outcome, 'rejected');
    assert.equal(w.finishes[0].p_checks.passed, false);
    assert.deepEqual(w.finishes[0].p_checks.flags, [flag]);
    assert.ok(!JSON.stringify(w.finishes).includes('iVBOR'));
  }
});

test('품질 거절: 3:2 가 아닌 그림 · 형식이 다른 그림은 검사 모델을 부르지 않고 shape 로 거절', async () => {
  const square = Buffer.from(FAKE_IMAGE_PNG, 'base64');
  square.writeUInt32BE(32, 16); // 32×32
  const png = (data, mime = 'image/png') => ({ status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: mime, data } }] }, finishReason: 'STOP' }] }) });
  for (const [reply, code] of [
    [png(square.toString('base64')), 'bad_ratio'],
    [png(FAKE_IMAGE_PNG, 'image/jpeg'), 'mime_mismatch'],
    [png(FAKE_IMAGE_PNG, 'image/gif'), 'bad_mime'],
  ]) {
    const w = world({ env: { AI_IMAGE_MODE: 'live', GEMINI_API_KEY: 'k-test' } });
    w.live = () => reply;
    const r = await run(w);
    assert.equal(r.body.reason, 'rejected', code);
    assert.deepEqual(r.body.flags, ['shape']);
    assert.equal(w.finishes[0].p_checks.shape, code);
    assert.equal(w.fetches.length, 1, '검사 모델을 부름');
  }
});

test('실패: [가짜:한도] limit_google · [가짜:고장] error(2순위까지 막힘) → outcome failed, 그림 없음', async () => {
  for (const [mark, reason] of [
    ['한도', 'limit_google'],
    ['고장', 'error'],
  ]) {
    const w = world();
    const r = await run(w, { center_id: 'songdo', post_id: 7, theme_hint: `[가짜:${mark}]` });
    assert.equal(r.body.reason, reason);
    assert.equal(r.body.run_id, 61);
    assert.equal(r.body.tries_left, 2);
    assert.equal(w.finishes[0].p_outcome, 'failed');
    assert.equal(w.finishes[0].p_output_masked, null);
  }
});

test('live: 그림 모델 · 검사 모델 주소, 키는 머리글에만, 검사 실패(모양 틀림)면 그림 미반환', async () => {
  const w = world({ env: { AI_IMAGE_MODE: 'live', GEMINI_API_KEY: 'k-secret-123' } });
  const ok = (parts) => ({ status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }) });
  w.live = (url) => (url.includes(MODEL) ? ok([{ inlineData: { mimeType: 'image/png', data: FAKE_IMAGE_PNG } }]) : ok([{ text: '{"has_person":"no"}' }]));
  const r = await run(w);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.code, 'check_bad_shape');
  assert.equal('image' in r.body, false);
  assert.match(w.fetches[0].url, /models\/gemini-nano-banana-3:generateContent$/);
  assert.match(w.fetches[1].url, /models\/gemini-4-neon:generateContent$/);
  assert.equal(w.fetches[0].init.headers['x-goog-api-key'], 'k-secret-123');
  const gen = JSON.parse(w.fetches[0].init.body);
  assert.deepEqual(gen.generationConfig.imageConfig, { aspectRatio: '3:2', imageSize: '1K' });
  assert.ok(!w.fetches[0].init.body.includes('겨울'), '제목 글자가 그림 지시에 들어감');
  assert.equal(w.finishes[0].p_tokens_prompt, 20);
  for (const v of [r.body, ...w.begins, ...w.finishes, w.logs]) assert.ok(!JSON.stringify(v).includes('k-secret-123'));
});

test('센터 · 글 확인: 없는 센터 · 없는 글 · 센터 다름 · 요청 모양 오류 · 큰 본문', async () => {
  const w = world();
  assert.equal((await run(w, { center_id: 'nowhere' })).body.code, 'unknown_center');
  assert.equal((await run(w, { center_id: 'songdo', post_id: 99 })).body.code, 'unknown_post');
  assert.equal((await run(w, { center_id: 'songdo', post_id: 8 })).body.code, 'post_mismatch');
  assert.equal((await run(w, { center_id: null, post_id: 9 })).body.ok, true, '통합 글');
  assert.equal((await run(w, [])).body.code, 'bad_body');
  assert.equal((await run(w, { center_id: 'songdo', theme_hint: 'ㄱ'.repeat(201) })).body.code, 'bad_hint');
  assert.equal(bodyTooLargeResult().body.code, 'body_too_large');
});

test('기록 마침 실패는 응답을 바꾸지 않고 코드만 남김', async () => {
  const w = world({ finishReply: { error: { code: '42501', message: 'ai_run_not_open' } } });
  const r = await run(w);
  assert.equal(r.body.ok, true);
  assert.ok(w.logs.includes('finish_ai_run_not_open'));
});

// ── 2순위 모델로 넘어가기(원장님 결정 2026-12-28 — _shared/model-fallback.ts) ──

const NAMES = { draw: ['gemini-nano-banana-3', 'gemini-nano-banana-2.1'], check: ['gemini-4-neon', 'gemini-helium'] };
const modelIn = (url) => /models\/([^:]+):/.exec(url)[1];
const down = (status, word) => ({ status, text: async () => JSON.stringify({ error: { code: status, status: word } }) });
const parts200 = (parts) => ({ status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }) });
const drawn = parts200([{ inlineData: { mimeType: 'image/png', data: FAKE_IMAGE_PNG } }]);
const checked = (over = {}) => parts200([{ text: JSON.stringify({ has_person: false, has_text: false, has_logo: false, edge_navy: true, reason: '', ...over }) }]);
/** by = 모델 이름마다의 답. wait = 부를 때마다 흐르는 시간 */
function byModel(by, wait = 0) {
  let t = 0;
  const w = world({ env: { AI_IMAGE_MODE: 'live', GEMINI_API_KEY: 'k' } });
  w.live = (url) => {
    t += wait;
    return by[modelIn(url)] ?? drawn;
  };
  w.deps.now = () => NOW + t;
  w.deps.sleep = async (ms) => void (t += ms);
  return w;
}
const models = (w) => w.fetches.map((f) => modelIn(f.url));
const [D1, D2] = NAMES.draw;
const [C1, C2] = NAMES.check;

test('2순위: 그림 1순위 429 → 다시 429 → 2순위가 그리고 검사는 1순위 그대로, 같은 규격 · 기록 한 줄 · checks.fallback', async () => {
  const w = byModel({ [D1]: down(429, 'RESOURCE_EXHAUSTED'), [D2]: drawn, [C1]: checked() });
  const r = await run(w);
  assert.deepEqual(models(w), [D1, D1, D2, C1]);
  assert.deepEqual([r.body.ok, r.body.model, r.body.check_model], [true, D2, C1]);
  assert.deepEqual(JSON.parse(w.fetches[2].init.body).generationConfig.imageConfig, { aspectRatio: '3:2', imageSize: '1K' });
  assert.deepEqual([w.begins.length, w.finishes.length, w.begins[0].p_model, r.body.tries_left], [1, 1, D1, 2]);
  assert.deepEqual(w.finishes[0].p_checks.fallback, { model: D2, from_error: 'http_429_resource_exhausted' });
  assert.equal('check_fallback' in w.finishes[0].p_checks, false);
});

test('2순위: 이미지 검사만 막히면 검사만 넘어가고, 2순위 검사도 사람 · 글자를 똑같이 거절한다', async () => {
  const w = byModel({ [D1]: drawn, [C1]: down(404, 'NOT_FOUND'), [C2]: checked() });
  const r = await run(w);
  assert.deepEqual(models(w), [D1, C1, C2]);
  assert.deepEqual([r.body.ok, r.body.model, r.body.check_model], [true, D1, C2]);
  assert.deepEqual(w.finishes[0].p_checks.check_fallback, { model: C2, from_error: 'http_404_not_found' });
  const bad = byModel({ [D1]: down(503, 'UNAVAILABLE'), [D2]: drawn, [C1]: down(503, 'UNAVAILABLE'), [C2]: checked({ has_text: true }) });
  const b = await run(bad);
  assert.deepEqual(models(bad), [D1, D1, D2, C1, C1, C2]);
  assert.deepEqual([b.body.ok, b.body.reason, b.body.model, b.body.flags, 'image' in b.body], [false, 'rejected', D2, ['text'], false]);
  assert.deepEqual([bad.finishes[0].p_outcome, bad.finishes[0].p_checks.fallback.model, bad.finishes[0].p_checks.check_fallback.model], ['rejected', D2, C2]);
});

test('2순위: 그림 · 검사 모두 2순위도 막히면 실패(그림 미반환), 400 · 403 · 검사에 걸린 그림은 넘어가지 않는다', async () => {
  const both = byModel({ [D1]: down(429, 'RESOURCE_EXHAUSTED'), [D2]: down(429, 'RESOURCE_EXHAUSTED') });
  const r = await run(both);
  assert.deepEqual(models(both), [D1, D1, D2]);
  assert.deepEqual([r.body.reason, both.finishes[0].p_outcome, both.finishes[0].p_checks.fallback.model], ['limit_google', 'failed', D2]);
  const chk = byModel({ [D1]: drawn, [C1]: down(503, 'UNAVAILABLE'), [C2]: down(503, 'UNAVAILABLE') });
  const c = await run(chk);
  assert.deepEqual([models(chk).join(), c.body.code, 'image' in c.body], [[D1, C1, C1, C2].join(), 'check_http_503_unavailable', false]);
  assert.equal(chk.finishes[0].p_checks.check_fallback.model, C2);
  for (const [status, word] of [[400, 'INVALID_ARGUMENT'], [403, 'PERMISSION_DENIED']]) {
    const w = byModel({ [D1]: down(status, word) });
    assert.equal((await run(w)).body.ok, false);
    assert.deepEqual([models(w).join(), w.finishes[0].p_checks], [D1, null], String(status));
  }
  const person = byModel({ [D1]: drawn, [C1]: checked({ has_person: true }) });
  assert.equal((await run(person)).body.reason, 'rejected');
  assert.deepEqual(models(person), [D1, C1]);
});

test('2순위: 남은 시간이 30초보다 적으면 그림도 검사도 넘어가지 않고, 30초면 넘어간다', async () => {
  const gen = byModel({ [D1]: down(429, 'RESOURCE_EXHAUSTED') }, 80_001);
  assert.equal((await run(gen)).body.reason, 'limit_google');
  assert.deepEqual(models(gen), [D1]);
  const just = byModel({ [D1]: down(429, 'RESOURCE_EXHAUSTED') }, 80_000);
  await run(just);
  assert.deepEqual(models(just), [D1, D2]);
  const chk = byModel({ [D1]: drawn, [C1]: down(503, 'UNAVAILABLE'), [C2]: checked() }, 40_001);
  assert.equal((await run(chk)).body.code, 'check_http_503_unavailable');
  assert.deepEqual(models(chk), [D1, C1]);
});

test('2순위: 가짜 응답 [가짜:2순위] 는 그림 · 검사 모두 2순위가 답한 모양', async () => {
  const w = world();
  const r = await run(w, { center_id: 'songdo', post_id: 7, theme_hint: '[가짜:2순위] 겨울 안내' });
  assert.deepEqual([r.body.ok, r.body.model, r.body.check_model], [true, D2, C2]);
  assert.deepEqual([w.finishes[0].p_checks.fallback.model, w.finishes[0].p_checks.check_fallback.model], [D2, C2]);
});

// ── 1순위 안내 · 시험 스위치(원장님 승인 2026-12-28) ──

const TRIAL = 'trial_skip_primary';
const BUSY = [[429, 'RESOURCE_EXHAUSTED', 'limit_google'], [500, 'INTERNAL', 'error'], [502, 'BAD_GATEWAY', 'error'], [503, 'UNAVAILABLE', 'error'], [504, 'DEADLINE_EXCEEDED', 'timeout']];
const SHUT = [[401, 'UNAUTHENTICATED'], [402, 'PAYMENT_REQUIRED'], [403, 'PERMISSION_DENIED'], [404, 'NOT_FOUND'], [400, 'FAILED_PRECONDITION']];
const codeOf = (status, word) => `http_${status}_${word.toLowerCase()}`;
const trialOn = (w, value = 'yes') => {
  w.deps.env = { ...w.deps.env, AI_TRIAL_SKIP_PRIMARY: value };
  return w;
};

test('2순위 안내: 1순위가 잠깐 바쁘고 2순위가 키 · 결제 · 모델 없음이면 그림 · 검사 모두 1순위 안내, 2순위 오류는 기록의 error 에만', async () => {
  for (const [s1, w1, reason] of BUSY)
    for (const [s2, w2] of SHUT) {
      const [code, error] = [codeOf(s1, w1), codeOf(s2, w2)];
      const draw = byModel({ [D1]: down(s1, w1), [D2]: down(s2, w2) });
      const d = await run(draw);
      assert.deepEqual([models(draw).at(-1), d.body.reason, d.body.code, 'fallback' in d.body], [D2, reason, code, false], `${code} → ${error}`);
      assert.deepEqual([draw.finishes[0].p_error_code, draw.finishes[0].p_http_status], [code, s1]);
      assert.deepEqual(draw.finishes[0].p_checks, { fallback: { model: D2, from_error: code, error } });
      const chk = byModel({ [D1]: drawn, [C1]: down(s1, w1), [C2]: down(s2, w2) });
      const c = await run(chk);
      assert.deepEqual([models(chk).at(-1), c.body.reason, c.body.code, 'image' in c.body], [C2, reason, `check_${code}`, false], `검사 ${code} → ${error}`);
      assert.deepEqual(chk.finishes[0].p_checks, { check_fallback: { model: C2, from_error: code, error } });
    }
  const gone = byModel({ [D1]: down(404, 'NOT_FOUND'), [D2]: down(403, 'PERMISSION_DENIED') });
  assert.deepEqual([(await run(gone)).body.reason, gone.finishes[0].p_error_code], ['key', 'http_403_permission_denied'], '1순위가 404 면 2순위 오류 그대로');
});

test('시험 스위치: yes 면 그림 · 검사 모두 1순위를 부르지 않고 2순위만 — 성공 · 불합격 · 실패 응답과 기록에 표시', async () => {
  const [draw, check] = [{ model: D2, from_error: TRIAL }, { model: C2, from_error: TRIAL }];
  const ok = trialOn(byModel({ [D2]: drawn, [C2]: checked() }));
  const r = await run(ok);
  assert.deepEqual(models(ok), [D2, C2]);
  assert.deepEqual([r.body.ok, r.body.model, r.body.check_model, r.body.fallback, r.body.check_fallback], [true, D2, C2, draw, check]);
  assert.deepEqual([ok.begins.length, ok.finishes.length, ok.finishes[0].p_checks.fallback, ok.finishes[0].p_checks.check_fallback], [1, 1, draw, check]);
  const bad = trialOn(byModel({ [D2]: drawn, [C2]: checked({ has_person: true }) }));
  const b = await run(bad);
  assert.deepEqual([b.body.reason, b.body.fallback, b.body.check_fallback, 'image' in b.body], ['rejected', draw, check, false]);
  const shut = trialOn(byModel({ [D2]: down(404, 'NOT_FOUND') }));
  const s = await run(shut);
  assert.deepEqual([models(shut).join(), s.body.reason, s.body.code, s.body.fallback], [D2, 'error', TRIAL, draw]);
  assert.deepEqual(shut.finishes[0].p_checks, { fallback: { ...draw, error: 'http_404_not_found' } });
  const chk = trialOn(byModel({ [D2]: drawn, [C2]: down(503, 'UNAVAILABLE') }));
  const c = await run(chk);
  assert.deepEqual([models(chk).join(), c.body.code, c.body.fallback, c.body.check_fallback], [[D2, C2].join(), 'check_http_503_unavailable', draw, check]);
});

test('시험 스위치: 그림에 80초 넘게 써 30초가 남지 않아도 남은 시간 안에서 2순위 검사를 불러 그림을 돌려준다', async () => {
  for (const spent of [80_000, 80_001, 95_000, 109_999]) {
    const w = trialOn(byModel({ [D2]: drawn, [C2]: checked() }, spent));
    const r = await run(w);
    assert.deepEqual([models(w).join(), r.body.ok, r.body.check_model, 'image' in r.body], [[D2, C2].join(), true, C2, true], String(spent));
    assert.deepEqual([w.finishes.length, w.finishes[0].p_checks.check_fallback], [1, { model: C2, from_error: TRIAL }], String(spent));
  }
  // 늦게 부른 검사도 똑같이 거절하고, 110초를 다 쓰면 부르지 않고 시간 초과
  const bad = trialOn(byModel({ [D2]: drawn, [C2]: checked({ has_text: true }) }, 95_000));
  assert.deepEqual([(await run(bad)).body.reason, bad.finishes[0].p_outcome], ['rejected', 'rejected']);
  const over = trialOn(byModel({ [D2]: drawn, [C2]: checked() }, 110_000));
  const o = await run(over);
  assert.deepEqual([models(over).join(), o.body.reason, o.body.code, 'image' in o.body], [D2, 'timeout', 'check_deadline', false]);
});

test('시험 스위치: 값이 없거나 yes 가 아니면 응답 · 기록 · 보낸 요청이 똑같고, 요청 본문으로는 켜지지 않는다(index.ts 는 비밀 값에서만 읽음)', async () => {
  const seen = (w, r) => JSON.stringify([r, w.begins, w.finishes, w.logs, w.fetches.map((f) => [f.url, f.init.headers, f.init.body])]);
  for (const by of [{ [D1]: drawn, [C1]: checked() }, { [D1]: down(503, 'UNAVAILABLE'), [D2]: drawn, [C1]: down(429, 'RESOURCE_EXHAUSTED'), [C2]: checked() }]) {
    const base = byModel(by);
    const want = seen(base, await run(base));
    assert.equal(want.includes(TRIAL), false);
    for (const v of ['', 'no', 'YES', 'on', 'true', '1']) {
      const w = trialOn(byModel(by), v);
      assert.equal(seen(w, await run(w)), want, JSON.stringify(v));
    }
  }
  const w = byModel({ [D1]: drawn, [C1]: checked() });
  await run(w, { center_id: 'songdo', post_id: 7, template: 'class_open', theme_hint: '[가짜] 겨울 수학 반', AI_TRIAL_SKIP_PRIMARY: 'yes' });
  assert.deepEqual(models(w), [D1, C1]);
  const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(src.match(/AI_TRIAL_SKIP_PRIMARY/g)?.length, 2);
  assert.match(src, /AI_TRIAL_SKIP_PRIMARY: Deno\.env\.get\('AI_TRIAL_SKIP_PRIMARY'\)/);
});

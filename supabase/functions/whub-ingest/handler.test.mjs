/**
 * whub-ingest 흐름 시험(모의 Deps — DB · 저장소 · 시각 모두 가짜, 네트워크 · 키 없음) + 글자 안전장치(guard.ts) 시험.
 * 실행: node --test supabase/functions/whub-ingest/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { aiTextCheck } from '../_shared/ai-guard.ts';
import { BODY_MAX_BYTES } from './config.ts';
import { hmacHex } from './auth.ts';
import { handle, ingestAudit, stableJson } from './handler.ts';
import { checkIngestText, hasHqResult, privacyCount } from './guard.ts';
import { parseRequest } from './request.ts';
import { renderPost } from './render.ts';
import { analysisBody, fakeImage, honorsBody, NOW_MS, NOW_SEC, SECRET } from './test-fixtures.mjs';

const LIVE = { WHUB_INGEST_MODE: 'live', WHUB_INGEST_SECRET: SECRET };
const PUBLIC = 'https://fake.supabase.invalid/storage/v1/object/public';
/** 글자 코드 → 낱말(금지 · 과장 낱말을 시험 파일에 글자로 적지 않는다 — content-rules.ts 와 같은 꼴) */
const w = (...codes) => String.fromCharCode(...codes);

/** 가짜 DB · 저장소 */
function world(over = {}) {
  const w = { logs: [], posts: [], uploads: [], codes: [], nextLog: 1, nextPost: 100, ...over };
  w.deps = {
    env: over.env ?? LIVE,
    now: () => NOW_MS,
    centerNames: async () => ['송도센터', '청라센터'],
    async logStart(row) {
      if (w.logStartError) return { id: null, error: w.logStartError };
      if (w.logs.some((l) => l.idempotency_key === row.idempotency_key)) return { id: null, error: { code: '23505' } };
      const id = w.nextLog++;
      w.logs.push({ id, ...row, status: 'processing', post_id: null, finished_at: null });
      return { id, error: null };
    },
    async logFind(key) {
      const l = w.logs.find((x) => x.idempotency_key === key);
      return l ? { status: l.status, payload_sha256: l.payload_sha256, post_id: l.post_id } : null;
    },
    async logFinish(id, patch) {
      Object.assign(w.logs.find((l) => l.id === id), patch);
      return { error: null };
    },
    async upload(bucket, path, bytes, contentType) {
      if (w.uploadFails) return { error: { code: 'storage' } };
      w.uploads.push({ bucket, path, size: bytes.length, contentType });
      return { error: null };
    },
    publicUrl: (bucket, path) => `${PUBLIC}/${bucket}/${path}`,
    async insertPost(row) {
      if (w.insertFails) return { id: null, error: { code: '23514' } };
      const id = w.nextPost++;
      w.posts.push({ id, ...row });
      return { id, error: null };
    },
    log: (code) => w.codes.push(code),
  };
  return w;
}

const headersOf = (h) => ({ get: (name) => h[name.toLowerCase()] ?? null });

/** 서명한 요청을 보낸다 */
async function send(w, body, { method = 'POST', ts = NOW_SEC, headers = {}, raw } = {}) {
  const text = raw ?? JSON.stringify(body);
  const bytes = new TextEncoder().encode(text);
  const sig = await hmacHex(SECRET, String(ts), bytes);
  const h = headersOf({ 'x-whub-timestamp': String(ts), 'x-whub-signature': `sha256=${sig}`, ...headers });
  return handle(method, h, async () => bytes, w.deps);
}

const untouched = (w) => {
  assert.equal(w.logs.length, 0, '기록 없음');
  assert.equal(w.posts.length, 0, '글 없음');
  assert.equal(w.uploads.length, 0, '저장소 없음');
};

test('메서드 · 스위치: POST 외 405, off · 오타 · 비밀 값 없음 · 짧은 비밀 값은 503(DB · 저장소에 닿지 않음)', async () => {
  const w = world();
  for (const m of ['GET', 'PUT', 'OPTIONS']) assert.equal((await send(w, analysisBody(), { method: m })).status, 405, m);
  for (const env of [{}, { WHUB_INGEST_MODE: 'off', WHUB_INGEST_SECRET: SECRET }, { WHUB_INGEST_MODE: 'livee', WHUB_INGEST_SECRET: SECRET }, { WHUB_INGEST_MODE: 'live' }, { WHUB_INGEST_MODE: 'live', WHUB_INGEST_SECRET: 'short' }]) {
    const x = world({ env });
    const r = await send(x, analysisBody());
    assert.deepEqual(r, { status: 503, body: { ok: false, error: 'ingest_disabled' } }, JSON.stringify(env));
    untouched(x);
  }
  untouched(w);
});

test('크기: Content-Length 15MB 초과는 본문을 읽지 않고 413, 읽은 바이트가 넘어도 413', async () => {
  const w = world();
  let read = false;
  const r = await handle('POST', headersOf({ 'content-length': String(BODY_MAX_BYTES + 1) }), async () => ((read = true), new Uint8Array()), w.deps);
  assert.equal(r.status, 413);
  assert.equal(read, false);
  const big = await handle('POST', headersOf({}), async () => new Uint8Array(BODY_MAX_BYTES + 1), w.deps);
  assert.deepEqual(big, { status: 413, body: { ok: false, error: 'body_too_large' } });
  untouched(w);
});

test('서명: 없음 · 변조 · 5분 넘은 시각은 401(기록 · 글 없음)', async () => {
  const w = world();
  const body = analysisBody();
  const noSig = await handle('POST', headersOf({}), async () => new TextEncoder().encode(JSON.stringify(body)), w.deps);
  assert.deepEqual(noSig, { status: 401, body: { ok: false, error: 'unauthorized', code: 'missing_signature' } });
  const old = await send(w, body, { ts: NOW_SEC - 301 });
  assert.equal(old.body.code, 'timestamp_expired');
  // 서명은 원래 본문으로 만들고 바뀐 본문을 보낸다
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const sig = await hmacHex(SECRET, String(NOW_SEC), bytes);
  const tampered = new TextEncoder().encode(JSON.stringify({ ...body, center_id: 'sanbon' }));
  const r = await handle('POST', headersOf({ 'x-whub-timestamp': String(NOW_SEC), 'x-whub-signature': sig }), async () => tampered, w.deps);
  assert.deepEqual(r, { status: 401, body: { ok: false, error: 'unauthorized', code: 'bad_signature' } });
  assert.ok(w.codes.every((c) => !c.includes(SECRET) && !c.includes(sig)));
  untouched(w);
});

test('모양: JSON 아님 · UTF-8 아님 · 동의 없음 · 머리 키 불일치는 400(기록 없음)', async () => {
  const w = world();
  assert.deepEqual(await send(w, null, { raw: '{"a":' }), { status: 400, body: { ok: false, error: 'bad_json' } });
  const badUtf8 = new Uint8Array([0x7b, 0xff, 0x7d]);
  const sig = await hmacHex(SECRET, String(NOW_SEC), badUtf8);
  const r = await handle('POST', headersOf({ 'x-whub-timestamp': String(NOW_SEC), 'x-whub-signature': sig }), async () => badUtf8, w.deps);
  assert.equal(r.body.error, 'bad_json');
  assert.deepEqual(await send(w, honorsBody({ consent_checked: false })), { status: 400, body: { ok: false, error: 'consent_required', field: 'consent_checked' } });
  assert.deepEqual(await send(w, analysisBody(), { headers: { 'idempotency-key': 'other' } }), { status: 400, body: { ok: false, error: 'idempotency_key_mismatch', field: 'idempotency_key' } });
  assert.deepEqual(await send(w, honorsBody({ image: { mime: 'image/jpeg', data_base64: fakeImage('image/png') } })), {
    status: 400,
    body: { ok: false, error: 'image_mismatch', field: 'image' },
  });
  untouched(w);
});

test('유형 A 정상: 201, pending 글 하나(requested_at 명시 · 작성자 없음 · 동의 false), 기록 succeeded', async () => {
  const w = world();
  const r = await send(w, analysisBody(), { headers: { 'idempotency-key': 'whub-a-0001' } });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body, { ok: true, idempotent: false, post_id: 100, status: 'pending', warnings: r.body.warnings });
  assert.equal(w.posts.length, 1);
  const p = w.posts[0];
  assert.deepEqual(
    { ...p, body: undefined },
    {
      id: 100,
      type: 'story',
      center_id: 'songdo',
      category: '내신분석',
      title: '2026년 2학기 가짜중학교 중2 수학 기말고사 분석',
      summary: '가짜중학교 중2 2026년 2학기 기말고사 수학 출제 경향 · 단원별 비중 · 학습 전략을 정리했습니다.',
      body: undefined,
      cover_url: null,
      images: [],
      attachments: [],
      pinned: false,
      status: 'pending',
      consent_confirmed: false,
      requested_at: new Date(NOW_MS).toISOString(),
      requested_by: null,
      author_id: null,
      template: null,
      template_data: null,
    },
  );
  assert.ok(p.body.startsWith('## 시험 개요'));
  assert.equal(w.uploads.length, 0);
  assert.equal(w.logs.length, 1);
  const log = w.logs[0];
  assert.equal(log.status, 'succeeded');
  assert.equal(log.post_id, 100);
  assert.equal(log.http_status, 201);
  assert.equal(log.storage_path, null);
  assert.equal(log.kind, 'exam_analysis');
  assert.equal(log.center_id, 'songdo');
  assert.match(log.payload_sha256, /^[0-9a-f]{64}$/);
  assert.equal(log.finished_at, new Date(NOW_MS).toISOString());
  assert.deepEqual(Object.keys(log.guard_summary).sort(), ['name_suspect_count', 'tone_rules', 'tone_warn_count', 'version']);
});

test('유형 B 정상: 이미지를 media/{center}/exams/{sha256}.png 에 올리고 images 에 공개 주소, cover_url null, 동의 true', async () => {
  const w = world();
  const body = honorsBody({ school_name: '센터 전체', grade: '중등 전체' });
  const r = await send(w, body);
  assert.equal(r.status, 201);
  const hash = createHash('sha256').update(Buffer.from(body.image.data_base64, 'base64')).digest('hex');
  const path = `cheongna/exams/${hash}.png`;
  assert.deepEqual(w.uploads, [{ bucket: 'media', path, size: 64, contentType: 'image/png' }]);
  const p = w.posts[0];
  assert.equal(p.category, '내신 우수자');
  assert.equal(p.consent_confirmed, true);
  assert.equal(p.cover_url, null);
  assert.equal(p.title, '2026년 2학기 중등 전체 과학 기말고사 우수자');
  assert.deepEqual(p.images, [{ url: `${PUBLIC}/media/${path}`, alt: '중등 전체 기말고사 과학 우수자' }]);
  assert.equal(p.body, '중등 전체 기말고사 과학 우수자를 소개해요.\n\n[이미지 1]');
  assert.equal(w.logs[0].storage_path, path);
});

test('멱등: 같은 키 · 같은 내용(키 순서 · 빈칸이 달라도)은 200 + 기존 post_id, 새 글 · 새 업로드 없음', async () => {
  const w = world();
  const body = honorsBody();
  const first = await send(w, body);
  assert.equal(first.status, 201);
  const reordered = JSON.stringify(Object.fromEntries(Object.entries(body).reverse()), null, 2);
  const again = await send(w, null, { raw: reordered });
  assert.deepEqual(again, { status: 200, body: { ok: true, idempotent: true, post_id: first.body.post_id, status: 'pending' } });
  assert.equal(w.posts.length, 1);
  assert.equal(w.uploads.length, 1);
  assert.equal(w.logs.length, 1);
});

test('멱등: 같은 키 · 다른 내용은 409 mismatch, 처리 중은 409 in_progress, 실패한 키는 409 failed', async () => {
  const w = world();
  await send(w, analysisBody());
  const diff = await send(w, analysisBody({ exam_name: '중간고사' }));
  assert.deepEqual(diff, { status: 409, body: { ok: false, error: 'idempotency_payload_mismatch' } });
  w.logs[0].status = 'processing';
  assert.equal((await send(w, analysisBody())).body.error, 'ingest_in_progress');
  w.logs[0].status = 'failed';
  assert.equal((await send(w, analysisBody())).body.error, 'idempotency_key_failed');
  assert.equal(w.posts.length, 1);
});

test('멱등 기록 실패(23505 아닌 오류)는 500 log_failed, 글 없음', async () => {
  const w = world({ logStartError: { code: '42501' } });
  assert.deepEqual(await send(w, analysisBody()), { status: 500, body: { ok: false, error: 'log_failed' } });
  assert.equal(w.posts.length, 0);
});

test('유형 B 저장소 실패: 기록 failed(502) · 글 없음, 같은 키로 다시 보내면 409', async () => {
  const w = world({ uploadFails: true });
  const r = await send(w, honorsBody());
  assert.deepEqual(r, { status: 502, body: { ok: false, error: 'storage_upload_failed' } });
  assert.equal(w.posts.length, 0);
  assert.equal(w.logs[0].status, 'failed');
  assert.equal(w.logs[0].http_status, 502);
  assert.equal(w.logs[0].error_code, 'storage_upload_failed');
  assert.ok(w.logs[0].finished_at);
  w.uploadFails = false;
  assert.equal((await send(w, honorsBody())).status, 409);
  assert.equal(w.posts.length, 0);
});

test('글 넣기 실패: 기록 failed(500)', async () => {
  const w = world({ insertFails: true });
  assert.deepEqual(await send(w, analysisBody()), { status: 500, body: { ok: false, error: 'post_insert_failed' } });
  assert.equal(w.logs[0].status, 'failed');
  assert.equal(w.logs[0].error_code, 'post_insert_failed');
});

test('안전장치 422: 개인정보 · 사람 이름 · 금지 문구 · 본사 실적 · 과장 · 방향 제어 — 응답 · 함수 기록에 원문 없음, DB 미접근', async () => {
  const phone = '010-1234-5678';
  const cases = [
    [analysisBody({ analysis: { overview: `문의 ${phone}` } }), 'body', 'privacy'],
    [analysisBody({ analysis: { overview: '메일 fake@example.invalid 로 보냅니다.' } }), 'body', 'privacy'],
    [honorsBody({ caption: '김민수 학생 외 3명입니다.' }), 'body', 'person_name'],
    [analysisBody({ title: `${w(0xcd5c, 0xace0)}의 성적 분석` }), 'title', 'banned'],
    [honorsBody({ caption: '와이즈만 전체 합격생 120명 가운데 한 명입니다.' }), 'body', 'hq_result'],
    [honorsBody({ summary: '합격률 100% 달성' }), 'summary', 'exaggeration'],
    [analysisBody({ school_name: '가짜‮중학교' }), 'school_name', 'hidden'],
    [analysisBody({ analysis: { overview: '개요​' } }), 'analysis.overview', 'hidden'],
  ];
  for (const [body, field, rule] of cases) {
    const x = world();
    const r = await send(x, body);
    assert.equal(r.status, 422, `${field}:${rule}`);
    assert.equal(r.body.error, 'guard_blocked');
    assert.ok(r.body.blocks.some((b) => b.field === field && b.rule === rule), `${field}:${rule} ${JSON.stringify(r.body.blocks)}`);
    for (const b of r.body.blocks) assert.deepEqual(Object.keys(b).sort(), ['field', 'rule']);
    const out = JSON.stringify(r.body) + x.codes.join('|');
    assert.ok(!out.includes(phone) && !out.includes('김민수') && !out.includes('fake@example'), out);
    untouched(x);
  }
});

test('안전장치 경고: 말투 경고는 막지 않고 pending 으로 넣고 guard_summary 에 수 · 규칙 이름만 남긴다(센터 이야기 갈래 — 해요체는 통과, 반말은 경고)', async () => {
  const ok = world();
  assert.equal((await send(ok, honorsBody({ caption: '해요체로 썼어요.' }))).status, 201);
  assert.equal(ok.logs[0].guard_summary.tone_rules.includes('haeyo'), false);
  const w = world();
  const r = await send(w, honorsBody({ caption: '반말로 썼다.' }));
  assert.equal(r.status, 201);
  const s = w.logs[0].guard_summary;
  assert.ok(s.tone_warn_count >= 1);
  assert.ok(s.tone_rules.includes('banmal'));
  assert.equal(JSON.stringify(s).includes('썼다'), false);
  assert.equal(r.body.warnings.tone_warn_count, s.tone_warn_count);
});

test('guard: 기본 요청은 막음 0, 본사 실적 식은 ai-guard aiTextCheck 의 hq_result 와 같은 판정', () => {
  for (const body of [analysisBody(), honorsBody(), honorsBody({ school_name: '센터 전체', grade: '전체' })]) {
    const req = parseRequest(body).value;
    assert.deepEqual(checkIngestText(req, renderPost(req, '')).blocks, []);
  }
  const samples = ['와이즈만 합격 12명', '본사 기준 3곳', '전국 1등급', '와이즈만 교재', '전국 대회', '본사\n12', '송도센터 합격 5명', `전국${'가'.repeat(41)}1`];
  for (const s of samples) {
    const ours = hasHqResult(s);
    const theirs = aiTextCheck({ body: s }).hits.some((h) => h.rule === 'hq_result');
    assert.equal(ours, theirs, s);
  }
  assert.equal(hasHqResult('와이즈만 합격 12명'), true);
  assert.equal(hasHqResult('와이즈만 교재'), false);
});

test('guard: 개인정보 수는 주민번호 → 이메일 → 전화 순으로 겹쳐 세지 않는다', () => {
  assert.equal(privacyCount('없음'), 0);
  assert.equal(privacyCount('010-1234-5678'), 1);
  assert.equal(privacyCount('900101-1234567'), 1);
  assert.equal(privacyCount('a@b.co 010.1234.5678'), 2);
});

test('stableJson: 키 순서와 무관, 배열 순서는 유지, undefined 칸은 뺀다', () => {
  assert.equal(stableJson({ b: 1, a: [2, { d: 1, c: null }] }), '{"a":[2,{"c":null,"d":1}],"b":1}');
  assert.equal(stableJson({ a: 1, b: undefined }), '{"a":1}');
  assert.notEqual(stableJson([1, 2]), stableJson([2, 1]));
});

// ───────────────────── 활동 로그(Item 155 — audit_log_write, 시스템 기록) ─────────────────────

test('활동 로그: 받음 · 실패를 한 줄씩(종류 · 결과 · 글 번호만 — 받은 본문 없음), 기록이 실패해도 응답은 그대로', async () => {
  const x = world();
  const audits = [];
  x.deps.audit = async (e) => {
    audits.push(e);
    return { code: 'PGRST202' };
  };
  const ok = await send(x, analysisBody());
  assert.equal(ok.status, 201);
  assert.equal(audits.length, 1);
  assert.deepEqual(audits[0], ingestAudit(1, 'exam_analysis', audits[0].center_id, 'succeeded', 100, null));
  assert.equal(audits[0].summary, 'W-HUB 내신 분석 받음 → 확인 대기 글 100번');
  assert.ok(x.codes.includes('audit_failed:PGRST202'), '기록 실패는 코드만');
  const body = JSON.stringify(analysisBody());
  for (const [key, v] of Object.entries(JSON.parse(body))) {
    if (key !== 'kind' && key !== 'center_id' && typeof v === 'string' && v.length > 8) assert.equal(JSON.stringify(audits).includes(v), false, '받은 글자가 기록에 들어감');
  }
  const y = world({ insertFails: true });
  const got = [];
  y.deps.audit = async (e) => {
    got.push(e);
    return null;
  };
  assert.equal((await send(y, analysisBody())).status, 500);
  assert.deepEqual(got.map((e) => [e.summary, e.meta.status, e.meta.error_code]), [['W-HUB 내신 분석 받기 실패(post_insert_failed)', 'failed', 'post_insert_failed']]);
  // 서명 실패 · 503 등 기록 줄을 만들기 전 거절은 적지 않는다
  const z = world({ env: {} });
  const none = [];
  z.deps.audit = async (e) => {
    none.push(e);
    return null;
  };
  await send(z, analysisBody());
  assert.deepEqual(none, []);
});

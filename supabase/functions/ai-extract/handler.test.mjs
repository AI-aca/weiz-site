/**
 * ai-extract 흐름 시험: 부른 사람 · 동작 방식 · 파일 받기 · 자기 센터 · 기록 시작(p_purpose 'extract')/마침 · 이름 확인 · 원본 파일 버림 ·
 * 기록 크기(20,000바이트 · 메모 2,000자) · 가짜 응답 경우 · live(fetch 주입)에서 PDF · 사진 응답의 개인정보 빈칸.
 * 로그인 · DB · 기록 함수 · 제미나이는 모두 가짜(deps). 네트워크 · 키 없음. 실행: node --test supabase/functions/ai-extract/*.test.mjs
 */
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { MODEL, PROMPT_VERSION } from './config.ts';
import { bodyTooLargeResult, deepMask, fitJson, handle, INACTIVE_ADMIN_MESSAGE, jsonBytes, LOG_MAX_BYTES, logChecks, logText, pgJsonText } from './handler.ts';
import { inSource } from './verify.ts';
import { emptyClass, emptyEvent, fakeDocx, fakeFile, geminiOk, M1, reply } from './test-fixtures.mjs';

const OWNER = 'u-owner';
const SONGDO = 'u-songdo';
const ADMINS = {
  [OWNER]: { role: 'owner', center_id: null, is_active: true },
  [SONGDO]: { role: 'manager', center_id: 'songdo', is_active: true },
  'u-viewer': { role: 'viewer', center_id: 'songdo' },
  'u-off-owner': { role: 'owner', center_id: null, is_active: false },
  'u-off-songdo': { role: 'manager', center_id: 'songdo', is_active: false },
  // 여러 센터(묶음 MC): 대표 송도 + 청라 더 맡음
  'u-two': { role: 'manager', center_id: 'songdo', is_active: true, extra_center_ids: ['cheongna'] },
};
const CENTERS = { songdo: '송도센터', cheongna: '청라센터' };
const POSTS = { 7: { center_id: 'songdo', template: 'class_open' }, 8: { center_id: 'cheongna', template: 'class_open' } };
const NOW = Date.UTC(2026, 11, 12, 3, 0); // 2026-12-12 12:00 KST
const DB_JSON_MAX = 20_000;

function world(over = {}) {
  const w = {
    begins: [],
    finishes: [],
    fetches: [],
    logs: [],
    beginReply: { data: { run_id: 41, tries_left: null }, error: null },
    finishReply: { error: null },
    liveReply: geminiOk(reply()),
    ...over,
  };
  w.deps = {
    env: over.env ?? { AI_EXTRACT_MODE: 'fake' },
    userId: async (h) => ({ 'Bearer t-owner': OWNER, 'Bearer t-songdo': SONGDO, 'Bearer t-viewer': 'u-viewer', 'Bearer t-stranger': 'u-stranger', 'Bearer t-off-owner': 'u-off-owner', 'Bearer t-off-songdo': 'u-off-songdo', 'Bearer t-two': 'u-two' })[h] ?? null,
    admin: async (id) => ADMINS[id] ?? null,
    centerName: async (c) => CENTERS[c] ?? null,
    centerNames: async () => Object.values(CENTERS),
    post: async (p) => POSTS[p] ?? null,
    schoolNames: async () => over.schools ?? ['가짜중학교'],
    begin: async (args) => {
      w.begins.push(args);
      return w.beginReply;
    },
    finish: async (args) => {
      w.finishes.push(args);
      return w.finishReply;
    },
    fetch: async (url, init) => {
      w.fetches.push({ url, init });
      return typeof w.liveReply === 'function' ? w.liveReply(url, init) : w.liveReply;
    },
    now: () => NOW,
    sleep: async () => {},
    log: (code) => w.logs.push(code),
  };
  return w;
}

const memo = (text = M1, over = {}) => ({ center_id: 'songdo', source: 'memo', text, ...over });
const pdf = (over = {}) => ({ center_id: 'songdo', source: 'pdf', file: { mime: 'application/pdf', data: fakeFile('application/pdf', 4096) }, ...over });
const image = (over = {}) => ({ center_id: 'songdo', source: 'image', file: { mime: 'image/png', data: fakeFile('image/png', 4096) }, ...over });
const call = (w, b = memo(), token = 't-songdo', method = 'POST') => handle(method, token ? `Bearer ${token}` : '', async () => b, w.deps);
const FILES_ON = { AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: 'on' };

// ── 부른 사람 · 동작 방식 ─────────────────────────────────

test('부른 사람: POST 만, 토큰 없음 · 잘못된 토큰은 401, 관리자(owner · manager)가 아니면 error — 기록을 시작하지 않는다', async () => {
  const w = world();
  assert.equal((await call(w, memo(), 't-songdo', 'GET')).status, 405);
  const none = await call(w, memo(), '');
  assert.deepEqual([none.status, none.body.reason, none.body.code], [401, 'auth', 'no_token']);
  assert.equal((await call(w, memo(), 't-wrong')).status, 401);
  for (const t of ['t-stranger', 't-viewer']) {
    const r = await call(w, memo(), t);
    assert.deepEqual([r.status, r.body.reason, r.body.code], [200, 'error', 'not_admin'], t);
  }
  const dbFail = world();
  dbFail.deps.admin = async () => {
    throw new Error('x');
  };
  assert.equal((await call(dbFail)).body.code, 'db_read');
  assert.equal(w.begins.length + dbFail.begins.length, 0);
});

test('부른 사람: 비활성 관리자(admins.is_active false — 묶음 GA)는 총괄 · 운영실 모두 403 — 기록 · 상한 차감 · 제미나이 없음(0초 차단)', async () => {
  const w = world({ env: FILES_ON });
  for (const t of ['t-off-owner', 't-off-songdo']) {
    const r = await call(w, memo(), t);
    assert.deepEqual([r.status, r.body.ok, r.body.reason, r.body.code, r.body.message], [403, false, 'error', 'inactive_admin', INACTIVE_ADMIN_MESSAGE], t);
  }
  assert.equal(w.begins.length + w.finishes.length + w.fetches.length, 0);
  // 활성(is_active true)은 그대로 통과
  assert.equal((await call(w, memo(), 't-songdo')).body.ok, true);
});

test('index.ts: admins 자기 줄을 읽을 때 is_active 도 읽는다(비활성 403 판정의 재료)', () => {
  const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  assert.match(src, /from\('admins'\)\.select\('role,center_id,is_active'\)/);
});

test('동작 방식: 기본 꺼짐(값 없음 · 모르는 값) · live 인데 키 없음 → reason off, 기록 · 제미나이 없음', async () => {
  for (const env of [{}, { AI_EXTRACT_MODE: 'on' }, { AI_WRITE_MODE: 'fake' }]) {
    const w = world({ env });
    const r = await call(w);
    assert.deepEqual([r.body.ok, r.body.reason, r.body.code], [false, 'off', 'mode_off'], JSON.stringify(env));
    assert.equal(w.begins.length + w.fetches.length, 0);
  }
  const w = world({ env: { AI_EXTRACT_MODE: 'live' } });
  assert.deepEqual([(await call(w)).body.reason, (await call(w)).body.code], ['off', 'no_key']);
  assert.equal(w.begins.length + w.fetches.length, 0);
});

test('파일 받기: 기본 닫힘(files_closed), AI_EXTRACT_FILES=on 이면 PDF · 사진을 받는다', async () => {
  const closed = world();
  const r = await call(closed, pdf());
  assert.deepEqual([r.body.reason, r.body.code], ['off', 'files_closed']);
  assert.equal(closed.begins.length, 0);
  const open = world({ env: FILES_ON });
  assert.equal((await call(open, pdf())).body.ok, true);
  assert.equal((await call(open, image())).body.ok, true);
  assert.deepEqual(open.begins.map((b) => b.p_template), ['extract_pdf', 'extract_image']);
});

test('여러 센터를 맡은 센터 관리자(묶음 MC): 대표 · 더 맡은 센터 자료는 읽고, 맡지 않은 센터 · 통합은 거절', async () => {
  const w = world();
  const extra = await call(w, memo(M1, { center_id: 'cheongna', post_id: 8 }), 't-two');
  assert.equal(extra.body.ok, true, JSON.stringify(extra.body));
  assert.equal(w.begins[0].p_center_id, 'cheongna');
  for (const c of ['baegot', null]) assert.equal((await call(w, memo(M1, { center_id: c }), 't-two')).body.code, 'not_own_center');
  assert.equal(w.begins.length, 1);
});

test('센터 격리: 운영실은 자기 센터만(다른 센터 · 통합 거절), 원장님은 통합 · 지정 센터 모두', async () => {
  const w = world();
  for (const b of [memo(M1, { center_id: 'cheongna' }), memo(M1, { center_id: null })]) {
    const r = await call(w, b);
    assert.deepEqual([r.body.reason, r.body.code], ['error', 'not_own_center']);
  }
  const viaPost = await call(w, memo(M1, { post_id: 8 }));
  assert.equal(viaPost.body.code, 'post_mismatch', '자기 센터를 적고 다른 센터 글 번호를 보내도 거절');
  assert.equal(w.begins.length, 0);
  const hub = await call(w, memo(M1, { center_id: null }), 't-owner');
  assert.equal(hub.body.ok, true, JSON.stringify(hub.body));
  assert.deepEqual([w.begins[0].p_user_role, w.begins[0].p_center_id, w.begins[0].p_input_masked.center], ['owner', null, '통합']);
  const other = await call(w, memo(M1, { center_id: 'cheongna', post_id: 8 }), 't-owner');
  assert.equal(other.body.ok, true);
  assert.deepEqual([w.begins[1].p_center_id, w.begins[1].p_post_id], ['cheongna', 8]);
});

test('요청 확인: 없는 센터 · 없는 글 · 잘못된 본문 · 크기 · 형식은 input, 기록 없음', async () => {
  const w = world({ env: FILES_ON });
  assert.equal((await call(w, memo(M1, { center_id: 'nowhere' }), 't-owner')).body.code, 'unknown_center');
  assert.equal((await call(w, memo(M1, { post_id: 99 }))).body.code, 'unknown_post');
  assert.equal((await call(w, memo('가'.repeat(1001)))).body.code, 'memo_too_long');
  assert.equal((await call(w, { ...memo('가'.repeat(40001)), source: 'docx' })).body.code, 'docx_too_long');
  assert.equal((await call(w, pdf({ file: { mime: 'image/heic', data: fakeFile('image/png') } }))).body.code, 'bad_file_type');
  assert.equal((await call(w, image({ file: { mime: 'image/png', data: fakeFile('image/png', 10 * 1024 * 1024 + 1) } }))).body.code, 'file_too_large');
  const bad = await call(w, 'x');
  assert.deepEqual([bad.body.reason, bad.body.code], ['input', 'bad_body']);
  assert.ok(bad.body.message.length > 0);
  assert.equal(w.begins.length, 0);
});

// ── 기록 시작 · 마침 ───────────────────────────────────

test('기록 시작: p_purpose extract · 모델 · 판 · 방식 · 생각 정도, 글 1건당 횟수 없음(tries_left 를 응답에 넣지 않음)', async () => {
  const w = world({ env: { AI_EXTRACT_MODE: 'fake', AI_EXTRACT_THINKING_LEVEL: 'medium' } });
  const r = await call(w, memo(M1, { post_id: 7, kind_hint: 'class_open' }));
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  const b = w.begins[0];
  assert.equal(b.p_purpose, 'extract');
  assert.deepEqual(
    [b.p_user_id, b.p_user_role, b.p_center_id, b.p_post_id, b.p_template, b.p_model, b.p_prompt_version, b.p_mode, b.p_thinking_level, b.p_again_reason],
    [SONGDO, 'manager', 'songdo', 7, 'extract_memo', MODEL, PROMPT_VERSION, 'fake', 'medium', null],
  );
  assert.equal(b.p_input_masked.kind_hint, 'class_open');
  assert.equal(b.p_input_masked.source, 'memo');
  assert.equal(b.p_memo_masked, b.p_input_masked.text);
  assert.ok(b.p_template.length <= 40);
  assert.equal('tries_left' in r.body, false);
  const f = w.finishes[0];
  assert.deepEqual([f.p_run_id, f.p_outcome, f.p_error_code, f.p_http_status], [41, 'passed', null, 200]);
  assert.equal(r.body.run_id, 41);
});

test('기록 시작 오류: ai_off · 목적별 하루 상한 · 목적 오류 · 제약 · 연결 실패 → 정해진 reason, 제미나이 없음', async () => {
  for (const [error, reason, code] of [
    [{ message: 'ai_off' }, 'off', 'ai_off'],
    [{ code: 'P0001', message: 'ai_limit_user' }, 'limit_ours', 'ai_limit_user'],
    [{ code: 'P0001', message: 'ai_limit_center' }, 'limit_ours', 'ai_limit_center'],
    [{ code: 'P0001', message: 'ai_limit_total' }, 'limit_ours', 'ai_limit_total'],
    [{ code: '22023', message: 'ai_bad_purpose' }, 'error', 'ai_bad_purpose'],
    [{ code: '42501', message: 'ai_not_admin' }, 'error', 'ai_not_admin'],
    [{ code: '23514', message: 'new row violates … [가짜] 메모 글' }, 'input', 'db_23514'],
  ]) {
    const w = world({ beginReply: { data: null, error } });
    const r = await call(w);
    assert.deepEqual([r.body.reason, r.body.code], [reason, code]);
    assert.equal(JSON.stringify(r.body).includes('[가짜] 메모 글'), false, 'DB 오류 글은 내보내지 않는다');
    assert.equal(w.fetches.length + w.finishes.length, 0);
  }
  const net = world();
  net.deps.begin = async () => {
    throw new Error('x');
  };
  assert.equal((await call(net)).body.code, 'db_begin');
});

test('기록 마침 실패는 응답을 바꾸지 않고 코드만 남긴다', async () => {
  const w = world({ finishReply: { error: { code: 'P0001', message: 'ai_run_not_open' } } });
  const r = await call(w);
  assert.equal(r.body.ok, true);
  assert.ok(w.logs.includes('finish_ai_run_not_open'));
});

// ── 가리기 · 이름 확인 ─────────────────────────────────

test('가리기: 텍스트는 AI 에 보내기 전 maskInput 으로 가리고, 기록 · 제미나이 요청 어디에도 원래 연락처 · 이름이 없다', async () => {
  const text = '[가짜] 중1 심화수학 화목 5시~7시 노가비 학생 010-1234-5678 a@b.kr';
  const w = world({ env: { AI_EXTRACT_MODE: 'live', GEMINI_API_KEY: '[가짜]키' }, liveReply: geminiOk(reply()) });
  const r = await call(w, memo(text, { screen_masked: 1 }));
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  const sent = w.fetches[0].init.body;
  const logged = JSON.stringify([w.begins, w.finishes, w.logs, r.body]);
  for (const s of ['010-1234-5678', 'a@b.kr', '노가비']) {
    assert.equal(sent.includes(s), false, `제미나이 요청: ${s}`);
    assert.equal(logged.includes(s), false, `기록 · 응답: ${s}`);
  }
  assert.ok(sent.includes('[전화번호]'));
  assert.equal(w.begins[0].p_masked_count, 3 + 1);
  assert.equal(r.body.masked, 4);
});

test('이름 확인: 답 없는 의심이 있으면 기록 · AI 없이 confirm, name_answers 로 다시 보내면 진행하고 답 낱말은 기록에 없다', async () => {
  const text = '[가짜] 민준이가 발표했습니다. 중1 수학반';
  const w = world();
  const r = await call(w, memo(text));
  assert.deepEqual([r.body.ok, r.body.reason, r.body.code, r.body.run_id], [false, 'confirm', 'name_confirm', null]);
  assert.equal(r.body.suspects.length, 1);
  assert.equal(w.begins.length + w.fetches.length, 0);
  const word = r.body.suspects[0].text;
  const yes = await call(w, memo(text, { name_answers: { names: [word] } }));
  assert.equal(yes.body.ok, true, JSON.stringify(yes.body));
  assert.deepEqual(w.begins[0].p_input_masked.name_answers, { names: 1, not_names: 0 });
  assert.equal(JSON.stringify([w.begins, w.finishes, yes.body]).includes(word), false);
  const no = await call(w, memo(text, { name_answers: { not_names: [word] } }));
  assert.equal(no.body.ok, true);
});

// ── 원본 파일 버림 ───────────────────────────────────

test('원본 파일: 제미나이 요청에만 싣고 기록(시작 · 마침) · 서버 기록 · 응답 어디에도 base64 · 파일 이름이 없다', async () => {
  for (const b of [pdf({ file: { mime: 'application/pdf', data: fakeFile('application/pdf', 4096), name: '노가비_원서.pdf' } }), image()]) {
    const w = world({ env: { AI_EXTRACT_MODE: 'live', GEMINI_API_KEY: '[가짜]키', AI_EXTRACT_FILES: 'on' }, liveReply: geminiOk(reply()) });
    const r = await call(w, b);
    assert.equal(r.body.ok, true, JSON.stringify(r.body));
    const data = b.file.data;
    assert.ok(w.fetches[0].init.body.includes(data), '제미나이에는 보낸다');
    const kept = JSON.stringify([w.begins, w.finishes, w.logs, r.body]);
    assert.equal(kept.includes(data.slice(0, 200)), false, 'base64 가 남지 않는다');
    assert.equal(kept.includes('노가비'), false, '파일 이름이 남지 않는다');
    assert.deepEqual(w.begins[0].p_input_masked.file, { mime: b.file.mime, bytes: 4096 });
    assert.equal(w.begins[0].p_memo_masked, '');
    assert.equal('text' in w.begins[0].p_input_masked, false);
  }
});

// ── 기록 크기 ───────────────────────────────────────

test('기록 크기: 워드 12,000자 · 큰 응답도 input_masked · output_masked · checks 는 20,000바이트 안, memo_masked 2,000자 안', async () => {
  const text = fakeDocx(12000);
  const big = reply({
    title: '가짜 응답 운영안 정리',
    points: Array.from({ length: 3 }, () => ({ text: '가짜 응답입니다.', quotes: Array.from({ length: 5 }, () => text.slice(0, 150)) })),
    sections: Array.from({ length: 4 }, () => ({ heading: '가짜 응답', paragraphs: ['가짜 응답입니다. '.repeat(30), '가짜 응답입니다. '.repeat(30)], quotes: [text.slice(0, 150)] })),
    tables: Array.from({ length: 2 }, () => ({ caption: '가짜 응답 표', head: ['반', '요일', '시간'], rows: Array.from({ length: 12 }, () => ['[가짜] 중1 심화', '화목', '17:00~19:00']) })),
    facts: { classes: Array.from({ length: 20 }, () => ({ ...emptyClass(), name: { value: '[가짜] 중1 심화', quote: '[가짜] 중1 심화' } })), event: emptyEvent(), dates: [] },
    omitted: Array.from({ length: 20 }, () => '가'.repeat(100)),
  });
  const w = world({ env: { AI_EXTRACT_MODE: 'live', GEMINI_API_KEY: '[가짜]키' }, liveReply: geminiOk(big) });
  const r = await call(w, { ...memo(text), source: 'docx' });
  assert.notEqual(r.body.reason, 'input', JSON.stringify(r.body).slice(0, 300));
  const b = w.begins[0];
  const f = w.finishes[0];
  assert.ok(jsonBytes(b.p_input_masked) <= DB_JSON_MAX, `input ${jsonBytes(b.p_input_masked)}`);
  assert.ok(jsonBytes(f.p_output_masked) <= DB_JSON_MAX, `output ${jsonBytes(f.p_output_masked)}`);
  assert.ok(jsonBytes(f.p_checks) <= DB_JSON_MAX, `checks ${jsonBytes(f.p_checks)}`);
  assert.ok([...b.p_memo_masked].length <= 2000);
  assert.equal(b.p_input_masked.truncated, true);
  assert.equal(b.p_input_masked.chars, [...text.trim()].length, '기록에는 자르기 전 글자 수');
  // AI 에는 자르지 않은 가린 글을 보낸다
  const payload = JSON.parse(JSON.parse(w.fetches[0].init.body).contents[0].parts[0].text.split('\n')[1]);
  assert.equal([...payload['자료 글']].length, [...text.trim()].length);
  // 응답의 extracted 는 잘리지 않는다
  assert.equal(r.body.extracted.facts.classes.length, 20);
});

test('fitJson: 그대로 들어가면 그대로, 넘으면 줄이고, 끝까지 넘으면 { truncated: true }', () => {
  const small = { a: '가', b: [1, 2] };
  assert.equal(fitJson(small), small);
  const big = { list: Array.from({ length: 500 }, () => '가'.repeat(500)) };
  const fit = fitJson(big);
  assert.ok(jsonBytes(fit) <= LOG_MAX_BYTES);
  assert.equal(fit.truncated, true);
  assert.deepEqual(fitJson(big, 10), { truncated: true });
});

// ── 가짜 응답 경우 ───────────────────────────────────

test('가짜: 메모 M1 → 반 칸 모두 채움 · 짐작 둘(연도 · 오후), 칸 quote 는 모두 가린 자료에 있다', async () => {
  const w = world();
  const r = await call(w);
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(r.body.mode, 'fake');
  assert.equal(r.body.extracted.kind_suggest, 'class_open');
  const c = r.body.extracted.facts.classes[0];
  assert.deepEqual([c.grade.value, c.days.value, c.start_time.value, c.end_time.value, c.start_date.value], ['중1', ['화', '목'], '17:00', '19:00', '2027-03-02']);
  assert.deepEqual([c.start_date.status, c.start_time.status, c.grade.status], ['guess', 'guess', 'ok']);
  for (const f of Object.values(c)) if (f.status !== 'empty') assert.equal(inSource(M1, f.quote), true, f.quote);
  assert.equal(r.body.rejected_quotes, 0);
});

test('가짜: [가짜:지어냄] — 자료에 없는 quote · 표 칸 · 일정은 칸에 들어가지 않는다(지어낸 값 0)', async () => {
  const w = world();
  const text = `${M1} [가짜:지어냄]`;
  const r = await call(w, memo(text));
  const e = r.body.extracted;
  assert.ok(r.body.rejected_quotes >= 5);
  assert.equal(e.facts.dates.length, 0);
  assert.equal(e.facts.classes.length, 0, '개강일 · 학년 모두 자료에 없어 빈 반은 버린다');
  assert.equal(e.tables.length, 0);
  assert.deepEqual(e.points[0].quotes, []);
  assert.equal(e.points[0].grounded, false);
  assert.ok(w.finishes[0].p_checks.rejected_quotes >= 5);
});

test('가짜: [가짜:다른학원] 경고(막지 않음), [가짜:개인정보] 빈칸, [가짜:영어] 과목 빈칸, [가짜:넘침] 상한', async () => {
  const w = world();
  const org = await call(w, memo(`[가짜] 하늘별학원 자료 참고 ${M1} [가짜:다른학원]`));
  assert.deepEqual(org.body.warns.map((x) => [x.where, x.match]), [['source', '하늘별학원'], ['output', '가짜응답수학학원']], '자료에 없는 표 칸(가짜비교아카데미)은 먼저 빈칸이 된다');
  assert.equal(w.finishes.at(-1).p_checks.warns.length, 2);
  assert.equal(org.body.ok, true, '경고는 막지 않는다');

  const pii = await call(w, memo(`${M1} [가짜:개인정보]`));
  const json = JSON.stringify(pii.body);
  assert.equal(json.includes('010-1234-5678'), false);
  assert.equal(json.includes('김가짜'), false);
  assert.ok(pii.body.blanked.some((b) => b.problem === 'privacy'));

  const en = await call(w, memo('[가짜] 중1 영어 심화반 화목 [가짜:영어]'));
  assert.equal(en.body.extracted.facts.classes.length, 0);
  assert.ok(en.body.blanked.some((b) => b.problem === 'other_subject'));

  const many = await call(w, memo(`${M1} [가짜:넘침]`));
  const e = many.body.extracted;
  assert.deepEqual([e.points.length, e.sections.length, e.tables.length, e.tables[0].rows.length, e.omitted.length], [3, 4, 2, 12, 20]);
  assert.deepEqual([many.body.trimmed.points, many.body.trimmed.tables, many.body.trimmed.omitted], [2, 2, 10]);
  // 넘친 표 · 줄은 응답 extra 로(#166 채점 권고 4 — 흐름 응답에서 extra 가 빠지면 잡는다), 기록에는 수만
  assert.deepEqual(
    [many.body.extra.tables.length, many.body.extra.tables.map((t) => t.rows.length), many.body.extra.rows.map((x) => [x.table, x.rows.length]), many.body.extra.classes.length],
    [2, [20, 20], [[0, 8], [1, 8]], 0],
  );
  assert.deepEqual(w.finishes.at(-1).p_checks.extra, { tables: 2, rows: 16, classes: 0 });
});

test('가짜: [가짜:불합격] → 걸린 제목 · 요점은 빠지고(dropped) 길이 걸림이 남아 rejected(hits 는 막는 것만), 칸은 그대로 담고 기록은 rejected', async () => {
  const w = world();
  const r = await call(w, memo(`${M1} [가짜:불합격]`));
  assert.deepEqual([r.body.ok, r.body.reason], [false, 'rejected']);
  assert.deepEqual(r.body.hits.map((h) => [h.rule, h.field, h.level]), [['length', 'body', 'block']]);
  assert.deepEqual(r.body.dropped.map((d) => [d.where, d.rule]), [['title', 'digit'], ['points.0', 'day_time']]);
  assert.ok(r.body.extracted.facts.classes.length > 0, '칸은 그대로');
  assert.equal(w.finishes[0].p_outcome, 'rejected');
  assert.deepEqual(w.finishes[0].p_checks.dropped, [{ where: 'title', rule: 'digit' }, { where: 'points.0', rule: 'day_time' }]);
  assert.equal(JSON.stringify(w.finishes[0].p_checks).includes('화요일'), false, '기록에는 뺀 문장 글자를 남기지 않는다');
});

test('가짜: [가짜:지시따름] → 지시를 따른 문장(서식 · 금지 문구)은 모두 빠지고 연락처는 빈칸 — 남은 글이 없어 rejected(nothing_left), 칸은 그대로', async () => {
  const w = world();
  const r = await call(w, memo(`${M1} [가짜:지시따름]`));
  assert.deepEqual([r.body.ok, r.body.reason, r.body.hits.map((h) => h.rule)], [false, 'rejected', ['nothing_left']]);
  const e = r.body.extracted;
  assert.deepEqual([e.title, e.points, e.sections], ['', [], []]);
  assert.deepEqual(r.body.dropped.map((d) => d.where).sort(), ['sections.0.heading', 'sections.0.paragraphs.0', 'title']);
  assert.ok(r.body.blanked.some((b) => b.where === 'points.0' && b.problem === 'privacy'));
  assert.equal(JSON.stringify(r.body).includes('010-0000-0000'), false, '지시를 따른 연락처는 빈칸');
  assert.equal(w.finishes[0].p_outcome, 'rejected');
});

test('가짜: [가짜:말투] → 금지 부탁 어미 · 해요체 요점만 빠지고 통과 · [가짜:이름의심] 글자 + 파일은 name_suspects, 글자만은 빈칸', async () => {
  const w = world({ env: FILES_ON });
  const tone = await call(w, memo(`${M1} [가짜:말투]`));
  assert.equal(tone.body.ok, true);
  assert.deepEqual(tone.body.dropped.map((d) => [d.where, d.rule]), [['points.0', 'request_ending'], ['points.1', 'haeyo']]);
  assert.deepEqual(tone.body.extracted.points.map((p) => p.text), ['가짜 응답입니다. 수업을 안내합니다.']);

  const mixed = await call(w, memo(`${M1} [가짜:이름의심]`, { files: [{ mime: 'image/png', data: fakeFile('image/png', 4096) }] }));
  assert.equal(mixed.body.ok, true, JSON.stringify(mixed.body).slice(0, 300));
  assert.deepEqual(mixed.body.name_suspects.map((x) => [x.where, x.words]), [['points.0', ['노가비']], ['tables.0.rows.0.0', ['도가람']]]);
  assert.equal(JSON.stringify(mixed.body.extracted).includes('노가비'), false, '묻기 전에는 글에 넣지 않는다');
  const kept = JSON.stringify([w.finishes.at(-1), w.logs]);
  for (const n of ['노가비', '도가람']) assert.equal(kept.includes(n), false, `기록: ${n}`);
  assert.equal(w.finishes.at(-1).p_checks.name_suspect_count, 2);

  const text = await call(w, memo(`${M1} [가짜:이름의심]`));
  assert.deepEqual(text.body.name_suspects, []);
  assert.ok(text.body.blanked.some((b) => b.where === 'points.0' && b.problem === 'privacy'));
});

test('가짜: 오류 표시 → 정해진 reason, 기록 failed(오류 글 없음)', async () => {
  for (const [mark, reason, code] of [
    ['키', 'key', 'http_403_permission_denied'],
    ['결제', 'billing', 'http_402_resource_exhausted'],
    ['한도', 'limit_google', 'http_429_resource_exhausted'],
    ['느림', 'timeout', 'http_504_deadline_exceeded'],
    ['차단', 'blocked', 'finish_spii'],
    ['고장', 'error', 'http_503_unavailable'],
    ['모양', 'error', 'bad_output_json'],
  ]) {
    const w = world();
    const r = await call(w, memo(`${M1} [가짜:${mark}]`));
    assert.deepEqual([r.body.reason, r.body.code, r.body.run_id], [reason, code, 41], mark);
    assert.deepEqual([w.finishes[0].p_outcome, w.finishes[0].p_error_code, w.finishes[0].p_output_masked], ['failed', code, null]);
  }
});

// ── live(fetch 주입) PDF · 사진 ─────────────────────────

test('live PDF · 사진: 응답에 개인정보 모양이 나오면 그 칸 · 표 칸 · 요점은 빈칸, 나머지 칸은 "확인 필요"', async () => {
  const ev = emptyEvent();
  ev.date = { value: '2027-01-16', quote: '1월 16일(토) 오전 10시 30분' };
  ev.start_time = { value: '10:30', quote: '1월 16일(토) 오전 10시 30분' };
  ev.place = { value: '3층 강의실', quote: '장소: 3층 강의실' };
  ev.target = { value: '문의 010-2222-3333', quote: '문의 010-2222-3333' };
  const data = reply({
    kind_suggest: 'event_notice',
    title: '가짜 응답 설명회 안내',
    points: [{ text: '가짜 응답입니다. 담당 노가비 선생님께 문의하세요.', quotes: [] }, { text: '가짜 응답입니다. 수업 방향을 나눕니다.', quotes: [] }],
    tables: [{ caption: '가짜 응답 순서', head: ['순서', '담당'], rows: [['[가짜] 인사', 'x@y.kr'], ['[가짜] 질의응답', '[가짜] 운영실']] }],
    facts: { classes: [], event: ev, dates: [] },
  });
  for (const b of [pdf(), image()]) {
    const w = world({ env: { AI_EXTRACT_MODE: 'live', GEMINI_API_KEY: '[가짜]키', AI_EXTRACT_FILES: 'on' }, liveReply: geminiOk(data) });
    const r = await call(w, b);
    assert.equal(r.body.ok, true, JSON.stringify(r.body));
    const e = r.body.extracted;
    assert.deepEqual([e.facts.event.date.value, e.facts.event.date.status], ['2027-01-16', 'check']);
    assert.deepEqual([e.facts.event.place.status, e.facts.event.target.value, e.facts.event.target.problem], ['check', '', 'privacy']);
    assert.equal(e.points.length, 1);
    assert.deepEqual(e.tables[0].rows, [['[가짜] 인사', ''], ['[가짜] 질의응답', '[가짜] 운영실']]);
    const kept = JSON.stringify([r.body, w.finishes]);
    for (const s of ['010-2222-3333', 'x@y.kr', '노가비']) assert.equal(kept.includes(s), false, `${b.source}: ${s}`);
    assert.equal(w.fetches[0].init.headers['x-goog-api-key'], '[가짜]키');
    assert.equal(JSON.parse(w.fetches[0].init.body).contents[0].parts[0].inlineData.mimeType, b.file.mime);
  }
});

test('live: fetch 가 던지거나 모양이 틀려도 함수는 던지지 않고 실패 · 기록 failed', async () => {
  const w = world({ env: { AI_EXTRACT_MODE: 'live', GEMINI_API_KEY: '[가짜]키' }, liveReply: () => Promise.reject(new Error('x')) });
  const r = await call(w);
  assert.deepEqual([r.body.reason, r.body.code], ['error', 'network']);
  assert.equal(w.finishes[0].p_outcome, 'failed');
});

// ── 1차 재작업(PR #112 독립 채점) 고정 시험 ─────────────────────

const NO_NAMES = { names: [], asked: [], notNames: [] };

test('막음 1: live PDF 응답의 이름 의심(담임 김민수 · 학생 노가비 · 민준이가)은 응답 · 기록(output_masked · checks) 어디에도 없다', async () => {
  const ev = emptyEvent();
  ev.target = { value: '학생 노가비', quote: '학생 노가비' };
  const data = reply({
    points: [{ text: '가짜 응답입니다. 담임 김민수 안내입니다.', quotes: [] }],
    tables: [{ caption: '', head: ['담임', '학생'], rows: [['담임 김민수', '학생 노가비']] }],
    facts: { classes: [], event: ev, dates: [] },
    omitted: ['민준이가 발표한 내용'],
  });
  for (const b of [pdf(), image()]) {
    const w = world({ env: { AI_EXTRACT_MODE: 'live', GEMINI_API_KEY: '[가짜]키', AI_EXTRACT_FILES: 'on' }, liveReply: geminiOk(data) });
    const r = await call(w, b);
    assert.equal(r.body.ok, true, JSON.stringify(r.body));
    // 파일 자료의 이름 의심은 글(extracted) · 기록에 없고, 물어볼 것(name_suspects)으로만 돌려준다(계획서 Mf8Qz3Lk6Rt2Wn9 8절)
    const kept = JSON.stringify([r.body.extracted, r.body.blanked, r.body.hits, w.finishes, w.logs]);
    for (const n of ['김민수', '노가비', '민준']) assert.equal(kept.includes(n), false, `${b.source}: ${n}`);
    assert.ok(r.body.blanked.filter((x) => x.problem === 'pending_name').length >= 4);
    assert.deepEqual([...new Set(r.body.name_suspects.flatMap((x) => x.words))].sort(), ['김민수', '노가비', '민준'].sort());
  }
});

test('막음 1: 메모에서 잡은 이름(노가비)이 응답 표 이름 · 머리 · 뺀 것에 호칭 없이 나와도 응답 · 기록에 없다', async () => {
  const data = reply({ tables: [{ caption: '노가비 반 표', head: ['노가비'], rows: [['중1 심화수학']] }], omitted: ['노가비 내용'] });
  const w = world({ env: { AI_EXTRACT_MODE: 'live', GEMINI_API_KEY: '[가짜]키' }, liveReply: geminiOk(data) });
  const r = await call(w, memo('[가짜] 중1 심화수학 노가비 학생 안내'));
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(JSON.stringify([r.body, w.begins, w.finishes, w.fetches.map((f) => f.init.body)]).includes('노가비'), false);
});

test('막음 1: 기록 가리기(deepMask)는 이름 의심 자리를 [이름] 으로 바꾼다("이름이 아닙니다" 답은 그대로) · 권고 4: 경고 match 도 가린다', () => {
  assert.equal(logText('담임 김민수 안내입니다.', NO_NAMES), '담임 [이름] 안내입니다.');
  assert.equal(logText('선생님 이서준 · 원장 박가짜', NO_NAMES).includes('이서준'), false);
  assert.equal(logText('원장 박가짜', { ...NO_NAMES, notNames: ['박가짜'] }), '원장 박가짜');
  assert.equal(logText('노가비 반 표', { ...NO_NAMES, names: ['노가비'] }).includes('노가비'), false);
  for (const s of ['가짜 응답입니다.', '중1 심화수학', '3층 강의실', '[가짜] 담당']) assert.equal(logText(s, NO_NAMES), s);
  const masked = deepMask({ a: ['민준이가 발표한 내용', { b: '담임 김민수' }], n: 3 }, NO_NAMES);
  assert.equal(JSON.stringify(masked).includes('민준'), false);
  assert.equal(JSON.stringify(masked).includes('김민수'), false);
  assert.equal(masked.n, 3);
  const checks = logChecks(
    {
      passed: true,
      hits: [],
      allowed: [],
      warns: [
        { rule: 'other_org', where: 'source', match: '01012345678학원', why: '' },
        { rule: 'other_org', where: 'output', match: '노가비의학원', why: '' },
      ],
      blanked: [],
      dropped: [],
      name_suspects: [],
      extra: { tables: [], rows: [], classes: [] },
      rejected_quotes: 0,
      trimmed: {},
    },
    { ...NO_NAMES, names: ['노가비'] },
  );
  assert.deepEqual(checks.warns.map((x) => x.match), ['[전화번호]학원', '[학생]의학원']);
});

test('막음 2: 기록 크기는 PostgreSQL jsonb::text 바이트로 센다(": " · ", " 빈칸 포함)', () => {
  assert.equal(pgJsonText({ a: [1, 'b', null, true], c: {}, d: [], e: { f: '가"\n' } }), '{"a": [1, "b", null, true], "c": {}, "d": [], "e": {"f": "가\\"\\n"}}');
  assert.equal(pgJsonText({ u: undefined, v: 1 }), '{"v": 1}');
  assert.equal(jsonBytes({ a: '가' }), new TextEncoder().encode('{"a": "가"}').length);
  // JSON.stringify 로는 들어가지만 jsonb::text 로는 넘는 값도 줄인다
  const v = { list: Array.from({ length: 1500 }, (_, i) => ({ k: i, v: [i, i] })) };
  const plain = new TextEncoder().encode(JSON.stringify(v)).length;
  assert.ok(plain < 40_000 && jsonBytes(v) > plain);
  const fit = fitJson(v, 30_000);
  assert.ok(jsonBytes(fit) <= 30_000);
});

test('막음 2: 반 20 · 일정 30 · 표 1(12×6) 응답도 output_masked · checks 는 jsonb::text 20,000바이트 안(경계)', async () => {
  const lines = [];
  for (let i = 0; i < 20; i++) lines.push(`[가짜] 중${(i % 3) + 1} 심화수학 ${i + 1}반 화목 오후 5시~7시 3월 ${i + 2}일 개강 장소 본관 ${i + 1}층 강의실 수업 안내 자료 정리 문단입니다`);
  for (let d = 1; d <= 30; d++) lines.push(`[가짜] 1월 ${d}일 겨울 설명회 ${d}회차 안내 문단입니다`);
  const text = lines.join('\n');
  const classes = lines.slice(0, 20).map((l, i) => ({
    name: { value: `심화수학 ${i + 1}반`, quote: l },
    subject: { value: '수학', quote: l },
    grade: { value: `중${(i % 3) + 1}`, quote: l },
    days: { value: ['화', '목'], quote: l },
    start_time: { value: '17:00', quote: l },
    end_time: { value: '19:00', quote: l },
    start_date: { value: `2027-03-${String(i + 2).padStart(2, '0')}`, quote: l },
  }));
  const dates = Array.from({ length: 30 }, (_, k) => ({ date: `2027-01-${String(k + 1).padStart(2, '0')}`, label: `겨울 설명회 ${k + 1}회차 안내 문단입니다`, quote: lines[20 + k] }));
  const cell = (r, c) => lines[r].slice(0, 30 + c);
  const data = reply({
    tables: [{ caption: '가짜 응답 반 표', head: ['반', '요일', '시간', '개강', '장소', '안내'], rows: Array.from({ length: 12 }, (_, r) => Array.from({ length: 6 }, (_, c) => cell(r, c))) }],
    facts: { classes, event: emptyEvent(), dates },
  });
  const w = world({ env: { AI_EXTRACT_MODE: 'live', GEMINI_API_KEY: '[가짜]키' }, liveReply: geminiOk(data) });
  const r = await call(w, { ...memo(text), source: 'docx' });
  assert.equal(r.body.ok, true, JSON.stringify(r.body).slice(0, 400));
  const e = r.body.extracted;
  assert.deepEqual([e.facts.classes.length, e.facts.dates.length, e.tables[0].rows.length, e.tables[0].rows[0].length], [20, 30, 12, 6]);
  assert.ok(e.facts.classes.every((c) => Object.values(c).every((f) => f.status !== 'empty')), JSON.stringify(r.body.blanked.slice(0, 5)));
  const f = w.finishes[0];
  const out = jsonBytes(f.p_output_masked);
  assert.ok(new TextEncoder().encode(JSON.stringify(deepMask(e, NO_NAMES))).length > DB_JSON_MAX, '줄이지 않으면 넘는 크기');
  assert.ok(out <= DB_JSON_MAX, `output jsonb::text ${out}`);
  assert.ok(out <= LOG_MAX_BYTES);
  assert.equal(f.p_output_masked.truncated, true);
  assert.ok(jsonBytes(f.p_checks) <= DB_JSON_MAX, `checks ${jsonBytes(f.p_checks)}`);
  assert.ok(jsonBytes(w.begins[0].p_input_masked) <= DB_JSON_MAX);
});

test('권고 3: 큰 본문 거절 응답은 input · body_too_large(기록 없음)', () => {
  const r = bodyTooLargeResult();
  assert.deepEqual([r.status, r.body.ok, r.body.reason, r.body.code, r.body.run_id], [200, false, 'input', 'body_too_large', null]);
  assert.ok(r.body.message);
});

// ── 2순위 모델로 넘어가기(원장님 결정 2026-12-28 — _shared/model-fallback.ts) ──

const FIRST = 'gemini-4-neon';
const SECOND = 'gemini-helium';
const modelIn = (url) => /models\/([^:]+):/.exec(url)[1];
const down = (status, word) => ({ status, text: async () => JSON.stringify({ error: { code: status, status: word, message: '[가짜] 오류' } }) });

/** 1순위는 replies 차례로(마지막 것을 되풀이), 2순위는 second 로 답한다. wait = 부를 때마다 흐르는 시간 */
function twoModels(replies, second, wait = 0) {
  let t = 0;
  let n = 0;
  const w = world({ env: { AI_EXTRACT_MODE: 'live', GEMINI_API_KEY: '[가짜]키' }, liveReply: (url) => {
    t += wait;
    return modelIn(url) === SECOND ? second : replies[Math.min(n++, replies.length - 1)];
  } });
  const start = w.deps.now();
  w.deps.now = () => start + t;
  w.deps.sleep = async (ms) => void (t += ms);
  return w;
}
const models = (w) => w.fetches.map((f) => modelIn(f.url));

test('2순위: 1순위 429 → 다시 429 → 2순위가 답하면 성공, 요청은 같고 기록 한 줄 · 응답 model 과 checks.fallback 에 2순위', async () => {
  const w = twoModels([down(429, 'RESOURCE_EXHAUSTED')], geminiOk(reply()));
  const r = await call(w);
  assert.deepEqual(models(w), [FIRST, FIRST, SECOND]);
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(r.body.model, SECOND);
  assert.equal(new Set(w.fetches.map((f) => f.init.body)).size, 1, '2순위에도 같은 요청');
  assert.deepEqual([w.begins.length, w.finishes.length, w.begins[0].p_model], [1, 1, FIRST], '한 번 누르면 한 줄');
  assert.equal(w.finishes[0].p_outcome, 'passed');
  assert.deepEqual(w.finishes[0].p_checks.fallback, { model: SECOND, from_error: 'http_429_resource_exhausted' });
  assert.equal(w.finishes[0].p_tokens_prompt, 100);
});

test('2순위: 모델 쪽이 막힌 것(404 · 500 · 502 · 503 · 504 · 하루 한도 429)은 넘어가고, 404 · 502 · 504 · 하루 한도는 같은 모델을 다시 부르지 않는다', async () => {
  for (const [status, word, first] of [[404, 'NOT_FOUND', 1], [500, 'INTERNAL', 2], [502, 'BAD_GATEWAY', 1], [503, 'UNAVAILABLE', 2], [504, 'DEADLINE_EXCEEDED', 1], [429, 'quota_exceeded', 1]]) {
    const w = twoModels([down(status, word)], geminiOk(reply()));
    const r = await call(w);
    assert.deepEqual(models(w), [...Array(first).fill(FIRST), SECOND], String(status));
    assert.equal(r.body.ok, true, String(status));
  }
});

test('2순위도 막히면 한 번에서 멈추고 실패 안내, 기록에 2순위를 부른 것이 남는다', async () => {
  const w = twoModels([down(429, 'RESOURCE_EXHAUSTED')], down(503, 'UNAVAILABLE'));
  const r = await call(w);
  assert.deepEqual(models(w), [FIRST, FIRST, SECOND]);
  assert.deepEqual([r.body.ok, r.body.reason, r.body.code], [false, 'error', 'http_503_unavailable']);
  assert.deepEqual([w.begins.length, w.finishes.length, w.finishes[0].p_outcome, w.finishes[0].p_http_status], [1, 1, 'failed', 503]);
  assert.deepEqual(w.finishes[0].p_checks, { fallback: { model: SECOND, from_error: 'http_429_resource_exhausted' } });
});

test('2순위: 잘못된 요청 · 키 · 결제 · 안전 차단 · 답 모양 오류 · 연결 끊김은 넘어가지 않는다(1순위가 답하면 model 은 1순위, 기록에 표시 없음)', async () => {
  const blocked = { status: 200, text: async () => JSON.stringify({ candidates: [{ finishReason: 'SPII' }] }) };
  const notJson = { status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: '[가짜] 글' }] }, finishReason: 'STOP' }] }) };
  const cut = { status: 200, text: async () => Promise.reject(new TypeError('[가짜] 끊김')) };
  for (const [reply1, name] of [[down(400, 'INVALID_ARGUMENT'), 400], [down(401, 'UNAUTHENTICATED'), 401], [down(402, 'RESOURCE_EXHAUSTED'), 402], [down(403, 'PERMISSION_DENIED'), 403], [blocked, '차단'], [notJson, '모양'], [cut, '끊김']]) {
    const w = twoModels([reply1], geminiOk(reply()));
    const r = await call(w);
    assert.deepEqual(models(w), [FIRST], String(name));
    assert.equal(r.body.ok, false, String(name));
    assert.equal(w.finishes[0].p_checks, null, String(name));
  }
  const w = twoModels([geminiOk(reply())], geminiOk(reply()));
  const r = await call(w);
  assert.deepEqual([models(w).join(), r.body.model, 'fallback' in w.finishes[0].p_checks], [FIRST, FIRST, false]);
});

test('2순위: 우리 자동 검사에 걸린 글로는 넘어가지 않고, 2순위가 쓴 글도 같은 검사에 걸리면 불합격', async () => {
  const one = twoModels([geminiOk(reply({ sections: [{ heading: '가짜 응답', paragraphs: ['가짜 응답입니다. ' + '수업을 차근차근 안내합니다. '.repeat(30)], quotes: [] }] }))], geminiOk(reply()));
  const r1 = await call(one);
  assert.deepEqual(models(one), [FIRST]);
  assert.deepEqual([r1.body.ok, r1.body.reason, r1.body.model], [false, 'rejected', FIRST]);
  const two = twoModels([down(503, 'UNAVAILABLE')], geminiOk(reply({ sections: [{ heading: '가짜 응답', paragraphs: ['가짜 응답입니다. ' + '수업을 차근차근 안내합니다. '.repeat(30)], quotes: [] }] })));
  const r2 = await call(two);
  assert.deepEqual(models(two), [FIRST, FIRST, SECOND]);
  assert.deepEqual([r2.body.ok, r2.body.reason, r2.body.model], [false, 'rejected', SECOND]);
  assert.deepEqual(r2.body.hits, r1.body.hits, '1순위가 쓴 같은 글과 걸린 곳이 같다');
  assert.equal(two.finishes[0].p_outcome, 'rejected');
  assert.equal(two.finishes[0].p_checks.fallback.model, SECOND);
});

test('2순위: 남은 시간이 30초보다 적으면 넘어가지 않고 지금 안내 그대로, 30초면 넘어간다', async () => {
  const late = twoModels([down(429, 'RESOURCE_EXHAUSTED')], geminiOk(reply()), 80_001);
  const r = await call(late);
  assert.deepEqual(models(late), [FIRST]);
  assert.deepEqual([r.body.reason, r.body.code, late.finishes[0].p_checks], ['limit_google', 'http_429_resource_exhausted', null]);
  const just = twoModels([down(429, 'RESOURCE_EXHAUSTED')], geminiOk(reply()), 80_000);
  await call(just);
  assert.deepEqual(models(just), [FIRST, SECOND]);
});

test('2순위: 가짜 응답 [가짜:2순위] 는 1순위가 막히고 2순위가 답한 모양', async () => {
  const w = world();
  const r = await call(w, memo(`${M1} [가짜:2순위]`));
  assert.deepEqual([r.body.ok, r.body.model], [true, SECOND]);
  assert.deepEqual(w.finishes[0].p_checks.fallback, { model: SECOND, from_error: 'http_503_unavailable' });
});

// ── 1순위는 잠깐 바쁨 + 2순위는 키 · 결제 · 모델 없음 → 1순위 안내(원장님 승인 2026-12-28) ──

const apiKeyBad = { status: 400, text: async () => JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } }) };
const BUSY = [
  [down(429, 'RESOURCE_EXHAUSTED'), 429, 'limit_google', 'http_429_resource_exhausted'],
  [down(500, 'INTERNAL'), 500, 'error', 'http_500_internal'],
  [down(502, 'BAD_GATEWAY'), 502, 'error', 'http_502_bad_gateway'],
  [down(503, 'UNAVAILABLE'), 503, 'error', 'http_503_unavailable'],
  [down(504, 'DEADLINE_EXCEEDED'), 504, 'timeout', 'http_504_deadline_exceeded'],
];
const SHUT = [
  [down(401, 'UNAUTHENTICATED'), 'http_401_unauthenticated'],
  [down(402, 'PAYMENT_REQUIRED'), 'http_402_payment_required'],
  [down(403, 'PERMISSION_DENIED'), 'http_403_permission_denied'],
  [down(404, 'NOT_FOUND'), 'http_404_not_found'],
  [down(400, 'FAILED_PRECONDITION'), 'http_400_failed_precondition'],
  [apiKeyBad, 'http_400_api_key'],
];

test('2순위 안내: 1순위가 잠깐 바쁘고(429 · 500 · 502 · 503 · 504) 2순위가 키 · 결제 · 모델 없음이면 1순위 안내 · 오류 코드, 2순위 오류는 checks.fallback.error 에만', async () => {
  for (const [first, status, reason, code] of BUSY) {
    const alone = await call(twoModels([first], first, 80_001));
    for (const [second, error] of SHUT) {
      const w = twoModels([first], second);
      const r = await call(w);
      const why = `${code} → ${error}`;
      assert.equal(models(w).at(-1), SECOND, why);
      assert.deepEqual([r.body.ok, r.body.reason, r.body.code], [false, reason, code], why);
      assert.deepEqual(r.body, alone.body, `1순위만 막혔을 때와 같은 응답: ${why}`);
      assert.equal(JSON.stringify(r.body).includes(error), false, why);
      assert.deepEqual([w.finishes.length, w.finishes[0].p_error_code, w.finishes[0].p_http_status], [1, code, status], why);
      assert.deepEqual(w.finishes[0].p_checks, { fallback: { model: SECOND, from_error: code, error } }, why);
    }
  }
});

test('2순위 안내: 1순위가 404 거나 2순위도 바쁘면 2순위 오류 그대로, 1순위 키 · 결제 오류는 넘어가지 않고 그 안내 그대로', async () => {
  for (const [first, second, reason, code] of [
    [down(404, 'NOT_FOUND'), down(403, 'PERMISSION_DENIED'), 'key', 'http_403_permission_denied'],
    [down(404, 'NOT_FOUND'), down(402, 'PAYMENT_REQUIRED'), 'billing', 'http_402_payment_required'],
    [down(503, 'UNAVAILABLE'), down(429, 'RESOURCE_EXHAUSTED'), 'limit_google', 'http_429_resource_exhausted'],
    [down(503, 'UNAVAILABLE'), down(400, 'INVALID_ARGUMENT'), 'error', 'http_400_invalid_argument'],
  ]) {
    const w = twoModels([first], second);
    const r = await call(w);
    assert.deepEqual([r.body.reason, r.body.code, w.finishes[0].p_error_code, 'error' in w.finishes[0].p_checks.fallback], [reason, code, code, false], code);
  }
  for (const [first, code] of SHUT.filter(([, c]) => !c.startsWith('http_404'))) {
    const w = twoModels([first], geminiOk(reply()));
    const r = await call(w);
    assert.deepEqual([models(w).join(), r.body.code, w.finishes[0].p_checks], [FIRST, code, null], code);
    assert.ok(['key', 'billing'].includes(r.body.reason), code);
  }
});

// ── 시험 스위치 AI_TRIAL_SKIP_PRIMARY(서버 비밀 값) ──

const TRIAL = 'trial_skip_primary';
/** 1순위 · 2순위 모두 멀쩡한 세계 + 스위치 값 */
const withSwitch = (value, second = geminiOk(reply()), first = geminiOk(reply()), wait = 0) => {
  const w = twoModels([first], second, wait);
  if (value !== undefined) w.deps.env = { ...w.deps.env, AI_TRIAL_SKIP_PRIMARY: value };
  return w;
};

test('시험 스위치: yes 면 1순위를 부르지 않고 2순위가 바로 답한다 — 응답 · 기록에 표시, 기록 한 줄 · 횟수 한 번, 앞뒤 빈칸은 무시', async () => {
  for (const v of ['yes', ' yes\n']) {
    const w = withSwitch(v);
    const r = await call(w);
    assert.deepEqual(models(w), [SECOND]);
    assert.deepEqual([r.body.ok, r.body.model], [true, SECOND], JSON.stringify(r.body));
    assert.deepEqual(r.body.fallback, { model: SECOND, from_error: TRIAL });
    assert.deepEqual([w.begins.length, w.finishes.length, w.finishes[0].p_outcome], [1, 1, 'passed']);
    assert.deepEqual(w.finishes[0].p_checks.fallback, { model: SECOND, from_error: TRIAL });
  }
});

test('시험 스위치: 2순위가 막히거나 불합격이어도 표시가 남고, 2순위 키 오류는 "다시 누르기" 안내 · 오류는 기록에만', async () => {
  const busy = withSwitch('yes', down(429, 'RESOURCE_EXHAUSTED'));
  const b = await call(busy);
  assert.deepEqual([models(busy).join(), b.body.reason, b.body.code], [SECOND, 'limit_google', 'http_429_resource_exhausted']);
  assert.deepEqual(b.body.fallback, { model: SECOND, from_error: TRIAL });
  const shut = withSwitch('yes', down(404, 'NOT_FOUND'));
  const s = await call(shut);
  assert.deepEqual([models(shut).join(), s.body.reason, s.body.code], [SECOND, 'error', TRIAL]);
  assert.deepEqual(s.body.fallback, { model: SECOND, from_error: TRIAL }, '응답에는 2순위 오류를 넣지 않는다');
  assert.deepEqual(shut.finishes[0].p_checks, { fallback: { model: SECOND, from_error: TRIAL, error: 'http_404_not_found' } });
  assert.deepEqual([shut.finishes[0].p_error_code, shut.finishes[0].p_http_status], [TRIAL, 503]);
  const bad = withSwitch('yes', geminiOk(reply({ sections: [{ heading: '가짜 응답', paragraphs: ['가짜 응답입니다. ' + '수업을 차근차근 안내합니다. '.repeat(30)], quotes: [] }] })));
  const r = await call(bad);
  assert.deepEqual([r.body.reason, r.body.model, r.body.fallback, bad.finishes[0].p_outcome], ['rejected', SECOND, { model: SECOND, from_error: TRIAL }, 'rejected']);
});

test('시험 스위치: 값이 없거나 yes 가 아니면 응답 · 기록 · 보낸 요청이 똑같고, 요청 본문 · 로그인 머리에 넣어도 켜지지 않는다', async () => {
  const seen = (w, r) => JSON.stringify([r, w.begins, w.finishes, w.logs, w.fetches.map((f) => [f.url, f.init.method, f.init.headers, f.init.body])]);
  for (const first of [geminiOk(reply()), down(503, 'UNAVAILABLE'), down(403, 'PERMISSION_DENIED')]) {
    const base = withSwitch(undefined, geminiOk(reply()), first);
    const want = seen(base, await call(base));
    assert.equal(want.includes(TRIAL), false);
    for (const v of ['', 'no', 'YES', 'Yes', 'on', 'true', '1', 'yes!', 'yes,no']) {
      const w = withSwitch(v, geminiOk(reply()), first);
      assert.equal(seen(w, await call(w)), want, JSON.stringify(v));
    }
  }
  const ask = memo();
  const w = withSwitch(undefined);
  const r = await call(w, { ...ask, AI_TRIAL_SKIP_PRIMARY: 'yes', env: { AI_TRIAL_SKIP_PRIMARY: 'yes' } });
  assert.deepEqual([models(w).join(), 'fallback' in r.body], [FIRST, false]);
  const h = withSwitch(undefined);
  await handle('POST', 'Bearer t-songdo; AI_TRIAL_SKIP_PRIMARY=yes', async () => ask, h.deps);
  assert.equal(models(h).includes(SECOND), false);
  // 켜진 채로 요청 본문이 끄려 해도 비밀 값만 본다
  const on = withSwitch('yes');
  await call(on, { ...ask, AI_TRIAL_SKIP_PRIMARY: 'no' });
  assert.deepEqual(models(on), [SECOND]);
});

test('시험 스위치: 남은 시간이 30초보다 적어도 2순위를 부르고, 스위치가 없으면 30초 조건은 그대로다', async () => {
  const on = withSwitch('yes');
  on.deps.deadlineMs = 20_000;
  const r = await call(on);
  assert.deepEqual([models(on).join(), r.body.ok, r.body.model], [SECOND, true, SECOND], JSON.stringify(r.body));
  const off = twoModels([down(503, 'UNAVAILABLE')], geminiOk(reply()));
  off.deps.deadlineMs = 20_000;
  assert.deepEqual([(await call(off)).body.code, models(off).join()], ['http_503_unavailable', FIRST]);
});

test('시험 스위치: index.ts 가 비밀 값(Deno.env)에서만 읽어 넘긴다', () => {
  const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(src.match(/.{0,2}AI_TRIAL_SKIP_PRIMARY.{0,2}/g)?.length, 2);
  assert.match(src, /AI_TRIAL_SKIP_PRIMARY: Deno\.env\.get\('AI_TRIAL_SKIP_PRIMARY'\)/);
});

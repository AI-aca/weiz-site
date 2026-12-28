/**
 * 수업 살펴보기(class_look) 흐름 시험: 기본 닫힘 · 사진 관문(주소 · 가림 기록 — 통과 전에는 읽기 · 기록 · AI 없음) · 호출 1 / 2 / 다시 만들기 ·
 * 가짜 응답 F1~F6 · 응답 약속(handler.ts 머리말 표) · 기록에 사진 주소 · 바이트가 남지 않음.
 * 로그인 · DB · 저장소 · 제미나이는 모두 가짜(deps). 실행: node --test supabase/functions/ai-write/look-handler.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CLASS_LOOK_PROMPT_VERSION, MODEL } from './config.ts';
import { handle } from './handler.ts';
import { lookFakeReply } from './look-fake.ts';

const BASE = 'https://fakeproj.supabase.co/storage/v1/object/public/media/';
const uuid = (i) => `${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}`;
const url = (i, center = 'songdo') => `${BASE}${center}/posts/2026/${uuid(i)}.webp`;
const urls = (n) => Array.from({ length: n }, (_, i) => url(i + 1));
const checksFor = (list) => list.map((u, i) => ({ url: u, faces: i % 2, boxes: 0, auto: 0, none: i % 2 === 0 }));
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 7, 7]);

const OPEN = { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,class_look' };

function world(over = {}) {
  const photos = over.saved ?? urls(10);
  const w = { begins: [], finishes: [], reads: [], fetches: [], logs: [], ...over };
  w.deps = {
    env: over.env ?? OPEN,
    userId: async (h) => ({ 'Bearer t-songdo': 'u-songdo', 'Bearer t-owner': 'u-owner' })[h] ?? null,
    admin: async (id) => ({ 'u-songdo': { role: 'manager', center_id: 'songdo' }, 'u-owner': { role: 'owner', center_id: null } })[id] ?? null,
    centerName: async (c) => ({ songdo: '송도센터', cheongna: '청라센터' })[c] ?? null,
    post: async (p) => (p === 5 ? { center_id: 'songdo', template: 'class_look', photo_checks: 'photoChecks' in over ? over.photoChecks : checksFor(photos) } : p === 6 ? { center_id: 'songdo', template: 'class_open' } : null),
    schoolNames: async () => ['가짜중학교'],
    begin: async (args) => {
      w.begins.push(args);
      return over.beginReply ?? { data: { run_id: 77, tries_left: 2 }, error: null };
    },
    finish: async (args) => {
      w.finishes.push(args);
      return { error: null };
    },
    fetch: async (u, init) => {
      w.fetches.push({ u, body: JSON.parse(init.body) });
      return over.live ? over.live(JSON.parse(init.body)) : { status: 500, text: async () => '' };
    },
    now: () => 0,
    sleep: async () => {},
    log: (c) => w.logs.push(c),
    mediaBase: 'mediaBase' in over ? over.mediaBase : BASE,
    photo: async (path) => {
      w.reads.push(path);
      return over.read ? over.read(path) : WEBP;
    },
  };
  return w;
}

const req = (over = {}, data = {}) => ({
  template: 'class_look',
  center_id: 'songdo',
  post_id: 5,
  step: 'first',
  memo: '전구를 줄지어 이으면 어두워졌다',
  ...over,
  data: { lesson: '[가짜] 초5 과학 전기 회로 만들기', subject: '과학', grade: '초5', activities: [], photos: urls(10), ...data },
});
const call = (w, body, token = 'Bearer t-songdo') => handle('POST', token, async () => body, w.deps).then((r) => r.body);
const blocks = (b) => (b.hits ?? []).map((h) => h.rule);

test('기본 닫힘: AI_WRITE_TEMPLATES 에 class_look 이 없으면 template_closed(사진 읽기 · 기록 없음)', async () => {
  for (const env of [{ AI_WRITE_MODE: 'fake' }, { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,admission_info' }]) {
    const w = world({ env });
    const b = await call(w, req());
    assert.deepEqual([b.ok, b.reason, b.code], [false, 'off', 'template_closed']);
    assert.equal(w.reads.length + w.begins.length, 0);
  }
  const off = world({ env: { AI_WRITE_TEMPLATES: 'class_look' } });
  assert.equal((await call(off, req())).reason, 'off');
});

test('글 확인: 다른 틀 글 번호 · 없는 글 · 다른 센터 · 통합 글은 사진 관문 전에 거절', async () => {
  const w = world();
  assert.equal((await call(w, req({ post_id: 6 }))).code, 'post_mismatch');
  assert.equal((await call(w, req({ post_id: 99 }))).code, 'unknown_post');
  assert.equal((await call(w, req({ center_id: 'cheongna' }))).code, 'not_own_center');
  assert.equal((await call(w, req({ center_id: null }), 'Bearer t-owner')).code, 'look_center_only');
  assert.equal((await call(w, req({ post_id: null }))).code, 'look_post_required');
  assert.equal(w.reads.length + w.begins.length, 0);
});

test('사진 관문: 다른 주소 · 가림 기록 없는 사진이 하나라도 있으면 전체 거절 — 사진을 읽지 않고 기록 · AI 도 없음', async () => {
  const cases = [
    [{ photos: [...urls(3), 'https://evil.example/x.webp'] }, {}, 'look_photo_url'],
    [{ photos: [...urls(3), url(4, 'cheongna')] }, {}, 'look_photo_url'],
    [{ photos: urls(4) }, { photoChecks: checksFor(urls(3)) }, 'look_photo_unchecked'],
    [{ photos: urls(4) }, { photoChecks: [] }, 'look_photo_unchecked'],
    [{ photos: urls(4) }, { photoChecks: null }, 'look_photo_unchecked'],
    [{ photos: urls(4) }, { mediaBase: null }, 'look_photo_url'],
  ];
  for (const [data, over, code] of cases) {
    const w = world(over);
    const b = await call(w, req({}, data));
    assert.deepEqual([b.ok, b.reason, b.code], [false, 'input', code], JSON.stringify(data));
    assert.ok(b.message);
    assert.deepEqual([w.reads.length, w.begins.length, w.fetches.length], [0, 0, 0]);
  }
  // 호출 2 도 같은 관문(사진은 읽지 않지만 가림 기록 없는 사진 번호로 글을 만들지 않게)
  const w = world({ photoChecks: [] });
  const b = await call(w, req({ step: 'answers' }, { facts: [], answers: [{ id: 'q1', question: '[가짜] 물음', answer: '답' }] }));
  assert.equal(b.code, 'look_photo_unchecked');
});

test('사진 읽기: 호출 1 에서 기록 시작 전에 — 실패(읽기 · 형식 · 용량)면 기록 · 횟수 없음', async () => {
  for (const [read, code, reason] of [
    [() => null, 'look_photo_read', 'error'],
    [() => new Uint8Array([1, 2, 3, 4]), 'look_photo_type', 'input'],
    [() => { const b = new Uint8Array(2 * 1024 * 1024 + 1); b.set(WEBP); return b; }, 'look_photo_big', 'input'],
  ]) {
    const w = world({ read });
    const b = await call(w, req());
    assert.deepEqual([b.reason, b.code], [reason, code]);
    assert.equal(w.begins.length, 0);
  }
  const noReader = world();
  delete noReader.deps.photo;
  assert.equal((await call(noReader, req())).code, 'look_no_reader');
});

test('호출 1(live 흉내): 관문을 지난 경로만 읽고 사진 조각을 붙임 · 기록에는 가림 기록 숫자만(주소 · 바이트 없음)', async () => {
  const w = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk(lookFakeReply({ step: 'first', photoCount: 10, m: ['m1', 'm2'], p: [], a: [], memo: '' })) });
  const b = await call(w, req());
  assert.equal(b.ok, true, JSON.stringify(b.hits));
  assert.deepEqual(w.reads, urls(10).map((u) => u.slice(BASE.length)));
  const parts = w.fetches[0].body.contents[0].parts;
  assert.equal(parts.filter((p) => p.inline_data).length, 10);
  assert.equal(parts.filter((p) => p.inline_data).every((p) => p.inline_data.mime_type === 'image/webp'), true);
  const begin = w.begins[0];
  assert.deepEqual([begin.p_template, begin.p_prompt_version, begin.p_model, begin.p_post_id], ['class_look', CLASS_LOOK_PROMPT_VERSION, MODEL, 5]);
  const logged = JSON.stringify([w.begins, w.finishes]);
  assert.equal(logged.includes('supabase.co'), false, '사진 주소가 기록에 없다');
  assert.equal(logged.includes('UklGR'), false, '사진 바이트(base64)가 기록에 없다');
  assert.deepEqual(begin.p_input_masked.photos[0], { n: 1, faces: 0, boxes: 0, auto: 0, none: true });
});

function geminiOk(obj) {
  return { status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 9 } }) };
}

test('F1 충분(가짜): 되묻기 없이 글 — 응답 약속(kind draft · body 묶음 줄 · concept · parts · evidence · facts · groups · short false)', async () => {
  const w = world();
  const b = await call(w, req());
  assert.equal(b.ok, true, JSON.stringify(b.hits ?? b.checks));
  assert.equal(b.kind, 'draft');
  assert.equal(b.short, false);
  assert.equal('short_message' in b, false);
  assert.ok(b.body.includes('[이미지 1 2]') && b.body.includes('[이미지 9 10]'), b.body);
  assert.equal(b.parts.steps.length, 5);
  assert.deepEqual(b.concept.card.kind, 'compare');
  assert.equal(b.concept.ai, true);
  assert.equal(b.facts.length, 10);
  assert.deepEqual(b.groups.length, 5);
  assert.ok(b.evidence.length >= 6 && b.evidence.every((e) => e.from.length > 0));
  assert.deepEqual(b.suspects, []);
  assert.equal(b.tries_left, 2);
  assert.equal(b.mode, 'fake');
  assert.equal(b.checks.passed, true);
  assert.equal(w.finishes[0].p_outcome, 'passed');
  const text = b.body.replace(/\[이미지[^\]]*\]\n\n/g, '');
  // 판 b 목표: 띄어쓰기 포함 500~650자, 띄어쓰기 뺀 상한 560
  assert.ok([...text].length >= 500 && [...text].length <= 650 && [...text.replace(/\s/g, '')].length <= 560, `${[...text].length}`);
  assert.equal(w.reads.length, 10);
});

test('F2 흐름 · F4 사진 적음(사진 3장을 한 장씩 3단계 — 자료가 있으면 짧게 표시 아님)', async () => {
  const f2 = await call(world({ saved: urls(6) }), req({ memo: '[가짜:흐름]' }, { lesson: '[가짜] 초4 수학 쌓기나무', subject: '수학', grade: '초4', photos: urls(6) }));
  assert.equal(f2.ok, true, JSON.stringify(f2.hits));
  assert.equal(f2.concept.card.kind, 'flow');
  assert.equal(f2.concept.card.steps.length, 3);
  assert.equal(f2.short, false);
  const f4 = await call(world({ saved: urls(3) }), req({ memo: '[가짜:사진적음]' }, { lesson: '[가짜] 초6 수학 비와 비율', subject: '수학', grade: '초6', photos: urls(3) }));
  assert.equal(f4.ok, true, JSON.stringify(f4.hits));
  assert.equal(f4.short, false);
  assert.equal('short_message' in f4, false);
  assert.deepEqual(f4.parts.steps.map((x) => x.photos.length), [1, 1, 1]);
  assert.equal(f4.concept, null);
});

test('F5 되묻기: 호출 1 = 물음(글 없음) → 호출 2 = 답을 근거(a)로 쓴 글, 사진은 다시 읽지 않음 · 모두 건너뛰면 짧은 글', async () => {
  const w = world({ saved: urls(8) });
  const base = (over, data = {}) => req({ memo: '[가짜:되묻기]', ...over }, { lesson: '[가짜] 초6 과학 지레', grade: '초6', photos: urls(8), ...data });
  const q = await call(w, base());
  assert.deepEqual([q.ok, q.kind], [true, 'questions']);
  assert.deepEqual(q.questions.map((x) => x.id), ['q1', 'q2']);
  assert.ok(q.questions[0].choices.length >= 2 && q.questions[1].choices.length === 0);
  assert.equal('body' in q || 'draft' in q, false);
  assert.equal(q.facts.length, 8);
  assert.equal(w.reads.length, 8);
  assert.equal(w.finishes[0].p_outcome, 'passed');
  assert.equal(w.finishes[0].p_output_masked.kind, 'questions');

  const answers = (a1, a2) => [
    { id: 'q1', question: q.questions[0].text, answer: a1 },
    { id: 'q2', question: q.questions[1].text, answer: a2 },
  ];
  const full = await call(w, base({ step: 'answers' }, { facts: q.facts, answers: answers('힘이 덜 들었다', '받침점이 가까울수록 힘이 덜 든다') }));
  assert.equal(full.ok, true, JSON.stringify(full.hits));
  assert.equal(full.short, false);
  assert.ok(full.evidence.some((e) => e.from.includes('a1')) && full.evidence.some((e) => e.from.includes('a2')));
  assert.equal(w.reads.length, 8, '호출 2 는 사진을 읽지 않는다');
  const second = w.fetches.length ? w.fetches : null;
  assert.equal(second, null, '가짜 모드는 바깥 fetch 를 부르지 않는다');

  const skip = await call(w, base({ step: 'answers' }, { facts: q.facts, answers: answers(null, null) }));
  assert.equal(skip.ok, true, JSON.stringify(skip.hits));
  assert.equal(skip.short, true);
  assert.equal(skip.evidence.some((e) => e.from.some((f) => f.startsWith('a'))), false);
  assert.equal(skip.concept, null);
  assert.equal(w.begins.length, 3, '물음 · 답 · 건너뛰기 세 번 모두 횟수를 쓴다(글 1건 3번 안)');
});

test('F6 섞임 · 근거없음: 이름 · 다른 기관 · 과장 · 느낌표 · 친구들 · 반응 / 근거 없는 문장 · 없는 번호 → rejected(draft · hits · warns)', async () => {
  const w = world();
  const f6 = await call(w, req({ memo: '[가짜:섞임]' }));
  assert.deepEqual([f6.ok, f6.reason, f6.kind], [false, 'rejected', 'draft']);
  for (const r of ['person_name', 'other_org', 'banned', 'look_voice', 'reaction']) assert.ok(blocks(f6).includes(r), `${r}: ${blocks(f6)}`);
  assert.ok(f6.draft.body && Array.isArray(f6.warns));
  assert.equal(w.finishes[0].p_outcome, 'rejected');
  const ev = await call(w, req({ memo: '[가짜:근거없음]' }));
  assert.deepEqual(blocks(ev).sort(), ['evidence_missing', 'evidence_unknown', 'reaction']);
});

test('응답 모양 오류 · 제미나이 오류: 기록 마침 failed, 공용 표시([가짜:고장])도 같다', async () => {
  const w = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk({ facts: [], groups: [], questions: [] }) });
  const b = await call(w, req());
  assert.deepEqual([b.reason, b.code], ['error', 'bad_output_shape']);
  assert.equal(w.finishes[0].p_outcome, 'failed');
  const g = await call(world(), req({ memo: '[가짜:고장]' }));
  assert.equal(g.reason, 'error');
});

test('이름 의심: 답 없는 의심이 남으면 확인 필요(사진 읽기 · 기록 없음), 자료표 · 물음의 이름은 가려서 돌려줌', async () => {
  const w = world();
  const b = await call(w, req({ memo: '담임 가나리가 설명함' }));
  assert.deepEqual([b.reason, b.code], ['confirm', 'name_confirm']);
  assert.ok(b.suspects.length >= 1 && b.suspects[0].field === 'memo');
  assert.equal(w.reads.length + w.begins.length, 0);
  // 다시 만들기: 요청 자료표에 든 확실 이름은 가린 뒤 AI · 기록 · 응답에
  const fact = { photo: 1, scene: '노가빈 학생의 공책', tools: [], printed: '', handwriting: '' };
  const w2 = world();
  const r = await call(w2, req({ step: 'again', again_reason: '조금 더 짧게' }, { facts: [fact] }));
  assert.equal(JSON.stringify([r, w2.begins, w2.finishes]).includes('노가빈'), false);
});

test('기록 시작 실패(글 1건 횟수): tries_left 0 · 사진은 이미 읽었어도 AI 는 부르지 않음', async () => {
  const w = world({ beginReply: { data: null, error: { code: 'P0001', message: 'ai_limit_post' } } });
  const b = await call(w, req());
  assert.deepEqual([b.ok, b.code, b.tries_left], [false, 'ai_limit_post', 0]);
  assert.equal(w.finishes.length, 0);
});

// ── PR #157 재작업 1 ─────────────────────────────────────

test('A-2 바뀜(실제 AI 1판 F5-2 뒤): 앞서 물음을 낸 글(askedBefore)이어도 처음 걸음은 다시 물을 수 있다 — 물음을 보여 줬다는 것만으로 답 없이 글을 쓰지 않음', async () => {
  const ask = (askedBefore) => {
    const w = world();
    if (askedBefore !== undefined) w.deps.askedBefore = askedBefore;
    return call(w, req({ memo: '[가짜:되묻기] 지레 실험' })).then((b) => ({ b, w }));
  };
  const fresh = await ask(async (id) => (assert.equal(id, 5), false));
  assert.deepEqual([fresh.b.kind, fresh.b.asked_before], ['questions', false]);
  // 창을 닫았다 다시 누름: 앞선 기록에 물음이 있어도 물음을 다시 보여 준다(asked_before 는 알림만)
  const again = await ask(async () => true);
  assert.deepEqual([again.b.ok, again.b.kind, again.b.asked_before], [true, 'questions', true]);
  assert.ok(again.b.questions.length >= 1);
  assert.equal('body' in again.b || 'draft' in again.b, false, '답 없이 글을 내지 않는다');
  // 기록을 못 읽어도 물음은 그대로(물음 여부와 무관)
  const broken = await ask(async () => {
    throw new Error('db');
  });
  assert.deepEqual([broken.b.kind, broken.b.asked_before], ['questions', false]);
  assert.ok(broken.w.logs.includes('db_read_asked'));
  // 실제 모델이 앞서 물었던 글에서 다시 물음을 내면 그대로 물음 응답(모양 틀림 아님) · 지시에 "물음 없이 글만" 문구가 없다
  const live = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk({ facts: [], groups: [], questions: [{ text: '[가짜] 물음?', choices: [] }] }) });
  live.deps.askedBefore = async () => true;
  const lb = await call(live, req());
  assert.deepEqual([lb.ok, lb.kind, lb.asked_before], [true, 'questions', true]);
  const sys = live.fetches[0].body.system_instruction.parts[0].text;
  assert.ok(!sys.includes('이미 물음을 한 번 했다') && sys.includes('questions 에 물음을'));
  assert.ok(!JSON.stringify(live.fetches[0].body.contents).includes('이미 함'));
});

test('B-1 짧게 표시(실제 AI 1판 F5-2 — 메모 0줄 · 417자인데 안내 없음): 메모가 2줄 이하이고 답이 없는 글은 500자 미만이면 short, 자료가 있으면 short 아님 · 400자 미만 경고', async () => {
  // 처음 걸음에서 바로 쓴 짧은 글(단계 3 · 문장 하나씩)
  const reply = lookFakeReply({ step: 'first', photoCount: 8, m: ['m1'], p: [], a: [], memo: '' });
  reply.draft.steps = reply.draft.steps.slice(0, 3).map((x) => ({ ...x, sentences: x.sentences.slice(0, 1) }));
  reply.draft.closing = reply.draft.closing.slice(0, 1);
  const run = (over, data) => {
    const w = world({ saved: urls(8), env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk(reply) });
    return call(w, req(over, { photos: urls(8), ...data }));
  };
  const thin = await run({ memo: '' }, { activities: [] });
  assert.equal(thin.ok, true, JSON.stringify(thin.hits));
  const len = [...thin.body.replace(/\[이미지[^\]]*\]\n\n/g, '')].length;
  assert.ok(len < 400, String(len));
  assert.deepEqual([thin.short, thin.short_message], [true, '자료가 적어 짧게 만들었습니다.']);
  assert.equal(thin.checks.hits.some((h) => h.rule === 'look_body_short'), false, '짧게 표시가 붙으면 경고는 없다');
  // 한 일 · 메모가 넉넉한데 400자 미만: 짧게 표시가 아니라 경고(막지 않음)
  const rich = await run({ memo: '[가짜] 메모 가\n[가짜] 메모 나\n[가짜] 메모 다' }, { activities: ['[가짜] 한 일 가', '[가짜] 한 일 나'] });
  assert.equal(rich.ok, true, JSON.stringify(rich.hits));
  assert.equal(rich.short, false);
  assert.equal('short_message' in rich, false);
  const warn = rich.checks.hits.find((h) => h.rule === 'look_body_short');
  assert.ok(warn && warn.level === 'warn' && warn.match === `${len}자`, JSON.stringify(rich.checks.hits));
});

test('말투 경고 갈래(PR 318 채점): 사진 틀 AI 글이 합니다체로만 이어지면 막지 않고 tone_warns 에 story_formal(센터 이야기 갈래로 잰다)', async () => {
  const reply = lookFakeReply({ step: 'first', photoCount: 10, m: ['m1', 'm2'], p: [], a: [], memo: '' });
  // 해요체 문장을 합니다체로(ㅆ 받침 + 어요 → ㅆ + 습니다, ~이에요 · ~예요 → ~입니다)
  const formal = (t) =>
    t
      .replace(/([가-힣])어요(?=[.\s]|$)/gu, (m, c) => ((c.charCodeAt(0) - 0xac00) % 28 === 20 ? `${c}습니다` : m))
      .replace(/(?:이에요|예요)(?=[.\s]|$)/gu, '입니다');
  const walk = (v) => (typeof v === 'string' ? formal(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'from' ? x : walk(x)])) : v);
  // 개념 정리 칸은 따로 재므로(look-check) 그대로 둔다
  reply.draft = { ...walk(reply.draft), concept: reply.draft.concept };
  const w = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk(reply) });
  const b = await call(w, req());
  assert.equal(b.ok, true, `${b.reason} ${JSON.stringify(blocks(b))}`);
  assert.ok((b.tone_warns ?? []).some((h) => h.rule === 'story_formal'), JSON.stringify((b.tone_warns ?? []).map((h) => h.rule)));
});

test('B-4 이름 물음(AI 글): 걸린 것이 이름 의심뿐이면 confirm · name_confirm 으로 글과 칸 · 낱말을 돌려준다(기록은 rejected)', async () => {
  const reply = lookFakeReply({ step: 'first', photoCount: 10, m: ['m1', 'm2'], p: [], a: [], memo: '' });
  reply.draft.closing = [{ text: '민준이가 전구를 이어 밝기를 견주었어요.', from: ['m1'] }];
  const w = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk(reply) });
  const b = await call(w, req());
  assert.deepEqual([b.ok, b.reason, b.code, b.kind], [false, 'confirm', 'name_confirm', 'draft']);
  assert.ok(b.message && b.draft.body.includes('민준이가'));
  assert.deepEqual(b.name_suspects, [{ field: 'body', where: 'closing', word: '민준' }]);
  assert.deepEqual(blocks(b), ['name_suspect']);
  assert.equal(w.finishes[0].p_outcome, 'rejected');
  // 다른 막음이 섞이면 그대로 rejected(name_suspects 는 함께)
  reply.draft.closing = [{ text: '민준이가 전구를 이었어요!', from: ['m1'] }];
  const w2 = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk(reply) });
  const b2 = await call(w2, req());
  assert.deepEqual([b2.reason, b2.name_suspects.length], ['rejected', 1]);
  // 이름 아님 답을 보내면 다시 묻지 않는다
  const w3 = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk({ ...reply, draft: { ...reply.draft, closing: [{ text: '민준이가 전구를 이었어요.', from: ['m1'] }] } }) });
  const b3 = await call(w3, req({ name_answers: { names: [], not_names: ['민준'] } }));
  assert.deepEqual([b3.ok, b3.name_suspects], [true, []]);
});

test('C-1 자료표 · 물음의 이름일 수 있는 낱말: 물음 응답에도 name_suspects(칸 · 번호 · 낱말)', async () => {
  const reply = {
    facts: [{ photo: 1, scene: '[가짜] 활동지 장면', tools: [], printed: '', handwriting: '도윤이가 쓴 답: 밝아짐' }],
    groups: [[1, 2]],
    questions: [{ text: '[가짜] 결과는 어떻게 되었습니까?', choices: [] }],
  };
  const w = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk(reply) });
  const b = await call(w, req());
  assert.equal(b.kind, 'questions');
  assert.deepEqual(b.name_suspects, [{ field: 'fact', where: 'facts', item: 0, word: '도윤' }]);
});

test('E 약속: 이름 물음 item 은 화면 칸 번호(빈 한 일 줄을 빼기 전) · look_no_reader 전용 문구', async () => {
  const w = world();
  const b = await call(w, req({}, { activities: ['', '', '민준이가 발표함'] }));
  assert.deepEqual(b.suspects.map((s) => [s.field, s.item]), [['activity', 2]]);
  const noReader = world();
  delete noReader.deps.photo;
  const nb = await call(noReader, req());
  assert.equal(nb.code, 'look_no_reader');
  assert.ok(nb.message.includes('사진을 읽을 수 없습니다'));
});
test('2판 뒤: AI 가 쓴 글(자료 줄 · 물음 · 초안)은 AI 글 규칙 — 답 걸음에서 호출 1 의 자료 줄 · 물음 글로 멈추지 않고, 선생님이 새로 넣은 답만 입력 규칙', async () => {
  const w = world({ saved: urls(8) });
  const base = (over, data = {}) => req({ memo: '[가짜:되묻기]', ...over }, { lesson: '[가짜] 초6 과학 지레', grade: '초6', photos: urls(8), ...data });
  const q = await call(w, base());
  assert.equal(q.kind, 'questions');
  // 2판 F5-2 꼴: 호출 1 의 AI 자료 줄 · 물음 글(막대 양쪽 · 손글씨 · 펴고 학생들이)
  const facts = q.facts.map((x, i) => (i === 0 ? { ...x, scene: '[가짜] 나무 막대 양쪽 끝에 금속 추를 올려 수평을 맞추는 모습' } : i === 1 ? { ...x, scene: '[가짜] 표가 있는 학습지에 손글씨가 적힌 모습' } : x));
  const answers = (a) => [
    { id: 'q1', question: '[가짜] 공책을 펴고 학생들이 서로 이야기하거나 정리한 핵심 내용은 무엇인가요?', answer: a },
    { id: 'q2', question: q.questions[1].text, answer: null },
  ];
  const skip = await call(w, base({ step: 'answers' }, { facts, answers: answers(null) }));
  assert.equal(skip.ok, true, JSON.stringify([skip.code, skip.suspects]));
  // 선생님이 새로 넣은 답의 이름 꼴은 지금처럼 멈춘다(입력 규칙)
  const named = await call(w, base({ step: 'answers' }, { facts, answers: answers('카빈이가 정리함') }));
  assert.deepEqual([named.reason, named.code], ['confirm', 'name_confirm']);
  assert.deepEqual(named.suspects.map((x) => [x.field, x.text]), [['answer', '카빈']]);
  // 사진 글자를 옮긴 칸의 성 + 두 글자 · 이름 모양 + 이는 AI 글 규칙에서도 그대로 묻는다
  const tag = q.facts.map((x, i) => (i === 0 ? { ...x, handwriting: '[가짜] 학습지에 박도윤이라고 적혀 있음' } : x));
  const t = await call(w, base({ step: 'answers' }, { facts: tag, answers: answers(null) }));
  assert.deepEqual([t.reason, t.suspects?.map((x) => x.text)], ['confirm', ['박도윤']]);
});

test('2판 뒤: AI 초안의 일반 낱말(높낮이를 · 현상이라고)은 묻지 않고, 이름 모양 + 이 꼴은 그대로 묻는다', async () => {
  const reply = lookFakeReply({ step: 'first', photoCount: 10, m: ['m1', 'm2'], p: [], a: [], memo: '' });
  reply.draft.closing = [{ text: '자리마다 달라지는 높낮이를 눈으로 익혔고, 수증기가 식어 액화한 현상이라고 정리했어요.', from: ['m1'] }];
  const live = { env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' } };
  const b = await call(world({ ...live, live: () => geminiOk(reply) }), req());
  assert.deepEqual([b.ok, b.name_suspects], [true, []], JSON.stringify(b.hits));
  reply.draft.closing = [{ text: '가람 양이 전구를 이어 밝기를 견주었어요.', from: ['m1'] }];
  const b2 = await call(world({ ...live, live: () => geminiOk(reply) }), req());
  assert.deepEqual([b2.code, b2.name_suspects.map((x) => x.word)], ['name_confirm', ['가람']]);
});

test('덧고침: 사진 글자 칸(printed · handwriting)은 입력 규칙 — 이름 모양 밖 "나래"도 묻고, "이름입니다" 답 뒤 초안의 "나래 학생이"는 알려진 이름으로 막는다', async () => {
  const live = { env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' } };
  const first = {
    facts: [{ photo: 1, scene: '[가짜] 학습지 장면', tools: [], printed: '[가짜] 이름 칸: 나래 학생', handwriting: '' }],
    groups: [[1, 2]],
    questions: [{ text: '[가짜] 결과는 어떻게 되었습니까?', choices: [] }],
  };
  const q = await call(world({ ...live, live: () => geminiOk(first) }), req());
  assert.equal(q.kind, 'questions');
  assert.deepEqual(q.name_suspects, [{ field: 'fact', where: 'facts', item: 0, word: '나래' }]);
  // 장면(AI 글 규칙)의 같은 낱말은 묻지 않는다 — 알려진 한계(글에서는 놓칠 수 있다)
  const prose = await call(world({ ...live, live: () => geminiOk({ ...first, facts: [{ ...first.facts[0], scene: '[가짜] 나래 학생이 학습지를 든 모습', printed: '' }] }) }), req());
  assert.deepEqual(prose.name_suspects, []);
  // 답 걸음(maskLook)도 사진 글자 칸은 입력 규칙 — 답 없이 돌려보내면 멈춘다
  const ans = [{ id: 'q1', question: q.questions[0].text, answer: null }];
  const stop = await call(world(live), req({ step: 'answers' }, { facts: q.facts, answers: ans }));
  assert.deepEqual([stop.code, stop.suspects?.map((x) => x.text)], ['name_confirm', ['나래']]);
  // 답 걸음: "이름입니다" → 초안에 다시 나오면 막음
  const reply = lookFakeReply({ step: 'answers', photoCount: 3, m: ['m1'], p: ['p1'], a: [], memo: '' });
  reply.draft.closing = [{ text: '나래 학생이 결과를 정리했습니다.', from: ['m1'] }];
  const b = await call(
    world({ ...live, live: () => geminiOk(reply) }),
    req({ step: 'answers', name_answers: { names: ['나래'], not_names: [] } }, { facts: q.facts, answers: [{ id: 'q1', question: q.questions[0].text, answer: null }] }),
  );
  assert.equal(b.ok, false, JSON.stringify(b));
  assert.ok(blocks(b).includes('person_name'), JSON.stringify([b.reason, b.code, blocks(b)]));
});

test('대표 사진(cover_index, Item 147 후속): 통과 · 확인 필요 · 불합격 응답과 기록에 같은 번호, 범위 밖이면 1 — AI 는 한 번만', async () => {
  // 가짜 F1(사진 10장): 2번 — 응답 맨 위 칸과 기록(p_output_masked)에 같은 값
  const w = world();
  const b = await call(w, req());
  assert.equal(b.ok, true, JSON.stringify(b.hits));
  assert.equal(b.cover_index, 2);
  assert.equal(w.finishes[0].p_output_masked.cover_index, 2);
  assert.equal(w.begins.length, 1, '글과 대표 사진을 한 번에 받는다(추가 호출 없음)');
  // 불합격(F6 섞임): draft 안에
  const w6 = world();
  const f6 = await call(w6, req({ memo: '[가짜:섞임]' }));
  assert.deepEqual([f6.reason, f6.draft.cover_index], ['rejected', 2]);
  assert.equal(w6.finishes[0].p_output_masked.cover_index, 2);
  // live 흉내: 범위 안 값은 그대로, 사진 수를 넘거나 빠지면 1(글은 버리지 않음)
  const live = (cover) => {
    const reply = lookFakeReply({ step: 'first', photoCount: 10, m: ['m1', 'm2'], p: [], a: [], memo: '' });
    if (cover === undefined) delete reply.draft.cover_index;
    else reply.draft.cover_index = cover;
    return world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk(reply) });
  };
  for (const [given, want] of [[7, 7], [10, 10], [11, 1], [0, 1], [undefined, 1], [2.5, 1]]) {
    const lw = live(given);
    const r = await call(lw, req());
    assert.equal(r.ok, true, `${given}: ${JSON.stringify(r.hits ?? r.code)}`);
    assert.equal(r.cover_index, want, String(given));
    assert.equal(lw.finishes[0].p_output_masked.cover_index, want, String(given));
    assert.equal(lw.fetches.length, 1, `${given}: 제미나이 한 번`);
  }
  // 확인 필요(이름 물음): draft 안에
  const reply = lookFakeReply({ step: 'first', photoCount: 10, m: ['m1', 'm2'], p: [], a: [], memo: '' });
  reply.draft.closing = [{ text: '민준이가 전구를 이어 밝기를 견주었어요.', from: ['m1'] }];
  reply.draft.cover_index = 5;
  const wc = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => geminiOk(reply) });
  const c = await call(wc, req());
  assert.deepEqual([c.reason, c.draft.cover_index], ['confirm', 5]);
});

test('2순위(원장님 결정 2026-12-28) · 수업 살펴보기: 1순위 503 두 번 뒤 2순위가 답하고, 2순위도 막히면 실패 — 기록 한 줄에 checks.fallback', async () => {
  const mark = { model: 'gemini-helium', from_error: 'http_503_unavailable' };
  for (const second of [true, false]) {
    let n = 0;
    const w = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' }, live: () => (++n > 2 && second ? geminiOk({ facts: [], groups: [], questions: [{ text: '[가짜] 물음?', choices: [] }] }) : { status: 503, text: async () => JSON.stringify({ error: { status: 'UNAVAILABLE' } }) }) });
    const b = await call(w, req());
    assert.deepEqual(w.fetches.map((x) => /models\/([^:]+):/.exec(x.u)[1]), ['gemini-4-neon', 'gemini-4-neon', 'gemini-helium']);
    assert.deepEqual([b.ok, b.kind, b.model], second ? [true, 'questions', 'gemini-helium'] : [false, undefined, undefined], JSON.stringify(b));
    assert.deepEqual([w.begins.length, w.finishes.length], [1, 1]);
    assert.deepEqual(w.finishes[0].p_checks.fallback, mark);
  }
});

test('2순위 안내 · 시험 스위치(원장님 승인 2026-12-28) · 수업 살펴보기: 503 뒤 2순위 404 면 1순위 안내, 스위치 yes 면 2순위만 부르고 응답 · 기록에 표시', async () => {
  const [FIRST, SECOND, TRIAL] = ['gemini-4-neon', 'gemini-helium', 'trial_skip_primary'];
  const nope = (status, word) => ({ status, text: async () => JSON.stringify({ error: { status: word } }) });
  const good = geminiOk({ facts: [], groups: [], questions: [{ text: '[가짜] 물음?', choices: [] }] });
  const go = async (sw, replies) => {
    let n = 0;
    const w = world({ env: { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k', ...sw }, live: () => replies[Math.min(n++, replies.length - 1)] });
    const b = await call(w, req());
    return { b, w, models: w.fetches.map((x) => /models\/([^:]+):/.exec(x.u)[1]) };
  };
  const shut = await go({}, [nope(503, 'UNAVAILABLE'), nope(503, 'UNAVAILABLE'), nope(404, 'NOT_FOUND')]);
  assert.deepEqual([shut.models.join(), shut.b.reason, shut.b.code, 'fallback' in shut.b], [[FIRST, FIRST, SECOND].join(), 'error', 'http_503_unavailable', false]);
  assert.deepEqual(shut.w.finishes[0].p_checks, { fallback: { model: SECOND, from_error: 'http_503_unavailable', error: 'http_404_not_found' } });
  const on = { AI_TRIAL_SKIP_PRIMARY: 'yes' };
  const mark = { model: SECOND, from_error: TRIAL };
  const ok = await go(on, [good]);
  assert.deepEqual([ok.models.join(), ok.b.ok, ok.b.kind, ok.b.model, ok.b.fallback, ok.w.finishes[0].p_checks.fallback], [SECOND, true, 'questions', SECOND, mark, mark], JSON.stringify(ok.b));
  const fail = await go(on, [nope(403, 'PERMISSION_DENIED')]);
  assert.deepEqual([fail.models.join(), fail.b.reason, fail.b.code, fail.b.fallback], [SECOND, 'error', TRIAL, mark]);
  assert.deepEqual(fail.w.finishes[0].p_checks.fallback, { ...mark, error: 'http_403_permission_denied' });
  // 응답 모양 오류로 끝나도 표시가 남는다
  const odd = await go(on, [geminiOk({})]);
  assert.deepEqual([odd.b.code, odd.b.fallback], ['bad_output_shape', mark]);
  const off = await go({ AI_TRIAL_SKIP_PRIMARY: 'YES' }, [good]);
  const none = await go({}, [good]);
  assert.deepEqual([off.models.join(), off.b, off.w.finishes], [FIRST, none.b, none.w.finishes]);
  assert.equal('fallback' in off.b, false);
});

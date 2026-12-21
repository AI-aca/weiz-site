/**
 * 소식지(newsletter) AI 글 시험(원장님 결정 2026-12-22 "소식 문장까지 알아서"): 기본 닫힘 · 요청 칸 · 글 확인 · 지시와 자료(날짜는 보내지 않음) ·
 * 가짜 응답(충분 · 되묻기 · 섞임 · 근거없음) · 실제 응답 모양(2026-12-22 실제 시험 G2 · M2 꼴 — 센터 이름으로 시작 · 문장마다 근거 번호) 검사 ·
 * 카드 번호 · 길이 · 말끝 · 가리기 · 이름 물음.
 * 로그인 · DB · 제미나이는 모두 가짜(deps). 실행: node --test supabase/functions/ai-write/newsletter.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODEL, readConfig } from './config.ts';
import { handle } from './handler.ts';
import { nlBadEndings } from './newsletter-check.ts';
import { nlFakeCase } from './newsletter-fake.ts';

const OPEN = { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,newsletter' };
const LIVE = { ...OPEN, AI_WRITE_MODE: 'live', GEMINI_API_KEY: 'k' };
/** 글: 21 = 송도 소식지, 22 = 송도 일반 공지, 23 = 청라 소식지 */
const POSTS = {
  21: { center_id: 'songdo', template: 'newsletter', category: '소식지' },
  22: { center_id: 'songdo', template: 'general_notice', category: '일반 공지' },
  23: { center_id: 'cheongna', template: 'newsletter', category: '소식지' },
};

function world(over = {}) {
  const w = { begins: [], finishes: [], fetches: [], logs: [], ...over };
  w.deps = {
    env: over.env ?? OPEN,
    userId: async (h) => ({ 'Bearer t-songdo': 'u-songdo', 'Bearer t-owner': 'u-owner' })[h] ?? null,
    admin: async (id) => ({ 'u-songdo': { role: 'manager', center_id: 'songdo' }, 'u-owner': { role: 'owner', center_id: null } })[id] ?? null,
    centerName: async (c) => ({ songdo: '송도센터', cheongna: '청라센터' })[c] ?? null,
    post: async (p) => POSTS[p] ?? null,
    schoolNames: async () => ['가짜중학교'],
    begin: async (args) => {
      w.begins.push(args);
      return { data: { run_id: 77, tries_left: 2 }, error: null };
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
  };
  return w;
}

const call = (w, body, token = 'Bearer t-songdo') => handle('POST', token, async () => body, w.deps).then((r) => r.body);
const rules = (b) => (b.hits ?? []).map((h) => h.rule);
/** 제미나이 응답 모양(실제 응답처럼 usageMetadata · modelVersion 이 붙음) */
const geminiOk = (obj) => ({
  status: 200,
  text: async () =>
    JSON.stringify({
      candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP', index: 0 }],
      usageMetadata: { promptTokenCount: 2100, candidatesTokenCount: 420, thoughtsTokenCount: 900, totalTokenCount: 3420 },
      modelVersion: MODEL,
    }),
});

const DATA = {
  month: '2026-12',
  events: [
    { start: '2026-12-15', end: '2026-12-19', kind: 'exam', title: '기말 평가 대비 특강', target: '중등', note: '' },
    { start: '2026-12-25', end: '', kind: 'closed', title: '성탄절 휴원', target: '', note: '' },
    { start: '', end: '', kind: '', title: '', target: '', note: '' },
  ],
  cards: [
    { title: '겨울방학 특강', period: '12/29~1/23', target: '초등 · 중등', desc: '겨울방학 동안 개념 복습 특강을 엽니다.', table: { head: ['반', '시간'], rows: [['초등', '오후 2시']] }, monthly: false },
    { title: '자습실 운영', period: '', target: '', desc: '', table: null, monthly: true },
  ],
  source: '겨울방학 특강은 개념 복습 중심으로 진행합니다.\n\n자습실은 평일 저녁에 엽니다.',
};
const req = (over = {}) => ({ template: 'newsletter', center_id: 'songdo', post_id: 21, step: 'first', data: DATA, memo: '', ...over });
const withData = (d, over = {}) => req({ data: { ...DATA, ...d }, ...over });

/** 실제 응답 모양(2026-12-22 실제 시험 M2 · G2 꼴 — 센터 이름으로 시작 · "전해 드립니다" · 문장마다 근거 번호 한두 개) */
const LIVE_SHAPE = () => ({
  questions: [],
  draft: {
    intro: [
      { text: '송도센터의 겨울방학 특강과 기말 평가 대비 특강 소식을 전해 드립니다.', from: ['c1', 'e1'] },
      { text: '자습실 운영 소식도 함께 담았습니다.', from: ['c2'] },
    ],
    news: [
      {
        card: 1,
        title: '겨울방학 특강',
        sentences: [
          { text: '겨울방학 동안 개념 복습 특강을 엽니다.', from: ['c1'] },
          { text: '특강은 개념 복습 중심으로 진행합니다.', from: ['s1'] },
        ],
      },
      {
        card: 2,
        title: '자습실 운영',
        sentences: [
          { text: '자습실을 계속 운영합니다.', from: ['c2', 's2'] },
          { text: '자습실 이용은 센터로 물어봐 주세요.', from: ['c2'] },
        ],
      },
    ],
  },
});

// ── 열기 · 요청 ───────────────────────────────────────────

test('소식지 · 기본 닫힘: AI_WRITE_TEMPLATES 에 newsletter 가 없으면 template_closed(기록 · 제미나이 없음), 넣으면 연다', async () => {
  assert.deepEqual(readConfig({ AI_WRITE_MODE: 'fake' }).openTemplates, ['class_open']);
  for (const env of [{ AI_WRITE_MODE: 'fake' }, { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,general_notice,center_misc' }]) {
    const w = world({ env });
    const b = await call(w, req());
    assert.deepEqual([b.ok, b.reason, b.code], [false, 'off', 'template_closed']);
    assert.equal(w.begins.length + w.fetches.length, 0);
  }
  assert.deepEqual(readConfig({ AI_WRITE_TEMPLATES: 'newsletter' }).openTemplates, ['newsletter']);
  const b = await call(world(), req());
  assert.equal(b.ok, true, JSON.stringify(b));
});

test('소식지 · 요청 칸: 센터 글만 · 달 · 걸음 · 일정 · 카드 · 자료 글 한도 · 자료 없음 · 다른 틀 글은 거절(기록 없음)', async () => {
  const w = world();
  const code = async (body, token) => (await call(w, body, token)).code;
  assert.equal(await code(req({ center_id: null, post_id: null }), 'Bearer t-owner'), 'nl_center_only');
  assert.equal(await code(withData({ month: '2026-13' })), 'nl_bad_month');
  assert.equal(await code(withData({ month: undefined })), 'nl_bad_month');
  assert.equal(await code(req({ step: 'later' })), 'nl_bad_step');
  assert.equal(await code(req({ step: undefined })), 'nl_bad_step');
  assert.equal(await code(withData({ answers: [{ id: 'q1', question: '물음', answer: '답' }] })), 'nl_bad_step', 'first 에 물음 답');
  assert.equal(await code(req({ step: 'answers' })), 'nl_no_answers');
  assert.equal(await code(withData({ answers: [{ id: 'q9', question: '물음', answer: '답' }] }, { step: 'answers' })), 'nl_bad_answers');
  assert.equal(await code(withData({ events: Array.from({ length: 61 }, () => ({ kind: 'event', title: '행사' })) })), 'nl_too_many_events');
  assert.equal(await code(withData({ events: [{ kind: 'event', title: 'ㄱ'.repeat(41) }] })), 'nl_event_too_long');
  assert.equal(await code(withData({ events: [{ kind: 'party', title: '행사' }] })), 'nl_bad_event');
  assert.equal(await code(withData({ events: 'x' })), 'nl_bad_event');
  assert.equal(await code(withData({ cards: Array.from({ length: 16 }, () => ({ title: '카드' })) })), 'nl_too_many_cards');
  assert.equal(await code(withData({ cards: [{ title: '카드', desc: 'ㄱ'.repeat(401) }] })), 'nl_card_too_long');
  assert.equal(await code(withData({ cards: [{ title: 3 }] })), 'nl_bad_card');
  assert.equal(await code(withData({ source: 'ㄱ'.repeat(3001) })), 'nl_source_too_long');
  assert.equal(await code(withData({ events: [{ kind: 'exam', title: '' }], cards: [{ title: '', desc: '' }], source: '  ' })), 'nl_no_material');
  assert.equal(await code(req({ post_id: 22 })), 'post_mismatch', '일반 공지 글');
  assert.equal(await code(req({ post_id: 23 })), 'post_mismatch', '다른 센터 소식지');
  assert.equal(w.begins.length + w.fetches.length, 0);
  // 메모만 있어도 된다 · 저장 전 글(post_id null)도 된다
  const memoOnly = await call(w, withData({ events: [], cards: [], source: '' }, { post_id: null, memo: '자습실 책상을 새로 바꿨습니다.' }));
  assert.equal(memoOnly.ok, true, JSON.stringify(memoOnly));
  assert.equal(w.begins.at(-1).p_post_id, null);
});

// ── 가짜 응답 ─────────────────────────────────────────────

test('소식지 · 가짜 충분: 머리말 + 카드마다 제목 · 설명, body = 머리말, 근거 번호(e · c), 기록(틀 · 판 · 모델)', async () => {
  const w = world();
  const b = await call(w, req());
  assert.equal(b.ok, true, JSON.stringify(b.hits ?? b));
  assert.equal(b.kind, 'draft');
  assert.equal(typeof b.intro, 'string');
  assert.equal(b.body, b.intro);
  assert.deepEqual(
    b.news.map((n) => [n.card, n.title]),
    [
      [1, '겨울방학 특강'],
      [2, '자습실 운영'],
    ],
  );
  for (const n of b.news) assert.ok(n.desc.length > 0 && n.desc.length <= 400);
  assert.deepEqual([...new Set(b.evidence.map((e) => e.where))], ['intro', 'news1', 'news2']);
  assert.deepEqual(b.evidence.filter((e) => e.where === 'news1').flatMap((e) => e.from), ['c1', 'c1']);
  assert.deepEqual(b.checks, { passed: true, hits: [] });
  assert.deepEqual([b.run_id, b.tries_left, b.mode, b.suspects], [77, 2, 'fake', []]);
  assert.deepEqual([w.begins[0].p_template, w.begins[0].p_prompt_version, w.begins[0].p_model], ['newsletter', 'ai-write-newsletter-2026-12-22-a', MODEL]);
  assert.equal(w.finishes[0].p_outcome, 'passed');
  // 기록에 날짜 · 표 · 기간이 없다(요청에서 읽지 않음)
  const logged = JSON.stringify(w.begins[0].p_input_masked);
  for (const s of ['2026-12-15', '2026-12-25', '12/29', '오후 2시']) assert.equal(logged.includes(s), false, s);
  assert.equal(w.begins[0].p_input_masked.source.lines, 2);
});

test('소식지 · 가짜 되묻기: 호출 1 은 물음 2개(글 없음) → 답 걸음은 답(a1)을 근거로 쓴 글, 모두 건너뛰면 물음 없이 글', async () => {
  const w = world();
  const q = await call(w, req({ memo: '[가짜:되묻기]' }));
  assert.equal(q.kind, 'questions', JSON.stringify(q));
  assert.deepEqual(
    q.questions.map((x) => x.id),
    ['q1', 'q2'],
  );
  assert.equal(q.intro, undefined);
  assert.equal(w.finishes[0].p_output_masked.kind, 'questions');
  const answers = q.questions.map((x, i) => ({ id: x.id, question: x.text, answer: i === 0 ? '겨울 특강 안내' : null }));
  const a = await call(w, withData({ answers }, { step: 'answers', memo: '[가짜:되묻기]' }));
  assert.equal(a.ok, true, JSON.stringify(a.hits ?? a));
  assert.deepEqual(a.evidence[0].from, ['a1']);
  const skipped = await call(w, withData({ answers: answers.map((x) => ({ ...x, answer: null })) }, { step: 'answers', memo: '[가짜:되묻기]' }));
  assert.equal(skipped.ok, true);
  assert.equal(skipped.kind, 'draft');
  assert.equal(nlFakeCase('일정 [가짜:근거없음]'), '근거없음');
  assert.equal(nlFakeCase('[가짜:불합격]'), '섞임');
});

test('소식지 · 가짜 섞임 · 근거없음: 이름 · 날짜 · 학교 · 과장 · 느낌표 · 반응 · 없는 카드 번호 · 근거 없는 문장은 불합격', async () => {
  const w = world();
  const mixed = await call(w, req({ memo: '[가짜:섞임]' }));
  assert.deepEqual([mixed.ok, mixed.reason, mixed.kind], [false, 'rejected', 'draft']);
  for (const r of ['person_name', 'digit', 'school', 'banned', 'look_voice', 'reaction', 'nl_card']) assert.ok(rules(mixed).includes(r), `${r} — ${rules(mixed)}`);
  assert.equal(mixed.draft.body, mixed.draft.intro);
  assert.equal(w.finishes.at(-1).p_outcome, 'rejected');
  assert.equal(JSON.stringify(w.finishes.at(-1)).includes('김가짜'), false, '기록에 이름 글자를 남기지 않음');
  const none = await call(w, req({ memo: '[가짜:근거없음]' }));
  assert.equal(none.reason, 'rejected');
  assert.deepEqual([...new Set(rules(none))].sort(), ['evidence_missing', 'evidence_unknown']);
  assert.deepEqual(
    none.hits.map((h) => h.where),
    ['intro', 'news1'],
  );
});

// ── 지시 · 자료 ───────────────────────────────────────────

test('소식지 · 지시와 자료: 근거 번호 · 날짜 안 씀 · 지어내지 않음 · 합니다체와 "~해 주세요" · 물음 모양, 일정 날짜 · 카드 기간 · 표는 보내지 않음', async () => {
  const w = world({ env: LIVE, live: () => geminiOk(LIVE_SHAPE()) });
  const b = await call(w, req({ memo: '자습실 이용 수칙을 새로 붙였습니다.' }));
  assert.equal(b.ok, true, JSON.stringify(b.hits ?? b));
  const sent = w.fetches[0].body;
  const sys = sent.system_instruction.parts[0].text;
  assert.match(sys.split('\n')[0], /ai-write-newsletter-2026-12-22-a$/);
  for (const s of ['"주요 일정"(e)', '"소식 카드"(c)', '"자료 글"(s)', '"메모"(m)', '"물음 답"(a)', '이번 달', '지어내지 않는다', '합니다체', '양해해 주세요', 'card 0']) assert.ok(sys.includes(s), s);
  const data = JSON.parse(sent.contents[0].parts[0].text.split('\n')[1]);
  assert.deepEqual(Object.keys(data), ['틀', '걸음', '센터', '소식지 달', '주요 일정', '소식 카드', '자료 글', '메모']);
  assert.deepEqual(
    data['주요 일정'].map((e) => e['번호']),
    ['e1', 'e2'],
    '빈 일정 줄은 번호를 받지 않는다',
  );
  assert.deepEqual(
    data['소식 카드'].map((c) => [c['번호'], c['카드'], c['제목']]),
    [
      ['c1', 1, '겨울방학 특강'],
      ['c2', 2, '자습실 운영'],
    ],
  );
  assert.deepEqual(
    data['자료 글'].map((s) => s['번호']),
    ['s1', 's2'],
  );
  assert.equal(data['메모'][0]['번호'], 'm1');
  const json = JSON.stringify(data);
  for (const s of ['2026-12-15', '2026-12-25', '12/29', '오후 2시']) assert.equal(json.includes(s), false, `${s} 는 AI 에 보내지 않는다`);
  const schema = sent.generationConfig.responseJsonSchema;
  assert.deepEqual(schema.required, ['questions']);
  assert.deepEqual(schema.properties.draft.required, ['intro', 'news']);
  // 답 걸음은 글만(물음 칸 없음)
  const w2 = world({ env: LIVE, live: () => geminiOk({ draft: LIVE_SHAPE().draft }) });
  const a = await call(w2, withData({ answers: [{ id: 'q1', question: '먼저 알릴 일은?', answer: null }] }, { step: 'answers' }));
  assert.equal(a.ok, true, JSON.stringify(a.hits ?? a));
  assert.deepEqual(w2.fetches[0].body.generationConfig.responseJsonSchema.required, ['draft']);
  assert.ok(w2.fetches[0].body.system_instruction.parts[0].text.includes('다시 묻지 않는다'));
});

// ── 실제 응답 모양 검사 ───────────────────────────────────

test('소식지 · 실제 응답 모양: 그대로는 통과(근거 · 허용 낱말), 날짜 · "이번 달" · "양해를 부탁드립니다"는 막힘', async () => {
  const pass = await call(world({ env: LIVE, live: () => geminiOk(LIVE_SHAPE()) }), req());
  assert.equal(pass.ok, true, JSON.stringify(pass.hits ?? pass));
  assert.deepEqual(
    pass.news.map((n) => n.card),
    [1, 2],
  );
  assert.ok(pass.allowed.some((x) => x.token === '겨울방학'), JSON.stringify(pass.allowed));
  const bend = (intro0, desc1) => {
    const r = LIVE_SHAPE();
    if (intro0) r.draft.intro[0].text = intro0;
    if (desc1) r.draft.news[1].sentences[1].text = desc1;
    return r;
  };
  const dated = await call(world({ env: LIVE, live: () => geminiOk(bend('12월 15일부터 기말 평가 대비 특강을 엽니다.')) }), req());
  assert.equal(dated.reason, 'rejected');
  assert.ok(rules(dated).includes('digit'), rules(dated).join());
  const now = await call(world({ env: LIVE, live: () => geminiOk(bend('이번 달에는 기말 평가 대비 특강이 있습니다.')) }), req());
  assert.ok(rules(now).includes('relative_date'), rules(now).join());
  const ask = await call(world({ env: LIVE, live: () => geminiOk(bend(null, '이용에 양해를 부탁드립니다.')) }), req());
  assert.ok(rules(ask).includes('request_ending'), rules(ask).join());
  assert.equal(ask.hits.find((h) => h.rule === 'request_ending').where, 'news2');
  // 학사 낱말은 근거 줄에 같은 낱말이 있을 때만("겨울방학"은 카드 1 에 있어 허용, "개학"은 자료에 없어 막힘)
  const term = await call(world({ env: LIVE, live: () => geminiOk(bend(null, '개학 뒤에도 자습실을 엽니다.')) }), req());
  assert.ok(rules(term).includes('term_word'), rules(term).join());
});

test('소식지 · 카드 번호 · 길이 · 말끝: 없는 카드 · 같은 카드 둘 · 카드 한도 넘침 · 4문장 · 400자 · 명사형 끝은 막고, 1문장은 경고만', async () => {
  const run = async (mut, data) => {
    const r = LIVE_SHAPE();
    mut(r.draft);
    return call(world({ env: LIVE, live: () => geminiOk(r) }), data ? withData(data) : req());
  };
  const unknown = await run((d) => (d.news[1].card = 3));
  assert.deepEqual(
    unknown.hits.filter((h) => h.rule === 'nl_card').map((h) => [h.where, h.match]),
    [['news2', '3']],
  );
  const twice = await run((d) => (d.news[1].card = 1));
  assert.ok(twice.hits.some((h) => h.rule === 'nl_card' && h.why.includes('두 번')));
  const many = await run(
    (d) => d.news.push({ card: 0, title: '새 소식', sentences: [{ text: '센터에서 알리는 소식입니다.', from: ['s1'] }, { text: '자습실을 엽니다.', from: ['s2'] }] }),
    { cards: Array.from({ length: 15 }, (_, i) => ({ title: `카드${'ㄱ'.repeat(i)}`, desc: '' })) },
  );
  assert.ok(many.hits.some((h) => h.rule === 'nl_card' && h.match === '16개'), JSON.stringify(many.hits));
  const four = await run((d) => d.news[0].sentences.push(...Array.from({ length: 2 }, () => ({ text: '특강은 개념 복습 중심으로 진행합니다.', from: ['s1'] }))));
  assert.ok(four.hits.some((h) => h.rule === 'length' && h.match === '4문장'), JSON.stringify(four.hits));
  const long = await run((d) => (d.news[0].sentences[0].text = `${'겨울방학 동안 개념 복습 특강을 엽니다 '.repeat(20)}엽니다.`));
  assert.ok(long.hits.some((h) => h.rule === 'length' && h.where === 'news1'), JSON.stringify(long.hits.map((h) => [h.rule, h.where, h.match])));
  const noun = await run((d) => (d.news[0].sentences[1].text = '개념 복습 중심 진행.'));
  assert.deepEqual(
    noun.hits.filter((h) => h.rule === 'nl_ending').map((h) => h.where),
    ['news1'],
  );
  const one = await run((d) => d.news[0].sentences.pop());
  assert.equal(one.ok, true, JSON.stringify(one.hits));
  assert.deepEqual(
    one.checks.hits.map((h) => [h.rule, h.where, h.level]),
    [['nl_sentences', 'news1', 'warn']],
  );
  const newOk = await run((d) => d.news.push({ card: 0, title: '자습실 새 수칙', sentences: [{ text: '자습실 이용 수칙을 새로 붙였습니다.', from: ['m1'] }, { text: '수칙에 맞게 이용해 주세요.', from: ['m1'] }] }));
  assert.equal(newOk.ok, false, 'm1 이 없는 요청(메모 없음)이면 근거 번호가 없다');
  assert.ok(rules(newOk).includes('evidence_unknown'));
  const withMemo = await call(
    world({
      env: LIVE,
      live: () => {
        const r = LIVE_SHAPE();
        r.draft.news.push({ card: 0, title: '자습실 새 수칙', sentences: [{ text: '자습실 이용 수칙을 새로 붙였습니다.', from: ['m1'] }, { text: '수칙에 맞게 이용해 주세요.', from: ['m1'] }] });
        return geminiOk(r);
      },
    }),
    req({ memo: '자습실 이용 수칙을 새로 붙였습니다.' }),
  );
  assert.equal(withMemo.ok, true, JSON.stringify(withMemo.hits));
  assert.deepEqual(withMemo.news.at(-1), { card: null, title: '자습실 새 수칙', desc: '자습실 이용 수칙을 새로 붙였습니다. 수칙에 맞게 이용해 주세요.' });
  assert.deepEqual(nlBadEndings('양해해 주세요. 엽니다. 진행 예정.'), ['진행 예정.']);
});

test('소식지 · 응답 모양이 틀리면 bad_output_shape, 물음도 글도 없으면 같음(기록은 failed)', async () => {
  for (const reply of [{ questions: [], draft: { intro: 'x', news: [] } }, { questions: [] }, { draft: { intro: [], news: [{ card: '1', title: 't', sentences: [] }] } }]) {
    const w = world({ env: LIVE, live: () => geminiOk(reply) });
    const b = await call(w, req());
    assert.deepEqual([b.ok, b.code], [false, 'bad_output_shape'], JSON.stringify(reply));
    assert.equal(w.finishes[0].p_outcome, 'failed');
  }
});

// ── 가리기 · 이름 ─────────────────────────────────────────

test('소식지 · 가리기 · 이름 물음: 전화 · 학생 이름은 가려 보내고 기록에도 없다, 답 없는 이름 의심이면 AI 를 부르지 않는다', async () => {
  const w = world({ env: LIVE, live: () => geminiOk(LIVE_SHAPE()) });
  const b = await call(w, withData({ source: '문의 010-1234-5678\n김민준 학생이 특강 안내문을 만들었습니다.' }, { memo: '박서연 학생 발표 소식' }));
  assert.equal(b.ok !== undefined, true);
  const sentText = w.fetches[0].body.contents[0].parts[0].text;
  for (const s of ['010-1234-5678', '김민준', '박서연']) {
    assert.equal(sentText.includes(s), false, `${s} 는 AI 에 보내지 않는다`);
    assert.equal(JSON.stringify(w.begins[0]).includes(s), false, `${s} 는 기록에 없다`);
  }
  assert.ok(w.begins[0].p_masked_count >= 3);
  const w2 = world();
  const c = await call(w2, withData({ cards: [{ title: '민준이가 만든 게시판', desc: '' }] }));
  assert.deepEqual([c.reason, c.code], ['confirm', 'name_confirm']);
  assert.deepEqual(
    c.suspects.map((s) => [s.field, s.item]),
    [['card', 0]],
  );
  assert.equal(w2.begins.length, 0);
  const ok = await call(w2, withData({ cards: [{ title: '민준이가 만든 게시판', desc: '' }] }, { name_answers: { names: [], not_names: c.suspects.map((s) => s.text) } }));
  assert.equal(ok.ok, true, JSON.stringify(ok));
});

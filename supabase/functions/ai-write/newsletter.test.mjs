/**
 * 소식지(newsletter) AI 글 시험(원장님 결정 2026-12-22 "소식 문장까지 알아서"): 기본 닫힘 · 요청 칸 · 글 확인 · 지시와 자료(날짜는 보내지 않음) ·
 * 가짜 응답(충분 · 되묻기 · 섞임 · 근거없음) · 실제 응답 모양(2026-12-22 실제 시험 G2 · M2 꼴 — 센터 이름으로 시작 · 문장마다 근거 번호) 검사 ·
 * 카드 번호 · 길이 · 말끝 · 가리기 · 이름 물음.
 * 로그인 · DB · 제미나이는 모두 가짜(deps). 실행: node --test supabase/functions/ai-write/newsletter.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODEL, readConfig } from './config.ts';
import { handle, toneGuard } from './handler.ts';

// 소식지 모듈은 PR 310 에서 새로 생긴 파일이다 — 고치기 전 코드(파일 없음)에서 이 시험 파일이 불러오기 실패가 아니라 단언으로 떨어지게,
// 정적 import 대신 없으면 빈 모듈로 받는다(PR 310 채점 감점: ERR_MODULE_NOT_FOUND 로 떨어짐). 쓰는 자리에서 assert 로 떨어진다
const optional = (path) => import(path).catch(() => ({}));
const { nlBadEndings = () => assert.fail('newsletter-check.ts 의 nlBadEndings 가 없다') } = await optional('./newsletter-check.ts');
const { nlFakeCase = () => assert.fail('newsletter-fake.ts 의 nlFakeCase 가 없다') } = await optional('./newsletter-fake.ts');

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
  assert.deepEqual([w.begins[0].p_template, w.begins[0].p_prompt_version, w.begins[0].p_model], ['newsletter', 'ai-write-newsletter-2026-12-22-d', MODEL]);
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
  assert.match(sys.split('\n')[0], /ai-write-newsletter-2026-12-22-d$/);
  for (const s of ['"주요 일정"(e)', '"소식 카드"(c)', '"자료 글"(s)', '"메모"(m)', '"물음 답"(a)', '이번 달', '지어내지 않는다', '부드러운 합니다체', '양해해 주세요', 'card 0']) assert.ok(sys.includes(s), s);
  // 말투 예(오른쪽 — 이렇게 쓴다)는 공지 갈래 검사를 통과한다
  const goods = [...sys.matchAll(/→ "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(goods.length >= 2, goods.join(' / '));
  for (const g of goods) assert.deepEqual(toneGuard({ title: '', summary: '', body: g }, 'notice').blocks, [], g);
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

test('소식지 · 실제 응답 모양: 그대로는 통과(근거 · 허용 낱말), 날짜 · "이번 달" · "~하시기 바랍니다" · "양해를 부탁드립니다"는 막힘(예외 없음 — PR 318 재채점), "양해해 주세요"는 통과', async () => {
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
  const ask = await call(world({ env: LIVE, live: () => geminiOk(bend(null, '이용에 참고하시기 바랍니다.')) }), req());
  assert.ok(rules(ask).includes('request_ending'), rules(ask).join());
  const pardon = await call(world({ env: LIVE, live: () => geminiOk(bend(null, '이용에 양해를 부탁드립니다.')) }), req());
  assert.ok(rules(pardon).includes('request_ending'), rules(pardon).join());
  const pardonOk = await call(world({ env: LIVE, live: () => geminiOk(bend(null, '이용이 어려운 점 양해해 주세요.')) }), req());
  assert.ok(!rules(pardonOk).includes('request_ending'), rules(pardonOk).join());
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

// ── PR 310 채점 감점 고침(2026-12-22 -b): 알맹이 낱말 대조 · 한 칸 한 문장 · 긴 물음 다듬기 · 실적 표현 ─────────────

const runShape = (mut, data, over) => {
  const r = LIVE_SHAPE();
  mut(r.draft);
  return call(world({ env: LIVE, live: () => geminiOk(r) }), data ? withData(data, over) : req(over));
};

test('소식지 · 알맹이 낱말 대조: 단 근거 줄에 없는 참가비 · 장소 · 준비물 · 교통 · 마감 · 효과는 아무 근거 번호를 달아도 막고, 그 낱말이 든 줄을 달면 통과', async () => {
  for (const [text, words] of [
    ['특강 참가비는 따로 받지 않습니다.', ['참가비']],
    ['특강은 강당에서 진행합니다.', ['강당']],
    ['특강에는 필기구와 교재를 챙겨 주세요.', ['필기구', '교재']],
    ['특강으로 성적이 오릅니다.', ['성적']],
    ['특강은 선착순으로 마감합니다.', ['선착순', '마감']],
    ['특강 날에는 셔틀을 운행합니다.', ['셔틀']],
  ]) {
    const b = await runShape((d) => (d.news[0].sentences[1] = { text, from: ['s1'] }));
    assert.equal(b.ok, false, text);
    assert.deepEqual(
      b.hits.filter((h) => h.rule === 'nl_unsupported_fact').map((h) => [h.where, h.match, h.level]),
      words.map((w) => ['news1', w, 'block']),
      text,
    );
  }
  const source = `${DATA.source}\n\n겨울방학 특강 참가비는 따로 받지 않습니다.`;
  const wrongLine = await runShape((d) => (d.news[0].sentences[1] = { text: '특강 참가비는 따로 받지 않습니다.', from: ['s1'] }), { source });
  assert.ok(rules(wrongLine).includes('nl_unsupported_fact'), '자료에 있어도 그 낱말이 없는 줄(s1)을 달면 막는다');
  const rightLine = await runShape((d) => (d.news[0].sentences[1] = { text: '특강 참가비는 따로 받지 않습니다.', from: ['s3'] }), { source });
  assert.equal(rightLine.ok, true, JSON.stringify(rightLine.hits));
  // 사실 낱말이 아닌 알맹이 낱말은 경고(노란 확인)만 — 낱말을 돌려준다
  const warn = await runShape((d) => (d.news[0].sentences[1] = { text: '특강은 로봇 코딩 중심으로 진행합니다.', from: ['s1'] }));
  assert.equal(warn.ok, true, JSON.stringify(warn.hits));
  assert.deepEqual(
    warn.checks.hits.filter((h) => h.rule === 'nl_unsupported').map((h) => [h.where, h.match, h.level]),
    [
      ['news1', '로봇', 'warn'],
      ['news1', '코딩', 'warn'],
    ],
  );
});

test('소식지 · 한 칸 한 문장: 한 칸에 두 문장이면 nl_one_sentence, 문장 수 한도는 칸 수가 아니라 실제 문장 수로 센다', async () => {
  const two = await runShape((d) => (d.news[0].sentences = [{ text: '겨울방학 동안 개념 복습 특강을 엽니다. 특강은 개념 복습 중심으로 진행합니다.', from: ['c1'] }]));
  assert.equal(two.ok, false);
  assert.deepEqual(
    two.hits.filter((h) => h.rule === 'nl_one_sentence').map((h) => [h.where, h.match]),
    [['news1', '2문장']],
  );
  const packed = await runShape((d) =>
    d.news[0].sentences.push({ text: '특강은 개념 복습 중심으로 진행합니다. 특강은 개념 복습 중심으로 진행합니다.', from: ['s1'] }),
  );
  assert.ok(packed.hits.some((h) => h.rule === 'length' && h.where === 'news1' && h.match === '4문장'), JSON.stringify(packed.hits));
  const intro = await runShape((d) => (d.intro[1].text = '자습실 운영 소식도 함께 담았습니다. 겨울방학 특강 소식도 담았습니다. 자습실 소식도 담았습니다.'));
  assert.ok(intro.hits.some((h) => h.rule === 'length' && h.where === 'intro' && h.match === '4문장'), JSON.stringify(intro.hits));
});

test('소식지 · 긴 물음: 80자 넘는 물음 · 30자 넘는 고르는 답은 버리지 않고 낱말 · 문장 끝에서 다듬는다', async () => {
  const longQ = '겨울방학 특강을 안내할 때 학부모님께 가장 먼저 알리고 싶은 점이 무엇인지, 특강의 목표와 대상, 수업 방식 가운데 어떤 내용을 앞에 두면 좋을지 알려 주세요.';
  const longC = '수업 방식과 대상 학년을 먼저 알리고 목표는 뒤에 둡니다';
  assert.ok([...longQ].length > 80 && [...longC].length > 30);
  const w = world({ env: LIVE, live: () => geminiOk({ questions: [{ text: longQ, choices: [longC, '특강 목표'] }] }) });
  const b = await call(w, req());
  assert.equal(b.ok, true, JSON.stringify(b));
  assert.equal(b.kind, 'questions');
  assert.equal(b.questions.length, 1);
  const q = b.questions[0];
  assert.equal(q.id, 'q1');
  assert.ok([...q.text].length <= 80 && [...q.text].length >= 40, q.text);
  assert.ok(longQ.startsWith(q.text), '앞에서부터 남긴다');
  assert.ok(longQ[q.text.length] === ' ', '낱말 가운데서 자르지 않는다');
  assert.equal(q.choices.length, 2);
  assert.ok([...q.choices[0]].length <= 30 && longC.startsWith(q.choices[0]) && longC[q.choices[0].length] === ' ', q.choices[0]);
  assert.equal(q.choices[1], '특강 목표');
});

test('소식지 · 실적 표현: "서울대 진학생을 배출했습니다" · "수상자"는 본사 · 합격 · 실적 낱말이 없어도 look_results 로 막는다', async () => {
  for (const [text, match] of [
    ['겨울방학 특강에서 서울대 진학생을 배출했습니다.', '서울대'],
    ['겨울방학 특강에서 경시대회 수상자가 나왔습니다.', '수상자'],
  ]) {
    const b = await runShape((d) => (d.news[0].sentences[1] = { text, from: ['s1'] }));
    assert.equal(b.ok, false, text);
    assert.ok(b.hits.some((h) => h.rule === 'look_results' && h.match === match), JSON.stringify(b.hits));
  }
});

// ── PR 314 채점 막는 것 1 · 감점 고침 ─────────────

test('소식지 · 실적 표현은 단 근거 줄에 없는 실적 주장만: 근거 줄을 옮긴 "서울대공원" · "의대 입시 전략", 낱말 조각 "수상한"은 통과, 근거 줄에 없는 "의대에 간 학생"은 막음', async () => {
  const source = `${DATA.source}\n\n서울대공원으로 현장 체험을 갑니다.\n\n의대 입시 전략 설명회를 엽니다.`;
  for (const [text, from] of [
    ['서울대공원으로 현장 체험을 갑니다.', ['s3']],
    ['의대 입시 전략 설명회를 엽니다.', ['s4']],
    ['특강에서는 수상한 점을 찾아 다시 풉니다.', ['s1']],
  ]) {
    const b = await runShape((d) => (d.news[0].sentences[1] = { text, from }), { source });
    assert.equal(b.ok, true, `${text} ${JSON.stringify(b.hits)}`);
  }
  const claim = await runShape((d) => (d.news[0].sentences[1] = { text: '의대에 간 학생이 많습니다.', from: ['s4'] }), { source });
  assert.ok(claim.hits.some((h) => h.rule === 'look_results' && h.match === '의대'), JSON.stringify(claim.hits));
});

test('소식지 · 낱말 조각 · 붙여 쓴 두 문장: "효과적으로" · "상승하는"은 사실 낱말이 아니고, "엽니다.자습실도" 처럼 띄어쓰기 없이 이은 두 문장도 nl_one_sentence', async () => {
  for (const text of ['특강은 개념을 효과적으로 복습합니다.', '특강은 온도가 상승하는 까닭을 복습합니다.']) {
    const b = await runShape((d) => (d.news[0].sentences[1] = { text, from: ['s1'] }));
    assert.deepEqual(rules(b).filter((r) => r === 'nl_unsupported_fact'), [], `${text} ${JSON.stringify(b.hits)}`);
  }
  const glued = await runShape((d) => (d.news[0].sentences[1] = { text: '특강을 엽니다.자습실도 엽니다.', from: ['s1'] }));
  assert.ok(glued.hits.some((h) => h.rule === 'nl_one_sentence' && h.match === '2문장'), JSON.stringify(glued.hits));
});

test('2순위(원장님 결정 2026-12-28) · 소식지: 1순위 503 두 번 뒤 2순위가 답하고, 2순위도 막히면 실패 — 기록 한 줄에 checks.fallback', async () => {
  const mark = { model: 'gemini-helium', from_error: 'http_503_unavailable' };
  for (const second of [true, false]) {
    let n = 0;
    const w = world({ env: LIVE, live: () => (++n > 2 && second ? geminiOk({ questions: [{ text: '[가짜] 어떤 소식인가요?', choices: [] }] }) : { status: 503, text: async () => JSON.stringify({ error: { status: 'UNAVAILABLE' } }) }) });
    const b = await call(w, req());
    assert.deepEqual(w.fetches.map((x) => /models\/([^:]+):/.exec(x.u)[1]), ['gemini-4-neon', 'gemini-4-neon', 'gemini-helium']);
    assert.deepEqual([b.ok, b.kind, b.model], second ? [true, 'questions', 'gemini-helium'] : [false, undefined, undefined], JSON.stringify(b));
    assert.deepEqual([w.begins.length, w.finishes.length], [1, 1]);
    assert.deepEqual(w.finishes[0].p_checks.fallback, mark);
  }
});

test('2순위 안내 · 시험 스위치(원장님 승인 2026-12-28) · 소식지: 503 뒤 2순위 404 면 1순위 안내, 스위치 yes 면 2순위만 부르고 응답 · 기록에 표시', async () => {
  const [FIRST, SECOND, TRIAL] = ['gemini-4-neon', 'gemini-helium', 'trial_skip_primary'];
  const nope = (status, word) => ({ status, text: async () => JSON.stringify({ error: { status: word } }) });
  const good = geminiOk({ questions: [{ text: '[가짜] 어떤 소식인가요?', choices: [] }] });
  const go = async (sw, replies) => {
    let n = 0;
    const w = world({ env: { ...LIVE, ...sw }, live: () => replies[Math.min(n++, replies.length - 1)] });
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

/**
 * 수업 살펴보기(class_look) 단위 시험: 요청 검사 · 가리기 · 근거 줄 · 사진 관문 · 프롬프트 · 응답 해석 · 검사 · 본문 잇기.
 * 모든 자료는 [가짜](예시 글과 다른 주제). 네트워크 · 키 없음. 실행: node --test supabase/functions/ai-write/look-unit.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { aiTextCheck, CLASS_LOOK_LIMITS as LL } from '../_shared/ai-guard.ts';
import { PROMPT_MARKER } from '../_shared/prompt-marker.ts';
import { isPhotoCheck as isPhotoCheckAdmin } from '../../../src/lib/admin/editor/mask/record.ts';
import { CLASS_LOOK_PROMPT_VERSION } from './config.ts';
import { INPUT_MESSAGE, parseRequest } from './request.ts';
import { factSources, lookAllowTerms, maskLook, memoLines, teacherSources } from './look-request.ts';
import { isPhotoCheck, mediaBase, photoGate, photoPath, PHOTO_MAX_BYTES, PHOTOS_MAX_BYTES, readPhotos, sniffImage, toBase64 } from './look-photos.ts';
import { DRAFT_SCHEMA, LOOK_CONCEPT_RULE, LOOK_COVER_RULE, LOOK_EVIDENCE_RULE, LOOK_NUMBER_RULE, LOOK_PHOTO_RULE, LOOK_SCHEMA_FIRST, LOOK_SCHEMA_TEXT, LOOK_SHORT_RULE, LOOK_SUMMARY_WANT, lookInstruction, lookPayload, lookRequestBody, REACTION_STEMS } from './look-prompt.ts';
import { checkLook, conceptData, coverIndexOf, lookBody, maskOutputLists, parseLookOutput, textParagraphs } from './look-check.ts';
import { fakeCover, fakeGroups, lookFakeCase, lookFakeReply } from './look-fake.ts';

const BASE = 'https://fakeproj.supabase.co/storage/v1/object/public/media/';
const uuid = (i) => `${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}`;
const url = (i, center = 'songdo', ext = 'webp') => `${BASE}${center}/posts/2026/${uuid(i)}.${ext}`;
const urls = (n) => Array.from({ length: n }, (_, i) => url(i + 1));
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 9, 9]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);

const lookBody0 = (over = {}) => ({
  template: 'class_look',
  center_id: 'songdo',
  post_id: 5,
  step: 'first',
  data: { lesson: '[가짜] 초5 과학 전기 회로 만들기', subject: '과학', grade: '초5', activities: ['전구 잇기'], photos: urls(4) },
  memo: '전구를 줄지어 이으면 어두워졌다\n나란히 이으면 밝기가 비슷했다',
  ...over,
});
const dataWith = (d) => lookBody0({ data: { ...lookBody0().data, ...d } });

// ── 요청 검사 ───────────────────────────────────────────

test('요청: 수업 살펴보기는 센터 글 · 저장한 글만, 걸음 값 · 어떤 수업 필수', () => {
  assert.equal(parseRequest(lookBody0()).ok, true);
  const code = (b) => {
    const r = parseRequest(b);
    return r.ok ? 'ok' : r.code;
  };
  assert.equal(code(lookBody0({ center_id: null })), 'look_center_only');
  assert.equal(code(lookBody0({ post_id: null })), 'look_post_required');
  assert.equal(code(lookBody0({ step: 'second' })), 'look_bad_step');
  assert.equal(code(lookBody0({ step: undefined })), 'look_bad_step');
  assert.equal(code(dataWith({ lesson: '   ' })), 'look_no_lesson');
  assert.equal(code(dataWith({ lesson: '가'.repeat(61) })), 'look_lesson_too_long');
  assert.equal(code(dataWith({ subject: '영어' })), 'look_bad_subject');
  assert.equal(code(dataWith({ subject: '' })), 'ok');
  assert.equal(code(dataWith({ grade: '가'.repeat(21) })), 'look_grade_too_long');
  assert.equal(code(dataWith({ activities: Array(7).fill('한 일') })), 'look_too_many_activities');
  assert.equal(code(dataWith({ activities: ['가'.repeat(61)] })), 'look_activity_too_long');
  // 모든 실패 코드에 운영실 문구가 있다
  for (const c of ['look_center_only', 'look_post_required', 'look_bad_step', 'look_no_lesson', 'look_photo_url', 'look_photo_unchecked', 'look_photo_big']) assert.ok(INPUT_MESSAGE[c], c);
});

test('요청: 사진 1~12장(F3 15장은 거절) · 같은 사진 두 번 거절 · 주소는 글자만', () => {
  const code = (photos) => {
    const r = parseRequest(dataWith({ photos }));
    return r.ok ? 'ok' : r.code;
  };
  assert.equal(code([]), 'look_no_photos');
  assert.equal(code(undefined), 'look_no_photos');
  assert.equal(code(urls(12)), 'ok');
  assert.equal(code(urls(15)), 'look_too_many_photos');
  assert.equal(code([url(1), url(1)]), 'look_photo_twice');
  assert.equal(code([url(1), 3]), 'look_bad_photo');
  assert.equal(code(['x'.repeat(501)]), 'look_bad_photo');
});

test('요청: 걸음마다 자료표 · 답 — 호출 1 은 없어야, 답 걸음은 답이, 호출 2 · 다시 만들기는 자료표 칸이 있어야', () => {
  const fact = { photo: 1, scene: '[가짜] 전구를 잇는 장면', tools: ['전구'], printed: '', handwriting: '' };
  const code = (over) => {
    const r = parseRequest(lookBody0(over));
    return r.ok ? 'ok' : r.code;
  };
  const d = lookBody0().data;
  assert.equal(code({ data: { ...d, facts: [fact] } }), 'look_bad_step');
  assert.equal(code({ step: 'answers', data: { ...d, facts: [fact], answers: [] } }), 'look_no_answers');
  assert.equal(code({ step: 'answers', data: { ...d, answers: [{ id: 'q1', question: '[가짜] 물음', answer: null }] } }), 'look_no_facts');
  assert.equal(code({ step: 'again', data: { ...d, facts: [] } }), 'ok');
  assert.equal(code({ step: 'again', data: { ...d, facts: [{ ...fact, photo: 5 }] } }), 'look_bad_facts');
  assert.equal(code({ step: 'again', data: { ...d, facts: [fact, fact] } }), 'look_bad_facts');
  assert.equal(code({ step: 'again', data: { ...d, facts: [{ ...fact, scene: '가'.repeat(121) }] } }), 'look_bad_facts');
  const ans = (a) => ({ step: 'answers', data: { ...d, facts: [fact], answers: [a] } });
  assert.equal(code(ans({ id: 'q4', question: '물음', answer: null })), 'look_bad_answers');
  assert.equal(code(ans({ id: 'q1', question: '물음', answer: '가'.repeat(61) })), 'look_answer_too_long');
  assert.equal(code(ans({ id: 'q1', question: '물음', answer: 3 })), 'look_bad_answers');
  const ok = parseRequest(lookBody0(ans({ id: 'q1', question: '물음', answer: '  ' })));
  assert.equal(ok.ok, true);
  assert.equal(ok.value.data.answers[0].answer, null, '빈 답은 건너뛰기');
});

test('가리기: 모든 칸의 확실 이름을 모은 뒤 모든 칸에서 가림 · 의심은 칸 이름과 함께 suspects', () => {
  const p = parseRequest(
    lookBody0({
      step: 'answers',
      memo: '노가빈 학생이 결과를 말했다\n전화 010-1234-5678',
      data: {
        ...lookBody0().data,
        activities: ['노가빈이 전구를 이음'],
        facts: [{ photo: 1, scene: '노가빈 학생의 공책', tools: [], printed: '', handwriting: '' }],
        answers: [{ id: 'q1', question: '[가짜] 결과는?', answer: '노가빈 학생이 밝다고 함' }],
      },
    }),
  );
  assert.equal(p.ok, true);
  const v = p.value;
  const m = maskLook(v.data, v.memo, v.again_reason, v.name_answers, 0, '송도센터');
  const all = JSON.stringify(m.data) + m.memo;
  assert.equal(all.includes('노가빈'), false, all);
  assert.ok(m.memo.includes('[전화번호]'));
  assert.ok(m.masked >= 4);
  assert.deepEqual(m.names, ['노가빈']);
  const s = maskLook({ ...v.data, activities: ['담임 가나리가 설명함'], facts: [], answers: [] }, '', null, { names: [], not_names: [] }, 0, '송도센터');
  assert.ok(s.suspects.length >= 1 && s.suspects.every((x) => x.field === 'activity'), JSON.stringify(s.suspects));
});

test('근거 줄: m1 = 어떤 수업, m2… = 한 일 → 메모 줄, a{k} = 답한 물음만, p{n} = 자료표 사진 번호', () => {
  const d = { lesson: 'L', activities: ['A1', 'A2'], memoLines: ['M1'], answers: [{ id: 'q1', question: 'Q1', answer: null }, { id: 'q2', question: 'Q2', answer: 'R2' }] };
  assert.deepEqual(
    teacherSources(d).map((s) => s.id),
    ['m1', 'm2', 'm3', 'm4', 'a2'],
  );
  assert.deepEqual(factSources([{ photo: 3, scene: 's', tools: [], printed: '', handwriting: '' }]).map((s) => [s.id, s.teacher]), [['p3', false]]);
  assert.deepEqual(memoLines('a\n\n b \r\nc'), ['a', 'b', 'c']);
  assert.equal(memoLines(Array.from({ length: 25 }, (_, i) => `줄${i}`).join('\n')).length, 20);
});

test('허용 낱말: 선생님 글은 참고 자료 아님, 자료표는 참고(노란 표시) — 근거에 같은 글자가 있으면 학년 · 숫자 허용, 수량 모양은 막음', () => {
  const d = { lesson: '초5 과학 전기 회로', subject: '과학', grade: '초5', activities: [], memoLines: ['건전지 1.5V 사용'], answers: [], photoCount: 3 };
  const facts = [{ photo: 1, scene: '', tools: [], printed: '전압 3V 회로', handwriting: '' }];
  const terms = lookAllowTerms(d, facts);
  assert.ok(terms.some((t) => t.source === '학년' && !t.fromReference));
  assert.ok(terms.some((t) => t.source === '사진 1 자료표' && t.fromReference));
  const ok = aiTextCheck({ title: '회로', summary: '요약입니다.', body: '초5 학생들이 3V 회로를 꾸몄습니다.' }, { allowTerms: terms });
  assert.equal(ok.passed, true, JSON.stringify(ok.hits));
  assert.ok(ok.allowed.some((a) => a.token === '3V' && a.fromReference));
  const no = aiTextCheck({ title: '회로', summary: '요약입니다.', body: '초6 학생들이 전구 2개를 이었습니다.' }, { allowTerms: terms });
  assert.equal(no.passed, false);
  assert.deepEqual([...new Set(no.hits.map((h) => h.rule))].sort(), ['digit', 'grade']);
});

// ── 사진 관문 ───────────────────────────────────────────

test('사진 관문: 이 프로젝트 저장소 · media 버킷 · 이 센터 posts 폴더 · uuid.webp|jpg 꼴만', () => {
  assert.equal(mediaBase('https://fakeproj.supabase.co/'), BASE);
  assert.equal(mediaBase(''), null);
  assert.equal(mediaBase('javascript:alert(1)'), null);
  assert.equal(mediaBase('http://127.0.0.1:54321'), 'http://127.0.0.1:54321/storage/v1/object/public/media/');
  assert.equal(photoPath(url(1), BASE, 'songdo'), `songdo/posts/2026/${uuid(1)}.webp`);
  assert.equal(photoPath(url(1, 'songdo', 'jpg'), BASE, 'songdo'), `songdo/posts/2026/${uuid(1)}.jpg`);
  const bad = [
    url(1, 'cheongna'),
    url(1, 'songdo', 'png'),
    url(1, 'songdo', 'pdf'),
    url(1).replace('fakeproj.supabase.co', 'fakeproj.supabase.co.evil.example'),
    url(1).replace('https://fakeproj.supabase.co', 'https://evil.example'),
    url(1).replace('/public/media/', '/public/other/'),
    url(1).replace('/public/', '/sign/'),
    `${url(1)}?x=1`,
    `${url(1)}#a`,
    url(1).replace('songdo/posts', 'songdo/posts/../posts'),
    url(1).replace('songdo/posts', 'songdo%2Fposts'),
    url(1).replace('aaaa', 'AAAA'),
    url(1).replace('/2026/', '/26/'),
    `${BASE}songdo/timetables/2026/${uuid(1)}.webp`,
    `${BASE}common/posts/2026/${uuid(1)}.webp`,
    `//fakeproj.supabase.co/storage/v1/object/public/media/songdo/posts/2026/${uuid(1)}.webp`,
  ];
  for (const u of bad) assert.equal(photoPath(u, BASE, 'songdo'), null, u);
  assert.equal(photoPath(url(1), null, 'songdo'), null);
  assert.equal(photoPath(url(1), BASE, 'song/do'), null);
});

test('사진 관문: 가림 기록 모양 검사는 관리자 화면(record.ts isPhotoCheck)과 같은 결과', () => {
  const rows = [
    { url: 'u', faces: 2, boxes: 1, auto: 1, none: false },
    { url: 'u', faces: 0, boxes: 0, auto: 0, none: true },
    { url: 'u', faces: 0, boxes: 0, auto: 0, none: false },
    { url: 'u', faces: 1, boxes: 0, auto: 2, none: false },
    { url: '', faces: 1, boxes: 0, auto: 0, none: false },
    { url: 'u', faces: -1, boxes: 0, auto: 0, none: false },
    { url: 'u', faces: 1.5, boxes: 0, auto: 0, none: false },
    { url: 'u', faces: 10001, boxes: 0, auto: 0, none: false },
    { url: 'u', faces: 1, boxes: 0, auto: 0 },
    null,
    'u',
  ];
  for (const r of rows) assert.equal(isPhotoCheck(r), isPhotoCheckAdmin(r), JSON.stringify(r));
});

test('사진 관문: 저장된 가림 기록에 같은 주소 줄이 있는 사진만 — 하나라도 아니면 전체 거절', () => {
  const photos = urls(3);
  const checks = photos.map((u) => ({ url: u, faces: 1, boxes: 0, auto: 1, none: false }));
  const ok = photoGate(photos, BASE, 'songdo', checks);
  assert.equal(ok.ok, true);
  assert.equal(ok.paths.length, 3);
  assert.deepEqual(photoGate(photos, BASE, 'songdo', checks.slice(0, 2)), { ok: false, code: 'look_photo_unchecked' });
  assert.deepEqual(photoGate(photos, BASE, 'songdo', [...checks.slice(0, 2), { ...checks[2], none: true }]), { ok: false, code: 'look_photo_unchecked' }, '모양이 틀린 기록은 없는 것');
  assert.deepEqual(photoGate(photos, BASE, 'songdo', undefined), { ok: false, code: 'look_photo_unchecked' });
  assert.deepEqual(photoGate([...photos, url(9, 'cheongna')], BASE, 'songdo', [...checks, { url: url(9, 'cheongna'), faces: 0, boxes: 0, auto: 0, none: true }]), { ok: false, code: 'look_photo_url' });
});

test('사진 읽기: 형식(WebP · JPEG 첫 바이트) · 장마다 · 합 용량 · 읽기 실패 — base64 는 Buffer 와 같음', async () => {
  assert.equal(sniffImage(WEBP), 'image/webp');
  assert.equal(sniffImage(JPEG), 'image/jpeg');
  assert.equal(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null);
  const big = new Uint8Array(70000).map((_, i) => i % 256);
  assert.equal(toBase64(big), Buffer.from(big).toString('base64'));
  const ok = await readPhotos(['a', 'b'], async (p) => (p === 'a' ? WEBP : JPEG));
  assert.equal(ok.ok, true);
  assert.deepEqual(
    ok.parts.map((x) => [x.n, x.mime, x.data]),
    [
      [1, 'image/webp', Buffer.from(WEBP).toString('base64')],
      [2, 'image/jpeg', Buffer.from(JPEG).toString('base64')],
    ],
  );
  assert.deepEqual(await readPhotos(['a'], async () => null), { ok: false, code: 'look_photo_read' });
  assert.deepEqual(await readPhotos(['a'], async () => { throw new Error('x'); }), { ok: false, code: 'look_photo_read' });
  assert.deepEqual(await readPhotos(['a'], async () => new Uint8Array([1, 2, 3, 4])), { ok: false, code: 'look_photo_type' });
  const huge = new Uint8Array(PHOTO_MAX_BYTES + 1);
  huge.set(WEBP);
  assert.deepEqual(await readPhotos(['a'], async () => huge), { ok: false, code: 'look_photo_big' });
  const near = new Uint8Array(PHOTO_MAX_BYTES);
  near.set(WEBP);
  const n = Math.ceil(PHOTOS_MAX_BYTES / PHOTO_MAX_BYTES) + 1;
  let reads = 0;
  const r = await readPhotos(Array(n).fill('a'), async () => {
    reads += 1;
    return near;
  });
  assert.deepEqual(r, { ok: false, code: 'look_photo_big' });
  assert.equal(reads, PHOTOS_MAX_BYTES / PHOTO_MAX_BYTES + 1, '합 상한을 넘은 장에서 멈춘다');
});

// ── 프롬프트 ────────────────────────────────────────────

const masked = (step = 'first', over = {}) =>
  maskLook(
    { step, lesson: '[가짜] 초5 과학 전기 회로', subject: '과학', grade: '초5', activities: ['전구 잇기'], photos: urls(4), facts: [], answers: [], ...over },
    '나란히 이으면 밝기가 비슷했다',
    null,
    { names: [], not_names: [] },
    0,
    '송도센터',
  );

test('프롬프트: 첫 줄 표시 · 판, 근거 · 수 · 짧게 규칙, 말투(합니다체 · 느낌표 · 친구들), 물음 규칙은 호출 1 에만', () => {
  const first = lookInstruction('first');
  const text = lookInstruction('answers');
  assert.ok(first.startsWith(`${PROMPT_MARKER} ${CLASS_LOOK_PROMPT_VERSION}`));
  for (const s of [LOOK_EVIDENCE_RULE, LOOK_NUMBER_RULE, LOOK_SHORT_RULE, '느낌표를 쓰지 않는다', '"친구들"이라고 쓰지 않는다', '해요체']) {
    assert.ok(first.includes(s) && text.includes(s), s);
  }
  assert.ok(first.includes('questions 에 물음을 3개까지'));
  assert.equal(text.includes('questions 에 물음을'), false);
  assert.ok(text.includes('다시 묻지 않는다'));
  assert.ok(CLASS_LOOK_PROMPT_VERSION.length <= 40);
  for (const stem of ['집중', '칭찬', '다음 시간']) assert.ok(REACTION_STEMS.includes(stem));
});

test('프롬프트 판 b(실제 AI 1판 불합격 뒤): 분량 목표 · 재료 규칙 · 사진 묶음 · [참고] 정확성 · 되묻기 조건 · 말투 경고 낱말이 지시에 있다', () => {
  assert.equal(CLASS_LOOK_PROMPT_VERSION, 'ai-write-class-look-2026-12-22-b');
  const first = lookInstruction('first');
  const text = lookInstruction('answers');
  for (const ins of [first, text]) {
    // A-1 분량: 본문 500~650 · 단계 4~5(적어도 3) · 단계 2~3문장 · 도입 2문장 · 마무리 2~3문장 · [참고] 200~300
    for (const w of ['500~650자', '4~5개, 적어도 3개', '단계 설명은 2~3문장', '도입 2문장', '마무리 2~3문장', '200~300자', '몇 줄짜리 요약으로 끝내지 않는다']) assert.ok(ins.includes(w), w);
    // A-2 재료: 지어내지 않음 · 늘리는 재료는 선생님 글과 사진에 보이는 것
    assert.ok(ins.includes(LOOK_SHORT_RULE) && LOOK_SHORT_RULE.includes('분량을 채우려고 지어내지 않는다') && LOOK_SHORT_RULE.includes('사진에 실제로 보이는 것'));
    // A-3 · 4 · 5 사진
    assert.ok(ins.includes(LOOK_PHOTO_RULE));
    for (const w of ['반복 사진은 가장 잘 보이는 한 장만', '한 묶음에 같은 대상의 반복 사진을 넣지 않는다', '2~3장을 권한다', '한 장뿐이면 한 장으로 둔다', '도구가 하나만 보이는데', '무엇에 대해 이야기했다']) assert.ok(LOOK_PHOTO_RULE.includes(w), w);
  // 지시문에 고정 시험 묶음(F1~F6)의 단원 낱말 · 1판 실패 문구를 넣지 않는다(시험에 맞춘 꼴 막기)
  for (const step of ['first', 'answers', 'again']) {
    const text = lookInstruction(step);
    for (const w of ['자석', '마주 대', '전구', '전지', '회로', '쌓기나무', '가열', '수증기', '원액', '주스', '지레', '병따개', '클립', '나침반']) assert.ok(!text.includes(w), `${step}: ${w}`);
  }
    // A-6 제목 22 · 요약 58 · docs/19 경고 낱말(통해 → ~하며 · ~로) · 끝말 되풀이
    assert.equal(LOOK_SUMMARY_WANT, 58);
    for (const w of ['22자 안', '58자 안', '통해(→ ~하며 · ~로)', '및(→ 과/와)', '확인했어요 · 관찰했어요 · 정리했어요', '다정한 해요체']) assert.ok(ins.includes(w), w);
    // A-7 [참고] 정확성 — 어느 단원에나 통하는 지시(특정 단원 낱말 없음)
    assert.ok(ins.includes(LOOK_CONCEPT_RULE));
    for (const w of ['교과서 수준', '눈에 보이는 것과 보이지 않는 것', '"정확히", "항상"']) assert.ok(LOOK_CONCEPT_RULE.includes(w), w);
    for (const w of ['수증기', '김은', '상태 변화', '쌓기나무']) assert.equal(LOOK_CONCEPT_RULE.includes(w), false, w);
    // 옛 "이미 물음을 한 번" 길은 없다
    assert.equal(ins.includes('이미 물음을 한 번 했다'), false);
  }
  // 되묻기 조건(A-2): 한 일 · 메모 2줄 이하 + 단계 3개 못 채움 — 호출 1 에만
  assert.ok(first.includes('합쳐 2줄 이하이고') && first.includes('3개 채우지 못한다'));
  assert.equal(text.includes('합쳐 2줄 이하이고'), false);
  // 모두 건너뛰면 짧게(호출 2)
  assert.ok(text.includes('물음을 모두 건너뛰었으면 길이 목표를 맞추지 말고'));
  // 응답 모양 설명도 판 b 값
  assert.ok(LOOK_SCHEMA_TEXT.properties.draft.properties.steps.items.properties.sentences.description.startsWith('단계 설명 2~3문장'));
  assert.equal(LOOK_SCHEMA_TEXT.properties.draft.properties.steps.maxItems, 5);
});

test('프롬프트: 자료는 근거 번호 붙은 줄 · 사진 주소 없음, 사진 조각은 호출 1 에만, 응답 모양은 걸음마다', () => {
  const m = masked();
  const p = lookPayload(m);
  assert.deepEqual(p['선생님 글'].map((x) => x.번호), ['m1', 'm2', 'm3']);
  assert.equal(p['사진 수'], 4);
  assert.equal(JSON.stringify(p).includes('supabase'), false);
  const photos = [{ n: 1, mime: 'image/webp', data: 'QUJD', bytes: 3 }];
  const b1 = lookRequestBody(m, 'high', photos);
  assert.deepEqual(b1.contents[0].parts.slice(1), [{ text: '사진 1' }, { inline_data: { mime_type: 'image/webp', data: 'QUJD' } }]);
  assert.equal(b1.generationConfig.responseJsonSchema, LOOK_SCHEMA_FIRST);
  const m2 = masked('answers', { facts: [{ photo: 2, scene: '[가짜] 장면', tools: ['전구'], printed: '', handwriting: '' }], answers: [{ id: 'q1', question: '[가짜] 결과?', answer: '어두워짐' }, { id: 'q2', question: '[가짜] 결론?', answer: null }] });
  const b2 = lookRequestBody(m2, 'high', photos);
  assert.equal(b2.contents[0].parts.length, 1, '호출 2 는 사진 조각을 붙이지 않는다');
  assert.equal(b2.generationConfig.responseJsonSchema, LOOK_SCHEMA_TEXT);
  const p2 = lookPayload(m2);
  assert.deepEqual(p2['자료표'].map((x) => x.번호), ['p2']);
  assert.deepEqual(p2['물음 답'].map((x) => x.번호), ['a1']);
  assert.deepEqual(p2['건너뛴 물음'], ['[가짜] 결과?'.replace('결과', '결론')]);
  assert.equal(LOOK_SCHEMA_FIRST.properties.questions.maxItems, LL.questions);
  assert.equal(LOOK_SCHEMA_FIRST.properties.facts.maxItems, LL.photosMax);
  assert.equal(LOOK_SCHEMA_TEXT.properties.draft.properties.steps.maxItems, LL.stepsMax);
  assert.equal('questions' in LOOK_SCHEMA_TEXT.properties, false);
});

// ── 응답 해석 ───────────────────────────────────────────

const S = (text, from = ['m1']) => ({ text, from });
const draft0 = (over = {}) => ({
  title: '가짜 응답 전구 잇는 방법과 밝기',
  summary: '전구를 잇는 방법을 견주어 본 과학 수업입니다.',
  intro: [S('전구와 전지로 회로를 꾸민 수업이었습니다.')],
  steps: [
    { photos: [1, 2], sentences: [S('전구를 줄지어 이은 회로를 만들었습니다.', ['p1'])] },
    { photos: [3, 4], sentences: [S('전구를 나란히 이은 회로를 꾸몄습니다.', ['p3', 'm2'])] },
  ],
  closing: [S('잇는 방법에 따라 밝기가 달라졌습니다.', ['m3'])],
  concept: {
    term: '회로',
    title: '회로란',
    card: { kind: 'compare', left: { label: '줄지어 잇기', line: '전구가 어두워짐' }, right: { label: '나란히 잇기', line: '밝기가 비슷함' }, band: '잇는 방법에 따라 밝기가 달라짐' },
    definition: '회로는 전기가 흐르도록 부품을 이은 길입니다.',
    principle: '전기가 지나는 길에 따라 전구 밝기가 달라집니다.',
    examples: ['집 안의 전등은 나란히 이어져 있습니다.'],
  },
  ...over,
});
const facts4 = [1, 2, 3, 4].map((photo) => ({ photo, scene: `[가짜] 장면 ${photo}`, tools: ['전구'], printed: photo === 1 ? '전기 회로 꾸미기' : '', handwriting: '' }));

test('응답 해석: 호출 1 — 틀린 자료표 줄 · 묶음 · 물음 · 고르는 답은 버리고, 물음이 있으면 글을 버린다(물음 3개까지)', () => {
  const raw = {
    facts: [...facts4, { photo: 9, scene: 'x', tools: [], printed: '', handwriting: '' }, facts4[0]],
    groups: [[1, 2], [2, 3], [3, 4, 5], [4]],
    questions: [
      { text: '[가짜] 결과는 어땠습니까?', choices: ['어두워졌다', '밝아졌다', '어두워졌다', '가'.repeat(31)] },
      { text: '[가짜] 결론은?', choices: ['하나뿐'] },
      { text: '', choices: [] },
      { text: '[가짜] 셋째 물음', choices: [] },
      { text: '[가짜] 넷째 물음', choices: [] },
    ],
    draft: draft0(),
  };
  const out = parseLookOutput(raw, 'first', 4, []);
  assert.equal(out.facts.length, 4);
  assert.deepEqual(out.groups, [[1, 2], [4]]);
  assert.deepEqual(out.questions.map((q) => [q.id, q.choices]), [['q1', ['어두워졌다', '밝아졌다']], ['q2', []], ['q3', []]]);
  assert.equal(out.draft, null, '물음이 있으면 글을 버린다');
  assert.deepEqual(out.dropped, { facts: 2, groups: 2, questions: 2, choices: 3 });
  const noQ = parseLookOutput({ ...raw, questions: [] }, 'first', 4, []);
  assert.ok(noQ.draft);
  assert.equal(parseLookOutput({ facts: [], groups: [], questions: [] }, 'first', 4, []), null, '물음도 글도 없으면 모양 오류');
  assert.equal(parseLookOutput({ draft: { ...draft0(), steps: [] } }, 'again', 4, []), null);
  assert.equal(parseLookOutput({ draft: { ...draft0(), intro: [{ text: 'x' }] } }, 'again', 4, []), null, '근거 칸 없는 문장은 모양 오류');
  assert.equal(parseLookOutput({ questions: [{ text: 'q', choices: [] }] }, 'answers', 4, []), null, '호출 2 는 물음을 읽지 않는다');
  const again = parseLookOutput({ draft: draft0() }, 'again', 4, facts4);
  assert.equal(again.facts.length, 4, '호출 2 · 다시 만들기는 요청 자료표');
});

test('대표 사진(cover_index, Item 147 후속): 응답 모양 필수 칸 · 지시(모든 걸음) · 1..사진 수 정수만, 아니면 1', () => {
  // 응답 모양: 글마다 정수 하나(추가 AI 호출 없이 같은 응답에) — 호출 1 · 2 · 다시 만들기가 같은 DRAFT_SCHEMA
  assert.equal(DRAFT_SCHEMA.properties.cover_index.type, 'integer');
  assert.ok(DRAFT_SCHEMA.required.includes('cover_index'));
  assert.equal(LOOK_SCHEMA_FIRST.properties.draft, DRAFT_SCHEMA);
  assert.equal(LOOK_SCHEMA_TEXT.properties.draft, DRAFT_SCHEMA);
  for (const step of ['first', 'answers', 'again']) assert.ok(lookInstruction(step).includes(LOOK_COVER_RULE), step);
  for (const w of ['cover_index', '사진 번호(1부터) 한 장', 'steps 의 photos 에 넣은 사진 가운데', '사진이 1장이면 1']) assert.ok(LOOK_COVER_RULE.includes(w), w);
  // 해석: 범위 안 정수는 그대로, 빠짐 · 0 · 사진 수 넘음 · 소수 · 글자 · 음수는 1(글을 버리지 않는다)
  const at = (v, n = 4, step = 'again') => parseLookOutput({ draft: draft0(v === undefined ? {} : { cover_index: v }) }, step, n, facts4).draft.cover_index;
  assert.equal(at(3), 3);
  assert.equal(at(4), 4);
  assert.equal(at(1), 1);
  for (const bad of [undefined, 0, 5, 99, 1.5, '2', -1, null, Number.NaN]) assert.equal(at(bad), 1, String(bad));
  assert.equal(at(2, 1), 1, '사진 1장이면 늘 1');
  assert.equal(at(2, 4, 'answers'), 2);
  const first = parseLookOutput({ facts: facts4, groups: [], questions: [], draft: draft0({ cover_index: 3 }) }, 'first', 4, []);
  assert.equal(first.draft.cover_index, 3, '호출 1 도 같은 해석');
  assert.equal(coverIndexOf(2, 2), 2);
  assert.equal(coverIndexOf(3, 2), 1);
  // 가짜 응답: 사진 2장 이상이면 2(단계 묶음 안), 1장이면 1 — 모든 글 경우
  assert.equal(fakeCover(1), 1);
  assert.equal(fakeCover(2), 2);
  for (const memo of ['', '[가짜:흐름]', '[가짜:사진적음]', '[가짜:섞임]', '[가짜:근거없음]']) {
    const r = lookFakeReply({ step: 'first', photoCount: 6, m: ['m1'], p: [], a: [], memo });
    assert.equal(r.draft.cover_index, 2, memo);
    assert.ok(r.draft.steps.some((s) => s.photos.includes(2)), `${memo}: 고른 사진이 단계 묶음에 있다`);
  }
  const ans = lookFakeReply({ step: 'answers', photoCount: 3, m: ['m1'], p: ['p1', 'p2', 'p3'], a: ['a1'], memo: '[가짜:되묻기]' });
  assert.equal(ans.draft.cover_index, 2);
  assert.equal(lookFakeReply({ step: 'again', photoCount: 1, m: ['m1'], p: ['p1'], a: [], memo: '' }).draft.cover_index, 1);
});

test('자료표 · 물음 가리기: 이름 · 전화 · 다른 기관 이름(우리 센터 이름은 그대로)', () => {
  const out = {
    facts: [{ photo: 1, scene: '가짜비교학원 교재를 보는 장면', tools: [], printed: '송도센터 활동지 010-1111-2222', handwriting: '노가빈 학생 답' }],
    questions: [{ id: 'q1', text: '노가빈 학생의 답이 맞습니까?', choices: ['맞다', '아니다'] }],
  };
  const r = maskOutputLists(out, ['노가빈'], [], '송도센터');
  const all = JSON.stringify(r);
  for (const s of ['가짜비교학원', '노가빈', '010-1111-2222']) assert.equal(all.includes(s), false, s);
  assert.ok(all.includes('[기관]') && all.includes('송도센터'));
  assert.ok(r.masked >= 4);
});

// ── 검사 ────────────────────────────────────────────────

const ctx = (over = {}) => {
  const m = masked('again', { facts: facts4 });
  return { data: m.data, facts: facts4, guard: { allowTerms: lookAllowTerms(m.data, facts4) }, centerName: '송도센터', ...over };
};
const rules = (r) => r.hits.filter((h) => h.level === 'block').map((h) => `${h.rule}@${h.where}`);

test('검사: 기본 글 통과 · 근거 목록 · 짧으면 short(막지 않음)', () => {
  const r = checkLook(draft0(), ctx());
  assert.deepEqual(rules(r), []);
  assert.equal(r.passed, true);
  assert.equal(r.short, true, '본문 400자 미만 · 단계 2 → 짧게 표시');
  assert.deepEqual(r.evidence.map((e) => [e.where, e.from]), [['intro', ['m1']], ['step1', ['p1']], ['step2', ['p3', 'm2']], ['closing', ['m3']]]);
});

test('검사: 근거 없는 문장 · 없는 번호(자료표에서 선생님이 지운 줄 · 건너뛴 답 포함)는 막음', () => {
  const d = draft0({ intro: [S('근거 없는 문장입니다.', [])], closing: [S('답 문장입니다.', ['a1']), S('사진 문장입니다.', ['p9'])] });
  assert.deepEqual(rules(checkLook(d, ctx())), ['evidence_missing@intro', 'evidence_unknown@closing', 'evidence_unknown@closing']);
  const fewer = ctx({ facts: facts4.slice(1) });
  assert.deepEqual(rules(checkLook(draft0(), fewer)), ['evidence_unknown@step1'], '지운 자료표 줄(p1)은 근거가 아니다');
});

test('검사: 반응 · 칭찬 · 다음 시간 낱말은 선생님 글에 있을 때만(자료표에 있어도 안 됨)', () => {
  const d = draft0({ closing: [S('학생들이 끝까지 집중했습니다. 다음 시간에는 자석을 다룹니다.', ['m1'])] });
  assert.deepEqual(rules(checkLook(d, ctx())), ['reaction@closing', 'reaction@closing']);
  const withMemo = masked('again', { facts: facts4, activities: ['끝까지 집중함', '다음 시간 자석'] });
  assert.deepEqual(rules(checkLook(d, ctx({ data: withMemo.data }))), []);
  const factOnly = ctx({ facts: facts4.map((f) => ({ ...f, scene: '집중하는 장면' })) });
  assert.deepEqual(rules(checkLook(draft0({ closing: [S('끝까지 집중했습니다.', ['p1'])] }), factOnly)), ['reaction@closing']);
});

test('검사: 이름 · 다른 기관 · 과장 · 느낌표 · 친구들 · 말끝 섞임 · 숫자(근거 밖) · 학교 — F6 꼴', () => {
  const d = draft0({
    title: '가짜 응답 최고의 자석 수업',
    steps: [
      { photos: [1, 2], sentences: [S('김가짜 학생이 막대자석을 들었습니다.', ['p1'])] },
      { photos: [3, 4], sentences: [S('가짜비교학원에서 배운 방법과 견주었어요.', ['p3'])] },
    ],
    closing: [S('친구들이 전구 3개를 학교에서 이었습니다!', ['m1'])],
  });
  const got = new Set(rules(checkLook(d, ctx())).map((x) => x.split('@')[0]));
  for (const r of ['banned', 'person_name', 'other_org', 'mixed_ending', 'look_voice', 'digit', 'school']) assert.ok(got.has(r), `${r}: ${[...got]}`);
  // 우리 센터 이름 · 일반 말(수학 학원)은 다른 기관이 아니다
  assert.deepEqual(rules(checkLook(draft0({ closing: [S('송도센터 수학 학원 수업을 마쳤습니다.', ['m1'])] }), ctx())), []);
});

test('검사: 사진 묶음 번호(없는 번호 · 겹침 · 5장) · 단계 6개 · 도입 90 · 마무리 120 · 문단 120(띄어쓰기 뺀 — 판 b)', () => {
  const steps = [
    { photos: [1, 2, 3, 4, 2], sentences: [S('가.', ['p1'])] },
    { photos: [9], sentences: [S('나.', ['p1'])] },
    { photos: [], sentences: [S('다.', ['p1'])] },
    { photos: [4], sentences: [S('라.', ['p1'])] },
    { photos: [], sentences: [S('마.', ['p1'])] },
    { photos: [], sentences: [S('바.', ['p1'])] },
  ];
  const r = rules(checkLook(draft0({ steps }), ctx()));
  for (const x of ['photos@step1', 'photos@step2', 'photos@step3', 'photos@step4', 'steps@body']) assert.ok(r.includes(x), `${x}: ${r}`);
  const long = (n) => [S(`${'가'.repeat(n - 5)}였습니다.`, ['m1'])];
  assert.deepEqual(rules(checkLook(draft0({ intro: long(90) }), ctx())), []);
  assert.deepEqual(rules(checkLook(draft0({ intro: long(91) }), ctx())), ['length@intro']);
  assert.deepEqual(rules(checkLook(draft0({ closing: long(120) }), ctx())), []);
  assert.deepEqual(rules(checkLook(draft0({ closing: long(121) }), ctx())), ['length@closing', 'length@closing'], '마무리 120 + 문단 120');
  const step121 = draft0({ steps: [{ photos: [1], sentences: long(121) }] });
  assert.deepEqual(rules(checkLook(step121, ctx())), ['length@step1']);
});

test('검사: [참고] — 주제 낱말이 제목 · 정의에 · 선생님 글이나 교재 글자에, 글 260자(판 c) · 카드 칸 길이 · 카드 모양 · 말투', () => {
  const c = draft0().concept;
  const with_ = (cc) => rules(checkLook(draft0({ concept: { ...c, ...cc } }), ctx()));
  assert.deepEqual(with_({}), []);
  assert.deepEqual(with_({ title: '전기란' }), ['concept_topic@concept.title']);
  assert.deepEqual(with_({ term: '전압', title: '전압이란', definition: '전압은 전기를 미는 힘입니다.' }), ['concept_topic@concept.title'], '수업 글 · 교재 글자에 없는 낱말("전압이란"은 두 글자 + 이 + 서술격이라 AI 글 규칙에서 이름 물음 아님 — 2판 "비율이란" · "현상이라고" 헛물음)');
  const base = [...(c.definition + c.examples.join('')).replace(/\s/g, '')].length;
  assert.deepEqual(with_({ principle: `${'가'.repeat(260 - base - 4)}입니다.` }), [], '260자');
  assert.deepEqual(with_({ principle: `${'가'.repeat(260 - base - 3)}입니다.` }), ['length@concept'], '261자');
  assert.deepEqual(with_({ examples: ['가입니다.', '나입니다.', '다입니다.'] }), ['length@concept.examples']);
  assert.deepEqual(with_({ card: { ...c.card, band: '가'.repeat(31) } }), ['length@concept.card']);
  assert.deepEqual(with_({ card: { kind: 'compare', band: '띠' } }), ['concept_card@concept.card']);
  assert.deepEqual(with_({ card: { kind: 'flow', steps: [{ label: '가', line: '나' }], band: '띠' } }), ['concept_card@concept.card']);
  assert.deepEqual(with_({ card: { kind: 'chart', band: '띠' } }), ['concept_card@concept.card']);
  assert.deepEqual(with_({ principle: '전기가 흐른다.' }), ['look_ending@concept.principle', 'banmal@concept.principle']);
  assert.deepEqual(with_({ principle: '전기가 흘러요.' }), ['mixed_ending@concept.principle'], '정의는 합니다체 · 원리는 해요체 — 섞임');
  assert.deepEqual(with_({ definition: '회로는 3개의 부품입니다.' }), ['digit@concept.definition']);
  assert.deepEqual(rules(checkLook(draft0({ concept: null }), ctx())), [], '[참고] 없이도 된다');
});

test('본문 잇기: 도입 → [이미지 a b] + 설명 → 마무리, 문단은 빈 줄 · [참고] 저장 모양(ai: true, term 없음)', () => {
  const d = draft0();
  assert.equal(
    lookBody(d),
    ['전구와 전지로 회로를 꾸민 수업이었습니다.', '[이미지 1 2]', '전구를 줄지어 이은 회로를 만들었습니다.', '[이미지 3 4]', '전구를 나란히 이은 회로를 꾸몄습니다.', '잇는 방법에 따라 밝기가 달라졌습니다.'].join('\n\n'),
  );
  assert.deepEqual(textParagraphs(d).map((p) => p.where), ['intro', 'step1', 'step2', 'closing']);
  const cd = conceptData(d.concept);
  assert.deepEqual(Object.keys(cd), ['title', 'card', 'definition', 'principle', 'examples', 'ai']);
  assert.equal(cd.ai, true);
  assert.deepEqual(cd.card, { kind: 'compare', left: { label: '줄지어 잇기', line: '전구가 어두워짐' }, right: { label: '나란히 잇기', line: '밝기가 비슷함' }, band: '잇는 방법에 따라 밝기가 달라짐' });
  const flow = conceptData({ ...d.concept, card: { kind: 'flow', steps: [{ label: ' 가 ', line: '나' }], band: '띠', left: { label: 'x', line: 'y' } } });
  assert.deepEqual(flow.card, { kind: 'flow', steps: [{ label: '가', line: '나' }], band: '띠' });
  assert.equal(conceptData(null), null);
});

// ── 가짜 응답 ───────────────────────────────────────────

test('가짜 응답: 표시 → 경우, 묶음 나누기(올린 차례 · 10장 이상 5단계 · 8장 이상 4단계 · 3장은 한 장씩)', () => {
  assert.equal(lookFakeCase(''), '충분');
  assert.equal(lookFakeCase('메모 [가짜:되묻기]'), '되묻기');
  assert.equal(lookFakeCase('[가짜:불합격]'), '섞임');
  assert.deepEqual(fakeGroups(10), [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]]);
  assert.deepEqual(fakeGroups(8), [[1, 2], [3, 4], [5, 6], [7, 8]]);
  assert.deepEqual(fakeGroups(6), [[1, 2], [3, 4], [5, 6]]);
  assert.deepEqual(fakeGroups(3), [[1], [2], [3]]);
  assert.deepEqual(fakeGroups(12).map((g) => g.length), [3, 3, 2, 2, 2]);
  const q = lookFakeReply({ step: 'first', photoCount: 8, m: ['m1'], p: [], a: [], memo: '[가짜:되묻기]' });
  assert.equal(q.questions.length, 2);
  assert.equal('draft' in q, false);
  assert.equal(q.facts.length, 8);
});

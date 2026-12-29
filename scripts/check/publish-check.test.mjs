/**
 * 공개 버튼 자동 검사(../publish-check.ts)와 금지 문구 공용 목록(src/lib/content-rules.ts)의 순수 함수 시험.
 * 실행: node --test scripts/check/publish-check.test.mjs (금지 문구가 들어 있어 src 밖에 둔다)
 * 시험 글은 모두 [가짜] 표시. 전화번호·주민번호는 모양만 맞춘 가짜 값.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANNED_PHRASES, findBanned } from '../../src/lib/content-rules.ts';
import { BANNED_DEV_NOTE, rules } from './rules.mjs';
import { BLOCKED_TEXT, CONFIRM_SAVE_TEXT, CONFIRM_TEXT, PLACEHOLDER_WHY, confirmGate, hitLine, phoneKeys, placeholderLine, postCheckFields, publishCheck, sentenceAt, verdict, verdictText } from '../../src/lib/admin/publish-check.ts';
import { bodyToHtml, tableMarkdown } from '../../src/lib/post-body.ts';
import { postToHtml } from '../../src/lib/post-template.ts';

const kinds = (hits) => hits.map((x) => x.kind);

test('같은 검증 길: 제목 · 본문 · 표 칸 · 반 이름 · 소식지 글자의 보이지 않는 글자를 공개 버튼 검사가 한 함수(text-guard)로 막는다(2026-12-07 채점 R3)', () => {
  const ZW = '​​';
  const RLO = '‮';
  const CLASS = { name: '반 A', subject: '수학', grade: '초5', days: ['월'], start_time: '16:00', end_time: '', start_date: '', desc: '' };
  const NL = { month: '2027-05', events: [{ start: '2027-05-06', end: '', kind: 'exam', title: '평가', target: '', note: '' }] };
  // 대괄호 글자(확인만)는 빼고 본다
  const got = (p) => publishCheck(postCheckFields(p)).filter((x) => x.kind !== 'placeholder').map((x) => `${x.field}:${x.kind}`);
  assert.deepEqual(got({ title: ZW, body: '본문' }), ['제목:hidden']);
  assert.deepEqual(got({ title: '제목', body: `| 반 | 요일 |\n| --- | --- |\n| A${RLO} | 월 |` }), ['본문:hidden'], '표 칸');
  assert.deepEqual(got({ title: '제목', template: 'class_open', template_data: { classes: [{ ...CLASS, name: ZW }] } }), ['반 이름:hidden']);
  assert.deepEqual(got({ title: '제목', template: 'class_open', template_data: { classes: [{ ...CLASS, desc: `설명${RLO}` }] } }), ['반 한 줄 설명:hidden']);
  const nl = got({ title: '제목', template: 'newsletter', template_data: { ...NL, events: [{ ...NL.events[0], title: `평가${RLO}` }] } });
  assert.equal(nl.length, 1);
  assert.match(nl[0], /:hidden$/);
  assert.equal(verdict(publishCheck(postCheckFields({ title: `${RLO}제목` }))), 'blocked', '막는다(확인만 받지 않음)');
  assert.deepEqual(got({ title: '제목', body: '첫 문단\n\n   \n둘째 문단' }), [], '빈 줄 · 띄어쓰기만 든 줄은 걸지 않음');
  assert.match(hitLine(publishCheck(postCheckFields({ title: `반${RLO}` }))[0]), /U\+202E/, '걸린 글자를 U+ 번호로 보인다');
});

test('배포 검사와 공개 버튼 검사가 같은 목록을 쓴다', () => {
  const sample = '[가짜] 지역 최강 · 합격자 수 1위 · 상담은 원장이 직접 합니다';
  const deploy = rules.find((r) => r.id === 'banned-phrases').check('src/x.astro', sample).map((f) => f.message.split(' — ')[0]);
  const publish = findBanned(sample).map((b) => `"${b.match}"`);
  assert.deepEqual(publish, deploy);
  assert.equal(BANNED_PHRASES.length, 4);
});

test('금지 문구 글(why)은 관리자 화면에 그대로 보이므로 옛 역할 이름 · 개발용 파일 경로 · 문서 번호가 없고, 개발자용 글은 검사 출력에만 붙는다(Item 131 후속)', () => {
  for (const p of BANNED_PHRASES) {
    assert.doesNotMatch(p.why, /원장|운영실|실장/, p.why);
    assert.doesNotMatch(p.why, /src\/|docs\/|\.ts\b|\bPR\b/, p.why);
    assert.ok(BANNED_DEV_NOTE[p.id], `개발자용 글 없음: ${p.id}`);
  }
  const sample = '[가짜] 합격자 수 1위 학원';
  const msg = rules.find((r) => r.id === 'banned-phrases').check('src/x.astro', sample).map((f) => f.message);
  assert.equal(msg.length, 1);
  assert.ok(msg[0].includes('총괄 관리자에게 확인을 받으세요.') && msg[0].includes('src/lib/content-rules.ts'), msg[0]);
  assert.ok(findBanned(sample)[0].why.endsWith('총괄 관리자에게 확인을 받으세요.'));
});

test('통과: 금지 문구 · 개인정보 · 자리표시가 없는 글, 사진 자리와 링크는 자리표시가 아님', () => {
  const hits = publishCheck([
    { label: '제목', text: '가짜 시험 글: 12월 설명회 안내' },
    { label: '본문', text: '내신 최상위 · 11위 → 3위.\n\n[이미지 1]\n\n[신청 방법](https://example.com/)을 보세요.' },
  ]);
  assert.deepEqual(hits, []);
});

test('대괄호 머리말([안내] · [모집] · [가짜])은 막지 않고 확인을 받는다', () => {
  for (const title of ['[안내] 가짜 시험 글', '[모집] 가짜 시험 글', '[가짜] 글']) {
    const hits = publishCheck([{ label: '제목', text: title }]);
    assert.deepEqual(kinds(hits), ['placeholder']);
    assert.equal(verdict(hits), 'confirm');
    assert.equal(verdictText(hits), CONFIRM_TEXT);
  }
});

test('금지 문구·개인정보가 대괄호와 함께 걸리면 막는다', () => {
  const hits = publishCheck([{ label: '본문', text: '[안내] 가짜 시험. 지역 최고 학원입니다. 문의 010-1234-5678' }]);
  assert.deepEqual(kinds(hits), ['banned', 'privacy', 'placeholder']);
  assert.equal(verdict(hits), 'blocked');
  assert.equal(verdictText(hits), BLOCKED_TEXT);
  assert.equal(verdict([]), 'ok');
});

test('한 번 더 누르면 공개: 같은 내용이면 두 번째에 통과, 내용이 바뀌거나 막히는 글이면 다시 확인', () => {
  const gate = confirmGate();
  const a = publishCheck([{ label: '제목', text: '[안내] 가짜 시험 글' }]);
  const b = publishCheck([{ label: '제목', text: '[모집] 가짜 시험 글' }]);
  const bad = publishCheck([{ label: '제목', text: '[안내] 지역 최고 가짜 시험 글' }]);
  assert.equal(gate.pass(a), false, '첫 누름');
  assert.equal(gate.pass(a), true, '같은 내용 두 번째');
  assert.equal(gate.pass(b), false, '걸린 문장이 바뀌면 다시 확인');
  assert.equal(gate.pass(bad), false, '금지 문구');
  assert.equal(gate.pass(bad), false, '금지 문구는 몇 번 눌러도 막힘');
  assert.equal(gate.pass(b), false, '막힌 뒤에는 다시 확인부터');
  assert.equal(gate.pass(b, 'row-1'), false, '다른 줄');
  assert.equal(gate.pass(b, 'row-1'), true);
  assert.equal(gate.pass([]), true, '걸린 것 없으면 바로 통과');
});

test('금지 문구: 어느 칸의 어느 문장인지와 짧은 이유', () => {
  const hits = publishCheck([{ label: '본문', text: '가짜 시험. 첫 문장입니다. 지역 최고 수학 학원입니다. 셋째 문장.' }]);
  assert.deepEqual(kinds(hits), ['banned']);
  assert.equal(hits[0].field, '본문');
  assert.equal(hits[0].sentence, '지역 최고 수학 학원입니다.');
  assert.equal(hits[0].match, '최고');
  assert.equal(hits[0].why, '비교·최상급 표현은 객관적 근거 없이 쓸 수 없습니다.');
  assert.match(hitLine(hits[0]), /^본문: "지역 최고 수학 학원입니다\." — 최고 · /);
});

test('개인정보 모양: 전화번호(센터 대표 전화는 허용) · 이메일 · 주민번호(앞부분만 보임)', () => {
  const text = '가짜 시험 문의 010-1234-5678 또는 032.000.0000\n메일 fake@example.test\n번호 900101-1234567';
  const all = publishCheck([{ label: '본문', text }]);
  assert.deepEqual(kinds(all), ['privacy', 'privacy', 'privacy', 'privacy']);
  assert.ok(all.some((x) => x.match === '900101-1…'), '주민번호는 앞 8자만');
  assert.ok(!all.some((x) => x.match.includes('1234567')), '주민번호가 전화번호로 다시 잡히지 않음');
  const allowed = publishCheck([{ label: '본문', text }], { allowPhones: phoneKeys('032-000-0000') });
  assert.deepEqual(allowed.map((x) => x.match), ['900101-1…', 'fake@example.test', '010-1234-5678']);
});

test('채우지 않은 [자리표시]: 남으면 대괄호 글자로 걸림(확인)', () => {
  const hits = publishCheck([{ label: '요약', text: '가짜 시험: 개강일은 [개강일 확인 필요]입니다.' }]);
  assert.deepEqual(kinds(hits), ['placeholder']);
  assert.equal(hits[0].match, '[개강일 확인 필요]');
});

test('문장 자르기: 줄바꿈·마침표 기준, 길면 걸린 곳 둘레', () => {
  assert.equal(sentenceAt('가. 나다 라.\n마', 3, 2), '나다 라.');
  const long = `${'가'.repeat(100)}최고${'나'.repeat(100)}`;
  const s = sentenceAt(long, 100, 2);
  assert.ok(s.startsWith('…') && s.endsWith('…') && s.includes('최고'));
});

test('[저장] 길(공개 중인 줄을 고쳐 저장): 대괄호만 걸리면 확인 문구의 마지막 낱말만 "저장합니다"', () => {
  const hits = publishCheck([{ label: '학교', text: '[가짜 시험] 학교' }]);
  assert.equal(verdict(hits), 'confirm');
  assert.equal(verdictText(hits, 'save'), CONFIRM_SAVE_TEXT);
  assert.ok(CONFIRM_SAVE_TEXT.endsWith('같은 버튼을 한 번 더 누르면 그대로 저장합니다.'));
  assert.equal(CONFIRM_SAVE_TEXT.replace(/저장합니다.$/, '공개합니다.'), CONFIRM_TEXT, '바뀐 곳은 마지막 낱말 하나뿐');
  assert.equal(verdictText(hits), CONFIRM_TEXT, '공개 길은 그대로');
  const bad = publishCheck([{ label: '학교', text: '[가짜] 지역 최고 학교' }]);
  assert.equal(verdictText(bad, 'save'), BLOCKED_TEXT, '막힘 문구는 바꾸지 않음');
});

test('본문 표: 칸 안의 금지 문구 · 전화번호는 공개 버튼 검사에 막히고, 칸 안의 대괄호는 확인을 받는다', () => {
  const table = tableMarkdown(['[가짜] 단계', '하는 일', '문의'], [['1단계', '지역 최고 수업', '010-1234-5678'], ['2단계', '면접', '']]);
  const hits = publishCheck(postCheckFields({ title: '가짜 시험 글', body: `가짜 시험 본문입니다.

${table}` }));
  assert.deepEqual(kinds(hits).sort(), ['banned', 'placeholder', 'privacy']);
  assert.equal(verdict(hits), 'blocked');
  assert.ok(hits.every((x) => x.field === '본문'));
  // 걸린 문장은 그 표 줄(칸 글자가 보인다)
  assert.ok(hits.find((x) => x.kind === 'banned').sentence.includes('지역 최고 수업'), hitLine(hits[0]));
  assert.ok(hits.find((x) => x.kind === 'privacy').sentence.includes('010-1234-5678'));
  // 나눔 줄(| --- |)과 칸 구분 | 는 아무 검사에도 걸리지 않는다
  const clean = publishCheck(postCheckFields({ title: '가짜 시험 글', body: tableMarkdown(['단계', '하는 일'], [['가짜 시험', '면접']]) }));
  assert.deepEqual(clean, []);
});

test('본문 표: 배포 검사(빌드 결과 HTML 의 금지 문구)가 칸 안의 글자도 잡는다', () => {
  const { body } = bodyToHtml(tableMarkdown(['단계', '하는 일'], [['가짜 시험', '지역 최고 수업']]));
  assert.match(body, /<td role="cell" data-label="하는 일">지역 최고 수업<\/td>/);
  const found = rules.find((r) => r.id === 'banned-phrases').check('dist/admission/302/index.html', body);
  assert.equal(found.length, 1, JSON.stringify(found));
});

const FAKE_CLASS = { name: '[가짜] 반', subject: '수학', grade: '초5', days: ['월'], start_time: '16:00', end_time: '', start_date: '', desc: '' };

test('학급개설안내 틀 자료: 반 이름 · 설명 안의 금지 문구 · 전화번호는 공개 버튼 검사에 막힌다(칸 이름이 보인다)', () => {
  const template_data = { classes: [{ ...FAKE_CLASS, name: '가짜 시험 지역 최고 반' }, { ...FAKE_CLASS, desc: '문의 010-1234-5678' }] };
  const hits = publishCheck(postCheckFields({ title: '가짜 시험 글', body: '가짜 시험 본문', template: 'class_open', template_data }));
  assert.equal(verdict(hits), 'blocked');
  assert.deepEqual(hits.filter((x) => x.kind !== 'placeholder').map((x) => `${x.kind}:${x.field}`), ['banned:반 이름', 'privacy:반 한 줄 설명']);
  // 틀이 없는 글이면 template_data 가 있어도 보지 않는다(방문자 화면에 그려지지 않음)
  const none = publishCheck(postCheckFields({ title: '가짜 시험 글', body: '가짜 시험 본문', template: null, template_data }));
  assert.deepEqual(none, []);
});

test('학급개설안내 틀 자료: 배포 검사(빌드 결과 HTML 의 금지 문구)가 반 정보 표 안의 글자도 잡는다', () => {
  const { body } = postToHtml({ template: 'class_open', template_data: { classes: [{ ...FAKE_CLASS, desc: '가짜 시험 지역 최고 수업' }] }, body: '' }, { reserveHref: '/reserve/' });
  assert.ok(body.includes('<th scope="row" role="rowheader" data-label="반"><strong>[가짜] 반</strong><br>가짜 시험 지역 최고 수업</th>'), body);
  const found = rules.find((r) => r.id === 'banned-phrases').check('dist/songdo/notices/211/index.html', body);
  assert.equal(found.length, 1, JSON.stringify(found));
});

const FAKE_NL = {
  month: '2027-05',
  weeks: [],
  pay: { start: '2027-05-24', end: '2027-05-29', text: '가짜 시험 납부' },
  holidays: [],
  events: [{ start: '2027-05-03', end: '', kind: 'event', title: '가짜 시험 행사', target: '', note: '' }],
  cards: [{ title: '가짜 시험 카드', period: '', target: '', desc: '', table: { head: ['반', '시간'], rows: [['가짜 시험 반', '16:00']] }, monthly: false }],
};

test('소식지 틀 자료: 일정 내용 · 납부 문구 · 소식 카드 · 카드 표 칸의 금지 문구 · 전화번호는 공개 버튼 검사에 막힌다(칸 이름이 보인다)', () => {
  const template_data = structuredClone(FAKE_NL);
  template_data.events[0].note = '가짜 시험 지역 최고 행사';
  template_data.pay.text = '문의 010-1234-5678';
  template_data.cards[0].desc = '가짜 시험 합격자 수 1위';
  template_data.cards[0].table.rows[0][0] = '가짜 시험 지역 최강 반';
  const hits = publishCheck(postCheckFields({ title: '가짜 시험 소식지', body: '', template: 'newsletter', template_data }));
  assert.equal(verdict(hits), 'blocked');
  assert.deepEqual(hits.filter((x) => x.kind !== 'placeholder').map((x) => `${x.kind}:${x.field}`), [
    'banned:소식지 일정 내용',
    'privacy:소식지 납부 문구',
    'banned:소식 카드',
    'banned:소식 카드 표',
  ]);
  // 깨끗한 자료는 통과
  assert.deepEqual(publishCheck(postCheckFields({ title: '가짜 시험 소식지', body: '', template: 'newsletter', template_data: FAKE_NL })), []);
});

test('소식지 틀 자료: 배포 검사(빌드 결과 HTML 의 금지 문구)가 한눈에 · 일정 목록 · 소식 카드 안의 글자도 잡는다', () => {
  const template_data = structuredClone(FAKE_NL);
  template_data.events[0].title = '가짜 시험 지역 최고 행사';
  const { body, check } = postToHtml({ template: 'newsletter', template_data, body: '' }, { reserveHref: '/reserve/' });
  assert.equal(check.kind === 'newsletter' && check.ok, true);
  assert.ok(body.includes('<p class="post-nl-ag__t">가짜 시험 지역 최고 행사</p>'));
  const found = rules.find((r) => r.id === 'banned-phrases').check('dist/songdo/notices/221/index.html', body);
  assert.ok(found.length >= 1, JSON.stringify(found));
});

test('폭 없는 글자를 지우고 검사한다: 일반 글의 전화번호 · 이메일 · 금지 문구가 폭 0 글자로 끊겨도 막는다(2026-12-07 재채점 N6)', () => {
  const ZW = String.fromCharCode(0x200b);
  const WJ = String.fromCharCode(0x2060);
  const SHY = String.fromCharCode(0x00ad);
  const got = (p) => publishCheck(postCheckFields(p)).filter((x) => x.kind !== 'placeholder');
  const phone = got({ title: '제목', body: `문의는 010${ZW}-1234-5678 로 주세요.` });
  assert.deepEqual(kinds(phone), ['privacy'], '전화번호(폭 0 공백)');
  assert.equal(phone[0].match, '010-1234-5678', '걸린 글자는 지운 뒤 모양으로 보인다');
  assert.deepEqual(kinds(got({ title: '제목', body: `메일 a${ZW}@b.com` })), ['privacy'], '이메일(폭 0 공백)');
  assert.deepEqual(kinds(got({ title: `문의 010-12${WJ}34-5678`, body: '본문' })), ['privacy'], '제목 · 단어 결합자');
  assert.deepEqual(kinds(got({ title: '제목', summary: `연락 010${SHY}1234${SHY}5678` })), ['privacy'], '요약 · soft hyphen');
  assert.deepEqual(kinds(got({ title: '제목', body: `지역 최${ZW}강 학원` })), ['banned'], '금지 문구(폭 0 공백)');
  assert.equal(verdict(publishCheck(postCheckFields({ title: '제목', body: `010${ZW}-1234-5678` }))), 'blocked');
  // 센터 대표 전화는 폭 0 글자가 섞여도 허용(같은 비교 값)
  assert.deepEqual(got({ title: '제목', body: `032${ZW}-123-4567` }).length, 1);
  assert.deepEqual(publishCheck(postCheckFields({ title: '제목', body: `032${ZW}-123-4567` }), { allowPhones: phoneKeys('032-123-4567') }).filter((x) => x.kind !== 'placeholder'), []);
  // 폭 0 글자만 든 줄은 지금처럼 "보이지 않는 글자"로 걸린다(원래 글자로 본다)
  assert.deepEqual(kinds(got({ title: '제목', body: `첫 줄\n${ZW}\n끝` })), ['hidden']);
  // 저장하는 글은 바꾸지 않는다(검사만)
  const p = { title: '제목', body: `a${ZW}b` };
  publishCheck(postCheckFields(p));
  assert.equal(p.body, `a${ZW}b`);
});

test('보이지 않는 글자 정규식은 text-guard.ts 한곳(N6): 소식지 검증도 같은 정규식', async () => {
  const guard = await import('../../src/lib/text-guard.ts');
  const nl = await import('../../src/lib/post-newsletter.ts');
  const ZW = String.fromCharCode(0x200b);
  assert.equal(guard.HIDDEN_CHAR_RE.test(`a${ZW}b`), true);
  assert.equal(guard.stripHidden(`010${ZW}-1234${String.fromCharCode(0xfeff)}-5678\n둘째`), '010-1234-5678\n둘째', '줄바꿈은 남긴다');
  assert.equal('HIDDEN_CHAR_RE' in nl, false, 'post-newsletter.ts 에 따로 두지 않는다');
});

test('대괄호 줄은 칸 · 걸린 글자만(이유는 목록 제목 아래 한 번, 재작업 #94 7)', () => {
  const hits = publishCheck(postCheckFields({ title: '[안내] 제목', body: '개강일은 [개강일 확인 필요]입니다.' }));
  assert.deepEqual(hits.map(placeholderLine), ['제목: [안내]', '본문: [개강일 확인 필요]']);
  assert.equal(placeholderLine({ ...hits[0], field: '어떤 수업이었나요?' }), '어떤 수업이었나요? [안내]');
  // 문장으로 보이는 길(resource · results 의 한 줄 안내 · 같은 내용 확인 열쇠)은 이유까지 그대로
  assert.ok(hitLine(hits[0]).endsWith(PLACEHOLDER_WHY), hitLine(hits[0]));
});

test('교재 단계 이름 예외(총괄 결정 2026-12-29): 공개 버튼과 빌드 결과 검사가 문항 메모의 붙여 쓴 "최고수준" 한 낱말만 함께 받는다', () => {
  const post = (note, over = {}) => ({
    title: '가짜중 중2 수학 분석',
    summary: '',
    body: ['## 시험 개요', '', '평이한 시험입니다.', '', '## 눈여겨볼 문항', '', '### 14번 · 난이도 상 · 신경향 · 식의 계산', '', note, '', '## 문항별 분석', '', '::: 문항표: 전체 1문항 보기', tableMarkdown(['번호', '난이도', '유형', '단원', '메모'], [['14', '상', '신경향', '식의 계산', note]]), ':::'].join('\n'),
    ...over,
  });
  const button = (p) => publishCheck(postCheckFields(p)).filter((x) => x.kind === 'banned').length;
  const built = (p, id) => rules.find((r) => r.id === id).check('dist/cheongna/stories/1/index.html', `<h1>${p.title}</h1><p>${p.summary}</p>${bodyToHtml(p.body).body}`).length;
  const counts = (p) => [button(p), built(p, 'banned-phrases'), built(p, 'visible-exaggeration')];
  assert.deepEqual(counts(post('일품의 최고수준 문제와 똑같은 문제가 출제되었습니다.')), [0, 0, 0]);
  for (const note of ['최고 수준 문제입니다.', '최고의 문제입니다.']) assert.deepEqual(counts(post(note)), [2, 2, 2], note);
  assert.deepEqual(counts(post('최고수준의 수업입니다.')).slice(0, 2), [2, 2]);
  const s = '최고수준 문제입니다.';
  assert.deepEqual(counts(post('메모입니다.', { title: s })), [1, 1, 1]);
  assert.deepEqual(counts(post('메모입니다.', { summary: s })), [1, 1, 1]);
  assert.deepEqual(counts({ ...post('메모입니다.'), body: `## 시험 개요\n\n${s}` }), [1, 1, 1]);
  // 메모 다음 구역으로 새지 않는다
  assert.deepEqual(counts({ ...post('메모입니다.'), body: `${post('메모입니다.').body}\n\n## 학습 전략\n\n${s}` }), [1, 1, 1]);
});

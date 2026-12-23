/**
 * 자료로 만들기 → 글 만들기 AI 틀(수업 살펴보기 · 학습노트 · 센터 이모저모 · 통합 입시정보) 넘기기 시험(원장님 요구 2026-12-22 — upload-gaps B).
 * 실행: node --test src/lib/admin/__tests__/make-from-pass.test.ts. 시험 자료는 모두 [가짜].
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMISSION_INFO_LIMITS } from '../../post-template.ts';
import { AI_INPUT_LIMITS } from '../../ai-guard.ts';
import { MF_ADMISSION, MF_TEXT, gateHref, gateWhere, kindChoices, kindToTemplate, makeFromHref, readExtracted, serverKindHint } from '../make-from-read.ts';
import { PASS_MEMO_MAX, PASS_REFERENCE_MAX, PASS_TEXT, admissionCategoryFrom, admissionCategoryOf, admissionFrom, passCut, passSource } from '../make-from-pass.ts';
import * as pass from '../make-from-pass.ts';
import { AI_TEXT } from '../ai-write.ts';
import { askLines, beforeAsks, missingAsks } from '../make-from-ask.ts';
import { fillAsks, withAskedLines } from '../make-from-check.ts';
import { DOC_PHOTO_TEXT } from '../doc-images.ts';
import { KINDS as SERVER_KINDS } from '../../../../supabase/functions/ai-extract/config.ts';

const F = (value: string, status = 'ok') => ({ value, quote: value, status });

test('관문 종류(수업 살펴보기 · 학습노트 · 센터 이모저모)는 글 만들기 화면으로 — 글자 · 사진이 넘어간다고 알린다', () => {
  for (const t of ['class_look', 'study_note', 'center_misc'] as const) {
    assert.equal(gateHref(t), `/admin/write/?template=${t}`);
    assert.equal(gateWhere(t), '글 만들기');
  }
  assert.doesNotMatch(MF_TEXT.gateNoText, /넘어가지 않습니다/);
  assert.match(MF_TEXT.gateNoText, /\[AI 에게 전할 말\].*사진 후보.*얼굴 가리기/);
  assert.match(DOC_PHOTO_TEXT.gated(3, '수업 살펴보기'), /3장이 사진 후보로 넘어갑니다/);
  assert.match(MF_TEXT.gateBlocked('글 만들기에서 수업 살펴보기 쓰기'), /넣은 자료를 그 화면으로 넘깁니다/);
});

test('넘길 글자: 보낸 자료 글(가린 뒤) → 없으면 AI 가 정리한 글, 메모 상한(1,000자)을 넘으면 잘랐다고 알림', () => {
  assert.equal(PASS_MEMO_MAX, AI_INPUT_LIMITS.memo);
  const x = readExtracted({ title: '[가짜] 겨울 실험 수업', points: [{ text: '[가짜] 자석으로 철가루 무늬를 보았습니다', quotes: [] }] });
  assert.equal(passSource(x, '  [가짜] 보낸 글  ', true), '[가짜] 보낸 글');
  assert.match(passSource(x, '', true), /겨울 실험 수업[\s\S]*철가루/);
  assert.equal(passSource(null, '', true), '');
  const long = '가'.repeat(PASS_MEMO_MAX + 10);
  const c = passCut(long, PASS_MEMO_MAX);
  assert.equal([...c.text].length, PASS_MEMO_MAX);
  assert.match(c.note, /1,010자 가운데 앞 1,000자만 넣었습니다/);
  assert.deepEqual(passCut('[가짜] 짧음', PASS_MEMO_MAX), { text: '[가짜] 짧음', note: '' });
  assert.match(PASS_TEXT.note(2), /사진 후보 2장은 사진 칸 위에서 고르면 장마다 얼굴 가리기를 거쳐/);
  assert.doesNotMatch(PASS_TEXT.note(0), /사진 후보/);
});

test('통합 입시정보: 원장님에게만 종류 목록에 · AI 가 입시정보로 본 자료는 일반 공지가 아니라 입시정보로 · 서버 낱말은 admission_story', () => {
  assert.ok(kindChoices(null, true).includes(MF_ADMISSION));
  assert.ok(kindChoices('songdo', true).includes(MF_ADMISSION), '센터를 고른 원장님도');
  assert.ok(!kindChoices('songdo', false).includes(MF_ADMISSION), '센터 관리자는 아님');
  assert.ok(!kindChoices(null, false).includes(MF_ADMISSION));
  assert.deepEqual(kindToTemplate('admission_story', kindChoices(null, true)), { template: MF_ADMISSION, note: null });
  assert.equal(kindToTemplate('admission_story', kindChoices('songdo', false)).template, 'general_notice');
  // 센터 관리자: 말없이 바꾸지 않고 까닭을 알린다(글 종류 × 자료 표 12-23)
  assert.match(String(kindToTemplate('admission_story', kindChoices('songdo', false)).note), /총괄 관리자만 쓰는 글이라 이 자료는 일반 공지로 만듭니다/);
  assert.equal(serverKindHint(MF_ADMISSION), 'admission_story');
  assert.ok((SERVER_KINDS as readonly string[]).includes(serverKindHint(MF_ADMISSION)));
  assert.equal(serverKindHint('general_notice'), 'general_notice');
  assert.equal(makeFromHref('admission', MF_ADMISSION), '/admin/make-from/?from=admission&kind=admission_info');
  assert.equal(makeFromHref('story', 'class_look'), '/admin/make-from/?from=story&kind=class_look');
  assert.equal(makeFromHref(null), '/admin/make-from/');
});

test('통합 입시정보 칸: 분류(자료 낱말) · 어떤 내용(AI 제목) · 일정(날짜 줄) · 요점, 상한을 넘는 값은 넣지 않고 학교는 비움 · 자료 글은 참고 글로', () => {
  assert.equal(admissionCategoryFrom('[가짜] 과학고 입학전형 안내. 과학고등학교 원서 접수'), '과학고');
  assert.equal(admissionCategoryFrom('[가짜] 영재학교 · 과학고'), '', '같은 수면 고르지 않음');
  assert.equal(admissionCategoryFrom('[가짜] 고입 안내'), '');
  assert.deepEqual(['영재학교', '과학고등학교', '영재교육원 선발', '그 밖', '모름', ''].map(admissionCategoryOf), ['영재학교', '과학고', '영재교육원', '일반', '', '']);
  const x = readExtracted({
    title: '[가짜] 2027 과학고 입학전형 요점',
    points: [{ text: '[가짜] 1단계 서류 평가', quotes: [] }, { text: '가'.repeat(ADMISSION_INFO_LIMITS.point + 1), quotes: [] }],
    facts: { dates: [{ date: F('2027-04-01'), label: F('[가짜] 원서 접수') }, { date: F('4월 쯤'), label: F('[가짜] 면담') }, { date: F('2027-05-01'), label: F('', 'empty') }] },
  });
  const a = admissionFrom(x, '[가짜] 과학고 입학전형 요강 본문', true);
  assert.equal(a.category, '과학고');
  assert.deepEqual(a.templateData, {
    topic: '[가짜] 2027 과학고 입학전형 요점',
    schools: [],
    // 날짜 꼴이 아닌 줄은 빼고, "무엇"을 못 읽은 줄은 빈 칸으로(글 만들기 검사가 묻는다)
    schedules: [
      { label: '[가짜] 원서 접수', start_date: '2027-04-01', end_date: '', time: '', note: '' },
      { label: '', start_date: '2027-05-01', end_date: '', time: '', note: '' },
    ],
    points: ['[가짜] 1단계 서류 평가'],
    source_name: '',
    source_url: '',
  });
  assert.equal(a.reference, '[가짜] 과학고 입학전형 요강 본문');
  // 문장 검사에 걸렸으면 AI 제목 · 요점은 넣지 않는다
  const b = admissionFrom(x, '[가짜] 요강', false);
  assert.deepEqual([b.templateData.topic, b.templateData.points], ['', []]);
  // 참고 글 상한(2,500)
  assert.equal(PASS_REFERENCE_MAX, 2500);
  const c = admissionFrom(x, '나'.repeat(3000), true);
  assert.equal([...c.reference].length, PASS_REFERENCE_MAX);
  assert.match(c.note, /3,000자 가운데 앞 2,500자만 넣었습니다/);
});

test('통합 입시정보 되묻기: 읽기 전 · 읽은 뒤 분류 · 어떤 내용이 비면 묻고, 답은 칸으로(분류는 네 값 가운데 하나)', () => {
  assert.deepEqual(beforeAsks(MF_ADMISSION).map((a) => [a.key, a.input]), [['b.category', 'adm_category'], ['b.topic', 'text']]);
  const empty = readExtracted({});
  assert.deepEqual(missingAsks(empty, MF_ADMISSION, '[가짜] 요강').items.map((a) => a.key), ['ad.category', 'ad.topic']);
  const read = readExtracted({ title: '[가짜] 영재학교 전형 안내' });
  assert.deepEqual(missingAsks(read, MF_ADMISSION, '').items, [], '제목 · 낱말로 둘 다 앎');
  const filled = fillAsks(empty, { 'ad.category': '영재교육원 선발', 'ad.topic': '[가짜] 겨울 선발 안내' });
  assert.equal(filled.facts.adm_category?.value, '영재교육원');
  assert.deepEqual(missingAsks(filled, MF_ADMISSION, '').items, []);
  const a = admissionFrom(filled, '', true);
  assert.deepEqual([a.category, a.templateData.topic], ['영재교육원', '[가짜] 겨울 선발 안내']);
  // 맞는 분류가 없는 답은 넣지 않는다(다시 묻게)
  assert.equal(fillAsks(empty, { 'ad.category': '[가짜] 무엇' }).facts.adm_category, undefined);
  // 읽기 전 답 줄 → 빈 칸
  const sent = `[가짜] 요강\n${askLines({ 'b.category': '과학고', 'b.topic': '[가짜] 원서 접수 안내' })}`;
  assert.ok(sent.endsWith('분류: 과학고\n어떤 내용: [가짜] 원서 접수 안내'));
  const y = withAskedLines(empty, sent);
  assert.deepEqual([y.facts.adm_category?.value, y.facts.adm_topic?.value], ['과학고', '[가짜] 원서 접수 안내']);
  assert.deepEqual(missingAsks(y, MF_ADMISSION, sent).items, []);
});

test('수업 살펴보기: "어떤 수업이었나요?" 칸은 자료 글 첫 줄에서 채우고, 못 채우면 직접 넣으라고 한 번 알린다(최종 걸어 보기 1222 E3)', () => {
  const fn = (pass as Record<string, unknown>).lessonFrom as ((src: string) => string) | undefined;
  assert.equal(typeof fn, 'function');
  const lessonFrom = (src: string): string => {
    try {
      return fn!(src);
    } catch {
      return '(던짐)';
    }
  };
  // 자료 첫 줄(글머리표 · 제목 # 뗌)
  assert.equal(lessonFrom('\n  - [가짜] 중1 정수 덧셈 수업\n둘째 줄'), '[가짜] 중1 정수 덧셈 수업');
  assert.equal(lessonFrom('## [가짜] 물의 상태 변화 수업'), '[가짜] 물의 상태 변화 수업');
  // 60자를 넘거나 가린 자리가 있으면 채우지 않는다
  assert.equal(lessonFrom('가'.repeat(61)), '');
  assert.equal(lessonFrom('[이름] 학생 수업'), '');
  assert.equal(lessonFrom(''), '');
  const T = PASS_TEXT as unknown as Record<string, string>;
  assert.match(T.lessonFilled ?? '', /자료에서 채웠습니다/);
  assert.match(T.lessonAsk ?? '', /직접 넣어 주세요/);
  assert.match(T.strengthAsk ?? '', /직접 넣어 주세요/);
  // 제목 칸 도움말은 제목에만 — 다른 필수 칸까지 비워도 된다고 읽히지 않게
  assert.match(AI_TEXT.titleHelp, /^제목은 /);
});

test('수업 살펴보기 "어떤 수업": 첫 줄이 인사 · 안내 문장이면 채우지 않고 직접 넣기 알림(PR #321 재채점 D2)', () => {
  const fn = (pass as Record<string, unknown>).lessonFrom as (src: string) => string;
  for (const src of [
    '안녕하세요, 이번 주 수업 사진 보내 드립니다.\n물의 상태 변화 실험을 했습니다.',
    '이번 주 수업 사진입니다',
    '원장님 사진 공유합니다',
    '오늘 수업은 즐거웠어요',
    '수업 잘 마쳤습니다.',
    '[가짜] 이번 주 학부모님께 보내는 수업 사진과 함께 간단한 수업 소개를 적어 둡니다',
  ])
    assert.equal(fn(src), '', src);
  // 수업 이름 꼴은 그대로
  for (const name of ['[가짜] 물의 상태 변화 수업', '중2 일차함수 그래프', '[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시', '자석으로 철가루 무늬 보기'])
    assert.equal(fn(name + '\n둘째 줄'), name, name);
});

test('수업 살펴보기 "어떤 수업": 날짜 · 주차만 있는 줄("12월 3주차 수업")은 수업 이름이 아니다 — 비우고 직접 넣기 알림(PR #323 채점 D2 −1)', () => {
  const fn = (pass as Record<string, unknown>).lessonFrom as (src: string) => string;
  for (const line of ['12월 3주차 수업', '[가짜] 12월 3주차 수업', '이번 주 수업 사진', '2026.12.21(월) 수업', '12/21 수업 모습', '12월 셋째 주 수업', '3주차'])
    assert.equal(fn(line + '\n[가짜] 물의 상태 변화 실험을 했습니다.'), '', line);
  // 날짜가 들어 있어도 수업을 말하는 낱말이 있으면 수업 이름
  for (const name of ['12월 3주차 과학 수업', '[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시', '주간 과학 실험', '의학 체험 수업'])
    assert.equal(fn(name + '\n둘째 줄'), name, name);
});

test('수업 살펴보기 "어떤 수업": AI 가 쓴 글 제목(다른 종류 글의 제목)은 쓰지 않는다 — 자료 글 첫 줄만, 없으면 비움(PR #321 채점 D2)', () => {
  const fn = (pass as Record<string, unknown>).lessonFrom as (...a: unknown[]) => string;
  // 고치기 전 꼴(x, src, passed)로 불러도 · 새 꼴(src)로 불러도 AI 제목이 들어가면 안 된다
  const aiTitle = '가짜 응답 센터 일정 안내';
  let got: string;
  try {
    got = fn('[가짜] 물의 상태 변화 수업\n사진 세 장', '[가짜] 물의 상태 변화 수업', true);
  } catch {
    got = '(던짐)';
  }
  assert.equal(got, '[가짜] 물의 상태 변화 수업');
  let old: string;
  try {
    old = fn({ title: aiTitle }, '', true);
  } catch {
    old = '(던짐)';
  }
  assert.notEqual(old, aiTitle);
});

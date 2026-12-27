/**
 * 호칭 없이 늘어선 이름 찾기(../name-list.ts) · 자동 검사에 물음으로 뜨는지(../name-check.ts). 이름은 모두 지어낸 것.
 * 실행: node --test src/lib/admin/__tests__/name-list.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { personNameHits } from '../name-check.ts';
import { maskSource } from '../make-from-files.ts';
import { noAnswers } from '../ai-write.ts';
import { renderPost } from '../../../../supabase/functions/whub-ingest/render.ts';
import { parseRequest } from '../../../../supabase/functions/whub-ingest/request.ts';
import { honorsListBody } from '../../../../supabase/functions/whub-ingest/test-fixtures.mjs';

const list = await import('../name-list.ts').catch(() => null);
const names = (t: string) => list?.listNames(t).join(' ') ?? '(모듈 없음)';
const TABLE = '| 이름 | 학년 | 점수 |\n| --- | --- | --- |\n| 이하은 | 중1 | 95 |\n| 정도윤 | 중2 | 90 |';

test('이름을 늘어놓는 머리 뒤 · 아래, 이름 열', () => {
  for (const [text, want] of [
    ['참가자: 이하은, 정도윤, 김서준', '이하은 정도윤 김서준'],
    ['참가자 : 이하은 정도윤', '이하은 정도윤'],
    ['참가자: 하은, 도윤', '하은 도윤'],
    ['- 수상자: 금상 이하은, 은상 정도윤', '이하은 정도윤'],
    ['금상 이하은', '이하은'],
    ['겨울 대회 우수자 명단\n1. 이하은\n2. 정도윤(가짜중 2)\n\n다음 안내입니다.', '이하은 정도윤'],
    ['참가자: 가짜중 이하은, 나래중 정도윤 외 3명', '이하은 정도윤'],
    ['참가자는 이하은, 정도윤, 김서준입니다.', '이하은 정도윤 김서준'],
    ['참가자: 이현중, 박서연', '이현중 박서연'],
    [TABLE, '이하은 정도윤'],
  ]) assert.equal(names(text), want, text);
});

test('명단 머리 아래 한 줄에 한 명씩: 문단 사이 빈 줄이 하나씩 있어도 모든 줄을 묻는다(한글 · 워드 — PR 380 재채점)', () => {
  const people = ['이하은', '정도윤', '이솔', '이현중', '김수업'];
  for (const head of ['참가자', '명단', '수상자', '우수자', '발표자', '대상자', '합격자', '수상자 명단', '<참가자>', '[수상자]', '참가자 명단 (가나다순)', '겨울 대회 합격자 명단:', '수상자 명단 5명', '다음은 참가자 명단입니다.'])
    for (const [gap, line] of [['\n\n', (w: string) => w], ['\n', (w: string) => w], ['\n\n', (w: string, i: number) => `${i + 1}. ${w}`], ['\n\n', (w: string) => `- ${w} (가짜중 2)`], ['\n\n', (w: string) => `가짜중 ${w}`], ['\n\n', (w: string) => `${w} 2학년`]] as const)
      assert.equal(names(['[가짜] 안내', '센터 대회 결과입니다.', head, ...people.map(line), '다음 주에 상장을 드립니다.'].join(gap)), people.join(' '), `${head} / ${line('이름', 0)}`);
  assert.equal(names('참가자\n\n(가나다순)\n\n중등부\n\n이하은\n\n정도윤 학생\n\n김서준\n\n발표자\n\n박다온'), '이하은 김서준 박다온'.replace('이하은 김', '이하은 정도윤 김'));
});

test('순위로 늘어놓은 줄', () => {
  assert.equal(names('이하은 1등, 김서준 2등'), '이하은 김서준');
  assert.equal(names('금상: 이하은 은상: 정도윤'), '이하은 정도윤');
  assert.equal(names('시상: 금상 1명, 은상 2명, 동상 3명'), '');
});

test('이름이 아닌 안내 글은 묻지 않는다', () => {
  for (const text of [
    '참가자는 필기도구, 간식, 물을 가져옵니다.', '신청자: 선착순 마감', '신청자: 이메일로 안내', '참가자: 초등학생, 학부모', '학생: 초4, 초5', '참가자: 이음중, 신송중',
    '우수상 시상식은 다음 주에 합니다.', '참가자 명단은 홈페이지, 게시판에 올립니다.', '학생 준비물: 색종이, 가위, 풀', '참가자 명단\n추후 안내합니다.', '참가자 준비물\n\n필기구\n\n실내화\n\n물통', '발표자 선정 기준\n\n논리력, 표현력, 창의력', '우수상: 상장, 메달', '금상 문화상품권\n\n은상 도서상품권',
    '| 반 | 강사 | 시간 |\n| --- | --- | --- |\n| 가온반 | 김하늘 | 5시 |\n| 나래반 | 박다솜 | 6시 |', '| 반 이름 | 과목 | 요일 |\n| --- | --- | --- |\n| 가온반 | 수학 | 월 |',
  ]) assert.equal(names(text), '', text);
});

test('자동 검사(확인 요청 · 공개 전): 늘어선 이름마다 묻고, 가린 꼴 · "이름이 아닙니다" 답은 묻지 않는다', () => {
  const hits = (text: string, no: string[] = []) => personNameHits([{ label: '본문', text, kind: 'body' }], no).map((x) => x.match);
  assert.deepEqual(hits(`참가자: 이하은, 김서준\n\n${TABLE}`), ['이하은', '김서준', '정도윤']);
  assert.deepEqual(hits(`참가자: 이하은, 김서준`, ['김서준']), ['이하은']);
  assert.deepEqual(hits('참가자: 이O은, 김O준\n\n| 이름 | 학년 |\n| --- | --- |\n| 정O윤 | 중1 |'), []);
});

test('AI 로 보내기 전 물음에도 뜨고, "이름입니다"면 가려서 보낸다', () => {
  const raw = `참가자: 이하은, 김서준 010-1234-5678`;
  const m = maskSource(raw, 5000, noAnswers(), []);
  assert.deepEqual(m.asks.map((x) => x.key), ['이하은', '김서준']);
  assert.ok(m.asks.every((x) => !/1234/.test(x.before + x.after)));
  assert.equal(maskSource(raw, 5000, { names: ['이하은', '김서준'], notNames: [] }, []).text, '참가자: [이름], [이름] [전화번호]');
});

test('문서 표에서 이름 · 연락처 열 빼기: 다른 열은 그대로', () => {
  assert.ok(list);
  const text = `앞글\n\n| 이름 | 학년 | 연락처 |\n| --- | --- | --- |\n| 이하은 | 중1 | 010-1234-5678 |\n| 정도윤 | 중2 | 010-1234-5679 |\n\n뒷글`;
  const p = list.docPeople(text);
  assert.deepEqual(p.list.map((x) => x.head), ['이름', '연락처']);
  assert.equal(list.applyDocPeople(text, p.list), '앞글\n\n| 학년 |\n| --- |\n| 중1 |\n| 중2 |\n\n뒷글');
  assert.deepEqual(list.columnNames(p.sheets, p.list), ['이하은', '정도윤']);
});

/** 공개 전 자동 검사가 묻는 낱말(보통 글 · 내신 우수자 두 방식) */
const asked = (text: string, honor = false) => personNameHits([{ label: '본문', text, kind: 'body', ...(honor ? { honor } : {}) }]).map((x) => x.match);

test('PR 428 채점 1: W-HUB 내신 우수자 명단의 "- 기준: 90점 이상"을 이름으로 묻지 않는다', () => {
  // W-HUB 가 보내는 글을 만드는 함수 그대로(가짜 명단)
  const r = parseRequest(honorsListBody({ criteria: '90점 이상' }));
  assert.ok(r.ok);
  const body = renderPost(r.value).body;
  assert.match(body, /^- 기준: 90점 이상$/mu);
  for (const honor of [false, true]) assert.deepEqual(asked(body, honor), [], `W-HUB 명단 ${honor}`);
  for (const text of ['합격 기준 80점', '우수자 명단(기준 90점 이상)', '- 내신 기준 1등급', '| 기준 | 90점 이상 |']) assert.deepEqual(asked(text), [], text);
  // "기준"이 이름에 든 사람은 그대로 묻는다
  assert.deepEqual(asked('- 기준: 90점 이상\n- 김기준 98점\n- 박기준 금상'), ['김기준', '박기준']);
});

test('명단 머리에 흔히 오는 말은 뒤에 점수 · 등급 · 학년 · 합격이 와도 묻지 않는다', () => {
  const bad: string[] = [];
  for (const w of ['기준', '대상', '범위', '과목', '시험', '일시', '장소', '평균', '만점', '합계', '비고', '인원', '학년', '점수', '기간', '학기', '총점'])
    for (const v of ['90점 이상', '1등급', '중2', '2학년', '만점', '합격', '100점'])
      for (const line of [`- ${w}: ${v}`, `- ${w} ${v}`, `(${w} ${v})`, `| ${w} | ${v} |`]) if (names(line)) bad.push(line);
  assert.deepEqual(bad, []);
});

test('PR 428 채점 2: 주제 · 교재 + 학년 목록은 묻지 않고, 이름 + 학년 · 점수는 그대로 묻는다', () => {
  // 채점자가 지은 목록 그대로
  const topics = ['현미경 2학년', '오실로스코프 고1', '주기율표 중2', '전자석 초6', '구슬이동 초3', '도형판 초2', '소금물 중1', '원운동 고2', '방정식 중1', '함수 중2', '지수함수 고2', '인수분해 중3', '소인수 중1', '유리수 중1', '정수론 고1', '조합론 고1', '기하학 고2', '현대사 고3', '고대사 중2', '신소재 고1', '전기장 고2', '이온결합 고1', '유전자 중3', '진화론 고1', '천체 중3', '노벨상 수상', '우주선 초5', '문학 중2', '독서법 초4', '한자 초3', '하이탑 중2'];
  assert.deepEqual(asked(topics.map((x) => `- ${x}`).join('\n')), []);
  assert.deepEqual(asked('- 유리수(중1)\n- 최저점 60점\n- 인문계 진학\n- 이공계 합격'), []);
  assert.deepEqual(asked('| 성적 우수자 | 인원 |\n| --- | --- |\n| 만점자 | 2명 |'), []);
  // 꼴이 같아도 이름은 묻는다: 학년뿐인 목록, 주제 줄과 섞인 목록
  assert.deepEqual(asked('- 김가짜 중1'), ['김가짜']);
  assert.deepEqual(asked('- 김서율 중1\n- 이나래(중2)\n- 한도담 2학년'), ['김서율', '이나래', '한도담']);
  assert.deepEqual(asked('- 유리수 중1\n- 김서율 중1\n- 현미경 2학년'), ['김서율']);
  // 주제 낱말과 글자가 같아도 점수 · 상 · 학교가 붙으면 묻는 쪽
  assert.deepEqual(asked('- 현미경 98점\n- 유리수 중1 금상\n- 고대사 가람중 2학년'), ['현미경', '유리수', '고대사']);
});

test('PR 432 채점: "점" · "론"으로 끝나는 이름도 묻는다 — 점수 말 · 과목 말은 정한 낱말만 뺀다', () => {
  const tails = ['98점', '1등급', '금상', '합격', '가람중', '중1', '2학년'];
  const missed: string[] = [];
  for (const name of ['김은점', '이순점', '박한점', '김아론', '박샤론', '이태론'])
    for (const line of [...tails.flatMap((x) => [`- ${name} ${x}`, `- ${name}(${x})`]), `- 가람중 ${name}`]) if (asked(line).join() !== name) missed.push(line);
  assert.deepEqual(missed, []);
  for (const w of ['고', '저'].map((x) => `최${x}점`)) assert.deepEqual(asked(`- ${w} 98점\n- ${w}: 60점`), [], w);
  assert.deepEqual(asked('- 정수론 고1\n- 조합론 고1\n- 진화론 고1\n- 기준점 70점\n- 가산점 5점'), []);
});

test('docs/08 알려진 한계(점수를 다른 꼴로 적은 줄): 지금은 묻지 않는다 — 규칙을 넓히면 문서도 함께 고친다', () => {
  for (const text of ['- 김서율 98점입니다.', '김서율 98점입니다', '- 김서율 98/100', '- 김서율 A+', '- 김서율 상위 1%', '- 김서율 최우수', '- 가람고 합격 김서율', '- 김서율 KAIST 합격']) assert.deepEqual(asked(text), [], text);
});

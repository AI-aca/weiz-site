/**
 * 호칭 없이 늘어선 이름 찾기(../name-list.ts) · 자동 검사에 물음으로 뜨는지(../name-check.ts). 이름은 모두 지어낸 것.
 * 실행: node --test src/lib/admin/__tests__/name-list.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { personNameHits } from '../name-check.ts';
import { maskSource } from '../make-from-files.ts';
import { noAnswers } from '../ai-write.ts';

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

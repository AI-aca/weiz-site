/**
 * 센터 이야기 카드 그림 칸(src/lib/card-table.ts — 표 미리보기 · 그림 칸 차례) 시험.
 * 실행: node --test src/lib/__tests__/card-table.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY_TEXT_MAX, TABLE_FIRST_CATEGORIES, extractCardTable, keySentence, numericColumns, plainCell, storyFace, storyKeyText, tableCountText } from '../card-table.ts';
import { POST_LIST_COLUMNS, STORY_CATEGORIES, STORY_LIST_COLUMNS, toPost, toSummary } from '../posts.ts';

const UUID = '0b6f6c1e-2a3b-4c5d-8e9f-0123456789ab';
const ORIGINAL = `https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/${UUID}.webp`;
const THUMB = `https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/${UUID}.w800.webp`;

const ANALYSIS = [
  '시험 개요 문장입니다.',
  '',
  '## 단원별 문항',
  '| 단원 | 문항 수 | 배점 | 비고 | 다섯째 칸 |',
  '| --- | --- | --- | --- | --- |',
  '| 수와 연산 | 6 | 24 | **서술형 1** | 버림 |',
  '| 문자와 식 | 5 | 22 | [풀이](https://example.com/a) | 버림 |',
  '| 함수 | 7 | 30 |',
  '| 확률 | 4 | 16 | | 버림 |',
  '| 통계 | 3 | 8 | | 버림 |',
  '',
  '## 난이도 분포',
  '| 난이도 | 비중 |',
  '| --- | --- |',
  '| 상 | 30% |',
].join('\n');

const roster = (n: number, open = false) =>
  [
    '머리 글입니다.',
    '',
    '| 앞 표 | 값 |',
    '| --- | --- |',
    '| 가 | 1 |',
    '',
    `::: 명단${open ? ' 펼침' : ''}: 중2 수학 **우수자** · ${n}명`,
    '| 이름 | 학교 | 학년 | 점수 |',
    '| --- | --- | --- | --- |',
    ...Array.from({ length: n }, (_, i) => `| 김*${i} | 송도중 | 중2 | ${100 - (i % 10)} |`),
    ':::',
  ].join('\n');

test('extractCardTable: 첫 표 · 바로 위 소제목이 제목 · 4칸 4줄로 자름 · 굵게 · 링크는 글자만 · 모자란 칸은 빈 글자', () => {
  const t = extractCardTable(ANALYSIS, { maxCols: 4, maxRows: 4 });
  assert.deepEqual(t, {
    caption: '단원별 문항',
    head: ['단원', '문항 수', '배점', '비고'],
    rows: [
      ['수와 연산', '6', '24', '서술형 1'],
      ['문자와 식', '5', '22', '풀이'],
      ['함수', '7', '30', ''],
      ['확률', '4', '16', ''],
    ],
    totalRows: 5,
  });
  assert.equal(tableCountText(t!), '총 5건');
});

test('extractCardTable: 기본값은 4칸 · 4줄, 줄 수가 적으면 그대로', () => {
  const t = extractCardTable('| a | b |\n| --- | --- |\n| 1 | 2 |');
  assert.deepEqual(t, { caption: null, head: ['a', 'b'], rows: [['1', '2']], totalRows: 1 });
  assert.equal(extractCardTable(ANALYSIS)?.head.length, 4);
  assert.equal(extractCardTable(ANALYSIS)?.rows.length, 4);
});

test('extractCardTable: 명단 블록이 앞 표보다 먼저 · 명단 제목이 제목 · 240줄 명단도 앞 4줄 + 총 줄 수', () => {
  const t = extractCardTable(roster(240));
  assert.equal(t?.caption, '중2 수학 우수자 · 240명');
  assert.deepEqual(t?.head, ['이름', '학교', '학년', '점수']);
  assert.equal(t?.rows.length, 4);
  assert.deepEqual(t?.rows[0], ['김*0', '송도중', '중2', '100']);
  assert.equal(t?.totalRows, 240);
  assert.equal(extractCardTable(roster(1, true))?.totalRows, 1, '펼침 명단 · 1줄');
});

test('extractCardTable: 닫는 줄이 없는 명단 여는 줄은 명단이 아님 → 본문 첫 표', () => {
  const body = roster(3).replace(/\n:::$/, '');
  const t = extractCardTable(body);
  assert.deepEqual(t?.head, ['앞 표', '값']);
  assert.equal(t?.caption, null, '표 위가 소제목이 아니면 제목 없음');
});

test('extractCardTable: 표 없음 · 빈 본문 · 머리 줄만 · 나눔 줄 없는 | 줄 → null', () => {
  assert.equal(extractCardTable(null), null);
  assert.equal(extractCardTable(undefined), null);
  assert.equal(extractCardTable(''), null);
  assert.equal(extractCardTable('글만 있는 본문입니다.\n\n- 목록'), null);
  assert.equal(extractCardTable('| a | b |\n| --- | --- |'), null, '자료 줄 없음');
  assert.equal(extractCardTable('| a | b |\n| 1 | 2 |'), null, '나눔 줄 없음 — 표가 아니라 글자');
});

test('extractCardTable: CRLF 본문 · ### 소제목 · 칸 안의 \\| 글자', () => {
  const t = extractCardTable('### 문항 유형\r\n\r\n| 유형 | 비중 |\r\n| --- | --- |\r\n| 객관식 \\| 단답 | 70% |');
  assert.equal(t?.caption, '문항 유형');
  assert.deepEqual(t?.rows, [['객관식 | 단답', '70%']]);
});

test('extractCardTable: 태그 · 따옴표는 글자 그대로(그리는 쪽이 escape · textContent) — 바꾸지 않는다', () => {
  const t = extractCardTable('| a |\n| --- |\n| <img src=x onerror=alert(1)> & "q" |');
  assert.deepEqual(t?.rows, [['<img src=x onerror=alert(1)> & "q"']]);
});

test('plainCell: 굵게 · 링크 · 공백 정리', () => {
  assert.equal(plainCell('  **굵게**  와 [링크](https://a.test/x)  '), '굵게 와 링크');
  assert.equal(plainCell('[자바](javascript:void0)'), '자바', '주소는 버리고 글자만');
});

test('storyFace: 대표 이미지 → 첫 사진(검사 통과한 작은 판 먼저) → 내신 분류 표 → 기본 면', () => {
  const base = { cover_url: null, category: '수업 살펴보기', images: [], body: ANALYSIS };
  assert.deepEqual(storyFace({ ...base, cover_url: 'https://a.test/c.jpg', images: [{ url: ORIGINAL }] }), { kind: 'cover', src: 'https://a.test/c.jpg' });
  assert.deepEqual(storyFace({ ...base, images: [{ url: ORIGINAL, thumb: THUMB }] }), { kind: 'photo', src: THUMB });
  assert.deepEqual(storyFace({ ...base, images: [{ url: ORIGINAL, thumb: 'https://evil.test/x.w800.webp' }] }), { kind: 'photo', src: ORIGINAL }, '꼴이 다른 작은 판은 원본');
  assert.deepEqual(storyFace(base), { kind: 'blank', text: '시험 개요 문장입니다.' }, '수업 살펴보기는 표가 있어도 표 카드 아님 — 주요 정보 면');
  for (const category of ['학습노트 및 우수일기', '센터 이모저모', null]) assert.deepEqual(storyFace({ ...base, category }), { kind: 'blank', text: '시험 개요 문장입니다.' }, String(category));
  for (const category of ['내신분석', '내신 우수자']) {
    assert.equal(storyFace({ ...base, category }).kind, 'table', category);
    assert.deepEqual(storyFace({ ...base, category, images: [{ url: ORIGINAL }] }), { kind: 'photo', src: ORIGINAL }, `${category}: 사진이 표보다 먼저`);
    assert.deepEqual(storyFace({ ...base, category, body: '표 없음' }), { kind: 'blank', text: '표 없음' }, `${category}: 표 없으면 주요 정보 면`);
    assert.deepEqual(storyFace({ cover_url: null, category, title: '제목' }), { kind: 'blank', text: '제목' }, `${category}: images · body 칸 없음 → 제목`);
  }
});

test('TABLE_FIRST_CATEGORIES 는 센터 이야기 분류 이름과 같다(posts.ts STORY_CATEGORIES)', () => {
  for (const c of TABLE_FIRST_CATEGORIES) assert.ok(STORY_CATEGORIES.includes(c), c);
});

test('목록 칸: 센터 이야기만 images · body 를 더 받고(STORY_LIST_COLUMNS), 공지 · 입시정보 칸(POST_LIST_COLUMNS)은 그대로', () => {
  const list = POST_LIST_COLUMNS.split(',');
  assert.ok(!list.includes('images') && !list.includes('body'));
  assert.deepEqual(STORY_LIST_COLUMNS.split(','), [...list, 'images', 'body']);
});

test('toSummary: images · body 칸이 오면 카드용으로 남긴다(사진은 첫 장만, 안전한 주소만) · 안 오면 칸 없음 · toPost 는 전부', () => {
  const row = { id: 7, type: 'story', title: '글', images: [{ url: 'javascript:alert(1)' }, { url: ORIGINAL, thumb: THUMB, alt: '사진' }, { url: `${ORIGINAL}?2` }], body: '| a |\n| --- |\n| 1 |' };
  const s = toSummary(row);
  assert.deepEqual(s.images, [{ url: ORIGINAL, thumb: THUMB, alt: '사진', width: undefined, height: undefined }]);
  assert.equal(s.body, row.body);
  const bare = toSummary({ id: 8, type: 'notice', title: '공지' });
  assert.equal('images' in bare, false);
  assert.equal('body' in bare, false);
  assert.equal(toSummary({ ...row, body: null }).body, undefined, '문자열이 아닌 body 는 버림');
  assert.equal(toPost(row).images.length, 2, '글 화면은 사진 전부');
  assert.deepEqual(storyFace({ ...s, category: '수업 살펴보기' }), { kind: 'photo', src: THUMB });
});

test('keySentence: 표 · 명단 · 소제목 · 사진 줄은 건너뛰고 첫 문장 · 목록 기호 떼기 · 꾸밈은 글자만 · 짧은 첫 문장은 줄 전체 · 길면 줄임표', () => {
  assert.equal(keySentence(roster(3)), '머리 글입니다.');
  assert.equal(keySentence('## 소제목\n\n[이미지 1]\n![사진](https://a.test/x.jpg)\n| a |\n| --- |\n| 1 |\n\n- **실험**으로 [끓는점](https://a.test)을 확인했습니다. 둘째 문장입니다.'), '실험으로 끓는점을 확인했습니다.');
  assert.equal(keySentence('1) 첫째. 그리고 이어지는 글'), '첫째. 그리고 이어지는 글', '8자 미만 첫 문장은 줄 전체');
  assert.equal(keySentence('소수 3.5점 차이로 올랐습니다! 다음'), '소수 3.5점 차이로 올랐습니다!', '숫자 안의 점은 문장 끝이 아님');
  const long = '가'.repeat(200);
  assert.equal(keySentence(long), `${'가'.repeat(KEY_TEXT_MAX - 1)}…`);
  assert.equal(keySentence(''), null);
  assert.equal(keySentence('## 소제목만\n| a |'), null);
});

test('storyKeyText: 본문 첫 문장 → 요약 → 제목', () => {
  assert.equal(storyKeyText({ body: '본문 첫 문장입니다. 둘째', summary: '요약', title: '제목' }), '본문 첫 문장입니다.');
  assert.equal(storyKeyText({ body: '## 소제목', summary: '**요약** 문장', title: '제목' }), '요약 문장');
  assert.equal(storyKeyText({ body: '', summary: null, title: '제목' }), '제목');
  assert.equal(storyKeyText({ summary: '<b>태그</b> 그대로' }), '<b>태그</b> 그대로', '태그는 글자 그대로(그리는 쪽이 escape · textContent)');
});

test('numericColumns: 자료 줄이 모두 숫자 꼴(단위 하나까지)인 칸만 숫자 칸 · 빈 칸은 건너뜀 · 전부 빈 칸이면 숫자 칸 아님', () => {
  assert.deepEqual(numericColumns(extractCardTable(ANALYSIS)!), [false, true, true, false]);
  assert.deepEqual(numericColumns(extractCardTable(roster(6))!), [false, false, false, true]);
  assert.deepEqual(
    numericColumns({ head: ['a', 'b', 'c', 'd'], rows: [['95점', '1,200', '중2', ''], ['80%', '-3.5', '2학년', '']] }),
    [true, true, false, false],
  );
  assert.deepEqual(numericColumns({ head: ['단원', '객관식'], rows: [['수와 연산', '6'], ['함수', '6개 중 2']] }), [false, false]);
});

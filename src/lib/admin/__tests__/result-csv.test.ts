/**
 * 합격 실적 · 예약함 엑셀용 파일 규칙(PR #253 채점 막는 문제 #1 · 권고 #4):
 * 실적 파일은 총괄 관리자만(센터 관리자는 함수를 직접 불러도 파일 없음), 목록 카드에 보이는 칸만(내부 메모 없음),
 * 수식 주입(앞 공백 · 줄바꿈 뒤 = + - @ 포함), 파일 이름 날짜는 한국 날짜.
 * 실행: node --test src/lib/admin/__tests__/result-csv.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, csvStamp } from '../csv.ts';
import { RESULT_CSV_HEADER, resultsCsv } from '../result-csv.ts';
import type { AdminEntry } from '../result-entries.ts';

const ENTRY = {
  id: 'e1', center_id: 'songdo', center_ids: ['songdo', 'cheongna'], category: 'gifted_school', institution: '[가짜] 가람영재학교', detail: null,
  school_year: 2027, year_before: false, masked_name: '가O둘', origin_school: '[가짜]가람중', origin_grade: 2, is_priority: true, is_early: false,
  sort_key: null, is_visible: true, updated_at: '2026-12-01T00:00:00Z',
  // 목록에 없는 칸(메모)이 줄에 섞여 와도 파일에 들어가지 않아야 한다
  memo: '[가짜] 내부메모',
} as unknown as AdminEntry;
const NAMES: Record<string, string> = { songdo: '송도센터', cheongna: '청라센터' };
const input = (isOwner: boolean) => ({ isOwner, rows: [ENTRY], nameOf: () => '가짜둘', centerName: (id: string | null) => (id ? NAMES[id] ?? id : '통합'), center: 'songdo', nowMs: Date.parse('2026-12-17T16:30:00Z') });

test('실적 파일: 센터 관리자는 직접 불러도 만들지 않는다(null)', () => {
  assert.equal(resultsCsv(input(false)), null);
});

test('실적 파일: 총괄 관리자 — 목록 카드에 보이는 칸만, 메모 칸 · 메모 글 없음, 파일 이름은 한국 날짜', () => {
  const file = resultsCsv(input(true));
  assert.ok(file);
  assert.deepEqual([...RESULT_CSV_HEADER], ['학년도', '구분', '합격 학교', '세부', '이름', '출신 학교', '학년', '표시', '방문자 화면 이름', '공개 여부', '넣은 센터', '보일 센터']);
  const [head, line] = file.csv.split('\r\n');
  assert.equal(head, RESULT_CSV_HEADER.join(','));
  assert.equal(line, '2027,영재학교,[가짜] 가람영재학교,,가짜둘,[가짜]가람중,2,우,가O둘,공개,송도센터,송도센터 · 청라센터');
  assert.ok(!file.csv.includes('메모') && !file.csv.includes('내부메모'), file.csv);
  // 한국 시간 2026-12-18 01:30 → UTC 로는 17일이지만 파일 이름은 18일
  assert.equal(file.filename, 'results-songdo-2026-12-18.csv');
  assert.equal(file.count, 1);
});

test('수식 주입: 앞에 공백 · 줄바꿈 · 탭이 있어도 = + - @ 로 시작하면 글자로', () => {
  assert.equal(csvCell('=1+1'), "'=1+1");
  assert.equal(csvCell(' =1+1'), "' =1+1");
  assert.equal(csvCell('  @SUM(A1)'), "'  @SUM(A1)");
  assert.equal(csvCell('\n=1+1'), `"'\n=1+1"`);
  assert.equal(csvCell('\t+2'), "'\t+2");
  assert.equal(csvCell('가짜 - 메모'), '가짜 - 메모');
  assert.equal(csvCell(' 가짜'), ' 가짜');
});

test('파일 이름 날짜: 한국 날짜(0~9시도 그날)', () => {
  assert.equal(csvStamp(Date.parse('2026-12-17T15:00:00Z')), '2026-12-18');
  assert.equal(csvStamp(Date.parse('2026-12-17T14:59:00Z')), '2026-12-17');
});

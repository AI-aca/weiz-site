/**
 * 센터 합격 실적 숫자판 시험(가짜 자료 verify/fake-data.mjs — 모두 지어낸 [가짜] 값).
 * 실행: node --test src/components/center/tests/results-view.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAKE_RESULT_ENTRIES } from '../../../../verify/fake-data.mjs';
import { entryTotals } from '../../../../verify/fake-results.mjs';
import { toResultTotal } from '../../../lib/results.ts';
import { boardHtml, centerBoard, resultsHref } from '../lib/results-view.ts';

const TOTALS = entryTotals(FAKE_RESULT_ENTRIES)
  .map(toResultTotal)
  .filter((t): t is NonNullable<typeof t> => t !== null);
const ok = (centerId: string) => ({ ok: true as const, data: TOTALS.filter((t) => t.scope === centerId) });
const cells = (centerId: string) => centerBoard(ok(centerId), centerId).map((c) => [c.label, c.n, c.unit]);

test('센터마다 그 센터가 center_ids 에 든 공개 줄 수, 줄이 없는 구분은 뺌(숨긴 줄 안 셈)', () => {
  assert.deepEqual(cells('songdo'), [
    ['영재학교', 5, '명'],
    ['과학고', 3, '명'],
    ['영재교육원', 3, '명'],
    ['경시대회', 2, '건'],
  ]);
  assert.deepEqual(cells('cheongna'), [
    ['영재학교', 1, '명'],
    ['과학고', 1, '명'],
    ['자사고·외고·국제고', 2, '명'],
  ]);
  assert.deepEqual(cells('gimpo'), [
    ['영재학교', 2, '명'],
    ['과학고', 1, '명'],
  ]);
  assert.deepEqual(cells('baegot'), [['과학고', 1, '명']]);
});

test('산본(줄 없음) · 표 없음 · 설정 없음 · 오류 → 빈 숫자판(준비 중)', () => {
  assert.deepEqual(centerBoard(ok('sanbon'), 'sanbon'), []);
  for (const reason of ['missing', 'unconfigured', 'error'] as const) assert.deepEqual(centerBoard({ ok: false, reason }, 'songdo'), []);
});

test('숫자판 HTML: 칸마다 구분 이름 · 숫자 · 단위, 글자는 HTML 로 해석되지 않음', () => {
  const html = boardHtml(centerBoard(ok('baegot'), 'baegot'));
  assert.equal(
    html,
    '<div class="board__stat" data-cat="science_hs"><dt class="board__cat">과학고</dt><dd class="board__val"><span class="board__fig" aria-hidden="true" style="--num-em: 0.634"><span class="board__num" data-num>1</span><span class="board__unit">명</span></span><span class="sr-only">1명</span></dd></div>',
  );
  // 1,000 이상은 천 단위 쉼표(공용 formatCount), 화면 읽기 도구용 끝값도 같은 꼴
  const big = boardHtml([{ category: 'gifted_center', label: '영재교육원', short: '영재교육원', unit: '명', n: 12345 }]);
  assert.ok(big.includes('data-cat="gifted_center"') && big.includes('<span class="board__num" data-num>12,345</span>') && big.includes('<span class="sr-only">12,345명</span>') && big.includes('--num-em: 3.432'), big);
  assert.equal(boardHtml([]), '');
  const odd = boardHtml([{ category: 'contest', label: '<b>x</b>', short: '', unit: '건', n: 1 }]);
  assert.ok(odd.includes('&lt;b&gt;x&lt;/b&gt;') && !odd.includes('<b>'));
});

test('전체 보기 주소는 그 센터 범위', () => {
  assert.equal(resultsHref('songdo'), '/results/?center=songdo');
});

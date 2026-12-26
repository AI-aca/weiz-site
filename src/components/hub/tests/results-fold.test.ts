/**
 * /results/ 긴 구분 접기 HTML 시험(Item 131) — 가짜 자료(verify/fake-data.mjs, 모두 지어낸 [가짜] 값).
 * 긴 구분은 앞 FOLD_PEEK 줄만 나머지 칸 밖에 두고, 나머지 줄도 모두 HTML 에 있어야 한다(스크립트 꺼짐 · 검색 로봇 · 인쇄).
 * 실행: node --test src/components/hub/tests/results-fold.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAKE_RESULT_ENTRIES, bulkResultEntries } from '../../../../verify/fake-data.mjs';
import { SCOPE_ALL, defaultSettings, groupEntries, withVisibleCenters, type ResultEntry } from '../../../lib/results.ts';
import { FOLD_MIN, FOLD_PEEK, asPageEntries, entriesKey, foldLabel, renderResults } from '../results-view.ts';

const visible = (rows: readonly Record<string, unknown>[]) => rows.filter((r) => r.is_visible) as unknown as ResultEntry[];
const BULK = visible([...FAKE_RESULT_ENTRIES, ...bulkResultEntries()]);
const render = (entries: ResultEntry[], scope = SCOPE_ALL) => renderResults({ entries, scope, scopeName: '[가짜]', settings: defaultSettings(scope), period: 'all' });

interface Node {
  tag: string;
  attrs: string;
  children: Node[];
  text: string;
  parent: Node | null;
}

/** 이 화면 HTML 만 읽는 작은 나무 만들기(빈 요소 없음 — 그리기 함수가 만드는 꼴) */
function parse(html: string): Node {
  const root: Node = { tag: '#root', attrs: '', children: [], text: '', parent: null };
  let cur = root;
  const re = /<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/g;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[4] !== undefined) {
      cur.text += m[4];
      continue;
    }
    if (m[1]) {
      assert.equal(cur.tag, m[2], `닫는 태그 ${m[2]} 가 ${cur.tag} 와 맞지 않음`);
      cur = cur.parent!;
    } else {
      const n: Node = { tag: m[2], attrs: m[3], children: [], text: '', parent: cur };
      cur.children.push(n);
      cur = n;
    }
  }
  assert.equal(cur, root, '닫히지 않은 태그');
  return root;
}
const all = (n: Node): Node[] => n.children.flatMap((c) => [c, ...all(c)]);
const has = (n: Node, cls: string) => new RegExp(`class="[^"]*\\b${cls}\\b`).test(n.attrs);
const attr = (n: Node, name: string) => n.attrs.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? null;
const inMore = (n: Node): boolean => {
  for (let p = n.parent; p; p = p.parent) if (has(p, 'res-more')) return true;
  return false;
};
const text = (n: Node): string => n.text + n.children.map(text).join('');

test('긴 구분(줄 FOLD_MIN 넘음)만 접는다 — 앞 FOLD_PEEK 줄만 나머지 칸 밖, 나머지 줄도 모두 HTML 에 · 띠 숫자와 줄 수 같음', () => {
  const tree = parse(render(BULK));
  const groups = groupEntries(BULK);
  const cats = all(tree).filter((n) => n.tag === 'section' && has(n, 'res-cat'));
  assert.equal(cats.length, groups.length);
  let rowsTotal = 0;
  for (const [i, cat] of cats.entries()) {
    const g = groups[i];
    const rows = all(cat).filter((n) => n.tag === 'li' && has(n, 'res-row'));
    rowsTotal += rows.length;
    assert.equal(rows.length, g.count, `${g.label}: 띠 숫자 ${g.count} · HTML 줄 ${rows.length}`);
    const folded = g.count > FOLD_MIN;
    assert.equal(/\sdata-res-folds/.test(cat.attrs), folded, `${g.label}: 접는 표시`);
    const shown = rows.filter((r) => !inMore(r)).length;
    const btn = all(cat).find((n) => n.tag === 'button');
    if (!folded) {
      assert.equal(shown, g.count, `${g.label}: 짧은 구분은 모두 보임`);
      assert.equal(btn, undefined, `${g.label}: 짧은 구분에 펴기 단추가 없음`);
      continue;
    }
    // 휴대폰 두 단이 비지 않게 짝수로 올림 — FOLD_PEEK 또는 그보다 1 많음
    assert.ok(shown >= FOLD_PEEK && shown <= FOLD_PEEK + 1, `${g.label}: 보이는 줄 ${shown}`);
    assert.ok(btn, `${g.label}: 펴기 단추`);
    assert.equal(attr(btn!, 'type'), 'button');
    assert.equal(attr(btn!, 'aria-expanded'), 'false');
    assert.equal(text(btn!), foldLabel(g.label, `${g.count}${g.unit}`, false));
    // aria-controls = 이 구분의 나머지 칸 id 모두, 나머지 칸은 겹치지 않는다
    const mores = all(cat).filter((n) => has(n, 'res-more'));
    assert.ok(mores.length > 0);
    assert.deepEqual(attr(btn!, 'aria-controls')!.split(' '), mores.map((n) => attr(n, 'id')));
    for (const m of mores) assert.equal(inMore(m), false, `${g.label}: 나머지 칸 안에 나머지 칸`);
    // 나머지 칸 뒤 줄 목록에도 이름표(같은 학교 · 학년도)
    for (const ul of mores.filter((n) => n.tag === 'ul')) assert.ok(attr(ul, 'aria-label'), '나머지 줄 목록 이름표');
  }
  assert.equal(rowsTotal, BULK.length, '모든 공개 줄이 HTML 에 한 번씩');
  // 가린 이름이 모두 HTML 에
  const html = render(BULK);
  for (const e of BULK) assert.ok(html.includes(`<span class="res-row__n">${e.masked_name}</span>`), e.masked_name);
});

test('자른 자리의 앞 · 뒤 줄 목록은 한 묶음(res-split)에 나란히 든다 — 펼치면 한 표처럼 이어진다(앞 목록의 마지막 한 명만 줄에 따로 남았다, 사이트 채점 2026-12-27)', () => {
  const cut = all(parse(render(BULK))).filter((n) => n.tag === 'ul' && has(n, 'res-more'));
  assert.ok(cut.length > 0, '시험 전제: 목록 가운데에서 자른 구분');
  for (const more of cut) {
    const box = more.parent!;
    assert.ok(has(box, 'res-split'), `${attr(more, 'aria-label')}: 묶음 없음`);
    assert.equal(box.children.length, 2);
    assert.equal(box.children[1], more);
    assert.equal(attr(box.children[0], 'aria-label'), attr(more, 'aria-label'), '같은 학교 · 학년도');
  }
});

test('짧은 자료(지금 가짜 자료 17줄)는 접는 칸 · 단추가 없다(지금 화면 그대로)', () => {
  const html = render(visible(FAKE_RESULT_ENTRIES));
  assert.doesNotMatch(html, /res-more|data-res-fold/);
});

test('센터 범위로 걸러도 같은 규칙(줄 수로 접기) — 송도 영재교육원은 접고, 배곧처럼 짧으면 접지 않음', () => {
  const songdo = parse(render(BULK, 'songdo'));
  const gc = all(songdo).find((n) => attr(n, 'id') === 'res-gifted_center')!;
  assert.match(gc.attrs, /data-res-folds/);
  const baegot = render(BULK, 'baegot');
  const groups = groupEntries(BULK, { scope: 'baegot' });
  for (const g of groups.filter((x) => x.count <= FOLD_MIN)) assert.doesNotMatch(baegot, new RegExp(`id="res-${g.code}"[^>]*data-res-folds`));
});

test('펴기 단추 글자', () => {
  assert.equal(foldLabel('영재교육원', '613명', false), '영재교육원 613명 모두 보기');
  assert.equal(foldLabel('경시대회', '135건', true), '경시대회 접기');
});

test('다시 읽은 줄 비교: 감춘 센터가 든 줄이 있어도 빌드 때 페이지 자료와 같으면 같은 열쇠(목록 전체를 다시 그리지 않음)', () => {
  // 빌드: 보이는 센터 넷(산본 감춤) — 페이지 자료는 감춘 센터 id 를 뺀다(ResultsPage.astro withVisibleCenters)
  const names = { all: '[가짜]', songdo: '송도', cheongna: '청라', baegot: '배곧', gimpo: '김포' };
  const read = BULK.map((e, i) => (i % 50 === 0 ? { ...e, center_ids: [...e.center_ids, 'sanbon'] } : e));
  const page = withVisibleCenters(read, ['songdo', 'cheongna', 'baegot', 'gimpo']);
  assert.notEqual(entriesKey(read), entriesKey(page), '감춘 센터 id 가 든 줄은 그대로 비교하면 다름');
  assert.equal(entriesKey(asPageEntries(read, names)), entriesKey(page));
  // 실제로 바뀐 줄은 여전히 다름
  const changed = read.map((e, i) => (i === 3 ? { ...e, masked_name: '[가짜]O' } : e));
  assert.notEqual(entriesKey(asPageEntries(changed, names)), entriesKey(page));
});

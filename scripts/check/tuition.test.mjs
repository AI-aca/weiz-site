/**
 * 센터별 교습비 등 안내(src/data/tuition.json → /{center}/tuition/): 값이 하나라도 빠지거나 바뀌면 떨어진다.
 *   1) 자료: 줄 수 · 금액 합이 같은 파일의 count · sum 과 같고, 기준일과 줄 전체의 확인값(check — 기준일 · 이름 · 차례 · 상쇄되는 금액 바뀜까지 잡는다)이 같고, 칸 모양(금액 쉼표 · 징수단위 "월" · 알파벳 대문자)이 맞고, 똑같은 줄이 두 번 없다.
 *   2) 빌드 결과(dist): 표의 줄이 자료와 차례 · 글자까지 같고, 기준일은 자료에 있는 센터에만, 링크는 그 센터 화면의 바닥글에만(통합 화면 · 자료 없는 센터에는 없음).
 *      dist 가 없으면 2) 만 건너뛴다(CI 는 빌드 뒤에 단위 시험을 돌린다).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAKE_TUITION } from '../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
const DATA = JSON.parse(readFileSync(path.join(ROOT, 'src/data/tuition.json'), 'utf8'));
/** 금액 글자 → 원. 범위("200,000~220,000")는 두 끝을 더한다 — 어느 끝이 바뀌어도 합이 달라진다 */
const won = (s) => s.replace(/[,원]/g, '').split('~').reduce((a, n) => a + Number(n), 0);
const sum = (rows) => rows.reduce((a, r) => a + won(r[1]), 0);
const NO_DIST = existsSync(path.join(DIST, 'index.html')) ? false : 'dist 없음(빌드 뒤에 돈다)';
/** 가짜 글 빌드(scripts/build-fake.mjs)인가 — 그 빌드는 DB 표 center_tuition 의 줄이 있는 센터만 그 값으로 나온다 */
const FAKE = !NO_DIST && readFileSync(path.join(DIST, 'songdo/notices/index.html'), 'utf8').includes('[가짜]');

test('교습비 자료: 줄 수 · 금액 합 · 칸 모양', () => {
  assert.deepEqual(Object.keys(DATA), ['songdo', 'cheongna', 'baegot', 'gimpo']);
  for (const [id, t] of Object.entries(DATA)) {
    assert.equal(t.rows.length, t.count, `${id} 줄 수`);
    assert.equal(sum(t.rows), t.sum, `${id} 금액 합`);
    const check = createHash('sha256').update(JSON.stringify([t.asOf, t.rows])).digest('hex').slice(0, 12);
    assert.equal(check, t.check, `${id}: 줄이나 기준일이 바뀜 — 일부러 고쳤으면 tuition.json 의 check 를 ${check} 로 바꾼다`);
    assert.ok(t.asOf === null || /^\d{4}-\d{2}-\d{2}$/.test(t.asOf), `${id} 기준일`);
    for (const row of t.rows) {
      const [course, fee, unit] = row;
      assert.equal(row.length, 3, `${id} ${row}`);
      assert.ok(course.trim() === course && course !== '' && course === course.toUpperCase(), `${id} 과정 이름 ${course}`);
      assert.match(fee, /^[1-9]\d{0,2}(,\d{3})+(~[1-9]\d{0,2}(,\d{3})+)?$/, `${id} ${course} 금액`);
      const [low, high] = fee.split('~').map(won);
      assert.ok(high === undefined || low < high, `${id} ${course} 범위의 앞이 뒤보다 작아야 함`);
      assert.equal(unit, '월', `${id} ${course} 징수단위`);
    }
    assert.equal(new Set(t.rows.map(String)).size, t.rows.length, `${id}: 이름 · 금액이 똑같은 줄이 두 번`);
  }
});

/** 원장님이 주신 등록 자료(2026-12-24) — 운영 DB centers.academy_reg_no 와 같은 글자 */
const REG = { songdo: '제1806호 · 인천동부교육지원청', cheongna: '제 서부1478호 · 인천서부교육지원청', baegot: '제 시1018호 · 시흥교육지원청', gimpo: '제1281호 · 김포교육지원청' };

test('학원 등록번호 · 교육지원청: 예비 값이 네 센터 모두 자료 그대로이고, 교습비 화면 위쪽에 학원 이름과 함께 한 줄로 보인다', () => {
  const centers = JSON.parse(readFileSync(path.join(ROOT, 'src/data/centers.fallback.json'), 'utf8'));
  const list = Array.isArray(centers) ? centers : centers.centers;
  assert.deepEqual(Object.fromEntries(list.filter((c) => DATA[c.id]).map((c) => [c.id, c.academy_reg_no])), REG);
  if (NO_DIST) return;
  // 가짜 글 빌드의 센터 자료에는 등록번호가 없어 자리표시가 나온다 — 그 빌드에서는 자리표시를 확인한다
  for (const c of list.filter((x) => DATA[x.id])) {
    const main = readFileSync(path.join(DIST, c.id, 'tuition/index.html'), 'utf8').split('<table')[0].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
    assert.ok(main.includes(FAKE ? `[${c.name} 학원 등록번호 · 관할 교육지원청]` : `${c.corp_name} · ${REG[c.id]}`), `${c.id}: 표 위에 학원 이름 · 등록번호 줄이 없음`);
  }
});

test('빌드한 교습비 화면: 표가 자료와 줄 · 차례 · 글자까지 같고 기준일은 자료에 있는 것만', { skip: NO_DIST }, () => {
  for (const [id, repo] of Object.entries(DATA)) {
    const db = FAKE && FAKE_TUITION.find((r) => r.center_id === id);
    const t = db ? { asOf: db.as_of, rows: db.rows.map(([c, f]) => [c, f, '월']), count: db.rows.length, sum: sum(db.rows) } : repo;
    const html = readFileSync(path.join(DIST, id, 'tuition/index.html'), 'utf8');
    const text = (s) => s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    const rows = [...html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/)[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => text(c[1])));
    assert.deepEqual(rows, t.rows.map(([c, f, u]) => [c, `${f}원`, u]), id);
    assert.deepEqual([rows.length, sum(rows)], [t.count, t.sum], id);
    assert.deepEqual([...html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/)[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => text(m[1])), ['교습과정', '교습비', '징수단위']);
    const [y, m, d] = (t.asOf ?? '').split('-').map(Number);
    assert.deepEqual(text(html).match(/\d{4}년 \d+월 \d+일 기준/g) ?? [], t.asOf ? [`${y}년 ${m}월 ${d}일 기준`] : [], `${id} 기준일`);
  }
});

test('바닥글 [교습비 등 안내]: 자료가 있는 센터의 화면에만 하나, 통합 화면 · 자료 없는 센터에는 화면도 링크도 없음', { skip: NO_DIST }, () => {
  const pages = readdirSync(DIST, { recursive: true }).map((f) => String(f).split(path.sep).join('/')).filter((f) => f.endsWith('.html') && !f.startsWith('admin'));
  let seen = 0;
  for (const f of pages) {
    const html = readFileSync(path.join(DIST, f), 'utf8');
    // 한 센터의 일정 하나(/events/{id}/)는 그 센터 머리 · 바닥글로 나온다(구조 점검 2026-12-24 8번) — 그 화면의 센터는 머리의 센터 이름으로 안다
    const head = f.startsWith('events/') ? html.match(/data-center-header[\s\S]*?href="\/([a-z]+)\/#about"/) : null;
    const id = head ? head[1] : f.split('/')[0];
    const links = [...html.matchAll(/href="([^"]*\/tuition\/[^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(links.filter((h) => !/^https?:/.test(h)), DATA[id] ? [`/${id}/tuition/`] : [], f);
    if (DATA[id]) seen += 1;
  }
  assert.ok(seen > 4, '센터 화면을 찾지 못함(헛시험)');
  assert.deepEqual(pages.filter((f) => f.includes('/tuition/')).sort(), Object.keys(DATA).map((id) => `${id}/tuition/index.html`).sort());
});

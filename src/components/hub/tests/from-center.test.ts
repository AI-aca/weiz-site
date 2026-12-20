/**
 * 센터에서 들어온 입시정보 화면(from-center.ts, 원장님 결정 2026-12-18) 순수 함수 시험과, 목록 · 글 틀(HubPostList · HubPostPage)에 줄을 넣는 자리 · 브라우저 시험 등록(ci-local · 품질 수집) 확인. 실행: node --test src/components/hub/tests/from-center.test.ts
 */
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { centerBackLabels, reserveWithCenter } from '../from-center.ts';

const O = 'https://weiz.example';

test('centerBackLabels: 공개 센터만 · 이름 + 조사 · 이상한 id 뺌', () => {
  const labels = centerBackLabels([
    { id: 'songdo', name: '송도센터', is_visible: true },
    { id: 'cheongna', name: '청라센터', is_visible: true },
    { id: 'sanbon', name: '산본센터', is_visible: false },
    { id: 'Bad-Id', name: '이상센터', is_visible: true },
    { id: '__proto__', name: '원형', is_visible: true },
  ]);
  assert.deepEqual(labels, { songdo: '송도센터로', cheongna: '청라센터로' });
  assert.equal(Object.getPrototypeOf(labels), Object.prototype);
});

test('reserveWithCenter: 예약 주소에만 센터를 붙이고 종류 · 일정은 그대로', () => {
  assert.equal(reserveWithCenter('/reserve/', 'songdo', O), '/reserve/?center=songdo');
  assert.equal(reserveWithCenter('/reserve/?type=test', 'songdo', O), '/reserve/?type=test&center=songdo');
  assert.equal(
    reserveWithCenter('/reserve/?type=event&event=11111111-1111-4111-8111-111111111111', 'gimpo', O),
    '/reserve/?type=event&event=11111111-1111-4111-8111-111111111111&center=gimpo',
  );
  assert.equal(reserveWithCenter(`${O}/reserve/?type=consult`, 'baegot', O), '/reserve/?type=consult&center=baegot');
});

test('reserveWithCenter: 이미 센터가 있거나 · 예약 화면이 아니거나 · 다른 사이트 · 이상한 센터 값이면 그대로(null)', () => {
  assert.equal(reserveWithCenter('/reserve/?center=cheongna', 'songdo', O), null);
  assert.equal(reserveWithCenter('/admission/302/', 'songdo', O), null);
  assert.equal(reserveWithCenter('/reserve', 'songdo', O), null);
  assert.equal(reserveWithCenter('https://other.example/reserve/', 'songdo', O), null);
  assert.equal(reserveWithCenter('/reserve/', 'Songdo', O), null);
  assert.equal(reserveWithCenter('/reserve/', 'songdo&x=1', O), null);
  assert.equal(reserveWithCenter('#reserve', 'songdo', O), null);
});

/** 파일 글자(줄바꿈 CRLF/LF 같게) */
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r/g, '');
/** 틀(.astro)의 그리는 부분(--- 머리 뒤)에서 JSX 주석을 뺀 것 */
const markup = (rel: string) => read(rel).split(/^---$/m).slice(2).join('---').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

test('목록 틀(HubPostList): 입시정보일 때만 줄을 넣고, 본문 맨 위(제목 머리 PageHead 앞)에 둔다', () => {
  const m = markup('../HubPostList.astro');
  const line = m.indexOf("{type === 'admission' && <FromCenterBack />}");
  assert.ok(line >= 0, 'HubPostList 가 입시정보일 때 FromCenterBack 을 넣지 않음');
  assert.equal(m.match(/<FromCenterBack\b/g)?.length, 1, 'FromCenterBack 은 한 번만');
  const head = m.indexOf('<PageHead');
  assert.ok(head > line, '줄이 제목 머리(PageHead) 앞에 있어야 함');
  assert.equal(m.slice(m.indexOf('<HubLayout'), line).replace(/<HubLayout[^>]*>/, '').trim(), '', '줄이 HubLayout 본문 맨 처음이 아님');
});

test('글 틀(HubPostPage): 입시정보일 때만 글 읽기 폭 줄(align="post")을 글(PostArticle) 바로 앞에 둔다', () => {
  const m = markup('../HubPostPage.astro');
  const line = m.indexOf(`{type === 'admission' && <FromCenterBack align="post" />}`);
  assert.ok(line >= 0, 'HubPostPage 가 입시정보일 때 FromCenterBack align="post" 를 넣지 않음');
  assert.equal(m.match(/<FromCenterBack\b/g)?.length, 1, 'FromCenterBack 은 한 번만');
  const article = m.indexOf('<PostArticle');
  assert.ok(article > line, '줄이 글(PostArticle) 앞에 있어야 함');
  assert.equal(m.slice(line, article).replace(/\{type === 'admission' && <FromCenterBack align="post" \/>\}/, '').trim(), '', '줄과 글 사이에 다른 것이 끼어 있음');
});

test('브라우저 시험 from-center.e2e 가 ci:local --with-e2e · 품질 수집에 들어 있다(한 번에 하나, 차례로 쓰는 포트)', () => {
  const ci = read('../../../../scripts/ci-local.mjs');
  const step = ci.match(/\{ name: 'from-center-e2e'[^\n]*\}/)?.[0] ?? '';
  assert.match(step, /cmd: t\('src\/components\/hub\/tests\/from-center\.e2e\.mjs'\)/, 'ci-local 에 from-center-e2e 단계가 없음');
  assert.match(step, /FROM_CENTER_PORT: String\(ports\.HUB_PORT\)/, 'from-center-e2e 의 포트');
  assert.match(step, /\.\.\.fake/, 'from-center-e2e 는 가짜 글 빌드 뒤 브라우저 시험');
  assert.ok(ci.indexOf("name: 'from-center-e2e'") > ci.indexOf("name: 'hub-e2e'"), 'hub-e2e 뒤에 돌아야 같은 포트를 차례로 씀');
  const collect = read('../../../../scripts/quality/collect.mjs');
  assert.match(collect, /\{ id: 'from-center-e2e', cmd: \['node', '--test', '--test-concurrency=1', 'src\/components\/hub\/tests\/from-center\.e2e\.mjs'\] \}/, '품질 수집에 from-center-e2e 가 없음');
});

test('centerTelHrefs: 공개 센터의 번호만 tel: 로(첫 번호), 번호 없는 · 감춘 센터는 뺌', async () => {
  const { centerTelHrefs } = await import('../from-center.ts');
  assert.deepEqual(
    centerTelHrefs([
      { id: 'songdo', phone: '032-831-1552 / 1553', is_visible: true },
      { id: 'cheongna', phone: null, is_visible: true },
      { id: 'sanbon', phone: '031-000-0000', is_visible: false },
    ]),
    { songdo: 'tel:0328311552' },
  );
});

test('합격 실적(방문자 점검 1220 나-3): 일정 목록과 같은 부품 · 같은 규칙(주소의 ?center= 가 그 센터일 때만, 줄만) — 본문 맨 위(PageHead 앞)', () => {
  const m = markup('../../../pages/results/index.astro');
  const line = m.indexOf('<FromCenterBack carry="/results/" carryParam="center" extras={false} />');
  assert.ok(line >= 0, '합격 실적이 FromCenterBack(carry /results/ · carryParam center · extras 없음)을 넣지 않음');
  assert.equal(m.match(/<FromCenterBack\b/g)?.length, 1, 'FromCenterBack 은 한 번만');
  // HubLayout 여는 줄(설명 글에 => 가 있어 줄 끝 }> 까지) 바로 뒤
  assert.equal(m.slice(m.indexOf('}>\n', m.indexOf('<HubLayout')) + 3, line).trim(), '', '줄이 HubLayout 본문 맨 처음이 아님');
  assert.ok(m.indexOf('<PageHead') > line, '줄이 제목 머리(PageHead) 앞에 있어야 함');
  // 부품이 carryParam 을 받아 줄 상자에 넘긴다(첫 그리기 전 스크립트가 읽음)
  assert.match(read('../FromCenterBack.astro'), /data-carry-param=\{carryParam\}/);
});

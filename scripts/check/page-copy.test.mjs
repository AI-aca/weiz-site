/**
 * 검색 설명 글(meta description) 8쪽 · 센터 소개 4곳이 확정 문구(총괄 확정, 원장님 위임 2026-12-17) 그대로 들어가는지.
 *   1) 통합 4쪽: 페이지 소스(.astro)의 description 속성 — dist 없이도 돈다.
 *   2) 빌드 결과(dist): 8쪽의 <meta name="description"> · og:description, 센터 4곳 첫 화면 .hero__desc.
 *      dist 가 없으면(빌드 전) 2) 만 건너뛴다. CI 는 빌드 뒤에 단위 시험을 돌린다(.github/workflows/ci.yml).
 * 실행: node --test scripts/check/page-copy.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
const CENTER_TAIL = '초등 · 중등 수학 · 과학 과정과 센터 소식, 합격 실적을 안내하고 진단 테스트를 예약할 수 있습니다.';

/** 경로 → [소스 파일(통합 쪽만), 확정 설명 글] */
const DESCRIPTIONS = [
  ['/', 'src/pages/index.astro', '와이즈만 송도 · 청라 · 시흥배곧 · 김포한강센터 통합 홈페이지입니다. 초등 · 중등 수학 · 과학 과정, 합격 실적, 설명회 일정을 안내하고 진단 테스트를 예약할 수 있습니다.'],
  ['/results/', 'src/pages/results/index.astro', '와이즈만 송도 · 청라 · 시흥배곧 · 김포한강센터의 영재학교 · 과학고 · 영재교육원 합격 실적을 센터별로 안내합니다.'],
  ['/events/', 'src/pages/events/index.astro', '와이즈만 송도 · 청라 · 시흥배곧 · 김포한강센터의 설명회 · 간담회 일정을 안내하고 참석을 예약할 수 있습니다.'],
  ['/reserve/', 'src/pages/reserve/index.astro', '와이즈만 송도 · 청라 · 시흥배곧 · 김포한강센터의 진단 테스트와 상담을 예약하는 화면입니다.'],
  ['/songdo/', null, `와이즈만 송도센터(인천 연수구 신송로)입니다. ${CENTER_TAIL}`],
  ['/cheongna/', null, `와이즈만 청라센터(인천 서구 청라루비로)입니다. ${CENTER_TAIL}`],
  ['/baegot/', null, `와이즈만 시흥배곧센터(경기 시흥시 배곧4로)입니다. ${CENTER_TAIL}`],
  ['/gimpo/', null, `와이즈만 김포한강센터(경기 김포시 김포한강11로)입니다. ${CENTER_TAIL}`],
];

const INTROS = [
  ['/songdo/', '인천 연수구 송도 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 송도센터입니다.'],
  ['/cheongna/', '인천 서구 청라 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 청라센터입니다.'],
  ['/baegot/', '경기 시흥 배곧 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 시흥배곧센터입니다.'],
  ['/gimpo/', '경기 김포 한강신도시 지역에서 초등·중등 수학·과학 탐구 수업을 운영하는 와이즈만 김포한강센터입니다.'],
];

const NO_DIST = existsSync(path.join(DIST, 'index.html')) ? false : 'dist 없음(npm run build 뒤에 돈다)';

function decode(s) {
  return s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function distHtml(route) {
  return readFileSync(path.join(DIST, route, 'index.html'), 'utf8');
}

/** 한 페이지의 같은 꼴 태그에서 뽑은 값 전부(여러 개면 모두 비교하려고 배열). */
function all(html, re) {
  return [...html.matchAll(re)].map((m) => decode(m[1]));
}

// 통합 4쪽의 센터 이름 묶음은 보이는 센터로 만든다(hubCentersPhrase — 감춘 센터가 설명 글에 남지 않게, PR #264 채점 권고 1). 나머지 글은 확정 문구 그대로.
const HUB_CENTERS = '송도 · 청라 · 시흥배곧 · 김포한강센터';

test('통합 4쪽 소스: description 이 "와이즈만 " + 보이는 센터 이름 묶음 + 확정 문구 그대로', () => {
  for (const [route, file, text] of DESCRIPTIONS) {
    if (!file) continue;
    const src = readFileSync(path.join(ROOT, file), 'utf8');
    assert.ok(text.startsWith(`와이즈만 ${HUB_CENTERS}`), route);
    const tail = text.slice(`와이즈만 ${HUB_CENTERS}`.length);
    assert.ok(src.includes('description={`와이즈만 ${hubCentersPhrase(centers.map((c) => c.name))}' + tail + '`}'), `${route} (${file}) 에 확정 설명 글(센터 이름은 보이는 센터로)이 없다`);
  }
});

test('빌드 결과 8쪽: meta description · og:description 이 확정 문구 그대로(한 번씩)', { skip: NO_DIST }, () => {
  for (const [route, , text] of DESCRIPTIONS) {
    const html = distHtml(route);
    assert.deepEqual(all(html, /<meta name="description" content="([^"]*)"/g), [text], `${route} meta description`);
    assert.deepEqual(all(html, /<meta property="og:description" content="([^"]*)"/g), [text], `${route} og:description`);
  }
});

test('빌드 결과 센터 4곳: 첫 화면 소개 한두 줄이 확정 문구 그대로, 자리표시 없음', { skip: NO_DIST }, () => {
  for (const [route, text] of INTROS) {
    const html = distHtml(route);
    // 꺾이지 않는 글자(lib/no-break.ts introLine)를 보통 글자로 되돌리면 글자 하나까지 확정 문구 그대로
    assert.deepEqual(all(html, /<p class="hero__desc"[^>]*>(.*?)<\/p>/g).map((h) => h.replace(/\u2060/g, '').replace(/&nbsp;|\u00a0/g, ' ')), [text], `${route} .hero__desc`);
    assert.ok(!html.includes('[센터 소개 한두 줄'), `${route} 에 센터 소개 자리표시가 남았다`);
    assert.ok(!html.includes('설명 문구 확정 필요'), `${route} 에 설명 글 자리표시가 남았다`);
  }
});

test('감춘 산본센터는 페이지를 만들지 않는다(소개 · 설명 글 문구도 없음)', { skip: NO_DIST }, () => {
  assert.equal(existsSync(path.join(DIST, 'sanbon', 'index.html')), false);
});

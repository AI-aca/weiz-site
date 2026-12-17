/**
 * 관리자 들어가는 길(원장님 승인 2026-12-17) 시험.
 * - 바닥(Footer)의 통합 · 센터 두 꼴 모두 개인정보처리방침 바로 다음에 작은 "관리자" 링크(/admin/)가 있다.
 * - 관리자 틀(AdminLayout)에만 관리자 매니페스트 · 아이폰 홈 화면 메타가 있고, 공용 틀(Base)에는 없다.
 * - public/admin-manifest.webmanifest 의 이름 · 시작 · 범위 · 아이콘(있는 확정 로고 파일)
 * - dist 가 있으면(npm run build 뒤) 빌드 HTML 도 본다: /admin/ 에 매니페스트 · 메타, / · /songdo/ 에 매니페스트 없음 · 바닥 링크 있음.
 *
 * 실행: node --test src/lib/admin/__tests__/admin-entry.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const MANIFEST_LINK = /<link\s+rel="manifest"\s+href="\/admin-manifest\.webmanifest"/;
const ADMIN_LINK = /<a\s+class="site-footer__admin"\s+href="\/admin\/"[^>]*>\s*관리자\s*<\/a>/;

test('바닥: 통합 · 센터 두 꼴 모두 개인정보처리방침 다음에 관리자 링크', () => {
  const src = read('src/components/common/Footer.astro');
  const links = src.match(/<ul class="site-footer__links">[\s\S]*?<\/ul>/g) ?? [];
  assert.equal(links.length, 2, '바닥 링크 목록은 통합 · 센터 두 개');
  for (const ul of links) {
    const privacy = ul.indexOf('개인정보처리방침');
    const admin = ul.search(ADMIN_LINK);
    assert.ok(privacy > -1, '개인정보처리방침 링크가 그대로 있어야 한다');
    assert.ok(admin > privacy, '관리자 링크는 개인정보처리방침 다음에 있어야 한다');
  }
  // 블로그 · 인스타그램 자리표시는 없앤다(Item 146, 원장님 2026-12-17 "블로그나 인스타그램을 대신할 용도이기에 이건 없애주시고")
  assert.doesNotMatch(src, /블로그|인스타그램/, '바닥에 블로그 · 인스타그램 자리표시를 두지 않는다');
  // 작고 흐린 글자 — 터치 높이는 .site-footer a 의 min-height 를 그대로 받는다
  const size = src.match(/\.site-footer__admin\s*\{([^}]*)\}/);
  assert.ok(size, '관리자 링크 글자 크기 규칙이 있어야 한다');
  assert.match(size[1], /font-size:\s*12px/);
  assert.doesNotMatch(size[1], /min-height/, '터치 높이를 줄이지 않는다');
  assert.match(size[1], /min-width:\s*var\(--tap\)/, '글자가 짧아도 누르는 폭 44px');
  const tone = src.match(/\.site-footer a\.site-footer__admin:not\(:hover\)\s*\{([^}]*)\}/);
  assert.ok(tone, '관리자 링크 흐린 색 규칙이 있어야 한다');
  assert.match(tone[1], /color:\s*var\(--c-on-dark-note\)/);
});

test('관리자 틀에만 매니페스트 · 홈 화면 메타, 공용 틀에는 없음', () => {
  const layout = read('src/components/admin/AdminLayout.astro');
  assert.match(layout, MANIFEST_LINK);
  assert.match(layout, /<meta\s+name="apple-mobile-web-app-title"\s+content="와이즈만 관리자"/);
  assert.match(layout, /<meta\s+name="apple-mobile-web-app-capable"\s+content="yes"/);
  assert.match(layout, /<meta\s+name="theme-color"\s+content="#1A3563"/);
  const base = read('src/layouts/Base.astro');
  assert.doesNotMatch(base, /admin-manifest/, '방문자도 쓰는 Base.astro 에 관리자 매니페스트를 넣지 않는다');
  assert.match(base, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png"/, '홈 화면 아이콘은 Base 의 확정 로고');
});

test('관리자 매니페스트: 이름 · 시작 · 범위 · 아이콘', () => {
  const m = JSON.parse(read('public/admin-manifest.webmanifest'));
  assert.equal(m.name, '와이즈만 관리자');
  assert.equal(m.short_name, '와이즈만 관리자');
  assert.equal(m.start_url, '/admin/');
  assert.equal(m.scope, '/admin/');
  assert.equal(m.display, 'standalone');
  assert.equal(m.background_color, '#1A3563');
  assert.equal(m.theme_color, '#1A3563');
  const sizes = m.icons.map((i) => i.sizes).sort();
  assert.deepEqual(sizes, ['192x192', '512x512']);
  for (const icon of m.icons) {
    const file = path.join(ROOT, 'public', icon.src);
    assert.ok(existsSync(file), `${icon.src} 파일이 있어야 한다`);
    const png = readFileSync(file);
    const [w, h] = icon.sizes.split('x').map(Number);
    assert.equal(png.readUInt32BE(16), w, `${icon.src} 너비`);
    assert.equal(png.readUInt32BE(20), h, `${icon.src} 높이`);
  }
});

const DIST = path.join(ROOT, 'dist');
test('빌드 HTML: /admin/ 에만 매니페스트, 방문자 페이지 바닥에 관리자 링크', { skip: !existsSync(path.join(DIST, 'admin', 'index.html')) && 'dist 없음(npm run build 뒤에 본다)' }, () => {
  const admin = readFileSync(path.join(DIST, 'admin', 'index.html'), 'utf8');
  assert.match(admin, /admin-manifest\.webmanifest/);
  assert.match(admin, /apple-mobile-web-app-title/);
  assert.ok(existsSync(path.join(DIST, 'admin-manifest.webmanifest')), 'dist 에 매니페스트가 복사돼야 한다');
  for (const page of ['index.html', 'songdo/index.html']) {
    const file = path.join(DIST, page);
    if (!existsSync(file)) continue;
    const html = readFileSync(file, 'utf8');
    assert.doesNotMatch(html, /admin-manifest/, `${page} 에 관리자 매니페스트가 없어야 한다`);
    assert.doesNotMatch(html, /apple-mobile-web-app-title/, `${page} 에 관리자 홈 화면 메타가 없어야 한다`);
    assert.match(html, /href="\/admin\/"[^>]*>\s*관리자\s*</, `${page} 바닥에 관리자 링크가 있어야 한다`);
  }
});

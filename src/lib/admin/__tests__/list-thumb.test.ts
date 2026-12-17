/**
 * 관리자 글 목록 카드 그림 칸(src/lib/admin/list-thumb.ts, Item 147 후속) 시험 — 빈 회색 네모 대신 방문자 카드와 같은 규칙.
 * 실행: node --test src/lib/admin/__tests__/list-thumb.test.ts. 주소 · 글은 모두 가짜.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DEFAULT_THUMB_WIDTH, STORY_FALLBACK_LABEL, defaultThumbSrc, listThumb } from '../list-thumb.ts';
import { defaultPhotoName, type DefaultPhotoTable } from '../../notice-photo.ts';

const visuals = JSON.parse(readFileSync(new URL('../../../data/visuals.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../../../data/image-manifest.json', import.meta.url), 'utf8'));
const TABLE = visuals.postDefaults as DefaultPhotoTable;

const U = (p: string) => `https://example.test/storage/v1/object/public/media/songdo/posts/2026/${p}`;
const UUID = '0b6c1d2e-3f40-4a5b-8c6d-7e8f90a1b2c3';

test('대표 이미지가 있으면 종류와 관계없이 그 주소', () => {
  for (const type of ['notice', 'story', 'admission'] as const) {
    assert.deepEqual(listThumb({ id: 1, cover_url: U('cover.webp'), category: '내신분석', body: '| a | b |\n|---|---|\n| 1 | 2 |' }, type, TABLE), { kind: 'img', src: U('cover.webp') });
  }
});

test('공지: 대표 이미지가 없으면 방문자 카드와 같은 공지 종류 사진의 작은 판(480 webp)', () => {
  const t = listThumb({ id: 4, title: '[가짜] 겨울 특강 개강 안내', template: null, cover_url: null }, 'notice', TABLE);
  assert.equal(t.kind, 'img');
  assert.match(t.kind === 'img' ? t.src : '', /^\/img\/notice-class-[ab]-480\.webp$/);
  // 방문자 쪽 고르기(notice-photo.ts defaultPhotoName — 차례 표 없음 = 글 번호)와 같은 이름
  const name = defaultPhotoName({ id: 4, type: 'notice', category: null, template: null, title: '[가짜] 겨울 특강 개강 안내', summary: null }, TABLE);
  assert.deepEqual(t, { kind: 'img', src: defaultThumbSrc(name) });
});

test('공지: 낱말이 제목에 없으면 요약에서 찾는다(방문자와 같이)', () => {
  const t = listThumb({ id: 2, title: '[가짜] 안내', summary: '[가짜] 소식지 12월호', template: null }, 'notice', TABLE);
  assert.match(t.kind === 'img' ? t.src : '', /^\/img\/notice-newsletter-[ab]-480\.webp$/);
});

test('공지: 설명회 · 간담회 안내 글은 짝 일정 종류로 사진이 갈린다(모르면 행사)', () => {
  const row = { id: 6, title: '[가짜] 안내', template: 'event_notice' };
  assert.match((listThumb(row, 'notice', TABLE, 'briefing') as { src: string }).src, /notice-briefing-/);
  assert.match((listThumb(row, 'notice', TABLE, 'meeting') as { src: string }).src, /notice-briefing-/);
  assert.match((listThumb(row, 'notice', TABLE, null) as { src: string }).src, /notice-event-/);
});

test('입시정보: 표가 없으면 제목 · 요약 · 본문 낱말로 고른 주제 사진(a · b) — 방문자 카드와 같은 이름(Item 159 2단계)', () => {
  const t = listThumb({ id: 7, title: '[가짜] 전형 일정', cover_url: '' }, 'admission', TABLE);
  assert.deepEqual(t, { kind: 'img', src: '/img/admission-schedule-b-480.webp' });
  const cases: [Record<string, string>, RegExp][] = [
    [{ title: '[가짜] 영재학교 1단계' }, /admission-gifted-[ab]-480/],
    [{ title: '[가짜] 안내', summary: '[가짜] 과학고 자기주도학습전형' }, /admission-science-[ab]-480/],
    [{ title: '[가짜] 안내', body: '[가짜] 자사고 지원 흐름' }, /admission-special-[ab]-480/],
    [{ title: '[가짜] 교육청 영재 선발' }, /admission-institute-[ab]-480/],
    [{ title: '[가짜] 알려 드립니다' }, /admission-strategy-[ab]-480/],
  ];
  for (const [row, want] of cases) {
    const got = listThumb({ id: 8, ...row }, 'admission', TABLE);
    assert.match(got.kind === 'img' ? got.src : '', want, JSON.stringify(row));
    const name = defaultPhotoName(
      { id: 8, type: 'admission', category: null, template: null, title: row.title, summary: row.summary ?? null, body: row.body ?? '' },
      TABLE,
    );
    assert.deepEqual(got, { kind: 'img', src: defaultThumbSrc(name) });
  }
});

test('입시정보: 대표 이미지가 없고 본문에 표가 있으면 "표" 면(분류 이름, 없으면 입시정보) — 대표 이미지가 먼저', () => {
  const body = '## [가짜] 일정\n\n| 단계 | 시기 |\n|---|---|\n| [가짜] 1단계 | 여름 |';
  assert.deepEqual(listThumb({ id: 9, title: '[가짜] 과학고 일정', category: '과학고', body }, 'admission', TABLE), { kind: 'table', label: '과학고' });
  assert.deepEqual(listThumb({ id: 9, title: '[가짜] 일정', body }, 'admission', TABLE), { kind: 'table', label: '입시정보' });
  assert.deepEqual(listThumb({ id: 9, title: '[가짜] 일정', body, cover_url: U('c.webp') }, 'admission', TABLE), { kind: 'img', src: U('c.webp') });
  // 공지는 본문 표가 있어도 공지 사진(표 면은 입시정보 · 센터 이야기만)
  assert.equal(listThumb({ id: 9, title: '[가짜] 안내', body }, 'notice', TABLE).kind, 'img');
});

test('기본 사진 작은 판 파일: 공지 · 입시정보 모든 사진에 480 폭이 있다(image-manifest · public/img)', () => {
  for (const names of Object.values(TABLE.photos)) {
    for (const name of names) {
      assert.ok(manifest.images[name]?.widths.includes(DEFAULT_THUMB_WIDTH), `${name} 에 ${DEFAULT_THUMB_WIDTH} 폭 없음`);
      assert.ok(existsSync(new URL(`../../../../public${defaultThumbSrc(name)}`, import.meta.url)), `${defaultThumbSrc(name)} 파일 없음`);
    }
  }
});

test('센터 이야기: 글 안 첫 사진(작은 판 검사 통과면 작은 판, 아니면 원본)', () => {
  const ok = { url: U(`${UUID}.webp`), thumb: U(`${UUID}.w800.webp`) };
  assert.deepEqual(listThumb({ id: 8, category: '수업 살펴보기', images: [ok, { url: U('x.webp') }] }, 'story', TABLE), { kind: 'img', src: ok.thumb });
  const bad = { url: U(`${UUID}.webp`), thumb: 'https://other.test/x.webp' };
  assert.deepEqual(listThumb({ id: 8, category: '수업 살펴보기', images: [bad] }, 'story', TABLE), { kind: 'img', src: bad.url });
  // 사진이 있으면 표보다 먼저(방문자 카드 차례)
  assert.equal(listThumb({ id: 8, category: '내신분석', images: [ok], body: '| a | b |\n|---|---|\n| 1 | 2 |' }, 'story', TABLE).kind, 'img');
});

test('센터 이야기: 안전하지 않은 사진 주소는 건너뛴다(javascript: 등)', () => {
  assert.equal(listThumb({ id: 9, category: '센터 이모저모', images: [{ url: 'javascript:alert(1)' }] }, 'story', TABLE).kind, 'label');
});

test('센터 이야기: 사진 없이 내신분석 · 내신 우수자 본문 표가 있으면 표 면(분류 이름)', () => {
  const body = '## [가짜] 1학기 결과\n\n| 학교 | 과목 | 평균 |\n|---|---|---|\n| [가짜]중 | 수학 | 90 |';
  assert.deepEqual(listThumb({ id: 10, category: '내신분석', images: [], body }, 'story', TABLE), { kind: 'table', label: '내신분석' });
  assert.deepEqual(listThumb({ id: 11, category: '내신 우수자', body }, 'story', TABLE), { kind: 'table', label: '내신 우수자' });
  // 표 먼저 분류가 아니면 표가 있어도 분류 면(방문자 카드와 같음)
  assert.deepEqual(listThumb({ id: 12, category: '센터 이모저모', body }, 'story', TABLE), { kind: 'label', label: '센터 이모저모' });
  // 내신분석이어도 표가 없으면 분류 면
  assert.deepEqual(listThumb({ id: 13, category: '내신분석', body: '[가짜] 글만 있음' }, 'story', TABLE), { kind: 'label', label: '내신분석' });
});

test('센터 이야기: 분류가 없으면 틀 분류 이름, 그것도 없으면 "센터 이야기"', () => {
  assert.deepEqual(listThumb({ id: 14, category: null, template: 'class_look' }, 'story', TABLE), { kind: 'label', label: '수업 살펴보기' });
  assert.deepEqual(listThumb({ id: 15 }, 'story', TABLE), { kind: 'label', label: STORY_FALLBACK_LABEL });
});

// ── 목록 화면과 맞물림: 조회 칸 · 면 모양(screens/posts.ts · AdminLayout.astro) ──
const screenSrc = readFileSync(new URL('../screens/posts.ts', import.meta.url), 'utf8');
const layoutSrc = readFileSync(new URL('../../../components/admin/AdminLayout.astro', import.meta.url), 'utf8');

test('목록 조회는 listThumb 가 읽는 칸을 종류마다 받는다(센터 이야기 images · body, 공지 summary · event_id, 입시정보 summary · body — 본문 표 · 주제 낱말) — 공지는 본문을 받지 않는다', () => {
  const m = /const THUMB_COLUMNS[^=]*=\s*\{([^}]*)\}/.exec(screenSrc);
  assert.ok(m, 'screens/posts.ts 에 THUMB_COLUMNS 가 없음');
  const cols = Object.fromEntries([...m[1].matchAll(/(\w+):\s*'([^']*)'/g)].map(([, k, v]) => [k, v.split(',').filter(Boolean).sort()]));
  assert.deepEqual(cols, { story: ['body', 'images'], notice: ['event_id', 'summary'], admission: ['body', 'summary'] });
  assert.match(screenSrc, /select\(LIST_COLUMNS \+ THUMB_COLUMNS\[type\]\)/);
  // 빈 회색 네모(aria-hidden 빈 span)로 돌아가지 않고 listThumb 결과를 그린다
  assert.match(screenSrc, /listThumb\(row, type, PHOTO_TABLE,/);
  assert.doesNotMatch(screenSrc, /h\('span', \{ class: 'adm-thumb adm-post-card__thumb', 'aria-hidden': 'true' \}\)/);
});

test('표 면 · 분류 면 모양이 관리자 CSS 에 있다(고정 px, rem 없음)', () => {
  for (const cls of ['adm-post-card__face', 'adm-post-card__face-mark', 'adm-post-card__face-text']) {
    const rule = new RegExp(String.raw`\.${cls}\s*\{([^}]*)\}`).exec(layoutSrc);
    assert.ok(rule, `.${cls} 규칙 없음`);
    assert.doesNotMatch(rule[1], /\drem\b/);
  }
  assert.match(/\.adm-post-card__face-text\s*\{([^}]*)\}/.exec(layoutSrc)?.[1] ?? '', /-webkit-line-clamp:\s*2/);
});

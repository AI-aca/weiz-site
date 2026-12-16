/**
 * 기한이 지나 버린 기기 보관본에만 있던 새 파일 정리(editor/orphans.ts · editor/draft.ts purgeExpired).
 * 수업 사진 · 공책 사진이 어느 글에도 붙지 않은 채 기한 없이 남지 않게 하되, 서버 글에 붙은 파일은 절대 지우지 않는다.
 * 실행: node --test src/lib/admin/__tests__/orphans.test.ts. 주소는 모두 가짜.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { folderOf, mediaPath, orphansToRemove, referencedUrls } from '../editor/orphans.ts';
import { KEEP_DAYS, liveFresh, orphanKey, purgeExpired, readOrphans } from '../editor/draft.ts';

const U = (p: string) => `https://example.test/storage/v1/object/public/media/${p}`;
const A = U('songdo/posts/2026/a.webp');
const A_SMALL = U('songdo/posts/2026/a.w800.webp');
const B = U('songdo/posts/2026/b.webp');
const PDF = U('songdo/posts/2026/c.pdf');
const OTHER = U('gimpo/posts/2026/d.webp');
const songdo = (f: string) => f === 'songdo';

test('지울 것 고르기: 서버 글에 붙은 파일은 빠지고, 붙지 않은 새 파일(원본 + 작은 판)만 남는다', () => {
  const referenced = referencedUrls([{ cover_url: null, images: [{ url: B, thumb: null }], attachments: [{ url: PDF, name: '[가짜] 안내.pdf' }] }]);
  assert.deepEqual(orphansToRemove([A, A_SMALL, B, PDF], referenced, songdo), [A, A_SMALL]);
});

test('지울 것 고르기: 작은 판 · 대표 이미지로 붙은 파일도 빠진다', () => {
  const referenced = referencedUrls([{ cover_url: A, images: [{ url: B, thumb: A_SMALL }], attachments: [] }]);
  assert.deepEqual(orphansToRemove([A, A_SMALL, B], referenced, songdo), []);
});

test('지울 것 고르기: 서버 확인이 실패하면(null) 빈 목록 — 판단이 서지 않으면 남긴다', () => {
  assert.deepEqual(orphansToRemove([A, A_SMALL], null, songdo), []);
});

test('지울 것 고르기: 다룰 수 없는 폴더 · 보관함 주소가 아닌 것은 지우지 않는다', () => {
  assert.deepEqual(orphansToRemove([OTHER, 'https://example.test/x.webp', A], new Set(), songdo), [A]);
  assert.equal(folderOf(OTHER), 'gimpo');
  assert.equal(folderOf('https://example.test/x.webp'), null);
});

test('붙었는지는 보관함 경로로 견준다: 쿼리 · %XX 인코딩이 달라도 같은 파일이면 붙음(지우지 않음)', () => {
  const referenced = referencedUrls([{ cover_url: null, images: [{ url: `${A}?v=2`, thumb: U('songdo/posts/2026/a%2Ew800.webp') }], attachments: [] }]);
  assert.equal(mediaPath(`${A}?v=2`), 'songdo/posts/2026/a.webp');
  assert.deepEqual(orphansToRemove([A, A_SMALL, B], referenced, songdo), [B]);
  // 넘기는 쪽이 인코딩된 주소여도 같다
  assert.deepEqual(orphansToRemove([U('songdo/posts/2026/%61.webp')], referencedUrls([{ cover_url: A }]), songdo), []);
  // 깨진 %XX 는 보관함 주소로 보지 않는다(지우지 않음)
  assert.equal(mediaPath(U('songdo/posts/2026/%ZZ.webp')), null);
  assert.deepEqual(orphansToRemove([U('songdo/posts/2026/%E0%A4%A.webp')], new Set(), songdo), []);
});

test('2048자 넘는 주소는 견주지 않는다(DB 함수 media_path 와 같은 상한) — 지우지 않음', () => {
  const long = `${A}?${'x'.repeat(2048)}`;
  assert.equal(mediaPath(long), null);
  assert.deepEqual(orphansToRemove([long], new Set(), songdo), []);
  assert.equal(mediaPath(U('songdo/' + 'a'.repeat(1980))), 'songdo/' + 'a'.repeat(1980));
});

test('살아 있는(기한 안) 보관본이 쓰는 파일은 지우지 않는다', () => {
  assert.deepEqual(orphansToRemove([A, A_SMALL, B], new Set(), songdo, [`${A}?x=1`, A_SMALL]), [B]);
});

test('purgeExpired: 기한이 지난 보관본의 새 파일 주소를 보관본 주인 몫으로 적어 두고, 기한 안 보관본은 그대로', () => {
  const store = new Map<string, string>();
  const localStorage = {
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  (globalThis as unknown as { window: unknown }).window = { localStorage };
  const now = Date.UTC(2026, 11, 17);
  const day = 24 * 60 * 60 * 1000;
  const draft = (savedAt: number, fresh: string[]) => JSON.stringify({ v: 1, savedAt, baseUpdatedAt: null, fields: { title: '[가짜]' }, cover: null, images: [], files: [], fresh });
  store.set('weiz.admin.draft:m1:notice:new', draft(now - (KEEP_DAYS + 1) * day, [A, A_SMALL]));
  store.set('weiz.admin.draft:m2:story:new', draft(now - (KEEP_DAYS - 1) * day, [B]));
  assert.equal(purgeExpired(now), 1);
  assert.deepEqual(readOrphans('m1'), [A, A_SMALL]);
  assert.deepEqual(readOrphans('m2'), [], '기한 안 보관본의 파일은 적지 않음');
  assert.ok(store.has('weiz.admin.draft:m2:story:new'));
  assert.ok(!store.has('weiz.admin.draft:m1:notice:new'));
  assert.ok(store.has(orphanKey('m1')));
  assert.deepEqual(liveFresh('m2'), [B], '살아 있는 보관본의 새 파일');
  assert.deepEqual(liveFresh('m1'), []);
});

/**
 * 본문 사진 묶음(계획서 Kc7Lq2Wx9Tn4Rb8 8절, P1) 단위 시험 — src/lib/post-body.ts · post-template.ts.
 * 문법([이미지 2 3 4] · 이어진 사진 줄) · 옛 글 호환(공지 · 한 줄 사진은 마크업 그대로) · 작은 판(thumb) 검사 · 칸 모양 ·
 * srcset/sizes · 센터 이야기 거르기(PR #159) · 빌드 HTML 과 브라우저 DOM 같은 마크업.
 * 실행: node --test src/lib/__tests__/post-bundle.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bundleCells, bundleDom, bundleHtml, bundleLayout, checkedThumb, figureHtml, galleryItem, parseBody, type Block } from '../post-body.ts';
import { postBlocks, postToHtml, renderPost } from '../post-template.ts';
import type { PostImage } from '../posts.ts';

const FOLDER = 'https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/';
const uuid = (n: number) => `${String(n).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(n).padStart(12, '0')}`;
/** 관리자 사진 칸이 올린 모양: 원본 {uuid}.webp(긴 변 1600) + 작은 판 {uuid}.w800.webp */
const shot = (n: number, fields: Partial<PostImage> = {}): PostImage => ({
  url: `${FOLDER}${uuid(n)}.webp`,
  alt: `[가짜] 가린 사진 ${n}`,
  width: 1600,
  height: 1200,
  thumb: `${FOLDER}${uuid(n)}.w800.webp`,
  ...fields,
});
const SHOTS = Array.from({ length: 12 }, (_, i) => shot(i + 1));
const opts = { reserveHref: '/r/' };
const story = (body: string, images: PostImage[] = SHOTS) => ({ type: 'story' as const, template: null, template_data: null, body, images });
const kinds = (blocks: readonly { t: string }[]) => blocks.map((b) => b.t);
const gallery = (b: Block | undefined) => {
  assert.equal(b?.t, 'gallery');
  return (b as Extract<Block, { t: 'gallery' }>).items.map((it) => it.src);
};

// ── 문법 ─────────────────────────────────────────────

test('문법: [이미지 2 3 4] 한 줄 = 묶음, 띄어 쓴 번호 순서대로 · 없는 번호는 건너뜀 · [이미지2] 꼴(붙여 씀)도 그대로', () => {
  const { blocks, placed } = parseBody('앞 문단\n\n[이미지 2 3 4]\n\n뒤 문단', SHOTS);
  assert.deepEqual(kinds(blocks), ['p', 'gallery', 'p']);
  assert.deepEqual(gallery(blocks[1]), [SHOTS[1].url, SHOTS[2].url, SHOTS[3].url]);
  assert.deepEqual([...placed].sort(), [1, 2, 3]);
  // 없는 번호(0 · 99)는 건너뛴다
  assert.deepEqual(gallery(parseBody('[이미지 0 5 99 6]', SHOTS).blocks[0]), [SHOTS[4].url, SHOTS[5].url]);
  // 12장
  assert.equal(gallery(parseBody('[이미지 1 2 3 4 5 6 7 8 9 10 11 12]', SHOTS).blocks[0]).length, 12);
  // 붙여 쓴 한 장 꼴은 지금처럼 한 장
  assert.deepEqual(kinds(parseBody('[이미지2]', SHOTS).blocks), ['img']);
});

test('문법: 빈 줄 없이 이어진 사진 줄은 한 묶음, 빈 줄로 나누면 따로 · 글 줄이 끼면 끊긴다 · 그림 줄도 함께 묶인다', () => {
  const src = '[이미지 1]\n[이미지 2]\n![설명](https://a.test/x.webp)\n\n[이미지 3]\n[이미지 4 5]\n글 한 줄\n[이미지 6]\n[이미지 7]';
  const { blocks } = parseBody(src, SHOTS);
  assert.deepEqual(kinds(blocks), ['gallery', 'gallery', 'p', 'gallery']);
  assert.deepEqual(gallery(blocks[0]), [SHOTS[0].url, SHOTS[1].url, 'https://a.test/x.webp']);
  assert.deepEqual(gallery(blocks[1]), [SHOTS[2].url, SHOTS[3].url, SHOTS[4].url]);
  assert.deepEqual(gallery(blocks[3]), [SHOTS[5].url, SHOTS[6].url]);
  // 없는 번호 줄은 글자로 남고 묶음을 끊는다(지금과 같음)
  const cut = parseBody('[이미지 1]\n[이미지 99]\n[이미지 2]', SHOTS).blocks;
  assert.deepEqual(kinds(cut), ['img', 'p', 'img']);
});

test('문법: 남은 장이 1장이면 지금과 같은 한 장(img — 블록 모양 그대로, 작은 판 안 씀) · 번호가 모두 없으면 글자', () => {
  assert.deepEqual(parseBody('[이미지 2 77]', SHOTS).blocks, [{ t: 'img', src: SHOTS[1].url, alt: SHOTS[1].alt, width: 1600, height: 1200 }]);
  // 옛 글 한 줄 꼴: 블록 모양이 바뀌지 않는다(크기 칸 없는 그림 줄은 크기 열쇠도 없음)
  assert.deepEqual(parseBody('![가](https://a.test/1.webp)').blocks, [{ t: 'img', src: 'https://a.test/1.webp', alt: '가' }]);
  assert.deepEqual(parseBody('[이미지 77 88]', SHOTS).blocks, [{ t: 'p', c: [{ t: 'text', v: '[이미지 77 88]' }] }]);
});

test('문법: 묶음 안 같은 사진은 한 번만(센터 이야기 그리기) — 다른 묶음에 다시 넣은 것은 그대로', () => {
  const r = postBlocks(story('[이미지 1 1 2]\n[이미지 2]\n\n[이미지 1]'), opts);
  assert.deepEqual(kinds(r.blocks), ['gallery', 'img']);
  assert.deepEqual(gallery(r.blocks[0] as Block), [SHOTS[0].url, SHOTS[1].url]);
  // 같은 사진 두 줄뿐이면 한 장
  assert.deepEqual(kinds(postBlocks(story('[이미지 3]\n[이미지 3]'), opts).blocks), ['img']);
});

// ── 옛 글 호환 ─────────────────────────────────────────

test('옛 글 호환: 공지사항 · 입시정보 · 갈래 없는 글은 이어진 사진 줄도 지금처럼 한 장씩(같은 사진 두 줄도 두 번) — 마크업 그대로', () => {
  const imgs = [shot(1), shot(2)];
  const body = '[이미지 1]\n[이미지 2]\n[이미지 1]';
  const old = [figureHtml({ src: imgs[0].url, alt: imgs[0].alt, width: 1600, height: 1200 }), figureHtml({ src: imgs[1].url, alt: imgs[1].alt, width: 1600, height: 1200 })];
  const want = [old[0], old[1], old[0]].join('\n');
  for (const type of ['notice', 'admission', undefined] as const) {
    assert.equal(postToHtml({ type, template: null, template_data: null, body, images: imgs }, opts).body, want, String(type));
  }
  // 본문 아래 사진 칸도 한 장씩
  const rest = postToHtml({ type: 'notice', template: null, template_data: null, body: '', images: imgs }, opts).gallery;
  assert.equal(rest, old.join('\n'));
  assert.doesNotMatch(rest, /post-bundle|srcset/);
});

test('옛 글 호환: 센터 이야기도 한 줄에 한 장 · 빈 줄로 나눈 사진은 지금 마크업 그대로(묶음 아님)', () => {
  const html = postToHtml(story('[이미지 1]\n\n[이미지 2]'), opts).body;
  assert.equal(html, [SHOTS[0], SHOTS[1]].map((i) => figureHtml({ src: i.url, alt: i.alt, width: 1600, height: 1200 })).join('\n'));
});

// ── 작은 판(thumb) 검사 ─────────────────────────────────

test('작은 판 검사: 같은 폴더 · 같은 uuid · .w800. 일 때만 쓴다(다른 그림이 thumb 로 끼어들지 않게, PR #159 채점 메모)', () => {
  const ok = shot(1);
  assert.equal(checkedThumb(ok), ok.thumb);
  assert.equal(checkedThumb({ ...ok, thumb: `${FOLDER}${uuid(1)}.w800.jpg` }), `${FOLDER}${uuid(1)}.w800.jpg`, '작은 판 확장자는 jpg 도');
  assert.equal(checkedThumb({ ...ok, url: `${FOLDER}${uuid(1)}.jpg` }), ok.thumb, '원본 jpg');
  assert.equal(checkedThumb({ ...ok, thumb: `${FOLDER}${uuid(1).toUpperCase()}.w800.webp` }), `${FOLDER}${uuid(1).toUpperCase()}.w800.webp`, 'uuid 대소문자');
  const bad: [string, string | undefined, string?][] = [
    ['다른 uuid', `${FOLDER}${uuid(2)}.w800.webp`],
    ['다른 폴더', `${FOLDER.replace('songdo', 'cheongna')}${uuid(1)}.w800.webp`],
    ['다른 해 폴더', `${FOLDER.replace('2026', '2025')}${uuid(1)}.w800.webp`],
    ['다른 출처', `https://evil.test/media/songdo/posts/2026/${uuid(1)}.w800.webp`],
    ['w800 아님', `${FOLDER}${uuid(1)}.w400.webp`],
    ['작은 판 표시 없음', `${FOLDER}${uuid(1)}.webp`],
    ['원본 그대로', ok.url],
    ['쿼리 붙음', `${FOLDER}${uuid(1)}.w800.webp?x=1`],
    ['png 작은 판', `${FOLDER}${uuid(1)}.w800.png`],
    ['쉼표(srcset 깨짐)', `${FOLDER.replace('/2026/', '/20,26/')}${uuid(1)}.w800.webp`, `${FOLDER.replace('/2026/', '/20,26/')}${uuid(1)}.webp`],
    ['없음', undefined],
    ['빈 값', ''],
  ];
  for (const [why, thumb, url] of bad) assert.equal(checkedThumb({ url: url ?? ok.url, thumb }), undefined, why);
  // 원본이 uuid 꼴이 아니면(바깥 주소 · 옛 글) 작은 판을 쓰지 않는다
  assert.equal(checkedThumb({ url: 'https://a.test/photo.webp', thumb: `https://a.test/${uuid(1)}.w800.webp` }), undefined);
  assert.equal(checkedThumb({ url: `${FOLDER}x${uuid(1)}.webp`, thumb: `${FOLDER}x${uuid(1)}.w800.webp` }), undefined, 'uuid 앞에 글자');
  // 검사에 떨어지면 묶음에는 원본만(작은 판 · srcset 없음)
  const html = bundleHtml([galleryItem({ ...ok, thumb: `${FOLDER}${uuid(9)}.w800.webp` }), galleryItem(shot(2))]);
  assert.ok(!html.includes(uuid(9)), '검사에 떨어진 작은 판 주소가 마크업에 없다');
  assert.match(html, new RegExp(`<img src="${FOLDER}${uuid(1)}\\.webp" alt=`));
});

test('작은 판: 격자는 작은 판(src) + srcset(작은 판 · 원본 너비) + 칸 모양별 sizes, 크게 보기 링크는 원본 · 크기를 모르면 srcset 없음', () => {
  const html = bundleHtml([galleryItem(shot(1)), galleryItem(shot(2, { width: 1200, height: 1600 }))]);
  assert.ok(
    html.includes(
      `<a class="post-bundle__item post-bundle__item--half" href="${FOLDER}${uuid(1)}.webp" data-lb="" aria-label="사진 1 크게 보기: [가짜] 가린 사진 1">` +
        `<img src="${FOLDER}${uuid(1)}.w800.webp" srcset="${FOLDER}${uuid(1)}.w800.webp 800w, ${FOLDER}${uuid(1)}.webp 1600w" sizes="(min-width: 768px) 404px, calc(56.25vw - 24px)" alt="[가짜] 가린 사진 1" width="1600" height="1200" loading="lazy" decoding="async"></a>`,
    ),
    html,
  );
  // 세로 사진: 작은 판 너비 600w · is-tall
  assert.match(html, /post-bundle__item--half is-tall/);
  assert.match(html, new RegExp(`${uuid(2)}\\.w800\\.webp 600w, \\S+${uuid(2)}\\.webp 1200w`));
  // 크기 모름: src 만 작은 판
  const noSize = bundleHtml([galleryItem(shot(1, { width: undefined, height: undefined })), galleryItem(shot(2))]);
  assert.match(noSize, new RegExp(`<img src="${FOLDER}${uuid(1)}\\.w800\\.webp" alt="[^"]*" loading="lazy" decoding="async"><\/a>`));
  // 칸 모양별 sizes 글자(3분의 1 · 반 · 3장 첫 칸 · 3장 나머지) — 작은 판과 원본 중 고르는 기준(채점 #163 X10)
  const sizesOf = (n: number) => [...bundleHtml(SHOTS.slice(0, n).map(galleryItem)).matchAll(/sizes="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(sizesOf(3), ['(min-width: 768px) 268px, calc(112.5vw - 45px)', '(min-width: 768px) 268px, calc(56.25vw - 24px)', '(min-width: 768px) 268px, calc(56.25vw - 24px)']);
  assert.deepEqual(sizesOf(5), [...Array(2).fill('(min-width: 768px) 404px, calc(56.25vw - 24px)'), ...Array(3).fill('(min-width: 768px) 268px, calc(37.5vw - 18px)')]);
  // 작은 판 없음(옛 글): 원본 그대로
  const none = bundleHtml([galleryItem(shot(1, { thumb: undefined })), galleryItem(shot(2, { thumb: undefined }))]);
  assert.doesNotMatch(none, /srcset|w800/);
  // 모든 묶음 사진은 늦게 받고(lazy) 크기를 적는다(CLS)
  const twelve = bundleHtml(SHOTS.map(galleryItem));
  assert.equal((twelve.match(/loading="lazy"/g) ?? []).length, 12);
  assert.equal((twelve.match(/ width="1600" height="1200"/g) ?? []).length, 12);
});

// ── 칸 모양 ───────────────────────────────────────────

test('칸 모양: 2 반반 · 3 큰 1 + 2 · 4 2×2 · 5장 이상 3칸 줄, 끝 줄이 비지 않게 큰 칸 줄을 위로(나머지 2 → 앞 2장 반, 나머지 1 → 앞 4장 2×2)', () => {
  assert.deepEqual(bundleCells(2), ['half', 'half']);
  assert.deepEqual(bundleCells(3), ['lead', 'pair', 'pair']);
  assert.deepEqual(bundleCells(4), ['half', 'half', 'half', 'half']);
  assert.deepEqual(bundleCells(5), ['half', 'half', 'third', 'third', 'third']);
  assert.deepEqual(bundleCells(6), Array(6).fill('third'));
  assert.deepEqual(bundleCells(7), [...Array(4).fill('half'), ...Array(3).fill('third')]);
  // 6칸 격자에서 줄마다 꽉 찬다(third 2칸 · half 3칸 · 휴대폰 기준 lead 6칸 · pair 3칸)
  const span = { third: 2, half: 3, lead: 6, pair: 3 } as const;
  for (let n = 2; n <= 12; n += 1) {
    const total = bundleCells(n).reduce((s, c) => s + span[c], 0);
    assert.equal(total % 6, 0, `${n}장: 끝 줄이 빈다(${total})`);
  }
});

// ── 센터 이야기 거르기(PR #159) 그대로 ─────────────────────

test('센터 이야기 거르기: 묶음 안의 바깥 그림(사진 칸에 없는 주소)도 그리지 않는다 · 남은 1장은 한 장 · 0장은 묶음째 없음 · 공지는 지금대로', () => {
  const evil = 'https://evil.test/face.webp';
  const mixed = postBlocks(story(`[이미지 1]\n![바깥](${evil})\n[이미지 2]`), opts);
  assert.deepEqual(gallery(mixed.blocks[0] as Block), [SHOTS[0].url, SHOTS[1].url]);
  const one = postBlocks(story(`![바깥](${evil})\n[이미지 3]`), opts);
  assert.deepEqual(one.blocks, [{ t: 'img', src: SHOTS[2].url, alt: SHOTS[2].alt, width: 1600, height: 1200 }]);
  const none = postBlocks(story(`![가](${evil})\n![나](https://evil.test/2.webp)\n\n뒤`), opts);
  assert.deepEqual(kinds(none.blocks), ['p']);
  const html = postToHtml(story(`[이미지 1]\n![바깥](${evil})\n[이미지 2]`), opts).body;
  assert.ok(!html.includes('evil.test'), html);
  // 사진 칸에 있는 주소를 그림 줄로 적은 것은 묶음에 든다(작은 판도)
  const listed = postToHtml(story(`![가](${SHOTS[0].url})\n![나](${SHOTS[1].url})`), opts).body;
  assert.match(listed, /post-bundle/);
  assert.match(listed, new RegExp(`${uuid(1)}\\.w800\\.webp`));
  // 공지는 지금대로(바깥 그림도 그린다 — PR #159 범위 밖)
  const notice = postToHtml({ type: 'notice', template: null, template_data: null, body: `![바깥](${evil})\n[이미지 1]`, images: SHOTS }, opts).body;
  assert.match(notice, /evil\.test/);
});

// ── 본문 아래 사진 칸 ──────────────────────────────────

test('본문 아래 사진 칸: 센터 이야기는 본문에 넣지 않은 사진 2장 이상을 묶음 하나로, 1장은 지금처럼 한 장', () => {
  const r = postToHtml(story('[이미지 1 2]', SHOTS.slice(0, 6)), opts);
  assert.match(r.body, /<div class="post-bundle" role="group" aria-label="사진 2장 묶음">/);
  assert.match(r.gallery, /^<div class="post-bundle" role="group" aria-label="사진 4장 묶음">/);
  assert.equal((r.gallery.match(/data-lb=""/g) ?? []).length, 4);
  const single = postToHtml(story('', SHOTS.slice(0, 1)), opts).gallery;
  assert.equal(single, figureHtml({ src: SHOTS[0].url, alt: SHOTS[0].alt, width: 1600, height: 1200 }));
});

// ── 두 출력 같은 마크업 ────────────────────────────────

/** 시험용 작은 DOM(setAttribute · append · textContent 만) — 직렬화는 브라우저 innerHTML 과 같은 규칙. posts.test.ts 와 같은 모양 */
type FakeNode = { tag: string; attrs: [string, string][]; kids: FakeNode[]; text?: string };
function fakeDoc() {
  const mk = (tag: string): FakeNode & Record<string, unknown> => {
    const node: FakeNode & Record<string, unknown> = { tag, attrs: [], kids: [] };
    const set = (k: string, v: string) => {
      const i = node.attrs.findIndex(([x]) => x === k);
      if (i >= 0) node.attrs[i] = [k, v];
      else node.attrs.push([k, v]);
    };
    node.setAttribute = set;
    node.append = (...c: FakeNode[]) => node.kids.push(...c);
    node.replaceChildren = (...c: FakeNode[]) => (node.kids = c);
    Object.defineProperty(node, 'textContent', { set: (v: string) => (node.kids = [{ tag: '#text', attrs: [], kids: [], text: v }]) });
    Object.defineProperty(node, 'className', { set: (v: string) => set('class', v) });
    for (const k of ['src', 'alt', 'loading', 'decoding']) Object.defineProperty(node, k, { set: (v: string) => set(k, v) });
    for (const k of ['width', 'height']) Object.defineProperty(node, k, { set: (v: number) => set(k, String(v)) });
    return node;
  };
  const doc: Record<string, unknown> = { createTextNode: (text: string) => ({ tag: '#text', attrs: [], kids: [], text }) };
  // renderPost 는 body.ownerDocument 로 그린다
  doc.createElement = (tag: string) => Object.assign(mk(tag), { ownerDocument: doc });
  return doc as unknown as Document;
}
const esc = (s: string, attr = false) => s.replace(attr ? /[&<>"']/g : /[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
function serialize(n: FakeNode): string {
  if (n.tag === '#text') return esc(n.text ?? '');
  const open = `<${n.tag}${n.attrs.map(([k, v]) => ` ${k}="${esc(v, true)}"`).join('')}>`;
  return n.tag === 'img' || n.tag === 'br' ? open : `${open}${n.kids.map(serialize).join('')}</${n.tag}>`;
}

test('두 출력(빌드 HTML · 브라우저 DOM) 같은 마크업 — 2~12장 · 세로 사진 · 작은 판 있음/없음 · 이스케이프 · 본문 아래 칸', () => {
  for (let n = 2; n <= 12; n += 1) {
    const items = SHOTS.slice(0, n).map((s, i) => galleryItem(i % 3 === 1 ? { ...s, width: 900, height: 1200, thumb: i % 2 ? s.thumb : undefined } : s));
    assert.equal(serialize(bundleDom(fakeDoc(), items) as unknown as FakeNode), bundleHtml(items), `${n}장`);
  }
  const tricky = [galleryItem(shot(1, { alt: '[가짜] <b>굵게</b> & "따옴표" \'홑\'' })), galleryItem(shot(2, { alt: '' }))];
  assert.equal(serialize(bundleDom(fakeDoc(), tricky) as unknown as FakeNode), bundleHtml(tricky));
  assert.match(bundleHtml(tricky), /aria-label="사진 2 크게 보기"/, '설명 없는 사진도 링크 이름이 있다');
  // 글 한 건: postToHtml(빌드) = renderPost(대체 주소 · 미리보기)
  const post = story('앞 문단\n\n[이미지 1 2 3]\n\n설명 문단\n\n[이미지 4]\n[이미지 5]\n![바깥](https://evil.test/x.webp)', SHOTS.slice(0, 8));
  const built = postToHtml(post, opts);
  const doc = fakeDoc();
  const body = doc.createElement('div');
  const gal = doc.createElement('div');
  renderPost(body, gal, post, opts);
  const kids = (el: unknown) => (el as FakeNode).kids.map(serialize);
  assert.equal(kids(body).join('\n'), built.body);
  assert.equal(kids(gal).join('\n'), built.gallery);
});

// ── 재작업 1(채점 #163): 범위 · 비슷한 꼴 · 세로 사진 칸 ─────────────────

test('범위: 학습노트 및 우수일기는 저절로 묶지 않는다 — 이어진 줄 · 본문 아래 사진은 한 장씩 + 설명 글자, [이미지 2 3] 한 줄만 묶음', () => {
  const imgs = [shot(1, { width: 900, height: 1200 }), shot(2, { width: 900, height: 1200 }), shot(3), shot(4)];
  const one = (i: PostImage) => figureHtml({ src: i.url, alt: i.alt, width: i.width, height: i.height });
  for (const note of [{ template: 'study_note' as const, category: null }, { template: null, category: '학습노트 및 우수일기' }]) {
    const post = { type: 'story' as const, template_data: null, images: imgs, ...note };
    const joined = postToHtml({ ...post, body: '[이미지 1]\n[이미지 2]' }, opts);
    assert.equal(joined.body, [one(imgs[0]), one(imgs[1])].join('\n'), `${JSON.stringify(note)}: 이어진 줄은 한 장씩`);
    assert.equal(joined.gallery, [one(imgs[2]), one(imgs[3])].join('\n'), '본문 아래 사진도 한 장씩 + 설명 글자');
    const explicit = postToHtml({ ...post, body: '[이미지 1 2]\n[이미지 3]' }, opts).body;
    assert.match(explicit, /^<div class="post-bundle" role="group" aria-label="사진 2장 묶음">/, '직접 쓴 [이미지 1 2] 는 묶음');
    assert.ok(explicit.endsWith(one(imgs[2])), '다음 줄은 따로 한 장');
    // 센터 이야기 거르기(PR #159)는 학습노트에도 그대로
    assert.doesNotMatch(postToHtml({ ...post, body: '![바깥](https://evil.test/a.webp)\n[이미지 1]' }, opts).body, /evil\.test/);
  }
  // 수업 살펴보기 · 이모저모(틀 없음)는 이어진 줄도 묶음
  for (const look of [{ template: 'class_look' as const, category: '수업 살펴보기' }, { template: null, category: '센터 이모저모' }]) {
    assert.match(postToHtml({ type: 'story', template_data: null, images: imgs, body: '[이미지 1]\n[이미지 2]', ...look }, opts).body, /post-bundle/);
  }
});

test('범위: 가짜 학습노트 264 · 271 은 병합 전과 같은 마크업(묶음 없음 · 사진마다 설명 글자)', async () => {
  const { FACTS_POSTS } = await import('../../../verify/fake-data.mjs');
  for (const id of [264, 271]) {
    const p = FACTS_POSTS.find((x: { id: number }) => x.id === id);
    const now = postToHtml(p, opts);
    // 병합 전 그리기 = 묶음 없는 그리기(갈래를 모를 때와 같다 — 본문 아래 사진은 한 장씩 figure)
    const before = postToHtml({ ...p, type: undefined }, opts);
    assert.equal(now.body, before.body, `${id} 본문`);
    assert.equal(now.gallery, before.gallery, `${id} 본문 아래 사진`);
    assert.doesNotMatch(now.body + now.gallery, /post-bundle/);
    assert.equal((now.gallery.match(/<figcaption>/g) ?? []).length, p.images.length, `${id}: 사진마다 설명 글자`);
  }
});

test('비슷한 꼴: [이미지 1, 2] · [이미지 1,2,3] · [이미지 1 2 ] 는 묶음, 해석 못 한 [이미지 …] 줄은 그리지 않음, 없는 번호는 지금처럼 글자', () => {
  const g = (src: string) => gallery(parseBody(src, SHOTS).blocks[0]);
  assert.deepEqual(g('[이미지 1, 2]'), [SHOTS[0].url, SHOTS[1].url]);
  assert.deepEqual(g('[이미지 1,2,3]'), [SHOTS[0].url, SHOTS[1].url, SHOTS[2].url]);
  assert.deepEqual(g('[이미지 1 2 ]'), [SHOTS[0].url, SHOTS[1].url]);
  assert.deepEqual(g('[이미지 3 ,4]'), [SHOTS[2].url, SHOTS[3].url]);
  for (const bad of ['[이미지 1 -2 3]', '[이미지 ]', '[이미지]', '[이미지 1,,2]', '[이미지 가 나]']) {
    const { blocks } = parseBody(`앞 문단\n\n${bad}\n\n뒤 문단`, SHOTS);
    assert.deepEqual(kinds(blocks), ['p', 'p'], `${bad}: 그리지 않음`);
    assert.ok(!postToHtml(story(bad), opts).body.includes('[이미지'), bad);
  }
  // 꼴은 맞고 번호만 없는 줄은 글자로 남긴다(사진을 뺀 뒤 남은 번호를 미리보기에서 보게 — 지금 규칙)
  assert.deepEqual(kinds(parseBody('[이미지 99]', SHOTS).blocks), ['p']);
  assert.deepEqual(kinds(parseBody('[이미지 77, 88]', SHOTS).blocks), ['p']);
  // 줄 안에 섞인 꼴은 글자 그대로(지금과 같음)
  assert.deepEqual(kinds(parseBody('앞 [이미지 1 2] 뒤', SHOTS).blocks), ['p']);
});

test('세로 사진 칸: 5장 이상은 세로 사진을 큰 칸(반 칸)에 먼저 놓고 나머지는 차례대로 · 넘치는 세로 사진은 3분의 1 칸 · 2~4장은 차례 그대로', () => {
  const tall = (n: number) => galleryItem(shot(n, { width: 900, height: 1200 }));
  const wide = (n: number) => galleryItem(shot(n));
  const order = (items: ReturnType<typeof galleryItem>[]) => bundleLayout(items).map(({ item, cell }) => `${item.src.slice(-12, -5)}:${cell}`);
  const id = (n: number) => uuid(n).slice(-7);
  // 5장, 4번 세로 → 첫 큰 칸
  assert.deepEqual(order([wide(1), wide(2), wide(3), tall(4), wide(5)]), [`${id(4)}:half`, `${id(1)}:half`, `${id(2)}:third`, `${id(3)}:third`, `${id(5)}:third`]);
  // 6장(큰 칸 없음): 차례 그대로, 세로는 3분의 1 칸(CSS 가 cover + 위쪽 기준)
  assert.deepEqual(order([wide(1), tall(2), wide(3), wide(4), wide(5), wide(6)]).map((x) => x.split(':')[1]), Array(6).fill('third'));
  assert.equal(order([wide(1), tall(2), wide(3), wide(4), wide(5), wide(6)])[1], `${id(2)}:third`);
  // 7장, 세로 5장 → 큰 칸 4개에 앞 세로 4장, 남은 세로 1장은 3분의 1 칸
  const seven = order([wide(1), tall(2), tall(3), tall(4), tall(5), tall(6), wide(7)]);
  assert.deepEqual(seven.slice(0, 4), [2, 3, 4, 5].map((n) => `${id(n)}:half`));
  assert.deepEqual(seven.slice(4), [`${id(1)}:third`, `${id(6)}:third`, `${id(7)}:third`]);
  // 2~4장은 차례 그대로
  assert.deepEqual(order([wide(1), tall(2)]), [`${id(1)}:half`, `${id(2)}:half`]);
  // 크게 보기 차례 = 칸 차례(링크 이름 "사진 N" 이 칸 차례)
  assert.match(bundleHtml([wide(1), wide(2), wide(3), tall(4), wide(5)]), new RegExp(`href="[^"]*${uuid(4)}\\.webp" data-lb="" aria-label="사진 1 크게 보기`));
});

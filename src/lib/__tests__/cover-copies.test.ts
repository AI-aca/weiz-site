/**
 * 올린 사진 작은 판(src/lib/cover-copies.ts · scripts/build/cover-copies.mjs — 성능 점검 2026-12-23) 시험.
 * 실행: node --test src/lib/__tests__/cover-copies.test.ts
 * 가짜 저장소(로컬 http)가 1600×1200 WebP 를 주고, 작은 판의 폭 · 크기 · srcset · 기록 파일 · dist 옮기기를 본다.
 * 모듈이 없던 코드에서는 첫 시험의 assert 에서 떨어진다(가져오기를 시험 안에서 한다).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

type Mod = typeof import('../cover-copies.ts');
type Build = typeof import('../../../scripts/build/cover-copies.mjs');

async function load<T>(spec: string): Promise<T | null> {
  try {
    return (await import(spec)) as T;
  } catch {
    return null;
  }
}

const UUID = '0b6f6c1e-2a3b-4c5d-8e9f-0123456789ab';
const MEDIA = '/storage/v1/object/public/media/songdo/posts/2026/';

/** 무늬가 있는 그림(단색이면 작은 판이 너무 작아 견주기가 뜻이 없다) */
async function photo(width: number, height: number, format: 'webp' | 'jpeg' = 'webp'): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      raw[i] = (x * 7 + y * 3) % 256;
      raw[i + 1] = (x * y) % 251;
      raw[i + 2] = (x ^ y) % 256;
    }
  const img = sharp(raw, { raw: { width, height, channels: 3 } });
  return format === 'webp' ? img.webp({ quality: 82 }).toBuffer() : img.jpeg({ quality: 90 }).toBuffer();
}

async function world() {
  const big = await photo(1600, 1200);
  const small = await photo(300, 200);
  const tallJpg = await photo(1200, 1600, 'jpeg');
  const mid = await photo(700, 500);
  // 같은 주소 덮어쓰기 시험: swap.webp 가 주는 그림을 바꿀 수 있다
  const swap = { body: big };
  const hits: string[] = [];
  const live = { now: 0, max: 0 };
  const server = http.createServer((req, res) => {
    const p = req.url ?? '';
    hits.push(p);
    // 여러 장(동시에 받는 수 · 시간 상한 시험): 150ms 늦게 준다
    if (p.startsWith(`${MEDIA}many-`)) {
      live.now += 1;
      live.max = Math.max(live.max, live.now);
      setTimeout(() => {
        live.now -= 1;
        res.writeHead(200, { 'content-type': 'image/webp' }).end(mid);
      }, 150);
      return;
    }
    if (p === `${MEDIA}${UUID}.webp`) return void res.writeHead(200, { 'content-type': 'image/webp' }).end(big);
    if (p === `${MEDIA}swap.webp`) return void res.writeHead(200, { 'content-type': 'image/webp' }).end(swap.body);
    if (p === `${MEDIA}tall.jpg`) return void res.writeHead(200, { 'content-type': 'image/jpeg' }).end(tallJpg);
    if (p === `${MEDIA}small.webp`) return void res.writeHead(200, { 'content-type': 'image/webp' }).end(small);
    if (p === `${MEDIA}page.webp`) return void res.writeHead(200, { 'content-type': 'text/html' }).end('<html>');
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  const base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  const dir = await mkdtemp(path.join(tmpdir(), 'weiz-covers-'));
  const opts = { supabaseUrl: base, cacheDir: dir, listFile: path.join(dir, 'used.txt') };
  return {
    big,
    mid,
    swap,
    base,
    hits,
    live,
    dir,
    opts,
    close: async () => {
      server.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test('작은 판 모듈이 있다(src/lib/cover-copies.ts · scripts/build/cover-copies.mjs)', async () => {
  const mod = await load<Mod>('../cover-copies.ts');
  const build = await load<Build>('../../../scripts/build/cover-copies.mjs');
  assert.ok(mod && typeof mod.coverCopies === 'function', 'src/lib/cover-copies.ts coverCopies 가 없다');
  assert.ok(build && typeof build.copyCovers === 'function', 'scripts/build/cover-copies.mjs copyCovers 가 없다');
});

test('1600px 원본 → 원본보다 좁은 폭마다 WebP 작은 판(가로세로 비율 그대로, 원본보다 작음) + srcset 끝은 원본 주소', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod, 'cover-copies.ts 가 없다');
  const w = await world();
  t.after(w.close);
  const url = `${w.base}${MEDIA}${UUID}.webp`;
  const r = await mod.coverCopies(url, w.opts);
  assert.ok(r, '작은 판을 만들지 못했다');
  assert.equal(r.width, 1600);
  assert.equal(r.height, 1200);
  const parts = r.srcset.split(', ');
  assert.deepEqual(
    parts.map((p) => Number(p.split(' ')[1].replace('w', ''))),
    [320, 400, 480, 640, 720, 800, 960, 1280, 1600],
  );
  assert.equal(parts.at(-1), `${url} 1600w`);
  const names = (await readdir(w.dir)).filter((n) => n.endsWith('.webp')).sort();
  assert.equal(names.length, 8);
  for (const p of parts.slice(0, -1)) {
    const [href, wd] = p.split(' ');
    assert.match(href, /^\/_covers\/[0-9a-f]{16}-\d+\.webp$/);
    const file = path.join(w.dir, href.replace('/_covers/', ''));
    const m = await sharp(await readFile(file)).metadata(); // 파일 경로로 열면 Windows 에서 지우기가 막힌다
    assert.equal(m.format, 'webp');
    assert.equal(m.width, Number(wd.replace('w', '')));
    assert.equal(m.height, Math.round((m.width! * 1200) / 1600));
    assert.ok((await stat(file)).size < w.big.length, `${href} 가 원본보다 크다`);
  }
  // 카드 칸(휴대폰 2배)에 고르는 640px 판은 원본의 절반 아래
  const f640 = path.join(w.dir, names.find((n) => n.endsWith('-640.webp'))!);
  assert.ok((await stat(f640)).size * 2 < w.big.length, '640px 판이 원본의 절반보다 크다');
  // 기록 파일에 만든 이름이 적힌다(빌드 끝에 dist 로 옮길 목록)
  const listed = (await readFile(w.opts.listFile, 'utf8')).trim().split('\n').sort();
  assert.deepEqual(listed, names);
});

test('같은 주소는 한 번만 받는다 · 세로 JPEG 은 세로 비율 그대로 WebP', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod, 'cover-copies.ts 가 없다');
  const w = await world();
  t.after(w.close);
  const url = `${w.base}${MEDIA}tall.jpg`;
  const [a, b] = await Promise.all([mod.coverCopies(url, w.opts), mod.coverCopies(url, w.opts)]);
  assert.ok(a && b);
  assert.equal(a.srcset, b.srcset);
  assert.equal(w.hits.filter((h) => h.endsWith('tall.jpg')).length, 1);
  assert.deepEqual(
    a.srcset.split(', ').map((p) => p.split(' ')[1]),
    ['320w', '400w', '480w', '640w', '720w', '800w', '960w', '1200w'],
  );
  const first = path.join(w.dir, a.srcset.split(' ')[0].replace('/_covers/', ''));
  const m = await sharp(await readFile(first)).metadata();
  assert.equal(m.format, 'webp');
  assert.deepEqual([m.width, m.height], [320, 427]);
});

test('받지 않는 주소 · 실패는 null(쪽은 원본 주소로 그린다)', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod, 'cover-copies.ts 가 없다');
  const w = await world();
  t.after(w.close);
  const none = [
    null,
    '',
    `https://other.example${MEDIA}${UUID}.webp`, // 다른 출처
    `${w.base}/storage/v1/object/public/other/${UUID}.webp`, // media 칸 밖
    `${w.base}${MEDIA}${UUID}.svg`, // 그림 판 아님
    `${w.base}${MEDIA}${UUID}.webp?x=1`, // 쿼리
    `${w.base}${MEDIA}a,b.webp`, // srcset 을 깨는 쉼표
    `${w.base}${MEDIA}missing.webp`, // 404
    `${w.base}${MEDIA}page.webp`, // 그림이 아닌 응답
    `${w.base}${MEDIA}small.webp`, // 가장 작은 폭보다 좁은 원본
  ];
  for (const u of none) assert.equal(await mod.coverCopies(u, w.opts), null, String(u));
  assert.equal(await mod.coverCopies(`${w.base}${MEDIA}${UUID}.webp`, { ...w.opts, supabaseUrl: undefined }), null);
  // node --test 에서는 빌드(PROD)가 아니므로 컴포넌트용 함수는 null
  assert.equal(await mod.coverSrcset(`${w.base}${MEDIA}${UUID}.webp`), null);
});

test('빌드 끝: 기록된 작은 판만 dist/_covers/ 로 옮기고, 기록에 있는데 파일이 없으면 멈춘다', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  const build = await load<Build>('../../../scripts/build/cover-copies.mjs');
  assert.ok(mod && build, '모듈이 없다');
  const w = await world();
  t.after(w.close);
  const dist = await mkdtemp(path.join(tmpdir(), 'weiz-covers-dist-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  assert.equal(await build.copyCovers(dist, w.dir), 0);
  const r = await mod.coverCopies(`${w.base}${MEDIA}${UUID}.webp`, w.opts);
  assert.ok(r);
  assert.equal(await build.copyCovers(dist, w.dir), 8);
  const copied = (await readdir(path.join(dist, '_covers'))).sort();
  assert.deepEqual(
    copied,
    r.srcset
      .split(', ')
      .slice(0, -1)
      .map((p) => p.split(' ')[0].replace('/_covers/', ''))
      .sort(),
  );
  await rm(path.join(w.dir, copied[0]));
  await assert.rejects(() => build.copyCovers(dist, w.dir), /작은 판 파일이 없습니다/);
});

test('공유 그림: WebP 대표 이미지는 가장 큰 판의 JPG(비율 그대로 · 크기 = 파일 · dist 로 옮김), JPG 는 원본 주소, 못 만들면 null', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  const build = await load<Build>('../../../scripts/build/cover-copies.mjs');
  assert.ok(mod && build && typeof mod.shareImage === 'function', 'shareImage 가 없다 — og:image 가 WebP 그대로 나간다');
  const w = await world();
  t.after(w.close);
  const dist = await mkdtemp(path.join(tmpdir(), 'weiz-covers-dist-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  const url = `${w.base}${MEDIA}${UUID}.webp`;
  const r = await mod.shareImage(url, w.opts);
  assert.match(r?.image ?? '', /^\/_covers\/[0-9a-f]{16}-1280\.jpg$/);
  assert.deepEqual([r!.imageWidth, r!.imageHeight], [1280, 960]);
  await build.copyCovers(dist, w.dir);
  const m = await sharp(await readFile(path.join(dist, r!.image))).metadata();
  assert.deepEqual([m.format, m.width, m.height], ['jpeg', 1280, 960]);
  assert.equal(m.exif, undefined, '사진 정보(위치 등)가 남음');
  // 화면에 쓰는 판은 그대로 WebP 이고 공유 그림이 섞이지 않는다
  assert.ok(!(await mod.coverCopies(url, w.opts))!.srcset.includes('.jpg'));
  // 같은 주소에 가린 사진을 덮어쓰면 다음 빌드는 새 이름
  const swapUrl = `${w.base}${MEDIA}swap.webp`;
  const before = await mod.shareImage(swapUrl, w.opts);
  w.swap.body = w.mid;
  const after = await mod.shareImage(swapUrl, { ...w.opts, listFile: path.join(w.dir, 'used-2.txt') });
  assert.ok(before && after && before.image !== after.image, '덮어쓴 뒤에도 옛 공유 그림');
  // JPG 는 원본 그대로 + 크기
  const tall = await mod.shareImage(`${w.base}${MEDIA}tall.jpg`, w.opts);
  assert.equal(tall?.image, `${w.base}${MEDIA}tall.jpg`);
  assert.ok(tall!.imageHeight! > tall!.imageWidth!);
  // 못 받음 · 그림 아님 · 저장소 밖 WebP → 센터 판(null). 저장소 밖의 다른 형식은 주소 그대로
  for (const u of [`${w.base}${MEDIA}none.webp`, `${w.base}${MEDIA}page.webp`, 'https://other.example/a.webp', null]) assert.equal(await mod.shareImage(u, w.opts), null, String(u));
  assert.deepEqual(await mod.shareImage('https://other.example/a.png', w.opts), { image: 'https://other.example/a.png' });
});

test('빌드 사이 캐시: 원본은 빌드마다 다시 받고, 받은 바이트가 같으면 줄인 판을 다시 써 같은 srcset · 기록, 판 파일이 없어지면 다시 만든다', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod, 'cover-copies.ts 가 없다');
  const w = await world();
  t.after(w.close);
  const url = `${w.base}${MEDIA}${UUID}.webp`;
  const first = await mod.coverCopies(url, w.opts);
  assert.ok(first);
  const got = () => w.hits.filter((h) => h.endsWith(`${UUID}.webp`)).length;
  assert.equal(got(), 1);
  // 다음 빌드(기록 파일이 새것)
  const next = { ...w.opts, listFile: path.join(w.dir, 'used-2.txt') };
  const second = await mod.coverCopies(url, next);
  assert.deepEqual(second, first);
  assert.equal(got(), 2, '다음 빌드에서 원본을 다시 받아 바이트를 견줘야 한다');
  assert.equal((await readFile(next.listFile, 'utf8')).trim().split('\n').length, 8, '캐시에서 쓴 판도 이번 빌드 기록에 적는다');
  const st = JSON.parse(await readFile(path.join(w.dir, 'stats.json'), 'utf8'));
  assert.equal(st.cached, 1);
  assert.equal(st.made, 1);
  // 판 하나가 지워지면 기록을 믿지 않고 다시 만든다
  const name = first.srcset.split(' ')[0].replace('/_covers/', '');
  await rm(path.join(w.dir, name));
  const third = await mod.coverCopies(url, { ...w.opts, listFile: path.join(w.dir, 'used-3.txt') });
  assert.deepEqual(third, first);
  assert.ok(existsSync(path.join(w.dir, name)), '지운 판을 다시 만들지 않았다');
  assert.equal(JSON.parse(await readFile(path.join(w.dir, 'stats.json'), 'utf8')).made, 2);
});

test('만드는 폭이 바뀌면 지난 빌드의 기록을 쓰지 않고 새 폭까지 만든다(PR 392 채점 2 — 800px 판을 더해도 캐시가 있으면 나오지 않았다)', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod, 'cover-copies.ts 가 없다');
  const w = await world();
  t.after(w.close);
  const url = `${w.base}${MEDIA}${UUID}.webp`;
  const first = await mod.coverCopies(url, w.opts);
  assert.ok(first);
  // 폭 두 가지만 만들던 때의 기록으로 되돌린다
  const hash = /_covers\/([0-9a-f]{16})-/.exec(first.srcset)![1];
  const file = `h-${hash}.json`;
  const rec = JSON.parse(await readFile(path.join(w.dir, file), 'utf8'));
  await writeFile(path.join(w.dir, file), JSON.stringify({ ...rec, widths: [320, 960] }));
  const second = await mod.coverCopies(url, { ...w.opts, listFile: path.join(w.dir, 'used-2.txt') });
  assert.equal(second?.srcset, first.srcset, '옛 기록의 폭만 나왔다');
});

test('같은 주소에 다른 그림을 덮어쓰면(예: 얼굴을 가린 그림) 다음 빌드는 새 그림의 판만 쓴다 — 옛 판(가리기 전)을 공개하지 않는다(PR 327 채점 D1)', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod, 'cover-copies.ts 가 없다');
  const w = await world();
  t.after(w.close);
  const url = `${w.base}${MEDIA}swap.webp`;
  const before = await mod.coverCopies(url, w.opts);
  assert.ok(before);
  // 같은 주소를 다른 그림으로 덮어씀 → 다음 빌드
  w.swap.body = w.mid;
  const next = { ...w.opts, listFile: path.join(w.dir, 'used-2.txt') };
  const after = await mod.coverCopies(url, next);
  assert.ok(after, '덮어쓴 그림의 판을 만들지 못했다');
  const names = (s: string) => s.split(', ').filter((p) => p.startsWith('/_covers/')).map((p) => p.split(' ')[0]);
  const old = new Set(names(before.srcset));
  assert.deepEqual(names(after.srcset).filter((n) => old.has(n)), [], `덮어쓴 뒤에도 옛 그림의 판을 쓴다: ${after.srcset}`);
  assert.equal(after.width, 700, '원본 폭도 새 그림 것');
  const listed = (await readFile(next.listFile, 'utf8')).trim().split('\n');
  assert.deepEqual(listed.filter((n) => old.has(`/_covers/${n}`)), [], '옛 판이 이번 빌드 기록(dist/_covers/ 로 옮길 목록)에 있다');
});

test('동시에 받고 줄이는 수는 4개까지 · 시간 상한을 넘기면 남은 주소는 원본만(null, 건너뜀 셈)', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod, 'cover-copies.ts 가 없다');
  const w = await world();
  t.after(w.close);
  const urls = Array.from({ length: 10 }, (_, i) => `${w.base}${MEDIA}many-${i}.webp`);
  const all = await Promise.all(urls.map((u) => mod.coverCopies(u, w.opts)));
  assert.ok(all.every(Boolean), `못 만든 주소: ${all.map((x, i) => (x ? "" : i)).join(" ")} ${await readFile(path.join(w.dir, "stats.json"), "utf8").catch(() => "")}`);
  assert.ok(w.live.max <= 4, `동시에 ${w.live.max}개를 받았다`);
  assert.ok(w.live.max >= 2, '하나씩만 받았다(병렬 없음)');
  // 시간 상한 0: 첫 일이 시작한 뒤 주소는 건너뛴다(캐시가 있어도 받아 바이트를 봐야 쓸 수 있으므로 같이 건너뜀)
  const budget = { ...w.opts, listFile: path.join(w.dir, 'b.txt'), cacheDir: path.join(w.dir, 'b'), budgetMs: 0 };
  const a = await mod.coverCopies(`${w.base}${MEDIA}${UUID}.webp`, budget);
  assert.ok(a, '첫 주소는 만든다');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(await mod.coverCopies(`${w.base}${MEDIA}tall.jpg`, budget), null, '상한을 넘긴 뒤 새 주소');
  assert.equal(w.hits.filter((h) => h.endsWith('tall.jpg')).length, 0, '건너뛴 주소를 받았다');
  const st = JSON.parse(await readFile(path.join(budget.cacheDir, 'stats.json'), 'utf8'));
  assert.equal(st.skipped, 1);
  const again = await mod.coverCopies(`${w.base}${MEDIA}${UUID}.webp`, { ...budget, listFile: path.join(w.dir, 'b2.txt') });
  assert.equal(again, null, '상한을 넘긴 뒤에는 캐시가 있는 주소도 원본만');
});

test('흰 사진 판정(white): 새하얀 그림만 참, 판정 전의 옛 기록은 다시 잰다', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod, 'cover-copies.ts 가 없다');
  const w = await world();
  t.after(w.close);
  assert.equal((await mod.coverCopies(`${w.base}${MEDIA}${UUID}.webp`, w.opts))!.white, false);
  w.swap.body = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#ffffff' } }).webp().toBuffer();
  const url = `${w.base}${MEDIA}swap.webp`;
  assert.equal((await mod.coverCopies(url, w.opts))!.white, true);
  // white 칸이 없는 지난 기록
  for (const f of (await readdir(w.dir)).filter((n) => /^h-.*\.json$/.test(n))) {
    const { white, ...old } = JSON.parse(await readFile(path.join(w.dir, f), 'utf8'));
    assert.equal(typeof white, 'boolean');
    await writeFile(path.join(w.dir, f), JSON.stringify(old));
  }
  assert.equal((await mod.coverCopies(url, { ...w.opts, listFile: path.join(w.dir, 'used-2.txt') }))!.white, true, '옛 기록을 그대로 믿었다');
});

test('본문 그림 srcset: 대표 이미지와 같은 주소의 <img>(srcset 없는 것)에만 작은 판 srcset · sizes', async () => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod && typeof mod.withBodySrcset === 'function', 'withBodySrcset 가 없다');
  const u = 'https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/id21.jpg';
  const set = `/_covers/0123456789abcdef-320.webp 320w, ${u} 1248w`;
  const html = [
    `<figure class="post-figure"><img src="${u}" alt="교구장" width="1248" height="832" loading="lazy" decoding="async"></figure>`,
    `<img src="${u}" srcset="/x 1w">`,
    `<img src="${u}.w800.webp" alt="">`,
    `<p>${u}</p>`,
  ].join('');
  const out = mod.withBodySrcset(html, u, set);
  assert.equal(
    out,
    [
      `<figure class="post-figure"><img src="${u}" srcset="${set}" sizes="(min-width: 768px) 720px, calc(100vw - 40px)" alt="교구장" width="1248" height="832" loading="lazy" decoding="async"></figure>`,
      `<img src="${u}" srcset="/x 1w">`,
      `<img src="${u}.w800.webp" alt="">`,
      `<p>${u}</p>`,
    ].join(''),
  );
  assert.equal(mod.withBodySrcset(html, u, 'a" onerror="x 1w'), html, '따옴표가 든 값은 넣지 않는다');
  assert.equal(mod.withBodySrcset('', u, set), '');
});

test('본문 사진 작은 판(휴대폰 속도 점검 2026-12-25): 한 장 사진 · 작은 판 없는 옛 묶음 · .w800. 하나뿐인 묶음 모두 칸 폭에 맞는 판, src 는 그대로 · 다른 주소는 그대로', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod && typeof mod.bodySrcset === 'function', 'bodySrcset 가 없다 — 본문 사진이 칸 크기와 상관없이 원본(1600px)이나 800px 판을 받는다');
  const { bundleHtml, figureHtml } = await import('../post-body.ts');
  const w = await world();
  t.after(w.close);
  const u = `${w.base}${MEDIA}${UUID}.webp`;
  const item = { src: u, alt: '[가짜] 사진 "하나"', width: 1600, height: 1200 };
  const thumb = `${w.base}${MEDIA}${UUID}.w800.webp`;
  const other = figureHtml({ src: 'https://other.example/a.webp', alt: '' });
  const html = figureHtml(item) + bundleHtml([item, item]) + bundleHtml(Array.from({ length: 6 }, () => ({ ...item, thumb }))) + other;
  const out = await mod.bodySrcset(html, w.opts);
  const tags = out.match(/<img\b[^>]*>/g) ?? [];
  assert.equal(tags.length, 10);
  const attr = (tag: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1];
  for (const tag of tags.slice(0, 9)) {
    assert.match(attr(tag, 'srcset') ?? '', /^\/_covers\/[0-9a-f]{16}-320\.webp 320w, .* 1600w$/);
    assert.equal(tag.match(/ srcset=/g)?.length, 1, 'srcset 이 두 번');
    assert.equal(tag.match(/ sizes=/g)?.length, 1, 'sizes 가 두 번');
    assert.ok(tag.includes('loading="lazy" decoding="async"') && tag.includes('width="1600" height="1200"'), tag);
  }
  assert.equal(attr(tags[0], 'sizes'), '(min-width: 768px) 720px, calc(100vw - 40px)');
  assert.equal(attr(tags[1], 'sizes'), '(min-width: 768px) 404px, calc(56.25vw - 24px)');
  assert.equal(attr(tags[3], 'sizes'), '(min-width: 768px) 268px, calc(37.5vw - 18px)');
  assert.equal(attr(tags[0], 'src'), u);
  assert.equal(attr(tags[3], 'src'), thumb, '작은 판을 못 받으면 되돌아갈 주소');
  assert.ok(out.endsWith(other), '저장소 밖 사진은 그대로');
  // 태그 밖(링크 · 설명 글)은 한 글자도 바뀌지 않는다
  const bare = (s: string) => s.replace(/<img\b[^>]*>/g, '<img>');
  assert.equal(bare(out), bare(html));
  assert.equal(w.hits.filter((h) => h.endsWith(`${UUID}.webp`)).length, 1, '같은 사진은 한 번만 받는다');
});

test('대표 이미지가 있는 글은 본문 첫 사진 한 장만 기다리지 않는다(firstPhotoSoon) — 나머지와 사진 없는 글은 그대로(PR 427 채점)', async () => {
  const mod = await import('../cover-copies.ts');
  assert.equal(typeof mod.firstPhotoSoon, 'function', 'firstPhotoSoon 이 없다');
  const img = (n: number) => `<img src="/${n}.webp" alt="" loading="lazy" decoding="async">`;
  assert.equal(mod.firstPhotoSoon(`<p>글</p>${img(1)}${img(2)}`), `<p>글</p>${img(1).replace('loading="lazy"', 'loading="lazy" data-soon')}${img(2)}`);
  assert.equal(mod.firstPhotoSoon('<p>글만</p>'), '<p>글만</p>');
});

test('본문 첫 사진만 바로 · 먼저 받는다(firstPhotoFirst): 앞에 글이 길면 그대로, 나머지는 lazy(PR 392 채점 — 사진 많은 글의 첫 화면)', async () => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod && typeof mod.firstPhotoFirst === 'function', 'firstPhotoFirst 가 없다');
  const { figureHtml } = await import('../post-body.ts');
  const body = `<p>[가짜] 도입</p>${figureHtml({ src: 'https://a.test/1.webp', alt: '' })}${figureHtml({ src: 'https://a.test/2.webp', alt: '' })}`;
  const tags = mod.firstPhotoFirst(body).match(/<img\b[^>]*>/g) ?? [];
  assert.deepEqual(tags.map((t) => [/ loading="lazy"/.test(t), / fetchpriority="high"/.test(t)]), [[false, true], [true, false]]);
  const long = `<p>${'가'.repeat(400)}</p>${body}`;
  assert.equal(mod.firstPhotoFirst(long), long);
  assert.equal(mod.firstPhotoFirst('<p>글만</p>'), '<p>글만</p>');
});

test('본문 사진의 시간 상한: 넘으면 태그 그대로 두고, 본문에 쓴 시간은 대표 이미지의 상한에서 뺀다(카드 그림이 밀려나지 않게)', async (t) => {
  const mod = await load<Mod>('../cover-copies.ts');
  assert.ok(mod && typeof mod.bodySrcset === 'function', 'bodySrcset 가 없다');
  const w = await world();
  t.after(w.close);
  const img = (n: number) => `<img src="${w.base}${MEDIA}many-${n}.webp" alt="">`;
  const o = { ...w.opts, budgetMs: 120 };
  // 본문 한 장(150ms 늦게 옴)만으로 대표 이미지 상한 120ms 를 넘지만, 본문에 쓴 시간은 빼므로 다음 대표 이미지를 만든다
  assert.match(await mod.bodySrcset(img(1), o, 100), / srcset="\/_covers\//);
  assert.ok(await mod.coverCopies(`${w.base}${MEDIA}many-2.webp`, o), '본문 사진 때문에 대표 이미지의 작은 판이 밀려났다');
  // 본문 상한 100ms 를 이미 썼다
  assert.equal(await mod.bodySrcset(img(3), o, 100), img(3));
  assert.equal(w.hits.filter((h) => h.endsWith('many-3.webp')).length, 0);
});

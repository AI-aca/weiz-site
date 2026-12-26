/**
 * 공개 준비 검사(2026-12-25): 빌드 결과의 방문자 쪽 전부에서 검색 · 공유 정보가 사이트 주소 하나(PUBLIC_SITE_URL)로 만들어졌는지.
 * site-url.mjs --dist(배포 전)와 launch-build.mjs(가짜 자료로 정식 · 테스트 주소를 각각 빌드해 보는 CI 단계)가 부른다. 도메인 · DB 를 읽지 않는다.
 *
 * 쪽마다(dist/admin/ 밖의 HTML):
 *   - 제목 · 설명이 있고 [… 확정 필요] 같은 자리표시가 아니다. og:title · og:description 은 그 값과 같다(글 대체 주소 …/view/ 도 — 막 올린 글을 공유하면 이 주소다)
 *   - 고정 쪽의 제목은 40자 · 설명은 110자까지(검색 · 카카오톡에서 잘리지 않게 — 2026-12-26 가장 긴 것이 32자 · 100자), 대괄호 글자나 "샘플" · "가짜" · 빈 값 글자(undefined)가 없다
 *   - 우리 그림(/og/)이면 og:image:width · height 가 파일의 실제 크기이고 1200×630 이다. 글의 대표 사진은 둘 다 있거나 둘 다 없다
 *   - 404.html 은 robots noindex
 *   - 센터 첫 화면 설명의 "(시 구 길)" 이 그 쪽 구조 정보의 주소와 다르면 알림(관리자가 주소를 고쳤을 때 — 설명은 코드에 적힌 글)
 *   - og:image 는 절대 주소. 우리 사이트 그림이면 /og/ 의 판(사람 없는 정물 + 이름, scripts/og.mjs)이고 dist 에 파일이 있다. 센터 쪽은 그 센터 판이다
 *     글 · 일정 쪽은 대표 이미지의 JPG 판(/_covers/{해시}-{폭}.jpg)도 되고 적은 크기가 파일과 같다. WebP 는 어느 쪽도 안 된다(카카오톡 등에서 안 뜰 수 있음)
 *     다른 주소의 그림은 글 · 일정 쪽의 대표 이미지(Storage)만 — 고정 쪽은 우리 주소만 받고, 글 쪽도 테스트 주소(*.pages.dev · *.github.io)의 그림은 막는다
 *   - 센터 쪽은 제목에 센터 이름이 있다. 일정 쪽(/events/{id}/)은 제목에 센터 이름, 통합 일정이면 설명이 "통합" 으로 시작한다
 *   - 구조 정보(JSON-LD)의 url · @id · mainEntityOfPage 가 사이트 주소이고, 자리표시 · 관리자 주소가 없다
 *   - 관리자 주소로 가는 링크는 바닥의 "관리자" 하나뿐이다(원장님 승인 2026-12-17 — Footer.astro .site-footer__admin)
 *   - 대체 주소(…/view/ · …/notices/event/)는 robots noindex 가 있다(빈 틀이 검색에 잡히지 않게)
 * 검색에 넣는 쪽(대체 주소 · 404 가 아닌 쪽):
 *   - canonical = og:url, 우리 주소, 그 주소의 쪽이 있고 그 쪽의 canonical 도 자기 자신
 *   - 자기 주소가 canonical 인 쪽 = sitemap.xml 의 주소(빠진 것도 남는 것도 없음). 글 · 일정이 0건인 목록은 sitemap 에 없어야 한다
 *   - 고정 쪽(글 · 일정이 아닌 쪽)끼리 제목 · 설명이 겹치지 않는다. 글 · 일정은 원장님이 같은 제목을 쓸 수 있어 겹침으로 배포를 막지 않되,
 *     글 설명이 대체 주소의 설명("송도센터 센터 이야기")과 같으면 실패(본문 없는 글들이 모두 같은 설명이 된다)
 * 원장님이 쓴 글 · 일정의 글자(본문 링크 · 대괄호 글자)로는 배포를 막지 않는다 — 본문에 임시 주소 · 관리자 주소가 있으면 알림(warn)만 한다.
 * 파일 전부: RSS 링크는 우리 주소, 방문자 파일에 다른 테스트 · 임시 주소(*.pages.dev · *.github.io)가 없다.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isEmptyList } from '../../src/components/seo/sitemap.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TITLE_MAX = 40;
const DESC_MAX = 110;
/** 고정 쪽의 제목 · 설명에 있으면 안 되는 글자(시험용 말 · 자리표시 · 빈 값) */
const DRAFT_WORD = /\[[^\]]*\]|샘플|가짜|예시 문구|\b(?:undefined|null|NaN|TODO)\b|lorem ipsum/i;
const PANEL = '1200x630';
/** 글 대표 이미지의 JPG 판(src/lib/cover-copies.ts shareImage) */
const SHARE_COPY = /^_covers\/[0-9a-f]{16}-\d+\.jpg$/;
const PLACEHOLDER = /\[[^\]]*(?:확정|필요|미정|자리표시)[^\]]*\]/;
/** 글 · 일정 쪽(원장님이 쓰는 제목 · 설명) */
export const CONTENT_PAGE = /^(?:[a-z]+\/)?(?:stories|notices|admission|events)\/(?:event\/)?[0-9a-f][0-9a-f-]*\/$/;
const FALLBACK_PAGE = /(^|\/)view\/$|(^|\/)notices\/event\/$/;
/** 테스트 · 임시 주소 */
const TEMP_URL = /https?:\/\/([a-z0-9.-]+\.(?:pages\.dev|github\.io))\b/i;

const decode = (s) => s.replace(/&(?:amp|#38);/g, '&').replace(/&(?:quot|#34);/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], decode(m[2])]));

/** JPEG 의 크기("1200x630"), 읽지 못하면 "?" — 배포 검사가 설치한 꾸러미 없이도 돌게 SOF 머리만 읽는다 */
export function jpegSize(buf) {
  if (buf.length < 4 || buf.readUInt16BE(0) !== 0xffd8) return '?';
  for (let i = 2; i + 9 < buf.length && buf[i] === 0xff; i += 2 + buf.readUInt16BE(i + 2)) {
    // SOF0~15 가운데 DHT(c4) · JPG(c8) · DAC(cc) 는 크기 머리가 아니다
    if (buf[i + 1] >= 0xc0 && buf[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(buf[i + 1])) return `${buf.readUInt16BE(i + 7)}x${buf.readUInt16BE(i + 5)}`;
  }
  return '?';
}

/** 쪽 하나의 머리 정보 */
export function readHead(html) {
  const head = html.slice(0, html.indexOf('</head>') + 1 || undefined);
  const meta = {};
  for (const m of head.matchAll(/<meta\b(?:[^>"]|"[^"]*")*>/g)) {
    const a = attrs(m[0]);
    const key = a.name ?? a.property;
    if (key) meta[key] ??= a.content ?? '';
  }
  const title = /<title>([^<]*)<\/title>/.exec(head)?.[1];
  const canonical = [...head.matchAll(/<link\b(?:[^>"]|"[^"]*")*>/g)].map((m) => attrs(m[0])).find((a) => a.rel === 'canonical')?.href ?? null;
  const ld = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  return { title: title === undefined ? '' : decode(title), meta, canonical, ld };
}

/** JSON-LD 안의 [열쇠, 글자] 전부 */
function* strings(node, key = '') {
  if (typeof node === 'string') yield [key, node];
  else if (Array.isArray(node)) for (const n of node) yield* strings(n, key);
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) yield* strings(v, k);
}

/**
 * @param {string} distDir
 * @param {string} origin https://도메인
 * @param {(message: string) => void} [warn] 막지 않고 알릴 것(글 본문의 링크)
 * @returns {Promise<string[]>} 오류 목록
 */
export async function checkSeoPages(distDir, origin, warn = () => undefined) {
  const errors = [];
  const files = (await readdir(distDir, { recursive: true, withFileTypes: true }))
    .filter((e) => e.isFile())
    .map((e) => path.relative(distDir, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .filter((f) => !f.startsWith('admin/'));
  const has = new Set(files);
  /** 우리 주소 → dist 안 파일 이름. 우리 주소가 아니면 null */
  const local = (url) => {
    if (!url.startsWith(`${origin}/`)) return null;
    const p = decodeURIComponent(new URL(url).pathname).slice(1);
    return p === '' || p.endsWith('/') ? `${p}index.html` : p;
  };

  const ourHost = new URL(origin).host;
  const pages = new Map();
  for (const f of files) {
    const content = CONTENT_PAGE.test(f.replace(/index\.html$/, ''));
    const report = content ? warn : (message) => errors.push(message);
    if (!/\.(html|js|css|json|xml|txt|webmanifest)$/.test(f)) continue;
    const text = await readFile(path.join(distDir, f), 'utf8');
    for (const m of text.matchAll(new RegExp(TEMP_URL, 'gi'))) {
      if (m[1].toLowerCase() !== ourHost) report(`${f}: 다른 임시 주소가 적혀 있습니다(${m[0]}).`);
    }
    if (/(^|\/)rss\.xml$/.test(f)) {
      const wrong = [...text.matchAll(/<link>([^<]*)<\/link>/g)].map((m) => m[1]).filter((l) => !l.startsWith(`${origin}/`));
      if (wrong.length) errors.push(`${f}: 링크가 ${origin} 주소가 아닙니다(${wrong[0]}).`);
    }
    if (f.endsWith('.html')) {
      pages.set(f, { ...readHead(text), emptyList: isEmptyList(text) });
      for (const m of text.matchAll(/<a\b(?:[^>"]|"[^"]*")*>/g)) {
        const a = attrs(m[0]);
        // 주소 없는 링크(감춘 것도 검색 점수를 깎는다). 틀(template)과, 브라우저가 일정을 읽어 채우는 센터 알약(data-owner)은 뺀다
        if (!a.href && !/\sdata-owner\b/.test(m[0]) && !/<template\b(?:(?!<\/template>)[\s\S])*$/.test(text.slice(0, m.index))) report(`${f}: 주소(href) 없는 링크가 있습니다(${m[0].slice(0, 80)}).`);
        if (/^(?:https?:\/\/[^/]+)?\/admin(?:\/|$)/.test(a.href ?? '') && !(a.class ?? '').split(' ').includes('site-footer__admin')) report(`${f}: 관리자 주소로 가는 링크가 있습니다(${a.href}).`);
      }
    }
  }

  // 센터 이름은 센터 첫 화면 제목에서 읽는다(DB 에서 이름을 바꿔도 맞게)
  const centers = [];
  for (const { id, name } of JSON.parse(await readFile(path.join(ROOT, 'src/data/centers.fallback.json'), 'utf8'))) {
    const home = pages.get(`${id}/index.html`);
    if (home) centers.push({ id, name: /^(.+?) 수학·과학 학원 \|/.exec(home.title)?.[1] ?? name });
  }

  /** 우리 그림의 실제 크기("1200x630"), 읽지 못하면 "?" */
  const sizes = new Map();
  const sizeOf = async (file) => {
    if (!sizes.has(file)) sizes.set(file, jpegSize(await readFile(path.join(distDir, file))));
    return sizes.get(file);
  };

  const ownPages = [];
  const seen = { 제목: new Map(), 설명: new Map() };
  const fallbackDescriptions = new Set([...pages].filter(([f]) => FALLBACK_PAGE.test(f.replace(/index\.html$/, ''))).map(([, h]) => h.meta.description));
  for (const [f, h] of pages) {
    const page = f.replace(/index\.html$/, '');
    const bad = (message) => errors.push(`/${page}: ${message}`);
    const { title, meta, canonical, ld } = h;
    const desc = meta.description ?? '';
    if (!title.trim() || !desc.trim()) bad('제목이나 설명이 비었습니다.');
    const written = CONTENT_PAGE.test(page);
    if (!written && PLACEHOLDER.test(title) || !written && PLACEHOLDER.test(desc)) bad(`제목이나 설명이 자리표시입니다(${PLACEHOLDER.exec(`${title} ${desc}`)?.[0]}).`);
    if (!written && !PLACEHOLDER.test(`${title} ${desc}`) && DRAFT_WORD.test(`${title} ${desc}`)) bad(`제목이나 설명에 시험용 글자가 있습니다(${DRAFT_WORD.exec(`${title} ${desc}`)?.[0]}).`);
    if (!written && [...title].length > TITLE_MAX) bad(`제목이 깁니다(${[...title].length}자, ${TITLE_MAX}자까지).`);
    if (!written && [...desc].length > DESC_MAX) bad(`설명이 깁니다(${[...desc].length}자, ${DESC_MAX}자까지).`);
    if (meta['og:title'] !== title || meta['og:description'] !== desc) bad('공유 미리보기의 제목 · 설명(og:title · og:description)이 없거나 쪽과 다릅니다.');

    const image = meta['og:image'] ?? '';
    const center = centers.find((c) => page.startsWith(`${c.id}/`));
    const imageFile = local(image);
    const said = `${meta['og:image:width'] ?? ''}x${meta['og:image:height'] ?? ''}`;
    if (imageFile === null && !/^(?:x|[1-9]\d*x[1-9]\d*)$/.test(said)) bad(`공유 미리보기 그림 크기가 한쪽만 적혔거나 숫자가 아닙니다(${said}).`);
    if (!/^https?:\/\//.test(image)) bad(`공유 미리보기 그림(og:image)이 절대 주소가 아닙니다(${image || '없음'}).`);
    else if (imageFile !== null) {
      if (!has.has(imageFile)) bad(`공유 미리보기 그림 파일이 없습니다(${imageFile}).`);
      if (written && SHARE_COPY.test(imageFile)) {
        if (has.has(imageFile) && (await sizeOf(imageFile)) !== said) bad(`공유 미리보기 그림 크기가 파일과 다릅니다(적은 값 ${said} · 파일 ${await sizeOf(imageFile)}).`);
      } else if (!imageFile.startsWith('og/')) bad(`공유 미리보기 기본 그림은 /og/ 의 판이어야 합니다(${imageFile}).`);
      else if (center && imageFile !== `og/${center.id}.jpg`) bad(`센터 쪽의 공유 미리보기 그림이 그 센터 판이 아닙니다(${imageFile}).`);
      else if (has.has(imageFile) && (said !== PANEL || (await sizeOf(imageFile)) !== PANEL)) bad(`공유 미리보기 그림 크기가 ${PANEL} 이 아닙니다(적은 값 ${said} · 파일 ${await sizeOf(imageFile)}).`);
    }
    else if (!written) bad(`공유 미리보기 그림이 ${origin} 주소가 아닙니다(${image}).`);
    else if (TEMP_URL.test(image)) bad(`공유 미리보기 그림이 임시 주소입니다(${image}).`);
    if (/\.webp(?:[?#]|$)/i.test(image)) bad(`공유 미리보기 그림이 WebP 입니다 — 카카오톡 등에서 안 뜰 수 있어 JPG 로 내보냅니다(${image}).`);
    if (FALLBACK_PAGE.test(page) && !/\bnoindex\b/.test(meta.robots ?? '')) bad('대체 주소에 검색 제외(robots noindex)가 없습니다.');
    if (page === '404.html' && !/\bnoindex\b/.test(meta.robots ?? '')) bad('없는 주소 화면에 검색 제외(robots noindex)가 없습니다.');
    if (center && !title.includes(center.name)) bad(`제목에 센터 이름(${center.name})이 없습니다(${title}).`);
    if (/^events\/[0-9a-f-]+\/$/.test(page) && !centers.some((c) => title.includes(c.name)) && !desc.startsWith('통합')) bad(`일정 쪽의 제목에 센터 이름이 없습니다(${title}).`);

    for (const text of ld) {
      let node;
      try {
        node = JSON.parse(text);
      } catch {
        bad('구조 정보(JSON-LD)를 읽을 수 없습니다.');
        continue;
      }
      for (const [key, value] of strings(node)) {
        if (/^(url|@id|mainEntityOfPage)$/.test(key) && !value.startsWith(`${origin}/`)) bad(`구조 정보 ${key} 가 ${origin} 주소가 아닙니다(${value}).`);
        if (!written && PLACEHOLDER.test(value)) bad(`구조 정보에 자리표시가 있습니다(${key}: ${value}).`);
        const road = key === 'streetAddress' && page === `${center?.id}/` ? /\(([^)]+)\)/.exec(desc)?.[1] : null;
        if (road && !value.replace(/\s+/g, ' ').startsWith(road)) warn(`/${page}: 검색 설명의 주소(${road})가 센터 주소(${value})와 다릅니다 — src/components/center/lib/intro.ts`);
        if (/^(url|@id|mainEntityOfPage)$/.test(key) && /\/admin(\/|$)/.test(value)) bad(`구조 정보에 관리자 주소가 있습니다(${value}).`);
      }
    }

    if (FALLBACK_PAGE.test(page) || page === '404.html') continue;
    if (!canonical || canonical !== meta['og:url'] || !canonical.startsWith(`${origin}/`)) {
      bad(`대표 주소(canonical)와 og:url 이 ${origin} 주소로 같지 않습니다(${canonical ?? '없음'} · ${meta['og:url'] ?? '없음'}).`);
      continue;
    }
    const target = pages.get(local(canonical));
    if (!target) bad(`대표 주소의 쪽이 없습니다(${canonical}).`);
    else if (target.canonical !== canonical) bad(`대표 주소의 쪽이 또 다른 주소를 대표로 가리킵니다(${canonical} → ${target.canonical}).`);
    if (canonical !== `${origin}/${page}`) continue;
    if (!h.emptyList) ownPages.push(canonical);
    if (written) {
      if (fallbackDescriptions.has(desc)) bad(`글 설명이 쪽 이름뿐이라 다른 글과 겹칩니다(${desc}).`);
      continue;
    }
    for (const [what, value] of [['제목', title], ['설명', desc]]) {
      if (seen[what].has(value)) bad(`${what}이 ${seen[what].get(value)} 과 같습니다(${value}).`);
      else seen[what].set(value, `/${page}`);
    }
  }

  const locs = has.has('sitemap.xml') ? [...(await readFile(path.join(distDir, 'sitemap.xml'), 'utf8')).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decode(m[1])) : [];
  const own = new Set(ownPages);
  for (const l of locs) if (!own.has(l)) errors.push(`sitemap.xml: 검색에 넣을 쪽이 아닌 주소가 있습니다(${l}).`);
  for (const p of ownPages) if (!locs.includes(p)) errors.push(`sitemap.xml: 빠진 쪽이 있습니다(${p}).`);
  return errors;
}

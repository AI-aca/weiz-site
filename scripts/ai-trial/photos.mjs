/**
 * 시험 묶음의 사진을 프로그램으로 그린다 — AI 로 그리지 않는다(원장님 승인 2026-12-21 시험 조건).
 *   학습노트(N1 · N2): 노트 한 쪽(세로 1200×1600). 센터 이모저모(M1 · M2): 게시판 · 책꽂이(가로 1600×1200 — 사람 · 얼굴 · 이름 글자 없음).
 * 이모저모 게시판은 종이 쪽지 몇 장(묶음 글만 — 굵은 제목 한 줄씩) · 눈송이 종이 장식, 책꽂이는 글자 없는 책등 색 띠만 그린다.
 * 줄 공책 바탕(가로줄 · 왼쪽 여백 붉은 줄 · 종이 결) 위에 손글씨 느낌 글꼴로 풀이 몇 줄을 쓴다. 글자마다 기울기 · 높이 · 크기를
 * 조금씩 흔들어(씨앗 고정 — 다시 그려도 같은 그림) 손으로 쓴 느낌을 낸다. 사람 · 얼굴 · 학교 · 이름 글자는 없다(묶음 글만 쓴다).
 * 이 PC 의 브라우저(playwright)로 그린 PNG 를 sharp 로 WebP(1200×1600, 관리자 화면이 올리는 꼴)로 바꾼다. 네트워크를 쓰지 않는다.
 *
 *   node scripts/ai-trial/photos.mjs                      ~/weiz-qa/ai-trial-1221/photos/N1.webp · N2.webp · M1.webp · M2.webp
 *   node scripts/ai-trial/photos.mjs --dir <폴더> --font <글꼴 파일> --only M1,M2
 * 글꼴: 기본은 이 PC 의 휴먼 손글씨 계열(C:/Windows/Fonts/HMKMAMI.TTF)이고 없으면 맑은 고딕 → 브라우저 기본 글꼴. 글꼴 파일은 저장소에 넣지 않는다.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { FIXTURES, NOTE_PHOTO_SIZE, photoName, SCENE_PHOTO_SIZE } from './fixtures.mjs';
import { CANONICAL_DIR } from './trial.mjs';

const FONT_CANDIDATES = ['C:/Windows/Fonts/HMKMAMI.TTF', 'C:/Windows/Fonts/malgun.ttf'];

/** 씨앗 고정 난수(mulberry32) */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 한 줄을 글자마다 흔든 span 으로 */
function jitter(line, rand, size) {
  return [...line]
    .map((ch) => {
      if (ch === ' ') return '<span class="sp"> </span>';
      const rot = (rand() - 0.5) * 7;
      const dy = (rand() - 0.5) * 4;
      const sc = 0.94 + rand() * 0.12;
      return `<span style="display:inline-block;transform:translateY(${dy.toFixed(1)}px) rotate(${rot.toFixed(1)}deg) scale(${sc.toFixed(2)});font-size:${size}px">${esc(ch)}</span>`;
    })
    .join('');
}

/** 노트 한 쪽 HTML */
export function noteHtml(photo, { fontUrl, seed = 1 } = {}) {
  const { width, height } = NOTE_PHOTO_SIZE;
  const rand = rng(seed);
  const gap = 76;
  const top = 380;
  const ink = '#1f3a7a';
  const lines = [
    `<div class="row" style="top:${top - 8}px;left:150px">${jitter(photo.heading, rand, 62)}</div>`,
    ...photo.lines.map((l, i) => `<div class="row" style="top:${top + gap * (i + 1) + 2 - 8 + (rand() - 0.5) * 6}px;left:${170 + (rand() - 0.5) * 14}px">${jitter(l, rand, 50)}</div>`),
  ];
  const marginTop = top + gap * (photo.lines.length + 2);
  const margin = photo.margin ? `<div class="row note" style="top:${marginTop}px;left:${560 + (rand() - 0.5) * 20}px;transform:rotate(-4deg)">${jitter(photo.margin, rand, 44)}</div>` : '';
  const underline = `<svg class="ul" width="${width}" height="${height}"><path d="M150 ${top + 62} q ${180} ${8 + rand() * 4} ${360 + rand() * 40} ${2}" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round" opacity="0.8"/></svg>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${fontUrl ? `@font-face{font-family:hand;src:url('${fontUrl}')}` : ''}
html,body{margin:0;padding:0}
.page{position:relative;width:${width}px;height:${height}px;overflow:hidden;
  background:
    radial-gradient(ellipse at 30% 20%, rgba(255,255,255,0.55), rgba(255,255,255,0) 60%),
    repeating-linear-gradient(to bottom, transparent 0, transparent ${gap - 2}px, #9fc2e6 ${gap - 2}px, #9fc2e6 ${gap}px),
    linear-gradient(#fbfaf3, #f3f0e2);
  background-position: 0 0, 0 ${top + 22}px, 0 0;}
.margin{position:absolute;top:0;bottom:0;left:120px;width:2px;background:#e59a9a}
.holes{position:absolute;left:34px;top:0;bottom:0;width:30px;background:radial-gradient(circle at 15px 15px,#d9d5c6 11px,transparent 12px) 0 60px/30px 180px repeat-y}
.row{position:absolute;white-space:pre;color:${ink};font-family:hand,'Malgun Gothic',sans-serif;letter-spacing:1px}
.row .sp{display:inline-block;width:14px}
.note{color:#b0412e}
.ul{position:absolute;left:0;top:0}
.shade{position:absolute;inset:0;background:linear-gradient(100deg,rgba(0,0,0,0.05),rgba(0,0,0,0) 30%,rgba(0,0,0,0) 70%,rgba(0,0,0,0.07))}
</style></head><body><div class="page"><div class="holes"></div><div class="margin"></div>${lines.join('')}${margin}${underline}<div class="shade"></div></div></body></html>`;
}

/** 눈송이 종이 장식(가지 여섯) */
function flake(x, y, r, rot) {
  const arms = [0, 60, 120]
    .map((a) => `<line x1="${-r}" y1="0" x2="${r}" y2="0" transform="rotate(${a})" stroke="#ffffff" stroke-width="${(r / 7).toFixed(1)}" stroke-linecap="round"/>`)
    .join('');
  return `<g transform="translate(${x} ${y}) rotate(${rot})" opacity="0.95">${arms}<circle r="${(r / 5).toFixed(1)}" fill="#ffffff"/></g>`;
}

/** 이모저모 한 장 HTML — board(복도 게시판) · shelf(자습실 책꽂이). 사람 · 얼굴 · 이름 글자 없음 */
export function sceneHtml(scene, { fontUrl, seed = 1 } = {}) {
  const { width, height } = SCENE_PHOTO_SIZE;
  const rand = rng(seed);
  const font = `${fontUrl ? `@font-face{font-family:hand;src:url('${fontUrl}')}` : ''}html,body{margin:0;padding:0}`;
  if (scene.kind === 'board') {
    const colors = ['#fff7c2', '#d9f0ff', '#ffe0e6', '#e3f7d9', '#f2e6ff'];
    const cards = scene.cards.map((t, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 300 + col * 520 + (rand() - 0.5) * 40;
      const y = 330 + row * 300 + (rand() - 0.5) * 30;
      const rot = (rand() - 0.5) * 6;
      return `<div class="card" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;transform:rotate(${rot.toFixed(1)}deg);background:${colors[i % colors.length]}"><i class="pin"></i>${esc(t)}<div class="lines"></div></div>`;
    });
    const flakes = Array.from({ length: 9 }, () => flake(150 + rand() * 1300, 200 + rand() * 820, 22 + rand() * 18, rand() * 60)).join('');
    return `<!doctype html><html><head><meta charset="utf-8"><style>${font}
.wall{position:relative;width:${width}px;height:${height}px;overflow:hidden;background:linear-gradient(#e9e6df,#d8d3c8)}
.frame{position:absolute;left:110px;top:120px;width:1380px;height:900px;background:#7a5634;border-radius:10px;box-shadow:0 18px 30px rgba(0,0,0,0.25)}
.cork{position:absolute;left:136px;top:146px;width:1328px;height:848px;background:radial-gradient(circle at 20% 30%,#c9a06b,#b88a54 70%);}
.cork:after{content:'';position:absolute;inset:0;background:repeating-radial-gradient(circle at 37% 41%,rgba(90,60,30,0.10) 0 2px,transparent 2px 7px)}
.title{position:absolute;left:520px;top:180px;padding:18px 44px;background:#ffffff;border-radius:8px;font:700 54px hand,'Malgun Gothic',sans-serif;color:#1f4e8c;transform:rotate(-1.5deg);box-shadow:0 4px 8px rgba(0,0,0,0.2)}
.card{position:absolute;width:440px;height:230px;padding:34px 30px 0;box-sizing:border-box;font:700 40px hand,'Malgun Gothic',sans-serif;color:#2b2b2b;box-shadow:0 6px 10px rgba(0,0,0,0.22)}
.card .lines{margin-top:26px;height:90px;background:repeating-linear-gradient(to bottom,transparent 0 26px,rgba(0,0,0,0.18) 26px 28px)}
.pin{position:absolute;left:50%;top:10px;width:22px;height:22px;margin-left:-11px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#ff8a80,#c62828)}
svg{position:absolute;left:0;top:0}
.shade{position:absolute;inset:0;background:linear-gradient(110deg,rgba(255,255,255,0.10),rgba(0,0,0,0) 40%,rgba(0,0,0,0.08))}
</style></head><body><div class="wall"><div class="frame"></div><div class="cork"></div><div class="title">${esc(scene.heading)}</div>${cards.join('')}<svg width="${width}" height="${height}">${flakes}</svg><div class="shade"></div></div></body></html>`;
  }
  // shelf: 나무 책꽂이 세 칸 · 글자 없는 책등
  const spines = ['#2f5d8a', '#b23a48', '#3f7d4e', '#d9a441', '#6c4f8f', '#3b8686', '#c96d3a', '#4a4a4a'];
  const shelves = [0, 1, 2].map((s) => {
    const base = 360 + s * 300;
    let x = 210;
    const books = [];
    while (x < 1330) {
      const w = 34 + Math.floor(rand() * 34);
      const h = 170 + Math.floor(rand() * 70);
      const c = spines[Math.floor(rand() * spines.length)];
      const lean = x > 1200 && rand() > 0.5 ? 8 : 0;
      books.push(`<div class="book" style="left:${x}px;top:${base - h}px;width:${w}px;height:${h}px;background:${c};transform:rotate(${lean}deg)"><i></i></div>`);
      x += w + 3 + (rand() > 0.85 ? 40 : 0);
    }
    return `<div class="board" style="top:${base}px"></div>${books.join('')}`;
  });
  return `<!doctype html><html><head><meta charset="utf-8"><style>${font}
.wall{position:relative;width:${width}px;height:${height}px;overflow:hidden;background:linear-gradient(#efece6,#e0dbd1)}
.case{position:absolute;left:170px;top:40px;width:1260px;height:1080px;background:#a87b4f;border-radius:6px;box-shadow:0 18px 30px rgba(0,0,0,0.25)}
.inner{position:absolute;left:200px;top:70px;width:1200px;height:1020px;background:linear-gradient(#7c5634,#6a4a2c)}
.board{position:absolute;left:190px;width:1220px;height:26px;background:linear-gradient(#c79a6a,#a87b4f);box-shadow:0 6px 8px rgba(0,0,0,0.3)}
.book{position:absolute;border-radius:3px 3px 0 0;box-shadow:inset -6px 0 8px rgba(0,0,0,0.25),inset 4px 0 6px rgba(255,255,255,0.15);transform-origin:bottom left}
.book i{position:absolute;left:18%;right:18%;top:22%;height:10px;background:rgba(255,255,255,0.55)}
.floor{position:absolute;left:0;right:0;bottom:0;height:90px;background:#bfb5a5}
.shade{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 30%,rgba(255,255,255,0.12),rgba(0,0,0,0.12))}
</style></head><body><div class="wall"><div class="floor"></div><div class="case"></div><div class="inner"></div>${shelves.join('')}<div class="shade"></div></div></body></html>`;
}

function fontDataUrl(file) {
  if (!file || !existsSync(file)) return null;
  return `data:font/ttf;base64,${readFileSync(file).toString('base64')}`;
}

/** 노트 · 이모저모 사진을 모두 그린다(only = 묶음 번호 목록 — 일부만) */
export async function drawNotes({ dir = CANONICAL_DIR, font = null, fixtures = FIXTURES, only = null } = {}) {
  const file = font ?? FONT_CANDIDATES.find((f) => existsSync(f)) ?? null;
  const fontUrl = fontDataUrl(file);
  const out = path.join(dir, 'photos');
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const made = [];
  try {
    const pick = (x) => !only || only.includes(x.id);
    const page = await browser.newPage({ viewport: NOTE_PHOTO_SIZE, deviceScaleFactor: 1 });
    // 노트: 차례(i)는 학습노트 묶음 안 차례 그대로 — 씨앗 · 기울기가 12-21 판 그림과 같게
    for (const [i, f] of fixtures.filter((x) => x.template === 'study_note').entries()) {
      if (!pick(f)) continue;
      await page.setContent(noteHtml(f.photo, { fontUrl, seed: 11 + i * 7 }));
      await page.evaluate(() => document.fonts.ready);
      const png = await page.screenshot({ type: 'png' });
      const target = path.join(out, photoName(f.id));
      await sharp(png).rotate(i === 0 ? -1.2 : 0.9, { background: '#e8e4d6' }).resize(NOTE_PHOTO_SIZE.width, NOTE_PHOTO_SIZE.height, { fit: 'cover' }).webp({ quality: 82 }).toFile(target);
      made.push(target);
    }
    await page.setViewportSize(SCENE_PHOTO_SIZE);
    for (const [i, f] of fixtures.filter((x) => x.template === 'center_misc').entries()) {
      if (!pick(f)) continue;
      await page.setContent(sceneHtml(f.scene, { fontUrl, seed: 31 + i * 7 }));
      await page.evaluate(() => document.fonts.ready);
      const png = await page.screenshot({ type: 'png' });
      const target = path.join(out, photoName(f.id));
      await sharp(png).rotate(i === 0 ? 0.8 : -0.6, { background: '#d8d3c8' }).resize(SCENE_PHOTO_SIZE.width, SCENE_PHOTO_SIZE.height, { fit: 'cover' }).webp({ quality: 82 }).toFile(target);
      made.push(target);
    }
  } finally {
    await browser.close();
  }
  return { made, font: file ? path.basename(file) : '브라우저 기본 글꼴' };
}

const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
if (process.argv[1] && samePath(process.argv[1], fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2);
  const o = { dir: CANONICAL_DIR, font: null, only: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dir') o.dir = path.resolve(argv[++i]);
    else if (argv[i] === '--only') o.only = argv[++i].split(',').map((s) => s.trim());
    else if (argv[i] === '--font') o.font = path.resolve(argv[++i]);
    else throw new Error(`모르는 인자: ${argv[i]}`);
  }
  const r = await drawNotes(o);
  console.log(`글꼴 ${r.font}`);
  for (const m of r.made) console.log(m);
}

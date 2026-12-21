/**
 * 학습노트 시험 묶음(N1 · N2)의 노트 사진을 프로그램으로 그린다 — AI 로 그리지 않는다(원장님 승인 2026-12-21 시험 조건).
 * 줄 공책 바탕(가로줄 · 왼쪽 여백 붉은 줄 · 종이 결) 위에 손글씨 느낌 글꼴로 풀이 몇 줄을 쓴다. 글자마다 기울기 · 높이 · 크기를
 * 조금씩 흔들어(씨앗 고정 — 다시 그려도 같은 그림) 손으로 쓴 느낌을 낸다. 사람 · 얼굴 · 학교 · 이름 글자는 없다(묶음 글만 쓴다).
 * 이 PC 의 브라우저(playwright)로 그린 PNG 를 sharp 로 WebP(1200×1600, 관리자 화면이 올리는 꼴)로 바꾼다. 네트워크를 쓰지 않는다.
 *
 *   node scripts/ai-trial/photos.mjs                      ~/weiz-qa/ai-trial-1221/photos/N1.webp · N2.webp
 *   node scripts/ai-trial/photos.mjs --dir <폴더> --font <글꼴 파일>
 * 글꼴: 기본은 이 PC 의 휴먼 손글씨 계열(C:/Windows/Fonts/HMKMAMI.TTF)이고 없으면 맑은 고딕 → 브라우저 기본 글꼴. 글꼴 파일은 저장소에 넣지 않는다.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { FIXTURES, NOTE_PHOTO_SIZE, notePhotoName } from './fixtures.mjs';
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

function fontDataUrl(file) {
  if (!file || !existsSync(file)) return null;
  return `data:font/ttf;base64,${readFileSync(file).toString('base64')}`;
}

export async function drawNotes({ dir = CANONICAL_DIR, font = null, fixtures = FIXTURES } = {}) {
  const file = font ?? FONT_CANDIDATES.find((f) => existsSync(f)) ?? null;
  const fontUrl = fontDataUrl(file);
  const out = path.join(dir, 'photos');
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const made = [];
  try {
    const page = await browser.newPage({ viewport: NOTE_PHOTO_SIZE, deviceScaleFactor: 1 });
    for (const [i, f] of fixtures.filter((x) => x.template === 'study_note').entries()) {
      await page.setContent(noteHtml(f.photo, { fontUrl, seed: 11 + i * 7 }));
      await page.evaluate(() => document.fonts.ready);
      const png = await page.screenshot({ type: 'png' });
      const target = path.join(out, notePhotoName(f.id));
      await sharp(png).rotate(i === 0 ? -1.2 : 0.9, { background: '#e8e4d6' }).resize(NOTE_PHOTO_SIZE.width, NOTE_PHOTO_SIZE.height, { fit: 'cover' }).webp({ quality: 82 }).toFile(target);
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
  const o = { dir: CANONICAL_DIR, font: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dir') o.dir = path.resolve(argv[++i]);
    else if (argv[i] === '--font') o.font = path.resolve(argv[++i]);
    else throw new Error(`모르는 인자: ${argv[i]}`);
  }
  const r = await drawNotes(o);
  console.log(`글꼴 ${r.font}`);
  for (const m of r.made) console.log(m);
}

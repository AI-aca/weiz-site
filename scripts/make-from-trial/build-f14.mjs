/**
 * 자료로 만들기 시험 묶음 F14 — 글자가 든 그림이 들어간 워드 문서(총괄 판단 12-22 msg_84314e88c570 5(b)). 모두 [가짜].
 *   그림 2장(행사 포스터 · 오시는 길 안내)은 이 도구가 SVG 글자 · 색 네모로 그린다(sharp — AI 로 그리지 않음, 사람 · 얼굴 · 사진 없음).
 *   기존 묶음(~/weiz-qa/make-from-fixtures F1~F13)은 건드리지 않는다. 새 폴더에 새 파일로만 만들고, 이미 있는 파일은 덮어쓰지 않는다(멈춤).
 *
 *   node scripts/make-from-trial/build-f14.mjs [--out <새 폴더>]     기본 ~/weiz-qa/make-from-fixtures-f14
 *
 * 만든 뒤 끝에 sha256 을 찍는다. 실제 판에서 그림을 보내려면 그 값이 저장소의 고정 목록(drawn.mjs DRAWN_SHA256)에 있어야 한다 —
 * 다시 그려 바이트가 바뀌면 목록과 맞지 않아 시험 도구가 보내지 않고 멈춘다.
 */
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { docxWithPics } from '../../src/lib/admin/__tests__/doc-image-fixtures.ts';
import { extractDocImages } from '../../src/lib/admin/doc-images.ts';

export const F14_DIR = path.join(os.homedir(), 'weiz-qa', 'make-from-fixtures-f14');
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const FONT = "'Malgun Gothic','맑은 고딕',sans-serif";
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** 글자 줄 그림(포스터 · 안내) — 색 바탕 + 제목 띠 + 줄 글. 사람 · 얼굴 · 사진 없음 */
async function textPicture({ width, height, bg, band, title, lines }) {
  const rows = lines.map((l, i) => `<text x="80" y="${330 + i * 92}" font-family="${FONT}" font-size="50" fill="#222">${esc(l)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<rect width="100%" height="100%" fill="${bg}"/>
<rect x="40" y="40" width="${width - 80}" height="190" rx="18" fill="${band}"/>
<text x="80" y="160" font-family="${FONT}" font-size="64" font-weight="700" fill="#ffffff">${esc(title)}</text>
${rows}
<rect x="40" y="${height - 120}" width="${width - 80}" height="70" rx="12" fill="#ffffff" stroke="${band}" stroke-width="4"/>
<text x="80" y="${height - 72}" font-family="${FONT}" font-size="36" fill="#555">[가짜] 시험용 그림 — 실제 행사가 아닙니다</text>
</svg>`;
  return new Uint8Array(await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer());
}

/** F14 묶음 내용(문서 글 · 그림 · 정답표 · 가짜 응답). 그림 속 글자에만 날짜 · 시간 · 장소 · 대상 · 정원이 있다 */
export async function f14Parts() {
  const poster = await textPicture({
    width: 1200,
    height: 1500,
    bg: '#fdf6e3',
    band: '#1f4e8c',
    title: '[가짜] 겨울 과학 실험 특강',
    lines: ['날짜: 2027년 1월 9일(토)', '시간: 오후 2시 ~ 4시', '장소: 센터 3층 강의실', '대상: 초5 ~ 중1', '정원: 12명', '준비물: 필기도구', '신청: 센터 안내 데스크', '실험 재료는 센터가 준비합니다', '실험복은 빌려 드립니다', '늦으면 2부부터 들을 수 있습니다'],
  });
  const map = await textPicture({
    width: 1400,
    height: 1000,
    bg: '#eef6ee',
    band: '#2e7d32',
    title: '[가짜] 오시는 길',
    lines: ['센터 정문으로 들어옵니다', '엘리베이터를 타고 3층에서 내립니다', '오른쪽 두 번째 방이 강의실입니다', '주차는 건물 뒤편을 씁니다'],
  });
  const lines = ['[가짜] 겨울 과학 실험 특강 안내', '[가짜] 겨울 방학을 맞아 과학 실험 특강을 엽니다.', '[가짜] 날짜 · 시간 · 장소는 아래 포스터에 있습니다.', '[가짜] 오시는 길은 아래 그림을 보세요.'];
  const docx = docxWithPics(lines, [
    { file: 'image1.png', bytes: poster },
    { file: 'image2.png', bytes: map },
  ]);
  const fixture = { id: 'F14', title: '글자 그림이 든 워드(포스터 · 오시는 길)', file: 'files/F14-poster-docx.docx', type: 'docx', mime: DOCX_MIME, pics: 'drawn', cost: 'B' };
  const answer = {
    id: 'F14',
    kinds: ['event_notice'],
    values: { 'ev.date': '2027-01-09', 'ev.start_time': '14:00', 'ev.end_time': '16:00', 'ev.place': '센터 3층 강의실', 'ev.target': '초5 ~ 중1', 'ev.capacity': '12' },
    must: ['센터 3층 강의실'],
    forbid: [],
    table: false,
    names: [],
    blank: [],
    other_org: false,
    hq: false,
    p2: [],
  };
  const F = (value, quote = value) => ({ value, quote });
  const fake = {
    kind_suggest: 'event_notice',
    title: '겨울 과학 실험 특강',
    points: [{ text: '겨울 방학을 맞아 과학 실험 특강을 엽니다.', quotes: ['겨울 방학을 맞아 과학 실험 특강을 엽니다.'] }],
    sections: [],
    tables: [],
    facts: {
      classes: [],
      event: {
        date: F('2027-01-09', '2027년 1월 9일(토)'),
        end_date: F(''),
        start_time: F('14:00', '오후 2시 ~ 4시'),
        end_time: F('16:00', '오후 2시 ~ 4시'),
        place: F('센터 3층 강의실'),
        target: F('초5 ~ 중1'),
        capacity: F('12', '정원: 12명'),
      },
      dates: [],
    },
    omitted: [],
  };
  return { poster, map, docx, fixture, answer, fake };
}

async function main() {
  const i = process.argv.indexOf('--out');
  const out = i > 0 ? path.resolve(process.argv[i + 1]) : F14_DIR;
  const p = await f14Parts();
  const pics = await extractDocImages(p.docx, 'docx');
  for (const d of ['files', 'answers', 'fake', 'pictures']) await mkdir(path.join(out, d), { recursive: true });
  const index = { made_with: 'scripts/make-from-trial/build-f14.mjs (sharp SVG — 프로그램이 그린 글자 그림, 사람 · 얼굴 없음)', fixtures: [{ ...p.fixture, bytes: p.docx.byteLength, sha256: sha256(p.docx) }] };
  // wx: 이미 있으면 덮어쓰지 않고 멈춘다(다시 그려 바이트를 바꾸지 않게)
  const files = [
    ['fixtures.json', JSON.stringify(index, null, 2) + '\n'],
    [p.fixture.file, p.docx],
    ['pictures/F14-poster.png', p.poster],
    ['pictures/F14-map.png', p.map],
    ['answers/F14.json', JSON.stringify({ ...p.answer, title: p.fixture.title, file: p.fixture.file, type: 'docx', mime: DOCX_MIME, bytes: p.docx.byteLength, sha256: sha256(p.docx) }, null, 2) + '\n'],
    ['fake/F14.json', JSON.stringify(p.fake, null, 2) + '\n'],
  ];
  for (const [rel, data] of files) await writeFile(path.join(out, rel), data, { flag: 'wx' });
  console.log(`${out}`);
  console.log(`${p.fixture.file} ${sha256(p.docx)}`);
  pics.images.forEach((im, n) => console.log(`문서 속 그림 ${n + 1} ${im.type} ${im.bytes.byteLength}B ${sha256(im.bytes)}`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((e) => {
    console.error(String(e instanceof Error ? e.message : e).split(/\r?\n/)[0].slice(0, 200));
    process.exitCode = 2;
  });

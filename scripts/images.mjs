/**
 * npm run images — 정물 이미지 원본(images/source)을 화면에 쓰는 크기로 잘라 AVIF·WebP 로 만든다.
 *
 * 왜: 원본 JPG 는 장당 0.5–0.7MB 이고 주제 둘레 여백이 넓다. 화면 비율에 맞춰 주제가 꽉 차게 자르고,
 * 화면 폭별 크기(srcset)로 나눠 AVIF·WebP 로 줄이면 첫 화면 이미지가 수십 KB 가 된다(docs/09 성능 예산).
 *
 * - 원본: images/source/v2/*.jpg — 색·글꼴 시안 V2(원장님 결정 2026-12-01)의 네이비 배경 정물(재생성용, 배포에 나가지 않는다).
 *         디자인 A 아이보리 정물 원본과 그 임시 보정 경로는 원장님 결정(2026-12-05)으로 지웠다(git 이력에 있다).
 *         V2 원본이 하나라도 없으면 없는 파일 목록을 알리고 멈춘다.
 * - 결과: public/img/{이름}-{폭}.avif · .webp  (자르기·폭은 아래 IMAGES 표)
 *         src/data/image-manifest.json          (이름별 폭 목록·비율 — src/lib/images.ts 가 읽어 srcset 을 만든다)
 * - 원본 해상도가 최대 1376px 라 그보다 크게 만들지 않는다(키우면 흐려지기만 한다).
 * - 공유 미리보기(og:image)는 글자를 얹어야 해서 따로 만든다: npm run og (scripts/og.mjs).
 *
 * 이미지 바꾸기: images/source/v2 에 v2.file 이름으로 넣고 npm run images.
 * 자르기 crop 은 원본 픽셀 기준 [왼쪽, 위, 폭, 높이]. v2.crop 대신 v2.fit(비율·배율)을 주면 가운데를 그 비율로 자른다.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'images/source');
const SOURCE_V2 = path.join(SOURCE, 'v2');
const OUT_DIR = path.join(ROOT, 'public/img');
const MANIFEST = path.join(ROOT, 'src/data/image-manifest.json');

/** 품질: 네이비 바탕의 어두운 그러데이션에 띠가 생기지 않는 선에서 낮춘 값(디자인 A 아이보리 때와 같은 값으로 시작) */
const AVIF = { quality: 52, effort: 6, chromaSubsampling: '4:2:0' };
const WEBP = { quality: 74, effort: 6, smartSubsample: true };

/**
 * @typedef {[number, number, number, number]} Crop
 * @type {{ name: string, v2: { file: string, crop?: Crop, fit?: { ratio: [number, number], scale: number } }, widths: number[], note: string }[]}
 *   v2   : 시안 V2 원본(images/source/v2)과 자르기
 */
export const IMAGES = [
  // 통합 메인 첫 화면: PC 는 가로판(5:4), 휴대폰은 세로판(4:5)
  // 2026-12-11 확정 톤(시안 G): 밝던 사진 6장(hero-wide · hero-tall · band-center · post-admission · post-analysis · post-notice)을
  // 남색 바탕으로 다시 만들었다. 원본이 이미 화면 비율로 잘려 있어 통째로 쓰고, 원본 폭보다 크게 만들지 않는다.
  { name: 'hero-wide', v2: { file: 'V2-hero-wide.jpg', crop: [0, 0, 1080, 864] }, widths: [640, 800, 1080], note: '세워 둔 황동 컴퍼스·흰 다면체·황동 자·연필 (첫 화면 수학 카드, 768px 이상)' },
  { name: 'hero-tall', v2: { file: 'V2-hero-tall.jpg', crop: [0, 0, 864, 1080] }, widths: [400, 600, 864], note: '같은 정물 세로판 (첫 화면 수학 카드, 휴대폰 4:5)' },
  // 화면 폭 띠(약 2.75:1)
  { name: 'band-hub', v2: { file: 'N1-band-hub.jpg', crop: [0, 180, 1376, 500] }, widths: [800, 1376], note: '유리 기구 띠 (통합 메인)' },
  { name: 'band-center', v2: { file: 'N2-band-center.jpg', crop: [0, 0, 1344, 488] }, widths: [800, 1344], note: '각도기와 다면체 띠 (센터 페이지)' },
  // 프로그램 카드(4:3)
  { name: 'program-math', v2: { file: 'N3-math-card.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 880], note: '종이 다면체와 황동 구슬 (수학 카드)' },
  { name: 'program-science', v2: { file: 'V2-card.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 880], note: '플라스크와 프리즘 (과학 카드)' },
  // 통합 메인 예약 칸(4:3)
  { name: 'reserve', v2: { file: 'N4-reserve.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 880], note: '돋보기와 프리즘 (예약 칸)' },
  // 센터 첫 화면(4:3) — 센터별 배정은 src/data/visuals.json
  { name: 'center-c1', v2: { file: 'C1-center.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 880], note: '황동 혼천의' },
  { name: 'center-c2', v2: { file: 'C2-center.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 760], note: '플라스크와 잎' },
  { name: 'center-c3', v2: { file: 'C3-center.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 800], note: '나무 주판' },
  { name: 'center-c4', v2: { file: 'C4-center.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 720], note: '황동 현미경' },
  { name: 'center-c5', v2: { file: 'C5-center.jpg', fit: { ratio: [4, 3], scale: 0.9 } }, widths: [480, 840], note: '종이 입체와 컴퍼스' },
  // 글 기본 대표 이미지(3:2) — 분류별 배정은 src/data/visuals.json
  { name: 'post-admission', v2: { file: 'P1-admission.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '세워 둔 빈 공책 (입시정보)' },
  { name: 'post-analysis', v2: { file: 'P2-analysis.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '직각삼각자와 모눈종이 (내신분석·내신 우수자)' },
  { name: 'post-class', v2: { file: 'P3-class.jpg', fit: { ratio: [3, 2], scale: 0.9 } }, widths: [480, 900], note: '수업 모습·그 밖의 센터 이야기' },
  { name: 'post-notice', v2: { file: 'P4-notice.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '접이 카드와 황동 집게 (공지)' },
  { name: 'post-event', v2: { file: 'P5-event.jpg', fit: { ratio: [3, 2], scale: 0.9 } }, widths: [480, 810], note: '센터 이모저모 · 첫 화면 설명회 칸' },
  // 공지 기본 사진(3:2) — 2026-12-17 공지 다섯 종류(설명회 · 간담회를 "설명회 및 간담회"로 합침)마다 바탕색이 다른 5톤 a · b 두 장
  // (소식지 웜 아이보리 · 설명회 및 간담회 딥 네이비 · 개강반 슬레이트 블루 · 행사 딥 틸 · 일반 공지 스틸 블루그레이, 사람 · 글자 없음).
  // 생성 원본 1248×832 PNG 를 크기 그대로 JPG 로 옮김(원본 C:/Users/slrud/weiz-qa/design/notice-5tone/). 입시정보는 2026-12-14 판 a · b · c 그대로.
  // 고르는 법은 src/lib/notice-photo.ts · 배정은 src/data/visuals.json. 카드 그림 칸도 3:2 라 자르지 않고 통째로 보인다.
  { name: 'notice-newsletter-a', v2: { file: 'ND-newsletter-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '빈 탁상 링 달력 · 황동 트윈링 · 황동 클립 (소식지, 웜 아이보리)' },
  { name: 'notice-newsletter-b', v2: { file: 'ND-newsletter-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '다른 각도의 빈 탁상 링 달력 · 황동 책갈피 · 황동 문진 (소식지, 웜 아이보리)' },
  { name: 'notice-briefing-a', v2: { file: 'ND-briefing-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '탁상 연단 · 황동 구즈넥 마이크 · 닫힌 빈 노트 (설명회 및 간담회, 딥 네이비)' },
  { name: 'notice-briefing-b', v2: { file: 'ND-briefing-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '찻잔 · 받침 둘 · 펼친 빈 노트 · 황동 만년필 (설명회 및 간담회, 딥 네이비)' },
  { name: 'notice-class-a', v2: { file: 'ND-class-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 연필꽂이 · 연필 · 남색 공책 · 황동 삼각자 (개강반, 슬레이트 블루)' },
  { name: 'notice-class-b', v2: { file: 'ND-class-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '숫자 없는 황동 탁상 시계 · 빈 노트 둘 · 황동 펜 (개강반, 슬레이트 블루)' },
  { name: 'notice-event-a', v2: { file: 'ND-event-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '리본으로 묶은 빈 초대 카드 · 황동 삼각 깃발 (행사, 딥 틸)' },
  { name: 'notice-event-b', v2: { file: 'ND-event-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '세운 빈 접이 카드 · 황동 별 오브제 · 사선 빛 (행사, 딥 틸)' },
  { name: 'notice-general-a', v2: { file: 'ND-general-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 탁상 종 · 황동 집게로 고정한 빈 메모지 (일반 공지, 스틸 블루그레이)' },
  { name: 'notice-general-b', v2: { file: 'ND-general-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 작은 이젤 위 빈 카드 · 황동 핀 둘 (일반 공지, 스틸 블루그레이)' },
  { name: 'notice-admission-a', v2: { file: 'ND-admission-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '빈 서류철(황동 걸쇠) · 봉투 · 무늬 없는 검은 펜 (입시정보)' },
  { name: 'notice-admission-b', v2: { file: 'ND-admission-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 모래시계 · 큰 집게로 묶은 빈 서류 (입시정보)' },
  { name: 'notice-admission-c', v2: { file: 'ND-admission-c.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 쟁반 위 남색 끈으로 묶은 빈 두루마리 셋 · 남색 가죽 서류첩 (입시정보)' },
  // 입시정보 주제별 기본 사진(3:2, Item 159 2단계 — 원장님 1안 승인 2026-12-17). 대표 이미지 · 본문 표가 없는 입시정보 글을 제목 · 요약 · 분류 · 본문 낱말로(학교 종류 먼저)
  // 여섯 주제(영재학교 · 과학고 · 자사고·특목고 · 영재교육원 · 입시 일정·전형 · 학습 전략)로 나눠 주제마다 a · b 두 장(고르는 법 src/lib/notice-photo.ts admissionTopic).
  // 생성 원본 1248×832 PNG 를 크기 그대로 JPG 로 옮김(원본 C:/Users/slrud/weiz-qa/design/admission-topics/, 총괄 육안 검수 통과).
  { name: 'admission-gifted-a', v2: { file: 'AT-gifted-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 십이면체 · 황동 철사 이십면체 · 황동 컴퍼스 (영재학교)' },
  { name: 'admission-gifted-b', v2: { file: 'AT-gifted-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 정육면체 · 황동 다면체 · 황동 컴퍼스 · 남색 돌판 (영재학교)' },
  { name: 'admission-science-a', v2: { file: 'AT-science-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '유리 프리즘 · 받침 돋보기 · 물 담은 비커 (과학고)' },
  { name: 'admission-science-b', v2: { file: 'AT-science-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '받침 위 유리구슬 · 삼각 플라스크 · 유리 블록 (과학고)' },
  { name: 'admission-special-a', v2: { file: 'AT-special-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '자주색 가죽 다이어리 · 만년필 · 빈 메모지 (자사고·특목고)' },
  { name: 'admission-special-b', v2: { file: 'AT-special-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '펼친 빈 공책 · 만년필 · 갈색 가죽 다이어리 (자사고·특목고)' },
  { name: 'admission-institute-a', v2: { file: 'AT-institute-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 받침 지구본 · 나무 블록 · 황동 돋보기 (영재교육원)' },
  { name: 'admission-institute-b', v2: { file: 'AT-institute-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '나무 원뿔 · 삼각기둥 · 아치 블록 · 작은 지구본 · 황동 돋보기 (영재교육원)' },
  { name: 'admission-schedule-a', v2: { file: 'AT-schedule-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 모래시계 · 돌 블록 둘 · 황동 클립 (입시 일정·전형)' },
  { name: 'admission-schedule-b', v2: { file: 'AT-schedule-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '작은 황동 모래시계 · 돌 판 · 집게 메모지 (입시 일정·전형)' },
  { name: 'admission-strategy-a', v2: { file: 'AT-strategy-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '체스 킹 · 나이트 · 황동 나침반 · 공책 · 황동 펜 (학습 전략)' },
  { name: 'admission-strategy-b', v2: { file: 'AT-strategy-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '체스판 · 체스 말 둘 · 공책 · 황동 펜 · 황동 나침반 (학습 전략)' },
  // 센터 이야기 기본 사진 b · c(3:2, 원장님 지시 2026-12-16 — 사진 없는 글이 나란히 있을 때 같은 사진이 이어지지 않게. 생성 원본 1248×832 PNG 를
  // 크기 그대로 JPG 로 옮김). a 는 위 post-analysis · post-class · post-event, 내신 우수자 · 학습노트는 내신분석과 겹치지 않게 따로 만든 a(2026-12-17)
  // — 분류마다 세 장(배정 src/data/visuals.json storyPhotos).
  { name: 'story-analysis-b', v2: { file: 'SD-analysis-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '종이 묶음 · 황동 집게 · 돋보기 (내신분석)' },
  { name: 'story-analysis-c', v2: { file: 'SD-analysis-c.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '세운 클립보드(황동 집게) · 지우개 · 황동 연필깎이 (내신분석)' },
  { name: 'story-honors-a', v2: { file: 'SD-honors-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '글자 없는 황동 메달 · 아이보리 리본 (내신 우수자)' },
  { name: 'story-honors-b', v2: { file: 'SD-honors-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '돌 받침 위 황동 월계관 · 빈 카드 (내신 우수자)' },
  { name: 'story-honors-c', v2: { file: 'SD-honors-c.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 우승컵 · 남색 리본 · 황동 별 둘 (내신 우수자)' },
  { name: 'story-class-b', v2: { file: 'SD-class-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 저울 · 흰 추 둘 (수업 살펴보기)' },
  { name: 'story-class-c', v2: { file: 'SD-class-c.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '흰 나무 블록 셋 · 유리 프리즘 · 황동 컴퍼스 (수업 살펴보기)' },
  { name: 'story-note-a', v2: { file: 'SD-note-a.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '황동 고리로 묶은 색인 카드 · 연필 (학습노트 및 우수일기)' },
  { name: 'story-note-b', v2: { file: 'SD-note-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '펼친 빈 공책 · 황동 자 · 펜 (학습노트 및 우수일기)' },
  { name: 'story-note-c', v2: { file: 'SD-note-c.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '덮은 빈 공책 둘 · 황동 문진 · 연필 (학습노트 및 우수일기)' },
  { name: 'story-daily-b', v2: { file: 'SD-daily-b.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '화분(유칼립투스) · 황동 받침 · 황동 물뿌리개 (센터 이모저모)' },
  { name: 'story-daily-c', v2: { file: 'SD-daily-c.jpg', crop: [0, 0, 1248, 832] }, widths: [480, 900], note: '세운 책 셋 · 황동 북엔드 · 황동 모래시계 (센터 이모저모)' },
];

/** 설명회 · 행사 카드의 72px 칸에 쓰는 240 폭도 만드는 사진(src/components/hub/events-pick.ts eventThumbFiles). 다른 칸의 srcset 이 고르지 않게 목록(manifest)에는 넣지 않는다 */
export const SMALL_THUMBS = { width: 240, names: ['notice-briefing-a', 'notice-briefing-b', 'notice-event-a', 'notice-event-b'] };

/** 원본 가운데를 ratio 비율로, 들어가는 가장 큰 크기의 scale 배만큼 자른다. */
function fitCrop(meta, { ratio: [rw, rh], scale }) {
  const full = Math.min(meta.width / rw, meta.height / rh);
  const w = Math.round(full * rw * scale);
  const h = Math.round((w * rh) / rw);
  return [Math.round((meta.width - w) / 2), Math.round((meta.height - h) / 2), w, h];
}

async function main() {
  // 원본이 하나라도 없으면 결과물을 지우기 전에 없는 파일을 모두 알리고 멈춘다(대신 쓸 원본은 없다).
  const missing = [...new Set(IMAGES.map((img) => img.v2.file))].filter((file) => !existsSync(path.join(SOURCE_V2, file)));
  if (missing.length) {
    throw new Error(`시안 V2 원본이 없습니다(images/source/v2): ${missing.join(', ')}. 원본을 넣고 다시 실행하세요.`);
  }
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  const manifest = {};
  const rows = [];
  for (const img of IMAGES) {
    const src = path.join(SOURCE_V2, img.v2.file);
    const meta = await sharp(src).metadata();
    const crop = img.v2.crop ?? fitCrop(meta, img.v2.fit);
    const [left, top, width, height] = crop;
    if (left < 0 || top < 0 || left + width > meta.width || top + height > meta.height) {
      throw new Error(`${img.name}: 자르기 영역이 원본(${meta.width}×${meta.height}) 밖입니다.`);
    }
    const widths = img.widths.filter((w) => w <= width);
    if (widths.length === 0) throw new Error(`${img.name}: 자른 폭(${width})보다 작은 폭이 없습니다(키우지 않는다).`);
    if (widths.length < img.widths.length) widths.push(width);
    const sizes = [];
    for (const w of SMALL_THUMBS.names.includes(img.name) ? [SMALL_THUMBS.width, ...widths] : widths) {
      const h = Math.round((w * height) / width);
      const base = sharp(src).extract({ left, top, width, height }).resize(w, h, { kernel: 'lanczos3' });
      const avif = await base.clone().avif(AVIF).toBuffer();
      const webp = await base.clone().webp(WEBP).toBuffer();
      await writeFile(path.join(OUT_DIR, `${img.name}-${w}.avif`), avif);
      await writeFile(path.join(OUT_DIR, `${img.name}-${w}.webp`), webp);
      if (widths.includes(w)) sizes.push({ w, h, avif: avif.length, webp: webp.length });
      rows.push(`${img.name}-${w}  ${w}×${h}  avif ${(avif.length / 1024).toFixed(1)}KB  webp ${(webp.length / 1024).toFixed(1)}KB`);
    }
    manifest[img.name] = {
      ratio: [width, height],
      widths,
      bytes: Object.fromEntries(sizes.map((s) => [s.w, { avif: s.avif, webp: s.webp }])),
      source: `v2/${img.v2.file}`,
      note: img.note,
    };
  }
  await writeFile(
    MANIFEST,
    `${JSON.stringify({ $comment: 'npm run images 가 만든다(scripts/images.mjs). 직접 고치지 않는다.', images: manifest }, null, 2)}\n`,
  );
  const files = await readdir(OUT_DIR);
  console.log(rows.join('\n'));
  console.log(`\n${files.length}개 파일 → public/img, 목록 → src/data/image-manifest.json`);
}

await main();

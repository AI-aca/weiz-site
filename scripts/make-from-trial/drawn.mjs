/**
 * 자료로 만들기 시험 도구의 그림 막이(채점 #320 −1 · 총괄 12-22 msg_84314e88c570 4번).
 *
 * 이 도구(Node)에는 얼굴 찾기가 없다. 그래서 묶음 목록의 표시(pics: "drawn" · extra)만 믿지 않고, AI 에 그림으로 가는 바이트는
 * 모두 아래 두 가지를 지나야 보낸다. 하나라도 어긋나면 부르기 전에 멈춘다(보내지 않음).
 *   1) 묶음 폴더가 고정 폴더(DRAWN_ROOTS — 프로그램이 그린 묶음만 두는 곳) 가운데 하나다. --fixtures 로 다른 폴더를 주면 거절.
 *   2) 파일 바이트의 sha256 이 저장소에 적힌 고정 목록(DRAWN_SHA256)과 같다. 목록에 없는 파일 · 바뀐 파일은 거절.
 *      문서 속 그림(pics: "drawn")은 꺼낸 그림 한 장 한 장의 sha256 도 DRAWN_PIC_SHA256 에 있어야 보낸다.
 * 목록에 넣은 그림은 사람이 눈으로 본 것(사람 · 얼굴 · 사진 없음 — 글자 · 표 · 색 네모뿐)이다. 목록을 늘리려면 저장소 고침(검토)을 거친다.
 *
 * 막이를 거치는 것: 그림으로 가는 본 파일(png · jpg · webp · pdf · scanpdf — PDF 는 통째로 가므로 속 그림도 함께 간다),
 * 올린 글자 그림(extra), 그림을 보내는 문서(pics: "drawn")와 그 속 그림. 그림을 보내지 않는 워드 · 한글(글자만)은 거치지 않는다.
 */
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const QA = path.join(os.homedir(), 'weiz-qa');
/** 그림을 보낼 수 있는 고정 묶음 폴더(이름 → 경로). 둘 다 저장소 밖, 프로그램이 만든 [가짜] 묶음 */
export const DRAWN_ROOTS = Object.freeze({
  'make-from-fixtures': path.join(QA, 'make-from-fixtures'),
  'make-from-fixtures-f14': path.join(QA, 'make-from-fixtures-f14'),
});
/** 고정 목록: "<묶음 폴더 이름>/<폴더 안 경로>" → sha256. F1~F13 값은 묶음의 fixtures.json · 파일 바이트와 12-22 에 맞춰 봄 */
export const DRAWN_SHA256 = Object.freeze({
  'make-from-fixtures/files/F3-briefing.pdf': '4e8644f30ef1f33c70e743411e1d5737a2e646cc64d3ad4dfbc5e471e574680e',
  'make-from-fixtures/files/F4-meeting-capture.png': '89f2b9893fa080bb6809e464047500db866fbc8444404cb3952b538e3f737576',
  'make-from-fixtures/files/F5-closure-scan.pdf': 'd238736a18567637ad42821b982827bd37955ba1c34f9643b4a4450913cc07ca',
  'make-from-fixtures/files/F6-newsletter-photo.jpg': '754597f5b77e8e1d459cd579664dec615e7f3afea4608937f850596b644018d3',
  'make-from-fixtures/files/F10-admission.pdf': 'b71ed78c4bd74d7caf8ff7cd48c6060a84f779ab9c480f93c541f82a10cb5127',
  'make-from-fixtures/files/F12-worksheet.jpg': '0246727415fff04638dc011e03271c9bd8954f76e590836fcce9d2623e6395b2',
  // F14(build-f14.mjs — sharp 로 그린 글자 그림 2장이 든 워드)
  'make-from-fixtures-f14/files/F14-poster-docx.docx': 'fbbc41f8685c23ddff8a5415d35704c377a6acf38a09eb887b5308e0010db84a',
});
/** 문서 속 그림(꺼낸 바이트) sha256 — F14 포스터 · 오시는 길 */
export const DRAWN_PIC_SHA256 = Object.freeze(['6efdf6ff703cae4a69a7da0cbeca037101f8f4d4ec3654697d36911fd6db8aed', 'e7ee330650eb59b47a89abeb6d08c528c6c6258efaf52d08e8cec648f360b56a']);

/** 본 파일을 통째로 그림 · PDF 로 보내는 형식 */
export const IMAGE_TYPES = Object.freeze(['png', 'jpg', 'jpeg', 'webp', 'pdf', 'scanpdf']);

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const real = (p) => {
  try {
    return realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
};
const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/**
 * 묶음 폴더 하나의 막이. roots · files · pics 는 시험만 바꾼다(실제 판은 기본값 — 저장소의 고정 목록).
 * 돌려줌: { root(고정 폴더 이름 | null), file(rel, bytes) — 어긋나면 던짐, pic(bytes) — 목록에 있으면 true }
 */
export function drawnGuard({ root, roots = DRAWN_ROOTS, files = DRAWN_SHA256, pics = DRAWN_PIC_SHA256 }) {
  const at = real(root);
  const name = Object.keys(roots).find((k) => samePath(real(roots[k]), at)) ?? null;
  const picSet = new Set(pics);
  return {
    root: name,
    file(rel, bytes) {
      if (!name) throw new Error(`그림 막이: 묶음 폴더 ${root} 는 그림을 보낼 수 있는 고정 폴더(${Object.values(roots).join(' · ')})가 아닙니다 — 보내지 않고 멈춤`);
      const norm = path.posix.normalize(String(rel).replace(/\\/g, '/'));
      if (path.posix.isAbsolute(norm) || norm.startsWith('../') || norm === '..') throw new Error(`그림 막이: ${rel} 은 묶음 폴더 밖입니다 — 보내지 않고 멈춤`);
      const want = files[`${name}/${norm}`];
      if (!want) throw new Error(`그림 막이: ${name}/${norm} 은 고정 목록(sha256)에 없습니다 — 보내지 않고 멈춤`);
      if (sha256(bytes) !== want) throw new Error(`그림 막이: ${name}/${norm} 의 sha256 이 고정 목록과 다릅니다(바뀐 파일) — 보내지 않고 멈춤`);
    },
    pic: (bytes) => picSet.has(sha256(bytes)),
  };
}

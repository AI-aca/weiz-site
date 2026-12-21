/**
 * 가림 기록과 가리기 화면의 안내 문구(화면 없이 시험할 수 있는 순수 함수).
 *
 * 가림 기록은 사진마다 숫자만 남긴다: 얼굴 스티커 수 · 네모 수 · 자동으로 놓인 수 · 가린 곳 없음 표시.
 * 글에는 template_data.photo_checks: [{ url, faces, boxes, auto, none }] 로 저장한다(계획서 1-F, 연결은 M3).
 * 숫자뿐이라 공개 열에 실려도 개인정보가 아니다. 사진 · 좌표 · 원본 정보는 남기지 않는다.
 */
import type { Mark } from './geometry.ts';

export interface MaskRecord {
  /** 얼굴 스티커 수 */
  faces: number;
  /** 네모 가리개 수 */
  boxes: number;
  /** 그중 자동 찾기로 놓인 스티커 수(사람이 확인한 것 포함) */
  auto: number;
  /** 가린 곳 없음("이 사진에는 사람 얼굴과 이름이 없습니다"에 표시하고 올림) */
  none: boolean;
}

export interface PhotoCheck extends MaskRecord {
  /** 올라간(가린) 사진의 공개 주소 */
  url: string;
}

export function maskRecord(marks: readonly Mark[]): MaskRecord {
  const faces = marks.filter((m) => m.kind === 'face').length;
  const boxes = marks.filter((m) => m.kind === 'rect').length;
  const auto = marks.filter((m) => m.kind === 'face' && m.fromAuto).length;
  return { faces, boxes, auto, none: faces + boxes === 0 };
}

export function photoCheck(url: string, record: MaskRecord): PhotoCheck {
  return { url, faces: record.faces, boxes: record.boxes, auto: record.auto, none: record.none };
}

const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10000;

/** 저장된 값이 가림 기록 모양인가(숫자 범위 · 가린 곳 없음 표시와 수가 맞는지까지) */
export function isPhotoCheck(v: unknown): v is PhotoCheck {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  if (typeof o.url !== 'string' || !o.url) return false;
  if (!count(o.faces) || !count(o.boxes) || !count(o.auto) || typeof o.none !== 'boolean') return false;
  if (o.auto > o.faces) return false;
  return o.none === (o.faces + o.boxes === 0);
}

/** 저장된 photo_checks 를 읽는다. 모양이 틀린 줄은 버린다(없으면 빈 배열). */
export function readPhotoChecks(v: unknown): PhotoCheck[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isPhotoCheck).map((c) => photoCheck(c.url, c));
}

/** 사진 주소 가운데 가림 기록이 없는 것(공개 관문이 막을 것, M3) */
export function uncheckedUrls(urls: readonly string[], checks: readonly PhotoCheck[]): string[] {
  const done = new Set(checks.map((c) => c.url));
  return urls.filter((u) => !done.has(u));
}

/** 확인 화면에 쓰는 기록 한 줄: "얼굴 4 · 네모 1 · 자동 1" / "가린 곳 없음" */
export function recordText(r: MaskRecord): string {
  if (r.none) return '가린 곳 없음';
  const parts = [`얼굴 ${r.faces}`, `네모 ${r.boxes}`];
  if (r.auto > 0) parts.push(`자동 ${r.auto}`);
  return parts.join(' · ');
}

/**
 * 원장님 확인 화면 · 사진 칸의 기록 배지(계획서 Kc7Lq2Wx9Tn4Rb8 9-3 그대로): "얼굴 3 · 이름 1 · 자동 2" / "가린 곳 없음 — 올린 관리자 확인".
 * 자동은 자동 찾기가 놓은 얼굴 스티커 수(사람이 확인한 것 포함) — 0이면 쓰지 않는다. 이름은 네모 가리개 수.
 */
export function badgeText(r: MaskRecord): string {
  if (r.none) return NONE_BADGE;
  const parts: string[] = [];
  if (r.faces) parts.push(`얼굴 ${r.faces}`);
  if (r.boxes) parts.push(`이름 ${r.boxes}`);
  if (r.auto) parts.push(`자동 ${r.auto}`);
  return parts.join(' · ');
}
/** W-HUB 가 보낸 내신 우수자 그림(가리기 대상 아님 — template-gate.ts whubImage) */
export const WHUB_BADGE = 'W-HUB 에서 받은 그림';
// 확인한 사람은 화면의 역할 이름으로(관리자 점검 1219 C-7 — 관리자 화면에 "선생님"이라는 역할이 없다. 계획서 9-3 의 "선생님 확인"을 바꿈)
export const NONE_BADGE = '가린 곳 없음 — 올린 관리자 확인';

/** 기록을 사진 차례대로 다시 세운다: 사진에 없는 줄은 버리고, 같은 주소가 여럿이면 처음 것만(사진을 빼거나 순서를 바꿀 때 기록도 같이) */
export function orderChecks(urls: readonly string[], checks: readonly PhotoCheck[]): PhotoCheck[] {
  const byUrl = new Map<string, PhotoCheck>();
  for (const c of checks) if (!byUrl.has(c.url)) byUrl.set(c.url, c);
  const out: PhotoCheck[] = [];
  const seen = new Set<string>();
  for (const u of urls) {
    const c = byUrl.get(u);
    if (c && !seen.has(u)) {
      out.push(photoCheck(u, c));
      seen.add(u);
    }
  }
  return out;
}

// ---- 가리기 화면 문구 ----

/** 자동으로 놓고 아직 사람이 손대지 않은 수 */
export const pendingAuto = (marks: readonly Mark[]): number => marks.filter((m) => m.auto).length;

/** 가린 수 한 줄 */
export function countLine(marks: readonly Mark[]): string {
  const r = maskRecord(marks);
  if (r.none) return '아직 가린 곳이 없습니다.';
  const parts: string[] = [];
  if (r.faces) parts.push(`얼굴 ${r.faces}곳`);
  if (r.boxes) parts.push(`네모 ${r.boxes}곳`);
  return `${parts.join(' · ')} 가림`;
}

/** 확인 표시 문구. 가린 곳이 없으면 "얼굴과 이름이 없다"고 확인한다. */
export function confirmLabel(marks: readonly Mark[]): string {
  return marks.length === 0 ? '이 사진에는 사람 얼굴과 이름이 없습니다' : '이 사진의 얼굴과 이름을 모두 가렸습니다';
}

/**
 * 올리기 관문(한 곳). 올리는 함수(upload)가 맨 앞에서 이것을 다시 검사하고, 화면 버튼 상태는 이 결과를 보여 줄 뿐이다.
 * 어떤 길(버튼 · 물음 답 · 키보드)로 와도 아래 조건을 모두 다시 본다. null 이면 올려도 된다.
 *   loading   사진을 아직 열지 않음
 *   busy      만드는 중
 *   detecting 자동 찾기가 도는 중(끝나거나 실패 · 시간 초과 뒤에 풀림)
 *   ask       물음 상자가 떠 있음(답하기 전에는 아래 [이 사진 올리기]로 올라가지 않음)
 *   unchecked 확인 표시 없음
 *   changed   확인 표시 뒤 가린 곳이 바뀜(다시 확인)
 *   auto      자동으로 놓고 확인하지 않은 곳이 있는데, 지금 가린 모양 그대로 "그대로 올리기"라고 답하지 않음
 */
export interface UploadState {
  loaded: boolean;
  busy: boolean;
  detecting: boolean;
  askOpen: boolean;
  checked: boolean;
  /** 확인 표시를 했을 때의 가린 모양(markSignature) */
  checkedFor: string | null;
  /** 지금 가린 모양 */
  current: string;
  pendingAuto: number;
  /**
   * 이번 올리기 한 번에만 쓰는 답: 자동 미확인 물음에 "그대로 올리기"라고 답한 그 물음의 가린 모양.
   * 화면 쪽에 남겨 두지 않는다 — 관문을 통과하지 못하거나 올리기가 실패하면 답도 사라져, 다음 올리기는 다시 묻는다.
   */
  autoAcceptedFor: string | null;
}

export type UploadBlock = 'loading' | 'busy' | 'detecting' | 'ask' | 'unchecked' | 'changed' | 'auto';

export function uploadBlock(s: UploadState): UploadBlock | null {
  if (!s.loaded) return 'loading';
  if (s.busy) return 'busy';
  if (s.detecting) return 'detecting';
  if (s.askOpen) return 'ask';
  if (!s.checked) return 'unchecked';
  if (s.checkedFor === null || s.checkedFor !== s.current) return 'changed';
  if (s.pendingAuto > 0 && s.autoAcceptedFor !== s.current) return 'auto';
  return null;
}

/** 가린 모양(종류 · 자리 · 크기). 이 값이 바뀌면 확인을 다시 받는다. 자동 스티커를 "확인"만 한 것은 모양이 같다. */
export function markSignature(marks: readonly Mark[]): string {
  return marks.map((m) => `${m.kind}:${Math.round(m.cx)},${Math.round(m.cy)},${Math.round(m.w)},${Math.round(m.h)}`).join('|');
}

/**
 * 물음이 묻는 상태: 가린 모양 + 아직 확인하지 않은 자동 스티커. 이 값이 물음을 띄울 때와 달라지면 물음을 닫는다
 * (가린 곳이 바뀜 · 점선 스티커를 하나라도 확인함 — 물음의 숫자와 화면 안내가 어긋나지 않게).
 */
export function askState(marks: readonly Mark[]): string {
  return `${markSignature(marks)}#${marks
    .filter((m) => m.auto)
    .map((m) => m.id)
    .join(',')}`;
}

export const RECHECK = '가린 곳이 바뀌어 다시 확인이 필요합니다. 사진을 다시 보고 확인 칸에 표시해 주세요.';
export const ANSWER_FIRST = '위의 물음에 먼저 답해 주세요.';
export const DETECT_WAIT = '얼굴을 찾는 중입니다. 끝나면 올릴 수 있습니다.';
/**
 * 자동 찾기를 기다리는 시간(ms). 넘으면 손으로 가리기로 안내하고 올리기를 푼다(M2 에서 정함, docs/08).
 * 근거: 처음 한 번 받는 파일이 약 15.5MB(WASM 14.0MB · 모델 1.0MB · JS 0.5MB, 압축 전 16,242,116바이트). 휴대폰 LTE 약 10Mbps 면 받기 약 13초,
 * 열기 · 찾기(전체 1번 + 4조각)는 데스크톱 헤드리스 Chromium 에서 첫 장 약 2초(휴대폰 값은 미확인)라 합쳐 약 15초에 여유를 더했다.
 * 시간이 넘어도 받기는 뒤에서 이어지고(detect.ts) 다음 장부터 바로 찾는다. 기다리는 동안에도 손으로 가릴 수 있다.
 */
export const DETECT_TIMEOUT_MS = 20000;

export const pendingLine = (n: number): string => `자동으로 놓은 ${n}곳을 확인해 주세요. 점선 스티커를 누르면 확인됩니다. 키보드는 Enter 로 확인하고 Delete 로 뺍니다.`;
export const pendingAsk = (n: number): string => `자동으로 놓은 ${n}곳을 확인하지 않았습니다. 그대로 올리겠습니까?`;
export const NEED_CONFIRM = '얼굴과 이름을 모두 가렸는지 확인하고, 위의 확인 칸에 표시해 주세요.';
/**
 * 공책 사진 글(학습노트 및 우수일기)의 가리기 창: 확인 칸 위 한 줄. 막지 않는다(계획서 Kc7Lq2Wx9Tn4Rb8 3-3).
 * 그 밖 글 갈래에서는 보이지 않는다(tool.ts MaskToolOptions.notebook — 얼굴 수와 관계없이 글 갈래로 정함).
 */
export const NOTEBOOK_ASK = '공책 · 교재에 적힌 이름 · 학교도 [네모]로 가려 주세요.';
/** 여러 장을 차례로 가릴 때: 이 사진만 건너뛰기 · 남은 사진 모두 그만두기 */
export const BATCH_TEXT = {
  skip: '이 사진 건너뛰기',
  stop: '그만두기',
  skipAsk: '가린 내용이 사라지고 이 사진은 올라가지 않습니다. 다음 사진으로 넘어가겠습니까?',
  stopAsk: '가린 내용이 사라지고 이 사진과 남은 사진은 올라가지 않습니다. 그만두겠습니까?',
  /** 가린 곳이 없는 장에서 그만두기 — 남은 장이 있을 때만 묻는다 */
  stopAskPlain: (left: number) => `이 사진과 남은 사진 ${left}장은 올라가지 않습니다. 그만두겠습니까?`,
} as const;
export const CLOSE_ASK = '가린 내용이 사라지고 이 사진은 올라가지 않습니다. 닫겠습니까?';
/**
 * 그림 갈래 물음(원장님 요구 2026-12-22 "문장 중심 사진(이미지)이면 문장으로 올려야"): AI 가 읽지 않은 그림(글쓰기 화면에 바로 올린 그림)은
 * 글자 중심 그림(포스터 · 안내문 캡처 · 표 사진)인지 사진인지 모르므로 가리기 창 맨 위에서 묻는다(tool.ts MaskToolOptions.kindAsk).
 * [글로 옮기기]를 누르면 이 그림은 사진으로 올리지 않는다. [이 사진 올리기]로 마치면 사진으로 넣는다.
 */
export const KIND_ASK = {
  // 원장님 요구 문구 "이 그림은 글로 옮길까요, 사진으로 넣을까요"를 관리 화면 말투(합쇼체 — mask-detect.test.ts 말투 검사)로
  question: '이 그림을 글로 옮기겠습니까, 사진으로 넣겠습니까?',
  help: '포스터 · 안내문 · 표처럼 글자가 중심인 그림은 글로 옮깁니다.',
  text: '글로 옮기기',
  photo: '사진으로 넣기',
} as const;
/**
 * 가리기 창의 그림 갈래 물음(KIND_ASK)에서 [글로 옮기기]를 고른 그림 — 글쓰기 화면 사진 칸 위 한 상자(editor/photos.ts textPicNote).
 * 글쓰기 화면은 그림의 글자를 읽지 않는다. AI 가 읽는 길은 [자료로 만들기]다(그림 파일은 화면 메모리에만 — 다른 화면으로 넘기지 않는다).
 */
export const TEXT_PIC_TEXT = {
  title: (n: number) => `글로 옮길 그림 ${n}장 — 사진으로 넣지 않았습니다`,
  ai: '[자료로 만들기]에서 이 그림을 올리면 AI 가 글자를 읽어 칸과 본문으로 옮깁니다. 이 화면의 그림은 넘어가지 않으니 자료로 만들기에서 다시 골라 주세요.',
  off: 'AI 를 쓸 수 없어 그림의 글자를 읽지 못합니다. 그림에 적힌 내용은 본문에 직접 적어 주세요.',
  link: '자료로 만들기에서 글로 옮기기',
  clear: '이 안내 닫기',
} as const;

/** 자동으로 찾은 얼굴이 이만큼 이상이면 뒤쪽 줄 안내를 한 문장 더한다(사람이 많은 사진은 뒤쪽의 작은 얼굴을 놓치기 쉽다 — 채점 20명 장면 12/20) */
export const CROWD_MIN = 6;
const CROWD_TEXT = '사람이 많은 사진은 뒤쪽의 작은 얼굴을 놓치기 쉽습니다. [크게 보기]로 뒤쪽 줄까지 확인해 주세요.';

export const DETECT_TEXT = {
  running: '얼굴을 자동으로 찾는 중입니다. 그동안 직접 가려도 됩니다. 찾기가 끝나면 올릴 수 있습니다.',
  zero: '얼굴을 찾지 못했습니다. 작거나 옆을 본 얼굴은 못 찾을 수 있습니다. 사진을 크게 보며 직접 확인해 주세요.',
  failed: '자동으로 찾지 못했습니다. 직접 가려 주세요.',
  /** 찾은 곳이 모두 이미 가려져 있을 때(찾는 동안 손으로 가림) — 놓은 스티커 없음 */
  covered: (n: number): string =>
    `자동으로 찾은 얼굴 ${n}곳은 모두 이미 가려져 있습니다. 사진을 크게 보며 한 번 더 확인해 주세요.` + (n >= CROWD_MIN ? ` ${CROWD_TEXT}` : ''),
  crowd: CROWD_TEXT,
  found: (n: number): string =>
    `얼굴 ${n}곳에 스티커를 자동으로 놓았습니다. 놓치거나 어긋난 곳이 있을 수 있습니다. 사진을 크게 보며 확인해 주세요.` +
    (n >= CROWD_MIN ? ` ${CROWD_TEXT}` : ''),
} as const;

/** 크기 막대 화면 읽기 값 */
export const sizeText = (percent: number): string => `사진 짧은 변의 ${percent}%`;

/** 놓인 것의 화면 읽기 이름: "얼굴 가림 2, 자동으로 놓음" */
export function markName(marks: readonly Mark[], m: Mark): string {
  const same = marks.filter((x) => x.kind === m.kind);
  const n = same.indexOf(m) + 1;
  const base = m.kind === 'face' ? `얼굴 가림 ${n}` : `네모 가림 ${n}`;
  return m.auto ? `${base}, 자동으로 놓음 — 확인 필요` : base;
}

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

export const pendingLine = (n: number): string => `자동으로 놓은 ${n}곳을 확인하세요. 점선 스티커를 누르면 확인됩니다.`;
export const pendingAsk = (n: number): string => `자동으로 놓은 ${n}곳을 확인하지 않았습니다. 그대로 올릴까요?`;
export const NEED_CONFIRM = '얼굴과 이름을 모두 가렸는지 확인하고, 위의 확인 칸에 표시하세요.';
export const CLOSE_ASK = '가린 내용이 사라지고 이 사진은 올라가지 않습니다. 닫을까요?';

export const DETECT_TEXT = {
  running: '얼굴을 자동으로 찾는 중입니다. 기다리지 않고 바로 가려도 됩니다.',
  zero: '찾은 얼굴 없음 — 작거나 옆을 본 얼굴은 못 찾을 수 있습니다. 사진을 크게 보며 직접 확인하세요.',
  failed: '자동 찾기를 쓰지 못했습니다. 얼굴을 직접 눌러 가리세요.',
  found: (n: number) => `얼굴 ${n}곳에 스티커를 자동으로 놓았습니다. 놓치거나 어긋난 곳이 있을 수 있으니 사진을 크게 보며 확인하세요.`,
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

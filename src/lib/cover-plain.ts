/**
 * 글마다 "사진 위에 제목 얹지 않기"(원장님 결정 2026-12-25 — 포스터처럼 사진에 이미 글자가 많은 대표 사진).
 * 켠 글만 틀 자료(posts.template_data)에 cover_plain: true 를 적는다. 끈 글은 열쇠 자체가 없어 저장 모양이 예전 그대로다.
 * 새 DB 칸을 두지 않은 까닭: 방문자가 이미 읽는 칸이고, 안내 글 저장 함수 · 수정 요청 함수가 이 칸을 통째로 옮긴다.
 */
export const COVER_PLAIN_KEY = 'cover_plain';
/** 목록 조회 칸(틀 자료를 통째로 받지 않고 이 값만 — 'true' 또는 null) */
export const COVER_PLAIN_COLUMN = `${COVER_PLAIN_KEY}:template_data->>${COVER_PLAIN_KEY}`;

const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** 틀 자료에 켜져 있나 */
export const coverPlainOf = (data: unknown): boolean => record(data)?.[COVER_PLAIN_KEY] === true;

/** 틀 자료에 켬 · 끔을 적는다. 끄면 열쇠를 빼고, 그 열쇠뿐이던 자료는 null */
export function withCoverPlain(data: unknown, on: boolean): Record<string, unknown> | null {
  const base = record(data);
  if (on) return { ...(base ?? {}), [COVER_PLAIN_KEY]: true };
  if (!base || !(COVER_PLAIN_KEY in base)) return base;
  const rest = { ...base };
  delete rest[COVER_PLAIN_KEY];
  return Object.keys(rest).length ? rest : null;
}

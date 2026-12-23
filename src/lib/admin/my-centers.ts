/**
 * 맡은 센터(Item 166 — 센터 관리자 한 사람에게 여러 센터, 묶음 MC supabase/multi-center.sql).
 * 화면이 "이 사람이 이 센터를 다루나" · "글 쓸 때 고를 센터" · "전체 라벨"을 한 곳에서 정한다.
 * 실제 권한은 DB(can_manage — 대표 센터 + 더 맡은 센터)가 정하고, 화면은 보이기만 맞춘다.
 * 센터 1곳만 맡은 사람은 지금과 같다: 고르는 칸이 없고 늘 그 센터.
 */
import type { AdminContext, AdminRow, CenterLite } from './boot';

type AdminLike = Pick<AdminRow, 'role' | 'center_id'> & { center_ids?: readonly string[] };

/**
 * 통합(센터 없음)의 보기 이름 하나: 머리글 센터 고르기(boot.ts)와 글 · 자료의 센터 칸(write · posts · resource)이 같은 이름을 쓴다.
 * "5개 센터 공통" · "5개 센터 전체" 두 가지였다(마지막 훑어보기 1221b G6). 앞말 "통합"은 boot.ts COMMON_LABEL 과 같다
 */
export const HUB_LABEL = '통합 (5개 센터 전체)';

/** 센터 관리자가 맡은 센터 전체(대표 센터 포함). 총괄 관리자는 빈 목록(= 모든 센터) */
export function managedCenters(admin: AdminLike): string[] {
  if (admin.role === 'owner') return [];
  if (admin.center_ids?.length) return [...admin.center_ids];
  return admin.center_id ? [admin.center_id] : [];
}

/** 이 센터를 다루나: 총괄은 모든 센터(통합 null 포함), 센터 관리자는 맡은 센터만(통합 null 은 아님) */
export function managesCenter(admin: AdminLike, centerId: string | null | undefined): boolean {
  if (admin.role === 'owner') return true;
  return !!centerId && managedCenters(admin).includes(centerId);
}

/**
 * 고르기 칸 · 체크 상자에 쓰는 센터 이름: 숨긴 센터(is_visible = false)는 머리글 센터 고르기(boot.ts)와 같게 " (숨김)"을 붙인다.
 * 숨긴 센터를 지우지는 않는다 — 총괄은 숨긴 센터의 글 · 실적 · 계정도 다룰 수 있다(관리자 화면 걷기 12-23 2-1).
 */
export function centerLabel(c: Pick<CenterLite, 'name' | 'is_visible'>): string {
  return c.is_visible === false ? `${c.name} (숨김)` : c.name;
}

/**
 * 거르기 칸(실적 "보이는 센터" 등)에 보일 센터: 총괄은 모든 센터, 센터 관리자는 숨긴 센터를 뺀다 — 맡은 센터면 숨겼어도 남긴다(머리글과 같은 규칙).
 * 보이기만 정한다. 읽는 줄 · 권한은 그대로(DB 가 정한다).
 */
export function listedCenters(ctx: Pick<AdminContext, 'isOwner' | 'centers' | 'admin'>): CenterLite[] {
  if (ctx.isOwner) return ctx.centers;
  const mine = managedCenters(ctx.admin);
  return ctx.centers.filter((c) => c.is_visible !== false || mine.includes(c.id));
}

/** 글 · 설명회 · 실적을 쓸 때 센터를 고르는가: 총괄 · 여러 센터를 맡은 센터 관리자 */
export function canPickCenter(ctx: Pick<AdminContext, 'isOwner' | 'multi'>): boolean {
  return ctx.isOwner || !!ctx.multi;
}

/** 고르기 칸에 넣을 센터: 총괄은 모든 센터, 여러 센터를 맡은 센터 관리자는 맡은 센터만(센터 차례), 센터 1곳은 빈 목록 */
export function pickableCenters(ctx: Pick<AdminContext, 'isOwner' | 'multi' | 'centers' | 'admin'>): CenterLite[] {
  if (ctx.isOwner) return ctx.centers;
  if (!ctx.multi) return [];
  const mine = managedCenters(ctx.admin);
  return ctx.centers.filter((c) => mine.includes(c.id));
}

/**
 * 여러 센터 관리자가 "맡은 센터 전체"를 볼 때 목록을 거를 센터. 그 밖(총괄 · 센터를 고른 때 · 센터 1곳)은 null — 부르는 쪽이 지금처럼 ctx.scope 로 거른다.
 * 공개 글 · 공개 설명회는 DB 가 로그인한 누구에게나 돌려주므로(posts_read · events_read) 화면이 맡은 센터로 걸러야 남의 센터 줄이 섞이지 않는다(PR #257 채점 막음 2).
 */
export function mineWhenAll(ctx: Pick<AdminContext, 'isOwner' | 'scope' | 'admin'>): string[] | null {
  if (ctx.isOwner || ctx.scope) return null;
  const mine = managedCenters(ctx.admin);
  return mine.length ? mine : null;
}

/** PostgREST or 조건: 맡은 센터 + 통합 일정(설명회 고르기 — 센터를 고른 때의 "그 센터 + 통합"과 같은 꼴) */
export function mineOrCommon(mine: readonly string[]): string {
  return `center_id.in.(${mine.join(',')}),center_id.is.null`;
}

/** 머리글 "전체"를 고른 때의 말: 총괄은 5개 센터 전체, 센터 관리자는 맡은 센터 전체 */
export function allScopeLabel(ctx: Pick<AdminContext, 'isOwner'>): string {
  return ctx.isOwner ? '5개 센터 전체' : '맡은 센터 전체';
}

/**
 * 기기 보관본 · 자료로 만들기에서 넘어온 센터를 이 사람이 쓸 수 있는 값으로.
 * 총괄은 그대로. 센터 관리자는 맡은 센터면 그대로, 아니면 지금 보는 센터(센터 1곳이면 그 센터, 여러 센터의 "전체"면 null — 저장 전에 고르게 함).
 */
export function ownCenterOr(ctx: Pick<AdminContext, 'isOwner' | 'scope' | 'admin'>, centerId: string | null | undefined): string | null {
  if (ctx.isOwner) return centerId ?? null;
  if (centerId && managedCenters(ctx.admin).includes(centerId)) return centerId;
  return ctx.scope;
}

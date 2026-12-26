/**
 * 기한(draft.ts KEEP_DAYS)이 지나 버린 기기 보관본에만 있던 새 사진 · 첨부(어느 글에도 붙지 않은 보관함 파일) 정리.
 * 까닭: 수업 사진(얼굴을 가렸어도) · 공책 사진이 어느 글에도 붙지 않은 채 주소만 알면 열리는 상태로 기한 없이 남으면 안 된다.
 *
 * - 보관본을 버릴 때(draft.ts purgeExpired — 로그인 화면 · 관리자 화면을 열 때, 로그인 전일 수 있다) 그 보관본의 fresh(원본 · 작은 판 주소)를
 *   보관본 주인 관리자 몫으로 이 기기에 적어 둔다(주소만 — 글 내용은 남기지 않는다).
 * - 그 관리자가 로그인한 관리자 화면에서(boot.ts) 서버 글을 확인한 뒤, 서버에 저장된 어느 글에도 붙지 않은 파일만 지운다(removeMedia — 관리자의 보관함 권한).
 *   - 원장님: 모든 글을 읽을 수 있으므로 글을 읽어 확인한다.
 *   - 운영실: 다른 센터의 공개 전 글을 읽을 수 없다(posts_read). 그래서 센터와 상관없이 붙었는지만 알려 주는 DB 함수
 *     media_referenced(supabase/media-referenced.sql)로 확인이 된 때만 지운다. 함수가 없거나(운영 DB 적용 전 — 404 PGRST202) 실패하면 지우지 않는다.
 * - 붙었는지는 글자 그대로가 아니라 보관함 경로(pathFromPublicUrl — 쿼리 뗌 · 디코드)로 견준다.
 * - 지우지 않고 남기는 것: 서버 글에 붙은 파일, 이 관리자의 살아 있는(기한 안) 보관본이 쓰는 파일, 서버 확인 실패(다음에 다시),
 *   이 관리자가 다룰 수 없는 폴더(운영실은 자기 센터 폴더만 — 보관함 정책 can_manage), 보관함 주소가 아닌 것.
 *   잘못 지우는 것이 남기는 것보다 나쁘다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { pathFromPublicUrl, removeMedia } from '../media.ts';
import { liveFresh, readOrphans as read, writeOrphans as write } from './draft.ts';

/** 서버 글을 한 번에 받는 줄 수(PostgREST 기본 상한과 같게) · 최대 쪽 수 — 넘으면 확인 실패로 본다 */
const PAGE = 1000;
const MAX_PAGES = 20;

/** 운영실 확인 함수가 한 번에 받는 주소 수(SQL 의 상한과 같게) */
const RPC_MAX = 200;

/** 견줄 열쇠: 보관함 경로(쿼리 뗌 · 디코드). 보관함 주소가 아니면 null */
export const mediaPath = (url: unknown): string | null => {
  // 2048 자 넘는 주소는 견주지 않는다(= 지우지 않음) — DB 함수 media_path 와 같은 상한(어긋나 잘못 지우는 길이 없게)
  if (typeof url !== 'string' || url.length > 2048) return null;
  try {
    return pathFromPublicUrl(url);
  } catch {
    return null;
  }
};

/** 서버 글 칸(cover_url · images[].url/thumb · attachments[].url)의 보관함 경로 */
export function referencedUrls(rows: readonly Record<string, unknown>[]): Set<string> {
  const out = new Set<string>();
  const add = (v: unknown) => {
    const p = mediaPath(v);
    if (p) out.add(p);
  };
  for (const r of rows) {
    add(r.cover_url);
    for (const i of Array.isArray(r.images) ? r.images : []) {
      if (!i || typeof i !== 'object') continue;
      add((i as Record<string, unknown>).url);
      add((i as Record<string, unknown>).thumb);
    }
    for (const f of Array.isArray(r.attachments) ? r.attachments : []) if (f && typeof f === 'object') add((f as Record<string, unknown>).url);
  }
  return out;
}

/** 보관함 경로의 첫 폴더(센터 id 또는 common) */
export const folderOf = (url: string): string | null => mediaPath(url)?.split('/')[0] || null;

/**
 * 지울 것 고르기(순수): 서버 확인 결과(referenced — 보관함 경로, 실패면 null)가 있을 때만, 서버 글에 붙지 않았고
 * 살아 있는 보관본(live — 주소)이 쓰지 않으며 이 관리자가 다룰 수 있는 폴더의 보관함 파일. 견주기는 보관함 경로로.
 * 서버 확인 실패면 빈 목록.
 */
export function orphansToRemove(
  urls: readonly string[],
  referenced: ReadonlySet<string> | null,
  canFolder: (folder: string) => boolean,
  live: readonly string[] = [],
): string[] {
  if (!referenced) return [];
  const inUse = new Set(live.map(mediaPath).filter((p): p is string => !!p));
  return [...new Set(urls)].filter((url) => {
    const path = mediaPath(url);
    const folder = path?.split('/')[0] || null;
    return path !== null && folder !== null && canFolder(folder) && !referenced.has(path) && !inUse.has(path);
  });
}

/** 원장님: 서버 글 전체의 파일 경로(실패 · 너무 많음이면 null) */
async function serverUrls(supabase: SupabaseClient): Promise<Set<string> | null> {
  const rows: Record<string, unknown>[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await supabase
      .from('posts')
      .select('id,cover_url,images,attachments')
      .order('id')
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error || !Array.isArray(data)) return null;
    rows.push(...(data as Record<string, unknown>[]));
    if (data.length < PAGE) return referencedUrls(rows);
  }
  return null;
}

/**
 * 운영실: 넘긴 주소 가운데 어느 글에라도 붙은 것을 DB 함수(media_referenced, 센터와 무관 — security definer)로 묻는다.
 * 함수가 없거나(운영 DB 적용 전) 실패하면 null(지우지 않음).
 */
async function rpcReferenced(supabase: SupabaseClient, urls: readonly string[]): Promise<Set<string> | null> {
  const out = new Set<string>();
  for (let i = 0; i < urls.length; i += RPC_MAX) {
    const { data, error } = await supabase.rpc('media_referenced', { urls: urls.slice(i, i + RPC_MAX) });
    if (error || !Array.isArray(data)) return null;
    for (const u of data) {
      const p = mediaPath(u);
      if (p) out.add(p);
    }
  }
  return out;
}

/**
 * 공개 글 수정 요청(묶음 ER supabase/edit-requests.sql)이 쓰는 파일 경로 — 요청은 아직 글에 붙지 않았지만 반영되면 글이 된다.
 * 이 관리자가 읽을 수 있는 요청만(총괄 전부, 센터 관리자는 자기 센터). 표가 없으면(적용 전) 빈 목록, 그 밖의 실패는 null(지우지 않음).
 */
async function requestUrls(supabase: SupabaseClient): Promise<Set<string> | null> {
  const { data, error } = await supabase.from('post_edit_requests').select('post_values').limit(1000);
  if (error) return error.code === 'PGRST205' || error.code === '42P01' ? new Set() : null;
  // 1000줄을 다 받았으면 남은 줄이 있을 수 있다 — 모르는 채 지우지 않게 이번에는 건너뛴다(PR #259 채점 권고 1)
  if (!Array.isArray(data) || data.length >= 1000) return null;
  return referencedUrls(data.map((r) => ((r as { post_values?: unknown }).post_values ?? {}) as Record<string, unknown>));
}

/**
 * 버린 글(이 기기에 남은 글 버리기 · 로그아웃)에만 있던 새 파일 지우기. 저장의 답을 잃은 글은 화면이 모르는 채 서버에 있을 수 있어
 * 화면이 아는 글만 보고 지우면 그 글의 사진이 사라진다 — 서버의 글 · 수정 요청에 붙지 않은 것을 확인한 뒤에만 지우고, 확인하지 못하면 적어 두고 다음에 한다.
 */
export async function dropFresh(supabase: SupabaseClient, admin: Parameters<typeof sweepOrphans>[1], urls: Iterable<string>): Promise<void> {
  const list = [...urls];
  if (!list.length) return;
  write(admin.id, [...read(admin.id), ...list]);
  await sweepOrphans(supabase, admin).catch(() => 0);
}

/**
 * 로그인한 관리자 몫으로 적어 둔 주소를 정리한다(boot.ts — 화면을 그린 뒤 조용히). 지운 수를 돌려준다.
 * 지운 것 · 서버 글에 붙은 것 · 살아 있는 보관본이 쓰는 것 · 다룰 수 없는 폴더 · 보관함 주소가 아닌 것은 목록에서 뺀다(뒤의 넷은 지우지 않음 —
 * 살아 있는 보관본의 파일은 그 보관본이 기한을 넘기면 다시 적힌다).
 * 서버 확인 실패 · 지우기 실패는 목록에 남겨 다음에 다시 한다.
 */
export async function sweepOrphans(
  supabase: SupabaseClient,
  admin: { id: string; role: string; center_id: string | null; center_ids?: readonly string[] },
): Promise<number> {
  const urls = read(admin.id);
  if (!urls.length) return 0;
  const isOwner = admin.role === 'owner';
  // 센터 관리자: 맡은 센터(대표 · 더 맡은 센터 — 묶음 MC) 폴더만(보관함 정책 can_manage 와 같음)
  const mine = admin.center_ids?.length ? admin.center_ids : [admin.center_id];
  const canFolder = (folder: string) => isOwner || (folder !== 'common' && mine.includes(folder));
  // 운영실은 자기가 다룰 수 있는 폴더의 주소만 함수에 묻는다(그 밖은 어차피 지우지 않음)
  const referenced = isOwner ? await serverUrls(supabase) : await rpcReferenced(supabase, urls.filter((u) => folderOf(u) !== null && canFolder(folderOf(u)!)));
  if (!referenced) return 0;
  // 수정 요청이 쓰는 파일도 붙은 것으로 본다(못 읽으면 이번에는 지우지 않음)
  const asked = await requestUrls(supabase);
  if (!asked) return 0;
  for (const p of asked) referenced.add(p);
  const remove = orphansToRemove(urls, referenced, canFolder, liveFresh(admin.id));
  const failed: string[] = [];
  for (const url of remove) if (!(await removeMedia(supabase, url).catch(() => false))) failed.push(url);
  // 그 사이 다른 탭이 더 적었을 수 있다: 지금 목록에서 이번에 본 주소만 빼고 실패한 것은 남긴다
  const seen = new Set(urls);
  write(admin.id, [...read(admin.id).filter((u) => !seen.has(u)), ...failed]);
  return remove.length - failed.length;
}

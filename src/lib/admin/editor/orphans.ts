/**
 * 기한(draft.ts KEEP_DAYS)이 지나 버린 기기 보관본에만 있던 새 사진 · 첨부(어느 글에도 붙지 않은 보관함 파일) 정리.
 * 까닭: 수업 사진(얼굴을 가렸어도) · 공책 사진이 어느 글에도 붙지 않은 채 주소만 알면 열리는 상태로 기한 없이 남으면 안 된다.
 *
 * - 보관본을 버릴 때(draft.ts purgeExpired — 로그인 화면 · 관리자 화면을 열 때, 로그인 전일 수 있다) 그 보관본의 fresh(원본 · 작은 판 주소)를
 *   보관본 주인 관리자 몫으로 이 기기에 적어 둔다(주소만 — 글 내용은 남기지 않는다).
 * - 그 관리자가 로그인한 관리자 화면에서(boot.ts) 서버 글을 확인한 뒤, 서버에 저장된 어느 글에도 붙지 않은 파일만 지운다(removeMedia — 관리자의 보관함 권한).
 * - 지우지 않고 남기는 것: 서버 글(임시저장 · 확인 대기 · 공개 등 보이는 모든 글)에 붙은 파일, 서버 확인 실패(다음에 다시),
 *   이 관리자가 다룰 수 없는 폴더(운영실은 자기 센터 폴더만 — 보관함 정책 can_manage), 보관함 주소가 아닌 것.
 *   잘못 지우는 것이 남기는 것보다 나쁘다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { pathFromPublicUrl, removeMedia } from '../media.ts';
import { readOrphans as read, writeOrphans as write } from './draft.ts';

/** 서버 글을 한 번에 받는 줄 수(PostgREST 기본 상한과 같게) · 최대 쪽 수 — 넘으면 확인 실패로 본다 */
const PAGE = 1000;
const MAX_PAGES = 20;

/** 서버 글 칸(cover_url · images[].url/thumb · attachments[].url)의 보관함 주소 */
export function referencedUrls(rows: readonly Record<string, unknown>[]): Set<string> {
  const out = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === 'string' && v) out.add(v);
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
export const folderOf = (url: string): string | null => pathFromPublicUrl(url)?.split('/')[0] || null;

/**
 * 지울 것 고르기(순수): 서버 확인 결과(referenced — 실패면 null)가 있을 때만, 서버 글에 붙지 않았고 이 관리자가 다룰 수 있는 폴더의 보관함 파일.
 * 서버 확인 실패면 빈 목록.
 */
export function orphansToRemove(urls: readonly string[], referenced: ReadonlySet<string> | null, canFolder: (folder: string) => boolean): string[] {
  if (!referenced) return [];
  return [...new Set(urls)].filter((url) => {
    const folder = folderOf(url);
    return folder !== null && canFolder(folder) && !referenced.has(url);
  });
}

/** 이 관리자가 볼 수 있는 서버 글의 파일 주소(실패 · 너무 많음이면 null) */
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
 * 로그인한 관리자 몫으로 적어 둔 주소를 정리한다(boot.ts — 화면을 그린 뒤 조용히). 지운 수를 돌려준다.
 * 지운 것 · 서버 글에 붙은 것 · 다룰 수 없는 폴더 · 보관함 주소가 아닌 것은 목록에서 뺀다(뒤의 셋은 지우지 않음).
 * 서버 확인 실패 · 지우기 실패는 목록에 남겨 다음에 다시 한다.
 */
export async function sweepOrphans(supabase: SupabaseClient, admin: { id: string; role: string; center_id: string | null }): Promise<number> {
  const urls = read(admin.id);
  if (!urls.length) return 0;
  const referenced = await serverUrls(supabase);
  if (!referenced) return 0;
  const canFolder = (folder: string) => admin.role === 'owner' || (folder !== 'common' && folder === admin.center_id);
  const remove = orphansToRemove(urls, referenced, canFolder);
  const failed: string[] = [];
  for (const url of remove) if (!(await removeMedia(supabase, url).catch(() => false))) failed.push(url);
  // 그 사이 다른 탭이 더 적었을 수 있다: 지금 목록에서 이번에 본 주소만 빼고 실패한 것은 남긴다
  const seen = new Set(urls);
  write(admin.id, [...read(admin.id).filter((u) => !seen.has(u)), ...failed]);
  return remove.length - failed.length;
}

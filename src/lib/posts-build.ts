/**
 * 글(posts) 빌드 시 조회. 발행된 글을 한 번 읽어 글마다 정적 페이지를 만든다(검색 노출, docs/12).
 * Supabase 설정이 없거나 표가 없거나 조회에 실패하면 빈 목록 → 글 페이지 없이 빌드가 성공한다.
 * 브라우저 스크립트에서는 import 하지 않는다(supabase-js 를 정적으로 끌어와 첫 화면 JS 가 커진다). 브라우저 조회는 posts-data.ts.
 */
import { getSupabase } from './supabase';
import { POST_COLUMNS, comparePosts, toPost, type Post, type PostType } from './posts';
import { inScope, type Scope } from './posts-data';

let built: Promise<Post[]> | undefined;

async function loadBuilt(): Promise<Post[]> {
  const sb = getSupabase();
  if (!sb) return [];
  try {
    const { data, error } = await sb
      .from('posts')
      .select(POST_COLUMNS)
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(5000);
    if (error || !data) {
      console.warn(`[posts] 빌드 시 글 조회 실패 → 글 페이지 없이 빌드 (${error?.message ?? '응답 없음'})`);
      return [];
    }
    return (data as Record<string, unknown>[]).map(toPost).filter((p) => p.title.trim() !== '' && p.published_at);
  } catch (err) {
    console.warn(`[posts] 빌드 시 글 조회 실패 → 글 페이지 없이 빌드 (${err instanceof Error ? err.message : String(err)})`);
    return [];
  }
}

/** 빌드 한 번에 한 번만 조회한다. 발행된 글, 최신순. */
export function getBuiltPosts(): Promise<Post[]> {
  built ??= loadBuilt();
  return built;
}

/** 빌드 때 읽은 글 중 범위에 맞는 것(목록 정렬). */
export async function builtList(scope: Scope): Promise<Post[]> {
  return (await getBuiltPosts()).filter((p) => inScope(p, scope)).sort(comparePosts);
}

/** 정적 페이지가 있는 글 번호 전체(목록 링크가 정적 주소/대체 주소를 고를 때). */
export async function builtIds(): Promise<number[]> {
  return (await getBuiltPosts()).map((p) => p.id);
}

/** 이 종류의 정적 글 페이지(센터 글이면 센터가 있는 것만). */
export async function builtOfType(type: PostType, center: boolean): Promise<Post[]> {
  return (await getBuiltPosts()).filter((p) => p.type === type && (center ? p.center_id !== null : p.center_id === null));
}

/** 센터 칩 띠에서 감출 칸: 빌드 때 글이 없는 센터 이야기(stories)·공지사항(notice, 통합 공지 포함). */
export async function centerHiddenChips(centerId: string): Promise<string[]> {
  const posts = await getBuiltPosts();
  const hidden: string[] = [];
  if (!posts.some((p) => inScope(p, { type: 'story', centerId }))) hidden.push('stories');
  if (!posts.some((p) => inScope(p, { type: 'notice', centerId, withHub: true }))) hidden.push('notice');
  return hidden;
}

/** 글 목록 표시 조각(빌드·브라우저 공통, DOM 없음). */
import type { PostSummary } from '../../lib/posts';

/** 공지 줄 앞 표시: 고정 · 통합 · 분류 */
export function rowMeta(post: Pick<PostSummary, 'pinned' | 'center_id' | 'category'>, markHub: boolean): string {
  return [post.pinned ? '고정' : '', markHub && post.center_id === null ? '통합' : '', post.category ?? '']
    .filter(Boolean)
    .join(' · ');
}

/** 글 목록 표시 조각(빌드·브라우저 공통, DOM 없음). */
import type { PostSummary } from '../../lib/posts';

/** 카드 종류 표시 옆 글자: 고정 · 통합(분류는 종류 알약이 따로 보인다) */
export function cardFlags(post: Pick<PostSummary, 'pinned' | 'center_id'>, markHub: boolean): string {
  return [post.pinned ? '고정' : '', markHub && post.center_id === null ? '통합' : ''].filter(Boolean).join(' · ');
}

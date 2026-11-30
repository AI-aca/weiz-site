import { getCenters } from '../../../lib/centers';
import { builtOfType } from '../../../lib/posts-build';

/** 센터 메인·하위 페이지 공통 getStaticPaths: 5개 센터(빌드 시 centers, 실패 시 폴백) */
export async function centerStaticPaths() {
  const centers = await getCenters();
  return centers.map((center) => ({ params: { center: center.id }, props: { center } }));
}

/** 센터 글 페이지 getStaticPaths: 빌드 때 발행된 센터 글마다 /{center}/{종류}/{번호}/ */
export async function centerPostPaths(type: 'story' | 'notice') {
  const [centers, posts] = await Promise.all([getCenters(), builtOfType(type, true)]);
  return posts.flatMap((post) => {
    const center = centers.find((c) => c.id === post.center_id);
    return center ? [{ params: { center: center.id, no: String(post.id) }, props: { center, post } }] : [];
  });
}

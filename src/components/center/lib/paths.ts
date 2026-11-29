import { getCenters } from '../../../lib/centers';

/** 센터 메인·하위 페이지 공통 getStaticPaths: 5개 센터(빌드 시 centers, 실패 시 폴백) */
export async function centerStaticPaths() {
  const centers = await getCenters();
  return centers.map((center) => ({ params: { center: center.id }, props: { center } }));
}

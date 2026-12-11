/**
 * 통합 메인 첫 화면 사진 카드 두 장(확정 톤 시안 G, 2026-12-11) — <Picture priority>(Hero.astro)와
 * <ImagePreload>(index.astro head)가 같은 값을 써야 브라우저가 같은 파일을 한 번만 받는다.
 * - 수학 카드(HERO_IMAGE): 휴대폰은 세로판(4:5, 카드가 나란히 2칸), 768px 이상은 가로판. 이 둘을 미리 받는다(preload 2개, docs/09).
 * - 과학 카드(HERO_SCIENCE_IMAGE): 유리 기구 띠. 미리 받지는 않고 fetchpriority="high" 로 곧바로 받는다(preload 상한 2개).
 * 카드 폭: 휴대폰 · 태블릿은 화면 절반, PC(1024+)는 오른쪽 칸(최대 약 600px).
 */
const CARD_SIZES = '(min-width: 1024px) 600px, 50vw';

export const HERO_IMAGE = {
  name: 'hero-tall',
  sizes: '50vw',
  art: { name: 'hero-wide', media: '(min-width: 768px)', sizes: CARD_SIZES },
} as const;

export const HERO_SCIENCE_IMAGE = {
  name: 'band-hub',
  sizes: CARD_SIZES,
} as const;

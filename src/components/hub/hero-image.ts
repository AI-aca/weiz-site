/**
 * 통합 메인 첫 화면 정물 — <Picture priority>(Hero.astro)와 <ImagePreload>(index.astro head)가 같은 값을 써야
 * 브라우저가 같은 파일을 한 번만 받는다.
 * 휴대폰: 세로판(화면 폭), 태블릿(768+)·PC: 가로판(태블릿 화면 폭, PC 화면 절반).
 */
export const HERO_IMAGE = {
  name: 'hero-tall',
  sizes: '100vw',
  art: { name: 'hero-wide', media: '(min-width: 768px)', sizes: '(min-width: 1024px) 50vw, 100vw' },
} as const;

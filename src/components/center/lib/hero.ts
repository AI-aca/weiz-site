/**
 * 센터 첫 화면 정물의 sizes — CenterHero 의 <Picture priority> 와 센터 메인 head 의 <ImagePreload> 가 같은 값을 쓴다
 * (다르면 같은 그림을 두 번 받는다). 휴대폰은 화면 폭, 768px 이상은 오른쪽 칸(768~1023 글 1 : 사진 1, PC 글 5 : 사진 6 — 화면 절반 남짓).
 */
export const heroSizes = '(min-width: 768px) 50vw, 100vw';

/**
 * 글 목록을 다시 읽을 때만 쓰는 것 모음 — 통합 메인 · 센터 메인의 글 칸(HubNotices · AdmissionPosts · CenterNotices · CenterStories)이 칸이 가까워질 때 한 번에 받는다.
 * posts · posts-data · event-cards 를 직접 import('…') 하지 않는다: 그러면 빌드 도구가 그 파일의 함수를 모두 담은 객체를 만들어, 같은 조각을 정적으로 쓰는
 * 다른 화면(/events/ · 글 화면 · /admission/ · /notices/)에서도 쓰지 않는 함수를 빼지 못한다(PR 370 뒤 첫 화면 JS +1.5 ~ 3.1KB). 여기는 쓰는 것만 적는다.
 */
export { fetchBareEvents, fetchPostEvents, fetchPostPage } from './posts-data';
export { postHref } from './posts';
export { whenPassed } from './off-screen';
export { bareEventPost, mergeBareEvents } from './event-cards';

/**
 * 사람 이름 꼴 차이 시험 자료 230줄(PR #89 2차 채점표 4-1 과 같은 짜임, 2026-12-10). 모두 지어낸 이름이다. ai-name-main.mjs(330줄)와 겹치는 글 없음.
 *   surname 150 = 성 30개(복성 5 포함) × 5(끝 글자 20종 · 호칭 12종을 돌려 가며), two 24 = 두 글자 이름 + 호칭, name_i 20 = 이름 + 이가(호칭 없음),
 *   title 20 = 직함 + 이름 + 조사, boundary 16 = 경계어(센터 지명 6 · 일반 명사 8 · 아가 · 마음) + 학생.
 * mainHit · mainMaskedText · mainMasked = origin/main(ebb69de)의 src/lib/ai-guard.ts 가 낸 결과를 그대로 굳혀 둔 것.
 * 다시 만들기: origin/main 의 ai-guard.ts · text-guard.ts · privacy-patterns.ts · content-rules.ts 를 다른 폴더에 꺼내 이 목록을 돌린다.
 */
export const NAME_FORMS_230 = [
 {
  "text": "김가은 학생이 질문했습니다.",
  "name": "김가은",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김가운 군이 질문했습니다.",
  "name": "김가운",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김가나 양이 질문했습니다.",
  "name": "김가나",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김가서 선생님께서 질문했습니다.",
  "name": "김가서",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "김가서 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "김가의 원장님이 질문했습니다.",
  "name": "김가의",
  "kind": "surname",
  "mainHit": false,
  "mainMaskedText": "김가의 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "이가한 강사가 질문했습니다.",
  "name": "이가한",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "이가한 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "이가진 학부모님이 질문했습니다.",
  "name": "이가진",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "이가진 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "이가신 어머님이 질문했습니다.",
  "name": "이가신",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "이가신 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "이가울 실장이 질문했습니다.",
  "name": "이가울",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "이가울 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "이가른 님께 질문했습니다.",
  "name": "이가른",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "이가른 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "박가람 원장이 질문했습니다.",
  "name": "박가람",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "박가람 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "박가율 부원장이 질문했습니다.",
  "name": "박가율",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "박가율 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "박가온 학생이 질문했습니다.",
  "name": "박가온",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "박가민 군이 질문했습니다.",
  "name": "박가민",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "박가준 양이 질문했습니다.",
  "name": "박가준",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "최가아 선생님께서 질문했습니다.",
  "name": "최가아",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "최가아 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "최가연 원장님이 질문했습니다.",
  "name": "최가연",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "최가연 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "최가우 강사가 질문했습니다.",
  "name": "최가우",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "최가우 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "최가린 학부모님이 질문했습니다.",
  "name": "최가린",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "최가린 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "최가솔 어머님이 질문했습니다.",
  "name": "최가솔",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "최가솔 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "정가은 실장이 질문했습니다.",
  "name": "정가은",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "정가은 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "정가운 님께 질문했습니다.",
  "name": "정가운",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "정가운 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "정가나 원장이 질문했습니다.",
  "name": "정가나",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "정가나 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "정가서 부원장이 질문했습니다.",
  "name": "정가서",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "정가서 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "정가의 학생이 질문했습니다.",
  "name": "정가의",
  "kind": "surname",
  "mainHit": false,
  "mainMaskedText": "정가의 학생이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "강가한 군이 질문했습니다.",
  "name": "강가한",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "강가진 양이 질문했습니다.",
  "name": "강가진",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "강가신 선생님께서 질문했습니다.",
  "name": "강가신",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "강가신 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "강가울 원장님이 질문했습니다.",
  "name": "강가울",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "강가울 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "강가른 강사가 질문했습니다.",
  "name": "강가른",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "강가른 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "조가람 학부모님이 질문했습니다.",
  "name": "조가람",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "조가람 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "조가율 어머님이 질문했습니다.",
  "name": "조가율",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "조가율 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "조가온 실장이 질문했습니다.",
  "name": "조가온",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "조가온 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "조가민 님께 질문했습니다.",
  "name": "조가민",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "조가민 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "조가준 원장이 질문했습니다.",
  "name": "조가준",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "조가준 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "윤가아 부원장이 질문했습니다.",
  "name": "윤가아",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "윤가아 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "윤가연 학생이 질문했습니다.",
  "name": "윤가연",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "윤가우 군이 질문했습니다.",
  "name": "윤가우",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "윤가린 양이 질문했습니다.",
  "name": "윤가린",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "윤가솔 선생님께서 질문했습니다.",
  "name": "윤가솔",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "윤가솔 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "장가은 원장님이 질문했습니다.",
  "name": "장가은",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "장가은 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "장가운 강사가 질문했습니다.",
  "name": "장가운",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "장가운 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "장가나 학부모님이 질문했습니다.",
  "name": "장가나",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "장가나 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "장가서 어머님이 질문했습니다.",
  "name": "장가서",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "장가서 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "장가의 실장이 질문했습니다.",
  "name": "장가의",
  "kind": "surname",
  "mainHit": false,
  "mainMaskedText": "장가의 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "임가한 님께 질문했습니다.",
  "name": "임가한",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "임가한 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "임가진 원장이 질문했습니다.",
  "name": "임가진",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "임가진 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "임가신 부원장이 질문했습니다.",
  "name": "임가신",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "임가신 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "임가울 학생이 질문했습니다.",
  "name": "임가울",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "임가른 군이 질문했습니다.",
  "name": "임가른",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "한가람 양이 질문했습니다.",
  "name": "한가람",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "한가율 선생님께서 질문했습니다.",
  "name": "한가율",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "한가율 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "한가온 원장님이 질문했습니다.",
  "name": "한가온",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "한가온 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "한가민 강사가 질문했습니다.",
  "name": "한가민",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "한가민 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "한가준 학부모님이 질문했습니다.",
  "name": "한가준",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "한가준 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "오가아 어머님이 질문했습니다.",
  "name": "오가아",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "오가아 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "오가연 실장이 질문했습니다.",
  "name": "오가연",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "오가연 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "오가우 님께 질문했습니다.",
  "name": "오가우",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "오가우 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "오가린 원장이 질문했습니다.",
  "name": "오가린",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "오가린 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "오가솔 부원장이 질문했습니다.",
  "name": "오가솔",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "오가솔 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "서가은 학생이 질문했습니다.",
  "name": "서가은",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "서가운 군이 질문했습니다.",
  "name": "서가운",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "서가나 양이 질문했습니다.",
  "name": "서가나",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "서가서 선생님께서 질문했습니다.",
  "name": "서가서",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "서가서 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "서가의 원장님이 질문했습니다.",
  "name": "서가의",
  "kind": "surname",
  "mainHit": false,
  "mainMaskedText": "서가의 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "신가한 강사가 질문했습니다.",
  "name": "신가한",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "신가한 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "신가진 학부모님이 질문했습니다.",
  "name": "신가진",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "신가진 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "신가신 어머님이 질문했습니다.",
  "name": "신가신",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "신가신 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "신가울 실장이 질문했습니다.",
  "name": "신가울",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "신가울 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "신가른 님께 질문했습니다.",
  "name": "신가른",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "신가른 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "권가람 원장이 질문했습니다.",
  "name": "권가람",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "권가람 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "권가율 부원장이 질문했습니다.",
  "name": "권가율",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "권가율 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "권가온 학생이 질문했습니다.",
  "name": "권가온",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "권가민 군이 질문했습니다.",
  "name": "권가민",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "권가준 양이 질문했습니다.",
  "name": "권가준",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "황가아 선생님께서 질문했습니다.",
  "name": "황가아",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "황가아 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "황가연 원장님이 질문했습니다.",
  "name": "황가연",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "황가연 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "황가우 강사가 질문했습니다.",
  "name": "황가우",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "황가우 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "황가린 학부모님이 질문했습니다.",
  "name": "황가린",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "황가린 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "황가솔 어머님이 질문했습니다.",
  "name": "황가솔",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "황가솔 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "안가은 실장이 질문했습니다.",
  "name": "안가은",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "안가은 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "안가운 님께 질문했습니다.",
  "name": "안가운",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "안가운 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "안가나 원장이 질문했습니다.",
  "name": "안가나",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "안가나 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "안가서 부원장이 질문했습니다.",
  "name": "안가서",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "안가서 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "안가의 학생이 질문했습니다.",
  "name": "안가의",
  "kind": "surname",
  "mainHit": false,
  "mainMaskedText": "안가의 학생이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "송가한 군이 질문했습니다.",
  "name": "송가한",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "송가진 양이 질문했습니다.",
  "name": "송가진",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "송가신 선생님께서 질문했습니다.",
  "name": "송가신",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "송가신 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "송가울 원장님이 질문했습니다.",
  "name": "송가울",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "송가울 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "송가른 강사가 질문했습니다.",
  "name": "송가른",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "송가른 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "전가람 학부모님이 질문했습니다.",
  "name": "전가람",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "전가람 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "전가율 어머님이 질문했습니다.",
  "name": "전가율",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "전가율 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "전가온 실장이 질문했습니다.",
  "name": "전가온",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "전가온 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "전가민 님께 질문했습니다.",
  "name": "전가민",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "전가민 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "전가준 원장이 질문했습니다.",
  "name": "전가준",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "전가준 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "홍가아 부원장이 질문했습니다.",
  "name": "홍가아",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "홍가아 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "홍가연 학생이 질문했습니다.",
  "name": "홍가연",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "홍가우 군이 질문했습니다.",
  "name": "홍가우",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "홍가린 양이 질문했습니다.",
  "name": "홍가린",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "홍가솔 선생님께서 질문했습니다.",
  "name": "홍가솔",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "홍가솔 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "유가은 원장님이 질문했습니다.",
  "name": "유가은",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "유가은 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "유가운 강사가 질문했습니다.",
  "name": "유가운",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "유가운 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "유가나 학부모님이 질문했습니다.",
  "name": "유가나",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "유가나 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "유가서 어머님이 질문했습니다.",
  "name": "유가서",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "유가서 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "유가의 실장이 질문했습니다.",
  "name": "유가의",
  "kind": "surname",
  "mainHit": false,
  "mainMaskedText": "유가의 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "고가한 님께 질문했습니다.",
  "name": "고가한",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "고가한 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "고가진 원장이 질문했습니다.",
  "name": "고가진",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "고가진 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "고가신 부원장이 질문했습니다.",
  "name": "고가신",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "고가신 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "고가울 학생이 질문했습니다.",
  "name": "고가울",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "고가른 군이 질문했습니다.",
  "name": "고가른",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "문가람 양이 질문했습니다.",
  "name": "문가람",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "문가율 선생님께서 질문했습니다.",
  "name": "문가율",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "문가율 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "문가온 원장님이 질문했습니다.",
  "name": "문가온",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "문가온 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "문가민 강사가 질문했습니다.",
  "name": "문가민",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "문가민 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "문가준 학부모님이 질문했습니다.",
  "name": "문가준",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "문가준 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "손가아 어머님이 질문했습니다.",
  "name": "손가아",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "손가아 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "손가연 실장이 질문했습니다.",
  "name": "손가연",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "손가연 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "손가우 님께 질문했습니다.",
  "name": "손가우",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "손가우 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "손가린 원장이 질문했습니다.",
  "name": "손가린",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "손가린 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "손가솔 부원장이 질문했습니다.",
  "name": "손가솔",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "손가솔 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "배가은 학생이 질문했습니다.",
  "name": "배가은",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "배가운 군이 질문했습니다.",
  "name": "배가운",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "배가나 양이 질문했습니다.",
  "name": "배가나",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "배가서 선생님께서 질문했습니다.",
  "name": "배가서",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "배가서 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "배가의 원장님이 질문했습니다.",
  "name": "배가의",
  "kind": "surname",
  "mainHit": false,
  "mainMaskedText": "배가의 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "남궁가한 강사가 질문했습니다.",
  "name": "남궁가한",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "남궁가한 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "남궁가진 학부모님이 질문했습니다.",
  "name": "남궁가진",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "남궁가진 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "남궁가신 어머님이 질문했습니다.",
  "name": "남궁가신",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "남궁가신 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "남궁가울 실장이 질문했습니다.",
  "name": "남궁가울",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "남궁가울 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "남궁가른 님께 질문했습니다.",
  "name": "남궁가른",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "남궁가른 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "황보가람 원장이 질문했습니다.",
  "name": "황보가람",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "황보가람 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "황보가율 부원장이 질문했습니다.",
  "name": "황보가율",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "황보가율 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "황보가온 학생이 질문했습니다.",
  "name": "황보가온",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "황보가민 군이 질문했습니다.",
  "name": "황보가민",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "황보가준 양이 질문했습니다.",
  "name": "황보가준",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "제갈가아 선생님께서 질문했습니다.",
  "name": "제갈가아",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "제갈가아 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "제갈가연 원장님이 질문했습니다.",
  "name": "제갈가연",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "제갈가연 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "제갈가우 강사가 질문했습니다.",
  "name": "제갈가우",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "제갈가우 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "제갈가린 학부모님이 질문했습니다.",
  "name": "제갈가린",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "제갈가린 학부모님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "제갈가솔 어머님이 질문했습니다.",
  "name": "제갈가솔",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "제갈가솔 어머님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "선우가은 실장이 질문했습니다.",
  "name": "선우가은",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "선우가은 실장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "선우가운 님께 질문했습니다.",
  "name": "선우가운",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "선우가운 님께 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "선우가나 원장이 질문했습니다.",
  "name": "선우가나",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "선우가나 원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "선우가서 부원장이 질문했습니다.",
  "name": "선우가서",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "선우가서 부원장이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "선우가의 학생이 질문했습니다.",
  "name": "선우가의",
  "kind": "surname",
  "mainHit": false,
  "mainMaskedText": "선우가의 학생이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "독고가한 군이 질문했습니다.",
  "name": "독고가한",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "독고가진 양이 질문했습니다.",
  "name": "독고가진",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "독고가신 선생님께서 질문했습니다.",
  "name": "독고가신",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "독고가신 선생님께서 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "독고가울 원장님이 질문했습니다.",
  "name": "독고가울",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "독고가울 원장님이 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "독고가른 강사가 질문했습니다.",
  "name": "독고가른",
  "kind": "surname",
  "mainHit": true,
  "mainMaskedText": "독고가른 강사가 질문했습니다.",
  "mainMasked": 0
 },
 {
  "text": "하늘 학생이 질문했습니다.",
  "name": "하늘",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "바다 군이 질문했습니다.",
  "name": "바다",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "봄이 양이 질문했습니다.",
  "name": "봄이",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "다온 학생이 질문했습니다.",
  "name": "다온",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "라온 군이 질문했습니다.",
  "name": "라온",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "시우 양이 질문했습니다.",
  "name": "시우",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "가람 학생이 질문했습니다.",
  "name": "가람",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "한결 군이 질문했습니다.",
  "name": "한결",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "나래 양이 질문했습니다.",
  "name": "나래",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "누리 학생이 질문했습니다.",
  "name": "누리",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "다솜 군이 질문했습니다.",
  "name": "다솜",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "보라 양이 질문했습니다.",
  "name": "보라",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "새봄 학생이 질문했습니다.",
  "name": "새봄",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "솔비 군이 질문했습니다.",
  "name": "솔비",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "아라 양이 질문했습니다.",
  "name": "아라",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "이든 학생이 질문했습니다.",
  "name": "이든",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "이슬 군이 질문했습니다.",
  "name": "이슬",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "하랑 양이 질문했습니다.",
  "name": "하랑",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "해솔 학생이 질문했습니다.",
  "name": "해솔",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "별하 군이 질문했습니다.",
  "name": "별하",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "단비 양이 질문했습니다.",
  "name": "단비",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "가온 학생이 질문했습니다.",
  "name": "가온",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "나린 군이 질문했습니다.",
  "name": "나린",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 군이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "슬기 양이 질문했습니다.",
  "name": "슬기",
  "kind": "two",
  "mainHit": true,
  "mainMaskedText": "[학생] 양이 질문했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김가준이가 결석했어요.",
  "name": "김가준",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "이가민이가 결석했어요.",
  "name": "이가민",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "박가현이가 결석했어요.",
  "name": "박가현",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "최가진이가 결석했어요.",
  "name": "최가진",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "정가린이가 결석했어요.",
  "name": "정가린",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "강가윤이가 결석했어요.",
  "name": "강가윤",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "조가훈이가 결석했어요.",
  "name": "조가훈",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "윤가빈이가 결석했어요.",
  "name": "윤가빈",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "장가솔이가 결석했어요.",
  "name": "장가솔",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "임가람이가 결석했어요.",
  "name": "임가람",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "한가율이가 결석했어요.",
  "name": "한가율",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "오가온이가 결석했어요.",
  "name": "오가온",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "서가은이가 결석했어요.",
  "name": "서가은",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "신가연이가 결석했어요.",
  "name": "신가연",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "권가원이가 결석했어요.",
  "name": "권가원",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "황가찬이가 결석했어요.",
  "name": "황가찬",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "안가혁이가 결석했어요.",
  "name": "안가혁",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "송가겸이가 결석했어요.",
  "name": "송가겸",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "전가령이가 결석했어요.",
  "name": "전가령",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "홍가선이가 결석했어요.",
  "name": "홍가선",
  "kind": "name_i",
  "mainHit": false,
  "mainMaskedText": "[학생]이가 결석했어요.",
  "mainMasked": 1
 },
 {
  "text": "원장 윤가서이 안내합니다.",
  "name": "윤가서",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 윤가서이 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "강사 장가의은 안내합니다.",
  "name": "장가의",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "강사 장가의은 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "실장 임가한께서 안내합니다.",
  "name": "임가한",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "실장 임가한께서 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "담임 한가진에게 안내합니다.",
  "name": "한가진",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "담임 한가진에게 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "선생님 오가신의 안내합니다.",
  "name": "오가신",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "선생님 오가신의 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "센터장 서가울와 안내합니다.",
  "name": "서가울",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "센터장 서가울와 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "부원장 신가른도 안내합니다.",
  "name": "신가른",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "부원장 신가른도 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "대표 권가람가 안내합니다.",
  "name": "권가람",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "대표 권가람가 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "팀장 황가율는 안내합니다.",
  "name": "황가율",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "팀장 황가율는 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "교사 안가온을 안내합니다.",
  "name": "안가온",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "교사 안가온을 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 송가민이 안내합니다.",
  "name": "송가민",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 송가민이 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "강사 전가준은 안내합니다.",
  "name": "전가준",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "강사 전가준은 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "실장 홍가아께서 안내합니다.",
  "name": "홍가아",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "실장 홍가아께서 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "담임 유가연에게 안내합니다.",
  "name": "유가연",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "담임 유가연에게 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "선생님 고가우의 안내합니다.",
  "name": "고가우",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "선생님 고가우의 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "센터장 문가린와 안내합니다.",
  "name": "문가린",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "센터장 문가린와 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "부원장 손가솔도 안내합니다.",
  "name": "손가솔",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "부원장 손가솔도 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "대표 배가은가 안내합니다.",
  "name": "배가은",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "대표 배가은가 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "팀장 김가운는 안내합니다.",
  "name": "김가운",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "팀장 김가운는 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "교사 이가나을 안내합니다.",
  "name": "이가나",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "교사 이가나을 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "송도 학생이 참여합니다.",
  "name": "송도",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "청라 학생이 참여합니다.",
  "name": "청라",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "김포 학생이 참여합니다.",
  "name": "김포",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "산본 학생이 참여합니다.",
  "name": "산본",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "시흥 학생이 참여합니다.",
  "name": "시흥",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "배곧 학생이 참여합니다.",
  "name": "배곧",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "설명 학생이 참여합니다.",
  "name": "설명",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "진행 학생이 참여합니다.",
  "name": "진행",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "안내 학생이 참여합니다.",
  "name": "안내",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "인사 학생이 참여합니다.",
  "name": "인사",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "모두 학생이 참여합니다.",
  "name": "모두",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "자료 학생이 참여합니다.",
  "name": "자료",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "활동 학생이 참여합니다.",
  "name": "활동",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "방법 학생이 참여합니다.",
  "name": "방법",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "아가 학생이 참여합니다.",
  "name": "아가",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 },
 {
  "text": "마음 학생이 참여합니다.",
  "name": "마음",
  "kind": "boundary",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 참여합니다.",
  "mainMasked": 1
 }
];

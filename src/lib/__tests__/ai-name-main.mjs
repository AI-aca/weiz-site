/**
 * 사람 이름 꼴 차이 시험 자료(PR #89 재작업, 2026-12-10). 모두 지어낸 이름이다(성 20개 × 끝 글자 은 · 운 · 나 · 서 · 의 · 한 · 진 · 신 · 울 · 른 + 채점에서 나온 꼴).
 * mainHit · mainMaskedText = 2026-12-09 전 판(origin/main ebb69de 의 src/lib/ai-guard.ts)이 낸 결과를 그대로 굳혀 둔 것.
 * 시험: main 이 잡은 것은 지금 판도 잡고, main 이 [학생] 으로 가린 것은 지금 판도 그 이름을 가린다(실명이 밖으로 나가지 않게).
 * 다시 만들기: origin/main 의 ai-guard.ts · text-guard.ts · privacy-patterns.ts · content-rules.ts 를 다른 폴더에 꺼내 이 목록을 돌린다.
 */
export const NAME_FORMS_MAIN = [
 {
  "text": "김가은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김로운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "김로운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "김솔나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "김솔나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "김아서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "김아서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "김해의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "김해의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "김도한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김지진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "김지진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "김하신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "김하신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "김세울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "김세울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "김보른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "이로은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "이솔운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "이솔운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "이아나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "이아나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "이해서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "이해서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "이도의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "이도의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "이지한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "이하진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "이하진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "이세신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "이세신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "이보울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "이보울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "이가른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "박솔은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "박아운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "박아운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "박해나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "박해나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "박도서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "박도서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "박지의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "박지의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "박하한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "박세진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "박세진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "박보신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "박보신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "박가울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "박가울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "박로른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "최아은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "최해운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "최해운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "최도나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "최도나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "최지서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "최지서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "최하의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "최하의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "최세한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "최보진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "최보진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "최가신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "최가신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "최로울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "최로울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "최솔른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "정해은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "정도운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "정도운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "정지나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "정지나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "정하서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "정하서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "정세의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "정세의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "정보한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "정가진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "정가진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "정로신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "정로신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "정솔울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "정솔울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "정아른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "강도은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "강지운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "강지운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "강하나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "강하나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "강세서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "강세서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "강보의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "강보의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "강가한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "강로진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "강로진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "강솔신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "강솔신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "강아울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "강아울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "강해른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "조지은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "조하운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "조하운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "조세나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "조세나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "조보서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "조보서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "조가의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "조가의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "조로한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "조솔진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "조솔진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "조아신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "조아신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "조해울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "조해울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "조도른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "윤하은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "윤세운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "윤세운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "윤보나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "윤보나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "윤가서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "윤가서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "윤로의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "윤로의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "윤솔한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "윤아진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "윤아진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "윤해신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "윤해신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "윤도울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "윤도울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "윤지른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "장세은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "장보운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "장보운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "장가나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "장가나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "장로서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "장로서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "장솔의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "장솔의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "장아한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "장해진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "장해진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "장도신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "장도신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "장지울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "장지울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "장하른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "임보은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "임가운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "임가운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "임로나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "임로나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "임솔서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "임솔서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "임아의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "임아의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "임해한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "임도진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "임도진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "임지신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "임지신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "임하울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "임하울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "임세른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "한가은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "한로운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "한로운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "한솔나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "한솔나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "한아서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "한아서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "한해의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "한해의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "한도한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "한지진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "한지진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "한하신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "한하신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "한세울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "한세울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "한보른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "오로은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "오솔운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "오솔운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "오아나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "오아나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "오해서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "오해서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "오도의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "오도의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "오지한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "오하진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "오하진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "오세신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "오세신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "오보울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "오보울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "오가른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "서솔은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "서아운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "서아운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "서해나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "서해나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "서도서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "서도서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "서지의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "서지의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "서하한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "서세진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "서세진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "서보신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "서보신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "서가울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "서가울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "서로른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "신아은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "신해운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "신해운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "신도나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "신도나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "신지서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "신지서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "신하의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "신하의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "신세한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "신보진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "신보진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "신가신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "신가신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "신로울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "신로울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "신솔른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "권해은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "권도운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "권도운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "권지나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "권지나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "권하서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "권하서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "권세의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "권세의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "권보한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "권가진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "권가진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "권로신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "권로신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "권솔울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "권솔울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "권아른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "황도은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "황지운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "황지운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "황하나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "황하나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "황세서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "황세서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "황보의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "황보의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "황가한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "황로진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "황로진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "황솔신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "황솔신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "황아울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "황아울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "황해른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "안지은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "안하운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "안하운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "안세나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "안세나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "안보서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "안보서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "안가의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "안가의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "안로한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "안솔진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "안솔진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "안아신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "안아신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "안해울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "안해울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "안도른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "송하은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "송세운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "송세운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "송보나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "송보나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "송가서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "송가서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "송로의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "송로의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "송솔한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "송아진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "송아진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "송해신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "송해신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "송도울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "송도울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "송지른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "전세은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "전보운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "전보운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "전가나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "전가나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "전로서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "전로서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "전솔의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "전솔의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "전아한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "전해진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "전해진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "전도신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "전도신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "전지울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "전지울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "전하른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "홍보은 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "홍가운 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "홍가운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "홍로나 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "홍로나 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "홍솔서 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "홍솔서 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "홍아의 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": false,
  "mainMaskedText": "홍아의 학생의 풀이입니다.",
  "mainMasked": 0
 },
 {
  "text": "홍해한 학생이 발표했습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "홍도진 선생님이 지도합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "홍도진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "홍지신 학부모님께 안내합니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "홍지신 학부모님께 안내합니다.",
  "mainMasked": 0
 },
 {
  "text": "홍하울 강사가 맡습니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "홍하울 강사가 맡습니다.",
  "mainMasked": 0
 },
 {
  "text": "홍세른 학생의 풀이입니다.",
  "kind": "gen",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생의 풀이입니다.",
  "mainMasked": 1
 },
 {
  "text": "김로운 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김로운 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "김로운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "이솔은 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "이솔은 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "이솔은 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "박석은 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "박석은 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "박석은 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "최봄은 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "최봄은 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "최봄은 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "정아나 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "정아나 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "정아나 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "한해서 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "한해서 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "한해서 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "정원은 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "정원은 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "정원은 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "지원은 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "지원은 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "지원은 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "김정의 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": false,
  "mainMaskedText": "김정의 학생이 발표했습니다.",
  "mainMasked": 0
 },
 {
  "text": "김정의 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": false,
  "mainMaskedText": "김정의 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "박덕은 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "박덕은 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "박덕은 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "김숙은 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김숙은 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "김숙은 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "이옥은 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "이옥은 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "이옥은 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "최복은 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "최복은 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "최복은 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "정려운 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "정려운 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "정려운 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "김거나 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김거나 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "김거나 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "이여나 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "이여나 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "이여나 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "박아서 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "박아서 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "박아서 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "김해서 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김해서 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "김해서 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "이도고 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "이도고 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "이도고 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "김은게 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김은게 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "김은게 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "박세과 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "박세과 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "박세과 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "김준와 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김준와 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "김준와 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "김민에 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김민에 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "김민에 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "김가람 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김가람 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "김가람 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "박가율 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "박가율 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "박가율 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "남궁가진 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "남궁가진 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "남궁가진 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "황보가짜 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "황보가짜 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "황보가짜 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "김가짜 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "김가짜 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "김가짜 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "박가짜 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "박가짜 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "박가짜 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "가짜준 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "가짜준 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "가짜준 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "가짜민 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "가짜민 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "가짜민 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "이가짜 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "이가짜 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "이가짜 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "최가짜 학생이 발표했습니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 발표했습니다.",
  "mainMasked": 1
 },
 {
  "text": "최가짜 선생님이 지도합니다.",
  "kind": "review",
  "mainHit": true,
  "mainMaskedText": "최가짜 선생님이 지도합니다.",
  "mainMasked": 0
 },
 {
  "text": "지은 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "이한 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "하나 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "예서 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "정은 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "지나 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "원한 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "서윤 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "민준 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "도윤 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "하은 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "솔은 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "로운 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "아린 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "시우 학생이 질문합니다.",
  "kind": "given",
  "mainHit": true,
  "mainMaskedText": "[학생] 학생이 질문합니다.",
  "mainMasked": 1
 },
 {
  "text": "원장 김로운 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 김로운 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 이솔은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 이솔은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 박석은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 박석은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 최봄은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 최봄은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 정아나 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 정아나 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 한해서 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 한해서 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 정원은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 정원은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 지원은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 지원은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 김정의 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 김정의 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 박덕은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 박덕은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 김숙은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 김숙은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 이옥은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 이옥은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 최복은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 최복은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 정려운 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 정려운 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 김거나 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 김거나 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 이여나 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 이여나 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 박아서 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 박아서 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 김해서 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 김해서 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 이도고 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 이도고 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 김은게 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 김은게 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 김가은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 김가은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 김하신 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 김하신 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 이도의 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 이도의 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 박아운 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 박아운 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 박가울 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 박가울 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 최세한 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 최세한 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 정지나 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 정지나 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 정아른 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 정아른 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 강로진 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 강로진 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 조보서 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 조보서 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 윤하은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 윤하은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 윤해신 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 윤해신 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 장솔의 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 장솔의 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 임가운 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 임가운 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 임하울 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 임하울 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 한도한 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 한도한 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 오아나 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 오아나 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 오가른 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 오가른 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 서세진 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 서세진 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 신지서 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 신지서 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 권해은 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 권해은 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 권로신 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 권로신 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 황보의 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 황보의 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 안하운 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 안하운 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 안해울 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 안해울 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 송솔한 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 송솔한 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 전가나 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 전가나 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 전하른 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 전하른 발표입니다.",
  "mainMasked": 0
 },
 {
  "text": "원장 홍도진 발표입니다.",
  "kind": "title",
  "mainHit": false,
  "mainMaskedText": "원장 홍도진 발표입니다.",
  "mainMasked": 0
 }
];

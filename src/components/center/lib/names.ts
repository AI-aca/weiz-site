/**
 * 센터 영문 표기. DB centers 에 칸이 없어 시안(Center.dc.html)의 표기를 임시로 쓴다.
 * 정식 영문 표기는 원장님 확인 필요(docs/14 B "정식 센터명, 영문 표기"). 없으면 [자리표시].
 */
const EN: Record<string, string> = {
  songdo: 'Songdo',
  cheongna: 'Cheongna',
  baegot: 'Baegot',
  gimpo: 'Gimpo Hangang',
  sanbon: 'Sanbon',
};

export function centerEnglishName(id: string): string | null {
  return EN[id] ?? null;
}

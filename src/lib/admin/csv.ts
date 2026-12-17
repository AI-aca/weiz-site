/**
 * CSV 내보내기(docs/08 개인정보 화면 원칙). 엑셀에서 한글이 깨지지 않게 BOM 을 붙인다.
 * 예약함(통합 관리자만) · 합격 실적(실적 화면을 보는 관리자 — 화면에 보이는 그대로, Item 166)이 같은 단추 이름 · 확인 창 · 알림 글을 쓴다.
 */

/** 단추 이름(예약함 · 합격 실적 같은 말) */
export const CSV_BUTTON = '엑셀용 파일 내려받기';

/** 확인 창 글: where(센터 · 5개 센터 전체) · what(예약 · 숨긴 예약 · 합격 실적) */
export function csvConfirmText(where: string, what: string): string {
  return `${where} ${what} 목록(지금 고른 조건대로)을 엑셀에서 열 수 있는 파일로 내려받습니다.\n개인정보가 들어 있습니다. 파일은 업무용 기기에만 저장하고, 쓴 뒤에는 지우세요.\n계속할까요?`;
}

/** 다 받은 뒤 알림 글(앞말: '숨긴 예약 ' 등) */
export const csvDoneText = (n: number, lead = ''): string => `${lead}${n}건을 내려받았습니다.`;

/** 수식으로 해석될 수 있는 값(=, +, -, @ 로 시작)은 앞에 '를 붙여 글자로 만든다(CSV 수식 주입 방지). */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

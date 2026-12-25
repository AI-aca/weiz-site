/**
 * PDF 를 AI 에 보내기 전 얼굴 보기(PR 391 재작업 (다)) — 무엇을 보낼지 정하는 규칙 · 화면 글 · 남은 쪽으로 PDF 다시 묶기.
 * 쪽을 그려 얼굴을 찾는 쪽은 ./pdf-pages.ts. 여기는 화면 · DOM · pdf.js 에 기대지 않는 순수 함수(node --test: __tests__/pdf-send.test.ts).
 *
 *   얼굴이 찾아진 쪽이 있다      → 어떤 답으로도 보내지 않는다. 남은 쪽만 그림으로 다시 묶어 보내고, 뺀 쪽을 말한다(모두 얼굴이면 보내지 않는다).
 *   확인하지 못한 쪽이 있다      → 보내기 전에 "이 PDF 에 학생 얼굴 사진이 없습니다" 확인을 받는다(또는 그 쪽만 빼고 보내기).
 *   모두 보았고 얼굴이 없다      → 파일 그대로 보낸다.
 */
import { pageList } from './pdf-text.ts';

/**
 * 쪽 그림 한 장의 찾은 상자 → 얼굴 · 애매함 · 없음. 점수가 모두 낮으면 정하지 않고 사람에게 묻는다.
 * 기준은 잰 값(2026-12-25, 긴 변 1600): 가상 인물 교실 그림을 쪽 폭의 80%로 넣은 쪽은 사람이 있으면 가장 높은 점수 0.62 이상, 40%로 넣으면 16명 사진만 0.37 이고
 * 나머지는 0.48 이상. 얼굴이 아닌데 잡힌 것은 붉은 도장 0.47 · 사람 없는 교실 0.37 — 낮은 점수를 "얼굴"이라고 하면 도장 찍힌 스캔 문서를 읽을 수 없다.
 */
export const PDF_FACE_SURE = 0.5;
export const pageFaces = (boxes: readonly { score?: number }[]): 'none' | 'face' | 'unsure' =>
  !boxes.length ? 'none' : boxes.some((b) => typeof b.score !== 'number' || b.score >= PDF_FACE_SURE) ? 'face' : 'unsure';

/** late 상한(쪽 수 · 시간) 뒤 · image 이 기기에서 열지 못한 그림 · small 얼굴인지 애매함 · tool 얼굴 찾기를 쓸 수 없음 */
export type UnseenWhy = 'late' | 'image' | 'small' | 'tool';
export interface PdfFaceCheck {
  /** 0 이면 PDF 를 열지 못해 한 쪽도 보지 못함 */
  pages: number;
  /** 얼굴이 찾아진 쪽 */
  faces: number[];
  /** 얼굴이 있는지 알 수 없는 쪽 */
  unseen: { page: number; why: UnseenWhy }[];
}
/** sure "이 PDF 에 학생 얼굴 사진이 없습니다" · drop 확인하지 못한 쪽만 빼고 */
export type PdfAnswer = 'sure' | 'drop';
export type PdfPlan = { kind: 'all' } | { kind: 'keep'; keep: number[] } | { kind: 'ask'; canDrop: boolean } | { kind: 'none' };

/** 확인하지 못한 쪽이 있으면 묻고, 답에 따라 그 쪽을 넣거나 뺀다 */
export function planPdf(c: PdfFaceCheck, answer?: PdfAnswer): PdfPlan {
  const all = Array.from({ length: c.pages }, (_, i) => i + 1).filter((p) => !c.faces.includes(p));
  const clean = all.filter((p) => !c.unseen.some((u) => u.page === p));
  if (c.pages && !all.length) return { kind: 'none' };
  if (answer !== 'sure' && (c.unseen.length || !c.pages)) return answer === 'drop' && clean.length ? { kind: 'keep', keep: clean } : { kind: 'ask', canDrop: clean.length > 0 };
  return c.faces.length ? { kind: 'keep', keep: all } : { kind: 'all' };
}

const WHY: Readonly<Record<UnseenWhy, (pages: string) => string>> = {
  late: (p) => `쪽이 많아 ${p}은 보지 못했습니다.`,
  image: (p) => `${p}에는 이 기기에서 열지 못한 그림이 있습니다.`,
  small: (p) => `${p}에 얼굴인지 프로그램이 정하지 못한 곳이 있습니다.`,
  tool: (p) => `이 기기에서 얼굴 찾기를 쓸 수 없어 ${p}을 보지 못했습니다.`,
};

export const PDF_SEND_TEXT = {
  looking: (n: number, of: number) => `보내기 전에 PDF 에 사람 얼굴이 있는지 이 기기에서 보는 중입니다(${of}쪽 가운데 ${n}쪽).`,
  packing: '얼굴이 있는 쪽을 빼고 PDF 를 다시 묶는 중입니다.',
  /** 빼고 보낸 쪽(② · ③ · 넘겨받은 글 만들기 화면) */
  left: (c: PdfFaceCheck, answer?: PdfAnswer): string =>
    [
      c.faces.length ? `PDF 의 ${pageList(c.faces)}은 사람 얼굴이 있어 보내지 않았습니다.` : '',
      c.unseen.length && answer !== 'sure' ? `PDF 의 ${pageList(c.unseen.map((u) => u.page))}은 사람 얼굴이 있는지 확인하지 못해 보내지 않았습니다.` : '',
      '그 쪽에만 있던 내용은 직접 적어 주세요.',
    ]
      .filter(Boolean)
      .join(' '),
  none: '이 PDF 는 모든 쪽에 사람 얼굴이 있어 보내지 않았습니다. PDF 를 빼고, 필요한 내용은 직접 적어 주세요.',
  askTitle: 'PDF 에 학생 얼굴 사진이 있는지 확인해 주세요',
  ask: (c: PdfFaceCheck): string => {
    if (!c.pages) return 'PDF 를 이 기기에서 열지 못해 사람 얼굴이 있는지 보지 못했습니다. 아직 보내지 않았습니다. 파일을 열어 보고 골라 주세요.';
    const by = (['tool', 'image', 'small', 'late'] as const).map((w) => [w, c.unseen.filter((u) => u.why === w).map((u) => u.page)] as const).filter(([, p]) => p.length);
    return `${c.faces.length ? `${pageList(c.faces)}은 사람 얼굴이 있어 보내지 않습니다. ` : ''}${by.map(([w, p]) => WHY[w](pageList(p))).join(' ')} 아직 보내지 않았습니다. 파일을 열어 보고 골라 주세요.`;
  },
  sure: '이 PDF 에 학생 얼굴 사진이 없습니다',
  /** 얼굴이 찾아진 쪽이 따로 있을 때 */
  sureRest: '나머지 쪽에는 학생 얼굴 사진이 없습니다',
  sureHelp: (faces: boolean) => `얼굴 사진이 없다고 답하면 ${faces ? '얼굴이 있는 쪽만 빼고 모두' : 'PDF 를 통째로'} AI 에 보냅니다.`,
  drop: '확인하지 못한 쪽만 빼고 보내기',
  packFail: '얼굴이 있는 쪽을 뺀 PDF 를 만들지 못해 보내지 않았습니다. 필요한 쪽만 따로 저장해 올려 주세요.',
  tooBig: '얼굴이 있는 쪽을 뺀 PDF 가 10MB 를 넘어 보내지 못했습니다. 필요한 쪽만 따로 저장해 올려 주세요.',
} as const;

export interface PagePicture {
  jpeg: Uint8Array;
  /** 그림 크기(px) */
  width: number;
  height: number;
  /** 쪽 크기(pt) */
  w: number;
  h: number;
}

/** 쪽 그림(JPEG)들로 PDF 한 벌을 새로 쓴다. 원본의 바이트는 하나도 옮기지 않는다 — 뺀 쪽의 사진이 파일 속에 남지 않는다 */
export function pdfOfPictures(pages: readonly PagePicture[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const at: number[] = [];
  let len = 0;
  const push = (b: string | Uint8Array): void => {
    const v = typeof b === 'string' ? enc.encode(b) : b;
    parts.push(v);
    len += v.length;
  };
  const obj = (n: number, ...body: (string | Uint8Array)[]): void => {
    at[n] = len;
    push(`${n} 0 obj\n`);
    body.forEach(push);
    push('\nendobj\n');
  };
  push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  pages.forEach((p, i) => {
    const n = 3 + i * 3;
    const draw = `q ${p.w.toFixed(2)} 0 0 ${p.h.toFixed(2)} 0 0 cm /P Do Q`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.w.toFixed(2)} ${p.h.toFixed(2)}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
    obj(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream');
  });
  const size = 3 + pages.length * 3;
  const xref = len;
  push(`xref\n0 ${size}\n0000000000 65535 f \n${at.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/**
 * 묶음 하나를 화면과 같은 차례로 돌린다(가짜 · 실제 길 공통). 길(backend)이 서버 함수를 부르고, 이 파일은 화면 조각만 쓴다.
 *   1) 워드 · 한글은 화면과 같은 뽑기(doc-extract · hwp-extract, 글자 상한 docxMax) → 가리기(ai-write maskMemo) → 이름 물음이 뜨면 정답표 답으로 다시
 *      PDF · 사진은 파일 그대로(base64)
 *   2) backend.extract(요청) — 부르기 전마다 ask(kind) 로 막이(호출 수 · 누적 비용)를 묻는다. 서버 이름 물음 뒤 다시 보내기도 한 번으로 센다
 *   3) 응답 읽기 · 틀 고르기 · 글 조립은 화면 조각(make-from-read.ts) 그대로
 */
import { buildRequest, maskMemo, noAnswers, openAsks } from '../../src/lib/admin/ai-write.ts';
import { classRows, composeText, isGated, kindChoices, kindToTemplate, MF_DAILY, readExtractResponse } from '../../src/lib/admin/make-from-read.ts';
import { extractDocx } from '../../src/lib/admin/doc-extract.ts';
import { extractHwp } from '../../src/lib/admin/hwp-extract.ts';
import { sourceOf } from './lib.mjs';

export const CENTER_DEFAULT = 'songdo';

/** 막혀서 부르지 못함 */
export class Stopped extends Error {}

/**
 * 자료 읽기 한 묶음 → judge() 에 넘길 made.
 * call(request) 는 { status, body, sentText?, tokens? } 를 돌려주고, 부르기 전에 막이를 지나야 한다(막히면 Stopped 를 던진다).
 */
export async function runExtract({ fx, answer, bytes, docxMax, centerId = CENTER_DEFAULT, call }) {
  const source = sourceOf(fx.type);
  const notes = [];
  const asked = [];
  let answers = noAnswers();
  let request;
  let sentLabel;
  let screenText = '';
  if (source === 'docx') {
    const ex = fx.type === 'docx' ? await extractDocx(bytes, { maxOutputChars: docxMax }) : await extractHwp(bytes, { maxOutputChars: docxMax });
    if (!ex.ok)
      return {
        status: `뽑기 실패 ${ex.code}`,
        result: { kind: 'failed', reason: 'extract', message: ex.message },
        notes,
        asked,
        calls: [],
      };
    if (ex.stats.truncated) notes.push(`문서 ${ex.stats.charCount}자 중 ${docxMax}자까지만 보냄`);
    notes.push(...ex.warnings);
    let m = maskMemo(ex.text, docxMax, answers, 'memo');
    if (openAsks(m.asks, answers).length) {
      asked.push(...m.asks.map((a) => a.word));
      if (!answer.name_answers)
        return {
          status: `보내기 전 이름 물음 ${asked.join(' · ')}(정답표에 답 없음 — 멈춤)`,
          result: { kind: 'failed', reason: 'asked', message: '물음' },
          notes,
          asked,
          calls: [],
        };
      answers = {
        names: answer.name_answers.names,
        notNames: answer.name_answers.not_names,
      };
      m = maskMemo(ex.text, docxMax, answers, 'memo');
      notes.push(`보내기 전 물음 ${asked.length}개(${asked.join(' · ')}) → 정답표 답으로 다시 가림(가림 ${m.masked}곳)`);
    }
    screenText = m.text;
    request = {
      center_id: centerId,
      post_id: null,
      source: 'docx',
      text: m.text,
      screen_masked: m.masked,
      name_answers: { names: answers.names, not_names: answers.notNames },
    };
    sentLabel = `글자 ${[...m.text].length}자(${fx.type})`;
  } else {
    request = {
      center_id: centerId,
      post_id: null,
      source,
      file: { mime: fx.mime, data: Buffer.from(bytes).toString('base64') },
    };
    sentLabel = `파일 1개(${fx.mime}, ${bytes.length}바이트)`;
  }

  const calls = [];
  const once = async (req) => {
    const r = await call(req);
    calls.push({
      status: r.status,
      run_id: typeof r.body?.run_id === 'number' ? r.body.run_id : null,
      tokens: r.tokens ?? null,
      usd: r.usd ?? null,
    });
    return r;
  };
  let r = await once(request);
  let result = readExtractResponse(r.body, r.status);
  if (result.kind === 'confirm') {
    asked.push(...result.words.map((w) => w.word));
    notes.push(`서버 이름 물음 ${result.words.map((w) => w.word).join(' · ')}`);
    if (answer.name_answers) {
      const a = answer.name_answers;
      request = {
        ...request,
        name_answers: {
          names: [...new Set([...answers.names, ...a.names])],
          not_names: [...new Set([...answers.notNames, ...a.not_names])],
        },
      };
      r = await once(request);
      result = readExtractResponse(r.body, r.status);
    }
  }
  const made = {
    status: `${r.status} ${r.body?.ok === true ? 'ok' : (r.body?.reason ?? '')}`.trim(),
    build: typeof r.body?.build === 'string' ? r.body.build : null,
    result,
    asked,
    notes,
    calls,
    sent: sentLabel,
    sentText: r.sentText ?? screenText,
    rawBody: JSON.stringify(r.body ?? null),
  };
  if (result.kind !== 'done') return made;
  // 화면이 고른 틀. P7 관문(isGated): 수업 살펴보기 · 학습노트는 글 만들기(write), 센터 이모저모는 센터 이야기 글쓰기(stories)로 안내 — 관문이 아니면 null
  const suggested = result.extracted.kind_suggest;
  const { template, note } = kindToTemplate(suggested, kindChoices(centerId));
  const guide = isGated(suggested) ? (suggested === MF_DAILY ? 'stories' : 'write') : null;
  if (note) notes.push(note);
  if (!result.passed) notes.push(`문장 검사 불합격(걸린 것 ${result.hits.map((h) => `${h.rule}:${h.match}`).join(', ') || '없음'}) — 칸 · 표만 씀`);
  if (result.blanked.length) notes.push(`서버가 비운 칸 ${result.blanked.length}개(${result.blanked.map((b) => `${b.where}:${b.problem}`).join(', ')})`);
  if (result.warns.length) notes.push(`경고 ${result.warns.map((w) => w.match).join(', ')}`);
  return {
    ...made,
    template,
    guide,
    extracted: result.extracted,
    composed: composeText(result.extracted, result.passed),
    classRows: template === 'class_open' ? classRows(result.extracted) : [],
  };
}

/** 문장 만들기(학급개설안내) 요청 — 자료 읽기에서 나온 반 칸으로(화면의 [AI 로 문장 만들기]와 같은 buildRequest) */
export function writeRequest(rows, centerId = CENTER_DEFAULT) {
  if (!rows?.length) return null;
  return buildRequest({
    template: 'class_open',
    center_id: centerId,
    post_id: null,
    templateData: { classes: rows },
    memo: '',
  }).request;
}

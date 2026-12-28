/**
 * 묶음 하나를 화면과 같은 차례로 돌린다(가짜 · 실제 길 공통). 길(backend)이 서버 함수를 부르고, 이 파일은 화면 조각만 쓴다.
 *   1) 워드 · 한글은 화면과 같은 뽑기(doc-extract · hwp-extract, 글자 상한 docxMax) → 가리기(ai-write maskMemo) → 이름 물음이 뜨면 정답표 답으로 다시
 *      PDF · 사진은 파일 그대로(base64)
 *      문서 속 그림(원장님 요구 2026-12-22 — 화면 make-from-input.ts 와 같은 고르기 pickDocReads · 문서당 3장 · 사람이 넣은 파일 먼저):
 *        화면은 사람이 보고 넣기로 고른 그림만 보낸다(picture-look.ts). 이 도구(Node)에는 고르는 사람이 없어서, 묶음 목록에 pics: "drawn"
 *        (프로그램이 그린 그림)이 있고, 꺼낸 그림 한 장 한 장이 allowPic(저장소 고정 목록 sha256 — drawn.mjs)을 지날 때만 보낸다.
 *        표시가 없으면 보내지 않고 notes 에 적는다. 표시가 있는데 목록에 없는 그림이면 부르기 전에 멈춘다(표시만 믿지 않음 — 채점 #320 −1).
 *      올린 글자 그림(extra — 포스터 · 안내문 캡처 · 표 사진): 화면 [사진 · 캡처]처럼 그대로 함께 보낸다(화면은 이 그림도 사람이 넣기로 고른 뒤에 보낸다).
 *      파일이 둘 이상이거나 글자 + 파일이면 새 서버 모양 files[](request.ts), 파일 하나만이면 지금처럼 file.
 *   2) backend.extract(요청) — 부르기 전마다 ask(kind) 로 막이(호출 수 · 누적 비용)를 묻는다. 서버 이름 물음 뒤 다시 보내기도 한 번으로 센다
 *   3) 응답 읽기 · 틀 고르기 · 글 조립은 화면 조각(make-from-read.ts) 그대로
 */
import { buildRequest, maskMemo, noAnswers, openAsks } from '../../src/lib/admin/ai-write.ts';
import { classRows, composeText, isGated, kindChoices, kindToTemplate, MF_DAILY, readExtractResponse } from '../../src/lib/admin/make-from-read.ts';
import { extractDocx } from '../../src/lib/admin/doc-extract.ts';
import { extractHwp } from '../../src/lib/admin/hwp-extract.ts';
import { extractDocImages, pickDocReads } from '../../src/lib/admin/doc-images.ts';
import { MF_LIMITS } from '../../src/lib/admin/make-from-read.ts';
import { sourceOf } from './lib.mjs';
import { answeredBy } from '../trial-price.mjs';

export const CENTER_DEFAULT = 'songdo';

/** 막혀서 부르지 못함 */
export class Stopped extends Error {}

/**
 * 자료 읽기 한 묶음 → judge() 에 넘길 made.
 * call(request) 는 { status, body, sentText?, tokens? } 를 돌려주고, 부르기 전에 막이를 지나야 한다(막히면 Stopped 를 던진다).
 */
export async function runExtract({ fx, answer, bytes, docxMax, centerId = CENTER_DEFAULT, call, extras = [], allowPic = () => false }) {
  const source = sourceOf(fx.type);
  const notes = [];
  const asked = [];
  let answers = noAnswers();
  let request;
  let sentLabel;
  let screenText = '';
  // 올린 글자 그림(사람이 넣은 파일 — 먼저) · 문서 속 그림(뒤). 합 10MB 안(화면 MF_LIMITS.filesBytes)
  const files = [];
  let total = 0;
  const add = (mime, b) => {
    if (total + b.length > MF_LIMITS.filesBytes) return false;
    total += b.length;
    files.push({ mime, data: Buffer.from(b).toString('base64') });
    return true;
  };
  for (const x of extras) if (!add(x.mime, x.bytes)) notes.push(`올린 그림이 합 10MB 를 넘어 ${x.mime} 한 장을 보내지 않음`);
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
    // 문서 속 그림: 묶음이 pics: "drawn" 일 때만(위 머리말 — 얼굴 찾기 대신 묶음의 표시)
    const pics = await extractDocImages(bytes, fx.type === 'docx' ? 'docx' : fx.type === 'hwpx' ? 'hwpx' : 'hwp').catch(() => null);
    const n = pics?.images.length ?? 0;
    if (n && fx.pics !== 'drawn') notes.push(`문서 속 그림 ${n}장 — 이 도구는 얼굴 찾기가 없어 보내지 않음(묶음에 pics: "drawn" 표시가 있을 때만)`);
    else if (n) {
      const room = MF_LIMITS.filesWithText - files.length;
      const pick = pickDocReads(pics.images, room);
      let sentPics = 0;
      // 막이: 고른 그림이 고정 목록에 없으면 하나도 보내지 않고 멈춘다(부르기 전)
      const unknown = pick.filter((i) => !allowPic(pics.images[i].bytes));
      if (unknown.length) throw new Error(`그림 막이: 문서 속 그림 ${unknown.map((i) => i + 1).join(' · ')}번이 고정 목록(sha256)에 없습니다 — pics "drawn" 표시만으로는 보내지 않고 멈춤`);
      for (const i of pick) if (add(pics.images[i].type, pics.images[i].bytes)) sentPics += 1;
      notes.push(`문서 속 그림 ${n}장 가운데 ${sentPics}장을 함께 보냄(글자가 있을 만한 그림 — 문서당 3장)`);
    }
    request = {
      center_id: centerId,
      post_id: null,
      source: 'docx',
      text: m.text,
      screen_masked: m.masked,
      name_answers: { names: answers.names, not_names: answers.notNames },
    };
    sentLabel = `글자 ${[...m.text].length}자(${fx.type})${files.length ? ` + 그림 ${files.length}장` : ''}`;
    if (files.length) request.files = files;
  } else {
    const main = { mime: fx.mime, data: Buffer.from(bytes).toString('base64') };
    request = { center_id: centerId, post_id: null, source };
    if (files.length) request.files = [main, ...files];
    else request.file = main;
    sentLabel = `파일 ${1 + files.length}개(${fx.mime}, ${bytes.length}바이트${files.length ? ` + 올린 그림 ${files.length}장` : ''})`;
  }

  const calls = [];
  const once = async (req) => {
    const r = await call(req);
    calls.push({
      status: r.status,
      run_id: typeof r.body?.run_id === 'number' ? r.body.run_id : null,
      tokens: r.tokens ?? null,
      usd: r.usd ?? null,
      ...answeredBy(r.body),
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
    filesSent: request.files ? request.files.length : request.file ? 1 : 0,
    // 그림 갈래(보낸 files 차례 — 서버 image-kinds.ts): 글자 그림이 text 로 읽혔는지 보고서에 남긴다
    imageKinds: result.kind === 'done' ? (result.image_kinds ?? []) : [],
    fileMimes: request.files ? request.files.map((f) => f.mime) : request.file ? [request.file.mime] : [],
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

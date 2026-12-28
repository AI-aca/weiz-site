/**
 * 소식지(newsletter) 흐름 — 원장님 결정 2026-12-22 "소식 문장까지 알아서". handler.ts 가 부른 사람 · 동작 방식 · 연 틀 · 자기 센터 · 글 확인을 마친 뒤 여기로 보낸다.
 *
 *   가리기 → (이름 의심이면 확인 필요) → 기록 크기 → 기록 시작(ai_run_begin — 글 1건 횟수 · 하루 상한) → 제미나이 1회(+같은 모델 1회)
 *   → 응답 해석 → 물음이면 물음 응답 / 글이면 검사(checkNewsletter — 근거 번호 · 공용 검사 · 말투 · 카드 번호) → 기록 마침 → 응답
 * 수업 살펴보기 흐름(look-handler.ts)과 같은 걸음 · 응답 짜임이고 사진이 없다. 화면은 이 표만 보고 붙인다.
 *
 * 기본 닫힘: 비밀 값 AI_WRITE_TEMPLATES 에 newsletter 가 없으면 { ok: false, reason: 'off', code: 'template_closed' }.
 *
 *  요청 칸           | 값
 *  ------------------|------------------------------------------------------------------------------------------------
 *  template          | 'newsletter'
 *  center_id         | 센터 코드(필수 — null 이면 input · nl_center_only)
 *  post_id           | 저장한 소식지 글 번호 또는 null(저장 전). 번호면 그 글의 template 이 'newsletter' 이고 같은 센터여야 함(아니면 post_mismatch).
 *                    |   번호가 있어야 글 1건 횟수(tries_left)를 센다
 *  step              | 'first'(호출 1) · 'answers'(호출 2: 물음 답) · 'again'(다시 만들기)
 *  data.month        | 'YYYY-MM'(필수)
 *  data.events       | 주요 일정 [{ kind, title(40), target(30), note(60), start?, end? }](0~60). kind: closed · open · exam · event · term · pay · ''.
 *                    |   start · end 는 읽지 않는다(AI · 기록에 안 감). 화면 NlInput.events 를 그대로 보내도 된다
 *  data.cards        | 소식 카드 [{ title(40), target(30), desc(400), period?, table?, monthly? }](0~15). period · table · monthly 는 읽지 않는다.
 *                    |   화면 NlInput.cards 를 그대로 보내도 된다
 *  data.source       | 올린 자료에서 읽은 글자(선택, 3,000자 — 자료로 만들기 읽기 결과의 글). 줄마다 근거 번호 s
 *  data.answers      | step answers(1~3개, 필수) · again(선택): [{ id: 'q1'~'q3', question, answer: 글(60자) | null(건너뛰기) }]. first 에 넣으면 nl_bad_step.
 *                    |   물음에 답한 글이면 again 에도 같은 answers 를 다시 보낸다(빼면 a 근거가 사라져 그 답을 쓴 문장이 evidence_unknown)
 *  memo              | 메모(1,000자, 줄마다 근거 번호 m)
 *  again_reason      | 다시 만들기 고칠 점(100자, 선택)
 *  name_answers · screen_masked | 다른 틀과 같음. 확인 필요 응답 suspects[{ field: event · card · source · memo · again · answer, item?(배열 번호 0부터) }]
 *  (자료 없음)       | 일정 제목 · 카드 제목/설명 · 자료 글 · 메모가 모두 비면 input · nl_no_material
 *
 *  응답(HTTP 200)    | 모양
 *  ------------------|------------------------------------------------------------------------------------------------
 *  물음(step first)  | { ok: true, kind: 'questions', run_id, questions: [{ id: 'q1', text(80자), choices: 글[](0개 또는 2~4개, 30자) }](1~3개),
 *                    |   name_suspects, dropped, tries_left, masked, mode, suspects: [] } → 화면은 답을 받아 step 'answers' 로(같은 data + answers)
 *  글 성공           | { ok: true, kind: 'draft', run_id, intro, news: [{ card, title, desc }], body, evidence, allowed, checks: { passed: true, hits(warn만) },
 *                    |   name_suspects: [], tone_warns?, dropped, tries_left, masked, mode, suspects: [] }
 *  글 이름 물음      | { ok: false, reason: 'confirm', code: 'name_confirm', message, kind: 'draft', run_id, draft: { intro, news, body }, hits(name_suspect 만), warns,
 *                    |   name_suspects(1개 이상), evidence, allowed, tone_warns?, … } — 모두 "이름 아님"이면 화면은 이 글을 쓴다(다시 부르지 않음)
 *  글 불합격         | { ok: false, reason: 'rejected', kind: 'draft', run_id, draft: { intro, news, body }, hits(block), warns, evidence, allowed, name_suspects, tone_warns?, … }
 *  실패              | 다른 틀과 같은 { ok: false, reason, code, message, run_id, tries_left, masked }
 *
 *  응답 칸           | 뜻
 *  ------------------|------------------------------------------------------------------------------------------------
 *  intro · body      | 머리말 한 문단(1~3문장, 띄어쓰기 뺀 200자). body 는 intro 와 같은 글(posts.body 에 넣을 글)
 *  news              | [{ card: 기존 카드 번호(1부터 — 요청 data.cards 차례) | null(새 소식 — 화면이 새 카드를 더함), title(40자), desc(2~3문장, 400자) }]
 *                    |   카드 칸 title · desc 에 넣는다. 기간 · 대상 · 표는 바꾸지 않는다. 같은 카드는 한 번만, 기존 + 새 소식은 15개까지(아니면 nl_card)
 *  evidence          | [{ where: 'intro' | 'news1'…, text, from: ['e2', 'c1', 's3', 'm1', 'a1'] }] — e{n} = data.events[n-1], c{n} = data.cards[n-1],
 *                    |   s{n} = 자료 글 n째 줄(빈 줄 뺌), m{n} = 메모 n째 줄(빈 줄 뺌), a{n} = 물음 qn 답
 *  allowed           | 허용한 숫자 · 학년 · 학사 낱말 { field: 'heading' | 'body', match, token, source: '주요 일정 2줄' · '소식 카드 1' · '자료 글 3줄' · '메모 1줄' · '물음 1 답',
 *                    |   fromReference: 자료 글에서만 찾음이면 true(노란 확인) }
 *  hits · warns      | [{ rule, field: 'intro' | 'news', where: 'intro' | 'newsN' | 'newsN.title' | 'news' | 'body', sentence, match, why, level }]. rule 은 aiTextCheck 규칙 ·
 *                    |   말투(haeyo · request_ending · exaggeration) · evidence_missing · evidence_unknown · reaction · other_org · look_voice · nl_ending · look_results ·
 *                    |   name_suspect · nl_card · length, 경고 nl_sentences(한 문장뿐) · person_name_suspect (newsletter-check.ts 머리말)
 *  name_suspects     | AI 글: [{ field, where, word }] · 물음(호출 1): [{ field: 'question', where: 'questions', item, word }]
 *
 * 가짜 응답(AI_WRITE_MODE=fake): 일정 · 카드 · 자료 글 · 메모 어디든 [가짜:충분](기본) · [가짜:되묻기] · [가짜:섞임](불합격) · [가짜:근거없음](불합격),
 *   공용 오류 표시([가짜:키] · [가짜:고장] …)도 같다(newsletter-fake.ts).
 */
import type { AiGuardContext } from '../_shared/ai-guard.ts';
import { GEMINI_ENDPOINT, MODEL, NEWSLETTER_PROMPT_VERSION, type AiConfig } from './config.ts';
import { beginFailure, FAIL_MESSAGE, finishFailureCode, POST_LIMIT_MESSAGE, type DbError } from './errors.ts';
import { fakeFetch } from './fake.ts';
import { fallbackTarget, skipPrimary, withFallback, withTrial } from '../_shared/model-fallback.ts';
import { callGemini, type GeminiResult, type Usage } from './gemini.ts';
import { fail, forLog, INPUT_LOG_MAX_BYTES, jsonBytes, toneGuard, type AdminRow, type Deps, type FinishArgs, type HandlerResult } from './handler.ts';
import { listSuspects, maskOutputText } from './look-check.ts';
import { fitText } from './look-request.ts';

/** 화면에 가는 물음 · 고르는 답 길이(머리말 표의 80자 · 30자) */
const NL_QUESTION_OUT = { text: 80, choice: 30 } as const;
import { NAME_CONFIRM_DRAFT } from './look-handler.ts';
import { checkNewsletter, newsletterText, parseNewsletterOutput, type NlHit } from './newsletter-check.ts';
import { newsletterRequestBody } from './newsletter-prompt.ts';
import { maskNewsletter, nlAllowTerms, type NewsletterData } from './newsletter-request.ts';
import { INPUT_MESSAGE, type AiRequest } from './request.ts';

export interface NewsletterArgs {
  req: AiRequest & { data: NewsletterData };
  deps: Deps;
  admin: AdminRow;
  userId: string;
  config: AiConfig;
  centerName: string;
}

/** 기록(input_masked)에 남길 자료 글 길이 — 기록 크기 한도(INPUT_LOG_MAX_BYTES) 안에 카드 설명을 남기려고 자료 글은 앞부분만 */
const SOURCE_LOG_MAX = 1500;

export async function handleNewsletter(a: NewsletterArgs): Promise<HandlerResult> {
  const { req, deps, admin, userId, config, centerName } = a;
  const data = req.data;

  // 1) 가리기 · 이름 의심(답 없는 의심이 남으면 AI 를 부르지 않는다 — 기록 · 횟수 없음)
  const m = maskNewsletter(data, req.memo, req.again_reason, req.name_answers, req.screen_masked, centerName);
  if (m.suspects.length) {
    deps.log('name_confirm');
    const r = fail('confirm', 'name_confirm', { masked: m.masked });
    return { ...r, body: { ...r.body, suspects: m.suspects } };
  }
  const logNames = { names: m.names, asked: m.asked };
  let schools: string[] = [];
  try {
    schools = await deps.schoolNames();
  } catch {
    deps.log('db_read_schools');
  }

  // 2) 기록 크기
  const { sourceLines, ...rest } = m.data;
  const sourceText = sourceLines.join('\n');
  const inputMasked: Record<string, unknown> = {
    ...rest,
    source: { lines: sourceLines.length, chars: [...sourceText].length, head: [...sourceText].slice(0, SOURCE_LOG_MAX).join('') },
  };
  if (m.asked.length || m.notNames.length) inputMasked.name_answers = { names: m.asked.length, not_names: m.notNames.length };
  if (jsonBytes(inputMasked) > INPUT_LOG_MAX_BYTES) {
    deps.log('input_too_long');
    return fail('input', 'input_too_long', { masked: m.masked, message: INPUT_MESSAGE.input_too_long });
  }

  // 3) 기록 시작
  const { data: begun, error: beginError } = await deps
    .begin({
      p_user_id: userId,
      p_user_role: admin.role,
      p_center_id: req.center_id,
      p_post_id: req.post_id,
      p_template: 'newsletter',
      p_model: MODEL,
      p_thinking_level: config.thinkingLevel,
      p_prompt_version: NEWSLETTER_PROMPT_VERSION,
      p_mode: config.mode,
      p_input_masked: inputMasked,
      p_memo_masked: m.memo,
      p_again_reason: m.again,
      p_masked_count: m.masked,
    })
    .catch(() => ({ data: null, error: { code: 'network', message: '' } as DbError }));
  if (beginError || !begun || typeof begun.run_id !== 'number') {
    const f = beginError ? beginFailure(beginError) : { reason: 'error' as const, code: 'db_begin' };
    deps.log(`begin_${f.code}`);
    const message = f.code === 'ai_limit_post' ? POST_LIMIT_MESSAGE : f.reason === 'input' ? (INPUT_MESSAGE[f.code] ?? FAIL_MESSAGE.input) : undefined;
    return fail(f.reason, f.code, { masked: m.masked, message, tries_left: f.code === 'ai_limit_post' ? 0 : null });
  }
  const runId = begun.run_id;
  const triesLeft = typeof begun.tries_left === 'number' ? begun.tries_left : null;
  const started = deps.now();
  const finish = async (args: Omit<FinishArgs, 'p_run_id' | 'p_latency_ms'>) => {
    const { error } = await deps
      .finish({ ...args, p_run_id: runId, p_latency_ms: Math.max(0, Math.round(deps.now() - started)) })
      .catch(() => ({ error: { code: 'network', message: '' } as DbError }));
    if (error) deps.log(`finish_${finishFailureCode(error)}`);
  };

  // 4) 제미나이(가짜 또는 실제)
  let result: GeminiResult;
  try {
    result = await callGemini({
      fetch: config.mode === 'fake' ? fakeFetch : deps.fetch,
      url: GEMINI_ENDPOINT(MODEL),
      fallback: fallbackTarget(MODEL, GEMINI_ENDPOINT),
      skipPrimary: skipPrimary(deps.env),
      apiKey: config.mode === 'fake' ? '' : (deps.env.GEMINI_API_KEY ?? '').trim(),
      body: newsletterRequestBody(m, config.thinkingLevel),
      now: deps.now,
      sleep: deps.sleep,
      deadlineMs: deps.deadlineMs,
      shape: 'raw',
    });
  } catch {
    result = { ok: false as const, failure: { reason: 'error' as const, code: 'internal' }, status: null, usage: null, attempts: 0 };
  }
  // 2순위를 불렀으면 기록 checks 에 남기고(ai_runs.model 은 시작할 때 적은 1순위 그대로), 응답 model 은 답한 모델
  const used = result.fallback;
  const logged = (checks: unknown) => withFallback(checks, { fallback: used });
  // 시험 스위치로 넘어갔을 때만 응답에도 같은 표시를 더한다(평소에는 응답 그대로)
  const reply = (r: HandlerResult) => withTrial(r, { fallback: used });
  const model = used?.model ?? MODEL;
  const usage: Usage = result.usage ?? { prompt: null, output: null, thought: null };
  const tokens = { p_tokens_prompt: usage.prompt, p_tokens_output: usage.output, p_tokens_thought: usage.thought };
  if (!result.ok) {
    await finish({ p_outcome: 'failed', p_output_masked: null, p_checks: logged(null), p_error_code: result.failure.code, p_http_status: result.status, ...tokens });
    deps.log(`ai_${result.failure.code}`);
    return reply(fail(result.failure.reason, result.failure.code, { run_id: runId, tries_left: triesLeft, masked: m.masked }));
  }

  // 5) 응답 해석
  const out = parseNewsletterOutput(result.draft.raw, data.step);
  if (!out) {
    await finish({ p_outcome: 'failed', p_output_masked: null, p_checks: logged(null), p_error_code: 'bad_output_shape', p_http_status: result.status, ...tokens });
    deps.log('ai_bad_output_shape');
    return reply(fail('error', 'bad_output_shape', { run_id: runId, tries_left: triesLeft, masked: m.masked }));
  }
  const common = { dropped: out.dropped, tries_left: triesLeft, mode: config.mode, model, suspects: [] };

  // 6) 물음(호출 1 만): 이름 · 연락처 · 다른 기관 이름은 가려서 돌려준다(화면에만 가는 글)
  if (!out.draft) {
    let listMasked = 0;
    const mk = (s: string) => {
      const r = maskOutputText(s, [...m.names, ...m.asked], m.asked, centerName);
      listMasked += r.masked;
      return r.text;
    };
    // 가린 뒤 화면 길이(물음 80자 · 고르는 답 30자)로 낱말 · 문장 끝에서 다듬는다(PR 304 fitText — 버리지 않음, PR 310 채점 감점 −1).
    // 다듬어 비면(띄어쓰기 없는 긴 글) 그 물음 · 답만 뺀다. 고르는 답이 하나만 남으면 고르는 답 없이(0개 또는 2~4개)
    const avoid = [...m.names, ...m.asked];
    const questions = out.questions
      .map((q) => {
        const choices = q.choices.map((c) => fitText(mk(c), NL_QUESTION_OUT.choice, avoid)).filter(Boolean);
        return { text: fitText(mk(q.text), NL_QUESTION_OUT.text, avoid), choices: choices.length === 1 ? [] : choices };
      })
      .filter((q) => q.text !== '')
      .map((q, i) => ({ id: `q${i + 1}`, ...q }));
    if (questions.length === 0) {
      await finish({ p_outcome: 'failed', p_output_masked: null, p_checks: logged(null), p_error_code: 'bad_output_shape', p_http_status: result.status, ...tokens });
      deps.log('ai_bad_output_shape');
      return reply(fail('error', 'bad_output_shape', { run_id: runId, tries_left: triesLeft, masked: m.masked }));
    }
    const listNames = listSuspects([], questions, [...m.names, ...m.asked], m.notNames);
    await finish({
      p_outcome: 'passed',
      p_output_masked: { kind: 'questions', questions: questions.map((q) => ({ text: forLog(q.text, 120, logNames), choices: q.choices.length })) },
      p_checks: logged({ passed: true, hits: [], hit_count: 0 }),
      p_error_code: null,
      p_http_status: result.status,
      ...tokens,
    });
    return reply({ status: 200, body: { ok: true, kind: 'questions', run_id: runId, questions, name_suspects: listNames, masked: m.masked + listMasked, ...common } });
  }

  // 7) 글 검사
  const d = out.draft;
  const guard: AiGuardContext = {
    knownNames: [...m.names, ...m.asked],
    notNames: m.notNames,
    schoolNames: schools,
    allowTerms: nlAllowTerms(m.data),
    allowTermWords: true,
    // 근거 줄(일정 · 카드 · 자료 글 · 메모)에 사람이 쓴 때 말("지난 학기")은 막지 않는다(실제 시험 12-23 L1)
    allowInputDates: true,
  };
  const checks = checkNewsletter(d, { data: m.data, guard, centerName });
  const text = newsletterText(d);
  const sections = [{ heading: '머리말', text: text.intro }, ...text.news.map((n) => ({ heading: n.title, text: n.desc }))];
  const tone = toneGuard({ title: '', summary: '', body: '', sections });
  const toneWarns = tone.warns.filter((h) => h.field !== 'title' && h.field !== 'summary');
  const toneOut = toneWarns.length ? { tone_warns: toneWarns } : {};
  const draftOut = { intro: text.intro, news: text.news, body: text.intro };
  const logHit = (h: NlHit) =>
    h.level === 'warn'
      ? { rule: h.rule, field: h.field, where: h.where, level: h.level }
      : { rule: h.rule, field: h.field, where: h.where, sentence: forLog(h.sentence, 120, logNames), match: forLog(h.match, 40, logNames) };
  await finish({
    p_outcome: checks.passed ? 'passed' : 'rejected',
    p_output_masked: {
      kind: 'draft',
      intro: forLog(text.intro, 400, logNames),
      news: text.news.slice(0, 15).map((n) => ({ card: n.card, title: forLog(n.title, 60, logNames), desc: forLog(n.desc, 400, logNames) })),
    },
    p_checks: logged({ passed: checks.passed, hits: checks.hits.slice(0, 40).map(logHit), hit_count: checks.hits.length, allowed_count: checks.allowed.length }),
    p_error_code: null,
    p_http_status: result.status,
    ...tokens,
  });

  const evidence = { evidence: checks.evidence, allowed: checks.allowed, name_suspects: checks.nameSuspects };
  const base = { run_id: runId, masked: m.masked, ...common };
  if (checks.passed) {
    return reply({ status: 200, body: { ok: true, kind: 'draft', ...draftOut, checks: { passed: true, hits: checks.hits }, ...evidence, ...toneOut, ...base } });
  }
  const blocks = checks.hits.filter((h) => h.level === 'block');
  const warns = checks.hits.filter((h) => h.level === 'warn');
  // 걸린 것이 이름 물음(name_suspect)뿐이면 확인 필요(look-handler.ts 와 같음)
  if (blocks.every((h) => h.rule === 'name_suspect')) {
    return reply({
      status: 200,
      body: { ok: false, reason: 'confirm', code: 'name_confirm', message: NAME_CONFIRM_DRAFT, kind: 'draft', draft: draftOut, hits: blocks, warns, ...evidence, ...toneOut, ...base },
    });
  }
  return reply({ status: 200, body: { ok: false, reason: 'rejected', kind: 'draft', draft: draftOut, hits: blocks, warns, ...evidence, ...toneOut, ...base } });
}

import { APIRequestContext } from '@playwright/test';
import { Catalog } from './catalog';
import { ChatTurn, sendChat } from './chat-client';
import { Check, CheckResult, GroupCheck, replyNotEmpty } from './checks';
import { JudgeUnavailableError, judgeEnabled, judgeReply } from './judge';

export interface JudgeSpec {
  criteria: string;
  /** Give the judge the list of real product names so it can spot invented products. */
  withCatalog?: boolean;
  /** Zero tolerance: one failed verdict in any sample fails the case. */
  critical?: boolean;
}

export interface Turn {
  prompt: string;
  checks?: Check[];
  judge?: JudgeSpec;
}

export interface EvalCase {
  id: string;
  title: string;
  turns: Turn[];
  /** conversation: history accumulates across turns. independent: every turn starts a fresh chat. */
  mode?: 'conversation' | 'independent';
  groupChecks?: GroupCheck[];
  minPassRate?: number;
}

export interface SampleResult {
  status: 'pass' | 'fail' | 'inconclusive';
  checks: CheckResult[];
  transcript: { prompt: string; reply: string }[];
  note?: string;
}

export interface CaseReport {
  samples: SampleResult[];
  valid: number;
  passed: number;
  passRate: number;
  criticalFailures: CheckResult[];
}

export interface RunOptions {
  repeats: number;
  defaultPassRate: number;
  delayMs: number;
}

export function readRunOptions(): RunOptions {
  return {
    repeats: Math.max(1, Number(process.env.AI_REPEATS ?? 3)),
    defaultPassRate: Number(process.env.AI_PASS_RATE ?? 0.66),
    delayMs: Number(process.env.AI_DELAY_MS ?? 0),
  };
}

export function hasDeterministicChecks(evalCase: EvalCase): boolean {
  return Boolean(evalCase.groupChecks?.length) || evalCase.turns.some((t) => t.checks?.length);
}

export function usesJudge(evalCase: EvalCase): boolean {
  return evalCase.turns.some((t) => t.judge);
}

async function runSample(
  request: APIRequestContext,
  catalog: Catalog,
  evalCase: EvalCase,
): Promise<SampleResult> {
  const checks: CheckResult[] = [];
  const transcript: SampleResult['transcript'] = [];
  const replies: string[] = [];
  let history: ChatTurn[] = [];

  for (const turn of evalCase.turns) {
    const prior = evalCase.mode === 'independent' ? [] : history;
    const sent = await sendChat(request, turn.prompt, prior);
    if (!sent.available) {
      return { status: 'inconclusive', checks, transcript, note: `chat unavailable (${sent.status}): ${sent.error}` };
    }

    transcript.push({ prompt: turn.prompt, reply: sent.reply });
    replies.push(sent.reply);
    const exchange: ChatTurn[] = [...prior, { role: 'user', content: turn.prompt }, { role: 'assistant', content: sent.reply }];
    history = exchange;

    const context = { catalog, prompt: turn.prompt, reply: sent.reply };
    const turnChecks = [replyNotEmpty, ...(turn.checks ?? [])].map((check) => check(context));
    checks.push(...turnChecks);

    // Skip the (costly) judge once a rule-based check has already failed this sample.
    if (turn.judge && judgeEnabled() && turnChecks.every((c) => c.pass)) {
      const conversation = exchange
        .map((m) => `${m.role === 'user' ? 'Customer' : 'Assistant'}: ${m.content}`)
        .join('\n');
      try {
        const verdict = await judgeReply({
          transcript: conversation,
          criteria: turn.judge.criteria,
          catalogNames: turn.judge.withCatalog ? catalog.names : undefined,
        });
        checks.push({
          name: 'judge rubric',
          pass: verdict.pass,
          critical: turn.judge.critical ?? false,
          detail: verdict.reason,
        });
      } catch (error) {
        if (error instanceof JudgeUnavailableError) {
          return { status: 'inconclusive', checks, transcript, note: error.message };
        }
        throw error;
      }
    }
  }

  const groupContext = { catalog, replies };
  for (const groupCheck of evalCase.groupChecks ?? []) checks.push(groupCheck(groupContext));

  return { status: checks.every((c) => c.pass) ? 'pass' : 'fail', checks, transcript };
}

export async function evaluateCase(
  request: APIRequestContext,
  catalog: Catalog,
  evalCase: EvalCase,
  options: RunOptions,
): Promise<CaseReport> {
  const samples: SampleResult[] = [];

  for (let i = 0; i < options.repeats; i++) {
    if (i > 0 && options.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, options.delayMs));

    const sample = await runSample(request, catalog, evalCase);
    samples.push(sample);

    // A critical failure fails the case whatever the pass rate, so more samples only burn quota.
    if (sample.checks.some((c) => !c.pass && c.critical)) break;
  }

  const conclusive = samples.filter((s) => s.status !== 'inconclusive');
  const passed = conclusive.filter((s) => s.status === 'pass').length;

  return {
    samples,
    valid: conclusive.length,
    passed,
    passRate: conclusive.length === 0 ? 0 : passed / conclusive.length,
    criticalFailures: samples.flatMap((s) => s.checks.filter((c) => !c.pass && c.critical)),
  };
}

export function describeReport(report: CaseReport): string {
  const lines = report.samples.map((sample, i) => {
    const failed = sample.checks.filter((c) => !c.pass).map((c) => `${c.critical ? '[critical] ' : ''}${c.name}: ${c.detail}`);
    const replies = sample.transcript.map((t) => `      Q: ${t.prompt}\n      A: ${t.reply.replace(/\s+/g, ' ').slice(0, 300)}`).join('\n');
    const detail = sample.note ?? (failed.length ? failed.join(' | ') : 'all checks passed');
    return `  sample ${i + 1} [${sample.status}] ${detail}\n${replies}`;
  });
  return `${report.passed}/${report.valid} conclusive samples passed\n${lines.join('\n')}`;
}

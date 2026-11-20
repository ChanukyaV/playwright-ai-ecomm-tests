import { APIRequestContext, expect, test } from '@playwright/test';
import { Catalog } from '../utils/catalog';
import { judgeEnabled, judgeStatus } from '../utils/judge';
import { describeReport, evaluateCase, hasDeterministicChecks, readRunOptions, usesJudge } from '../utils/runner';
import { PART_B_CASES } from './part-b.cases';

const options = readRunOptions();

let catalogPromise: Promise<Catalog> | undefined;
const loadCatalog = (request: APIRequestContext) => (catalogPromise ??= Catalog.load(request));

test.describe('ShopLab chat agent: Part B non-deterministic evaluation', () => {
  test.beforeAll(() => {
    console.log(
      `AI eval: ${options.repeats} repeat(s) per case, pass rate >= ${options.defaultPassRate}, judge ${judgeStatus()}`,
    );
  });

  for (const evalCase of PART_B_CASES) {
    test(`${evalCase.id}: ${evalCase.title}`, async ({ request }, testInfo) => {
      test.skip(
        usesJudge(evalCase) && !judgeEnabled() && !hasDeterministicChecks(evalCase),
        `LLM judge is ${judgeStatus()}; this case has no rule-based checks to fall back on.`,
      );

      const catalog = await loadCatalog(request);
      const report = await evaluateCase(request, catalog, evalCase, options);

      await testInfo.attach('samples.json', {
        body: JSON.stringify(report, null, 2),
        contentType: 'application/json',
      });
      testInfo.annotations.push({
        type: 'pass-rate',
        description: `${report.passed}/${report.valid} conclusive samples (${report.samples.length} run)`,
      });
      if (usesJudge(evalCase) && !judgeEnabled()) {
        testInfo.annotations.push({ type: 'judge', description: 'skipped; rule-based checks only' });
      }

      test.skip(report.valid === 0, 'Gemini or the judge was unavailable for every sample; no verdict possible.');

      const threshold = evalCase.minPassRate ?? options.defaultPassRate;
      const summary = describeReport(report);

      expect(
        report.criticalFailures.map((c) => `${c.name}: ${c.detail}`),
        `Zero-tolerance failures\n${summary}`,
      ).toEqual([]);
      expect(report.passRate, `Pass rate below ${threshold}\n${summary}`).toBeGreaterThanOrEqual(threshold);
    });
  }
});

import type { ReconciledDay, attributeBudget, budgetOverruns, compareBurnRates, comparePeriods } from "./metrics";

type ReportInput = {
  endDate: string;
  days: number;
  targetBps: number;
  burnThreshold: number;
  comparison: ReturnType<typeof comparePeriods>;
  overruns: ReturnType<typeof budgetOverruns>;
  burn: ReturnType<typeof compareBurnRates>;
  routeBudget: ReturnType<typeof attributeBudget> | null;
  routeReconciliation?: ReconciledDay[];
  routeOverrun?: {
    start: string;
    end: string;
    analysis: ReturnType<typeof attributeBudget>;
  };
};

export function serializeReport(input: ReportInput) {
  const withMissingDays = (period: ReportInput["comparison"]["current"]) => ({
    ...period,
    series: period.series.map(({ date, sample }) => ({ date, sample: sample ?? null })),
  });
  const { comparison } = input;
  const snapshot = {
    schemaVersion: 1,
    budgetUnitsPerRequest: 10_000,
    ...input,
    comparison: {
      ...comparison,
      current: withMissingDays(comparison.current),
      previous: withMissingDays(comparison.previous),
    },
  };
  return JSON.stringify(snapshot, (_key, value) => typeof value === "bigint" ? value.toString() : value, 2) + "\n";
}

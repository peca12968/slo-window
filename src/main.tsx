import React, { useId, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { createRoot } from "react-dom/client";
import { attributeBudget, budgetExcess, budgetOverruns, parseDataset, parseCsv, reconcileRouteTotals, comparePeriods, compareBurnRates } from "./metrics";
import { PeriodComparison } from "./PeriodComparison";
import { BudgetOverruns } from "./BudgetOverruns";
import { BudgetBurn } from "./BudgetBurn";
import { RouteBudget } from "./RouteBudget";
import { RouteReconciliation } from "./RouteReconciliation";
import sample from "./sample.csv?raw";
import sampleUrl from "./sample.csv?url";
import routeSample from "./sample-routes.csv?raw";
import routeSampleUrl from "./sample-routes.csv?url";
import dailySample from "./sample-route-totals.csv?raw";
import dailySampleUrl from "./sample-route-totals.csv?url";
import { serializeReport } from "./report";
import "./style.css";

const format = new Intl.NumberFormat("zh-TW");
const openReconciliation = new URLSearchParams(location.search).get("mode") === "reconcile";

function readDataset(text: string, daily?: string) {
  const data = parseDataset(text);
  return { ...data, reconciliation: daily ? reconcileRouteTotals(data.rows, parseCsv(daily)) : null };
}

function Dashboard() {
  const [dataset, setDataset] = useState(() =>
    openReconciliation ? readDataset(routeSample, dailySample) : readDataset(sample));
  const { routes, reconciliation } = dataset;
  const rows = reconciliation?.map(day => day.total) ?? dataset.rows;
  const [source, setSource] = useState(openReconciliation ? "結帳服務 · 對帳示範" : "結帳服務 · 示範資料");
  const [days, setDays] = useState(14);
  const [target, setTarget] = useState(9990);
  const [burnThreshold, setBurnThreshold] = useState(2);
  const [endDate, setEndDate] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [selectedOverrun, setSelectedOverrun] = useState<string>();
  const routeTitle = useRef<HTMLHeadingElement>(null);
  const request = useRef(0);
  const field = useId();
  const referenceField = useId();
  const reportDate = endDate ?? rows.at(-1)!.date;
  const comparison = comparePeriods(rows, days, target, reportDate);
  const report = comparison.current;
  const overruns = budgetOverruns(report.series, target);
  const burn = compareBurnRates(rows, target, burnThreshold, reportDate);
  const routeReconciliation = reconciliation?.filter(({ total }) =>
    total.date >= report.series[0].date && total.date <= reportDate);
  const routeBudget = routes ? attributeBudget(routes, report.series, target, routeReconciliation) : null;
  const focusedPeriod = overruns.periods.find(period => period.start === selectedOverrun);
  const routeOverrun = routes && focusedPeriod ? {
    start: focusedPeriod.start,
    end: focusedPeriod.end,
    analysis: attributeBudget(routes, report.series.filter(({ date }) => date >= focusedPeriod.start && date <= focusedPeriod.end),
      target, routeReconciliation),
  } : undefined;
  const dailyRate = (count: number, total: number) =>
    total ? (count / total) * 100 : 0;
  const threshold = (10000 - target) / 100;
  const peak =
    Math.max(
      threshold,
      ...report.series.map(({ sample }) =>
        sample ? dailyRate(sample.errors, sample.requests) : 0,
      ),
    ) * 1.15;
  const incomplete = report.coverage < days;
  const status = incomplete
    ? "資料不足，結論待確認"
    : report.within === null ? "無請求" : report.within ? "已達標" : "未達標";

  function showDataset(text: string, name: string, daily?: string) {
    setDataset(readDataset(text, daily));
    setSelectedOverrun(undefined);
    setSource(name);
    setError("");
  }
  function applyReference(text: string) {
    const result = reconcileRouteTotals(dataset.rows, parseCsv(text));
    setDataset({ ...dataset, reconciliation: result });
    setSelectedOverrun(undefined);
    setError("");
  }

  function removeReference() {
    request.current++;
    setDataset({ ...dataset, reconciliation: null });
    setSelectedOverrun(undefined);
    setError("");
  }

  async function importCsv(event: ChangeEvent<HTMLInputElement>, apply: (text: string, name: string) => void) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const latest = ++request.current;
    try {
      if (file.size > 500_000) throw Error("檔案上限為 500 KB");
      const text = await file.text();
      if (latest === request.current) apply(text, file.name);
    } catch (err) {
      if (latest === request.current) setError(err instanceof Error ? err.message : "檔案讀取失敗");
    }
  }

  function inspectOverrun(start?: string) {
    setSelectedOverrun(start);
    routeTitle.current?.focus();
  }

  function downloadReport() {
    const json = serializeReport({ endDate: reportDate, days, targetBps: target, burnThreshold, comparison, overruns, burn,
      routeBudget, routeReconciliation, routeOverrun });
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "slo-window-" + reportDate + ".json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  return (
    <main>
      <header>
        <div className="brand">
          <i aria-hidden="true">∿</i> SLO Window
        </div>
        <span>服務可靠度</span>
      </header>
      <section className="intro">
        <div>
          <p className="source">{source}</p>
          <h1>可用率總覽</h1>
        </div>
        <div className="controls">
          <label>
            觀測區間
            <select value={days} onChange={(e) => { setDays(+e.target.value); setSelectedOverrun(undefined); }}>
              {[7, 14, 30].map((n) => (
                <option key={n} value={n}>
                  {n} 天
                </option>
              ))}
            </select>
          </label>
          <label>
            可用率目標
            <select value={target} onChange={(e) => { setTarget(+e.target.value); setSelectedOverrun(undefined); }}>
              {[9900, 9950, 9990, 9995].map((n) => (
                <option key={n} value={n}>
                  {n / 100}%
                </option>
              ))}
            </select>
          </label>
          <div className="end-date">
            <label>
              截止日（UTC）
              <input type="date" min="0001-01-01" max="9999-12-31" value={reportDate}
                onChange={(event) => {
                  if (event.currentTarget.validity.valid) {
                    setEndDate(event.currentTarget.value || null);
                    setSelectedOverrun(undefined);
                  }
                }} />
            </label>
            {endDate !== null && (
              <button type="button" onClick={() => { setEndDate(null); setSelectedOverrun(undefined); }}>回到最新資料日</button>
            )}
          </div>
        </div>
      </section>
      <section className="metrics" aria-label="區間指標">
        <article className="hero">
          <h2>觀測可用率</h2>
          <strong>
            {report.availability?.toFixed(3) ?? "—"}
            {report.availability !== null && "%"}
          </strong>
          <span>
            {status} · 資料涵蓋 {report.coverage}/{days} 天
          </span>
        </article>
        <article>
          <h2>剩餘錯誤預算</h2>
          <strong>
            {report.budget?.toFixed(1) ?? "—"}
            {report.budget !== null && "%"}
          </strong>
          <span>{incomplete ? "依已觀測資料估算" : "低於 0% 表示預算已耗盡"}</span>
        </article>
        <article>
          <h2>失敗請求</h2>
          <strong>{report.coverage ? format.format(report.errors) : "—"}</strong>
          <span>{report.coverage ? `共 ${format.format(report.requests)} 筆請求` : "本期無觀測資料"}</span>
        </article>
      </section>
      <section className="panel">
        <h2>每日失敗率</h2>
        <p>虛線為目標容許值 {threshold.toFixed(2)}%。斜紋代表缺少資料。</p>
        <div className="plot" aria-hidden="true">
          <div
            className="limit"
            style={{ bottom: (threshold / peak) * 100 + "%" }}
          />
          {report.series.map(({ date, sample }) => {
            const rate = sample && dailyRate(sample.errors, sample.requests);
            return (
              <div
                className={"slot" + (sample ? "" : " missing")}
                key={date}
                title={date}
              >
                {sample && (
                  <div
                    className={budgetExcess(sample.requests, sample.errors, target) > 0n ? "bar over" : "bar"}
                    style={{ height: ((rate ?? 0) / peak) * 100 + "%" }}
                  />
                )}
              </div>
            );
          })}
        </div>
        <div className="axis">
          <span>{report.series[0].date}</span>
          <span>{reportDate}</span>
        </div>
        <details>
          <summary>查看逐日數值</summary>
          <table>
            <thead>
              <tr>
                <th>日期</th>
                <th>請求數</th>
                <th>失敗數</th>
                <th>失敗率</th>
              </tr>
            </thead>
            <tbody>
              {report.series.map(({ date, sample }) => (
                <tr key={date}>
                  <td>{date}</td>
                  <td>{sample ? format.format(sample.requests) : "缺資料"}</td>
                  <td>{sample?.errors ?? "—"}</td>
                  <td>
                    {sample?.requests
                      ? dailyRate(sample.errors, sample.requests).toFixed(3) +
                        "%"
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>
      <BudgetOverruns analysis={overruns} coverage={report.coverage} days={days}
        selected={routeOverrun?.start} onInspect={routes ? inspectOverrun : undefined} />
      <BudgetBurn report={burn}
        multiplier={burnThreshold} setMultiplier={setBurnThreshold} />
      {routeBudget && <RouteBudget analysis={routeOverrun?.analysis ?? routeBudget}
        coverage={focusedPeriod?.days ?? report.coverage} days={focusedPeriod?.days ?? days}
        period={routeOverrun} titleRef={routeTitle} onReset={() => inspectOverrun()} />}
      {routeReconciliation && <RouteReconciliation days={routeReconciliation} />}
      <PeriodComparison comparison={comparison} />
      <section className="imports">
        <div>
          <h2>匯入每日統計</h2>
          <p>
            CSV 只在此瀏覽器讀取。
            <a href={sampleUrl} download="sample.csv">
              下載範例
            </a>
          </p>
          <div className="route-import">
            <button type="button" onClick={() => {
              request.current++;
              showDataset(routeSample, "結帳服務 · 路由示範");
            }}>載入路由示範</button>
            <a href={routeSampleUrl} download="sample-routes.csv">下載路由 CSV</a>
            <button type="button" onClick={() => {
              request.current++;
              showDataset(routeSample, "結帳服務 · 對帳示範", dailySample);
            }}>載入對帳示範</button>
            <a href={dailySampleUrl} download="sample-route-totals.csv">下載每日總數 CSV</a>
            <button type="button" onClick={downloadReport}>下載報表 JSON</button>
          </div>
        </div>
        <div>
          <label htmlFor={field}>選擇 CSV 檔案</label>
          <input
            id={field}
            type="file"
            accept=".csv,text/csv"
            onChange={event => importCsv(event, showDataset)}
          />
          {routes && <div className="route-reference">
            <label htmlFor={referenceField}>選擇每日總數 CSV</label>
            <input id={referenceField} type="file" accept=".csv,text/csv"
              onChange={event => importCsv(event, applyReference)} />
            <p>用同一服務的每日總數核對路由明細。</p>
            {reconciliation && <button type="button" onClick={removeReference}>移除每日總數</button>}
          </div>}
        </div>
      </section>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Dashboard />);

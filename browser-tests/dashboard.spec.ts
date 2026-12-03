import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("changes target, imports a file, and preserves the last good report after a bad file", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "可用率總覽" })).toBeVisible();
  await page.getByLabel("觀測區間").selectOption("7");
  await page.getByLabel("可用率目標").selectOption("9950");
  const upload = page.getByLabel("選擇 CSV 檔案");
  await upload.setInputFiles({
    name: "checkout.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("date,requests,errors\n2026-02-01,1000,6"),
  });
  await expect(page.locator("article.hero").getByText("99.400%")).toBeVisible();
  await expect(page.getByText("資料不足，結論待確認 · 資料涵蓋 1/7 天")).toBeVisible();
  await page.getByText("查看逐日數值").click();
  await expect(page.getByRole("cell", { name: "0.600%" })).toBeVisible();
  await upload.setInputFiles({
    name: "bad.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("bad"),
  });
  await expect(page.getByRole("alert")).toContainText("第一列");
  await expect(page.getByText("checkout.csv")).toBeVisible();
});

test("compares overlapping and deduplicated log counts and preserves observation gaps", async ({ page }) => {
  // CI supplies both outputs from the same two rotated logs.
  const csv = process.env.CHECKOUT_ROLLUP_CSV
    ? readFileSync(process.env.CHECKOUT_ROLLUP_CSV)
    : Buffer.from("date,requests,errors\n2026-05-01,2,1\n2026-05-02,1,0\n2026-05-04,2,1\n");
  await page.goto("/");
  const upload = page.getByLabel("選擇 CSV 檔案");
  const raw = process.env.RAW_ROLLUP_CSV
    ? readFileSync(process.env.RAW_ROLLUP_CSV)
    : Buffer.from("date,requests,errors\n2026-05-01,3,2\n2026-05-02,2,0\n2026-05-04,2,1\n");
  await upload.setInputFiles({ name: "raw.csv", mimeType: "text/csv", buffer: raw });
  await expect(page.locator("article.hero").getByText("57.143%", { exact: true })).toBeVisible();
  await expect(page.getByText("共 7 筆請求")).toBeVisible();
  await upload.setInputFiles({
    name: "checkout.csv", mimeType: "text/csv", buffer: csv,
  });
  await expect(page.locator("article.hero").getByText("60.000%", { exact: true })).toBeVisible();
  await expect(page.getByText("資料不足，結論待確認 · 資料涵蓋 3/14 天")).toBeVisible();
  await expect(page.getByText("共 5 筆請求")).toBeVisible();
  await page.getByText("查看逐日數值").click();
  await expect(page.getByRole("row").filter({
    has: page.getByRole("cell", { name: "2026-05-03", exact: true }),
  })).toContainText("缺資料");
});

test("compares complete periods then identifies a missing day on mobile", async ({page}) => {
  await page.setViewportSize({width: 375, height: 812});
  await page.goto("/");
  await page.getByLabel("觀測區間").selectOption("7");
  const rows = Array.from({length: 14}, (_, i) =>
    `2026-05-${String(i + 1).padStart(2, "0")},100,${i < 7 ? 2 : 1}`);
  const upload = async (values: string[]) => {
    await page.getByLabel("選擇 CSV 檔案").setInputFiles({
      name: "periods.csv", mimeType: "text/csv",
      buffer: Buffer.from(["date,requests,errors", ...values].join("\n")),
    });
  };
  await upload(rows);
  const comparison = page.getByRole("region", {name: "與前期比較"});
  await expect(comparison).toContainText("+1.000 個百分點");
  const row = comparison.getByRole("row", {name: /^可用率/});
  await expect(row.getByRole("cell")).toHaveText(["99.000%", "98.000%"]);
  await upload(rows.slice(1));
  await expect(comparison).toContainText("至少一期缺少日期");
  await comparison.getByText("查看缺資料的日期").click();
  await expect(comparison.getByText("前期：2026-05-01", {exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("retains an explicit UTC cutoff across imports and surfaces trailing gaps on mobile", async ({page}) => {
  await page.setViewportSize({width: 360, height: 850});
  await page.goto("/");
  const date = page.getByLabel("截止日（UTC）");
  const metrics = page.getByRole("region", {name: "區間指標"});
  await expect(date).toHaveValue("2026-05-14");
  await expect(metrics).toContainText("已達標 · 資料涵蓋 14/14 天");
  await date.fill("2026-05-17");
  await expect(metrics).toContainText("資料不足，結論待確認 · 資料涵蓋 11/14 天");
  await expect(metrics).toContainText("依已觀測資料估算");
  await page.getByText("查看逐日數值").click();
  await expect(page.getByRole("row").filter({
    has: page.getByRole("cell", {name: "2026-05-17", exact: true}),
  })).toContainText("缺資料");

  await page.getByLabel("選擇 CSV 檔案").setInputFiles({
    name: "later.csv", mimeType: "text/csv",
    buffer: Buffer.from("date,requests,errors\n2026-06-10,100,0"),
  });
  await expect(date).toHaveValue("2026-05-17");
  await expect(metrics).toContainText("本期無觀測資料");
  await page.getByRole("button", {name:"回到最新資料日"}).click();
  await expect(date).toHaveValue("2026-06-10");
  await expect(metrics).toContainText("共 100 筆請求");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("ranks budget overruns and splits what looks continuous when a CSV observation is missing", async ({page}) => {
  await page.setViewportSize({width: 360, height: 850});
  await page.goto("/");
  await page.getByLabel("觀測區間").selectOption("7");
  const overruns = page.getByRole("region", {name: "錯誤預算超額區段"});
  await expect(overruns).toContainText("1 段 · 合計超額 52.9 筆");
  await expect(overruns.getByRole("listitem")).toContainText("2026-05-10");
  await page.getByLabel("可用率目標").selectOption("9995");
  await expect(overruns).toContainText("1 段 · 合計超額 70.15 筆");
  await expect(overruns.getByRole("listitem")).toContainText("2026-05-08 至 2026-05-11");

  const sample = readFileSync(new URL("../src/sample.csv", import.meta.url), "utf8");
  await page.getByLabel("選擇 CSV 檔案").setInputFiles({name: "gap.csv", mimeType: "text/csv",
    buffer: Buffer.from(sample.replace(/^2026-05-09,[^\r\n]+\r?\n/m, ""))});
  await expect(overruns).toContainText("2 段 · 合計超額 68.25 筆");
  await expect(overruns.getByRole("listitem").nth(0)).toContainText("2026-05-10 至 2026-05-11");
  await expect(overruns.getByRole("listitem").nth(0)).toContainText("前方 缺資料");
  await expect(overruns.getByRole("listitem").nth(1)).toContainText("超額 0.1 筆");
  await expect(overruns.getByRole("listitem").nth(1)).toContainText("後方 缺資料");
  await page.getByLabel("截止日（UTC）").fill("2026-05-10");
  await expect(overruns.getByRole("listitem").nth(0)).toContainText("後方 觀測區間邊界");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("compares the short and long burn at the same cutoff on mobile", async ({page}) => {
  await page.setViewportSize({width: 360, height: 850});
  await page.goto("/");
  const cutoff = page.getByLabel("截止日（UTC）");
  const burn = page.getByRole("region", {name: "錯誤預算消耗比較"});
  const status = burn.getByRole("status");
  await cutoff.fill("2026-05-10");
  await expect(status).toHaveText("只有短期達到門檻");
  await expect(burn.getByRole("row").filter({hasText: "2 天"})).toContainText("2.32 倍");
  await page.getByLabel("可用率目標").selectOption("9995");
  await expect(status).toHaveText("兩個區間都達到門檻");
  await burn.getByLabel("消耗門檻").selectOption("4");
  await expect(status).toHaveText("只有短期達到門檻");
  await burn.getByLabel("消耗門檻").selectOption("2");
  await cutoff.fill("2026-05-12");
  await expect(status).toHaveText("只有長期達到門檻");
  await cutoff.fill("2026-05-17");
  await expect(status).toHaveText("資料不足，暫無雙區間判定");
  await expect(burn.getByRole("row").filter({hasText: "2 天"})).toContainText("缺少觀測資料");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("attributes net error budget to routes and preserves the report through an invalid import", async ({page}) => {
  await page.setViewportSize({width: 360, height: 850});
  await page.goto("/");
  const route = page.getByRole("region", {name: "路由錯誤預算"});
  const totals = page.getByRole("region", {name: "區間指標"});
  await expect(route).toHaveCount(0);
  await page.getByLabel("觀測區間").selectOption("7");
  await page.getByRole("button", {name: "載入路由示範"}).click();
  await expect(totals).toContainText("共 28,000 筆請求");
  await expect(totals).toContainText("99.896%");
  await expect(route.getByRole("status")).toHaveText("超額 17.5 筆 · 餘額 16.5 筆 · 淨超額 1 筆");
  await expect(route.getByRole("row").filter({hasText: "POST /checkout"})).toContainText("24／6,500");
  await page.getByLabel("可用率目標").selectOption("9995");
  await expect(route.getByRole("status")).toContainText("淨超額 15 筆");
  await page.getByLabel("截止日（UTC）").fill("2026-05-08");
  await expect(route).toContainText("觀測 6/7 天");
  await expect(route.getByRole("row").filter({hasText: "POST /checkout"})).toContainText("20／5,500");

  const upload = page.getByLabel("選擇 CSV 檔案");
  await upload.setInputFiles({name: "duplicate.csv", mimeType: "text/csv", buffer: Buffer.from(
    "date,route,requests,errors\n2026-05-08,GET /catalog,100,2\n2026-05-08,GET /catalog,0,0")});
  await expect(page.getByRole("alert")).toContainText("同日重複");
  await expect(route).toContainText("觀測 6/7 天");
  await upload.setInputFiles({name: "route.csv", mimeType: "text/csv", buffer: Buffer.from(
    "date,route,requests,errors\n2026-05-08,GET /catalog,100,2\n2026-05-08,GET /idle,0,0")});
  await expect(route.getByRole("row").filter({hasText: "GET /idle"})).toContainText("零請求");
  await expect(totals).toContainText("共 100 筆請求");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await upload.setInputFiles({name: "total.csv", mimeType: "text/csv", buffer: Buffer.from("date,requests,errors\n2026-05-08,100,2")});
  await expect(route).toHaveCount(0);
  await expect(totals).toContainText("共 100 筆請求");
});

test("downloads the current route report with exact budget counts and explicit missing observations", async ({page}) => {
  await page.setViewportSize({width: 360, height: 850});
  await page.goto("/");
  await page.getByLabel("觀測區間").selectOption("7");
  await page.getByLabel("可用率目標").selectOption("9995");
  const upload = page.getByLabel("選擇 CSV 檔案");
  const routeCsv = "date,route,requests,errors\n2026-05-07,GET /catalog,4000,0\n2026-05-07,POST /checkout,1000,5\n2026-05-08,GET /idle,0,0";
  await upload.setInputFiles({name: "private-filename.csv", mimeType: "text/csv", buffer: Buffer.from(routeCsv)});
  const route = page.getByRole("region", {name: "路由錯誤預算"});
  await expect(route.getByRole("status")).toHaveText("超額 4.5 筆 · 餘額 2 筆 · 淨超額 2.5 筆");
  await page.getByLabel("消耗門檻").selectOption("4");

  async function readReport() {
    const download = page.waitForEvent("download");
    await page.getByRole("button", {name: "下載報表 JSON"}).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("slo-window-2026-05-08.json");
    const text = readFileSync((await file.path())!, "utf8");
    expect(text).not.toContain("private-filename.csv");
    return JSON.parse(text);
  }

  const snapshot = await readReport();
  expect(snapshot).toMatchObject({
    schemaVersion: 1, budgetUnitsPerRequest: 10000, endDate: "2026-05-08", days: 7, targetBps: 9995, burnThreshold: 4,
    comparison: {current: {requests: 5000, errors: 5, coverage: 2, within: null}, previous: {coverage: 0}, difference: null},
    overruns: {totalExcessScaled: "25000"}, burn: {status: "unknown"},
    routeBudget: {excessScaled: "45000", unusedScaled: "20000", netScaled: "25000", routes: [
      {route: "POST /checkout", excessScaled: "45000"},
      {route: "GET /idle", excessScaled: "0"},
      {route: "GET /catalog", excessScaled: "-20000"},
    ]},
  });
  expect(snapshot.comparison.current.series.slice(-3)).toEqual([
    {date: "2026-05-06", sample: null},
    {date: "2026-05-07", sample: {date: "2026-05-07", requests: 5000, errors: 5}},
    {date: "2026-05-08", sample: {date: "2026-05-08", requests: 0, errors: 0}},
  ]);

  await upload.setInputFiles({name: "wrong.csv", mimeType: "text/csv", buffer: Buffer.from("bad header")});
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await readReport()).toEqual(snapshot);
  await upload.setInputFiles({name: "daily.csv", mimeType: "text/csv", buffer: Buffer.from("date,requests,errors\n2026-05-08,50,1")});
  await expect(route).toHaveCount(0);
  expect(await readReport()).toMatchObject({routeBudget: null, comparison: {current: {requests: 50, errors: 1, coverage: 1}}});
});

test("opens the exact overrun dates in the route table and hands off both scopes", async ({page}) => {
  await page.setViewportSize({width: 360, height: 780});
  await page.goto("/");
  const list = page.getByRole("region", {name: "錯誤預算超額區段"});
  const routes = page.getByRole("region", {name: "路由錯誤預算"});
  await expect(list.getByRole("button", {name: /查這段路由/})).toHaveCount(0);
  await page.getByRole("button", {name: "載入路由示範"}).click();
  await page.getByLabel("觀測區間").selectOption("7");
  const inspect = list.getByRole("button", {name: "查這段路由 2026-05-04", exact: true});
  await inspect.click();
  await expect(inspect).toHaveAttribute("aria-pressed", "true");
  await expect(routes.getByRole("heading")).toBeFocused();
  await expect(routes).toContainText("超額區段 · 2026-05-04（UTC）");
  await expect(routes.getByRole("status")).toHaveText("超額 3.9 筆 · 餘額 1.3 筆 · 淨超額 2.6 筆");
  await expect(routes.getByRole("row").filter({hasText: "POST /checkout"})).toContainText("5／1,100");
  await expect(list).toContainText("合計超額 3.1 筆");

  const pending = page.waitForEvent("download");
  await page.getByRole("button", {name: "下載報表 JSON"}).click();
  const file = await pending;
  const report = JSON.parse(readFileSync((await file.path())!, "utf8"));
  expect(report.routeBudget.netScaled).toBe("10000");
  expect(report.routeOverrun).toMatchObject({
    start: "2026-05-04", end: "2026-05-04",
    analysis: {netScaled: "26000", routes: [{route: "POST /checkout", requests: 1100}, {}, {}]},
  });
  expect(report.overruns.periods.find((period: {start: string}) => period.start === report.routeOverrun.start).excessScaled)
    .toBe(report.routeOverrun.analysis.netScaled);

  await routes.getByRole("button", {name: "回到整期路由"}).click();
  await expect(inspect).toHaveAttribute("aria-pressed", "false");
  await expect(routes.getByRole("status")).toContainText("淨超額 1 筆");
  await inspect.click();
  await page.getByLabel("可用率目標").selectOption("9995");
  await expect(routes.getByRole("button", {name: "回到整期路由"})).toHaveCount(0);
  const multiDay = list.getByRole("button", {name: "查這段路由 2026-05-04 至 2026-05-07"});
  await multiDay.click();
  await expect(routes).toContainText("2026-05-04 至 2026-05-07（UTC）");
  await expect(routes.getByRole("row").filter({hasText: "POST /checkout"})).toContainText("16／4,000");
  await page.getByLabel("截止日（UTC）").fill("2026-05-06");
  await expect(routes.getByRole("button", {name: "回到整期路由"})).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("reconciles incomplete route data against daily totals and preserves a verified import", async ({page}) => {
  await page.setViewportSize({width:360,height:840});
  await page.goto("/?mode=reconcile");
  await page.getByLabel("觀測區間").selectOption("7");
  await expect(page.getByLabel("截止日（UTC）")).toHaveValue("2026-05-08");
  const routes = page.getByRole("region", {name:"路由錯誤預算"});
  const unattributed = routes.getByRole("row").filter({hasText:"未對到路由"});
  const reconciliation = page.getByRole("region",{name:"每日總數對帳"});
  await expect(page.getByRole("region",{name:"區間指標"})).toContainText("共 25,600 筆請求");
  await expect(reconciliation).toContainText("2/7 個觀測日有未對到路由的流量");
  await reconciliation.getByText("查看每日對帳（失敗／請求）").click();
  await expect(reconciliation.getByRole("row",{name:/2026-05-04/}).getByRole("cell")).toHaveText(["10／4,000","6／3,400","4／600"]);
  await expect(reconciliation.getByRole("row",{name:/2026-05-08/}).getByRole("cell")).toHaveText(["1／1,000","無明細","1／1,000"]);
  await expect(unattributed).toContainText("5／1,600");
  await expect(routes.getByRole("status")).toContainText("淨超額 4.4 筆");

  await page.getByRole("button",{name:"查這段路由 2026-05-04",exact:true}).click();
  await expect(unattributed).toContainText("4／600");
  await expect(unattributed).toContainText("超額 3.4 筆");
  await expect(routes.getByRole("status")).toContainText("淨超額 6 筆");
  const download = page.waitForEvent("download");
  await page.getByRole("button",{name:"下載報表 JSON"}).click();
  const json = JSON.parse(readFileSync((await (await download).path())!,"utf8"));
  expect(json.routeBudget.netScaled).toBe("44000");
  expect(json.routeOverrun.analysis.unattributed).toEqual({requests:600,errors:4,excessScaled:"34000"});
  expect(json.routeReconciliation.at(-1)).toEqual({
    total:{date:"2026-05-08",requests:1000,errors:1},matched:null,
    remainder:{date:"2026-05-08",requests:1000,errors:1},
  });

  await page.getByLabel("選擇每日總數 CSV").setInputFiles({
    name:"partial.csv",mimeType:"text/csv",buffer:Buffer.from("date,requests,errors\n2026-05-08,1000,1"),
  });
  await expect(page.getByRole("alert")).toHaveText("每日總數缺少路由日期 2026-05-01");
  await expect(routes.getByRole("status")).toContainText("淨超額 6 筆");
  await page.getByRole("button",{name:"移除每日總數"}).click();
  await expect(reconciliation).toHaveCount(0);
  await expect(unattributed).toHaveCount(0);
  await expect(page.getByLabel("截止日（UTC）")).toHaveValue("2026-05-07");

  await page.getByLabel("選擇每日總數 CSV").setInputFiles({
    name:"reconciled.csv",mimeType:"text/csv",
    buffer:readFileSync(new URL("../src/sample-route-totals.csv", import.meta.url)),
  });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(reconciliation).toContainText("2/7 個觀測日有未對到路由的流量");
  await expect(routes.getByRole("status")).toContainText("淨超額 4.4 筆");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

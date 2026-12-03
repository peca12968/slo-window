import type { Ref } from "react";
import type { attributeBudget } from "./metrics";
import { formatBudgetAmount } from "./budget-format";

const count = new Intl.NumberFormat("zh-TW");

function balance(value: bigint) {
  if (value === 0n) return "收支相抵";
  return value > 0n ? `超額 ${formatBudgetAmount(value)} 筆` : `餘額 ${formatBudgetAmount(-value)} 筆`;
}

export function RouteBudget({ analysis, coverage, days, period, titleRef, onReset }: {
  analysis: ReturnType<typeof attributeBudget>;
  coverage: number;
  days: number;
  period?: { start: string; end: string };
  titleRef?: Ref<HTMLHeadingElement>;
  onReset: () => void;
}) {
  const { routes, unattributed, excessScaled, unusedScaled, netScaled } = analysis;
  return (
    <section id="route-budget" className="panel comparison route-budget" aria-labelledby="route-budget-title">
      <h2 id="route-budget-title" ref={titleRef} tabIndex={-1}>路由錯誤預算</h2>
      {period && <div className="route-scope">
        <p>超額區段 · {period.start}{period.start !== period.end && ` 至 ${period.end}`}（UTC）</p>
        <button type="button" onClick={onReset}>回到整期路由</button>
      </div>}
      {coverage < days && <p>觀測 {coverage}/{days} 天，路由分項按已觀測資料計算。</p>}
      {coverage > 0 ? (
        <>
          <p role="status">超額 {formatBudgetAmount(excessScaled)} 筆 · 餘額 {formatBudgetAmount(unusedScaled)} 筆 · {netScaled === 0n ? "收支相抵" : `淨${balance(netScaled)}`}</p>
          <table aria-label="各路由的錯誤預算">
            <thead><tr><th scope="col">路由</th><th scope="col">失敗／請求</th><th scope="col">預算差</th></tr></thead>
            <tbody>{routes.map(route => (
              <tr key={route.route}>
                <th scope="row">{route.route}</th>
                <td>{`${count.format(route.errors)}／${count.format(route.requests)}`}</td>
                <td>{route.requests ? balance(route.excessScaled) : "零請求"}</td>
              </tr>
            ))}</tbody>
            {unattributed && <tfoot><tr>
              <th scope="row">未對到路由</th>
              <td>{`${count.format(unattributed.errors)}／${count.format(unattributed.requests)}`}</td>
              <td>{unattributed.requests ? balance(unattributed.excessScaled) : "零請求"}</td>
            </tr></tfoot>}
          </table>
        </>
      ) : <p>{unattributed ? "本期缺少每日總數。" : "本期缺少路由觀測資料。"}</p>}
    </section>
  );
}

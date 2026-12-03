import type { ReconciledDay } from "./metrics";

const count = new Intl.NumberFormat("zh-TW");

function pair(sample: { errors: number; requests: number }) {
  return `${count.format(sample.errors)}／${count.format(sample.requests)}`;
}

export function RouteReconciliation({ days }: { days: ReconciledDay[] }) {
  const unmatched = days.filter(day => day.remainder.requests > 0).length;
  return (
    <section className="panel comparison" aria-labelledby="route-reconciliation-title">
      <h2 id="route-reconciliation-title">每日總數對帳</h2>
      <p>{days.length
        ? `服務指標採用每日總數 · ${unmatched}/${days.length} 個觀測日有未對到路由的流量。`
        : "所選期間缺少每日總數。"}</p>
      {days.length > 0 && <details>
        <summary>查看每日對帳（失敗／請求）</summary>
        <table aria-label="每日對帳">
          <thead><tr><th scope="col">日期（UTC）</th><th scope="col">每日總數</th>
            <th scope="col">路由合計</th><th scope="col">未對到路由</th></tr></thead>
          <tbody>{days.map(({ total, matched, remainder }) => (
            <tr key={total.date}>
              <th scope="row">{total.date}</th>
              <td>{pair(total)}</td><td>{matched ? pair(matched) : "無明細"}</td><td>{pair(remainder)}</td>
            </tr>
          ))}</tbody>
        </table>
      </details>}
    </section>
  );
}

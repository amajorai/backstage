// The sample screen recording shown inside the app demos: a browser on a
// small reports page. Sized in container units so it scales with its frame.

import "./recording.css";

const BARS = [34, 42, 38, 51, 47, 58, 55, 63, 60, 71, 78, 92];
const SIDE = ["Overview", "Reports", "Customers", "Billing", "Settings"];
const STATS = [
  ["4,812", "Signups"],
  ["38%", "Activated"],
  ["2.4k", "On a trial"],
] as const;

export function RecordingScreen() {
  return (
    <div aria-hidden="true" className="bh-rec">
      <div className="bh-rec-bar">
        <i />
        <i />
        <i />
        <span className="bh-rec-url">northwind.app/reports</span>
      </div>
      <div className="bh-rec-body">
        <aside className="bh-rec-side">
          <span className="bh-rec-logo">N</span>
          {SIDE.map((item, i) => (
            <span data-on={i === 1 ? "" : undefined} key={item}>
              {item}
            </span>
          ))}
        </aside>
        <div className="bh-rec-main">
          <div className="bh-rec-head">
            <div>
              <b>Weekly signups</b>
              <small>Last 12 weeks</small>
            </div>
            <span className="bh-rec-btn">Share report</span>
          </div>
          <div className="bh-rec-stats">
            {STATS.map(([value, label]) => (
              <div key={label}>
                <b>{value}</b>
                <small>{label}</small>
              </div>
            ))}
          </div>
          <div className="bh-rec-chart">
            {BARS.map((h, i) => (
              <span
                data-hi={i === BARS.length - 1 ? "" : undefined}
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed list
                key={i}
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

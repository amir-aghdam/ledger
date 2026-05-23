import { Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, ArcElement, Tooltip } from "chart.js";
import { money, pct } from "../lib/format.js";

ChartJS.register(ArcElement, Tooltip);

function debtColor(utilPct) {
  if (utilPct < 10) return "var(--pos)";
  if (utilPct < 30) return "var(--warn)";
  return "var(--neg)";
}

export default function DebtHero({ overall, onRefresh }) {
  const color = debtColor(overall.pct);
  const displayPct = Math.min(overall.pct, 100);

  const data = {
    datasets: [{
      data: [displayPct, 100 - displayPct],
      backgroundColor: [color, "rgba(255,255,255,0.05)"],
      borderWidth: 0,
      cutout: "76%",
    }],
  };

  const options = {
    plugins: { tooltip: { enabled: false } },
    animation: false,
  };

  const glowStyle =
    color === "var(--neg)" ? "0 0 24px rgba(251,113,133,0.3)" :
    color === "var(--warn)" ? "0 0 24px rgba(251,191,36,0.25)" :
    "0 0 24px rgba(52,211,153,0.25)";

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "var(--s4)" }}>
        <span className="section-header" style={{ margin: 0, border: "none", padding: 0 }}>Total credit card debt</span>
        <button className="btn" onClick={onRefresh}>Refresh</button>
      </div>
      <div className="debt-hero-section">
        <div className="debt-ring-wrap">
          <Doughnut data={data} options={options} />
        </div>
        <div className="debt-hero-info">
          <div className="debt-total tabular" style={{ color, textShadow: glowStyle }}>
            {money(overall.balance)}
          </div>
          <div className="debt-of">of {money(overall.limit)} limit</div>
          <div className="debt-pct" style={{ color }}>{pct(overall.pct)} utilization</div>
        </div>
      </div>
    </div>
  );
}

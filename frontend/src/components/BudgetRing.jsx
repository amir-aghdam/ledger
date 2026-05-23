import { Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, ArcElement, Tooltip } from "chart.js";
import { budgetStatus } from "../lib/budget.js";
import TargetEditor from "./TargetEditor.jsx";
import { money } from "../lib/format.js";

ChartJS.register(ArcElement, Tooltip);

const STATE_COLOR = {
  under: "var(--pos)",
  near: "var(--warn)",
  over: "var(--neg)",
};

export default function BudgetRing({ spending, target, month, onTargetSaved }) {
  const status = budgetStatus(spending, target);

  if (status.state === "none") {
    return (
      <div className="budget-section">
        <div>
          <TargetEditor month={month} currentTarget={null} onSaved={onTargetSaved} />
        </div>
      </div>
    );
  }

  const pct = Math.min(status.pct, 100);
  const color = STATE_COLOR[status.state];

  const data = {
    datasets: [{
      data: [pct, 100 - pct],
      backgroundColor: [color, "var(--surface-2)"],
      borderWidth: 0,
      cutout: "76%",
    }],
  };

  const options = {
    plugins: { tooltip: { enabled: false } },
    animation: false,
  };

  const remaining = Math.abs(status.remaining);
  const isOver = status.state === "over";

  return (
    <div className="budget-section">
      <div className="budget-ring-wrap">
        <Doughnut data={data} options={options} />
      </div>
      <div className="budget-info">
        <div className="budget-remaining tabular" style={{ color }}>
          {isOver ? "−" : ""}{money(remaining)} {isOver ? "over" : "left"}
        </div>
        <div className="budget-of">of {money(status.target)} target</div>
        <div className="budget-state-label" style={{ color: "var(--text-dim)" }}>
          {status.pct.toFixed(0)}% spent
        </div>
        <TargetEditor month={month} currentTarget={status.target} onSaved={onTargetSaved} />
      </div>
    </div>
  );
}

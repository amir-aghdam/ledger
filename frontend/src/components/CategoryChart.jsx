import { Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from "chart.js";
ChartJS.register(ArcElement, Tooltip, Legend);

const PALETTE = ["#8b5cf6","#22d3ee","#34d399","#fbbf24","#fb7185","#60a5fa","#a78bfa","#6ee7b7","#fcd34d","#f9a8d4"];

const OPTIONS = {
  plugins: {
    legend: { labels: { color: "#8b95a5", font: { size: 12 } } },
    tooltip: {
      backgroundColor: "#1e242d",
      titleColor: "#e6e9ef",
      bodyColor: "#8b95a5",
      borderColor: "#2a313c",
      borderWidth: 1,
    },
  },
  cutout: "68%",
};

export default function CategoryChart({ byCategory }) {
  if (!byCategory || byCategory.length === 0) {
    return <p style={{ color: "var(--text-dim)" }}>No spending this month.</p>;
  }
  const data = {
    labels: byCategory.map((c) => c.category),
    datasets: [{
      data: byCategory.map((c) => c.total),
      backgroundColor: byCategory.map((_, i) => PALETTE[i % PALETTE.length]),
      borderWidth: 0,
    }],
  };
  return <div style={{ maxWidth: 300, background: "transparent" }}><Doughnut data={data} options={OPTIONS} /></div>;
}

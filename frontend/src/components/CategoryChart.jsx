import { Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, ArcElement, Tooltip, Legend } from "chart.js";
ChartJS.register(ArcElement, Tooltip, Legend);

const PALETTE = ["#4e79a7","#f28e2b","#e15759","#76b7b2","#59a14f","#edc948","#b07aa1","#ff9da7","#9c755f","#bab0ac"];

export default function CategoryChart({ byCategory }) {
  if (!byCategory || byCategory.length === 0) return <p style={{ color: "#666" }}>No spending this month.</p>;
  const data = {
    labels: byCategory.map((c) => c.category),
    datasets: [{ data: byCategory.map((c) => c.total), backgroundColor: byCategory.map((_, i) => PALETTE[i % PALETTE.length]) }],
  };
  return <div style={{ maxWidth: 340 }}><Doughnut data={data} /></div>;
}

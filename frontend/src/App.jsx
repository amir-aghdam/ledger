import SecretGate from "./components/SecretGate.jsx";

export default function App() {
  return (
    <SecretGate>
      <div style={{ fontFamily: "system-ui", maxWidth: 960, margin: "0 auto", padding: "1rem" }}>
        <h1 style={{ fontSize: "1.4rem" }}>Finance Dashboard</h1>
        <p style={{ color: "#666" }}>Scaffold ready. Tabs added next.</p>
      </div>
    </SecretGate>
  );
}

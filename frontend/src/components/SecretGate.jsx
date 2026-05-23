import { useState } from "react";
import { getSecret, setSecret } from "../secret.js";

export default function SecretGate({ children }) {
  const [has, setHas] = useState(!!getSecret());
  const [val, setVal] = useState("");
  if (has) return children;
  return (
    <div style={{ maxWidth: 420, margin: "4rem auto", fontFamily: "system-ui" }}>
      <h2>Enter API secret</h2>
      <p style={{ color: "#666" }}>Your backend API_SHARED_SECRET. Stored for this session only.</p>
      <input
        type="password"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        style={{ width: "100%", padding: ".6rem", fontSize: "1rem" }}
        placeholder="API_SHARED_SECRET"
      />
      <button
        style={{ marginTop: ".75rem", padding: ".6rem 1rem" }}
        onClick={() => { setSecret(val); setHas(!!val.trim()); }}
      >
        Save
      </button>
    </div>
  );
}

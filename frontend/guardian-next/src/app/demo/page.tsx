import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

export default function DemoRedirect() {
  const navigate = useNavigate();

  useEffect(() => {
    navigate("/analyze", { replace: true });
  }, [navigate]);

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "var(--ink)",
        fontFamily: "var(--sans)",
      }}
    >
      <p style={{ color: "var(--t3)", fontSize: 15, fontFamily: "var(--mono)" }}>
        Redirecting to live analyzer…
      </p>
    </div>
  );
}

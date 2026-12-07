import "./app/theme.css";
import "./app/globals.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { LedgerProvider } from "@/lib/ledger-store";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <LedgerProvider>
        <App />
      </LedgerProvider>
    </BrowserRouter>
  </StrictMode>
);


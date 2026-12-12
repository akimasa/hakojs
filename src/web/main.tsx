import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { resolveEffectiveSkin } from "./components/Layout";
import "./index.css";
import { readSkin } from "./lib/skinPrefs";

document.documentElement.dataset.skin = resolveEffectiveSkin(
  window.location.pathname,
  readSkin(),
);

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root not found");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

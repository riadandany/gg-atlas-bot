import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
// Arabic UI face (Cairo) — arabic + latin subsets, self-hosted via @fontsource
import "@fontsource/cairo/arabic-400.css";
import "@fontsource/cairo/latin-400.css";
import "@fontsource/cairo/arabic-500.css";
import "@fontsource/cairo/latin-500.css";
import "@fontsource/cairo/arabic-600.css";
import "@fontsource/cairo/latin-600.css";
// Arabic display face for the hero title (Readex Pro)
import "@fontsource/readex-pro/arabic-500.css";
import "@fontsource/readex-pro/latin-500.css";
import "@fontsource/readex-pro/arabic-600.css";
import "@fontsource/readex-pro/latin-600.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

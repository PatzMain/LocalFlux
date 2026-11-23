import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// Detect flexbox `gap` support (missing in Android 10/11 stock WebView / Chromium < 84)
function detectFlexGapSupport(): void {
  if (typeof document === "undefined" || !document.body) return;
  try {
    const flex = document.createElement("div");
    flex.style.display = "flex";
    flex.style.flexDirection = "column";
    flex.style.rowGap = "1px";
    flex.appendChild(document.createElement("div"));
    flex.appendChild(document.createElement("div"));
    document.body.appendChild(flex);
    const supported = flex.scrollHeight === 1;
    flex.parentNode?.removeChild(flex);
    if (!supported) {
      document.documentElement.classList.add("no-flex-gap");
    }
  } catch {
    // Ignore in non-layout environments
  }
}

detectFlexGapSupport();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

import React, { useEffect } from "react";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { selectTheme, useUiStore } from "@/stores";
import { applyTheme, subscribeSystemTheme } from "@/theme";
import { Toaster } from "@/ui";
import App from "./App";
import { WindowTitlebar } from "./WindowTitlebar";
import { CredentialDialogs } from "./CredentialDialogs";
import { AppErrorBoundary, GlobalErrors } from "./GlobalErrors";
import { installGlobalErrors } from "./errors";
import "./styles.css";

const disposeGlobalErrors = installGlobalErrors();
if (import.meta.hot) import.meta.hot.dispose(disposeGlobalErrors);

// Reading a protected directory can trigger an OS permission prompt. Only
// navigation, explicit refresh, and file mutations should reload its contents.
queryClient.setQueryDefaults(["entries"], {
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
});

// Apply persisted theme synchronously before first render to guarantee zero FOUC.
applyTheme(useUiStore.getState().theme);

function ThemeSync() {
  const theme = useUiStore(selectTheme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    return subscribeSystemTheme(() => {
      if (useUiStore.getState().theme === "system") {
        applyTheme("system");
      }
    });
  }, []);

  return null;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeSync />
    <AppErrorBoundary>
      <WindowTitlebar />
      <QueryClientProvider client={queryClient}>
        <App />
        <CredentialDialogs />
      </QueryClientProvider>
    </AppErrorBoundary>
    <GlobalErrors />
    <Toaster />
  </React.StrictMode>,
);

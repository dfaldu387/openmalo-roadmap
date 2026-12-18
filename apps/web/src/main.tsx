import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "./App";
import { ApiError } from "./lib/api";
import { setConnection } from "./lib/connection";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import "@fontsource-variable/inter";
import "./index.css";
import "./typography.css";

// Only the roadmap's own polling decides the footer status.
const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onSuccess: (_data, query) => {
      if (query.queryKey[0] === "roadmap") setConnection("live");
    },
    onError: (error, query) => {
      if (query.queryKey[0] === "roadmap" && error instanceof ApiError && error.status === 0) {
        setConnection("reconnecting");
      }
    },
  }),
  defaultOptions: {
    queries: { retry: (count, error) => !(error instanceof ApiError && error.status < 500 && error.status !== 0) && count < 3, staleTime: 5_000 },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);

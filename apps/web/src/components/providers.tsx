"use client";

import { AxiomWebVitals } from "./axiom-web-vitals";
import { PostHogProvider } from "./posthog-provider";
import { ThemeProvider } from "./theme-provider";

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      disableTransitionOnChange
      // The site's own light switch (tokens.css) sets the color scheme.
      enableColorScheme={false}
      enableSystem
    >
      <PostHogProvider>
        <AxiomWebVitals />
        {children}
      </PostHogProvider>
    </ThemeProvider>
  );
}

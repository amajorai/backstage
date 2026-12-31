import { Component, type ReactNode } from "react";
import { reportUncaught } from "@/lib/problem-report";

interface CaptureErrorBoundaryProps {
  children: ReactNode;
  /** What to show instead, with a way to draw the page again. */
  fallback?: (retry: () => void) => ReactNode;
  /** What else to do, such as to hide the window. */
  onFailed?: () => Promise<void>;
}

/** Reports what a capture window could not draw, and takes its place. */
export class CaptureErrorBoundary extends Component<
  CaptureErrorBoundaryProps,
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    reportUncaught("render", error);
    this.props.onFailed?.().catch(() => undefined);
  }

  private readonly retry = (): void => {
    this.setState({ failed: false });
  };

  override render(): ReactNode {
    return this.state.failed
      ? this.props.fallback?.(this.retry)
      : this.props.children;
  }
}

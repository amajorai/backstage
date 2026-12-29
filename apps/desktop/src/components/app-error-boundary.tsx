// What the window shows when the app could not be drawn: the error id, a way
// back and a way to tell us, in place of an empty window.

import { Button } from "@repo/ui/button";
import { Bug, RefreshCw, TriangleAlert } from "lucide-react";
import { Component, type ReactNode, useState } from "react";
import { ReportProblemDialog } from "@/components/report-problem-dialog";
import { reportUncaught } from "@/lib/problem-report";
import { click } from "@/lib/sounds";

interface AppErrorPageProps {
  errorId: string | null;
  onRetry: () => void;
}

export function AppErrorPage({ errorId, onRetry }: AppErrorPageProps) {
  const [reporting, setReporting] = useState(false);
  return (
    <div className="flex h-screen flex-col bg-muted text-foreground">
      {/* The window can still be moved. */}
      <div className="h-10 shrink-0" data-tauri-drag-region="" />
      <main className="flex flex-1 items-center justify-center overflow-y-auto p-6">
        <div
          className="flex w-full max-w-md flex-col items-center gap-4 text-center"
          role="alert"
        >
          <TriangleAlert
            aria-hidden="true"
            className="size-8 text-muted-foreground"
          />
          <div className="flex flex-col gap-2">
            <h1 className="font-semibold text-xl">Something went wrong</h1>
            <p className="text-muted-foreground text-sm">
              Backstage could not show this window. Everything you saved is
              still on this computer.
            </p>
            {errorId ? (
              <p className="text-muted-foreground text-sm">
                Error ID{" "}
                <code className="select-text rounded-md bg-background px-1.5 py-0.5 font-mono text-foreground">
                  {errorId}
                </code>
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              onClick={() => {
                click();
                onRetry();
              }}
            >
              Try again
            </Button>
            <Button
              onClick={() => {
                click();
                window.location.reload();
              }}
              variant="outline"
            >
              <RefreshCw />
              Reload Backstage
            </Button>
            <Button
              onClick={() => {
                click();
                setReporting(true);
              }}
              variant="outline"
            >
              <Bug />
              Report a problem
            </Button>
          </div>
        </div>
      </main>
      <ReportProblemDialog
        errorId={errorId ?? undefined}
        onOpenChange={setReporting}
        open={reporting}
      />
    </div>
  );
}

interface AppErrorBoundaryState {
  errorId: string | null;
  failed: boolean;
}

export class AppErrorBoundary extends Component<
  { children: ReactNode },
  AppErrorBoundaryState
> {
  override state: AppErrorBoundaryState = { errorId: null, failed: false };

  static getDerivedStateFromError(): Partial<AppErrorBoundaryState> {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    this.setState({ errorId: reportUncaught("render", error) });
  }

  private readonly retry = (): void => {
    this.setState({ errorId: null, failed: false });
  };

  override render(): ReactNode {
    if (this.state.failed) {
      return <AppErrorPage errorId={this.state.errorId} onRetry={this.retry} />;
    }
    return this.props.children;
  }
}

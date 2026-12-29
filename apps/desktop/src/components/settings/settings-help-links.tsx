// The two ways to reach us, at the end of the Settings list: report a
// problem from inside the app, or open the feedback board.

import { Button } from "@repo/ui/button";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Bug, MessageSquareText } from "lucide-react";
import { useState } from "react";
import { ReportProblemDialog } from "@/components/report-problem-dialog";
import { FEEDBACK_URL } from "@/lib/feedback";
import { click, dialogOpen } from "@/lib/sounds";

const LINK_CLASS =
  "h-8 justify-start @max-[34rem]/settings:justify-center gap-2.5 rounded-lg @max-[34rem]/settings:px-0 px-2.5 font-normal text-muted-foreground hover:text-foreground";

export function SettingsHelpLinks() {
  const [reporting, setReporting] = useState(false);
  return (
    <div className="mt-auto flex flex-col gap-0.5 pt-3">
      <Button
        aria-label="Report a problem"
        className={LINK_CLASS}
        onClick={() => {
          dialogOpen();
          setReporting(true);
        }}
        size="sm"
        title="Tell us what went wrong"
        type="button"
        variant="ghost"
      >
        <Bug className="size-4" />
        <span className="@max-[34rem]/settings:hidden">Report a problem</span>
      </Button>
      <Button
        aria-label="Feedback"
        className={LINK_CLASS}
        onClick={() => {
          click();
          // The feedback board opens in the system browser: no remote script
          // runs inside the app window.
          openUrl(FEEDBACK_URL);
        }}
        size="sm"
        title="Suggest a feature on the feedback board"
        type="button"
        variant="ghost"
      >
        <MessageSquareText className="size-4" />
        <span className="@max-[34rem]/settings:hidden">Feedback</span>
      </Button>
      <ReportProblemDialog onOpenChange={setReporting} open={reporting} />
    </div>
  );
}

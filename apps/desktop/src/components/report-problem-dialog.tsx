// "Report a problem": what the user writes, and with one switch the app log,
// go to our site. The log is shown before it is sent, just as it is sent.

import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaBody,
  CredenzaClose,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Label } from "@repo/ui/label";
import { Switch } from "@repo/ui/switch";
import { Textarea } from "@repo/ui/textarea";
import { Loader2 } from "lucide-react";
import { useId, useState } from "react";
import { appTrail } from "@/lib/app-trail";
import {
  describedProblem,
  sendFailureText,
  sendReport,
} from "@/lib/problem-report";
import {
  click,
  dialogClose,
  dialogOpen,
  success,
  switchOff,
  switchOn,
} from "@/lib/sounds";

const MAX_TEXT = 4000;

/** Shown when the report has arrived. */
function SentReport({ errorId }: { errorId: string }) {
  return (
    <>
      <CredenzaHeader>
        <CredenzaTitle>Report sent</CredenzaTitle>
        <CredenzaDescription>
          Thank you. If you write to us about it, give us this ID.
        </CredenzaDescription>
      </CredenzaHeader>
      <CredenzaBody>
        <output className="block select-text rounded-2xl bg-muted px-4 py-3 text-center font-mono text-lg">
          {errorId}
        </output>
      </CredenzaBody>
      <CredenzaFooter>
        <CredenzaClose render={<Button onClick={() => click()} />}>
          Done
        </CredenzaClose>
      </CredenzaFooter>
    </>
  );
}

function ReportForm({ errorId }: { errorId?: string }) {
  const id = useId();
  const [text, setText] = useState("");
  const [attached, setAttached] = useState(false);
  const [log, setLog] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);

  const attach = (on: boolean): void => {
    on ? switchOn() : switchOff();
    setLog(on ? appTrail.log() : "");
    setAttached(on);
  };

  const send = async (): Promise<void> => {
    click();
    setSending(true);
    setProblem(null);
    const report = describedProblem({ errorId, log, text });
    try {
      await sendReport(report);
      success();
      setSentId(report.errorId);
    } catch (error) {
      setProblem(sendFailureText(error));
    } finally {
      setSending(false);
    }
  };

  if (sentId) {
    return <SentReport errorId={sentId} />;
  }

  return (
    <>
      <CredenzaHeader>
        <CredenzaTitle>Report a problem</CredenzaTitle>
        <CredenzaDescription>
          Your report goes to the people who make Backstage, with the app
          version, your system, the page and the last steps.
        </CredenzaDescription>
      </CredenzaHeader>
      {/* The padding leaves room for focus rings and the switch's touch area,
          which the scrolling body would cut off or scroll sideways to. */}
      <CredenzaBody className="-mx-3 -my-1 grid gap-4 px-3 py-1">
        <div className="grid gap-2">
          <Label htmlFor={`${id}-text`}>What went wrong?</Label>
          <Textarea
            className="max-h-48"
            id={`${id}-text`}
            maxLength={MAX_TEXT}
            onChange={(event) => setText(event.target.value)}
            placeholder="What you did, and what happened"
            value={text}
          />
        </div>
        <div className="grid gap-3">
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-sm" id={`${id}-log`}>
                Attach the app log
              </p>
              <p
                className="text-muted-foreground text-xs leading-snug"
                id={`${id}-log-about`}
              >
                What the app did since it opened. Passwords, keys, email
                addresses and file paths are taken out.
              </p>
            </div>
            <Switch
              aria-describedby={`${id}-log-about`}
              aria-labelledby={`${id}-log`}
              checked={attached}
              onCheckedChange={attach}
            />
          </div>
          {attached ? (
            <Textarea
              aria-label="The app log that is sent"
              className="max-h-40 font-mono text-xs md:text-xs"
              readOnly
              value={log || "The log is empty."}
            />
          ) : null}
        </div>
      </CredenzaBody>
      <CredenzaFooter className="sm:flex-wrap">
        {/* Beside the buttons, so a phone never scrolls it out of view. */}
        {problem ? (
          <p className="text-destructive text-sm sm:w-full" role="alert">
            {problem}
          </p>
        ) : null}
        <CredenzaClose
          render={<Button onClick={() => click()} variant="ghost" />}
        >
          Cancel
        </CredenzaClose>
        <Button
          disabled={sending || !(text.trim() || log)}
          onClick={() => {
            send();
          }}
        >
          {sending ? <Loader2 className="animate-spin" /> : null}
          Send report
        </Button>
      </CredenzaFooter>
    </>
  );
}

interface ReportProblemDialogProps {
  /** The error the user just saw; the report then carries the same ID. */
  errorId?: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}

export function ReportProblemDialog({
  errorId,
  onOpenChange,
  open,
}: ReportProblemDialogProps) {
  return (
    <Credenza
      onOpenChange={(next) => {
        next ? dialogOpen() : dialogClose();
        onOpenChange(next);
      }}
      open={open}
    >
      {/* On a phone the buttons end the drawer: with padding below them, the
          scrolling log would show there. */}
      <CredenzaContent drawerClassName="**:data-[slot=credenza-scroll]:pb-0">
        <ReportForm errorId={errorId} />
      </CredenzaContent>
    </Credenza>
  );
}

import { Button } from "@repo/ui/button";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { click } from "@/lib/sounds";

/** Something is not as the person expects: what, and a way to check again. */
export const CollabNotice = ({
  text,
  onCheck,
}: {
  text: string;
  /** Asks for the seat again. Without it there is nothing to check. */
  onCheck?: () => Promise<void>;
}) => {
  const [checking, setChecking] = useState(false);
  return (
    <div
      className="flex items-start gap-3 rounded-2xl bg-destructive/10 px-4 py-3 text-sm"
      role="alert"
    >
      <TriangleAlert
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-destructive"
      />
      <div className="flex min-w-0 flex-col items-start gap-2">
        <p>{text}</p>
        {onCheck && (
          <Button
            disabled={checking}
            onClick={() => {
              click();
              setChecking(true);
              onCheck()
                .catch(() => undefined)
                .finally(() => setChecking(false));
            }}
            size="sm"
            variant="outline"
          >
            {checking ? "Checking" : "Check again"}
          </Button>
        )}
      </div>
    </div>
  );
};

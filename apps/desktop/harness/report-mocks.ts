// `problem_report_send` (`src-tauri/src/telemetry/problem_report.rs`) for the
// browser harness: the dev server hands the report to a site on this computer
// (report-server.ts), never to the real one. Errors the app reports by itself
// go only with ?reports=1, like in the app with Diagnostic Logging on.

const OWN_REPORTS =
  new URLSearchParams(window.location.search).get("reports") === "1";

interface Receipt {
  kept: boolean;
  sent: boolean;
}

export const sendReport = async (report: unknown): Promise<Receipt> => {
  const { kind } = report as { kind: string };
  if (kind !== "problem" && !OWN_REPORTS) {
    return { kept: false, sent: false };
  }
  const response = await fetch("/__harness/client-errors", {
    body: JSON.stringify({
      ...(report as object),
      appVersion: "0.0.0-harness",
      os: "Browser harness",
      source: "desktop",
    }),
    method: "POST",
  });
  if (!response.ok) {
    // A command of the app rejects with a plain string.
    return Promise.reject("telemetry:network");
  }
  const answer = (await response.json()) as { kept?: boolean };
  return { kept: answer.kept === true, sent: true };
};

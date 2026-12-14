"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/error-report";
import { ErrorReference, useErrorId } from "./error-reference";

/**
 * The 404 page's error id row. The visit is logged as a missing page (not
 * an error), with the page that linked here.
 */
export function NotFoundReference() {
  const errorId = useErrorId();

  useEffect(() => {
    if (errorId) {
      reportClientError({
        errorId,
        kind: "not_found",
        message: `Page not found: ${window.location.pathname}`,
      });
    }
  }, [errorId]);

  return <ErrorReference errorId={errorId} />;
}

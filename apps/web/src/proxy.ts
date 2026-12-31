import { type NextRequest, NextResponse } from "next/server";
import { REQUEST_ID_HEADER, resolveRequestId } from "@/lib/tracing";

// Every page and API request gets a request id (lib/tracing.ts): the
// caller's x-request-id when well formed, else a new one. Route handlers and
// the server error log (instrumentation.ts) read it from the request, the
// response carries it back, and the paths that next.config.ts sends on to the
// account server pass it on, so its log lines carry the same id.
export function proxy(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
  const headers = new Headers(request.headers);
  headers.set(REQUEST_ID_HEADER, requestId);

  const response = NextResponse.next({ request: { headers } });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

// Not the built files or anything with a file extension
export const config = { matcher: ["/((?!_next/|.*\\.[A-Za-z0-9]+$).*)"] };

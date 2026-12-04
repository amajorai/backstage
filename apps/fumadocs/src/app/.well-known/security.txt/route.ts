import { securityTxtResponse } from "@/lib/security-txt";

export const revalidate = false;

// RFC 9116. The body lives in lib/security-txt.ts.
export function GET(): Response {
  return securityTxtResponse();
}

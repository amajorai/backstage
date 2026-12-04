import { securityTxtRedirect } from "@/lib/security-txt";

export function GET(): Response {
  return securityTxtRedirect();
}

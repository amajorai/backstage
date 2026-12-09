import { llmsFullText, textResponse } from "@/lib/llms";

// A route, not a file in public/, so the price follows the launch discount
// and its end date without a deploy.
export const revalidate = 300;

export function GET() {
  return textResponse(llmsFullText(Date.now()));
}

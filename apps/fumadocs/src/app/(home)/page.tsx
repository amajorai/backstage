import { redirect } from "next/navigation";

import { docsRoute } from "@/lib/shared";

// The website (backstage.amajor.ai) is the landing page; the docs host opens
// straight on the docs.
export default function HomePage() {
  redirect(docsRoute);
}

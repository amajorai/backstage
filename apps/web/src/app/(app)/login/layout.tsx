import type { Metadata } from "next";

// The page opens on the sign-up form and switches to sign in, so the title
// covers both until the page names the one on screen.
export const metadata: Metadata = { title: "Create an account or sign in" };

export default function LoginLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}

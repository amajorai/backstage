"use client";

import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaBody,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { toast } from "@yusufceng1z/ding-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import { errorWords, linkBluesky } from "@/lib/social/api";
import {
  click as playClick,
  error as playError,
  success as playSuccess,
} from "@/lib/sounds";
import { SiteDialogs } from "../site-dialogs";

const APP_PASSWORDS = "https://bsky.app/settings/app-passwords";

/** Links a Bluesky account with a handle and an app password. */
export function BlueskyDialog({
  onOpenChange,
  open,
}: {
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const router = useRouter();
  const handleId = useId();
  const passwordId = useId();
  const [handle, setHandle] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    playClick();
    if (!(handle.trim() && password.trim())) {
      setProblem("Enter your handle and an app password.");
      return;
    }
    setBusy(true);
    setProblem("");
    try {
      await linkBluesky(handle.trim(), password.trim());
      playSuccess();
      toast.success("Your Bluesky account is linked.");
      setPassword("");
      onOpenChange(false);
      router.refresh();
    } catch (error) {
      playError();
      setProblem(errorWords(error));
    }
    setBusy(false);
  }

  return (
    <SiteDialogs>
      <Credenza onOpenChange={onOpenChange} open={open}>
        <CredenzaContent
          className="so-modal max-w-sm"
          drawerClassName="so-modal"
        >
          <CredenzaHeader>
            <CredenzaTitle>Link Bluesky</CredenzaTitle>
            <CredenzaDescription>
              Make an app password for Backstage, not your own password. We use
              it once and do not keep it.
            </CredenzaDescription>
          </CredenzaHeader>
          <form className="so-link-form" noValidate onSubmit={submit}>
            <CredenzaBody className="so-link-form">
              <a
                className="so-link"
                href={APP_PASSWORDS}
                rel="noreferrer"
                target="_blank"
              >
                Make an app password on Bluesky
              </a>
              <div className="ac-field">
                <label htmlFor={handleId}>Handle</label>
                <input
                  autoCapitalize="none"
                  autoComplete="off"
                  autoCorrect="off"
                  id={handleId}
                  onChange={(event) => setHandle(event.target.value)}
                  placeholder="name.bsky.social"
                  spellCheck={false}
                  type="text"
                  value={handle}
                />
              </div>
              <div className="ac-field">
                <label htmlFor={passwordId}>App password</label>
                <input
                  autoComplete="off"
                  id={passwordId}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="abcd-efgh-ijkl-mnop"
                  type="password"
                  value={password}
                />
              </div>
              <p className="so-target-error" role="alert">
                {problem}
              </p>
            </CredenzaBody>
            <CredenzaFooter>
              <Button disabled={busy} type="submit" variant="contrast">
                {busy ? "Linking..." : "Link account"}
              </Button>
            </CredenzaFooter>
          </form>
        </CredenzaContent>
      </Credenza>
    </SiteDialogs>
  );
}

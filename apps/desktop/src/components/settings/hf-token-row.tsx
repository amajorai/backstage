// The Hugging Face token, for gated models like RMBG-2.0.
import { Button } from "@repo/ui/button";
import { Input } from "@repo/ui/input";
import { openUrl } from "@tauri-apps/plugin-opener";
import { toast } from "@yusufceng1z/ding-react";
import { ExternalLink, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { HfError } from "@/lib/hf-download";
import { hasHfToken, removeHfToken, setHfToken } from "@/lib/hf-store";
import { isComposing } from "@/lib/shortcut-match";
import { delete_ as playDelete, success as playSuccess } from "@/lib/sounds";

const showTokenError = (title: string, error: unknown) => {
  toast.error(title, {
    description: error instanceof HfError ? error.message : undefined,
  });
};

/** Removes the saved token and says how it went. True when it is gone. */
export async function removeSavedToken(): Promise<boolean> {
  try {
    await removeHfToken();
    toast.success("Token removed");
    return true;
  } catch (error) {
    showTokenError("Could not remove the token", error);
    return false;
  }
}

export function HfTokenRow() {
  const [hfToken, setHfTokenState] = useState("");
  const [hfTokenSaved, setHfTokenSaved] = useState(false);

  useEffect(() => {
    hasHfToken().then((saved) => {
      if (saved) {
        setHfTokenSaved(true);
      }
    });
  }, []);

  const handleSave = async () => {
    const token = hfToken.trim();
    if (!token) {
      // Saving an empty token would remove the saved one.
      return;
    }
    try {
      await setHfToken(token);
      setHfTokenSaved(true);
      setHfTokenState("");
      toast.success("HuggingFace token saved");
    } catch (error) {
      showTokenError("Failed to save token", error);
    }
  };

  const handleRemove = async () => {
    if (await removeSavedToken()) {
      setHfTokenSaved(false);
    }
  };

  return (
    <div className="px-4 py-3">
      <div className="flex items-center justify-between">
        <div className="flex-1 pr-4">
          <p className="font-medium text-sm">HuggingFace Access Token</p>
          <p className="mt-0.5 text-muted-foreground text-xs leading-snug">
            {hfTokenSaved
              ? "Token saved. It is used for gated model downloads."
              : "RMBG-2.0 is gated. Agree to the license then enter your access token."}
          </p>
          {!hfTokenSaved && (
            <button
              className="mt-1.5 inline-flex items-center gap-1 text-muted-foreground text-xs hover:text-foreground hover:underline"
              onClick={() => openUrl("https://huggingface.co/briaai/RMBG-2.0")}
              type="button"
            >
              <ExternalLink className="size-3" />
              Agree &amp; get token
            </button>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {hfTokenSaved ? (
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
                <div className="size-2 rounded-full bg-green-500" />
                Saved
              </div>
              <Button
                onClick={() => {
                  playDelete();
                  handleRemove();
                }}
                size="sm"
                variant="ghost"
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Input
                className="w-52"
                onChange={(e) => setHfTokenState(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !isComposing(e)) {
                    handleSave();
                  }
                }}
                placeholder="hf_…"
                type="password"
                value={hfToken}
              />
              <Button
                disabled={!hfToken.trim()}
                onClick={() => {
                  playSuccess();
                  handleSave();
                }}
                size="sm"
              >
                Save
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

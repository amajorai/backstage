import { Badge } from "@repo/ui/badge";
import { Button } from "@repo/ui/button";
import { Frame, FrameHeader, FramePanel } from "@repo/ui/frame";
import { Spinner } from "@repo/ui/spinner";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Download, ShieldCheck, Trash2, X } from "lucide-react";
import { useEffect } from "react";
import { delete_ as playDelete, download as playDownload } from "@/lib/sounds";
import { PARAKEET_SIZE_LABEL } from "@/studio/ai/engines/parakeet";
import {
  isDownloadable,
  LOCAL_MODEL_ORDER,
  LOCAL_MODELS,
  type LocalModelInfo,
} from "@/studio/ai/model-catalog";
import { type ModelStatus, useModelManager } from "@/studio/ai/model-manager";

const DESERT_ANT_URL = "https://desertant.com";
const PARAKEET_URL = "https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3";

const STATUS_LABEL: Record<ModelStatus["state"], string> = {
  unknown: "Checking",
  "not-downloaded": "Not downloaded",
  downloading: "Downloading",
  ready: "Ready",
  failed: "Failed",
};

const openLink = (url: string): void => {
  openUrl(url).catch(() => undefined);
};

interface CreditLinkProps {
  url: string;
  children: string;
}

const CreditLink = ({ url, children }: CreditLinkProps) => (
  <button
    className="font-medium text-foreground underline underline-offset-2"
    onClick={() => openLink(url)}
    type="button"
  >
    {children}
  </button>
);

interface ModelRowProps {
  model: LocalModelInfo;
  status: ModelStatus;
  /** Shown instead of the catalog size (Parakeet, once the PC is known). */
  sizeLabel: string;
}

const ModelRow = ({ model, status, sizeLabel }: ModelRowProps) => {
  const manager = useModelManager.getState();
  const id = model.id;
  const percent =
    status.state === "downloading" && status.progress !== null
      ? Math.round(status.progress * 100)
      : null;

  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-sm">{model.name}</span>
          <span className="text-muted-foreground text-xs">by {model.by}</span>
          <Badge variant={status.state === "ready" ? "secondary" : "outline"}>
            {status.state === "downloading" && percent !== null
              ? `${STATUS_LABEL.downloading} ${percent}%`
              : STATUS_LABEL[status.state]}
          </Badge>
        </div>
        <p className="text-muted-foreground text-xs">{model.purpose}</p>
        <p className="text-muted-foreground text-xs">
          {sizeLabel}. {model.license}.
        </p>
        {status.state === "failed" ? (
          <p className="text-destructive text-xs" role="alert">
            {status.reason}
          </p>
        ) : null}
      </div>
      {isDownloadable(id) ? (
        <div className="flex shrink-0 gap-1.5">
          {status.state === "ready" ? (
            <Button
              onClick={() => {
                playDelete();
                manager.remove(id).catch(() => undefined);
              }}
              size="sm"
              variant="outline"
            >
              <Trash2 />
              Delete
            </Button>
          ) : null}
          {status.state === "downloading" ? (
            <Button
              onClick={() => manager.cancel(id)}
              size="sm"
              variant="ghost"
            >
              <X />
              Cancel
            </Button>
          ) : null}
          {status.state === "ready" ? null : (
            <Button
              disabled={
                status.state === "downloading" || status.state === "unknown"
              }
              onClick={() => {
                playDownload();
                manager.download(id).catch(() => undefined);
              }}
              size="sm"
              variant="outline"
            >
              {status.state === "downloading" ? (
                <Spinner className="size-3.5" />
              ) : (
                <Download />
              )}
              Download
            </Button>
          )}
        </div>
      ) : (
        <Badge variant="outline">Built in</Badge>
      )}
    </li>
  );
};

/**
 * Settings > Local AI: the models that run on this PC for the video
 * editor, their state, and the credits their licenses ask for.
 */
export const LocalAiSettings = () => {
  const status = useModelManager((state) => state.status);
  const parakeetBackend = useModelManager((state) => state.parakeetBackend);

  useEffect(() => {
    useModelManager
      .getState()
      .refresh()
      .catch(() => undefined);
  }, []);

  return (
    <Frame>
      <FrameHeader className="px-4 py-3">
        <p className="flex items-start gap-1.5 text-muted-foreground text-xs">
          <ShieldCheck aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          <span>
            Transcription, captions, silence and filler word cuts run on this
            PC. Your audio, video and transcripts never leave it. The
            transcription model is downloaded once, then works offline. The
            filler word model is downloaded again after each app start, and
            connects about once a month to check its license; that check carries
            no audio and no text.
          </span>
        </p>
      </FrameHeader>
      <FramePanel className="px-4 py-3">
        <ul className="flex flex-col">
          {LOCAL_MODEL_ORDER.map((id) => (
            <ModelRow
              key={id}
              model={LOCAL_MODELS[id]}
              sizeLabel={
                id === "parakeet" && parakeetBackend
                  ? PARAKEET_SIZE_LABEL[parakeetBackend]
                  : LOCAL_MODELS[id].sizeLabel
              }
              status={status[id]}
            />
          ))}
        </ul>
      </FramePanel>
      <FramePanel className="px-4 py-3">
        <p className="text-muted-foreground text-xs">
          Transcription by{" "}
          <CreditLink url={PARAKEET_URL}>
            NVIDIA Parakeet TDT 0.6B v3
          </CreditLink>{" "}
          (CC BY 4.0, ONNX conversion by ysdede). Filler-word detection (Uhm) by{" "}
          <CreditLink url={DESERT_ANT_URL}>Desert Ant Labs</CreditLink>. Silence
          detection by Silero VAD (MIT license, Silero Team).
        </p>
      </FramePanel>
    </Frame>
  );
};

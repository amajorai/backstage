// What the demo adds on top of the app: the window buttons the operating
// system draws on a real install (the title bar leaves room for them), and a
// note where a real install would ask for a license.
import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { Minus, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";
import { useLicenseStore } from "@/stores/use-license-store";
import { demoHost } from "./runtime/host";
import "./demo-chrome.css";

const MAC_AGENT = /Mac/;

function WindowButtons() {
  const isMac = MAC_AGENT.test(navigator.userAgent);
  const buttons = [
    { id: "close", label: "Close the demo", onClick: demoHost.close, Icon: X },
    {
      id: "minimize",
      label: "Put the demo away",
      onClick: demoHost.close,
      Icon: Minus,
    },
    {
      id: "maximize",
      label: "Full screen",
      onClick: demoHost.toggleFullscreen,
      Icon: Square,
    },
  ];
  // Windows and Linux order is minimise, maximise, close.
  const ordered = isMac ? buttons : [buttons[1], buttons[2], buttons[0]];
  return (
    <div className="demo-window-buttons" data-os={isMac ? "mac" : "windows"}>
      {ordered.map(({ id, label, onClick, Icon }) => (
        <button
          aria-label={label}
          data-id={id}
          key={id}
          onClick={onClick}
          title={label}
          type="button"
        >
          <Icon aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

/** Where the app would ask for a license (export), the demo points home. */
function ExportNote() {
  const gateOpen = useLicenseStore((s) => s.gateOpen);
  const closeLicenseGate = useLicenseStore((s) => s.closeLicenseGate);
  const [open, setOpen] = useState(false);
  // Set when the visitor goes to download: the page's own dialog takes focus
  // then, so this one must not pull it back into the app as it closes.
  const handingOff = useRef(false);

  useEffect(() => {
    if (gateOpen) {
      closeLicenseGate();
      handingOff.current = false;
      setOpen(true);
    }
  }, [gateOpen, closeLicenseGate]);

  return (
    <Credenza onOpenChange={setOpen} open={open}>
      <CredenzaContent
        className="max-w-md"
        finalFocus={() => !handingOff.current}
      >
        <CredenzaHeader>
          <CredenzaTitle>Download Backstage free</CredenzaTitle>
          <CredenzaDescription>
            This demo runs in your browser, so nothing here is saved to your
            computer. The app is free to download, with every feature, so you
            can try it on your own projects. A license only removes the
            watermark on export.
          </CredenzaDescription>
        </CredenzaHeader>
        <CredenzaFooter>
          <Button onClick={() => setOpen(false)} variant="ghost">
            Keep trying the demo
          </Button>
          <Button
            onClick={() => {
              handingOff.current = true;
              setOpen(false);
              demoHost.download();
            }}
          >
            Download Backstage
          </Button>
        </CredenzaFooter>
      </CredenzaContent>
    </Credenza>
  );
}

export function DemoChrome() {
  const loaded = useAppSettingsStore((s) => s.isInitialLoadDone);
  useEffect(() => {
    if (loaded) {
      demoHost.ready();
    }
  }, [loaded]);

  return (
    <>
      <WindowButtons />
      <ExportNote />
    </>
  );
}

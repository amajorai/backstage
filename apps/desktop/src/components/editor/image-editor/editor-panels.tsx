// The right side of the image editor: layers, undo steps and saved versions
// above the properties of the selected layer.
import { useEffect, useState } from "react";
import { EditorSidePanel } from "@/components/editor/editor-side-panel";
import { HistoryPanel } from "@/components/editor/HistoryPanel";
import { LayersPanel } from "@/components/editor/LayersPanel";
import { PropertiesPanel } from "@/components/editor/PropertiesPanel";
import { RevisionPanel } from "@/components/editor/RevisionPanel";
import { VerticalResizablePanel } from "@/components/ui/vertical-resizable-panel";
import { click as playClick } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { useRevisionStore } from "@/stores/use-revision-store";

const TABS = [
  { id: "layers", label: "Layers" },
  { id: "history", label: "History" },
  { id: "revisions", label: "Saves" },
] as const;

export function EditorPanels({ projectId }: { projectId: string }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("layers");
  const loadRevisions = useRevisionStore((s) => s.loadRevisions);

  useEffect(() => {
    if (tab === "revisions") {
      loadRevisions(projectId);
    }
  }, [loadRevisions, projectId, tab]);

  return (
    <EditorSidePanel>
      <VerticalResizablePanel
        bottomPanel={<PropertiesPanel />}
        defaultTopHeight={45}
        islands
        maxTopHeight={70}
        minTopHeight={25}
        topPanel={
          <div className="flex h-full flex-col overflow-hidden">
            <div className="m-2 flex shrink-0 items-center gap-1">
              {TABS.map(({ id, label }) => (
                <button
                  className={cn(
                    "flex-1 rounded-full py-1.5 text-xs transition-colors",
                    tab === id
                      ? "bg-(--bs-glass-active) text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  key={id}
                  onClick={() => {
                    playClick();
                    setTab(id);
                  }}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
            {tab === "layers" && <LayersPanel />}
            {tab === "history" && <HistoryPanel />}
            {tab === "revisions" && (
              <RevisionPanel
                onRestored={() => setTab("layers")}
                projectId={projectId}
              />
            )}
          </div>
        }
      />
    </EditorSidePanel>
  );
}

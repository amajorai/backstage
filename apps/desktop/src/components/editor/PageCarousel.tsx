import { Button } from "@repo/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@repo/ui/tooltip";
import { ChevronLeft, ChevronRight, Copy, Plus, Trash2 } from "lucide-react";
import * as sounds from "@/lib/sounds";
import { useEditorStore } from "@/stores/editor-store-context";

export function PageCarousel() {
  const pages = useEditorStore((s) => s.pages);
  const activePageIndex = useEditorStore((s) => s.activePageIndex);
  const setActivePage = useEditorStore((s) => s.setActivePage);
  const addPage = useEditorStore((s) => s.addPage);
  const removePage = useEditorStore((s) => s.removePage);
  const duplicatePage = useEditorStore((s) => s.duplicatePage);

  const handlePrev = () => {
    if (activePageIndex > 0) {
      sounds.click();
      setActivePage(activePageIndex - 1);
    }
  };

  const handleNext = () => {
    if (activePageIndex < pages.length - 1) {
      sounds.click();
      setActivePage(activePageIndex + 1);
    }
  };

  return (
    <div className="bs-island bs-island-pill flex @max-[19rem]/canvas:flex-col items-center @max-[19rem]/canvas:gap-1 gap-2 p-1.5">
      <TooltipProvider>
        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                disabled={activePageIndex === 0}
                onClick={handlePrev}
                size="icon-sm"
                variant="ghost"
              >
                <ChevronLeft className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Previous Page</TooltipContent>
          </Tooltip>

          <span className="@max-[19rem]/canvas:min-w-16 min-w-[80px] whitespace-nowrap text-center font-medium text-sm">
            Page {activePageIndex + 1} / {pages.length}
          </span>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                disabled={activePageIndex === pages.length - 1}
                onClick={handleNext}
                size="icon-sm"
                variant="ghost"
              >
                <ChevronRight className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Next Page</TooltipContent>
          </Tooltip>
        </div>

        <div className="mx-2 @max-[19rem]/canvas:hidden h-4 w-px bg-border" />

        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                onClick={() => {
                  sounds.click();
                  addPage();
                }}
                size="icon-sm"
                variant="ghost"
              >
                <Plus className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Add Empty Page</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                onClick={() => {
                  sounds.click();
                  duplicatePage(activePageIndex);
                }}
                size="icon-sm"
                variant="ghost"
              >
                <Copy className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Duplicate Page</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                disabled={pages.length <= 1}
                onClick={() => {
                  sounds.delete_();
                  removePage(activePageIndex);
                }}
                size="icon-sm"
                variant="ghost"
              >
                <Trash2 className="size-4 text-destructive" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Delete Page</TooltipContent>
          </Tooltip>
        </div>
      </TooltipProvider>
    </div>
  );
}

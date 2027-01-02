import {
  Credenza,
  CredenzaContent,
  CredenzaHeader,
  CredenzaTitle,
} from "@repo/ui/credenza";
import { neighbour, useSwipe } from "@repo/ui/hooks/use-touch";
import { Input } from "@repo/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@repo/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import * as HugeIcons from "hugeicons-react";
import * as LucideIcons from "lucide-react";
import { Loader2, Search } from "lucide-react";
import {
  type ComponentType,
  forwardRef,
  type HTMLAttributes,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VirtuosoGrid } from "react-virtuoso";
import { parseAPNGFromUrl } from "@/lib/apng-parser";
import {
  getAllFluentEmojis,
  getFluentEmojiUrl,
} from "@/lib/fluent-emoji-manifest";
import {
  addRecentIcon,
  getRecentIcons,
  type RecentIcon,
} from "@/lib/recently-used";
import * as sounds from "@/lib/sounds";
import { useEditorStoreApi } from "@/stores/editor-store-context";

/** In the order of their tabs. */
const ICON_TABS = ["lucide", "huge", "fluent"];

/** The icon packs export components next to helpers in lower case. */
const COMPONENT_NAME = /^[A-Z]/;

type IconComponent = ComponentType<{
  className?: string;
  color?: string;
  height?: number;
  size?: number;
  strokeWidth?: number;
  width?: number;
}>;

interface IconPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (dataUrl: string) => void;
}

// Stable grid components for VirtuosoGrid (defined outside to prevent remounting)
const IconGridList = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ children, style, ...props }, ref) => (
    <div
      ref={ref}
      style={style}
      {...props}
      className="grid grid-cols-6 gap-2 p-2"
    >
      {children}
    </div>
  )
);
IconGridList.displayName = "IconGridList";

const IconGridItem = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ children, ...props }, ref) => (
    <div ref={ref} {...props}>
      {children}
    </div>
  )
);
IconGridItem.displayName = "IconGridItem";

const iconGridComponents = {
  List: IconGridList,
  Item: IconGridItem,
};

export function IconPicker({ open, onOpenChange, onSelect }: IconPickerProps) {
  const editorStore = useEditorStoreApi();
  const [searchTerm, setSearchTerm] = useState("");
  const [activeTab, setActiveTab] = useState("lucide");
  const [loadingEmoji, setLoadingEmoji] = useState<string | null>(null);
  const [recentIcons, setRecentIcons] = useState<RecentIcon[]>([]);

  useEffect(() => {
    if (open) {
      setRecentIcons(getRecentIcons());
    }
  }, [open]);

  const lucideList = useMemo(() => {
    try {
      if (!LucideIcons) {
        console.error("LucideIcons import is undefined");
        return [];
      }
      return Object.keys(LucideIcons).filter(
        (key) =>
          key !== "createLucideIcon" &&
          key !== "icons" &&
          COMPONENT_NAME.test(key)
      );
    } catch (e) {
      console.error("Error loading Lucide icons", e);
      return [];
    }
  }, []);

  const hugeList = useMemo(() => {
    try {
      if (!HugeIcons) {
        console.warn("HugeIcons import is undefined");
        return [];
      }
      return Object.keys(HugeIcons).filter((key) => COMPONENT_NAME.test(key));
    } catch (e) {
      console.error("Error loading Huge icons", e);
      return [];
    }
  }, []);

  const fluentList = useMemo(() => getAllFluentEmojis(), []);

  const filteredIcons = useMemo(() => {
    const list = activeTab === "lucide" ? lucideList : hugeList;
    if (!list) {
      return [];
    }
    if (!searchTerm) {
      return list;
    }
    const lower = searchTerm.toLowerCase();
    return list.filter((name) => name.toLowerCase().includes(lower));
  }, [activeTab, searchTerm, lucideList, hugeList]);

  const filteredFluentEmojis = useMemo(() => {
    if (!searchTerm) {
      return fluentList;
    }
    const lower = searchTerm.toLowerCase();
    return fluentList.filter(
      (emoji) =>
        emoji.name.toLowerCase().includes(lower) ||
        emoji.category.toLowerCase().includes(lower)
    );
  }, [searchTerm, fluentList]);

  const handleSelect = (name: string, library: "lucide" | "huge") => {
    sounds.select();
    try {
      const Icon =
        library === "lucide"
          ? (LucideIcons as unknown as Record<string, IconComponent>)[name]
          : (HugeIcons as unknown as Record<string, IconComponent>)[name];
      if (!Icon) {
        return;
      }

      if (!renderToStaticMarkup) {
        console.error("renderToStaticMarkup is undefined");
        return;
      }

      // Render large high-quality SVG
      const svgString = renderToStaticMarkup(
        <Icon
          color="#000000"
          height={128}
          size={128}
          strokeWidth={library === "lucide" ? 2 : undefined}
          width={128}
        />
      );

      let finalSvg = svgString;
      // Ensure xmlns for data URI
      if (!finalSvg.includes("xmlns")) {
        finalSvg = finalSvg.replace(
          "<svg",
          '<svg xmlns="http://www.w3.org/2000/svg"'
        );
      }

      editorStore.getState().addSvgLayer(finalSvg, 128, 128);
      const id = editorStore.getState().activeLayerIds[0];
      if (id) {
        editorStore.getState().updateLayer(id, { name });
      }
      addRecentIcon({ name, library });
      setRecentIcons(getRecentIcons());
      onOpenChange(false);
    } catch (e) {
      console.error("Icon render error", e);
    }
  };

  // Handle Fluent Emoji selection - parse APNG and add animated layer
  const handleFluentSelect = useCallback(
    async (folder: string, name: string) => {
      sounds.select();
      setLoadingEmoji(name);
      try {
        const url = getFluentEmojiUrl(folder, name);

        // Parse the APNG to extract frames
        const parsed = await parseAPNGFromUrl(url);

        if (parsed.isAnimated && parsed.frames.length > 1) {
          // Add as animated image layer
          editorStore
            .getState()
            .addAnimatedImageLayer(
              parsed.frames,
              parsed.delays,
              parsed.width,
              parsed.height
            );
          // Update layer name
          const id = editorStore.getState().activeLayerIds[0];
          if (id) {
            editorStore.getState().updateLayer(id, { name });
          }
        } else {
          // Static image - use the first frame
          const dataUrl = parsed.frames[0] || url;
          onSelect(dataUrl);
        }

        addRecentIcon({ name, library: "fluent", folder });
        setRecentIcons(getRecentIcons());
        onOpenChange(false);
        setLoadingEmoji(null);
      } catch (e) {
        console.error("Error loading emoji", e);
        // Fallback: try loading as regular image
        try {
          const url = getFluentEmojiUrl(folder, name);
          const response = await fetch(url);
          const blob = await response.blob();
          const reader = new FileReader();
          reader.onloadend = () => {
            const dataUrl = reader.result as string;
            addRecentIcon({ name, library: "fluent", folder });
            setRecentIcons(getRecentIcons());
            onSelect(dataUrl);
            onOpenChange(false);
            setLoadingEmoji(null);
          };
          reader.readAsDataURL(blob);
        } catch (fallbackError) {
          console.error("Fallback also failed", fallbackError);
          setLoadingEmoji(null);
        }
      }
    },
    [onSelect, onOpenChange, editorStore]
  );

  const renderIconButton = (
    name: string,
    library: "lucide" | "huge",
    key?: string
  ) => {
    const Icon =
      library === "lucide"
        ? (LucideIcons as unknown as Record<string, IconComponent>)[name]
        : (HugeIcons as unknown as Record<string, IconComponent>)[name];
    if (!Icon) {
      return null;
    }

    return (
      <Tooltip key={key ?? name}>
        <TooltipTrigger asChild>
          <button
            className="flex items-center justify-center rounded border border-transparent p-2 transition-colors hover:border-border hover:bg-muted"
            onClick={() => handleSelect(name, library)}
            type="button"
          >
            <Icon className="size-7" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <p>{name}</p>
        </TooltipContent>
      </Tooltip>
    );
  };

  const renderFluentEmojiButton = (
    emoji: { name: string; category: string; folder: string },
    index: number
  ) => {
    const isLoading = loadingEmoji === emoji.name;
    const url = getFluentEmojiUrl(emoji.folder, emoji.name);

    return (
      <Tooltip key={`${emoji.folder}-${emoji.name}-${index}`}>
        <TooltipTrigger asChild>
          <button
            className="flex items-center justify-center rounded border border-transparent p-2 transition-colors hover:border-border hover:bg-muted disabled:opacity-50"
            disabled={isLoading}
            onClick={() => handleFluentSelect(emoji.folder, emoji.name)}
            type="button"
          >
            {isLoading ? (
              <Loader2 className="size-7 animate-spin" />
            ) : (
              // biome-ignore lint/performance/noImgElement: The desktop app has no Next image component.
              <img
                alt={emoji.name}
                className="size-7 object-contain"
                height={28}
                loading="lazy"
                src={url}
                width={28}
              />
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <p>{emoji.name}</p>
        </TooltipContent>
      </Tooltip>
    );
  };

  const swipe = useSwipe((step) => {
    const next = neighbour(ICON_TABS, activeTab, step);
    if (next) {
      sounds.click();
      setActiveTab(next);
    }
  });

  const recentForTab = recentIcons.filter((r) => {
    if (activeTab === "fluent") {
      return r.library === "fluent";
    }
    return r.library === "lucide" || r.library === "huge";
  });

  return (
    <Credenza
      onOpenChange={(isOpen) => {
        isOpen ? sounds.dialogOpen() : sounds.dialogClose();
        onOpenChange(isOpen);
      }}
      open={open}
    >
      <CredenzaContent
        className="flex h-[80vh] max-w-5xl flex-col gap-3"
        drawerClassName="h-(--drawer-max) **:data-[slot=credenza-scroll]:gap-3"
      >
        <CredenzaHeader>
          <CredenzaTitle>Icon Picker</CredenzaTitle>
        </CredenzaHeader>

        {recentForTab.length > 0 && (
          <div>
            <p className="mb-1 text-muted-foreground text-xs">Recently Used</p>
            <div className="flex flex-wrap gap-1">
              {recentForTab.map((r) =>
                r.library === "fluent" && r.folder
                  ? renderFluentEmojiButton(
                      { name: r.name, category: "", folder: r.folder },
                      -1
                    )
                  : renderIconButton(
                      r.name,
                      r.library as "lucide" | "huge",
                      `recent-${r.library}-${r.name}`
                    )
              )}
            </div>
          </div>
        )}

        <div className="flex items-center space-x-2">
          <Search className="size-4 text-muted-foreground" />
          <Input
            className="flex-1"
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search icons..."
            value={searchTerm}
          />
        </div>

        <Tabs
          className="flex min-h-0 flex-1 flex-col"
          onValueChange={(v) => {
            sounds.click();
            setActiveTab(v);
          }}
          value={activeTab}
          {...swipe}
        >
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="lucide">
              Lucide (
              {activeTab === "lucide"
                ? filteredIcons.length
                : lucideList.length}
              )
            </TabsTrigger>
            <TabsTrigger value="huge">
              Huge (
              {activeTab === "huge" ? filteredIcons.length : hugeList.length})
            </TabsTrigger>
            <TabsTrigger value="fluent">
              Fluent (
              {activeTab === "fluent"
                ? filteredFluentEmojis.length
                : fluentList.length}
              )
            </TabsTrigger>
          </TabsList>

          <TabsContent className="mt-2 min-h-0 flex-1" value="lucide">
            {filteredIcons.length === 0 ? (
              <div className="flex h-full items-center justify-center py-10 text-muted-foreground">
                No icons found
              </div>
            ) : (
              <VirtuosoGrid
                components={iconGridComponents}
                itemContent={(index) =>
                  renderIconButton(filteredIcons[index], "lucide")
                }
                overscan={200}
                style={{ height: "100%", width: "100%" }}
                totalCount={filteredIcons.length}
              />
            )}
          </TabsContent>

          <TabsContent className="mt-2 min-h-0 flex-1" value="huge">
            {filteredIcons.length === 0 ? (
              <div className="flex h-full items-center justify-center py-10 text-muted-foreground">
                No icons found
              </div>
            ) : (
              <VirtuosoGrid
                components={iconGridComponents}
                itemContent={(index) =>
                  renderIconButton(filteredIcons[index], "huge")
                }
                overscan={200}
                style={{ height: "100%", width: "100%" }}
                totalCount={filteredIcons.length}
              />
            )}
          </TabsContent>

          <TabsContent className="mt-2 min-h-0 flex-1" value="fluent">
            {filteredFluentEmojis.length === 0 ? (
              <div className="flex h-full items-center justify-center py-10 text-muted-foreground">
                No emojis found
              </div>
            ) : (
              <VirtuosoGrid
                components={iconGridComponents}
                itemContent={(index) =>
                  renderFluentEmojiButton(filteredFluentEmojis[index], index)
                }
                overscan={200}
                style={{ height: "100%", width: "100%" }}
                totalCount={filteredFluentEmojis.length}
              />
            )}
          </TabsContent>
        </Tabs>
      </CredenzaContent>
    </Credenza>
  );
}

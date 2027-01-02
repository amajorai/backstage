import { Button } from "@repo/ui/button";
import { Command, CommandInput, CommandList } from "@repo/ui/command";
import { Credenza, CredenzaContent, CredenzaTrigger } from "@repo/ui/credenza";
import { toast } from "@yusufceng1z/ding-react";
import { Check, ChevronsUpDown, RefreshCw } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Virtuoso } from "react-virtuoso";
import { useSystemFonts } from "@/hooks/use-system-fonts";
import {
  click as clickSound,
  dialogClose as dialogCloseSound,
  dialogOpen as dialogOpenSound,
} from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface FontFamilyFieldProps {
  value: string;
  onChange: (fontFamily: string) => void;
}

/** Font family picker: a searchable, virtualized list of the system fonts. */
export function FontFamilyField({ value, onChange }: FontFamilyFieldProps) {
  const { fonts: fontFamilies, refresh } = useSystemFonts();
  const triggerId = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const refreshFonts = async () => {
    const id = toast.loading("Refreshing fonts...");
    try {
      const fonts = await refresh();
      toast.success(`Found ${fonts.length} fonts`, { id });
    } catch {
      toast.error("Could not read the installed fonts", { id });
    }
  };

  const filteredFonts = useMemo(() => {
    const lower = search.toLowerCase();
    return search
      ? fontFamilies.filter((font) => font.toLowerCase().includes(lower))
      : fontFamilies;
  }, [fontFamilies, search]);

  const pick = (font: string) => {
    clickSound();
    onChange(font);
    setOpen(false);
  };

  const fontOption = (index: number) => {
    const font = filteredFonts[index];
    const selected = value === font;
    return (
      <div
        aria-selected={selected}
        className={cn(
          "relative flex cursor-pointer select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground",
          selected && "bg-accent text-accent-foreground"
        )}
        onClick={() => pick(font)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            pick(font);
          }
        }}
        role="option"
        tabIndex={0}
      >
        <Check
          className={cn(
            "mr-2 size-4 shrink-0",
            selected ? "opacity-100" : "opacity-0"
          )}
        />
        <span className="truncate" style={{ fontFamily: `"${font}"` }}>
          {font}
        </span>
      </div>
    );
  };

  return (
    <div>
      <div className="flex items-center justify-between">
        <label
          className="mb-1 block text-muted-foreground text-xs"
          htmlFor={triggerId}
        >
          Font Family
        </label>
        <button
          aria-label="Refresh fonts"
          className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => {
            clickSound();
            refreshFonts();
          }}
          title="Refresh fonts"
          type="button"
        >
          <RefreshCw className="size-3" />
        </button>
      </div>
      <Credenza
        onOpenChange={(isOpen) => {
          isOpen ? dialogOpenSound() : dialogCloseSound();
          setOpen(isOpen);
        }}
        open={open}
        variant="popover"
      >
        <CredenzaTrigger asChild>
          <Button
            aria-expanded={open}
            className="w-full justify-between px-2 text-left font-normal"
            id={triggerId}
            role="combobox"
            variant="outline"
          >
            <span className="truncate">{value || "Select font..."}</span>
            <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
          </Button>
        </CredenzaTrigger>
        <CredenzaContent className="p-0" title="Font">
          <Command shouldFilter={false}>
            <CommandInput
              onValueChange={setSearch}
              placeholder="Search font..."
              value={search}
            />
            {/* Virtuoso needs a height. In a phone drawer that is the room under
                the handle, the title and the search field (8.5rem). */}
            <CommandList className="[--font-list:300px] in-data-[slot=credenza-scroll]:[--font-list:calc(var(--drawer-max)_-_8.5rem)]">
              {filteredFonts.length === 0 ? (
                <div className="p-2">
                  <p className="text-muted-foreground text-sm">
                    Font not found.
                  </p>
                  {search && (
                    <button
                      className="mt-1 w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground"
                      onClick={() => pick(search)}
                      type="button"
                    >
                      Use &quot;{search}&quot;
                    </button>
                  )}
                </div>
              ) : (
                <Virtuoso
                  itemContent={fontOption}
                  style={{ height: "var(--font-list)" }}
                  totalCount={filteredFonts.length}
                />
              )}
            </CommandList>
          </Command>
        </CredenzaContent>
      </Credenza>
    </div>
  );
}

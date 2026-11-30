import { Button } from "@repo/ui/button";
import { Command, CommandInput, CommandList } from "@repo/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@repo/ui/popover";
import { Check, ChevronsUpDown, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";
import { Virtuoso } from "react-virtuoso";
import * as sounds from "@/lib/sounds";
import { cn } from "@/lib/utils";

interface FontFamilyFieldProps {
  value: string;
  fontFamilies: string[];
  onChange: (fontFamily: string) => void;
  onRefreshFonts: () => void;
}

/** Font family picker: a searchable, virtualized list of the system fonts. */
export function FontFamilyField({
  value,
  fontFamilies,
  onChange,
  onRefreshFonts,
}: FontFamilyFieldProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const filteredFonts = useMemo(() => {
    const lower = search.toLowerCase();
    return search
      ? fontFamilies.filter((font) => font.toLowerCase().includes(lower))
      : fontFamilies;
  }, [fontFamilies, search]);

  const pick = (font: string) => {
    sounds.click();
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
        <label className="mb-1 block text-muted-foreground text-xs">
          Font Family
        </label>
        <button
          className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => {
            sounds.click();
            onRefreshFonts();
          }}
          title="Refresh fonts"
        >
          <RefreshCw className="size-3" />
        </button>
      </div>
      <Popover
        onOpenChange={(isOpen) => {
          isOpen ? sounds.dialogOpen() : sounds.dialogClose();
          setOpen(isOpen);
        }}
        open={open}
      >
        <PopoverTrigger asChild>
          <Button
            aria-expanded={open}
            className="w-full justify-between px-2 text-left font-normal"
            role="combobox"
            variant="outline"
          >
            <span className="truncate">{value || "Select font..."}</span>
            <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="p-0">
          <Command shouldFilter={false}>
            <CommandInput
              onValueChange={setSearch}
              placeholder="Search font..."
              value={search}
            />
            <CommandList>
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
                  style={{ height: "300px" }}
                  totalCount={filteredFonts.length}
                />
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}

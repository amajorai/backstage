import { Button } from "@repo/ui/button";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@repo/ui/command";
import {
  Credenza,
  CredenzaContent,
  CredenzaTrigger,
} from "@repo/ui/credenza";
import { ChevronsUpDown } from "lucide-react";
import { useMemo, useState } from "react";
import { SettingRow } from "@/components/settings/setting-row";
import { useComputerTimeZone } from "@/hooks/use-time-zone";
import { click, dialogClose, dialogOpen } from "@/lib/sounds";
import {
  AUTO_TIME_ZONE,
  findTimeZones,
  listTimeZones,
  pickedTimeZone,
  timeZoneLabel,
} from "@/lib/time-zone";
import { useAppSettingsStore } from "@/stores/use-app-settings-store";

interface ZoneListProps {
  autoLabel: string;
  computerZone: string;
  onPick: (setting: string) => void;
  picked: string | null;
}

/** The searchable list. It is made when the picker opens, not with the page. */
function ZoneList({ autoLabel, computerZone, onPick, picked }: ZoneListProps) {
  const [search, setSearch] = useState("");
  const zones = useMemo(
    () => listTimeZones(picked ? [computerZone, picked] : [computerZone]),
    [computerZone, picked]
  );
  const found = useMemo(() => findTimeZones(zones, search), [zones, search]);
  const searching = search.trim() !== "";

  return (
    <Command shouldFilter={false}>
      <CommandInput
        onValueChange={setSearch}
        placeholder="Search a city or GMT+8"
        value={search}
      />
      <CommandList>
        {searching && found.length === 0 ? (
          <p className="p-4 text-center text-muted-foreground text-sm">
            No time zone found.
          </p>
        ) : (
          <CommandGroup>
            {!searching && (
              <CommandItem
                data-checked={picked === null}
                onSelect={() => onPick(AUTO_TIME_ZONE)}
                value={AUTO_TIME_ZONE}
              >
                <span className="truncate">{autoLabel}</span>
              </CommandItem>
            )}
            {found.map(({ zone, label, offset }) => (
              <CommandItem
                data-checked={picked === zone}
                key={zone}
                onSelect={() => onPick(zone)}
                value={zone}
              >
                <span className="truncate">{label}</span>
                <span className="shrink-0 text-muted-foreground text-xs">
                  {offset}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

/** Settings → General → Time zone. */
export function TimeZoneSetting() {
  const setting = useAppSettingsStore((s) => s.timeZone);
  const setTimeZone = useAppSettingsStore((s) => s.setTimeZone);
  const computerZone = useComputerTimeZone();
  const [open, setOpen] = useState(false);
  const picked = pickedTimeZone(setting);
  const autoLabel = `Auto (${timeZoneLabel(computerZone)})`;

  return (
    <SettingRow
      description="Dates and times in the app use this zone. Auto follows your computer."
      title="Time zone"
    >
      <Credenza
        onOpenChange={(isOpen) => {
          isOpen ? dialogOpen() : dialogClose();
          setOpen(isOpen);
        }}
        open={open}
        variant="popover"
      >
        <CredenzaTrigger asChild>
          <Button
            aria-label={`Time zone: ${picked ? timeZoneLabel(picked) : autoLabel}`}
            className="max-w-full font-normal"
            size="sm"
            variant="ghost"
          >
            <span className="truncate">
              {picked ? timeZoneLabel(picked) : autoLabel}
            </span>
            <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
          </Button>
        </CredenzaTrigger>
        <CredenzaContent align="end" className="w-80 p-0" title="Time zone">
          <ZoneList
            autoLabel={autoLabel}
            computerZone={computerZone}
            onPick={(next) => {
              click();
              setTimeZone(next);
              setOpen(false);
            }}
            picked={picked}
          />
        </CredenzaContent>
      </Credenza>
    </SettingRow>
  );
}

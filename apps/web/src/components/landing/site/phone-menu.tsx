"use client";

import { Drawer, DrawerContent, DrawerTitle } from "@repo/ui/drawer";
import { ROW } from "@repo/ui/dropdrawer-context";
import { click as playClick } from "@/lib/sounds";

/**
 * The section links on a phone, in a drawer from the bottom. It looks and
 * works like a phone DropDrawer, without the dropdown a wide window gets, and
 * the nav loads it on demand (chrome.tsx).
 */
export function PhoneMenu({
  links,
  onOpenChange,
  open,
}: {
  links: readonly (readonly [href: string, label: string])[];
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  return (
    <Drawer onOpenChange={onOpenChange} open={open}>
      <DrawerContent
        className="max-w-none sm:max-w-none"
        data-slot="dropdrawer-content"
      >
        <DrawerTitle className="sr-only">Menu</DrawerTitle>
        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pt-2 pb-1"
          data-slot="dropdrawer-body"
        >
          <div
            className="fade-in-0 slide-in-from-left-4 flex animate-in flex-col gap-0.5 duration-200"
            role="menu"
          >
            {links.map(([href, label]) => (
              <a
                className={ROW}
                data-slot="dropdown-menu-item"
                data-variant="default"
                href={href}
                key={href}
                onClick={(event) => {
                  playClick();
                  // On iOS the drawer holds the page still while it is open
                  // and puts the scroll back as it closes, which would undo
                  // the jump to a section. The jump waits for the drawer to
                  // let go of the page.
                  event.preventDefault();
                  window.setTimeout(() => window.location.assign(href), 120);
                  onOpenChange(false);
                }}
                role="menuitem"
              >
                {label}
              </a>
            ))}
          </div>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

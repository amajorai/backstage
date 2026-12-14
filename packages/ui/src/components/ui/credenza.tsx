"use client";

import type * as React from "react";
import {
  cloneElement,
  createContext,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useContext,
} from "react";
import { useIsMobile } from "../../hooks/use-mobile";
import { cn } from "../../lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";
import { Button } from "./button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./dialog";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "./drawer";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

/**
 * Credenza: one overlay API that keeps its desktop form on an iPad or a
 * computer and turns into a bottom drawer on a phone (below 768px).
 *
 * - `variant="dialog"` (the default) is a centred dialog.
 * - `variant="alert"` is a confirm dialog: it does not close on an outside
 *   click, and its buttons are CredenzaAction and CredenzaCancel.
 * - `variant="popover"` is a popover anchored to its trigger.
 * - `variant="sheet"` is a side panel on the `side` edge of the window.
 *
 * On a phone every variant is the same floating bottom drawer: at most half
 * the screen tall, its handle and header pinned at the top, its footer
 * pinned at the bottom and everything between them scrolling. Every part
 * carries `data-slot="credenza-*"` (or the drawer's own slots) so an app can
 * style it in one place.
 */
type CredenzaVariant = "dialog" | "alert" | "popover" | "sheet";

const CredenzaContext = createContext<{
  isMobile: boolean;
  variant: CredenzaVariant;
  side: "left" | "right";
}>({ isMobile: false, variant: "dialog", side: "right" });

function useCredenza() {
  return useContext(CredenzaContext);
}

interface CredenzaProps {
  open?: boolean;
  defaultOpen?: boolean;
  /**
   * Called when the overlay opens or closes. On a wide window `details`
   * carries the event that closed it (an outside click, Escape).
   */
  onOpenChange?: (open: boolean, details?: { event?: Event }) => void;
  /** Which desktop overlay this is; see the component notes. */
  variant?: CredenzaVariant;
  /** The edge a `sheet` slides in from on a wide window. */
  side?: "left" | "right";
  /** Whether a desktop `popover` traps focus and blocks the page. */
  modal?: boolean;
  children?: ReactNode;
}

function Credenza({
  open,
  defaultOpen,
  onOpenChange,
  variant = "dialog",
  side = "right",
  modal,
  children,
}: CredenzaProps) {
  const isMobile = useIsMobile();
  const change = onOpenChange
    ? (next: boolean, details?: unknown) =>
        onOpenChange(next, details as { event?: Event } | undefined)
    : undefined;
  let root: ReactNode;
  if (isMobile || variant === "sheet") {
    root = (
      <Drawer
        defaultOpen={defaultOpen}
        direction={isMobile ? "bottom" : side}
        onOpenChange={change}
        open={open}
      >
        {children}
      </Drawer>
    );
  } else if (variant === "alert") {
    root = (
      <AlertDialog defaultOpen={defaultOpen} onOpenChange={change} open={open}>
        {children}
      </AlertDialog>
    );
  } else if (variant === "popover") {
    root = (
      <Popover
        defaultOpen={defaultOpen}
        modal={modal}
        onOpenChange={change}
        open={open}
      >
        {children}
      </Popover>
    );
  } else {
    root = (
      <Dialog defaultOpen={defaultOpen} onOpenChange={change} open={open}>
        {children}
      </Dialog>
    );
  }
  return (
    <CredenzaContext.Provider value={{ isMobile, variant, side }}>
      {root}
    </CredenzaContext.Provider>
  );
}

interface CredenzaTriggerProps
  extends Omit<React.ComponentProps<"button">, "children"> {
  /** Use the single child element as the trigger. */
  asChild?: boolean;
  /** The element to use as the trigger. */
  render?: ReactElement;
  children?: ReactNode;
}

/**
 * The element a trigger or close button renders as: `render`, the child
 * with `asChild`, else nothing (the part renders its own button).
 */
function slotElement(
  render: ReactElement | undefined,
  asChild: boolean | undefined,
  children: ReactNode
): ReactElement | undefined {
  if (render) {
    return children === undefined
      ? render
      : cloneElement(render, undefined, children);
  }
  if (asChild && isValidElement(children)) {
    return children;
  }
  return undefined;
}

/** Opens the Credenza. */
function CredenzaTrigger({
  asChild,
  render,
  children,
  ...props
}: CredenzaTriggerProps) {
  const { isMobile, variant } = useCredenza();
  const element = slotElement(render, asChild, children);
  if (isMobile || variant === "sheet") {
    return element ? (
      <DrawerTrigger asChild data-slot="credenza-trigger" {...props}>
        {element}
      </DrawerTrigger>
    ) : (
      <DrawerTrigger data-slot="credenza-trigger" {...props}>
        {children}
      </DrawerTrigger>
    );
  }
  const Trigger =
    variant === "alert"
      ? AlertDialogTrigger
      : variant === "popover"
        ? PopoverTrigger
        : DialogTrigger;
  return (
    <Trigger data-slot="credenza-trigger" render={element} {...props}>
      {element ? undefined : children}
    </Trigger>
  );
}

/** Closes the Credenza. */
function CredenzaClose({
  asChild,
  render,
  children,
  ...props
}: CredenzaTriggerProps) {
  const { isMobile, variant } = useCredenza();
  const element = slotElement(render, asChild, children);
  if (isMobile || variant === "sheet") {
    return element ? (
      <DrawerClose asChild data-slot="credenza-close" {...props}>
        {element}
      </DrawerClose>
    ) : (
      <DrawerClose data-slot="credenza-close" {...props}>
        {children}
      </DrawerClose>
    );
  }
  if (variant === "alert") {
    return (
      <AlertDialogCancel data-slot="credenza-close" render={element} {...props}>
        {element ? undefined : children}
      </AlertDialogCancel>
    );
  }
  return (
    <DialogClose data-slot="credenza-close" render={element} {...props}>
      {element ? undefined : children}
    </DialogClose>
  );
}

// The drawer a dialog becomes on a phone: its content scrolls between the
// handle and the drawer's bottom edge, with the header held at the top and
// the footer (the action buttons) at the bottom of that scroll area, so the
// title and buttons stay in view however long the body is. The side padding
// lines the body up with the header and footer text.
const PHONE_SCROLL =
  "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 pb-2 **:data-[slot=drawer-footer]:sticky **:data-[slot=drawer-footer]:bottom-0 **:data-[slot=drawer-header]:sticky **:data-[slot=drawer-header]:top-0 **:data-[slot=drawer-footer]:z-10 **:data-[slot=drawer-header]:z-10 **:data-[slot=drawer-footer]:-mx-4 **:data-[slot=drawer-header]:-mx-4 **:data-[slot=drawer-footer]:bg-popover **:data-[slot=drawer-header]:bg-popover";

type ContentProps = Omit<React.ComponentProps<"div">, "title"> & {
  /** Classes for the desktop dialog, popover or sheet. */
  className?: string;
  /** Classes for the phone drawer only. */
  drawerClassName?: string;
  /** The dialog's close button in the corner (desktop dialogs only). */
  showCloseButton?: boolean;
  /** AlertDialog size (desktop alerts only). */
  size?: "default" | "sm";
  /**
   * A popover has no header of its own; this names it. On a phone it is
   * the drawer's pinned title, on a wide window it is only read out.
   */
  title?: ReactNode;
  /** Where focus goes when a desktop dialog closes. */
  finalFocus?: React.ComponentProps<typeof DialogContent>["finalFocus"];
  /** Popover placement (desktop popovers only). */
  align?: "start" | "center" | "end";
  alignOffset?: number;
  side?: "top" | "right" | "bottom" | "left";
  sideOffset?: number;
};

function CredenzaContent({
  className,
  drawerClassName,
  children,
  showCloseButton = true,
  size,
  title,
  finalFocus,
  align,
  alignOffset,
  side,
  sideOffset,
  ...props
}: ContentProps) {
  const { isMobile, variant } = useCredenza();

  if (isMobile) {
    // The desktop `className` (a width such as `sm:max-w-2xl`, a fixed
    // height) is written for the dialog; the phone drawer spans the window
    // with the same gap on both sides and takes `drawerClassName` instead.
    // A sheet keeps its classes: they lay out its own scrolling body.
    return (
      <DrawerContent
        className={cn(
          "max-w-none sm:max-w-none",
          variant === "sheet" && cn(className, "h-[50dvh]"),
          drawerClassName
        )}
        data-credenza=""
        data-credenza-variant={variant}
        {...props}
      >
        {variant === "sheet" ? (
          children
        ) : (
          <div
            className={PHONE_SCROLL}
            data-slot="credenza-scroll"
            // Sliders, colour fields and lists in the body take the drag;
            // the handle and the header above still pull the drawer down.
            data-vaul-no-drag=""
          >
            {title === undefined ? null : (
              <DrawerHeader className="pb-2">
                <DrawerTitle>{title}</DrawerTitle>
              </DrawerHeader>
            )}
            {children}
          </div>
        )}
      </DrawerContent>
    );
  }

  if (variant === "sheet") {
    return (
      <DrawerContent
        className={className}
        data-credenza=""
        data-credenza-variant={variant}
        {...props}
      >
        {children}
      </DrawerContent>
    );
  }

  if (variant === "alert") {
    return (
      <AlertDialogContent
        className={className}
        data-credenza=""
        size={size}
        {...props}
      >
        {children}
      </AlertDialogContent>
    );
  }

  if (variant === "popover") {
    return (
      <PopoverContent
        align={align}
        alignOffset={alignOffset}
        aria-label={typeof title === "string" ? title : undefined}
        className={className}
        data-credenza=""
        side={side}
        sideOffset={sideOffset}
        {...props}
      >
        {children}
      </PopoverContent>
    );
  }

  return (
    <DialogContent
      className={className}
      data-credenza=""
      finalFocus={finalFocus}
      showCloseButton={showCloseButton}
      {...props}
    >
      {children}
    </DialogContent>
  );
}

function CredenzaHeader({ className, ...props }: React.ComponentProps<"div">) {
  const { isMobile, variant } = useCredenza();
  if (isMobile || variant === "sheet") {
    return <DrawerHeader className={className} {...props} />;
  }
  const Header = variant === "alert" ? AlertDialogHeader : DialogHeader;
  return <Header className={className} {...props} />;
}

function CredenzaTitle({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  const { isMobile, variant } = useCredenza();
  if (isMobile || variant === "sheet") {
    return <DrawerTitle className={className}>{children}</DrawerTitle>;
  }
  const Title = variant === "alert" ? AlertDialogTitle : DialogTitle;
  return <Title className={className}>{children}</Title>;
}

function CredenzaDescription({
  className,
  children,
  title,
}: {
  className?: string;
  children?: ReactNode;
  title?: string;
}) {
  const { isMobile, variant } = useCredenza();
  if (isMobile || variant === "sheet") {
    return (
      <DrawerDescription className={className} title={title}>
        {children}
      </DrawerDescription>
    );
  }
  const Description =
    variant === "alert" ? AlertDialogDescription : DialogDescription;
  return (
    <Description className={className} title={title}>
      {children}
    </Description>
  );
}

/**
 * The part between header and footer. On a phone the drawer's scroll area
 * already scrolls it, between the pinned header and footer.
 */
function CredenzaBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div className={cn(className)} data-slot="credenza-body" {...props} />
  );
}

function CredenzaFooter({
  className,
  showCloseButton,
  ...props
}: React.ComponentProps<"div"> & { showCloseButton?: boolean }) {
  const { isMobile, variant } = useCredenza();
  if (isMobile || variant === "sheet") {
    return <DrawerFooter className={className} {...props} />;
  }
  if (variant === "alert") {
    return <AlertDialogFooter className={className} {...props} />;
  }
  return (
    <DialogFooter
      className={className}
      showCloseButton={showCloseButton}
      {...props}
    />
  );
}

/** The confirming button of an alert. It does not close by itself. */
function CredenzaAction(props: React.ComponentProps<typeof Button>) {
  const { isMobile, variant } = useCredenza();
  if (!isMobile && variant === "alert") {
    return <AlertDialogAction {...props} />;
  }
  return <Button data-slot="credenza-action" {...props} />;
}

/** The button that backs out of an alert, closing it. */
function CredenzaCancel({
  variant = "outline",
  size = "default",
  ...props
}: Omit<React.ComponentProps<typeof Button>, "render">) {
  const { isMobile, variant: kind } = useCredenza();
  if (!isMobile && kind === "alert") {
    return (
      <AlertDialogCancel
        size={size}
        variant={variant}
        {...(props as React.ComponentProps<typeof AlertDialogCancel>)}
      />
    );
  }
  if (!isMobile && kind === "dialog") {
    return (
      <DialogClose
        data-slot="credenza-cancel"
        render={<Button size={size} variant={variant} {...props} />}
      />
    );
  }
  return (
    <DrawerClose asChild>
      <Button
        data-slot="credenza-cancel"
        size={size}
        variant={variant}
        {...props}
      />
    </DrawerClose>
  );
}

export {
  Credenza,
  CredenzaAction,
  CredenzaBody,
  CredenzaCancel,
  CredenzaClose,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
  CredenzaTrigger,
  useCredenza,
};

import type * as React from "react";
import {
  cloneElement,
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
} from "react";
import { useIsMobile } from "../../hooks/use-mobile";
import { cn } from "../../lib/utils";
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

/**
 * Credenza: one modal API that is a centred dialog on a wide window and a
 * bottom sheet on a narrow one. Every part carries `data-slot="credenza-*"`
 * so an app can style its sheets in one place (the desktop app does this in
 * islands.css).
 */
const CredenzaContext = createContext({ isMobile: false });

function useCredenza() {
  return useContext(CredenzaContext);
}

interface CredenzaProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}

function Credenza({ open, onOpenChange, children }: CredenzaProps) {
  const isMobile = useIsMobile();
  const Root = isMobile ? Drawer : Dialog;
  return (
    <CredenzaContext.Provider value={{ isMobile }}>
      <Root onOpenChange={onOpenChange} open={open}>
        {children}
      </Root>
    </CredenzaContext.Provider>
  );
}

/** Opens the Credenza. `render` is the element to use as the trigger. */
function CredenzaTrigger({
  render,
  children,
}: {
  render?: ReactElement;
  children?: ReactNode;
}) {
  const { isMobile } = useCredenza();
  if (isMobile) {
    return render ? (
      <DrawerTrigger asChild>{withChildren(render, children)}</DrawerTrigger>
    ) : (
      <DrawerTrigger>{children}</DrawerTrigger>
    );
  }
  return (
    <DialogTrigger data-slot="credenza-trigger" render={render}>
      {children}
    </DialogTrigger>
  );
}

/** Closes the Credenza. `render` is the element to use as the button. */
function CredenzaClose({
  render,
  children,
}: {
  render?: ReactElement;
  children?: ReactNode;
}) {
  const { isMobile } = useCredenza();
  if (isMobile) {
    return render ? (
      <DrawerClose asChild>{withChildren(render, children)}</DrawerClose>
    ) : (
      <DrawerClose>{children}</DrawerClose>
    );
  }
  return (
    <DialogClose data-slot="credenza-close" render={render}>
      {children}
    </DialogClose>
  );
}

function withChildren(element: ReactElement, children: ReactNode) {
  return children === undefined
    ? element
    : cloneElement(element, undefined, children);
}

function CredenzaContent({
  className,
  children,
  showCloseButton = true,
}: {
  className?: string;
  children?: ReactNode;
  showCloseButton?: boolean;
}) {
  const { isMobile } = useCredenza();
  if (isMobile) {
    // `className` is mostly written for the dialog, such as a wider
    // `sm:max-w-2xl`. The bottom sheet below md spans the window with the same
    // gap on both sides, so a width cap from the dialog must not reach it
    // (between 640 and 767px it would leave a gap on the right).
    return (
      <DrawerContent
        className={cn(className, "max-w-none sm:max-w-none")}
        data-credenza=""
      >
        {children}
      </DrawerContent>
    );
  }
  return (
    <DialogContent
      className={className}
      data-credenza=""
      showCloseButton={showCloseButton}
    >
      {children}
    </DialogContent>
  );
}

function CredenzaHeader({ className, ...props }: React.ComponentProps<"div">) {
  const { isMobile } = useCredenza();
  const Header = isMobile ? DrawerHeader : DialogHeader;
  return <Header className={className} {...props} />;
}

function CredenzaTitle({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  const { isMobile } = useCredenza();
  const Title = isMobile ? DrawerTitle : DialogTitle;
  return <Title className={className}>{children}</Title>;
}

function CredenzaDescription({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  const { isMobile } = useCredenza();
  const Description = isMobile ? DrawerDescription : DialogDescription;
  return <Description className={className}>{children}</Description>;
}

/**
 * The part between header and footer. On a phone it gets the sheet's side
 * padding and scrolls on its own, so a tall body never pushes the footer
 * buttons out of the drawer.
 */
function CredenzaBody({ className, ...props }: React.ComponentProps<"div">) {
  const { isMobile } = useCredenza();
  return (
    <div
      className={cn(
        isMobile && "min-h-0 overflow-y-auto overscroll-contain px-4",
        className
      )}
      data-slot="credenza-body"
      {...props}
    />
  );
}

function CredenzaFooter({ className, ...props }: React.ComponentProps<"div">) {
  const { isMobile } = useCredenza();
  const Footer = isMobile ? DrawerFooter : DialogFooter;
  return <Footer className={className} {...props} />;
}

export {
  Credenza,
  CredenzaBody,
  CredenzaClose,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
  CredenzaTrigger,
  useCredenza,
};

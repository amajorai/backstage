"use client";

import type * as React from "react";
import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog";
import { Button } from "./button";
import { useCredenza } from "./credenza-context";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./dialog";
import {
  DrawerClose,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "./drawer";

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
  return <div className={cn(className)} data-slot="credenza-body" {...props} />;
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
  CredenzaAction,
  CredenzaBody,
  CredenzaCancel,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
};

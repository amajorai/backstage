"use client";

import { CheckIcon } from "lucide-react";
import * as React from "react";
import { cn } from "../../lib/utils";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "./dropdown-menu";
import { RadioContext, ROW, useDropDrawer } from "./dropdrawer-context";

type ItemProps = React.ComponentProps<typeof DropdownMenuItem>;

/**
 * A menu item. `onClick` runs on a click or tap; the menu then closes
 * unless `closeOnClick` is false.
 */
function DropDrawerItem({
  className,
  inset,
  variant = "default",
  disabled,
  onClick,
  closeOnClick = true,
  render,
  children,
  ...props
}: ItemProps) {
  const { isMobile, setOpen } = useDropDrawer();
  if (!isMobile) {
    return (
      <DropdownMenuItem
        className={className}
        closeOnClick={closeOnClick}
        disabled={disabled}
        inset={inset}
        onClick={onClick}
        render={render}
        variant={variant}
        {...props}
      >
        {children}
      </DropdownMenuItem>
    );
  }

  const select = (event: React.MouseEvent<HTMLElement>) => {
    if (disabled) {
      event.preventDefault();
      return;
    }
    (onClick as ((e: React.MouseEvent<HTMLElement>) => void) | undefined)?.(
      event
    );
    if (closeOnClick) {
      setOpen(false);
    }
  };
  // Base UI's own item options mean nothing on a plain row.
  const { label: _label, nativeButton: _native, ...native } = props;
  const rowProps = {
    ...(native as React.HTMLAttributes<HTMLElement>),
    "aria-disabled": disabled || undefined,
    className: cn(ROW, typeof className === "string" ? className : undefined),
    "data-inset": inset || undefined,
    "data-slot": "dropdown-menu-item",
    "data-variant": variant,
    onClick: select,
    role: "menuitem",
  };
  if (React.isValidElement(render)) {
    // A link item (`render={<a href=... />}`) stays a link.
    return React.cloneElement(
      render as React.ReactElement<Record<string, unknown>>,
      rowProps,
      children
    );
  }
  return (
    <button disabled={disabled} type="button" {...rowProps}>
      {children}
    </button>
  );
}

function DropDrawerCheckboxItem({
  className,
  checked,
  onCheckedChange,
  disabled,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuCheckboxItem>) {
  const { isMobile } = useDropDrawer();
  if (!isMobile) {
    return (
      <DropdownMenuCheckboxItem
        checked={checked}
        className={className}
        disabled={disabled}
        inset={inset}
        onCheckedChange={onCheckedChange}
        {...props}
      >
        {children}
      </DropdownMenuCheckboxItem>
    );
  }
  return (
    <button
      aria-checked={!!checked}
      className={cn(ROW, "pr-10", typeof className === "string" && className)}
      data-inset={inset || undefined}
      data-slot="dropdown-menu-checkbox-item"
      disabled={disabled}
      onClick={(event) =>
        onCheckedChange?.(
          !checked,
          event as unknown as Parameters<NonNullable<typeof onCheckedChange>>[1]
        )
      }
      role="menuitemcheckbox"
      type="button"
    >
      {children}
      {checked ? <CheckIcon className="absolute right-3" /> : null}
    </button>
  );
}

function DropDrawerRadioGroup({
  value,
  onValueChange,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuRadioGroup>) {
  const { isMobile } = useDropDrawer();
  if (!isMobile) {
    return (
      <DropdownMenuRadioGroup
        onValueChange={onValueChange}
        value={value}
        {...props}
      >
        {children}
      </DropdownMenuRadioGroup>
    );
  }
  return (
    <RadioContext.Provider
      value={{
        value,
        onValueChange: onValueChange as ((v: unknown) => void) | undefined,
      }}
    >
      <div className="flex flex-col gap-0.5" role="group">
        {children}
      </div>
    </RadioContext.Provider>
  );
}

function DropDrawerRadioItem({
  className,
  value,
  disabled,
  inset,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuRadioItem>) {
  const { isMobile } = useDropDrawer();
  const radio = React.useContext(RadioContext);
  if (!isMobile) {
    return (
      <DropdownMenuRadioItem
        className={className}
        disabled={disabled}
        inset={inset}
        value={value}
        {...props}
      >
        {children}
      </DropdownMenuRadioItem>
    );
  }
  const checked = radio?.value === value;
  return (
    <button
      aria-checked={checked}
      className={cn(ROW, "pr-10", typeof className === "string" && className)}
      data-inset={inset || undefined}
      data-slot="dropdown-menu-radio-item"
      disabled={disabled}
      onClick={() => radio?.onValueChange?.(value)}
      role="menuitemradio"
      type="button"
    >
      {children}
      {checked ? <CheckIcon className="absolute right-3" /> : null}
    </button>
  );
}

function DropDrawerLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof DropdownMenuLabel>) {
  const { isMobile } = useDropDrawer();
  if (!isMobile) {
    return <DropdownMenuLabel className={className} inset={inset} {...props} />;
  }
  const { children } = props;
  return (
    <div
      className={cn(
        "px-3 pt-3 pb-1 font-medium text-muted-foreground text-xs data-inset:pl-10",
        typeof className === "string" && className
      )}
      data-inset={inset || undefined}
      data-slot="dropdown-menu-label"
    >
      {children}
    </div>
  );
}

function DropDrawerSeparator({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuSeparator>) {
  const { isMobile } = useDropDrawer();
  if (!isMobile) {
    return <DropdownMenuSeparator className={className} {...props} />;
  }
  return (
    <div
      aria-hidden
      className="mx-3 my-1 h-px shrink-0 bg-border/60"
      data-slot="dropdown-menu-separator"
    />
  );
}

function DropDrawerGroup({
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuGroup>) {
  const { isMobile } = useDropDrawer();
  if (!isMobile) {
    return <DropdownMenuGroup {...props}>{children}</DropdownMenuGroup>;
  }
  return (
    <div className="flex flex-col gap-0.5" role="group">
      {children}
    </div>
  );
}

export {
  DropDrawerCheckboxItem,
  DropDrawerGroup,
  DropDrawerItem,
  DropDrawerLabel,
  DropDrawerRadioGroup,
  DropDrawerRadioItem,
  DropDrawerSeparator,
};

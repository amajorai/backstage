"use client";

import { Button } from "@repo/ui/button";
import {
  Credenza,
  CredenzaContent,
  CredenzaTrigger,
} from "@repo/ui/credenza";
import {
  Direction as DirectionPrimitive,
  Slot as SlotPrimitive,
} from "radix-ui";
import {
  type ComponentProps,
  type ComponentRef,
  type CSSProperties,
  useMemo,
  useState,
} from "react";
import {
  type ColorFormat,
  hexToRgb,
  rgbToHex,
  rgbToHsv,
} from "@/components/ui/color-picker/color-convert";
import {
  ColorPickerContext,
  type ColorPickerContextValue,
  type ColorPickerState,
  createColorPickerStore,
  useColorPickerContext,
} from "@/components/ui/color-picker/store";
import type { Direction, DivProps } from "@/components/ui/primitive-props";
import { VisuallyHiddenInput } from "@/components/visually-hidden-input";
import { useAsRef } from "@/hooks/use-as-ref";
import { useExternalStoreSelector } from "@/hooks/use-external-store";
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect";
import { useLazyRef } from "@/hooks/use-lazy-ref";
import { useComposedRefs } from "@/lib/compose-refs";
import { cn } from "@/lib/utils";

type RootElement = ComponentRef<"div">;

interface ColorPickerProps
  extends Omit<DivProps, "onValueChange">,
    Pick<ComponentProps<typeof Credenza>, "defaultOpen" | "open" | "modal"> {
  onOpenChange?: (open: boolean) => void;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  dir?: Direction;
  format?: ColorFormat;
  defaultFormat?: ColorFormat;
  onFormatChange?: (format: ColorFormat) => void;
  name?: string;
  asChild?: boolean;
  disabled?: boolean;
  inline?: boolean;
  readOnly?: boolean;
  required?: boolean;
}

const selectHex = (state: ColorPickerState) => rgbToHex(state.color);
const selectOpen = (state: ColorPickerState) => state.open;

function ColorPicker(props: ColorPickerProps) {
  const {
    value: valueProp,
    defaultValue = "#000000",
    onValueChange,
    format: formatProp,
    defaultFormat = "hex",
    onFormatChange,
    defaultOpen,
    open: openProp,
    onOpenChange,
    dir: dirProp,
    name,
    ref,
    asChild,
    disabled,
    inline,
    modal,
    readOnly,
    required,
    ...rootProps
  } = props;

  const callbacksRef = useAsRef({
    onValueChange,
    onOpenChange,
    onFormatChange,
  });
  const store = useLazyRef(() => {
    const color = hexToRgb(valueProp ?? defaultValue);
    return createColorPickerStore(
      {
        color,
        hsv: rgbToHsv(color),
        open: openProp ?? defaultOpen ?? false,
        format: formatProp ?? defaultFormat,
      },
      () => callbacksRef.current
    );
  }).current;

  const dir = DirectionPrimitive.useDirection(dirProp);

  const [formTrigger, setFormTrigger] = useState<RootElement | null>(null);
  const composedRef = useComposedRefs(ref, (node) => setFormTrigger(node));
  const isFormControl = formTrigger ? !!formTrigger.closest("form") : true;

  useIsomorphicLayoutEffect(() => {
    if (valueProp !== undefined) {
      const currentState = store.getState();
      const color = hexToRgb(valueProp, currentState.color.a);
      // Always silent-sync: prop updates never fire onValueChange (only user interaction does)
      currentState.color = color;
      currentState.hsv = rgbToHsv(color);
      store.notify();
    }
  }, [valueProp]);

  useIsomorphicLayoutEffect(() => {
    if (openProp !== undefined) {
      store.setState("open", openProp);
    }
  }, [openProp]);

  const contextValue = useMemo<ColorPickerContextValue>(
    () => ({ store, dir, disabled, inline, readOnly, required }),
    [store, dir, disabled, inline, readOnly, required]
  );

  const value = useExternalStoreSelector(store, selectHex);
  const open = useExternalStoreSelector(store, selectOpen);

  const RootPrimitive = asChild ? SlotPrimitive.Slot : "div";
  const root = <RootPrimitive {...rootProps} ref={composedRef} />;
  const hiddenInput = isFormControl && (
    <VisuallyHiddenInput
      control={formTrigger}
      disabled={disabled}
      name={name}
      readOnly={readOnly}
      required={required}
      type="hidden"
      value={value}
    />
  );

  return (
    <ColorPickerContext.Provider value={contextValue}>
      {inline ? (
        <>
          {root}
          {hiddenInput}
        </>
      ) : (
        <Credenza
          defaultOpen={defaultOpen}
          modal={modal}
          onOpenChange={(next: boolean) => store.setState("open", next)}
          open={open}
          variant="popover"
        >
          {root}
          {hiddenInput}
        </Credenza>
      )}
    </ColorPickerContext.Provider>
  );
}

function ColorPickerTrigger(
  props: Omit<ComponentProps<typeof CredenzaTrigger>, "render"> &
    Pick<ComponentProps<typeof Button>, "variant" | "size">
) {
  const {
    asChild,
    disabled,
    className,
    style,
    variant = "muted",
    size,
    ...triggerProps
  } = props;

  const context = useColorPickerContext("ColorPickerTrigger");
  const TriggerPrimitive = asChild ? SlotPrimitive.Slot : Button;

  return (
    <CredenzaTrigger
      disabled={disabled || context.disabled}
      render={
        <TriggerPrimitive
          className={className as string | undefined}
          data-slot="color-picker-trigger"
          size={size}
          style={style as CSSProperties | undefined}
          variant={variant}
          {...triggerProps}
        />
      }
    />
  );
}

const CONTENT_CLASS = "flex w-[340px] flex-col gap-4 p-4";

function ColorPickerContent(
  props: ComponentProps<typeof CredenzaContent> & { asChild?: boolean }
) {
  const {
    asChild,
    className,
    children,
    style,
    title = "Color",
    drawerClassName,
    ...popoverContentProps
  } = props;

  const context = useColorPickerContext("ColorPickerContent");

  if (context.inline) {
    const ContentPrimitive = asChild ? SlotPrimitive.Slot : "div";

    return (
      <ContentPrimitive
        data-slot="color-picker-content"
        {...popoverContentProps}
        className={cn(CONTENT_CLASS, className)}
        style={style as CSSProperties | undefined}
      >
        {children}
      </ContentPrimitive>
    );
  }

  return (
    <CredenzaContent
      data-slot="color-picker-content"
      {...popoverContentProps}
      className={cn(CONTENT_CLASS, className)}
      drawerClassName={drawerClassName}
      title={title}
    >
      {/* The phone drawer is as wide as the window, not 340px. */}
      <div className="flex flex-col gap-4 not-in-drawer:contents">{children}</div>
    </CredenzaContent>
  );
}

export {
  ColorPicker,
  ColorPickerContent,
  type ColorPickerProps,
  ColorPickerTrigger,
};

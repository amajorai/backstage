"use client";

import { Slot } from "@radix-ui/react-slot";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
} from "lucide-react";
import {
  type ComponentProps,
  type ComponentRef,
  createContext,
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useContext,
  useId,
  useMemo,
  useRef,
} from "react";
import {
  nextSliderValue,
  type Orientation,
  pointerToPercent,
} from "@/components/ui/compare-slider/slider-math";
import { useAsRef } from "@/hooks/use-as-ref";
import {
  type ExternalStore,
  useCreateExternalStore,
  useExternalStoreSelector,
} from "@/hooks/use-external-store";
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect";
import { useComposedRefs } from "@/lib/compose-refs";
import { cn } from "@/lib/utils";
import { clamp } from "@/studio/lib/math";

const ROOT_NAME = "CompareSlider";

type Interaction = "hover" | "drag";

interface DivProps extends ComponentProps<"div"> {
  asChild?: boolean;
}

type RootElement = ComponentRef<typeof CompareSlider>;

interface SliderState {
  value: number;
}

interface CompareSliderContextValue {
  store: ExternalStore<SliderState>;
  interaction: Interaction;
  orientation: Orientation;
}

const CompareSliderContext = createContext<CompareSliderContextValue | null>(
  null
);

function useCompareSliderContext(consumerName: string) {
  const context = useContext(CompareSliderContext);
  if (!context) {
    throw new Error(`\`${consumerName}\` must be used within \`${ROOT_NAME}\``);
  }
  return context;
}

const selectValue = (state: SliderState) => state.value;

/** The context plus the current slider value (0 to 100). */
function useSliderValue(consumerName: string) {
  const context = useCompareSliderContext(consumerName);
  const value = useExternalStoreSelector(context.store, selectValue);
  return { ...context, value };
}

interface CompareSliderProps extends DivProps {
  value?: number;
  defaultValue?: number;
  onValueChange?: (value: number) => void;
  step?: number;
  interaction?: Interaction;
  orientation?: Orientation;
}

function CompareSlider(props: CompareSliderProps) {
  const {
    value: valueProp,
    defaultValue = 50,
    onValueChange,
    step = 1,
    interaction = "drag",
    orientation = "horizontal",
    className,
    children,
    ref,
    onPointerMove: onPointerMoveProp,
    onPointerUp: onPointerUpProp,
    onPointerDown: onPointerDownProp,
    onKeyDown: onKeyDownProp,
    asChild,
    ...rootProps
  } = props;

  const onValueChangeRef = useAsRef(onValueChange);
  const store = useCreateExternalStore<SliderState>(
    () => ({ value: clamp(valueProp ?? defaultValue, 0, 100) }),
    (key, value) => {
      if (key === "value") {
        onValueChangeRef.current?.(value);
      }
    }
  );

  const rootRef = useRef<RootElement | null>(null);
  const composedRef = useComposedRefs(ref, rootRef);
  const isDraggingRef = useRef(false);

  const propsRef = useAsRef({
    onPointerMove: onPointerMoveProp,
    onPointerUp: onPointerUpProp,
    onPointerDown: onPointerDownProp,
    onKeyDown: onKeyDownProp,
    interaction,
    orientation,
    step,
  });

  const value = useExternalStoreSelector(store, selectValue);

  useIsomorphicLayoutEffect(() => {
    if (valueProp !== undefined) {
      store.setState("value", clamp(valueProp, 0, 100));
    }
  }, [valueProp]);

  const onPointerMove = useCallback(
    (event: PointerEvent<RootElement>) => {
      if (!isDraggingRef.current && propsRef.current.interaction === "drag") {
        return;
      }
      if (!rootRef.current) {
        return;
      }

      propsRef.current.onPointerMove?.(event);
      if (event.defaultPrevented) {
        return;
      }

      store.setState(
        "value",
        pointerToPercent(
          event,
          rootRef.current.getBoundingClientRect(),
          propsRef.current.orientation
        )
      );
    },
    [propsRef, store]
  );

  // Pointer down starts a drag and captures the pointer; up and cancel end it.
  const onDragEdge = useCallback(
    (dragging: boolean) => (event: PointerEvent<RootElement>) => {
      if (propsRef.current.interaction !== "drag") {
        return;
      }

      const handler = dragging
        ? propsRef.current.onPointerDown
        : propsRef.current.onPointerUp;
      handler?.(event);
      if (event.defaultPrevented) {
        return;
      }

      if (dragging) {
        event.currentTarget.setPointerCapture(event.pointerId);
      } else {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      isDraggingRef.current = dragging;
    },
    [propsRef]
  );
  const onPointerDown = useMemo(() => onDragEdge(true), [onDragEdge]);
  const onPointerUp = useMemo(() => onDragEdge(false), [onDragEdge]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<RootElement>) => {
      propsRef.current.onKeyDown?.(event);
      if (event.defaultPrevented) {
        return;
      }

      const next = nextSliderValue(
        event,
        store.getState().value,
        propsRef.current.step,
        propsRef.current.orientation
      );
      if (next !== null) {
        event.preventDefault();
        store.setState("value", next);
      }
    },
    [store, propsRef]
  );

  const contextValue = useMemo<CompareSliderContextValue>(
    () => ({ store, interaction, orientation }),
    [store, interaction, orientation]
  );

  const RootPrimitive = asChild ? Slot : "div";

  return (
    <CompareSliderContext.Provider value={contextValue}>
      <RootPrimitive
        aria-orientation={orientation}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={value}
        data-orientation={orientation}
        data-slot="compare-slider"
        role="slider"
        {...rootProps}
        className={cn(
          "relative isolate touch-none select-none overflow-hidden outline-none transition-all focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
          orientation === "horizontal" ? "w-full" : "h-full",
          className
        )}
        onKeyDown={onKeyDown}
        onPointerCancel={onPointerUp}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        ref={composedRef}
        tabIndex={0}
      >
        {children}
      </RootPrimitive>
    </CompareSliderContext.Provider>
  );
}

type Side = "before" | "after";

/** CSS clip that shows one side of the divider at `value` percent. */
function sideClipPath(side: Side, value: number, orientation: Orientation) {
  const vertical = orientation === "vertical";
  if (side === "before") {
    return vertical ? `inset(${value}% 0 0 0)` : `inset(0 0 0 ${value}%)`;
  }
  const rest = 100 - value;
  return vertical ? `inset(0 0 ${rest}% 0)` : `inset(0 ${rest}% 0 0)`;
}

interface CompareSliderSideProps extends DivProps {
  label?: string;
}

/** One image layer of the comparison, clipped at the divider. */
function CompareSliderSide({
  side,
  consumerName,
  className,
  children,
  style,
  label,
  asChild,
  ref,
  ...sideProps
}: CompareSliderSideProps & { side: Side; consumerName: string }) {
  const { value, orientation } = useSliderValue(consumerName);
  const labelId = useId();
  const SidePrimitive = asChild ? Slot : "div";

  return (
    <SidePrimitive
      aria-hidden={label ? undefined : "true"}
      aria-labelledby={label ? labelId : undefined}
      data-orientation={orientation}
      data-slot={`compare-slider-${side}`}
      role="img"
      {...sideProps}
      className={cn("absolute inset-0 h-full w-full object-cover", className)}
      ref={ref}
      style={{
        clipPath: sideClipPath(side, value, orientation),
        ...style,
      }}
    >
      {children}
      {label && (
        <CompareSliderLabel id={labelId} side={side}>
          {label}
        </CompareSliderLabel>
      )}
    </SidePrimitive>
  );
}

function CompareSliderBefore(props: CompareSliderSideProps) {
  return (
    <CompareSliderSide
      consumerName="CompareSliderBefore"
      side="before"
      {...props}
    />
  );
}

function CompareSliderAfter(props: CompareSliderSideProps) {
  return (
    <CompareSliderSide
      consumerName="CompareSliderAfter"
      side="after"
      {...props}
    />
  );
}

function HandleGrip({ vertical }: { vertical: boolean }) {
  return (
    <div className="z-50 flex aspect-square size-11 shrink-0 items-center justify-center rounded-full bg-background p-2 [&_svg]:size-4 [&_svg]:select-none [&_svg]:stroke-3 [&_svg]:text-muted-foreground">
      {vertical ? (
        <div className="flex flex-col items-center">
          <ChevronUpIcon />
          <ChevronDownIcon />
        </div>
      ) : (
        <div className="flex items-center">
          <ChevronLeftIcon />
          <ChevronRightIcon />
        </div>
      )}
    </div>
  );
}

function CompareSliderHandle(props: DivProps) {
  const { className, children, style, asChild, ref, ...handleProps } = props;

  const { value, interaction, orientation } = useSliderValue(
    "CompareSliderHandle"
  );
  const isVertical = orientation === "vertical";
  const HandlePrimitive = asChild ? Slot : "div";

  return (
    <HandlePrimitive
      aria-hidden="true"
      data-orientation={orientation}
      data-slot="compare-slider-handle"
      role="presentation"
      {...handleProps}
      className={cn(
        "absolute z-50 flex items-center justify-center",
        isVertical
          ? "left-0 h-10 w-full -translate-y-1/2"
          : "top-0 h-full w-10 -translate-x-1/2",
        interaction === "drag" && "cursor-grab active:cursor-grabbing",
        className
      )}
      ref={ref}
      style={{
        [isVertical ? "top" : "left"]: `${value}%`,
        ...style,
      }}
    >
      {children ?? (
        <>
          <div
            className={cn(
              "absolute bg-background",
              isVertical
                ? "top-1/2 h-1 w-full -translate-y-1/2"
                : "left-1/2 h-full w-1 -translate-x-1/2"
            )}
          />
          {interaction === "drag" && <HandleGrip vertical={isVertical} />}
        </>
      )}
    </HandlePrimitive>
  );
}

/** Label corner: before is top left; after is bottom left (vertical) or top right. */
function labelPositionClass(side: Side | undefined, orientation: Orientation) {
  if (side === "before") {
    return "top-2 left-2";
  }
  return orientation === "vertical" ? "bottom-2 left-2" : "top-2 right-2";
}

interface CompareSliderLabelProps extends DivProps {
  side?: Side;
}

function CompareSliderLabel(props: CompareSliderLabelProps) {
  const { className, children, side, asChild, ref, ...labelProps } = props;

  const { orientation } = useCompareSliderContext("CompareSliderLabel");
  const LabelPrimitive = asChild ? Slot : "div";

  return (
    <LabelPrimitive
      className={cn(
        "absolute z-20 rounded-md border border-border bg-background/80 px-3 py-1.5 font-medium text-sm backdrop-blur-sm",
        labelPositionClass(side, orientation),
        className
      )}
      data-slot="compare-slider-label"
      ref={ref}
      {...labelProps}
    >
      {children}
    </LabelPrimitive>
  );
}

export {
  CompareSlider,
  CompareSliderAfter,
  CompareSliderBefore,
  CompareSliderHandle,
  CompareSliderLabel,
  type CompareSliderProps,
};

/** What the keys do now, above the toolbar. */
export function CanvasHint({ children }: { children: string }) {
  return (
    <div className="pointer-events-none absolute bottom-[78px] left-1/2 z-[60] -translate-x-1/2 whitespace-nowrap rounded-md bg-black/72 px-3 py-1 text-white text-xs">
      {children}
    </div>
  );
}

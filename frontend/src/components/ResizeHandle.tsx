import { useCallback, useState } from "react";

/**
 * A thin vertical drag handle that resizes an adjacent panel.
 * - `side: "left"`  → panel is on the LEFT of the handle (drag right = wider).
 * - `side: "right"` → panel is on the RIGHT of the handle (drag left = wider).
 * Pointer events cover both mouse and touch. Double-click resets to default.
 */
export function ResizeHandle({
  side,
  width,
  setWidth,
  min,
  max,
  onReset,
  ariaLabel,
}: {
  side: "left" | "right";
  width: number;
  setWidth: (w: number) => void;
  min: number;
  max: number;
  onReset?: () => void;
  ariaLabel?: string;
}) {
  const [dragging, setDragging] = useState(false);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = width;
      setDragging(true);
      const move = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const raw = side === "left" ? startW + dx : startW - dx;
        setWidth(Math.max(min, Math.min(max, raw)));
      };
      const up = () => {
        setDragging(false);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [side, width, setWidth, min, max],
  );

  return (
    <>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={ariaLabel}
        aria-valuenow={Math.round(width)}
        aria-valuemin={min}
        aria-valuemax={max}
        onPointerDown={onPointerDown}
        onDoubleClick={onReset}
        title="Drag to resize · double-click to reset"
        className="group relative z-10 flex w-1.5 shrink-0 cursor-col-resize touch-none select-none items-stretch"
      >
        <span
          className={`pointer-events-none m-auto h-full w-px transition-colors ${
            dragging ? "bg-accent" : "bg-line group-hover:bg-accent/50"
          }`}
        />
      </div>
      {/* Full-viewport capture layer keeps the drag smooth over the 3D canvas / iframes. */}
      {dragging && <div className="fixed inset-0 z-50 cursor-col-resize" />}
    </>
  );
}

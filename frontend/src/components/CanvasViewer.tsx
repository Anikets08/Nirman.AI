import { useCallback, useEffect, useRef, useState } from "react";

// Pan/zoom viewer for a rendered sheet PNG (CSS-transform based).
// `highlight` is [x0,y0,x1,y1] as fractions 0..1 of the page (top-left origin) — the
// selected element's bbox. When `focusKey` changes with a highlight set, the viewer frames it.
export function CanvasViewer({
  src,
  resetKey,
  highlight,
  focusKey,
}: {
  src: string;
  resetKey: string;
  highlight?: [number, number, number, number] | null;
  focusKey?: string | null;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [t, setT] = useState({ scale: 1, x: 0, y: 0 });
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);

  // Fit the image to the viewport whenever the sheet changes.
  const fit = useCallback(() => {
    const wrap = wrapRef.current;
    const img = imgRef.current;
    if (!wrap || !img || !img.naturalWidth) return;
    const pad = 32;
    const sx = (wrap.clientWidth - pad) / img.naturalWidth;
    const sy = (wrap.clientHeight - pad) / img.naturalHeight;
    const scale = Math.min(sx, sy);
    setT({
      scale,
      x: (wrap.clientWidth - img.naturalWidth * scale) / 2,
      y: (wrap.clientHeight - img.naturalHeight * scale) / 2,
    });
  }, []);

  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    const onload = () => {
      setNat({ w: img.naturalWidth, h: img.naturalHeight });
      fit();
    };
    if (img.complete && img.naturalWidth) onload();
    else img.onload = onload;
  }, [src, resetKey, fit]);

  // Frame the selected element when the selection changes.
  useEffect(() => {
    if (!focusKey || !highlight) return;
    const wrap = wrapRef.current;
    const img = imgRef.current;
    if (!wrap || !img || !img.naturalWidth) return;
    const [x0, y0, x1, y1] = highlight;
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;
    const boxW = Math.max(1, (x1 - x0) * natW);
    const boxH = Math.max(1, (y1 - y0) * natH);
    const pad = 96;
    const fitScale = Math.min((wrap.clientWidth - pad) / boxW, (wrap.clientHeight - pad) / boxH);
    const scale = Math.min(4, Math.max(0.05, fitScale));
    const cx = ((x0 + x1) / 2) * natW;
    const cy = ((y0 + y1) / 2) * natH;
    setT({ scale, x: wrap.clientWidth / 2 - cx * scale, y: wrap.clientHeight / 2 - cy * scale });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const wrap = wrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const factor = Math.exp(-e.deltaY * 0.0015);
    setT((p) => {
      const scale = Math.min(12, Math.max(0.05, p.scale * factor));
      const k = scale / p.scale;
      // zoom toward the cursor
      return { scale, x: cx - (cx - p.x) * k, y: cy - (cy - p.y) * k };
    });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, tx: t.x, ty: t.y };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    setT((p) => ({
      ...p,
      x: drag.current!.tx + (e.clientX - drag.current!.x),
      y: drag.current!.ty + (e.clientY - drag.current!.y),
    }));
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const transform = `translate(${t.x}px, ${t.y}px) scale(${t.scale})`;

  return (
    <div
      ref={wrapRef}
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onDoubleClick={fit}
      className="relative h-full w-full cursor-grab overflow-hidden bg-surface active:cursor-grabbing"
      style={{
        touchAction: "none",
        backgroundImage:
          "linear-gradient(var(--color-line) 1px, transparent 1px), linear-gradient(90deg, var(--color-line) 1px, transparent 1px)",
        backgroundSize: "28px 28px",
      }}
    >
      <img
        ref={imgRef}
        src={src}
        draggable={false}
        className="absolute left-0 top-0 max-w-none select-none rounded-sm bg-paper shadow-xl ring-1 ring-line"
        style={{ transform, transformOrigin: "0 0" }}
      />

      {highlight && nat && (
        <div
          className="pointer-events-none absolute left-0 top-0"
          style={{ width: nat.w, height: nat.h, transform, transformOrigin: "0 0" }}
        >
          <div
            className="absolute rounded-sm bg-accent/10 ring-2 ring-accent ring-offset-1"
            style={{
              left: `${highlight[0] * 100}%`,
              top: `${highlight[1] * 100}%`,
              width: `${(highlight[2] - highlight[0]) * 100}%`,
              height: `${(highlight[3] - highlight[1]) * 100}%`,
            }}
          />
        </div>
      )}

      <div className="pointer-events-none absolute bottom-3 right-3 rounded-md border border-line bg-paper/90 px-2 py-1 font-mono text-xs text-muted shadow-sm backdrop-blur">
        {Math.round(t.scale * 100)}% · scroll to zoom · drag to pan · dbl-click to fit
      </div>
    </div>
  );
}

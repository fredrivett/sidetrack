"use client";

import type { SourceRegion } from "@/core/schema";

/**
 * A photo an agent read, shown whole. `highlight` is the part of it one line
 * came from: the rest of the page dims around it, so the handwriting reads in
 * place rather than cropped. `regions` tints every line faintly, like a
 * highlighter pen, and tapping one picks it. The photo fits its box's `--photo-max-h` when set,
 * keeping its shape, so a tall portrait photo shrinks rather than crops.
 * Given its `width` and `height` (null when unknown), it takes its room at
 * once, before it loads, so nothing around it jumps. Every caller passes
 * them, so every photo does this.
 */
export function SourcePhoto({
  sourceId,
  highlight,
  regions = [],
  width,
  height,
  onPick,
  className = "",
  alt = "The photo these items were read from",
}: {
  sourceId: string;
  highlight: SourceRegion | null;
  regions?: Array<{ id: string; region: SourceRegion }>;
  width: number | null;
  height: number | null;
  onPick?: (id: string) => void;
  className?: string;
  alt?: string;
}) {
  const box = (r: SourceRegion) => ({
    left: `${r.x * 100}%`,
    top: `${r.y * 100}%`,
    width: `${r.w * 100}%`,
    height: `${r.h * 100}%`,
    // Turned about its centre, for a line written on a slant.
    ...(r.angle && { transform: `rotate(${r.angle}deg)` }),
  });
  const size = width && height ? { width, height } : null;
  return (
    <div className={className}>
    <div
      className={`relative mx-auto overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-900 ${size ? "" : "w-fit"}`}
      style={
        size
          ? {
              // As wide as it is, as the box, or as the height it may take allows.
              width: `min(100%, ${size.width}px, var(--photo-max-h, 100000px) * ${size.width / size.height})`,
              aspectRatio: `${size.width} / ${size.height}`,
            }
          : undefined
      }
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a private, per-user image */}
      <img
        src={`/api/sources/${sourceId}/photo`}
        alt={alt}
        width={size?.width}
        height={size?.height}
        className={`block select-none ${size ? "size-full" : "h-auto max-h-(--photo-max-h,none) w-auto max-w-full"}`}
        draggable={false}
      />
      {regions.map(({ id, region }) => (
        <button
          key={id}
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => onPick?.(id)}
          style={box(region)}
          className="absolute rounded-sm bg-amber-300/25 mix-blend-multiply transition-colors hover:bg-amber-300/50"
        />
      ))}
      {highlight && (
        <span
          aria-hidden="true"
          style={box(highlight)}
          className="pointer-events-none absolute rounded-sm shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] ring-2 ring-amber-400 transition-all duration-200"
        />
      )}
    </div>
    </div>
  );
}

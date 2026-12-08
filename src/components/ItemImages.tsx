"use client";

import { ImagePlus, X } from "lucide-react";
import { useRef, useState } from "react";
import type { AttachmentView } from "@/core/attachments";
import { attachmentUrl } from "@/lib/attachment";
import { cn } from "@/lib/utils";
import { EMPTY_CHIP } from "./DialogFields";
import { shrinkScreenshot } from "./screenshot-image";

/**
 * Images attached to an item, shared by New item (drafts until it's added)
 * and the item's dialog: the chip that picks them (on a phone, the photo
 * library or camera), the drop target over the dialog, and the thumbnails.
 */

/** An image on its way up: its local preview, shown dimmed (provisional) until it's saved. */
export type UploadingImage = { key: string; src: string; /** The item it's for, in a dialog that shows several in turn. */ for?: string };

/** The image files among dropped, pasted or picked files. */
export function imageFiles(files: FileList | File[] | null | undefined): File[] {
  return [...(files ?? [])].filter((f) => f.type.startsWith("image/"));
}

/** An image shrunk in the browser, as the form a save takes it in. */
export async function imageForm(file: File): Promise<FormData> {
  const form = new FormData();
  form.append("image", await shrinkScreenshot(file));
  return form;
}

/** Previews for files about to upload; `done` frees one once it's saved or failed. */
export function useUploading() {
  const [uploading, setUploading] = useState<UploadingImage[]>([]);
  return {
    uploading,
    begin(file: File, forItem?: string): UploadingImage {
      const image = { key: crypto.randomUUID(), src: URL.createObjectURL(file), for: forItem };
      setUploading((cur) => [...cur, image]);
      return image;
    },
    done(image: UploadingImage) {
      URL.revokeObjectURL(image.src);
      setUploading((cur) => cur.filter((u) => u.key !== image.key));
    },
    /** Forgets every one still on its way, as closing the form does. */
    clear() {
      setUploading((cur) => {
        for (const u of cur) URL.revokeObjectURL(u.src);
        return [];
      });
    },
  };
}

/** The chip bar's Image chip: picks images to attach. */
export function ImageChip({ disabled, onFiles }: { disabled: boolean; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        aria-disabled={disabled || undefined}
        onClick={() => !disabled && input.current?.click()}
        className={EMPTY_CHIP}
      >
        <ImagePlus />
        <span data-replay-safe>Image</span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="Attach images"
        onChange={(e) => {
          const files = imageFiles(e.currentTarget.files);
          // Cleared, so picking the same file again still attaches it.
          e.currentTarget.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </>
  );
}

/**
 * Handlers that make an element a drop target for images, and whether
 * something is being dragged over it now, for its overlay. Off when
 * `onFiles` is null, as for someone who can't edit the item.
 */
export function useImageDrop(onFiles: ((files: File[]) => void) | null) {
  const [dragging, setDragging] = useState(false);
  if (!onFiles) return { dragging: false, dropProps: {} };
  return {
    dragging,
    dropProps: {
      onDragOver: (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      },
      onDrop: (e: React.DragEvent) => {
        setDragging(false);
        if (!e.dataTransfer.types.includes("Files")) return;
        // Any file dropped here is ours: one that isn't an image is ignored,
        // never opened by the browser in place of the page.
        e.preventDefault();
        const files = imageFiles(e.dataTransfer.files);
        if (files.length) onFiles(files);
      },
    },
  };
}

/** What covers a dialog while images are dragged over it. */
export function DropOverlay({ label }: { label: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-30 bg-popover p-2">
      <div className="flex h-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-blue-500 bg-blue-50 text-sm font-medium text-blue-700 dark:border-blue-400/70 dark:bg-blue-950/60 dark:text-blue-200">
        <ImagePlus className="size-4" />
        {label}
      </div>
    </div>
  );
}

const THUMB = "h-20 rounded-md object-cover ring-1 ring-neutral-200 dark:ring-neutral-700";

/**
 * The item's images as thumbnails, each opening whole in a new tab, then
 * any still uploading, dimmed. With `onRemove`, each has an ✕.
 */
export function ImageThumbs({
  images,
  uploading,
  onRemove,
  disabled = false,
}: {
  images: AttachmentView[];
  uploading: UploadingImage[];
  onRemove?: (id: string) => void;
  disabled?: boolean;
}) {
  if (images.length === 0 && uploading.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {images.map((image) => (
        <div key={image.id} className="relative shrink-0">
          <a href={attachmentUrl(image.id)} target="_blank" rel="noreferrer" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element -- a private image: nothing for next/image to optimise. */}
            <img
              src={attachmentUrl(image.id)}
              alt="Attached image"
              width={image.width ?? undefined}
              height={image.height ?? undefined}
              // Room for it before it loads, at its own shape, kept from getting too wide.
              style={image.width && image.height ? { aspectRatio: `${image.width} / ${image.height}` } : undefined}
              className={cn(THUMB, "w-auto max-w-40 bg-muted")}
            />
          </a>
          {onRemove && (
            <button
              type="button"
              onClick={() => !disabled && onRemove(image.id)}
              aria-disabled={disabled || undefined}
              aria-label="Remove image"
              className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-neutral-900 text-white ring-2 ring-popover hover:bg-neutral-700 aria-disabled:pointer-events-none aria-disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300 touch:size-7"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      ))}
      {uploading.map((u) => (
        <div key={u.key} className="relative shrink-0" aria-busy>
          {/* eslint-disable-next-line @next/next/no-img-element -- a blob: preview. */}
          <img src={u.src} alt="Image saving" className={cn(THUMB, "w-auto max-w-40 opacity-50")} />
          <span className="absolute inset-0 flex items-center justify-center text-[11px] font-medium text-neutral-700 dark:text-neutral-200">
            Saving…
          </span>
        </div>
      ))}
    </div>
  );
}

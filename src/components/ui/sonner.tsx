"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";
import { useTheme } from "@/components/use-theme";

// Toasts follow the user's theme (src/lib/theme.ts), which Sonner can't see
// from CSS. Sonner sets its own system font stack; toasts use the app's Geist
// instead. Inline, since Sonner injects its stylesheet at runtime, after the
// app's CSS. A toast's content column takes the space left beside the icon,
// and no more: Sonner lets it grow to its content, so a long title pushed
// whatever sat after it, like New item's ref tag, past the toast's edge.
function Toaster(props: ToasterProps) {
  const theme = useTheme();
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      style={{ fontFamily: "var(--font-sans)" }}
      toastOptions={{ classNames: { content: "min-w-0 flex-1" } }}
      {...props}
    />
  );
}

export { Toaster };

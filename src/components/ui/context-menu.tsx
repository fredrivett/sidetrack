"use client"

import * as React from "react"
import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu"
import { cn } from "@/lib/utils"
import { ChevronRightIcon, CheckIcon } from "lucide-react"
import { useCollisionPadding } from "@/components/ui/collision-padding"

// Right-click menus are a shortcut for a pointer that hovers. Without one
// (touch) they're off: a long-press would fight touch drags and text
// selection, and every menu here is also a ⋯ button or a tap away. One query
// for every menu, since a board has a trigger per row.
let hoverQuery: MediaQueryList | undefined
const hover = () => (hoverQuery ??= window.matchMedia("(hover: hover)"))
function subscribeHover(onChange: () => void) {
  hover().addEventListener("change", onChange)
  return () => hover().removeEventListener("change", onChange)
}
function useCanHover() {
  return React.useSyncExternalStore(subscribeHover, () => hover().matches, () => false)
}

function ContextMenu({ disabled, ...props }: ContextMenuPrimitive.Root.Props) {
  const canHover = useCanHover()
  return (
    <ContextMenuPrimitive.Root
      data-slot="context-menu"
      disabled={disabled || !canHover}
      {...props}
    />
  )
}

/**
 * Whether a right-click should get the browser's own menu, which does what
 * ours can't: paste and spelling in a field, open or copy a link, copy the
 * selected text. `onSelection` is whether the press landed on text selected
 * before it: a Mac selects the word under the pointer as the press goes down,
 * so the selection by the time of the click doesn't say.
 */
function wantsBrowserMenu(target: HTMLElement, onSelection: boolean) {
  if (onSelection || target.isContentEditable) return true
  if (target.closest("textarea, a[href]")) return true
  const input = target.closest("input")
  return !!input && !NOT_TEXT.has(input.type)
}
const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image", "hidden"])

/** Whether the point is on the selected text. */
function onSelectedText(x: number, y: number) {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed) return false
  for (let i = 0; i < selection.rangeCount; i++) {
    for (const r of selection.getRangeAt(i).getClientRects()) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true
    }
  }
  return false
}

/**
 * For a row of chips that each open a picker, such as an item's due date,
 * repeat and assignees: a right-click on one opens its picker, as a click
 * does, rather than the browser's menu. Each chip is a child of the element
 * this is on. Off without hover, as every right-click menu is, and it leaves
 * alone what has a menu of its own or wants the browser's (fields, links).
 */
function openPickerOnContextMenu(event: React.MouseEvent<HTMLElement>) {
  if (event.defaultPrevented || !hover().matches) return
  const target = event.target as HTMLElement
  // A right-click in a picker already open (portaled) bubbles here too.
  if (!event.currentTarget.contains(target) || wantsBrowserMenu(target, false)) return
  // Its picker, or for a chip with other parts too, such as a label's name
  // and ×, the chip's picker (a label's emoji).
  const chip = Array.from(event.currentTarget.children).find((c) => c.contains(target))
  const trigger =
    target.closest<HTMLElement>("[aria-haspopup]") ??
    chip?.querySelector<HTMLElement>("[aria-haspopup]")
  if (!trigger || !event.currentTarget.contains(trigger)) return
  event.preventDefault()
  // As a left click would: menus open as it presses, popovers as it clicks,
  // and a menu ignores a click after any press but its own.
  const click = () => {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      const init = { bubbles: true, cancelable: true, button: 0, clientX: event.clientX, clientY: event.clientY }
      trigger.dispatchEvent(
        type.startsWith("pointer")
          ? new PointerEvent(type, { ...init, pointerType: "mouse", isPrimary: true })
          : new MouseEvent(type, init)
      )
    }
  }
  // Where the menu comes as the button goes down (macOS, Linux), wait for it
  // to come up: a menu opened first would take that release as a click
  // outside it and close. Only that release: any other just drops the wait.
  if (event.buttons & 2) {
    window.addEventListener("mouseup", (e) => e.button === 2 && click(), { once: true })
  } else {
    click()
  }
}

function ContextMenuPortal({ ...props }: ContextMenuPrimitive.Portal.Props) {
  return (
    <ContextMenuPrimitive.Portal data-slot="context-menu-portal" {...props} />
  )
}

/**
 * The area that opens the menu on right-click, keeping the browser's menu
 * for fields, links and selected text inside it (wantsBrowserMenu). Triggers
 * nest: the innermost one under the pointer opens, so an item's menu opens
 * over its list's. Its text still selects, unlike shadcn's, since most are
 * cards worth copying from; a draggable one opts out with select-none.
 */
function ContextMenuTrigger({
  onContextMenu,
  onMouseDown,
  style,
  ...props
}: ContextMenuPrimitive.Trigger.Props) {
  const canHover = useCanHover()
  const pressedOnSelection = React.useRef(false)
  return (
    <ContextMenuPrimitive.Trigger
      data-slot="context-menu-trigger"
      // Where it's off, a long-press previews links again, unless the
      // trigger says otherwise.
      style={
        canHover || typeof style === "function"
          ? style
          : { WebkitTouchCallout: "default", ...style }
      }
      onMouseDown={(event) => {
        onMouseDown?.(event)
        pressedOnSelection.current = onSelectedText(event.clientX, event.clientY)
      }}
      onContextMenu={(event) => {
        onContextMenu?.(event)
        const target = event.target as HTMLElement
        // React bubbles events out of portals, so a right-click in a dialog
        // or popover opened from this card arrives here too: it's not the
        // card's, and gets whichever menu is where it landed.
        if (!event.currentTarget.contains(target)) {
          event.preventBaseUIHandler()
          return
        }
        const onSelection = pressedOnSelection.current
        pressedOnSelection.current = false
        if (!wantsBrowserMenu(target, onSelection)) return
        event.preventBaseUIHandler()
        // Nor any trigger around this one. Each also cancels the browser's
        // menu from a document listener, which stopPropagation can't reach:
        // React listens on the document too (Next mounts it there), first.
        event.stopPropagation()
        event.nativeEvent.stopImmediatePropagation()
      }}
      {...props}
    />
  )
}

function ContextMenuContent({
  className,
  align = "start",
  alignOffset = 4,
  side = "right",
  sideOffset = 0,
  ...props
}: ContextMenuPrimitive.Popup.Props &
  Pick<
    ContextMenuPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  >) {
  const collisionPadding = useCollisionPadding()
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Positioner
        collisionPadding={collisionPadding}
        className="isolate z-50 outline-none"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
      >
        <ContextMenuPrimitive.Popup
          data-slot="context-menu-content"
          className={cn("z-50 max-h-(--available-height) w-max max-w-(--available-width) min-w-[min(9rem,var(--available-width))] origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 outline-none data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95", className )}
          {...props}
        />
      </ContextMenuPrimitive.Positioner>
    </ContextMenuPrimitive.Portal>
  )
}

function ContextMenuGroup({ ...props }: ContextMenuPrimitive.Group.Props) {
  return (
    <ContextMenuPrimitive.Group data-slot="context-menu-group" {...props} />
  )
}

function ContextMenuLabel({
  className,
  inset,
  ...props
}: ContextMenuPrimitive.GroupLabel.Props & {
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.GroupLabel
      data-slot="context-menu-label"
      data-inset={inset}
      className={cn(
        "px-1.5 py-1 text-xs font-medium text-muted-foreground data-inset:pl-7",
        className
      )}
      {...props}
    />
  )
}

function ContextMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: ContextMenuPrimitive.Item.Props & {
  inset?: boolean
  variant?: "default" | "destructive"
}) {
  return (
    <ContextMenuPrimitive.Item
      data-slot="context-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        "group/context-menu-item relative flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-inset:pl-7 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/20 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 not-data-[variant=destructive]:[&_svg:not([class*='text-'])]:text-muted-foreground data-[variant=destructive]:*:[svg:not([class*='text-'])]:text-destructive/70",
        className
      )}
      {...props}
    />
  )
}

function ContextMenuSub({ ...props }: ContextMenuPrimitive.SubmenuRoot.Props) {
  return (
    <ContextMenuPrimitive.SubmenuRoot data-slot="context-menu-sub" {...props} />
  )
}

function ContextMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: ContextMenuPrimitive.SubmenuTrigger.Props & {
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.SubmenuTrigger
      data-slot="context-menu-sub-trigger"
      data-inset={inset}
      className={cn(
        "flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-inset:pl-7 data-open:bg-accent data-open:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
        className
      )}
      {...props}
    >
      {children}
      {/* A shortcut before it takes the auto margin, so it sits right beside the chevron. */}
      <ChevronRightIcon className="ml-auto [[data-slot=context-menu-shortcut]~&]:ml-0" />
    </ContextMenuPrimitive.SubmenuTrigger>
  )
}

function ContextMenuSubContent({
  ...props
}: React.ComponentProps<typeof ContextMenuContent>) {
  return (
    <ContextMenuContent
      data-slot="context-menu-sub-content"
      className="shadow-lg"
      side="right"
      {...props}
    />
  )
}

function ContextMenuCheckboxItem({
  className,
  children,
  checked,
  inset,
  ...props
}: ContextMenuPrimitive.CheckboxItem.Props & {
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.CheckboxItem
      data-slot="context-menu-checkbox-item"
      data-inset={inset}
      className={cn(
        "relative flex cursor-pointer items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
        className
      )}
      checked={checked}
      {...props}
    >
      <span className="pointer-events-none absolute right-2">
        <ContextMenuPrimitive.CheckboxItemIndicator>
          <CheckIcon
          />
        </ContextMenuPrimitive.CheckboxItemIndicator>
      </span>
      {children}
    </ContextMenuPrimitive.CheckboxItem>
  )
}

function ContextMenuRadioGroup({
  ...props
}: ContextMenuPrimitive.RadioGroup.Props) {
  return (
    <ContextMenuPrimitive.RadioGroup
      data-slot="context-menu-radio-group"
      {...props}
    />
  )
}

function ContextMenuRadioItem({
  className,
  children,
  inset,
  ...props
}: ContextMenuPrimitive.RadioItem.Props & {
  inset?: boolean
}) {
  return (
    <ContextMenuPrimitive.RadioItem
      data-slot="context-menu-radio-item"
      data-inset={inset}
      className={cn(
        "relative flex cursor-pointer items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&_svg:not([class*='text-'])]:text-muted-foreground",
        className
      )}
      {...props}
    >
      <span className="pointer-events-none absolute right-2">
        <ContextMenuPrimitive.RadioItemIndicator>
          <CheckIcon
          />
        </ContextMenuPrimitive.RadioItemIndicator>
      </span>
      {children}
    </ContextMenuPrimitive.RadioItem>
  )
}

function ContextMenuSeparator({
  className,
  ...props
}: ContextMenuPrimitive.Separator.Props) {
  return (
    <ContextMenuPrimitive.Separator
      data-slot="context-menu-separator"
      className={cn("-mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  )
}

function ContextMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="context-menu-shortcut"
      className={cn(
        "ml-auto text-xs tracking-widest text-muted-foreground group-focus/context-menu-item:text-accent-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuCheckboxItem,
  ContextMenuRadioItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuGroup,
  ContextMenuPortal,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuRadioGroup,
  openPickerOnContextMenu,
}

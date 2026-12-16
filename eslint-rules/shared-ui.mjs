// Flags class strings that hand-build what a component in
// src/components/ui/ already draws (the design-system audit, SDT-378), so a
// new page uses the component instead of copying the classes again. A
// string matches when it has every class of a pattern, in any order and
// among others, which is how the copies differed. Variant prefixes count as
// other classes: `dark:border-neutral-800` doesn't stand for
// `border-neutral-200`. A pattern with `elements` only counts on those
// elements' className, for classes that other things share, and one with
// `anyOf` needs one of those classes too.
//
// Status pills (Badge) aren't here: item chips such as due dates and labels
// share their classes and stay their own components.

const PATTERNS = [
  {
    classes: ["border-b", "border-neutral-200", "px-4", "py-3"],
    use: "ResponsiveDialogHeader (with `stack` for a title over a description or field)",
  },
  { classes: ["border-t", "border-neutral-200", "px-4", "py-3"], use: "ResponsiveDialogFooter" },
  {
    classes: ["min-h-0", "flex-1", "overflow-y-auto", "overscroll-contain"],
    use: "ResponsiveDialogBody (inset content, list or none)",
  },
  { classes: ["divide-y", "rounded-lg", "border"], use: "RowList" },
  { classes: ["border", "border-dashed", "text-center"], use: "EmptyState" },
  { classes: ["bg-red-700", "text-white"], use: "ConfirmSheet with `destructive`" },
  { classes: ["rounded-lg", "border", "p-4"], use: "SettingsSection with a RowList of SettingsRows" },
  // Small buttons and chips share these classes, so only a heading counts,
  // and only a muted one: a heading around a fold button colours the button.
  {
    classes: ["text-xs", "font-medium"],
    anyOf: ["text-muted-foreground", "text-neutral-400", "text-neutral-500"],
    elements: ["h2", "h3", "h4"],
    use: "SectionLabel",
  },
  { classes: ["text-sm", "text-destructive"], use: "FormError (an alert, so screen readers read it out)" },
];

/** The pattern a class string hand-builds, if any, given the element whose className it is. */
function matching(text, element) {
  const classes = new Set(text.split(/\s+/));
  return PATTERNS.find(
    (p) =>
      (!p.elements || p.elements.includes(element)) &&
      p.classes.every((c) => classes.has(c)) &&
      (!p.anyOf || p.anyOf.some((c) => classes.has(c))),
  );
}

/** The element a string is the className of (directly, in {…} or in a call there), if any. */
function elementOf(node) {
  let n = node.parent;
  while (n && n.type !== "JSXAttribute" && n.type !== "Program") n = n.parent;
  if (n?.type !== "JSXAttribute" || n.name.name !== "className") return undefined;
  const name = n.parent.name;
  return name.type === "JSXIdentifier" ? name.name : undefined;
}

/** @type {import('eslint').Rule.RuleModule} */
const sharedUi = {
  meta: {
    type: "suggestion",
    docs: { description: "Use the shared component in src/components/ui/ instead of copying its classes" },
    schema: [],
    messages: {
      handBuilt: "These classes ({{classes}}) copy a shared component: use {{use}} from src/components/ui/ instead.",
    },
  },
  create(context) {
    const check = (node, text) => {
      const p = matching(text, elementOf(node));
      if (p) context.report({ node, messageId: "handBuilt", data: { use: p.use, classes: p.classes.join(" ") } });
    };
    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      // Interpolations split the classes, so read the fixed parts together.
      TemplateLiteral(node) {
        check(node, node.quasis.map((q) => q.value.cooked ?? q.value.raw).join(" "));
      },
    };
  },
};

/** Packaged as an ESLint plugin for flat config. */
export const sharedUiPlugin = {
  rules: { "shared-ui": sharedUi },
};

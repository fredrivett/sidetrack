import { Linter } from "eslint";
import { describe, expect, it } from "vitest";
import { sharedUiPlugin } from "./shared-ui.mjs";

const linter = new Linter();

/** Run the rule over a snippet and return what each message says to use. */
function uses(code) {
  return linter
    .verify(code, {
      plugins: { ui: sharedUiPlugin },
      rules: { "ui/shared-ui": "error" },
      languageOptions: { ecmaVersion: 2022, sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
    })
    .map((m) => m.message.match(/use (\w+)/)?.[1] ?? m.message);
}

describe("shared-ui", () => {
  it("flags a copied dialog bar whatever the order, among other classes", () => {
    expect(
      uses(`<div className="flex shrink-0 py-3 items-center px-4 border-neutral-200 gap-2 border-b dark:border-neutral-800" />`),
    ).toEqual(["ResponsiveDialogHeader"]);
    expect(uses(`<div className="flex justify-end border-t border-neutral-200 px-4 py-3" />`)).toEqual([
      "ResponsiveDialogFooter",
    ]);
  });

  it("flags a dialog's scrolling body, but not a board column's scroller", () => {
    expect(uses(`<div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4" />`)).toEqual([
      "ResponsiveDialogBody",
    ]);
    expect(uses(`<div className="flex-1 min-h-0 -mx-3 overflow-y-auto px-3 pb-16" />`)).toEqual([]);
  });

  it("passes a string missing one of the pattern's classes", () => {
    // The admin page's bars use the theme border, not a dialog's.
    expect(uses(`<div className="border-b border-border px-4 py-3" />`)).toEqual([]);
    expect(uses(`<ul className="divide-y rounded-lg" />`)).toEqual([]);
    // A dashed edge on one side isn't an empty state's box.
    expect(uses(`<div className="border-r-[1.5px] border-dashed text-center" />`)).toEqual([]);
  });

  it("doesn't read a variant's class as the plain one", () => {
    expect(uses(`<div className="border-b dark:border-neutral-200 px-4 py-3" />`)).toEqual([]);
    expect(uses(`<button className="hover:bg-red-700 text-white" />`)).toEqual([]);
  });

  it("reads classes outside className and across interpolations", () => {
    expect(uses("const ROWS = `divide-y ${tone} rounded-lg border`;")).toEqual(["RowList"]);
    expect(uses(`cn("rounded-lg border border-dashed py-6 text-center", className)`)).toEqual(["EmptyState"]);
    expect(uses(`const red = "bg-red-700 text-white hover:bg-red-800";`)).toEqual(["ConfirmSheet"]);
  });

  it("flags a hand-built section label on a heading, but not a small button or a constant", () => {
    expect(uses(`<h3 className="px-2 pb-1 text-xs font-medium text-neutral-500" />`)).toEqual(["SectionLabel"]);
    expect(uses("<h2 className={cn(`text-xs ${tone} font-medium text-muted-foreground`, className)} />")).toEqual(["SectionLabel"]);
    expect(uses(`<button className="flex items-center gap-1 text-xs font-medium text-neutral-500" />`)).toEqual([]);
    expect(uses(`const LABEL = "text-xs font-medium text-neutral-500";`)).toEqual([]);
    // A heading around a fold button, which carries the colour.
    expect(uses(`<h3 className="text-xs font-medium"><button className="text-neutral-500" /></h3>`)).toEqual([]);
  });

  it("flags a hand-built form error", () => {
    expect(uses(`<p className="text-sm text-destructive">{error}</p>`)).toEqual(["FormError"]);
    // Red text at another size, such as a step's inherited one, isn't a form error.
    expect(uses(`<p role="alert" className="text-destructive">{error}</p>`)).toEqual([]);
  });

  it("flags a hand-built settings card", () => {
    expect(uses(`<section className="space-y-3 rounded-lg border border-border p-4" />`)).toEqual(["SettingsSection"]);
  });
});

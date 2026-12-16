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

/** Run the theme-tokens rule over a snippet and return the greys it flags. */
function greys(code) {
  return linter
    .verify(code, {
      plugins: { ui: sharedUiPlugin },
      rules: { "ui/theme-tokens": "error" },
      languageOptions: { ecmaVersion: 2022, sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
    })
    .map((m) => m.message.split(" ")[0]);
}

describe("theme-tokens", () => {
  it("flags the fixed greys the theme names, with or without a state variant", () => {
    expect(greys(`<p className="text-sm text-neutral-500 dark:text-neutral-400" />`)).toEqual(["text-neutral-500"]);
    expect(greys("const LINE = `border-l-2 ${x} before:border-neutral-200 hover:text-neutral-500`;")).toEqual([
      "before:border-neutral-200",
      "hover:text-neutral-500",
    ]);
  });

  it("flags the soft and faint text greys", () => {
    expect(greys(`<p className="text-neutral-600 dark:text-neutral-300 placeholder:text-neutral-400" />`)).toEqual([
      "text-neutral-600",
      "placeholder:text-neutral-400",
    ]);
  });

  it("flags a grey at an opacity", () => {
    expect(greys(`<hr className="border-neutral-200/60" />`)).toEqual(["border-neutral-200/60"]);
  });

  it("passes the tokens, a dark-mode shade and neighbouring greys", () => {
    expect(greys(`<p className="text-neutral-300 dark:text-neutral-500 dark:hover:border-neutral-200" />`)).toEqual([]);
    expect(greys(`<p className="text-muted-foreground border-border text-neutral-50 border-neutral-2000" />`)).toEqual([]);
    expect(greys(`const key = "constructor";`)).toEqual([]);
  });
});

describe("theme-tokens surface pairs", () => {
  it("flags a light surface with the dark twin the token draws, at the same variant and opacity", () => {
    expect(greys(`<div className="rounded-lg bg-white p-4 dark:bg-neutral-900" />`)).toEqual(["bg-white"]);
    expect(greys("const ROW = `hover:bg-neutral-100 ${x} dark:hover:bg-neutral-800`;")).toEqual(["hover:bg-neutral-100"]);
    expect(greys(`<div className="bg-white/60 dark:bg-neutral-900/60" />`)).toEqual(["bg-white/60"]);
    expect(greys(`<main className="bg-white dark:bg-neutral-950" />`)).toEqual(["bg-white"]);
  });

  it("passes a surface alone or with a dark shade the token doesn't draw", () => {
    expect(greys(`<div className="bg-white" />`)).toEqual([]);
    expect(greys("const pad = ` px-2 ${y} `; const url = 'https://x.dev/';")).toEqual([]);
    expect(greys(`<div className="bg-white dark:bg-black" />`)).toEqual([]);
    // Another opacity or another variant in dark mode isn't the token.
    expect(greys(`<li className="hover:bg-neutral-100 dark:hover:bg-neutral-800/70" />`)).toEqual([]);
    expect(greys(`<li className="hover:bg-neutral-100 dark:bg-neutral-800" />`)).toEqual([]);
  });
});

describe("shared-ui", () => {
  it("flags a copied dialog bar whatever the order, among other classes", () => {
    expect(
      uses(`<div className="flex shrink-0 py-3 items-center px-4 border-border gap-2 border-b" />`),
    ).toEqual(["ResponsiveDialogHeader"]);
    expect(uses(`<div className="flex shrink-0 justify-end border-t border-border px-4 py-3" />`)).toEqual([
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
    // The admin page's card headers aren't pinned in a column, like a dialog's bars.
    expect(uses(`<div className="flex justify-between border-b border-border px-4 py-3" />`)).toEqual([]);
    expect(uses(`<ul className="divide-y rounded-lg" />`)).toEqual([]);
    // A dashed edge on one side isn't an empty state's box.
    expect(uses(`<div className="border-r-[1.5px] border-dashed text-center" />`)).toEqual([]);
  });

  it("doesn't read a variant's class as the plain one", () => {
    expect(uses(`<div className="shrink-0 border-b dark:border-border px-4 py-3" />`)).toEqual([]);
    expect(uses(`<button className="hover:bg-red-700 text-white" />`)).toEqual([]);
  });

  it("reads classes outside className and across interpolations", () => {
    expect(uses("const ROWS = `divide-y ${tone} rounded-lg border`;")).toEqual(["RowList"]);
    expect(uses(`cn("rounded-lg border border-dashed py-6 text-center", className)`)).toEqual(["EmptyState"]);
    expect(uses(`const red = "bg-red-700 text-white hover:bg-red-800";`)).toEqual(["ConfirmSheet"]);
  });

  it("flags a hand-built section label on a heading, but not a small button or a constant", () => {
    expect(uses(`<h3 className="px-2 pb-1 text-xs font-medium text-faint-foreground" />`)).toEqual(["SectionLabel"]);
    expect(uses("<h2 className={cn(`text-xs ${tone} font-medium text-muted-foreground`, className)} />")).toEqual(["SectionLabel"]);
    expect(uses(`<button className="flex items-center gap-1 text-xs font-medium text-muted-foreground" />`)).toEqual([]);
    expect(uses(`const LABEL = "text-xs font-medium text-muted-foreground";`)).toEqual([]);
    // A heading around a fold button, which carries the colour.
    expect(uses(`<h3 className="text-xs font-medium"><button className="text-muted-foreground" /></h3>`)).toEqual([]);
  });

  it("flags a hand-built form error", () => {
    expect(uses(`<p className="text-sm text-destructive">{error}</p>`)).toEqual(["FormError"]);
    // Red text at another size, such as a step's inherited one, isn't a form error.
    expect(uses(`<p role="alert" className="text-destructive">{error}</p>`)).toEqual([]);
  });

  it("flags a hand-built chosen option, but not a count badge", () => {
    expect(uses(`const pressed = "border-neutral-900 bg-neutral-900 text-white hover:bg-neutral-800";`)).toEqual(["Button"]);
    expect(uses(`<span className="rounded-full bg-neutral-900 px-1 text-white dark:bg-neutral-100" />`)).toEqual([]);
  });

  it("flags a hand-built settings card", () => {
    expect(uses(`<section className="space-y-3 rounded-lg border border-border p-4" />`)).toEqual(["SettingsSection"]);
  });
});

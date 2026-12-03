import { expect, it } from "vitest";
import { type ComponentRenders, formatRenderReport, type RenderReport } from "./reactScan";

const component = (name: string, updates: number, causes: [string, number][] = []): ComponentRenders => ({
  name,
  updates,
  mounts: 1,
  causes: new Map(causes),
});

const report = (components: ComponentRenders[]): RenderReport => ({
  ms: 12_400,
  paused: false,
  page: "/board",
  browser: "Chrome/142",
  dpr: 2,
  elements: 9000,
  keys: 20,
  slowKeys: [
    { total: 40, waiting: 2, scripts: 30, drawing: 8 },
    { total: 120, waiting: 4, scripts: 100, drawing: 16 },
    { total: 64, waiting: 0, scripts: 50, drawing: 14 },
  ],
  longFrames: [],
  components,
});

it("puts what re-rendered most first, leaves out what only mounted, and fits the feedback limit", () => {
  const many = Array.from({ length: 400 }, (_, i) => component(`Row${i} <div[data-item-row]>`, i % 7));
  const text = formatRenderReport(
    report([component("Mounted <span>", 0), ...many, component("TitleField <input>", 90, [["props.value", 60], ["parent rendered", 30]])]),
    2000,
  );
  expect(text.length).toBeLessThanOrEqual(2000);
  expect(text.split("\n")[0]).toBe("/board: 3 of 20 key presses slow, median 64 ms");
  expect(text).toContain("Slow keys (16 ms or more), median: waiting 2, scripts 50, drawing 14 ms; worst 120 ms.");
  const lines = text.split("\n").filter((l) => l.startsWith("- "));
  expect(lines[0]).toBe("- TitleField <input>: 90, 1, props.value ×60, parent rendered ×30");
  expect(lines[1]).toMatch(/: 6, 1$/);
  expect(text).not.toContain("Mounted");
});

it("takes the median of an even count between the middle two", () => {
  const two = { ...report([]), slowKeys: report([]).slowKeys.slice(0, 2) };
  expect(formatRenderReport(two, 2000).split("\n")[0]).toBe("/board: 2 of 20 key presses slow, median 80 ms");
});

it("says when paused outlines stopped it counting, rather than listing nothing", () => {
  const text = formatRenderReport({ ...report([component("TitleField <input>", 9)]), paused: true }, 2000);
  expect(text).toContain("outlines were paused in its toolbar, so it counted no renders");
  expect(text).not.toContain("- TitleField");
});

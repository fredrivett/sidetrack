// React Scan, an admin tool for finding what re-renders on the live site
// (src/components/ReactScan.tsx). Framework-agnostic: the root layout's
// inline script and the report's text.

/** localStorage key (useStoredState's, with its prefix) saying it's on in this browser. */
export const REACT_SCAN_STORAGE_KEY = "react-scan";

/**
 * Run before React loads, while it's on: React only tells devtools about
 * itself as it loads, so this puts a bare devtools hook in place for it to
 * register with. React Scan takes it over when it loads, as it does a real
 * React DevTools hook, which is left as it is when there is one.
 */
export const REACT_SCAN_HOOK_SCRIPT = `try{if(localStorage.getItem("sidetrack:${REACT_SCAN_STORAGE_KEY}"))window.__REACT_DEVTOOLS_GLOBAL_HOOK__??={renderers:new Map,supportsFiber:!0,inject(r){var i=this.renderers.size+1;this.renderers.set(i,r);return i},onCommitFiberRoot(){},onCommitFiberUnmount(){},onPostCommitFiberRoot(){},checkDCE(){}}}catch(e){}`;

/** One component's renders since the report started. */
export interface ComponentRenders {
  /** Its name, which production builds shorten (`e`), and the element it renders. */
  name: string;
  /** Times it rendered again, already on the page. */
  updates: number;
  /** Times it was put on the page. */
  mounts: number;
  /**
   * What changed when it rendered again, by how often: `props.value`,
   * `state`, `parent rendered` when only its parent did, or `context`.
   */
  causes: Map<string, number>;
}

/** A key press that took a frame or more (16 ms) to show, split into its parts. */
export interface SlowKey {
  total: number;
  /** Before its handlers ran: something else was busy. */
  waiting: number;
  /** In its keydown, keypress and input handlers, React's rendering included. */
  scripts: number;
  /** The rest, to the frame showing it: mostly style, layout and paint. */
  drawing: number;
}

/** A frame that took over 50 ms, and the scripts that ran longest in it. */
export interface LongFrame {
  ms: number;
  styleLayout: number;
  scripts: string[];
}

export interface RenderReport {
  /** How long it covers, in ms. */
  ms: number;
  /** Whether its outlines are paused in its toolbar, which stops it counting renders. */
  paused: boolean;
  page: string;
  browser: string;
  dpr: number;
  elements: number;
  keys: number;
  slowKeys: SlowKey[];
  longFrames: LongFrame[];
  components: ComponentRenders[];
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (!sorted.length) return 0;
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

/**
 * The report as Markdown, at most `max` characters: the facts first, then
 * the components that rendered again most, as many as fit.
 */
export function formatRenderReport(report: RenderReport, max: number): string {
  const seconds = Math.round(report.ms / 1000);
  const keys = report.slowKeys;
  const head = [
    // The title: what it found. Its label says it's a render report.
    keys.length
      ? `${report.page}: ${keys.length} of ${report.keys} key presses slow, median ${median(keys.map((k) => k.total))} ms`
      : `${report.page}: ${report.keys ? `none of ${report.keys} key presses slow` : "no key presses"}`,
    "",
    `${seconds}s with React Scan in ${report.browser}, ${report.dpr}x, ${report.elements} elements. Its outlines add to the timings.`,
    "",
    keys.length
      ? `Slow keys (16 ms or more), median: waiting ${median(keys.map((k) => k.waiting))}, scripts ${median(keys.map((k) => k.scripts))}, drawing ${median(keys.map((k) => k.drawing))} ms; worst ${Math.max(...keys.map((k) => k.total))} ms.`
      : "Slow keys: none.",
    `Long frames: ${report.longFrames.length}.`,
    ...[...report.longFrames]
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 3)
      .map((f) => `- ${f.ms} ms (style and layout ${f.styleLayout}): ${f.scripts.join("; ") || "no scripts"}`),
    "",
    report.paused
      ? "React Scan's outlines were paused in its toolbar, so it counted no renders."
      : "Components that rendered again, most first (updates, mounts, what changed):",
  ];
  let text = head.join("\n").slice(0, max);
  if (report.paused) return text;
  const components = [...report.components]
    .filter((c) => c.updates > 0)
    .sort((a, b) => b.updates - a.updates);
  for (const c of components) {
    const causes = [...c.causes]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([cause, n]) => `${cause} ×${n}`)
      .join(", ");
    const line = `\n- ${c.name}: ${c.updates}, ${c.mounts}${causes ? `, ${causes}` : ""}`;
    if (text.length + line.length > max) break;
    text += line;
  }
  return text;
}

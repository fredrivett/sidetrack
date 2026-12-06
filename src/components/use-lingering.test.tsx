// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHolds, HoldsContext, LINGER_MS, useLingering } from "./use-lingering";

afterEach(() => vi.useRealTimers());

const parents: Record<string, string> = { step: "task" };

/** A view showing `shown` ids, under `holds`. */
function view(holds: ReturnType<typeof createHolds>, shown: string[]) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <HoldsContext value={holds}>{children}</HoldsContext>
  );
  return renderHook(
    ({ ids }: { ids: string[] }) =>
      useLingering(new Map(ids.map((id) => [id, `at ${id}`])), (id) => parents[id]),
    { wrapper, initialProps: { ids: shown } },
  );
}

describe("useLingering", () => {
  it("keeps an item the viewer holds where it was until they let go, then drops it after LINGER_MS", () => {
    vi.useFakeTimers();
    const holds = createHolds();
    const { result, rerender } = view(holds, ["a", "b"]);
    const letGo = holds.hold("a");

    rerender({ ids: ["b"] });
    expect(result.current.displayed.get("a")).toBe("at a");
    expect([...result.current.lingering]).toEqual(["a"]);

    act(() => letGo());
    act(() => vi.advanceTimersByTime(LINGER_MS - 1));
    expect(result.current.displayed.has("a")).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.displayed.has("a")).toBe(false);
    expect(result.current.lingering.size).toBe(0);
  });

  it("waits for every hold on an item, and holding it again while it lingers keeps it", () => {
    vi.useFakeTimers();
    const holds = createHolds();
    const { result, rerender } = view(holds, ["a"]);
    const pointer = holds.hold("a");
    const menu = holds.hold("a");
    rerender({ ids: [] });

    act(() => pointer());
    act(() => vi.advanceTimersByTime(LINGER_MS * 2));
    expect(result.current.displayed.has("a")).toBe(true);

    act(() => menu());
    act(() => vi.advanceTimersByTime(LINGER_MS - 1));
    const back = holds.hold("a");
    act(() => vi.advanceTimersByTime(LINGER_MS * 2));
    expect(result.current.displayed.has("a")).toBe(true);

    act(() => back());
    act(() => vi.advanceTimersByTime(LINGER_MS));
    expect(result.current.displayed.has("a")).toBe(false);
  });

  it("keeps a held item's old place when it moves, and moves it once let go", () => {
    vi.useFakeTimers();
    const holds = createHolds();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <HoldsContext value={holds}>{children}</HoldsContext>
    );
    const { result, rerender } = renderHook(
      ({ at }: { at: Record<string, string> }) => useLingering(new Map(Object.entries(at)), () => undefined),
      { wrapper, initialProps: { at: { a: "Today", b: "Today" } } },
    );
    const letGo = holds.hold("a");
    rerender({ at: { a: "Next week", b: "Later" } });
    expect(result.current.displayed.get("a")).toBe("Today");
    expect([...result.current.lingering]).toEqual(["a"]);
    expect(result.current.displayed.get("b")).toBe("Later");

    act(() => letGo());
    act(() => vi.advanceTimersByTime(LINGER_MS));
    expect(result.current.displayed.get("a")).toBe("Next week");
    expect(result.current.lingering.size).toBe(0);
  });

  it("drops an item nobody holds at once, and never brings back one that wasn't shown", () => {
    const holds = createHolds();
    holds.hold("c");
    const { result, rerender } = view(holds, ["a", "b"]);
    rerender({ ids: ["b"] });
    expect([...result.current.displayed.keys()]).toEqual(["b"]);
    expect(result.current.lingering.size).toBe(0);
  });

  it("keeps a held sub-item's parent with it, and a held parent's sub-item", () => {
    for (const held of ["step", "task"]) {
      const holds = createHolds();
      const { result, rerender } = view(holds, ["task", "step", "other"]);
      holds.hold(held);
      rerender({ ids: [] });
      expect([...result.current.lingering].sort()).toEqual(["step", "task"]);
    }
  });
});

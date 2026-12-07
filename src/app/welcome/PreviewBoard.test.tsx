// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { PreviewBoard } from "./PreviewBoard";

// The landing page's preview is for signed-out visitors, so a save that
// reaches the server fails for them: a toast, or a bounce to /login. Every
// server action is a stub here that records its name, so a shared component
// that starts saving some other way than ItemSavesContext and ItemChanges
// fails this test with the action's name. The Brief's greeting is written
// in the page, so asking the server for one (a fetch) fails it too.
// Days start at 4am on the browser's clock, so which of the sample's
// finished items count on a check-in depends on its time zone.
process.env.TZ = "UTC";

const { called } = vi.hoisted(() => ({ called: [] as string[] }));
vi.mock(
  "@/app/actions",
  () =>
    new Proxy(
      {},
      {
        has: (_, name) => typeof name === "string" && name !== "then",
        get: (_, name) =>
          typeof name === "string" && name !== "then"
            ? (...args: unknown[]) => {
                called.push(`${name}(${JSON.stringify(args)})`);
                return Promise.reject(new Error(`${name} called from the preview`));
              }
            : undefined,
      },
    ),
);

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const router = { refresh: vi.fn(), push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
}));

const fetched = vi.fn();
vi.stubGlobal("fetch", fetched);

beforeAll(() => {
  // A mouse, so rows open their menu on right-click.
  window.matchMedia = ((query: string) => ({
    matches: query === "(hover: hover)",
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class {
    observe() {
      return undefined;
    }
    unobserve() {
      return undefined;
    }
    disconnect() {
      return undefined;
    }
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  // Undo a test's stubs, such as IntersectionObserver, even when it failed.
  vi.unstubAllGlobals();
  vi.stubGlobal("fetch", fetched);
});

/** Checked right after each change, so a leak fails naming its action. */
const noServerCalls = () => expect(called, "server actions the preview called").toEqual([]);

/** The row for an item, by its title. */
const row = (title: string) =>
  screen.getByText(title).closest(".group") as HTMLElement;

it("plays its story once in view, waiting while the visitor uses it, and agents answer", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-11-16T09:00:00Z"));
  // In view at once.
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe() {
        this.cb([{ isIntersecting: true, intersectionRatio: 1 } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      disconnect() {
        return undefined;
      }
    },
  );
  render(
    <PreviewBoard
      today="2026-11-16"
      now={Date.parse("2026-11-16T09:00:00Z")}
      signUp={{ href: "/login?mode=sign-up", label: "Get started", nudge: "Sign up to try it out." }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Board" }));
  const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
  const spam = () => row("Fix signup email going to spam");
  // Claude's report from before the visitor came is under its item already.
  expect(screen.getByText("Two of the three roofers have quoted. Chasing the third, then I'll compare them on the item.")).toBeTruthy();

  // A press on the board just before a step holds it back while it lasts,
  // however long, and for a moment after.
  await wait(2_500);
  fireEvent.pointerDown(spam());
  await wait(6_000);
  expect(screen.queryByText(/mail host/)).toBeNull();
  fireEvent.pointerUp(window);
  await wait(2_000);
  expect(screen.queryByText(/mail host/)).toBeNull();
  await wait(3_000);
  expect(within(spam()).getByText("Found it: the mail host is missing from the SPF record.")).toBeTruthy();

  await wait(7_000);
  expect(within(spam()).getByText("Opened a PR with the SPF fix. Waiting on checks.")).toBeTruthy();
  expect(within(spam()).getByText(/42/)).toBeTruthy();
  // Sam books the overdue boiler service.
  await wait(7_000);
  expect(within(row("Book the boiler service")).getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
  // Amp's PR merges: done, and its update goes with its work.
  await wait(7_000);
  expect(within(spam()).getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
  expect(within(spam()).queryByText(/SPF/)).toBeNull();

  // The visitor's own turn: an agent they assign answers with an update.
  fireEvent.click(within(row("Email the waitlist")).getByLabelText(/Change assignees/));
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Claude/ }));
  // The start settles first (it holds the row), then the agent's reply comes.
  await act(async () => {});
  expect(within(row("Email the waitlist")).queryByText(/On it/)).toBeNull();
  await wait(3_000);
  expect(within(row("Email the waitlist")).getByText("On it. I'll post updates here as I go.")).toBeTruthy();

  // Activity tells it the same way, Sam's tick as his.
  fireEvent.click(screen.getByRole("button", { name: "Activity" }));
  const entries = within(screen.getByRole("dialog")).getAllByRole("listitem").map((li) => li.textContent);
  expect(entries.slice(0, 6).join("\n")).toMatch(
    /reported on Email the waitlist: picked it up[\s\S]*asked Claude[\s\S]*completed Fix signup email going to spam.*via Amp[\s\S]*completed Book the boiler service\S*Sam ·[\s\S]*opened a PR/,
  );
  noServerCalls();
});

it("keeps every change in the page", async () => {
  // The browser's day matches the page's, as it does for most visitors.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2026-11-16T09:00:00Z"));
  render(
    <PreviewBoard
      today="2026-11-16"
      now={Date.parse("2026-11-16T09:00:00Z")}
      signUp={{ href: "/login?mode=sign-up", label: "Get started", nudge: "Sign up to try it out." }}
    />,
  );

  // The landing page's headline is its one h1; the preview's logo isn't another.
  expect(screen.queryByRole("heading", { level: 1 })).toBeNull();

  // It opens on the Brief, whose greeting names today's items and the
  // overdue boiler service.
  const greeting = () => screen.getByRole("heading", { level: 2, name: /Fred\./ }).nextElementSibling as HTMLElement;
  expect(greeting().textContent).toMatch(
    /^Write the launch post and Fix signup email going to spam are on for today\. Book the boiler service slipped/,
  );

  // Fold Overdue away: it stays folded once its save settles.
  const overdue = () => screen.getByRole("button", { name: /^Overdue/ });
  fireEvent.click(overdue());
  await act(async () => {});
  noServerCalls();
  expect(overdue().getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(overdue());
  await act(async () => {});

  // Tick the boiler service off: the greeting stops naming it.
  const section = overdue().closest("section") as HTMLElement;
  fireEvent.click(within(section).getByRole("checkbox"));
  noServerCalls();
  expect(greeting().textContent).not.toMatch(/boiler/);
  expect(greeting().textContent).toMatch(
    /^Write the launch post and Fix signup email going to spam are on for today\. Email the waitlist is due tomorrow, so worth a head start today\./,
  );

  fireEvent.click(screen.getByRole("button", { name: "Board" }));

  // Nest an item from its menu.
  fireEvent.contextMenu(row("Take the bins out"));
  fireEvent.click(screen.getByText("Sub-item of “Water the plants”"));
  noServerCalls();
  expect(within(row("Water the plants")).getByLabelText(/checklist, 0 of 1 done/)).toBeTruthy();

  // Give it a due date from its menu.
  fireEvent.contextMenu(row("Fix the dripping tap"));
  fireEvent.click(screen.getByText("Due date"));
  fireEvent.click(screen.getByRole("menuitem", { name: /^Tomorrow/ }));
  noServerCalls();
  // Due dates hold until saved, so it lands after the save's transition.
  expect(await within(row("Fix the dripping tap")).findByText("Tomorrow")).toBeTruthy();

  // Assign an agent, which starts it.
  fireEvent.click(within(row("Deep clean the oven")).getByLabelText(/Change assignees/));
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Claude/ }));
  noServerCalls();
  expect(
    await within(row("Deep clean the oven")).findByLabelText(/^Claude \(agent, working\)/),
  ).toBeTruthy();

  // Collapse a checklist.
  fireEvent.click(screen.getByLabelText("Hide checklist, 0 of 3 done"));
  noServerCalls();
  expect(screen.queryByText("Email the roofers")).toBeNull();

  // Tick an item with an agent on it, which ends the agent's work.
  fireEvent.click(within(row("Fix signup email going to spam")).getByRole("checkbox"));
  noServerCalls();
  const spam = row("Fix signup email going to spam");
  expect(within(spam).getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
  expect(within(spam).getByLabelText(/Change assignees/).getAttribute("aria-label")).not.toMatch(
    /working/,
  );

  // Rewind opens on today: the spam fix just ticked is under Done.
  fireEvent.click(screen.getByRole("button", { name: "Rewind" }));
  const done = within(screen.getByRole("region", { name: "Done" }));
  expect(done.getByText("Fix signup email going to spam")).toBeTruthy();
  expect(done.queryByText("Take the bins out")).toBeNull();

  // Opening an item asks the visitor to sign up, rather than loading it.
  expect(toast).not.toHaveBeenCalled();
  fireEvent.click(row("Set up a waitlist"));
  expect(toast).toHaveBeenCalledWith(
    "That needs a board of your own",
    expect.objectContaining({ description: "Sign up to try it out." }),
  );
  // A step back, yesterday: the script, done under its parent, on its list.
  fireEvent.keyDown(screen.getByRole("slider", { name: "Day" }), { key: "ArrowLeft" });
  const yesterday = within(screen.getByRole("region", { name: "Done" }));
  const heading = yesterday.getByTitle("Its steps here are part of “Record the demo video”");
  expect(heading.textContent).toMatch(/Launch/);
  // In the heading's group (ItemGroupView), not a group of its own after it.
  expect(heading.parentElement?.contains(yesterday.getByText("Write the script"))).toBe(true);

  // Activity logs the visitor's own changes, newest first, over the
  // sample history.
  fireEvent.click(screen.getByRole("button", { name: "Activity" }));
  const activity = screen.getByRole("dialog");
  const entries = within(activity).getAllByRole("listitem").map((li) => li.textContent);
  expect(entries[0]).toMatch(/^webcompleted Fix signup email going to spam/);
  expect(entries.some((t) => /made Take the bins out a sub-item of Water the plants/.test(t))).toBe(true);
  expect(entries.some((t) => /^mcpstarted work on Fix signup email going to spam.*via Amp/.test(t))).toBe(true);
  fireEvent.click(within(activity).getByRole("button", { name: "mcp" }));
  expect(within(activity).queryByText(/completed/)).toBeNull();
  fireEvent.keyDown(activity, { key: "Escape" });

  // The account menu's settings need an account too.
  fireEvent.click(screen.getByRole("button", { name: "Account" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Profile" }));
  expect(toast).toHaveBeenCalledTimes(2);

  // Check-ins reads the same lists: the boiler service and spam fix ticked
  // above count on the viewer's day, as does Product Hunt, nobody's on
  // Launch, which only they edit (inDayOf); ticking one counts at once.
  fireEvent.click(screen.getByRole("button", { name: "Check-ins" }));
  const myDay = screen.getByRole("region", { name: "Your day" });
  expect(within(myDay).getByText("3 of 5 done")).toBeTruthy();
  // The launch post's, under Today, ahead of Product Hunt's under This week.
  fireEvent.click(within(myDay).getAllByRole("checkbox", { name: /Write the launch post|Complete/ })[0]);
  noServerCalls();
  expect(within(myDay).getByText("4 of 5 done")).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "Sam’s week" })).getByText("Fix the dripping tap")).toBeTruthy();

  // Reacting to Jo's wrap-up shows on the page.
  const jo = screen.getByRole("region", { name: "Jo’s day" });
  fireEvent.click(within(within(jo).getByRole("group", { name: "How today went" })).getByRole("button", { name: "React" }));
  fireEvent.click(await screen.findByRole("button", { name: "React 🎉" }));
  noServerCalls();
  expect(within(jo).getByRole("button", { name: /^🎉 1: You$/ })).toBeTruthy();
  // It stays through the next change.
  fireEvent.click(within(row("Write the launch post")).getByRole("checkbox"));
  expect(within(jo).getByRole("button", { name: /^🎉 1: You$/ })).toBeTruthy();

  // Stopping seeing someone's day needs an account.
  const options = within(jo).getByRole("button", { name: "Jo’s day options" });
  fireEvent.pointerDown(options);
  fireEvent.click(options);
  fireEvent.click(await screen.findByRole("menuitem", { name: "Stop seeing Jo’s day" }));
  expect(toast).toHaveBeenCalledTimes(3);

  noServerCalls();
  // The emoji picker loads its emoji from a CDN; nothing else is fetched.
  expect(fetched.mock.calls.map(([url]) => String(url)).filter((url) => !url.includes("emojibase-data"))).toEqual([]);
  expect(toast.error).not.toHaveBeenCalled();
  expect(router.push).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
  // One long walk through the whole page: over 4s alone, so the default 5s
  // isn't enough when the full suite shares the machine.
}, 15_000);

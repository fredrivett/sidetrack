// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { memo } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { setFollowingAction } from "@/app/actions";
import type { BoardItem } from "@/core/boardItems";
import { FollowsProvider, useFollowing } from "./follows";

vi.mock("@/app/actions", () => ({ setFollowingAction: vi.fn() }));
vi.mock("posthog-js", () => ({ default: { captureException: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  rendered.mockClear();
});

const rendered = vi.fn<(id: string) => void>();
const renders = (id: string) => rendered.mock.calls.filter(([r]) => r === id).length;
type Followed = Pick<BoardItem, "id" | "followed">;
// Memoized on content, as the board's rows are: they re-render for what they read.
const Row = memo(
  function Row({ item }: { item: Followed }) {
    rendered(item.id);
    const follows = useFollowing(item);
    const following = follows?.following ?? false;
    return (
      <button onClick={() => follows?.setFollowing({ ...item, title: item.id } as BoardItem, !following)}>
        {item.id}: {following ? "following" : "not following"}
      </button>
    );
  },
  (prev, next) => prev.item.id === next.item.id && prev.item.followed === next.item.followed,
);
// The items as the server sends them, each saying whether it's followed.
const board = (followed: string[]) => (
  <FollowsProvider>
    {["a", "b"].map((id) => (
      <Row key={id} item={{ id, followed: followed.includes(id) }} />
    ))}
  </FollowsProvider>
);

describe("following", () => {
  it("shows a change at once and from the server, re-rendering only that item's rows", async () => {
    const save = vi.mocked(setFollowingAction).mockResolvedValue(undefined);
    const { rerender } = render(board(["a"]));
    expect(screen.getByRole("button", { name: "a: following" })).toBeTruthy();
    const a = renders("a");

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "b: not following" })));
    expect(screen.getByRole("button", { name: "b: following" })).toBeTruthy();
    expect(save).toHaveBeenCalledWith("b", true);
    // A refresh that now says a isn't followed (unfollowed elsewhere).
    rerender(board(["b"]));
    expect(screen.getByRole("button", { name: "a: not following" })).toBeTruthy();
    // a re-rendered for its own change only, not for b's.
    expect(renders("a")).toBe(a + 1);
  });

  it("goes back if the save fails", async () => {
    vi.mocked(setFollowingAction).mockRejectedValue(new Error("offline"));
    render(board([]));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "a: not following" })));
    expect(screen.getByRole("button", { name: "a: not following" })).toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith("Couldn't follow “a”. Please try again.");
  });
});

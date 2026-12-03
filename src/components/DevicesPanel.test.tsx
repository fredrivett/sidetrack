// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { redirect } from "next/navigation";
import { Component, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeDeviceAction } from "@/app/actions";
import { DevicesPanel } from "./DevicesPanel";

const router = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }));
vi.mock("@/app/actions", () => ({ removeDeviceAction: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
}));

const STUDIO = { id: "d1", name: "Studio", appVersion: "0.1.0 (1)", lastSeenAt: Date.now() };
const LAPTOP = { id: "d2", name: "Laptop", appVersion: null, lastSeenAt: Date.now() };

beforeEach(() => {
  router.refresh.mockClear();
  router.replace.mockClear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Stands in for Next's redirect boundary, which a rethrown redirect reaches. */
type Caught = { error: { digest?: string } | null };
class Boundary extends Component<{ children: ReactNode }, Caught> {
  state: Caught = { error: null };
  static getDerivedStateFromError(error: Caught["error"]) {
    return { error };
  }
  render() {
    const { error } = this.state;
    return error ? <p>Caught {error.digest}</p> : this.props.children;
  }
}

/** Taps Remove on the first row twice: once to arm it, once to confirm. */
async function removeFirst() {
  fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Confirm?" }));
  });
}

describe("DevicesPanel", () => {
  it("removes on the second tap, holding the row until the list comes back without it", async () => {
    let finish = () => {};
    vi.mocked(removeDeviceAction).mockReturnValue(new Promise((resolve) => (finish = () => resolve({ removed: true }))));
    const { rerender } = render(<DevicesPanel initial={[STUDIO, LAPTOP]} />);

    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0]);
    expect(removeDeviceAction).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirm?" }));
    });
    expect(removeDeviceAction).toHaveBeenCalledWith("d1");
    const held = () => screen.getAllByRole("button", { name: /Remove|Confirm/ })[0];
    expect(held().getAttribute("aria-disabled")).toBe("true");

    await act(async () => finish());
    expect(router.refresh).toHaveBeenCalled();
    // Still held until the refreshed list arrives.
    expect(held().getAttribute("aria-disabled")).toBe("true");
    rerender(<DevicesPanel initial={[LAPTOP]} />);
    expect(screen.queryByText("Studio")).toBeNull();
    expect(screen.getByRole("button", { name: "Remove" }).getAttribute("aria-disabled")).toBeNull();
  });

  it("goes back to Settings after removing the last device, whose page is gone", async () => {
    vi.mocked(removeDeviceAction).mockResolvedValue({ removed: true });
    render(<DevicesPanel initial={[STUDIO]} />);
    await removeFirst();
    expect(router.replace).toHaveBeenCalledWith("/settings");
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("says why when removing fails, and lets go of the row", async () => {
    vi.mocked(removeDeviceAction).mockRejectedValue(new Error("Couldn't reach the server."));
    render(<DevicesPanel initial={[STUDIO, LAPTOP]} />);
    await removeFirst();
    expect(screen.getByRole("alert").textContent).toBe("Couldn't reach the server.");
    expect(screen.getAllByRole("button", { name: "Remove" })[0].getAttribute("aria-disabled")).toBeNull();
  });

  it("lets a signed-out session's redirect to login through instead of showing it as an error", async () => {
    let toLogin: unknown;
    try {
      redirect("/login");
    } catch (e) {
      toLogin = e;
    }
    vi.mocked(removeDeviceAction).mockRejectedValue(toLogin);
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <Boundary>
        <DevicesPanel initial={[STUDIO]} />
      </Boundary>,
    );
    await removeFirst();
    expect(screen.getByText(/^Caught NEXT_REDIRECT/)).toBeTruthy();
  });
});

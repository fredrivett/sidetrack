// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationsPanel } from "./NotificationsPanel";

vi.mock("@/app/actions", () => ({
  removePushSubscriptionAction: vi.fn(),
  savePushSubscriptionAction: vi.fn(),
  sendTestPushAction: vi.fn(),
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  delete window.webkit;
});

describe("NotificationsPanel", () => {
  it("in the Mac app, says notifications there come later instead of offering push", async () => {
    window.webkit = { messageHandlers: { sidetrack: { postMessage: vi.fn() } } };
    render(<NotificationsPanel vapidPublicKey="key" devices={[]} />);
    expect(await screen.findByText(/Notifications on this Mac are coming in a later version/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Turn on/ })).toBeNull();
    expect(screen.queryByText(/Turn on notifications for this device/)).toBeNull();
  });

  it("in a browser without push, says so as before", async () => {
    render(<NotificationsPanel vapidPublicKey="key" devices={[]} />);
    expect(await screen.findByText(/This browser can.t show notifications/)).toBeTruthy();
  });
});

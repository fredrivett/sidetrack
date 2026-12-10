import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy } from "./proxy";

const signedOut = (path: string) => proxy(new NextRequest(`https://sidetrack.test${path}`));

describe("proxy, signed out", () => {
  // Crawlers and link previews have no session: bouncing them to /login
  // loses the search listing and the social card.
  it.each(["/robots.txt", "/sitemap.xml", "/opengraph-image", "/opengraph-image?e6d4e2ff", "/changelog", "/privacy", "/changelog/repeat.gif", "/posts/brief-light.webp"])(
    "lets %s through",
    (path) => {
      const res = signedOut(path);
      expect(res.headers.get("location")).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
    },
  );

  // Every page asks which deploy is live; the sign-in page's redirect would
  // read as a newer one.
  it("lets the deploy check through", () => {
    expect(signedOut("/api/version").headers.get("x-middleware-next")).toBe("1");
  });

  it("still sends app pages to sign in", () => {
    expect(signedOut("/settings/profile").headers.get("location")).toBe(
      "https://sidetrack.test/login?next=%2Fsettings%2Fprofile",
    );
    expect(signedOut("/agenda").headers.get("location")).toBe(
      "https://sidetrack.test/login?next=%2Fagenda",
    );
  });

  it("keeps an item link's search through sign-in", () => {
    expect(signedOut("/board?p=L1&item=I1").headers.get("location")).toBe(
      "https://sidetrack.test/login?next=%2Fboard%3Fp%3DL1%26item%3DI1",
    );
    expect(signedOut("/item/alice/SDT-4").headers.get("location")).toBe(
      "https://sidetrack.test/login?next=%2Fitem%2Falice%2FSDT-4",
    );
  });

  it("keeps a list's or Space's link through sign-in, which a #fragment wouldn't", () => {
    expect(signedOut("/list/L1").headers.get("location")).toBe("https://sidetrack.test/login?next=%2Flist%2FL1");
    expect(signedOut("/space/S1").headers.get("location")).toBe("https://sidetrack.test/login?next=%2Fspace%2FS1");
  });

  it("shows the landing page at /", () => {
    expect(signedOut("/").headers.get("x-middleware-rewrite")).toBe("https://sidetrack.test/welcome");
  });
});

describe("proxy, signed in", () => {
  const signedIn = (path: string) =>
    proxy(
      new NextRequest(`https://sidetrack.test${path}`, {
        headers: { cookie: "better-auth.session_token=abc.def" },
      }),
    );

  // One page serves every view, so switching views never remounts it.
  it.each([
    ["/brief", "https://sidetrack.test/"],
    ["/board?p=L1", "https://sidetrack.test/?p=L1"],
    ["/rewind", "https://sidetrack.test/"],
    ["/archived", "https://sidetrack.test/"],
  ])("serves %s from the board page", (path, target) => {
    const res = signedIn(path);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-rewrite")).toBe(target);
    // The view goes in a header, for the page and its loading.tsx.
    expect(res.headers.get("x-middleware-request-x-board-view")).toBe(
      new URL(path, "https://sidetrack.test").pathname.slice(1),
    );
  });

  // Links from notifications and bookmarks made before views had paths.
  it.each([
    ["/", "/brief"],
    ["/?view=rewind", "/rewind"],
    ["/?view=archived", "/archived"],
    ["/?view=today", "/brief"],
    ["/?view=no-date&p=L1", "/brief?p=L1"],
    ["/?p=L1&item=I1", "/board?p=L1&item=I1"],
    ["/?item=I1", "/brief?item=I1"],
    // The Agenda was renamed the Brief.
    ["/?view=agenda", "/brief"],
    ["/agenda", "/brief"],
    ["/agenda?item=I1", "/brief?item=I1"],
  ])("sends %s to %s", (path, target) => {
    const res = signedIn(path);
    expect(res.headers.get("location")).toBe(`https://sidetrack.test${target}`);
    // Temporary, never permanent: a cached / → /brief would hide the
    // welcome page after signing out.
    expect(res.status).toBe(307);
  });

  it("leaves other pages alone", () => {
    const res = signedIn("/settings/profile");
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
  });
});

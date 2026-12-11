import { describe, expect, it } from "vitest";
import { createApiKey, listApiKeys, type KeyApp } from "./api-keys";
import { createTestDb, createTestUser } from "./test-helpers";

describe("app keys", () => {
  it("keeps the app a key was made for, and refuses one it doesn't know", () => {
    const { db } = createTestDb();
    const fred = createTestUser(db, { username: "fred" });
    createApiKey(db, fred, "Cursor", "web", "Cursor");
    createApiKey(db, fred, "Script", "web");
    expect(listApiKeys(db, fred).map((k) => [k.name, k.app])).toEqual(
      expect.arrayContaining([
        ["Cursor", "Cursor"],
        ["Script", null],
      ]),
    );
    // Actions take any string from the browser, whatever the type says.
    expect(() => createApiKey(db, fred, "Zed", "web", "Zed" as KeyApp)).toThrow("unknown app");
    expect(listApiKeys(db, fred)).toHaveLength(2);
  });
});

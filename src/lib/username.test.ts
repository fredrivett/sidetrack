import { describe, expect, it } from "vitest";
import { usernameCandidates, validateUsername } from "./username";

describe("usernameCandidates", () => {
  it("tries the first name, then the whole name, then numbered, all valid", () => {
    expect(usernameCandidates("Dorothy Vaughan").slice(0, 4)).toEqual([
      "dorothy",
      "dorothyvaughan",
      "dorothy2",
      "dorothy3",
    ]);
    expect(usernameCandidates("Dorothy Vaughan").at(-1)).toBe("dorothy9");
    // A short first name starts from the whole name; one word isn't repeated.
    expect(usernameCandidates("  Jo  Park ")[0]).toBe("jopark");
    expect(usernameCandidates("Zoë").slice(0, 2)).toEqual(["zoe", "zoe2"]);
    // Nothing usable: no suggestion.
    expect(usernameCandidates("Ed")).toEqual([]);
    expect(usernameCandidates("李")).toEqual([]);
    // Never a reserved handle.
    expect(usernameCandidates("Admin Smith")[0]).toBe("adminsmith");
    for (const name of ["Dorothy Vaughan", "Zoë O'Brien", "A".repeat(40)]) {
      for (const c of usernameCandidates(name)) expect(validateUsername(c)).toBeNull();
    }
  });
});

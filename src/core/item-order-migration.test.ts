import Database from "better-sqlite3";
import { generateKeyBetween } from "fractional-indexing";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// 0087 puts every top-level item into one order across lists (order.ts).
// Run on pre-0087 data, the production upgrade path.

const MIGRATIONS_DIR = resolve(process.cwd(), "src/core/migrations");
const MIGRATION = "0087_one_order.sql";

describe("0087 one order across lists", () => {
  it("keeps each list's order, lists in their owner's board order, owners oldest first, and leaves sub-items", () => {
    const sqlite = new Database(":memory:");
    sqlite.pragma("foreign_keys = OFF");
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files.filter((f) => f < MIGRATION)) {
      sqlite.exec(readFileSync(resolve(MIGRATIONS_DIR, f), "utf8"));
    }

    // Lorna signed up after Fred, so her lists come after his.
    sqlite.prepare("INSERT INTO users (id, name, email, username, display_username, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0)").run("fred", "Fred", "f@x", "fred", "fred", 1);
    sqlite.prepare("INSERT INTO users (id, name, email, username, display_username, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0)").run("lorna", "Lorna", "l@x", "lorna", "lorna", 2);
    const project = sqlite.prepare("INSERT INTO projects (id, user_id, name, prefix) VALUES (?, ?, ?, ?)");
    project.run("life", "fred", "Life", "LIF");
    project.run("home", "fred", "Home", "HOM");
    // Not on Fred's board at all: after his lists that are.
    project.run("aside", "fred", "Aside", "ASI");
    project.run("garden", "lorna", "Garden", "GAR");
    const pos = sqlite.prepare("INSERT INTO project_positions (user_id, project_id, position) VALUES ('fred', ?, ?)");
    // Home is first on Fred's board.
    pos.run("home", "a0");
    pos.run("life", "a1");
    const item = sqlite.prepare(
      "INSERT INTO items (id, project_id, title, position, number, parent_id) VALUES (?, ?, ?, ?, ?, ?)",
    );
    // Keys that collide across lists, as per-list keys did.
    item.run("jas", "life", "Move jasmine", "a1", 1, null);
    item.run("din", "life", "Prep dinner", "a0", 2, null);
    item.run("step", "life", "A step", "a5", 3, "din");
    item.run("wea", "home", "Weaning stuff", "a0", 1, null);
    item.run("bab", "home", "Baby proof", "Zz", 2, null);
    item.run("asi", "aside", "Aside item", "a0", 1, null);
    item.run("gar", "garden", "Weed", "a0", 1, null);

    sqlite.exec(readFileSync(resolve(MIGRATIONS_DIR, MIGRATION), "utf8"));

    const top = sqlite
      .prepare("SELECT id, position FROM items WHERE parent_id IS NULL ORDER BY position")
      .all() as { id: string; position: string }[];
    expect(top.map((r) => r.id)).toEqual(["bab", "wea", "din", "jas", "asi", "gar"]);
    // Distinct keys the library accepts: one fits between each pair.
    for (let i = 1; i < top.length; i++) {
      expect(() => generateKeyBetween(top[i - 1].position, top[i].position)).not.toThrow();
    }
    expect(() => generateKeyBetween(null, top[0].position)).not.toThrow();
    expect(sqlite.prepare("SELECT position FROM items WHERE id = 'step'").get()).toEqual({ position: "a5" });
    sqlite.close();
  });
});

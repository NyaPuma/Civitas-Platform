import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const messagesDirectory = join(import.meta.dirname, "../../messages");
const catalogFiles = readdirSync(messagesDirectory)
  .filter((file) => file.endsWith(".json"))
  .sort();

type Catalog = Record<string, unknown>;

function flatten(value: Catalog, prefix = ""): Map<string, string> {
  const messages = new Map<string, string>();
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof child === "string") {
      messages.set(path, child);
    } else if (child && typeof child === "object") {
      for (const [nested, message] of flatten(child as Catalog, path)) {
        messages.set(nested, message);
      }
    }
  }
  return messages;
}

/** ICU argument names: {name}, {name, number}, {count, plural, ...}. */
function placeholders(message: string): string[] {
  const matches = message.matchAll(/\{\s*([a-zA-Z_][\w]*)\s*[,}]/g);
  return [...new Set([...matches].map((match) => match[1] ?? ""))].sort();
}

function readCatalog(file: string): Map<string, string> {
  const contents = readFileSync(join(messagesDirectory, file), "utf8");
  return flatten(JSON.parse(contents) as Catalog);
}

const source = readCatalog("en-GB.json");

describe("message catalogs", () => {
  it("include the source and Portuguese catalogs", () => {
    expect(catalogFiles).toEqual(
      expect.arrayContaining(["en-GB.json", "pt-PT.json"]),
    );
  });

  for (const file of catalogFiles) {
    describe(file, () => {
      const catalog = readCatalog(file);

      it("has the same key paths as en-GB.json", () => {
        expect([...catalog.keys()].sort()).toEqual([...source.keys()].sort());
      });

      it("keeps the same placeholder names per key", () => {
        for (const [key, message] of catalog) {
          expect(placeholders(message), key).toEqual(
            placeholders(source.get(key) ?? ""),
          );
        }
      });

      it("has no empty messages", () => {
        for (const [key, message] of catalog) {
          expect(message.trim(), key).not.toBe("");
        }
      });
    });
  }
});

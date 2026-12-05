import { describe, expect, it, vi } from "vitest";
import { fetchScripture } from "@/lib/bible";

vi.mock("@/adapters/signin", () => ({
  getSignIn: async () => ({ token: async () => null }),
}));

const TITLES = [
  { bookid: 19, name: "The Book of PSALMS" },
  { bookid: 22, name: "The SONG OF SOLOMON" },
  { bookid: 43, name: "The Gospel According to JOHN" },
  { bookid: 46, name: "The First Epistle of Paul the Apostle to the CORINTHIANS" },
];
const names = (psalms: string) => [
  { bookid: 19, name: psalms },
  { bookid: 22, name: "Song of Solomon" },
  { bookid: 43, name: "John" },
];
const UPSTREAM: Record<string, { bookid: number; name: string }[]> = {
  NKJV: TITLES,
  ESV: names("Psalm"),
  NLT: names("Psalm"),
  NRSVCE: names("Psalm"),
  KJV: names("Psalms"),
  MSG: names("Psalms"),
  NTV: [],
  RNKSV: [{ bookid: 43, name: "요한복음" }],
};

function bolls() {
  const asked: string[] = [];
  global.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const books = /get-books\/([^/]+)\//.exec(url)?.[1];
    return new Response(
      JSON.stringify(
        books
          ? UPSTREAM[books]
          : [
              { verse: 16, text: "For God so loved the world." },
              { verse: 17, text: "For God did not send his Son." },
            ],
      ),
      { status: 200 },
    );
  }) as unknown as typeof fetch;
  return asked;
}

const reference = async (ref: string, code: string) => (await fetchScripture(ref, code)).reference;

describe("the book name in a bolls version's reference", () => {
  it("is the app's own name for NKJV, whose book names on bolls are titles", async () => {
    const asked = bolls();
    expect(await reference("John 3:16-17", "NKJV")).toBe("John 3:16-17");
    expect(await reference("Ps 23:16", "NKJV")).toBe("Psalm 23:16");
    expect(await reference("Song 2:16", "NKJV")).toBe("Song of Solomon 2:16");
    expect(await reference("1 Cor 13:16", "NKJV")).toBe("1 Corinthians 13:16");
    expect(asked.filter((url) => url.includes("get-books"))).toEqual([]);
  });

  it("is the name bolls gives for every other version, as before", async () => {
    bolls();
    for (const code of ["ESV", "NLT", "NRSVCE"]) {
      expect(await reference("Psalm 23:16", code)).toBe("Psalm 23:16");
      expect(await reference("Ps 23", code)).toBe("Psalm 23");
    }
    for (const code of ["KJV", "MSG"]) {
      expect(await reference("Psalm 23:16", code)).toBe("Psalms 23:16");
    }
    for (const code of ["ESV", "NLT", "NRSVCE", "KJV", "MSG"]) {
      expect(await reference("John 3:16-17", code)).toBe("John 3:16-17");
      expect(await reference("Song 2:16", code)).toBe("Song of Solomon 2:16");
    }
    expect(await reference("John 3:16-17", "RNKSV")).toBe("요한복음 3:16-17");
  });

  it("is the app's own name, spelled Song of Solomon, when bolls gives none", async () => {
    bolls();
    expect(await reference("1 Cor 13:16", "ESV")).toBe("1 Corinthians 13:16");
    expect(await reference("Song 2:16", "NTV")).toBe("Song of Solomon 2:16");
  });

  it("still reads a reference written with the title bolls gives NKJV", async () => {
    bolls();
    expect(await reference("The Gospel According to JOHN 3:16-17", "NKJV")).toBe("John 3:16-17");
  });
});

describe("a keyless version's lookup when the Bible service is busy", () => {
  it("says it is busy and to try again, not that the translation may be unavailable", async () => {
    global.fetch = vi.fn(
      async () => new Response(JSON.stringify({ detail: "Too many" }), { status: 429 }),
    ) as unknown as typeof fetch;
    await expect(fetchScripture("John 3:16", "KJV")).rejects.toThrow(
      "The Bible service is busy. Try again in a few seconds.",
    );
  });

  it("keeps the other failures' words", async () => {
    global.fetch = vi.fn(
      async () => new Response(JSON.stringify({ detail: "no" }), { status: 500 }),
    ) as unknown as typeof fetch;
    await expect(fetchScripture("John 3:16", "KJV")).rejects.toThrow("Lookup failed (500)");
  });
});

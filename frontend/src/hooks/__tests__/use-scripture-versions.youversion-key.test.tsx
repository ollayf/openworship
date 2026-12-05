import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@/adapters/signin", () => ({
  getSignIn: async () => ({ token: async () => null }),
}));

import { db, resetDb } from "@/test/db-utils";
import { useLibrary } from "@/lib/store";
import { needsYouversion, searchTranslationGroups } from "@/lib/bible";
import { useScriptureVersions } from "@/hooks/use-scripture-versions";
import { makeSet } from "@/test/fixtures";
import { serverHasYouversion } from "@/test/server-config";
import { forgetReadable } from "@/lib/server-config";
import type { Slide } from "@/lib/types";

const NIV = "yv:111";
const NEEDS_KEY =
  "NIV needs a YouVersion key, which this server doesn't have. Pick another version.";

const configAnswer = (youversion: boolean) => ({
  signin: "local",
  liveChannel: "local",
  supabaseUrl: "",
  supabasePublishableKey: "",
  providers: [],
  youversion,
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const asked: string[] = [];
function keylessServer(config: Promise<unknown> = Promise.resolve(configAnswer(false))) {
  asked.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      asked.push(url);
      if (url === "/api/config") return json(200, await config);
      if (url.startsWith("/api/scripture/youversion/"))
        return json(503, { detail: "YouVersion isn't set up on this server (no app key)." });
      if (url.includes("/get-books/")) return json(200, [{ bookid: 43, name: "John" }]);
      const code = /get-text\/([^/]+)\//.exec(url)?.[1];
      if (!code) return json(404, { detail: url });
      return json(200, [
        { verse: 16, text: `${code} sixteen` },
        { verse: 17, text: `${code} seventeen` },
      ]);
    }),
  );
}

const verse = (id: string, reference: string, line: string): Slide => ({
  id,
  kind: "scripture",
  reference,
  section: reference,
  lines: [line],
  importIndex: 0,
});

const usedBefore = (versions: string[], updatedAt: number, stacked = false) =>
  makeSet({
    kind: "scripture",
    versions,
    updatedAt,
    slides: [
      {
        id: `used-${updatedAt}`,
        kind: "scripture",
        lines: ["x"],
        ...(stacked ? { linesByVersion: Object.fromEntries(versions.map((v) => [v, "x"])) } : {}),
      },
    ],
  });

let api: ReturnType<typeof useScriptureVersions> | null = null;
function Harness({ setId }: { setId: string }) {
  api = useScriptureVersions({ setId, kind: "scripture" });
  return null;
}

let root: Root;
let host: HTMLDivElement;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await resetDb();
  keylessServer();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function open(...sets: ReturnType<typeof makeSet>[]) {
  await db.sets.bulkPut(sets);
  await useLibrary.getState().loadFromDb();
  await act(async () => root.render(<Harness setId={sets[0].id} />));
  return sets[0];
}

const newItem = () => makeSet({ kind: "scripture", slides: [], updatedAt: 99 });
const offeredCodes = () => api!.versionGroups.flatMap((g) => g.translations.map((t) => t.code));

describe("before the server's config has loaded", () => {
  beforeEach(() => serverHasYouversion(null));

  it("a new scripture Item shows no version, and an Import waits for the config", async () => {
    let answer: (config: unknown) => void = () => {};
    keylessServer(new Promise((resolve) => (answer = resolve)));
    const item = await open(newItem());
    expect(api!.translation).toBe("");

    let importing = Promise.resolve();
    await act(async () => {
      importing = api!.importScripture("John 3:16");
    });
    expect(asked).toEqual(["/api/config"]);

    await act(async () => {
      answer(configAnswer(false));
      await importing;
    });
    await act(async () => {});
    expect(api!.translation).toBe("ESV");
    expect(api!.err).toBeNull();
    const saved = useLibrary.getState().sets[item.id];
    expect(saved.name).toBe("John 3:16 ESV");
    expect(saved.slides.map((s) => s.lines)).toEqual([["ESV sixteen"]]);
  });

  it("keeps a version the person picked while it loaded", async () => {
    keylessServer(new Promise(() => {}));
    await open(newItem());
    await act(async () => api!.setTranslation("KJV"));
    await act(async () => serverHasYouversion(false));
    expect(api!.translation).toBe("KJV");
  });

  it("starts in NIV once a server with a key answers", async () => {
    keylessServer(new Promise(() => {}));
    await open(newItem());
    expect(api!.translation).toBe("");
    await act(async () => serverHasYouversion(true));
    expect(api!.translation).toBe(NIV);
  });

  it("opens an Item in its own version at once", async () => {
    keylessServer(new Promise(() => {}));
    await open(makeSet({ kind: "scripture", slides: [verse("v1", "John 3:16 KJV", "For God")] }));
    expect(api!.translation).toBe("KJV");
  });
});

describe("a server without a YouVersion key", () => {
  beforeEach(() => serverHasYouversion(false));

  it("starts a new scripture Item in ESV", async () => {
    await open(newItem());
    expect(api!.translation).toBe("ESV");
  });

  it("starts in the most recently used version that needs no key", async () => {
    await open(newItem(), usedBefore([NIV], 3), usedBefore(["NLT"], 2), usedBefore(["KRV"], 1));
    expect(api!.translation).toBe("NLT");
    expect(api!.recentVersions).toEqual(["NLT", "KRV"]);
  });

  it("offers only versions that need no key, in the list and in search", async () => {
    await open(newItem());
    const codes = offeredCodes();
    expect(codes).toContain("ESV");
    expect(codes).toContain("CUNPS");
    expect(codes.filter(needsYouversion)).toEqual([]);
    expect(searchTranslationGroups(api!.versionGroups, "niv")).toEqual([]);
    expect(
      searchTranslationGroups(api!.versionGroups, "english").flatMap((g) =>
        g.translations.map((t) => t.code),
      ),
    ).toEqual(["NLT", "ESV", "NRSVCE", "NKJV", "KJV", "MSG"]);
  });

  it("pairs a second version that needs no key", async () => {
    await open(newItem(), usedBefore(["ESV", NIV], 3, true), usedBefore(["KJV", "CUNPS"], 2, true));
    expect(api!.translation).toBe("ESV");
    await act(async () => api!.setTwoVersions(true));
    expect(api!.translation2).toBe("CUNPS");
  });

  it("keeps an Item's YouVersion version, and an Import says what to do", async () => {
    const item = await open(
      makeSet({ kind: "scripture", slides: [verse("v1", "John 3:16 NIV", "For God so loved")] }),
    );
    expect(api!.translation).toBe(NIV);

    await act(async () => {
      await api!.importScripture("John 3:17");
    });
    expect(api!.err).toBe(NEEDS_KEY);
    expect(useLibrary.getState().sets[item.id].slides.map((s) => s.lines)).toEqual([
      ["For God so loved"],
    ]);
  });

  it("says what to do when a passage in a YouVersion version is fetched again", async () => {
    const item = await open(
      makeSet({
        kind: "scripture",
        name: "John 3:16 NIV / CUNPS",
        versions: [NIV, "CUNPS"],
        scriptureImports: ["John 3:16"],
        slides: [
          {
            ...verse("v1", "John 3:16 NIV", "For God so loved"),
            linesByVersion: { [NIV]: "For God so loved", CUNPS: "神爱世人" },
            referencesByVersion: { [NIV]: "John 3:16 NIV", CUNPS: "约翰福音 3:16 CUNPS" },
          },
        ],
      }),
    );
    expect(api!.translation).toBe(NIV);
    expect(api!.translation2).toBe("CUNPS");

    await act(async () => api!.setTranslation2("KRV"));
    await act(async () => {});
    await vi.waitFor(() => expect(api!.busy).toBe(false));
    expect(api!.err).toBe(NEEDS_KEY);
    expect(useLibrary.getState().sets[item.id].slides[0].lines).toEqual(["For God so loved"]);
  });

  it("clears the message when the person picks another version", async () => {
    const item = await open(
      makeSet({ kind: "scripture", slides: [verse("v1", "John 3:16 NIV", "For God so loved")] }),
    );
    await act(async () => {
      await api!.importScripture("John 3:17");
    });
    expect(api!.err).toBe(NEEDS_KEY);

    await act(async () => api!.setTranslation("ESV"));
    expect(api!.err).toBeNull();

    await act(async () => {
      await api!.importScripture("John 3:17");
    });
    await act(async () => {});
    expect(api!.err).toBeNull();
    expect(useLibrary.getState().sets[item.id].slides.map((s) => s.lines)).toEqual([
      ["For God so loved"],
      ["ESV seventeen"],
    ]);
  });

  it("clears the message when the second version changes, or when asked to", async () => {
    await open(
      makeSet({ kind: "scripture", slides: [verse("v1", "John 3:16 NIV", "For God so loved")] }),
    );
    await act(async () => {
      await api!.importScripture("John 3:17");
    });
    expect(api!.err).toBe(NEEDS_KEY);
    await act(async () => api!.clearError());
    expect(api!.err).toBeNull();

    await act(async () => {
      await api!.importScripture("John 3:17");
    });
    expect(api!.err).toBe(NEEDS_KEY);
    await act(async () => api!.setTranslation2("KRV"));
    expect(api!.err).toBeNull();
  });
});

describe("a server with a YouVersion key", () => {
  beforeEach(() => serverHasYouversion(true));

  it("starts a new scripture Item in NIV and offers every version", async () => {
    await open(newItem(), usedBefore(["NLT"], 1));
    expect(api!.translation).toBe("NLT");
    expect(offeredCodes()).toContain(NIV);
    expect(offeredCodes().filter(needsYouversion).length).toBeGreaterThan(1000);

    await act(async () => root.unmount());
    root = createRoot(host);
    await resetDb();
    await open(newItem(), usedBefore([NIV], 2), usedBefore(["NLT"], 1));
    expect(api!.translation).toBe(NIV);
    expect(api!.recentVersions).toEqual([NIV, "NLT"]);
  });

  it("starts in NIV when nothing was used before", async () => {
    await open(newItem());
    expect(api!.translation).toBe(NIV);
  });
});

const ASV = "yv:12";
const REFUSED = "NIV isn't available with this server's YouVersion key. Pick another version.";

function licensedServer(readable: number[] | null | "down" = [12]) {
  asked.length = 0;
  const headers: Record<string, string | null> = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      asked.push(url);
      if (url === "/api/config") return json(200, configAnswer(true));
      if (url === "/api/scripture/versions") {
        headers.versions = new Headers(init?.headers).get("authorization");
        if (readable === "down") return json(500, { detail: "down" });
        return json(200, { youversion: readable });
      }
      const yv = /\/api\/scripture\/youversion\/bibles\/(\d+)\//.exec(url);
      if (yv && !(readable instanceof Array && readable.includes(Number(yv[1]))))
        return json(403, {
          detail: { message: "refused by the server", code: "version_unavailable" },
        });
      if (yv)
        return json(200, {
          reference: "John 3:17",
          content: '<div><span class="yv-v" v="17"></span>ASV seventeen</div>',
        });
      if (url.includes("/get-books/")) return json(200, [{ bookid: 43, name: "John" }]);
      const code = /get-text\/([^/]+)\//.exec(url)?.[1];
      if (!code) return json(404, { detail: url });
      return json(200, [{ verse: 17, text: `${code} seventeen` }]);
    }),
  );
  return headers;
}

describe("a server whose YouVersion key reads only some versions", () => {
  beforeEach(() => {
    licensedServer();
    serverHasYouversion(true, [12]);
  });

  it("starts a new Item in ESV, not NIV, and offers only what loads", async () => {
    await open(newItem());
    expect(api!.translation).toBe("ESV");
    const codes = offeredCodes();
    expect(codes).toContain(ASV);
    expect(codes).toContain("ESV");
    expect(codes).not.toContain(NIV);
    expect(codes.filter(needsYouversion)).toEqual([ASV]);
    expect(searchTranslationGroups(api!.versionGroups, "niv")).toEqual([]);
  });

  it("skips a recent version that does not load, and pairs one that does", async () => {
    await open(newItem(), usedBefore([NIV, "CUNPS"], 3, true), usedBefore(["KJV"], 2));
    expect(api!.translation).toBe("CUNPS");
    expect(api!.recentVersions).toEqual(["CUNPS", "KJV"]);
    await act(async () => api!.setTwoVersions(true));
    expect(api!.translation2).not.toBe(NIV);
    expect(needsYouversion(api!.translation2) ? api!.translation2 : ASV).toBe(ASV);
  });

  it("starts in NIV when the key may read it", async () => {
    serverHasYouversion(true, [12, 111]);
    await open(newItem());
    expect(api!.translation).toBe(NIV);
  });

  it("keeps an Item in a version the key may not read, and says so plainly on import", async () => {
    const item = await open(
      makeSet({ kind: "scripture", slides: [verse("v1", "John 3:16 NIV", "For God so loved")] }),
    );
    expect(api!.translation).toBe(NIV);
    await act(async () => {
      await api!.importScripture("John 3:17");
    });
    expect(api!.err).toBe(REFUSED);
    expect(api!.err).not.toMatch(/try again/i);
    expect(useLibrary.getState().sets[item.id].slides.map((s) => s.lines)).toEqual([
      ["For God so loved"],
    ]);
    await act(async () => api!.setTranslation(ASV));
    await act(async () => {
      await api!.importScripture("John 3:17");
    });
    expect(api!.err).toBeNull();
  });
});

describe("two versions when the Item holds one the key may not read", () => {
  beforeEach(() => {
    licensedServer();
    serverHasYouversion(true, [12]);
  });

  const stacked = () =>
    makeSet({
      kind: "scripture",
      name: "John 3:16 NIV / CUNPS",
      versions: [NIV, "CUNPS"],
      scriptureImports: ["John 3:16"],
      slides: [
        {
          ...verse("v1", "John 3:16 NIV", "For God so loved"),
          linesByVersion: { [NIV]: "For God so loved", CUNPS: "神爱世人" },
          referencesByVersion: { [NIV]: "John 3:16 NIV", CUNPS: "约翰福音 3:16 CUNPS" },
        },
      ],
    });

  it("keeps the pickers and the saved versions in step with the slides", async () => {
    const item = await open(stacked());
    expect([api!.translation, api!.translation2]).toEqual([NIV, "CUNPS"]);
    await act(async () => api!.setTranslation2("KRV"));
    await act(async () => {});
    await vi.waitFor(() => expect(api!.busy).toBe(false));
    await act(async () => {});
    expect(api!.err).toBe(REFUSED);
    expect([api!.translation, api!.translation2]).toEqual([NIV, "CUNPS"]);
    const saved = useLibrary.getState().sets[item.id];
    expect(saved.versions).toEqual([NIV, "CUNPS"]);
    expect(saved.slides[0].linesByVersion).toEqual({
      [NIV]: "For God so loved",
      CUNPS: "神爱世人",
    });
  });

  it("clears the error line when the versions are swapped", async () => {
    await open(stacked());
    await act(async () => {
      await api!.importScripture("John 3:17");
    });
    expect(api!.err).toBe(REFUSED);
    await act(async () => api!.swapVersions());
    expect(api!.err).toBeNull();
  });
});

describe("reading which versions the key may read", () => {
  beforeEach(() => {
    serverHasYouversion(true);
    forgetReadable();
  });
  afterEach(() => forgetReadable());

  it("asks the server once, without a sign-in, and offers what it says", async () => {
    const headers = licensedServer([12]);
    await open(newItem());
    await vi.waitFor(() => expect(api!.translation).toBe("ESV"));
    expect(offeredCodes().filter(needsYouversion)).toEqual([ASV]);
    expect(asked.filter((u) => u === "/api/scripture/versions")).toHaveLength(1);
    expect(headers.versions).toBeNull();
  });

  it("behaves as with no key when the list cannot be read", async () => {
    licensedServer("down");
    await open(newItem());
    await vi.waitFor(() => expect(api!.translation).toBe("ESV"));
    expect(offeredCodes().filter(needsYouversion)).toEqual([]);
    expect(offeredCodes()).toContain("ESV");
  });
});

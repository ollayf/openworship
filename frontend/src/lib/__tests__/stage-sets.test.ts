import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { receiveStageSets, shareStageSets, STAGE_SETS_CHANNEL } from "@/lib/stage-sets";
import { useLibrary, useLive } from "@/lib/store";
import type { Gathering, Set as PhytoSet } from "@/lib/types";

const song = (id: string, line: string) =>
  ({
    id,
    name: `Song ${id}`,
    kind: "song",
    slides: [{ id: "s1", kind: "lyric", lines: [line] }],
    createdAt: 0,
    updatedAt: 0,
  }) as unknown as PhytoSet;

const gathering = (setIds: string[]): Gathering => ({
  id: "g1",
  name: "Sunday",
  setIds,
  share_token: "",
  is_live: false,
  live_started_at: null,
  createdAt: 0,
  updatedAt: 0,
});

const tick = () => new Promise((r) => setTimeout(r, 30));
let stops: (() => void)[] = [];
let other: BroadcastChannel;
let heard: unknown[];

beforeEach(() => {
  stops = [];
  heard = [];
  other = new BroadcastChannel(STAGE_SETS_CHANNEL);
  other.onmessage = (e) => heard.push(e.data);
  useLibrary.setState({ sets: {}, gatherings: {} });
  useLive.setState({ setId: null, slideId: null });
});

afterEach(() => {
  stops.forEach((stop) => stop());
  other.close();
});

describe("Present tells its Output window the Sets it shows", () => {
  it("answers an Output window that asks, with the live Set and its Set's other Items", async () => {
    useLibrary.setState({
      sets: { a: song("a", "First"), b: song("b", "Second"), c: song("c", "Elsewhere") },
      gatherings: { g1: gathering(["a", "b"]) },
    });
    useLive.setState({ setId: "a", slideId: "s1" });
    stops.push(shareStageSets());
    await tick();
    heard = [];
    other.postMessage({ kind: "ask" });
    await tick();
    const sent = heard.at(-1) as {
      kind: string;
      sets: Record<string, PhytoSet>;
      gatherings: Record<string, Gathering>;
    };
    expect(sent.kind).toBe("sets");
    expect(Object.keys(sent.sets).sort()).toEqual(["a", "b"]);
    expect(sent.gatherings.g1.setIds).toEqual(["a", "b"]);
  });

  it("sends again when an Item it shows changes", async () => {
    useLibrary.setState({ sets: { a: song("a", "First") }, gatherings: { g1: gathering(["a"]) } });
    useLive.setState({ setId: "a", slideId: "s1" });
    stops.push(shareStageSets());
    await tick();
    heard = [];
    useLibrary.setState((s) => ({ sets: { ...s.sets, a: song("a", "Changed") } }));
    await tick();
    const sent = heard.at(-1) as { sets: Record<string, PhytoSet> };
    expect(sent.sets.a.slides[0].lines).toEqual(["Changed"]);
  });

  it("the Output window asks when it opens and takes in what Present sends", async () => {
    stops.push(receiveStageSets());
    await tick();
    expect(heard).toContainEqual({ kind: "ask" });
    other.postMessage({
      kind: "sets",
      sets: { a: song("a", "First") },
      gatherings: { g1: gathering(["a"]) },
    });
    await tick();
    expect(useLibrary.getState().sets.a.slides[0].lines).toEqual(["First"]);
    expect(useLibrary.getState().gatherings.g1.setIds).toEqual(["a"]);
  });
});

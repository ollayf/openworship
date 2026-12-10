import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ChordLine } from "@/components/ChordLine";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const words = (line: string) => {
  act(() => root.render(<ChordLine line={line} chords={{ key: "G", display: "letters" }} show />));
  const columns = [...host.querySelectorAll("p > span > span")];
  return columns.map((c) => {
    const [chord, text] = [...c.children] as HTMLElement[];
    const joined = !!text.querySelector("[aria-hidden]");
    const own = [...text.childNodes]
      .filter((n) => !(n instanceof HTMLElement && n.hasAttribute("aria-hidden")))
      .map((n) => n.textContent)
      .join("");
    return `${chord.textContent}|${own}${joined ? "-" : ""}`;
  });
};

describe("a chord in the middle of a word", () => {
  it("joins the parts of the word it splits, and nothing else", () => {
    expect(words("when the (Dsus4)even(D)ing (G)come(Gsus4)s(G)")).toEqual([
      " |when",
      " |the",
      "Dsus4|even-",
      "D|ing",
      "G|come-",
      "Gsus4|s",
      "G| ",
    ]);
    expect(words("then (Dsus4)forever(D)mo(G)r(Gsus4)e(G)")).toEqual([
      " |then",
      "Dsus4|forever-",
      "D|mo-",
      "G|r-",
      "Gsus4|e",
      "G| ",
    ]);
  });

  it("leaves a line whose chords sit on whole words as it was", () => {
    expect(words("Amazing (G)grace how (C)sweet")).toEqual([
      " |Amazing",
      "G|grace",
      " |how",
      "C|sweet",
    ]);
  });
});

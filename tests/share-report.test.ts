import { describe, expect, it } from "vitest";
import { listNames, shareReport } from "@hypefy/core/share-report";

/**
 * What a send says once the sheet has closed (30 Dec 2026). Both clients
 * build their toast from this, so the words and the offer are checked once.
 */

describe("the words after a send", () => {
  it("one person: names them, and offers their chat", () => {
    expect(shareReport([{ name: "Leo", conversationId: "c1" }])).toEqual({
      text: "Sent to Leo",
      kind: "success",
      offer: "chat",
      label: "See chat",
      conversationId: "c1",
      missed: [],
    });
  });

  it("several: counts them, and offers the chats", () => {
    const said = shareReport([
      { name: "Leo", conversationId: "c1" },
      { name: "Nia", conversationId: "c2" },
    ]);
    expect(said?.text).toBe("Sent to 2 people");
    expect(said?.label).toBe("See chats");
    expect(said?.offer).toBe("chats");
    // No single chat to open, so nothing pretends there is one.
    expect(said?.conversationId).toBeUndefined();
  });

  it("a miss is the news, and whoever did get it goes underneath", () => {
    const said = shareReport([
      { name: "Leo", conversationId: "c1" },
      { name: "Nia", conversationId: null },
    ]);
    expect(said).toEqual({
      text: "Didn't reach Nia",
      kind: "error",
      offer: "retry",
      label: "Try again",
      detail: "Leo got it",
      missed: ["Nia"],
    });
  });

  it("reaching nobody has nothing to reassure you with", () => {
    const said = shareReport([
      { name: "Nia", conversationId: null },
      { name: "Ada", conversationId: null },
    ]);
    expect(said?.text).toBe("Didn't reach Nia and Ada");
    expect(said?.detail).toBeUndefined();
    expect(said?.missed).toEqual(["Nia", "Ada"]);
  });

  it("nothing sent, nothing said", () => {
    expect(shareReport([])).toBeNull();
  });

  it("names read as a sentence", () => {
    expect(listNames([])).toBe("");
    expect(listNames(["Leo"])).toBe("Leo");
    expect(listNames(["Leo", "Nia"])).toBe("Leo and Nia");
    expect(listNames(["Leo", "Nia", "Ada"])).toBe("Leo, Nia and Ada");
  });
});

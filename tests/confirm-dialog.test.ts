// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function heading(title: string) {
  const root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(createElement(ConfirmDialog, { open: true, onClose() {}, onConfirm() {}, title, body: "b", confirmLabel: "OK" })),
  );
  const text = document.querySelector("h3")?.textContent;
  await act(async () => root.unmount());
  return text;
}

describe("the confirmation's title", () => {
  it("ends in the brand's full stop, but a question keeps only its own mark", async () => {
    expect(await heading("Sign out")).toBe("Sign out.");
    expect(await heading("Turn off backup codes?")).toBe("Turn off backup codes?");
  });
});

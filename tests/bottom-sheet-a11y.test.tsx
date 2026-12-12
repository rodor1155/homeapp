// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import BottomSheet from "@/components/BottomSheet";

let host: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
});

function renderSheet(props: {
  open: boolean;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);

  const title = "Test sheet";

  act(() => {
    root.render(
      <BottomSheet open={props.open} onClose={props.onClose} title={title}>
        {props.children ?? (
          <button type="button" id="sheet-action">
            Action
          </button>
        )}
      </BottomSheet>,
    );
  });
}

describe("BottomSheet accessibility", () => {
  it("calls onClose when Escape is pressed", () => {
    const onClose = vi.fn();
    renderSheet({ open: true, onClose });

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("restores focus to the trigger when closed", async () => {
    const onClose = vi.fn();
    const trigger = document.createElement("button");
    trigger.id = "open-trigger";
    trigger.textContent = "Open";
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    renderSheet({ open: true, onClose });
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(r));
    });

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(document.activeElement).not.toBe(trigger);

    act(() => {
      root.render(
        <BottomSheet open={false} onClose={onClose} title="Test sheet">
          <button type="button">Action</button>
        </BottomSheet>,
      );
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(document.activeElement).toBe(trigger);
  });

  it("keeps Tab navigation inside the dialog", async () => {
    const onClose = vi.fn();
    renderSheet({
      open: true,
      onClose,
      children: (
        <>
          <button type="button" id="one">
            One
          </button>
          <button type="button" id="two">
            Two
          </button>
        </>
      ),
    });

    await act(async () => {
      await new Promise((r) => requestAnimationFrame(r));
    });

    const closeBtn = document.querySelector<HTMLButtonElement>(
      '[aria-label="Close panel"]',
    )!;
    const one = document.querySelector<HTMLElement>("#one")!;
    const two = document.querySelector<HTMLElement>("#two")!;

    two.focus();
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
      );
    });

    expect(document.activeElement).toBe(closeBtn);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: true,
          bubbles: true,
        }),
      );
    });

    expect(document.activeElement).toBe(two);

    closeBtn.focus();
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: true,
          bubbles: true,
        }),
      );
    });

    expect(document.activeElement).toBe(two);
  });
});
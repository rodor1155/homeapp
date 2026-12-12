// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  focusInitialModal,
  getFocusableElements,
  trapTabKey,
} from "@/lib/modal-focus";

function mountModal(html: string) {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("getFocusableElements", () => {
  it("returns tabbable controls in order", () => {
    const root = mountModal(`
      <div id="panel">
        <button type="button" id="first">One</button>
        <input id="second" />
        <button type="button" disabled id="skip">No</button>
        <a href="/x" id="third">Link</a>
      </div>
    `);
    const panel = root.querySelector<HTMLElement>("#panel")!;
    const els = getFocusableElements(panel);
    expect(els.map((el) => el.id)).toEqual(["first", "second", "third"]);
  });
});

describe("trapTabKey", () => {
  it("wraps Tab from the last focusable to the first", () => {
    const root = mountModal(`
      <div id="panel">
        <button type="button" id="a">A</button>
        <button type="button" id="b">B</button>
      </div>
    `);
    const panel = root.querySelector<HTMLElement>("#panel")!;
    const a = root.querySelector<HTMLElement>("#a")!;
    const b = root.querySelector<HTMLElement>("#b")!;
    b.focus();

    const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true });
    const prevented = vi.spyOn(event, "preventDefault");
    trapTabKey(event, panel);

    expect(prevented).toHaveBeenCalled();
    expect(document.activeElement).toBe(a);
  });

  it("wraps Shift+Tab from the first focusable to the last", () => {
    const root = mountModal(`
      <div id="panel">
        <button type="button" id="a">A</button>
        <button type="button" id="b">B</button>
      </div>
    `);
    const panel = root.querySelector<HTMLElement>("#panel")!;
    const b = root.querySelector<HTMLElement>("#b")!;
    root.querySelector<HTMLElement>("#a")!.focus();

    const event = new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      bubbles: true,
    });
    const prevented = vi.spyOn(event, "preventDefault");
    trapTabKey(event, panel);

    expect(prevented).toHaveBeenCalled();
    expect(document.activeElement).toBe(b);
  });
});

describe("focusInitialModal", () => {
  it("focuses the first button in the panel", () => {
    const root = mountModal(`
      <div id="panel">
        <p>Title</p>
        <button type="button" id="close">Close</button>
      </div>
    `);
    const panel = root.querySelector<HTMLElement>("#panel")!;
    focusInitialModal(panel);
    expect(document.activeElement?.id).toBe("close");
  });
});
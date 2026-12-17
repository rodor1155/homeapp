// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import LiveFeedsCard from "@/app/(app)/dashboard/LiveFeedsCard";
import LiveFeedsLinks from "@/components/LiveFeedsLinks";

// Both components read the plan and open the paywall through PlanProvider.
// Hoist mutable mocks so each test can choose entitled vs not-entitled and
// assert the "See plans" button reaches the paywall.
const { usePlanMock, paywallFn } = vi.hoisted(() => ({
  usePlanMock: vi.fn(),
  paywallFn: vi.fn(),
}));

vi.mock("@/components/PlanProvider", () => ({
  usePlan: () => usePlanMock(),
  usePaywall: () => paywallFn,
}));

// jsdom doesn't advertise the act() environment flag, so set it explicitly.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let host: HTMLDivElement;
let root: Root;

function render(element: React.ReactElement) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(element));
  return host;
}

function entitled() {
  usePlanMock.mockReturnValue({ liveFeeds: true });
}

function notEntitled() {
  usePlanMock.mockReturnValue({ liveFeeds: false });
}

beforeEach(() => {
  usePlanMock.mockReset();
  paywallFn.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("LiveFeedsCard (Home)", () => {
  it("links to the weather/alerts and live incidents pages", () => {
    entitled();
    const container = render(<LiveFeedsCard />);

    const weather = container.querySelector('a[href="/emergency/alerts"]');
    const incidents = container.querySelector('a[href="/emergency/incidents"]');
    expect(weather).toBeTruthy();
    expect(incidents).toBeTruthy();
    expect(weather?.textContent).toContain("Weather & alerts");
    expect(incidents?.textContent).toContain("Live incidents");
  });

  it("shows the included status and no upgrade prompt when entitled", () => {
    entitled();
    const container = render(<LiveFeedsCard />);

    expect(container.textContent).toContain("Included in your Hearth Household plan");
    expect(container.textContent).not.toContain("See plans");
  });

  it("shows the upgrade status and the See plans button calls the paywall", () => {
    notEntitled();
    const container = render(<LiveFeedsCard />);

    expect(container.textContent).toContain(
      "Live weather and the 48-hour forecast need Hearth Household"
    );
    expect(container.textContent).toContain("Major incidents stay free");

    const seePlans = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("See plans")
    );
    expect(seePlans).toBeTruthy();
    act(() => seePlans!.click());
    expect(paywallFn).toHaveBeenCalledTimes(1);
  });
});

describe("LiveFeedsLinks (Emergency plan hub)", () => {
  it("renders the prominent Open buttons and status", () => {
    notEntitled();
    const container = render(<LiveFeedsLinks variant="hub" />);

    const weather = container.querySelector('a[href="/emergency/alerts"]');
    const incidents = container.querySelector('a[href="/emergency/incidents"]');
    expect(weather?.textContent).toContain("Open weather & live alerts");
    expect(incidents?.textContent).toContain("Open live incidents");
    expect(container.textContent).toContain(
      "Live weather and the 48-hour forecast need Hearth Household"
    );
  });

  it("shows the See plans button via the paywall when not entitled", () => {
    notEntitled();
    const container = render(<LiveFeedsLinks variant="hub" />);

    const seePlans = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("See plans")
    );
    expect(seePlans).toBeTruthy();
    act(() => seePlans!.click());
    expect(paywallFn).toHaveBeenCalledTimes(1);
  });

  it("shows the included status and no upgrade prompt when entitled", () => {
    entitled();
    const container = render(<LiveFeedsLinks variant="hub" />);

    expect(container.textContent).toContain("Included in your Hearth Household plan");
    expect(container.textContent).not.toContain("See plans");
  });
});

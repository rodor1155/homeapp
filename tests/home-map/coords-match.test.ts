import { describe, expect, it } from "vitest";
import { homeMapCoordsMatch, roundCoord } from "@/lib/home-map";

describe("homeMapCoordsMatch", () => {
  const home = { latitude: 51.5007123, longitude: -0.1246234 };

  it("matches rounded request coords to geocoded home", () => {
    expect(
      homeMapCoordsMatch(roundCoord(home.latitude), roundCoord(home.longitude), home)
    ).toBe(true);
  });

  it("rejects coords outside the household stitch bucket", () => {
    expect(homeMapCoordsMatch(52.2, -0.1, home)).toBe(false);
  });

  it("rejects when the home could not be placed", () => {
    expect(homeMapCoordsMatch(51.5, -0.1, null)).toBe(false);
  });
});
import { describe, expect, it } from "vitest";
import {
  classifyHouseholdMemberships,
  sameHouseholdIdSet,
  sortHouseholdIds,
} from "@/lib/account-deletion-snapshot";

describe("account-deletion household snapshot", () => {
  it("classifies sole vs shared memberships", () => {
    const { soleHouseholdIds, sharedHouseholdIds } = classifyHouseholdMemberships(
      ["sole-a", "shared-b", "sole-c"],
      ["shared-b"]
    );
    expect(sortHouseholdIds(soleHouseholdIds)).toEqual(["sole-a", "sole-c"]);
    expect(sharedHouseholdIds).toEqual(["shared-b"]);
  });

  it("compares household id sets irrespective of order", () => {
    expect(sameHouseholdIdSet(["b", "a"], ["a", "b"])).toBe(true);
    expect(sameHouseholdIdSet(["a"], ["a", "b"])).toBe(false);
  });
});
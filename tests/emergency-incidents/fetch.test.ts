import { describe, expect, it } from "vitest";
import { ukpnOutagesUrl } from "@/lib/emergency-incidents/fetch";

/* The UKPN request is a single, fixed, keyless GET. `select` keeps postcodes
   (and geometry) out of the response entirely, and `where` mirrors
   normaliseUkpn's authoritative filter as a best-effort server-side reduce. */

describe("ukpnOutagesUrl", () => {
  it("uses the verified Opendatasoft records endpoint", () => {
    expect(ukpnOutagesUrl()).toContain(
      "https://ukpowernetworks.opendatasoft.com/api/explore/v2.1/catalog/datasets/ukpn-national-energy-outage/records?",
    );
  });

  it("selects only the fields we need and never postcodes", () => {
    const url = new URL(ukpnOutagesUrl());
    const select = url.searchParams.get("select") ?? "";
    expect(select).toContain("fault_id");
    expect(select).toContain("licence_area");
    expect(select).toContain("confirmed_off");
    expect(select).not.toContain("postcode");
    expect(select).not.toContain("geo");
  });

  it("filters server-side to unplanned, in-progress, off-supply faults", () => {
    const url = new URL(ukpnOutagesUrl());
    const where = url.searchParams.get("where") ?? "";
    expect(where).toContain('status="In Progress"');
    expect(where).toContain("confirmed_off>0");
    expect(where).toContain('planned="FALSE"');
    expect(where).toContain("date_of_restoration IS NULL");
  });

  it("caps the payload with limit=100", () => {
    const url = new URL(ukpnOutagesUrl());
    expect(url.searchParams.get("limit")).toBe("100");
  });
});

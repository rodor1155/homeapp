/** Pure helpers for account-deletion household snapshots (Muse H5). */

export function sortHouseholdIds(ids: string[]): string[] {
  return [...ids].sort((a, b) => a.localeCompare(b));
}

export function sameHouseholdIdSet(a: string[], b: string[]): boolean {
  const left = sortHouseholdIds(a);
  const right = sortHouseholdIds(b);
  if (left.length !== right.length) return false;
  return left.every((id, i) => id === right[i]);
}

export type ClassifiedHouseholds = {
  soleHouseholdIds: string[];
  sharedHouseholdIds: string[];
};

/**
 * Split a user's household memberships into sole vs shared using other-member
 * rows already loaded for those households.
 */
export function classifyHouseholdMemberships(
  membershipHouseholdIds: string[],
  householdIdsWithOtherMembers: Iterable<string>
): ClassifiedHouseholds {
  const sharedSet = new Set(householdIdsWithOtherMembers);
  const soleHouseholdIds: string[] = [];
  const sharedHouseholdIds: string[] = [];
  for (const id of membershipHouseholdIds) {
    if (sharedSet.has(id)) sharedHouseholdIds.push(id);
    else soleHouseholdIds.push(id);
  }
  return {
    soleHouseholdIds: sortHouseholdIds(soleHouseholdIds),
    sharedHouseholdIds: sortHouseholdIds(sharedHouseholdIds),
  };
}
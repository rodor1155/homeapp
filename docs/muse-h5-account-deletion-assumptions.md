# Muse H5 account-deletion safety — assumptions

## Already on `main` (PR #58)

- Recent sign-in window (20 minutes) for all providers before deletion.
- Password re-entry when the account is email-only (no linked Google or Apple).
- Honest UX when Stripe aborts or Apple revocation / sign-out fails after delete.

This follow-up PR adds **resumability** and **transactional sole-household removal**.

## `deletion_pending`

- One row per user (service-role only). Written at the start of `deleteAccountForUser`.
- Stores the sole vs shared household id snapshot, plus booleans for completed steps
  (`stripe_done`, `apple_done`, `sole_memberships_removed`).
- Resuming deletion requires the live membership split to still match the stored
  snapshot; otherwise deletion aborts with a retryable error.

## Transactional membership steps (migration not applied in this PR)

- `remove_account_deletion_sole_memberships` deletes only sole-household membership
  rows, with row locks and a member-count check per household.
- `recheck_account_deletion_shared_memberships` runs immediately before
  `admin.auth.admin.deleteUser` and insists remaining memberships equal the
  pending shared snapshot (and each shared household still has ≥2 members).
- **Assumption:** `auth.admin.deleteUser` still removes the user's remaining
  shared memberships via FK cascade; we do not delete shared rows manually.
- **Assumption:** Other members of a shared household are unaffected; only the
  deleting user's rows and empty sole households (via `prune_empty_household`) go away.

## Out of scope

- No live account deletion in tests or CI (mocks only).
- Migration file is included; Ross applies it to the linked Supabase project.
- App Store subscription cancellation on delete remains unchanged (Settings copy).
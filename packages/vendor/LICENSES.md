# Vendor Slot License Registry

Every entry in `packages/vendor/*` is third-party MIT-licensed code pasted into a slot. **Before merging vendored code, fill in this table and ensure the slot's `LICENSE` file contains the upstream MIT text verbatim with the original copyright line.**

| Slot | Upstream repo | Commit / version | SPDX | Attribution status |
|---|---|---|---|---|
| `hover-morph` | _TBD_ | _TBD_ | MIT | ❌ pending |
| `element-highlighter` | _TBD_ | _TBD_ | MIT | ❌ pending |
| `prompt-overlay` | _TBD_ | _TBD_ | MIT | ❌ pending |

## Adding a new slot

1. `mkdir packages/vendor/<slot>` — sibling of the existing slots.
2. Create `package.json` (private, `name: "@tinker/vendor-<slot>"`, `workspace:*`-importable).
3. Define the contract in `interface.ts`. **The pasted code must satisfy this** — drift is a compile error.
4. Drop the upstream code into `impl.ts`. Keep its top-of-file copyright line.
5. Copy the upstream `LICENSE` file into the slot verbatim.
6. Write a `README.md` describing the contract, expected API surface, and what part of Tinker depends on this slot.
7. Add a row to the table above.
8. **Bump "Attribution status" to ✅ only after the upstream copyright + MIT text are present in `LICENSE`.**

## Why slots, not regular dependencies

The brief explicitly calls for "vendored MIT code … pasted from GitHub into specific slots." Reasons:

- **Stability.** Upstream repos may go unmaintained; vendoring pins behavior.
- **Audit.** A reviewer can read every line of vendored code in one PR.
- **Patchability.** We can edit `impl.ts` without forking.
- **License hygiene.** All third-party license text lives under `packages/vendor/`, easy to scan for compliance.

## Removing a slot

1. Delete the directory.
2. Remove the row from this table.
3. Update `ARCHITECTURE.md` if the slot was listed in the seam map.

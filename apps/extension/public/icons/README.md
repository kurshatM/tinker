# Icons

Copy the following from the v1 `icons/` directory at the repo root during
migration:

| File | v1 source | Purpose |
|---|---|---|
| `logo.png` | `../../../icons/logo.png` | 2000×2000 source logo; the popup shows it. |
| `logo-48.png` | generated from `logo.png` | Manifest and browser action icon, 48×48. |
| `logo-96.png` | generated from `logo.png` | Manifest and browser action icon, 96×96. |
| `icon-48.png` | `../../../icons/icon-48.png` | v1 copy; the manifest no longer uses it. |
| `icon-48.svg` | `../../../icons/icon-48.svg` | Source SVG. |
| `icon-96.png` | `../../../icons/icon-96.png` | v1 copy; the manifest no longer uses it. |
| `icon-96.svg` | `../../../icons/icon-96.svg` | Source SVG. |
| `forge-frame1.png` | `../../../icons/forge-frame1.png` | First frame of the forge-hammer loading animation. |
| `forge-frame2.png` | `../../../icons/forge-frame2.png` | Second frame. |

`MIGRATION.md` step 1 instructs the user to copy these in. **Do not symlink** — the v1 project should remain self-contained until cutover.

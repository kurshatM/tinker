# Icons

Copy the following from the v1 `icons/` directory at the repo root during
migration:

| File | v1 source | Purpose |
|---|---|---|
| `logo.png` | `../../../icons/logo.png` | Browser action default icon (48×48). |
| `icon-48.png` | `../../../icons/icon-48.png` | Manifest icon. |
| `icon-48.svg` | `../../../icons/icon-48.svg` | Source SVG. |
| `icon-96.png` | `../../../icons/icon-96.png` | Manifest icon. |
| `icon-96.svg` | `../../../icons/icon-96.svg` | Source SVG. |
| `forge-frame1.png` | `../../../icons/forge-frame1.png` | First frame of the forge-hammer loading animation. |
| `forge-frame2.png` | `../../../icons/forge-frame2.png` | Second frame. |

`MIGRATION.md` step 1 instructs the user to copy these in. **Do not symlink** — the v1 project should remain self-contained until cutover.

# AGENTS.md

Instructions for AI coding agents that work in this repository.

## What this is

A custom dashboard card for Home Assistant: `custom:arc-gauge-card`. It shows a numeric entity on an arc, with one or two readouts and a name. Users install it through the Marketplace (HACS) as a custom repository, or as a manual resource.

## Layout

| Path | Contents |
| --- | --- |
| `dist/arc-gauge-card.js` | The card. One plain JavaScript file, the only file that users load. |
| `dev/preview.html` | Shows the card with mock data, without Home Assistant. |
| `README.md` | User documentation. The Marketplace shows it on the repository page. |
| `images/` | README pictures, icon and logo. |
| `tools/make_icons.py` | Draws the icon and the logo. Needs Pillow. |
| `.github/workflows/validate.yaml` | HACS checks, a syntax check, and a check that a release tag is equal to `CARD_VERSION`. |
| `hacs.json` | Marketplace metadata. |

## Hard rules

- No build step, no dependencies, no framework. The card stays one hand-written file in `dist/`. Do not add a bundler, a package manager or TypeScript.
- A config that works today must keep its look and its behaviour. A new option needs a default that gives the current result.
- Do not hard-code a colour for text or surfaces. Use the theme variables of Home Assistant (`--primary-text-color`, `--secondary-text-color`, `--ha-card-background`, `--card-background-color`), so the card works in light and dark themes.
- Do not commit, push, tag or publish a release unless the owner asks for it.
- Line endings are LF (`.gitattributes`).

## How the card works

- `setConfig` validates the config, fills in the defaults, then calls `_build`, `_layout` and `_update`.
- `_build` writes the shadow DOM from `template()`. It runs on a config change only.
- `_layout` runs when the width of the gauge changes (a `ResizeObserver`). It clears the SVG and calls one draw function for the style: `_drawNeedle`, `_drawSlim`, `_drawFill`, `_drawSegments`, `_drawGlow`, `_drawRing` or `_drawBand`. Each returns the height of the drawing.
- `_update` runs on a state change. It sets the texts, the colour (`--agc-color`), the rotation of the pointers and the dash pattern of the lit paths. It must not build or remove elements.
- `_seat` puts the main value at the height that the drawing asks for. It measures the text baseline, because the place of a baseline depends on the font.

The geometry is in real pixels, not in a `viewBox`. A draw function gets the width and decides what fits: labels at every major tick, at the two ends only, or none. Keep these width thresholds when you change a style, and check narrow cards.

Shared helpers: `_arc` (geometry of an arc), `_gradient`, `_glow`, `_needle`, `_makePointer` (a group that `_update` rotates), `_litPath` (a path that `_update` shows from zero to the value), `_endLabels`.

### To add a style

1. Add it to `STYLE_LABELS` and `NAME_DEFAULTS`, and to `COMPACT` if the second readout goes below the main value.
2. Write `_drawName(svg, defs, width)` and add it to the table in `_layout`.
3. Add the style rules to `STYLE`, under a `.style-name` selector.
4. Add it to `ALL_STYLES` in `dev/preview.html`.
5. Add it to the header comment of the card and to the Styles table in the README.

### To add an option

1. Validate it in `setConfig`, with a default that keeps the current result.
2. Add it to the schema in `getConfigForm`, with a label in `EDITOR_LABELS`. A config that the form cannot show makes Home Assistant fall back to the YAML editor.
3. Add it to the header comment of the card, to the Options table and to the Troubleshooting table in the README.

## Performance

A dashboard can hold many gauges, and power sensors change each second. These rules keep the main thread free:

- No CSS transition on a colour. A colour change is applied at once.
- A transition on a transform or on a dash pattern uses `--agc-time`. `_update` sets that time from the size of the step, and sets it to zero for a step of about one pixel.
- `_update` returns early when nothing that the card shows is different (the `_shown` key).
- Scale numbers grow with `transform: scale()`, not with a change of font size.
- A measurement that forces a layout (`getBoundingClientRect`, `offsetHeight`) is permitted in `_layout` and `_seat` only, not in `_update`.

## How to check a change

There are no automated tests. Do these checks:

1. Run `node --check dist/arc-gauge-card.js`.
2. Open `dev/preview.html` and look at the result. The query parameters are in the comment at the top of that file. Check at minimum:
   - `?style=all` in the dark theme and with `theme=light`
   - narrow rows, for example `?style=all&width=700,480`
   - the options that the change touches, for example `&name_position=top&name_style=box`
3. A headless browser can make the picture: `msedge --headless=new --force-device-scale-factor=2 --virtual-time-budget=8000 --window-size=1032,1800 --screenshot=out.png <file URL of preview.html>`. Chrome takes the same flags. Look at the picture before you report a result.

The preview page uses mock data and stand-ins for `ha-card` and `ha-icon`. It does not prove that the visual editor works. Say so when a change touches `getConfigForm`.

## Documentation

- The README is user documentation in Simplified Technical English: short sentences, one instruction for each step, the same word for the same thing.
- The Marketplace shows the README of the latest release, not of `main`. It leaves out the parts between `<!-- ha-marketplace:exclude-start -->` and `<!-- ha-marketplace:exclude-end -->`. Put content for GitHub only (badges, development notes) between these markers, and all other content outside them.
- Comments in the code say why, not what. Do not write the history of a change in a comment: git has the history.
- When the look of a style changes, make the README pictures again from the preview page, at device scale factor 2: `images/dark.png` and `images/light.png` (default page), `images/narrow.png` (`width=380&cards=1,2`) and `images/styles.png` (`style=all`).

## Release

1. Set `CARD_VERSION` in `dist/arc-gauge-card.js`. Use the same number in the two version strings in the README (`?v=` and `ARC-GAUGE-CARD`).
2. Commit and push to `main`. Wait for the Validate workflow.
3. Publish a GitHub release with a tag that is equal to `CARD_VERSION`, without a `v` prefix. The workflow fails when they are different.

Version numbers: a new option or style is a minor version, a fix is a patch version.

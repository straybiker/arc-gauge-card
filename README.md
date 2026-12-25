![Arc Gauge Card logo](images/logo.png)

# Arc Gauge Card

A dashboard card for Home Assistant. It shows a numeric entity on an arc, with one or two readouts and a name. You can select one of seven styles.

![Five arc gauges in a row, dark theme](images/dark.png)

![The same gauges in the light theme](images/light.png)

<!-- ha-marketplace:exclude-start -->
[![Validate](https://github.com/straybiker/arc-gauge-card/actions/workflows/validate.yaml/badge.svg)](https://github.com/straybiker/arc-gauge-card/actions/workflows/validate.yaml)
[![Release](https://img.shields.io/github/v/release/straybiker/arc-gauge-card)](https://github.com/straybiker/arc-gauge-card/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
<!-- ha-marketplace:exclude-end -->

![The seven styles of the card](images/styles.png)

## Features

- Seven styles: needle, fill, segments, slim needle, glow line, ring and band.
- A second readout with the main value, for example energy today with power.
- A split mode for signed values, for example grid import and export.
- An arc gradient with any number of colour stops. The pointer and the glow take the colour at the value.
- A layout that follows the card width. The gauge stays readable in a row of five and in a narrow phone column.
- A visual editor, and an entry in the card picker with a live preview.
- Light and dark themes. The card uses the colours of your theme.
- One file, no dependencies, no build step.

## Installation

<!-- ha-marketplace:exclude-start -->
### Marketplace (Home Assistant 2026.11 and later)

[![Open your Home Assistant instance and open a repository in the Marketplace.](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=straybiker&repository=arc-gauge-card&category=plugin)

1. Select the button above.
2. Confirm that you want to add `straybiker/arc-gauge-card` as a custom repository.
3. Select **Download**.
4. Reload the browser page.

The Marketplace adds the dashboard resource for you.

### HACS (Home Assistant before 2026.11)

1. Open HACS.
2. Select the three dots in the top-right corner, then **Custom repositories**.
3. Enter `https://github.com/straybiker/arc-gauge-card`, select the type **Dashboard**, and select **Add**.
4. Find **Arc Gauge Card** in the list and select **Download**.
5. Reload the browser page.

### Manual

1. Download `arc-gauge-card.js` from the [latest release](https://github.com/straybiker/arc-gauge-card/releases/latest), or from the `dist` folder.
2. Copy the file to `/config/www/arc-gauge-card.js`.
3. Go to **Settings > Dashboards**, select the three dots, then **Resources**.
4. Add the URL `/local/arc-gauge-card.js?v=1.3.2` with the type **JavaScript module**.
5. Reload the browser page.

Home Assistant caches files in `/local/` for 31 days. After each manual update, change the number after `?v=`. If you do not, browsers keep the old file.
<!-- ha-marketplace:exclude-end -->

## Use

Open a dashboard in edit mode, select **Add card**, and search for **Arc Gauge Card**. The visual editor shows all options.

You can also write the configuration in YAML:

```yaml
type: custom:arc-gauge-card
entity: sensor.house_power
name: House
min: 0
max: 5000
```

A tap on the card opens the more-info dialog of the entity. A tap on the second readout opens the dialog of the second entity.

## Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `type` | string | Required | `custom:arc-gauge-card` |
| `entity` | string | Required | An entity with a numeric state. |
| `name` | string | Friendly name of the entity | The name on the card. |
| `name_position` | string | `top` for the `fill` style, else `bottom` | The place of the name: `top` (top left) or `bottom`. |
| `name_style` | string | `box` for the `needle` and `slim` styles, else `plain` | The look of the name: `box` (a coloured box around the name) or `plain` (text only). |
| `style` | string | `needle` | The look of the gauge. See [Styles](#styles). |
| `min` | number | `0` | The value at the left end of the arc. |
| `max` | number | `100` | The value at the right end of the arc. Must be greater than `min`. |
| `unit` | string | Unit of the entity | The unit after the main value. |
| `decimals` | number | `0` | The number of decimals of the main value. |
| `colors` | list of strings | `['#90caf9', '#1e88e5']` | The colour stops of the arc, from left to right. |
| `secondary` | object | None | A second readout. See the table below. |
| `split` | boolean | `false` | Shows the direction of a signed value. See [Split mode](#split-mode). |

Options of `secondary`:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `entity` | string | Required | An entity with a numeric state. |
| `unit` | string | Unit of the entity | The unit after the second value. |
| `decimals` | number | `1` for a value below 10 that is not a whole number, else `0` | The number of decimals of the second value. |

## Styles

| Style | Description |
| --- | --- |
| `needle` | A needle below the arc, a label at each major tick, two readouts side by side and the name in a coloured box. |
| `fill` | The arc fills up to the value. A knob shows the value. The name is at the top left. |
| `segments` | Separate bars light up to the value. A longer bar shows the value. |
| `slim` | The layout of `needle`, with a hairline needle and fewer marks. |
| `glow` | A thin lit line with a band of light below it and a bright dot at the value. |
| `ring` | A 240 degree ring with the readouts in the middle. The digits of the main value are on the centre of the ring, with the unit beside them. |
| `band` | A band with ticks between two coloured lines, and a short, slender needle that stops just below the band. A line in the band trails the needle from zero, dim at zero and bright at the needle. A soft glow follows the needle below the band and lights up the lower line. The minimum and the maximum are below the two ends of the band. The scale numbers between them grow when the needle comes near. |

The styles `fill`, `segments`, `glow`, `ring` and `band` show the second readout below the main value. The first four are lower than `needle` and `slim`, and show only the two end values of the scale.

On a scale that has negative and positive values, these five styles light up the arc from zero to the value.

```yaml
type: custom:arc-gauge-card
entity: sensor.solar_power
name: Solar
style: glow
max: 7000
```

## Examples

### Power and energy today

```yaml
type: custom:arc-gauge-card
entity: sensor.solar_power
name: Solar
min: 0
max: 7000
colors:
  - '#fff59d'
  - '#fbc02d'
secondary:
  entity: sensor.solar_energy_today
  decimals: 1
```

### Split mode

Use split mode for an entity that is positive in one direction and negative in the other, for example grid power. The pointer shows the signed value.

- In the styles `needle` and `slim`, the left readout shows the positive part with an import icon. The right readout shows the negative part with an export icon.
- In the other styles, one readout shows the value without its sign. An import icon or an export icon shows the direction.

```yaml
type: custom:arc-gauge-card
entity: sensor.grid_power
name: Grid
min: -6000
max: 6000
colors:
  - '#43a047'
  - '#e0e0e0'
  - '#e53935'
split: true
```

In split mode the card does not show `secondary`.

### Battery level with more than two colours

```yaml
type: custom:arc-gauge-card
entity: sensor.car_battery
name: Car battery
min: 0
max: 100
colors:
  - '#e53935'
  - '#fb8c00'
  - '#fdd835'
  - '#43a047'
secondary:
  entity: sensor.car_range
```

### A row of gauges

```yaml
type: horizontal-stack
cards:
  - type: custom:arc-gauge-card
    entity: sensor.house_power
    name: House
    max: 5000
  - type: custom:arc-gauge-card
    entity: sensor.solar_power
    name: Solar
    max: 7000
  - type: custom:arc-gauge-card
    entity: sensor.grid_power
    name: Grid
    min: -6000
    max: 6000
    split: true
```

All cards in a row get the same height, and the pills align.

## Behaviour

### Colours

Write the colour stops as hex values: `#rgb` or `#rrggbb`. The card blends hex stops, so the pill and the glow change smoothly with the value.

Other CSS colours, for example `var(--primary-color)`, work on the arc. The card cannot blend them. The pill, the pointer and the glow then take the colour of the nearest stop.

### Width

The card draws the gauge again each time its width changes.

![Two gauges in a 380 px wide row](images/narrow.png)

The `needle` style changes its scale labels with the width:

| Gauge width | Scale labels |
| --- | --- |
| 130 px or more | A label at each major tick. |
| 70 px to 129 px | Labels at the two ends and at zero. Values from 1000 show as `1k`. |
| Less than 70 px | No labels. |

The other styles always show values from 1000 as `1k`. They hide the labels when the gauge is too narrow for them.

In a `needle` or `slim` card that is 150 px wide or less, the second readout goes below the main value. In a narrow `ring` card, the readouts go below the ring.

In a sections view the card takes 6 columns and 3 rows by default. The minimum is 3 columns.

### Values

- A value below `min` or above `max` puts the pointer at the end of the arc. The readout shows the real value.
- If the entity is unavailable or its state is not a number, the readout shows `—` and the pointer fades.
- Numbers follow the number format of your Home Assistant user profile.
- The pointer moves in 0.2 to 0.9 seconds. The time follows the size of the step, and a step of about one pixel has no animation.
- The gauge does not animate when the operating system asks for reduced motion.

### Theme

The card reads these theme variables: `--primary-text-color`, `--secondary-text-color`, `--primary-color` and `--card-background-color`. The background comes from the standard card of your theme.

## Troubleshooting

| Problem | Solution |
| --- | --- |
| "Custom element doesn't exist: arc-gauge-card" | The resource did not load. Check the resource URL and its type, then reload the page. In the Companion app, reset the frontend cache. |
| The card looks the same after an update | The browser uses the cached file. Reload the page without cache. For a manual installation, change the number after `?v=`. |
| The visual editor shows the YAML editor | `colors` must be a list. `secondary` must be an object with an `entity` key. |
| "max must be greater than min" | Set `max` to a value above `min`. |
| "style must be one of" | Use one of the style names in [Styles](#styles). |
| "name_position must be top or bottom" | Use `top` or `bottom`. |
| "name_style must be box or plain" | Use `box` or `plain`. |

The browser console shows the loaded version: `ARC-GAUGE-CARD 1.3.2`.

Tested with Home Assistant 2026.11.

<!-- ha-marketplace:exclude-start -->
## Development

The card is one plain JavaScript file: [`dist/arc-gauge-card.js`](dist/arc-gauge-card.js). There is no build step.

Open [`dev/preview.html`](dev/preview.html) in a browser to see the card with mock data, without Home Assistant. Query parameters set the theme, the row width and the cards:

```text
dev/preview.html?theme=light&width=380&cards=1,2
dev/preview.html?style=all
```

To make a release:

1. Set `CARD_VERSION` in `dist/arc-gauge-card.js`.
2. Commit and push.
3. Publish a GitHub release with a tag that is equal to `CARD_VERSION`, for example `1.1.0`.

The Validate workflow runs the HACS repository checks and compares the tag with `CARD_VERSION`.

`tools/make_icons.py` draws the icon and the logo in the `images` folder. It needs Pillow.

Issues and pull requests are welcome.
<!-- ha-marketplace:exclude-end -->

## Credits

The arc gauge is the idea of Johan Kuipers.

## License

[MIT](LICENSE)

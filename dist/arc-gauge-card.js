/*
 * Arc Gauge Card: an arc gauge with seven styles, one or two readouts and a name.
 *
 *   type: custom:arc-gauge-card
 *   entity: sensor.power              # required, numeric state
 *   name: House                       # default: friendly name
 *   name_position: bottom             # top (top left) or bottom
 *   name_style: box                   # box or plain
 *   style: needle                     # needle, fill, segments, slim, glow, ring, band
 *   min: 0
 *   max: 8000
 *   unit: W                           # default: unit of the entity
 *   decimals: 0
 *   colors: ['#90caf9', '#1e88e5']    # gradient stops, left to right
 *   secondary:                        # optional second readout
 *     entity: sensor.energy_today
 *     unit: kWh
 *     decimals: 1
 *   split: true                       # signed entity: shows the direction
 *
 * The geometry is drawn in real pixels and redrawn on resize, not scaled
 * through a viewBox, so labels keep a readable size in narrow cards.
 *
 * Documentation: https://github.com/straybiker/arc-gauge-card
 */

// Must match the tag of the GitHub release.
const CARD_VERSION = '1.3.2';
const SVG_NS = 'http://www.w3.org/2000/svg';
const HALF_SWEEP = (42 * Math.PI) / 180;
const RING_HALF_SWEEP = (120 * Math.PI) / 180;
const STEP_MULTIPLIERS = [1, 2, 2.5, 3, 4, 5, 6, 8];
const DEFAULT_COLORS = ['#90caf9', '#1e88e5'];
const UNAVAILABLE = '—';
const STYLE_LABELS = {
  needle: 'Needle',
  fill: 'Fill',
  segments: 'Segments',
  slim: 'Slim needle',
  glow: 'Glow line',
  ring: 'Ring',
  band: 'Band',
};
const STYLES = Object.keys(STYLE_LABELS);
// Styles that show the readouts one below the other, in the bow of the arc.
const COMPACT = ['fill', 'segments', 'glow', 'ring', 'band'];
// The place and the look of the name, when the config does not set them.
const NAME_DEFAULTS = {
  needle: ['bottom', 'box'],
  fill: ['top', 'plain'],
  segments: ['bottom', 'plain'],
  slim: ['bottom', 'box'],
  glow: ['bottom', 'plain'],
  ring: ['bottom', 'plain'],
  band: ['bottom', 'plain'],
};
const NAME_POSITIONS = { top: 'Top left', bottom: 'Bottom' };
const NAME_STYLES = { box: 'Coloured box', plain: 'Text only' };
const EDITOR_LABELS = {
  style: 'Style',
  name_position: 'Name position',
  name_style: 'Name look',
  min: 'Minimum',
  max: 'Maximum',
  decimals: 'Decimals',
  colors: 'Arc colours',
  split: 'Split a signed value',
  secondary: 'Second value',
};
const EDITOR_HELPERS = {
  colors: 'Hex colours from left to right, for example #90caf9.',
  split: 'For a value that is positive in one direction and negative in the other. The second value is not shown.',
};

let instanceCount = 0;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

function parseHex(color) {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color).trim());
  if (!match) return null;
  let hex = match[1];
  if (hex.length === 3) hex = hex.replace(/./g, '$&$&');
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

// Colour of the gradient at a 0..1 position. Non-hex stops cannot be blended,
// so the nearest stop is returned as written.
function colorAt(colors, fraction) {
  if (colors.length === 1) return colors[0];
  const pos = clamp(fraction, 0, 1) * (colors.length - 1);
  const i = Math.min(Math.floor(pos), colors.length - 2);
  const from = parseHex(colors[i]);
  const to = parseHex(colors[i + 1]);
  if (!from || !to) return colors[Math.round(pos)];
  const t = pos - i;
  return `rgb(${from.map((v, k) => Math.round(v + (to[k] - v) * t)).join(', ')})`;
}

// "11k" fits where "11000" runs off the card.
function shortNumber(value) {
  return Math.abs(value) >= 1000 ? `${+(value / 1000).toFixed(2)}k` : String(+value.toFixed(6));
}

// Picks a round label step that gives at most maxLabels labels. A step that
// lands on both ends of the scale wins over a smaller one that does not.
function tickSteps(min, max, maxLabels) {
  const range = max - min;
  const base = 10 ** Math.floor(Math.log10(range / maxLabels));
  const candidates = [];
  for (const scale of [base, base * 10, base * 100]) {
    for (const multiplier of STEP_MULTIPLIERS) candidates.push({ step: multiplier * scale, multiplier });
  }
  const onStep = (value, step) => Math.abs(value / step - Math.round(value / step)) < 1e-9;
  const count = (step) => Math.floor(max / step + 1e-9) - Math.ceil(min / step - 1e-9) + 1;
  const fitting = candidates.filter((c) => count(c.step) >= 2 && count(c.step) <= maxLabels);
  const pick =
    fitting.find((c) => count(c.step) >= 3 && onStep(min, c.step) && onStep(max, c.step)) ||
    fitting[0] ||
    { step: range, multiplier: 1 };
  const divisions = [3, 6].includes(pick.multiplier) ? 3 : [2, 4, 8].includes(pick.multiplier) ? 4 : 5;
  const minor = pick.step / divisions;
  return { major: pick.step, minor: range / minor > 40 ? pick.step : minor };
}

const STYLE = `
  /* min-height, not height: a percentage height stops a horizontal stack from
     stretching its cards to one height. The host is the size container, so
     every cqw length below follows the card width. */
  :host {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    min-height: 100%;
  }
  ha-card {
    --agc-color: var(--primary-color);
    /* _update sets the time of a transition from the size of the step. */
    --agc-time: 0.9s;
    --agc-surface: var(--ha-card-background, var(--card-background-color, #fff));
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    padding: clamp(4px, 6cqw, 12px) clamp(4px, 4.5cqw, 10px) clamp(6px, 7cqw, 14px);
    overflow: hidden;
    cursor: pointer;
  }
  .gauge { position: relative; width: 100%; line-height: 0; }
  svg { display: block; overflow: visible; }
  .arc { fill: none; stroke-linecap: round; }
  .arc.halo { opacity: 0.12; filter: blur(6px); }
  .arc.track { opacity: 0.18; }
  .arc.dim { stroke: var(--primary-text-color); opacity: 0.14; }
  .arc.soft { opacity: 0.5; filter: blur(5px); }
  .arc.band { stroke-linecap: butt; filter: blur(5px); }
  .arc.flat { stroke-linecap: butt; }
  /* The plate darkens a dark card only. Light text means a dark card, so the
     lightness of the text colour sets how strong the plate is. */
  .arc.plate {
    stroke: oklch(from var(--primary-text-color) 0 0 0 / clamp(0, (l - 0.6) * 0.7, 0.18));
    stroke-linecap: butt;
  }
  .arc.haze { opacity: 0.45; filter: blur(2.5px); }
  .arc.rail { stroke: var(--primary-text-color); stroke-linecap: butt; opacity: 0.6; }
  .grow {
    fill: var(--primary-text-color);
    paint-order: stroke;
    stroke: color-mix(in srgb, var(--agc-surface) 55%, transparent);
    stroke-width: 3px;
    stroke-linejoin: round;
    /* The numbers grow by scale: a change of font size needs a text layout
       on each frame of the transition. */
    transform-box: fill-box;
    transform-origin: center;
    transition: transform calc(var(--agc-time) * 0.6) cubic-bezier(0.3, 0.1, 0.2, 1),
      opacity calc(var(--agc-time) * 0.6);
  }
  .lit {
    transition: stroke-dasharray var(--agc-time) cubic-bezier(0.3, 0.1, 0.2, 1),
      stroke-dashoffset var(--agc-time) cubic-bezier(0.3, 0.1, 0.2, 1), opacity 0.3s;
  }
  .tick { stroke: var(--primary-text-color); stroke-linecap: round; }
  .tick.minor { opacity: 0.4; }
  .tick.major { opacity: 0.9; }
  .tick.faint { opacity: 0.22; }
  .tick.soft { opacity: 0.5; }
  .tick.mid { opacity: 0.7; }
  .label { fill: var(--primary-text-color); opacity: 0.85; }
  .scale { fill: var(--secondary-text-color); }
  .seg { stroke: var(--primary-text-color); stroke-linecap: round; opacity: 0.14; transition: opacity 0.4s; }
  .seg.on { opacity: 1; }
  .marker { stroke: var(--agc-color); stroke-linecap: round; }
  .knob { fill: var(--agc-color); stroke: var(--agc-surface); }
  .dot { fill: var(--primary-text-color); stroke: var(--agc-surface); }
  .ink { fill: var(--primary-text-color); }
  .spot { fill: var(--agc-color); opacity: 0.55; filter: blur(4px); }
  .pointer { transition: transform var(--agc-time) cubic-bezier(0.3, 0.1, 0.2, 1), opacity 0.3s; }
  .needle { filter: drop-shadow(0 0 3px color-mix(in srgb, var(--primary-text-color) 25%, transparent)); }
  .needle polygon { fill: var(--primary-text-color); }
  .needle .shade { opacity: 0.55; }
  .bar { fill: var(--primary-text-color); stroke: var(--primary-text-color); stroke-linejoin: round; opacity: 0.9; }
  .glow stop, .light stop { stop-color: var(--agc-color); }
  .hot stop { stop-color: color-mix(in srgb, var(--agc-color) 60%, #fff); }
  .fade stop { stop-color: var(--primary-text-color); }
  ha-card.unavailable .pointer { opacity: 0.2; }
  ha-card.unavailable .lit { opacity: 0; }

  .values {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
    padding: 0 3.5cqw;
    margin-top: 4px;
  }
  .values.single { justify-content: center; }
  .value {
    display: flex;
    align-items: baseline;
    min-width: 0;
    white-space: nowrap;
    color: var(--primary-text-color);
    font-size: clamp(15px, 9.3cqw, 36px);
    font-weight: 700;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
  }
  .value[hidden] { display: none; }
  .unit {
    margin-left: 0.3em;
    font-size: max(0.45em, 10px);
    font-weight: 500;
    color: var(--secondary-text-color);
  }
  ha-icon {
    --mdc-icon-size: 0.6em;
    align-self: center;
    margin-right: 0.25em;
    color: var(--secondary-text-color);
  }
  ha-icon[hidden] { display: none; }

  /* The name is at the top left, or pinned to the bottom, so that names line
     up across the cards of one row. */
  .name-row { display: flex; min-width: 0; }
  .name-row.top { margin-bottom: 6px; padding: 0 2px; }
  .name-row.bottom { justify-content: center; margin-top: auto; padding-top: 8px; }
  .style-needle .name-row.bottom, .style-slim .name-row.bottom { padding-top: clamp(6px, 3cqw, 14px); }
  .style-ring .name-row.bottom { padding-top: 0; }
  .name {
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--primary-text-color);
    font-size: clamp(9px, 6.4cqw, 13px);
    font-weight: 500;
    line-height: 1.3;
    opacity: 0.85;
  }
  .name-row.top .name:not(.box) { color: var(--secondary-text-color); opacity: 1; }
  .name.box {
    padding: 0.3em 0.8em;
    border: 1px solid color-mix(in srgb, var(--agc-color) 55%, transparent);
    border-radius: 0.7em;
    background: color-mix(in srgb, var(--agc-color) 22%, transparent);
    opacity: 1;
  }
  .style-needle .name.box {
    padding: 0.5em 1em;
    font-size: clamp(9px, 3.9cqw, 15px);
    line-height: normal;
    letter-spacing: 0.02em;
  }
  .style-slim .name.box {
    padding: 0.35em 0.9em;
    border: 0;
    border-radius: 999px;
    background: color-mix(in srgb, var(--agc-color) 16%, transparent);
    line-height: normal;
  }

  /* Too narrow for two readouts side by side: stack them. */
  @container (max-width: 150px) {
    .values { flex-direction: column; align-items: center; gap: 0; padding: 0; }
    .value { font-size: clamp(10px, 13.5cqw, 22px); }
    .value.secondary { font-size: clamp(9px, 9cqw, 14px); }
    .unit { font-size: max(0.5em, 8px); }
    .style-needle .name.box { padding: 0.4em 0.6em; }
  }

  .style-slim .value { font-size: clamp(11px, 10.5cqw, 23px); font-weight: 600; }
  .style-slim .values:not(.split) .value.secondary { font-weight: 400; color: var(--secondary-text-color); }
  .style-needle .values { margin-top: 0; }

  /* Compact styles: the main value with the second value below it. */
  .compact .values {
    position: relative;
    flex-direction: column;
    align-items: center;
    gap: 0;
    padding: 0;
    margin-top: 0;
  }
  .compact .value { font-size: clamp(11px, 13.5cqw, 28px); font-weight: 600; letter-spacing: -0.01em; }
  .compact .value.secondary {
    color: var(--secondary-text-color);
    font-size: clamp(9px, 6.4cqw, 13px);
    font-weight: 400;
    letter-spacing: 0;
    line-height: 1.3;
  }
  .compact .value.secondary .unit { font-size: 1em; font-weight: 400; }
  .style-ring .values { position: absolute; left: 0; right: 0; }
  .style-ring .values.below { position: static; margin-top: 2px; }
  .style-ring .value.primary { font-size: clamp(11px, 12cqw, 25px); }
  /* The digits are on the centre of the ring, not the digits and the unit
     together. The side columns are equal while there is room. A long value
     moves aside, so that the unit stays off the ring. */
  .style-ring .values:not(.below) .value.primary { display: grid; grid-template-columns: 1fr auto 1fr; }
  .style-ring .value.primary > * { grid-row: 1; }
  .style-ring .value.primary ha-icon { grid-column: 1; justify-self: end; }
  .style-ring .value.primary .num, .style-ring .value.primary .base { grid-column: 2; }
  .style-ring .value.primary .unit { grid-column: 3; justify-self: start; }
  /* A smaller value leaves free space between it and the band. */
  .style-band .value.primary { font-size: clamp(11px, 11cqw, 23px); }
  .style-band .value.secondary { font-size: clamp(9px, 5.25cqw, 10.6px); }

  @media (prefers-reduced-motion: reduce) {
    .pointer, .lit, .seg, .grow { transition: none; }
  }
`;

const READOUT = (name) => `
  <div class="value ${name}">
    <ha-icon hidden></ha-icon><span class="num"></span><span class="unit"></span><span class="base"></span>
  </div>`;
const VALUES = `<div class="values">${READOUT('primary')}${READOUT('secondary')}</div>`;
const GAUGE = '<svg aria-hidden="true"></svg>';

function template({ style, namePosition, nameStyle }) {
  const name = `<div class="name-row ${namePosition}"><span class="name${nameStyle === 'box' ? ' box' : ''}"></span></div>`;
  // The readouts of the ring go inside it.
  const gauge = style === 'ring' ? `<div class="gauge">${GAUGE}${VALUES}</div>` : `<div class="gauge">${GAUGE}</div>${VALUES}`;
  const body = namePosition === 'top' ? name + gauge : gauge + name;
  const compact = COMPACT.includes(style) ? ' compact' : '';
  return `<style>${STYLE}</style><ha-card class="style-${style}${compact}">${body}</ha-card>`;
}

class ArcGaugeCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._id = `agc-${++instanceCount}`;
    this._resizeObserver = new ResizeObserver(() => this._layout());
    // A font that loads late moves the baseline of the readouts.
    document.fonts?.ready.then(() => this._seat());
  }

  // The card picker builds its preview from this, so it needs a real entity.
  static getStubConfig(hass) {
    const power = Object.values(hass?.states ?? {}).find(
      (s) =>
        s.entity_id.startsWith('sensor.') &&
        s.attributes.device_class === 'power' &&
        Number.isFinite(Number(s.state))
    );
    return { entity: power?.entity_id ?? '', min: 0, max: 5000 };
  }

  // Home Assistant renders this schema as the visual editor. A label left
  // undefined falls back to HA's own translated label for that field name.
  static getConfigForm() {
    const decimals = { name: 'decimals', selector: { number: { mode: 'box', min: 0, max: 4, step: 1 } } };
    const options = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));
    return {
      schema: [
        { name: 'entity', required: true, selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
        { name: 'name', selector: { text: {} } },
        {
          type: 'grid',
          name: '',
          schema: [
            { name: 'name_position', selector: { select: { mode: 'dropdown', options: options(NAME_POSITIONS) } } },
            { name: 'name_style', selector: { select: { mode: 'dropdown', options: options(NAME_STYLES) } } },
          ],
        },
        {
          name: 'style',
          selector: {
            select: { mode: 'dropdown', options: options(STYLE_LABELS) },
          },
        },
        {
          type: 'grid',
          name: '',
          schema: [
            { name: 'min', selector: { number: { mode: 'box', step: 'any' } } },
            { name: 'max', selector: { number: { mode: 'box', step: 'any' } } },
            { name: 'unit', selector: { text: {} } },
            decimals,
          ],
        },
        { name: 'colors', selector: { text: { multiple: true } } },
        { name: 'split', selector: { boolean: {} } },
        {
          name: 'secondary',
          type: 'expandable',
          title: EDITOR_LABELS.secondary,
          schema: [
            { name: 'entity', selector: { entity: {} } },
            { type: 'grid', name: '', schema: [{ name: 'unit', selector: { text: {} } }, decimals] },
          ],
        },
      ],
      computeLabel: (schema) => EDITOR_LABELS[schema.name],
      computeHelper: (schema) => EDITOR_HELPERS[schema.name],
      // A config the form cannot show makes HA fall back to the YAML editor.
      assertConfig: (config) => {
        if (typeof config.secondary === 'string') {
          throw new Error('The visual editor needs "secondary" as an object with an "entity" key.');
        }
        if (config.colors !== undefined && !Array.isArray(config.colors)) {
          throw new Error('"colors" must be a list.');
        }
      },
    };
  }

  setConfig(config) {
    if (!config || !config.entity) throw new Error('arc-gauge-card: "entity" is required');
    const min = Number(config.min ?? 0);
    const max = Number(config.max ?? 100);
    if (!(max > min)) throw new Error('arc-gauge-card: "max" must be greater than "min"');
    const style = config.style ?? 'needle';
    if (!STYLES.includes(style)) {
      throw new Error(`arc-gauge-card: "style" must be one of: ${STYLES.join(', ')}`);
    }
    const [defaultPosition, defaultLook] = NAME_DEFAULTS[style];
    const namePosition = config.name_position ?? defaultPosition;
    if (!(namePosition in NAME_POSITIONS)) throw new Error('arc-gauge-card: "name_position" must be top or bottom');
    const nameStyle = config.name_style ?? defaultLook;
    if (!(nameStyle in NAME_STYLES)) throw new Error('arc-gauge-card: "name_style" must be box or plain');
    const colors =
      Array.isArray(config.colors) && config.colors.length ? config.colors.map(String) : DEFAULT_COLORS;
    const secondary = typeof config.secondary === 'string' ? { entity: config.secondary } : config.secondary;
    this._config = { ...config, min, max, colors, secondary, style, namePosition, nameStyle };
    this._build();
    this._layout();
    this._update();
  }

  set hass(hass) {
    const previous = this._hass;
    this._hass = hass;
    if (!this._config) return;
    const ids = [this._config.entity, this._config.secondary?.entity].filter(Boolean);
    const changed =
      !previous ||
      previous.locale !== hass.locale ||
      ids.some((id) => previous.states[id] !== hass.states[id]);
    if (changed) this._update();
  }

  connectedCallback() {
    if (this._gauge) this._resizeObserver.observe(this._gauge);
  }

  disconnectedCallback() {
    this._resizeObserver.disconnect();
  }

  getCardSize() {
    return 3;
  }

  getGridOptions() {
    const compact = COMPACT.includes(this._config?.style);
    return { columns: 6, rows: 3, min_columns: 3, min_rows: compact ? 2 : 3 };
  }

  _build() {
    const root = this.shadowRoot;
    root.innerHTML = template(this._config);
    this._card = root.querySelector('ha-card');
    this._gauge = root.querySelector('.gauge');
    this._svg = root.querySelector('svg');
    this._values = root.querySelector('.values');
    this._primary = root.querySelector('.primary');
    this._secondary = root.querySelector('.secondary');
    this._name = root.querySelector('.name');
    this._nameRow = root.querySelector('.name-row');
    this._seatAt = null;
    this._pointers = [];
    this._lit = [];
    this._segments = null;
    this._labels = null;
    this._fades = null;
    this._shown = null;
    this._width = 0;

    this._card.addEventListener('click', () => this._moreInfo(this._config.entity));
    this._secondary.addEventListener('click', (ev) => {
      const entity = this._config.secondary?.entity;
      if (!entity || this._config.split) return;
      ev.stopPropagation();
      this._moreInfo(entity);
    });

    this._resizeObserver.disconnect();
    if (this.isConnected) this._resizeObserver.observe(this._gauge);
  }

  _moreInfo(entityId) {
    this.dispatchEvent(
      new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true })
    );
  }

  _layout() {
    if (!this._gauge) return;
    const width = Math.floor(this._gauge.clientWidth);
    if (!width || width === this._width) return;
    this._width = width;
    this._pointers = [];
    this._lit = [];
    this._segments = null;
    this._labels = null;
    this._fades = null;
    this._shown = null;
    this._seatAt = null;

    const svg = this._svg;
    svg.replaceChildren();
    const defs = svgEl('defs');
    svg.append(defs);
    const draw = {
      needle: this._drawNeedle,
      fill: this._drawFill,
      segments: this._drawSegments,
      slim: this._drawSlim,
      glow: this._drawGlow,
      ring: this._drawRing,
      band: this._drawBand,
    }[this._config.style];
    const height = draw.call(this, svg, defs, width);
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    this._height = height;
    this._update();
    this._seat();
  }

  // Geometry of an arc that is symmetric around the top of its circle. Angles
  // run clockwise from the top. A fraction is a 0..1 position on the scale.
  _arc(width, { half = HALF_SWEEP, side = 0, top, radius }) {
    const r = radius ?? Math.max(30, width - side) / (2 * Math.sin(half));
    const cx = width / 2;
    const cy = top + r;
    const point = (angle, rr = r) => [cx + rr * Math.sin(angle), cy - rr * Math.cos(angle)];
    this._half = half;
    return {
      cx, cy, r, top, half, point,
      angle: (fraction) => (2 * fraction - 1) * half,
      span: half <= Math.PI / 2 ? r * Math.sin(half) : r,
      bottom: cy - r * Math.cos(half),
      length: (rr = r) => 2 * half * rr,
      d: (rr = r) => {
        const [x0, y0] = point(-half, rr);
        const [x1, y1] = point(half, rr);
        return `M ${x0} ${y0} A ${rr} ${rr} 0 ${half > Math.PI / 2 ? 1 : 0} 1 ${x1} ${y1}`;
      },
    };
  }

  // The arc colours as a horizontal gradient between two x positions.
  _gradient(defs, x1, x2) {
    const { colors } = this._config;
    const id = `${this._id}-arc`;
    const gradient = svgEl('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1, x2, y1: 0, y2: 0 });
    colors.forEach((color, i) => {
      const stop = svgEl('stop', { offset: colors.length === 1 ? 0 : i / (colors.length - 1) });
      stop.style.stopColor = color;
      gradient.append(stop);
    });
    defs.append(gradient);
    return `url(#${id})`;
  }

  // A soft spot of light that hangs from the arc at the needle tip. The stops
  // follow a bell curve: a linear fade shows a visible edge. The clip keeps
  // the light below the arc line. It is a circle around the pivot, so it keeps
  // its shape when the pointer group rotates.
  _glow(defs, cx, cy, clipRadius, stops = [[0, 0.55], [0.2, 0.4], [0.4, 0.22], [0.6, 0.09], [0.8, 0.02], [1, 0]]) {
    const glow = svgEl('radialGradient', { id: `${this._id}-glow`, class: 'glow' });
    stops.forEach(([offset, opacity]) =>
      glow.append(svgEl('stop', { offset, 'stop-opacity': opacity }))
    );
    const clip = svgEl('clipPath', { id: `${this._id}-clip` });
    clip.append(svgEl('circle', { cx, cy, r: clipRadius }));
    defs.append(glow, clip);
    return { fill: `url(#${this._id}-glow)`, 'clip-path': `url(#${this._id}-clip)` };
  }

  // A tapered needle that points up, in a light and a shaded half.
  _needle(cx, tipY, baseY, half) {
    const needle = svgEl('g', { class: 'needle' });
    needle.append(
      svgEl('polygon', { points: `${cx},${tipY} ${cx},${baseY} ${cx - half},${baseY}` }),
      svgEl('polygon', { class: 'shade', points: `${cx},${tipY} ${cx + half},${baseY} ${cx},${baseY}` })
    );
    return needle;
  }

  // A group that _update rotates around the pivot to the value.
  _makePointer(cx, cy) {
    const pointer = svgEl('g', { class: 'pointer' });
    pointer.style.transformOrigin = `${cx}px ${cy}px`;
    this._pointers.push(pointer);
    return pointer;
  }

  // A path over the full sweep. _update shows only the part between zero and
  // the value, with a dash pattern, so a change of value can animate.
  _litPath(g, attrs, radius = g.r) {
    const el = svgEl('path', { class: 'arc lit', d: g.d(radius), ...attrs });
    this._lit.push({ el, length: g.length(radius) });
    return el;
  }

  // The two end values of the scale, below the ends of the arc. With `inset`
  // they go below the inner end of a mark that points to the pivot. Returns
  // the height of their baseline.
  _endLabels(svg, g, gap, inset = 0) {
    const { min, max } = this._config;
    const [x0, y0] = g.point(-g.half, g.r - inset);
    const [x1, y1] = g.point(g.half, g.r - inset);
    const left = svgEl('text', {
      class: 'scale', x: x0 - gap, y: y0 + gap + 12, 'font-size': 10, 'text-anchor': inset ? 'middle' : 'start',
    });
    left.textContent = shortNumber(min);
    const right = svgEl('text', {
      class: 'scale', x: x1 + gap, y: y1 + gap + 12, 'font-size': 10, 'text-anchor': inset ? 'middle' : 'end',
    });
    right.textContent = shortNumber(max);
    svg.append(left, right);
    return y0 + gap + 12;
  }

  // Puts the main value at the height that the drawing asks for: on a
  // baseline, with the top of its digits at a height, or with the middle of
  // its digits on a centre. The place of a baseline in its box depends on the
  // font, so it is measured. The empty .base item of the readout lies on that
  // baseline.
  _seat() {
    const values = this._values;
    const seat = this._seatAt;
    if (!values || !seat || !values.offsetHeight) return;
    if (seat.margin !== undefined) {
      values.style.marginTop = `${seat.margin}px`;
      return;
    }
    const base = this._primary.querySelector('.base').getBoundingClientRect().top - values.getBoundingClientRect().top;
    if (seat.baseline !== undefined) {
      values.style.marginTop = `${(seat.baseline - base - this._height).toFixed(1)}px`;
      return;
    }
    // Digits are about 0.71 em high.
    const size = parseFloat(getComputedStyle(this._primary).fontSize);
    if (seat.top !== undefined) {
      values.style.marginTop = `${(seat.top + size * 0.71 - base - this._height).toFixed(1)}px`;
      return;
    }
    const top = seat.centre + size * 0.355 - base;
    values.style.top = `${top.toFixed(1)}px`;
    // The name goes below the readouts, in the opening of the ring. It keeps
    // room for the line of the second value when there is none, so the names
    // of all rings are at one height.
    if (this._config.namePosition === 'bottom') {
      const gap = this._config.nameStyle === 'box' ? 5 : 1;
      const secondLine = clamp(this.clientWidth * 0.064, 9, 13) * 1.3;
      const below = top + this._primary.offsetHeight + secondLine + gap;
      this._nameRow.style.marginTop = `${Math.min(gap + 1, below - this._height).toFixed(1)}px`;
    }
  }

  _drawNeedle(svg, defs, width) {
    const { min, max } = this._config;
    const stroke = clamp(width * 0.024, 3, 8);
    // Labels at every major tick, at the two ends and zero only, or none:
    // whatever the arc has room for.
    const labelMode = width >= 130 ? 'full' : width >= 70 ? 'ends' : 'none';
    // Side room for the rotated labels at both ends of the arc.
    const sideRoom = { full: 32, ends: 24, none: 4 }[labelMode];
    const chord = Math.max(30, width - sideRoom);
    const radius = chord / (2 * Math.sin(HALF_SWEEP));
    const sagitta = radius * (1 - Math.cos(HALF_SWEEP));
    const fontSize = clamp(width * 0.036, 9, 12);
    const top = labelMode === 'none' ? stroke * 2 + 2 : fontSize + 8;
    const needleLength = clamp(width * 0.3, 18, 84);
    const half = clamp(width * 0.017, 2, 6.5);
    // The base of the needle is lowest at the two ends of the scale.
    const height = Math.ceil(top + sagitta + needleLength * Math.cos(HALF_SWEEP) + half * Math.sin(HALF_SWEEP) + 2);
    const cx = width / 2;
    const cy = top + radius;
    const point = (angle, r) => [cx + r * Math.sin(angle), cy - r * Math.cos(angle)];
    const angleOf = (value) => -HALF_SWEEP + 2 * HALF_SWEEP * ((value - min) / (max - min));
    this._half = HALF_SWEEP;

    const paint = this._gradient(defs, cx - chord / 2, cx + chord / 2);
    const glow = this._glow(defs, cx, cy, radius - stroke / 2);

    const [x0, y0] = point(-HALF_SWEEP, radius);
    const [x1, y1] = point(HALF_SWEEP, radius);
    const d = `M ${x0} ${y0} A ${radius} ${radius} 0 0 1 ${x1} ${y1}`;
    svg.append(
      svgEl('path', { class: 'arc halo', d, stroke: paint, 'stroke-width': stroke * 2.6 }),
      svgEl('path', { class: 'arc', d, stroke: paint, 'stroke-width': stroke })
    );

    const maxLabels = width >= 250 ? 6 : width >= 170 ? 4 : 3;
    const { major, minor } = tickSteps(min, max, maxLabels);
    const tickStart = radius - stroke / 2 - 4;
    const isMajor = (value) => Math.abs(value / major - Math.round(value / major)) < 1e-6;
    for (let n = Math.ceil(min / minor - 1e-9); n * minor <= max + 1e-9; n++) {
      const value = n * minor;
      const angle = angleOf(value);
      const big = isMajor(value);
      const [ax, ay] = point(angle, tickStart);
      const [bx, by] = point(angle, tickStart - (big ? 9 : 4.5));
      svg.append(
        svgEl('line', {
          class: `tick ${big ? 'major' : 'minor'}`,
          x1: ax, y1: ay, x2: bx, y2: by,
          'stroke-width': big ? 1.4 : 1,
        })
      );
    }

    const labelValues = [];
    if (labelMode === 'ends') {
      labelValues.push(min, max);
      if (min < 0 && max > 0) labelValues.push(0);
    } else if (labelMode === 'full') {
      for (let n = Math.ceil(min / major - 1e-9); n * major <= max + 1e-9; n++) labelValues.push(n * major);
    }
    // "11k" fits where "11000" runs off the card.
    const labelText = (value) =>
      labelMode === 'ends' && Math.abs(value) >= 1000
        ? `${+(value / 1000).toFixed(1)}k`
        : String(+value.toFixed(6));
    for (const value of labelValues) {
      const angle = angleOf(value);
      const [lx, ly] = point(angle, radius + stroke / 2 + fontSize * 0.5 + 4);
      const label = svgEl('text', {
        class: 'label',
        x: lx, y: ly,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        'font-size': fontSize,
        transform: `rotate(${(angle * 180) / Math.PI} ${lx} ${ly})`,
      });
      label.textContent = labelText(value);
      svg.append(label);
    }

    const pointer = this._makePointer(cx, cy);
    const tipY = cy - radius - 2;
    const baseY = cy - radius + needleLength;
    const glowHalf = clamp(width * 0.12, 8, 34);
    const needle = this._needle(cx, tipY, baseY, half);
    pointer.append(
      // Centred on the arc, so the clip leaves the lower half: narrow, and
      // longest along the needle.
      svgEl('ellipse', { cx, cy: cy - radius, rx: glowHalf, ry: needleLength * 0.75, ...glow }),
      needle
    );
    svg.append(pointer);
    return height;
  }

  // The layout of the needle style, with a hairline needle and fewer marks.
  _drawSlim(svg, defs, width) {
    const { min, max } = this._config;
    const stroke = clamp(width * 0.016, 2, 3);
    const labels = width >= 70;
    const g = this._arc(width, { side: labels ? 30 : 8, top: labels ? 20 : 6 });
    const needle = clamp(width * 0.2, 12, 44);
    const height = Math.ceil(g.bottom + needle * 0.55 + 4);
    const paint = this._gradient(defs, g.cx - g.span, g.cx + g.span);
    const glow = this._glow(defs, g.cx, g.cy, g.r - stroke / 2);
    svg.append(svgEl('path', { class: 'arc', d: g.d(), stroke: paint, 'stroke-width': stroke }));

    const tickStart = g.r - stroke / 2 - 4;
    for (let i = 0; i <= 10; i++) {
      const big = i % 5 === 0;
      const angle = g.angle(i / 10);
      const [ax, ay] = g.point(angle, tickStart);
      const [bx, by] = g.point(angle, tickStart - (big ? 6 : 3));
      svg.append(svgEl('line', { class: `tick ${big ? 'soft' : 'faint'}`, x1: ax, y1: ay, x2: bx, y2: by, 'stroke-width': 1 }));
    }

    if (labels) {
      const values = min < 0 && max > 0 ? [min, 0, max] : [min, max];
      for (const value of values) {
        const angle = g.angle((value - min) / (max - min));
        const [lx, ly] = g.point(angle, g.r + stroke / 2 + 9);
        const label = svgEl('text', {
          class: 'scale',
          x: lx, y: ly,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': 10,
          transform: `rotate(${(angle * 180) / Math.PI} ${lx} ${ly})`,
        });
        label.textContent = shortNumber(value);
        svg.append(label);
      }
    }

    // The needle fades away from the arc.
    const tipY = g.cy - g.r;
    const fade = svgEl('linearGradient', {
      id: `${this._id}-fade`, class: 'fade', gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: tipY, y2: tipY + needle,
    });
    fade.append(svgEl('stop', { offset: 0, 'stop-opacity': 1 }), svgEl('stop', { offset: 1, 'stop-opacity': 0 }));
    defs.append(fade);

    const pointer = this._makePointer(g.cx, g.cy);
    pointer.append(
      svgEl('ellipse', { cx: g.cx, cy: tipY, rx: clamp(width * 0.11, 8, 26), ry: needle * 0.8, ...glow }),
      svgEl('line', {
        x1: g.cx, y1: tipY, x2: g.cx, y2: tipY + needle,
        stroke: `url(#${this._id}-fade)`, 'stroke-width': 1.75, 'stroke-linecap': 'round',
      }),
      svgEl('circle', { class: 'dot', cx: g.cx, cy: tipY, r: clamp(width * 0.024, 3, 4.5), 'stroke-width': 2 })
    );
    svg.append(pointer);
    return height;
  }

  // The arc fills up to the value. A knob replaces the needle.
  _drawFill(svg, defs, width) {
    const stroke = clamp(width * 0.045, 4, 9);
    const labels = width >= 90;
    const g = this._arc(width, { side: stroke * 2 + 6, top: stroke / 2 + 5 });
    const height = Math.ceil(g.bottom + stroke / 2 + (labels ? 16 : 4));
    const paint = this._gradient(defs, g.cx - g.span, g.cx + g.span);
    const pointer = this._makePointer(g.cx, g.cy);
    pointer.append(svgEl('circle', { class: 'knob', cx: g.cx, cy: g.cy - g.r, r: stroke * 0.5 + 3, 'stroke-width': 3 }));
    svg.append(
      svgEl('path', { class: 'arc track', d: g.d(), stroke: paint, 'stroke-width': stroke }),
      this._litPath(g, { stroke: paint, 'stroke-width': stroke }),
      pointer
    );
    const baseline = labels ? this._endLabels(svg, g, stroke / 2) : 0;
    this._seatAt = width >= 130 ? { baseline } : { margin: 2 };
    return height;
  }

  // Separate bars light up to the value. A longer bar marks the value.
  _drawSegments(svg, defs, width) {
    const { colors } = this._config;
    const length = clamp(width * 0.065, 5, 12);
    const labels = width >= 90;
    const g = this._arc(width, { side: 8, top: 6 });
    const height = Math.ceil(g.bottom + length + (labels ? 16 : 2));
    const count = clamp(Math.round(width / 9) * 2 + 1, 15, 41);
    this._segments = [];
    for (let i = 0; i < count; i++) {
      const fraction = i / (count - 1);
      const angle = g.angle(fraction);
      const [ax, ay] = g.point(angle);
      const [bx, by] = g.point(angle, g.r - length);
      const el = svgEl('line', { class: 'seg', x1: ax, y1: ay, x2: bx, y2: by, 'stroke-width': clamp(width * 0.014, 1.5, 2.5) });
      this._segments.push({ el, fraction, color: colorAt(colors, fraction) });
      svg.append(el);
    }
    const pointer = this._makePointer(g.cx, g.cy);
    const tipY = g.cy - g.r;
    pointer.append(
      svgEl('line', { class: 'marker', x1: g.cx, y1: tipY - 3, x2: g.cx, y2: tipY + length + 3, 'stroke-width': clamp(width * 0.017, 2, 3) })
    );
    svg.append(pointer);
    const baseline = labels ? this._endLabels(svg, g, 0, length + 3) : 0;
    this._seatAt = width >= 130 ? { baseline } : { margin: 2 };
    return height;
  }

  // A thin lit line with a band of light below it and a bright dot at the value.
  _drawGlow(svg, defs, width) {
    const labels = width >= 90;
    const g = this._arc(width, { side: 20, top: 10 });
    const height = Math.ceil(g.bottom + (labels ? 18 : 6));
    const paint = this._gradient(defs, g.cx - g.span, g.cx + g.span);

    // The band is a wide stroke below the arc line. It fades toward the pivot.
    // The blur hides its straight ends, and the clip keeps the blurred light
    // below the arc line.
    const band = clamp(width * 0.2, 12, 36);
    const light = svgEl('radialGradient', {
      id: `${this._id}-light`, class: 'light', gradientUnits: 'userSpaceOnUse', cx: g.cx, cy: g.cy, r: g.r,
    });
    light.append(
      svgEl('stop', { offset: (g.r - band) / g.r, 'stop-opacity': 0 }),
      svgEl('stop', { offset: 1, 'stop-opacity': 0.3 })
    );
    const clip = svgEl('clipPath', { id: `${this._id}-clip` });
    clip.append(svgEl('circle', { cx: g.cx, cy: g.cy, r: g.r }));
    defs.append(light, clip);
    const lightBox = svgEl('g', { 'clip-path': `url(#${this._id}-clip)` });
    lightBox.append(
      this._litPath(g, { class: 'arc lit band', stroke: `url(#${this._id}-light)`, 'stroke-width': band }, g.r - band / 2)
    );

    const pointer = this._makePointer(g.cx, g.cy);
    const tipY = g.cy - g.r;
    pointer.append(
      svgEl('circle', { class: 'spot', cx: g.cx, cy: tipY, r: clamp(width * 0.05, 5, 9) }),
      svgEl('circle', { class: 'ink', cx: g.cx, cy: tipY, r: clamp(width * 0.02, 2.5, 3.5) })
    );
    svg.append(
      lightBox,
      svgEl('path', { class: 'arc dim', d: g.d(), 'stroke-width': 2 }),
      this._litPath(g, { class: 'arc lit soft', stroke: paint, 'stroke-width': 8 }),
      this._litPath(g, { stroke: paint, 'stroke-width': 3 }),
      pointer
    );
    const baseline = labels ? this._endLabels(svg, g, 1) : 0;
    this._seatAt = width >= 130 ? { baseline } : { margin: 2 };
    return height;
  }

  // A 240 degree ring with the readouts in the middle.
  _drawRing(svg, defs, width) {
    const { colors } = this._config;
    const stroke = clamp(width * 0.05, 4, 9);
    const radius = clamp((width - stroke) / 2 - 10, 14, 70);
    const g = this._arc(width, { half: RING_HALF_SWEEP, top: stroke / 2 + 2, radius });
    const height = Math.ceil(g.bottom + stroke / 2 + 2);

    // A horizontal gradient puts the wrong colours on a ring. Short pieces
    // take the colour of their position on the scale, and a mask gives them
    // the shape of the track and of the lit part.
    const pieces = () => {
      const group = svgEl('g');
      const count = 48;
      const cap = stroke / 2 / g.r + 0.03;
      for (let i = 0; i < count; i++) {
        const from = g.angle(i / count) - (i === 0 ? cap : 0);
        const to = g.angle((i + 1) / count) + (i === count - 1 ? cap : 0.012);
        const [ax, ay] = g.point(from);
        const [bx, by] = g.point(to);
        group.append(
          svgEl('path', {
            d: `M ${ax} ${ay} A ${g.r} ${g.r} 0 0 1 ${bx} ${by}`,
            fill: 'none',
            stroke: colorAt(colors, (i + 0.5) / count),
            'stroke-width': stroke + 2,
          })
        );
      }
      return group;
    };
    const masked = (name, shape, opacity) => {
      const mask = svgEl('mask', { id: `${this._id}-${name}`, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width, height });
      mask.append(shape);
      defs.append(mask);
      const group = pieces();
      group.setAttribute('mask', `url(#${this._id}-${name})`);
      group.setAttribute('opacity', opacity);
      return group;
    };
    svg.append(
      masked('track', svgEl('path', { class: 'arc', d: g.d(), stroke: '#fff', 'stroke-width': stroke }), 0.18),
      masked('lit', this._litPath(g, { stroke: '#fff', 'stroke-width': stroke }), 1)
    );

    // The readouts go in the ring when it is wide enough: the main value on
    // the centre. A name at the bottom then goes in the opening of the ring.
    const inside = 2 * g.r - stroke >= 84;
    const opening = inside && this._config.namePosition === 'bottom';
    this._values.classList.toggle('below', !inside);
    this._values.style.top = '';
    this._nameRow.style.marginTop = '';
    this._name.style.maxWidth = opening ? `${Math.round(2 * g.r * Math.sin(Math.PI / 3) - stroke - 8)}px` : '';
    this._primary.style.width = inside ? `${Math.floor(2 * g.r - stroke - 6)}px` : '';
    if (inside) this._seatAt = { centre: g.cy };
    return height;
  }

  // A band in two strips between two coloured lines: ticks in the outer
  // strip, and a soft glow in the inner strip. A line between the strips
  // trails the needle from zero: dim at zero, bright at the needle. A plain
  // bar needle crosses the band and stops a short distance below it. A soft
  // glow follows it below the band and lights up the inner strip. The min
  // and max numbers hang below the ends of the band. The numbers between
  // them grow when the needle comes near.
  _drawBand(svg, defs, width) {
    const { min, max } = this._config;
    const band = clamp(width * 0.12, 8, 26);
    const labelMode = width >= 130 ? 'full' : width >= 90 ? 'ends' : 'none';
    const size = clamp(width * 0.055, 8, 11);
    const grown = size * 1.7;
    const g = this._arc(width, { side: labelMode === 'none' ? band + 6 : 28, top: band / 2 + 6 });
    const outer = g.r + band / 2;
    // The trail runs where the two strips meet.
    const middle = outer - band * 0.48;
    const inner = outer - band;
    const line = clamp(width * 0.014, 2, 3);
    // The needle stops a short distance below the band, above the numbers.
    const reach = clamp(width * 0.03, 3, 8);
    const needleLength = band + reach;
    // The digits of a grown number stay clear of the end of the needle.
    const labelRadius = inner - reach - 2.5 - grown * 0.36;
    // The min and max numbers hang below the two ends of the band.
    const endBaseline = g.cy - inner * Math.cos(g.half) + size * 0.72 + 4;
    let height;
    if (labelMode === 'none') {
      // Without numbers the value sits a fixed depth below the band, so a
      // narrow card keeps its height.
      const lowest = Math.min(outer - clamp(width * 0.3, 18, 84), inner);
      height = Math.ceil(g.cy - lowest * Math.cos(g.half) + 3);
      // Clears the margin of a wider layout after a resize.
      this._seatAt = { margin: 0 };
    } else {
      const lowest = Math.min(inner - reach, labelRadius - grown / 2);
      height = Math.ceil(Math.max(g.cy - lowest * Math.cos(g.half), endBaseline) + 3);
      // The digits start a fixed distance below the row of numbers, measured
      // at a quarter of the scale. The place comes from the geometry, not from
      // the numbers of the scale, so all gauges of one width put their value
      // at one height.
      const quarter = g.cy - labelRadius * Math.cos(g.half / 2) + size * 0.36;
      this._seatAt = { top: quarter + width * 0.095 };
    }
    const paint = this._gradient(defs, g.cx - outer * Math.sin(g.half), g.cx + outer * Math.sin(g.half));
    const grey = (level) => `rgb(${Math.round(level * 255)}, ${Math.round(level * 255)}, ${Math.round(level * 255)})`;
    const corners = (...angles) =>
      [[g.cx, g.cy], ...angles.map((angle) => g.point(angle, g.r * 2))].map((c) => c.join(',')).join(' ');
    const masked = (name, ...shapes) => {
      const mask = svgEl('mask', {
        id: `${this._id}-${name}`, maskUnits: 'userSpaceOnUse', x: -width, y: -width, width: width * 3, height: width * 3,
      });
      mask.append(...shapes);
      defs.append(mask);
      return svgEl('g', { mask: `url(#${this._id}-${name})` });
    };
    // A group that fades out over the last `soft` radians at each end of the
    // band. The ramp is straight across the band at `radius`, and eased, so
    // it shows no line where it starts.
    const fadedEnds = (name, soft, radius) => {
      const shapes = [svgEl('polygon', { points: corners(soft - g.half, 0, g.half - soft), fill: '#fff' })];
      for (const side of [-1, 1]) {
        const [x1, y1] = g.point(side * (g.half - soft), radius);
        const [x2, y2] = g.point(side * g.half, radius);
        const id = `${this._id}-${name}${side}`;
        const ease = svgEl('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1, y1, x2, y2 });
        [[0, 1], [0.25, 0.84], [0.5, 0.5], [0.75, 0.16], [1, 0]].forEach(([offset, level]) =>
          ease.append(svgEl('stop', { offset, 'stop-color': grey(level) }))
        );
        defs.append(ease);
        shapes.push(svgEl('polygon', { points: corners(side * (g.half - soft), side * g.half), fill: `url(#${id})` }));
      }
      return masked(name, ...shapes);
    };

    // The glow at the needle is a soft spot below the band. It turns with the
    // needle. The clip and the mask do not turn: the clip keeps the glow off
    // the band, and the mask fades it out toward the two ends.
    const light = this._glow(defs, g.cx, g.cy, inner, [[0, 0.234], [0.2, 0.19], [0.4, 0.124], [0.6, 0.065], [0.8, 0.023], [1, 0]]);
    const depth = clamp(width * 0.33, 13.5, 67.5);
    const spot = this._makePointer(g.cx, g.cy);
    spot.append(
      svgEl('ellipse', { cx: g.cx, cy: g.cy - inner, rx: clamp(width * 0.28, 13.5, 61.5), ry: depth, fill: light.fill })
    );
    const faded = fadedEnds('spot', (24 * Math.PI) / 180, inner - depth / 2);
    faded.append(spot);
    const glow = svgEl('g', { 'clip-path': light['clip-path'] });
    glow.append(faded);

    // The inner strip glows in the arc colours. It is dark below the ticks and
    // brightest at its inner edge, where a thin line closes the band.
    const ramp = svgEl('radialGradient', {
      id: `${this._id}-ramp`, gradientUnits: 'userSpaceOnUse', cx: g.cx, cy: g.cy, r: middle,
    });
    [[inner, 0.8], [inner + (middle - inner) * 0.3, 0.5], [inner + (middle - inner) * 0.65, 0.2], [middle, 0]].forEach(
      ([radius, level]) => ramp.append(svgEl('stop', { offset: radius / middle, 'stop-color': grey(level) }))
    );
    defs.append(ramp);
    const strip = masked('fall', svgEl('circle', { cx: g.cx, cy: g.cy, r: middle, fill: `url(#${this._id}-ramp)` }));
    strip.setAttribute('opacity', 0.4);
    strip.append(
      svgEl('path', { class: 'arc flat', d: g.d((middle + inner) / 2), stroke: paint, 'stroke-width': middle - inner })
    );
    // Where the glow of the needle meets the thin line that closes the band,
    // that line is brighter: a sharp core and a blurred halo. Each spot turns
    // with the needle. The masks do not turn: they keep each spot on the line.
    // The stops follow a bell curve, so the light fades in with no edge.
    const hot = svgEl('radialGradient', { id: `${this._id}-hotlight`, class: 'hot' });
    [[0, 1], [0.15, 0.92], [0.3, 0.75], [0.45, 0.52], [0.6, 0.3], [0.75, 0.13], [0.9, 0.03], [1, 0]].forEach(
      ([offset, opacity]) => hot.append(svgEl('stop', { offset, 'stop-opacity': opacity }))
    );
    defs.append(hot);
    const onLine = (name, lineWidth, opacity, blur) => {
      const spot = this._makePointer(g.cx, g.cy);
      spot.append(svgEl('ellipse', {
        cx: g.cx, cy: g.cy - inner, rx: clamp(width * 0.14, 12, 44), ry: band, fill: `url(#${this._id}-hotlight)`,
      }));
      const group = masked(name, svgEl('path', {
        d: g.d(inner), fill: 'none', stroke: '#fff', 'stroke-width': lineWidth,
      }));
      group.setAttribute('opacity', opacity);
      if (blur) group.style.filter = `blur(${blur}px)`;
      group.append(spot);
      return group;
    };
    const onStrip = svgEl('g');
    onStrip.append(onLine('hothalo', 6, 0.55, 2), onLine('hot', 1.8, 0.9, 0));
    // The plate lies under both strips, so the glow rises from it with no
    // edge. The plate and the strip fade out at the two ends of the band.
    const body = fadedEnds('body', (6 * Math.PI) / 180, g.r);
    body.append(svgEl('path', { class: 'arc plate', d: g.d((outer + inner) / 2), 'stroke-width': outer - inner }), strip);

    // Each line has a blurred copy below it, for a soft edge.
    svg.append(
      glow,
      body,
      svgEl('path', { class: 'arc haze', d: g.d(outer), stroke: paint, 'stroke-width': line * 2.3 }),
      svgEl('path', { class: 'arc', d: g.d(outer), stroke: paint, 'stroke-width': line * 0.95 }),
      svgEl('path', { class: 'arc haze', d: g.d(inner), stroke: paint, 'stroke-width': 4 }),
      svgEl('path', { class: 'arc', d: g.d(inner), stroke: paint, 'stroke-width': 1, opacity: 0.75 }),
      onStrip
    );

    // The ticks hang from the outer edge.
    const maxLabels = width >= 250 ? 6 : width >= 170 ? 4 : 3;
    const { major, minor } = tickSteps(min, max, maxLabels);
    const isMajor = (value) => Math.abs(value / major - Math.round(value / major)) < 1e-6;
    const tickStart = outer - line / 2 - 1.5;
    const room = tickStart - middle - 2;
    // A hairline joins the ticks.
    svg.append(svgEl('path', { class: 'arc rail', d: g.d(tickStart), 'stroke-width': 0.75 }));
    for (let n = Math.ceil(min / minor - 1e-9); n * minor <= max + 1e-9; n++) {
      const value = n * minor;
      const big = isMajor(value);
      const angle = g.angle((value - min) / (max - min));
      const [ax, ay] = g.point(angle, tickStart);
      const [bx, by] = g.point(angle, tickStart - room * (big ? 0.85 : 0.45));
      svg.append(
        svgEl('line', { class: `tick ${big ? 'mid' : 'faint'}`, x1: ax, y1: ay, x2: bx, y2: by, 'stroke-width': big ? 1.2 : 1 })
      );
    }

    // The trail starts at zero and grows brighter toward the needle. On a
    // shallow arc a horizontal gradient does that: _update puts its start at
    // zero and its end at the needle.
    const fade = svgEl('linearGradient', {
      id: `${this._id}-trail`, class: 'light', gradientUnits: 'userSpaceOnUse', y1: 0, y2: 0,
    });
    [[0, 0.1], [0.5, 0.4], [1, 1]].forEach(([offset, opacity]) =>
      fade.append(svgEl('stop', { offset, 'stop-opacity': opacity }))
    );
    defs.append(fade);
    this._fades = [{ el: fade, cx: g.cx, radius: middle }];
    const trail = clamp(width * 0.0192, 2, 3.6);
    svg.append(
      this._litPath(g, { class: 'arc lit flat haze', stroke: `url(#${this._id}-trail)`, 'stroke-width': trail * 2.4 }, middle),
      this._litPath(g, { class: 'arc lit flat', stroke: `url(#${this._id}-trail)`, 'stroke-width': trail * 0.8 }, middle)
    );

    // A slender needle in one colour: thin at the tip, which stops at the
    // outer line, and wider toward its inner end.
    const tipY = g.cy - outer + line / 2;
    const baseY = g.cy - outer + needleLength;
    const wide = clamp(width * 0.0058, 1, 2.4);
    const thin = wide * 0.15;
    const pointer = this._makePointer(g.cx, g.cy);
    pointer.append(svgEl('polygon', {
      class: 'bar',
      points: `${g.cx - thin},${tipY} ${g.cx + thin},${tipY} ${g.cx + wide},${baseY} ${g.cx - wide},${baseY}`,
      'stroke-width': 0.6,
    }));
    svg.append(pointer);

    // The min and max numbers do not grow. They are centred below the middle
    // of each end of the band, clear of the end of its inner line.
    if (labelMode !== 'none') {
      for (const [value, side] of [[min, -1], [max, 1]]) {
        const [x] = g.point(side * g.half, g.r);
        const el = svgEl('text', { class: 'scale', x, y: endBaseline, 'font-size': size, 'text-anchor': 'middle' });
        el.textContent = shortNumber(value);
        svg.append(el);
      }
    }

    // The numbers between min and max go on top of the needle. Their soft
    // outline keeps them readable where the needle passes.
    const values = [];
    const between = (value) => value > min + 1e-9 && value < max - 1e-9;
    if (labelMode === 'ends') {
      if (between(0)) values.push(0);
    } else if (labelMode === 'full') {
      for (let n = Math.ceil(min / major - 1e-9); n * major <= max + 1e-9; n++) {
        if (between(n * major)) values.push(n * major);
      }
    }
    // The distance, as a part of the scale, at which a number starts to grow.
    const near = labelMode === 'full' ? major / (max - min) : 0.4;
    this._labels = [];
    for (const value of values) {
      const fraction = (value - min) / (max - min);
      const [lx, ly] = g.point(g.angle(fraction), labelRadius);
      const el = svgEl('text', { class: 'grow', x: lx, y: ly, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
      el.textContent = shortNumber(value);
      el.style.fontSize = `${size}px`;
      this._labels.push({ el, fraction, size, reach: near });
      svg.append(el);
    }
    return height;
  }

  _locale() {
    const locale = this._hass?.locale;
    switch (locale?.number_format) {
      case 'comma_decimal': return 'en-US';
      case 'decimal_comma': return 'de';
      case 'space_comma': return 'fr';
      case 'system': return undefined;
      default: return locale?.language;
    }
  }

  _format(value, decimals) {
    const digits = decimals ?? (Math.abs(value) < 10 && !Number.isInteger(value) ? 1 : 0);
    const options = {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      useGrouping: this._hass?.locale?.number_format !== 'none',
    };
    try {
      return new Intl.NumberFormat(this._locale(), options).format(value);
    } catch (err) {
      return new Intl.NumberFormat(undefined, options).format(value);
    }
  }

  _number(entityId) {
    const state = this._hass?.states[entityId];
    if (!state || state.state === '' || state.state === null) return NaN;
    const value = Number(state.state);
    return Number.isFinite(value) ? value : NaN;
  }

  _setReadout(el, { text, unit, icon, hidden = false }) {
    el.hidden = hidden;
    el.querySelector('.num').textContent = text;
    el.querySelector('.unit').textContent = unit ?? '';
    const iconEl = el.querySelector('ha-icon');
    iconEl.hidden = !icon;
    if (icon) iconEl.setAttribute('icon', icon);
  }

  _update() {
    if (!this._card || !this._config) return;
    const config = this._config;
    const stateObj = this._hass?.states[config.entity];
    // Home Assistant also sends a state again when only its time stamp is new.
    // Nothing that the card shows is different then, so there is nothing to do.
    const second = this._hass?.states[config.secondary?.entity];
    const locale = this._hass?.locale;
    const shown = JSON.stringify([
      stateObj?.state, stateObj?.attributes.unit_of_measurement, stateObj?.attributes.friendly_name,
      second?.state, second?.attributes.unit_of_measurement, locale?.language, locale?.number_format,
    ]);
    if (shown === this._shown) return;
    this._shown = shown;
    const value = this._number(config.entity);
    const available = !Number.isNaN(value);
    const unit = config.unit ?? stateObj?.attributes.unit_of_measurement ?? '';
    const text = (v, decimals) => (Number.isNaN(v) ? UNAVAILABLE : this._format(v, decimals));

    this._name.textContent = config.name || stateObj?.attributes.friendly_name || config.entity;
    this._card.classList.toggle('unavailable', !available);

    const range = config.max - config.min;
    const fraction = available ? clamp((value - config.min) / range, 0, 1) : 0.5;
    this._card.style.setProperty('--agc-color', colorAt(config.colors, fraction));
    // A transition costs main-thread frames for as long as it runs. A small
    // step gets a short one. A step of about one pixel gets none.
    const step = this._fraction === undefined ? 1 : Math.abs(fraction - this._fraction);
    this._fraction = fraction;
    if (step > 0) {
      const time = step < 0.006 ? 0 : 0.2 + 0.7 * Math.min(1, step / 0.25);
      this._card.style.setProperty('--agc-time', `${time.toFixed(2)}s`);
    }
    for (const pointer of this._pointers) {
      pointer.style.transform = `rotate(${((2 * fraction - 1) * this._half * 180) / Math.PI}deg)`;
    }
    // A scale number grows when the needle comes near it.
    for (const label of this._labels ?? []) {
      const near = available ? clamp(1 - Math.abs(label.fraction - fraction) / label.reach, 0, 1) : 0;
      // Each change starts a transition, and a small change is not visible.
      if (label.near !== undefined && Math.abs(near - label.near) < 0.04 && near > 0 && near < 1) continue;
      label.near = near;
      label.el.style.transform = `scale(${(1 + 0.7 * near).toFixed(3)})`;
      label.el.style.opacity = (0.5 + 0.5 * near).toFixed(2);
      label.el.style.fontWeight = near > 0.5 ? 600 : 400;
    }
    // A signed scale lights up from zero, not from the left end.
    const origin = config.min < 0 && config.max > 0 ? -config.min / range : 0;
    const from = Math.min(origin, fraction);
    const to = Math.max(origin, fraction);
    for (const { el, length } of this._lit) {
      el.style.strokeDasharray = `${(to - from) * length} ${length * 2}`;
      el.style.strokeDashoffset = `${-from * length}`;
    }
    // The fade of the trail runs from zero to the needle.
    for (const fade of this._fades ?? []) {
      const x = (f) => fade.cx + fade.radius * Math.sin((2 * f - 1) * this._half);
      fade.el.setAttribute('x1', x(origin));
      fade.el.setAttribute('x2', x(fraction));
    }
    for (const segment of this._segments ?? []) {
      const on = available && segment.fraction >= from - 1e-9 && segment.fraction <= to + 1e-9;
      segment.el.classList.toggle('on', on);
      segment.el.style.stroke = on ? segment.color : '';
    }

    this._values.classList.toggle('split', Boolean(config.split));
    if (config.split && COMPACT.includes(config.style)) {
      // One readout: the size of the value, with an icon for its direction.
      this._values.classList.add('single');
      this._setReadout(this._primary, {
        text: text(available ? Math.abs(value) : NaN, config.decimals ?? 0),
        unit,
        icon: value > 0 ? 'mdi:transmission-tower-import' : value < 0 ? 'mdi:transmission-tower-export' : null,
      });
      this._setReadout(this._secondary, { text: '', hidden: true });
      return;
    }
    if (config.split) {
      this._values.classList.remove('single');
      this._setReadout(this._primary, {
        text: text(available ? Math.max(value, 0) : NaN, config.decimals ?? 0),
        unit,
        icon: 'mdi:transmission-tower-import',
      });
      this._setReadout(this._secondary, {
        text: text(available ? Math.max(-value, 0) : NaN, config.decimals ?? 0),
        unit,
        icon: 'mdi:transmission-tower-export',
      });
      return;
    }

    this._setReadout(this._primary, { text: text(value, config.decimals ?? 0), unit });
    const secondary = config.secondary;
    this._values.classList.toggle('single', !secondary?.entity);
    if (!secondary?.entity) {
      this._setReadout(this._secondary, { text: '', hidden: true });
      return;
    }
    this._setReadout(this._secondary, {
      text: text(this._number(secondary.entity), secondary.decimals),
      unit: secondary.unit ?? this._hass?.states[secondary.entity]?.attributes.unit_of_measurement ?? '',
    });
  }
}

if (!customElements.get('arc-gauge-card')) {
  customElements.define('arc-gauge-card', ArcGaugeCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'arc-gauge-card',
    name: 'Arc Gauge Card',
    description: 'Arc gauge with seven styles, one or two readouts and a name.',
    preview: true,
    documentationURL: 'https://github.com/straybiker/arc-gauge-card',
  });
  console.info(
    `%c ARC-GAUGE-CARD %c ${CARD_VERSION} `,
    'color: #fff; background: #1e88e5; font-weight: 700;',
    'color: #1e88e5;'
  );
}

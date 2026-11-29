/*
 * Arc Gauge Card: a shallow arc with a needle, two readouts and a name pill.
 *
 *   type: custom:arc-gauge-card
 *   entity: sensor.power              # required, numeric state
 *   name: House                       # pill text, default: friendly name
 *   min: 0
 *   max: 8000
 *   unit: W                           # default: unit of the entity
 *   decimals: 0
 *   colors: ['#90caf9', '#1e88e5']    # gradient stops, left to right
 *   secondary:                        # optional readout on the right
 *     entity: sensor.energy_today
 *     unit: kWh
 *     decimals: 1
 *   split: true                       # signed entity: positive part on the
 *                                     # left, negative part on the right
 *
 * The geometry is drawn in real pixels and redrawn on resize, not scaled
 * through a viewBox, so tick labels keep a readable size in narrow cards.
 *
 * Documentation: https://github.com/straybiker/arc-gauge-card
 */

// Must match the tag of the GitHub release.
const CARD_VERSION = '1.0.2';
const SVG_NS = 'http://www.w3.org/2000/svg';
const HALF_SWEEP = (42 * Math.PI) / 180;
const STEP_MULTIPLIERS = [1, 2, 2.5, 3, 4, 5, 6, 8];
const DEFAULT_COLORS = ['#90caf9', '#1e88e5'];
const UNAVAILABLE = '—';
const EDITOR_LABELS = {
  min: 'Minimum',
  max: 'Maximum',
  decimals: 'Decimals',
  colors: 'Arc colours',
  split: 'Split a signed value',
  secondary: 'Second value',
};
const EDITOR_HELPERS = {
  colors: 'Hex colours from left to right, for example #90caf9.',
  split: 'Shows the positive part on the left and the negative part on the right. The second value is not shown.',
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
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    padding: clamp(4px, 6cqw, 12px) clamp(4px, 4.5cqw, 10px) clamp(6px, 7cqw, 14px);
    overflow: hidden;
    cursor: pointer;
  }
  .gauge { width: 100%; line-height: 0; }
  svg { display: block; overflow: visible; }
  .arc { fill: none; stroke-linecap: round; }
  .arc.halo { opacity: 0.12; filter: blur(6px); }
  .tick { stroke: var(--primary-text-color); stroke-linecap: round; }
  .tick.minor { opacity: 0.4; }
  .tick.major { opacity: 0.9; }
  .label { fill: var(--primary-text-color); opacity: 0.85; }
  .pointer { transition: transform 0.9s cubic-bezier(0.3, 0.1, 0.2, 1), opacity 0.3s; }
  .needle { filter: drop-shadow(0 0 3px color-mix(in srgb, var(--primary-text-color) 25%, transparent)); }
  .needle polygon { fill: var(--primary-text-color); }
  .needle .shade { opacity: 0.55; }
  .glow stop { stop-color: var(--agc-color); }
  ha-card.unavailable .pointer { opacity: 0.2; }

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

  /* Pinned to the bottom, so pills line up across cards of one row. */
  .pill-row { display: flex; justify-content: center; margin-top: auto; padding-top: clamp(6px, 3cqw, 14px); }
  .pill {
    box-sizing: border-box;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0.5em 1em;
    border: 1px solid color-mix(in srgb, var(--agc-color) 55%, transparent);
    border-radius: 0.7em;
    background: color-mix(in srgb, var(--agc-color) 22%, transparent);
    color: var(--primary-text-color);
    font-size: clamp(9px, 3.9cqw, 15px);
    font-weight: 500;
    letter-spacing: 0.02em;
    transition: background 0.9s, border-color 0.9s;
  }

  /* Too narrow for two readouts side by side: stack them. */
  @container (max-width: 150px) {
    .values { flex-direction: column; align-items: center; gap: 0; padding: 0; }
    .value { font-size: clamp(10px, 13.5cqw, 22px); }
    .value.secondary { font-size: clamp(9px, 9cqw, 14px); }
    .unit { font-size: max(0.5em, 8px); }
    .pill { padding: 0.4em 0.6em; }
  }
  @media (prefers-reduced-motion: reduce) {
    .pointer, .pill { transition: none; }
  }
`;

const TEMPLATE = `
  <style>${STYLE}</style>
  <ha-card>
    <div class="gauge"><svg aria-hidden="true"></svg></div>
    <div class="values">
      <div class="value primary">
        <ha-icon hidden></ha-icon><span class="num"></span><span class="unit"></span>
      </div>
      <div class="value secondary">
        <ha-icon hidden></ha-icon><span class="num"></span><span class="unit"></span>
      </div>
    </div>
    <div class="pill-row"><span class="pill"></span></div>
  </ha-card>
`;

class ArcGaugeCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._id = `agc-${++instanceCount}`;
    this._resizeObserver = new ResizeObserver(() => this._layout());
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
    const decimals = { name: 'decimals', selector: { number: { mode: 'box', min: 0, max: 3, step: 1 } } };
    return {
      schema: [
        { name: 'entity', required: true, selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
        { name: 'name', selector: { text: {} } },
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
    const colors =
      Array.isArray(config.colors) && config.colors.length ? config.colors.map(String) : DEFAULT_COLORS;
    const secondary = typeof config.secondary === 'string' ? { entity: config.secondary } : config.secondary;
    this._config = { ...config, min, max, colors, secondary };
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
    return { columns: 6, rows: 3, min_columns: 3, min_rows: 3 };
  }

  _build() {
    const root = this.shadowRoot;
    root.innerHTML = TEMPLATE;
    this._card = root.querySelector('ha-card');
    this._gauge = root.querySelector('.gauge');
    this._svg = root.querySelector('svg');
    this._values = root.querySelector('.values');
    this._primary = root.querySelector('.primary');
    this._secondary = root.querySelector('.secondary');
    this._pill = root.querySelector('.pill');
    this._pointer = null;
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

    const { min, max, colors } = this._config;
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
    const height = Math.ceil(top + sagitta + needleLength + 6);
    const cx = width / 2;
    const cy = top + radius;
    const point = (angle, r) => [cx + r * Math.sin(angle), cy - r * Math.cos(angle)];
    const angleOf = (value) => -HALF_SWEEP + 2 * HALF_SWEEP * ((value - min) / (max - min));
    this._angleOf = angleOf;

    const svg = this._svg;
    svg.replaceChildren();
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);

    const defs = svgEl('defs');
    const gradient = svgEl('linearGradient', {
      id: `${this._id}-arc`,
      gradientUnits: 'userSpaceOnUse',
      x1: cx - chord / 2,
      x2: cx + chord / 2,
      y1: 0,
      y2: 0,
    });
    colors.forEach((color, i) => {
      const stop = svgEl('stop', { offset: colors.length === 1 ? 0 : i / (colors.length - 1) });
      stop.style.stopColor = color;
      gradient.append(stop);
    });
    // The glow is a cone of light under the arc: widest and brightest at the
    // needle tip, and it fades out towards the needle base.
    const coneLength = needleLength * 0.8;
    const glow = svgEl('linearGradient', {
      id: `${this._id}-glow`,
      class: 'glow',
      gradientUnits: 'userSpaceOnUse',
      x1: 0,
      x2: 0,
      y1: cy - radius,
      y2: cy - radius + coneLength,
    });
    glow.append(
      svgEl('stop', { offset: 0, 'stop-opacity': 0.5 }),
      svgEl('stop', { offset: 1, 'stop-opacity': 0 })
    );
    const soften = svgEl('filter', { id: `${this._id}-soften`, x: '-50%', y: '-50%', width: '200%', height: '200%' });
    soften.append(svgEl('feGaussianBlur', { stdDeviation: clamp(width * 0.012, 1.2, 3.5) }));
    // The glow stays below the arc line. A circle around the pivot keeps its
    // shape when the pointer group rotates.
    const glowClip = svgEl('clipPath', { id: `${this._id}-clip` });
    glowClip.append(svgEl('circle', { cx, cy, r: radius - stroke / 2 }));
    defs.append(gradient, glow, soften, glowClip);
    svg.append(defs);

    const [x0, y0] = point(-HALF_SWEEP, radius);
    const [x1, y1] = point(HALF_SWEEP, radius);
    const d = `M ${x0} ${y0} A ${radius} ${radius} 0 0 1 ${x1} ${y1}`;
    svg.append(
      svgEl('path', { class: 'arc halo', d, stroke: `url(#${this._id}-arc)`, 'stroke-width': stroke * 2.6 }),
      svgEl('path', { class: 'arc', d, stroke: `url(#${this._id}-arc)`, 'stroke-width': stroke })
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

    const pointer = svgEl('g', { class: 'pointer' });
    pointer.style.transformOrigin = `${cx}px ${cy}px`;
    const tipY = cy - radius - 2;
    const baseY = cy - radius + needleLength;
    const half = clamp(width * 0.017, 2, 6.5);
    const coneHalf = clamp(width * 0.085, 6, 26);
    const needle = svgEl('g', { class: 'needle' });
    needle.append(
      svgEl('polygon', { points: `${cx},${tipY} ${cx},${baseY} ${cx - half},${baseY}` }),
      svgEl('polygon', { class: 'shade', points: `${cx},${tipY} ${cx + half},${baseY} ${cx},${baseY}` })
    );
    pointer.append(
      // The top edge starts above the arc; the clip cuts it to the arc shape.
      svgEl('polygon', {
        points: `${cx - coneHalf},${tipY - 6} ${cx + coneHalf},${tipY - 6} ${cx},${cy - radius + coneLength}`,
        fill: `url(#${this._id}-glow)`,
        filter: `url(#${this._id}-soften)`,
        'clip-path': `url(#${this._id}-clip)`,
      }),
      needle
    );
    svg.append(pointer);
    this._pointer = pointer;
    this._update();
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
    const value = this._number(config.entity);
    const available = !Number.isNaN(value);
    const unit = config.unit ?? stateObj?.attributes.unit_of_measurement ?? '';
    const text = (v, decimals) => (Number.isNaN(v) ? UNAVAILABLE : this._format(v, decimals));

    this._pill.textContent = config.name || stateObj?.attributes.friendly_name || config.entity;
    this._card.classList.toggle('unavailable', !available);

    const fraction = available ? clamp((value - config.min) / (config.max - config.min), 0, 1) : 0.5;
    this._card.style.setProperty('--agc-color', colorAt(config.colors, fraction));
    if (this._pointer && this._angleOf) {
      const angle = this._angleOf(config.min + fraction * (config.max - config.min));
      this._pointer.style.transform = `rotate(${(angle * 180) / Math.PI}deg)`;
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
    description: 'Shallow arc gauge with a needle, two readouts and a name pill.',
    preview: true,
    documentationURL: 'https://github.com/straybiker/arc-gauge-card',
  });
  console.info(
    `%c ARC-GAUGE-CARD %c ${CARD_VERSION} `,
    'color: #fff; background: #1e88e5; font-weight: 700;',
    'color: #1e88e5;'
  );
}

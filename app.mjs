import { generateLengthening, generateRaise, generateKnot, openLengtheningStarter, underPlaitMoves, raiseTargetBights, validate } from './knot.mjs?v=raising-eleven-1';

const dictionary = JSON.parse(document.querySelector('#translations-data').textContent);
const languageSelect = document.querySelector('#site-language');
const cultureSelect = document.querySelector('#site-culture');
const settingsKey = 'turks-head-language-settings';
let settings = {};
try {
  settings = JSON.parse(localStorage.getItem(settingsKey)) ?? {};
} catch {
  // The selectors still work without browser storage.
}
let locale = Object.hasOwn(dictionary.locales, settings.locale) ? settings.locale : dictionary.defaultLocale;
let culture = Object.hasOwn(dictionary.cultures, settings.culture) ? settings.culture : dictionary.defaultCulture;

function t(key, values = {}) {
  const lookup = language => key.split('.').reduce((entry, part) => entry?.[part], dictionary.locales[language]);
  const template = lookup(locale) ?? lookup(dictionary.defaultLocale) ?? key;
  return template.replace(/\{(\w+)\}/g, (placeholder, name) => values[name] ?? placeholder);
}

function directionName(direction) {
  return t(`generator.${direction}`);
}

function localValue(values, fallback = dictionary.defaultLocale) {
  return values?.[locale] ?? values?.[fallback] ?? values?.[dictionary.defaultLocale] ?? '';
}

function applyLanguage() {
  document.documentElement.lang = locale;
  for (const [attribute, target] of [['i18n', null], ['i18nLabel', 'aria-label'], ['i18nContent', 'content']]) {
    const selector = attribute.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
    for (const element of document.querySelectorAll(`[data-${selector}]`)) {
      const message = t(element.dataset[attribute]);
      if (target) element.setAttribute(target, message);
      else element.textContent = message;
    }
  }
  for (const control of numberSteppers) {
    const field = t(control.group.dataset.numberField);
    for (const button of control.buttons) {
      button.setAttribute('aria-label', t(button.dataset.delta === '-1' ? 'common.decreaseNumber' : 'common.increaseNumber', { field }));
    }
  }
  for (const option of cultureSelect.options) option.textContent = localValue(dictionary.cultures[option.value].displayNames);
}

function renderGlossary() {
  const profile = dictionary.cultures[culture];
  const glossary = document.querySelector('#craft-glossary');
  if (cultureSelect.closest('label').hidden) return;
  const termsList = document.querySelector('#craft-terms');
  document.querySelector('#craft-variety').textContent = localValue(profile.variety, profile.fallbackLocale);
  termsList.replaceChildren();
  for (const entry of Object.values(profile.terms)) {
    const term = entry.status === 'attested-in-example' ? entry.example : entry.term;
    if (!term || !['reviewed', 'attested-in-example'].includes(entry.status)) continue;
    const title = document.createElement('dt');
    title.textContent = term;
    title.lang = profile.languageTag;
    const description = document.createElement('dd');
    description.textContent = localValue(entry.status === 'attested-in-example' ? entry.exampleGlosses : entry.glosses, profile.fallbackLocale);
    if (entry.source && /^https:\/\//.test(entry.source.url)) {
      const link = document.createElement('a');
      link.href = entry.source.url;
      link.textContent = t('culture.source');
      link.title = entry.source.title;
      description.append(' · ', link);
    }
    termsList.append(title, description);
  }
  glossary.hidden = !termsList.children.length;
}

function saveLanguageSettings() {
  try {
    localStorage.setItem(settingsKey, JSON.stringify({ locale, culture }));
  } catch {
    // The active settings remain available until the page is closed.
  }
}

const numberSteppers = Array.from(document.querySelectorAll('[data-number-field]'), group => {
  const input = group.querySelector('input');
  const buttons = Array.from(group.querySelectorAll('button'));
  const min = Number(input.min);
  const max = Number(input.max);
  function update() {
    const value = input.valueAsNumber;
    for (const button of buttons) {
      button.disabled = button.dataset.delta === '-1' ? value <= min : value >= max;
    }
  }
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const value = input.valueAsNumber;
      const delta = Number(button.dataset.delta);
      const base = Number.isFinite(value) ? (delta > 0 ? Math.floor(value) : Math.ceil(value)) : Number(input.defaultValue);
      // A blank field returns to its starting value on the first tap.
      const next = Number.isFinite(value) ? base + delta : base;
      input.value = Math.max(min, Math.min(max, next));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  input.addEventListener('input', update);
  update();
  return { group, buttons, update };
});

const form = document.querySelector('#knot-form');
const diagram = document.querySelector('#diagram');
const table = document.querySelector('#runs');
const results = document.querySelector('#results');
const error = document.querySelector('#error');
const summary = document.querySelector('#summary');
let updateFlatStep = () => {};
const preview = createKnotPreview();
const svgNamespace = 'http://www.w3.org/2000/svg';

function svgElement(name, attributes, parent) {
  const element = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  parent.append(element);
  return element;
}

function arc(point, start, end, density) {
  const steps = Math.max(2, Math.ceil((end - start) * density));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const { x, y } = point(start + (end - start) * i / steps);
    return `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`;
  }).join(' ');
}

function tangent(point, tick) {
  const before = point(tick - .001);
  const after = point(tick + .001);
  return { x: (after.x - before.x) / .002, y: (after.y - before.y) / .002 };
}

function renderDiagram(knot, container = diagram) {
  const { point, leads, bights, runs } = knot;
  const svg = svgElement('svg', {
    viewBox: '-282 -282 564 564', role: 'img',
    'aria-label': t('flat.accessibleLabel', { leads, bights })
  }, container);
  const width = Math.min(9, 75 / Math.max(leads, bights));
  const guides = svgElement('g', { class: 'run-guides', fill: 'none' }, svg);
  const cords = runs.map(run => {
    const group = svgElement('g', { class: 'run', fill: 'none', 'stroke-linejoin': 'round' }, svg);
    const gaps = run.visits.filter(visit => !visit.over).map(visit => {
      const a = tangent(point, visit.tick);
      const b = tangent(point, visit.partner);
      const normalSpeed = Math.abs(a.x * b.y - a.y * b.x) / Math.hypot(b.x, b.y);
      const gap = Math.min(.42, (width / 2 + 2) / normalSpeed);
      return { start: visit.tick - gap, end: visit.tick + gap, partner: visit.partner };
    });
    const outline = svgElement('path', { stroke: '#28312f', 'stroke-width': width }, group);
    const color = svgElement('path', { stroke: run.color, 'stroke-width': width * .77 }, group);
    const guide = container === diagram ? svgElement('path', {
      d: arc(point, run.start, run.end, 10), stroke: run.color, 'stroke-width': width * .64
    }, guides) : null;
    return { run, group, outline, color, gaps, guide };
  });

  function showRuns(step, emphasize = true) {
    const laidThrough = runs[step - 1]?.end ?? 0;
    for (const [index, { run, group, outline, color, gaps, guide }] of cords.entries()) {
      const state = index >= step ? 'upcoming' : !emphasize ? 'overview' : index === step - 1 ? 'current' : 'completed';
      group.dataset.runState = state;
      if (guide) guide.classList.toggle('upcoming', state === 'upcoming');
      if (state === 'upcoming') continue;
      const strokeWidth = state === 'current' ? width * 1.4 : width;
      outline.setAttribute('stroke-width', strokeWidth);
      color.setAttribute('stroke-width', strokeWidth * .77);
      let start = run.start;
      let path = '';
      // A crossing opens a gap only after both strands have been laid.
      for (const gap of gaps) {
        if (gap.partner >= laidThrough) continue;
        path += arc(point, start, gap.start, 10);
        start = gap.end;
      }
      path += arc(point, start, run.end, 10);
      outline.setAttribute('d', path);
      color.setAttribute('d', path);
    }
  }

  showRuns(runs.length, false);

  for (const [index, run] of runs.entries()) {
    const turn = point(run.start);
    const inner = index % 2 === 0;
    const radius = inner ? (bights > 14 ? 60 : 52) : 259;
    const x = radius * Math.sin(turn.angle);
    const y = -radius * Math.cos(turn.angle);
    const leaderRadius = inner ? radius + 10 : radius - 14;
    svgElement('line', {
      x1: leaderRadius * Math.sin(turn.angle), y1: -leaderRadius * Math.cos(turn.angle),
      x2: turn.x, y2: turn.y, stroke: '#8a968e', 'stroke-width': .85
    }, svg);
    const label = svgElement('text', {
      x, y, 'font-size': inner && bights > 14 ? 10 : 16
    }, svg);
    label.textContent = run.label;
  }
  return showRuns;
}

const workingTip = '#c35117';

const plaitColors = ['#2468b2', '#20805c', '#c35117'];
const plaitPart = part => t(['topics.plaitBight1', 'topics.plaitBight2', 'topics.plaitEnd'][part]);

function handLengthening(knot) {
  const trace = generateLengthening(knot);
  const starter = openLengtheningStarter(knot.direction, knot.runs);
  const offset = knot.ticks + 2;
  const moves = underPlaitMoves();
  const last = trace.frames.length - 1;
  // The two projected intersections of the tucked B1 loop with the
  // returning leg of B7. Both B1 legs pass beneath that leg.
  const underpasses = [[2.688, 9.428], [3.164, 9.392]].map(([tick, partner]) => ({
    tick: offset + tick, partner: offset + partner, over: false, stepOnly: 2
  }));
  const frames = [
    { end: offset + starter.end, kind: 'plaitStarter', tip: true },
    { end: offset + starter.end, kind: 'plaitSetup', tip: true, focus: offset + 1.45 },
    { end: offset + starter.end, kind: 'plaitTuckB1', tip: true, crossing: underpasses[0] },
    ...moves.slice(1).map((move, i) => ({ kind: 'plaitMove', plait: i + 2, move })),
    { kind: 'plaitFree', plait: moves.length },
    { ...trace.frames[last], kind: 'plaitResult' }
  ];
  const finished = step => step === frames.length - 1;
  // Hold out the two proposed folds and the working end without
  // changing the starter's crossing order.
  const holds = [{ from: 2.42, to: 3.58 }, { from: 8.42, to: 9.58 }, { from: 23.23, to: starter.end }];
  const pull = tick => holds.reduce((lift, { from, to }) => {
    if (tick < from || tick > to) return lift;
    const phase = (tick - from) / (to - from);
    return Math.sin(phase * (to === starter.end ? Math.PI / 2 : Math.PI)) ** 2;
  }, 0);
  const tucked = tick => Math.abs(tick - 3) < .75 ? Math.cos((tick - 3) / .75 * Math.PI / 2) ** 2 : 0;
  const tuckRange = [{ from: 2.25, to: 3.75 }];
  function starterProjection(tick, step) {
    const point = starter.flatPoint(tick);
    const tuck = step === 2 ? tucked(tick) : 0;
    const scale = step === 1 || step === 2
      ? 1 + (step === 2 && tuck > 0 ? 0 : pull(tick) * .10)
      : 1;
    const sign = knot.direction === 'clockwise' ? 1 : -1;
    const angle = point.angle - sign * Math.PI / 2 * tuck;
    const radius = Math.hypot(point.x, point.y) * scale;
    return { x: radius * Math.sin(angle), y: -radius * Math.cos(angle), angle, radius };
  }
  const splitAtHolds = ranges => starter.segments.flatMap(segment => {
    const cuts = ranges.flatMap(({ from, to }) => [from, to])
      .filter(tick => tick > segment.start && tick < segment.end).sort((a, b) => a - b);
    const edges = [segment.start, ...cuts, segment.end];
    return edges.slice(0, -1).map((start, i) => ({
      ...segment, start, end: edges[i + 1],
      working: ranges.some(({ from, to }) => (start + edges[i + 1]) / 2 > from && (start + edges[i + 1]) / 2 < to)
    }));
  });
  const setupSegments = splitAtHolds(holds);
  const tuckedSegments = splitAtHolds(tuckRange);
  return {
    ...trace, frames, moves,
    visits: [...trace.visits, ...underpasses, ...starter.visits.map(visit => ({
      ...visit, tick: visit.tick + offset, partner: visit.partner + offset
    }))],
    turns: [...trace.turns, ...starter.turns.map(turn => ({ ...turn, tick: turn.tick + offset }))],
    visibleAt: (tick, step) => finished(step) ? tick < offset : tick >= offset,
    point(tick, end, step) {
      if (finished(step)) return trace.point(tick, end, last);
      const local = tick - offset;
      const point = starter.point(local);
      if (step === 1 || step === 2) {
        const projection = starterProjection(local, step);
        const tuck = step === 2 ? tucked(local) : 0;
        point.angle = Math.PI - projection.angle;
        point.level = (projection.radius - 156) / 162;
        const depth = step === 2 ? Math.max(0, 1 - Math.abs(local - 9.41) / .29) : 0;
        point.surfaceOffset = tuck > 0 ? 0 : pull(local) * 7 + depth * 13;
      }
      return point;
    },
    flatPoint(tick, step) {
      if (tick < offset) return trace.flatPoint(tick, last);
      return starterProjection(tick - offset, step);
    },
    segments: step => finished(step) ? trace.segments(last).map(segment => ({ ...segment, working: false }))
      : (step === 2 ? tuckedSegments : step === 1 ? setupSegments : starter.segments).map(segment => ({
        ...segment, start: offset + segment.start, end: offset + segment.end
      }))
  };
}

function walkthroughInstruction(walkthrough, frame) {
  if (walkthrough.moves) {
    const move = frame.move;
    return t(`topics.${frame.kind}`, move ? {
      part: plaitPart(move.moving), under: plaitPart(move.under),
      side: t(move.outside === 0 ? 'topics.plaitLeft' : 'topics.plaitRight')
    } : {});
  }
  if (walkthrough.visibleAt) {
    return t(`topics.lengthen_${frame.kind}`, {
      bights: walkthrough.starter, pass: frame.pass,
      section: frame.earlier ? `${frame.earlier.label} → ${frame.earlier.to}` : '',
      crossing: frame.crossing ? t(frame.crossing.over ? 'instructions.over' : 'instructions.under') : ''
    });
  }
  const crossing = frame.crossing;
  const key = { crossing: 'raiseCrossing', starter: 'raiseReady', pass: 'raisePassDone', finished: 'raiseDone' }[frame.kind];
  const { starter, target } = raiseSizes(frame.starterLeads, frame.starterBights);
  return t(`topics.${key}`, {
    starter: knotLabel(starter), target: knotLabel(target), nextPass: frame.pass + 1,
    pass: frame.pass, index: frame.index, count: frame.count, earlierPass: crossing?.earlierPass,
    crossing: crossing ? t(crossing.over ? 'instructions.over' : 'instructions.under') : ''
  });
}

function walkthroughTurns(raise, step) {
  if (raise.visibleAt) return raise.turns.filter(turn => raise.visibleAt(turn.tick, step));
  const tail = { tick: raise.start, label: t('topics.raiseTail'), inner: raise.inwardTail };
  return [tail, ...raise.turns.filter(turn => turn.tick <= raise.frames[step].end)];
}

function renderWalkthroughDiagram(raise) {
  const svg = svgElement('svg', {
    viewBox: '-282 -282 564 564', role: 'img'
  }, diagram);
  const gaps = raise.visits.filter(visit => !visit.over).map(visit => {
    const point = tick => raise.flatPoint(tick, visit.stepOnly);
    const a = tangent(point, visit.tick);
    const b = tangent(point, visit.partner);
    const speed = Math.abs(a.x * b.y - a.y * b.x) / Math.hypot(b.x, b.y);
    return { ...visit, size: Math.min(.36, 7 / speed) };
  }).sort((a, b) => a.tick - b.tick);

  return step => {
    const frame = raise.frames[step];
    const point = tick => raise.flatPoint(tick, step);
    const laid = tick => raise.visibleAt ? raise.visibleAt(tick, step) : tick < frame.end;
    svg.setAttribute('aria-label', walkthroughInstruction(raise, frame));
    svg.replaceChildren();
    if (raise.upcoming) {
      const guides = svgElement('g', { class: 'run-guides', fill: 'none', 'aria-hidden': 'true' }, svg);
      for (const { start, end, color } of raise.upcoming(step)) {
        svgElement('path', { class: 'upcoming', d: arc(point, start, end, 12),
          stroke: color, 'stroke-width': 5 }, guides);
      }
    }
    for (const segment of raise.segments(step)) {
      let start = segment.start;
      let path = '';
      for (const gap of gaps) {
        if ((gap.stepOnly != null && gap.stepOnly !== step) || gap.tick - gap.size >= segment.end || gap.tick + gap.size <= segment.start ||
            !laid(gap.tick) || !laid(gap.partner)) continue;
        const gapStart = Math.min(segment.end, gap.tick - gap.size);
        if (gapStart > start) path += arc(point, start, gapStart, 12);
        start = Math.max(start, gap.tick + gap.size);
      }
      if (start < segment.end) path += arc(point, start, segment.end, 12);
      const width = segment.working ? 12 : 8;
      const state = segment.working ? 'current' : step === 0 || (raise.moves && !frame.tip) ? 'overview' : 'completed';
      const group = svgElement('g', { class: 'run', 'data-run-state': state }, svg);
      svgElement('path', { d: path, fill: 'none', stroke: '#28312f', 'stroke-width': width + 2 }, group);
      svgElement('path', { d: path, fill: 'none', stroke: segment.color, 'stroke-width': width }, group);
    }
    for (const turn of walkthroughTurns(raise, step)) {
      const p = point(turn.tick);
      const radius = turn.inner ? 51 : 261;
      const endSpacing = raise.moves && frame.tip && ['A7', 'A4'].includes(turn.label) ? Math.sign(p.x) * 14 : 0;
      const x = Math.max(-241, Math.min(241, radius * Math.sin(p.angle) + endSpacing));
      const y = -radius * Math.cos(p.angle);
      svgElement('line', { x1: p.x, y1: p.y, x2: x, y2: y, stroke: '#8a968e' }, svg);
      svgElement('text', { x, y, 'font-size': 17, 'paint-order': 'stroke', stroke: '#fffdf7', 'stroke-width': 5 }, svg)
        .textContent = turn.label;
    }
    if (frame.end != null && (!raise.moves || frame.tip)) {
      const tip = point(frame.end);
      svgElement('circle', { cx: tip.x, cy: tip.y, r: 5, fill: workingTip, stroke: '#fffdf7', 'stroke-width': 2 }, svg);
    }
    if (frame.crossing) {
      const p = point(frame.crossing.tick);
      const label = svgElement('text', {
        x: p.x + 16, y: p.y - 17, 'font-size': 21, 'paint-order': 'stroke', stroke: '#fffdf7', 'stroke-width': 5
      }, svg);
      label.textContent = frame.crossing.over ? 'O' : 'U';
    }
  };
}

function createKnotPreview() {
  const canvas = document.querySelector('#knot-3d');
  const context = canvas.getContext('2d');
  const heightInput = document.querySelector('#knot-height');
  const liftInput = document.querySelector('#crossing-lift');
  const surface = document.querySelector('#knot-surface');
  const orientation = document.querySelector('#knot-orientation');
  const previous = document.querySelector('#knot-previous');
  const next = document.querySelector('#knot-next');
  const slider = document.querySelector('#knot-step');
  const play = document.querySelector('#knot-play');
  const undo = document.querySelector('#knot-undo');
  const snapshot = document.querySelector('#knot-snapshot');
  const status = document.querySelector('#knot-step-label');
  const raiseControls = document.querySelector('#raise-controls');
  const raiseNote = document.querySelector('#raise-step-note');
  let raise;
  const stepCount = () => raise ? raise.frames.length - 1 : runs.length;
  const radius = 100;
  const tubeRadius = 34;
  let crossingLift = liftInput.valueAsNumber;
  const meridianSpan = 1.65 * Math.PI;
  const tau = 2 * Math.PI;
  let runs = [];
  let strands = [];
  let history = [];
  let currentKnot;
  let visible = [];
  let height = heightInput.valueAsNumber;
  let step = 0;
  let selected = -1;
  let yaw = 0;
  let pitch = .36;
  let view;
  let drag;
  let timer;

  function wrapped(angle) {
    return Math.atan2(Math.sin(angle), Math.cos(angle));
  }

  function project(angle, r, z) {
    const x = r * Math.sin(angle - yaw);
    const y = r * Math.cos(angle - yaw);
    return {
      x: view.center + view.scale * x,
      y: view.center - view.scale * (z * view.cos - y * view.sin),
      depth: y * view.cos + z * view.sin
    };
  }

  function ray(x, y) {
    return { x: (x - view.center) / view.scale, up: (view.center - y) / view.scale };
  }

  function cylinderDepth({ x, up }) {
    if (Math.abs(x) > radius) return -Infinity;
    const side = Math.sqrt(radius ** 2 - x ** 2);
    const sideDepth = (side + up * view.sin) / view.cos;
    if (Math.abs(up * view.cos + sideDepth * view.sin) <= view.half) return sideDepth;
    if (Math.abs(view.sin) < 1e-6) return -Infinity;
    const cap = Math.sign(view.sin) * view.half;
    const capDepth = (cap - up * view.cos) / view.sin;
    const capY = -up * view.sin + capDepth * view.cos;
    return Math.abs(capY) <= side ? capDepth : -Infinity;
  }

  function torusDepth({ x, up }) {
    const start = (radius + tubeRadius) ** 2 - x ** 2 - up ** 2;
    if (start < 0) return -Infinity;
    const edge = Math.sqrt(start);
    let depth = edge;
    // Walk the viewing ray by the signed distance to the solid ring.
    for (let i = 0; i < 64 && depth >= -edge; i++) {
      const y = depth * view.cos - up * view.sin;
      const z = up * view.cos + depth * view.sin;
      const distance = Math.hypot(Math.hypot(x, y) - radius, z) - tubeRadius;
      if (distance < .04) return depth;
      depth -= distance;
    }
    return -Infinity;
  }

  function verticalSign() {
    return orientation.value === 'a-top' ? -1 : 1;
  }

  function projectCord(point) {
    const offset = 4 + (point.surfaceOffset ?? 0) + (step >= point.liftAtStep ? point.liftWeight * crossingLift : 0);
    if (surface.value === 'cylinder') return project(point.angle, radius + offset, height * point.level * verticalSign());
    const meridian = point.level * meridianSpan * verticalSign();
    const radialOffset = tubeRadius + offset;
    return project(point.angle, radius + radialOffset * Math.cos(meridian), radialOffset * Math.sin(meridian));
  }

  function surfaceDepth(p) {
    return surface.value === 'torus' ? torusDepth(p) : cylinderDepth(p);
  }

  function drawTorus() {
    const around = 72;
    const across = 36;
    const mesh = Array.from({ length: around }, (_, i) => {
      const angle = yaw + tau * i / around;
      return Array.from({ length: across }, (_, j) => {
        const meridian = tau * j / across;
        return project(angle, radius + tubeRadius * Math.cos(meridian), tubeRadius * Math.sin(meridian));
      });
    });
    const faces = [];
    for (let i = 0; i < around; i++) for (let j = 0; j < across; j++) {
      const angle = tau * (i + .5) / around;
      const meridian = tau * (j + .5) / across;
      const facing = Math.cos(meridian) * Math.cos(angle) * view.cos + Math.sin(meridian) * view.sin;
      if (facing <= 0) continue;
      const next = mesh[(i + 1) % around];
      const k = (j + 1) % across;
      const vertices = [mesh[i][j], mesh[i][k], next[k], next[j]];
      const depth = (vertices[0].depth + vertices[2].depth) / 2;
      const light = 72 + 15 * facing + 5 * Math.sin(meridian);
      faces.push({ vertices, depth, color: `hsl(147 9% ${light}%)` });
    }
    faces.sort((a, b) => a.depth - b.depth);
    context.lineWidth = .6;
    for (const face of faces) {
      polygon(face.vertices, face.color);
      context.strokeStyle = face.color;
      context.stroke();
    }
  }

  function surfaceAt(position) {
    const p = ray(position.x, position.y);
    if (surface.value === 'torus') {
      const depth = torusDepth(p);
      if (!Number.isFinite(depth)) return null;
      const y = depth * view.cos - p.up * view.sin;
      const z = p.up * view.cos + depth * view.sin;
      return { angle: yaw + Math.atan2(p.x, y), level: verticalSign() * Math.atan2(z, Math.hypot(p.x, y) - radius) / meridianSpan };
    }
    const x = Math.max(-radius, Math.min(radius, p.x));
    const y = Math.sqrt(radius ** 2 - x ** 2);
    return { angle: yaw + Math.atan2(x, y), level: verticalSign() * (p.up + y * view.sin) / (view.cos * height) };
  }

  function polygon(vertices, color) {
    context.beginPath();
    context.moveTo(vertices[0].x, vertices[0].y);
    for (const vertex of vertices.slice(1)) context.lineTo(vertex.x, vertex.y);
    context.closePath();
    context.fillStyle = color;
    context.fill();
  }

  function drawCylinder() {
    const count = 72;
    const angles = Array.from({ length: count + 1 }, (_, i) => yaw - Math.PI / 2 + i * Math.PI / count);
    const lower = angles.map(angle => project(angle, radius, -view.half));
    const upper = angles.map(angle => project(angle, radius, view.half));
    polygon([...lower, ...upper.slice().reverse()], '#d6d8ce');
    for (let i = 0; i < count; i++) {
      const light = 79 + 10 * Math.cos((i / count - .34) * Math.PI);
      polygon([lower[i], lower[i + 1], upper[i + 1], upper[i]], `hsl(147 9% ${light}%)`);
    }
    const cap = Math.sign(view.sin) * view.half;
    polygon(Array.from({ length: count }, (_, i) => project(tau * i / count, radius, cap)), '#e6e8de');
    context.beginPath();
    const center = project(yaw, 0, cap);
    context.ellipse(center.x, center.y,
      radius * view.scale, Math.abs(view.sin) * radius * view.scale, 0, 0, tau);
    context.strokeStyle = '#89938b';
    context.lineWidth = 1;
    context.stroke();
  }

  function drawPlait(width, frame) {
    const spacing = width * .19;
    const row = width * .078;
    const lane = index => (index - 1) * spacing;
    const top = -width * .31;
    const bottom = width * .28;
    const angle = Math.max(-.6, Math.min(.6, yaw));
    const tilt = Math.max(-.4, Math.min(.4, pitch));
    const projectPart = ({ x, y, z }) => ({
      x: width / 2 + x * Math.cos(angle) + z * Math.sin(angle),
      y: width / 2 + y + z * Math.sin(tilt),
      depth: z * Math.cos(angle) - x * Math.sin(angle)
    });
    const spans = [];
    const order = [0, 1, 2];
    for (let index = 0; index < frame.plait; index++) {
      const move = raise.moves[index];
      for (let position = 0; position < order.length; position++) {
        const part = order[position];
        spans.push({
          part, active: index === frame.plait - 1 && part === frame.move?.moving,
          y1: top + index * row, y2: top + (index + 1) * row,
          x1: lane(position), x2: lane(move.order.indexOf(part)),
          depth: part === move.moving ? -width * .055 : part === move.under ? width * .022 : 0
        });
      }
      order.splice(0, order.length, ...move.order);
    }

    const samples = [];
    const tips = [];
    for (let part = 0; part < order.length; part++) {
      const x = lane(order.indexOf(part));
      const end = part === 2 ? bottom + row * .45 : bottom;
      const active = frame.move?.moving === part;
      const legs = part === 2 ? [0] : [-width * .017, width * .017];
      const add = (a, b, activeSpan) => {
        const p = projectPart(a);
        const q = projectPart(b);
        samples.push({ p, q, part, active: activeSpan, depth: (p.depth + q.depth) / 2 });
      };
      for (const leg of legs) {
        let prev = { x: lane(part) + leg, y: top, z: 0 };
        for (const span of spans.filter(span => span.part === part)) {
          for (let i = 1; i <= 24; i++) {
            const t = i / 24;
            const blend = t * t * (3 - 2 * t);
            const point = { x: span.x1 + (span.x2 - span.x1) * blend + leg,
              y: span.y1 + (span.y2 - span.y1) * t, z: span.depth * Math.sin(Math.PI * t) };
            add(prev, point, span.active);
            prev = point;
          }
        }
        add(prev, { x: x + leg, y: end, z: 0 }, active);
      }
      if (part !== 2) {
        const r = legs[1];
        for (let i = 0; i < 16; i++) {
          const curve = n => ({ x: x + r * Math.cos(n * Math.PI / 16), y: end + r * Math.sin(n * Math.PI / 16), z: 0 });
          add(curve(i), curve(i + 1), active);
        }
      }
      tips.push({ point: projectPart({ x, y: end + width * .045, z: 0 }), part });
    }

    samples.sort((a, b) => a.depth - b.depth);
    context.lineCap = 'round';
    for (const { p, q, part, active } of samples) {
      context.beginPath();
      context.moveTo(p.x, p.y);
      context.lineTo(q.x, q.y);
      const vivid = active || frame.plait === 0;
      context.strokeStyle = vivid ? '#28312f' : '#929d93';
      context.lineWidth = vivid ? 6 : 5;
      context.stroke();
      context.strokeStyle = vivid ? plaitColors[part] : `color-mix(in srgb, ${plaitColors[part]} 45%, #dce0d6)`;
      context.lineWidth -= 2;
      context.stroke();
    }
    context.font = '600 12px system-ui, sans-serif';
    context.textAlign = 'center';
    context.fillStyle = '#202b28';
    for (const { point, part } of tips) context.fillText(plaitPart(part), point.x, point.y);
    context.fillText(t('topics.plaitToStarter'), width / 2, top + width / 2 - 12);
    if (frame.move) context.fillText('U', width / 2, top + width / 2 + (frame.plait - .5) * row + 4);
  }

  function draw() {
    const width = canvas.clientWidth;
    if (!context || !width) return;
    const dpr = window.devicePixelRatio || 1;
    const pixels = Math.round(width * dpr);
    if (canvas.width !== pixels || canvas.height !== pixels) canvas.width = canvas.height = pixels;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, width);
    context.save();
    const plaitFrame = raise?.frames[step];
    if (plaitFrame?.plait != null) {
      drawPlait(width, plaitFrame);
      context.restore();
      return;
    }
    const half = height / 2 + 12;
    const cordWidth = Math.min(4, 64 / Math.max(1, runs.length));
    const extent = surface.value === 'torus' ? radius + tubeRadius + crossingLift : Math.hypot(radius + crossingLift, half);
    view = { center: width / 2, scale: width / (2 * (extent + 16)),
      sin: Math.sin(pitch), cos: Math.cos(pitch), half, torus: surface.value === 'torus' };
    if (surface.value === 'torus') drawTorus();
    else drawCylinder();
    visible = [];
    const frame = raise ? raise.frames[step] : null;
    const segments = frame ? [...raise.segments(step), ...(raise.upcoming?.(step) ?? [])] : null;
    const paths = segments ? segments.map(({ start, end, upcoming }) => {
      const samples = Math.ceil((end - start) * 24);
      return Array.from({ length: samples + 1 }, (_, i) =>
        raise.point(start + (end - start) * i / samples, upcoming ? raise.frames.at(-1).end : frame.end, step));
    }) : strands.slice(0, step);
    paths.forEach((strand, run) => {
      if (!strand.length) return;
      let start = projectCord(strand[0]);
      let distance = 0;
      const upcoming = Boolean(segments?.[run].upcoming);
      for (let i = 1; i < strand.length; i++) {
        const point = strand[i];
        const end = projectCord(point);
        const x = (start.x + end.x) / 2;
        const y = (start.y + end.y) / 2;
        const depth = (start.depth + end.depth) / 2;
        if (depth >= surfaceDepth(ray(x, y))) visible.push({ start, end, point, x, y, depth, run, upcoming, distance });
        if (upcoming) distance += Math.hypot(end.x - start.x, end.y - start.y);
        start = end;
      }
    });
    visible.sort((a, b) => Number(b.upcoming) - Number(a.upcoming) || a.depth - b.depth);
    context.lineCap = 'butt';
    const cordSections = segments ?? runs;
    const mutedColors = cordSections.map(({ color }) => `color-mix(in srgb, ${color} 45%, #dce0d6)`);
    for (const segment of visible) {
      if (segment.upcoming) {
        context.save();
        context.globalAlpha = .35;
        context.setLineDash([4, 3]);
        context.lineDashOffset = -segment.distance;
        context.strokeStyle = cordSections[segment.run].color;
        context.lineWidth = Math.max(1.5, cordWidth * view.scale * .75);
        context.beginPath();
        context.moveTo(segment.start.x, segment.start.y);
        context.lineTo(segment.end.x, segment.end.y);
        context.stroke();
        context.restore();
        continue;
      }
      const muted = segments ? step > 0 && !segments[segment.run].working : selected !== -1 && selected !== segment.run;
      context.beginPath();
      const dx = segment.end.x - segment.start.x;
      const dy = segment.end.y - segment.start.y;
      const overlap = .55 / (Math.hypot(dx, dy) || 1);
      context.moveTo(segment.start.x - dx * overlap, segment.start.y - dy * overlap);
      context.lineTo(segment.end.x + dx * overlap, segment.end.y + dy * overlap);
      context.strokeStyle = muted ? '#929d93' : '#28312f';
      const width = segments?.[segment.run].working ? cordWidth * 1.4 : cordWidth;
      context.lineWidth = Math.max(2, width * view.scale + 1.3);
      context.stroke();
      context.strokeStyle = muted ? mutedColors[segment.run] : cordSections[segment.run].color;
      context.lineWidth = Math.max(1.2, width * view.scale);
      context.stroke();
    }
    drawTurnLabels(width, frame);
    if (frame && frame.end != null && (!raise.moves || frame.tip)) {
      const tip = projectCord(raise.point(frame.end, frame.end, step));
      if (tip.depth >= surfaceDepth(ray(tip.x, tip.y))) {
        context.beginPath();
        context.arc(tip.x, tip.y, 3, 0, tau);
        context.fillStyle = workingTip;
        context.fill();
        context.strokeStyle = '#fffdf7';
        context.lineWidth = 1;
        context.stroke();
      }
    }
    if (frame?.crossing) {
      const p = projectCord(raise.point(frame.crossing.tick, frame.end, step));
      if (p.depth >= surfaceDepth(ray(p.x, p.y))) {
        context.font = '700 15px system-ui, sans-serif';
        context.textAlign = 'center';
        context.lineWidth = 4;
        context.strokeStyle = '#fffdf7';
        context.fillStyle = '#262d27';
        const label = frame.crossing.over ? 'O' : 'U';
        context.strokeText(label, p.x, p.y - 9);
        context.fillText(label, p.x, p.y - 9);
      }
    }
    context.restore();
  }

  function drawTurnLabels(width, frame) {
    if (!step && !frame) return;
    const fontSize = runs.length > 20 ? 10 : 12;
    context.font = `600 ${fontSize}px system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineJoin = 'round';
    const turns = frame
      ? walkthroughTurns(raise, step).map(turn => ({
        ...turn, point: raise.point(turn.tick, frame.end, step)
      }))
      : runs.slice(0, step + 1).map((run, index) => ({
        label: run.label, inner: index % 2 === 0,
        point: index === step ? strands[index - 1].at(-1) : strands[index][0]
      }));
    for (const { point, label, inner } of turns) {
      const p = projectCord(point);
      if (p.depth < surfaceDepth(ray(p.x, p.y))) continue;
      const pad = context.measureText(label).width / 2 + 3;
      const x = Math.max(pad, Math.min(width - pad, p.x));
      const y = Math.max(fontSize, Math.min(width - fontSize, p.y + (inner ? 1 : -1) * verticalSign() * (fontSize + 2)));
      context.beginPath();
      context.moveTo(p.x, p.y);
      context.lineTo(x, y);
      context.strokeStyle = '#28312f';
      context.lineWidth = 1;
      context.stroke();
      context.beginPath();
      context.arc(p.x, p.y, 2.2, 0, tau);
      context.fillStyle = '#fffdf7';
      context.fill();
      context.stroke();
      context.lineWidth = 3;
      context.strokeStyle = '#fffdf7';
      context.strokeText(label, x, y);
      context.fillStyle = '#202b28';
      context.fillText(label, x, y);
    }
  }

  function position(event) {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function nearest({ x, y }) {
    if (raise) return null;
    let target;
    let distance = 10;
    for (let i = visible.length - 1; i >= 0; i--) {
      const segment = visible[i];
      const gap = Math.hypot(segment.x - x, segment.y - y);
      if (gap < distance - .5) {
        distance = gap;
        target = segment.point;
      }
    }
    return target;
  }

  function rotate(horizontal, vertical) {
    yaw = wrapped(yaw - horizontal);
    pitch = Math.max(-1.35, Math.min(1.35, pitch + vertical));
    draw();
  }

  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !view) return;
    const p = position(event);
    const point = nearest(p);
    drag = { id: event.pointerId, p, point, surface: point && surfaceAt(p) };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!view) return;
    const p = position(event);
    if (!drag) {
      canvas.dataset.target = nearest(p) ? 'cord' : '';
      return;
    }
    if (drag.id !== event.pointerId) return;
    if (!drag.point) {
      rotate((p.x - drag.p.x) * .012, (p.y - drag.p.y) * .012);
    } else {
      const surface = surfaceAt(p);
      if (surface && drag.surface) {
        const anchor = drag.point;
        const angle = anchor.angle;
        const level = anchor.level;
        const dAngle = Math.max(-.14, Math.min(.14, wrapped(surface.angle - drag.surface.angle)));
        const delta = surface.level - drag.surface.level;
        const levelChange = view.torus ? wrapped(delta * meridianSpan) / meridianSpan : delta;
        const dLevel = Math.max(-.12, Math.min(.12, levelChange));
        if (dAngle === 0 && dLevel === 0) return;
        if (!drag.recorded) {
          history.push(strands.map(strand => strand.map(({ angle, level }) => [angle, level])));
          if (history.length > 30) history.shift();
          drag.recorded = true;
          undo.disabled = false;
        }
        // Apply one continuous surface deformation to both strands at each crossing.
        // Their radial under/over offsets stay attached to the cord.
        for (const strand of strands) for (const point of strand) {
          const distance = Math.hypot(wrapped(point.angle - angle) / .6, (point.level - level) / .45);
          const weight = Math.max(0, 1 - distance) ** 2;
          const towardCap = dLevel >= 0 ? .5 - point.level : point.level + .5;
          point.angle += weight * dAngle;
          point.level += weight * dLevel * Math.min(1, Math.max(0, towardCap * 10));
        }
        draw();
      }
      drag.surface = surface;
    }
    drag.p = p;
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(event, e => { if (drag?.id === e.pointerId) drag = undefined; });
  }
  canvas.addEventListener('keydown', event => {
    const moves = { ArrowLeft: [-.16, 0], ArrowRight: [.16, 0], ArrowUp: [0, -.16], ArrowDown: [0, .16] };
    if (!moves[event.key]) return;
    event.preventDefault();
    rotate(...moves[event.key]);
  });

  undo.addEventListener('click', () => {
    const previous = history.pop();
    if (!previous) return;
    strands.forEach((strand, i) => strand.forEach((point, j) => {
      [point.angle, point.level] = previous[i][j];
    }));
    undo.disabled = !history.length;
    draw();
  });

  snapshot.addEventListener('click', () => {
    if (!currentKnot || !canvas.width) return;
    const image = document.createElement('canvas');
    image.width = image.height = Math.min(canvas.width, 960);
    const capture = image.getContext('2d');
    capture.fillStyle = getComputedStyle(canvas).getPropertyValue('--paper').trim() || '#fffdf7';
    capture.fillRect(0, 0, image.width, image.height);
    capture.drawImage(canvas, 0, 0, image.width, image.height);
    album.add({
      leads: currentKnot.leads, bights: currentKnot.bights, direction: currentKnot.direction,
      step, total: stepCount(), height, size: image.width, image: image.toDataURL('image/jpeg', .9)
    });
  });

  let overview = true;

  function showStep(value, showOverview = false) {
    overview = showOverview;
    step = value;
    slider.value = value;
    previous.disabled = value === 0;
    next.disabled = value === stepCount();
    if (raise) {
      raiseNote.textContent = walkthroughInstruction(raise, raise.frames[step]);
      updateFlatStep(value);
      updateInstructionStep(value);
      status.value = t(raise.visibleAt ? 'topics.lengthenProgress' : 'topics.raiseProgress', { step: value, total: stepCount() });
      slider.setAttribute('aria-valuetext', `${status.value}. ${raiseNote.textContent}`);
      draw();
      return;
    }
    selected = overview ? -1 : step - 1;
    updateFlatStep(value, !overview);
    updateInstructionStep(overview ? -1 : step - 1);
    const run = runs[value - 1];
    status.value = overview ? t('cylinder.overview') : t('cylinder.stepStatus', { step: value, total: runs.length, run: run ? `${run.label} → ${run.to}` : t('cylinder.start') });
    slider.setAttribute('aria-valuetext', status.value);
    draw();
  }

  function pause() {
    clearInterval(timer);
    timer = undefined;
    updatePlayButton(false);
  }

  function updatePlayButton(playing) {
    const label = t(playing ? 'cylinder.pause' : 'cylinder.play');
    play.textContent = playing ? 'Ⅱ' : '▶';
    play.setAttribute('aria-label', label);
    play.title = label;
  }

  function faceRun(run) {
    const strand = strands[run];
    const middle = Math.floor(strand.length / 2);
    let point = strand[middle];
    if (surface.value === 'torus') {
      // Favor the middle of the run, but aim at its outer face if a drag
      // has moved the midpoint into the hole.
      for (let i = 1; Math.abs(point.level) > .2 && i <= middle; i++) {
        const before = strand[middle - i];
        const after = strand[middle + i] ?? before;
        const candidate = Math.abs(before.level) <= Math.abs(after.level) ? before : after;
        if (Math.abs(candidate.level) < Math.abs(point.level)) point = candidate;
      }
      const meridian = point.level * meridianSpan * verticalSign();
      pitch = Math.sign(Math.abs(meridian) < .01 ? 1 : meridian) * Math.max(.72, Math.min(1.15, Math.abs(meridian)));
    }
    yaw = wrapped(point.angle);
  }

  function faceRaise(value) {
    const frame = raise.frames[value];
    if (frame.plait != null) {
      yaw = -.25;
      pitch = .22;
      return;
    }
    const point = raise.point(frame.focus ?? frame.crossing?.tick ?? frame.end ?? currentKnot.leads, frame.end, value);
    yaw = wrapped(point.angle);
    pitch = surface.value === 'torus' ? point.level * meridianSpan * verticalSign() : .22;
    pitch = Math.max(-1.25, Math.min(1.25, pitch));
  }

  function jump(value, activeRun) {
    pause();
    if (raise) faceRaise(value);
    else if (activeRun !== undefined) faceRun(activeRun);
    showStep(value);
  }

  previous.addEventListener('click', () => jump(Math.max(0, step - 1)));
  next.addEventListener('click', () => jump(Math.min(stepCount(), step + 1)));
  orientation.addEventListener('change', () => {
    if (raise) faceRaise(step);
    draw();
  });
  surface.addEventListener('change', () => {
    document.querySelector('#knot-height-control').hidden = surface.value === 'torus';
    heightInput.disabled = surface.value === 'torus';
    pitch = surface.value === 'torus' ? .9 : .36;
    if (raise) faceRaise(step);
    draw();
  });

  play.addEventListener('click', () => {
    if (timer !== undefined) {
      pause();
      return;
    }
    if (step === stepCount()) jump(0);
    updatePlayButton(true);
    timer = setInterval(() => {
      if (raise) faceRaise(step + 1);
      showStep(step + 1);
      if (step === stepCount()) pause();
    }, raise ? 1600 : 750);
  });
  slider.addEventListener('input', () => {
    jump(Number(slider.value));
  });
  heightInput.addEventListener('input', () => {
    if (!heightInput.validity.valid) return;
    height = heightInput.valueAsNumber;
    draw();
  });
  heightInput.addEventListener('change', () => heightInput.reportValidity());
  liftInput.addEventListener('input', () => {
    if (!liftInput.validity.valid) return;
    crossingLift = liftInput.valueAsNumber;
    draw();
  });
  liftInput.addEventListener('change', () => liftInput.reportValidity());
  new ResizeObserver(draw).observe(canvas);

  function load(knot, walkthrough) {
    pause();
    runs = knot.runs;
    currentKnot = knot;
    history = [];
    undo.disabled = true;
    selected = -1;
    drag = undefined;
    raise = walkthrough;
    raiseControls.hidden = !raise;
    undo.hidden = Boolean(raise);
    slider.max = stepCount();
    canvas.setAttribute('aria-describedby', raise ? 'raise-step-note' : 'cylinder-help');
    if (raise) {
      faceRaise(0);
      showStep(0);
      return;
    }
    const samplesPerTick = Math.max(12, Math.min(36, Math.floor(10800 / knot.ticks)));
    const intervals = knot.leads * samplesPerTick;
    const overCrossings = new Map(knot.visits.filter(visit => visit.over).map(visit => [visit.tick, visit]));
    strands = runs.map(run => Array.from({ length: intervals + 1 }, (_, i) => {
      const tick = run.start + i / samplesPerTick;
      const crossing = overCrossings.get(Math.floor(tick)) ?? overCrossings.get(Math.ceil(tick));
      const distance = crossing ? Math.abs(tick - crossing.tick) : Infinity;
      // A wider lift with zero slope and curvature at its ends blends into the cord.
      const blend = Math.max(0, 1 - distance / .88);
      const liftWeight = blend ** 3 * (10 - 15 * blend + 6 * blend ** 2);
      return {
        // The cylinder's near side projects downward when viewed from above.
        angle: Math.PI - knot.point(tick).angle,
        level: -.5 * Math.cos(Math.PI * tick / knot.leads),
        // Keep the lift on the original piece of cord as the user drags it.
        liftWeight,
        liftAtStep: crossing ? Math.floor(Math.max(crossing.tick, crossing.partner) / knot.leads) + 1 : Infinity
      };
    }));
    showStep(runs.length, true);
  }

  return { load, pause, jump, localize() {
    updatePlayButton(timer !== undefined);
    showStep(step, overview);
  } };
}

function buildSnapshotPdf(snapshots) {
  const encoder = new TextEncoder();
  const parts = [];
  const offsets = [0];
  let length = 0;
  function append(value) {
    const bytes = typeof value === 'string' ? encoder.encode(value) : value;
    parts.push(bytes);
    length += bytes.length;
  }
  function object(id, ...body) {
    offsets[id] = length;
    append(`${id} 0 obj\n`);
    body.forEach(append);
    append('\nendobj\n');
  }

  append('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const pages = snapshots.map((_, i) => `${4 + 3 * i} 0 R`).join(' ');
  object(2, `<< /Type /Pages /Count ${snapshots.length} /Kids [${pages}] >>`);
  object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  snapshots.forEach((snapshot, index) => {
    const page = 4 + index * 3;
    const image = page + 1;
    const contents = page + 2;
    const jpeg = Uint8Array.from(atob(snapshot.image.split(',')[1]), char => char.charCodeAt(0));
    const title = `${snapshot.leads} leads, ${snapshot.bights} bights | ${snapshot.direction}`;
    const subtitle = snapshot.view === 'flat' ? `Flat diagram | Step ${snapshot.step} of ${snapshot.total}` : `Height ${snapshot.height} | Step ${snapshot.step} of ${snapshot.total}`;
    const commands = `BT /F1 18 Tf 48 744 Td (${title}) Tj /F1 11 Tf 0 -21 Td (${subtitle}) Tj ET\nq 516 0 0 516 48 176 cm /Knot Do Q\n`;
    object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> /XObject << /Knot ${image} 0 R >> >> /Contents ${contents} 0 R >>`);
    object(image, `<< /Type /XObject /Subtype /Image /Width ${snapshot.size} /Height ${snapshot.size} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream');
    object(contents, `<< /Length ${encoder.encode(commands).length} >>\nstream\n`, commands, 'endstream');
  });

  const xref = length;
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) append(`${String(offset).padStart(10, '0')} 00000 n \n`);
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

function createSnapshotAlbum() {
  const key = 'turks-head-snapshots-v1';
  const grid = document.querySelector('#snapshot-grid');
  const section = grid.closest('.snapshot-album');
  const status = document.querySelector('#album-status');
  const exportButton = document.querySelector('#export-snapshots');
  const selected = new Set();
  let snapshots = [];
  try {
    snapshots = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(snapshots)) snapshots = [];
  } catch {
    snapshots = [];
  }

  function updateStatus(message) {
    exportButton.disabled = !selected.size;
    status.textContent = message ?? (snapshots.length
      ? t('album.selectionStatus', { saved: snapshots.length, selected: selected.size })
      : t('album.empty'));
  }

  function show(snapshot, index) {
    const figure = document.createElement('figure');
    figure.className = 'snapshot-card';
    const image = document.createElement('img');
    const title = t('album.snapshotTitle', { ...snapshot, direction: directionName(snapshot.direction) });
    image.src = snapshot.image;
    image.width = image.height = snapshot.size;
    image.loading = 'lazy';
    image.alt = snapshot.view === 'flat' ? title + ' · ' + t('album.flatDetail', snapshot) : t('album.imageDescription', { ...snapshot, title });

    const caption = document.createElement('figcaption');
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = selected.has(snapshot);
    checkbox.setAttribute('aria-label', t('album.selectSnapshot', { number: index + 1, title }));
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selected.add(snapshot);
      else selected.delete(snapshot);
      updateStatus();
    });
    label.append(checkbox, title);
    const detail = document.createElement('span');
    detail.textContent = t(snapshot.view === 'flat' ? 'album.flatDetail' : 'album.snapshotDetail', snapshot);
    const download = document.createElement('a');
    download.href = snapshot.image;
    download.download = `turks-head-${snapshot.leads}L-${snapshot.bights}B-${index + 1}.jpg`;
    download.textContent = t('album.downloadJpg');
    download.setAttribute('aria-label', t('album.downloadSnapshot', { number: index + 1 }));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = t('common.remove');
    remove.setAttribute('aria-label', t('album.removeSnapshot', { number: index + 1, title }));
    remove.addEventListener('click', () => {
      snapshots.splice(index, 1);
      selected.delete(snapshot);
      grid.replaceChildren();
      snapshots.forEach(show);
      save(t('album.removed'));
      const buttons = grid.querySelectorAll('button');
      (buttons[Math.min(index, buttons.length - 1)] ?? document.querySelector('#knot-snapshot')).focus();
    });
    const actions = document.createElement('div');
    actions.className = 'snapshot-actions';
    actions.append(download, remove);
    caption.append(label, detail, actions);
    figure.append(image, caption);
    grid.append(figure);
  }

  function save(message) {
    try {
      localStorage.setItem(key, JSON.stringify(snapshots));
      updateStatus(`${message} ${t('album.selectionStatus', { saved: snapshots.length, selected: selected.size })}`);
    } catch {
      updateStatus(`${message} ${t('album.storageUnavailable')}`);
    }
  }

  exportButton.addEventListener('click', () => {
    const images = snapshots.filter(snapshot => selected.has(snapshot));
    if (!images.length) return;
    const url = URL.createObjectURL(buildSnapshotPdf(images));
    const download = document.createElement('a');
    download.href = url;
    download.download = 'turks-head-snapshots.pdf';
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  snapshots.forEach(show);
  updateStatus();

  return {
    localize() {
      grid.replaceChildren();
      snapshots.forEach(show);
      updateStatus();
    },
    add(snapshot) {
      const index = snapshots.length;
      snapshots.push(snapshot);
      show(snapshot, index);
      save(t('album.added'));
      section.scrollIntoView({ block: 'nearest' });
    }
  };
}

const album = createSnapshotAlbum();

function updateInstructionStep(index) {
  Array.from(table.rows).forEach((row, i) => {
    const active = i === index;
    row.classList.toggle('current-step', active);
    const button = row.querySelector('.run-button');
    if (active) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
}

function render(knot, direction, refreshPreview = true) {
  diagram.replaceChildren();
  table.replaceChildren();
  const raise = topic === 'raising' ? generateRaise(raisingLeads, raisingBights, direction)
    : topic === 'lengthening' ? (knot.leads === 3 && knot.bights === 7 ? handLengthening(knot) : generateLengthening(knot)) : null;
  document.querySelector('#knots-crossing-key').hidden = Boolean(raise);
  document.querySelector('#regular-tying-help').hidden = Boolean(raise);
  document.querySelector('#crossings-heading').textContent = t(raise?.visibleAt ? 'topics.lengthenAction' : raise ? 'topics.raiseAction' : 'instructions.crossings');
  document.querySelector('#walkthrough-heading').textContent = t(raise?.moves ? 'topics.plaitHeading' : raise?.visibleAt ? 'topics.lengthenTrace' : 'topics.raiseWalkthrough');
  if (raise) {
    updateFlatStep = renderWalkthroughDiagram(raise);
    raise.frames.forEach((frame, index) => {
      const row = table.insertRow();
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'run-button';
      button.textContent = frame.crossing ? `${index} · ${frame.crossing.over ? 'O' : 'U'}` : String(index);
      button.addEventListener('click', () => preview.jump(index));
      row.insertCell().append(button);
      const action = row.insertCell();
      action.textContent = walkthroughInstruction(raise, frame);
      if (frame.move) {
        const swatch = document.createElement('span');
        swatch.className = 'swatch';
        swatch.style.backgroundColor = plaitColors[frame.move.moving];
        swatch.setAttribute('aria-hidden', 'true');
        action.prepend(swatch, ' ');
      }
      const activeSegments = raise.segments(index).filter(segment => segment.working || (index === 0 && (!raise.visibleAt || raise.moves)));
      const uniqueSections = new Map(activeSegments.map(segment => [segment.label, segment]));
      for (const segment of uniqueSections.values()) {
        const section = document.createElement('span');
        section.className = 'raise-section';
        const swatch = document.createElement('span');
        swatch.className = 'swatch';
        swatch.style.backgroundColor = segment.color;
        swatch.setAttribute('aria-hidden', 'true');
        const tail = t('topics.raiseTail');
        const from = segment.label ?? tail;
        const end = !raise.visibleAt && segment.end === frame.end && frame.end < raise.frames.at(-1).end &&
          !raise.turns.some(turn => turn.tick === frame.end)
          ? t('topics.raiseEnd')
          : segment.to ?? tail;
        section.append(swatch, `${from} → ${end}`);
        action.append(section);
      }
      button.setAttribute('aria-label', `${index}. ${walkthroughInstruction(raise, frame)}`);
    });
    if (refreshPreview) preview.load(knot, raise);
    else preview.localize();
    summary.textContent = document.querySelector('#topic-intro').textContent;
    return;
  }
  updateFlatStep = renderDiagram(knot);
  knot.runs.forEach((run, index) => {
    const row = table.insertRow();
    const cell = row.insertCell();
    const button = document.createElement('a');
    button.href = '#knot-3d';
    button.className = 'run-button';
    button.dataset.trailEvent = 'select-run';

    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.backgroundColor = run.color;
    swatch.setAttribute('aria-hidden', 'true');
    button.append(swatch, `${run.label} → ${run.to}`);
    cell.append(button);
    const crossings = row.insertCell();
    crossings.className = 'crossings';
    crossings.textContent = run.visits.map(visit => visit.instruction).join(' ') || t('instructions.noCrossings');
    button.addEventListener('click', event => {
      event.preventDefault();
      resultTabs.show3D();
      preview.jump(index + 1, index);
      document.querySelector('#knot-3d').scrollIntoView({ block: 'nearest' });
    });
  });
  if (refreshPreview) preview.load(knot, null);
  else preview.localize();
  summary.textContent = t('generator.summary', { ...knot, crossings: knot.visits.length / 2, direction: directionName(direction) });
}

function generate(refreshPreview = true) {
  if (!refreshPreview && current && !results.hidden) {
    render(generateKnot(current.leads, current.bights, current.direction), current.direction, false);
    return;
  }
  const { leads, bights, direction } = form.elements;
  const issue = validate(leads.valueAsNumber, bights.valueAsNumber);
  error.hidden = !issue;
  error.textContent = issue ? t(`validation.${issue.key}`, {
    ...issue.values, field: issue.field ? t(`generator.${issue.field}`) : undefined
  }) : '';
  results.hidden = Boolean(issue);
  if (issue) preview.pause();
  for (const field of [leads, bights]) {
    if (issue && (!issue.field || issue.field === field.name)) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  }
  if (!issue) {
    current = { leads: leads.valueAsNumber, bights: bights.valueAsNumber, direction: direction.value };
    render(generateKnot(current.leads, current.bights, current.direction), current.direction);
  }
}

let current;

document.querySelector('#flat-snapshot').addEventListener('click', async () => {
  const svg = diagram.querySelector('svg');
  if (!current || !svg) return;
  const snapshot = {
    ...current, view: 'flat', step: Number(document.querySelector('#knot-step').value),
    total: Number(document.querySelector('#knot-step').max), size: 960
  };
  const copy = svg.cloneNode(true);
  copy.setAttribute('width', snapshot.size);
  copy.setAttribute('height', snapshot.size);
  const copiedNodes = copy.querySelectorAll('g,path,text');
  for (const [i, node] of Array.from(svg.querySelectorAll('g,path,text')).entries()) {
    const style = getComputedStyle(node);
    const target = copiedNodes[i];
    for (const property of ['display', 'opacity', 'stroke-dasharray', 'fill', 'font-family', 'font-weight', 'text-anchor', 'dominant-baseline']) {
      target.style.setProperty(property, style.getPropertyValue(property));
    }
  }
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  try {
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = snapshot.size;
    const context = canvas.getContext('2d');
    context.fillStyle = getComputedStyle(diagram).getPropertyValue('--paper').trim() || '#fffdf7';
    context.fillRect(0, 0, snapshot.size, snapshot.size);
    context.drawImage(image, 0, 0, snapshot.size, snapshot.size);
    album.add({ ...snapshot, image: canvas.toDataURL('image/jpeg', .9) });
  } catch {
    document.querySelector('#album-status').textContent = t('album.captureFailed');
    document.querySelector('.snapshot-album').scrollIntoView({ block: 'nearest' });
  }
});

function createResultTabs() {
  const tabList = results.querySelector('.result-tabs');
  const tabs = Array.from(tabList.querySelectorAll('[role="tab"]'));
  const layout = results.querySelector('.layout');
  const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
  const narrow = matchMedia('(max-width: 760px)');
  const isTabbed = () => narrow.matches && document.documentElement.dataset.nativePlatform !== 'macos';

  function select(index, focus = false) {
    layout.dataset.activePanel = panels[index].id;
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
    });
    if (focus) tabs[index].focus({ preventScroll: true });
  }

  function updatePanelRoles() {
    panels.forEach((panel, i) => {
      if (isTabbed()) panel.setAttribute('role', 'tabpanel');
      else panel.removeAttribute('role');
      panel.setAttribute('aria-labelledby', isTabbed() ? tabs[i].id : panel.querySelector('h2').id);
    });
  }

  tabs.forEach((tab, index) => tab.addEventListener('click', () => select(index)));
  tabList.addEventListener('keydown', event => {
    const index = tabs.indexOf(event.target);
    if (index < 0) return;
    const shortcuts = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1
    };
    if (!Object.hasOwn(shortcuts, event.key)) return;
    event.preventDefault();
    select(shortcuts[event.key], true);
  });
  narrow.addEventListener('change', updatePanelRoles);
  updatePanelRoles();

  return { show3D() {
    if (isTabbed()) select(0, true);
  } };
}

const resultTabs = createResultTabs();

const lesson = document.querySelector('#topic-lesson');
const stages = document.querySelector('#topic-stages');
const family = document.querySelector('#lengthening-family');
const raisingForm = document.querySelector('#raising-form');
const raisingError = document.querySelector('#raising-error');
const topicLinks = document.querySelectorAll('.topic-nav a');
const topicsMenu = document.querySelector('#topics-menu');
const topicsToggle = document.querySelector('#topics-toggle');
const topicsLinks = document.querySelector('#topics-links');

function setTopicsOpen(open) {
  topicsLinks.hidden = !open;
  topicsToggle.setAttribute('aria-expanded', String(open));
}
const lengthening = [
  { leads: 3, start: 4, guide: 'https://howtotiethings.com/knots/under-plait-lengthening-turks-head/' },
  { leads: 4, start: 3, guide: 'https://www.mi.sanu.ac.rs/vismath/pennock1/index.html' },
  { leads: 5, start: 6, guide: 'https://goldenknots.com/turksheadnotes.html' },
  { leads: 5, start: 7, guide: 'https://goldenknots.com/turksheadnotes.html' },
  { leads: 5, start: 8, guide: 'https://goldenknots.com/turksheadnotes.html' },
  { leads: 5, start: 9, guide: 'https://goldenknots.com/turksheadnotes.html' }
];
let topic = 'basic';
let stage = 0;
const knotLabel = ([leads, bights]) => `${leads}L × ${bights}B`;
const raiseSizes = (leads, bights) => ({ starter: [leads, bights], target: [leads + 2, raiseTargetBights(leads, bights)] });
let raisingLeads = 3;
let raisingBights = 2;
const fixedStarterBights = { 'three-five': 5, 'three-eleven': 11 };
const raisingBightDelta = () => raisingForm.elements.start.value === 'b' ? 1 : -1;

raisingForm.elements.start.addEventListener('change', () => {
  const { leads, bights } = raisingForm.elements;
  const fixedBights = fixedStarterBights[raisingForm.elements.start.value];
  if (fixedBights) {
    leads.value = 3;
    bights.value = fixedBights;
  } else if (leads.validity.valid) bights.value = leads.valueAsNumber + raisingBightDelta();
  raisingIssue = '';
  showRaisingError();
});
let raisingIssue = '';

function showRaisingError() {
  raisingError.hidden = !raisingIssue;
  raisingError.textContent = raisingIssue ? t(raisingIssue, { bights: fixedStarterBights[raisingForm.elements.start.value] }) : '';
}

raisingForm.addEventListener('submit', event => {
  event.preventDefault();
  const { leads, bights } = raisingForm.elements;
  const count = leads.valueAsNumber;
  const fixedBights = fixedStarterBights[raisingForm.elements.start.value];
  const validStarter = fixedBights ? count === 3 && bights.valueAsNumber === fixedBights
    : bights.valueAsNumber === count + raisingBightDelta();
  raisingIssue = !leads.validity.valid || !bights.validity.valid ? 'topics.raiseRange'
    : !validStarter ? (fixedBights ? 'topics.raiseFixedError' : 'topics.raiseFamily') : '';
  showRaisingError();
  if (raisingIssue) return;
  raisingLeads = count;
  raisingBights = bights.valueAsNumber;
  showTopic();
});

lengthening.forEach(({ leads, start }, i) => family.add(new Option(knotLabel([leads, start]), i)));

const repeatPanel = document.querySelector('#weave-repeat');

function drawRepeat(leads) {
  const target = document.querySelector('#weave-drawing');
  target.replaceChildren();
  const svg = svgElement('svg', {
    viewBox: '0 0 640 140', role: 'img', 'aria-label': t('topics.repeatDrawing')
  }, target);
  const colors = ['#215ab0', '#b85c24', '#188065', '#7449a5', '#b82d54'];
  const order = Array.from({ length: leads }, (_, index) => index + 1);
  const block = 570 / leads;
  const cell = block / (leads - 1);
  const y = index => 36 + index * (80 / (leads - 1));
  const label = (x, ordinate, value, parent = svg) => {
    svgElement('text', { x, y: ordinate, 'text-anchor': 'middle' }, parent).textContent = value;
  };
  order.forEach((number, lane) => label(17, y(lane) + 4, number));
  for (let bight = 0; bight < leads; bight++) {
    const left = 35 + bight * block;
    const group = svgElement('g', { fill: 'none' }, svg);
    svgElement('line', { x1: left, x2: left, y1: 24, y2: 126, stroke: '#b9c3b7', 'stroke-dasharray': '3 3' }, svg);
    for (let crossing = 0; crossing < leads - 1; crossing++) {
      const start = left + crossing * cell;
      const stroke = (lane, destination, outline = false) => {
        svgElement('path', {
          d: `M${start} ${y(lane)} C${start + cell / 2} ${y(lane)} ${start + cell / 2} ${y(destination)} ${start + cell} ${y(destination)}`,
          stroke: outline ? '#fffdf5' : colors[order[lane] - 1], 'stroke-width': outline ? 8 : 4
        }, group);
      };
      for (let lane = 0; lane < leads; lane++) {
        if (lane !== crossing && lane !== crossing + 1) stroke(lane, lane);
      }
      const over = crossing + crossing % 2;
      const under = crossing + (over === crossing ? 1 : 0);
      stroke(under, over);
      stroke(over, under, true);
      stroke(over, under);
      [order[crossing], order[crossing + 1]] = [order[crossing + 1], order[crossing]];
    }
  }
  order.forEach((number, lane) => label(623, y(lane) + 4, number));
}

function showTopic(refreshKnot = true) {
  const isRaising = topic === 'raising';
  const example = lengthening[Number(family.value)];
  const { starter, target } = raiseSizes(raisingLeads, raisingBights);
  const sequence = isRaising ? [target] : [1, 2].map(repeat => [example.leads, example.start + repeat * example.leads]);
  const [leads, bights] = sequence[stage];
  const previous = isRaising ? '' : knotLabel([leads, bights - leads]);
  document.querySelector('#topic-title').textContent = t(`topics.${topic}`);
  document.querySelector('#topic-intro').textContent = t(isRaising ? 'topics.raisingIntro' : 'topics.lengtheningIntro', {
    starter: knotLabel(starter), target: knotLabel(target)
  });
  raisingForm.hidden = !isRaising;
  if (isRaising) showRaisingError();
  document.querySelector('#lengthening-family-control').hidden = isRaising;
  repeatPanel.hidden = isRaising;
  stages.hidden = isRaising;
  document.querySelector('#topic-stage-note').hidden = isRaising;
  document.querySelector('#topic-guide').parentElement.hidden = isRaising && (raisingLeads > 5 || (raisingLeads === 3 && [5, 11].includes(raisingBights)));
  document.querySelector('#topic-guide').textContent = t(
    !isRaising && leads === 4 ? 'topics.geometryGuide' : 'topics.guide'
  );
  if (!isRaising) drawRepeat(leads);
  document.querySelector('#topic-guide').href = isRaising
    ? raisingBights > raisingLeads ? 'https://goldenknots.com/teaching.html'
      : raisingLeads === 4 ? 'https://www.youtube.com/watch?v=Q1mcKhZqdTE&t=174s' : 'https://goldenknots.com/handout7x6.pdf'
    : example.guide;
  if (!isRaising) {
    document.querySelector('#topic-stage-note').textContent = t(
      'topics.lengthened', { previous, added: leads }
    );
  }
  stages.replaceChildren(...(isRaising ? [] : sequence).map((pair, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${knotLabel([pair[0], pair[1] - pair[0]])} → ${knotLabel(pair)}`;
    button.setAttribute('aria-pressed', String(index === stage));
    button.addEventListener('click', () => {
      stage = index;
      showTopic();
      stages.children[index].focus();
    });
    return button;
  }));
  if (!isRaising) {
    error.hidden = true;
    preview.pause();
    results.hidden = true;
    return;
  }
  if (refreshKnot) {
    error.hidden = true;
    results.hidden = false;
    const direction = form.elements.direction.value;
    current = { leads, bights, direction };
    render(generateKnot(leads, bights, direction), direction);
  } else {
    generate(false);
  }
}

function navigateTopic() {
  const page = location.hash.slice(1);
  topic = ['raising', 'lengthening'].includes(page) ? page : 'basic';
  stage = 0;
  const basic = topic === 'basic';
  form.hidden = !basic;
  lesson.hidden = basic;
  for (const link of topicLinks) {
    if (link.hash === '#' + topic) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  setTopicsOpen(false);
  topicsToggle.toggleAttribute('data-topic-active', !basic);
  if (basic) generate();
  else {
    if (topic === 'raising') resultTabs.show3D();
    showTopic();
  }
}

family.addEventListener('change', () => {
  stage = 0;
  showTopic();
});
topicsToggle.addEventListener('click', () => setTopicsOpen(topicsLinks.hidden));
topicsLinks.addEventListener('click', event => {
  if (!event.target.closest('a')) return;
  setTopicsOpen(false);
  topicsToggle.focus({ preventScroll: true });
});
document.addEventListener('pointerdown', event => {
  if (!topicsLinks.hidden && !topicsMenu.contains(event.target)) setTopicsOpen(false);
});
topicsMenu.addEventListener('focusout', event => {
  if (event.relatedTarget && !topicsMenu.contains(event.relatedTarget)) setTopicsOpen(false);
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || topicsLinks.hidden) return;
  const focusInside = topicsMenu.contains(document.activeElement);
  setTopicsOpen(false);
  if (focusInside) topicsToggle.focus();
});
window.addEventListener('hashchange', navigateTopic);

for (const [id, language] of Object.entries(dictionary.locales)) languageSelect.add(new Option(language.name, id));
for (const id of Object.keys(dictionary.cultures)) cultureSelect.add(new Option('', id));
languageSelect.value = locale;
cultureSelect.value = culture;
applyLanguage();
renderGlossary();
languageSelect.addEventListener('change', () => {
  locale = languageSelect.value;
  saveLanguageSettings();
  applyLanguage();
  renderGlossary();
  album.localize();
  if (topic === 'basic') generate(false);
  else showTopic(false);
});
cultureSelect.addEventListener('change', () => {
  culture = cultureSelect.value;
  saveLanguageSettings();
  renderGlossary();
});

form.addEventListener('submit', event => {
  event.preventDefault();
  generate();
});
navigateTopic();

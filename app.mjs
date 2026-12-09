import { generateKnot, validate } from './knot.mjs';

const form = document.querySelector('#knot-form');
const diagram = document.querySelector('#diagram');
const table = document.querySelector('#runs');
const results = document.querySelector('#results');
const error = document.querySelector('#error');
const summary = document.querySelector('#summary');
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
    'aria-label': `Flat ${leads}-lead, ${bights}-bight Turk’s head diagram`
  }, container);
  svg.style.minWidth = bights > 14 ? '560px' : '0';
  const width = Math.min(9, 75 / Math.max(leads, bights));
  const cords = runs.map(run => {
    const group = svgElement('g', { class: 'run', fill: 'none', 'stroke-linejoin': 'round' }, svg);
    let start = run.start;
    let path = '';
    // Break only the under-strand. The over-strand keeps the color of its own run.
    for (const visit of run.visits.filter(visit => !visit.over)) {
      const a = tangent(point, visit.tick);
      const b = tangent(point, visit.partner);
      const normalSpeed = Math.abs(a.x * b.y - a.y * b.x) / Math.hypot(b.x, b.y);
      const gap = Math.min(.42, (width / 2 + 2) / normalSpeed);
      path += arc(point, start, visit.tick - gap, 10);
      start = visit.tick + gap;
    }
    path += arc(point, start, run.end, 10);
    svgElement('path', { d: path, stroke: '#28312f', 'stroke-width': width }, group);
    svgElement('path', { d: path, stroke: run.color, 'stroke-width': width * .77 }, group);
    return group;
  });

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
  return cords;
}

function createKnotPreview() {
  const canvas = document.querySelector('#knot-3d');
  const context = canvas.getContext('2d');
  const tilt = document.querySelector('#knot-tilt');
  const heightInput = document.querySelector('#knot-height');
  const slider = document.querySelector('#knot-step');
  const play = document.querySelector('#knot-play');
  const status = document.querySelector('#knot-step-label');
  let runs = [];
  let mesh = [];
  let knot;
  let height = heightInput.valueAsNumber;
  let step = 0;
  let selected = -1;
  let timer;

  function draw() {
    const width = canvas.clientWidth;
    if (!context || !width) return;
    const dpr = window.devicePixelRatio || 1;
    const pixels = Math.round(width * dpr);
    if (canvas.width !== pixels || canvas.height !== pixels) {
      canvas.width = canvas.height = pixels;
    }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, width);
    const angle = Number(tilt.value) * Math.PI / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const extent = Math.max(237, 237 * cos + height / 2 * sin);
    const scale = width / Math.max(525, 2 * (extent + 16));
    const faces = [];

    for (const strip of mesh) {
      if (strip.run >= step) break;
      const project = ({ x, y, z }) => ({
        x: width / 2 + scale * x,
        y: width / 2 + scale * (y * cos + z * sin),
        depth: -y * sin + z * cos
      });
      const left = strip.left.map(project);
      const right = strip.right.map(project);
      for (let side = 0; side < left.length; side++) {
        const next = (side + 1) % left.length;
        const vertices = [left[side], left[next], right[next], right[side]];
        const depth = (vertices[0].depth + vertices[2].depth) / 2;
        const light = Math.sin((side + .5) * 2 * Math.PI / left.length + angle);
        faces.push({ vertices, depth, light, run: strip.run });
      }
    }

    faces.sort((a, b) => a.depth - b.depth);
    const shades = runs.map(run => ({
      light: `color-mix(in srgb, ${run.color} 84%, white)`,
      mid: run.color,
      dark: `color-mix(in srgb, ${run.color} 72%, #28312f)`
    }));
    context.lineWidth = .45;
    for (const { vertices, light, run } of faces) {
      const colors = shades[run];
      const color = light > .35 ? colors.light : light < -.35 ? colors.dark : colors.mid;
      context.globalAlpha = selected === -1 || selected === run ? 1 : .2;
      context.beginPath();
      context.moveTo(vertices[0].x, vertices[0].y);
      for (const vertex of vertices.slice(1)) context.lineTo(vertex.x, vertex.y);
      context.closePath();
      context.fillStyle = context.strokeStyle = color;
      context.fill();
      context.stroke();
    }
    context.globalAlpha = 1;
  }

  function showStep(value) {
    step = value;
    slider.value = value;
    const run = runs[value - 1];
    const label = run ? ` · ${run.label} → ${run.to}` : ' · Start';
    status.value = `${value} of ${runs.length}${label}`;
    slider.setAttribute('aria-valuetext', status.value);
    draw();
  }

  function pause() {
    clearInterval(timer);
    timer = undefined;
    play.textContent = 'Play';
  }

  play.addEventListener('click', () => {
    if (timer !== undefined) {
      pause();
      return;
    }
    if (step === runs.length) showStep(0);
    play.textContent = 'Pause';
    timer = setInterval(() => {
      showStep(step + 1);
      if (step === runs.length) pause();
    }, 750);
  });
  slider.addEventListener('input', () => {
    pause();
    showStep(Number(slider.value));
  });
  tilt.addEventListener('input', draw);
  heightInput.addEventListener('input', () => {
    if (!knot || !heightInput.validity.valid) return;
    height = heightInput.valueAsNumber;
    mesh = buildKnotMesh(knot, height);
    draw();
  });
  heightInput.addEventListener('change', () => heightInput.reportValidity());
  new ResizeObserver(draw).observe(canvas);

  function load(nextKnot) {
    pause();
    knot = nextKnot;
    runs = knot.runs;
    selected = -1;
    slider.max = runs.length;
    mesh = buildKnotMesh(knot, height);
    showStep(runs.length);
  }

  function highlight(run) {
    selected = run;
    draw();
  }

  return { load, highlight, pause };
}

function buildKnotMesh({ point, leads, runs }, height) {
  const sides = 8;
  const intervals = Math.max(72, leads * 10);
  const radius = Math.min(5.5, 48 / leads, 96 / runs.length);
  function elevation(tick) {
    // At every crossing tick, this sign matches the flat diagram's over visit.
    return -(height / 2) * Math.sin(Math.PI * tick / leads) * Math.cos(Math.PI * tick);
  }

  const strips = [];
  for (const [index, run] of runs.entries()) {
    const rings = Array.from({ length: intervals + 1 }, (_, i) => {
      const tick = run.start + (run.end - run.start) * i / intervals;
      const { x, y } = point(tick);
      const z = elevation(tick);
      const { x: dx, y: dy } = tangent(point, tick);
      const horizontal = Math.hypot(dx, dy);
      const dz = (elevation(tick + .001) - elevation(tick - .001)) / .002;
      const speed = Math.hypot(horizontal, dz);
      return Array.from({ length: sides }, (_, side) => {
        const angle = 2 * Math.PI * side / sides;
        const normal = radius * Math.cos(angle) / horizontal;
        const binormal = radius * Math.sin(angle) / speed;
        return {
          x: x - normal * dy - binormal * dz * dx / horizontal,
          y: y + normal * dx - binormal * dz * dy / horizontal,
          z: z + binormal * horizontal
        };
      });
    });
    for (let i = 0; i < intervals; i++) {
      strips.push({ left: rings[i], right: rings[i + 1], run: index });
    }
  }
  return strips;
}

function render(knot, direction) {
  preview.load(knot);
  diagram.replaceChildren();
  table.replaceChildren();
  const cords = renderDiagram(knot);
  let selected = -1;
  const buttons = knot.runs.map((run, index) => {
    const row = table.insertRow();
    const cell = row.insertCell();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'run-button';
    button.dataset.trailEvent = 'select-run';
    button.setAttribute('aria-pressed', 'false');
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.backgroundColor = run.color;
    swatch.setAttribute('aria-hidden', 'true');
    button.append(swatch, `${run.label} → ${run.to}`);
    cell.append(button);
    const crossings = row.insertCell();
    crossings.className = 'crossings';
    crossings.textContent = run.visits.map(visit => visit.instruction).join(' ') || 'None';
    button.addEventListener('click', () => {
      selected = selected === index ? -1 : index;
      cords.forEach((cord, i) => cord.classList.toggle('muted', selected !== -1 && i !== selected));
      preview.highlight(selected);
      buttons.forEach((control, i) => control.setAttribute('aria-pressed', String(i === selected)));
    });
    return button;
  });
  summary.textContent = `${knot.leads} leads · ${knot.bights} bights · ${knot.visits.length / 2} crossings · ${direction}`;
}

function generate() {
  const { leads, bights, direction } = form.elements;
  const issue = validate(leads.valueAsNumber, bights.valueAsNumber);
  error.hidden = !issue;
  error.textContent = issue?.message ?? '';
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

const gridForm = document.querySelector('#grid-form');
const grid = document.querySelector('#workspace-grid');
const workspaceStatus = document.querySelector('#workspace-status');
const storageKey = 'turks-head-comparison-v1';
let current;
let workspace = { columns: 2, rows: 2, pins: [] };

function validDimension(value) {
  return Number.isInteger(value) && value >= 1 && value <= 8;
}

try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (saved && validDimension(saved.columns) && validDimension(saved.rows) && Array.isArray(saved.pins)) {
    const pins = saved.pins.filter(pin => pin && !validate(pin.leads, pin.bights) &&
      ['clockwise', 'counterclockwise'].includes(pin.direction));
    workspace = { columns: saved.columns, rows: saved.rows, pins: pins.slice(0, saved.columns * saved.rows) };
  }
} catch {
  // The workspace still works if browser storage is unavailable.
}

function renderWorkspace(message = '') {
  const { columns, rows, pins } = workspace;
  const capacity = columns * rows;
  gridForm.elements.columns.value = columns;
  gridForm.elements.rows.value = rows;
  grid.style.setProperty('--columns', columns);
  grid.replaceChildren();
  for (let index = 0; index < capacity; index++) {
    const pin = pins[index];
    const tile = document.createElement(pin ? 'article' : 'div');
    tile.className = pin ? 'workspace-tile' : 'workspace-tile empty';
    grid.append(tile);
    if (!pin) {
      tile.setAttribute('aria-hidden', 'true');
      continue;
    }
    const header = document.createElement('div');
    header.className = 'tile-heading';
    const title = document.createElement('h3');
    title.textContent = `${pin.leads} leads · ${pin.bights} bights`;
    const remove = document.createElement('button');
    remove.dataset.trailEvent = 'remove-pinned-knot';
    remove.type = 'button';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove ${title.textContent}, ${pin.direction}`);
    remove.addEventListener('click', () => {
      workspace.pins.splice(index, 1);
      saveWorkspace('Knot removed.');
      (grid.querySelectorAll('button')[index] ?? grid.querySelector('button') ?? document.querySelector('#pin')).focus();
    });
    header.append(title, remove);
    const direction = document.createElement('p');
    direction.textContent = pin.direction === 'clockwise' ? 'Clockwise' : 'Counterclockwise';
    tile.append(header, direction);
    renderDiagram(generateKnot(pin.leads, pin.bights, pin.direction), tile);
  }
  workspaceStatus.textContent = `${message ? message + ' ' : ''}${pins.length} of ${capacity} slots filled.`;
}

function saveWorkspace(message) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(workspace));
  } catch {
    message += ' Browser storage is unavailable.';
  }
  renderWorkspace(message);
}

gridForm.addEventListener('submit', event => {
  event.preventDefault();
  const columns = gridForm.elements.columns.valueAsNumber;
  const rows = gridForm.elements.rows.valueAsNumber;
  if (!validDimension(columns) || !validDimension(rows)) {
    workspaceStatus.textContent = 'Enter whole numbers from 1 to 8 for columns and rows.';
    return;
  }
  if (columns * rows < workspace.pins.length) {
    workspaceStatus.textContent = `Choose a grid with at least ${workspace.pins.length} slots for the pinned knots.`;
    return;
  }
  workspace = { ...workspace, columns, rows };
  saveWorkspace('Grid resized.');
});

document.querySelector('#pin').addEventListener('click', () => {
  if (workspace.pins.length === workspace.columns * workspace.rows) {
    workspaceStatus.textContent = 'The workspace is full. Resize the grid or remove a pin.';
  } else if (workspace.pins.some(pin => Object.keys(current).every(key => current[key] === pin[key]))) {
    workspaceStatus.textContent = 'This knot is already pinned.';
  } else {
    workspace.pins.push({ ...current });
    saveWorkspace('Knot pinned.');
  }
  document.querySelector('.workspace').scrollIntoView({ block: 'nearest' });
});

renderWorkspace();
form.addEventListener('submit', event => {
  event.preventDefault();
  generate();
});
generate();

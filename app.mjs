import { generateKnot, validate } from './knot.mjs';

const form = document.querySelector('#knot-form');
const diagram = document.querySelector('#diagram');
const table = document.querySelector('#runs');
const results = document.querySelector('#results');
const error = document.querySelector('#error');
const summary = document.querySelector('#summary');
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

function render(knot, direction) {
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

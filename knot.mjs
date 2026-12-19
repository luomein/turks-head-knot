export const limits = { leads: 24, bights: 30 };

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

export function validate(leads, bights) {
  for (const [name, value] of Object.entries({ leads, bights })) {
    if (!Number.isSafeInteger(value) || value < 1) {
      return { field: name, key: "positiveWholeNumber", values: { field: name }, message: `Enter a positive whole number for ${name}.` };
    }
  }
  const strands = gcd(leads, bights);
  if (strands > 1) {
    return { key: "multipleStrands", values: { leads, bights, strands }, message: `${leads} leads and ${bights} bights share a common divisor of ${strands}. This pattern needs ${strands} strands. Choose counts with a greatest common divisor of 1 for a single strand.` };
  }
  for (const [name, value] of Object.entries({ leads, bights })) {
    if (value > limits[name]) {
      return { field: name, key: "diagramLimit", values: { field: name, limit: limits[name] }, message: `This single-strand pattern exceeds the diagram limit of ${limits[name]} ${name}.` };
    }
  }
  return null;
}

const palette = ['#2468b2', '#b65a21', '#20805c', '#774bad', '#b33350', '#917014'];

export function generateKnot(leads, bights, direction) {
  const error = validate(leads, bights);
  if (error) throw new RangeError(error.message);

  const ticks = 2 * leads * bights;
  const orientation = direction === 'clockwise' ? 1 : -1;
  const tau = Math.PI * 2;
  const visits = [];
  const runs = Array.from({ length: 2 * bights }, (_, index) => {
    // The outer turns are staggered by half a slot when leads is odd.
    const angleIndex = index * leads;
    const label = `${index % 2 ? 'B' : 'A'}${Math.floor((angleIndex % (2 * bights)) / 2) + 1}`;
    const color = index < palette.length ? palette[index] :
      `hsl(${(index - palette.length) * 137.508 % 360} 67% ${index % 2 ? 34 : 58}%)`;
    return { label, color, start: index * leads, visits: [] };
  });

  for (let tick = 1; tick < ticks; tick += 1) {
    if (tick % leads === 0) continue;
    // Equal angle requires a difference divisible by 2*bights.
    // Equal radius on opposite slopes requires a sum divisible by 2*leads.
    let partner = (tick + 2 * bights) % ticks;
    while ((tick + partner) % (2 * leads) !== 0) {
      partner = (partner + 2 * bights) % ticks;
    }
    const run = Math.floor(tick / leads);
    const over = visits.length % 2 === 0;
    const visit = { tick, partner, run, over, instruction: partner > tick ? '·' : over ? 'O' : 'U' };
    visits.push(visit);
    runs[run].visits.push(visit);
  }

  for (const [index, run] of runs.entries()) {
    run.end = run.start + leads;
    run.to = runs[(index + 1) % runs.length].label;
  }

  function point(tick) {
    const t = tau * tick / ticks;
    const radius = 156 - 81 * Math.cos(bights * t);
    const angle = orientation * leads * t;
    return { x: radius * Math.sin(angle), y: -radius * Math.cos(angle), angle };
  }

  return { leads, bights, direction, ticks, point, visits, runs };
}

// Each square family uses its own starting phase so the existing wraps
// retain the signed crossing order of the smaller knot.
const threeLeadRaises = { 5: { bights: 9, start: 4 }, 11: { bights: 19, start: 3 } };

export function raiseTargetBights(leads, bights) {
  return (leads === 3 ? threeLeadRaises[bights]?.bights : undefined) ?? bights + 2;
}

export function generateRaise(starterLeads, starterBights, direction) {
  const leads = starterLeads + 2;
  const startB = starterBights > starterLeads;
  const example = starterLeads === 3 ? threeLeadRaises[starterBights] : undefined;
  const knot = generateKnot(leads, raiseTargetBights(starterLeads, starterBights), direction);
  const start = example?.start ?? (startB ? leads + 2 : leads - 1);
  // Keep the verified crossing phase and orient the selected rim at the tail.
  const inwardTail = !startB;
  const rimSign = inwardTail ? -1 : 1;
  const relabel = label => inwardTail ? (label[0] === 'A' ? 'B' : 'A') + label.slice(1) : label;
  const runs = knot.runs.map(run => ({ ...run, label: relabel(run.label), to: relabel(run.to) }));
  const wrap = 2 * knot.bights;
  const unwrap = tick => tick < start ? tick + knot.ticks : tick;
  const visits = knot.visits.map(({ tick, partner, over }) => ({
    tick: unwrap(tick), partner: unwrap(partner), over
  }));
  const overVisits = new Map(visits.filter(visit => visit.over).map(visit => [visit.tick, visit]));
  const frames = [{ end: start + starterLeads * wrap, pass: starterLeads, kind: 'starter', starterLeads, starterBights }];
  for (let pass = starterLeads + 1; pass <= leads; pass++) {
    const begin = start + (pass - 1) * wrap;
    const end = begin + wrap;
    const crossings = visits.filter(v => v.tick >= begin && v.tick < end && v.partner < v.tick)
      .sort((a, b) => a.tick - b.tick);
    crossings.forEach((crossing, index) => frames.push({
      crossing: { ...crossing, earlierPass: Math.floor((crossing.partner - start) / wrap) + 1 },
      pass, index: index + 1, count: crossings.length, end: crossing.tick + .4, kind: 'crossing', starterLeads, starterBights
    }));
    frames.push({ end, pass, kind: pass === leads ? 'finished' : 'pass', starterLeads, starterBights });
  }
  function flatPoint(tick) {
    const { angle } = knot.point(tick);
    const radius = 156 - rimSign * 81 * Math.cos(Math.PI * tick / leads);
    return { x: radius * Math.sin(angle), y: -radius * Math.cos(angle), angle };
  }
  function point(tick, end) {
    const before = overVisits.get(Math.floor(tick));
    const after = overVisits.get(Math.ceil(tick));
    const laid = visit => visit && visit.tick < end && visit.partner < end && Math.abs(visit.tick - tick) < .88;
    const crossing = laid(before) ? before : laid(after) ? after : null;
    const blend = crossing ? 1 - Math.abs(tick - crossing.tick) / .88 : 0;
    return {
      angle: Math.PI - knot.point(tick).angle,
      level: -rimSign * .5 * Math.cos(Math.PI * tick / knot.leads),
      liftWeight: blend ** 3 * (10 - 15 * blend + 6 * blend ** 2),
      liftAtStep: 0
    };
  }
  const cutRun = runs[Math.floor(start / leads)];
  const sections = [
    { ...cutRun, start, label: null },
    ...runs.filter(run => run.start > start),
    ...runs.filter(run => run.start < cutRun.start).map(run => ({
      ...run, start: run.start + knot.ticks, end: run.end + knot.ticks
    })),
    { ...cutRun, start: cutRun.start + knot.ticks, end: knot.ticks + start, to: null }
  ];
  const turns = runs.map(run => ({
    tick: unwrap(run.start), label: run.label, inner: run.label.startsWith('A')
  })).sort((a, b) => a.tick - b.tick);

  function segments(step) {
    const { end } = frames[step];
    const previous = frames[step - 1]?.end ?? end;
    return sections.flatMap(section => {
      const start = section.start;
      const stop = Math.min(section.end, end);
      if (start >= stop) return [];
      const split = Math.max(start, Math.min(previous, stop));
      const laid = { ...section, end: split, working: false };
      const added = { ...section, start: split, end: stop, working: true };
      return [laid, added].filter(segment => segment.start < segment.end);
    });
  }

  function upcoming(step) {
    const { end } = frames[step];
    return sections.filter(section => section.end > end).map(section => ({
      ...section, start: Math.max(section.start, end), upcoming: true
    }));
  }

  return { frames, point, flatPoint, visits, segments, upcoming, turns, start, inwardTail };
}

// Inserting a full repeat adds 2*leads angular ticks. The two sides
// of the insertion have matching radial levels on every wrap.
export function generateLengthening(knot) {
  const { leads, bights, ticks, runs, visits } = knot;
  const wrap = 2 * bights;
  const width = 2 * leads;
  const sections = Array.from({ length: leads }, (_, i) => ({
    start: i * wrap + .5, end: i * wrap + .5 + width
  }));
  const frames = [{ kind: 'starter', end: null }];
  sections.forEach(({ start, end }, i) => {
    const pass = i + 1;
    const crossings = visits.filter(visit =>
      visit.tick > start && visit.tick < end && visit.partner < start
    );
    crossings.forEach(crossing => {
      const earlier = runs[Math.floor(crossing.partner / leads)];
      frames.push({ kind: 'crossing', pass, crossing, earlier, end: crossing.tick + .4 });
    });
    frames.push({ kind: pass === leads ? 'finished' : 'pass', pass, end });
  });

  function laidThrough(tick, step) {
    const index = Math.floor(tick / wrap);
    const section = sections[index];
    const frame = frames[step];
    if (!section || tick <= section.start || tick >= section.end) return true;
    return index + 1 < frame.pass || (index + 1 === frame.pass && tick <= frame.end);
  }

  // The starter closes across the compressed repeat. Once tracing begins,
  // retain the entire target cord and use progress only for emphasis.
  const visibleAt = (tick, step) => step > 0 || laidThrough(tick, 0);

  function segments(step) {
    const frame = frames[step];
    const previous = frames[step - 1];
    const bounds = new Set([0, ticks, ...runs.map(run => run.start)]);
    for (const section of sections) {
      bounds.add(section.start);
      bounds.add(section.end);
    }
    if (frame.end !== null) bounds.add(frame.end);
    if (previous?.end != null) bounds.add(previous.end);
    const ordered = [...bounds].sort((a, b) => a - b);
    return ordered.slice(0, -1).flatMap((start, i) => {
      const end = ordered[i + 1];
      const middle = (start + end) / 2;
      if (!visibleAt(middle, step)) return [];
      const run = runs[Math.floor(middle / leads)];
      return [{ ...run, start, end, working: step > 0 && laidThrough(middle, step) && !laidThrough(middle, step - 1) }];
    });
  }

  const overVisits = visits.filter(visit => visit.over);
  function flatPoint(tick, step) {
    const p = knot.point(tick);
    if (step !== 0) return p;
    const slot = (tick % wrap + wrap) % wrap;
    const compressed = slot > width + .5 ? slot - width : Math.min(slot, .5);
    const angle = (knot.direction === 'clockwise' ? 1 : -1) * 2 * Math.PI * compressed / (wrap - width);
    const radius = Math.hypot(p.x, p.y);
    return { x: radius * Math.sin(angle), y: -radius * Math.cos(angle), angle };
  }

  function point(tick, _end, step) {
    const crossing = overVisits.find(v => Math.abs(v.tick - tick) < .88 &&
      visibleAt(v.tick, step) && visibleAt(v.partner, step));
    const blend = crossing ? 1 - Math.abs(tick - crossing.tick) / .88 : 0;
    return {
      angle: Math.PI - flatPoint(tick, step).angle,
      level: -.5 * Math.cos(Math.PI * tick / leads),
      liftWeight: blend ** 3 * (10 - 15 * blend + 6 * blend ** 2),
      liftAtStep: 0
    };
  }

  const turns = runs.map(({ start: tick, label }) => ({ tick, label, inner: label.startsWith('A') }));
  return { frames, point, flatPoint, visits, turns, segments, visibleAt, starter: bights - leads };
}

// ABoK #1315 uses both bights and the working end as the three parts of
// an under-plait. Each outside-to-center move swaps adjacent positions.
export function underPlaitMoves() {
  const order = [0, 1, 2];
  return Array.from({ length: 6 }, (_, index) => {
    const outside = index % 2 === 0 ? 0 : 2;
    const moving = order[outside];
    const under = order[1];
    [order[outside], order[1]] = [order[1], order[outside]];
    return { outside, moving, under, order: [...order] };
  });
}

// An open 3L × 4B starter with landmarks named from the lengthened diagram.
// B4 marks the returning leg of the B1 fold, before that leg is opened out.
export function openLengtheningStarter(direction, targetRuns) {
  const knot = generateKnot(3, 4, direction);
  const names = ['A7', 'B1', 'A6', 'B7', 'A5', 'B6', 'A1', 'B2', 'A4'];
  const start = .24;
  const end = knot.ticks - .24;
  const visits = knot.visits.filter(visit => visit.tick > start && visit.tick < end &&
    visit.partner > start && visit.partner < end);
  const over = visits.filter(visit => visit.over);
  const segments = knot.runs.map((run, i) => ({
    start: Math.max(run.start, start),
    end: Math.min(run.end, end),
    label: names[i],
    to: names[i + 1],
    color: targetRuns.find(section => section.label === names[i]).color,
    working: false
  }));
  const turns = segments.map(({ start: tick, label }) => ({ tick, label, inner: label.startsWith('A') }));
  turns.push({ tick: 4.2, label: 'B4', inner: false }, { tick: end, label: 'A4', inner: true });
  function point(tick) {
    const crossing = over.find(visit => Math.abs(tick - visit.tick) < .88);
    const blend = crossing ? 1 - Math.abs(tick - crossing.tick) / .88 : 0;
    return {
      angle: Math.PI - knot.point(tick).angle,
      level: -.5 * Math.cos(Math.PI * tick / knot.leads),
      liftWeight: blend ** 3 * (10 - 15 * blend + 6 * blend ** 2),
      liftAtStep: 0
    };
  }
  return { start, end, visits, segments, turns, point, flatPoint: knot.point };
}

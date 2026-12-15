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

// These square raises add two wraps. Start one tick before the first B turn
// so the laid starter retains the signed crossing order of the smaller knot.
export function generateRaise(starterLeads, direction) {
  const leads = starterLeads + 2;
  const knot = generateKnot(leads, leads - 1, direction);
  const start = leads - 1;
  const wrap = 2 * knot.bights;
  const unwrap = tick => tick < start ? tick + knot.ticks : tick;
  const visits = knot.visits.map(({ tick, partner, over }) => ({
    tick: unwrap(tick), partner: unwrap(partner), over
  }));
  const overVisits = visits.filter(visit => visit.over);
  const frames = [{ end: start + starterLeads * wrap, pass: starterLeads, kind: 'starter', starterLeads }];
  for (let pass = starterLeads + 1; pass <= leads; pass++) {
    const begin = start + (pass - 1) * wrap;
    const end = begin + wrap;
    const crossings = visits.filter(v => v.tick >= begin && v.tick < end && v.partner < v.tick)
      .sort((a, b) => a.tick - b.tick);
    crossings.forEach((crossing, index) => frames.push({
      crossing: { ...crossing, earlierPass: Math.floor((crossing.partner - start) / wrap) + 1 },
      pass, index: index + 1, count: crossings.length, end: crossing.tick + .4, kind: 'crossing', starterLeads
    }));
    frames.push({ end, pass, kind: pass === leads ? 'finished' : 'pass', starterLeads });
  }
  function point(tick, end) {
    const crossing = overVisits.find(v => v.tick < end && v.partner < end && Math.abs(v.tick - tick) < .88);
    const blend = crossing ? 1 - Math.abs(tick - crossing.tick) / .88 : 0;
    return {
      angle: Math.PI - knot.point(tick).angle,
      level: -.5 * Math.cos(Math.PI * tick / knot.leads),
      liftWeight: blend ** 3 * (10 - 15 * blend + 6 * blend ** 2),
      liftAtStep: 0
    };
  }
  const sections = knot.runs.map(run => ({
    ...run, start: Math.max(start, run.start), label: run.start === 0 ? null : run.label
  }));
  sections.push({ ...knot.runs[0], start: knot.ticks, end: knot.ticks + start, to: null });
  const turns = knot.runs.map(({ start, label }) => ({
    tick: start || knot.ticks, label, inner: label.startsWith('A')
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

  return { frames, point, flatPoint: knot.point, visits, segments, turns, start };
}

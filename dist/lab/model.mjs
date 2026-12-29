import {wafers} from "./core.mjs";

// Fixed seeds keep links and exported rows reproducible. No production rules.
function random(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export const positions = [];
for (let y = 8; y >= -8; y--) {
  for (let x = -8; x <= 8; x++) {
    if (x*x + y*y <= 68) positions.push({x, y, id: "C" + String(positions.length + 1).padStart(3, "0")});
  }
}

export function inspect(wafer) {
  const roll = random(50400 + wafer.index * 349);
  const incident = wafer.index >= 30 && wafer.index < 36;
  return positions.map(site => {
    const {x,y} = site;
    const earlier = (x-3)**2 + (y-3)**2 <= 5 && wafer.index % 3 === 0;
    const band = incident && Math.abs(x + 4) <= 1 && y >= -5 && y <= 4;
    const incoming = roll() < (earlier ? .82 : .023);
    const after = roll() < (incoming ? .86 : band ? .84 : .018);
    const failed = roll() < (after ? .72 : .019);
    const bin = after ? "Surface" : roll() < .7 ? "Electrical" : "Contact";
    const tested = wafer.index < 60 && roll() > .012;
    return {...site, incoming, after, tested,
      result: !tested ? "Not tested" : failed ? bin : "Pass",
      status: incoming ? (after ? "Both" : "Incoming only") : after ? "New" : "Clear"};
  });
}

export const chips = new Map(wafers.map(w => [w.id, inspect(w)]));
export function totals(rows) {
  let tested = 0, good = 0;
  const bins = {Surface: 0, Electrical: 0, Contact: 0};
  for (const w of rows) {
    for (const chip of chips.get(w.id)) {
      if (!chip.tested) continue;
      tested++;
      if (chip.result === "Pass") good++;
      else bins[chip.result]++;
    }
  }
  return {tested, good, bins, rate: tested ? good / tested : null};
}

// Example device screen, independent of the recorded release field.
export function qualification(w) {
  const roll = random(6400 + w.index * 37);
  const pending = w.index >= 60 || w.index % 11 === 0;
  const pairs = Array.from({length: 8}, (_, i) => {
    const start = Math.round(900 + roll()*240);
    const change = (roll() - .46)*.18 + (w.index % 5 === 0 ? .075 : 0);
    const end = pending || (i === 7 && w.index % 4 === 1) ? null : Math.round(start * (1+change));
    const ratio = end === null ? null : end/start;
    return {device: "D" + (i+1), start, end, ratio, status: ratio === null ? "Missing" : ratio > 1.1 ? "Flag" : "Pass"};
  });
  const eligible = pairs.filter(p => p.status !== "Missing");
  const passed = eligible.filter(p => p.status === "Pass").length;
  const status = !eligible.length ? "Pending" : passed === eligible.length ? "Pass" : "Review";
  let release = status === "Pass" ? "Released" : "Open";
  if (w.index % 11 === 0 && w.index < 60) release = "Released";
  else if (w.index % 7 === 0) release = "Open";
  return {...w, pairs, passed, eligible: eligible.length, status, release};
}
export const cohorts = wafers.map(qualification);

export function picks(wafer) {
  return chips.get(wafer.id).filter(c => c.result === "Pass").slice(0, 8)
    .map((chip, i) => ({...chip, serial:"S-" + (21000 + wafer.index*10 + i)}));
}

export function verify(wafer, order, chip, serial) {
  if (wafer.order !== order) return "Work order does not match this wafer.";
  const expected = picks(wafer).find(p => p.id === chip);
  if (!expected) return "Chip not on this wafer’s pick list.";
  if (serial !== expected.serial) return "Serial does not match this chip registration.";
  return "Match";
}

import { csv, esc, wafers } from './core.mjs';

// The process is invented. Dimensionless indexes make the assumptions inspectable.
const all = 'All';
const tools = [...new Set(wafers.map(w => w.tool))].sort();
const families = [...new Set(wafers.map(w => w.family))].sort();
const priorSetting = 8;
const day = record => Number(record.date.slice(-2));
const cycleId = record => record.id + '/' + record.visit;
const measured = record => Number.isFinite(record.y);
const sum = xs => xs.reduce((a, b) => a + b, 0);
const mean = xs => xs.length ? sum(xs) / xs.length : null;
const square = x => x * x;
const round = x => Math.round(x * 100) / 100;
const fmt = (x, d = 2) => Number.isFinite(x) ? x.toFixed(d) : '—';
const spread = (xs, center) => xs.length > 1
  ? Math.sqrt(sum(xs.map(v => square(v - center))) / (xs.length - 1)) : null;
const color = ['#135db1', '#008177', '#8851b3'];
const hue = tool => color[tools.indexOf(tool) % color.length];

// A re-entered wafer has separate visits, never a cross-product of inputs and outcomes.
export const visits = wafers.flatMap(w => {
  const count = w.index % 6 === 0 ? 2 : 1;
  return Array.from({ length: count }, (_, i) => {
    const setting = 3 + ((w.index * 7 + i * 4) % 11);
    const offset = (w.family === families[0] ? 0 : 4) + tools.indexOf(w.tool) * 0.35;
    const y = 29 + 2.55 * setting + offset + 1.55 * Math.cos(5 * w.index + i);
    return { ...w, visit: i + 1, setting, y: (w.index + 3 * i) % 23 === 12 ? null : round(y) };
  });
});

export function initAnalytics() {
  const base = { family: all, tool: all, selected: '', metric: 'Profile' };
  return {
    grating: { ...base, family: wafers[0].family, target: 52, excluded: [], plot: 'Response' },
    spc: { ...base, show: 'Exceptions', sort: 'Severity' },
    stats: { ...base, first: wafers[0].date, last: wafers.at(-1).date, group: 'Machine' }
  };
}

export function fitResponse(rows, target) {
  const data = rows.filter(measured);
  const n = data.length;
  const ids = new Set(data.map(d => d.id)).size;
  const x = data.map(r => r.setting);
  const y = data.map(r => r.y);
  const unique = new Set(x).size;
  const low = n ? Math.min(...x) : null;
  const high = n ? Math.max(...x) : null;
  const result = { n, ids, unique, low, high, proposal: null };
  if (unique < 2) return { ...result, reason: 'At least two distinct settings are needed to fit a line.' };
  const mx = mean(x), my = mean(y);
  const slope = sum(data.map(r => (r.setting - mx) * (r.y - my))) / sum(x.map(v => square(v - mx)));
  const intercept = my - slope * mx;
  const error = sum(data.map(r => square(r.y - (intercept + r.setting * slope))));
  const total = sum(y.map(v => square(v - my)));
  const r2 = total > 0 ? 1 - error / total : 0;
  const rmse = Math.sqrt(error / n);
  Object.assign(result, { slope, intercept, r2, rmse });
  if (ids < 10 || unique < 4) {
    result.reason = 'Too little support: use at least 10 distinct wafers and four tested settings.';
  } else if (r2 < 0.55 || Math.abs(slope) < 0.01) {
    result.reason = 'The response is too weak or flat. Review the residuals and collect more evidence.';
  } else if (!Number.isFinite(target)) {
    result.reason = 'Enter a numeric target to evaluate a proposal.';
  } else {
    const candidate = (target - intercept) / slope;
    if (candidate < low || candidate > high) {
      result.reason = 'That target needs a setting outside the tested range. Do not extrapolate.';
    } else {
      result.proposal = round(candidate);
    }
  }
  return result;
}

// Reference limits are fixed, not re-estimated after someone filters the chart.
export const limits = {
  Profile: { center: 100, control: 3, spec: 5 },
  Finish: { center: 50, control: 2, spec: 4 }
};

export function classify(y, rule) {
  if (!Number.isFinite(y)) return 'Missing';
  const delta = Math.abs(y - rule.center);
  if (delta > rule.spec) return 'Outside spec';
  if (delta > rule.control) return 'Process warning';
  return 'In control';
}

export function observations(metric) {
  const rule = limits[metric];
  return wafers.map(w => {
    const i = w.index;
    const residual = 0.95 * Math.sin(i * 1.87) + 0.45 * Math.cos(i * 1.22);
    // Machines are not assigned evenly across the month. A date effect can look
    // like a machine effect when the entire run history is pooled.
    const delta = metric === 'Profile'
      ? (day(w) - 9.5) * 0.23 + residual + (i % 35 === 6 ? 6.6 : 0)
      : (tools.indexOf(w.tool) - 1) * 0.95 + residual + (i % 24 === 10 ? -4.5 : 0);
    const y = i % 19 === 9 ? null : round(rule.center + delta);
    return { ...w, y, status: classify(y, rule) };
  });
}

export function summarize(records) {
  const values = records.filter(measured).map(r => r.y).sort((a,b) => a - b);
  const n = values.length;
  const center = mean(values);
  return {
    n, mean: center, missing: records.length - n, sd: spread(values, center),
    median: n ? (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2 : null
  };
}

export function compareDays(records) {
  const measuredRows = records.filter(measured);
  const groups = [...new Set(measuredRows.map(w => w.tool))].sort();
  const dates = [...new Set(measuredRows.map(w => w.date))].sort();
  const overlap = dates.filter(date => groups.every(tool =>
    measuredRows.some(r => r.date === date && r.tool === tool)));
  // Equal weights per shared date, not weights proportional to each machine's volume.
  const byTool = groups.map(tool => {
    const subset = measuredRows.filter(w => w.tool === tool);
    const byDate = overlap.map(date => mean(subset.filter(w => w.date === date).map(w => w.y)));
    return { tool, pooled: mean(subset.map(w => w.y)), matched: mean(byDate) };
  });
  return { groups: byTool, overlap };
}

export function inScope(rows, s) {
  return rows.filter(w => (s.tool === all || w.tool === s.tool) &&
    (s.family === all || w.family === s.family) &&
    (!s.first || w.date >= s.first) && (!s.last || w.date <= s.last));
}

const quote = esc;
const optionGroup = (key, title, values, current) => `
  <label>${title}<select data-field="${key}">${values.map(value =>
    `<option${value === current ? ' selected' : ''}>${quote(value)}</option>`).join('')}</select></label>`;
const button = (key, title, value = '', cls = '') =>
  `<button type="button" class="${cls}" data-action="${key}" data-value="${quote(value)}">${title}</button>`;
const metricTile = (label, value, detail) => `<div><span>${label}</span><strong>${value}</strong>
  <small>${detail}</small></div>`;
const commonFilters = (page, s) => `
  ${page !== 'grating' ? optionGroup('metric','Measurement',Object.keys(limits),s.metric) : ''}
  ${optionGroup('family','Family',page === 'grating' ? families : [all, ...families],s.family)}
  ${optionGroup('tool','Equipment',[all, ...tools],s.tool)}`;
const empty = text => `<p class="an-empty">${text}</p>`;
const table = (name, headings, rows) => `<div class="scroll"><table aria-label="${name}">
  <thead><tr>${headings.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.join('')}</tbody></table></div>`;
const legend = (name, ink) => `<span><svg width="12" height="12" aria-hidden="true">
  <circle fill="${ink}" cx="6" cy="6" r="5"/></svg>${name}</span>`;
const toolLegend = () => tools.map(t => legend(t, hue(t))).join('');
const textElement = (x, y, label, anchor = 'middle', fill = '#506477') =>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${fill}">${label}</text>`;
const line = (x1, y1, x2, y2, stroke = '#dce6f0', width = 1, dash = 'none') =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}" stroke-dasharray="${dash}"/>`;
const point = (x, y, key, caption, color, active) => `<circle class="an-dot" role="button"
  data-action="inspect" data-value="${quote(key)}" tabindex="0" aria-label="${quote(caption)}" aria-pressed="${active}"
  cx="${x}" cy="${y}" r="${active ? 7 : 5}" fill="${color}"><title>${quote(caption)}</title></circle>`;

function frame(label, extent, draw) {
  const bottom = Math.floor(Math.min(...extent));
  const top = Math.max(bottom + 1, Math.ceil(Math.max(...extent)));
  const y = v => 240 - (v - bottom) / (top - bottom) * 218;
  const ticks = Array.from({length: 5}, (_, i) => bottom + (top - bottom) * i / 4);
  return `<div class="an-frame"><svg aria-label="${label}" role="group" viewBox="0 0 640 286">
    ${ticks.map(v => line(56,y(v),618,y(v)) + textElement(46,y(v) + 5,fmt(v,1),'end')).join('')}
    ${draw(y)}</svg></div>`;
}

const forecast = (fit, setting) => Number.isFinite(fit.slope) ? fit.intercept + fit.slope * setting : null;
const errorAt = (fit, row) => measured(row) && Number.isFinite(fit.slope)
  ? row.y - forecast(fit, row.setting) : null;

function responseChart(s, fit, rows, selected) {
  const residual = s.plot === 'Residuals';
  const x = v => 75 + (v - 3) * 52;
  const yValue = r => residual ? errorAt(fit, r) : r.y;
  const marks = rows.filter(w => Number.isFinite(yValue(w)));
  if (!marks.length) return empty('No points to draw. Restore wafers, change the group or switch to response.');
  const range = marks.map(yValue);
  if (!residual) range.push(s.target);
  else range.push(0);
  return frame(residual ? 'Fit errors by setting' : 'Historical response by setting',
    [Math.min(...range) - 1, Math.max(...range) + 1], y => {
      const xTicks = Array.from({length: 11}, (_, i) => textElement(x(3+i), 264, 3+i));
      const fitLine = Number.isFinite(fit.slope)
        ? line(x(fit.low),y(residual ? 0 : forecast(fit, fit.low)),
          x(fit.high),y(residual ? 0 : forecast(fit, fit.high)), '#6947a6', 2.5) : '';
      const targetLine = !residual ? line(56,y(s.target),618,y(s.target),'#177159',2,'7 5') : '';
      const setLine = line(x(priorSetting),22,x(priorSetting),240,'#2262ac',1.7,'3 4');
      const proposed = fit.proposal !== null && !residual ? line(x(fit.proposal),y(s.target),
        x(fit.proposal),240,'#177159',2,'7 5') +
        `<circle cx="${x(fit.proposal)}" cy="${y(s.target)}" r="9" fill="white" stroke="#177159" stroke-width="3"/>` : '';
      return xTicks.join('') + fitLine + setLine + targetLine + proposed +
        marks.map(r => point(x(r.setting), y(yValue(r)), cycleId(r),
          `${r.id}, visit ${r.visit} on ${r.tool}. Setting ${r.setting}; ${s.plot.toLowerCase()} ${fmt(yValue(r))}`,
          s.excluded.includes(r.id) ? '#9eabbc' : hue(r.tool), r === selected)).join('');
    });
}

export function machineProposals(s) {
  // Each row has its own support. A pooled fit cannot authorize a sparse subgroup.
  return tools.map(tool => {
    const sample = inScope(visits, {family:s.family,tool}).filter(w => !s.excluded.includes(w.id));
    return {tool, ...fitResponse(sample, s.target)};
  });
}

function proposalMatrix(s) {
  const review = machineProposals(s);
  const rows = review.map(f => `<tr class="${s.tool === f.tool ? 'an-picked' : ''}">
    <td>${f.tool}</td><td>${f.ids}</td><td>${fmt(f.r2,3)}</td>
    <td>${priorSetting}</td><td>${f.reason ? 'Withheld' : fmt(f.proposal)}</td>
    <td>${f.reason || 'For trial review'}</td></tr>`);
  const withheld = review.filter(f => f.reason).length;
  return `<details class="panel an-method">
    <summary>Compare equipment proposals · ${withheld} of ${review.length} withheld</summary>
    <p>Refit each machine independently using the same ${s.family} family,
      ${fmt(s.target)} target and exclusions. The equipment filter above does not limit this comparison.
      A pooled estimate can hide weak support for a single machine.</p>
    ${table('Equipment setting review',['Machine','Wafers','R²','Current','Proposal','Review'],rows)}
    <p>${button('matrix','Export proposals')}</p>
  </details>`;
}

function grating(s) {
  const rows = inScope(visits, s);
  const included = rows.filter(w => !s.excluded.includes(w.id));
  const fit = fitResponse(included, s.target);
  const selected = rows.find(w => cycleId(w) === s.selected) || rows.find(measured);
  const delta = fit.proposal === null ? null : fit.proposal - priorSetting;
  const alternatives = selected ? visits.filter(w => w.id === selected.id) : [];
  const excluded = selected && s.excluded.includes(selected.id);
  const currentEstimate = forecast(fit, priorSetting);
  const orderedRows = rows.map(r => `<tr class="${r === selected ? 'an-picked' : ''}">
    <td>${button('inspect',r.id,cycleId(r),'an-link')}</td><td>${r.visit}</td><td>${r.tool}</td>
    <td>${r.setting}</td><td>${fmt(r.y)}</td><td>${fmt(errorAt(fit,r))}</td>
    <td>${s.excluded.includes(r.id) ? 'Excluded' : measured(r) ? 'In fit' : 'Missing'}</td></tr>`);
  return `
    <div class="panel an-filter">
      ${commonFilters('grating',s)}
      <label>Target response <input data-field="target" type="number" min="20" max="80" step="any" value="${s.target}"></label>
      ${button('target','Test high target','72')}
      ${button('target','Reset target','52')}
    </div>
    <div class="an-kpis">
      ${metricTile('Cycles in fit',fit.n,`${fit.ids} distinct wafers`)}
      ${metricTile('Tested settings',fit.n ? `${fit.low}–${fit.high}` : '—',`${fit.unique} distinct levels`)}
      ${metricTile('Fit R²',fmt(fit.r2,3),`Root mean square error ${fmt(fit.rmse)}`)}
      ${metricTile('Proposed setting',fit.reason ? 'Withheld' : fmt(fit.proposal),
        fit.reason ? 'Check evidence below' : `${delta >= 0 ? '+' : ''}${fmt(delta)} from current`)}
    </div>
    <div class="an-split">
      <section class="panel an-chart">
        <div class="an-top"><h2>${s.plot} by setting</h2>${optionGroup('plot','Chart',['Response','Residuals'],s.plot)}</div>
        <div class="an-legend">${toolLegend()}${s.excluded.length ? legend('Excluded','#9eabbc') : ''}</div>
        ${responseChart(s,fit,rows,selected)}
        <p class="an-foot">${s.plot === 'Response'
          ? 'Purple: fitted line. Dotted blue line: current setting. Green dashes: target and any supported proposal.'
          : 'Residual = measured minus fitted response. Look for patterns above or below the purple zero line.'}</p>
      </section>
      <section class="panel an-detail" aria-label="Process setting review">
        <h2>${fit.reason ? 'Hold for review' : 'Review the proposal'}</h2>
        <p class="${fit.reason ? 'an-hold' : 'an-good'}">${fit.reason ||
          `At a target of ${fmt(s.target)}, the fitted line suggests ${fmt(fit.proposal)}. Verify the residuals and confirm on a trial before changing a setting.`}</p>
        <p class="an-foot">Current setting: <b>${priorSetting}</b> · Estimated response: <b>${fmt(currentEstimate)}</b></p>
        <hr>
        ${selected ? `<div class="an-top"><h3>${selected.id}</h3><span>${selected.tool} · ${selected.lot}</span></div>
          <p class="an-foot">Select a point to trace its wafer. Excluding a wafer removes all its visits from the fit.</p>
          ${alternatives.map(w => `<button type="button" class="an-visit" data-action="inspect" data-value="${cycleId(w)}" aria-pressed="${w === selected}">
            Visit ${w.visit} · Set ${w.setting} · Read ${fmt(w.y)}</button>`).join('')}
          <div class="row">${button('exclude',excluded ? 'Restore wafer' : 'Exclude wafer',selected.id)}
            ${button('trace','Wafer maps',selected.id,'an-link')}</div>` : ''}
        ${s.excluded.length ? button('restore',`Restore all (${s.excluded.length})`) : ''}
      </section>
    </div>
    ${proposalMatrix(s)}
    <details class="panel an-method"><summary>Fit details and review rules</summary>
      <p>${Number.isFinite(fit.slope) ?
        `Fitted response = ${fmt(fit.intercept,3)} ${fit.slope >= 0 ? '+' : '−'} ${fmt(Math.abs(fit.slope),3)} × setting.` :
        'No valid line.'} Each measured visit has equal weight. Repeat visits need not be independent, so the line is descriptive. Excluded points remain visible for comparison.</p>
      <p>This fictional example uses least squares in relative units. A proposal requires 10 distinct measured wafers, four distinct settings, R² of at least 0.55, a slope magnitude of at least 0.01 and no extrapolation. Checks are illustrative, not production limits.</p>
    </details>
    <section class="panel">
      <div class="an-top"><h2>Cycle history · ${rows.length}</h2>${button('export','Export cycles')}</div>
      ${table('Cycle history',['Wafer','Visit','Machine','Setting','Response','Residual','Fit status'],orderedRows)}
    </section>`;
}

const issues = ['Outside spec', 'Process warning', 'Missing', 'In control'];
const statusInk = ['#b2243e','#b36602','#77869a','#1365ab'];
const statusColor = r => statusInk[issues.indexOf(r.status)];
const statusLabel = r => `<span class="an-badge an-level-${issues.indexOf(r.status)}">${r.status}</span>`;
const atLimit = (r, rule) => {
  if (!measured(r)) return 'No reading';
  if (r.status === 'In control') return 'Within both';
  const limit = r.status === 'Outside spec' ? rule.spec : rule.control;
  return r.y > rule.center ? 'Above ' + (rule.center + limit) : 'Below ' + (rule.center - limit);
};

export function issueQueue(rows, show, sort) {
  const view = rows.filter(r => show === 'All readings' ||
    (show === 'Exceptions' ? r.status !== 'In control' : r.status === show));
  return view.sort((a,b) => {
    const severity = issues.indexOf(a.status) - issues.indexOf(b.status);
    return (sort === 'Severity' ? severity : 0) || b.index - a.index;
  });
}

function controlChart(rows, rule, selected) {
  if (!rows.length) return empty('No matching wafers. Broaden the filters.');
  const x = i => rows.length === 1 ? 340 : 66 + i * 538 / (rows.length - 1);
  const extent = [rule.center - rule.spec - 1, rule.center + rule.spec + 1, ...rows.filter(measured).map(r => r.y)];
  const stamps = [...new Set([0, Math.floor(rows.length / 2), rows.length - 1])];
  return frame('Measurement history by wafer, in date order',extent,y => {
    const guides = [1,-1].map(sign =>
      line(56,y(rule.center + sign * rule.spec),618,y(rule.center + sign * rule.spec),statusInk[0],1.7,'7 4')
      + line(56,y(rule.center + sign * rule.control),618,y(rule.center + sign * rule.control),statusInk[1],1.7,'3 4')
    ).join('');
    const path = rows.map((r,i) => measured(r) && i && measured(rows[i-1])
      ? line(x(i-1),y(rows[i-1].y),x(i),y(r.y),'#8eabc6',1.8) : '').join('');
    const dots = rows.map((r,i) => point(x(i),measured(r) ? y(r.y) : 240,r.id,
      `${r.id}, ${r.status}, ${fmt(r.y)}`,statusColor(r),r === selected));
    return guides + line(56,y(rule.center),618,y(rule.center),'#358373',1.5) + path + dots.join('') +
      stamps.map(i => textElement(x(i),266,rows[i].date.slice(5))).join('');
  });
}

function recordDetails(row, fields) {
  return `<div class="an-top"><h3>${row.id}</h3>${button('trace','Wafer maps',row.id,'an-link')}</div>
    <p class="an-foot">${row.lot} · ${row.order}</p>
    <dl class="an-pairs">
      ${[['Observed',row.date],['Equipment',row.tool],['Family',row.family],['Reading',fmt(row.y)],...fields]
        .map(([label,value]) => `<dt>${label}</dt><dd>${value}</dd>`).join('')}
    </dl>`;
}

function spc(s) {
  const rule = limits[s.metric];
  const rows = inScope(observations(s.metric),s);
  const queue = issueQueue(rows, s.show, s.sort);
  const current = rows.find(r => r.id === s.selected) || queue[0] || rows.at(-1);
  const count = kind => rows.filter(r => r.status === kind).length;
  const span = key => `${rule.center - rule[key]}–${rule.center + rule[key]}`;
  const followUp = ['Review this reading against the product requirement and trace the affected material before disposition.',
    'Still in specification. Check nearby runs, equipment history and measurement conditions before adjusting the process.',
    'Request the missing measurement. This record is neither a pass nor a failure.',
    'Inside both bands. This point alone cannot establish process stability.'];
  return `
    <div class="panel an-filter">${commonFilters('spc',s)}${button('export','Export readings')}</div>
    <div class="an-kpis">
      ${metricTile('Wafer coverage',`${rows.filter(measured).length} / ${rows.length}`,'With measurements')}
      ${metricTile('Outside spec',count('Outside spec'),`Product limits ${span('spec')}`)}
      ${metricTile('Warnings only',count('Process warning'),`Control limits ${span('control')}`)}
      ${metricTile('Missing',count('Missing'),'Not evaluated')}
    </div>
    <div class="an-split">
      <section class="panel an-chart">
        <h2>${s.metric} index by wafer</h2>
        <div class="an-legend">${issues.map((label,i)=>legend(label,statusInk[i])).join('')}</div>
        ${controlChart(rows,rule,current)}
        <p class="an-foot">April 2026, in measurement order. Red: product limits. Amber: control limits. Green: reference center. Gray marks below the trace indicate missing data.</p>
      </section>
      <section class="panel an-detail" aria-label="Reading review">
        ${current ? recordDetails(current,[['Finding',statusLabel(current)],['Limit check',atLimit(current,rule)]]) +
          `<p class="${current.status === 'In control' ? 'an-good' : 'an-hold'}">${followUp[issues.indexOf(current.status)]}</p>` : empty('No readings selected.')}
      </section>
    </div>
    <section class="panel">
      <div class="an-top"><h2>Review queue · ${queue.length}</h2><div class="row">
        ${optionGroup('show','Queue',['Exceptions','All readings',...issues],s.show)}
        ${optionGroup('sort','Priority',['Severity','Latest first'],s.sort)}
      </div></div>
      <p class="an-foot">Queue filters leave chart history intact. Select a wafer here or on the chart for its limit check.</p>
      ${queue.length ? table('Triage queue',['Wafer','Date','Machine','Reading','Limit check','Finding'],
        queue.map(r => `<tr class="${current === r ? 'an-picked' : ''}">
          <td>${button('inspect',r.id,r.id,'an-link')}</td><td>${r.date}</td><td>${r.tool}</td>
          <td>${fmt(r.y)}</td><td>${atLimit(r,rule)}</td><td>${statusLabel(r)}</td></tr>`)) :
        empty('No rows match this queue. Choose All readings to see the full selection.')}
    </section>
    <details class="panel an-method"><summary>How the example classifies readings</summary>
      <p>These are fictional fixed references in relative units. The control band represents the reference process; the wider product band represents acceptance requirements. A reading outside both appears once as outside specification. Boundaries count as inside. The example screens individual points, not run rules.</p>
    </details>`;
}

function comparisonChart(data, s, current) {
  const rows = data.filter(measured);
  if (!rows.length) return empty('No measurements in this selection. Check the family, equipment and date filters.');
  const groupingByDate = s.group === 'Date';
  const equipment = [...new Set(rows.map(r => r.tool))].sort();
  const centers = equipment.map((_,i) => 56 + 562 * (i + 0.5) / equipment.length);
  const cx = r => centers[equipment.indexOf(r.tool)];
  const firstDay = day(rows[0]), lastDay = day(rows.at(-1));
  const centerDate = date => firstDay === lastDay ? 337 : 78 + (date-firstDay) * 518 / (lastDay - firstDay);
  const x = r => groupingByDate ? centerDate(day(r)) + (r.index % 4 - 1.5) * 5 :
    cx(r) + (r.index * 37 % 103) - 51;
  const extent = rows.map(r => r.y);
  return frame('Measured wafers grouped by ' + s.group, [Math.min(...extent) - 0.5,Math.max(...extent) + 0.5],y => {
    const dates = [...new Set([firstDay, Math.floor((firstDay + lastDay) / 2),lastDay])];
    const labels = groupingByDate ? dates.map(d => textElement(centerDate(d),265,'Apr ' + d)) :
      equipment.map((t,i) => textElement(centers[i],265,t));
    const means = groupingByDate ? '' : equipment.map((t,i) => {
      const center = y(mean(rows.filter(r => r.tool === t).map(r => r.y)));
      return line(centers[i]-63,center,centers[i]+63,center,'#153451',3);
    }).join('');
    return labels.join('') + means + rows.map(r => point(x(r),y(r.y),r.id,
      `${r.id} on ${r.tool}, ${r.date}, index ${fmt(r.y)}`, hue(r.tool), r === current)).join('');
  });
}

function comparisonResult(matched) {
  if (matched.groups.length < 2) return 'Select two or more measured machines before drawing a comparison.';
  if (matched.overlap.length < 2) return 'Fewer than two shared dates. Widen the date window before comparing equipment.';
  const span = key => {
    const values = matched.groups.map(g => g[key]);
    return Math.max(...values) - Math.min(...values);
  };
  const pooled = span('pooled'), paired = span('matched');
  const next = paired < pooled
    ? 'The gap narrows on shared dates. Check the date mix before requesting a machine adjustment.'
    : 'The gap does not narrow on shared dates. Check product mix and run conditions before attributing differences to equipment.';
  return `Mean range across machines: ${fmt(pooled)} overall, ${fmt(paired)} with equal weight per shared date. ${next}`;
}

function stats(s) {
  const rows = inScope(observations(s.metric),s);
  const counts = summarize(rows);
  const current = rows.find(r => r.id === s.selected) || rows.find(measured) || rows[0];
  const matched = compareDays(rows);
  const dateField = (name, title) => `<label>${title}
    <input type="date" data-field="${name}" min="${wafers[0].date}" max="${wafers.at(-1).date}" value="${s[name]}"></label>`;
  return `
    <div class="panel an-filter">
      ${commonFilters('stats',s)}
      ${dateField('first','From')}${dateField('last','Through')}
      ${button('period','All April data')}
    </div>
    <div class="an-kpis">
      ${metricTile('In scope',rows.length,'One row per wafer')}
      ${metricTile('Measured',counts.n,`${counts.missing} missing`)}
      ${metricTile('Mean',fmt(counts.mean),`Median ${fmt(counts.median)}`)}
      ${metricTile('Shared dates',matched.groups.length < 2 ? '—' : matched.overlap.length,`${matched.groups.length} measured machines`)}
    </div>
    <div class="an-split">
      <section class="panel an-chart">
        <div class="an-top"><h2>${s.metric} index</h2>${optionGroup('group','Group by',['Machine','Date'],s.group)}</div>
        <div class="an-legend">${toolLegend()}</div>
        ${comparisonChart(rows,s,current)}
        <p class="an-foot">Each point is one measured wafer. ${s.group === 'Machine' ?
          'Bars show group means. Switch to Date to check timing.' :
          'Points at the same date are offset for readability.'} Missing measurements are not zeros.</p>
      </section>
      <section class="panel an-detail" aria-label="Equipment comparison review">
        ${current ? recordDetails(current,[]) : empty('No wafers selected.')}
        <p class="an-good">${comparisonResult(matched)}</p>
      </section>
    </div>
    <section class="panel">
      <div class="an-top"><h2>Compare overlapping dates</h2>${button('export','Export wafers')}</div>
      ${rows.length ? table('Machine comparison',['Machine','Measured','Missing','Mean','Median','Sample SD','Shared-date mean'],
        [...new Set(rows.map(w => w.tool))].sort().map(t => {
          const group = summarize(rows.filter(r => r.tool === t));
          const match = matched.groups.find(g => g.tool === t);
          return `<tr><td>${t}</td><td>${group.n}</td><td>${group.missing}</td><td>${fmt(group.mean)}</td><td>${fmt(group.median)}</td>
            <td>${fmt(group.sd)}</td><td>${matched.groups.length >= 2 ? fmt(match?.matched) : '—'}</td></tr>`;
        })) : empty('No wafers in this period.')}
      <p class="an-foot">For each machine, average its daily means only on dates where every measured machine ran.
        This check cannot isolate a cause. Dates: ${matched.groups.length > 1 && matched.overlap.length
          ? 'April ' + matched.overlap.map(d => Number(d.slice(-2))).join(', ') : 'none shared'}.</p>
    </section>
    <details class="panel an-method"><summary>Wafer records · ${rows.length}</summary>
      ${table('Source observations',['Wafer','Date','Lot','Family','Machine','Reading'],
        rows.map(r => `<tr class="${r === current ? 'an-picked' : ''}"><td>${button('inspect',r.id,r.id,'an-link')}</td>
          <td>${r.date}</td><td>${r.lot}</td><td>${r.family}</td><td>${r.tool}</td><td>${fmt(r.y)}</td></tr>`))}
    </details>`;
}

function exportData(page,s) {
  const basics = r => [r.id,r.lot,r.order,r.family,r.tool,r.date];
  const header = ['Wafer','Lot','Order','Family','Machine','Date'];
  if (page === 'grating') {
    const rows = inScope(visits,s);
    const fit = fitResponse(rows.filter(w => !s.excluded.includes(w.id)),s.target);
    csv('process-cycles.csv',[
      [...header,'Visit','Setting','Response','Excluded','Residual','Target','Proposal','Withheld reason'],
      ...rows.map(r => [...basics(r), r.visit, r.setting, r.y, s.excluded.includes(r.id),
        errorAt(fit,r),s.target,fit.proposal,fit.reason])
    ]);
  } else {
    const rows = inScope(observations(s.metric),s);
    csv(page + '-wafers.csv',[
      [...header,'Metric','Reading','Status','Limit check'],
      ...rows.map(r => [...basics(r),s.metric,r.y,r.status,atLimit(r,limits[s.metric])])
    ]);
  }
}

const views = {grating, spc, stats};
export function renderAnalytics(root, page, state, ctx) {
  const s = state[page];
  const draw = () => {
    root.innerHTML = `<div class="an-lab stack">${views[page](s)}</div>`;
  };
  draw();
  function redraw(control) {
    const selector = control.dataset.field ? '[data-field]' : '[data-action]';
    const controls = [...root.querySelectorAll(selector)];
    const sameKey = el => el.dataset.action === control.dataset.action &&
      el.dataset.value === control.dataset.value && el.dataset.field === control.dataset.field &&
      el.tagName === control.tagName;
    const oldPeers = controls.filter(sameKey);
    const fromTable = control.closest('table');
    const oldScroll = [...root.querySelectorAll('.scroll')].map(el => [el.scrollLeft,el.scrollTop]);
    const openDetails = [...root.querySelectorAll('details')].map(el => el.open);
    draw();
    root.querySelectorAll('details').forEach((el,i) => { el.open = openDetails[i]; });
    root.querySelectorAll('.scroll').forEach((el,i) => {
      if (oldScroll[i]) [el.scrollLeft, el.scrollTop] = oldScroll[i];
    });
    const peers = [...root.querySelectorAll(selector)].filter(sameKey);
    const next = peers[oldPeers.indexOf(control)] || peers[0];
    if (control.dataset.action === 'inspect' && fromTable) {
      const detail = root.querySelector('.an-detail');
      detail.tabIndex = -1;
      detail.focus({preventScroll:true});
      detail.scrollIntoView({block:'nearest'});
    } else {
      next?.focus({preventScroll:true});
    }
  }
  root.addEventListener('change', event => {
    const el = event.target;
    const key = el.dataset.field;
    if (!Object.hasOwn(s,key)) return;
    if (key === 'target' || key === 'first' || key === 'last') {
      const crossed = (key === 'first' && el.value > s.last) || (key === 'last' && el.value < s.first);
      if (!el.value || !el.validity.valid || crossed) {
        el.value = s[key];
        ctx.notify(key === 'target' ? 'Enter a response from 20 to 80.' :
          'Choose an ordered date range within April 1–18, 2026.');
        return;
      }
    }
    s[key] = key === 'target' ? el.valueAsNumber : el.value;
    if (!['target','group','plot'].includes(key)) s.selected = '';
    redraw(el);
  });
  function activate(control) {
    const {action,value} = control.dataset;
    switch (action) {
      case 'inspect': s.selected = value; break;
      case 'target': s.target = Number(value); break;
      case 'restore': s.excluded = []; break;
      case 'period': s.first = wafers[0].date; s.last = wafers.at(-1).date; break;
      case 'exclude':
        s.excluded = s.excluded.includes(value) ?
          s.excluded.filter(id => id !== value) : [...s.excluded,value];
        break;
      case 'trace': return ctx.go('maps',value);
      case 'matrix': return csv('equipment-proposals.csv', [
        ['Family','Machine','Wafers','Visits','Excluded wafers in session','Low','High','R²','Current','Target','Proposal','Review'],
        ...machineProposals(s).map(f => [s.family,f.tool,f.ids,f.n,s.excluded.join('; '),f.low,f.high,f.r2,
          priorSetting,s.target,f.proposal,f.reason || 'For trial review'])
      ]);
      case 'export': return exportData(page,s);
      default: return;
    }
    redraw(control);
  }
  root.addEventListener('click', event => {
    const control = event.target.closest('[data-action]');
    if (control) activate(control);
  });
  root.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input[data-field]')) {
      event.target.blur();
    } else if (event.target.matches('.an-dot') && ['Enter',' '].includes(event.key)) {
      event.preventDefault();
      activate(event.target);
    }
  });
}

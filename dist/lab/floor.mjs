import { esc, csv, wafers } from './core.mjs';

export { initFloor, renderFloor, floorRows, stepClock, boardOrder, shiftSummary, previewHandoff,
  simulateSend, addTask, recordTask, logRows, activeChecks };


const stages = ['Preparation', 'Inspection', 'Packing'];
const start = 600; // 10:00 on the fictional day shift. All times are minutes after midnight.
const end = 1050;
const workers = ['Ari', 'Jo', 'Alex', 'Sam'];
const today = '2026-04-18';
const two = n => String(n).padStart(2, '0');
const clock = m => `${two(Math.floor(m / 60))}:${two(m % 60)}`;
const day = n => `2026-04-${two(n)}`;
const shortDate = iso => `Apr ${Number(iso.slice(-2))}`;
const windowName = shift => shift === 'day' ? 'Day · 06:00–18:00' : 'Night · 18:00 prior day–06:00';

// Planned finish, then three simulated checkpoint events per wafer.
// Future events are a forecast, not actual checkouts.
const timings = [
  [720, 370, 765, 960], [750, 410, 735, 810], [780, 420, 550, 630],
  [915, 530, 690, 850], [1005, 660, 780, 960], [825, 440, 590, 705],
  [750, 395, 720, 870], [990, 585, 840, 975], [1080, 720, 930, 1065],
  [900, 550, 660, 795], [1080, 750, 945, 1110], [1140, 825, 1020, 1170]
];

function initFloor() {
  return {
    minute: start, paused: false, stage: 'all', risk: false, sort: 'delay', flags: [],
    date: today, shift: 'day', drafts: {}, preview: null, sent: [],
    unit: 'all', owner: 'all', selected: 1, person: 'Ari', hideDone: false,
    work: [
      {id: 1, unit:'Air unit A', task:'Replace filter', owner:'Ari', every:30, due:0, instruction:'Record the filter change and airflow check.'},
      {id: 2, unit:'Loader B', task:'Inspect drive belt', owner:'Jo', every:100, due:3, cycles:true, instruction:'Record belt condition and alignment.'},
      {id: 3, unit:'Cabinet C', task:'Repair latch', owner:'Ari', every:0, due:2, instruction:'Document the repair and verify that the door closes.'},
      {id: 4, unit:'Bench D', task:'Verify reference gauge', owner:'Alex', every:7, due:1, instruction:'Record the reading and reference check.'},
      {id: 5, unit:'Packing bench', task:'Tray labels', owner:'Alex', every:1, due:1, patrol:true, instruction:'Check for a readable label on every tray.'},
      {id: 6, unit:'Inspection station', task:'Reference sample', owner:'Alex', every:1, due:0, patrol:true, instruction:'Inspect the sample and record the result.'},
      {id: 7, unit:'Supply cabinet', task:'Reorder cards', owner:'Alex', every:1, due:0, patrol:true, instruction:'Verify that each bin has a reorder card.'},
      {id: 8, unit:'Transfer bay', task:'Carrier condition', owner:'Sam', every:1, due:0, patrol:true, instruction:'Check each empty carrier for visible damage.'},
      {id: 9, unit:'Packing bench', task:'Work instructions', owner:'Sam', every:1, due:0, patrol:true, instruction:'Check the posted revision against the approved copy.'}
    ],
    logs: [
      {id:5, at:540, by:'Alex', result:'Completed', notes:'All trays labeled.'},
      {id:6, at:555, by:'Alex', result:'Blocked', notes:'Station offline for service.'}
    ],
    patrolBy: 'Alex', activeCheck: 7, notes: {}
  };
}

function floorRows(s) {
  return wafers.slice(-timings.length).map(({id,lot,order}, i) => {
    const [due, ...checks] = timings[i];
    const stage = checks.findIndex(time => time > s.minute);
    return {id, lot, order, due, checks, stage, delay:checks[2] - due, flagged:s.flags.includes(id)};
  });
}

function stepClock(s) {
  s.minute = Math.min(end, s.minute + 30);
  if (s.minute === end) s.paused = true;
}

function tally(rows) {
  return { wip:stages.map((_,i) => rows.filter(r => r.stage === i).length),
    finished:rows.filter(r => r.stage < 0).length };
}

// A rolling window of past shift-end snapshots. Only the current day-shift
// column is live; historical queues never inherit current flags or notes.
function shiftSummary(s) {
  const current = s.date === today && s.shift === 'day';
  const rows = floorRows(s);
  const last = Number(s.date.slice(-2));
  const week = Array.from({length:7}, (_,i) => {
    const date = last - 6 + i;
    const seed = date * 7 + (s.shift === 'night' ? 3 : 0);
    const historical = {finished: 6 + seed % 9, wip:[2 + seed % 4, 1 + date % 6, 1 + seed % 3]};
    return {date:day(date), ...(i === 6 && current ? tally(rows) : historical)};
  });
  return {
    date:s.date, shift:s.shift, asOf:current ? clock(s.minute) : 'Shift end', week,
    key:`${s.date}-${s.shift}`, flags:current ? rows.filter(r=>r.flagged) : []
  };
}

function previewHandoff(s) {
  const snap = shiftSummary(s);
  return {...snap, note: (s.drafts[snap.key] || '').trim(), number:s.sent.length + 1};
}

function simulateSend(s) {
  const p = s.preview;
  if (!p || s.sent.some(entry=>entry.number === p.number)) return false;
  s.sent.unshift(p);
  s.preview = null;
  return true;
}

function latest(s, id) {
  return s.logs.findLast(log => log.id === id);
}

function recordTask(s, id, by, notes, result) {
  const task = s.work.find(t=>t.id === id);
  if (!task || task.closed || !workers.includes(by) || !notes.trim() ||
      !['Completed','Blocked'].includes(result)) return false;
  if (task.patrol && (by !== task.owner || latest(s,id)?.result === 'Completed')) return false;
  if (!task.patrol && result === 'Blocked') return false;
  if (result === 'Completed') {
    if (task.every) task.due = task.every;
    else task.closed = true;
  }
  s.logs.push({id, at:s.minute, by, notes:notes.trim(), result});
  delete s.notes[id];
  return true;
}


const options = (list, selected) => list.map(value =>
  `<option${value === selected ? ' selected' : ''}>${esc(value)}</option>`).join('');
const checkbox = (text, attr, checked) =>
  `<label class="fl-check"><input type="checkbox" ${attr}${checked ? ' checked' : ''}>${text}</label>`;
const interval = t => t.every ? `${t.every} ${t.cycles ? 'runs' : 'days'}` : 'One time';
const count = n => `${n} wafer${n === 1 ? '' : 's'}`;
const tag = (name, color='') => `<span class="fl-tag ${color}">${esc(name)}</span>`;
const metric = (value, label) => `<div><strong>${esc(value)}</strong><span>${esc(label)}</span></div>`;
const delayLabel = minutes => minutes > 0 ? `${minutes} min late` : 'On time';
const stageLabel = row => stages[row.stage] ?? 'Packed';

function boardOrder(s, rows) {
  const sorted = rows.filter(r =>
    (s.stage === 'all' ? r.stage >= 0 : s.stage === 'all stages' || stageLabel(r) === s.stage)
    && (!s.risk || (r.delay > 0 && r.stage >= 0)));
  if (s.sort === 'delay') sorted.sort((a,b) => b.delay - a.delay || a.due - b.due);
  if (s.sort === 'due') sorted.sort((a,b) => a.due - b.due);
  return sorted;
}

function checkpoint(row, index) {
  const m = row.checks[index];
  if (row.stage < 0 || index < row.stage) return `<td class="fl-good">${clock(m)}</td>`;
  if (index > row.stage) return `<td class="fl-dim">—</td>`;
  return `<td class="${row.delay > 0 ? 'fl-alert' : 'fl-now'}">In progress</td>`;
}

function floorView(el, s, ctx) {
  el.innerHTML = `<section class="panel stack">
    <div class="row fl-space">
      <div><p class="kicker">Apr 18 · Day shift · <span data-time></span></p><h2>Production queue</h2></div>
      <div class="row"><button data-play></button><button data-next>Advance 30 min</button></div>
    </div>
    <div class="fl-metrics" data-counts></div>
    <p class="muted">The clock advances 30 minutes every 12 seconds while this page is open, until 17:30. Flag wafers to include them in the next handoff.</p>
    <div class="row fl-controls">
      <label>Show<select data-stage>
        <option value="all">Active wafers</option>${options(stages.concat('Packed'), s.stage)}
        <option value="all stages">All wafers</option>
      </select></label>
      <label>Sort by<select data-sort><option value="delay">Largest delay</option><option value="due">Earliest due</option><option value="wafer">Wafer ID</option></select></label>
      ${checkbox('At risk only', 'data-risk', s.risk)}
      <button class="primary" data-handoff>Prepare handoff</button>
      <button data-export>Export CSV</button>
    </div>
    <div class="scroll fl-wrap"><table class="fl-board">
      <caption class="muted" data-caption></caption>
      <thead><tr><th>Wafer map</th><th>Lot</th><th>Prep</th><th>Inspection</th><th>Packing</th><th>Due</th><th>Finish</th><th>Delay</th><th>Handoff</th></tr></thead>
      <tbody></tbody>
    </table></div>
    <p class="muted">Checkpoint times are completed steps. Finish is projected until packing is complete. Select a wafer ID to compare inspection maps.</p>
  </section>`;
  const find = q => el.querySelector(q);
  find('[data-sort]').value = s.sort;
  find('[data-stage]').value = s.stage;
  function paint() {
    const rows = floorRows(s), filtered = boardOrder(s,rows);
    const active = rows.filter(w => w.stage !== -1);
    const alert = active.filter(w => w.delay > 0);
    const done = s.minute === end;
    find('[data-time]').textContent = `${clock(s.minute)} · ${done ? 'End of replay' : s.paused ? 'Paused' : 'Playing'}`;
    find('[data-play]').textContent = done ? 'Replay' : s.paused ? 'Resume' : 'Pause';
    find('[data-next]').disabled = done;
    find('[data-counts]').innerHTML = metric(active.length,'Active') + metric(alert.length, 'At risk') +
      metric(rows.length-active.length,'Packed') + metric(s.flags.length, 'Flagged');
    find('[data-caption]').textContent = `Showing ${filtered.length} of ${rows.length} wafers · totals above cover the whole shift`;
    const control = document.activeElement;
    const focusKey = control?.dataset.floorAction;
    find('tbody').innerHTML = filtered.map(r=>`<tr>
      <th scope="row"><button class="fl-link" data-map="${r.id}" data-floor-action="map-${r.id}">${r.id}</button></th>
      <td>${r.lot}</td>${stages.map((_,i) => checkpoint(r,i)).join('')}
      <td>${clock(r.due)}</td><td>${clock(r.checks[2])}</td>
      <td class="${r.delay > 0 ? r.delay >= 120 ? 'fl-critical' : 'fl-alert' : 'fl-good'}">${delayLabel(r.delay)}</td>
      <td><button data-flag="${r.id}" data-floor-action="flag-${r.id}" aria-pressed="${r.flagged}" aria-label="Flag ${r.id} for handoff">${r.flagged ? 'Flagged' : 'Flag'}</button></td>
    </tr>`).join('') || '<tr><td colspan="9">No wafers match. Change the stage or clear the risk filter.</td></tr>';
    if (focusKey) find(`[data-floor-action="${focusKey}"]`)?.focus({preventScroll:true});
  }
  let timer;
  function startReplay() {
    clearInterval(timer);
    if (!s.paused) timer = setInterval(() => {
      stepClock(s);
      paint();
      if (s.paused) clearInterval(timer);
    },12000);
  }
  ctx.signal.addEventListener('abort', () => clearInterval(timer), {once:true});
  el.addEventListener('change', e => {
    const input = e.target;
    if (input.matches('[data-stage]')) s.stage = input.value;
    if (input.matches('[data-sort]')) s.sort = input.value;
    if (input.matches('[data-risk]')) s.risk = input.checked;
    paint();
  });
  el.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-play')) {
      if (s.minute === end) s.minute=start;
      s.paused = !s.paused;
      startReplay();
    } else if (b.hasAttribute('data-next')) {
      stepClock(s);
      s.paused = true;
      startReplay();
    } else if (b.dataset.flag) {
      toggleFlag(s, b.dataset.flag);
    } else if (b.dataset.map) {
      return ctx.go('maps',b.dataset.map);
    } else if (b.hasAttribute('data-handoff')) {
      s.date=today; s.shift='day'; s.preview=null;
      return ctx.go('handoff');
    } else if (b.hasAttribute('data-export')) {
      return csv('production-queue.csv', [
        ['Snapshot','Wafer','Lot','Stage','Due','Finish','Status','Delay (min)','Flagged'],
        ...boardOrder(s,floorRows(s)).map(w=>[clock(s.minute),w.id,w.lot,stageLabel(w),clock(w.due),
          clock(w.checks[2]),w.stage<0?'Actual':'Projected',Math.max(w.delay,0),w.flagged?'Yes':'No'])
      ]);
    }
    paint();
  });
  paint();
  startReplay();
}


export function toggleFlag(s, id) {
  s.flags = s.flags.includes(id) ? s.flags.filter(f=>f!==id) : [...s.flags,id];
  // A reviewed report no longer describes the outgoing priorities.
  if (s.preview?.date === today && s.preview.shift === 'day') s.preview = null;
}

function heatmap(week) {
  const values = stages.map((_,i)=> week.map(d=>d.wip[i]));
  return `<div class="scroll fl-wrap"><table class="fl-heat">
    <caption>Work in progress · seven shifts</caption>
    <thead><tr><th>Wafers</th>${week.map(d=>`<th>${shortDate(d.date)}</th>`).join('')}</tr></thead>
    <tbody>${values.map((series,i)=>{
      const low = Math.min(...series);
      const range = Math.max(...series) - low;
      return `<tr><th scope="row">${stages[i]}</th>${series.map(n =>
        `<td class="fl-shade-${range ? Math.round(4*(n-low)/range) : 0}">${n}</td>`).join('')}</tr>`;
    }).join('')}</tbody>
  </table></div>
  <p class="muted">Darker cells show more wafers at the same step, relative to that row’s week. Only the current shift is in progress.</p>`;
}

function summaryBlock(view) {
  const latest = view.week.at(-1);
  const wip = latest.wip.reduce((total,n)=>total+n,0);
  const peak = latest.wip.indexOf(Math.max(...latest.wip));
  return `<div class="fl-metrics">
    ${metric(latest.finished,'Packed this shift')}${metric(wip,'In progress')}${metric(latest.wip[1],'At inspection')}${metric(view.flags.length,'Flagged')}
  </div>
  ${heatmap(view.week)}
  <p class="fl-note"><strong>${stages[peak]} has the largest queue.</strong> ${count(latest.wip[peak])} now, compared with ${view.week[0].wip[peak]} at the start of the window.</p>
  <div><h3>Flagged for the next shift</h3>
  ${view.flags.length ? `<ul class="fl-flags">${view.flags.map(r=>
    `<li><b>${r.id}</b> · ${r.lot} · ${stageLabel(r)} · ${r.stage===-1?'Finished':'Projected'} ${clock(r.checks[2])} · ${delayLabel(r.delay)}</li>`).join('')}</ul>` :
    '<p class="muted">No flagged wafers for this shift.</p>'}</div>`;
}

const header = snap => `${shortDate(snap.date)} · ${windowName(snap.shift)} · ${snap.asOf}`;

function handoffView(el,s,ctx) {
  const preview = s.preview;
  const snap = preview ?? shiftSummary(s);
  const note = s.drafts[snap.key] ?? '';
  const previous = s.sent.find(entry => entry.key===snap.key);
  const unchanged = text => previous && previous.note === text.trim() &&
    previous.asOf===snap.asOf && previous.flags.map(r=>r.id).join()===snap.flags.map(r=>r.id).join();
  el.innerHTML = `<section class="panel stack">
    <div class="row fl-space"><div><p class="kicker">${preview ? 'Draft preview' : 'Shift report'}</p><h2>${header(snap)}</h2></div>
    ${preview ? tag('Review before sending','fl-now') : '<button data-return>Open production queue</button>'}</div>
    ${preview ? '<p>To: Incoming shift leads · Simulated delivery only</p>' : `<div class="row fl-controls">
      <label>Reporting date<select data-date data-filter="shift-date">${Array.from({length:7},(_,i)=>
        `<option value="${day(18-i)}"${snap.date===day(18-i)?' selected':''}>${shortDate(day(18-i))}</option>`).join('')}</select></label>
      <label>Shift<select data-shift data-filter="shift-name"><option value="day">Day shift</option><option value="night"${snap.shift==='night'?' selected':''}>Night shift</option></select></label>
      <button data-export>Export shift CSV</button></div>
      ${previous ? `<p class="fl-good fl-note" role="status">Simulation #${previous.number} saved to this session. No email was sent.</p>` : ''}`}
    ${summaryBlock(snap)}
    ${preview ? `<h3>Shift notes</h3><p class="fl-text">${esc(preview.note || 'No additional notes.')}</p>
      <div class="row"><button data-edit>Edit draft</button><button class="primary" data-send>Simulate send</button></div>` :
      `<label>Notes for the next shift<textarea rows="3" maxlength="480" data-draft placeholder="Add a fictional priority or follow-up…">${esc(note)}</textarea></label>
      <div class="row"><button class="primary" data-preview ${unchanged(note)?'disabled':''}>Preview handoff</button>
      <span class="muted">Preview stays in this browser. No message leaves the demo.</span></div>`}
  </section>
  ${s.sent.length ? `<section class="panel stack"><h2>Handoff history</h2>${s.sent.map(report=>
    `<details><summary>Simulation #${report.number} · ${header(report)}</summary>
    <div class="stack">${summaryBlock(report)}<p class="fl-text">${esc(report.note || 'No notes.')}</p></div></details>`).join('')}</section>` : ''}`;
  el.addEventListener('change',e=>{
    if (e.target.matches('[data-date]')) s.date=e.target.value;
    else if (e.target.matches('[data-shift]')) s.shift=e.target.value;
    else return;
    ctx.refresh();
  });
  el.querySelector('[data-draft]')?.addEventListener('input',e=>{
    s.drafts[snap.key]=e.target.value;
    el.querySelector('[data-preview]').disabled=Boolean(unchanged(e.target.value));
  });
  el.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-return')) return ctx.go('floor');
    if (b.hasAttribute('data-preview')) s.preview=previewHandoff(s);
    if (b.hasAttribute('data-edit')) s.preview=null;
    if (b.hasAttribute('data-send') && simulateSend(s)) {
      ctx.notify('Handoff simulated. No email sent.');
    }
    if (b.hasAttribute('data-export')) {
      return csv('shift-handoff.csv', [
        ['Date','Shift','As of','Packed',...stages,'Flags','Notes'],
        ...snap.week.map(d=>[d.date, snap.shift, d.date===snap.date ? snap.asOf : 'Shift end',
          d.finished,...d.wip,d.date===snap.date?snap.flags.map(r=>r.id).join('; '):'',d.date===snap.date?note:''])
      ]);
    }
    ctx.refresh();
  });
}


function addTask(s, input) {
  const unit = input.unit.trim(), task = input.task.trim(), owner = input.owner;
  const every = input.kind === 'One time' ? 0 : Number(input.every);
  const due = Number(input.due);
  if (!unit || !task || !workers.includes(owner) || !Number.isInteger(due) || due < 0 ||
      !Number.isInteger(every) || every < 0 || (input.kind !== 'One time' && !every)) return false;
  const id=s.work.length+1;
  s.work.push({id, unit, task, owner, due, every, cycles:input.kind === 'Runs',
    instruction: input.instruction.trim() || 'Record the work performed and the result.'});
  s.selected=id;
  s.unit=s.owner='all';
  return true;
}

function dueText(t) {
  if (!t.due) return t.cycles ? 'Due now' : 'Today';
  const unit=t.cycles?'run':'day';
  return `${t.due} ${unit}${t.due===1?'':'s'}`;
}

function logRows(s, patrol) {
  // Blocked outcomes are visible in the patrol history, not in the service log.
  return s.logs.slice().reverse().map(l=>({...l,task:s.work.find(t=>t.id===l.id)}))
    .filter(l=>patrol ? l.task.patrol && l.by===s.patrolBy :
      l.result==='Completed' && (s.unit==='all'||l.task.unit===s.unit) && (s.owner==='all'||l.task.owner===s.owner));
}

function logsTable(s,patrol) {
  const logs=logRows(s,patrol);
  return `<section class="panel stack">
    <div class="row fl-space"><h2>${patrol?'Patrol history':'Service history'} · ${logs.length}</h2>
    <button data-log ${logs.length?'':'disabled'}>Export history</button></div>
    ${logs.length ? `<div class="scroll fl-wrap"><table>
      <thead><tr><th>Apr 18</th><th>Equipment</th><th>Task</th><th>By</th><th>Result</th><th>Notes</th></tr></thead>
      <tbody>${logs.map(l=>`<tr><td>${clock(l.at)}</td><td>${esc(l.task.unit)}</td>
        <td>${esc(l.task.task)}</td><td>${esc(l.by)}</td><td>${tag(l.result,l.result==='Completed'?'fl-good':'fl-alert')}</td>
        <td class="fl-text">${esc(l.notes)}</td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="muted">No records for this selection.</p>'}
  </section>`;
}

function renderAction(s, task, patrol) {
  if (!task) return '';
  const last=latest(s,task.id);
  const finished=last?.result==='Completed';
  return `<section class="panel stack">
    <p class="kicker">${patrol?'Selected check':'Selected task'}</p>
    <h2>${esc(task.unit)} · ${esc(task.task)}</h2>
    <p>${esc(task.instruction)}</p>
    ${last ? `<p class="fl-text"><b>${last.result} · ${clock(last.at)} · ${esc(last.by)}</b><br>${esc(last.notes)}</p>` : ''}
    ${finished ? `<p class="fl-note fl-good">Recorded. Next due in ${dueText(task)}.</p>` :
      `${patrol ? '' : `<label>Completed by<select data-worker>${options(workers,s.person)}</select></label>`}
      <label>${patrol ? 'Result or reason for exception':'Work notes'}<textarea data-notes maxlength="360" rows="3" required placeholder="Describe the fictional result…">${esc(s.notes[task.id])}</textarea></label>
      <p class="muted">${patrol ? 'A blocked check stays open. It does not log service or advance the schedule.' :
        (task.every?`Recording completion restarts the ${interval(task)} interval.`:'Recording completion closes this one-time task.')}</p>
      <div class="row"><button class="primary" data-done>${patrol?'Complete and continue':'Record completion'}</button>
      ${patrol?'<button data-block>Cannot complete</button>':''}</div>`}
  </section>`;
}

function activeChecks(s) {
  return s.work.filter(t=>t.patrol && t.owner===s.patrolBy &&
    (!s.hideDone || latest(s,t.id)?.result!=='Completed'));
}

function patrolPanel(s) {
  const tasks=activeChecks(s);
  const task=tasks.find(t=>t.id===s.activeCheck) ?? tasks[0];
  const cards=tasks.map(t=>{
    const status=latest(s,t.id)?.result ?? 'Due today';
    const color=status==='Completed'?'fl-good':status==='Blocked'?'fl-alert':'fl-now';
    return `<button class="fl-job ${color}" data-task="${t.id}" data-filter="patrol-${t.id}" aria-pressed="${t===task}">
      <span><strong>${esc(t.unit)}</strong><span>${esc(t.task)}</span></span><b>${status}</b>
    </button>`;
  }).join('');
  return {task, html:`<section class="panel stack">
    <p class="kicker">Assigned checks · Saturday, Apr 18</p>
    <h2>Today’s patrol</h2>
    <div class="row fl-controls">
      <label>Inspector<select data-inspector data-filter="patrol-person">${options(['Alex','Sam'],s.patrolBy)}</select></label>
      ${checkbox('Hide completed','data-hide data-filter="patrol-hidden"',s.hideDone)}
    </div>
    <div class="fl-cards">${cards || '<p class="fl-note fl-good">All checks complete. Uncheck Hide completed to view them.</p>'}</div>
    <button data-link="maintenance">View service log</button>
  </section>`};
}

function maintenancePanel(s) {
  const equipment=[...new Set(s.work.map(t=>t.unit))].sort();
  const tasks=s.work.filter(t=>!t.closed && (!t.patrol || latest(s,t.id)?.result!=='Completed') &&
    (s.unit==='all'||s.unit===t.unit) && (s.owner==='all'||s.owner===t.owner))
    .sort((a,b)=>a.due-b.due);
  const task=tasks.find(t=>t.id===s.selected) ?? tasks[0];
  // Selecting a patrol assignment switches to the inspector's checklist; both
  // views share one schedule, so a blocked check cannot be closed silently.
  return {task, html:`<section class="panel stack">
    <div class="row fl-space"><h2>Service queue</h2><button data-link="patrol">Open patrol</button></div>
    <div class="row fl-controls">
      <label>Equipment<select data-unit data-filter="unit"><option value="all">All equipment</option>${options(equipment,s.unit)}</select></label>
      <label>Assigned to<select data-owner data-filter="owner"><option value="all">Everyone</option>${options(workers,s.owner)}</select></label>
      <button data-clear>Clear filters</button>
    </div>
    <div class="scroll fl-wrap"><table>
      <caption>Open work · ${tasks.length} tasks · select equipment to review a task</caption>
      <thead><tr><th>Equipment</th><th>Task</th><th>Owner</th><th>Interval</th><th>Due in</th></tr></thead>
      <tbody>${tasks.map(t=>`<tr class="${t===task?'fl-selected':''}">
        <th scope="row"><button class="fl-link" data-task="${t.id}" data-filter="job-${t.id}" aria-pressed="${task===t}">${esc(t.unit)}</button></th>
        <td>${esc(t.task)}${t.patrol?'<br><small>Patrol</small>':''}</td><td>${esc(t.owner)}</td>
        <td>${interval(t)}</td><td>${tag(dueText(t),t.due===0?'fl-alert':'')}</td>
      </tr>`).join('')||'<tr><td colspan="5">No open tasks for these filters.</td></tr>'}</tbody>
    </table></div>
    <details><summary>Schedule new work</summary>
      <form class="stack" data-new>
        <div class="row fl-controls">
          <label>Equipment<input required name="unit" maxlength="32" placeholder="Station E"></label>
          <label>Task<input required name="task" maxlength="48" placeholder="Check seal"></label>
          <label>Assigned to<select name="owner">${options(workers,'Ari')}</select></label>
        </div>
        <div class="row fl-controls">
          <label>Interval<select name="kind">${options(['Days','Runs','One time'],'Days')}</select></label>
          <label>Repeat every<input required type="number" min="1" max="5000" name="every" value="14"></label>
          <label data-due>Due in days<input required type="number" name="due" min="0" max="5000" value="0"></label>
        </div>
        <label>Instructions<textarea rows="2" name="instruction" maxlength="200"></textarea></label>
        <button class="primary">Add task</button>
      </form>
    </details>
  </section>`};
}


function workView(el,s,ctx,patrol) {
  const {task,html} = patrol ? patrolPanel(s) : maintenancePanel(s);
  const view = task?.patrol && !patrol ? `<section class="panel stack">
    <p class="kicker">Process patrol</p><h2>${esc(task.unit)} · ${esc(task.task)}</h2>
    <p>${esc(task.instruction)}</p>
    ${latest(s,task.id) ? `<p class="fl-note fl-alert">Blocked · ${esc(latest(s,task.id).notes)}</p>`:''}
    <button data-check class="primary">Open ${esc(task.owner)}’s checklist</button>
  </section>` : renderAction(s,task,patrol);
  el.innerHTML=`<div class="fl-split${!view?' fl-single':''}">${html}${view}</div>${logsTable(s,patrol)}`;
  el.querySelector('[data-new]')?.addEventListener('submit',event=>{
    event.preventDefault();
    const input=Object.fromEntries(new FormData(event.currentTarget));
    if (!addTask(s,input)) return ctx.notify('Enter a task and equipment name, with valid intervals.');
    s.person=input.owner;
    ctx.refresh();
    ctx.notify('Task added to the service queue.');
  });
  const note=el.querySelector('[data-notes]');
  note?.addEventListener('input',()=>{
    s.notes[task.id]=note.value;
    note.setCustomValidity('');
  });
  el.addEventListener('change',e=>{
    const target=e.target;
    if (target.name==='kind') {
      target.form.elements.every.disabled=target.value==='One time';
      el.querySelector('[data-due]').firstChild.textContent=target.value==='Runs' ? 'Due in runs' : 'Due in days';
      return;
    }
    if (target.matches('[data-worker]')) {s.person=target.value;return;}
    if (target.matches('[data-unit]')) s.unit=target.value;
    else if (target.matches('[data-owner]')) s.owner=target.value;
    else if (target.matches('[data-inspector]')) s.patrolBy=target.value;
    else if (target.matches('[data-hide]')) s.hideDone=target.checked;
    else return;
    ctx.refresh();
  });
  el.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if (!b || b.closest('form')) return;
    if (b.hasAttribute('data-log')) {
      const rows=[['Time, Apr 18','Equipment','Task','By','Result','Notes'],
        ...logRows(s,patrol).map(l=>[clock(l.at),l.task.unit,l.task.task,l.by,l.result,l.notes])];
      return csv(patrol?'patrol-history.csv':'service-history.csv',rows);
    }
    if (b.dataset.link) {
      if (b.dataset.link==='maintenance') s.unit=s.owner='all';
      return ctx.go(b.dataset.link);
    }
    if (b.hasAttribute('data-check')) {
      s.patrolBy=task.owner;
      s.activeCheck=task.id;
      return ctx.go('patrol');
    }
    if (b.hasAttribute('data-clear')) {
      s.unit=s.owner='all';
      ctx.refresh();
    }
    if (b.dataset.task) {
      if (patrol) s.activeCheck=Number(b.dataset.task);
      else s.selected=Number(b.dataset.task);
      ctx.refresh();
    }
    if (b.hasAttribute('data-done') || b.hasAttribute('data-block')) {
      const blocked=b.hasAttribute('data-block');
      if (!note.value.trim()) {
        note.setCustomValidity(blocked?'Explain why this check could not be completed.':'Record a brief result before completing the task.');
        note.reportValidity();
        return;
      }
      if (!recordTask(s, task.id, patrol?s.patrolBy:s.person,note.value,blocked?'Blocked':'Completed')) return;
      if (patrol) s.activeCheck=activeChecks(s).find(t=>!latest(s,t.id))?.id ?? task.id;
      ctx.refresh();
      ctx.notify(blocked?'Exception recorded. The check is still open.':
        task.closed?'One-time task closed.':`Completion logged. Next due in ${dueText(task)}.`);
    }
  });
}

function renderFloor(root,page,state,ctx) {
  const el=document.createElement('div');
  el.className=`fl-lab stack fl-${page}`;
  root.append(el);
  if (page==='floor') floorView(el,state,ctx);
  else if (page==='handoff') handoffView(el,state,ctx);
  else workView(el,state,ctx,page==='patrol');
}

import { esc, csv } from './core.mjs';

// Both queues keep a separate history per ticket. Status is always derived from
// its latest event, including when a completion is corrected or reopened.
const lanes = ['To do', 'In progress', 'Done'];
const outcomes = ['Open', 'Completed', 'Cannot complete'];
const people = ['Kai', 'Sam', 'Taylor', 'Eli', 'Alex', 'Rue', 'Mia', 'Lee', 'Jesse'];
const stock = ['Rinse', 'Cleaner', 'Buffer'];
const garments = ['Gown', 'Boot covers', 'Gloves'];
const consumables = ['Wipes', 'Glove packs', 'Sleeve packs'];
const lockers = ['West locker', 'East locker', 'Supply desk'];
const bays = ['Bay A', 'Bay B', 'Bay C'];
const sizes = ['XS', 'S', 'M', 'L', 'XL'];
const hour = 3_600_000;
const day = 24 * hour;

const last = t => t.events.at(-1);
const options = (items, current) => items.map(item =>
  `<option${item === current ? ' selected' : ''}>${esc(item)}</option>`).join('');
const time = ms => new Date(ms).toLocaleString('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
});
const dateInput = ms => {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const itemText = t => `${t.item}${t.size ? ', ' + t.size : ''} × ${t.quantity}`;
const dueText = t => t.due === null ? 'ASAP' : time(t.due);
const ticketNumber = t => '#' + t.id;

function check(condition, message) {
  if (!condition) throw new Error(message);
}

export function initFulfillment(now = Date.now()) {
  const queue = (actor, startAt) => ({
    actor, next: startAt, mode: 'queue', tickets: [], selected: [], filter: 'All',
    search: '', category: 'All', note: '', attach: false
  });
  const supplies = queue('Kai', 43);
  const requests = queue('Sam', 125);
  function seed(q, person, item, location, quantity, size, offset, age, changes, evidence = false) {
    const status = q === supplies ? lanes[0] : outcomes[0];
    const events = [{ at: now - age * hour, actor: person, status, note: '', evidence }];
    for (const [ago, actor, state, note, photo = false] of changes) {
      events.push({ at: now - ago * hour, actor, status: state, note, evidence: photo });
    }
    q.tickets.unshift({
      id: q.next++, person, item, location, quantity, size, events,
      due: offset === null ? null : now + offset * hour
    });
  }
  seed(supplies, 'Eli', 'Rinse', 'Bay C', 1, '', -26, 29, [
    [28, 'Lee', 'In progress', ''], [27, 'Lee', 'Done', 'Delivered to bay.']
  ]);
  seed(supplies, 'Rue', 'Buffer', 'Bay A', 1, '', 1, 4, [
    [3, 'Sam', 'In progress', ''], [2, 'Lee', 'Done', 'Delivery confirmed.', true]
  ]);
  seed(supplies, 'Jesse', 'Rinse', 'Bay C', 1, '', 2, 3, [[1, 'Lee', 'In progress', '']]);
  seed(supplies, 'Sam', 'Cleaner', 'Bay B', 3, '', -1, 3, [[2, 'Kai', 'In progress', '']]);
  seed(supplies, 'Mia', 'Buffer', 'Bay C', 1, '', 4, 1, []);
  seed(supplies, 'Rue', 'Rinse', 'Bay A', 2, '', null, 0.4, [], true);

  seed(requests, 'Alex', 'Boot covers', lockers[1], 1, 'XL', null, 8,
    [[6, 'Sam', 'Cannot complete', 'Size unavailable. Check next delivery.']]);
  seed(requests, 'Jesse', 'Glove packs', lockers[2], 1, '', null, 5,
    [[2, 'Kai', 'Completed', 'Left at the supply desk.', true]], true);
  seed(requests, 'Eli', 'Gown', lockers[0], 1, 'L', null, 2, []);
  seed(requests, 'Taylor', 'Gown', lockers[0], 2, 'M', null, 1, [], true);
  return { supplies, requests };
}

export function createTicket(q, page, fields, now = Date.now()) {
  const supply = page === 'supplies';
  const { person, location, item } = fields;
  const sized = garments.includes(item);
  const quantity = Number(fields.quantity);
  const size = sized ? fields.size : '';
  const note = (fields.note || '').trim();
  check(people.includes(person), 'Choose a sample requester.');
  check((supply ? bays : lockers).includes(location), 'Select a delivery location.');
  check((supply ? stock : [...garments, ...consumables]).includes(item), 'Select a valid item.');
  check(!sized || sizes.includes(size), 'Choose a size.');
  check(Number.isInteger(quantity) && quantity > 0 && quantity <= 50, 'Enter a quantity from 1 to 50.');
  check(note.length <= 180, 'Use up to 180 characters for the note.');
  let due = null;
  if (supply && !fields.urgent) {
    due = Date.parse(fields.due);
    check(Number.isFinite(due) && due > now, 'Set a future deadline or choose urgent.');
  }
  const ticket = {
    id: q.next++, person, item, location, quantity, size, due,
    events: [{ at: now, actor: person, status: supply ? lanes[0] : outcomes[0], note, evidence: !!fields.attach }]
  };
  q.tickets.unshift(ticket);
  return ticket;
}

export function changeStatus(q, ids, next, note = '', attach = false, now = Date.now()) {
  const cleanroom = outcomes.includes(next);
  check(people.includes(q.actor), 'Choose a sample operator.');
  check(ids.length && new Set(ids).size === ids.length, 'Select one or more tickets.');
  check(!attach || ids.length === 1, 'Select a single ticket to attach an image.');
  const tickets = ids.map(id => q.tickets.find(t => t.id === id));
  // Validate the entire selection first: a mixed batch must not partly complete.
  for (const ticket of tickets) {
    check(ticket, 'Ticket not found.');
    const previous = last(ticket).status;
    if (cleanroom) {
      check(outcomes.includes(previous) && ((previous === 'Open') !== (next === 'Open')),
        'Select open requests to fulfill, or resolved requests to reopen.');
    } else {
      check(lanes.includes(previous) && lanes.includes(next) && previous !== next,
        'Choose a different column.');
    }
  }
  note = note.trim();
  check(note.length <= 180, 'Use up to 180 characters for the note.');
  check(!['Cannot complete', 'Open'].includes(next) || note, 'Add a reason in the fulfillment note.');
  tickets.forEach(t => t.events.push({ at: now, actor: q.actor, status: next, note, evidence: !!attach }));
}

export function board(tickets, now = Date.now()) {
  const columns = new Map([...lanes, 'Archive'].map(name => [name, []]));
  for (const t of tickets) {
    const { status, at } = last(t);
    const key = status === 'Done' && now - at >= day ? 'Archive' : status;
    columns.get(key).push(t);
  }
  for (const [name, group] of columns) {
    group.sort((a, b) => ['Done', 'Archive'].includes(name)
      ? last(b).at - last(a).at
      : (a.due ?? -Infinity) - (b.due ?? -Infinity) || a.id - b.id);
  }
  return columns;
}

export function searchTickets(q) {
  const term = q.search.trim().toLowerCase().replace(/^#/, '');
  return q.tickets.filter(t =>
    (q.filter === 'All' || q.filter === last(t).status) &&
    (q.category === 'All' || (q.category === 'Garments' ? garments : consumables).includes(t.item)) &&
    (!term || String(t.id).includes(term) || t.person.toLowerCase().includes(term))
  );
}

export function activity(tickets) {
  return tickets.flatMap(ticket => ticket.events.map((event, i) => ({
    ticket, ...event, from: ticket.events[i - 1]?.status || 'New'
  }))).sort((a, b) => b.at - a.at);
}

export function exportRows(tickets) {
  return [
    ['Ticket', 'Requester', 'Item', 'Location', 'Due (UTC)', 'Time (UTC)', 'Actor', 'From', 'To', 'Note', 'Illustration'],
    ...activity(tickets).map(({ticket: t, at, actor, from, status, note, evidence}) => [
      ticketNumber(t), t.person, itemText(t), t.location,
      t.due ? new Date(t.due).toISOString() : stock.includes(t.item) ? 'ASAP' : '',
      new Date(at).toISOString(), actor, from, status, note, evidence ? 'Yes' : 'No'
    ])
  ];
}

const pick = (label, name, items, current) =>
  `<label>${label}<select name="${name}">${options(items, current)}</select></label>`;
const button = (action, text, extra = '') =>
  `<button type="button" data-act="${action}" ${extra}>${text}</button>`;
const checkbox = (name, label, checked = false) =>
  `<label class="fq-check"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}>${label}</label>`;
const tag = (text, color = '') =>
  `<span class="fq-tag ${color}">${esc(text)}</span>`;
const statusTag = status => tag(status,
  status === 'Cannot complete' ? 'fq-red' : ['Completed', 'Done'].includes(status) ? 'fq-green' : 'fq-gold');

function evidenceIcon() {
  return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
    <rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/>
    <path d="m4 17 4-3 3 2 5-6 5 6"/></svg>`;
}

function detailsButton(t) {
  const n = t.events.filter(e => e.evidence).length;
  return button('detail', `${ticketNumber(t)}${n ? ' ' + evidenceIcon() + n : ''}`,
    `class="fq-code" data-id="${t.id}" aria-label="View ticket ${t.id}, ${n} sample image${n===1?"":"s"}"`);
}

function evidence(t) {
  const bottles = stock.includes(t.item);
  const parcel = bottles
    ? `<path fill="#f8fbfd" d="M74 41h33v13q19 7 19 19v54H55V73q0-12 19-19z"/>
        <path fill="#d6e4eb" d="M99 53q16 6 16 24v44h-8v6h19V73q0-12-19-19V41h-8z"/>
        <rect x="71" y="32" width="39" height="13" rx="3" fill="#28597c"/>
        <rect x="62" y="77" width="54" height="36" fill="#127a79" rx="2"/>`
    : `<path d="m29 60 59-25 61 23-58 29z" fill="#f3d3a3"/>
        <path d="m29 60 62 27v51l-62-26z" fill="#c59766"/>
        <path d="m91 87 58-29v52l-58 28z" fill="#996d4c"/>
        <path d="m52 50 61 27v21l13-6V70L65 44z" fill="#fff2ce"/>
        <path d="m40 77 36 15v27l-36-14z" fill="white"/>
        <path d="m44 84 28 12m-28-6 17 7m-17-1 26 11" stroke="#587083" stroke-width="3"/>`;
  return `<figure class="fq-proof">
    <svg viewBox="0 0 264 156" role="img" aria-label="Sample illustration of ${esc(t.item)} at ${esc(t.location)}">
      <rect width="264" height="156" rx="8" fill="#e4edf2"/>
      <path d="M0 89h264v67H0z" fill="#b7ceda"/>
      <ellipse cx="96" cy="127" rx="69" ry="13" fill="#97b0bf"/>
      ${parcel}
      <rect x="155" y="15" width="96" height="52" rx="6" fill="#173b50"/>
      <text x="203" y="39" text-anchor="middle" fill="white" font-size="21" font-weight="bold">${ticketNumber(t)}</text>
      <text x="203" y="56" text-anchor="middle" fill="white" font-size="12">${esc(t.location)}</text>
    </svg>
    <figcaption>Sample image · ${esc(itemText(t))}</figcaption>
  </figure>`;
}

function entryForm(supply, now) {
  const itemMenu = supply ? pick('Supply', 'item', stock) :
    `<label>Item<select name="item"><optgroup label="Garments">${options(garments)}</optgroup>
    <optgroup label="Consumables">${options(consumables)}</optgroup></select></label>`;
  return `<form class="panel stack fq-new">
    <h2>${supply ? 'Request a refill' : 'Request cleanroom items'}</h2>
    <div class="fq-fields">
      ${pick('Sample requester', 'person', people, 'Taylor')}
      ${pick(supply ? 'Delivery bay' : 'Pickup location', 'location', supply ? bays : lockers)}
      ${itemMenu}
      <label>Quantity<input type="number" name="quantity" required min="1" max="50" value="1"></label>
      ${supply
        ? `<label>Needed by · local time<input name="due" type="datetime-local" required value="${dateInput(now + 3 * hour)}"></label>
          ${checkbox('urgent', 'Urgent · needed immediately')}`
        : pick('Size', 'size', sizes, 'M')}
    </div>
    <label>Request note (optional)<input name="note" placeholder="Use fictional details only" maxlength="180"></label>
    ${checkbox('attach', 'Attach a sample item image')}
    <div class="row"><button class="primary" type="submit">Submit request</button>
      ${button('queue', 'Cancel')}</div>
  </form>`;
}

function deadline(t, now) {
  if (last(t).status === 'Done') return tag('Done', 'fq-green');
  if (t.due === null) return tag('Urgent', 'fq-red');
  const left = t.due - now;
  if (left <= 0) return tag('Overdue', 'fq-red');
  if (left <= hour) return tag(Math.ceil(left / 60000) + ' min', 'fq-gold');
  return left > day ? tag(Math.ceil(left / day) + ' d') : tag(Math.ceil(left / hour) + ' h');
}

function moveButton(t, next, label) {
  return button('move', label, `data-id="${t.id}" data-next="${esc(next)}" aria-label="${label} for ticket ${t.id}"`);
}

function renderBoard(q, now) {
  const columns = board(q.tickets, now);
  const archive = columns.get('Archive');
  const open = q.tickets.filter(t => last(t).status !== 'Done');
  const card = (t, index) => `<article class="fq-card" draggable="true" data-ticket="${t.id}">
    <div class="fq-meta">${detailsButton(t)} ${deadline(t, now)}
      <span>By ${esc(last(t).actor)}</span>
    </div>
    <h3>${esc(t.item)} <span>· ${esc(t.location)}</span></h3>
    <p>${t.quantity} ${t.quantity === 1 ? 'bottle' : 'bottles'} · Needed ${esc(dueText(t))}</p>
    ${t.events[0].note ? `<p class="fq-trim">${esc(t.events[0].note)}</p>` : ''}
    <div class="fq-controls">
      ${index ? moveButton(t, lanes[index-1], index === 2 ? 'Reopen' : 'Back') : ''}
      ${index < 2 ? moveButton(t, lanes[index+1], index === 0 ? 'Start' : 'Finish') : ''}
    </div>
  </article>`;
  return `<div class="panel stack">
    <div class="fq-between">
      <div class="row"><strong>${open.length} open</strong>
        ${tag(open.filter(t => t.due === null).length + ' urgent', 'fq-red')}
        ${tag(archive.length + ' archived')}</div>
      ${pick('Acting as', 'actor', people, q.actor)}
    </div>
    <p class="muted">Drag a card or use its buttons. “By” shows who last moved it. Open a ticket number for details.</p>
    <div class="fq-board">${lanes.map((status, i) =>
      `<section class="fq-lane" data-lane="${status}" aria-label="${status}">
        <h2>${status} ${tag(columns.get(status).length + '')}</h2>
        ${columns.get(status).map(t => card(t, i)).join('') || '<p class="muted">No requests</p>'}
      </section>`).join('')}
    </div>
    <p class="muted">Finished requests move to history after one day. Deadlines use your local clock.</p>
  </div>`;
}

function renderQueue(q) {
  const tickets = searchTickets(q);
  const selected = tickets.filter(t => q.selected.includes(t.id));
  const allOpen = selected.length > 0 && selected.every(t => last(t).status === 'Open');
  const allClosed = selected.length > 0 && selected.every(t => last(t).status !== 'Open');
  const checkAll = tickets.length && selected.length === tickets.length;
  const row = t => `<tr class="${q.selected.includes(t.id) ? 'fq-selected' : ''}">
    <td><input type="checkbox" name="selected" value="${t.id}" aria-label="Select ticket ${t.id}" ${q.selected.includes(t.id) ? 'checked' : ''}></td>
    <td>${detailsButton(t)}</td>
    <td>${esc(t.person)}</td>
    <td>${esc(itemText(t))}</td>
    <td>${esc(t.location)}</td>
    <td>${statusTag(last(t).status)}</td>
  </tr>`;
  return `<div class="panel stack">
    <div class="fq-between">
      <strong>${tickets.length} of ${q.tickets.length} requests · ${selected.length} selected</strong>
      <div class="row">
        ${pick('Status', 'filter', ['All', ...outcomes], q.filter)}
        ${pick('Category', 'category', ['All', 'Garments', 'Consumables'], q.category)}
      </div>
    </div>
    <form class="fq-search">
      <label>Ticket or name<input name="search" type="search" value="${esc(q.search)}" placeholder="Try #128 or Taylor" maxlength="60"></label>
      <button type="submit">Find request</button>
      ${button('clear', 'Clear filters')}
    </form>
    <p class="muted">Open a ticket number for its item images and history. Select one or more rows to record fulfillment.</p>
    <div class="scroll">
      <table class="fq-queue">
        <thead><tr><th><input type="checkbox" name="all" aria-label="Select all visible tickets" ${checkAll ? 'checked' : ''}></th>
          <th>Ticket</th><th>Name</th><th>Requested</th><th>Pickup</th><th>Status</th></tr></thead>
        <tbody>${tickets.map(row).join('')}</tbody>
      </table>
      ${tickets.length ? '' : '<p class="muted">No matching requests. Try another name or clear the filters.</p>'}
    </div>
    <div class="fq-update stack">
      <div class="fq-fields">
        ${pick('Fulfilled by', 'actor', people, q.actor)}
        <label>Fulfillment note<input name="note" value="${esc(q.note)}" placeholder="Add a reason for exceptions or reopening" maxlength="180"></label>
      </div>
      ${selected.length === 1 ? checkbox('attach', 'Add sample image to ' + ticketNumber(selected[0]), q.attach) : ''}
      <div class="row">
        ${button('update', 'Complete', `class="primary" data-next="Completed" ${allOpen ? '' : 'disabled'}`)}
        ${button('update', 'Cannot complete', `data-next="Cannot complete" ${allOpen ? '' : 'disabled'}`)}
        ${button('update', 'Reopen', `data-next="Open" ${allClosed ? '' : 'disabled'}`)}
      </div>
      ${selected.length && !allOpen && !allClosed ? '<p>Select open or resolved requests separately.</p>' : ''}
    </div>
  </div>`;
}

function historyTable(q) {
  const entries = activity(q.tickets);
  return `<div class="panel stack">
    <div class="fq-between"><h2>Activity log</h2>${tag(entries.length + ' changes')}</div>
    <p class="muted">All requests, including previous statuses. Open a ticket for its full timeline.</p>
    <div class="scroll"><table>
      <thead><tr><th>When</th><th>Ticket</th><th>Item</th><th>By</th><th>From</th><th>To</th></tr></thead>
      <tbody>${entries.map(({ticket: t, at, actor, from, status}) =>
        `<tr><td>${time(at)}</td><td>${detailsButton(t)}</td><td>${esc(t.item)}</td>
        <td>${esc(actor)}</td><td>${esc(from)}</td><td>${statusTag(status)}</td></tr>`).join('')}</tbody>
    </table></div>
  </div>`;
}

function detail(t, supply) {
  return `<div class="fq-between"><h2 id="fq-title">Ticket ${ticketNumber(t)}</h2>
    ${button('close', 'Close', 'autofocus')}</div>
    <p><strong>${esc(itemText(t))}</strong> · ${esc(t.location)}</p>
    <p>Requested by ${esc(t.person)}${supply ? ' · Needed ' + esc(dueText(t)) : ''}</p>
    <ol class="fq-timeline">${t.events.map(e =>
      `<li>${statusTag(e.status)} <strong>${esc(e.actor)}</strong> · ${time(e.at)}
        ${e.note ? `<p>${esc(e.note)}</p>` : ''}
        ${e.evidence ? evidence(t) : ''}
      </li>`).join('')}</ol>`;
}

function clearSelection(q) {
  q.selected = [];
  q.attach = false;
  q.note = '';
}

function clearFilters(q) {
  q.search = '';
  q.category = 'All';
  q.filter = 'All';
  clearSelection(q);
}

export function renderFulfillment(root, page, state, ctx) {
  const q = state[page];
  const supply = page === 'supplies';
  const panel = document.createElement('div');
  panel.className = 'fulfillment stack';
  root.append(panel);
  const tab = (mode, label) => button(mode, label, `aria-pressed="${q.mode === mode}"`);
  const active = id => q.tickets.find(t => t.id === Number(id));
  const dialog = () => panel.querySelector('dialog');
  let dragging = null;

  function render() {
    const now = Date.now();
    let content;
    if (q.mode === 'create') content = entryForm(supply, now);
    else if (q.mode === 'history') content = historyTable(q);
    else content = supply ? renderBoard(q, now) : renderQueue(q);

    panel.innerHTML = `<div class="fq-between">
        <div class="row" role="group" aria-label="Request views">
          ${tab('queue', supply ? 'Board' : 'Queue')}
          ${tab('create', 'New request')}
          ${tab('history', 'History')}
        </div>
        ${button('export', 'Export history CSV')}
      </div>
      <p role="alert" class="fq-error" hidden></p>
      ${content}
      <dialog aria-labelledby="fq-title"></dialog>`;
  }

  function attempt(change) {
    const error = panel.querySelector('.fq-error');
    try {
      change();
    } catch (e) {
      error.textContent = e.message;
      error.hidden = false;
      error.scrollIntoView({ block: 'nearest' });
    }
  }

  function move(id, next) {
    const t = active(id);
    if (!t || last(t).status === next) return;
    changeStatus(q, [t.id], next);
    render();
    panel.querySelector(`.fq-code[data-id="${t.id}"]`)?.focus({preventScroll: true});
    ctx.notify(`${ticketNumber(t)} · ${next} by ${q.actor}`);
  }

  function open(id) {
    const t = active(id);
    if (!t) return;
    const viewer = dialog();
    viewer.innerHTML = detail(t, supply);
    viewer.showModal();
    viewer.scrollTop = 0;
  }

  panel.addEventListener('submit', e => {
    e.preventDefault();
    const form = e.target;
    const fields = Object.fromEntries(new FormData(form));
    if (form.matches('.fq-search')) {
      clearSelection(q);
      q.search = fields.search;
      render();
      panel.querySelector('[name=search]').focus();
    } else if (form.matches('.fq-new')) {
      attempt(() => {
        const ticket = createTicket(q, page, fields);
        clearFilters(q);
        q.mode = 'queue';
        render();
        ctx.notify(`Request ${ticketNumber(ticket)} added to the demo queue.`);
        open(ticket.id);
      });
    }
  });

  panel.addEventListener('input', e => {
    if (q.mode === 'queue' && e.target.name === 'note') q.note = e.target.value;
  });

  panel.addEventListener('change', ({target}) => {
    const {name, value, checked} = target;
    if (name === 'item' && !supply) {
      const field = target.form.elements.namedItem('size');
      field.disabled = !garments.includes(value);
      field.closest('label').hidden = field.disabled;
    } else if (name === 'urgent') {
      target.form.elements.namedItem('due').disabled = checked;
    } else if (q.mode === 'queue') {
      if (name === 'actor') q.actor = value;
      if (name === 'attach') q.attach = checked;
      if (name === 'filter' || name === 'category') {
        q[name] = value;
        clearSelection(q);
        render();
        panel.querySelector(`[name="${name}"]`).focus({preventScroll: true});
      }
      if (name === 'selected' || name === 'all') {
        if (name === 'all') q.selected = checked ? searchTickets(q).map(t => t.id) : [];
        else q.selected = checked ? [...q.selected, Number(value)] : q.selected.filter(id => id !== Number(value));
        q.attach = false;
        render();
        const selector = name === 'all' ? '[name=all]' : `[name=selected][value="${Number(value)}"]`;
        panel.querySelector(selector)?.focus({preventScroll: true});
      }
    }
  });

  panel.addEventListener('click', e => {
    const control = e.target.closest('[data-act]');
    if (!control) return;
    const {act, next, id} = control.dataset;
    if (['create', 'queue', 'history'].includes(act)) {
      if (q.mode === act) return;
      q.mode = act;
      render();
      panel.querySelector('[aria-pressed=true]').focus({preventScroll: true});
    } else if (act === 'clear') {
      clearFilters(q);
      render();
    } else if (act === 'export') {
      csv(`demo-${page}-history.csv`, exportRows(q.tickets));
    } else if (act === 'detail') open(id);
    else if (act === 'close') dialog().close();
    else if (act === 'move') attempt(() => move(id, next));
    else if (act === 'update') attempt(() => {
      const count = q.selected.length;
      changeStatus(q, q.selected, next, q.note, q.attach);
      clearSelection(q);
      render();
      ctx.notify(`${count} ${count === 1 ? 'request' : 'requests'} updated · ${next}`);
    });
  });

  render();
  if (!supply) return;

  // Only accept cards dragged within this board. Files and outside text cannot
  // be used to bypass the status controls.
  const clearDrop = () => panel.querySelectorAll('.fq-drop').forEach(el => el.classList.remove('fq-drop'));
  panel.addEventListener('dragstart', e => {
    const card = e.target.closest('[data-ticket]');
    if (!card) return;
    dragging = card.dataset.ticket;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragging);
  });
  panel.addEventListener('dragover', e => {
    const lane = e.target.closest('[data-lane]');
    if (!dragging || !lane) return;
    e.preventDefault();
    clearDrop();
    lane.classList.add('fq-drop');
  });
  panel.addEventListener('drop', e => {
    const lane = e.target.closest('[data-lane]');
    if (!dragging || !lane) return;
    e.preventDefault();
    clearDrop();
    attempt(() => move(dragging, lane.dataset.lane));
    dragging = null;
  });
  panel.addEventListener('dragend', () => { clearDrop(); dragging = null; });
  panel.addEventListener('dblclick', e => {
    const card = e.target.closest('[data-ticket]');
    if (card && !e.target.closest('button')) open(card.dataset.ticket);
  });

  // Keep countdowns live without resetting keyboard focus or the active dialog.
  const timer = setInterval(() => {
    if (q.mode !== 'queue' || dragging || dialog().open) return;
    const now = Date.now();
    for (const card of panel.querySelectorAll('[data-ticket]')) {
      const ticket = active(card.dataset.ticket);
      if (last(ticket).status === 'Done' && now - last(ticket).at >= day) {
        render();
        return;
      }
      card.querySelector('.fq-tag').outerHTML = deadline(ticket, now);
    }
  }, 60000);
  ctx.signal.addEventListener('abort', () => clearInterval(timer), {once: true});
}

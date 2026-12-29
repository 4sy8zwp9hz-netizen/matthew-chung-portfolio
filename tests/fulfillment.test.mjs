import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  initFulfillment, changeStatus, createTicket, board, searchTickets, activity, exportRows
} from '../dist/lab/fulfillment.mjs';
import { asCsv } from '../dist/lab/core.mjs';

const now = Date.UTC(2026, 3, 16, 9);
const hour = 3_600_000;
const refill = {
  person: 'Mia', location: 'Bay A', item: 'Buffer', quantity: '3',
  due: new Date(now + hour).toISOString()
};
const garment = {
  person: 'Lee', location: 'Supply desk', item: 'Gown', size: 'L', quantity: '2',
  note: 'Locker pickup'
};

test('refill: urgent bypasses deadline, while invalid scheduled requests consume no number', () => {
  const { supplies } = initFulfillment(now);
  for (const due of ['', 'nonsense', new Date(now).toISOString()]) {
    assert.throws(() => createTicket(supplies, 'supplies', { ...refill, due }, now), /deadline/);
  }
  const regular = createTicket(supplies, 'supplies', refill, now);
  const rush = createTicket(supplies, 'supplies', { ...refill, urgent: true, due: '' }, now);
  assert.equal(regular.id, 49);
  assert.equal(regular.due, now + hour);
  assert.equal(rush.due, null);
  assert.deepEqual(board(supplies.tickets, now).get('To do').map(t => t.id), [48, 50, 49, 47]);
});

test('refill: archive boundary, status attribution, reopening and full exported log', () => {
  const { supplies } = initFulfillment(now);
  const t = createTicket(supplies, 'supplies', refill, now);
  changeStatus(supplies, [t.id], 'In progress', '', false, now + 1000);
  supplies.actor = 'Taylor';
  const end = now + 2000;
  changeStatus(supplies, [t.id], 'Done', '', false, end);
  const boundary = end + 24 * hour;
  assert.ok(board(supplies.tickets, boundary - 1).get('Done').includes(t));
  assert.ok(board(supplies.tickets, boundary).get('Archive').includes(t));
  assert.deepEqual(activity([t]).map(event => event.actor), ['Taylor', 'Kai', 'Mia']);
  assert.equal(exportRows(supplies.tickets).filter(row => row[0] === '#49').length, 3);
  changeStatus(supplies, [t.id], 'In progress', '', false, boundary);
  assert.ok(board(supplies.tickets, boundary).get('In progress').includes(t));
  assert.ok(!board(supplies.tickets, boundary).get('Archive').includes(t));
  assert.equal(t.events.length, 4);
});

test('a mixed batch, an invalid state and a multi-ticket image fail before any change', () => {
  const { requests } = initFulfillment(now);
  const initial = structuredClone(requests);
  assert.throws(() => changeStatus(requests, [128, 125], 'Completed'), /open requests/);
  assert.throws(() => changeStatus(requests, [128, 127], 'Completed', 'Noted', true), /single ticket/);
  assert.throws(() => changeStatus(requests, [128, 127], 'Done'), /different column/);
  assert.throws(() => changeStatus(requests, [128, 127], 'Cannot complete', '  '), /reason/);
  assert.throws(() => changeStatus(requests, [128, 128], 'Completed'), /Select/);
  assert.deepEqual(requests, initial);
  changeStatus(requests, [128, 127], 'Completed', 'Delivered', false, now);
  assert.deepEqual(requests.tickets.slice(0, 2).map(t => t.events.at(-1).note), ['Delivered', 'Delivered']);
});

test('cleanroom: exceptions retain reasons and evidence across reopening and correction', () => {
  const { requests } = initFulfillment(now);
  const t = createTicket(requests, 'requests', garment, now);
  changeStatus(requests, [t.id], 'Cannot complete', 'Locker blocked', true, now + 1);
  assert.throws(() => changeStatus(requests, [t.id], 'Open', ''), /reason/);
  changeStatus(requests, [t.id], 'Open', 'Alternative pickup agreed', false, now + 2);
  changeStatus(requests, [t.id], 'Completed', 'Hand delivered', false, now + 3);
  const audit = activity([t]);
  assert.deepEqual(audit.map(e => e.status), ['Completed', 'Open', 'Cannot complete', 'Open']);
  assert.equal(audit[2].note, 'Locker blocked');
  assert.deepEqual(audit.map(e => e.evidence), [false, false, true, false]);
});

test('cleanroom: lookup, item-dependent sizes, filtering and safe notes', () => {
  const { requests } = initFulfillment(now);
  for (const fields of [{ person: '' }, { item: 'Rinse' }, { size: '' }, { quantity: 0 }, { quantity: 2.1 }]) {
    assert.throws(() => createTicket(requests, 'requests', { ...garment, ...fields }, now));
  }
  const t = createTicket(requests, 'requests', { ...garment, item: 'Wipes', note: '=4 + 5' }, now);
  assert.equal(t.size, '');
  requests.search = '#' + t.id;
  assert.deepEqual(searchTickets(requests), [t]);
  requests.search = 'LEE';
  requests.category = 'Consumables';
  requests.filter = 'Open';
  assert.deepEqual(searchTickets(requests), [t]);
  requests.filter = 'Completed';
  assert.deepEqual(searchTickets(requests), []);
  assert.ok(asCsv(exportRows([t])).includes("'=4 + 5"));
  assert.equal(initFulfillment(now).requests.tickets.length, 4);
});

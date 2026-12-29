import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initAnalytics, fitResponse, visits, observations, classify, limits, issueQueue,
  compareDays, summarize, inScope, renderAnalytics, machineProposals
} from '../dist/lab/analytics.mjs';
import { wafers } from '../dist/lab/core.mjs';

test('visits retain identity across rework and exclusions remove all visits on a wafer', () => {
  const rows = inScope(visits, initAnalytics().grating);
  assert.equal(new Set(visits.map(r => r.id + '/' + r.visit)).size, visits.length);
  assert.equal(new Set(visits.map(r => r.id)).size, wafers.length);
  const first = rows[0].id;
  assert.deepEqual(rows.filter(r => r.id === first).map(r => r.visit), [1, 2]);
  const complete = fitResponse(rows, 52);
  assert.equal(complete.n, rows.filter(r => r.y !== null).length);
  assert.equal(complete.proposal, 8.85);
  const without = fitResponse(rows.filter(r => r.id !== first), 52);
  assert.equal(without.n, complete.n - 2);
  assert.equal(without.ids, complete.ids - 1);
  assert.notEqual(without.slope, complete.slope);
  assert.deepEqual(fitResponse(rows, 52), complete);
});

test('the proposal matrix fits each machine independently, preserving exclusion and family context', () => {
  const base = initAnalytics().grating;
  const review = machineProposals(base);
  assert.equal(review.length,3);
  assert.ok(review.some(f => f.reason));
  assert.ok(review.some(f => f.proposal !== null));
  assert.deepEqual(machineProposals({...base,tool:'Tool B'}),review);
  const affected = machineProposals({...base,excluded:[wafers[0].id]});
  assert.equal(affected[0].n,review[0].n - 2);
  assert.deepEqual(affected.slice(1),review.slice(1));
  assert.ok(machineProposals({...base,target:72}).every(f => f.proposal === null));
  assert.notDeepEqual(machineProposals({...base,family:'Valley'}),review);
});

test('line, fit error and inverse target are calculated from observations', () => {
  const rows = wafers.slice(0,12).map((w,i) => ({...w, setting:i, y:4*i + 3}));
  rows.push({id:'No observation', setting:99, y:null});
  const fit = fitResponse(rows, 13);
  assert.equal(fit.proposal, 2.5);
  assert.equal(fit.rmse, 0);
  assert.equal(fit.r2, 1);
  assert.equal(fit.high, 11);
  assert.equal(fitResponse(rows, 47).proposal,11);
  assert.equal(fitResponse(rows, 47.001).proposal,null);
  const descending = rows.slice(0,12).map(r => ({...r, y:47 - 4*r.setting}));
  assert.equal(fitResponse(descending,7).proposal,10);
});

test('no proposal outside support, for too few wafers, weak fit or incomplete data', () => {
  const rows = inScope(visits, initAnalytics().grating);
  assert.match(fitResponse(rows,72).reason,/outside the tested range/);
  const small = rows.filter(r => r.tool === 'Tool A');
  assert.match(fitResponse([...small,...small],52).reason,/Too little support/);
  for (const data of [[], small, rows.map(w => ({...w,y:null})),
    rows.map(r => ({...r,setting:3})), rows.map(r => ({...r,y:49}))]) {
    const fit = fitResponse(data,52);
    assert.equal(fit.proposal,null);
    assert.ok(fit.reason);
  }
  assert.equal(fitResponse(rows,NaN).proposal,null);
});

test('values at either limit are inclusive, specification failures are not double counted', () => {
  const rule = limits.Profile;
  for (const sign of [-1,1]) {
    assert.equal(classify(rule.center + sign * rule.control,rule),'In control');
    assert.equal(classify(rule.center + sign * rule.spec,rule),'Process warning');
    assert.equal(classify(rule.center + sign * (rule.spec + 0.1),rule),'Outside spec');
  }
  assert.equal(classify(null,rule),'Missing');
  assert.equal(classify(NaN,rule),'Missing');
  assert.equal(classify(0,rule),'Outside spec');
});

test('severity and recency select different findings without mutating chart order', () => {
  const records = observations('Profile');
  const original = structuredClone(records);
  const urgent = issueQueue(records,'Exceptions','Severity');
  assert.equal(urgent.length,7);
  assert.equal(urgent[0].status,'Outside spec');
  assert.equal(issueQueue(records,'Process warning','Severity').length,2);
  assert.equal(issueQueue(records,'Missing','Severity').length,4);
  assert.notEqual(issueQueue(records,'Exceptions','Latest first')[0].id, urgent[0].id);
  assert.deepEqual(records,original);
});

test('identical filters for summary, coverage and matched equipment exclude missing values', () => {
  const records = observations('Profile');
  const summary = summarize(records);
  assert.equal(summary.n,68);
  assert.equal(summary.missing,4);
  assert.equal(compareDays(records).overlap.length,5);
  assert.equal(inScope(records,{...initAnalytics().stats, last:'2026-04-01'}).length,4);
  assert.deepEqual(summarize([]),{n:0,missing:0,mean:null,median:null,sd:null});
  assert.equal(summarize([{y:null},{y:0}]).mean,0);
  assert.equal(summarize([{y:1},{y:3}]).median,2);
});

test('shared dates are weighted equally even when equipment volumes differ', () => {
  const rows = [
    {tool:'A',date:'1',y:1},{tool:'A',date:'1',y:3},{tool:'A',date:'2',y:8},
    {tool:'B',date:'1',y:5},{tool:'B',date:'2',y:7},{tool:'B',date:'3',y:30},
    {tool:'A',date:'3',y:null}
  ];
  const result = compareDays(rows);
  assert.deepEqual(result.overlap,['1','2']);
  assert.equal(result.groups[0].matched,5);
  assert.equal(result.groups[0].pooled,4);
  assert.equal(result.groups[1].matched,6);
  assert.equal(result.groups[1].pooled,14);
});

test('all views render without missing numerical output when filters change', () => {
  const state = initAnalytics();
  const root = {addEventListener(){}};
  for (const page of Object.keys(state)) {
    for (const tool of ['All','Tool A','Tool B','Tool C']) {
      state[page].tool = tool;
      renderAnalytics(root,page,state,{});
      assert.match(root.innerHTML,/class="an-lab stack"/);
      assert.doesNotMatch(root.innerHTML,/NaN|Infinity|undefined/);
    }
  }
  state.grating.excluded = wafers.map(w => w.id);
  state.grating.plot = 'Residuals';
  renderAnalytics(root,'grating',state,{});
  assert.match(root.innerHTML,/Restore all/);
  assert.match(root.innerHTML,/Withheld/);
  state.stats.first = '2026-04-18';
  state.stats.tool = 'Tool A';
  renderAnalytics(root,'stats',state,{});
  assert.match(root.innerHTML,/No measurements/);
});

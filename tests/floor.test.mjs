import test from 'node:test';
import assert from 'node:assert/strict';
import { initFloor, floorRows, stepClock, boardOrder, shiftSummary, previewHandoff,
  simulateSend, addTask, recordTask, logRows, activeChecks } from '../dist/lab/floor.mjs';


test('each wafer occupies one checkpoint or is complete, flags survive clock changes', () => {
  const s=initFloor();
  assert.equal(floorRows(s).length,12);
  assert.equal(new Set(floorRows(s).map(w=>w.id)).size,12);
  s.flags=[floorRows(s)[0].id];
  const counts=[];
  for (let i=0;i<22;i++) {
    const snap=shiftSummary(s), tail=snap.week.at(-1);
    assert.equal(tail.wip.reduce((sum,n)=>sum+n,0)+tail.finished,12);
    assert.equal(tail.finished,floorRows(s).filter(row=>row.stage===-1).length);
    assert.equal(snap.flags[0].id,s.flags[0]);
    counts.push(tail.finished);
    stepClock(s);
  }
  assert.equal(s.paused,true);
  assert.equal(s.minute,17*60+30);
  assert.deepEqual(counts,[...counts].sort((a,b)=>a-b));
  assert.ok(counts.at(-1)>counts[0]);
});

test('queue prioritizes the highest delay and does not count completed wafers at risk', () => {
  const s=initFloor();
  const all=boardOrder(s,floorRows(s));
  assert.equal(all[0].delay,240);
  s.stage='Inspection';
  s.risk=true;
  assert.deepEqual(boardOrder(s,floorRows(s)),all.filter(w=>w.stage===1 && w.delay>0));
  s.stage='all stages';
  for (let i=0;i<15;i++) stepClock(s);
  assert.ok(boardOrder(s,floorRows(s)).every(w=>w.stage>=0 && w.delay>0));
});

test('older and opposite shifts have separate source windows and drafts', () => {
  const s=initFloor();
  s.flags=[floorRows(s)[1].id];
  s.drafts[shiftSummary(s).key]='First shift';
  s.shift='night';
  const night=previewHandoff(s);
  assert.equal(night.note,'');
  assert.deepEqual(night.flags,[]);
  assert.equal(night.asOf,'Shift end');
  stepClock(s);
  assert.deepEqual(night,previewHandoff(s));
  s.date='2026-04-12';
  const earlier=shiftSummary(s);
  assert.equal(earlier.week[0].date,'2026-04-06');
  assert.equal(earlier.week.at(-1).date,s.date);
  assert.deepEqual(earlier.week.at(-1),night.week[0]);
});

test('simulated handoff freezes its reviewed content and protects against duplicate submission', () => {
  const s=initFloor(), key=shiftSummary(s).key;
  assert.equal(simulateSend(s),false);
  s.drafts[key]='  Check arrivals  ';
  s.preview=previewHandoff(s);
  const snapshot=structuredClone(s.preview);
  s.drafts[key]='Edited later';
  stepClock(s);
  assert.equal(simulateSend(s),true);
  assert.equal(s.sent[0].note,'Check arrivals');
  assert.deepEqual(s.sent[0],snapshot);
  s.preview=snapshot;
  assert.equal(simulateSend(s),false);
  assert.equal(s.sent.length,1);
});

test('maintenance advances recurrences and closes a one-time task only once', () => {
  const s=initFloor();
  const [days,runs,once]=s.work;
  assert.equal(recordTask(s,days.id,'Ari',' ','Completed'),false);
  assert.equal(recordTask(s,days.id,'Ari','Checked filter','Blocked'),false);
  for (const task of [days,runs,once]) {
    assert.equal(recordTask(s,task.id,task.owner,'Performed work','Completed'),true);
  }
  assert.equal(days.due,30);
  assert.equal(runs.due,100);
  assert.equal(once.closed,true);
  assert.equal(recordTask(s,once.id,once.owner,'Again','Completed'),false);
  s.unit=runs.unit;
  assert.equal(logRows(s,false).length,1);
  assert.equal(logRows(s,false)[0].task.id,runs.id);
});

test('a blocked check leaves the schedule and service log untouched until it is resolved', () => {
  const s=initFloor(), task=s.work.find(t=>t.id===s.activeCheck);
  const count=logRows(s,false).length;
  const initial=task.due;
  assert.equal(recordTask(s,task.id,'Sam','Unavailable','Blocked'),false);
  assert.equal(recordTask(s,task.id,s.patrolBy,'  ','Blocked'),false);
  assert.equal(recordTask(s,task.id,s.patrolBy,'Unavailable','Blocked'),true);
  assert.equal(task.due,initial);
  assert.equal(logRows(s,false).length,count);
  assert.equal(logRows(s,true)[0].notes,'Unavailable');
  s.hideDone=true;
  assert.ok(activeChecks(s).includes(task));
  assert.ok(recordTask(s,task.id,s.patrolBy,'Verified','Completed'));
  assert.ok(!activeChecks(s).includes(task));
  assert.equal(task.due,task.every);
  assert.equal(logRows(s,false).length,count+1);
  assert.equal(recordTask(s,task.id,s.patrolBy,'Again','Completed'),false);
});

test('new schedules are local and reject invalid recurring intervals', () => {
  const s=initFloor(), input={unit:'Station E',task:'Inspect',kind:'Runs',every:'0',due:'0',owner:'Jo',instruction:''};
  assert.equal(addTask(s,input),false);
  assert.ok(addTask(s,{...input,every:'27'}));
  assert.equal(s.work.at(-1).cycles,true);
  assert.equal(s.work.at(-1).every,27);
  assert.equal(s.work.length,initFloor().work.length+1);
  assert.ok(addTask(s,{...input,kind:'One time',every:undefined}));
  assert.equal(s.work.at(-1).every,0);
});

import test from "node:test";
import assert from "node:assert/strict";
import {asCsv,esc,wafers} from "../dist/lab/core.mjs";
import {chips,cohorts,positions,inspect,totals,picks,verify} from "../dist/lab/model.mjs";
import {initReview,renderReview} from "../dist/lab/review.mjs";
import {initFloor,previewHandoff,toggleFlag,simulateSend} from "../dist/lab/floor.mjs";

test("same wafer and coordinates survive drill-down and reconstruction",()=>{
  assert.equal(new Set(wafers.map(w=>w.id)).size,72);
  for (const w of wafers) {
    const list=chips.get(w.id);
    assert.equal(list.length,positions.length);
    assert.deepEqual(inspect(w),list);
    assert.equal(new Set(list.map(p=>p.id)).size,list.length);
    for (const c of list) {
      assert.equal(c.status==="Both", c.incoming && c.after);
      assert.equal(c.status==="New", !c.incoming && c.after);
    }
  }
});

test("day, work order and Pareto totals reconcile without counting pending wafers",()=>{
  const full=totals(wafers);
  for (const k of ["order","tool","date","family"]) {
    const parts=[...new Set(wafers.map(w=>w[k]))].map(v=>totals(wafers.filter(w=>w[k]===v)));
    for(const field of ["good","tested"]) assert.equal(parts.reduce((n,p)=>n+p[field],0),full[field]);
  }
  assert.equal(full.good+Object.values(full.bins).reduce((a,b)=>a+b,0),full.tested);
  assert.equal(totals(wafers.slice(60)).rate,null);
  const incident=totals(wafers.filter(w=>w.date==="2026-04-09"));
  assert.ok(incident.rate<full.rate && incident.bins.Surface>incident.bins.Contact);
});

test("qualification is not inferred from release and missing pairs do not pass",()=>{
  assert.ok(cohorts.some(w=>w.status==="Pending" && w.release==="Released"));
  assert.ok(cohorts.some(w=>w.status==="Pass" && w.release==="Open"));
  for(const w of cohorts){
    assert.equal(w.pairs.filter(p=>p.end!==null).length,w.eligible);
    assert.equal(w.pairs.filter(p=>p.end!==null && p.end/p.start<=1.10).length,w.passed);
    assert.equal(w.status==="Pending",w.eligible===0);
  }
});

test("a pick requires wafer, order, chip and registration; last check becomes stale on edit",()=>{
  const w=wafers[30], [a,b]=picks(w);
  assert.equal(verify(w,w.order,a.id,a.serial),"Match");
  assert.notEqual(verify(w,"other",a.id,a.serial),"Match");
  assert.notEqual(verify(w,w.order,a.id,b.serial),"Match");
  assert.notEqual(verify(wafers[31],w.order,a.id,a.serial),"Match");
  assert.deepEqual(picks(wafers[60]),[]);
  const form={}, status={}, state=initReview();
  state.pick.last={order:w.order,chip:a.id,serial:a.serial,verdict:"Match"};
  const host={querySelector:q=>q==="form"?form:status,querySelectorAll:()=>[]};
  renderReview(host,"pick",state,{});
  form.oninput();
  assert.equal(state.pick.last,null);
  assert.match(status.textContent,/Record changed/);
});

test("linked inspection selects real evidence and does not label absent tests as successes",()=>{
  const s=initReview(), host={querySelector:()=>({}),querySelectorAll:()=>[]};
  renderReview(host,"maps",s,{waferId:"WF-034"});
  assert.match(host.innerHTML,/Scan: Both/);
  assert.match(host.innerHTML,/Test: Surface/);
  renderReview(host,"maps",s,{waferId:"WF-061"});
  s.maps.layer="Test";
  renderReview(host,"maps",s,{});
  assert.match(host.innerHTML,/Not tested/);
  assert.doesNotMatch(host.innerHTML,/0 failed/);
});

test("flagging new work invalidates an unsent current-shift preview",()=>{
  const state=initFloor();
  state.preview=previewHandoff(state);
  toggleFlag(state,"WF-061");
  assert.equal(state.preview,null);
  assert.equal(simulateSend(state),false);
  state.preview=previewHandoff(state);
  assert.equal(state.preview.flags[0].id,"WF-061");
  assert.ok(simulateSend(state));
});

test("protect notes and preserve numeric CSV cells",()=>{
  assert.equal(esc("<test> &"),"&lt;test&gt; &amp;");
  assert.equal(asCsv([['=1',-3,'a"b']]), `"'=1","-3","a""b"`);
});

test("yield trend labels the low point and leaves untested days blank",()=>{
  const state=initReview(), host={querySelector:()=>({})};
  renderReview(host,"yield",state,{});
  assert.match(host.innerHTML,/Lowest: Apr 9 · 87.6%/);
  assert.match(host.innerHTML,/2026-04-09, yield 87.6%, \d+ of \d+ passed/);
  assert.match(host.innerHTML,/aria-label="2026-04-18, no tests" disabled/);
  assert.equal(host.innerHTML.match(/<circle /g).length,15);
  state.yield.lot=wafers.at(-1).lot;
  renderReview(host,"yield",state,{});
  assert.match(host.innerHTML,/No tested chips/);
  assert.doesNotMatch(host.innerHTML,/NaN|<circle /);
});

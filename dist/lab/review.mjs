import {esc, csv, wafers} from "./core.mjs";
import {chips, totals, picks, verify, cohorts} from "./model.mjs";

const fmt = x => x.toLocaleString("en-US");
const pct = v => v === null ? "—" : (100*v).toFixed(1)+"%";
const find = id => wafers.find(w=>w.id === id);
const unique = key => [...new Set(wafers.map(w=>w[key]))];
const options = (values, current) => values.map(value =>
  `<option${value === current ? " selected" : ""}>${esc(value)}</option>`).join("");
function select(key, title, choices, value) {
  return `<label>${title}<select data-filter="${key}">${options(choices,value)}</select></label>`;
}
const metric = (title, value, sub="") => `<div><span>${title}</span><strong>${value}</strong><small>${sub}</small></div>`;
const outcome = (w, page="maps") => `<button class="text-button" data-dest="${page}" data-wafer="${w.id}">${w.id}</button>`;
const bodyRow = cells => `<tr>${cells.map(c=>`<td>${c}</td>`).join("")}</tr>`;

export function initReview() {
  return {
    yield: {family:"All", tool:"All", order:"All", lot:"All", day:"All", bin:"All"},
    maps: {id:"WF-031", coord:"C065", layer:"After", marks:"All"},
    qualification: {family:"All", tool:"All", status:"All", release:"All", id:"WF-001", page:0},
    pick: {id:"WF-031", history:[], last:null}
  };
}

function filters(s) {
  return [["family","Family"],["order","Work order"],["tool","Equipment"],["lot","Lot"]]
    .filter(([k])=>k in s).map(([k,title])=>select(k,title,["All",...unique(k)],s[k])).join("");
}
function matches(w,s) {
  return ["family","order","tool","lot","status","release"]
    .every(k=>!s[k] || s[k] === "All" || w[k] === s[k]);
}
const allBins = ["Surface","Electrical","Contact"];
export function yieldView(root,s,ctx) {
  const group = wafers.filter(w=>matches(w,s));
  const rows = group.filter(w => s.day==="All" || s.day===w.date);
  const report = totals(rows);
  const sorted = rows.map(w=>({...w,...totals([w])})).filter(w=>s.bin==="All" || w.bins[s.bin])
    .sort((a,b)=>s.bin==="All" ? (a.rate??2)-(b.rate??2) : b.bins[s.bin]-a.bins[s.bin]);
  const daily = unique("date").map(date=>({date,...totals(group.filter(w=>w.date===date))}));
  const measured = daily.filter(d=>d.tested);
  const low = measured.slice().sort((a,b)=>a.rate-b.rate)[0];
  const floor = Math.min(80, Math.floor(10*(low?.rate ?? 1))*10);
  const pointY = d => 6 + (1-d.rate)*10000/(100-floor);
  function trend(d,i) {
    // Split line segments at the button boundaries. Never bridge a gap in testing.
    const segment = (neighbor,x) => neighbor?.tested ?
      `<line x1="10" x2="${x}" y1="${pointY(d)}" y2="${(pointY(d)+pointY(neighbor))/2}"/>` : "";
    const label = d.tested ? `${d.date}, yield ${pct(d.rate)}, ${d.good} of ${d.tested} passed` : `${d.date}, no tests`;
    return `<button class="day${d===low?" low":""}" data-day="${d.date}" aria-pressed="${s.day===d.date}"
      title="${label}" aria-label="${label}" ${d.tested?"":"disabled"}>
      <svg viewBox="0 0 20 112" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 6H20 M0 56H20 M0 106H20"/>
        ${d.tested ? `${segment(daily[i-1],0)}${segment(daily[i+1],20)}
          <circle cx="10" cy="${pointY(d)}" r="${d===low ? 5 : 3.6}"/>` : ""}
      </svg>${i+1}</button>`;
  }
  const loss = report.tested-report.good;
  let cumulative = 0;
  root.innerHTML = `
  <div class="panel row">${filters(s)}<button data-clear>Clear filters</button>
  <button data-export class="push" ${!sorted.length?"disabled":""}>Export wafers</button></div>
  <div class="review-metrics">
    ${metric("Chip yield",pct(report.rate),fmt(report.good)+" / "+fmt(report.tested)+" tested")}
    ${metric("Failed tests",fmt(loss),"Across all categories")}
    ${metric("Wafers",rows.length,rows.filter(w=>!totals([w]).tested).length+" awaiting tests")}
    ${metric("Scope",s.day==="All"?"All dates":"Apr "+Number(s.day.slice(-2)),"April 2026")}
  </div>
  <div class="review-pair">
    <section class="panel"><h2>Daily yield</h2>
    <p class="muted">Select a day to investigate. Blank days have no tests in scope.</p>
    <div class="day-chart"><div class="yield-axis"><span>100%</span><span>${(100+floor)/2}%</span><span>${floor}%</span></div>${daily.map(trend).join("")}</div>
    <div class="row"><span class="muted">${low ? `Lowest: Apr ${Number(low.date.slice(-2))} · ${pct(low.rate)}` : "No tested chips"}</span><button data-day="All" class="push" ${s.day==="All"?"disabled":""}>All dates</button></div></section>
    <section class="panel"><h2>Failure Pareto</h2><p class="muted">Select a category to rank the affected wafers.</p>
    <div class="pareto">${allBins.slice().sort((a,b)=>report.bins[b]-report.bins[a]).map(bin=>{
      const n=report.bins[bin]; cumulative+=n;
      return `<button data-bin="${bin}" aria-pressed="${s.bin===bin}" ${!n?"disabled":""}>${bin}
      <progress aria-hidden="true" max="${loss||1}" value="${n}"></progress><b>${n}</b><span>${pct(loss?cumulative/loss:null)}</span></button>`;
    }).join("")}</div><div class="row"><button data-bin="All" ${s.bin==="All"?"disabled":""}>All categories</button><span class="muted push">Cumulative %</span></div></section>
  </div>
  <section class="panel"><h2>${s.bin==="All"?"Wafer detail":s.bin+" failures"} · ${sorted.length} wafers</h2>
    <p class="muted">Open a wafer to compare inspections at chip level. Yield excludes untested positions.</p>
    <div class="scroll limit-list"><table><thead><tr><th>Wafer</th><th>Order</th><th>Lot</th><th>Tool</th><th>Date</th><th>Yield</th><th>Passed / tested</th><th>${s.bin==="All"?"Failed":s.bin}</th></tr></thead>
    <tbody>${sorted.map(w=>bodyRow([outcome(w),w.order,w.lot,w.tool,w.date,pct(w.rate),w.good+" / "+w.tested,s.bin==="All"?w.tested-w.good:w.bins[s.bin]])).join("")}</tbody></table></div>
    ${sorted.length?"":"<p>No matching wafers. Clear filters or change the date.</p>"}</section>`;
  root.querySelector("[data-export]").onclick=()=>csv("wafer-yield.csv",[
    ["Wafer","Order","Lot","Tool","Date","Passed","Tested",...allBins],
    ...sorted.map(w=>[w.id,w.order,w.lot,w.tool,w.date,w.good,w.tested,...allBins.map(k=>w.bins[k])])
  ]);
}

function mapCard(label, chipsOnWafer, s, layer) {
  const dots = chipsOnWafer.map(chip=>{
    const isSelected = chip.id === s.coord;
    const match = s.marks==="All" || chip.status===s.marks;
    const hit = layer==="Test" ? chip.result!=="Pass" : layer==="Incoming" ? chip.incoming : chip.after;
    const color = !match?"#1d3d58":layer==="Test"&&!chip.tested?"#627991":
      hit ? layer==="Test"?"#ff8b72":chip.status==="New"?"#ffb343":"#61e4cf" : "#2877ae";
    return `<rect data-chip="${chip.id}" x="${132+chip.x*14}" y="${132-chip.y*14}" width="12" height="12" rx="2"
      fill="${color}" stroke="${isSelected?"white":"none"}" stroke-width="2">
      <title>${chip.id} · (${chip.x}, ${chip.y}) · ${chip.status} · ${chip.result}</title></rect>`;
  }).join("");
  const c=chipsOnWafer.find(chip=>chip.id===s.coord);
  const total=chipsOnWafer.filter(chip=>layer==="Test" ? chip.tested && chip.result!=="Pass" : layer==="Incoming" ? chip.incoming : chip.after).length;
  const tested=chipsOnWafer.filter(chip=>chip.tested).length;
  const tally=layer==="Test"?(tested?total+" / "+tested+" failed":"Not tested"):total+" marks";
  return `<div class="wafer-plot"><div class="row"><strong>${label}</strong><span class="push">${tally}</span></div>
    <svg viewBox="0 0 276 276" aria-label="${label} for ${s.id}. Use the chip selector for keyboard access." role="img">
      <circle cx="138" cy="138" r="134" fill="#0b2945" stroke="#89bdee" stroke-width="1.3"/>
      ${dots}
      <circle cx="${138+c.x*14}" cy="${138-c.y*14}" r="11" stroke="#fff" stroke-width="2" fill="none" pointer-events="none"/>
      <path d="M131 272l7-7 7 7" fill="none" stroke="#d9ecff" stroke-width="2"/>
    </svg></div>`;
}

function mapsView(root,s,ctx) {
  const w=find(s.id), list=chips.get(s.id), c=list.find(p=>p.id===s.coord);
  const marks=["New","Both","Incoming only"];
  const tested=totals([w]);
  const note={
    "Both":"The incoming scan already showed this mark. Check upstream history before attributing it to this step.",
    "New":"Only the second scan shows this mark. Verify inspection coverage and compare neighboring sites before assigning a cause.",
    "Incoming only":"Only the first scan shows a mark. Compare scan coverage before assuming it disappeared.",
    "Clear":"Neither scan shows a mark at this position. Electrical tests can still detect a failure."
  };
  root.innerHTML=`<section class="panel row">
    ${select("id","Wafer",wafers.map(w=>w.id),s.id)}
    ${select("layer","Right map",["After","Test"],s.layer)}
    ${select("marks","Highlight",["All",...marks],s.marks)}
    ${select("coord","Chip",list.map(c=>c.id),s.coord)}
    <button data-export class="push">Export chips</button>
    </section>
    <div class="map-frame"><div class="row"><strong>${w.order} · ${w.lot} · ${w.id}</strong><span class="push">${w.tool} · ${w.date}</span></div>
      <div class="map-pair">${mapCard("Incoming",list,s,"Incoming")}${mapCard(s.layer==="Test"?"Electrical test":"After processing",list,s,s.layer)}</div>
      <div class="row legend"><span>Incoming mark</span><span>New mark</span><span>No mark / pass</span>${s.layer==="Test"?"<span>Failed test</span><span>Not tested</span>":""}</div>
    </div>
    <div class="review-pair">
      <section class="panel stack"><h2>${c.id} · (${c.x}, ${c.y})</h2>
      <p><b>Scan: ${c.status}</b> · Test: ${c.result}</p><p>${note[c.status]}</p>
      <div class="row"><button data-next="Both">Find shared mark</button><button data-next="New">Find new mark</button></div></section>
      <section class="panel stack"><h2>Wafer evidence</h2>
      <p>${marks.map(m=>m+": "+list.filter(x=>x.status===m).length).join(" · ")}</p>
      <p>${tested.tested?`Chip yield: <b>${pct(tested.rate)}</b> · ${tested.good} of ${tested.tested} tested`:"No chip tests yet"}</p>
      <div class="row"><button data-dest="qualification" data-wafer="${w.id}">View qualification</button>
        <button data-dest="pick" data-wafer="${w.id}">Check pick list</button></div></section>
    </div>`;
  for (const b of root.querySelectorAll("[data-next]")) {
    const kind=b.dataset.next;
    b.disabled=!list.some(p=>p.status===kind);
    b.onclick=()=>{
      const i=list.indexOf(c);
      s.coord=list.slice(i+1).concat(list.slice(0,i+1)).find(p=>p.status===kind).id;
      s.marks="All"; s.layer="After"; ctx.refresh();
    };
  }
  root.querySelector("[data-export]").onclick=()=>csv(s.id+"-inspection.csv",[
    ["Wafer","Chip","X","Y","Incoming","After","Status","Test"],
    ...list.map(c=>[w.id,c.id,c.x,c.y,c.incoming,c.after,c.status,c.result])
  ]);
}

function qualificationView(root,s,ctx) {
  const rows=cohorts.filter(w=>matches(w,s));
  const tested=rows.filter(w=>w.eligible);
  const pass=tested.filter(w=>w.status==="Pass").length;
  const released=rows.filter(w=>w.release==="Released");
  const eligible=tested.reduce((n,w)=>n+w.eligible,0);
  const good=tested.reduce((n,w)=>n+w.passed,0);
  const focus=rows.find(w=>w.id===s.id) || rows[0];
  const size=8;
  const pages=Math.max(1,Math.ceil(rows.length/size));
  const shown=rows.slice(size*s.page,size*(s.page+1));
  root.innerHTML=`<div class="panel row">${filters(s)}
    ${select("status","Screen",["All","Pass","Review","Pending"],s.status)}
    ${select("release","Disposition",["All","Released","Open"],s.release)}
    <button data-clear>Clear filters</button>
    <button class="push" data-export ${rows.length?"":"disabled"}>Export pairs</button></div>
    <div class="review-metrics">
    ${metric("Wafer screen",tested.length?pct(pass/tested.length):"—",pass+" / "+tested.length+" evaluated")}
    ${metric("Device screen",eligible?pct(good/eligible):"—",good+" / "+eligible+" pairs")}
    ${metric("Pending",rows.length-tested.length,rows.length+" selected wafers")}
    ${metric("Released",released.length,released.filter(w=>!w.eligible).length+" without tests")}
    </div>
    <div class="panel">
      <h2>Screening and release records</h2><p class="muted">This fictional screen flags device ratios above 1.10. A wafer with a flagged pair needs review. Missing endpoints are not counted. A separate release record never changes a measurement.</p>
      ${!rows.length?"<p>No matching wafers. Try clearing filters.</p>":`
      <div class="scroll"><table><thead><tr><th>Wafer</th><th>Family</th><th>Tool</th><th>Passing pairs</th><th>Screen</th><th>Disposition</th></tr></thead><tbody>
      ${shown.map(w=>bodyRow([`<button data-detail="${w.id}" aria-pressed="${w.id===focus.id}">${w.id}</button>`,w.family,w.tool,w.eligible?w.passed+" / "+w.eligible:"—",w.status,w.release])).join("")}
      </tbody></table></div><div class="row pages"><button data-page="-1" ${!s.page?"disabled":""}>Previous</button>
      <span>Page ${s.page+1} of ${pages}</span><button data-page="1" ${s.page+1===pages?"disabled":""}>Next</button></div>`}
    </div>
    ${focus?`<section class="panel stack">
      <div class="row"><h2>Paired readings · ${focus.id}</h2><button data-dest="maps" data-wafer="${focus.id}" class="push">Compare scans</button></div>
      <p>${!focus.eligible?focus.release==="Released"?"Release recorded without test evidence. Check the approval history before counting this wafer.":"Results are still pending.":focus.status==="Review"?"Inspect flagged pairs before drawing conclusions about the full wafer.":"All available pairs meet the illustrative screen."}</p>
      <div class="scroll"><table><thead><tr><th>Device</th><th>Before</th><th>After</th><th>Ratio</th><th>Outcome</th></tr></thead>
      <tbody>${focus.pairs.map(p=>bodyRow([p.device,p.start,p.end??"—",p.ratio?.toFixed(4)??"—",p.status])).join("")}</tbody></table></div>
    </section>`:""}`;
  for (const b of root.querySelectorAll("[data-page]")) b.onclick=()=>{
    s.page+=Number(b.dataset.page); s.id=rows[s.page*size].id; ctx.refresh();
  };
  for (const b of root.querySelectorAll("[data-detail]")) b.onclick=()=>{
    s.id=b.dataset.detail; ctx.refresh();
    root.ownerDocument.querySelector("#workspace [data-detail][aria-pressed=true]")?.focus({preventScroll:true});
    root.ownerDocument.querySelector("#workspace .review section")?.scrollIntoView({block:"nearest"});
  };
  root.querySelector("[data-export]").onclick=()=>csv("paired-results.csv",[
    ["Wafer","Disposition","Screen","Device","Before","After","Ratio","Result"],
    ...rows.flatMap(w=>w.pairs.map(p=>[w.id,w.release,w.status,p.device,p.start,p.end,p.ratio,p.status]))
  ]);
}

function pickView(root,s,ctx) {
  const w=find(s.id), list=picks(w);
  const sample=list[0];
  root.innerHTML=`<div class="panel row">${select("id","Choose wafer",unique("id"),s.id)}
    <p>${w.lot} · ${w.order}</p><button class="push" data-dest="maps" data-wafer="${w.id}">Compare scans</button></div>
  <div class="review-pair">
    <section class="panel stack"><h2>Verify the material</h2>
    ${!sample?"<p>No picks: this wafer is awaiting testing.</p>":`
      <form class="stack">
        ${select("checkOrder","Work order",unique("order"),s.last?.order??w.order)}
        <div class="row"><label>Chip ID<input name="chip" value="${esc(s.last?.chip??sample.id)}" required maxlength="12"></label>
        <label>Registration<input name="serial" value="${esc(s.last?.serial??list[1].serial)}" required maxlength="14"></label></div>
        <button class="primary">Verify pick</button>
      </form>
      <div class="notice" role="status">${s.last ? `<strong>${s.last.verdict}</strong> ${s.last.verdict==="Match"?"Records agree. Verify the physical label before testing.":"Hold for review. Compare the order, chip and serial."}`:"The sample contains a mismatched serial. Verify it, then select a pick from the register to try a match."}</div>`}
    </section>
    <section class="panel"><h2>Pick register · ${s.id}</h2>
      <div class="scroll"><table><thead><tr><th>Chip</th><th>Location</th><th>Serial</th></tr></thead><tbody>
        ${list.map(p=>bodyRow([`<button data-fill="${p.id}" class="text-button">${p.id}</button>`,p.x+", "+p.y,p.serial])).join("")}
      </tbody></table></div>
    </section>
  </div>
  <section class="panel"><div class="row"><h2>Checks this session · ${s.history.length}</h2>
  <button data-export class="push" ${s.history.length?"":"disabled"}>Export history</button></div>
  <div class="scroll"><table><thead><tr><th>Wafer</th><th>Order</th><th>Chip</th><th>Serial</th><th>Result</th></tr></thead>
  <tbody>${s.history.slice(0,10).map(r=>bodyRow([r.id,r.order,esc(r.chip),esc(r.serial),r.verdict])).join("")}</tbody></table></div></section>`;
  const form=root.querySelector("form");
  function invalidateCheck(){
    s.last=null;
    root.querySelector("[role=status]").textContent="Record changed. Verify this combination.";
  }
  if(form) {
    form.oninput=invalidateCheck;
    form.onchange=invalidateCheck;
  }
  if(form) form.onsubmit=e=>{
    e.preventDefault();
    const order=form.querySelector("select").value;
    const chip=form.elements.chip.value.trim().toUpperCase();
    const serial=form.elements.serial.value.trim().toUpperCase();
    s.last={id:w.id,order,chip,serial,verdict:verify(w,order,chip,serial)};
    s.history.unshift(s.last);
    ctx.refresh();
  };
  for(const b of root.querySelectorAll("[data-fill]")) b.onclick=()=>{
    const p=list.find(p=>p.id===b.dataset.fill);
    invalidateCheck();
    form.elements.chip.value=p.id; form.elements.serial.value=p.serial;
    form.querySelector("select").value=w.order;
    root.querySelector("[role=status]").textContent="Register entry loaded. Verify to check this combination.";
    form.querySelector("button").focus();
  };
  root.querySelector("[data-export]").onclick=()=>csv("pick-history.csv",[
    ["Wafer","Order","Chip","Serial","Result"],...s.history.map(r=>[r.id,r.order,r.chip,r.serial,r.verdict])
  ]);
}
const views={yield:yieldView,qualification:qualificationView,maps:mapsView,pick:pickView};
export function renderReview(root,page,state,ctx) {
  root.className="review stack";
  if(ctx.waferId && find(ctx.waferId) && page!=="yield") {
    const w=find(ctx.waferId);
    if(page!=="pick") state[page]=initReview()[page];
    state[page].id=w.id;
    if(page==="qualification") state[page].page=Math.floor(w.index/8);
    if(page==="maps") {
      const list=chips.get(w.id);
      const isExample=p=>p.status==="Both" && p.result==="Surface";
      state.maps.coord=(list.find(p=>p.id==="C065" && isExample(p)) || list.find(isExample)
        || list.find(p=>p.after) || list[0]).id;
    }
    if(page==="pick") state[page].last=null;
  }
  const s=state[page];
  views[page](root,s,ctx);
  root.onchange=e=>{
    const key=e.target.dataset.filter;
    if(!key || !(key in s)) return;
    s[key]=e.target.value;
    if(page==="pick") s.last=null;
    if(page==="qualification") {s.page=0;s.id=null;}
    if(page==="yield") {s.day="All";s.bin="All";}
    ctx.refresh();
  };
  root.onclick=e=>{
    const el=e.target.closest("button,[data-chip]");
    if (!el) return;
    const d=el.dataset;
    if(d.dest) return ctx.go(d.dest,d.wafer);
    if(d.chip) s.coord=d.chip;
    else if(d.day){s.day=d.day; s.bin="All";}
    else if(d.bin) s.bin=d.bin;
    else if(el.hasAttribute("data-clear")) state[page]=initReview()[page];
    else return;
    ctx.refresh();
  };
}

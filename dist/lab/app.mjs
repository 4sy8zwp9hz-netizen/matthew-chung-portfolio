import {initReview, renderReview} from "./review.mjs";
import {initAnalytics, renderAnalytics} from "./analytics.mjs";
import {initFloor, renderFloor} from "./floor.mjs";
import {initFulfillment, renderFulfillment} from "./fulfillment.mjs";

const groups = {
  quality: "Quality investigations",
  process: "Process control",
  lean: "Lean manufacturing"
};
const routes = {
  yield: ["quality","Yield review","Select April 9, choose Surface in the failure chart and open the top wafer. Were those marks there before processing?",renderReview],
  maps: ["quality","Wafer inspection","Select a chip on either scan. Compare the same position before and after processing, then check the test result.",renderReview],
  qualification: ["quality","Qualification","Find releases without a recorded test, then inspect individual device pairs.",renderReview],
  grating: ["process","Grating analytics","Choose “Test high target” to see why the evidence no longer supports a new setting.",renderAnalytics],
  spc: ["process","Process monitoring (SPC)","Review signals by severity. Trace a reading and compare process warnings with product requirements.",renderAnalytics],
  stats: ["process","Stat Tools","Compare equipment, then check whether the machines ran on the same dates.",renderAnalytics],
  requests: ["lean","Cleanroom requests","Start with “New request” or select an open ticket to record fulfillment or explain why it couldn’t be completed.",renderFulfillment],
  supplies: ["lean","Chemical replenishment","Prioritize an urgent request, move it through fulfillment and inspect its history.",renderFulfillment],
  maintenance: ["lean","Maintenance","Check what is due by date or usage. Record a service action and review the next due point.",renderFloor],
  patrol: ["lean","Process patrol","Review assigned checks and document exceptions without marking blocked work complete.",renderFloor],
  floor: ["lean","Production floor","Look for delays and see how priorities change as the simulated line moves.",renderFloor],
  handoff: ["lean","Shift handoff","Inspect work in progress, add your priorities and preview a shift report. Delivery is simulated.",renderFloor],
  pick: ["lean","Chip verification","Compare the physical label with the work order, pick list and serial registration before the next test.",renderReview]
};
const $ = id => document.getElementById(id);
const menu = $("routes");
const jump = $("jump");
for (const [key, label] of Object.entries(groups)) {
  const heading=document.createElement("strong");
  heading.textContent=label;
  menu.append(heading);
  const section=document.createElement("optgroup");
  section.label=label;
  for (const [id,[group,title]] of Object.entries(routes)) {
    if(group!==key) continue;
    const link=document.createElement("a");
    link.href="#"+id;
    link.textContent=title;
    menu.append(link);
    section.append(new Option(title,id));
  }
  jump.append(section);
}

function initial() {
  return new Map([[renderReview,initReview()], [renderAnalytics,initAnalytics()],
    [renderFloor,initFloor()], [renderFulfillment,initFulfillment()]]);
}

let stores=initial();
let controller, page, waferId, timer;
function notify(text) {
  clearTimeout(timer);
  $("toast").textContent=text;
  timer=setTimeout(()=>{ $("toast").textContent=""; },4400);
}
function go(next, wafer) {
  if (!Object.hasOwn(routes,next)) return;
  waferId=wafer;
  if(location.hash==="#"+next) navigate();
  else location.hash=next;
}
function refresh() {
  controller?.abort();
  controller=new AbortController();
  const active=document.activeElement;
  const host=$("view");
  const control=active && host.contains(active) ? active.getAttribute("data-filter") : null;
  const root=document.createElement("div");
  host.replaceChildren(root);
  const render=routes[page][3];
  const incoming=waferId;
  waferId=undefined;
  render(root,page,stores.get(render),{go,notify,refresh,waferId:incoming,signal:controller.signal});
  if(control) root.querySelector(`[data-filter="${CSS.escape(control)}"]`)?.focus({preventScroll:true});
}
function navigate() {
  const id=location.hash.slice(1);
  if(id==="workspace" && page) {
    $("workspace").focus();
    history.replaceState(null,"","#"+page);
    return;
  }
  page=Object.hasOwn(routes,id)?id:"yield";
  const [section,title,prompt]=routes[page];
  for (const a of menu.querySelectorAll("a")) {
    if(a.hash==="#"+page) a.setAttribute("aria-current","page");
    else a.removeAttribute("aria-current");
  }
  jump.value=page;
  $("group").textContent=groups[section];
  $("title").textContent=title;
  $("prompt").textContent=prompt;
  document.title=title+" | Manufacturing workspace";
  $("toast").textContent="";
  refresh();
  window.scrollTo(0,0);
  $("workspace").focus({preventScroll:true});
}
jump.onchange=()=>go(jump.value);
const dialog=$("confirm-reset");
$("reset").onclick=()=>dialog.showModal();
$("cancel").onclick=()=>dialog.close();
$("start-over").onclick=()=>{
  dialog.close();
  stores=initial();
  navigate();
  notify("Fictional starting data restored.");
};
window.addEventListener("hashchange",navigate);
navigate();

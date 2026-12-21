// Node-only browser simulation. Never sends data or contacts Supabase.
const fs=require("node:fs"),assert=require("node:assert/strict");
const app=fs.readFileSync("wsu-v2/app.js","utf8"),rules=fs.readFileSync("wsu-v2/rules.js","utf8");
const slice=(a,b)=>app.slice(app.indexOf(a),app.indexOf(b,app.indexOf(a)+a.length));
let role="admin",rev=2,saving=false,offline=false,changed=false,editNumber=0;
const account="fixture",document={documentElement:{dataset:{}},createElement:()=>el()};
let elements={},dialogs=[],commits=0,requests=[];
function el(){return {value:"",children:[],open:true,dataset:{},append(n){this.children.push(n)},querySelector(k){return this[k]??=el()},close(){this.open=false}}}
const $=k=>elements[k]??=el(),esc=x=>String(x).replaceAll("<","&lt;"),modal=(title,html)=>{let d=el();dialogs.push(d);d.title=title;d.html=html;return d};
const old={start:2027,events:[{id:"TR-01",date:"2027-07-20",title:"Trauma",presenter:"A"}],curriculum:{lectures:[{internalId:"1",id:"TR-01"}],blocks:[]}};
const active=structuredClone(old);Object.assign(active.events[0],{date:"2027-07-22",presenter:"B"});
const integrationBackup=()=>({schedule:structuredClone(active)}),savedDraft=old;
const attempt=fn=>fn(),editor=()=>{},validate=()=>{},navigate=()=>{},check=assert.ok;
const IdentityMigration={migrate:x=>x};
const temporaryCommit=s=>{assert.deepEqual(s,old);commits++};
const request=async route=>{requests.push(route);return route==="history"?[{rev:1,published:1,name:"Test",note:"<script>",summary:"Initial"}]:structuredClone(old)};
const code=[rules.slice(rules.indexOf("function draftDiff(")),slice("function reviewDraft(","function reviewUnsaved("),slice("function residentView(","function dirty("),slice("function historyPanel(","function roll(")].join("\n");
const tests=async()=>{
 publishedRev=null;status();assert.match($("statusLine").textContent,/No linked/);
 publishedRev=1;status();assert.match(scheduleStatus(),/Unpublished/);assert.equal($("publishAction").disabled,false);
 publishedRev=2;status();assert.equal(scheduleStatus(),"Saved and published");assert($("publishAction").disabled);
 changed=true;status();assert.equal(scheduleStatus(),"Unsaved changes");assert($("publishAction").disabled);
 role="editor";status();assert($("publishAction").hidden);assert(!$("saveAction").hidden);
 for(role of ["guest","viewer"]){status();assert($("saveAction").hidden&&$("historyAction").hidden&&$("publishAction").hidden)}
 role="admin";assert.equal(summarizeSave(old,active),"Events moved 1 · Presenter changes 1");
 storeDraft();assert.match(dialogs.at(-1).html,/optional/);assert.equal(requests.length,0);
 historyPanel();await Promise.resolve();
 const panel=dialogs.at(-1),row=panel.querySelector(".historyRows").children[0];
 assert.match(row.innerHTML,/Published/);assert(!row.innerHTML.includes("<script>"));
 const [preview,compare,restore]=row.children;
 await preview.onclick();assert.match(dialogs.at(-1).querySelector("ol").innerHTML,/Trauma/);
 await compare.onclick();assert.equal(dialogs.at(-1).children.length,0);assert.match(dialogs.at(-1).html,/2027-07-22/);
 await restore.onclick();assert.equal(commits,0);dialogs.at(-1).children[0].onclick();assert.equal(commits,1);
 assert.deepEqual(requests,["history","history/1","history/1","history/1"]);
 assert.equal(active.events[0].presenter,"B");
 console.log("Status, roles, save summary, note escaping, preview, compare and draft-only restore passed");
};
eval(code+"\n("+tests.toString()+")()");

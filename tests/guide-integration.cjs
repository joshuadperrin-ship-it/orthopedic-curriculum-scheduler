// Run with node tests/guide-integration.cjs from the repository root. No network or credentials.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(f,'utf8');
const html=read('index.html'),app=read('wsu-v2/app.js');
const between=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i,a);return s.slice(i,j)};
const line=a=>between(html,a,'\n');
for(const m of html.matchAll(/<script(?: [^>]*)?>([\s\S]*?)<\/script>/gi))new vm.Script(m[1]);
new vm.Script(app);
class Element {
 constructor(){this.children=[];this.style={};this.dataset={};this.value='';this.textContent=''}
 append(...items){for(const x of items){x.parent=this;this.children.push(x)}}
 remove(){this.parent.children=this.parent.children.filter(x=>x!==this)}
 replaceChildren(...items){this.children=items;this.textContent=''}
 setAttribute(k,v){this[k]=v}
 addEventListener(){} focus(){}
 after(){} before(){} prepend(...items){this.children.unshift(...items)} insertAdjacentHTML(){} classList={toggle(){}}
 querySelectorAll(){return []}
 get options(){return this.children}
}
const nodes={};
const document={documentElement:{dataset:{}},createElement:()=>new Element(),getElementById:id=>nodes[id]};
for(const id of html.matchAll(/id="([^"]+)"/g))nodes[id[1]]=new Element();
for(const id of ['planner','backMonth','nextMonth','undoDraft','annualButton','customCalendarButton'])nodes[id]=new Element();
const context=vm.createContext({document,assert,structuredClone,TextEncoder,console,Option:class{constructor(label,value){this.value=value}}});
const parts=[read('wsu-v2/seed.js'),read('wsu-v2/engine.js'),read('wsu-v2/rules.js'),line('function integrationChecks('),between(html,'function integrationAudit()','\n}\n').concat('}'),line('let data=null'),between(html,'const original=structuredClone(SEED)','function snapshot('),line('function library(s)'),line('const phase2Fields='),line('function phase2Merge('),line('const specialtyList='),line('function specialtyName('),line('function specialtyFor('),line('function validatePreferences('),between(html,'function atomicRenumber(','function applyBulk('),between(html,'function bulkPlan(','function validateRenumbering('),between(html,'const browseOpen=','const teachingDefaults='),between(html,'function matchesGuideSearch','function dashboard()'),between(app,'function residentView()','function status()'),between(app,'function findSession()','function drawMonth()'),between(app,'function drawMonth()','function moveSession(').replace('function drawMonth()', 'function renderForRole()'),app.slice(app.indexOf('/* Conference reader'))];
const tests=()=>{
 const m=IdentityMigration.migrate({curriculum:{lectures:original.lectures,blocks:original.blocks,archive:[]},schedule:{start:2027,events:original.template}});
 const orig=phase2Merge({...m.schedule,curriculum:m.curriculum}).s;
 const {s:ren,pairs}=atomicRenumber(orig,bulkPlan(orig),PAIRS);
 ren.curriculum.mandatoryPairs=structuredClone(pairs); // temporaryCommit persists the remapped pairs
 const count=()=>$('count-library').textContent;
 let previous;
 for(const state of [orig,ren]){
  const baseline=JSON.stringify(state);
  PAIRS.splice(0,PAIRS.length,...(state===orig?basePairs:pairs));
  const open=clearPlacements(state);
  const four=planReviews(open,1,'2027-10-15',28,4);
  assert.equal(four.curriculum.reviewBank.length,2);
  assert.equal(four.reviewPlans[1].dates.length,4);
  assert.equal(four.events.filter(e=>e.year===2&&e.format==='OR').length,6);
  const six=planReviews(four,1,'2027-10-15',28,6);
  assert.equal(six.curriculum.lectures.length,state.curriculum.lectures.length);
  validate(six);
  const pd=state.events.filter(e=>e.format==='PD');
  assert(pd.length);
  assert(open.events.filter(e=>e.kind===EDU).every(e=>e.format==='OR'||fixed(e)));
  for(const rebuild of [false,true]){
   const proposed=proposeSchedule(open,rebuild);
   assert.equal(validate(proposed).length,pd.length);
   assert(!proposed.events.some(e=>e.format==='PD'));
   assert.equal(JSON.stringify(state),baseline);
  }
  const checks=integrationChecks(state,PAIRS);
  assert(checks.every(x=>x[1]==='PASS'),JSON.stringify(checks));
  console.log(checks.length,'integration checks passed');
  SEED.lectures=state.curriculum.lectures;SEED.blocks=state.curriculum.blocks;
  data={state,...state.curriculum};
  validate(state,true);
  integrationAudit();assert(dialog.html.includes('188 of 218'));assert(dialog.html.includes('30 without guides'));
  const uids=makeICS(state,1).match(/^UID:.+$/gm).sort();
  assert.equal(uids.length,343);assert.equal(new Set(uids).size,uids.length);
  if(previous)assert.deepEqual(uids,previous);previous=uids;
  console.log(uids.length,'unique ICS UIDs');
  clearBrowse('library');assert.equal(count(),'218 of 218 records');
  clearBrowse('library');assert.equal(count(),'218 of 218 records');
  const search=q=>{$('query-library').value=q;specialtyViews();return count()};
  assert.equal(search('FIDELITY 24369076'),'1 of 218 records');
  findSession();let input=dialog.input,res=dialog.results,status=dialog.status;
  while(res.children.at(-1)?.textContent==='Show more')res.children.at(-1).onclick();
  assert.equal(res.children.length,state.events.filter(e=>e.kind!=='No conference').length);
  let clicks=0;
  for(const row of res.children){
   if(row.children.length!==2)continue;
   const event=state.events.find(e=>row.children[0].textContent.startsWith(e.date));
   const l=SEED.lectures.find(l=>l.internalId===event.conferenceInternalId);
   row.children[1].onclick();assert(dialog.title.startsWith(l.id+' — '));
   dialog.save.onclick();assert.equal(saved.name,l.id+'-guide.html');
   assert(saved.body.includes(esc(l.title)));
   if(l.id.includes('-PE-'))assert(dialog.html.includes('Exam maneuvers to practice')&&!dialog.html.includes('OITE'));
   clicks++
  }
  assert.equal(clicks,188);
  input.value='FIDELITY 24369076';input.oninput();assert.equal(res.children.length,1);
  res.children[0].children[0].onclick();assert.equal(selected.id,'SM-JC-01');
  input.value='unmatched-example-string';input.oninput();assert.equal(status.textContent,'No matching sessions');
  const allText=n=>[n.textContent,...n.children.flatMap(allText)];
  for(const access of ['viewer','guest','editor','admin']){
   role=access;const readOnly=residentView();
   assert.equal(readOnly,['viewer','guest'].includes(role))
   document.documentElement.dataset.access=readOnly?'read':'edit';
   clearBrowse('library');const buttons=allText($('spec-library'));
   assert.equal(buttons.includes('Edit'),!readOnly);
   assert.equal(buttons.includes('Teaching content'),false);
   assert(buttons.includes('Exam checklist'));
   assert.equal(allText($('spec-blocks')).includes('View conferences'),readOnly);
   month=state.events.find(e=>e.id==='SM-JC-01').date.slice(0,7);
   for(agendaMode of [true,false]){
    const grid=document.createElement(),bar=document.createElement();
    $('planner').querySelector=k=>k==='.bar'?bar:k==='.grid'?grid:document.createElement();
    renderForRole();
    const card=grid.children.flatMap(row=>row.children).find(n=>n.innerHTML?.includes('SM-JC-01'));
    assert(card);assert.equal(typeof card.parent.ondrop,readOnly?'undefined':'function');
    if(readOnly){assert.equal(card.draggable,false);dialog=null;card.onclick();assert(dialog.html.includes('guideDate'))}
    else{selected=null;card.onclick();assert.equal(selected.id,'SM-JC-01')}
   }
  }
  details('SM-JC-01');assert(dialog.html.includes('guideDate'));
  assert(!dialog.html.includes('data-jump="recommendedLiterature"'));
  assert(!dialog.html.includes('data-jump="oite"'));
  assert.equal(JSON.stringify(state),baseline);
  const l=SEED.lectures.find(x=>x.id==='SM-JC-01');
  l.recommendedLiterature='Instructor-specific reading';
  assert.equal(search('24369076'),'0 of 218 records');assert.equal(search('Instructor-specific'),'1 of 218 records');
  l.recommendedLiterature='';assert.equal(search('24369076'),'0 of 218 records');
  l.recommendedLiterature='Instructor-specific reading';findSession();dialog.input.value='Instructor-specific';dialog.input.oninput();assert.equal(dialog.results.children.length,1);
  console.log(state===orig?'Original IDs':'Renumbered IDs',clicks,'guide clicks and downloads passed');
 }
};
vm.runInContext([ ...parts, `
var agendaMode=false,changed=false,undoStack=[],reviewUnsaved=()=>{},role="admin",details,teachingContent,formats={},saved,dialog,selected,month;
function drawMonth(){} function sessionPanel(e){selected=e}
function download(name,body){saved={name,body}}
function modal(title,html){
 const input=document.createElement(),results=document.createElement(),save={},status={};
 return dialog={title,html,input,results,save,status,close(){},querySelector(k){return ({'input':input,'.results':results,'[role=status]':status,'[data-download-guide]':save})[k]||{querySelector(){return input}}}}
}`, '('+tests.toString()+')()'].join('\n'),context);

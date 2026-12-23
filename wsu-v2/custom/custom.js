(()=>{
"use strict";
const copy=structuredClone,iso=d=>d.toISOString().slice(0,10),plus=(d,n)=>iso(new Date(Date.parse(d)+86400000*n)),dow=d=>new Date(d).getUTCDay();
const names=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'], ordinal=d=>Math.ceil(+d.slice(8)/7);
const safe=x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
function check(ok,msg){if(!ok)throw Error(msg)}
function range(a,b){
 check(/^\d{4}-\d\d-\d\d$/.test(a)&&/^\d{4}-\d\d-\d\d$/.test(b)&&iso(new Date(a))===a&&iso(new Date(b))===b&&a>= '1900-01-01'&&b<'9999'&&a<=b&&Date.parse(b)-Date.parse(a)<=3652*86400000,'Choose a valid interval of up to ten years.');
 let rows=[];for(let d=a;d<=b;d=plus(d,1))rows.push(d);return rows
}
function holiday(d){
 let m=d.slice(5,7),w=dow(d),n=ordinal(d);
 return ['01-01','07-04','12-24','12-25','12-31'].includes(d.slice(5))||
 (w===1&&((m==='01'&&n===3)||(m==='05'&&plus(d,7).slice(5,7)==='06')||(m==='09'&&n===1)))||
 (m==='11'&&((w===4&&n===4)||(w===5&&ordinal(plus(d,-1))===4)))||
 (w===1&&['01-01','07-04','12-25'].includes(plus(d,-1).slice(5)))||
 (w===5&&['01-01','07-04','12-25'].includes(plus(d,1).slice(5)))
}
function build(o){
 let days=range(o.start,o.end),items={},blocked=new Set(),research=new Set()
 for(let line of o.blackouts.split('\n').map(s=>s.trim()).filter(Boolean)){
  let [a,b=a,...other]=line.split(/\s*(?:\.\.| to )\s*/)
  check(!other.length&&a>=o.start&&b<=o.end,'Blackout must be within the calendar.')
  for(let d of range(a,b))blocked.add(d)
 }
 check(Object.keys(o.times).length,'Select conference days.')
 for(let [a,b] of Object.values(o.times))check(a&&b&&a<b,'End time must follow start time.')
 for(let d of days){
  let w=dow(d),m=+d.slice(5,7),k=+d.slice(8),n=ordinal(d)
  if(!o.times[w])continue
  let title='',closed=blocked.has(d)?'Blackout':o.holidays&&holiday(d)?'Holiday':o.breaks&&((m===6&&k>=17)||(m===7&&k<=14)||(m===12&&k>=18))?'Academic break':''
  if(closed&&d.endsWith('07-14')&&w===3&&o.meetings&&closed==='Academic break')closed=''
  if(closed)title=closed
  else if(o.mondays&&w===1)title=n%2?'Fracture conference':'Specialty radiology'
  else if(o.meetings&&w===3&&ordinal(plus(d,1))===3&&k<=20)title='M&M'
  else if(o.meetings&&w===4&&n===3)title='Resident meeting'
  else if(o.department&&w===3&&n===5)title='Department meeting'
  else if(o.research&&[2,5,8,11].includes(m)&&w===3&&n>=2&&!research.has(d.slice(0,7))){title='Research meeting (tentative)';research.add(d.slice(0,7))}
  items[d]={title,closed:!!closed,anchor:!!title,id:crypto.randomUUID()}
 }
 for(let [d,x] of Object.entries(items)){
  if(x.title==='M&M'&&items[plus(d,1)]?.title!=='Resident meeting'||x.title==='Resident meeting'&&items[plus(d,-1)]?.title!=='M&M')x.title='Hold · meeting pair incomplete'
 }
 return {...o,items,archived:false}
}
function move(c,a,b){
 if(a===b)return
 for(let d of [a,b])check(c.items[d]&&!c.items[d].anchor&&!c.items[d].locked,'Protected, recurring or unavailable date.')
 ;[c.items[a],c.items[b]]=[c.items[b],c.items[a]]
}
function fill(c,titles){
 let free=Object.keys(c.items).sort().filter(d=>!c.items[d].title&&!c.items[d].locked)
 check(titles.length&&titles.length<=free.length,'Choose between 1 and '+free.length+' conferences.')
 let seen=new Set(Object.values(c.items).map(x=>x.title))
 titles.forEach(t=>{check(!seen.has(t),'Already scheduled — '+t);seen.add(t)})
 titles.forEach((t,i)=>c.items[free[i]].title=t)
}
function stamp(d,t){
 let dt=new Date(d+'T'+t+'Z'),fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
 let target=fmt.format(dt)
 let utc=new Date(dt.getTime()*2-Date.parse(target.replace(' ','T')+'Z'))
 check(fmt.format(utc)===d+' '+t,'Check daylight saving time on '+d)
 return utc.toISOString().replace(/[-:]/g,'').slice(0,15)+'Z'
}
function placeBlock(c,start,titles){
 const eligible=d=>{let i=c.items[d];return i&&!i.closed&&!i.anchor&&!i.locked&&!i.title};
 check(eligible(start),'Choose an open start date.');
 const dates=Object.keys(c.items).sort().filter(d=>d>=start&&eligible(d));
 check(titles.length&&dates.length>=titles.length,'Not enough open dates for this block.');
 const seen=new Set(Object.values(c.items).map(i=>i.title));
 titles.forEach(t=>{check(t&&!seen.has(t),'Duplicate conference: '+t);seen.add(t)});
 return titles.map((title,i)=>[dates[i],title])
}
function afternoon(c,d,title,start,end){
 check(c.items[d]&&!c.items[d].closed,'Unavailable date');
 check(title.trim()&&[start,end].every(t=>/^(1[2-9]|2[0-3]):[0-5][0-9]$/.test(t))&&start<end&&start>=c.times[dow(d)][1],'Choose non-overlapping afternoon times.');
 c.pm??={};c.pm[d]={title:title.trim(),start,end,id:c.pm[d]?.id||crypto.randomUUID()}
}
function rows(c){
 return Object.keys(c.items).sort().flatMap(d=>{
 let x=c.items[d],p=c.pm?.[d];let list=x.title&&!x.closed&&!x.title.startsWith('Hold ·')?[[d,...c.times[dow(d)],x.title,x.presenter||'',x.faculty||'']]:[];if(p&&!x.closed)list.push([d,p.start,p.end,p.title,'','']);return list
 })
}
const columns=['Date','Start ET','End ET','Conference','Presenter','Faculty']
function exportText(c,type){
 let r=rows(c)
 if(type==='csv')return '\uFEFF'+[columns,...r].map(row=>row.map(x=>'"'+String(x).replace(/^[\s]*[=+\-@]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n')
 if(type==='xml')return '<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Schedule"><Table>'+[columns,...r].map(row=>'<Row>'+row.map(x=>'<Cell><Data ss:Type="String">'+safe(x)+'</Data></Cell>').join('')+'</Row>').join('')+'</Table></Worksheet></Workbook>'
 let lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//WSU//Custom//EN'],esc=s=>s.replace(/([\\;,])/g,'\\$1').replace(/\r\n?|\n/g,'\\n')
 for(let [d,a,b,t,p,f] of r)lines.push('BEGIN:VEVENT','UID:'+(a===c.pm?.[d]?.start?c.pm[d].id:c.items[d].id)+'@wsu-custom','DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z','DTSTART:'+stamp(d,a),'DTEND:'+stamp(d,b),'SUMMARY:'+esc(t),'DESCRIPTION:'+esc([p,f].filter(Boolean).join(' / ')),'END:VEVENT')
 return [...lines,'END:VCALENDAR',''].map(line=>{let s='',n=0;for(let ch of line){let k=new TextEncoder().encode(ch).length;if(n+k>75){s+='\r\n ';n=1}s+=ch;n+=k}return s}).join('\r\n')
}
if(typeof document==='undefined'){module.exports={placeBlock,afternoon,build,move,fill,rows,exportText,range};return}


const preview=!!window.customPreview,local=preview||offline,storage='wsu-custom-v1'
async function request(op,cid=null,expected=0,doc=null){
 if(local){
  let list=JSON.parse(localStorage.getItem(storage)||'[]')
  if(op==='list')return list
  let v=list.find(x=>x.id===cid)
  check((v?.rev||0)===expected,'Newer version found. Back up and reload.')
  list=list.filter(x=>x.id!==cid)
  if(op==='save')list.unshift({id:cid,rev:expected+1,doc})
  localStorage.setItem(storage,JSON.stringify(list))
  return {rev:expected+1}
 }
 stageCheck()
 let token=sessionStorage.getItem(authKey);check(token,'Sign in first.')
 let res=await fetch(stage.url+'/rest/v1/rpc/wsu_custom',{method:'POST',redirect:'error',headers:{apikey:stage.key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({op,cid,expected,doc})})
 let v=await res.json();check(res.ok,v?.message||'Save failed');return v
}
const shell=document.createElement('dialog')
const host=document.createElement('div')
document.body.append(host)
host.attachShadow({mode:'open'}).append(shell)
shell.id='customWSU'
shell.innerHTML='<style>'+
'#customWSU{width:min(1140px,96vw);max-width:96vw;height:94vh;max-height:94vh;padding:0;border:0;border-radius:14px;background:#f5f7f4;color:#143e32;font:16px/1.45 system-ui}#customWSU::backdrop{background:#002f24aa}#customWSU *{box-sizing:border-box}#customWSU .top{background:#004831;color:white;padding:18px 4%;border-bottom:4px solid #d0ab60;display:flex;justify-content:space-between;align-items:center}#customWSU .body{padding:2% 4% 5%}#customWSU h2{margin:8px 0;color:#004831}#customWSU button,#customWSU input,#customWSU select,#customWSU textarea{display:inline-block;border:1px solid #b6ccc4;padding:9px;border-radius:7px;font:inherit;color:inherit;background:white;max-width:100%;width:auto;margin:0}#customWSU button{cursor:pointer;color:#005338;font-weight:600}#customWSU button:hover{border-color:#00784a;background:#e0f2e9}#customWSU .go{background:#006343;color:white}#customWSU button:disabled{opacity:.6;cursor:default}#customWSU .row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:10px 0}#customWSU .box{padding:16px;background:white;border:1px solid #dbe6df;border-radius:12px;margin:12px 0}#customWSU label{display:block;margin:8px 0}#customWSU .dates{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(205px,100%),1fr));gap:8px}@media(min-width:900px){#customWSU .dates{grid-template-columns:repeat(var(--count),minmax(0,1fr))}#customWSU .dates button{grid-column:var(--column)}}#customWSU .dates button{white-space:pre-line;overflow-wrap:anywhere;text-align:left;min-height:106px;font-weight:500}#customWSU .dates .busy{border-left:5px solid #006343}#customWSU .dates .anchor{background:#f9edd0}#customWSU .dates .blank{border-style:dashed}#customWSU .dates .off{background:#e0e4df}#customWSU small{display:block;color:#45665d}#customWSU .wide{width:100%}#customWSU .pick{max-height:43vh;overflow:auto}#customWSU [hidden]{display:none!important}#customWSU table{width:100%;font:inherit}#customWSU td{text-align:left;padding:6px;border-bottom:1px solid #ccc}</style><div class=top><strong>WRIGHT STATE &nbsp; / &nbsp; Custom calendars</strong><button id=leave>'+(preview?'Home':'Return to master')+'</button></div><div class=body></div>'
const root=shell.querySelector('.body'),q=id=>shell.querySelector('#'+id)
let current,c,undo=[],dirty=false,month='',catalog=[],drag=null,writing=false
const btn=(id,title,cls='')=>'<button type=button id="'+id+'" class="'+cls+'">'+safe(title)+'</button>'
function on(id,fn){q(id).onclick=()=>run(fn)}
async function run(fn){if(writing)return;try{await fn()}catch(e){alert(e.message)}}
async function write(...args){writing=true;root.inert=true;try{return await request(...args)}finally{root.inert=false;writing=false}}
function view(html){root.innerHTML=html;shell.scrollTop=0}
function leave(){return !dirty||confirm('Discard unsaved calendar changes?')}
window.addEventListener('beforeunload',e=>{if(dirty||writing){e.preventDefault();e.returnValue=true}})
on('leave',()=>{if(leave()){dirty=false;if(preview)return home();shell.close()}})
shell.oncancel=e=>{e.preventDefault();q('leave').click()}
function open(v){
 let x=v.doc
 check(x&&x.times&&x.items,'Invalid calendar')
 let valid=new Set(range(x.start,x.end))
 check(Object.keys(x.items).every(k=>valid.has(k)&&/^[a-f0-9-]{36}$/i.test(x.items[k].id)),'Invalid date or session ID')

 current=v;c=copy(v.doc);month=c.start.slice(0,7);undo=[];dirty=!v.rev;draw()
}
function create(doc){open({id:crypto.randomUUID(),rev:0,doc})}
async function home(){
 let list=await request('list')
 dirty=false
 view('<h2>My calendars</h2><p>'+(local?'Preview · Saved in this browser only. Download a backup before switching devices.':'Private to your account.')+' These calendars never publish to the master feed.</p><div class=row>'+btn('new','+ New calendar','go')+btn('spring','January – June 2027')+btn('import','Restore JSON backup')+'<input hidden type=file id=file accept=".json"></div><div id=cards></div>')
 on('new',()=>setup(false));on('spring',()=>setup(true))
 on('import',()=>q('file').click())
 q('file').onchange=()=>run(async()=>{
 let f=q('file').files[0];if(!f)return;check(f.size<1000000,'Backup too large')
 let v=JSON.parse(await f.text());check(v.format==='wsu-custom-1','Choose a custom calendar backup.')
 duplicate(v.doc)
 })
 for(let v of list.sort((a,b)=>Number(a.doc.archived)-Number(b.doc.archived))){
 let x=v.doc,card=document.createElement('div');card.className='box'
 card.innerHTML='<strong>'+safe(x.name)+'</strong> '+(x.archived?' · Archived':'')+'<small>'+safe(x.start)+' – '+safe(x.end)+' · Revision '+Number(v.rev)+'</small><div class=row></div>'
 function action(title,fn){let b=document.createElement('button');b.textContent=title;b.onclick=()=>run(fn);card.lastChild.append(b)}
 if(!x.archived)action('Open',()=>open(v))
 action('Duplicate',()=>duplicate(x))
 action(x.archived?'Unarchive':'Archive',async()=>{await write('save',v.id,v.rev,{...x,archived:!x.archived});await home()})
 if(x.archived)action('Delete',async()=>{if(confirm('1 of 2 · Delete '+x.name+' ('+x.start+' – '+x.end+')?')&&confirm('2 of 2 · Permanently delete '+x.name+'? This cannot be undone.')){await write('delete',v.id,v.rev);await home()}})
 q('cards').append(card)
 }
}
function duplicate(x){
 check(typeof x.name==='string'&&typeof x.blackouts==='string','Invalid backup')
 for(let [w,pair] of Object.entries(x.times))check(/^[0-6]$/.test(w)&&Array.isArray(pair)&&pair.length===2&&pair.every(s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s)),'Invalid times')
 let y=build(copy(x));delete y.pm;for(const [d,p] of Object.entries(x.pm||{}))afternoon(y,d,p.title,p.start,p.end);y.name=(x.name+' (copy)').slice(0,100)
 for(let [d,it] of Object.entries(x.items)){
 check(Object.hasOwn(y.items,d)&&typeof it.title==='string','Invalid session')
 for(let key of ['title','presenter','faculty','notes'])y.items[d][key]=String(it[key]??'')
 y.items[d].locked=!!it.locked
 }
 create(y)
}
function setup(spring){
 let today=iso(new Date())
 view('<h2>Create calendar</h2><div class=box><label>Name <input id=name maxlength=100 class=wide value="'+(spring?'Spring 2027':'')+'"></label><div class=row><label>From <input type=date id=start value="'+(spring?'2027-01-01':today)+'"></label><label>Through <input type=date id=end value="'+(spring?'2027-06-30':plus(today,27))+'"></label><select aria-label=Template id=template><option>Blank</option><option>Residency</option></select></div></div><div class=box><strong>Weekly schedule · Eastern time</strong>'+[1,2,3,4,5,6,0].map(w=>'<div class=row><label><input type=checkbox id=w'+w+' '+(w>=1&&w<=4?'checked':'')+'> '+names[w]+'</label><input aria-label="Start '+names[w]+'" type=time id=a'+w+' value="06:45"> to <input aria-label="End '+names[w]+'" type=time id=b'+w+' value="'+(w===3?'07:45':'07:30')+'"></div>').join('')+'</div><div class=box><strong>Residency rules</strong><div id=rules></div><label>Blackout dates or ranges, one per line<textarea class=wide id=blackouts placeholder="2027-03-01..2027-03-04"></textarea></label></div>'+btn('make','Create draft','go')+' '+btn('cancel','Cancel'))
 let rules={holidays:'Program holidays',breaks:'July, December and June breaks',mondays:'Fracture conference and specialty radiology',meetings:'M&M and third Thursday resident meeting',department:'Fifth Wednesday department meeting',research:'Tentative quarterly research meetings'}
 q('rules').innerHTML=Object.entries(rules).map(([k,v])=>'<label><input type=checkbox id="'+k+'"> '+v+'</label>').join('')
 q('template').onchange=()=>Object.keys(rules).forEach(k=>q(k).checked=!!q('template').selectedIndex)
 q('template').selectedIndex=0;q('template').onchange()
 on('cancel',home);on('make',()=>{
 let o={name:q('name').value.trim(),start:q('start').value,end:q('end').value,times:{},blackouts:q('blackouts').value}
 check(o.name,'Enter a calendar name.')
 names.forEach((_,i)=>{if(q('w'+i).checked)o.times[i]=[q('a'+i).value,q('b'+i).value]})
 for(let k in rules)o[k]=q(k).checked
 let x=build(o);check(Object.keys(x.items).length,'No selected weekdays in this interval.');create(x)
 })
}


function update(fn){
 let next=copy(c);fn(next);undo.push(c);if(undo.length>30)undo.shift();c=next;dirty=true;draw()
}
function download(type){
 let a=document.createElement('a'),s=type==='json'?JSON.stringify({format:'wsu-custom-1',doc:c}):exportText(c,type)
 a.href=URL.createObjectURL(new Blob([s],{type:({ics:'text/calendar',xml:'application/xml',csv:'text/csv',json:'application/json'})[type]}))
 a.download=c.name.replace(/[^\w-]+/g,'-')+'.'+type;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function draw(){
 let dates=Object.keys(c.items).sort(),remaining=dates.filter(d=>!c.items[d].title).length
 let months=[...new Set(dates.map(d=>d.slice(0,7)))]
 if(!months.includes(month))month=months[0]
 view('<div class=row>'+btn('back','‹ My calendars')+btn('save',local?'Save locally':'Save draft','go')+btn('rename','Rename')+btn('undo','Undo')+'<strong>'+(dirty?'Unsaved changes':'Saved · revision '+current.rev)+'</strong></div><h2>'+safe(c.name)+'</h2><small>'+safe(c.start)+' – '+safe(c.end)+' · Eastern time · '+remaining+' open overall</small><div class=row>'+btn('prevMonth','Previous month')+'<select id=month aria-label=Month>'+months.map(m=>'<option value="'+m+'">'+new Date(m+'-01T12:00Z').toLocaleString('en-US',{month:'long',year:'numeric',timeZone:'UTC'})+'</option>').join('')+'</select>'+btn('nextMonth','Next month')+btn('fill','Auto-schedule selected')+btn('repeat','Recurring session')+btn('json','Backup')+btn('ics','Calendar file (.ics)')+btn('csv','CSV')+btn('xml','Excel XML')+btn('print','Print / PDF')+'</div><p>Choose a date to edit or move. Drag to swap within a month. Gold dates are reserved. Exports omit private notes, holds and closed days.</p><div id=placements></div><div class=dates id=dates></div>')
 q('month').value=month;q('month').onchange=()=>{month=q('month').value;draw()}
 for(const [id,step] of [['prevMonth',-1],['nextMonth',1]]){
 const m=months[months.indexOf(month)+step];q(id).disabled=!m;on(id,()=>{if(m){month=m;draw()}})
 }
 const blocks=preview?[]:data.state.curriculum.blocks;
 let held=null;
 const put=(index,d)=>run(()=>{
  const block=blocks[index],titles=block.ids.map(id=>catalog.find(t=>t.startsWith(id+' · ')));
  const plan=placeBlock(c,d,titles);
  if(confirm('Add '+block.name+' to the draft?\n'+plan.map(([date,title])=>date+' · '+title).join('\n')))update(x=>{for(const [date,title] of plan)x.items[date].title=title})
 });
 if(blocks.length){
 q('placements').innerHTML='<div class=row><select aria-label="Choose block" id=block>'+blocks.map((b,i)=>'<option value="'+i+'">'+safe(b.id+' · '+b.name)+'</option>').join('')+'</select><button draggable=true id=dragBlock>Drag block to date</button><input type=date id=blockDate aria-label="Start date">'+btn('place','Preview block')+'</div>';
 q('blockDate').value=dates.find(d=>d.startsWith(month)&&!c.items[d].title&&!c.items[d].locked)||'';
 q('dragBlock').ondragstart=e=>{held=q('block').value;e.dataTransfer.setData('text/plain','block')};
 q('dragBlock').ondragend=()=>held=null;
 on('place',()=>put(q('block').value,q('blockDate').value));
 }
 on('back',()=>{if(leave())return home()})
 on('save',async()=>{
 let result=await write('save',current.id,current.rev,c)
 check(result.rev===current.rev+1,'Check saved revision.');current.rev=result.rev;dirty=false;draw()
 })
 on('rename',()=>{let n=prompt('Calendar name',c.name)?.trim();if(n){check(n.length<=100,'Maximum 100 characters.');update(x=>x.name=n)}})
 q('undo').disabled=!undo.length;on('undo',()=>{c=undo.pop();dirty=true;draw()})
 on('fill',auto);on('repeat',repeat)
 for(let t of ['ics','csv','xml','json'])on(t,()=>download(t))
 on('print',()=>{
 let p=window.open('','_blank');check(p,'Allow the print window.')
 p.opener=null;p.document.body.innerHTML='<style>body{font:14px system-ui}td{border-bottom:1px solid #ccc;padding:6px}tr{break-inside:avoid}</style><h2>'+safe(c.name)+'</h2><table>'+[columns,...rows(c)].map(row=>'<tr>'+row.map(v=>'<td>'+safe(v)+'</td>').join('')+'</tr>').join('')+'</table>';p.print()
 })
 let visibleDays=[1,2,3,4,5,6,0].filter(w=>c.times[w])
 q('dates').style.setProperty('--count',visibleDays.length)
 for(let d of dates.filter(d=>d.startsWith(month))){
 let b=document.createElement('button'),it=c.items[d];b.disabled=it.closed;b.className=it.closed?'off':it.anchor?'anchor':it.title?'busy':'blank'
 b.style.setProperty('--column',visibleDays.indexOf(dow(d))+1)
 b.textContent=[names[dow(d)]+' '+d.slice(8)+' · '+c.times[dow(d)].join('–'),(it.locked?'🔒 ':'')+(it.title||'+ Add conference'),it.presenter,it.faculty,c.pm?.[d]?c.pm[d].start+'–'+c.pm[d].end+' · '+c.pm[d].title:''].filter(Boolean).join('\n')
 b.onclick=()=>run(()=>edit(d))
 b.draggable=!!it.title&&!it.anchor&&!it.locked
 b.ondragstart=e=>{drag=d;e.dataTransfer.setData('text/plain',d)};b.ondragend=()=>drag=null;b.ondragover=e=>e.preventDefault()
 b.ondrop=e=>{e.preventDefault();if(held!==null){const i=held;held=null;return put(i,d)}if(drag&&drag!==d)run(()=>update(x=>move(x,drag,d)))}
 q('dates').append(b)
 }
}
function edit(d){
 let it=c.items[d]
 view('<h2>'+names[dow(d)]+' · '+d+'</h2><div class=box><label>Find a curriculum conference<input class=wide id=find type=search placeholder="Search by ID or topic"></label><select class=wide id=library aria-label=Results></select>'+Object.entries({title:'Title or custom event',presenter:'Presenter',faculty:'Faculty',notes:'Private notes'}).map(([k,v])=>'<label>'+v+'<input class=wide id="'+k+'" value="'+safe(it[k])+'"></label>').join('')+'<label><input type=checkbox id=lock '+(it.locked?'checked':'')+'> Protect assignment</label><label>Move or swap<select id=move class=wide><option value="">Keep date</option>'+Object.keys(c.items).sort().filter(a=>a!==d&&!c.items[a].anchor&&!c.items[a].locked).map(a=>'<option value="'+a+'">'+a+' · '+safe(c.items[a].title||'Open')+'</option>').join('')+'</select></label></div>'+btn('apply',it.locked?'Unlock':'Apply','go')+' '+btn('cancel','Cancel')+' '+btn('clear','Clear session'))
 function search(){q('library').replaceChildren(new Option('Select or enter your own',''),...catalog.filter(t=>t.toLowerCase().includes(q('find').value.toLowerCase())).map(t=>new Option(t,t)))}
 search();q('find').oninput=search;q('library').onchange=()=>{if(q('library').value)q('title').value=q('library').value}
 q('move').disabled=it.anchor
 if(it.locked)root.querySelectorAll('input,select').forEach(el=>el.disabled=true)
 q('clear').disabled=it.locked||it.anchor
 const pm=c.pm?.[d];
 const pmButton=document.createElement('button');pmButton.textContent=pm?'Edit afternoon':'Add afternoon';
 pmButton.onclick=()=>{view('<h2>Afternoon · '+d+'</h2><label>Conference or lab <input id=pmTitle></label><label>Start <input type=time id=pmStart></label><label>End <input type=time id=pmEnd></label>'+btn('pmSave','Apply to draft')+btn('pmCancel','Cancel')+(pm?btn('pmRemove','Remove afternoon'):''));
 q('pmTitle').value=pm?.title||'';q('pmStart').value=pm?.start||'13:00';q('pmEnd').value=pm?.end||'14:00';
 on('pmSave',()=>update(x=>afternoon(x,d,q('pmTitle').value,q('pmStart').value,q('pmEnd').value)));
 on('pmCancel',draw);if(pm)on('pmRemove',()=>update(x=>delete x.pm[d]))
 };root.append(pmButton);
 on('cancel',draw);on('clear',()=>update(x=>x.items[d]={id:crypto.randomUUID(),title:''}))
 on('apply',()=>update(x=>{
 let y=x.items[d]
 if(y.locked){y.locked=false;return}
 for(let k of ['title','presenter','faculty','notes'])y[k]=q(k).value.trim()
 check(y.title,'Enter a title.')
 if(q('move').value)move(x,d,q('move').value)
 y.locked=q('lock').checked
 }))
}
function auto(){
 let available=Object.keys(c.items).sort().filter(d=>!c.items[d].title&&!c.items[d].locked)
 view('<h2>Fill open dates</h2><p>Select sessions in teaching order. All existing assignments stay in place. This uses open dates only, without master block prerequisites.</p><input id=search placeholder="Search conferences" type=search><div class="box pick" id=choices></div><div id=proposal></div>'+btn('apply','Apply selection','go')+' '+btn('cancel','Cancel'))
 let selected=[]
 for(let t of catalog){
 let label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';label.append(input,' '+t)
 input.onchange=()=>{if(input.checked)selected.push(t);else selected=selected.filter(s=>s!==t)
 q('proposal').innerHTML=selected.map((s,i)=>'<p>'+ (available[i]||'No slot')+' · '+safe(s)+'</p>').join('')}
 q('choices').append(label)
 }
 q('search').oninput=()=>{for(let l of q('choices').children)l.hidden=!l.textContent.toLowerCase().includes(q('search').value.toLowerCase())}
 on('cancel',draw);on('apply',()=>update(x=>fill(x,selected)))
}
function repeat(){
 view('<h2>Recurring session</h2><div class=box><label>Title <input id=title></label><label>First date <input type=date id=first value="'+c.start+'"></label><label>Through <input type=date id=last value="'+c.end+'"></label><label>Every <input id=step type=number min=1 value=1> weeks</label><p>Conflicting dates will be listed before applying.</p></div>'+btn('apply','Review dates','go')+' '+btn('cancel','Cancel'))
 on('cancel',draw);on('apply',()=>{
 let t=q('title').value.trim(),a=q('first').value,b=q('last').value,n=Number(q('step').value)
 check(t&&a>=c.start&&b<=c.end&&Number.isInteger(n)&&n>0,'Check title, dates and interval.')
 let all=range(a,b).filter((_,i)=>i%(7*n)===0),ok=all.filter(d=>c.items[d]&&!c.items[d].title&&!c.items[d].locked),skip=all.filter(d=>!ok.includes(d))
 check(ok.length,'No open slots on those dates.')
 if(confirm('Add on '+ok.join(', ')+'?\nSkip conflicts or unavailable dates · '+(skip.join(', ')||'none')))update(x=>ok.forEach(d=>x.items[d].title=t))
 })
}
window.openCustomCalendars=()=>run(async()=>{
 catalog=(preview?window.customPreview:data.state.curriculum.lectures).filter(t=>t.category!=='Afternoon'&&!t.archived).map(t=>t.id+' · '+t.title).sort()
 if(!shell.open){view('<p>Opening calendars…</p>');shell.showModal()}
 await home()
})
if(preview)window.openCustomCalendars()
})();

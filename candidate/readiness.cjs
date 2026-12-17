// Run on a trusted scheduler export or the versioned seed. Never connects to a server.
const {readFileSync}=require("node:fs");
const {migrate}=require("./identity.cjs");
const {SEED,PAIRS,validate,makeICS,holidays,day,add,nth,WORKSHOP_TARGET}=require("./shared.cjs");
function inspect(input){
  if(Array.isArray(input)){
    if(input.length!==1)throw Error("Expected one schedule");
    input=input[0];
  }
  const raw=input.schedule||input.draft||input;
  const c=structuredClone(raw.curriculum || {blocks:SEED.blocks,lectures:SEED.lectures,archive:[]});
  c.mandatoryPairs??=PAIRS;
  const {schedule:s,curriculum}=migrate({schedule:raw,curriculum:c});
  s.curriculum=curriculum;
  validate(s,true);
  const errors=[],review=[],years=[],skipped=[];
  const dates=new Map(s.events.filter(e=>e.kind!=='Afternoon').map(e=>[e.date,e]));
  const closed=holidays(s.start);
  const check=(ok,msg)=>{if(!ok)errors.push(msg)};
  const rad=new Map();
  for(let d=s.start+"-07-01";d<(s.start+2)+"-07-01";d=add(d,1)){
    const w=day(d),m=+d.slice(5,7),n=+d.slice(-2),row=dates.get(d);
    if(w<1||w>4){check(!row,"Excluded date "+d);continue}
    if(!row){errors.push("Missing morning "+d);continue}
    const k=row.kind;
    const pause=closed.has(d)||(m===7&&n<=14)||(m===12&&n>=18)||(m===6&&n>=17);
    if(pause && !(m===7&&n===14&&k==="M&M"))check(k==="No conference","Break "+d);
    if(!pause && w===1 && Math.ceil(n/7)%2)check(k==="Fracture conference","Fracture "+d);
    if(!pause && w===3 && n>=29)check(k==="Department meeting","Department "+d);
    if(k==="Specialty radiology"){
      check(w===1 && Math.ceil(n/7)%2===0 && !/trauma|pediatric/i.test(row.title),"Radiology "+d);
      rad.set(row.title,(rad.get(row.title)||0)+1);
    }
    if(w===4&&n>=15&&n<=21){
      const prior=dates.get(add(d,-1));
      if(k==="No conference"||prior?.kind==="No conference")skipped.push(d);
      else check(k==="Resident meeting"&&prior?.kind==="M&M","Meeting pair "+d);
    }
  }
  check(rad.size===7&&Math.max(...rad.values())-Math.min(...rad.values())<=1,"Radiology distribution");
  const journals=new Set();
  for(let y of [1,2]){
    const a=s.events.filter(e=>e.year===y);
    const count=k=>a.filter(e=>e.kind===k).length;
    const format=f=>a.filter(e=>e.format===f);
    const year=s.start+y-1;
    const q=[0,0,0,0];
    for(const e of a.filter(e=>e.kind==="Research meeting"))q[Math.floor(((+e.date.slice(5,7)+5)%12)/3)]++;
    check(q.every(v=>v===1),"Research "+year);
    const pe=format("PE").length, gr=format("GR"), or=format("OR");
    if(pe!==WORKSHOP_TARGET)review.push(year+" has "+pe+" physical exam workshops against a target of five");
    if(gr.some(e=>!e.presenter?.trim()))review.push(year+" has "+gr.filter(e=>!e.presenter?.trim()).length+" grand rounds without a presenter");
    else {
      const names=gr.map(e=>e.presenter.trim().toLowerCase());
      const chiefs=s.chiefs?.[y]?.map(n=>n.toLowerCase())||[...new Set(names)];
      if(names.some(n=>!chiefs.includes(n))||chiefs.some(n=>![2,3].includes(names.filter(v=>v===n).length)))review.push(year+" chief distribution");
    }
    check(or.length===6,"Review count "+year);
    const override=s.reviewPlans?.[y];
    const days=override?.days??s.reviewWindows?.[y-1]??14;
    const reviewDates=or.map(e=>e.date).sort();
    if(reviewDates.length&&reviewDates.at(-1)>=add(reviewDates[0],days))review.push(year+" review dates "+reviewDates[0]+" to "+reviewDates.at(-1)+" cannot fit within "+days+" calendar days");
    const exam=override?.exam||s.exams?.[y-1];
    if(!exam)review.push(year+" OITE date absent. Review window unverified");
    else if(or.some(e=>e.date<add(exam,-days)||e.date>=exam))review.push(year+" OITE sessions outside "+days+" days");
    for(const e of format("JC"))journals.add(e.id.split("-")[0]);
    years.push({year,teaching:count("General education"),workshops:pe,grandRounds:gr.length,reviews:or.length,professional:format("PD").length,journals:format("JC").length,research:q,meetings:count("Resident meeting"),reserves:count("Reserve")});
  }
  check(journals.size===8&&years.reduce((sum,y)=>sum+y.journals,0)===8,"Journal club coverage");
  check(years.reduce((sum,y)=>sum+y.professional,0)===8,"Professional development");
  const feed=makeICS(s,s.revision||1);
  return {state:s,report:{source:raw.curriculum?"export":"seed curriculum",dates:dates.size,feedCount:feed.split("\r\nBEGIN:VEVENT\r\n").length-1,years,breakExceptions:skipped,radiology:Object.fromEntries(rad),errors,review}};
}
const seed=()=>({start:2027,events:structuredClone(SEED.template)});
module.exports={inspect,seed};
if(require.main===module){
  const file=process.argv.slice(2).find(a=>a!=="--strict"); const {report}=inspect(file?JSON.parse(readFileSync(file,"utf8")):seed());
  console.log(JSON.stringify(report,null,2));
  if(report.errors.length||process.argv.includes("--strict")&&report.review.length)process.exitCode=1;
}

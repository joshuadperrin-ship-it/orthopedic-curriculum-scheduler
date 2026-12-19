// Optional local check against a reviewed export of the installed calendar Edge function.
// The simulated runtime supplies fixture values only, with no network transport.
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm");
const {stripTypeScriptTypes}=require('node:module');
module.exports=async function checkEdge(file,feed,token,legacy,next){
 let handle;
 const runtime={
  Deno:{serve:f=>{handle=f},env:{get:key=>key==="SUPABASE_URL"?"https://test.invalid":"fixture"}},
  URL,Response,TextEncoder,
  fetch:async(url,opts)=>{
   assert.equal(url,"https://test.invalid/rest/v1/rpc/calendar_feed");
   const {token:secret}=JSON.parse(opts.body);
   assert.equal(secret,token);
   return Response.json(await feed(secret));
  }
 };
 vm.runInNewContext(stripTypeScriptTypes(fs.readFileSync(file,"utf8")),runtime,{timeout:2000});
 const response=await handle(new Request("https://test.invalid/functions/v1/calendar?token="+token));
 assert.equal(response.status,200);
 const body=(await response.text()).replaceAll("\r\n ","");
 const events=body.split("BEGIN:VEVENT\r\n").slice(1);
 assert.equal(events.length,343);
 const expected=new Set(legacy.events.filter(e=>!["Open","No conference","Reserve","Afternoon"].includes(e.kind)).map(e=>legacy.start+"-"+e.id+"@ortho-curriculum"));
 for(const event of events){
  const uid=event.match(/^UID:(.+)$/m)[1];
  assert(expected.delete(uid));
  const e=next.events.find(x=>next.start+"-"+x.id+"@ortho-curriculum"===uid);
  const day=e.date.replaceAll("-","");
  assert(event.includes("DTSTART;TZID=America/New_York:"+day+"T064500"));
  assert(event.includes("DTEND;TZID=America/New_York:"+day+(new Date(e.date).getUTCDay()===3?"T074500":"T073000")));
 }
 assert.equal(expected.size,0);
 assert(!body.includes("private note"));
 console.log("PASS installed Edge source with fixture transport: 343 unique UIDs and date/time pairs");
};

const {
  SEED,
  PAIRS,
  optimize,
  validate,
  makeICS,
  apply,
  calendar,
} = require("./shared.cjs");
const assert = require("node:assert/strict");
const clone = structuredClone;
let c = clone({
  blocks: SEED.blocks,
  lectures: SEED.lectures,
  mandatoryPairs: PAIRS,
});
for (let x of [...c.lectures, ...c.blocks])
  x.internalId = (x.ids ? "block:" : "conference:") + x.id;
const s = { start: 2027, events: clone(SEED.template), curriculum: c };
for (let e of s.events)
  if (e.kind === "General education")
    e.conferenceInternalId = "conference:" + e.id;
const item = (s, id) => s.events.find((e) => e.id === id);
const block = (s, id) => s.curriculum.blocks.find((b) => b.id === id);
let count = 0;
function test(name, fn) {
  fn();
  count++;
  console.log("PASS", name);
}
function rejects(name, fn, pattern) {
  test(name, () => {
    let x = clone(s);
    fn(x);
    assert.throws(() => validate(x, true), pattern);
  });
}
test("Baseline integrity", () => {
  assert.equal(c.lectures.length, 234);
  assert.equal(c.blocks.length, 56);
  assert.equal(s.events.length, 417);
  assert.equal(validate(s, true).length, 0);
  assert.equal(c.lectures.filter((l) => l.category === "Afternoon").length, 16);
  assert.deepEqual(
    optimize(s).events.map((x) => x.id),
    s.events.map((x) => x.id),
  );
});
rejects(
  "Duplicate conference",
  (x) => x.curriculum.lectures.push(x.curriculum.lectures[0]),
  /duplicate/,
);
rejects("Missing date", (x) => x.events.pop(), /Incomplete/);
rejects("Wrong year", (x) => (item(x, "TR-03").year = 2), /Invalid date/);
rejects("Double booked", (x) => x.events.push(x.events[0]), /Double/);
rejects("Friday", (x) => (x.events[0].date = "2027-07-02"), /Invalid date/);
rejects("July break", (x) => (x.events[0].kind = "Open"), /Protected/);
rejects(
  "Unpaired resident meeting",
  (x) => (x.events.find((e) => e.kind === "M&M").kind = "Open"),
  /Protected/,
);
rejects(
  "Radiology reassignment",
  (x) =>
    (x.events.find((e) => e.kind === "Specialty radiology").title = "Trauma"),
  /Radiology/,
);
rejects(
  "Missing research date",
  (x) => (x.events.find((e) => e.kind === "Research meeting").kind = "Open"),
  /Protected/,
);
rejects("OITE protected", (x) => (item(x, "OR-01").format = "FC"), /OITE/);
rejects(
  "Duplicate identity",
  (x) =>
    (x.curriculum.blocks[0].internalId = x.curriculum.lectures[0].internalId),
  /duplicate/,
);
rejects(
  "Maximum gap",
  (x) => (block(x, "BS-B02").preferences = { gap: 1 }),
  /Maximum gap/,
);
rejects(
  "Consecutive sessions",
  (x) => (block(x, "BS-B02").preferences = { consecutive: true }),
  /Interrupted/,
);
rejects(
  "Prerequisite",
  (x) => (block(x, "BS-B02").preferences = { prerequisites: ["BS-B01"] }),
  /Prerequisite/,
);
rejects(
  "Invalid lab linkage",
  (x) => (x.curriculum.lectures[0].labInternalIds = ["unknown"]),
  /lab link/,
);
rejects(
  "Mandatory pairs",
  (x) => (x.curriculum.mandatoryPairs = []),
  /Missing approved/,
);
rejects(
  "Block order",
  (x) => block(x, "BS-B02").ids.reverse(),
  /Teaching order/,
);
test("Completed and locked placements", () => {
  for (let type of ["complete", "lock"]) {
    let x = apply(clone(s), { type, id: "TR-03" });
    assert.throws(() => apply(x, { type: "remove", id: "TR-03" }), /Unlock/);
    assert.equal(item(optimize(x), "TR-03").date, "2027-07-20");
  }
});
test("Remove and refill", () => {
  let x = apply(clone(s), { type: "remove", id: "PD-05" });
  assert.equal(validate(x).length, 1);
  assert.equal(validate(optimize(x), true).length, 0);
});
test("Afternoon lab coexistence", () => {
  let x = apply(clone(s), {
    type: "place",
    id: "TR-CL-01",
    date: "2027-07-20",
  });
  validate(x, true);
  assert.equal(x.events.length, 418);
});
test("FRD conflict", () =>
  assert.throws(
    () =>
      apply(clone(s), {
        type: "move",
        id: "BS-07",
        date: "2027-07-20",
        swap: true,
      }),
    /FRD/,
  ));
test("ICS encoding and Eastern times", () => {
  let x = clone(s);
  item(x, "TR-03").presenter = "Smith, M; MD\nBEGIN:VEVENT";
  let body = makeICS(x, 1);
  assert.ok(body.includes("20270720T104500Z"));
  assert.ok(body.includes("20270721T114500Z"));
  assert.match(body, /202801\d\dT114500Z/);
  assert.ok(body.includes("Smith\\, M\\; MD\\nBEGIN:VEVENT"));
  assert.ok(body.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
  assert.equal(
    new Set(body.split("\r\n").filter((l) => l.startsWith("UID:"))).size,
    343,
  );
});
test("Internal notes stay private and moves retain event identity", () => {
  const x=clone(s), e=item(x,"TR-03");
  e.note="internal staff details";
  const feed=makeICS(x,1);
  assert.ok(!feed.includes(e.note));
  assert.ok(makeICS(x,1,{includeNotes:true}).includes(e.note));
  const uid = feed.match(/UID:.*TR-03@wsu-ortho/)[0];
  e.date="2027-07-28";
  assert.ok(makeICS(x,2).includes(uid+"\r\nDTSTAMP:"));
});
test("Future cycles 2028–2090", () => {
  for (let y = 2028; y <= 2090; y++) {
    let x = optimize(s, y, [y + "-11-03", y + 1 + "-11-03"], true);
    for (let n of [1, 2]) {
      let a = x.events.filter((e) => e.year === n),
        of = (k) => a.filter((e) => e.kind === k);
      assert.equal(of("General education").length, 109);
      assert.equal(of("Specialty radiology").length, 11);
      assert.equal(of("Research meeting").length, 4);
      assert.equal(a.filter((e) => e.format === "OR").length, 6);
      for (let e of of("Resident meeting")) {
        assert.ok(+e.date.slice(-2) >= 15 && +e.date.slice(-2) <= 21);
        assert.equal(a[a.indexOf(e) - 1].kind, "M&M");
      }
      assert.ok(
        a.every((e) => [1, 2, 3, 4].includes(new Date(e.date).getUTCDay())),
      );
    }
  }
});
test("Staged migration, readback and refusal to overwrite", () => {
  const fs = require("node:fs"),
    tmp = fs.mkdtempSync(require("node:os").tmpdir() + "/wsu-"),
    run = require("node:child_process").spawnSync;
  try {
    fs.writeFileSync(tmp + "/row.json", JSON.stringify([{ draft: s }]));
    const migrate = () =>
      run(process.execPath, [
        __dirname + "/migrate.cjs",
        tmp + "/row.json",
        tmp + "/new.sqlite",
      ]);
    let result = migrate();
    assert.equal(result.status, 0, result.stderr.toString());
    assert.notEqual(migrate().status, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true });
  }
});
const {fillGaps,repairSwap}=require('./shared.cjs');
test('Manual swaps survive refill and a second run',()=>{
  const swapped=apply(clone(s),{type:'move',id:'PD-05',date:'2027-08-04',swap:true});
  const gap=apply(clone(swapped),{type:'remove',id:'GR-01'});
  const filled=fillGaps(gap);
  validate(filled,true);
  assert.deepEqual(filled.events.map(e=>e.id),swapped.events.map(e=>e.id));
  assert.deepEqual(fillGaps(filled),filled);
  assert.equal(validate(gap).length,1);
});
test('Three-way repair resolves FRD collision without altering source',()=>{
 const x=clone(s);
 item(x,'PD-05').presenter="Chief";
 const target=item(x,'BS-07').date;
 assert.throws(()=>apply(clone(x),{type:"move",id:"PD-05",date:target,swap:true}),/FRD/);
 const proposal=repairSwap(x,'PD-05',target);
 validate(proposal,true);
 assert.equal(item(proposal,'PD-05').date,target);
 assert.equal(item(proposal,'PD-05').presenter,"Chief");
 assert.equal(proposal.events.filter(e=>item(x,e.id).date!==e.date).length,3);
 assert.notEqual(item(x,'PD-05').date,target);
});
test('Protected sources and destinations cannot be rotated',()=>{
 for(const id of ['PD-05','BS-07']){
  let x=clone(s);item(x,id).locked=true;
  assert.equal(repairSwap(x,'PD-05',item(x,'BS-07').date),null);
 }
});
test('Locked vacancy returns actionable capacity error',()=>{
 const x=apply(clone(s),{type:'remove',id:'PD-05'});
 x.events.find(e=>e.kind==='Open').locked=true;
 assert.throws(()=>fillGaps(x),/Release a reserve/);
});
test("Subscription refresh updates two events in place and restores the original dates",()=>{
  function parse(state,revision){
    validate(state,true);
    const records=new Map();
    const feed=makeICS(state,revision).replaceAll("\r\n ","");
    for(const block of feed.split("BEGIN:VEVENT\r\n").slice(1)){
      const field=name=>block.match(new RegExp("^"+name+":(.*)$","m"))[1];
      const uid=field("UID");
      assert.equal(field("SEQUENCE"),String(revision));
      assert.ok(!records.has(uid));
      records.set(uid,[field("DTSTART"),field("DTEND"),field("SUMMARY")]);
    }
    assert.equal(records.size,343);
    return records;
  }
  const before=parse(s,1);
  const changed=apply(clone(s),{type:"move",id:"PD-05",date:"2027-08-04",swap:true});
  const after=parse(changed,2);
  assert.deepEqual([...after.keys()].sort(),[...before.keys()].sort());
  const changes=[...after].filter(([uid,row])=>row[0]!==before.get(uid)[0]);
  assert.equal(changes.length,2);
  for(const [uid,row] of after)assert.equal(row[2],before.get(uid)[2]);
  assert.deepEqual(after.get("2027-conference:PD-05@wsu-ortho").slice(0,2),["20270804T104500Z","20270804T114500Z"]);
  const restored=apply(clone(changed),{type:"move",id:"PD-05",date:"2027-08-03",swap:true});
  assert.deepEqual(parse(restored,3),before);
});
const {planReviews,assignChiefs}=require("./shared.cjs");
const roster=["Alpha","Bravo","Charlie","Delta"];
function gr(state,year=1){return state.events.filter(e=>e.year===year&&e.format==="GR")}
test("Five annual workshops retained and required for complete cycles",()=>{
  for(const year of [1,2])assert.equal(s.events.filter(e=>e.year===year&&e.format==="PE").length,5);
  const x=clone(s);item(x,"SE-01").format="DL";x.curriculum.lectures.find(l=>l.id==="SE-01").format="DL";
  assert.throws(()=>validate(x,true),/five physical/);
});
test("Four chiefs balanced across embedded and independent rounds",()=>{
 const x=assignChiefs(s,1,roster);
 assert.deepEqual(roster.map(n=>gr(x).filter(e=>e.presenter===n).length),[3,3,2,2]);
 assert.deepEqual(gr(x,2),gr(s,2));
 assert.deepEqual(assignChiefs(x,1,roster),x);
});
test("Five chiefs get two each",()=>{
 const five=[...roster,"Echo"],x=assignChiefs(s,2,five);
 assert.ok(five.every(n=>gr(x,2).filter(e=>e.presenter===n).length===2));
});
test("Manual names protected by default and locked names always retained",()=>{
 const x=clone(s);gr(x)[0].presenter="Bravo";gr(x)[1].presenter="Charlie";gr(x)[1].locked=true;
 assert.equal(gr(assignChiefs(x,1,roster))[0].presenter,"Bravo");
 assert.equal(gr(assignChiefs(x,1,roster,true))[1].presenter,"Charlie");
 gr(x)[1].presenter="";
 assert.throws(()=>assignChiefs(x,1,roster,true),/roster match/);
});
test("Reject duplicate and infeasible rosters",()=>{
 assert.throws(()=>assignChiefs(s,1,[...roster," alpha "]),/distinct/);
 assert.throws(()=>assignChiefs(s,1,roster.slice(1)),/4 to 5/);
 assert.throws(()=>assignChiefs(s,1,[...roster,"Echo","Foxtrot"]),/4 to 5/);
});
test("OITE minimum window warning and no silent widening",()=>{
 assert.throws(()=>planReviews(s,1,"2027-10-29",14),/at least 16/);
 const x=planReviews(s,1,"2027-10-29",16);
 assert.deepEqual(x.events,s.events);
 assert.throws(()=>planReviews(s,1,"2028-10-29",16),/academic year/);
});
test("Six sessions fit within 14 days when available",()=>{
 const x=planReviews(s,1,"2027-10-15",14);
 assert.equal(x.reviewPlans[1].dates.length,6);
 assert.ok(x.reviewPlans[1].dates.every(d=>d>="2027-10-01"&&d<"2027-10-15"));
 assert.deepEqual(x.events.filter(e=>e.year===2),s.events.filter(e=>e.year===2));
 assert.deepEqual(x.events.filter(e=>e.kind!=="General education"),s.events.filter(e=>e.kind!=="General education"));
 validate(x,true);
});
test("OITE cannot move protected dates",()=>{
 const x=clone(s);item(x,"OR-06").status="Completed";
 assert.throws(()=>planReviews(x,1,"2027-10-15",14),/Protected/);
});
test("Annual settings survive JSON recovery and clear on rollover",()=>{
 let x=assignChiefs(planReviews(s,1,"2027-10-29",16),1,roster);
 x=assignChiefs(planReviews(x,2,"2028-10-27",16),2,roster);
 const {inspect}=require('./readiness.cjs');
 const copy=inspect(JSON.parse(JSON.stringify({schedule:x})));
 assert.deepEqual(copy.report.review,[]);
 assert.deepEqual(copy.state.chiefs,x.chiefs);
 const rolled=optimize(x,2029,["2029-11-03","2030-11-03"],true,[25,28]);
 assert.deepEqual(rolled.chiefs,{});assert.deepEqual(rolled.reviewPlans,{});
 assert.deepEqual(rolled.reviewWindows,[25,28]);
 assert.ok(gr(rolled).every(e=>!e.presenter));
});
const {draftDiff}=require('./shared.cjs');
test("Compare ignores revision numbers and PostgreSQL key order",()=>{
 const x=clone(s);x.revision=10;
 x.events=x.events.map(e=>Object.fromEntries(Object.entries(e).reverse()));
 assert.deepEqual(draftDiff(s,x),[]);
});
test("Compare lists moved sessions and presenter edits by permanent ID",()=>{
 const x=apply(clone(s),{type:"move",id:"PD-05",date:"2027-08-04",swap:true});
 item(x,"PD-05").presenter="Presenter";
 const changes=draftDiff(s,x);
 assert.equal(changes.length,2);
 assert.equal(changes.filter(c=>c.changes.some(f=>f.startsWith("presenter"))).length,1);
 assert.ok(changes.every(c=>c.changes.some(f=>f.startsWith("date"))));
});
test("Compare detects roster, block and teaching content changes",()=>{
 const x=clone(s);
 x.chiefs={1:["A","B","C","D"]};
 x.curriculum.blocks[0].name="Updated block";
 x.curriculum.lectures[0].detail="New details";
 assert.deepEqual(draftDiff(s,x).map(c=>c.group),["Curriculum","Blocks","Settings"]);
});
test("All embedded teaching fields are identical to the approved source",()=>{
  const read=name=>require("node:fs").readFileSync(__dirname+"/"+name,"utf8");
  function payload(s){
    const row=s.split("\n").find(line=>line.startsWith("const phase2Fields="));
    assert.ok(row,"Missing curriculum source");
    return JSON.parse(row.slice(row.indexOf("{"),-1));
  }
  const approved=payload(read("../preview.html"));
  const built=payload(read("index.html"));
  assert.deepEqual(built,approved);
  assert.match(built["TR-28"].topics,/temporary stabilization/);
  assert.match(built["H-09"].topics,/temporary fixation/);
  assert.match(built["AR-24"].literature,/Contemporary Causes/);
});
console.log(count,"test groups passed");

const EDU = "General education",
  LAB = "Afternoon",
  fixed = (e) => e.locked || e.status === "Completed";
const basePairs = structuredClone(PAIRS);
const check = (ok, msg) => {
  if (!ok) throw Error(msg);
};
function calendar(y, exams, c, windows) {
  if (y === 2027 && !exams) return structuredClone(SEED.template);
  check(exams?.length === 2, "Enter both OITE dates");
  let a = generate(y, "manual", []),
    by = new Map(a.map((e) => [e.date, e]));
  let rad = [
      "Adult Reconstruction",
      "Hand and Upper Extremity",
      "Spine",
      "Sports Medicine",
      "Shoulder and Elbow",
      "Foot and Ankle",
      "Pathology and Oncology",
    ],
    i = 0;
  function mark(e, k, t = k) {
    Object.assign(e, empty(e), { kind: k, title: t });
  }
  for (let e of a)
    if (
      !["No conference", "Fracture conference", "Department meeting"].includes(
        e.kind,
      )
    )
      mark(e, "Open", "Available");
  for (let n of [1, 2]) {
    let rows = a.filter((e) => e.year === n),
      k = y + n - 1;
    for (let j = 0; j < 12; j++) {
      let m = ((j + 6) % 12) + 1,
        z = k + (m < 7),
        d = nth(z, m, 4, 3),
        p = by.get(add(d, -1)),
        r = by.get(d);
      if (
        r.kind === "Open" &&
        (p.kind === "Open" || p.date.endsWith("07-14"))
      ) {
        mark(p, "M&M");
        mark(r, "Resident meeting");
      }
      if (j % 3 === 1) {
        let target = nth(z, m, 3, 2),
          x = rows.find(
            (e) =>
              e.date >= target &&
              e.date.slice(0, 7) === target.slice(0, 7) &&
              day(e.date) === 3 &&
              e.kind === "Open",
          );
        check(x, "Research conflict " + target);
        mark(x, "Research meeting");
      }
    }
    let mondays = rows.filter((e) => day(e.date) === 1 && e.kind === "Open");
    for (let j = 0; j < 11; j++)
      mark(
        mondays[Math.floor((j * mondays.length) / 11)],
        "Specialty radiology",
        rad[i++ % rad.length],
      );
    let exam = exams[n - 1];
    if(exam===null)continue;
    check(
      yearOf(exam, y) === n && add(exam, 0) === exam,
      "Invalid OITE date for year " + n,
    );
    const review=reviewSlots(rows.filter(e=>e.kind==="Open"),exam,windows?.[n-1]??21,n).slice(-6);
    review.forEach((e) => mark(e, "Review"));
    let open = rows.filter((e) => e.kind === "Open"),
      count = open.length - 103;
    check(count >= 0, "Insufficient capacity for year " + n);
    let post = add(week(exam), 7),
      thanksgiving = nth(k, 11, 4, 4);
    let score = (e) =>
      week(e.date) === post ? 0 : week(e.date) === week(thanksgiving) ? 1 : 2;
    open
      .sort((a, b) => score(a) - score(b) || b.date.localeCompare(a.date))
      .slice(0, count)
      .forEach((e) => mark(e, "Reserve"));
  }
  return a;
}
function validate(s, complete = false) {
  let { events: a, curriculum: c } = s;
  for(const year of cycleYears(s)){
    if(s.chiefs?.[year])chiefNames(s.chiefs[year]);
    if(complete)check(a.filter(e=>e.year===year&&e.kind===EDU&&e.format==="PE").length===WORKSHOP_TARGET,"Year "+year+" requires five physical examination workshops");
  }
  check(
    Number.isInteger(s.start) && s.start >= 1001 && s.start <= 9996,
    "Invalid cycle",
  );
  check(
    !s.exceptions ||
      Object.entries(s.exceptions).every(
        ([date, reason]) =>
          typeof reason === "string" && reason.trim() && reason.length < 500,
      ),
    "Invalid override reason",
  );
  let ids = new Map(),
    internal = new Set(),
    members = new Set(),
    seen = new Set(),
    slots = new Map(),
    weeks = new Set();
  for (let l of [...c.lectures, ...c.blocks]) {
    check(
      /^[A-Za-z0-9_-]+$/.test(l.id) &&
        !ids.has(l.id) &&
        l.internalId &&
        !internal.has(l.internalId),
      "Invalid or duplicate ID " + l.id,
    );
    ids.set(l.id, l);
    internal.add(l.internalId);
  }
  for (let r of c.archive || [])
    check(!internal.has(r.record?.internalId), "Active archive record");
  let labs = new Set(
    c.lectures.filter((l) => l.category === LAB).map((l) => l.internalId),
  );
  for (let l of c.lectures)
    check(
      (l.labInternalIds || []).every((id) => labs.has(id)),
      "Missing lab link " + l.id,
    );
  for (let b of c.blocks)
    for (let id of b.ids) {
      check(
        !members.has(id) && ids.get(id)?.block === b.id,
        "Invalid block member " + id,
      );
      members.add(id);
    }
  for (let l of c.lectures)
    check(!l.block || members.has(l.id), "Orphan " + l.id);
  for (let pair of basePairs) {
    let remapped = pair.map(
      (id) => c.blocks.find((b) => b.internalId === "block:" + id)?.id,
    );
    if (remapped.every(Boolean))
      check(
        (c.mandatoryPairs || basePairs).some(
          (p) => p.join() === remapped.join(),
        ),
        "Missing approved pair " + pair,
      );
  }
  let shape = scheduleShape(s),
    expected = new Map(shape.map((e) => [e.date, e])),
    placed = new Map();
  for (let e of a) {
    let t = expected.get(e.date),
      lab = e.kind === LAB;
    check(t && t.year === e.year, "Invalid date " + e.date);
    check(
      /^[A-Za-z0-9_-]+$/.test(e.id) && typeof e.title === "string",
      "Invalid event data",
    );
    check(
      [EDU, LAB].includes(e.kind) || e.id === "R-" + e.date,
      "Invalid recurring identity " + e.date,
    );
    let key = e.date + (lab ? "pm" : "am");
    check(!slots.has(key), "Double booking " + key);
    slots.set(key, e);
    if (!lab) {
      let flex =
        [EDU, "Open", "Review"].includes(t.kind) ||
        (t.kind === "Reserve" && s.exceptions?.[e.date]?.trim());
      if (!flex) check(e.id === t.id, "Invalid recurring ID " + e.date);
      check(
        flex ? [EDU, "Open"].includes(e.kind) : e.kind === t.kind,
        "Protected date " + e.date,
      );
      if (flex)
        check(
          (t.format === "OR" || t.kind === "Review") === (e.format === "OR"),
          "OITE review protected " + e.date,
        );
      if (t.kind === "Specialty radiology")
        check(t.title === e.title, "Radiology rotation changed");
    }
    if (lab || e.kind === EDU) {
      let l = ids.get(e.id);
      check(
        !e.conferenceInternalId || e.conferenceInternalId === l?.internalId,
        "Calendar reference " + e.id,
      );
      check(
        l &&
          !l.ids &&
          (!l.year || l.year === e.year) &&
          lab === (l.category === LAB) &&
          (!lab || t.kind !== "No conference") &&
          !seen.has(e.id) &&
          l.format === e.format,
        "Invalid assignment " + e.id,
      );
      seen.add(e.id);
      placed.set(e.id, e.date);
      if (e.format === "FRD") {
        check(
          !weeks.has(week(e.date)),
          "Multiple FRD sessions week of " + week(e.date),
        );
        weeks.add(week(e.date));
      }
    }
  }
  check(
    shape.every((e) => slots.has(e.date + "am")),
    "Incomplete calendar",
  );
  let order = a
    .filter((e) => e.kind === EDU)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((e) => e.id);
  check(
    ids.get(order[0])?.internalId !== "conference:BS-01",
    "Select a different opening session",
  );
  const dates = (b) => b.ids.map((id) => placed.get(id)).filter(Boolean);
  function adjacent(list, label) {
    let ix = list.map((id) => order.indexOf(id)).filter((n) => n >= 0);
    check(
      !ix.length || Math.max(...ix) - Math.min(...ix) + 1 === ix.length,
      "Interrupted " + label,
    );
  }
  let done = new Set(),
    active = new Set();
  function visit(b) {
    check(b?.ids && !active.has(b.id), "Circular or missing prerequisite");
    if (done.has(b.id)) return;
    active.add(b.id);
    let p = b.preferences || {},
      d = dates(b);
    if (p.ordered !== false)
      check(d.join() === d.slice().sort().join(), "Teaching order " + b.id);
    d.sort();
    if (p.gap)
      check(
        d.every((x, i) => !i || x <= add(d[i - 1], +p.gap)),
        "Maximum gap " + b.id,
      );
    if (p.consecutive) adjacent(b.ids, b.id);
    for (let id of p.prerequisites || []) {
      let z = ids.get(id);
      visit(z);
      check(
        z.year <= b.year &&
          (!d.length || z.ids.every((i) => placed.get(i) < d[0])),
        "Prerequisite " + id + " before " + b.id,
      );
    }
    for (let id of p.linked || []) {
      let z = ids.get(id);
      check(
        z?.preferences?.linked?.includes(b.id) && z.year === b.year,
        "Broken link " + id,
      );
      adjacent([...b.ids, ...z.ids], b.id + " / " + id);
    }
    active.delete(b.id);
    done.add(b.id);
  }
  c.blocks.forEach(visit);
  for (let pair of c.mandatoryPairs || basePairs) {
    let list = pair.flatMap((id) => {
      check(ids.get(id)?.ids, "Missing linked block " + id);
      return ids.get(id).ids;
    });
    adjacent(list, pair.join(" / "));
    let d = list.map((i) => placed.get(i)).filter(Boolean);
    check(d.join() === d.slice().sort().join(), "Linked order " + pair);
  }
  let missing = c.lectures.filter((l) => l.category !== LAB && (!l.year||l.year<=(s.duration||2)) && !seen.has(l.id));
  if (complete)
    check(
      !missing.length,
      "Unscheduled " + missing.map((l) => l.id).join(", "),
    );
  return missing;
}
function optimize(state, y = state.start, exams = state.exams, reset = false, windows = undefined) {
  let s = structuredClone(state),
    c = s.curriculum,
    old = new Map(s.events.map((e) => [e.id, e]));
  s.start = y;
  s.exams = exams;
  if(reset){
    for(const r of [...(c.reviewBank||[])].reverse())c.lectures.splice(r.index,0,r.lecture);
    delete c.reviewBank;
    s.exceptions={};s.chiefs={};s.reviewPlans={};s.reviewWindows=windows;}
  let a = scheduleShape(s),
    rank = new Map(SEED.template.map((e, i) => ["conference:" + e.id, i]));

  if (!reset)
    for (let e of state.events) {
      if (e.kind === LAB) {
        a.push(e);
        continue;
      }
      let t = a.find((x) => x.date === e.date);
      if (fixed(e) || ![EDU, "Open"].includes(e.kind)) Object.assign(t, e);
      else if (s.exceptions?.[e.date]) Object.assign(t, empty(e));
    }
  for (let n of cycleYears(s)) {
    let rows = a.filter((e) => e.year === n),
      pool = c.lectures.filter(
        (l) =>
          (l.year === n || (!l.year && (old.get(l.id)?.year || 1) === n)) &&
          l.category !== LAB &&
          !rows.some((e) => fixed(e) && e.id === l.id),
      );
    let priority = (l) => rank.get(l.internalId) ?? 999;
    pool.sort((a, b) => priority(a) - priority(b));
    // Topological ordering, using the approved teaching date as the tie-breaker.
    let dependencies = new Map(),
      blocks = new Map(c.blocks.map((b) => [b.id, b]));
    for (let b of c.blocks) {
      let prefs = b.preferences || {};
      b.ids.forEach((id, i) =>
        dependencies.set(id, [
          ...(prefs.ordered === false ? [] : b.ids.slice(0, i)),
          ...(prefs.prerequisites || []).flatMap((k) => blocks.get(k).ids),
        ]),
      );
    }
    for (let [first, second] of c.mandatoryPairs || basePairs)
      for (let id of blocks.get(second).ids)
        dependencies.get(id).push(...blocks.get(first).ids);
    let pending = new Set(pool.map((l) => l.id)),
      sorted = [];
    while (pending.size) {
      let l = pool.find(
        (l) =>
          pending.has(l.id) &&
          !(dependencies.get(l.id) || []).some((id) => pending.has(id)),
      );
      check(l, "Unsatisfiable dependency order");
      pending.delete(l.id);
      sorted.push(l);
    }
    pool = sorted;
    let reviews = pool.filter((l) => l.format === "OR"),
      queue = pool.filter((l) => l.format !== "OR");
    let weeks = new Set(
      rows
        .filter((e) => fixed(e) && e.format === "FRD")
        .map((e) => week(e.date)),
    );
    for (let e of rows) {
      if (fixed(e) || !["Open", EDU, "Review"].includes(e.kind)) continue;
      let review = e.kind === "Review" || e.format === "OR";
      let index = 0;
      if (!review && queue[0]?.format === "FRD" && weeks.has(week(e.date))) {
        index = queue.findIndex((l) => !l.block && l.format !== "FRD");
        if (index < 0)
          index = queue.findIndex(
            (l, j) =>
              l.format !== "FRD" &&
              !queue.slice(0, j).some((x) => x.block === l.block) &&
              !(c.mandatoryPairs || basePairs).flat().includes(l.block),
          );
      }
      let l = review
        ? reviews.shift()
        : index < 0
          ? null
          : queue.splice(index, 1)[0];
      if (!l) {
        Object.assign(e, empty(e));
        continue;
      }
      let prev = reset ? null : old.get(l.id);
      Object.assign(e, {
        id: l.id,
        title: l.title,
        kind: EDU,
        format: l.format,
        presenter: prev?.presenter || "",
        note: prev?.note || "",
        conferenceInternalId: l.internalId,
      });
      if (l.format === "FRD") weeks.add(week(e.date));
    }
  }
  s.events = a.sort((a, b) => a.date.localeCompare(b.date));
  validate(s, true);
  return s;
}
function makeICS(s, revision, { includeNotes = false } = {}) {
  let out = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//WSU//Orthopaedics//EN",
    "CALSCALE:GREGORIAN",
    "X-WR-CALNAME:Wright State Orthopaedics",
  ];
  function clean(v) {
    return String(v || "")
      .replaceAll("\\", "\\\\")
      .replace(/\r\n?|\n/g, "\\n")
      .replace(/[,;]/g, (m) => "\\" + m);
  }
  function fold(line) {
    let result = "",
      n = 0;
    for (let c of line) {
      let size = new TextEncoder().encode(c).length;
      if (n + size > 75) {
        result += "\r\n ";
        n = 1;
      }
      result += c;
      n += size;
    }
    return result;
  }
  let stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  for (let cycle of cycleList(s)) for (let e of cycle.events) {
    if (["No conference", "Reserve", "Open", LAB].includes(e.kind)) continue;
    let d = e.date.replaceAll("-", ""),
      y = +d.slice(0, 4);
    let hour = e.date >= nth(y, 3, 0, 2) && e.date < nth(y, 11, 0, 1) ? 10 : 11;
    out.push(
      "BEGIN:VEVENT",
      "UID:" +
        clean(cycle.start + "-" + (e.conferenceInternalId || e.id)) +
        "@wsu-ortho",
      "DTSTAMP:" + stamp,
      "SEQUENCE:" + revision,
      "DTSTART:" + d + "T" + hour + "4500Z",
      "DTEND:" + d + "T" + (hour + 1) + (day(e.date) === 3 ? "4500Z" : "3000Z"),
      "SUMMARY:" +
        clean(
          e.kind === "Specialty radiology" ? "Radiology · " + e.title : e.title,
        ),
      "DESCRIPTION:" +
        clean(
          [e.kind === EDU ? e.id : "", e.presenter, includeNotes ? e.note : ""]
            .filter(Boolean)
            .join("\n"),
        ),
      "END:VEVENT",
    );
  }
  return [...out, "END:VCALENDAR", ""].map(fold).join("\r\n");
}

// Search open dates first so a routine refill leaves manual moves intact.
// Bound the number of trial calendars to keep the browser responsive.
function fillGaps(state) {
  const draft = structuredClone(state);
  const missing = validate(draft);
  const open = draft.events.filter(e => e.kind === "Open" && !fixed(e));
  if (!missing.length) return draft;
  if (missing.length > open.length) throw Error(
    "Need " + (missing.length-open.length) + " more open date(s). Release a reserve or unlock an empty date first."
  );
  const preferred = new Map(SEED.template.map(e => ["conference:"+e.id,e.date]));
  missing.sort((a,b)=>Number(!a.year)-Number(!b.year) ||
    (preferred.get(a.internalId)||"z").localeCompare(preferred.get(b.internalId)||"z"));
  let trials = 240;
  function visit(i) {
    if (i===missing.length) {
      try { validate(draft,true); return true; } catch { return false; }
    }
    const l=missing[i], original=preferred.get(l.internalId);
    const choices=open.filter(e=>e.kind==="Open" && (!l.year || l.year===e.year))
      .sort((a,b)=>Number(b.date===original)-Number(a.date===original));
    for (const e of choices) {
      if (--trials<0) return false;
      const old={...e};
      Object.assign(e,{kind:EDU,id:l.id,title:l.title,format:l.format,conferenceInternalId:l.internalId});
      if (visit(i+1)) return true;
      delete e.conferenceInternalId;
      Object.assign(e,old);
    }
    return false;
  }
  return visit(0) ? draft : null;
}

// Try source → target → third → source, nearest third date first.
function repairSwap(state,id,date) {
  const a=state.events;
  const eligible=e=>e.kind===EDU && !fixed(e) && e.format!=="OR";
  const i=a.findIndex(e=>e.id===id && eligible(e));
  const j=a.findIndex(e=>e.date===date && eligible(e));
  if(i<0 || j<0 || i===j || a[i].year!==a[j].year) return null;
  const distance=k=>Math.abs(Date.parse(a[k].date)-Date.parse(date));
  const options=a.map((e,k)=>k).filter(k=>k!==i && k!==j && eligible(a[k]) && a[k].year===a[i].year)
    .sort((x,y)=>distance(x)-distance(y));
  for(const k of options){
    const events=a.slice();
    for(const [from,to] of [[i,j],[j,k],[k,i]]) events[to]={...a[from],date:a[to].date};
    const trial={...state,events};
    try{validate(trial)}catch{continue}
    return structuredClone(trial);
  }
  return null;
}

const WORKSHOP_TARGET = 5;
function windowSize(days){
 check(Number.isInteger(days)&&days>=1&&days<=366,"Choose a whole number of days from 1 to 366");
 return days;
}
function reviewSlots(slots,exam,days,year,count=6){
 windowSize(days);
 check(/^\d{4}-\d\d-\d\d$/.test(exam)&&add(exam,0)===exam,"Enter a valid OITE date");
 const prior=slots.filter(e=>e.date<exam).sort((a,b)=>a.date.localeCompare(b.date));
 const available=prior.filter(e=>e.date>=add(exam,-days));
 if(available.length<count){
  const needed=prior.length>=count?Math.round((Date.parse(exam)-Date.parse(prior.at(-count).date))/86400000):null;
  throw Error("Year "+year+" has "+available.length+" of "+count+" review slots within "+days+" days. "+
    (needed?"Choose at least "+needed+" days for the requested slots.":"Check the exam date and protected sessions."));
 }
 return available;
}
// Overlay only teaching slots on the base cycle, preserving meetings and reserves.
function scheduleShape(s){
 const shape=calendar(s.start,s.flexible?[null,null]:s.exams,s.curriculum,s.reviewWindows).filter(e=>e.year<=(s.duration||2));
 if(s.manualBlank)for(const e of shape)if([EDU,"Review"].includes(e.kind))Object.assign(e,empty(e));
 for(const year of cycleYears(s)){
  const plan=s.reviewPlans?.[year];
  if(!plan)continue;
  check(yearOf(plan.exam,s.start)===year,"OITE date outside year "+year);
  const rows=shape.filter(e=>e.year===year && [EDU,"Review","Open"].includes(e.kind));
  const count=s.curriculum.lectures.filter(l=>l.year===year&&l.format==="OR").length;
  const eligible=new Set(reviewSlots(rows,plan.exam,plan.days,year,count).map(e=>e.date));
  check(Array.isArray(plan.dates)&&new Set(plan.dates).size===count&&plan.dates.length===count&&plan.dates.every(d=>eligible.has(d)),"Invalid OITE allocation");
  for(const row of rows){
   if(row.format==="OR" || row.kind==="Review")Object.assign(row,empty(row));
   if(plan.dates.includes(row.date))Object.assign(row,{kind:"Review",format:"OR"});
  }
 }
 return shape;
}
function planReviews(state,year,exam,days,requested){
 check(yearOf(exam,state.start)===year,"Choose an exam in academic year "+year);
 const s=structuredClone(state);
 const eligible=new Set(scheduleShape(s).filter(e=>e.year===year&&[EDU,"Open","Review"].includes(e.kind)).map(e=>e.date));
 const rows=s.events.filter(e=>e.year===year && e.kind!==LAB&&eligible.has(e.date)).sort((a,b)=>a.date.localeCompare(b.date));
 let reviews=rows.filter(e=>e.format==="OR");
 const bank=(s.curriculum.reviewBank??=[]);
 const count=requested??reviews.length;
 const capacity=reviews.length+bank.filter(r=>r.lecture.year===year).length;
 check(Number.isInteger(count)&&count>=0&&count<=capacity,"Choose 0 to "+capacity+" reviews.");
 const current=reviews.length;
 if(count<current){
  const remove=reviews.filter(e=>!fixed(e)).reverse().slice(0,current-count);
  check(remove.length===current-count,"Cannot remove protected OITE reviews");
  for(const e of remove){
   const i=s.curriculum.lectures.findIndex(l=>l.id===e.id&&l.format==="OR"&&!l.block);
   check(i>=0,"Only standalone reviews can be set aside.");
   bank.push({lecture:s.curriculum.lectures.splice(i,1)[0],event:structuredClone(e),index:i});
   Object.assign(e,empty(e))
  }
  reviews=rows.filter(e=>e.format==="OR");
 }
 while(reviews.length<count){
  const i=bank.findLastIndex(r=>r.lecture.year===year);
  const entry=bank.splice(i,1)[0];
  const slot=rows.find(e=>e.kind==="Open"&&!fixed(e)&&e.date===entry.event.date)||rows.find(e=>e.kind==="Open"&&!fixed(e));
  check(slot,"Open another teaching date to bring back a review.");
  s.curriculum.lectures.splice(entry.index,0,entry.lecture);
  Object.assign(slot,entry.event,{date:slot.date});reviews.push(slot);
 }
 if(!bank.length)delete s.curriculum.reviewBank;
 const start=add(exam,-windowSize(days));
 const inside=e=>e.date>=start&&e.date<exam;
 const displaced=reviews.filter(e=>!inside(e));
 const locked=displaced.find(fixed);
 check(!locked,"Protected OITE review outside window on "+locked?.date);
 const slots=reviewSlots(rows.filter(e=>!fixed(e)||e.format==="OR"),exam,days,year,count);
 const choices=slots.filter(e=>e.format!=="OR").reverse();
 const needed=displaced.length;
 let attempts=0,last="";
 function search(index,picked){
  if(picked.length<needed){
   for(let j=index;j<=choices.length-(needed-picked.length)&&attempts<160;j++){
    const result=search(j+1,[...picked,choices[j]]);
    if(result)return result;
   }
   return null;
  }
  attempts++;
  const dates=[...reviews.filter(inside),...picked].map(e=>e.date).sort();
  const plan={exam,days,dates};
  const byDate=new Map(rows.map(e=>[e.date,e]));
  const shifted=picked.slice().reverse();
  const moves=new Map();
  for(let i=0;i<needed;i++){
   const from=displaced[i], to=shifted[i];
   moves.set(from.date,to.kind==="Open"?empty(from):{...to,date:from.date});
   moves.set(to.date,{...from,date:to.date});
  }
  // Keep review numbering chronological unless a fixed assignment prevents it.
  const movable=reviews.filter(e=>!fixed(e));
  let pos=0;
  for(const date of dates)if(!fixed(byDate.get(date)))moves.set(date,{...movable[pos++],date});
  const trial={...s,reviewPlans:{...s.reviewPlans,[year]:plan},events:s.events.map(e=>e.kind===LAB?e:moves.get(e.date)||e)};
  try{validate(trial);return trial}catch(err){last=err.message;return null}
 }
 const result=search(0,[]);
 check(result,"No compatible review arrangement found. Try a wider window. "+last);
 return result;
}
function chiefNames(names){
 check(Array.isArray(names),"Invalid chief roster");
 const roster=names.map(n=>n.trim().replace(/\s+/g," ")).filter(Boolean);
 check(roster.every(n=>n.length<=100)&&new Set(roster.map(n=>n.toLowerCase())).size===roster.length,"Use distinct chief names up to 100 characters");
 return roster;
}
function assignChiefs(state,year,names,rebalance=false){
 const roster=chiefNames(names);
 const s=structuredClone(state);
 const rounds=s.events.filter(e=>e.year===year&&e.kind===EDU&&e.format==="GR").sort((a,b)=>a.date.localeCompare(b.date));
 check(rounds.length>=2*roster.length&&rounds.length<=3*roster.length,
  rounds.length+" grand rounds need "+Math.ceil(rounds.length/3)+" to "+Math.floor(rounds.length/2)+" chiefs for 2–3 sessions each.");
 const count=new Map(roster.map(n=>[n,0])),pending=[];
 for(const e of rounds){
  if(!fixed(e)&&(rebalance||!e.presenter?.trim())){pending.push(e);continue}
  const name=roster.find(n=>n.toLowerCase()===e.presenter?.trim().toLowerCase());
  check(name,e.id+" on "+e.date+" needs a roster match. Check the presenter or protection setting.");
  count.set(name,count.get(name)+1);
  check(count.get(name)<=3,name+" already has more than three assignments.");
 }
 let previous=null;
 for(const e of rounds){
  if(pending.includes(e)){
   const name=roster.slice().sort((a,b)=>count.get(a)-count.get(b)||Number(a===previous)-Number(b===previous))[0];
   e.presenter=name;
   count.set(name,count.get(name)+1);
  }
  previous=e.presenter;
 }
 check([...count.values()].every(n=>n>=2&&n<=3),"Existing assignments prevent a balanced roster. Try rebalancing unlocked sessions.");
 s.chiefs={...s.chiefs,[year]:roster};
 validate(s);
 return s;
}

// Compare stable identities so renumbering is an edit, not deletion plus insertion.
function draftDiff(from,to) {
  if(from.otherCycles||to.otherCycles){
    const prev=new Map(cycleList(from).map(x=>[x.start,x])),next=new Map(cycleList(to).map(x=>[x.start,x]));
    const result=[];
    for(const y of new Set([...prev.keys(),...next.keys()])){
      const a=prev.get(y),b=next.get(y);
      if(!a||!b)result.push({group:"Academic cycles",label:y+"–"+cycleEnd(a||b),changes:[b?"Added":"Removed"]});
      else result.push(...draftDiff(a,b).map(r=>({...r,label:y+" · "+r.label})));
    }
    return result;
  }
  const lines=[];
  function canonical(x) {
    if(Array.isArray(x))return x.map(canonical);
    if(x&&typeof x==="object")return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));
    return x;
  }
  const same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
  const compare=(group,prev,next,identity)=>{
    const a=new Map(prev.map(e=>[identity(e),e])),b=new Map(next.map(e=>[identity(e),e]));
    for(const key of new Set([...a.keys(),...b.keys()])){
      const old=a.get(key),now=b.get(key);
      if(same(old,now))continue;
      const e=now||old;
      const changes=[];
      if(!old||!now)changes.push((now?"Added":"Removed")+(e.date?" "+e.date:""));
      else for(const field of new Set([...Object.keys(old),...Object.keys(now)])){
        if(same(old[field],now[field]))continue;
        if(["date","presenter","id","status","locked","format","year","kind","title","name"].includes(field))
          changes.push(field+" · "+(old[field]??"—")+" → "+(now[field]??"—"));
        else changes.push(field+" changed");
      }
      lines.push({group,label:e.id+" · "+(e.title||e.name||""),changes});
    }
  };
  compare("Calendar",from.events,to.events,e=>e.conferenceInternalId||e.id);
  for(const field of ["lectures","blocks"]){
    const a=from.curriculum[field],b=to.curriculum[field];
    compare(field==="blocks"?"Blocks":"Curriculum",a,b,e=>e.internalId||e.id);
    if(!same(a.map(e=>e.internalId),b.map(e=>e.internalId)))lines.push({group:"Inventory",label:field,changes:["Order or membership changed"]});
  }
  for(const [a,b,exclude] of [[from,to,["events","revision","curriculum"]],[from.curriculum,to.curriculum,["blocks","lectures"]]]){
    for(const k of new Set([...Object.keys(a),...Object.keys(b)])) if(!exclude.includes(k)&&!same(a[k],b[k]))
      lines.push({group:"Settings",label:k,changes:["Updated"]});
  }
  return lines;
}

// Keep protected meetings, review windows and completed work intact.
function clearPlacements(state,year=0){
 const next=structuredClone(state);
 const cleared=new Set();
 next.events=next.events.map(e=>{
  if(e.kind!==EDU||fixed(e)||e.format==="OR"||(year&&year!==e.year))return e;
  cleared.add(e.id);return empty(e);
 });
 for(const l of next.curriculum.lectures)if(cleared.has(l.id)&&["FC","DL","FRD","PP","CL"].includes(l.format))l.format="";
 validate(next);return next;
}
function proposeSchedule(state,rebuild=false){
 const next=structuredClone(state);
 const manual=new Set(next.curriculum.lectures.filter(l=>l.format==="PD").map(l=>l.id));
 const kept=new Map(next.events.filter(e=>manual.has(e.id)).map(e=>[e.id,structuredClone(e)]));
 for(const e of next.events)if(kept.has(e.id))e.locked=true;
 const candidate=rebuild||((next.flexible||next.manualBlank)&&!next.events.some(e=>e.kind===EDU&&e.format!=="OR"))?optimize(next):fillGaps(next);
 check(candidate,"Could not fill the gaps without moving existing sessions. Try Rebuild schedule.");
 candidate.events=candidate.events.map(e=>manual.has(e.id)?kept.get(e.id)||empty(e):e);
 validate(candidate);return candidate;
}

// An older draft with no duration represents its original two academic years.
function cycleYears(s){return s.duration===1?[1]:[1,2]}
function cycleEnd(s){return s.start+cycleYears(s).length}
function cycleList(s){
 const {otherCycles=[],...active}=s;
 const list=[active,...otherCycles].sort((a,b)=>a.start-b.start);
 list.forEach((x,i)=>{
  check(Number.isInteger(x.start)&&x.start>=1001&&x.start<=9996&&[1,2].includes(x.duration??2)&&!x.otherCycles,"Invalid academic cycle");
  check(!i||cycleEnd(list[i-1])<=x.start,"Academic cycles cannot overlap. Open the existing cycle or choose another July.");
 });
 return list;
}
function switchCycle(s,start){
 const list=cycleList(s),next=list.find(x=>x.start===start);
 check(next,"Unknown academic cycle");
 if(start===s.start)return s;
 return structuredClone({...next,revision:s.revision,otherCycles:list.filter(x=>x!==next)});
}
function newCycle(s,start,duration,first=false){
 const list=first?[]:cycleList(s);
 const next={start,duration,revision:s.revision,flexible:true,otherCycles:list,events:[]};
 cycleList(next);
 const c=next.curriculum=structuredClone(s.curriculum);
 for(const r of [...(c.reviewBank||[])].reverse())c.lectures.splice(r.index,0,r.lecture);
 c.reviewBank=[];
 next.events=scheduleShape(next);
 for(let i=c.lectures.length-1;i>=0;i--){
  const l=c.lectures[i];
  if(l.format==="OR"){
   delete l.oiteSpecialties;
   c.reviewBank.push({index:i,lecture:l,event:{year:l.year,kind:EDU,id:l.id,title:l.title,format:l.format,status:"Scheduled",locked:false,presenter:"",note:"",conferenceInternalId:l.internalId}});
   c.lectures.splice(i,1);
  }else if(["FC","DL","FRD","PP","CL"].includes(l.format))l.format="";
 }
 validate(next);
 return structuredClone(next);
}
function syncTeaching(s,prior){
 if(!s.otherCycles?.length||s.start!==prior.start)return;
 const old=new Map(prior.curriculum.lectures.map(l=>[l.internalId,l]));
 const changes=new Map();
 for(const l of s.curriculum.lectures){
  const prev=old.get(l.internalId);
  if(!prev)continue;
  const patch={};
  for(const k of ["objectives","prep","recommendedLiterature","oite","detail"])
   if(l[k]!==prev[k])patch[k]=l[k];
  if(Object.keys(patch).length)changes.set(l.internalId,patch);
 }
 for(const c of s.otherCycles)for(const l of c.curriculum.lectures){
  if(changes.has(l.internalId))Object.assign(l,changes.get(l.internalId));
 }
}
function checkCycles(s){
 for(const cycle of cycleList(s))validate(cycle);
}

function clearTeaching(s,year=0){
 const next=structuredClone(s);
 const ids=new Set(next.curriculum.lectures.filter(l=>l.category==="Core"||l.block).map(l=>l.id));
 next.events=next.events.map(e=>e.kind===EDU&&ids.has(e.id)&&e.format!=="OR"&&!fixed(e)&&(!year||year===e.year)?empty(e):e);
 validate(next);return next;
}
function clearWholeCycle(s){
 check(!s.events.some(e=>fixed(e)&&[EDU,LAB].includes(e.kind)),"Unlock protected assignments and reopen completed sessions before clearing the whole calendar.");
 const next=newCycle(s,s.start,s.duration||2,true);
 next.otherCycles=structuredClone(s.otherCycles||[]);
 if(!next.otherCycles.length)delete next.otherCycles;
 next.flexible=!!s.flexible;next.manualBlank=true;
 if(s.exams)next.exams=structuredClone(s.exams);
 if(s.reviewWindows)next.reviewWindows=structuredClone(s.reviewWindows);
 next.events=scheduleShape(next);
 const recurring=new Map(s.events.filter(e=>![EDU,LAB,"Open","Reserve"].includes(e.kind)).map(e=>[e.date,e]));
 next.events=next.events.map(e=>recurring.get(e.date)?.kind===e.kind?structuredClone(recurring.get(e.date)):e);
 validate(next);return next;
}

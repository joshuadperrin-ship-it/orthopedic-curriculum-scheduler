const offline = sandbox || (!remote && location.protocol === "file:"),
  key = sandbox ? "wsu-stage-local:" + location.pathname : "wsu-candidate-v1";
let role = offline ? "local" : "guest",
  changed = false,
  month = "",
  undoStack = [],
  account = "";
const clone = structuredClone;
let savedDraft=null,saving=false,agendaMode=false,editNumber=0;
function reviewDraft(from,to,title,applyLabel,applyFn){
 const lines=draftDiff(from,to);
 const groups=[...new Set(lines.map(l=>l.group))];
 const dialog=modal(title,'<p>'+ (lines.length ? "Review the differences below. Changes affect the draft only." : "No differences found.")+'</p>'+
 groups.map(g=>{const section=lines.filter(l=>l.group===g);return '<details open class="changeList"><summary>'+esc(g)+' · '+section.length+'</summary>'+section.map(l=>'<p><b>'+esc(l.label)+'</b><br>'+l.changes.map(esc).join('<br>')+'</p>').join('')+'</details>'}).join(''));
 if(applyFn&&lines.length){
  const b=document.createElement("button");b.textContent=applyLabel;b.className="primary";
  const version=editNumber;
  b.onclick=()=>attempt(()=>{check(version===editNumber,"The draft changed. Review again.");applyFn();dialog.close()});
  dialog.append(b);
 }
}
function reviewUnsaved(){
 if(!savedDraft)return;
 reviewDraft(savedDraft,integrationBackup().schedule,"Changes since "+(rev?"revision "+rev:"opening the template"),"Save draft",storeDraft);
}
function showLogin(){
  navigate("admin");
  $("email").focus();
  $("email").scrollIntoView({block:"center"});
}
function status() {
  const guest=role==="guest";
  $("schedulerLogin").hidden=!guest;
  const save=document.querySelector('[onclick="storeDraft()"]');
  save.disabled=saving;
  save.textContent=saving?"Saving…":"Save draft";
  if($("checkChanges"))$("checkChanges").hidden=!changed||guest;
  $("statusLine").setAttribute("role","status");
  document.querySelector('[onclick="storeDraft()"]').hidden=guest||role==="viewer";
  document.querySelector('[onclick="historyPanel()"]').hidden=guest;
  if(guest){
    $("statusLine").textContent="Preview only · Sign in to load your saved schedule";
    return;
  }
  $("statusLine").textContent =
    (offline
      ? "Offline · browser storage"
      : account + " · " + role + " · shared schedule") +
    (rev ? "  /  revision " + rev : "  /  No saved draft yet") +
    (changed ? " · Unsaved changes" : "");
}
function dirty() {
  editNumber++;
  changed = true;
  status();
}
window.onbeforeunload = (e) => {
  if (changed) {
    e.preventDefault();
    e.returnValue = true;
  }
};
async function request(path, body) {
  if (remote) return supabaseRequest(path, body);
  const r = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const v = await r.json();
  check(r.ok, v.error);
  return v;
}
function attempt(fn) {
  return Promise.resolve()
    .then(fn)
    .catch((e) => alert(e.message));
}
function editor() {
  check(
    ["local", "admin", "editor"].includes(role),
    "Sign in with editing privileges",
  );
}
function loadState(input) {
  let prior = data?.state,
    prev = clone(PAIRS);
  try {
    let s = clone(input),
      c = s.curriculum;
    PAIRS.splice(0, PAIRS.length, ...(c?.mandatoryPairs || basePairs));
    let v = snapshot(s);
    validate(v.state);
    validatePreferences(v.blocks);
    check(!v.audit.errors.length, v.audit.errors.join(", "));
    let prefs = v.state.curriculum.settings;
    if (prefs) {
      Object.assign(referenceSettings, {
        specialties: prefs.specialties,
        expectations: prefs.expectations,
      });
      Object.assign(formats, prefs.formats);
      Object.assign(teachingDefaults, prefs.preparation);
      let rows = Object.values(prefs.specialties);
      if (rows.length)
        specialtyList.splice(
          0,
          specialtyList.length,
          ...rows
            .sort((a, b) => a.order - b.order)
            .map((r) => [
              r.code,
              canonicalSpecialties.find((x) => x[0] === r.code)[1],
              r.color,
            ]),
        );
    }
    accept(v);
    drawMonth();
    status();
  } catch (e) {
    PAIRS.splice(0, PAIRS.length, ...prev);
    if (prior) accept(snapshot(prior));
    throw e;
  }
}
function temporaryCommit(s, replace = false) {
  editor();
  let prev = data.state;
  if (replace) {
    const migrated = IdentityMigration.migrate({
      curriculum: s.curriculum,
      schedule: s,
    });
    s = migrated.schedule;
    s.curriculum = migrated.curriculum;
  }
  if (!replace) {
    s.curriculum.settings = integrationSettings();
    s.curriculum.mandatoryPairs = clone(PAIRS);
  }
  for (let e of s.events) {
    let l = s.curriculum.lectures.find((l) => l.id === e.id);
    if (l) {
      e.title = l.title;
      e.format = l.format;
    }
  }
  loadState(s);
  undoStack.push(prev);
  if (undoStack.length > 15) undoStack.shift();
  dirty();
  $("undoDraft").disabled = false;
}
async function saveLibrary(s) {
  temporaryCommit(s);
}
function call(name, arg, done) {
  if (name === "getState") return location.reload();
  if (name === "detail")
    return done(SEED.lectures.find((l) => l.id === arg)?.detail || "");
  attempt(() => {
    check(name === "change", "Use recovery to reload");
    temporaryCommit(apply(clone(data.state), arg));
  });
}
function backup() {
  download(
    "Wright-State-" + data.state.start + "-r" + rev + ".json",
    JSON.stringify(integrationBackup()),
    "application/json",
  );
}
async function startApp() {
  let v = offline
    ? JSON.parse(localStorage.getItem(key) || "{}")
    : await request("state");
  if (!offline) {
    check(["guest","admin","viewer","editor"].includes(v?.role),"Unknown account status");
    check(v.role==="guest" || (Number.isInteger(v.rev) && v.rev>=0 && Boolean(v.state)===(v.rev>0)), "Saved schedule response was incomplete. Reload to retry.");
    role = v.role;
    account = v.name || "Signed out";
  }
  rev = v.rev || 0;
  let initial = snapshot({
    start: 2027,
    events: clone(original.template),
    revision: 0,
  }).state;
  loadState(v.state || phase2Merge(initial).s);
  savedDraft=integrationBackup().schedule;
  $("team").innerHTML = offline
    ? "Offline copy · Download a backup before switching browsers. Shared permissions and publishing require a server."
    : "<b>" +
      esc(account) +
      " · " +
      role +
      "</b> " +
      (role === "admin"
        ? '<button onclick="users()">Users & chief handoff</button>'
        : "");
  if (offline) {
    for (let el of $("email").parentElement.querySelectorAll("input,button"))
      if (
        ["email", "password"].includes(el.id) ||
        [
          "Sign in",
          "Sign out",
          "Publish calendar",
          "Calendar subscription URL",
        ].includes(el.textContent)
      )
        el.hidden = true;
  }
  $("page-exports").insertAdjacentHTML(
    "afterbegin",
    '<button onclick="ics()">Download ICS</button><button onclick="ics(true)">Private ICS with notes</button><button onclick="exportIt()">Schedule CSV</button><button onclick="historyPanel()">Restore backup</button>',
  );
  if (role==="guest") {
    $("team").textContent="Sign in with your existing scheduler account.";
    $("team").after($("email").parentElement);
    $("email").autocomplete="username";
    $("password").autocomplete="current-password";
    $("password").onkeydown=e=>{if(e.key==="Enter")login()};
    for(const button of $("email").parentElement.querySelectorAll("button")){
      button.hidden=button.textContent.trim()!=="Sign in";
    }
  }
  $("team").insertAdjacentHTML("beforeend",'<p><button onclick="annualPlanning()">Annual planning</button> · Chiefs, workshops and OITE</p>');
  for(const n of [1,2]) $("o"+n).insertAdjacentHTML("afterend",'<label> Y'+n+' review days <input style="width:5em" type="number" id="window'+n+'" value="14" min="1" max="366"></label>');
  $("start").value = data.state.start + 2;
  navigate(role === "guest" ? "admin" : "schedule");
}
function storeDraft() {
  return attempt(async () => {
    editor();
    if(saving)return;
    saving=true;status();
    const version=editNumber;
    try {
    let source = data.state;
    let s = integrationBackup().schedule;
    validate(s);
    check(
      integrationChecks(s, PAIRS).every((x) => x[1] === "PASS"),
      "Run Curriculum tools → integration validation before saving",
    );
    s.revision = rev + 1;
    if (offline) {
      let prior = JSON.parse(localStorage.getItem(key) || "{}");
      check(
        (prior.rev || 0) === rev,
        "Newer version exists. Export your changes and reload.",
      );
      localStorage.setItem(
        key,
        JSON.stringify({ rev: rev + 1, state: s, previous: prior.state }),
      );
    } else {
      const result = await request("save", { rev, state: s });
      check(
        result?.rev === s.revision,
        "Unexpected save revision. Reload after exporting your work.",
      );
    }
    rev = s.revision;
    data.state.revision = rev;
    savedDraft=clone(s);
    changed = source !== data.state || editNumber!==version;
    }finally{saving=false;status()}
  });
}
function login() {
  attempt(async () => {
    await request("login", {
      email: $("email").value,
      password: $("password").value,
    });
    location.reload();
  });
}
function logout() {
  attempt(async () => {
    check(!saving,"A save is still in progress.");
    if(changed&&!confirm("Discard unsaved changes and sign out? Cancel to save or download a backup first."))return;
    await request("logout", {});
    changed = false;
    location.reload();
  });
}
function users() {
  attempt(async () => {
    let list = await request("users");
    let d = modal(
      "Chief handoff",
      "<p>Create the incoming chief as an admin. Confirm their access, then have them demote or disable the outgoing account. Download a JSON backup and rotate the calendar link when needed.</p>" +
        list.map((x) => esc(x.name) + " · " + x.role).join("<br>") +
        '<form><input required type=email placeholder="Email"><select><option>viewer</option><option>editor</option><option>admin</option><option>disabled</option></select><input type=password placeholder="New password or blank"><button>Update account</button></form><button id="rotate">Rotate feed URL</button>',
    );
    if (remote) {
      d.querySelector("input[type=password]").hidden = true;
      d.querySelector("p").textContent =
        "Use an existing confirmed Supabase account. Grant the incoming chief admin access, verify their login, then disable the outgoing account. Rotate the calendar link as needed.";
    }
    d.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      let [name, r, p] = e.target.elements;
      attempt(async () => {
        await request("users", {
          email: name.value,
          role: r.value,
          password: p.value,
        });
        d.close();
        users();
      });
    };
    d.querySelector("#rotate").onclick = () =>
      attempt(async () => {
        if (confirm("Invalidate existing subscriptions?")) {
          await request("rotate", {});
          feedLink();
        }
      });
  });
}
function historyPanel() {
  attempt(async () => {
    let local = offline && JSON.parse(localStorage.getItem(key) || "{}");
    let list = offline
      ? local.previous
        ? [{ rev: rev - 1, name: "Previous save" }]
        : []
      : await request("history");
    let d = modal(
      "Backup and recovery",
      '<button onclick="backup()">Download current JSON</button><p>Restore into the draft. Save separately to commit.</p><input type=file accept=".json"><div>' +
        list
          .map(
            (x) =>
              '<p><button data-rev="' +
              x.rev +
              '">Restore r' +
              x.rev +
              "</button> " +
              esc(x.name) +
              " " +
              esc(x.at) +
              "</p>",
          )
          .join("") +
        "</div>",
    );
    function restore(v) {
      editor();
      let row = Array.isArray(v) && v.length === 1 ? v[0] : v;
      let s = row.schedule || row.draft || row;
      check(s.curriculum && s.events, "Missing curriculum or schedule");
      const migrated=IdentityMigration.migrate({curriculum:s.curriculum,schedule:s});
      const next=migrated.schedule;next.curriculum=migrated.curriculum;
      validate(next);
      reviewDraft(integrationBackup().schedule,next,"Review recovery · "+next.start+"–"+(next.start+2),"Restore into draft",()=>{
        temporaryCommit(next,true);d.close();navigate("schedule");
      });
    }
    d.querySelector("input").onchange = (e) =>
      attempt(async () => restore(JSON.parse(await e.target.files[0].text())));
    d.querySelectorAll("[data-rev]").forEach(
      (b) =>
        (b.onclick = () =>
          attempt(async () =>
            restore(
              offline
                ? local.previous
                : await request("history/" + b.dataset.rev),
            ),
          )),
    );
  });
}
function roll() {
  attempt(() => {
    editor();
    check(role !== "editor", "An administrator must start a new cycle");
    let y = +$("start").value,
      exams =
        $("mode").value === "template" ? null : [$("o1").value, $("o2").value];
    check(exams || y === 2027, "Template is for 2027 only");
    let next = optimize(data.state, y, exams, true, exams ? [Number($("window1").value),Number($("window2").value)] : undefined);
    if (
      confirm(
        "Start " +
          y +
          "–" +
          (y + 2) +
          " with " +
          next.events.length +
          " dates? Completion, locks, presenters and afternoon dates reset. Current cycle remains in saved history if previously saved.",
      )
    ) {
      temporaryCommit(next);
      navigate("schedule");
    }
  });
}
function reviewChanges(source,next,label,parent){
  const before=new Map(source.events.map(e=>[e.id,e.date]));
  const diff=next.events.filter(e=>e.kind===EDU && before.get(e.id)!==e.date);
  if(!diff.length)return alert("All morning sessions are scheduled. No dates changed.");
  const moves=diff.filter(e=>before.has(e.id)).length;
  const d=modal(label, '<p>'+ (diff.length-moves)+' newly assigned · '+moves+' moved</p>'+
    '<button class="primary">Apply to draft</button>'+
    diff.map(e=>'<p><b>'+esc(e.id)+'</b> · '+esc(before.get(e.id)||"Unassigned")+' → '+esc(e.date)+'<br>'+esc(e.title)+'</p>').join(''));
  d.querySelector('.primary').onclick=()=>attempt(()=>{
    check(source===data.state,"Schedule changed. Review again.");
    temporaryCommit(next);d.close();parent?.close();
  });
}
function reflow(rebuild=false){
  attempt(()=>{
    const source=data.state;
    const filled=rebuild?null:fillGaps(source);
    const next=filled||optimize(source);
    reviewChanges(source,next,filled?"Fill open dates":"Review regenerated schedule");
  });
}
function findSession(){
  const d=modal("Find a session",'<input type="search" placeholder="ID, title, presenter or date" style="width:100%"><div class="results"></div>');
  const input=d.querySelector("input"),results=d.querySelector(".results");
  input.oninput=()=>{
    results.replaceChildren();
    const q=input.value.trim().toLowerCase();
    for(const e of data.state.events.filter(e=>e.kind!=="No conference" &&
      [e.id,e.title,e.presenter,e.kind,e.date].join(" ").toLowerCase().includes(q)).slice(0,40)){
      const b=document.createElement("button");
      b.textContent=e.date+" · "+([EDU,LAB].includes(e.kind)?e.id+" · ":"")+e.title;
      b.onclick=()=>{d.close();month=e.date.slice(0,7);drawMonth();sessionPanel(e)};
      results.append(b);
    }
    if(!results.children.length)results.textContent="No matching dates";
  };
  input.oninput();input.focus();
}
function drawMonth() {
  let s = data.state,
    a = s.events,
    missing = validate(s),
    start = s.start + "-07",
    end = s.start + 2 + "-06";
  if (month < start || month > end) month = start;
  let panel = $("planner");
  panel.innerHTML =
    '<div class="bar"><button id="backMonth">‹</button><input type=month min="' +
    start +
    '" max="' +
    end +
    '" value="' +
    month +
    '"><button id="nextMonth">›</button><button class="primary" onclick="reflow()">Auto-schedule</button><button onclick="reflow(true)">Rebuild schedule</button><button onclick="findSession()">Find session</button><button id="customCalendarButton">Custom calendars</button><button id="annualButton">Annual planning</button><button id="undoDraft">Undo</button><button onclick="ics()">ICS</button><button onclick="navigate(\'admin\')">Cycle & team</button></div><p>' +
    a.filter((e) => e.kind === EDU).length +
    " assigned · " +
    missing.length +
    " unassigned · " +
    a.filter(fixed).length +
    ' protected · Eastern time</p><p>Auto-schedule fills gaps first. Rebuild can move unlocked sessions. Review every change before applying it.</p><div class="grid"></div>';
  const bar=panel.querySelector(".bar");
  const toggle=document.createElement("button");
  toggle.textContent=agendaMode?"Month view":"Agenda view";
  toggle.onclick=()=>{agendaMode=!agendaMode;drawMonth()};
  $("nextMonth").after(toggle);
  const checkButton=document.createElement("button");checkButton.id="checkChanges";
  checkButton.textContent="Review changes";checkButton.hidden=!changed||role==="guest";
  checkButton.onclick=reviewUnsaved;bar.append(checkButton);
  const grid=panel.querySelector(".grid");
  const visible=a.filter(x=>x.date.startsWith(month)&&!["No conference","Reserve","Open"].includes(x.kind));
  grid.classList.toggle("agenda",agendaMode);
  const caption=document.createElement("div");caption.className="monthCaption";
  caption.textContent="Academic year "+(s.start+yearOf(month+"-01",s.start)-1)+"–"+(s.start+yearOf(month+"-01",s.start))+" · "+visible.length+" events this month";
  grid.before(caption);
  if(agendaMode&&!visible.length)grid.textContent="No scheduled events this month.";
  for (let name of ["Monday", "Tuesday", "Wednesday", "Thursday"])
    grid.insertAdjacentHTML("beforeend", '<b class="heading">' + name + "</b>");
  for (let e of a.filter((x) => x.date.startsWith(month) && x.kind !== LAB)) {
    if(agendaMode&&!visible.some(x=>x.date===e.date))continue;
    let box = document.createElement("div");
    box.className = "slot";
    box.style.gridColumn = day(e.date);
    box.dataset.date = e.date;
    box.innerHTML =
      "<b>" +
      new Date(e.date + "T12:00:00Z").toLocaleDateString("en-US", {
        weekday: "short",
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }) +
      "</b>";
    for (let x of [
      e,
      ...a.filter((z) => z.date === e.date && z.kind === LAB),
    ]) {
      if(agendaMode&&!visible.includes(x))continue;
      let b = document.createElement("button");
      b.className = fixed(x) ? "held" : x.kind === EDU ? "teach" : "";
      b.draggable = x.kind === EDU && !fixed(x) && x.format !== "OR";
      b.innerHTML =
        "<small>" +
        esc(
          (fixed(x) ? "Protected · " : "") +
            ([EDU, LAB].includes(x.kind) ? x.id + " · " + x.format : x.kind),
        ) +
        "</small>" +
        esc(x.title === x.kind ? "" : x.title) +
        "<small>" +
        esc(x.presenter) +
        "</small>";
      if(agendaMode){
        const time=document.createElement("small");
        time.textContent=x.kind===LAB?"Afternoon · Time TBD":day(x.date)===3?"6:45–7:45 AM ET":"6:45–7:30 AM ET";
        b.prepend(time);
      }
      b.ondragstart = (ev) => ev.dataTransfer.setData("text/plain", x.id);
      b.onclick = () => sessionPanel(x);
      box.append(b);
    }
    box.ondragover = (ev) => {
      ev.preventDefault();
      box.classList.add("over");
    };
    box.ondragleave = () => box.classList.remove("over");
    box.ondrop = (ev) => {
      ev.preventDefault();
      box.classList.remove("over");
      moveSession(ev.dataTransfer.getData("text/plain"), e.date);
    };
    grid.append(box);
  }
  let jump = (m) => {
    if (m >= start && m <= end) month = m;
    drawMonth();
  };
  panel.querySelector("input").onchange = (e) => jump(e.target.value);
  $("customCalendarButton").onclick=()=>attempt(async()=>{
    if(!window.openCustomCalendars) await import("./custom/custom.js");
    await window.openCustomCalendars();
  });
  $("annualButton").onclick=()=>annualPlanning(yearOf(month+"-01",s.start));
  $("backMonth").disabled=month===start;
  $("nextMonth").disabled=month===end;
  $("backMonth").setAttribute("aria-label","Previous month");
  $("nextMonth").setAttribute("aria-label","Next month");
  $("backMonth").onclick = () => jump(add(month + "-01", -1).slice(0, 7));
  $("nextMonth").onclick = () => jump(add(month + "-01", 32).slice(0, 7));
  $("undoDraft").disabled = !undoStack.length;
  $("undoDraft").onclick = () => {
    if (undoStack.length) {
      loadState(undoStack.pop());
      dirty();
    }
  };
}
function moveSession(id, date, d) {
  attempt(() => {
    let target = data.state.events.find(
      (e) => e.date === date && e.kind !== LAB,
    );
    check(
      target && [EDU, "Open"].includes(target.kind),
      "Choose a teaching date",
    );
    if (target.id === id) return;
    let s;
    try {
      s=apply(clone(data.state),{type:"move",id,date,swap:true});
      validate(s);
    } catch(error) {
      const alternative=repairSwap(data.state,id,date);
      if(alternative)return reviewChanges(data.state,alternative,"Three-way swap · "+error.message,d);
      throw error;
    }
    if (
      target.kind === EDU &&
      !confirm("Swap " + id + " with " + target.id + " on " + date + "?")
    )
      return;
    temporaryCommit(s);
    d?.close();
  });
}
function sessionPanel(e) {
  let d = modal(
    e.date + " · " + e.title,
    "<p>" +
      esc(
        e.kind +
          " · " +
          (e.kind === LAB
            ? "Afternoon time TBD"
            : day(e.date) === 3
              ? "6:45–7:45 AM"
              : "6:45–7:30 AM"),
      ) +
      "</p><p>" +
      esc(e.note) +
      "</p>",
  );
  function button(title, fn) {
    let b = document.createElement("button");
    b.textContent = title;
    b.onclick = () => attempt(fn);
    d.append(b);
  }
  function change(type, presenter) {
    if (role === "editor" && fixed(e))
      throw Error("Administrator access required to change protected sessions");
    temporaryCommit(apply(clone(data.state), { type, id: e.id, presenter }));
    d.close();
  }
  if ([EDU, LAB].includes(e.kind))
    button("Teaching details", () => details(e.id));
  if (e.kind === "No conference") return;
  if (e.kind === "Reserve" && !fixed(e))
    button("Release reserve", () => {
      let reason = prompt("Reason for using this reserve date");
      if (!reason?.trim()) return;
      let s = clone(data.state);
      (s.exceptions ??= {})[e.date] = reason;
      Object.assign(
        s.events.find((x) => x.id === e.id),
        empty(e),
      );
      temporaryCommit(s);
      d.close();
    });
  if (data.state.exceptions?.[e.date]) {
    let note = document.createElement("p");
    note.textContent = "Override · " + data.state.exceptions[e.date];
    d.append(note);
    if (e.kind === "Open" && !fixed(e))
      button("Reinstate reserve", () => {
        let s = clone(data.state);
        delete s.exceptions[e.date];
        Object.assign(
          s.events.find((x) => x.id === e.id),
          scheduleShape(s).find(
            (x) => x.date === e.date,
          ),
        );
        temporaryCommit(s);
        d.close();
      });
  }
  button(e.locked ? "Unlock" : "Protect", () => change("lock"));
  button(e.status === "Completed" ? "Reopen" : "Complete", () =>
    change("complete"),
  );
  if (fixed(e)) return;
  button("Presenter", () => {
    let p = prompt("Presenter", e.presenter);
    if (p !== null) change("presenter", p);
  });
  if (e.kind === EDU && e.format !== "OR") {
    let input = document.createElement("input");
    input.type = "date";
    input.value = e.date;
    d.append(input);
    button("Move or swap", () => moveSession(e.id, input.value, d));
    button("Find compatible dates", () => {
      const source = data.state;
      let candidates = source.events.filter(
        (x) =>
          x.year === e.year &&
          x.date !== e.date &&
          [EDU, "Open"].includes(x.kind) &&
          !fixed(x) &&
          x.format !== "OR",
      );
      candidates.sort(
        (a, b) =>
          Math.abs(Date.parse(a.date) - Date.parse(input.value)) -
          Math.abs(Date.parse(b.date) - Date.parse(input.value)),
      );
      let list = document.createElement("div");
      d.querySelector(".choices")?.remove();
      list.className = "choices";
      d.append(list);
      for (let x of candidates) {
        try {
          let trial = apply(
            { ...source, events: clone(source.events) },
            { type: "move", id: e.id, date: x.date, swap: true },
          );
          validate(trial);
        } catch {
          continue;
        }
        let b = document.createElement("button");
        b.textContent =
          x.date +
          " · " +
          (x.kind === "Open" ? "Open" : "Swap " + x.id + " · " + x.title);
        b.onclick = () => moveSession(e.id, x.date, d);
        list.append(b);
        if (list.children.length === 10) break;
      }
      if (!list.children.length)
        list.textContent =
          "No valid single swap. Try moving the entire block from the inventory.";
    });
  }
  if ([EDU, LAB].includes(e.kind) && e.format !== "OR")
    button("Unschedule", () => change("remove"));
}
function ics(includeNotes=false) {
  download(
    "Wright-State-" + data.state.start + (includeNotes ? "-private.ics" : ".ics"),
    makeICS(data.state, rev, { includeNotes }),
    "text/calendar",
  );
}
function publish() {
  attempt(async () => {
    check(!saving && !changed && rev, "Finish saving the draft first");
    validate(data.state, true);
    const count = data.state.events.filter(e=>!["No conference","Reserve","Open",LAB].includes(e.kind)).length;
    if (confirm("Publish " + count + " events from revision " + rev + "?\n\nAnyone with the subscription link can see titles, times, conference IDs and presenters. Internal notes and undated lab times are excluded.")) {
      await request("publish", { rev });
      feedLink();
    }
  });
}
function feedLink() {
  attempt(async () => {
    let v = await request("feed");
    prompt(
      "Google Calendar → Other calendars → From URL. Requires a reachable HTTPS server. Keep link private.",
      v.url || location.origin + "/calendar/" + v.key + ".ics",
    );
  });
}
startApp().catch((e) => {
  navigate("admin");
  $("statusLine").textContent = "Scheduler unavailable";
  $("team").textContent = e.message + " Sign out and reconnect if necessary.";
  document.querySelector('[onclick="storeDraft()"]').disabled = true;
});

function annualPlanning(year=1) {
 const source=data.state, start=source.start+year-1;
 const rows=source.events.filter(e=>e.kind===EDU&&e.year===year);
 const workshops=rows.filter(e=>e.format==="PE");
 const rounds=rows.filter(e=>e.format==="GR");
 const plan=source.reviewPlans?.[year];
 const exam=plan?.exam||source.exams?.[year-1]||"";
 const days=plan?.days||source.reviewWindows?.[year-1]||14;
 const roster=source.chiefs?.[year]||[...new Set(rounds.map(e=>e.presenter?.trim()).filter(Boolean))];
 const names=roster.map(esc).join("\n");
 const reviews=rows.filter(e=>e.format==="OR");
 const d=modal("Annual planning",`
 <div class="annual">
 <nav>${[1,2].map(n=>'<button data-year="'+n+'" class="'+(year===n?'primary':'')+'">'+(source.start+n-1)+'–'+(source.start+n)+'</button>').join('')}</nav>
 <p>Changes apply to the selected year. Review the proposal before applying it to the draft, then use Save draft.</p>
 <details><summary>Physical exam workshops · ${workshops.length} of ${WORKSHOP_TARGET}</summary>
 ${workshops.map(e=>'<p>'+esc(e.date+' · '+e.title)+'</p>').join('')}</details>
 <section>
 <h3>Chief resident grand rounds</h3>
 <p>${rounds.filter(e=>e.presenter?.trim()).length} of ${rounds.length} assigned, including sessions within blocks. Plan 2–3 per chief.</p>
 <label>Chiefs · one name per line<textarea rows="5" id="chiefList" placeholder="Enter the incoming chiefs for this year">${names}</textarea></label>
 <label><input type="checkbox" id="redistribute"> Reassign existing presenters on unlocked, incomplete sessions</label>
 <p>Names appear on the calendar after publication. This does not create accounts or send invitations.</p>
 <button data-preview="chiefs">Preview assignments</button>
 </section>
 <section>
 <h3>OITE review</h3>
 <p>Current dates · ${reviews.map(e=>esc(e.date)).join(', ')}</p>
 <label>Exam date <input type="date" id="annualExam" min="${start}-07-01" max="${start+1}-06-30" value="${esc(exam)}"></label>
 <label>Days before exam <input type="number" min="1" max="366" id="annualDays" value="${esc(days)}"></label>
 <p>14 days preferred. The exam day, breaks, reserves and mandatory meetings are excluded. Existing reviews within the window take priority.</p>
 <button data-preview="review">Preview OITE dates</button>
 </section>
 <div class="annualResult" aria-live="polite"></div>
 </div>`);
 const q=selector=>d.querySelector(selector);
 const out=q(".annualResult");
 const read=()=>[q("#annualExam").value,Number(q("#annualDays").value),q("#chiefList").value,q("#redistribute").checked];
 const initial=read();
 const hasEdits=()=>JSON.stringify(read())!==JSON.stringify(initial);
 d.querySelectorAll("[data-year]").forEach(b=>b.onclick=()=>{
  if(+b.dataset.year===year)return;
  if(hasEdits()&&!confirm("Discard uncommitted form changes and switch years?"))return;
  d.close();annualPlanning(+b.dataset.year);
 });
 d.addEventListener("input",()=>out.replaceChildren());
 d.querySelectorAll("[data-preview]").forEach(b=>b.onclick=()=>{
  out.replaceChildren();
  try{
   const [date,windowDays,list,redo]=read();
   const wantRoster=b.dataset.preview==="chiefs"||list!==initial[2]||redo;
   const wantReview=b.dataset.preview==="review"||date!==initial[0]||windowDays!==initial[1];
   let next=source;
   if(wantReview){
    check(date,"Enter the exam date to preview the OITE window.");
    next=planReviews(next,year,date,windowDays);
   }
   if(wantRoster)next=assignChiefs(next,year,list.split(/\r?\n/),redo);
   const proposed=next.events.filter(e=>e.kind===EDU&&e.year===year);
   const before=new Map(rows.map(e=>[e.id,e]));
   const moved=proposed.filter(e=>e.date!==before.get(e.id)?.date);
   const assigned=proposed.filter(e=>e.format==="GR");
   const summary=wantRoster?next.chiefs[year].map(n=>esc(n)+' · '+assigned.filter(e=>e.presenter.trim().toLowerCase()===n.toLowerCase()).length).join(' &nbsp; '):"";
   out.innerHTML='<h3>Draft preview · '+start+'–'+(start+1)+'</h3>'+
    (wantReview?'<p>OITE · '+next.reviewPlans[year].dates.join(', ')+'</p><b>'+moved.length+' date changes</b>'+moved.map(e=>'<p>'+esc(e.id+' · '+before.get(e.id).date+' → '+e.date+' · '+e.title)+'</p>').join(''):'')+
    (wantRoster?'<p><b>'+summary+'</b></p>'+assigned.map(e=>'<p>'+esc(e.date+' · '+e.id+' · '+e.presenter+(fixed(e)?' (protected)':'')+' · '+e.title)+'</p>').join(''):'');
   const applyButton=document.createElement("button");
   applyButton.textContent="Apply annual plan to draft";applyButton.className="primary";
   applyButton.disabled=!["admin","local","editor"].includes(role);
   applyButton.onclick=()=>attempt(()=>{
     check(source===data.state,"The schedule has changed. Reopen annual planning.");
     temporaryCommit(next);d.close();
   });
   out.append(applyButton);
  }catch(err){out.textContent=err.message;}
  out.scrollIntoView({block:"nearest"});
 });
}

;
/* Conference reader and teaching editor */
(function(){
const fields=[['objectives','Learning objectives'],['topics','Teaching topics'],['applications','Clinical applications'],['prep','Resident preparation override'],['facultyInstructions','Faculty instructions'],['agenda','Teaching agenda'],['literature','Existing literature'],['recommendedLiterature','Recommended literature'],['cases','Cases'],['equipment','Equipment']];
const css=`<style>
.wsuRead{font:16px/1.55 system-ui;color:#1c3932;overflow-wrap:anywhere}
.wsuRead h3{font-size:18px;margin:0 0 8px;color:#005638}
.wsuRead section,.wsuRead details{padding:14px 0;border-top:1px solid #d8e4de}
.wsuRead summary{cursor:pointer;font-weight:650;color:#005638}
.wsuRead ul{padding:0;list-style:none;margin:8px 0}
.wsuRead li{padding:7px 10px;border-left:3px solid #c0d9cb;white-space:pre-wrap}
.wsuRead li:nth-child(odd){background:#f2f7f4}
.wsuRead small{color:#54675e;font-size:14px}
.wsuRead aside{background:#fcf5df;padding:8px 12px;margin:10px 0}
.wsuRead input,.wsuRead textarea{display:block;width:100%;padding:10px;font:inherit;box-sizing:border-box}
.wsuRead textarea{min-height:9rem;resize:vertical}
.wsuRead .actions{position:sticky;bottom:0;background:white;padding:8px 0;display:flex;flex-wrap:wrap;gap:8px}
.wsuRead [hidden]{display:none!important}
</style>`;
function outline(text){
 let lines=String(text||'').split(/\r?\n/).filter(x=>x.trim()),note='';
 if(lines[0]?.startsWith('Source-derived outline;'))note='<aside>'+esc(lines.shift())+'</aside>';
 return note+'<ul>'+lines.map(line=>{
 const ref=line.match(/\s*(\[[A-Z]+-[^\]]+:\d+\])\s*$/);
 return '<li>'+esc(ref?line.slice(0,ref.index):line)+(ref?' <small>'+esc(ref[1])+'</small>':'')+'</li>'
 }).join('')+'</ul>'
}
function reader(l){
 let sections=[...fields,['labs','Associated laboratory content'],['detail','Original source description']].filter(([k])=>String(l[k]||'').trim());
 return '<input type=search aria-label="Filter teaching content" placeholder="Find a topic or reference"><p role=status></p>'+sections.map(([k,t])=>{
 let source=k==='detail',count=String(l[k]).split('\n').filter(x=>x.trim()&&!x.startsWith('Source-derived outline;')).length;
 return (source?'<details><summary>'+t+'</summary>':'<section><h3>'+t+(count>1?' · '+count:'')+'</h3>')+outline(source?String(l[k]).replace(/ \| /g,'\n').replace(/; /g,'\n'):l[k])+(source?'</details>':'</section>')
 }).join('')+(sections.length?'':'<p>No teaching content entered yet.</p>')
}
function filter(box){
 let input=box.querySelector('input')
 input.oninput=()=>{
 let query=input.value.trim().toLowerCase(),count=0
 for(let group of box.querySelectorAll('section,details')){
 let all=group.querySelector('h3,summary').textContent.toLowerCase().includes(query),show=false
 for(let li of group.querySelectorAll('li')){
 li.hidden=!(all||li.textContent.toLowerCase().includes(query));if(!li.hidden){show=true;count++}
 }
 group.hidden=!show&&!!query
 if(group.tagName==='DETAILS')group.open=!!query&&show
 }
 box.querySelector('[role=status]').textContent=query?count+' matching lines':''
 }
}
details=function(id){
 const l=SEED.lectures.find(x=>x.id===id);if(!l)return;
 let d=modal(l.id+' — '+l.title,css+'<div class="wsuRead"><p>'+esc([formats[l.format]||l.format,l.block].filter(Boolean).join(' · '))+'</p>'+reader(l)+'</div>')
 filter(d.querySelector('.wsuRead'))
 if(l.id==='TR-03'&&l.title==='Open Fractures and Ballistic Injuries'){
   const button=document.createElement('button')
   button.textContent='Preview model conference'
   d.querySelector('.wsuRead').prepend(button)
   button.onclick=()=>{
     const plan={
  "objectives": "Give a one-minute ED handoff that prioritizes limb threats, prophylaxis and operative urgency.\nClassify an open tibia fracture after debridement and explain what would change the grade.\nDefend a fixation and coverage plan using the soft-tissue findings and one trial result.\nDistinguish a retained joint fragment from a transarticular trajectory and justify the next step.",
  "topics": "Everyone prepares all four questions. The moderator samples decisions during the cases.\nWhat do Gustilo–Anderson and the OTA classification each tell the receiving surgeon?\nWhich interventions cannot wait for the OR? Include antibiotic spectrum and duration, tetanus and vascular assessment.\nHow do contamination, tissue viability and coverage options change irrigation, closure, local antibiotics and fixation?\nHow do energy transfer, joint involvement and fragment location alter a ballistic injury plan?\nSource-derived outline; shared allocations marked provisional.\nGustilo-Anderson classification [TR-03:1]\nOTA open fracture classification [TR-03:2]\nAntibiotic selection, timing and duration [TR-03:3]\nTetanus prophylaxis [TR-03:4]\nTiming of surgical debridement [TR-03:5]\nIrrigation principles [TR-03:6]\nFLOW trial [TR-03:7]\nWound closure [TR-03:8]\nLocal antibiotic delivery [TR-03:9]\nLow-energy versus high-energy ballistic injuries [TR-03:10]\nRetained intra-articular fragments [TR-03:11]\nFixation strategies [TR-03:12]\nInfection prevention [TR-03:13]\nPatzakis et al. Antibiotics in Open Fractures study (1974) [TR-03:14]\nFLOW trial (2015) [TR-03:15]\nVANCO trial (2021) [TR-03:16]\nFIXIT trial (2022) [TR-03:17]\nAAOS Prevention of Surgical Site Infections After Major Extremity Trauma Guidelines (2022) [TR-03:18]\n[PROVISIONAL] Open fracture management [TR-08:2]",
  "prep": "10 min • Read Orthobullets [1]. Write the first three actions for case A and list the findings needed to assign a final grade.\n5 min • Compare AAOS [2] with SIS [5] on type III prophylaxis. Bring the current institutional protocol or identify where to find it.\n5 min • Read the FLOW abstract [7] and the ballistic review summary [10]. Bring one management choice each would change.",
  "cases": "A • A stable adult arrives 35 minutes after a farm injury. There is an open tibial shaft fracture, visible soil, palpable pulses and an unknown vaccination history. What happens before imaging? What changes if the foot becomes cool and pulseless?\nB • After debridement, viable tissue cannot cover the exposed tibia. The artery is intact. Assign a grade, choose temporary or definitive fixation and plan coverage. Would a ring fixator lower infection risk?\nC • An adult has a low-energy wound across the knee. CT shows a retained intra-articular bullet. How would your plan change if the joint were traversed but no fragment remained? Now add extensive devitalized muscle.",
  "applications": "A • Address life threats first. Document perfusion, motor and sensory findings before and after alignment and splinting. Cover the wound, reassess compartments and escalate ischemia immediately. Gross agricultural contamination warrants urgent operative debridement. For other injuries, aim for surgery as soon as reasonable, ideally within 24 hours. [2,3]\nProphylaxis • Start IV antibiotics promptly, ideally within an hour of injury. Do not await final grading. AAOS favors cefazolin or clindamycin with added gram-negative coverage for type III and possibly II. SIS advises against routine expansion beyond gram-positive coverage in type III and limits prophylaxis to 24 hours after injury absent infection. Check the local contamination pathway for farm exposures. [2,3,5]\nTetanus • Unknown history in this dirty wound calls for vaccination and tetanus immune globulin. With a complete series, give a booster if the last dose was at least five years ago. Check separate immune globulin indications in HIV or severe immunodeficiency. [4]\nB • The need for flap coverage supports IIIB. An arterial injury requiring repair defines IIIC. IIIA retains adequate coverage. Describe skin, muscle, arterial injury, contamination and bone loss separately using OTA domains. [1,12]\nWound care • Excise nonviable tissue and irrigate with saline. Close when viable tissue permits tension-free closure without gross contamination. Coordinate fixation and coverage early. Consider temporary stabilization when definitive coverage is not feasible. [2,3,7]\nC • Remove the retained intra-articular bullet. Joint traversal alone does not automatically require operative washout for infection prevention. Evaluate fracture stability, contamination and associated injuries. Extensive tissue destruction warrants an open-fracture approach regardless of reported weapon velocity. [10,11]",
  "facultyInstructions": "Ask for a decision before revealing the next finding. Ask a junior resident to present the ED plan and a senior resident to defend the fixation strategy.\nUse the current treating hospital protocol. Do not present a national guideline as Wright State policy.\nKeep flap selection for TR-04. Preserve the provisional TR-08 overlap for later review.",
  "agenda": "0–5 min • Individual first-hour plan and poll\n5–17 min • Case A and local antibiotic protocol\n17–29 min • Case B, classification, closure and fixation\n29–39 min • Case C and retained fragments\n39–45 min • Evidence challenge and exit question",
  "literature": "Patzakis [6] • Historical basis for systemic prophylaxis. Which parts of a 1974 regimen require modern guidance?\nFLOW [7] • Reoperation was higher with soap than saline (14.8% vs 11.6%). No significant difference emerged between irrigation pressures. The endpoint was reoperation, not infection alone.\nVANCO [8] • High-risk tibial plateau and pilon fractures. Deep infection was 6.4% vs 9.8% at 182 days (P = .06). The gram-positive benefit came from a post hoc analysis. Discuss local therapy as an adjunct.\nFIXIT [9] • Severe open tibial shaft fractures. Major limb complications were more frequent with definitive ring fixation (62.1% vs 43.7%). Deep infection did not differ significantly. Temporary external fixation was not the comparison.",
  "recommendedLiterature": "[1] Orthobullets • Open Fractures Management https://www.orthobullets.com/trauma/1004/open-fractures-management\n[2] AAOS • Prevention of Surgical Site Infections After Major Extremity Trauma (2022) https://www.aaos.org/globalassets/quality-and-practice-resources/surgical-site-infections/ssitraumacpg-corrected.pdf\n[3] BOAST • Open Fractures (2017) https://www.boa.ac.uk/resource/boast-4-pdf.html\n[4] CDC • Clinical Guidance for Wound Management to Prevent Tetanus https://www.cdc.gov/tetanus/hcp/clinical-guidance/index.html\n[5] Surgical Infection Society • Open extremity fracture prophylaxis (2022) https://pubmed.ncbi.nlm.nih.gov/36350736/\n[6] Patzakis et al. • The role of antibiotics in the management of open fractures (1974) https://pubmed.ncbi.nlm.nih.gov/4150798/\n[7] FLOW • Irrigation of open fracture wounds (2015) https://pubmed.ncbi.nlm.nih.gov/26448371/\n[8] VANCO • Intrawound vancomycin in high-risk tibial fractures (2021) https://pubmed.ncbi.nlm.nih.gov/33760010/\n[9] FIXIT • Ring versus internal fixation of severe open tibial fractures (2022) https://pubmed.ncbi.nlm.nih.gov/36149241/\n[10] Civilian low-velocity gunshot injuries to an extremity (2021) https://pubmed.ncbi.nlm.nih.gov/33755646/\n[11] Surgical timing for open fractures • Gunshot wounds https://pmc.ncbi.nlm.nih.gov/articles/PMC8081492/\n[12] OTA • Fracture classifications, open fracture domains https://ota.org/sites/files/2021-06/General%20A1%20Fracture%20Classifications.pdf#page=37"
}
     const sample={...l,...plan,topics:plan.topics.split('Source-derived outline;')[0].trim()+'\n'+(l.topics||'')}
     const preview=modal('TR-03 · Faculty review draft',css+'<div class="wsuRead"><h3>'+esc(l.title)+'</h3><aside>Read-only example · No changes to your saved conference.</aside>'+reader(sample)+'</div>')
     for(const li of preview.querySelectorAll('li')){
       const url=li.textContent.match(/https:\/\/\S+$/)?.[0]
       if(!url||!plan.recommendedLiterature.split('\n').includes(li.textContent))continue
       const a=document.createElement('a')
       a.href=url;a.textContent=li.textContent.slice(0,-url.length).trim();a.target='_blank';a.rel='noopener noreferrer'
       li.replaceChildren(a)
     }
     filter(preview.querySelector('.wsuRead'))
   }
 }

}
teachingContent=function(id){
 const l=SEED.lectures.find(x=>x.id===id);if(!l)return;
 const d=modal('Teaching content — '+id,css+'<div class="wsuRead"><h3>'+esc(l.title)+'</h3><p>'+esc(formats[l.format]||l.format)+'</p><aside>Suggested preparation · '+esc(teachingDefaults[l.format]||'No default assigned.')+'</aside><form>'+fields.map(([k,t])=>'<details '+(k==='topics'?'open':'')+'><summary>'+esc(t)+(l[k]?'':' · empty')+'</summary><div data-read="'+k+'">'+outline(l[k])+'</div><textarea hidden aria-label="'+esc(t)+'" name="'+k+'"></textarea><button type=button data-edit="'+k+'">Edit text</button>'+(k==='prep'?' <button type=button data-prep>Use suggested preparation</button>':'')+'</details>').join('')+'<div class=actions><button class=primary>Save draft content</button><button type=button data-expand>Expand all</button></div></form></div>');
 const f=d.querySelector('form');
 for(let [k,t] of fields){
 let area=f.elements[k],read=f.querySelector('[data-read="'+k+'"]'),button=f.querySelector('[data-edit="'+k+'"]')
 area.value=l[k]||''
 button.onclick=()=>{
 area.hidden=!area.hidden;read.hidden=!area.hidden;button.textContent=area.hidden?'Edit text':'Preview'
 if(area.hidden)read.innerHTML=outline(area.value)
 else{area.style.height=Math.min(480,Math.max(150,area.scrollHeight+8))+'px';area.focus()}
 }
 area.oninput=()=>area.closest('details').querySelector('summary').textContent=t+(area.value?'':' · empty')
 }
 f.querySelector('[data-expand]').onclick=e=>{
 let expand=e.target.textContent==='Expand all';for(let g of f.querySelectorAll('details'))g.open=expand;e.target.textContent=expand?'Collapse all':'Expand all'
 }
 f.querySelector('[data-prep]').onclick=()=>{
 let a=f.elements.prep;if(a.value&&!confirm('Replace current preparation text?'))return
 a.value=teachingDefaults[l.format]||'';a.oninput();if(a.hidden)f.querySelector('[data-edit=prep]').click()
 }
 f.onsubmit=e=>{e.preventDefault();try{const s=structuredClone(data.state),r=library(s).lectures.find(x=>x.internalId===l.internalId);if(!r)throw Error('Record not found');for(const [k] of fields)if(f.elements[k].value!==String(l[k]||'').replace(/\r\n?/g,'\n'))r[k]=f.elements[k].value;temporaryCommit(s);d.close()}catch(err){alert(err.message)}}}

})();

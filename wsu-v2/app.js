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
const fields=[['objectives','Learning objectives'],['oite','High-yield OITE concepts'],['prep','Recommended resident preparation'],['recommendedLiterature','Landmark literature']];
const originalFields=[['topics','Original teaching topics'],['literature','Original literature'],['detail','Original source description'],['labs','Laboratories'],['applications','Clinical applications'],['facultyInstructions','Faculty instructions'],['agenda','Teaching agenda'],['cases','Cases'],['equipment','Equipment']];
const conferenceGuides={"conference:TR-03":{"title":"Open Fractures and Ballistic Injuries","fields":{"objectives":"Classify open fractures using Gustilo–Anderson and the OTA system. Explain how soft-tissue injury and perfusion affect the assessment.\nPrioritize initial management, including antibiotic choice, timing and duration, tetanus prophylaxis and urgent limb threats.\nExplain how contamination and tissue viability guide debridement, irrigation and wound closure.\nChoose between staged and definitive fixation and coordinate the plan with soft-tissue coverage.\nDiscuss infection prevention and when local antibiotics may add value to systemic prophylaxis.\nCompare low- and high-energy ballistic injuries and identify when a retained bullet or intra-articular fragment warrants removal.\nUse the landmark studies below to defend a clinical decision and describe a limit of the evidence.","prep":"Orthobullets  /  Open Fractures Management https://www.orthobullets.com/trauma/1004/open-fractures-management\nAAOS  /  Prevention of Surgical Site Infections After Major Extremity Trauma (2022) https://www.aaos.org/globalassets/quality-and-practice-resources/surgical-site-infections/ssitraumacpg-corrected.pdf\nJBJS  /  Management of Civilian Low-Velocity Gunshot Injuries to an Extremity (2021) https://pubmed.ncbi.nlm.nih.gov/33755646/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 15–16","recommendedLiterature":"Patzakis et al. (1974)  /  Antibiotic prophylaxis in open fractures https://pubmed.ncbi.nlm.nih.gov/4150798/\nFLOW (2015)  /  Irrigation pressure and solution choice https://pubmed.ncbi.nlm.nih.gov/26448371/\nVANCO (2021)  /  Local vancomycin in high-risk tibial plateau and pilon fractures https://pubmed.ncbi.nlm.nih.gov/33760010/\nFIXIT (2022)  /  Ring versus internal fixation for severe open tibial shaft fractures https://pubmed.ncbi.nlm.nih.gov/36149241/\nTOBRA (2026)  /  Adding tobramycin to local vancomycin in high-risk tibial fractures https://pubmed.ncbi.nlm.nih.gov/41984450/","oite":"Grade the open wound after debridement. IIIA retains coverage, IIIB needs a flap and IIIC requires arterial repair.  [PDF 5–6]\nFor irrigation, recognize low-pressure saline as an option. Higher pressure did not improve union or infection rates.  [PDF 6]\nA bullet retained in a joint can cause lead toxicity. This is a reason to remove the fragment.  [PDF 9]"}},"conference:TR-04":{"title":"Soft-Tissue Healing and Orthoplastic Management of Complex Wounds","fields":{"objectives":"Map the zone of injury, assess skin perfusion and explain how fracture blisters affect incision placement and timing of fixation.\nRelate the phases of healing to angiogenesis, granulation tissue, replacement of type III by type I collagen and recovery of tensile strength.\nExplain how smoking, diabetes, malnutrition, corticosteroids and prior radiation affect healing and the reconstructive plan.\nUse the reconstructive ladder to choose primary closure, delayed closure, a split-thickness skin graft or flap coverage based on the wound bed and exposed structures.\nCompare local and free flaps, then weigh muscle against fasciocutaneous tissue for a specific defect.\nCoordinate debridement, definitive fixation and coverage with plastic surgery. Explain when a combined fix-and-flap approach is feasible.\nDefine the role and limitations of negative-pressure therapy and recognize early signs of flap compromise, wound breakdown and infection.","prep":"OTA International  /  Soft tissue coverage for IIIB fractures, from timing to coverage options https://pmc.ncbi.nlm.nih.gov/articles/PMC11149747/\nBOAST  /  Open fractures and coordinated orthoplastic care https://www.boa.ac.uk/resource/boast-4-pdf.html\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 19","recommendedLiterature":"Godina (1986)  /  Timing of microsurgical reconstruction after extremity trauma https://pubmed.ncbi.nlm.nih.gov/3737751/\nGopal et al. (2000)  /  Fix-and-flap management of severe open tibial fractures https://pubmed.ncbi.nlm.nih.gov/11041582/\nWOLLF (2018)  /  Negative-pressure therapy versus standard dressings and disability https://pubmed.ncbi.nlm.nih.gov/29896626/\nSystematic review (2025)  /  Flap timing and infection after open lower limb fractures https://pubmed.ncbi.nlm.nih.gov/40487829/","oite":"Match tibial defects to coverage options. Consider gastrocnemius proximally, soleus in the middle third and free tissue transfer distally.  [PDF 56–57]\nThe sural arteries supply the gastrocnemius flap.  [PDF 57]\nNegative-pressure therapy can support granulation and graft adherence. It does not buy extra time for definitive coverage.  [PDF 13]"}},"conference:TR-05":{"title":"Acute Compartment Syndrome and Fasciotomy","fields":{"objectives":"Identify the compartments of the leg and forearm and trace how rising tissue pressure impairs perfusion. Explain how reperfusion can compound the injury.\nIdentify high-risk injuries and use serial examinations to recognize an evolving syndrome. Explain the limits of examination in an obtunded patient.\nDemonstrate pressure measurement, calculate delta pressure from diastolic and compartment pressures, and interpret trends alongside clinical findings.\nOn a specimen, mark the incisions for a four-compartment leg release, identify structures at risk and demonstrate how to confirm deep posterior release.\nMap the forearm releases and identify the nerves and vessels at risk. Contrast the anatomy and diagnostic challenges of thigh and foot involvement.\nPlan reassessment of muscle viability, repeat debridement and staged closure or grafting of the fasciotomy wound.\nDiscuss the risks of decompression after delayed presentation and explain how missed ischemia can lead to muscle necrosis, nerve injury and Volkmann contracture.","prep":"AAOS (2025)  /  Acute Compartment Syndrome clinical practice guideline https://www.aaos.org/quality/quality-programs/acute-compartment-syndrome/\nOrthobullets  /  Leg Compartment Syndrome https://www.orthobullets.com/trauma/1001/leg-compartment-syndrome\nOrthobullets  /  Hand & Forearm Compartment Syndrome https://www.orthobullets.com/trauma/1064/hand-and-forearm-compartment-syndrome\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 17","recommendedLiterature":"McQueen and Court-Brown (1996)  /  Pressure thresholds in tibial fractures https://pubmed.ncbi.nlm.nih.gov/8898137/\nMcQueen et al. (2013)  /  Diagnostic accuracy of continuous pressure monitoring https://pubmed.ncbi.nlm.nih.gov/23595064/","oite":"Rising compartment pressure impairs venous outflow. Young patients with tibial shaft injuries warrant particular vigilance.  [PDF 57]\nDelta pressure is diastolic blood pressure minus compartment pressure. A smaller gap means less perfusion pressure.  [PDF 57]\nReleasing the soleus origin provides access to the deep posterior compartment during leg fasciotomy.  [PDF 58]"}},"conference:TR-06":{"title":"Mangled Extremities, Limb Salvage and Traumatic Amputation","fields":{"objectives":"Prioritize life threats and hemorrhage control, then document ischemia time, perfusion, neurologic status and the extent of bone and soft-tissue injury.\nRecognize arterial injury and explain when temporary vascular shunting can help coordinate skeletal stabilization and definitive revascularization.\nExplain the limitations of the Mangled Extremity Severity Score (MESS) and why a score alone cannot determine whether to salvage a limb.\nCompare salvage and amputation using the populations and outcomes studied in LEAP and OUTLET. Discuss function, repeat operations, rehabilitation and patient priorities.\nChoose an amputation level based on viable coverage, healing potential and prosthetic goals. Compare bone preparation and muscle stabilization in transtibial and transfemoral procedures.\nPlan residual limb care, edema control, contracture prevention and rehabilitation. Address phantom pain, psychosocial support and return to work.\nDistinguish targeted muscle reinnervation from regenerative peripheral nerve interfaces and discuss the evidence for preventing versus treating neuroma pain.","prep":"AAOS  /  Limb Salvage or Early Amputation clinical practice guideline https://www.aaos.org/globalassets/quality-and-practice-resources/limb-salvage/lsa_cpg.pdf#page=1\nBOAST  /  Arterial injuries associated with musculoskeletal trauma https://www.boa.ac.uk/resource/diagnosis-and-management-of-arterial-injuries-associated-with-musculoskeletal-trauma.html\nReview  /  Surgical approaches to neuroma prevention after peripheral nerve injury https://pmc.ncbi.nlm.nih.gov/articles/PMC9271873/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 18 and 21","recommendedLiterature":"LEAP (2002)  /  Functional outcomes after reconstruction or amputation https://pubmed.ncbi.nlm.nih.gov/12477942/\nMETRC OUTLET (2021)  /  Salvage versus transtibial amputation after distal limb trauma https://pubmed.ncbi.nlm.nih.gov/33979309/\nDumanian et al. (2019)  /  Targeted muscle reinnervation for postamputation pain https://pubmed.ncbi.nlm.nih.gov/30371518/","oite":"LEAP found similar two-year disability scores and return-to-work outcomes after reconstruction and amputation.  [PDF 10]\nWalking generally costs more energy as the amputation level moves proximally.  [PDF 11]\nIn transfemoral amputation, adductor myodesis helps position the femur for prosthetic fitting.  [PDF 12]"}},"conference:TR-09":{"title":"Pelvic Ring Injuries","fields":{"objectives":"Trace how the posterior ligaments and anterior ring resist rotation and vertical displacement. Predict which structures fail with each injury mechanism.\nClassify a pelvic ring injury using Young–Burgess, Tile and AO/OTA criteria. Distinguish mechanical instability from hemodynamic instability.\nPrioritize resuscitation and hemorrhage control in a patient with shock. Demonstrate pelvic binder placement and identify other potential bleeding sources.\nCompare the roles of mechanical stabilization, preperitoneal packing and angioembolization in a patient with ongoing bleeding.\nIdentify when static imaging may underestimate instability and explain how examination under anesthesia could change treatment.\nChoose operative or nonoperative care for a minimally displaced lateral compression injury. Explain how displacement, pain and mobility influence that decision.\nPlan reduction and anterior and posterior fixation. Map percutaneous screw corridors and identify how to avoid malposition, neurovascular injury and loss of reduction.","prep":"Orthobullets  /  Pelvic Ring Fractures https://www.orthobullets.com/trauma/1030/pelvic-ring-fractures\nEuropean trauma bleeding guideline  /  Pelvic stabilization and hemorrhage control https://pmc.ncbi.nlm.nih.gov/articles/PMC9977110/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 50","recommendedLiterature":"Burgess et al. (1990)  /  Injury mechanism, classification and resuscitation https://pubmed.ncbi.nlm.nih.gov/2381002/\nSagi et al. (2011)  /  Stress examination for occult pelvic ring instability https://pubmed.ncbi.nlm.nih.gov/21857421/\nSlobogean et al. (2021)  /  Fixation versus observation in lateral compression injuries https://pubmed.ncbi.nlm.nih.gov/33993178/","oite":"An impacted sacral ala with ramus fractures suggests LC I. A crescent fracture points toward LC II.  [PDF 68]\nIn APC II, intact posterior sacroiliac ligaments preserve vertical stability. APC III loses that restraint.  [PDF 68]\nA binder can reduce the displacement seen on CT and mask the original injury severity.  [PDF 70]"}},"conference:TR-10":{"title":"Acetabular Fractures","fields":{"objectives":"Trace the anterior and posterior columns, walls, roof and teardrop on an AP pelvis. Explain what each Judet view adds.\nUse radiographic lines and CT to distinguish the five elementary and five associated Letournel fracture patterns.\nAssess hip congruity, stability and involvement of the weight-bearing dome. Identify when a posterior wall fracture merits a dynamic stress examination.\nChoose nonoperative care or surgery based on stability, displacement and joint findings. Discuss when an older adult might benefit from concurrent hip arthroplasty.\nMatch the fracture to a Kocher–Langenbeck, ilioinguinal or anterior intrapelvic approach and identify structures at risk.\nSequence reduction and fixation, including management of marginal impaction and intra-articular fragments. Describe how to verify joint clearance and reduction.\nRelate residual displacement and cartilage injury to post-traumatic arthritis and discuss risk factors for heterotopic ossification.","prep":"Orthobullets  /  Acetabular Fractures https://www.orthobullets.com/trauma/1034/acetabular-fractures\nAO Surgery Reference  /  Choosing nonoperative or surgical treatment https://surgeryreference.aofoundation.org/orthopedic-trauma/adult-trauma/acetabulum/further-reading/decision-making-nonoperative-vs-surgical-treatment\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 51","recommendedLiterature":"Judet, Judet and Letournel (1964)  /  Classification and surgical approaches https://pubmed.ncbi.nlm.nih.gov/14239854/\nMatta (1996)  /  Accuracy of reduction and clinical outcomes https://pubmed.ncbi.nlm.nih.gov/8934477/\nGrimshaw and Moed (2010)  /  Posterior wall stability and nonoperative outcomes https://pubmed.ncbi.nlm.nih.gov/21123609/\nManson et al. (2022)  /  Fixation alone versus fixation with acute hip arthroplasty https://pubmed.ncbi.nlm.nih.gov/34649730/","oite":"Iliac oblique profiles the posterior column and anterior wall. Obturator oblique profiles the anterior column and posterior wall.  [PDF 73]\nThe spur sign on the obturator oblique view suggests a both-column injury. No articular segment remains attached to the intact ilium.  [PDF 73]\nA transverse fracture interrupts both column lines. An additional inferior limb through the obturator ring suggests a T pattern.  [PDF 77–78]"}},"conference:TR-11":{"title":"Sacral Fractures and Spinopelvic Dissociation","fields":{"objectives":"Identify the sacral ala, foramina, canal and nerve roots on CT. Relate fracture location to the neurologic deficits expected on examination.\nClassify injuries by Denis zone and AO Spine morphology. Explain which features establish pelvic or spinopelvic instability.\nRecognize U-shaped and H-shaped fractures on multiplanar CT and explain how spinopelvic dissociation alters load transfer.\nDocument motor, sensory, bowel and bladder findings. Discuss when neurologic deficits and imaging warrant reduction or direct decompression.\nIdentify sacral dysmorphism and map safe S1 and S2 corridors. Compare iliosacral with transiliac-transsacral screw fixation.\nSelect nonoperative care, posterior screws, lumbopelvic fixation or triangular osteosynthesis based on displacement, stability and bone quality.\nRecognize screw breach, nerve injury, wound problems and fixation failure. Explain how each would change the postoperative assessment.","prep":"Orthobullets  /  Sacral Fractures https://www.orthobullets.com/trauma/1032/sacral-fractures\nAO Surgery Reference  /  AO Spine sacral injury classification system https://surgeryreference.aofoundation.org/spine/trauma/sacrum/further-reading/aospine-classification\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 50","recommendedLiterature":"Denis et al. (1988)  /  Sacral fracture zones and neurologic injury https://pubmed.ncbi.nlm.nih.gov/3338224/\nRoutt et al. (1997)  /  Early complications of percutaneous iliosacral fixation https://pubmed.ncbi.nlm.nih.gov/9415865/\nSchildhauer et al. (1998)  /  Triangular fixation for vertical instability https://pubmed.ncbi.nlm.nih.gov/9671180/","oite":"Locate the fracture relative to the foramina. Denis I is lateral, II traverses the foramina and III is medial.  [PDF 82–83]\nDysmorphism can narrow and tilt the S1 corridor. Compare the available S2 pathway on CT.  [PDF 72]\nA U-shaped injury may disconnect the spine from the pelvis. Triangular fixation combines iliosacral and lumbopelvic stabilization.  [PDF 83]"}},"conference:TR-12":{"title":"Traumatic Hip Dislocations and Femoral Head Fractures","fields":{"objectives":"Distinguish anterior from posterior native hip dislocations using limb position and radiographs. Screen for associated femoral neck, head, acetabular and knee injuries.\nDocument perfusion and nerve function before and after reduction, with attention to the sciatic nerve and its peroneal division.\nExplain the urgency of reduction, compare reduction maneuvers and identify when an associated fracture or mechanical block makes further closed attempts unsafe.\nAssess post-reduction congruity and stability. Use radiographs and CT to identify incarcerated fragments, impaction and associated fractures.\nApply the Pipkin classification and relate fragment position, size and weight-bearing involvement to observation, excision or fixation.\nCompare anterior and posterior approaches with surgical hip dislocation. Explain how exposure and preservation of femoral head perfusion affect the choice.\nCounsel a patient about osteonecrosis and post-traumatic arthritis and outline follow-up for persistent pain or loss of motion.","prep":"Orthobullets  /  Hip Dislocation https://www.orthobullets.com/trauma/1035/hip-dislocation\nOrthobullets  /  Femoral Head Fractures https://www.orthobullets.com/trauma/1036/femoral-head-fractures\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 52","recommendedLiterature":"Pipkin (1957)  /  Classification of femoral head fracture-dislocations https://pubmed.ncbi.nlm.nih.gov/13475403/\nHougaard and Thomsen (1986)  /  Posterior dislocation and osteonecrosis risk https://pubmed.ncbi.nlm.nih.gov/3566493/\nGiannoudis et al. (2009)  /  Treatment and outcomes of femoral head fractures https://pubmed.ncbi.nlm.nih.gov/19897188/","oite":"A flexed, adducted and internally rotated hip suggests posterior dislocation. Abduction and external rotation favor anterior dislocation.  [PDF 37]\nLonger dislocation time increases osteonecrosis risk. Prioritize prompt reduction.  [PDF 37–38]\nOn post-reduction CT, look for impaction, associated fractures and loose bodies.  [PDF 37]"}},"conference:TR-13":{"title":"Case Conference: Pelvis, Acetabulum and Hip Dislocations","fields":{"objectives":"For a minimally displaced pelvic ring injury, identify the finding that would change your assessment of stability. Defend whether to obtain stress views under anesthesia.\nOn pelvic CT, sketch a posterior screw trajectory, select the fluoroscopic views that would confirm it and propose an alternative if the corridor is unsafe.\nFor a sacral fracture with a transverse component, explain whether the spine remains connected to the pelvis and justify the fixation construct.\nClassify an acetabular fracture from AP, Judet and CT images. Defend the approach, order of reduction and implant placement.\nFor an older adult with dome impaction, compare fixation alone with fixation and acute arthroplasty. Explain how the GeriTab study population affects applicability.\nFor a hip that remains incongruent after reduction, identify the likely cause and decide whether a femoral head fragment should be fixed or excised.\nRespond to a new neurologic deficit, loss of reduction or suspected intra-articular hardware. State what you would reassess and when you would revise the plan.","prep":"Orthobullets  /  Review pelvic ring instability and fixation options https://www.orthobullets.com/trauma/1030/pelvic-ring-fractures\nAO Surgery Reference  /  Review hip congruity and operative indications https://surgeryreference.aofoundation.org/orthopedic-trauma/adult-trauma/acetabulum/further-reading/decision-making-nonoperative-vs-surgical-treatment\nClinicalTrials.gov  /  GeriTab eligibility and treatment groups https://clinicaltrials.gov/study/NCT03419182\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 50–52","recommendedLiterature":"Sagi et al. (2011)  /  When can a stress examination change the plan? https://pubmed.ncbi.nlm.nih.gov/21857421/\nMatta (1996)  /  How does reduction quality inform prognosis? https://pubmed.ncbi.nlm.nih.gov/8934477/\nManson et al. (2022)  /  Which older patients resemble the study population? https://pubmed.ncbi.nlm.nih.gov/34649730/","oite":"During sacroiliac screw planning, use the inlet view for front-to-back position and the outlet view for height relative to the foramina.  [PDF 70]\nThe L5 root crosses the sacral ala. New weakness of great-toe extension is a relevant postoperative finding.  [PDF 70]\nDuring posterior acetabular exposure, hip extension and knee flexion reduce sciatic nerve tension.  [PDF 81]"}},"conference:BS-10":{"title":"Osteoporosis and Fragility Fractures","fields":{"objectives":"Explain how peak bone mass, aging, sex and menopause affect cortical and trabecular architecture, bone quality and fracture risk.\nInterpret DXA T-scores and Z-scores in context. Use fracture history and FRAX to assess treatment eligibility and identify risks that FRAX may underestimate.\nDistinguish primary from secondary osteoporosis. Select laboratory studies and differentiate glucocorticoid-related bone loss from osteonecrosis.\nBuild a secondary prevention plan covering calcium and vitamin D intake, weight-bearing exercise, fall prevention and fracture liaison follow-up.\nCompare bisphosphonates and denosumab with teriparatide, abaloparatide and the sclerostin inhibitor romosozumab. Justify the initial drug and treatment sequence.\nExplain when to consider a bisphosphonate holiday and how to plan a transition off denosumab to limit rebound fracture risk.\nCounsel patients about atypical femoral fractures and medication-related osteonecrosis of the jaw in the context of expected fracture prevention.","prep":"BHOF  /  The clinician’s guide to prevention and treatment of osteoporosis https://pmc.ncbi.nlm.nih.gov/articles/PMC9546973/\nASBMR  /  Atypical subtrochanteric and femoral shaft fractures https://pubmed.ncbi.nlm.nih.gov/23712442/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 4","recommendedLiterature":"HORIZON (2007)  /  Zoledronic acid after hip fracture and subsequent fracture risk https://pubmed.ncbi.nlm.nih.gov/17878149/\nFREEDOM (2009)  /  Denosumab and fracture prevention after menopause https://pubmed.ncbi.nlm.nih.gov/19671655/\nSchilcher et al. (2011)  /  Bisphosphonate exposure and atypical femoral fractures https://pubmed.ncbi.nlm.nih.gov/21542743/","oite":"In a patient taking bisphosphonates, inspect the lateral subtrochanteric cortex for focal thickening associated with atypical femoral fractures.  [PDF 43]"}},"conference:TR-14":{"title":"Geriatric Orthopedic Trauma and Osteoporotic Fractures","fields":{"objectives":"Assess frailty, baseline mobility, cognition and living situation. Use these findings to discuss likely recovery, mortality risk and the patient’s goals.\nIdentify reversible medical problems that warrant urgent optimization. Explain when delaying surgery may add risk and how orthogeriatric co-management can help.\nCompare anesthesia options for hip fracture surgery and outline a delirium prevention plan that addresses pain, medications, sleep and orientation.\nFor a fragility fracture outside the hip, explain how poor bone stock changes reduction and implant selection. Weigh the benefits and risks of cement augmentation.\nSpecify a weight-bearing and mobilization plan that accounts for fixation stability and the patient’s ability to follow restrictions.\nCoordinate nutrition, physical therapy, occupational therapy and discharge support. Define functional milestones that matter to the patient.\nAssign responsibility for osteoporosis assessment, fall prevention and treatment after discharge. Describe how a fracture liaison service can prevent gaps in care.","prep":"Review  /  Fragility fractures and their management in older adults https://pmc.ncbi.nlm.nih.gov/articles/PMC8538459/\nAAOS  /  Management of Hip Fractures in Older Adults https://www.aaos.org/globalassets/quality-and-practice-resources/hip-fractures-in-the-elderly/hipfxcpg.pdf#page=1\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 4 and 53","recommendedLiterature":"HIP ATTACK (2020)  /  Accelerated surgery versus standard care https://pubmed.ncbi.nlm.nih.gov/32050090/\nREGAIN (2021)  /  Spinal versus general anesthesia and recovery of walking https://pubmed.ncbi.nlm.nih.gov/34623788/\nHORIZON (2007)  /  Secondary prevention and mortality after hip fracture https://pubmed.ncbi.nlm.nih.gov/17878149/","oite":"Delirium and surgical delay are associated with longer hospitalization after hip fracture.  [PDF 44]\nWhen estimating recovery of independence, ask whether the patient walked without an aid before the fracture.  [PDF 39–40]"}},"conference:TR-15":{"title":"Proximal Femur Fractures — Femoral Neck, Intertrochanteric and Subtrochanteric","fields":{"objectives":"Relate femoral head perfusion to displacement. Use Garden and Pauwels classifications to assess femoral neck fracture stability and osteonecrosis risk.\nPlan timely closed or open reduction in a young adult. Discuss capsular decompression, reduction quality and selection of cannulated screws, a sliding hip screw or a femoral neck system.\nFor an older adult, weigh fixation against arthroplasty. Compare hemiarthroplasty with total hip replacement and justify the choice of stem fixation.\nUse AO/OTA morphology, lateral wall integrity, posteromedial support and reverse obliquity to choose a sliding hip screw or cephalomedullary nail.\nCompare nail lengths and lag screw versus blade fixation. Assess alignment, implant position and tip-apex distance to anticipate cutout, varus collapse and peri-implant fracture.\nPredict subtrochanteric displacement from muscle forces. Plan the entry point, nail and reduction aids, including percutaneous clamps or cerclage.\nRecognize atypical fracture features, review antiresorptive exposure, evaluate the opposite femur and discuss prophylactic fixation. Identify causes of delayed union, nonunion and implant failure.","prep":"Orthobullets  /  Femoral Neck Fractures https://www.orthobullets.com/trauma/1037/femoral-neck-fractures\nOrthobullets  /  Intertrochanteric Fractures https://www.orthobullets.com/trauma/1038/intertrochanteric-fractures\nOrthobullets  /  Subtrochanteric Fractures https://www.orthobullets.com/trauma/1039/subtrochanteric-fractures\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 53–56","recommendedLiterature":"FAITH (2017)  /  Sliding hip screws versus cancellous screws https://pubmed.ncbi.nlm.nih.gov/28262269/\nHEALTH (2019)  /  Total hip arthroplasty versus hemiarthroplasty https://pubmed.ncbi.nlm.nih.gov/31557429/\nWHiTE 5 (2022)  /  Cemented versus uncemented hemiarthroplasty https://pubmed.ncbi.nlm.nih.gov/35139272/\nINSITE (2023)  /  Nails versus sliding hip screws for trochanteric fractures https://pubmed.ncbi.nlm.nih.gov/37278998/\nBaumgaertner et al. (1995)  /  Tip-apex distance and fixation failure https://pubmed.ncbi.nlm.nih.gov/7608228/\nKrappinger et al. (2019)  /  Subtrochanteric nonunion after nailing https://pubmed.ncbi.nlm.nih.gov/30729990/","oite":"Displacement of a femoral neck fracture threatens head perfusion. The medial femoral circumflex artery is the main supply.  [PDF 38]\nValgus osteotomy can redirect shear toward compression in a young patient with femoral neck nonunion.  [PDF 40]\nReverse obliquity makes a standard sliding hip screw a poor choice.  [PDF 41]\nVarus and flexion are characteristic malalignment patterns after cephalomedullary fixation.  [PDF 43]"}},"conference:TR-19":{"title":"Femoral Shaft Fractures","fields":{"objectives":"Classify femoral shaft fractures by location and morphology. Predict displacement from the muscular forces acting on each fragment.\nOutline a screening strategy for an ipsilateral femoral neck fracture. Explain how identifying a neck fracture changes the reduction and fixation sequence.\nAdapt the initial stabilization plan to an open femur fracture or a floating knee, accounting for soft-tissue injury and the patient’s physiology.\nCompare antegrade and retrograde nailing. For an antegrade nail, match the trochanteric or piriformis entry point to implant geometry and proximal anatomy.\nDiscuss the evidence for reaming and select proximal and distal locking options appropriate to the fracture pattern.\nChoose reduction aids and demonstrate how to verify length, coronal and sagittal alignment, and rotation before final locking.\nInvestigate persistent pain or gait asymmetry after nailing. Distinguish malrotation, nonunion and implant failure and explain when revision merits consideration.","prep":"Orthobullets  /  Femoral Shaft Fractures https://www.orthobullets.com/trauma/1040/femoral-shaft-fractures\nAO Surgery Reference  /  Antegrade femoral nailing through the piriformis entry point https://surgeryreference.aofoundation.org/orthopedic-trauma/adult-trauma/femoral-shaft/approach/antegrade-nailing-approach-with-piriformis-entry-point\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 57","recommendedLiterature":"Canadian Orthopaedic Trauma Society (2003)  /  Reaming and femoral nonunion https://pubmed.ncbi.nlm.nih.gov/14630836/\nTornetta et al. (2007)  /  Screening for an associated femoral neck fracture https://pubmed.ncbi.nlm.nih.gov/17200308/\nJaarsma et al. (2004)  /  Rotational malalignment after femoral nailing https://pubmed.ncbi.nlm.nih.gov/15289684/\nMRI study (2024)  /  Occult femoral neck injuries with ipsilateral shaft fractures https://pubmed.ncbi.nlm.nih.gov/38538883/","oite":"A same-side femoral neck fracture can be vertical, minimally displaced and missed beside an obvious shaft fracture.  [PDF 44]\nAfter a long-bone fracture, hypoxemia with altered mentation and petechiae suggests fat embolism syndrome.  [PDF 44]\nComminution increases malrotation risk. Compare femoral rotation with the opposite side on CT when malrotation is suspected.  [PDF 45]"}},"conference:TR-20":{"title":"Distal Femur Fractures","fields":{"objectives":"Distinguish extra-articular, partial articular and complete articular fractures using AO/OTA criteria. Identify a coronal plane Hoffa fragment on CT.\nSelect an exposure that permits direct assessment of the joint. Plan reduction and fixation of the articular block before restoring its relationship to the shaft.\nCompare a lateral locked plate with a retrograde nail using distal segment length, joint involvement, alignment and available fixation points.\nExplain how medial comminution and osteoporotic bone affect construct stability. Justify when dual plating or a nail-plate combination may be useful.\nAssess whether the distal femur is reconstructible. Weigh fixation against distal femoral replacement in the context of bone stock, arthritis and baseline function.\nDevelop a postoperative weight-bearing plan based on reduction, construct strength and the patient’s mobility needs.\nInterpret serial radiographs for loss of alignment, stalled healing or hardware failure. Distinguish mechanical and biologic contributors to nonunion.","prep":"Orthobullets  /  Distal Femur Fractures https://www.orthobullets.com/trauma/1041/distal-femur-fractures\nReview  /  Osteoporotic distal femur fractures and fixation options https://pmc.ncbi.nlm.nih.gov/articles/PMC11973033/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 58","recommendedLiterature":"Henderson et al. (2011)  /  Healing complications after locked plating https://pubmed.ncbi.nlm.nih.gov/21248560/\nRicci et al. (2014)  /  Predictors of locked plate failure in 335 fractures https://pubmed.ncbi.nlm.nih.gov/23760176/\nDunbar et al. (2023)  /  Randomized comparison of plating and retrograde nailing https://pubmed.ncbi.nlm.nih.gov/36026544/","oite":"CT can reveal an occult coronal condylar split. Hoffa fractures involve the lateral condyle more often than the medial condyle.  [PDF 46–47]\nGastrocnemius pull can extend and posteriorly translate the distal fragment.  [PDF 47]\nA lateral plate positioned too far posteriorly on the condyles can translate the distal fragment medially as screws engage.  [PDF 47]"}},"conference:TR-22":{"title":"Patella Fractures and Fracture-Associated Extensor Mechanism Injuries","fields":{"objectives":"Explain how the patella increases the quadriceps moment arm and how the retinacula contribute to active knee extension after fracture.\nDistinguish transverse, comminuted and inferior pole patterns. Identify articular incongruity and assess the soft-tissue envelope.\nAssess active extension and straight-leg raise. Explain how pain or intact retinacula can complicate interpretation and evaluate associated tendon injury.\nChoose operative or nonoperative care based on extensor continuity, displacement, joint congruity and functional needs.\nMatch tension-band constructs, cannulated screws, plates or sutures to fragment size and bone quality. Explain how to restore articular congruity and extensor continuity.\nPlan bracing, weight-bearing, progressive motion and strengthening based on the stability of fixation and any associated soft-tissue repair.\nDifferentiate extensor lag from loss of passive extension. Evaluate stiffness, symptomatic hardware, loss of fixation, infection and nonunion.","prep":"Orthobullets  /  Patella Fracture https://www.orthobullets.com/trauma/1042/patella-fracture\nReview  /  Patellar fractures, fixation choices and rehabilitation https://pmc.ncbi.nlm.nih.gov/articles/PMC12576355/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 60","recommendedLiterature":"Dy et al. (2012)  /  Reoperation, nonunion and infection after patellar fixation https://pubmed.ncbi.nlm.nih.gov/22902732/\nHoshino et al. (2013)  /  Tension bands with cannulated screws versus K-wires https://pubmed.ncbi.nlm.nih.gov/23553301/\nMeta-analysis (2024)  /  Complications after operative patella fracture treatment https://pubmed.ncbi.nlm.nih.gov/38980395/","oite":"A smoothly corticated superolateral fragment suggests a bipartite patella.  [PDF 48]\nInferior pole excision can lower the patella. Recognize patella baja as a complication.  [PDF 48]\nBending both ends of tension-band K-wires helps limit migration.  [PDF 47–48]"}},"conference:TR-24":{"title":"Tibial Plateau Fractures","fields":{"objectives":"Classify a plateau fracture with Schatzker and AO/OTA criteria. Use CT to map the medial, lateral and posterior columns and identify the dominant shear or depression pattern.\nAssess skin, compartments and limb perfusion. Decide when to use a spanning fixator and how to place pins outside future incisions and implants.\nAnticipate meniscal and ligament injuries and explain how they affect exposure, reduction and postoperative stability.\nChoose operative or nonoperative care based on stability, widening, depression, alignment and patient factors.\nSelect approaches for posteromedial and posterolateral fragments. Explain when a lateral plate needs supplemental buttress fixation.\nPlan elevation of a depressed joint surface, management of the resulting void and subchondral screw placement. Check slope, width and mechanical alignment.\nRelate residual instability, malalignment and cartilage injury to post-traumatic arthritis.","oite":"The lateral plateau is convex and sits higher than the concave medial plateau.  [PDF 51]\nA medial plateau fracture can behave like a knee dislocation. Check limb perfusion and common peroneal nerve function.  [PDF 51]\nMarked lateral joint depression should raise suspicion for an associated lateral meniscal tear.  [PDF 51]\nRestoring stability and the mechanical axis matters even when the articular surface looks well reduced.  [PDF 51]","prep":"Orthobullets  /  Tibial Plateau Fractures https://www.orthobullets.com/trauma/1044/tibial-plateau-fractures\nClassification review  /  Compare Schatzker, AO/OTA and three-column CT assessment https://pmc.ncbi.nlm.nih.gov/articles/PMC3848575/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 62","recommendedLiterature":"Schatzker et al. (1979)  /  The Toronto experience and fracture patterns https://pubmed.ncbi.nlm.nih.gov/445923/\nCanadian Orthopaedic Trauma Society (2006)  /  Circular fixation versus ORIF https://pubmed.ncbi.nlm.nih.gov/17142411/\nLuo et al. (2010)  /  Three-column fixation for complex plateau fractures https://pubmed.ncbi.nlm.nih.gov/20881634/\nComparative study (2024)  /  Surgery versus observation for minimal displacement https://pubmed.ncbi.nlm.nih.gov/38813973/"}},"conference:TR-25":{"title":"Tibial Shaft and Distal Tibial Metaphyseal Fractures","fields":{"objectives":"Classify tibial shaft and distal metaphyseal fractures and examine the soft-tissue envelope. Identify when an open wound or evolving compartment syndrome changes priorities.\nChoose casting, nailing, plating or external fixation. Explain how joint extension, segment length and soft-tissue injury affect the choice.\nCompare suprapatellar and infrapatellar nailing. Select a starting point on AP and lateral images and predict deformity in a short proximal segment.\nPlan reduction aids and blocking screws for proximal and distal metaphyseal fractures. Explain when fibular fixation helps and when it may prevent tibial reduction.\nCheck length, alignment and rotation before locking. Base postoperative loading on the fracture, construct and associated injuries.\nDistinguish malalignment from delayed healing and nonunion. Assess fixation, biology and infection before recommending revision.","oite":"A blocking screw can narrow the nail path in a short metaphyseal fragment. Identify the concavity of the anticipated deformity.  [PDF 54]\nSemiextended nailing relaxes the extensor mechanism and helps control apex-anterior deformity proximally.  [PDF 54]\nAn isolated tibial fracture with an intact fibula can heal in varus.  [PDF 56]\nGreat-toe extension weakness with first web-space sensory loss after nailing suggests deep peroneal dysfunction.  [PDF 56]","prep":"Orthobullets  /  Tibial Shaft Fractures https://www.orthobullets.com/trauma/1045/tibial-shaft-fractures\nOrthobullets  /  Proximal Third Tibia Fracture https://www.orthobullets.com/trauma/1062/proximal-third-tibia-fracture\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 63","recommendedLiterature":"SPRINT (2008)  /  Reamed versus unreamed nails in open and closed fractures https://pubmed.ncbi.nlm.nih.gov/19047701/\nTRUST (2016)  /  Low-intensity pulsed ultrasound after tibial nailing https://pubmed.ncbi.nlm.nih.gov/27797787/\nUK FixDT (2017)  /  Locked plates versus nails for extra-articular distal fractures https://pubmed.ncbi.nlm.nih.gov/29136444/\nFIXIT (2022)  /  Definitive ring versus internal fixation for severe open fractures https://pubmed.ncbi.nlm.nih.gov/36149241/"}},"conference:TR-26":{"title":"Ankle Fractures and Syndesmotic Injuries","fields":{"objectives":"Apply Lauge-Hansen, Danis-Weber and AO/OTA classifications. Contrast supination and pronation external rotation patterns and identify bimalleolar-equivalent injuries.\nUse mortise, stress and weight-bearing radiographs to assess stability. Examine the proximal fibula when a Maisonneuve injury is possible.\nRestore fibular length and rotation. Select medial malleolar fixation and explain when persistent medial instability may warrant deltoid exploration or repair.\nUse CT to assess posterior malleolar morphology, impaction and incisura involvement. Select an approach and fixation strategy.\nReassess the syndesmosis after bony fixation. Compare screw and suture-button constructs and identify malreduction.\nAdapt fixation and rehabilitation for diabetes and neuropathy. Recognize the consequences of malunion, chronic instability and post-traumatic arthritis.","oite":"Supination-adduction can produce a vertical medial malleolar fracture. Inspect the anteromedial plafond for impaction.  [PDF 60]\nIn supination-external rotation, anterior syndesmotic injury precedes the fibular fracture. Pronation-external rotation starts medially.  [PDF 61]\nRamsey and Hamilton measured about 42% less contact area with 1 mm of lateral talar shift in their experimental model.  [PDF 62]\nRestore fibular length and assess syndesmotic reduction directly. Malreduction is a key fixation complication.  [PDF 60–62]","prep":"Orthobullets  /  Ankle Fractures https://www.orthobullets.com/trauma/1047/ankle-fractures\nClinical review  /  Foot and ankle fractures in patients with diabetes https://pmc.ncbi.nlm.nih.gov/articles/PMC10265356/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 65","recommendedLiterature":"Ramsey and Hamilton (1976)  /  Lateral talar shift and contact area https://pubmed.ncbi.nlm.nih.gov/1262367/\nAIM (2016)  /  Close-contact casting versus surgery in older adults https://pubmed.ncbi.nlm.nih.gov/27727383/\nCROSSBAT (2017)  /  Operative versus nonoperative care for selected type B fractures https://pubmed.ncbi.nlm.nih.gov/28348185/\nRODEO (2021)  /  Routine versus on-demand syndesmotic screw removal https://pubmed.ncbi.nlm.nih.gov/34719269/\nWAX (2024)  /  Early versus delayed weight-bearing after surgery https://pubmed.ncbi.nlm.nih.gov/38848738/\nPOSTFIX (2025)  /  Fixation of medium-sized posterior fragments in type B fractures https://pubmed.ncbi.nlm.nih.gov/40164176/\nSUPER-FIN (2026)  /  Casting versus surgery for stress-positive Weber B fractures https://pubmed.ncbi.nlm.nih.gov/41534905/"}},"conference:TR-27":{"title":"Tibial Pilon Fractures","fields":{"objectives":"Relate axial loading and foot position to plafond impaction and fracture morphology. Classify the injury using Rüedi-Allgöwer and AO/OTA criteria.\nAssess swelling, fracture blisters and open wounds. Decide whether to stage treatment and identify the soft-tissue findings that permit definitive surgery.\nPlan an ankle-spanning frame that restores length and alignment while preserving future surgical approaches. Explain how post-reduction CT changes the plan.\nMap anterolateral, posterolateral and medial fragments. Choose an approach and decide whether and when to fix the fibula.\nSequence articular reconstruction, elevation of impacted fragments, metaphyseal void management and plate placement. Identify indications for definitive external fixation.\nEvaluate wound breakdown, infection, nonunion and post-traumatic arthritis. Interpret local antibiotic evidence in the population studied.","oite":"Map the Chaput fragment to the anterior inferior tibiofibular ligament and the Volkmann fragment to the posterior inferior tibiofibular ligament.  [PDF 58]\nA spanning frame uses ligament tension to restore alignment before the planning CT.  [PDF 59]\nFor a complete articular injury, reconstruct the joint block before connecting the metaphysis to the shaft.  [PDF 59]","prep":"Orthobullets  /  Tibial Plafond Fractures https://www.orthobullets.com/trauma/1046/tibial-plafond-fractures\nCurrent concepts review  /  Management of Pilon Fractures https://pmc.ncbi.nlm.nih.gov/articles/PMC8732374/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 64","recommendedLiterature":"Rüedi and Allgöwer (1979)  /  Operative reconstruction of the distal tibial joint surface https://pubmed.ncbi.nlm.nih.gov/376196/\nTornetta and Gorup (1996)  /  CT and operative planning https://pubmed.ncbi.nlm.nih.gov/8625591/\nSirkin et al. (1999)  /  Staged soft-tissue management https://pubmed.ncbi.nlm.nih.gov/10052780/\nVANCO (2021)  /  Local vancomycin in high-risk plateau and pilon fractures https://pubmed.ncbi.nlm.nih.gov/33760010/\nTOBRA (2026)  /  Adding local tobramycin to vancomycin in high-risk tibial fractures https://pubmed.ncbi.nlm.nih.gov/41984450/"}},"conference:TR-28":{"title":"Case Conference: Tibia, Knee, Ankle and Pilon Trauma","fields":{"objectives":"On plateau CT, identify the fragment most likely to displace under load. Defend an approach and show where a buttress plate would oppose shear.\nAfter a traumatic knee dislocation, prioritize reduction, repeated vascular assessment and temporary stabilization. Identify findings that require urgent vascular escalation.\nFor a short proximal or distal tibial segment, sketch the anticipated nail path and a blocking screw that redirects it. Explain which patients resemble those in SPRINT and FixDT.\nFor a complex ankle injury, choose the order of posterior malleolar and fibular fixation. Demonstrate how to confirm syndesmotic reduction and residual instability.\nUse RODEO and WAX to discuss screw removal and loading as separate decisions. Identify reasons a patient may fall outside the trial populations.\nFor a swollen pilon injury, defend a staged reconstruction plan. Explain which CT or soft-tissue finding would change the definitive approach.","oite":"A knee dislocation puts both the popliteal artery and common peroneal nerve at risk.  [PDF 49]\nAfter reduction, an ankle-brachial index below 0.9 warrants vascular imaging. A persistently pulseless, poorly perfused foot needs immediate vascular intervention.  [PDF 50]\nA medial skin dimple can indicate that the femoral condyle has buttonholed through the capsule, blocking closed reduction.  [PDF 50]","prep":"Orthobullets  /  Knee Dislocation https://www.orthobullets.com/trauma/1043/knee-dislocation\nVascular assessment  /  Physical examination and ABI after knee dislocation https://pmc.ncbi.nlm.nih.gov/articles/PMC4868171/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 61–65","recommendedLiterature":"Mills et al. (2004)  /  Ankle-brachial index after knee dislocation https://pubmed.ncbi.nlm.nih.gov/15211135/\nSPRINT (2008)  /  How does an open fracture affect the reaming discussion? https://pubmed.ncbi.nlm.nih.gov/19047701/\nUK FixDT (2017)  /  Which fracture patterns were included? https://pubmed.ncbi.nlm.nih.gov/29136444/\nRODEO (2021)  /  When is screw removal warranted? https://pubmed.ncbi.nlm.nih.gov/34719269/\nWAX (2024)  /  Who was eligible for earlier loading? https://pubmed.ncbi.nlm.nih.gov/38848738/\nSirkin et al. (1999)  /  What determines the timing of definitive pilon fixation? https://pubmed.ncbi.nlm.nih.gov/10052780/"}},"conference:TR-29":{"title":"Proximal Humerus Fractures","fields":{"objectives":"Identify the head, shaft and tuberosities on shoulder imaging. Relate cuff insertions, the axillary nerve and circumflex vessels to displacement and surgical risk.\nApply Neer and AO/OTA criteria. Distinguish surgical neck injuries from anatomic neck fractures, head splits and fracture-dislocations.\nUse the medial hinge, metaphyseal extension and fracture pattern to estimate head ischemia. Explain why this estimate cannot establish future osteonecrosis.\nChoose observation, fixation or arthroplasty using stability, bone quality, baseline function and patient goals. Explain which injuries fall outside PROFHER.\nPlan management of greater and lesser tuberosity fragments. Compare nails with locking plates and explain how reduction and medial support affect fixation.\nCompare hemiarthroplasty with reverse shoulder arthroplasty. Evaluate varus collapse, joint penetration by screws, fixation failure and osteonecrosis.","oite":"A short medial calcar segment under 8 mm and medial hinge disruption suggest head ischemia. Neither finding guarantees osteonecrosis.  [PDF 18]\nInferomedial calcar screws help resist varus collapse. Look for penetration of the joint if the head settles.  [PDF 19]\nGreater tuberosity healing after reverse arthroplasty can improve external rotation and forward elevation.  [PDF 19]","prep":"Orthobullets  /  Proximal Humerus Fractures https://www.orthobullets.com/trauma/1015/proximal-humerus-fractures\nOTA Core Curriculum  /  Upper extremity fracture lectures https://education.ota.org/core-curriculum-lectures-upperextremity\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 36","recommendedLiterature":"Hertel et al. (2004)  /  Predictors of humeral head ischemia https://pubmed.ncbi.nlm.nih.gov/15220884/\nPROFHER (2015)  /  Surgery versus nonsurgical care for displaced surgical neck injuries https://pubmed.ncbi.nlm.nih.gov/25756440/\nPROFHER (2017)  /  Five-year functional outcomes https://pubmed.ncbi.nlm.nih.gov/28249980/\nDelPhi (2020)  /  Reverse arthroplasty versus plate fixation at two years https://pubmed.ncbi.nlm.nih.gov/31977825/\nNITEP (2023)  /  Locking plate, hemiarthroplasty or nonoperative care in older adults https://pubmed.ncbi.nlm.nih.gov/38015877/\nDelPhi (2024)  /  Five-year comparison of reverse arthroplasty and plate fixation https://pubmed.ncbi.nlm.nih.gov/39303024/"}},"conference:TR-30":{"title":"Humeral Shaft Fractures","fields":{"objectives":"Classify a shaft fracture by level and morphology. Predict displacement from the deltoid, pectoralis major and rotator cuff insertions.\nAssess length, alignment and rotation. Select candidates for functional bracing and describe the clinical and radiographic signs that should prompt reconsideration.\nCompare the tradeoffs of bracing and surgery, including early function, nonunion, crossover to surgery and long-term disability.\nChoose among open plating, minimally invasive plate osteosynthesis and intramedullary nailing. Match the approach to fracture location and identify the radial nerve at risk.\nDocument motor and sensory findings before and after manipulation. Distinguish a primary radial palsy from a new deficit after reduction or fixation.\nExplain when observation, further investigation or nerve exploration is appropriate. Evaluate persistent fracture motion, symptomatic malunion and implant failure.","oite":"A Holstein–Lewis pattern is a distal-third spiral fracture. Document radial nerve function.  [PDF 21]\nPersistent fracture mobility at six weeks during bracing raises concern for nonunion.  [PDF 21]\nDuring posterior exposure, tracing the posterior antebrachial cutaneous nerve proximally can help locate the radial nerve.  [PDF 22]","prep":"Orthobullets  /  Humeral Shaft Fractures https://www.orthobullets.com/trauma/1016/humeral-shaft-fractures\nEFORT Open Reviews  /  Humeral shaft fractures and radial nerve management https://pmc.ncbi.nlm.nih.gov/articles/PMC7845564/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 37","recommendedLiterature":"Sarmiento et al. (2000)  /  Functional bracing of humeral shaft fractures https://pubmed.ncbi.nlm.nih.gov/10761938/\nShao et al. (2005)  /  Radial nerve palsy and recovery https://pubmed.ncbi.nlm.nih.gov/16326879/\nFISH (2020)  /  Plate fixation versus functional bracing https://pubmed.ncbi.nlm.nih.gov/32396179/\nHUMMER (2022)  /  Prospective cohort comparing operative and nonoperative care https://pubmed.ncbi.nlm.nih.gov/35138426/\nHumeral Shaft Fracture Fixation trial (2025)  /  Early functional recovery after surgery versus bracing https://pubmed.ncbi.nlm.nih.gov/40136271/"}},"conference:TR-31":{"title":"Distal Humerus and Olecranon Fractures","fields":{"objectives":"Use AO/OTA criteria to distinguish extra-articular, partial articular and complete articular distal humerus injuries. Map both columns and the joint fragments on CT.\nChoose a triceps-sparing exposure or olecranon osteotomy. Weigh visualization against osteotomy morbidity and plan ulnar nerve protection.\nReconstruct the articular block and connect it to the shaft. Compare parallel and orthogonal plates, distal screw purchase and supracondylar compression.\nFor an older patient with comminution, assess reconstructibility, bone stock and functional demands before choosing fixation or total elbow arthroplasty.\nApply the Mayo classification to olecranon fractures. Assess extensor continuity and elbow stability, then compare tension-band wiring, plate fixation and nonoperative care.\nPlan protected motion and assess stiffness, ulnar neuropathy, nonunion, symptomatic implants and loss of fixation.","oite":"If total elbow arthroplasty remains an option, consider a triceps-preserving exposure before committing to an olecranon osteotomy.  [PDF 24–25]\nA chevron osteotomy crosses the bare area of the proximal ulna with the apex directed distally.  [PDF 25]\nA simple transverse olecranon fracture can suit tension-band wiring. Comminution favors plating.  [PDF 29]\nA wire projecting beyond the anterior ulnar cortex can injure the anterior interosseous nerve or restrict forearm rotation.  [PDF 29–30]","prep":"Orthobullets  /  Distal Humerus Fractures https://www.orthobullets.com/trauma/1017/distal-humerus-fractures\nOrthobullets  /  Olecranon Fractures https://www.orthobullets.com/trauma/1022/olecranon-fractures\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 39 and 41","recommendedLiterature":"O’Driscoll (2005)  /  Principles of stable distal humerus fixation https://pubmed.ncbi.nlm.nih.gov/15726080/\nMcKee et al. (2009)  /  Fixation versus total elbow arthroplasty in older adults https://pubmed.ncbi.nlm.nih.gov/18823799/\nDuckworth et al. (2017)  /  Olecranon plating versus tension-band wiring https://pubmed.ncbi.nlm.nih.gov/28763412/\nDuckworth et al. (2017)  /  Operative versus nonoperative care in older adults https://pubmed.ncbi.nlm.nih.gov/28663405/\nSOFIE (2025)  /  Displaced olecranon fractures in older adults with stable elbows https://pubmed.ncbi.nlm.nih.gov/39787259/\nRandomized trial (2025)  /  Tension bands versus precontoured olecranon plates https://pubmed.ncbi.nlm.nih.gov/40644505/"}},"conference:TR-32":{"title":"Elbow Fracture-Dislocations and Instability","fields":{"objectives":"Distinguish a simple elbow dislocation from a fracture-dislocation. After reduction, assess joint congruity, neurovascular function and the stable arc of motion.\nExplain how the coronoid, radial head and collateral ligaments resist displacement. Use the injury pattern to predict which stabilizers have failed.\nClassify radial head fractures by Mason type and coronoid fractures by size and location. Explain why a small anteromedial fragment can matter.\nDistinguish a terrible triad from varus posteromedial instability and a transolecranon fracture-dislocation. Identify the structure each reconstruction must restore.\nChoose radial head fixation or replacement, plan coronoid management and reassess stability after lateral ligament repair.\nFor persistent instability, weigh medial repair, a hinged external fixator or an internal joint stabilizer. Plan protected motion and monitor for stiffness or recurrent subluxation.","oite":"Axial compression with valgus and forearm supination can produce a posterolateral dislocation or terrible triad. [PDF 27–28]\nAn anteromedial coronoid fracture should prompt a search for lateral ligament injury and varus posteromedial instability. [PDF 29]\nThe anterior bundle of the medial collateral ligament inserts on the sublime tubercle. It resists valgus stress through midflexion. [PDF 28–29]\nIn a terrible triad, reassess valgus stability after bony and lateral repair before deciding on medial repair. [PDF 28]\nLoss of terminal extension is common after elbow dislocation. [PDF 27]","prep":"Orthobullets  /  Terrible Triad Injury of Elbow https://www.orthobullets.com/trauma/1021/terrible-triad-injury-of-elbow\nReview  /  Coronoid fractures and traumatic elbow instability https://pmc.ncbi.nlm.nih.gov/articles/PMC10638561/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 40–41","recommendedLiterature":"Regan and Morrey (1989)  /  Coronoid fracture classification https://pubmed.ncbi.nlm.nih.gov/2793888/\nO’Driscoll et al. (2003)  /  Difficult elbow fractures and operative pitfalls https://pubmed.ncbi.nlm.nih.gov/12690844/\nPugh et al. (2004)  /  Stabilization of terrible triad injuries https://pubmed.ncbi.nlm.nih.gov/15173283/\nFuncSiE (2017)  /  Early motion versus casting after simple dislocation https://pubmed.ncbi.nlm.nih.gov/26175020/"}},"conference:TR-33":{"title":"Forearm Fractures, Fracture-Dislocations and Complex Upper Extremity Injuries","fields":{"objectives":"Explain how radial bow, length, rotation and the interosseous membrane permit pronation and supination. Examine the wrist and elbow in any forearm shaft injury.\nPlan separate radial and ulnar exposures for both-bone fractures. Select compression or bridge plating and verify rotation. Identify isolated ulnar fractures suitable for bracing.\nClassify Monteggia injuries using Bado and Jupiter criteria. Recognize variants and troubleshoot persistent radial head dislocation after ulnar fixation.\nFor a Galeazzi injury, restore radial anatomy and reassess the distal radioulnar joint (DRUJ). Distinguish residual instability from a block to reduction.\nRecognize longitudinal instability after a radial head fracture. Compare acute and delayed management of an Essex-Lopresti injury.\nSequence temporary stabilization and definitive reconstruction for a floating elbow or segmental injury. Account for vascular compromise, nerve deficits and ipsilateral shoulder injury.\nDistinguish malunion, nonunion and radioulnar synostosis when evaluating failed fixation.","oite":"After a Monteggia injury, test the posterior interosseous nerve. Wrist extension may persist with radial deviation despite weak finger extension. [PDF 31]\nAnnular ligament interposition can block radial head reduction. [PDF 30–31]\nEssex-Lopresti combines a radial head fracture, interosseous membrane tear and DRUJ dislocation. [PDF 32]\nA distal radial shaft fracture within 7.5 cm of the wrist joint increases suspicion for DRUJ instability. The extensor carpi ulnaris tendon can block reduction. [PDF 36]\nSeparate approaches reduce radioulnar synostosis risk. [PDF 33]","prep":"Orthobullets  /  Radius and Ulnar Shaft Fractures https://www.orthobullets.com/trauma/1025/radius-and-ulnar-shaft-fractures\nReview  /  Management of the Essex-Lopresti Injury https://pmc.ncbi.nlm.nih.gov/articles/PMC4959902/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 41–42","recommendedLiterature":"Anderson et al. (1975)  /  Compression plating of forearm shaft fractures https://pubmed.ncbi.nlm.nih.gov/1091653/\nSchemitsch and Richards (1992)  /  Radial bow and function after fixation https://pubmed.ncbi.nlm.nih.gov/1522093/\nRettig and Raskin (2001)  /  Galeazzi fracture level and DRUJ stability https://pubmed.ncbi.nlm.nih.gov/11279568/\nEssex-Lopresti (1951)  /  Radial head fracture with distal radioulnar dislocation https://pubmed.ncbi.nlm.nih.gov/14832324/\nHotchkiss et al. (1989)  /  Interosseous membrane mechanics and radial migration https://pubmed.ncbi.nlm.nih.gov/2703671/\nTrousdale et al. (1992)  /  Early versus delayed recognition of radioulnar dissociation https://pubmed.ncbi.nlm.nih.gov/1469008/"}},"conference:TR-36":{"title":"Fracture Nonunion","fields":{"objectives":"Distinguish delayed union from nonunion using symptoms, time course and serial radiographs. Describe hypertrophic, oligotrophic and atrophic patterns.\nAssess alignment, fracture gap, stability and implant breakage. Use the diamond concept to identify mechanical and biological barriers to union.\nEvaluate host risk factors, perfusion and soft-tissue quality. Plan a workup for occult infection before labeling a nonunion aseptic.\nFor a nailed long bone, compare dynamization, exchange nailing and augmentation plating. Explain when shortening or loss of alignment makes dynamization risky.\nPlan revision compression plating for a humeral nonunion and identify why a proximal femur construct failed before selecting revision fixation.\nCompare iliac crest and reamer-irrigator-aspirator autograft with allograft and orthobiologics. Define a loading plan and milestones for reassessing union.","oite":"Persistent motion without visible callus at six weeks raises concern for humeral shaft nonunion. [PDF 23]\nIn a young adult with femoral neck nonunion, a valgus osteotomy can redirect shear toward compression. [PDF 40]\nFor femoral shaft nonunion after nailing, compare reamed exchange nailing with plate augmentation. [PDF 45–46]\nAn open tibial shaft injury with a residual gap and little cortical contact carries increased nonunion risk. [PDF 55]","prep":"OTA Core Curriculum  /  Fracture healing lectures (login may be required) https://education.ota.org/core-curriculum-lectures-fracture-healing\nReview  /  Biology and management of atrophic long-bone nonunion https://pmc.ncbi.nlm.nih.gov/articles/PMC13206919/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 30","recommendedLiterature":"Giannoudis et al. (2007)  /  The diamond concept of fracture healing https://pubmed.ncbi.nlm.nih.gov/18224731/\nHierholzer et al. (2006)  /  Humeral nonunion plating and graft selection https://pubmed.ncbi.nlm.nih.gov/16818968/\nDawson et al. (2014)  /  Reamer-irrigator-aspirator versus iliac crest graft https://pubmed.ncbi.nlm.nih.gov/24625833/\nTRUST (2016)  /  Ultrasound in acute tibial fractures and limits of extrapolation https://pubmed.ncbi.nlm.nih.gov/27797787/\nRandomized trial (2024)  /  Plate augmentation versus nail exchange in the femur https://pubmed.ncbi.nlm.nih.gov/39598072/"}},"conference:TR-37":{"title":"Fracture Malunion and Deformity Correction","fields":{"objectives":"Relate gait, joint motion, compensatory posture and the patient’s goals to the deformity. Distinguish true limb shortening from an apparent discrepancy.\nDraw the mechanical and anatomic axes on standing radiographs. Measure joint orientation and localize coronal and sagittal angulation.\nEvaluate torsion clinically and with comparative CT when appropriate. Identify translation, shortening and articular incongruity that a single angular measurement misses.\nLocate the center of rotation of angulation (CORA). Predict the translation required if the osteotomy is performed away from the CORA.\nCompare opening wedge, closing wedge, dome and rotational osteotomies. Explain the expected effects on length, alignment and bone contact.\nChoose acute or gradual correction and a fixation strategy. For intra-articular malunion, assess the joint surface separately from the limb axis.\nDefine functional goals and anticipate nerve stretch, recurrent deformity, delayed healing and fixation failure.","oite":"After femoral nailing, compare rotation on CT with the opposite side. Comminution makes malrotation easier to miss. [PDF 45]\nAn intact fibula can predispose an isolated tibial shaft fracture to varus healing. [PDF 56]\nIn talar neck malunion, dorsal angulation can block dorsiflexion. Varus can restrict subtalar eversion. [PDF 63]","prep":"Systematic review  /  Tibial malunion assessment and correction https://pmc.ncbi.nlm.nih.gov/articles/PMC8956117/\nOTA Core Curriculum  /  Malunion evaluation and treatment (login may be required) https://education.ota.org/core-curriculum-lectures-fracture-healing\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 31","recommendedLiterature":"Paley et al. (1994)  /  Planning frontal and sagittal plane osteotomies https://pubmed.ncbi.nlm.nih.gov/8028886/\nPaley (2002)  /  Principles of Deformity Correction https://link.springer.com/book/10.1007/978-3-642-59373-4\nMilner et al. (2002)  /  Long-term outcomes after tibial shaft malunion https://pubmed.ncbi.nlm.nih.gov/12063331/"}},"conference:TR-38":{"title":"Fracture-Related Infection","fields":{"objectives":"Apply the international fracture-related infection definition. Separate confirmatory findings from suggestive signs that require further investigation.\nInterpret host and injury risk factors, inflammatory markers and imaging in context. Explain the limitations of each in a patient with a painful nonunion.\nPlan deep tissue sampling and histology. Interpret a single positive culture differently from concordant results in separate deep specimens.\nRelate biofilm, fixation stability, fracture union and soft-tissue viability to debridement with implant retention, exchange or removal.\nPlan debridement, dead-space management, local antibiotic delivery and definitive coverage. Compare single-stage and staged reconstruction for infected nonunion.\nCoordinate culture-directed therapy with infectious disease specialists. Distinguish eradication from suppression and assess when oral therapy is appropriate.","oite":"Smoking and a bicondylar pattern are infection risk factors after tibial plateau fixation. [PDF 52]\nAfter pelvic or acetabular fixation, consider obesity and injury severity when assessing deep infection risk. [PDF 71]\nAn antibiotic-loaded cement spacer can occupy a bone defect between debridement and later grafting. [PDF 7–8]","prep":"Clinical review  /  Definition and diagnosis of fracture-related infection https://pmc.ncbi.nlm.nih.gov/articles/PMC7608516/\nOTA Core Curriculum  /  Osteomyelitis and treatment decisions (login may be required) https://education.ota.org/core-curriculum-lectures-fracture-healing\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 29","recommendedLiterature":"Metsemakers et al. (2018)  /  International consensus definition https://pubmed.ncbi.nlm.nih.gov/28867644/\nGovaert et al. (2020)  /  Diagnostic criteria and specimen collection https://pubmed.ncbi.nlm.nih.gov/31855973/\nMetsemakers et al. (2020)  /  Treatment principles and implant decisions https://pubmed.ncbi.nlm.nih.gov/31659475/\nOVIVA (2019)  /  Oral versus intravenous therapy in bone and joint infection https://pubmed.ncbi.nlm.nih.gov/30699315/\nPOvIV (2025)  /  Antibiotic route specifically in fracture-related infection https://pubmed.ncbi.nlm.nih.gov/39841468/"}},"conference:TR-39":{"title":"Segmental Bone Loss and Limb Reconstruction","fields":{"objectives":"Measure a segmental defect after debridement. Assess remaining bone stock, stability, infection, perfusion and the soft-tissue envelope.\nCompare acute shortening with later length restoration, induced membrane reconstruction, bone transport and structural grafts for the same defect.\nExplain both Masquelet stages, including spacer placement, coverage, readiness for grafting, membrane preservation and the volume and source of graft needed.\nPlan a transport segment, distraction direction and docking site. Compare circular fixation with intramedullary transport in light of alignment and patient burden.\nWeigh a vascularized fibular graft against structural allograft. Explain how the recipient vessels and need for soft-tissue coverage affect selection.\nIdentify poor regenerate formation, premature consolidation, axial deviation and docking-site nonunion. Distinguish a problem at the regenerate from one at the docking site.","oite":"Distraction osteogenesis after acute shortening restores length through predominantly intramembranous bone formation. [PDF 7]\nThe induced membrane forms around a temporary PMMA spacer. The second stage replaces the spacer with graft. [PDF 7–8]\nA vascularized fibular graft is an option for a large segmental defect of the radius. [PDF 33]","prep":"Cambridge protocol  /  Management of segmental bone loss https://pmc.ncbi.nlm.nih.gov/articles/PMC8046487/\nScoping review  /  Motorized intramedullary bone transport https://pubmed.ncbi.nlm.nih.gov/42592138/\nOptional textbook  /  Rockwood and Green’s Fractures in Adults, 10th ed., ch. 30","recommendedLiterature":"Ilizarov (1989), part I  /  Stability and soft-tissue preservation https://pubmed.ncbi.nlm.nih.gov/2910611/\nIlizarov (1989), part II  /  Rate and rhythm of distraction https://pubmed.ncbi.nlm.nih.gov/2912628/\nPaley et al. (1989)  /  Tibial nonunion with bone loss https://pubmed.ncbi.nlm.nih.gov/2924458/\nMasquelet et al. (2000)  /  Induced membrane reconstruction https://pubmed.ncbi.nlm.nih.gov/10929461/\nTaylor et al. (1975)  /  Free vascularized bone grafting https://pubmed.ncbi.nlm.nih.gov/1096183/\nComparative study (2025)  /  Ring transport versus induced membrane in the tibia https://pubmed.ncbi.nlm.nih.gov/39750033/"}},"conference:SP-01":{"title":"Spinal Anatomy, Physical Examination and Neurologic Localization Workshop","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Compare vertebral bodies, facets and stabilizing ligaments across spinal regions. Demonstrate how facet orientation guides motion.\nTrace the cord and its blood supply to the conus. Distinguish a cord lesion from a cauda equina or isolated root lesion.\nSketch the exiting and traversing roots at one lumbar disc level and predict how moving a fragment laterally changes the exam.\nPerform a bilateral cervical and lumbar exam. Combine dermatomes, myotomes and reflexes to localize a deficit.\nAssess gait, tone and pathologic reflexes for upper versus lower motor neuron findings.\nDemonstrate Spurling, straight leg raise and femoral stretch tests. Describe which symptoms make each test informative.","oite":"C5 links deltoid and biceps weakness with altered lateral upper-arm sensation and a reduced biceps reflex. [PDF 1]\nAt L4-5, a paracentral herniation typically affects the traversing L5 root. A far-lateral fragment affects the exiting L4 root. [PDF 5]","prep":"ASIA | Use the ISNCSCI worksheet to rehearse key muscles and sensory points. https://asia-spinalinjury.org/international-standards-neurological-classification-sci-isncsci-worksheet/","recommendedLiterature":"Wainner et al. (2003) | How combinations of findings change the likelihood of cervical radiculopathy. https://pubmed.ncbi.nlm.nih.gov/12544957/\nSuri et al. (2011) | Which exam findings help distinguish midlumbar from lower root impingement? https://pubmed.ncbi.nlm.nih.gov/20543768/"}},"conference:SP-02":{"title":"Spine Imaging and Radiographic Interpretation","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Choose imaging for cervical or lumbar symptoms using ACR criteria. Explain when imaging adds little and when CT or CT myelography adds information beyond MRI.\nRead standard cervical and thoracolumbar views systematically. Identify transitional anatomy and explain how you numbered the levels.\nMeasure cervical lordosis and lumbar lordosis. Assess instability and explain when flexion-extension views are appropriate.\nCompare T1, T2 and STIR images for marrow, disc and posterior ligamentous complex abnormalities.\nDistinguish central canal, lateral recess and foraminal stenosis. Match degeneration to the exam before attributing symptoms.\nRecognize patterns concerning for infection or tumor and explain when contrast would clarify the differential.","oite":"Acute vertebral compression fractures typically show low T1 and high STIR signal from marrow edema. [PDF 5]\nAfter discectomy, scar tends to enhance diffusely with gadolinium. A recurrent fragment often has a nonenhancing center. [PDF 5]","prep":"ACR | Compare cervical pain variants with and without radiculopathy. https://acsearch.acr.org/docs/69426/Narrative/\nACR | Review low back pain scenarios involving red flags or prior surgery. https://acsearch.acr.org/docs/69483/Narrative/","recommendedLiterature":"Brinjikji et al. (2015) | Compare age-specific rates of degenerative findings in asymptomatic people. https://pubmed.ncbi.nlm.nih.gov/25430861/"}},"conference:SP-03":{"title":"Nonoperative Management of Spinal Disorders and Axial Neck and Back Pain","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Distinguish mechanical from inflammatory neck and back pain. Identify red flags that change the urgency of imaging or referral.\nCompare discogenic and facet pain with hip-spine overlap and sacroiliac pain. Explain the limits of localization by history alone.\nDiscuss natural history and identify psychosocial barriers to recovery. Set a functional goal for physical therapy and graded activity.\nUse ACP and NASS guidance to compare nonpharmacologic care and medication options for low back pain, including harms.\nDistinguish the roles of epidural steroid injections and selective root blocks for radicular symptoms from medial branch blocks and radiofrequency ablation for suspected facet pain.\nDefine what would prompt reassessment, advanced imaging or surgical referral.","oite":"Macrophages help clear displaced disc material, one mechanism by which a lumbar disc herniation can shrink over time. [PDF 5]","prep":"ACP | Compare noninvasive options for acute and chronic low back pain. https://pubmed.ncbi.nlm.nih.gov/28192789/\nNASS | Review the evidence grades for rehabilitation and interventional care. https://www.spine.org/Portals/0/Assets/Downloads/ResearchClinicalCare/Guidelines/LowBackPain.pdf","recommendedLiterature":"Fairbank et al. (2005) | MRC Spine Stabilisation Trial. Compare fusion with intensive rehabilitation in surgical candidates with chronic low back pain. https://pubmed.ncbi.nlm.nih.gov/15911537/"}},"conference:SP-04":{"title":"Perioperative Management and Complications in Spine Surgery","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Assess operative risk, bone quality and nutrition. Identify modifiable risks for infection and fixation failure.\nPlan positioning, pressure protection and imaging confirmation of the correct operative level before instrumentation.\nCompare SSEP, MEP and EMG monitoring. Use the AO Spine/Praxis pathway to organize the response to a signal change.\nRecognize an incidental durotomy and outline repair and follow-up for persistent CSF leakage.\nPrioritize the evaluation of a new postoperative deficit, including compressive epidural hematoma. Distinguish C5 palsy from a more extensive deficit.\nAssess dysphagia and voice changes after cervical surgery and identify signs of airway compromise.\nBalance VTE prevention against bleeding risk using NASS guidance and plan early mobilization and rehabilitation.","oite":"Hoarseness after anterior cervical exposure raises concern for recurrent laryngeal nerve injury. [PDF 2]\nRetraction near the longus colli can injure the sympathetic chain. Look for ipsilateral ptosis, miosis and reduced sweating. [PDF 2]","prep":"AO Spine/Praxis | Review monitoring and protocols for high-risk spine surgery. https://pubmed.ncbi.nlm.nih.gov/38526921/\nNASS | Compare antithrombotic recommendations across operative settings. https://www.spine.org/Portals/0/assets/downloads/ResearchClinicalCare/Guidelines/2025-Antithrombotic-Therapies.pdf","recommendedLiterature":"Lawton et al. (1995) | Examine how initial neurologic status and time to surgery relate to recovery after spinal epidural hematoma. https://pubmed.ncbi.nlm.nih.gov/7782824/"}},"conference:SP-06":{"title":"Degenerative Cervical Spine Disorders: Radiculopathy, Myelopathy and OPLL","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Localize root symptoms from a soft disc or foraminal narrowing by uncovertebral and facet disease. Use Spurling and shoulder abduction tests, MRI and electrodiagnosis to separate radiculopathy from peripheral entrapment.\nUse natural history and neurologic progression to choose observation, rehabilitation or surgery. Compare ACDF, arthroplasty and posterior foraminotomy, including approach-specific risks.\nIdentify hand dysfunction, gait imbalance and upper motor neuron signs. Grade severity with mJOA and Nurick and relate static and dynamic compression to MRI cord signal.\nApply AO Spine guidance to deterioration risk. Use sagittal alignment and the OPLL K-line to compare multilevel ACDF, corpectomy, laminoplasty and posterior decompression with fusion.\nIn rheumatoid disease, measure anterior and posterior atlantodental intervals. Recognize cranial settling and subaxial subluxation and explain when instability threatens the cord.","oite":"Relief of arm symptoms with the hand above the head supports cervical radiculopathy. [PDF 8]\nMyelopathy can worsen in steps, with stable intervals between declines. [PDF 8]\nRheumatoid pannus can weaken the transverse ligament and allow C1-C2 subluxation. [PDF 8]","prep":"AO Spine | Compare recommendations by myelopathy severity. https://pubmed.ncbi.nlm.nih.gov/29164035/\nFujiyoshi et al. | Practice drawing the K-line in cervical OPLL. https://pubmed.ncbi.nlm.nih.gov/19092610/","recommendedLiterature":"FACET | Compare posterior foraminotomy with ACDF for single-level radiculopathy. https://pubmed.ncbi.nlm.nih.gov/39047120/\nMobi-C IDE | Compare seven-year outcomes of disc replacement and fusion. https://pubmed.ncbi.nlm.nih.gov/29372135/\nCSM-S | Compare ventral and dorsal surgery for multilevel myelopathy. https://pubmed.ncbi.nlm.nih.gov/33687463/"}},"conference:SP-05":{"title":"Acute Spinal Cord Injury and Neurologic Emergencies","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Perform the ISNCSCI exam and assign an ASIA Impairment Scale grade. Explain how sacral sparing distinguishes complete from incomplete injury.\nLocalize central cord, anterior cord and Brown-Séquard syndromes from the motor and sensory exam.\nDistinguish conus from cauda equina dysfunction and recognize symptoms that require emergency evaluation.\nDifferentiate spinal shock from neurogenic shock. Prioritize resuscitation and discuss the evidence for blood pressure support.\nApply the 2024 AO Spine/Praxis guidance on decompression timing. Explain why the NASCIS steroid results remain controversial.\nRecognize autonomic dysreflexia and its triggers. Set early rehabilitation goals based on the neurologic level and preserved function.","oite":"After cervical hyperextension, greater weakness in the arms than the legs suggests central cord syndrome. [PDF 3]\nAnterior cord injury impairs motor function and pain and temperature sensation while relatively sparing vibration and position sense. [PDF 3]\nCord hemisection causes ipsilateral motor and proprioceptive loss with contralateral pain and temperature loss below the lesion. [PDF 3]\nA distended bladder can trigger autonomic dysreflexia with hypertension and headache. [PDF 4]","prep":"AO Spine/Praxis | Timing of decompression in acute spinal cord injury. https://pubmed.ncbi.nlm.nih.gov/38526922/\nAO Spine/Praxis | Hemodynamic support and certainty of evidence. https://pubmed.ncbi.nlm.nih.gov/38526923/","recommendedLiterature":"STASCIS | Assess the limitations of a prospective cohort comparing surgical timing. https://pubmed.ncbi.nlm.nih.gov/22384132/\nNASCIS II | Separate the overall trial result from the timing subgroup analysis. https://pubmed.ncbi.nlm.nih.gov/2278545/"}},"conference:SP-08":{"title":"Cervical Spine Trauma and Instability","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Apply NEXUS and the Canadian C-Spine Rule to eligible patients. Select imaging for clearance, ligament assessment and vertebral artery injury screening.\nUse AO Spine upper cervical categories to distinguish occipital condyle fracture, atlanto-occipital dissociation and atlas burst injury. Assess transverse ligament integrity and C1-C2 stability.\nClassify dens fractures by Anderson-D’Alonzo and weigh nonunion risk and frailty in older adults. Evaluate C2-C3 instability in hangman fractures.\nCompare collars, halo immobilization, anterior dens fixation, C1-C2 fusion and occipitocervical fusion. Anticipate halo and vascular complications.\nUse SLIC and AO Spine subaxial criteria to characterize compression, burst, flexion teardrop and distraction injuries, including disco-ligamentous disruption.\nDistinguish unilateral from bilateral facet dislocation. Compare closed and open reduction and anterior, posterior or combined stabilization. Address neurologic risk and return to sport.","oite":"The transverse atlantal ligament is a key restraint to atlantoaxial translation. [PDF 6]\nType II fractures cross the base of the dens. Type III fractures extend into the C2 body. [PDF 7]\nA classic hangman fracture involves both C2 pars and can allow C2 to translate on C3. [PDF 7]","prep":"AO Spine | Review the upper cervical injury classification and its validation. https://pubmed.ncbi.nlm.nih.gov/39960095/\nVaccaro et al. | Score morphology, ligament integrity and neurologic status with SLIC. https://pubmed.ncbi.nlm.nih.gov/17906580/","recommendedLiterature":"Stiell et al. | Compare the Canadian C-Spine Rule and NEXUS in alert, stable patients. https://pubmed.ncbi.nlm.nih.gov/14695411/"}},"conference:SP-10":{"title":"Case Conference: Cervical Spine Disorders and Trauma","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Localize an arm pain presentation and defend a choice among ACDF, disc replacement and posterior foraminotomy. Explain whether the patient would have qualified for FACET.\nFor multilevel myelopathy with OPLL, draw the K-line, assess alignment and use AO Spine guidance to defend an anterior or posterior approach.\nFor an older adult with an odontoid fracture, weigh C1-C2 stability, healing potential, frailty and the functional cost of fusion.\nFor a subaxial facet dislocation with cord injury, present the neurologic findings and justify the sequence of reduction, decompression and fixation.\nName the complication most likely to change each plan and explain how you would detect it early.","oite":"An anomalous vertebral artery can make a planned C1-C2 transarticular screw trajectory unsafe. [PDF 7]\nC5 is the most commonly affected root in postoperative palsy after cervical decompression. [PDF 8]\nDysphagia is common early after ACDF and often improves with time. [PDF 8]","prep":"AO Spine | Identify the myelopathy findings that change the recommendation. https://pubmed.ncbi.nlm.nih.gov/29164035/\nAO Spine/Praxis | Apply acute cord injury timing guidance to the trauma case. https://pubmed.ncbi.nlm.nih.gov/38526922/","recommendedLiterature":"FACET | Decide whether the study population matches the radiculopathy case. https://pubmed.ncbi.nlm.nih.gov/39047120/\nAOSpine geriatric odontoid study | Assess selection bias in the mortality comparison. https://pubmed.ncbi.nlm.nih.gov/23354104/"}},"conference:SP-11":{"title":"Degenerative Thoracolumbar Disc Disease, Radiculopathy and Stenosis","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Map central, paracentral, foraminal and far-lateral disc lesions to traversing or exiting roots. Distinguish protrusion, extrusion and sequestration on MRI.\nLocalize radiculopathy with straight leg raise, crossed straight leg raise and femoral stretch tests. Decide when electrodiagnostic testing could clarify a mismatch with MRI.\nExplain spontaneous disc regression and compare observation, epidural injection and early surgery. Contrast open, minimally invasive and far-lateral discectomy and discuss recurrence.\nIdentify central, lateral recess and foraminal stenosis from facet changes, cysts and thickened ligamentum flavum. Distinguish neurogenic from vascular claudication.\nChoose among laminotomy, laminectomy and foraminotomy. Explain how facet removal can destabilize a segment and when fusion merits consideration.\nRecognize when gait or reflex findings suggest tandem stenosis or thoracic myelopathy from a disc herniation or ossified ligamentum flavum.","oite":"Relief with forward flexion favors neurogenic claudication. Vascular symptoms may ease just by stopping, even while upright. [PDF 10]\nA synovial cyst arising from a lumbar facet can produce radicular pain or claudication. [PDF 10]\nThe Wiltse approach to a far-lateral disc passes between multifidus and longissimus. [PDF 5]","prep":"NASS | Review the diagnostic and treatment guidance for lumbar stenosis. https://pubmed.ncbi.nlm.nih.gov/23830297/\nLESS | Identify what the steroid added to the local anesthetic in this trial. https://pubmed.ncbi.nlm.nih.gov/24988555/","recommendedLiterature":"SPORT disc herniation | How did crossover affect the randomized comparison? https://pubmed.ncbi.nlm.nih.gov/17119140/\nPeul et al. | Compare time to relief with longer-term recovery in sciatica. https://pubmed.ncbi.nlm.nih.gov/17538084/\nSPORT stenosis | Compare randomized and as-treated results for isolated stenosis. https://pubmed.ncbi.nlm.nih.gov/18287602/"}},"conference:SP-13":{"title":"Lumbar Instability, Spondylolisthesis and Fusion","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Use Wiltse-Newman and Meyerding classifications to describe the cause and grade of a slip. Identify pars defects and measure slip angle, pelvic parameters and motion on dynamic views.\nRelate progression and neurologic findings to nonoperative care, decompression alone or fusion. Weigh in situ fusion against reduction for high-grade slips.\nCompare instrumented and uninstrumented posterolateral fusion. Explain load sharing, screw trajectories, rod mechanics and the roles of navigation, robotics and percutaneous fixation.\nCompare TLIF, PLIF, ALIF, LLIF and OLIF by access anatomy, direct versus indirect decompression and risk to vessels and the lumbar plexus.\nPlan cage position to restore segmental lordosis and limit subsidence. Compare autograft, allograft and substitutes, including indications and complications of rhBMP-2.\nAssess fusion on follow-up imaging and explain how trial eligibility affects the decision to add instrumentation.","oite":"Degenerative slips most often involve L4-5. A pars defect with an L5-S1 slip suggests the isthmic type. [PDF 10]\nReduction of an isthmic L5-S1 slip places the L5 root at particular risk. [PDF 10]\nPelvic incidence equals pelvic tilt plus sacral slope. [PDF 10]","prep":"Approach review | Compare anterior, oblique and lateral access for interbody fusion. https://pubmed.ncbi.nlm.nih.gov/39542543/\nSPORT | Separate the question of whether to operate from whether to add fusion. https://pubmed.ncbi.nlm.nih.gov/17538085/","recommendedLiterature":"SLIP | Identify how the investigators defined a stable slip. https://pubmed.ncbi.nlm.nih.gov/27074067/\nNORDSTEN-DS | Interpret the five-year noninferiority result and reoperation data. https://pubmed.ncbi.nlm.nih.gov/39111800/\nSwedish Spinal Stenosis Study | Compare outcomes with and without a slip. https://pubmed.ncbi.nlm.nih.gov/27074066/"}},"conference:SP-15":{"title":"Lumbar Revision Surgery, Pseudarthrosis and Adjacent Segment Disease","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Reconstruct the symptom timeline after lumbar surgery. Distinguish residual stenosis from recurrent narrowing, a new disc fragment and epidural fibrosis.\nDecide whether adjacent-level changes explain the current symptoms. Correlate the examination with standing alignment and neural compression.\nIdentify risks for pseudarthrosis. Compare CT and dynamic radiographs for evidence of union, implant loosening and construct failure.\nInvestigate occult infection and sagittal malalignment before attributing pain to a nonunion.\nDefend revision decompression alone or revision fusion. Choose an approach that accounts for scar, existing implants, alignment and the need for graft augmentation.\nDiscuss expected functional improvement separately from radiographic union. Identify modifiable risks for another failure.","oite":"After discectomy, epidural scar typically enhances with gadolinium. A recurrent disc fragment often has a nonenhancing center. [PDF 5]\nLaminectomy immediately adjacent to a posterior lumbar fusion is associated with greater risk of degeneration at that level. [PDF 10]","prep":"Peters et al. | Compare imaging tests against surgical exploration for nonunion. https://pubmed.ncbi.nlm.nih.gov/30796507/\nDerman and Singh | Review revision options after failed posterolateral or interbody fusion. https://pubmed.ncbi.nlm.nih.gov/32523486/","recommendedLiterature":"Ghiselli et al. | Examine how the study defined symptomatic adjacent-level disease. https://pubmed.ncbi.nlm.nih.gov/15252099/\nAdjacent laminectomy cohort | Consider confounding when interpreting revision risk. https://pubmed.ncbi.nlm.nih.gov/38597215/"}},"conference:SP-16":{"title":"Thoracolumbar Trauma, Ankylosed Spine and Vertebral Fragility Fractures","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Use the Denis columns, AO Spine classification and TLICS to distinguish compression, burst, distraction and translation or rotation injuries. Explain how the neurologic exam and posterior ligamentous complex affect stability.\nCompare early mobilization with and without a brace. Use load sharing, canal compromise and kyphosis risk to justify decompression, anterior or posterior reconstruction and fixation length.\nDistinguish ankylosing spondylitis from DISH on imaging. Explain how minor trauma can disrupt all three columns and why whole-spine imaging, positioning and repeat exams matter.\nPlan long-segment fixation in an ankylosed spine and anticipate perioperative complications.\nAssess fragility fracture risk. Use MRI, morphology and intravertebral clefts to distinguish acute osteoporotic collapse, delayed collapse (Kümmell disease) and suspected malignancy.\nCompare analgesia, bracing and mobilization with vertebroplasty or balloon kyphoplasty. Discuss cement leakage, adjacent fractures and how trial selection affects the evidence.\nRecognize progressive deformity or neurologic decline. Plan fixation in poor bone and secondary fracture prevention.","oite":"TLICS combines injury morphology, posterior ligamentous complex integrity and neurologic status. [PDF 9]\nA Chance fracture reflects flexion-distraction. Look for an associated bowel injury. [PDF 9]\nDISH can produce flowing ossification across preserved disc spaces. Marginal syndesmophytes and sacroiliitis favor ankylosing spondylitis. [PDF 6]","prep":"DGOU | Review imaging, positioning and fixation in ankylosed spines. https://pubmed.ncbi.nlm.nih.gov/30210963/\nNASS guideline index | Select the 2024 osteoporotic vertebral fracture guideline. https://www.spine.org/Research/Clinical-Guidelines","recommendedLiterature":"Wood et al. | Long-term outcomes in neurologically intact patients with stable burst fractures. https://pubmed.ncbi.nlm.nih.gov/25568388/\nBailey et al. | Which burst fractures qualified for the brace versus no-brace trial? https://pubmed.ncbi.nlm.nih.gov/24184649/\nFREE | Compare balloon kyphoplasty with nonsurgical care. https://pubmed.ncbi.nlm.nih.gov/19246088/\nVERTOS IV | Examine sham-controlled vertebroplasty outcomes. https://pubmed.ncbi.nlm.nih.gov/29743284/\nVAPOUR | Compare pain severity and fracture age at enrollment with VERTOS IV. https://pubmed.ncbi.nlm.nih.gov/27544377/"}},"conference:SP-18":{"title":"Case Conference: Thoracolumbar Disorders and Trauma","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Localize lumbar radiculopathy on examination and imaging. Distinguish a first disc herniation from recurrent herniation and postoperative scar.\nFor stenosis with a slip, distinguish degenerative from isthmic disease. Apply SPORT, NORDSTEN-DS and SLIP to decide whether to operate and whether to add fusion.\nChoose an interbody approach when fusion is indicated. In a patient with recurrent symptoms after fusion, distinguish pseudarthrosis from symptomatic adjacent segment disease.\nCompare a burst fracture and a flexion-distraction injury. Identify the exam or imaging finding that would change your stability assessment and treatment plan.\nReassess a low-energy injury in an ankylosed spine. Explain how baseline alignment changes positioning, imaging and fixation planning.\nFor a painful osteoporotic compression fracture, establish acuity and match the patient to an augmentation trial. Defend continued nonoperative care or intervention.","oite":"A burst fracture can displace the posterior vertebral body wall into the canal. An associated lamina fracture raises concern for a dural tear. [PDF 9]\nIn an ankylosed spine, a negative radiograph does not exclude fracture. Persistent suspicion warrants CT. [PDF 5]\nAcute compression fracture edema typically appears dark on T1 and bright on STIR. [PDF 5]","prep":"Thoracolumbar trauma review | Classify the fracture before selecting treatment. https://pmc.ncbi.nlm.nih.gov/articles/PMC10368559/\nBuchbinder et al. | Review eligibility and sham technique in the 2009 trial. https://pubmed.ncbi.nlm.nih.gov/19657121/\nKallmes et al. | Compare the control procedure and crossover design. https://pubmed.ncbi.nlm.nih.gov/19657122/","recommendedLiterature":"SPORT | Identify the comparison group for degenerative spondylolisthesis. https://pubmed.ncbi.nlm.nih.gov/17538085/\nNORDSTEN-DS | Apply five-year outcomes to the decision about fusion. https://pubmed.ncbi.nlm.nih.gov/39111800/\nSLIP | Check whether the patient meets the trial definition of a stable slip. https://pubmed.ncbi.nlm.nih.gov/27074067/"}},"conference:SP-19":{"title":"Adult Spinal Deformity, Alignment, Correction and Complications","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Distinguish a longstanding idiopathic curve from de novo degenerative scoliosis. Relate progression, pain and walking tolerance to disability using the ODI or SRS-22.\nAssess coronal balance on standing films. Measure sagittal vertical axis, T1 pelvic angle, pelvic incidence, pelvic tilt, sacral slope and lumbar lordosis. Calculate the PI-LL mismatch.\nClassify the curve and sagittal modifiers with SRS-Schwab. Explain how pelvic retroversion or knee flexion can mask imbalance and how cervical kyphosis affects horizontal gaze.\nCompare nonoperative care, focal decompression, limited fusion and long reconstruction. Select fusion levels and an age-adjusted correction goal based on symptoms and flexibility.\nEstimate where lordosis is needed. Compare interbody correction, posterior column osteotomies, pedicle subtraction osteotomy and vertebral column resection for flexible and rigid curves.\nCompare iliac and S2-alar-iliac fixation. Identify ways to reduce neurologic injury, rod fracture, pseudarthrosis and proximal or distal junctional failure.\nDistinguish radiographic proximal junctional kyphosis from structural failure. Explain what the Global Alignment and Proportion score can and cannot predict.","oite":"Greater forward sagittal imbalance is associated with worse symptoms. [PDF 11]\nRestoring lumbar lordosis is one way to bring the trunk back over the pelvis. [PDF 11]\nIn scoliosis, look for foraminal narrowing on the concave side of the curve. [PDF 11]","prep":"SRS-Schwab validation study | Practice assigning the curve type and sagittal modifiers. https://pubmed.ncbi.nlm.nih.gov/22045006/\nPosterior osteotomies | Compare the correction available from each technique. https://pubmed.ncbi.nlm.nih.gov/37718102/","recommendedLiterature":"Schwab et al. | Which alignment measures were associated with disability? https://pubmed.ncbi.nlm.nih.gov/23722572/\nLafage et al. | How do proposed alignment goals change with age? https://pubmed.ncbi.nlm.nih.gov/26689395/\nASLS-1 | Compare the randomized and as-treated analyses of surgery versus nonoperative care. https://pubmed.ncbi.nlm.nih.gov/30801373/"}},"conference:SP-21":{"title":"Case Conference: Adult Spinal Deformity","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Read standing full-length films for a patient with symptomatic degenerative scoliosis. Measure coronal and sagittal balance, calculate PI-LL mismatch and assign the SRS-Schwab modifiers.\nFor a patient with flatback, identify compensation at the pelvis and knees. Explain how the apparent trunk position might change if those compensations were removed.\nIdentify the symptom the patient most wants to improve. Defend continued nonoperative care, focal decompression or reconstruction and specify how you would judge success.\nSet an age-adjusted alignment goal. Choose the upper and lower fusion levels, explain whether pelvic fixation is needed and match the osteotomy to the rigidity and location of the deformity.\nCompare an early proximal junctional failure with a late rod fracture. Identify what to assess on prior films and CT before choosing the extent of revision.","oite":"A failed fusion can lead to repeat surgery after adult deformity correction. [PDF 11]\nOsteoporosis increases the likelihood of revision after adult deformity surgery. [PDF 11]","prep":"Bone health review | Identify which postoperative risks to discuss before reconstruction. https://pubmed.ncbi.nlm.nih.gov/38666610/\nFailed lumbosacral fixation | Compare failure patterns and revision strategies. https://pubmed.ncbi.nlm.nih.gov/21673615/","recommendedLiterature":"Glassman et al. | Relate positive sagittal balance to patient-reported function. https://pubmed.ncbi.nlm.nih.gov/16166889/\nGAP score study | Would the predicted mechanical risk change your plan for this patient? https://pubmed.ncbi.nlm.nih.gov/33007745/"}},"conference:SP-22":{"title":"Spinal Infections","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Distinguish hematogenous vertebral osteomyelitis and discitis from postoperative implant infection. Use the exposure history and host risk factors to prioritize likely organisms.\nPerform and document a focused neurologic exam. Recognize when an epidural abscess or clinical deterioration requires emergency surgical evaluation.\nInterpret inflammatory markers, blood cultures and MRI together. Identify when image-guided biopsy would change management and when treatment cannot wait for tissue sampling.\nUse IDSA guidance to select culture-directed therapy and duration. Explain which patients resemble those enrolled in the Bernard trial.\nSeparate the indications for decompression, debridement and stabilization. Explain when instrumentation may be needed despite active infection.\nFor an infected postoperative construct, weigh implant retention against removal or exchange using infection timing, fusion status and mechanical stability.\nCompare the imaging and microbiologic workup of pyogenic spondylodiscitis and spinal tuberculosis.","oite":"Disc space loss with erosion of adjacent endplates is a typical pattern of pyogenic spondylodiscitis. [PDF 12]\nA neurologic deficit in spinal epidural abscess raises concern that antibiotics alone will fail. [PDF 12]\nSpinal tuberculosis (Pott disease) can produce a sharply angulated focal kyphosis. [PDF 12]","prep":"IDSA | Review blood cultures, biopsy timing and treatment of native vertebral osteomyelitis. https://www.idsociety.org/practice-guideline/vertebral-osteomyelitis/\nSpinal implant infection review | Compare early and late postoperative presentations. https://pubmed.ncbi.nlm.nih.gov/39688553/","recommendedLiterature":"Bernard et al. | Compare six and twelve weeks of treatment for pyogenic vertebral osteomyelitis. https://pubmed.ncbi.nlm.nih.gov/25468170/\nKim et al. | Which features predicted failure of nonoperative care for epidural abscess? https://pubmed.ncbi.nlm.nih.gov/24373683/"}},"conference:SP-23":{"title":"Primary and Metastatic Spinal Tumors","source":"HYO Domain 7 Spine.pdf","fields":{"objectives":"Build a differential by age, vertebral location and imaging pattern. Compare metastasis and myeloma with osteoblastoma, aneurysmal bone cyst and chordoma.\nPlan local imaging and systemic staging before biopsy. Coordinate the biopsy tract with the definitive surgical team to avoid contaminating uninvolved compartments.\nUse Weinstein-Boriani-Biagini staging to map a primary tumor. Compare the margins, feasibility and morbidity of intralesional and en bloc resection.\nRecognize metastatic spinal cord compression and initiate urgent multidisciplinary evaluation. Grade epidural compression on axial MRI using the Bilsky scale.\nAssess mechanical pain and calculate the Spinal Instability Neoplastic Score (SINS). Explain how instability can change treatment even with little epidural disease.\nApply the neurologic, oncologic, mechanical and systemic (NOMS) framework. Weigh radiosensitivity, functional status and patient goals when choosing conventional radiation, stereotactic body radiotherapy or surgery.\nDistinguish stabilization from neural decompression. Explain the purpose of separation surgery and which patients resemble those in the Patchell trial.","oite":"","prep":"Primary spinal tumors | Review staging and biopsy planning. https://pubmed.ncbi.nlm.nih.gov/24896744/\nNICE NG234 | Trace the urgent pathway for suspected metastatic cord compression. https://www.nice.org.uk/guidance/ng234/chapter/Recommendations\nBilsky et al. | Practice grading epidural compression on axial MRI. https://pubmed.ncbi.nlm.nih.gov/20809724/","recommendedLiterature":"Fisher et al. | Identify the six components of SINS and when to seek surgical assessment. https://pubmed.ncbi.nlm.nih.gov/20562730/\nLaufer et al. | Use NOMS to organize a multidisciplinary treatment recommendation. https://pubmed.ncbi.nlm.nih.gov/23709750/\nPatchell et al. | Compare ambulation after surgery plus radiotherapy versus radiotherapy alone. https://pubmed.ncbi.nlm.nih.gov/16112300/"}},"conference:BS-13":{"title":"Immunology, Inflammation and Rheumatologic Disease","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Trace a joint inflammatory response from complement and neutrophil recruitment to macrophage and dendritic cell antigen presentation. Explain how MHC, T cells and B cells link innate and adaptive immunity.\nCompare acute and chronic inflammation. Relate chemokines, TNF, IL-1, IL-6 and IL-17 to synovial proliferation, pannus and bone erosion in rheumatoid arthritis.\nInterpret rheumatoid factor and anti-CCP in context. Compare rheumatoid arthritis with axial spondyloarthritis and psoriatic arthritis, including the limits of HLA-B27 testing.\nDistinguish urate from calcium pyrophosphate crystals by shape and birefringence under compensated polarized light.\nMap methotrexate, corticosteroids, TNF and IL-6 inhibitors, B-cell depletion, T-cell costimulation blockade and JAK inhibition to their immune targets.\nUse the ACR/AAHKS guideline to plan perioperative medication changes. Balance flare risk against infection and wound healing concerns.","oite":"The classic rheumatoid factor is an IgM antibody directed against IgG. [PDF 1]\nAnakinra blocks the IL-1 receptor. Rituximab targets CD20 on B cells. [PDF 1]\nEtanercept, infliximab and adalimumab all inhibit TNF. [PDF 1]","prep":"McInnes and Schett | Trace the immune pathways behind rheumatoid joint damage. https://pubmed.ncbi.nlm.nih.gov/22150039/\nACR/AAHKS 2022 | Compare perioperative recommendations by medication and diagnosis. https://pubmed.ncbi.nlm.nih.gov/35732511/","recommendedLiterature":"Grennan et al. | Compare complications and flares when methotrexate was continued or withheld for elective orthopaedic surgery. https://pubmed.ncbi.nlm.nih.gov/11171680/"}},"conference:AR-01":{"title":"Osteoarthritis and Inflammatory Arthropathy","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Connect cartilage matrix changes to osteoarthritis progression. Distinguish primary hip and knee disease from secondary degeneration caused by altered joint mechanics.\nUse pain patterns, stiffness, examination and joint fluid findings to distinguish osteoarthritis from rheumatoid, other inflammatory and crystal arthropathies. Identify when infection needs urgent evaluation.\nGrade knee and hip radiographs with Kellgren-Lawrence and Tönnis criteria. Explain how you would handle a mismatch between radiographs and functional limitations.\nBuild an initial plan around exercise, activity modification, weight management, walking aids and unloading braces. Weigh NSAIDs and other analgesics against comorbidities.\nCompare evidence for corticosteroid, hyaluronic acid and orthobiologic injections. Identify where hip and knee recommendations differ.\nDiscuss arthroplasty indications and contraindications. Agree on a functional goal and explain what pain relief and recovery might realistically look like.","oite":"Osteoarthritic hip cartilage can contain more water despite losing proteoglycans. [PDF 3]\nIn a younger adult presenting for hip replacement, look for underlying acetabular dysplasia as a cause of early degeneration. [PDF 5]","prep":"AAOS knee osteoarthritis guideline | Compare exercise, bracing and injection evidence. https://www.aaos.org/globalassets/quality-and-practice-resources/osteoarthritis-of-the-knee/oak3cpg.pdf\nAAOS hip osteoarthritis guideline | Review nonsurgical options and their limits. https://www.aaos.org/globalassets/quality-and-practice-resources/osteoarthritis-of-the-hip/oah-cpg.pdf","recommendedLiterature":"Skou et al. | Compare pain, function and serious adverse events after knee replacement plus nonsurgical care versus nonsurgical care alone. https://pubmed.ncbi.nlm.nih.gov/26488691/"}},"conference:AR-02":{"title":"Perioperative Management and Medical Optimization","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Assess obesity, glycemic control, smoking, nutrition and immunosuppression. Use the ACR/AAHKS timing guideline to distinguish actionable risks from arbitrary surgical cutoffs.\nCoordinate DMARD and biologic management with rheumatology. Plan perioperative antibiotic prophylaxis and address infection risk.\nEvaluate preoperative anemia. Explain how tranexamic acid, blood conservation and clinical transfusion criteria fit together.\nBalance thrombosis and bleeding risk when choosing aspirin or an anticoagulant. Explain why the initial postoperative regimen matters when comparing trials.\nCombine regional anesthesia and multimodal analgesia with early rehabilitation. Define outpatient eligibility, safe discharge criteria and follow-up support.\nUse patient-reported outcomes, registry survivorship and costs to evaluate value. Explain what revision rates alone miss about recovery.","oite":"Smoking is associated with increased infection and readmission risk after knee replacement. [PDF 8]\nHip replacement for inflammatory arthropathy carries greater periprosthetic joint infection risk than hip replacement for osteoarthritis. [PDF 4]\nCefazolin is an established prophylactic antibiotic for primary hip and knee replacement. [PDF 7]","prep":"ACR/AAHKS 2023 | Identify reasons to proceed with or defer elective arthroplasty. https://pubmed.ncbi.nlm.nih.gov/37778918/\nERAS Society | Review the pathway from preoperative assessment through discharge. https://pubmed.ncbi.nlm.nih.gov/31663402/","recommendedLiterature":"EPCAT II | Account for the initial rivaroxaban course before interpreting the aspirin results. https://pubmed.ncbi.nlm.nih.gov/29466159/\nCRISTAL | Compare aspirin monotherapy with enoxaparin for symptomatic venous thromboembolism. https://pubmed.ncbi.nlm.nih.gov/35997730/"}},"conference:BS-09":{"title":"Orthopedic Biomaterials, Bearing Surfaces, Tribology, Wear and Osteolysis","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Compare stainless steel, titanium and cobalt-chromium alloys with alumina, zirconia and polymers. Use stiffness, strength, ductility, fatigue resistance and biocompatibility to explain material selection.\nTrace ultra-high-molecular-weight polyethylene from molding through irradiation, cross-linking and sterilization. Explain the tradeoffs among oxidation, wear and toughness.\nRelate friction and boundary versus fluid-film lubrication to adhesive, abrasive, fatigue and third-body wear. Explain how head size affects volumetric wear for a given linear penetration.\nCompare ceramic, metal and polyethylene bearings. Discuss patient selection for hip resurfacing and why a metal-on-metal bearing changes surveillance.\nDistinguish galvanic, crevice and fretting corrosion. Use oxide layer damage, retrieval findings and metal ion results to evaluate trunnionosis and adverse local tissue reactions.\nTrace the response to wear debris from macrophage activation to osteolysis. Contrast persistent wear particles with degradation products from resorbable implants.\nCompare fixation at a cement interface with bone growth onto or into a coated surface. Relate material stiffness to load transfer and stress shielding.","oite":"Cross-linking improves polyethylene wear resistance but can reduce fracture toughness. [PDF 2]\nResidual free radicals after irradiation can drive polyethylene oxidation in the presence of oxygen. [PDF 2]\nMacrophages responding to wear debris release signals such as TNF-alpha that promote osteoclast-mediated bone loss. [PDF 11]","prep":"Bearing surfaces review | Compare wear mechanisms and failure modes by bearing couple. https://pubmed.ncbi.nlm.nih.gov/24493177/\nTrunnion corrosion review | Distinguish taper damage from articular surface wear. https://pubmed.ncbi.nlm.nih.gov/29292339/","recommendedLiterature":"Engh et al. | Compare ten-year wear and osteolysis outcomes for conventional and cross-linked polyethylene in a randomized hip arthroplasty study. https://pubmed.ncbi.nlm.nih.gov/22682044/"}},"conference:AR-03":{"title":"Implant Materials, Fixation and Osseointegration","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Separate material properties from implant geometry. Predict how changing from cobalt-chromium to titanium or changing stem dimensions affects stiffness, load transfer and stress shielding.\nExplain PMMA mixing, polymerization and heat generation. Discuss how antibiotic loading can affect cement properties.\nAssess the cement mantle and distinguish failure at the cement-bone interface from separation at the cement-implant interface. Identify technical factors that affect each bond.\nChoose cemented or cementless fixation for a given bone stock and implant design. Distinguish immediate mechanical stability from later osseointegration.\nCompare bone ongrowth with ingrowth. Explain how porous titanium, tantalum and hydroxyapatite coatings influence the bone-implant interface.\nUse serial radiographs to distinguish settling from progressive subsidence. Evaluate whether fixation failure, stress shielding or particle-mediated osteolysis explains the findings.","oite":"In cemented knee replacement, movement during cement curing can weaken tibial component fixation. [PDF 10]\nCementing both the prepared tibia and the undersurface of the tibial tray can improve fixation. [PDF 10]\nCT can help define the extent of periprosthetic osteolysis when evaluating bone loss. [PDF 11]","prep":"Cementless fixation review | Identify what provides initial stability and lasting fixation. https://pubmed.ncbi.nlm.nih.gov/15542130/\nTibial cementation study | Examine how motion during curing affected pullout strength. https://pubmed.ncbi.nlm.nih.gov/35231563/","recommendedLiterature":"Pilliar et al. (1986) | Relate implant motion to tissue ingrowth in this animal study. Discuss the limits of applying a single threshold to clinical implants. https://pubmed.ncbi.nlm.nih.gov/3720113/"}},"conference:AR-05":{"title":"Hip and Knee Arthroplasty Biomechanics and Preoperative Planning","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Use a single-leg stance diagram to show how hip center and femoral offset affect the abductor lever arm, muscle tension and joint reaction force.\nTemplate a calibrated pelvis and hip series. Mark the hip center, estimate component sizes and version, and distinguish true shortening from apparent discrepancy due to contracture or pelvic obliquity.\nCompare standing and sitting lateral images. Relate pelvic incidence, tilt and sacral slope to functional cup orientation in a mobile spine, lumbar fusion and sagittal imbalance.\nTrace femoral rollback and patellar tracking through knee flexion. Explain how the cruciates, collaterals and extensor mechanism guide tibiofemoral and patellofemoral motion.\nOn standing long-leg and standard knee views, draw mechanical and anatomic axes, locate the source of coronal deformity and describe the native alignment phenotype and joint line.\nAssess correctability, flexion contracture and ligament competence. Template component size and rotation and justify the anticipated degree of constraint.","oite":"Medializing the hip center or increasing femoral offset can reduce hip joint reaction force. [PDF 4]\nA lower neck-shaft angle can restore offset without the same increase in limb length as a longer head. [PDF 4]","prep":"Offset review | Distinguish femoral offset from global offset on a pelvis film. https://pubmed.ncbi.nlm.nih.gov/39365163/\nSpinopelvic primer | Compare cup orientation in standing and sitting positions. https://pubmed.ncbi.nlm.nih.gov/34077399/","recommendedLiterature":"MacDessi et al. | Use the CPAK classification to separate limb alignment from joint line obliquity. https://pubmed.ncbi.nlm.nih.gov/33517740/"}},"conference:AR-09":{"title":"Femoral Head Osteonecrosis and Other Nonarthritic Adult Hip Disorders","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Map the femoral head blood supply and explain how fracture or dislocation can disrupt it. Elicit corticosteroid, alcohol and systemic disease exposures in atraumatic presentations.\nDistinguish osteonecrosis from transient osteoporosis and subchondral insufficiency fracture using the history, radiographs and MRI pattern.\nApply Ficat and ARCO staging. Identify the imaging feature that separates a preserved articular contour from subchondral collapse.\nEstimate lesion location and size on coronal and sagittal MRI. Measure the modified Kerboul angle and use it to discuss risk in an asymptomatic contralateral hip.\nCompare observation, core decompression with or without biologic augmentation, vascularized and nonvascularized grafts and osteotomy. Explain where the evidence is uncertain.\nUse symptoms, collapse, cartilage damage and patient goals to decide when to discuss total hip arthroplasty.","oite":"In femoral head osteonecrosis, marrow edema on MRI correlates with pain. [PDF 2]\nA combined necrotic angle above 240 degrees identifies a lesion at high risk of collapse. [PDF 2]","prep":"ARCO review | Compare staging, lesion extent and joint-preserving treatment options. https://pubmed.ncbi.nlm.nih.gov/34155839/","recommendedLiterature":"Mont et al. (2010) | How do size and location affect the natural history of untreated asymptomatic lesions? https://pubmed.ncbi.nlm.nih.gov/20844158/\nHa et al. | Reproduce the modified Kerboul measurement and interpret the collapse rates by risk group. https://pubmed.ncbi.nlm.nih.gov/17079365/"}},"conference:AR-06":{"title":"Surgical Approaches to Total Hip Arthroplasty","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Compare patient positioning and surface landmarks for posterior, direct anterior, direct lateral and anterolateral exposure. Identify which intervals are internervous and which require muscle splitting.\nIdentify the structures encountered from fascia to capsule. Relate each approach to the sciatic, femoral, superior gluteal and lateral femoral cutaneous nerves and nearby vessels.\nDemonstrate how acetabular and femoral exposure differ by approach. Identify where retractor placement or forceful elevation can injure soft tissues or fracture the femur.\nCompare capsular management, posterior short external rotator repair and abductor preservation. Predict the functional deficit after injury to each structure.\nCompare dislocation, wound problems, abductor dysfunction and early recovery across approaches. Explain how surgeon experience and selection bias affect comparisons.","oite":"The lateral femoral cutaneous nerve is particularly vulnerable in the direct anterior approach. [PDF 3]\nA posterior acetabular retractor can endanger the sciatic nerve. [PDF 3]","prep":"Petis et al. | Review the muscular intervals and capsular exposure for each approach. https://pubmed.ncbi.nlm.nih.gov/25799249/\nAcetabular retractor anatomy | Identify which neurovascular structures lie closest to each position. https://pubmed.ncbi.nlm.nih.gov/25263247/","recommendedLiterature":"Randomized trial network meta-analysis | Compare early recovery and complication outcomes across approaches. https://pubmed.ncbi.nlm.nih.gov/36719679/"}},"conference:AR-07":{"title":"Primary THA: Acetabular and Femoral Reconstruction","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Reconstruct the hip center from acetabular landmarks. Plan reaming, sizing and cemented or press-fit fixation. Use the quadrant method to assess supplemental screw trajectories.\nRelate the transverse acetabular ligament to cup orientation. Compare traditional inclination and anteversion targets with combined version and functional pelvic position. Explain what navigation or robotics can verify.\nChoose a bearing, head size and standard, elevated or dual-mobility liner. Check liner seating and test stability, impingement, offset and length at trial reduction.\nClassify proximal femoral morphology using Dorr criteria. Match bone quality and canal shape to cemented or cementless fixation, wedge geometry and proximal or distal load transfer.\nCompare taper-slip and composite-beam stems. Explain how the restrictor, pressurization and mantle affect cemented fixation and recognize bone cement implantation syndrome.\nUse broach position to judge size, version and calcar support. Recognize an occult fracture, reassess stem stability and distinguish subsequent subsidence from stress shielding.","oite":"The anterosuperior acetabular quadrant places the external iliac vessels at risk. The anteroinferior quadrant is near the obturator bundle. [PDF 5]\nA skirted head reduces the effective head-to-neck ratio and can limit motion before impingement. [PDF 4]","prep":"Wasielewski et al. | Draw the acetabular quadrants and identify structures at risk. https://pubmed.ncbi.nlm.nih.gov/2324135/\nCementless stem review | Compare stem geometry and intended fixation zones. https://pubmed.ncbi.nlm.nih.gov/21368083/","recommendedLiterature":"Lewinnek et al. (1978) | Identify how the original cup orientation range was derived. https://pubmed.ncbi.nlm.nih.gov/641088/\nAbdel et al. | Why can dislocation occur within the traditional safe zone? https://pubmed.ncbi.nlm.nih.gov/26150264/\nDorr et al. (1993) | Relate radiographic morphology to proximal femoral bone quality. https://pubmed.ncbi.nlm.nih.gov/8363862/"}},"conference:AR-11":{"title":"Evaluation of the Painful THA: Aseptic Failure and Other Complications","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Use the operative report, implant history and pain timeline to distinguish implant failure from referred spinal pain. Explain how start-up, thigh, groin and lateral pain change the differential.\nAssess gait, leg length, abductor strength and the greater trochanter. Distinguish iliopsoas irritation from abductor insufficiency.\nCompare serial films for component position, migration, polyethylene wear and bone loss. Describe lucencies using DeLee-Charnley and Gruen zones and grade heterotopic ossification with the Brooker system.\nUse labs and aspiration to assess infection before revision. Choose CT, metal artifact reduction MRI or a diagnostic injection for a specific question and describe the limits of nuclear imaging.\nInterpret metal ion results alongside the bearing, taper and soft-tissue imaging. Distinguish trunnion corrosion from bearing wear as a cause of local tissue damage.\nUse fixation, position, liner locking and bone loss to weigh surveillance, liner exchange with grafting or component revision.\nDiscuss prevention of heterotopic ossification and prioritize management of sciatic, femoral and vascular complications.","oite":"Anterior cup overhang can irritate the iliopsoas. Groin pain with resisted hip flexion or passive extension is a clue. [PDF 5]\nFretting and corrosion at the head-neck taper can produce a local soft-tissue mass. [PDF 4]\nMetal artifact reduction MRI helps assess a suspected pseudotumor around a metal-on-metal hip. [PDF 4]","prep":"Diagnosis of the failed total hip replacement | Build a differential from the pain history. https://pubmed.ncbi.nlm.nih.gov/32001976/\nACR imaging criteria | Choose the next study after initial radiographs. https://pubmed.ncbi.nlm.nih.gov/38040462/\nTaper corrosion review | Relate the implant record to the soft-tissue findings. https://pubmed.ncbi.nlm.nih.gov/24655613/","recommendedLiterature":"Chalmers et al. | How does cup prominence affect the choice of tenotomy or revision? https://pubmed.ncbi.nlm.nih.gov/28375888/"}},"conference:AR-12":{"title":"Total Hip Arthroplasty Instability and Dislocation","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Reconstruct the timing, direction and provoking position of a dislocation. Distinguish early technical or soft-tissue problems from later changes in wear, muscle function and spinal alignment.\nAssess cup and stem position together. Explain how combined anteversion, offset, abductor function and soft-tissue tension influence stability.\nUse a trial construct or diagram to distinguish bony from prosthetic impingement. Explain how head size changes jump distance and how neck geometry affects motion before impingement.\nCompare standing and seated lateral radiographs. Explain how lumbar fusion, spinopelvic stiffness or sagittal imbalance can change functional cup orientation.\nDescribe the evaluation before closed reduction and the postreduction exam and imaging. Recognize an eccentric head after reduction as a possible sign of dual-mobility intraprosthetic dislocation.\nFor recurrent instability, identify the failure mechanism before choosing component repositioning, head and liner exchange, dual mobility or a constrained liner. Reassess that mechanism if instability recurs after revision.","oite":"A pelvis fixed in a sitting posture after spinal fusion can leave the hip vulnerable to dislocation in standing. [PDF 5]\nDual mobility can improve stability, but a modular liner may fail to seat fully in the shell. [PDF 3]","prep":"Recurrent dislocation review | Match the revision strategy to the suspected cause. https://pubmed.ncbi.nlm.nih.gov/32032055/\nLumbar fusion meta-analysis | Assess how prior fusion changes preoperative counseling. https://pubmed.ncbi.nlm.nih.gov/28974376/","recommendedLiterature":"Abdel et al. (2016) | Why does a cup inside the Lewinnek safe zone fail to rule out instability? https://pubmed.ncbi.nlm.nih.gov/26150264/\nHeckmann et al. | Compare standing and sitting mechanics in patients with late dislocation. https://pubmed.ncbi.nlm.nih.gov/30399079/"}},"conference:AR-14":{"title":"Revision THA: Acetabular and Femoral Bone Loss and Reconstruction","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Classify acetabular and femoral bone loss separately with the Paprosky systems. Mark the remaining host bone that can support fixation and identify a backup plan if extraction enlarges the defect.\nPlan cup, stem and cement removal while preserving bone. Decide when to use an extended trochanteric osteotomy and how to assess its fixation and healing.\nCompare a porous hemispherical shell with screws, a jumbo cup, metal augments and structural or morselized graft. Explain how each option affects hip center and stability.\nDistinguish acute from chronic pelvic discontinuity. Compare a cage, cup-cage construct, custom triflange and distraction for severe deficiency.\nUse metaphyseal support, diaphyseal contact and cortical defects to select stem length and fixation. Compare cement-in-cement revision, cemented stems, extensively porous-coated stems and fluted tapers.\nWeigh modularity against junction failure and subsidence when restoring length, offset and version. Explain when impaction grafting, an allograft-prosthetic composite or proximal femoral replacement is feasible.","oite":"In acetabular type IIIA defects, the cup typically migrates up and out. In IIIB defects, it migrates up and in. [PDF 11]\nOn the femoral side, type IIIA retains at least 4 cm of supportive diaphysis for an extensively porous-coated stem despite deficient metaphyseal bone. [PDF 11]","prep":"International consensus | Review host bone assessment and options for pelvic discontinuity. https://pubmed.ncbi.nlm.nih.gov/35082557/","recommendedLiterature":"Paprosky et al. (1994) | Match acetabular defect patterns to reconstruction choices. https://pubmed.ncbi.nlm.nih.gov/8163974/\nFemoral reconstruction algorithm (2003) | Identify where each stem can obtain fixation. https://pubmed.ncbi.nlm.nih.gov/14652388/"}},"conference:AR-16":{"title":"Periprosthetic Fractures Around Total Hip Arthroplasty","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Classify intraoperative and postoperative fractures by location, implant stability and bone stock. Apply Vancouver to the femur and the Unified Classification System across the hip and knee.\nDistinguish a B1 from a B2 fracture using prefracture pain, serial films, stem design and fracture pattern. Explain how you would resolve uncertainty about fixation during surgery.\nFor trochanteric, shaft and interprosthetic fractures, compare locked plating, cerclage and dual constructs. Identify stress concentrations between implants.\nChoose fixation or stem revision for a B2 fracture and explain how poor bone stock changes a B3 plan. Compare distal fixation with proximal femoral replacement.\nAssess cup stability and column continuity in an acetabular fracture. Compare retention, fracture fixation, cup revision and combined reconstruction for acute discontinuity.\nSet weight-bearing and follow-up goals for the chosen construct. Discuss recovery of function, nonunion and early signs of fixation failure.","oite":"For Vancouver B1, think plate and cerclage fixation around a stable stem. For B2, plan for possible stem revision in addition to fracture fixation. [PDF 12]\nIn a periprosthetic acetabular fracture, loss of cup stability changes the plan from possible protected weight bearing to consideration of cup revision with or without fixation. [PDF 11]","prep":"Beyond Vancouver | Work through the clues to an unrecognized loose stem. https://pubmed.ncbi.nlm.nih.gov/32818072/\nPeriprosthetic hip fractures | Review femoral and acetabular treatment decisions. https://pmc.ncbi.nlm.nih.gov/articles/PMC7845569/","recommendedLiterature":"Duncan and Masri | Identify the three variables behind the Vancouver classification. https://pubmed.ncbi.nlm.nih.gov/7797866/\nDuncan and Haddad | Apply the Unified Classification System to an interprosthetic fracture. https://pubmed.ncbi.nlm.nih.gov/24891568/\nLindahl et al. | Interpret fracture patterns in the Swedish registry cohort of 1,049 fractures. https://pubmed.ncbi.nlm.nih.gov/16230235/"}},"conference:AR-17":{"title":"Complex Primary and Revision THA","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Classify adult dysplasia with Crowe and Hartofilakidis. Locate the true acetabulum, assess coverage and compare anatomic and high hip centers.\nTemplate a narrow or excessively anteverted femur. Weigh shortening osteotomy against limb lengthening and nerve injury. Adapt the plan for residual SCFE or Perthes deformity.\nPlan for protrusio, inflammatory disease or prior native joint infection. In conversion after fracture fixation, identify retained hardware, stress risers and signs of occult infection.\nUse the HEALTH trial to discuss total versus hemiarthroplasty for a displaced femoral neck fracture in a patient who previously walked independently.\nFor a painful or unstable THA, distinguish infection from aseptic failure. Evaluate malposition and spinopelvic imbalance before choosing component revision, dual mobility or constraint.\nCompare plans for acetabular osteolysis, discontinuity and periprosthetic fracture. Distinguish B1 from B2 and plan stem extraction, osteotomy and revision fixation if the stem is loose.\nAfter failed revision with massive bone loss, compare another reconstruction with resection arthroplasty and other salvage options in light of the patient's goals.","oite":"Acetabular dysplasia is an important cause of early hip arthritis in younger adults presenting for replacement. [PDF 5]\nFor isolated polyethylene wear, a well-fixed, well-positioned shell may be retained for liner exchange. [PDF 6]","prep":"Dysplasia planning | Review the tradeoffs involved in restoring limb length. https://pubmed.ncbi.nlm.nih.gov/32730164/\nIsolated liner exchange | Identify findings that would make shell retention unsuitable. https://pubmed.ncbi.nlm.nih.gov/18460684/","recommendedLiterature":"Crowe et al. (1979) | Relate proximal displacement to reconstruction difficulty. https://pubmed.ncbi.nlm.nih.gov/365863/\nHEALTH (2019) | Compare secondary procedures, instability and function after fracture arthroplasty. https://pubmed.ncbi.nlm.nih.gov/31557429/"}},"conference:AR-19":{"title":"Primary TKA: Implant Design, Surgical Technique and Alignment","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Compare cruciate-retaining, bicruciate-retaining, posterior-stabilized, ultracongruent and medial-pivot knees. Explain how cam-post mechanics, bearing mobility and conformity affect motion and contact stress.\nUse ligament competence to justify the least constraint that provides stability. Distinguish indications for a constrained condylar knee and a rotating hinge.\nCompare cemented and porous cementless fixation. Interpret registry survivorship alongside failure mechanisms including polyethylene wear, post fracture and cam-post impingement.\nCompare medial parapatellar, midvastus and subvastus exposure. Plan the distal femoral valgus correction and tibial resection from the alignment films.\nSet femoral rotation using the surgical transepicondylar axis, Whiteside line and posterior condyles. Explain how anterior versus posterior referencing changes sizing and posterior offset.\nCompare measured resection with gap balancing. Use tibial rotation, slope, joint line and trial stability to explain a flexion-extension mismatch.\nContrast mechanical, kinematic, restricted kinematic and functional alignment. Distinguish choosing a target from executing it with navigation or robotics.","oite":"A deeper tibial cut opens both gaps. A thicker insert tightens both. [PDF 8]\nAdditional distal femoral resection primarily opens extension. Additional posterior condylar resection primarily opens flexion. [PDF 8]\nA modular tibial insert can wear on its underside where it meets the metal tray. [PDF 8]","prep":"Contemporary articulations | Compare how each bearing design provides stability. https://pubmed.ncbi.nlm.nih.gov/43076617/\nPosition and stability | Predict how changing one bone cut affects each gap. https://pmc.ncbi.nlm.nih.gov/articles/PMC5467672/","recommendedLiterature":"Insall et al. (1979) | Identify the design goals of the original total condylar knee. https://pubmed.ncbi.nlm.nih.gov/422602/\nYoung et al. (2020) | Compare five-year clinical and radiographic results after kinematic and mechanical alignment. https://pubmed.ncbi.nlm.nih.gov/32039955/"}},"conference:AR-21":{"title":"Complex Primary TKA: Deformity, Soft-Tissue Balancing and Patellofemoral Management","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Distinguish fixed from correctable varus and valgus. After osteophyte removal, use the pattern of tightness in flexion and extension to assess the medial collateral ligament, iliotibial band, popliteus and lateral collateral ligament.\nCompare flexion contracture with recurvatum. Decide when posterior capsular release or a change in resection is appropriate and anticipate the effect on joint line height.\nPlan for extra-articular deformity, prior osteotomy, posttraumatic bone loss and retained hardware. Decide when collateral injury requires repair, added constraint or both.\nCompare routine, selective and no patellar resurfacing. Plan a symmetric cut, component size and medialization to restore composite thickness and avoid overstuffing.\nAssess tracking with trial components. Check component rotation before considering lateral release and explain how to preserve the patellar blood supply.\nEvaluate anterior pain, clunk, crepitus and instability. Distinguish maltracking from osteonecrosis, loosening or fracture and explain the limits of secondary resurfacing.","oite":"A valgus knee with a flexion contracture carries particular risk of common peroneal nerve palsy during correction. [PDF 8]\nIn a tight valgus knee, consider the iliotibial band in extension and the popliteus in flexion. [PDF 8]\nInternal rotation of the femoral or tibial component can increase the effective Q angle and promote lateral patellar maltracking. [PDF 9]","prep":"Soft-tissue balancing | Map lateral structures to the positions in which they are tight. https://pmc.ncbi.nlm.nih.gov/articles/PMC4295665/\nAAOS surgical knee guideline | Review the evidence on patellar resurfacing. https://www.aaos.org/globalassets/quality-and-practice-resources/surgical-management-knee/smoak2cpg.pdf","recommendedLiterature":"Berger et al. | Relate combined component malrotation to patellofemoral complications. https://pubmed.ncbi.nlm.nih.gov/9917679/\nRandomized resurfacing trial | Compare knee symptoms and reoperation at ten years. https://pubmed.ncbi.nlm.nih.gov/15534514/"}},"conference:AR-24":{"title":"Evaluation of the Painful, Stiff and Unstable TKA","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Reconstruct the pain timeline from the operative record and implant history. Distinguish joint pain and soft-tissue impingement from hip or spine referral and complex regional pain syndrome.\nCompare serial films for fixation, wear and osteolysis. Explain when CT clarifies rotation and how blood tests and aspiration help exclude periprosthetic joint infection.\nTrack motion early after surgery. Separate arthrofibrosis from a mechanical block and compare prevention, manipulation under anesthesia, arthroscopic or open lysis and revision.\nUse examination through the arc of motion and stress views to distinguish extension, mid-flexion, flexion, coronal and global instability. Identify recurvatum and test cruciate and collateral competence.\nExplain a gap mismatch using joint line height, posterior condylar offset, femoral sizing, tibial slope and insert wear.\nDecide when isolated insert exchange can restore balance, when components need revision and when ligament deficiency warrants condylar constraint or a hinge. Explain the limits of revision for unexplained pain.","oite":"In a posterior-stabilized knee, a fibrous nodule near the superior patella can catch in the femoral box and release with a clunk during extension. [PDF 10]\nA thicker insert tightens both gaps. It cannot selectively tighten a loose flexion gap. [PDF 8]","prep":"Instability review | Match examination findings to the gap that is too loose. https://pmc.ncbi.nlm.nih.gov/articles/PMC8686357/\nPatellar clunk | Trace the catching mechanism through flexion and extension. https://pubmed.ncbi.nlm.nih.gov/8119008/","recommendedLiterature":"Fitzsimmons et al. (2010) | Compare the evidence for interventions after loss of motion. https://pubmed.ncbi.nlm.nih.gov/20087698/\nSharkey et al. (2014) | Compare early and late causes of revision across two eras. https://pubmed.ncbi.nlm.nih.gov/25007726/"}},"conference:AR-26":{"title":"Revision TKA – Bone Loss, Fixation and Reconstruction","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Define the reason for revision, identify the implants and prepare extraction tools and backup components. Compare a quadriceps snip with tibial tubercle osteotomy for difficult exposure.\nPlan femoral and tibial component and cement removal to preserve host bone. Reassess each defect after explantation using the AORI classification.\nMap usable epiphyseal, metaphyseal and diaphyseal bone on each side. Explain which zones provide fixation and which defects need structural support.\nCompare metal augments, cones, sleeves and structural grafts. Explain how the shape and extent of bone loss change the reconstruction.\nSelect cemented or hybrid stem fixation. Relate length, diameter and offset to canal engagement and component position.\nRestore the joint line and posterior condylar offset with femoral sizing and augments. Reassess both gaps and residual ligament function before choosing a constrained condylar knee or rotating hinge.","oite":"A porous tantalum cone can fill a tibial metaphyseal defect and provide support for the revision construct. [PDF 10]\nMotion during cement curing can compromise fixation at the tibial implant-cement interface. [PDF 10]","prep":"International consensus | Review how defect geometry affects cone and sleeve selection. https://pmc.ncbi.nlm.nih.gov/articles/PMC11393633/\nBone loss review | Prepare a primary and backup reconstruction for each defect. https://pubmed.ncbi.nlm.nih.gov/28406878/","recommendedLiterature":"Engh and Parks (1997) | Classify femoral and tibial bone loss separately. https://pubmed.ncbi.nlm.nih.gov/9143967/\nMorgan-Jones et al. (2015) | Use the three fixation zones to explain construct stability. https://pubmed.ncbi.nlm.nih.gov/25628273/"}},"conference:AR-27":{"title":"Periprosthetic Fractures Around TKA","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Apply Lewis-Rorabeck and Su to the same distal femur fracture. Explain what displacement, fracture level, implant stability and available bone each contribute to treatment selection.\nCompare locked plating, retrograde nailing and dual constructs. Check femoral box geometry, distal fixation and the location of a neighboring hip stem before treating an interprosthetic fracture.\nDistinguish a loose component needing revision from a stable component that can be retained. Discuss when limited bone stock makes distal femoral replacement reasonable.\nUse the Felix classification for tibial fractures. Compare fixation and stemmed revision and explain how an intraoperative tibial or femoral fracture changes the implant plan.\nAssess active extension, patellar component stability and residual bone before choosing observation, immobilization or surgery for a patellar fracture.\nSet weight-bearing goals based on the construct and patient. Identify signs of fixation failure and nonunion on follow-up films.","oite":"A closed femoral box can block retrograde nail passage. Check the actual implant design. [PDF 12]\nWith an intact extensor mechanism and stable patellar component, a periprosthetic patellar fracture may be managed with a brace or cast. [PDF 12]","prep":"Patellar fracture review | Compare treatment by extensor function and implant fixation. https://pubmed.ncbi.nlm.nih.gov/39084608/\nDistal femur review | Assess the distal segment and available fixation options. https://pmc.ncbi.nlm.nih.gov/articles/PMC10746499/","recommendedLiterature":"Su et al. (2006) | Classify the fracture relative to the femoral component. https://pubmed.ncbi.nlm.nih.gov/16627150/\nFelix et al. | Relate tibial fracture location and component stability to treatment. https://pubmed.ncbi.nlm.nih.gov/9418628/"}},"conference:AR-28":{"title":"Case Conference: Complex Revision TKA, Extensor Mechanism Disruption and Salvage","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Build a revision plan for a failed construct with severe metaphyseal loss and collateral insufficiency. Identify where fixation is possible and what degree of constraint is required.\nLocalize a new extensor lag to quadriceps rupture, patellar tendon rupture or chronic attenuation. Assess tissue quality, implant position, infection and soft-tissue coverage.\nCompare primary repair with augmentation for an acute injury. Explain why a chronic defect may require reconstruction.\nChoose among Achilles tendon allograft, whole extensor mechanism allograft and synthetic mesh. Discuss tensioning, immobilization and how to recognize recurrent lag or structural failure.\nFor a failed reconstruction, compare another attempt with distal femoral replacement or another megaprosthesis, arthrodesis and amputation. Relate the likely function and treatment burden to the patient's priorities.","oite":"A partial tendon tear with preserved active extension may be treated with immobilization. Complete disruption changes the repair or reconstruction discussion. [PDF 12]\nActive infection argues against immediate extensor mechanism allograft reconstruction. [PDF 10]\nRestoring active extension is central to function after proximal tibial replacement. [PDF 10]","prep":"Extensor disruption review | Compare acute repair with reconstruction for chronic deficiency. https://pubmed.ncbi.nlm.nih.gov/28045873/\nSalvage review | Identify what each option requires from bone and soft tissue. https://pubmed.ncbi.nlm.nih.gov/38090897/","recommendedLiterature":"Abdel et al. (2018) | Examine extensor lag and mesh survival in 77 knees. https://pubmed.ncbi.nlm.nih.gov/30063593/\nBaker et al. | Compare the risks of infection, recurrent lag and revision after mesh or allograft reconstruction. https://pubmed.ncbi.nlm.nih.gov/37678244/"}},"conference:BS-14":{"title":"Microbiology, Biofilm and Antimicrobial Principles in Musculoskeletal Infection","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Use cell wall structure and oxygen requirements to compare staphylococci, streptococci, Cutibacterium acnes and gram-negative pathogens in musculoskeletal infection.\nExplain how adhesion, matrix formation and dispersal affect implant infection and host response. Distinguish biofilm tolerance and persister cells from inherited antimicrobial resistance.\nCompare hematogenous and contiguous osteomyelitis. Identify sequestrum, involucrum and cloaca and relate them to persistent infection.\nApply the fracture-related infection consensus definition. Interpret cultures in light of specimen quality and prior antibiotics. Discuss what histology, sonication and molecular tests can add.\nDistinguish inhibitory from bactericidal concentrations and time-dependent from concentration-dependent activity. Compare tissue penetration with local release from PMMA and resorbable carriers.\nCompare beta-lactam and cephalosporin coverage with vancomycin, aminoglycosides and clindamycin. Identify renal, hepatic and toxicity concerns, including hearing loss and fluoroquinolone tendon injury.\nExplain how rifampin interactions and resistance affect treatment choices. Identify when culture results support narrowing therapy with infectious disease input.","oite":"Neutrophils release alpha-defensin, an antimicrobial peptide that can be measured in synovial fluid. [PDF 13]","prep":"Tande and Patel | Review implant-associated pathogens and the host response. https://pubmed.ncbi.nlm.nih.gov/24696437/\nFracture-related infection consensus | Relate systemic antimicrobial choices to the surgical plan. https://pubmed.ncbi.nlm.nih.gov/31567902/","recommendedLiterature":"Metsemakers et al. (2018) | Separate confirmatory findings from suggestive findings. https://pubmed.ncbi.nlm.nih.gov/28867644/\nTrampuz et al. | Compare the diagnostic yield of sonication and tissue cultures. https://pubmed.ncbi.nlm.nih.gov/17699815/"}},"conference:AR-29":{"title":"Periprosthetic Joint Infection — Diagnosis, Prevention and Treatment","source":"HYO Domain 5 Hip and Knee.pdf","fields":{"objectives":"Distinguish early postoperative, acute hematogenous and chronic infection. Relate risk factors, organisms and biofilm to prevention and the assessment of persistent drainage.\nCompare MSIS major criteria, the 2018 weighted score and EBJIS categories. Interpret ESR, CRP, synovial cell count and differential in the context of time since surgery.\nPlan aspiration and explain the roles of leukocyte esterase, alpha-defensin and synovial CRP. Account for crystals, metallosis and prior antibiotics when results conflict.\nEvaluate culture-negative infection using tissue cultures, histology and sonication. Identify when debridement, antibiotics and implant retention with modular exchange is reasonable and what predicts failure.\nCompare one-stage and two-stage exchange by host, organism and soft-tissue status. Plan implant and cement removal, debridement, local delivery and static versus articulating spacers.\nCoordinate systemic therapy with infectious disease, including resistant and fungal infections. Explain the limitations of testing before reimplantation.\nFor recurrence, weigh suppression, resection arthroplasty, knee fusion and amputation against function and patient priorities.","oite":"A sinus tract communicating with the prosthesis or two separate cultures yielding the same organism can each establish infection. [PDF 10]\nIn a two-stage exchange, implant removal and debridement precede a later decision about reimplantation. [PDF 13]","prep":"AAOS | Review diagnostic testing and prevention in hip and knee arthroplasty. https://www.aaos.org/globalassets/quality-and-practice-resources/pji/pji-clinical-practice-guideline-final-2-17-21.pdf\nMcNally et al. (2021) | Compare infection unlikely, likely and confirmed under EBJIS. https://pmc.ncbi.nlm.nih.gov/articles/PMC7954183/","recommendedLiterature":"Parvizi et al. (2018) | Apply the weighted criteria to a discordant aspiration. https://pubmed.ncbi.nlm.nih.gov/29551303/\nDATIPO | Interpret the six- versus twelve-week comparison by surgical strategy. https://pubmed.ncbi.nlm.nih.gov/34042388/\nINFORM | Compare recovery and complications after one- versus two-stage hip revision. https://pubmed.ncbi.nlm.nih.gov/36316046/"}}};
function values(l){
 const defaults=conferenceGuides[l.internalId]?.fields??{};
 return Object.fromEntries(fields.map(([k])=>[k,String(l[k]??defaults[k]??'').replace(/\r\n?/g,'\n')]))
}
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
function links(text){
 return outline(text).replace(/<li>([^<>]+?) (https:\/\/[A-Za-z0-9./_%#?=-]+)<\/li>/g,'<li><a target="_blank" rel="noopener noreferrer" href="$2">$1</a></li>')
}
function sources(l){
 return originalFields.filter(([k])=>String(l[k]||'').trim()).map(([k,t])=>'<details><summary>'+t+'</summary>'+outline(k==='detail'?String(l[k]).replace(/ \| /g,'\n').replace(/; /g,'\n'):l[k])+'</details>').join('')
}
function guideSections(l){
 const v=values(l);
 return fields.map(([k,t])=>(v[k].trim()||(k==='oite'&&fields.some(([name])=>v[name].trim())))?'<section><h3>'+t+'</h3>'+(k==='oite'&&v[k]&&v[k]===conferenceGuides[l.internalId]?.fields.oite?'<small>Hai Le · High-Yield Orthopaedics, 3rd ed. · PDF numbers refer to '+esc(conferenceGuides[l.internalId].source||'HYO Domain 1 Trauma.pdf')+'. Study priorities, not exam predictions.</small>':'')+links(v[k])+'</section>':'').join('')
}
function guideFile(l){
 const heading=esc(l.id+' — '+l.title)
 return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;;style-src &#39;unsafe-inline&#39;"><title>'+heading+'</title>'+css+'<style>body{max-width:800px;margin:2em auto;padding:0 4%}a{color:#006342}h1{font-size:1.45em} @media print{body{margin:0;padding:0}.wsuRead{font:10pt/1.22 Arial}.wsuRead li{padding:2px 6px;break-inside:avoid}.wsuRead section{padding:5px 0}.wsuRead h3{font-size:12pt;break-after:avoid}.wsuRead small{font-size:8pt}}</style><body><main class="wsuRead"><strong>WRIGHT STATE ORTHOPAEDICS</strong><h1>'+heading+'</h1><p>'+esc(formats[l.format]||l.format)+'</p>'+guideSections(l)+'</main></body></html>'
}
function reader(l){
 return (guideSections(l)?'<button type="button" data-download-guide>Download guide (HTML)</button> ':'')+'<input type=search aria-label="Filter teaching content" placeholder="Find a topic or reference"><p role=status></p>'+guideSections(l)+sources(l)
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
 const save=d.querySelector('[data-download-guide]')
 if(save)save.onclick=()=>download(l.id+'-guide.html',guideFile(l),'text/html;charset=utf-8')
 filter(d.querySelector('.wsuRead'))
}
const originalEditor=teachingContent;
teachingContent=function(id){
 const l=SEED.lectures.find(x=>x.id===id);if(!l)return;
 const initial=values(l)
 const d=modal('Teaching content — '+id,css+'<div class="wsuRead"><h3>'+esc(l.title)+'</h3><form>'+fields.map(([k,t])=>'<details open><summary>'+t+'</summary><div data-read="'+k+'">'+links(initial[k])+'</div><textarea hidden aria-label="'+t+'" name="'+k+'"></textarea><button type=button data-edit="'+k+'">Edit text</button></details>').join('')+'<div class=actions><button class=primary>Save draft content</button></div></form>'+sources(l)+'</div>');
 const f=d.querySelector('form');
 const more=document.createElement('button');more.type='button';more.textContent='Edit original fields';more.onclick=()=>{if(fields.some(([k])=>f.elements[k].value!==initial[k]))return alert('Save or discard your draft edits first.');d.close();originalEditor(id)};d.querySelector('.wsuRead').append(more);
 for(let [k,t] of fields){
 let area=f.elements[k],read=f.querySelector('[data-read="'+k+'"]'),button=f.querySelector('[data-edit="'+k+'"]')
 area.value=initial[k]
 button.onclick=()=>{
 area.hidden=!area.hidden;read.hidden=!area.hidden;button.textContent=area.hidden?'Edit text':'Preview'
 if(area.hidden)read.innerHTML=links(area.value)
 else{area.style.height=Math.min(480,Math.max(150,area.scrollHeight+8))+'px';area.focus()}
 }
 area.oninput=()=>area.closest('details').querySelector('summary').textContent=t+(area.value?'':' · empty')
 }
 f.onsubmit=e=>{e.preventDefault();try{const s=structuredClone(data.state),r=library(s).lectures.find(x=>x.internalId===l.internalId);if(!r)throw Error('Record not found');for(const [k] of fields)if(f.elements[k].value!==initial[k])r[k]=f.elements[k].value;temporaryCommit(s);d.close()}catch(err){alert(err.message)}}}

})();

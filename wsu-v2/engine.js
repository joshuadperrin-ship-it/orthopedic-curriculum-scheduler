const PAIRS = [
  ["TR-B07", "TR-B08"],
  ["SP-B03", "SP-B04"],
  ["AR-B04", "AR-B05"],
  ["SM-B02", "SM-B03"],
  ["SE-B01", "SE-B02"],
];
const day = (d) => new Date(d + "T12:00:00Z").getUTCDay();
function add(d, n) {
  let x = new Date(d + "T12:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
const week = (d) => add(d, -(day(d) + 6) % 7);
const yearOf = (d, y) =>
  d >= `${y}-07-01` && d < `${y + 2}-07-01`
    ? d < `${y + 1}-07-01`
      ? 1
      : 2
    : 0;
function nth(y, m, w, n) {
  let d = `${y}-${String(m).padStart(2, "0")}-01`;
  return add(d, ((w - day(d) + 7) % 7) + 7 * (n - 1));
}
function holidays(y) {
  let a = [];
  for (let k = y - 1; k <= y + 2; k++) {
    let t = nth(k, 11, 4, 4),
      mem = nth(k, 5, 1, 5);
    if (mem.slice(5, 7) !== "05") mem = add(mem, -7);
    a.push(nth(k, 9, 1, 1), t, add(t, 1), nth(k, 1, 1, 3), mem);
    for (let md of ["01-01", "07-04", "12-24", "12-25", "12-31"]) {
      let d = k + "-" + md;
      a.push(d);
      if (day(d) === 6) a.push(add(d, -1));
      if (day(d) === 0) a.push(add(d, 1));
    }
  }
  return new Set(a);
}
function generate(y, mode, oite) {
  if (!Number.isInteger(y) || y < 2020 || y > 2090)
    throw Error("Invalid start year");
  if (mode === "template") {
    if (y !== 2027)
      throw Error(
        "Exact approved template is available for 2027 only. Use manual for other cycles.",
      );
    return JSON.parse(JSON.stringify(SEED.template));
  }
  let h = holidays(y),
    a = [],
    rad = [
      "Adult Reconstruction",
      "Hand",
      "Spine",
      "Sports Medicine",
      "Shoulder and Elbow",
      "Foot and Ankle",
      "Pathology and Oncology",
      "Basic Science",
    ],
    ri = 0;
  for (let d = `${y}-07-01`; d < `${y + 2}-07-01`; d = add(d, 1)) {
    let w = day(d),
      m = +d.slice(5, 7),
      n = +d.slice(8),
      yr = yearOf(d, y);
    if (w < 1 || w > 4) continue;
    let k = "Open",
      title = "Available";
    if (
      h.has(d) ||
      (m === 7 && n <= 14) ||
      (m === 12 && n >= 18) ||
      (m === 6 && n >= 17)
    ) {
      k = "No conference";
      title = "Holiday / break";
    } else if (w === 1) {
      k = Math.ceil(n / 7) % 2 ? "Fracture conference" : "Specialty radiology";
      title =
        k === "Specialty radiology" ? rad[ri++ % rad.length] + " Radiology" : k;
    } else if (w === 3 && n >= 29) {
      k = "Department meeting";
      title = k;
    }
    a.push({
      date: d,
      year: yr,
      kind: k,
      title,
      id: "R-" + d,
      format: "",
      status: "Scheduled",
      locked: false,
      presenter: "",
      note: "",
    });
  }
  let map = Object.fromEntries(a.map((x) => [x.date, x]));
  for (let x of a.filter(
    (x) =>
      day(x.date) === 3 && +x.date.slice(8) >= 15 && +x.date.slice(8) <= 21,
  )) {
    let candidates = [
      x.date,
      add(x.date, -7),
      add(x.date, 7),
      add(x.date, -14),
    ].filter((d) => d.slice(0, 7) === x.date.slice(0, 7));
    let d = candidates.find(
      (d) => map[d]?.kind === "Open" && map[add(d, 1)]?.kind === "Open",
    );
    if (d) {
      for (let [dt, k] of [
        [d, "M&M"],
        [add(d, 1), "Resident meeting"],
      ])
        Object.assign(map[dt], { kind: k, title: k });
    }
  }
  for (let yr of [1, 2]) {
    for (let q = 0; q < 4; q++) {
      let m = [7, 10, 1, 4][q],
        k = y + yr - 1 + (q >= 2 ? 1 : 0);
      let x = a.find(
        (x) =>
          x.date >= nth(k, m, 3, 2) &&
          x.year === yr &&
          day(x.date) === 3 &&
          x.kind === "Open",
      );
      if (x)
        Object.assign(x, {
          kind: "Research meeting",
          title: "Research meeting",
        });
    }
    let exam = oite[yr - 1];
    if (exam) {
      if (yearOf(exam, y) !== yr)
        throw Error("OITE date outside assigned year");
      let before = a
        .filter((x) => x.year === yr && x.date < exam && x.kind === "Open")
        .slice(-6);
      if (before.length !== 6) throw Error("Insufficient OITE review dates");
      let ids = SEED.lectures.filter((l) => l.year === yr && l.format === "OR");
      before.forEach((x, i) =>
        Object.assign(x, {
          kind: "General education",
          id: ids[i].id,
          title: ids[i].title,
          format: "OR",
        }),
      );
      let next = add(week(exam), 7);
      a.filter(
        (x) => x.date >= next && x.date <= add(next, 6) && x.kind === "Open",
      ).forEach((x) =>
        Object.assign(x, { kind: "Reserve", title: "Post-OITE recovery" }),
      );
    }
    let reserves = a.filter(
      (x) => x.year === yr && x.kind === "Reserve",
    ).length;
    let th = a
      .filter(
        (x) =>
          x.year === yr &&
          x.kind === "Open" &&
          x.date.slice(5, 7) === "11" &&
          day(x.date) !== 1 &&
          x.date < nth(+x.date.slice(0, 4), 11, 4, 4),
      )
      .slice(-2);
    let end = a
      .filter(
        (x) =>
          x.year === yr && x.kind === "Open" && x.date.slice(5, 7) === "06",
      )
      .reverse();
    for (let x of [...th, ...end].slice(0, Math.max(0, 9 - reserves)))
      Object.assign(x, {
        kind: "Reserve",
        title: "Optional makeup / no conference",
      });
  }
  return a;
}
function empty(x) {
  return {
    ...x,
    conferenceInternalId: undefined,
    id: "R-" + x.date,
    kind: "Open",
    title: "Available",
    format: "",
    status: "Scheduled",
    locked: false,
    presenter: "",
    note: "",
  };
}
function editable(x) {
  if (x.locked || x.status === "Completed")
    throw Error("Unlock or reopen completed conference first");
}
function apply(s, op) {
  let a = s.events,
    by = (d) => a.find((x) => x.date === d && x.kind !== "Afternoon"),
    l = (id) => SEED.lectures.find((x) => x.id === id);
  let source = a.find((x) => x.id === op.id);
  if (op.type === "place") {
    let b = SEED.blocks.find((x) => x.id === op.id),
      p = PAIRS.find((p) => p.includes(op.id)),
      ids = b
        ? (p || [b.id]).flatMap(
            (id) => SEED.blocks.find((z) => z.id === id).ids,
          )
        : [op.id];
    let items = ids.map(l);
    if (items.some((x) => !x)) throw Error("Unknown inventory ID");
    let yr = yearOf(op.date, s.start);
    if (!yr || items.some((x) => x.year && x.year !== yr))
      throw Error("Wrong academic year");
    let old = a.filter((x) => ids.includes(x.id));
    old.forEach(editable);
    a = a
      .filter((x) => !(ids.includes(x.id) && x.kind === "Afternoon"))
      .map((x) => (ids.includes(x.id) ? empty(x) : x));
    if (items[0].category === "Afternoon") {
      if (a.some((x) => x.date === op.date && x.kind === "Afternoon"))
        throw Error("Afternoon already occupied");
      a.push({
        date: op.date,
        year: yr,
        kind: "Afternoon",
        id: items[0].id,
        title: items[0].title,
        format: "LAB",
        status: "Scheduled",
        locked: false,
        presenter: "",
        note: "",
      });
    } else {
      let cursor = op.date;
      for (let item of items) {
        let x = a.find(
          (x) =>
            x.date >= cursor &&
            x.year === yr &&
            x.kind === "Open" &&
            !x.locked &&
            (item.format !== "FRD" ||
              !a.some(
                (z) => z.format === "FRD" && week(z.date) === week(x.date),
              )),
        );
        if (!x) throw Error("Insufficient open dates");
        if (item === items[0] && x.date !== op.date)
          throw Error("Choose an eligible open start date");
        Object.assign(x, {
          conferenceInternalId: item.internalId,
          id: item.id,
          title: item.title,
          kind: "General education",
          format: item.format,
          note: "Manual placement",
        });
        cursor = add(x.date, 1);
      }
      if (p) {
        let dates = a
          .filter((x) => ids.includes(x.id))
          .map((x) => x.date)
          .sort();
        if (
          a.some(
            (x) =>
              x.kind === "General education" &&
              !ids.includes(x.id) &&
              x.date > dates[0] &&
              x.date < dates[dates.length - 1],
          )
        )
          throw Error("Linked blocks would be interrupted");
      }
    }
  } else if (op.type === "move") {
    if (!source) throw Error("Unknown conference");
    editable(source);
    let target = by(op.date);
    if (
      !target ||
      target.year !== source.year ||
      target.kind === "No conference" ||
      target.kind === "Reserve"
    )
      throw Error("Target unavailable");
    editable(target);
    if (["M&M", "Resident meeting"].includes(source.kind)) {
      let first = source.kind === "M&M" ? source.date : add(source.date, -1),
        dest = source.kind === "M&M" ? op.date : add(op.date, -1);
      if (day(dest) !== 3) throw Error("Pair must start Wednesday");
      let old = [by(first), by(add(first, 1))],
        to = [by(dest), by(add(dest, 1))];
      if (
        old.some((x) => !x) ||
        to.some((x) => !x || x.kind !== "Open" || x.year !== source.year)
      )
        throw Error("Choose an open Wednesday/Thursday pair");
      old.forEach(editable);
      to.forEach(editable);
      old.forEach((x, i) => {
        Object.assign(to[i], { ...x, date: to[i].date });
        Object.assign(x, empty(x));
      });
    } else {
      if (
        ["M&M", "Resident meeting"].includes(target.kind) ||
        source.kind === "Afternoon" ||
        ["Open", "No conference", "Reserve"].includes(source.kind)
      )
        throw Error("Use inventory placement or select a movable conference");
      if (target.kind !== "Open" && !op.swap)
        throw Error("Occupied: enable swap explicitly");
      let d = source.date,
        t = target.date,
        copy = { ...source };
      Object.assign(source, { ...target, date: d });
      if (source.kind === "Open") Object.assign(source, empty(source));
      Object.assign(target, { ...copy, date: t });
    }
  } else if (op.type === "remove") {
    if (!source) throw Error("Unknown conference");
    editable(source);
    if (["M&M", "Resident meeting"].includes(source.kind))
      throw Error("Move linked pair instead");
    if (source.kind === "Afternoon") a = a.filter((x) => x !== source);
    else Object.assign(source, empty(source));
  } else if (
    op.type === "lock" ||
    op.type === "complete" ||
    op.type === "presenter"
  ) {
    if (!source) throw Error("Unknown conference");
    if (op.type === "lock") source.locked = !source.locked;
    else if (op.type === "complete")
      source.status = source.status === "Completed" ? "Scheduled" : "Completed";
    else source.presenter = String(op.presenter || "");
  } else throw Error("Unknown action");
  s.events = a.sort((x, z) => x.date.localeCompare(z.date));
  let errors = audit(s).errors;
  if (errors.length) throw Error(errors.join("; "));
  return s;
}
function audit(s) {
  let errors = [],
    warnings = [],
    a = s.events,
    seen = new Set(),
    frd = new Set();
  for (let x of a) {
    if (x.kind === "General education" || x.kind === "Afternoon") {
      if (seen.has(x.id)) errors.push("Duplicate " + x.id);
      seen.add(x.id);
      let l = SEED.lectures.find((l) => l.id === x.id);
      if (!l || (l.year && l.year !== x.year))
        errors.push("Invalid allocation " + x.id);
    }
    if (x.format === "FRD") {
      let w = week(x.date);
      if (frd.has(w)) errors.push("Multiple FRD " + w);
      frd.add(w);
    }
    if (
      x.kind === "M&M" &&
      (day(x.date) !== 3 ||
        !a.some(
          (z) => z.date === add(x.date, 1) && z.kind === "Resident meeting",
        ))
    )
      errors.push("Unlinked M&M " + x.date);
    if (
      x.kind === "Resident meeting" &&
      !a.some((z) => z.date === add(x.date, -1) && z.kind === "M&M")
    )
      errors.push("Unlinked resident meeting " + x.date);
  }
  for (let b of SEED.blocks) {
    let rows = b.ids.map((id) => a.find((x) => x.id === id));
    if (
      rows.every(Boolean) &&
      rows.some((x, i) => i && x.date < rows[i - 1].date)
    )
      warnings.push("Sequence: " + b.id);
  }
  for (let p of PAIRS) {
    let ids = p.flatMap((id) => SEED.blocks.find((b) => b.id === id).ids),
      rows = ids.map((id) => a.find((x) => x.id === id));
    if (rows.every(Boolean)) {
      let d = rows.map((x) => x.date);
      if (
        d.some((x, i) => i && x < d[i - 1]) ||
        a.some(
          (x) =>
            x.kind === "General education" &&
            !ids.includes(x.id) &&
            x.date > d[0] &&
            x.date < d[d.length - 1],
        )
      )
        warnings.push("Linked block interruption: " + p.join(" / "));
    }
  }
  return {
    errors,
    warnings,
    missing: SEED.lectures.filter((l) => !seen.has(l.id)).map((l) => l.id),
  };
}

// Read a local export. No credentials, network calls or production connections.
const fs = require("node:fs"),
  { DatabaseSync } = require("node:sqlite");
const { migrate } = require("./identity.cjs"),
  { validate, SEED, PAIRS, check } = require("./shared.cjs");
const [source, destination] = process.argv.slice(2);
check(source, "Usage: node migrate.cjs export.json [new-staging.sqlite]");
let input = JSON.parse(fs.readFileSync(source, "utf8"));
if (Array.isArray(input)) {
  check(input.length === 1, "Supply exactly one scheduler_state row");
  input = input[0];
}
let schedule = input.schedule || input.draft || input;
check(schedule.events && schedule.start, "Missing events or cycle");
let curriculum = schedule.curriculum || {
  blocks: SEED.blocks,
  lectures: SEED.lectures,
  archive: [],
};
curriculum.mandatoryPairs ??= PAIRS;
let migrated = migrate({ schedule, curriculum });
let state = migrated.schedule;
state.curriculum = migrated.curriculum;
validate(state, true);
console.log(
  JSON.stringify({
    year: state.start,
    lectures: curriculum.lectures.length,
    blocks: curriculum.blocks.length,
    events: state.events.length,
    usedSeed: !schedule.curriculum,
  }),
);
if (destination) {
  check(destination.endsWith(".sqlite"), "Use a new .sqlite path");
  fs.closeSync(fs.openSync(destination, "wx", 0o600));
  let db = new DatabaseSync(destination);
  try {
    db.exec(
      "BEGIN; CREATE TABLE history(rev INTEGER PRIMARY KEY,name TEXT,at TEXT DEFAULT CURRENT_TIMESTAMP,state TEXT)",
    );
    state.revision = 1;
    db.prepare("INSERT INTO history(rev,name,state) VALUES(1,?,?)").run(
      "Imported snapshot",
      JSON.stringify(state),
    );
    let restored = JSON.parse(
      db.prepare("SELECT state FROM history WHERE rev=1").get().state,
    );
    validate(restored, true);
    check(
      JSON.stringify(state) === JSON.stringify(restored),
      "Readback mismatch",
    );
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

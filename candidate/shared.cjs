const fs = require("node:fs");
module.exports = new Function(
  ["seed.js", "engine.js", "rules.js"]
    .map((f) => fs.readFileSync(__dirname + "/" + f, "utf8"))
    .join("\n") +
    "\nreturn {validate,makeICS,check,fixed,optimize,SEED,PAIRS,apply,calendar,fillGaps,repairSwap,holidays,day,add,nth,planReviews,assignChiefs,WORKSHOP_TARGET,chiefNames,draftDiff}",
)();

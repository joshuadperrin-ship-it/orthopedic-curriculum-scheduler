(function(root){
'use strict';
function migrate(input){
 const out=JSON.parse(JSON.stringify(input)), c=out.curriculum, s=out.schedule;
 if(!c||!s||!Array.isArray(c.lectures)||!Array.isArray(c.blocks)||!Array.isArray(s.events)) throw Error('Invalid handoff');
 const seen=new Set();
 function index(rows,prefix){const map=new Map();for(const r of rows){if(!r.id||map.has(r.id))throw Error('Duplicate or missing ID: '+r.id);r.internalId??=prefix+':'+r.id;r.displayId??=r.id;r.aliases??=[];r.lifecycle??='active';if(seen.has(r.internalId))throw Error('Duplicate internal ID');seen.add(r.internalId);map.set(r.id,r);}return map;}
 const lectures=index(c.lectures,'conference'),blocks=index(c.blocks,'block');
 for(const b of c.blocks){b.conferenceInternalIds=b.ids.map(id=>{if(!lectures.has(id))throw Error('Unknown conference '+id);return lectures.get(id).internalId;});}
 for(const l of c.lectures){if(l.block){if(!blocks.has(l.block))throw Error('Unknown block '+l.block);l.blockInternalId=blocks.get(l.block).internalId;}}
 for(const e of s.events){if(lectures.has(e.id))e.conferenceInternalId=lectures.get(e.id).internalId;else delete e.conferenceInternalId;}
 return out;
}
if(typeof module!=='undefined')module.exports={migrate};else root.IdentityMigration={migrate};
})(globalThis);
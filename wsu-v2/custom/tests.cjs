const {build,range,fill,move,rows,exportText}=require('./custom.js'),assert=require('node:assert/strict')
let o={name:'Spring',start:'2027-01-01',end:'2027-06-30',blackouts:'',times:{1:['06:45','07:30'],2:['06:45','07:30'],3:['06:45','07:45'],4:['06:45','07:30']},holidays:true,breaks:true,mondays:true,meetings:true,department:true,research:true}
let c=build(o),items=c.items
console.log(Object.values(items).reduce((r,x)=>{r[x.title]=(r[x.title]||0)+1;return r},{}))
assert.equal(Object.values(items).filter(x=>!x.title).length,57)
assert.equal(rows(c).length,35)
assert.equal(items['2027-06-16'].title,'Hold · meeting pair incomplete')
assert.equal(items['2027-01-18'].closed,true)
assert.equal(items['2027-05-31'].closed,true)
assert.equal(items['2027-03-17'].title,'M&M')
assert.equal(items['2027-03-18'].title,'Resident meeting')
assert.throws(()=>range('2027-02-30','2027-03-01'))
assert.throws(()=>build({...o,times:{1:['06:45','06:30']}}))
assert.throws(()=>build({...o,end:'2026-11-30'}))
assert.equal(range('2028-02-28','2028-03-01').length,3)
assert.equal(build({...o,blackouts:'2027-01-05..2027-01-07'}).items['2027-01-06'].closed,true)
fill(c,['X','Y'])
assert.equal(items['2027-01-05'].title,'X')
assert.throws(()=>fill(c,['X']))
assert.throws(()=>fill(c,Array(60).fill('T')))
assert.throws(()=>move(c,'2027-01-05','2027-01-04'))
items['2027-01-06'].locked=true
assert.throws(()=>move(c,'2027-01-05','2027-01-06'))
let uid=items['2027-01-05'].id
move(c,'2027-01-05','2027-03-24')
assert.equal(items['2027-03-24'].id,uid)
items['2027-03-24'].notes='PRIVATE'
items['2027-03-24'].presenter='=X&Y'
let ics=exportText(c,'ics')
assert(ics.includes('20270324T104500Z')&&ics.includes('20270106T124500Z'))
assert.equal(ics.split('BEGIN:VEVENT').length-1,37)
assert(!ics.includes('20270616T'))
assert(exportText(c,'csv').includes("'=X&Y"))
assert(exportText(c,'xml').includes('=X&#38;Y'))
for(const t of ['ics','csv','xml'])assert(!exportText(c,t).includes('PRIVATE'))
let blank=build({start:'2028-02-29',end:'2028-02-29',times:{2:['10:00','12:00']},blackouts:''})
assert.equal(rows(blank).length,0)
assert.equal(Object.keys(blank.items).length,1)
console.log('Calendar regression passed')
{
 const {placeBlock,afternoon}=require('./custom.js');
 const doc=build({...o,holidays:false,breaks:false,meetings:false,department:false,mondays:false,research:false});
 doc.items['2027-01-06'].locked=true;
 const plan=placeBlock(doc,'2027-01-05',['First','Second']);
 assert.deepEqual(plan.map(x=>x[0]),['2027-01-05','2027-01-07']);
 for(const [d,t] of plan)doc.items[d].title=t;
 assert.throws(()=>placeBlock(doc,'2027-01-06',['Third']));
 assert.throws(()=>placeBlock(doc,'2027-01-11',['First']));
 assert.throws(()=>placeBlock(doc,'2027-06-30',['Third','Fourth']));
 afternoon(doc,'2027-01-05','Lab','13:00','14:00');
 assert.throws(()=>afternoon(doc,'2027-01-05','bad','06:45','07:30'));
 assert.equal(rows(doc).filter(r=>r[0]==='2027-01-05').length,2);
 assert.equal(new Set(exportText(doc,'ics').match(/^UID:.+$/gm)).size,3);
 assert(exportText(doc,'csv').includes('Lab'));
 console.log('Block placement and afternoon export passed')
}

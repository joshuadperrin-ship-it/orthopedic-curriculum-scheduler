const assert=require('node:assert/strict'),fs=require('node:fs')
const nodes={},store=new Map()
class Element{
 constructor(){this.children=[];this.style={setProperty(){}};this.value=''}
 append(...a){this.children.push(...a)}
 attachShadow(){return this}
 showModal(){this.open=true}
 set innerHTML(s){
  for(const m of s.matchAll(/<[^<>]*?\bid="?(\w+)[^<>]*>/g)){
   const n=nodes['#'+m[1]]=new Element()
   n.value=m[0].match(/value="([^"]*)"/)?.[1]||''
   n.checked=m[0].includes('checked')
  }
  this.lastChild=new Element()
 }
 querySelector(k){if(!nodes[k])console.trace(k);return nodes[k]}
 querySelectorAll(){return []}
 replaceChildren(...a){this.children=a}
 click(){return this.onclick()}
}
global.window={customPreview:[{id:'T',title:'Testing'}],addEventListener(){}}
global.document={createElement:()=>new Element(),body:new Element()}
global.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}
global.confirm=()=>true;global.alert=m=>{throw Error(m)};global.Option=class{}
nodes['.body']=new Element()
require('./custom.js')
const q=id=>nodes['#'+id],click=id=>q(id).click()
setImmediate(async()=>{
 await click('spring');await click('make');assert.equal(q('dates').children.length,16)
 await q('dates').children[1].click();q('title').value='First';await click('apply')
 await click('save')
 const all=()=>JSON.parse(store.get('wsu-custom-v1'))
 assert.equal(all()[0].doc.items['2027-01-05'].title,'First')
 await click('back');let actions=()=>q('cards').children[0].lastChild.children
 await actions()[1].click();await click('save');assert.equal(all().length,2)
 assert.notEqual(all()[0].doc.items['2027-01-05'].id,all()[1].doc.items['2027-01-05'].id)
 await click('back');await actions()[2].click();assert(all()[0].doc.archived)
 await q("cards").children[1].lastChild.children[2].click();assert.equal(all().length,1)
 await actions()[0].click();await click('repeat');q('step').value=1;q('first').value='2027-01-05';q('last').value='2027-01-26';q('title').value='Weekly'
 await click('apply');await click('save')
 assert.equal(all()[0].doc.items['2027-01-05'].title,'First')
 assert.equal(all()[0].doc.items['2027-01-12'].title,'Weekly')
 await click('undo');await click('save')
 assert.equal(all()[0].doc.items['2027-01-12'].title,'')
 console.log('Simulated UI workflow passed')
})

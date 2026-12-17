"""Exercise chief transition using disposable PGlite roles and a synthetic calendar."""
import json, pathlib, subprocess, os
os.chdir(pathlib.Path(__file__).resolve().parent)
data=json.loads(subprocess.check_output(['node','-e',"""
const {inspect,seed}=require('./readiness.cjs'),{makeICS}=require('./shared.cjs');
const {state,report}=inspect(seed());
if(report.errors.length)throw Error(report.errors.join());
const {assignChiefs,planReviews}=require('./shared.cjs');
let annual=assignChiefs(planReviews(state,1,'2027-10-15',14),1,['Alpha','Bravo','Charlie','Delta']);
console.log(JSON.stringify({state,annual,ics:makeICS(state,1)}))
"""]))
db=subprocess.Popen(['node','sql-test.cjs'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
def rpc(user,op,**payload):
    db.stdin.write(json.dumps(dict(id=user,op=op,payload=payload))+'\n')
    db.stdin.flush()
    return json.loads(db.stdout.readline())
def feed(key):
    db.stdin.write(json.dumps(dict(url='https://example.invalid/?token='+key))+'\n')
    db.stdin.flush()
    return json.loads(db.stdout.readline())
try:
    assert db.stdout.readline().strip()=='ready'
    assert rpc(1,'save',rev=0,state=data['state'])=={'rev':1}
    assert rpc(1,'publish',rev=1,ics=data['ics'])=={'rev':1}
    before=rpc(1,'state')['state']
    key=rpc(1,'feed')['key']
    assert feed(key)['ics']==data['ics']
    assert 'message' in rpc(1,'member',email='u1@example.test',role='disabled')
    assert 'message' in rpc(2,'member',email='u2@example.test',role='admin')
    assert 'message' in rpc(3,'save',rev=1,state=before)
    assert 'message' in rpc(4,'state')
    assert rpc(1,'member',email='u4@example.test',role='admin')=={}
    assert rpc(4,'state')['state']==before
    assert rpc(4,'member',email='u1@example.test',role='disabled')=={}
    for op in ['state','history','users','feed','rotate','publish','save','restore']:
        assert 'No staging access' in rpc(1,op)['message'],op
    assert rpc(4,'rotate')=={}
    assert feed(key)['status']==404
    newkey=rpc(4,'feed')['key']
    assert feed(newkey)['ics']==data['ics']
    print('PASS: transfer, self-demotion prevention, editor/viewer limits, account and link revocation')
    draft=rpc(2,'state')['state']
    next(e for e in draft['events'] if e['id']=='PD-05')['presenter']='Test only'
    assert rpc(2,'save',rev=1,state=draft)=={'rev':2}
    assert 'Newer revision' in rpc(4,'save',rev=1,state=before)['message']
    assert 'Admin required' in rpc(2,'publish',rev=2,ics=data['ics'])['message']
    assert feed(newkey)['ics']==data['ics']
    restored=rpc(4,'restore',rev=1)
    assert restored==before
    assert rpc(4,'save',rev=2,state=restored)=={'rev':3}
    after=rpc(4,'state')['state']
    after['revision']=1
    assert after==before
    assert [x['rev'] for x in rpc(4,'history')]==[3,2,1]
    assert feed(newkey)['ics']==data['ics']
    print('PASS: editor save, stale-save rejection, feed isolation and exact revision recovery')
    assert rpc(4,'save',rev=3,state=data['annual'])=={'rev':4}
    annual=rpc(4,'state')['state']
    for field in ('chiefs','reviewPlans','events'):
        assert annual[field]==data['annual'][field]
    assert feed(newkey)['ics']==data['ics']
    print('PASS: new annual assignments, OITE overrides and dates persisted without publishing')
finally:
    db.stdin.close()
    db.wait(timeout=20)

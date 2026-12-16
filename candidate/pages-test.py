import subprocess, json, os, pathlib
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
os.chdir(pathlib.Path(__file__).parent)
db=subprocess.Popen(['node','sql-test.cjs'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
def rpc(**kw):
 db.stdin.write(json.dumps(kw)+'\n');db.stdin.flush()
 return json.loads(db.stdout.readline())
def denied(reason,**kw):
 v=rpc(**kw)
 assert reason in v.get('message',''),str(v)[:100]
root='https://local.test/orthopedic-curriculum-scheduler/candidate/'
stage='https://abcdefghijklmnopqrst.supabase.co'
mode='blank'
def handler(route):
 r=route.request
 if r.url.startswith(root):
  name=r.url[len(root):]
  if name=='staging-config.js' and mode!='blank':
   target=stage if mode=='test' else 'https://puyoxeussrrjccklmqjm.supabase.co'
   return route.fulfill(content_type='application/javascript',body='window.WSU_STAGE={url:"'+target+'",key:"sb_publishable_fixture"}')
  assert name in ('index.html','app.js','app.css','pages.js','seed.js','engine.js','rules.js','staging-config.js'),name
  return route.fulfill(path=name)
 assert r.url.startswith(stage+'/') and mode=='test',r.url
 h={'Access-Control-Allow-Origin':'https://local.test','Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}
 if r.method=='OPTIONS':return route.fulfill(status=204,headers=h)
 if '/auth/' in r.url:return route.fulfill(json={'access_token':'fixture1'},headers=h)
 assert r.url.endswith('/rest/v1/rpc/wsu_stage_request')
 assert r.headers['authorization']=='Bearer fixture1'
 v=rpc(id=1,**r.post_data_json)
 route.fulfill(status=400 if 'message' in v else 200,json=v,headers=h)
try:
 assert db.stdout.readline().strip()=='ready'
 print('Migration twice, anonymous denial and private schema isolation passed')
 with sync_playwright() as w:
  b=w.chromium.launch(executable_path=os.getenv('CHROME') or None,args=['--no-sandbox'])
  p=b.new_page();p.set_default_timeout(6000)
  errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
  def dialog(d):
   if d.type=='alert':errors.append(d.message)
   d.accept()
  p.on('dialog',dialog);p.route('**/*',handler)
  p.goto(root+'index.html');p.wait_for_selector('.slot')
  assert p.evaluate('offline && !remote')
  mode='blocked';p.reload();p.wait_for_selector('#team:has-text("separate staging")')
  mode='test';p.reload();p.fill('#email','u1@example.test');p.fill('#password','test')
  with p.expect_navigation():p.click('button:text-is("Sign in")')
  p.wait_for_selector('.slot')
  assert p.evaluate("role==='admin' && !offline")
  print('Static subpath, local default, production rejection and simulated sign-in passed')
  p.click('button:text-is("Save draft")');p.wait_for_function('rev===1')
  state=rpc(id=1,op='state')['state']
  assert len(state['events'])==417
  assert rpc(id=3,op='state')['role']=='viewer'
  denied('Read only',id=3,op='save')
  denied('Admin required',id=2,op='publish',payload={'rev':1})
  denied('Newer revision',id=2,op='save',payload={'rev':0,'state':state})
  denied('No staging',id=4,op='state')
  denied('second admin',id=1,op='member',payload={'email':'u1@example.test','role':'disabled'})
  p.evaluate("request('users',{email:'u4@example.test',role:'admin'})")
  assert rpc(id=4,op='state')['role']=='admin'
  p.evaluate("request('users',{email:'u4@example.test',role:'disabled'})")
  denied('No staging',id=4,op='state')
  print('Roles, handoff, immediate revocation and stale write rejection passed')
  import copy
  def reject_edit(reason,kind,**changes):
   bad=copy.deepcopy(state)
   next(e for e in bad['events'] if e['kind']==kind).update(changes)
   denied(reason,id=1,op='save',payload={'rev':1,'state':bad})
  reject_edit('Invalid calendar','No conference',date='2027-07-02')
  reject_edit('assignment','General education',conferenceInternalId='conference:missing')
  reject_edit('Invalid calendar','Fracture conference',year=2)
  bad=copy.deepcopy(state)
  next(e for e in bad['events'] if e['kind']=='M&M')['kind']='Open'
  denied('meeting pair',id=1,op='save',payload={'rev':1,'state':bad})
  bad=copy.deepcopy(state);bad['events'].pop()
  denied('Missing morning',id=1,op='save',payload={'rev':1,'state':bad})
  bad=copy.deepcopy(state);bad['curriculum']['lectures'].append(bad['curriculum']['lectures'][0])
  denied('duplicate curriculum',id=1,op='save',payload={'rev':1,'state':bad})
  denied('Feed count',id=1,op='publish',payload={'rev':1,'ics':'BEGIN:VCALENDAR\r\nEND:VCALENDAR'})
  assert rpc(id=1,op='state')['rev']==1
  print('Rejected seven invalid writes without changing the revision')
  p.evaluate("request('publish',{rev})")
  link=p.evaluate("request('feed').then(v=>v.url)")
  saved=rpc(url=link)
  assert saved['status']==200 and saved['ics'].count('BEGIN:VEVENT')==343,str(saved)[:60]
  state['events'][0]['locked']=True
  assert rpc(id=1,op='save',payload={'rev':1,'state':state})['rev']==2
  state['events'][0]['locked']=False
  denied('protected',id=2,op='save',payload={'rev':2,'state':state})
  assert rpc(url=link)==saved
  p.evaluate("request('rotate',{})")
  assert rpc(url=link)['status']==404
  assert p.evaluate("request('history/1').then(v=>v.revision)") ==1
  draft=p.evaluate("snapshot(apply(clone(data.state),{type:'remove',id:'PD-05'})).state")
  assert rpc(id=1,op='save',payload={'rev':2,'state':draft})['rev']==3
  denied('assignment',id=1,op='publish',payload={'rev':3,'ics':saved['ics']})
  future=p.evaluate("optimize(data.state,2029,['2029-11-03','2030-11-02'],true)")
  denied('Admin required',id=2,op='save',payload={'rev':3,'state':future})
  assert rpc(id=1,op='save',payload={'rev':3,'state':future})['rev']==4
  assert rpc(id=1,op='restore',payload={'rev':1})==state
  print('Unscheduled draft, incomplete publication rejection, rollover and original snapshot readback passed')
  assert not errors,errors
  print('Publish, feed isolation, protected dates, token rotation and recovery passed')
finally:
 db.stdin.close();db.wait(timeout=15)

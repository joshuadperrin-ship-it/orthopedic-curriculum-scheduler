import os,tempfile,subprocess,time,pathlib,urllib.request,json,socket
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parent
os.chdir(root)
sock=socket.socket();sock.bind(('127.0.0.1',0));port=str(sock.getsockname()[1]);sock.close()
url='http://127.0.0.1:'+port
def launch():
 p=subprocess.Popen(['node','server.cjs'],env=env)
 for _ in range(80):
  try:urllib.request.urlopen(url);return p
  except:time.sleep(.05)
 raise Exception('Startup failed')
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as w:
 env=dict(os.environ,DB=tmp+'/test.db',PORT=port,ADMIN_EMAIL='chief@example.test',ADMIN_PASSWORD='temporary-test-secret')
 proc=launch()
 try:
  browser=w.chromium.launch(executable_path=os.getenv('CHROME') or None,args=['--no-sandbox'])
  errors=[]
  def page(target=url):
   p=browser.new_page();p.set_default_timeout(3500)
   p.on('pageerror',lambda e:errors.append(str(e)))
   def dialog(d):
    if d.type=='alert':errors.append(d.message)
    d.accept()
   p.on('dialog',dialog);p.goto(target);p.wait_for_selector('.slot',state='attached');return p
  def login(p,name):
   p.fill('#email',name+'@example.test');p.fill('#password',env['ADMIN_PASSWORD'])
   with p.expect_navigation():p.click('button:text-is("Sign in")')
   p.wait_for_selector('.slot')
  def save(p,n):
   p.click('button:text-is("Save draft")');p.wait_for_function('rev==='+str(n))
  p=page();login(p,'chief')
  assert all(v=='PASS' for k,v in p.evaluate('integrationChecks(data.state,PAIRS)'))
  print('Release 3 integration checks passed')
  save(p,1)
  for n in ['library','blocks','labs','rules','reference','exports','admin','schedule']:
   p.click('.nav [data-page="'+n+'"]');assert p.is_visible('#page-'+n)
  p.click('#nextMonth')
  src='[data-date="2027-08-03"] button';dest='[data-date="2027-08-04"]'
  p.drag_and_drop(src,dest)
  assert 'PD-05' in p.inner_text(dest),errors
  p.click('#undoDraft');assert 'PD-05' in p.inner_text(src)
  p.click(src);p.click('dialog button:text-is("Find compatible dates")')
  assert p.locator('.choices button').count()>0
  p.click('dialog button:text-is("Protect")')
  assert 'Protected' in p.inner_text(src)
  save(p,2)
  p.reload();p.click('#nextMonth');assert 'Protected' in p.inner_text(src)
  with p.expect_download() as dl:p.click('#planner button:text-is("ICS")')
  body=dl.value.path().read_text();assert body.count('BEGIN:VEVENT')==343,body.count('BEGIN:VEVENT')
  print('Navigation, drag, undo, lock, persistence, ICS passed')
  def api(p,path,body=None):
   return p.evaluate("""async ([path,body])=>{let r=await fetch('/api/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});return [r.status,await r.json()]}""",[path,body])
  assert api(p,'save',{'rev':1})[0]==409
  assert api(p,'publish',{'rev':2})[0]==200
  link=url+'/calendar/'+api(p,'feed')[1]['key']+'.ics'
  assert urllib.request.urlopen(link).read().count(b'BEGIN:VEVENT')==343
  api(p,'rotate',{})
  assert p.request.get(link).status==404
  for name,role in [('resident','viewer'),('incoming','editor')]:
   assert api(p,'users',dict(email=name+'@example.test',role=role,password=env['ADMIN_PASSWORD']))[0]==200
   q=page();login(q,name)
   assert api(q,'publish',{'rev':2})[0]==403
   if role=='viewer':assert api(q,'save',{'rev':2})[0]==403
   else:
    state=api(q,'state')[1]['state']
    next(e for e in state['events'] if e['locked'])['locked']=False
    assert api(q,'save',{'rev':2,'state':state})[0]==400
    save(q,3)
  print('Stale writes, feed, rotation, viewer and editor restrictions passed')
  proc.terminate();proc.wait();proc=launch()
  p=page();login(p,'chief');assert p.evaluate('rev')==3
  p.click('#planner button:text-is("Cycle & team")')
  p.fill('#window1','21');p.fill('#window2','21');p.fill('#o1','2029-11-03');p.fill('#o2','2030-11-02');p.click('button:text-is("Build new cycle")')
  assert p.evaluate('data.state.start')==2029,errors
  save(p,4)
  p.click('button:text-is("Recovery")');p.click('[data-rev="1"]')
  p.click('button:text-is("Restore into draft")')
  p.wait_for_timeout(300);assert p.evaluate('data.state.start')==2027,errors
  print('Restart, rollover, restore passed')
  p=page((root/'../../Wright-State-Staging.html').resolve().as_uri())
  p.evaluate("editLecture('TR-03')")
  p.locator('dialog [name=title]').first.fill('Edited staging title')
  p.click('dialog button:text-is("Save draft changes")')
  assert p.evaluate("data.state.events.find(e=>e.id==='TR-03').title")== 'Edited staging title',errors
  save(p,1);p.reload();p.wait_for_function('rev===1')
  assert p.evaluate("data.state.events.find(e=>e.id==='TR-03').title")=='Edited staging title'
  p.evaluate("temporaryCommit(apply(clone(data.state),{type:'remove',id:'PD-05'}))")
  p.click('button:text-is("Auto-schedule")')
  p.click('dialog button:text-is("Apply to draft")')
  assert p.evaluate("validate(data.state).length")==0
  p.evaluate("month='2027-11';drawMonth()")
  p.click('[data-date="2027-11-02"] button')
  p.once('dialog',lambda d:None)
  p.evaluate("window.prompt=()=> 'Make-up';")
  p.click('dialog button:text-is("Release reserve")')
  assert 'Open' in p.inner_text('[data-date="2027-11-02"]')
  p.click('[data-date="2027-11-02"] button')
  p.click('dialog button:text-is("Reinstate reserve")')
  assert 'Reserve' in p.inner_text('[data-date="2027-11-02"]')
  print('Editor, auto-fill and reserve override passed')
  p.set_viewport_size({'width':390,'height':840})
  assert p.locator('#planner').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
  print('Offline save, reload, mobile planner width passed')
  assert not errors,errors
 finally:
  proc.terminate();proc.wait()

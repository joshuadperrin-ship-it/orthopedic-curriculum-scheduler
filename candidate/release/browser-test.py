"""Test a locally built Pages package. All browser traffic is intercepted."""
from pathlib import Path
import os,sys,subprocess,tempfile,json
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parent
site='https://release.invalid/orthopedic-curriculum-scheduler/'
project='https://puyoxeussrrjccklmqjm.supabase.co'
with tempfile.TemporaryDirectory() as tmp,sync_playwright() as w:
    dest=Path(tmp)/'bundle'
    subprocess.run(['node',base/'prepare.cjs',dest],check=True)
    db=subprocess.Popen(['node',base/'test.cjs',*sys.argv[1:2]],env=dict(os.environ,RELEASE_BROWSER_FIXTURE='1'),stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    try:
        for line in db.stdout:
            if line.strip()=='ready':break
        else:raise RuntimeError('Disposable database setup failed')
        def route(req):
            r=req.request
            if r.url.startswith(site):
                name=r.url[len(site):]
                if not name or Path(name).name!=name:return req.abort()
                return req.fulfill(path=dest/'pages'/name)
            if r.url not in (project+'/auth/v1/token?grant_type=password',project+'/rest/v1/rpc/wsu_v2_request'):
                return req.abort()
            h={'Access-Control-Allow-Origin':'https://release.invalid','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization,apikey,content-type'}
            if r.method=='OPTIONS':return req.fulfill(status=204,headers=h)
            if '/auth/' in r.url:return req.fulfill(json={'access_token':'fixture'},headers=h)
            assert r.headers.get('authorization')=='Bearer fixture'
            db.stdin.write(json.dumps(r.post_data_json)+'\n');db.stdin.flush()
            v=json.loads(db.stdout.readline())
            req.fulfill(status=400 if 'message' in v else 200,json=v,headers=h)
        b=w.chromium.launch(executable_path=os.getenv('CHROME') or None,args=['--no-sandbox'])
        p=b.new_page(service_workers='block')
        p.set_default_timeout(8000)
        errors=[];published=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        def dialog(d):
            if d.type=='alert':errors.append(d.message)
            if d.type=='prompt':
                assert d.default_value.startswith(project+'/functions/v1/calendar?token=')
                published.append(True)
                d.dismiss()
            else:d.accept()
        p.on('dialog',dialog)
        p.route('**/*',route)
        p.goto(site+'index.html')
        p.fill('#email','admin@example.invalid');p.fill('#password','test-fixture')
        with p.expect_navigation():p.click('button:text-is("Sign in")')
        p.wait_for_selector('.slot')
        assert 'revision 1' in p.inner_text('#statusLine')
        assert 'staging' not in p.inner_text('#statusLine')
        p.click('button:text-is("Agenda view")')
        assert '6:45–7:45 AM ET' in p.inner_text('#planner')
        p.click('button:text-is("Annual planning")')
        p.fill('#chiefList','Alpha\nBravo\nCharlie\nDelta')
        p.click('button:text-is("Preview assignments")')
        p.click('button:text-is("Apply annual plan to draft")')
        p.click('#checkChanges')
        assert 'Alpha' in p.inner_text('dialog[open]'),(p.inner_text('dialog[open]')[:360],errors)
        p.click('dialog[open] button:text-is("Save draft")')
        p.wait_for_function('rev===2')
        p.reload();p.wait_for_selector('.slot')
        assert p.evaluate("data.state.chiefs[1].length")==4
        p.click('button:text-is("Recovery")')
        p.click('button[data-rev="1"]')
        p.click('button:text-is("Restore into draft")')
        p.click('button:text-is("Save draft")')
        p.wait_for_function('rev===3')
        assert p.evaluate("!data.state.chiefs")
        p.click('button:text-is("Cycle & team")')
        with p.expect_response(lambda r:r.url.endswith('/wsu_v2_request') and r.request.method=='POST' and r.request.post_data_json.get('op')=='publish') as sent:
            p.click('button:text-is("Publish calendar")')
        assert sent.value.status==200 and sent.value.json()['rev']==3
        p.wait_for_function("!!data.state")
        assert p.evaluate("request('feed').then(v=>v.url.startsWith('https://puyoxeussrrjccklmqjm.supabase.co/functions/v1/calendar?token='))")
        assert not errors and published,errors
        print('PASS release pages, simulated sign-in, agenda, roster, draft comparison, save, reload, recovery and legacy feed route')
        b.close()
    finally:
        db.stdin.close();db.wait(timeout=15)

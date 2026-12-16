"""Produce static files only. Never publish or read ../config.js."""
import os,json,pathlib,re,shutil,sys
source=pathlib.Path(__file__).resolve().parent
out=pathlib.Path(sys.argv[1]).resolve()
url=os.environ.get('WSU_STAGE_URL','')
key=os.environ.get('WSU_STAGE_KEY','')
if url or key:
 if not re.fullmatch(r'https://[a-z0-9]{20}\.supabase\.co',url) or 'puyoxeussrrjccklmqjm' in url or not re.fullmatch(r'sb_publishable_[\w-]+',key):
  raise SystemExit('Expected an isolated project URL and a publishable key')
out.mkdir(parents=True,exist_ok=False)
for name in ['index.html','pages.js','rules.js','engine.js','seed.js','app.css','app.js']:
 shutil.copyfile(source/name,out/name)
(out/'staging-config.js').write_text('window.WSU_STAGE='+json.dumps(dict(url=url,key=key))+';\n')

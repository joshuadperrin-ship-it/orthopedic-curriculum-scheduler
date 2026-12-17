from pathlib import Path
s=Path('../preview.html').read_text()
s=s.replace('<html><head>','<html lang="en"><head><meta charset="utf-8"><title>Wright State Orthopaedics | Staging</title>',1)
# Isolate the embedded source before applying any interface transformations.
prefix,sep,tail=s.partition('const phase2Fields=')
if not sep or not tail.startswith('{'): raise RuntimeError('Missing Release 3 teaching source')
payload,nl,rest=tail.partition('\n')
marker='__WSU_EMBEDDED_TEACHING_JSON__'
if not nl or marker in s: raise RuntimeError('Unexpected source layout')
s=prefix+sep+marker+nl+rest
def between(a,b,repl):
 global s
 i=s.index(a);s=s[:i]+repl+s[s.index(b,i):]
between('<script src="config','<script src="seed','')
between('let token=sessionStorage','const original=',"let token='local',rev=0;\n")
between('async function call(','function download(','')
between('function backup()','function accept(','')

s='\n'.join(l for l in s.split('\n') if not l.startswith(('function temporaryCommit(','async function saveLibrary(')))
s=s.replace("navigate(token?'home':'admin');\nrefresh();",'</script><script src="rules.js"></script><script src="app.js">')
between('Release 3 — integrated','</div><header','<span id="statusLine">Loading scheduler…</span> <button hidden id="schedulerLogin" onclick="showLogin()">Sign in to scheduler</button> <button onclick="storeDraft()">Save draft</button> <button onclick="historyPanel()">Recovery</button>')
s=s.replace('Rule editing is planned for Phase 6. Existing scheduling engine remains unchanged.','Monday fracture conference runs on the first, third and fifth Mondays. Other Mondays alternate teaching and radiology. M&amp;M precedes the third Thursday meeting where the pair fits. Breaks take priority except July 14. Block preferences are editable in Blocks. Protected assignments must be reopened and unlocked before moving.').replace('No changes saved.','Draft workspace.').replace('Calendar editing remains disabled in this preview.','Use Calendar to adjust dates.').replace('Temporary changes only.','Save draft to keep edits.').replace('Session-only','Draft').replace('temporary ','draft ').replace('Temporary preview only.','Save draft to persist.').replace('temporarily?', 'in draft?')
s=s.replace('specialtyViews();d.close()}}','specialtyViews();dirty();d.close()}}').replace("value}d.close()}}","value}dirty();d.close()}}")
s=s.replace('<h1>Calendar and scheduling</h1>','<h1>Calendar and scheduling</h1><section id="planner"></section>').replace('<h1>Administration</h1>','<h1>Administration</h1><section id="team"></section>').replace('</head>','<link rel="stylesheet" href="app.css"></head>',1)
s=s.replace('onclick="init()"','onclick="roll()"').replace('Recurring only','Generate from OITE dates').replace('Initialize cycle','Build new cycle')
s=s.replace("String(x??'').replaceAll",'''String(x??'').replace(/^([=+@-])/,"'$1").replaceAll''')
s=s.replace('accept(v)}catch(err){snapshot(previous);','temporaryCommit(v.state)}catch(err){snapshot(previous);').replace('Temporary conference changes saved in this tab only','Conference updated in draft')
s=s.replace("Session only.","Save draft to keep changes.").replace("Preferences do not move calendar dates; enforcement is planned for Phase 6.","Changes must be compatible with the current calendar. Unschedule conflicting sessions first.").replace("Scheduling enforcement is addressed in Phase 6.","Check the calendar for current assignments.").replace("Draft sandbox. Reload discards changes.","Save draft to keep changes.").replace("Reload discards changes.","Reload discards unsaved edits.").replace("Refresh restores the shared schedule.","Refresh discards unsaved edits.")
if s.count(marker)!=1: raise RuntimeError('Teaching source marker missing or duplicated')
s=s.replace(marker,payload)
Path('identity.cjs').write_text(s[s.index('(function(root){'):s.index("})(typeof globalThis")]+ "})(globalThis);")
s=s.replace('<script src="rules.js">','<script src="pages.js"></script><script src="rules.js">')
Path('index.html').write_text(s.replace('<script src="pages.js">','<script src="staging-config.js"></script><script src="pages.js">'))
for f in ['seed.js','engine.js','pages.js','rules.js','app.js']:
 s=s.replace('<script src="'+f+'"></script>','<script>'+Path(f).read_text()+'</script>')
s=s.replace('<link rel="stylesheet" href="app.css">','<style>'+Path('app.css').read_text()+'</style>')
Path('../../Wright-State-Staging.html').write_text(s)

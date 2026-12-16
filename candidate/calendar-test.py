"""Independently parse a two-year ICS against the approved Release 3 seed."""
from datetime import timedelta
from zoneinfo import ZoneInfo
import json, pathlib, subprocess, sys
from icalendar import Calendar

payload = json.loads(subprocess.check_output(['node','-e',"""
const {SEED,makeICS}=require('./shared.cjs')
const events=structuredClone(SEED.template)
for (let e of events) if(e.kind==='General education')e.conferenceInternalId='conference:'+e.id
console.log(JSON.stringify({events,ics:makeICS({events,start:2027},1)}))
"""]))
raw=payload['ics'].encode()
assert all(len(line)<=75 for line in raw.split(b'\r\n'))
cal=Calendar.from_ical(raw)
expected={e['date']:e for e in payload['events'] if e['kind'] not in ('Reserve','Open','No conference','Afternoon')}
zone=ZoneInfo('America/New_York')
seen=set()
for event in cal.walk('VEVENT'):
    assert not event.errors
    start=event.decoded('dtstart').astimezone(zone)
    end=event.decoded('dtend').astimezone(zone)
    e=expected.pop(start.date().isoformat())
    assert start.strftime('%H:%M')=='06:45'
    assert end-start==timedelta(minutes=60 if start.weekday()==2 else 45)
    assert str(event['summary'])==('Radiology · ' if e['kind']=='Specialty radiology' else '')+e['title']
    assert str(event['description'])=='\\n'.join(filter(None,[e['id'] if e['kind']=='General education' else '',e.get('presenter')]))
    assert event['uid'] not in seen
    seen.add(event['uid'])
assert not expected and len(seen)==343
print('343 unique events passed title, local date, Eastern time, duration and privacy checks')
if len(sys.argv)>1:
    pathlib.Path(sys.argv[1]).write_bytes(raw)

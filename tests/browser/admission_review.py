"""I1: verify partial admission semantics against the real local HTTP adapter."""
import json,os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[2]
CASES=json.loads((ROOT/'tests/fixtures/control/audit-cases.json').read_text())['cases']
BASE=os.environ.get('CONTROL_URL','http://127.0.0.1:8765').rstrip('/')
out=Path(os.environ.get('BROWSER_EVIDENCE_DIR','browser-evidence'));out.mkdir(exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={'width':1440,'height':1000})
    page.goto(BASE+'/dashboard?job=missing-task')
    expect(page.get_by_text('This task is not in this browser',exact=False)).to_be_visible(timeout=30000)
    expect(page.get_by_role('button',name='Cancel task',exact=True)).to_have_count(0)
    for name in ('cycle','foreign-parent'):
        r=page.request.post(BASE+'/api/control',data=CASES[name]['request'])
        assert r.status==422 and r.json()['code']=='INVALID_DEPENDENCY',r.text()
    request=CASES['cpu']['request']
    workspace=dict(case=126,version=1,cores=1,memory=1024,overhead=10,margin=0,policy='guarded',tasks=request['tasks'])
    page.evaluate("(s)=>localStorage.setItem('carbon-paradox-replay-v1',JSON.stringify(s))",workspace)
    page.goto(BASE+'/dashboard?job=7-task-6')
    expect(page.get_by_text('4/5 active workloads reserved',exact=True)).to_be_visible(timeout=30000)
    expect(page.get_by_text('Requires 2 CPU cores; compatible worker has 1.',exact=True)).to_be_visible()
    expect(page.get_by_text('✓ 4 reservations checked',exact=True)).to_be_visible()
    page.screenshot(path=str(out/'I1-partial-admission-desktop.png'),full_page=True)
    page.set_viewport_size({'width':390,'height':844})
    expect(page.get_by_text('Requires 2 CPU cores; compatible worker has 1.',exact=True)).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.screenshot(path=str(out/'I1-partial-admission-mobile.png'),full_page=True)
    workspace['cores']=2;workspace['policy']='earliest';workspace['version']=2
    page.evaluate("(s)=>localStorage.setItem('carbon-paradox-replay-v1',JSON.stringify(s))",workspace)
    page.reload()
    expect(page.get_by_text('5/5 active workloads reserved',exact=True)).to_be_visible(timeout=30000)
    expect(page.get_by_text('Not admitted',exact=True)).to_have_count(0)
    workspace['tasks']=[];workspace['version']=3
    page.evaluate("(s)=>localStorage.setItem('carbon-paradox-replay-v1',JSON.stringify(s))",workspace)
    page.goto(BASE+'/dashboard')
    expect(page.get_by_text('No active work',exact=True)).to_be_visible(timeout=30000)
    expect(page.get_by_text('0/0 active workloads reserved',exact=True)).to_be_visible()
    page.screenshot(path=str(out/'I1-idle-mobile.png'),full_page=True)
    print('I1 BROWSER PASS: missing identity, direct invalid graph HTTP rejection, 4/5 admission, CPU evidence, mobile and capacity recovery, idle')
    browser.close()

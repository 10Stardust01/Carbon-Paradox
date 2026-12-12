"""Exercise real server responses and browser interactions, never fixture mocks."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
BASE=os.environ.get('CONTROL_URL','http://127.0.0.1:8765').rstrip('/')
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={'width':1440,'height':1000})
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    with page.expect_response(lambda r:'/api/control' in r.url and r.request.method=='POST',timeout=90000) as first:
        page.goto(BASE+'/dashboard',wait_until='domcontentloaded')
    initial=first.value.json()
    assert first.value.ok and initial['decision']['verification']['passed'],initial
    expect(page.get_by_role('heading',name='Replay workspace')).to_be_visible()
    expect(page.get_by_role('heading',name='Carbon Intelligence',exact=True)).to_be_visible()
    evidence=Path(os.environ.get('BROWSER_EVIDENCE_DIR','browser-evidence'))
    evidence.mkdir(parents=True,exist_ok=True)
    page.screenshot(path=str(evidence/'operations-desktop.png'),full_page=True)
    timeline=page.get_by_label('Linked timeline, left and right arrows change selected interval')
    expect(timeline).to_be_visible()
    timeline.focus()
    timeline.press('ArrowRight')
    assert 'slot=1' in page.url
    page.get_by_role('button',name='Batch analytics',exact=True).click()
    assert 'job=analytics' in page.url
    page.get_by_role('button',name='Evidence',exact=True).click()
    expect(page.get_by_text('Lower-decile gain',exact=True)).to_be_visible()
    page.screenshot(path=str(evidence/'decision-evidence.png'),full_page=True)
    page.get_by_role('button',name='Schedule',exact=True).click()
    page.get_by_label('Reveal retrospective').check()
    expect(page.get_by_text('Later:',exact=False)).to_be_visible()
    page.get_by_label('Reveal retrospective').uncheck()
    with page.expect_response(lambda r:'/api/control' in r.url and r.request.method=='POST',timeout=90000) as stepped:
        page.get_by_role('button',name='Next capture',exact=True).click()
    assert stepped.value.json()['case']==6
    expect(page.get_by_label('Forecast case',exact=True)).to_have_value('6')
    page.get_by_role('button',name='Play replay',exact=True).click()
    with page.expect_response(lambda r:'/api/control' in r.url and r.request.method=='POST',timeout=90000) as played:
        pass
    assert played.value.json()['case']==7
    page.get_by_role('button',name='Pause replay',exact=True).click()
    expect(page.get_by_label('Forecast case',exact=True)).to_have_value('7')
    page.get_by_label('Forecast case',exact=True).fill('20')
    with page.expect_response(lambda r:'/api/control' in r.url and r.request.method=='POST',timeout=90000) as update:
        page.get_by_role('button',name='Recalculate',exact=True).click()
    result=update.value.json()
    assert update.value.ok and result['case']==20 and result['grid']['slots']!=initial['grid']['slots']
    expect(page.get_by_text('Schedule recalculated against selected archived forecast.')).to_be_visible()
    for label,path in [('Workloads','/workloads'),('Grid Intelligence','/grid'),('Worker Fleet','/workers'),('Scheduling Studio','/scheduling'),('Decision Inspector','/decisions'),('Replay & Analytics','/analytics')]:
        page.locator('.sidebar-nav').get_by_role('link',name=label,exact=True).click()
        expect(page).to_have_url(BASE+path)
        expect(page.locator('h1')).to_have_text(label)
        expect(page.get_by_role('heading',name='Replay workspace')).to_be_visible()
    expect(page.get_by_role('heading',name='Frozen research benchmark')).to_be_visible()
    expect(page.get_by_role('cell',name='981.0',exact=True)).to_be_visible(timeout=30000)
    page.locator('.sidebar-nav').get_by_role('link',name='Workloads',exact=True).click()
    page.get_by_role('button',name='Create New Workflow').click()
    dialog=page.get_by_role('dialog',name='Create workflow')
    expect(dialog).to_be_visible()
    dialog.get_by_role('button',name='Create workflow & calculate schedule').click()
    expect(dialog.get_by_text('Enter a workflow name.')).to_be_visible()
    dialog.get_by_label('Workflow name').fill('Browser pipeline')
    dialog.get_by_label('Task name',exact=True).fill('browser-check')
    dialog.get_by_role('button',name='+ Add workload').click()
    dialog.get_by_label('Task name',exact=True).nth(1).fill('browser-check')
    dialog.get_by_role('button',name='Create workflow & calculate schedule').click()
    expect(dialog.get_by_text('Choose a distinct task name within this workflow.')).to_be_visible()
    dialog.get_by_label('Task name',exact=True).nth(1).fill('browser-followup')
    dialog.get_by_label('Energy (kWh)',exact=True).nth(1).fill('0.7')
    with page.expect_response(lambda r:'/api/control' in r.url and r.request.method=='POST',timeout=90000) as submitted:
        dialog.get_by_role('button',name='Create workflow & calculate schedule').click()
    s=submitted.value.json()
    assert submitted.value.ok and any(j.get('display_name')=='browser-check' and j.get('workflow_name')=='Browser pipeline' and j.get('created_at') for j in s['jobs']),s
    assert any(j.get('display_name')=='browser-followup' and j.get('energy_kwh')==.7 for j in s['jobs'])
    expect(dialog).not_to_be_visible()
    expect(page.get_by_text('Browser pipeline',exact=True).first).to_be_visible()
    for path in ('/dashboard','/scheduling','/decisions'):
        page.goto(BASE+path,wait_until='domcontentloaded')
        expect(page.get_by_text('browser-check',exact=True).first).to_be_visible(timeout=30000)
    page.goto(BASE+'/workloads',wait_until='domcontentloaded')
    row=page.get_by_role('row').filter(has_text='browser-check')
    row.get_by_role('button',name='Cancel',exact=True).click()
    with page.expect_response(lambda r:'/api/control' in r.url and r.request.method=='POST',timeout=90000) as cancelled:
        row.get_by_role('button',name='Confirm (v1)',exact=True).click()
    s=cancelled.value.json()
    assert cancelled.value.ok and next(j for j in s['jobs'] if j.get('display_name')=='browser-check')['state']=='cancelled'
    page.reload(wait_until='domcontentloaded')
    expect(page.get_by_label('Forecast case',exact=True)).to_have_value('20')
    expect(page.get_by_role('row').filter(has_text='browser-check')).to_contain_text('cancelled')
    page.set_viewport_size({'width':390,'height':844})
    page.get_by_role('button',name='Open navigation menu').click()
    expect(page.locator('.sidebar-nav').get_by_role('link',name='Grid Intelligence')).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'Whole-page horizontal overflow on mobile'
    page.screenshot(path=str(evidence/'workloads-mobile.png'),full_page=True)
    assert not errors,errors
    print('BROWSER PASS: linked timeline keyboard navigation, URL selection, evidence and retrospective toggles, replay step/play/pause, seven routes, archive updates, real submit/cancel, persistence and mobile layout')
    browser.close()

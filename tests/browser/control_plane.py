"""Exercise real server responses and browser interactions, never fixture mocks."""
import os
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
    page.get_by_placeholder('e.g. extract-raw').fill('browser-check')
    with page.expect_response(lambda r:'/api/control' in r.url and r.request.method=='POST',timeout=90000) as submitted:
        page.get_by_role('button',name='Submit workflow (1 task)').click()
    s=submitted.value.json()
    assert submitted.value.ok and any(j['key']=='browser-check' for j in s['jobs']),s
    expect(page.get_by_text('Workflow Accepted',exact=True)).to_be_visible()
    row=page.get_by_role('row').filter(has_text='browser-check')
    row.get_by_role('button',name='Cancel',exact=True).click()
    with page.expect_response(lambda r:'/api/control' in r.url and r.request.method=='POST',timeout=90000) as cancelled:
        row.get_by_role('button',name='Confirm (v1)',exact=True).click()
    s=cancelled.value.json()
    assert cancelled.value.ok and next(j for j in s['jobs'] if j['key']=='browser-check')['state']=='cancelled'
    page.reload(wait_until='domcontentloaded')
    expect(page.get_by_label('Forecast case',exact=True)).to_have_value('20')
    expect(page.get_by_role('row').filter(has_text='browser-check')).to_contain_text('cancelled')
    page.set_viewport_size({'width':390,'height':844})
    page.get_by_role('button',name='Open navigation menu').click()
    expect(page.locator('.sidebar-nav').get_by_role('link',name='Grid Intelligence')).to_be_visible()
    assert not errors,errors
    print('BROWSER PASS: seven routes, archive graph update, real workflow submit/cancel, persistence, mobile navigation, no uncaught errors')
    browser.close()

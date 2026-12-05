#!/usr/bin/env python3
"""Isolated Chromium component smoke and directory rendering microbenchmark.
Uses real panel functions and stylesheet; no production panel or credentials.
"""
import json, re, subprocess, tempfile, shutil
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
source=(repo/'frontend/js/main.js').read_text()
css=(repo/'frontend/css/main.css').read_text()
def function(name):
    m=re.search(r'^function '+re.escape(name)+r'\(.*?^}',source,re.M|re.S)
    assert m,name
    return m.group()
functions='\n'.join(function(n) for n in ('escapeHtml','formatBytes','fileTypeLabel','fileTypeIcon','fileEntryMarkup','fileEntrySignature','clearFileSkeleton','sortFileEntries','renderFileEntries','aiTaskPlanMarkup','consoleLogLevel'))
current=function('renderFileEntries')
start=current.index('  // On first render,')
end=current.index('  // Update rows in place.',start)
old=(current[:start]+current[end:]).replace('function renderFileEntries(', 'function baselineRender(',1)
runner='''
const elements={fileList:document.querySelector('#files')};
let fileEntriesCache=[],fileSortMode='name-asc',fileSearchQuery='';
const fileNameCollator=new Intl.Collator('en',{numeric:true});
const selectedFilePaths=()=>[...elements.fileList.querySelectorAll('.file-pick:checked')].map(x=>x.value);
const updateFileStatusBar=()=>{};const applyFileManagerLayout=()=>{};const formatPanelDate=()=>'';
const rows=Array.from({length:3000},(_,i)=>({name:'file-'+i+'.yml',path:'file-'+i+'.yml',type:'file',kind:'text',size:i+100}));
function measure(fn){elements.fileList.replaceChildren();const t=performance.now();fn(rows);void elements.fileList.scrollHeight;return performance.now()-t;}
const baseline=[],updated=[];
for(let i=0;i<3;i++){if(i%2){updated.push(measure(renderFileEntries));baseline.push(measure(baselineRender));}else{baseline.push(measure(baselineRender));updated.push(measure(renderFileEntries));}}
renderFileEntries(rows);
const first=elements.fileList.querySelector('[data-file-row]');first.querySelector('input').checked=true;
const refreshStart=performance.now();renderFileEntries(rows);const refreshMs=performance.now()-refreshStart;
const reused=first===elements.fileList.querySelector('[data-file-row]')&&first.querySelector('input').checked;
const total=elements.fileList.querySelectorAll('[data-file-row]').length;
const plan=document.querySelector('#plan');plan.innerHTML=aiTaskPlanMarkup([{title:'<img src=x onerror=alert(1)>',status:'completed'}]);
const escaped=plan.querySelector('img')===null&&plan.textContent.includes('<img');
const result={viewport:[innerWidth,innerHeight],baselineMs:baseline,updatedMs:updated,refreshMs,total,reused,escaped,levels:[consoleLogLevel('ERROR crash'),consoleLogLevel('WARN issue'),consoleLogLevel('INFO started')]};
document.querySelector('#result').textContent=JSON.stringify(result);
'''
# No network dependencies; render with the real CSS and JavaScript functions.
html='<!doctype html><meta charset="utf-8"><style>'+css+'</style><div id="files" class="file-list" style="height:400px;overflow:auto"></div><div id="plan"></div><pre id="result"></pre><script>'+functions+'\n'+old+'\n'+runner+'</script>'
with tempfile.TemporaryDirectory(prefix='nexus-browser-') as tmp:
    f=Path(tmp)/'index.html';f.write_text(html)
    browser=shutil.which('chromium') or shutil.which('google-chrome');assert browser,'Chromium required'
    completed=subprocess.run([browser,'--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--window-size=1280,900','--dump-dom',f.as_uri()],capture_output=True,text=True,timeout=50,check=True)
    from html import unescape
    match=re.search(r'<pre id="result">(.*?)</pre>',completed.stdout,re.S);assert match and match.group(1),'Browser did not report results'
    data=json.loads(unescape(match.group(1)));assert data['total']==3000 and data['reused'] and data['escaped'];assert data['levels']==['error','warn','info']
    print(json.dumps(data,indent=2))
# Mobile-sized iframes supply real layout viewports without relying on the
# headless desktop window's minimum width. Test the production toggle handler.
viewport_fn=function('updateAiViewport')
toggle_anchor="  const button = event.target.closest('[data-action=\"ai-fullscreen\"]');"
pos=source.index(toggle_anchor)
start=source.rfind("document.addEventListener('click'",0,pos)
end=source.index('\n});',pos)+4
toggle=source[start:end]
mobile_markup='''<div style="transform:translateZ(0);overflow:hidden;width:210px;height:200px"><div class="ai-chat-shell"><div class="ai-chat-header"><div><h2>AI chat</h2><p class="muted">Full access · until stopped</p></div><div class="ai-header-actions"><button type="button" data-action="ai-fullscreen" aria-pressed="false">Expand</button><button>Stop session</button></div></div><p class="ai-notice">This is a disposable UI test.</p><div id="aiTaskPlan"></div><div class="ai-messages" id="aiMessages"></div><form class="ai-composer"><div class="ai-compose-toolbar"><button type="button" class="ai-attach">+</button><span class="ai-model-badge">test-provider · test-model</span></div><textarea>Test composer</textarea><div class="ai-send-actions"><button type="button">Send</button></div></form></div></div>'''
mobile_js='''
const shell=document.querySelector('.ai-chat-shell');const btn=document.querySelector('[data-action="ai-fullscreen"]');
document.querySelector('#aiTaskPlan').innerHTML=aiTaskPlanMarkup(Array.from({length:5},(_,i)=>({title:'Task '+i,status:i===0?'completed':'pending'})));
document.querySelector('#aiMessages').innerHTML='<div class="ai-row is-assistant"><div class="ai-bubble"><details class="ai-tool-call" open><summary class="ai-tool-call-header">Tool completed</summary><div class="ai-tool-call-result">'+('long-output '.repeat(120))+'</div></details></div></div>'.repeat(10);
btn.click();const rect=shell.getBoundingClientRect(),composer=shell.querySelector('.ai-composer').getBoundingClientRect();
const expanded={topLayer:shell.matches(':popover-open'),width:Math.round(rect.width),height:Math.round(rect.height),composerVisible:composer.top>=-1&&composer.bottom<=innerHeight+1,horizontalFit:shell.scrollWidth<=shell.clientWidth+1};
btn.click();window.result={viewport:[innerWidth,innerHeight],expanded,minimized:!shell.classList.contains('ai-expanded')&&!shell.matches(':popover-open')};
'''
mobile_html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style>'+mobile_markup+'<script>'+function('escapeHtml')+'\n'+function('aiTaskPlanMarkup')+'\n'+viewport_fn+'\n'+toggle+'\n'+mobile_js+'</script>'
parent='''<!doctype html><meta charset="utf-8"><pre id="result"></pre><script>
const html=REPLACE_HTML;const sizes=[[360,740],[390,844],[430,932]];const results=[];
for(const [width,height] of sizes){const frame=document.createElement('iframe');frame.style.cssText=`width:${width}px;height:${height}px;border:0`;frame.onload=()=>{results.push(frame.contentWindow.result);if(results.length===sizes.length)document.querySelector('#result').textContent=JSON.stringify(results);};frame.srcdoc=html;document.body.append(frame);}
</script>'''.replace('REPLACE_HTML',json.dumps(mobile_html).replace('</script>','<\\/script>'))
with tempfile.TemporaryDirectory(prefix='nexus-mobile-') as tmp:
    f=Path(tmp)/'index.html';f.write_text(parent)
    completed=subprocess.run([browser,'--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--window-size=1280,1000','--dump-dom',f.as_uri()],capture_output=True,text=True,timeout=50,check=True)
    match=re.search(r'<pre id="result">(.*?)</pre>',completed.stdout,re.S);assert match and match.group(1),'Mobile browser did not report results'
    data=json.loads(unescape(match.group(1)));print(json.dumps(data,indent=2))
    assert len(data)==3 and all(x and x['expanded']['topLayer'] and x['expanded']['composerVisible'] and x['expanded']['horizontalFit'] and x['minimized'] for x in data),'Mobile layout check failed'
# Verify the real virtual renderer keeps only visible rows in the DOM.
virtual_functions='\n'.join(function(n) for n in ('consoleVisibleRange','drawConsoleWindow','renderConsoleLines','consoleLogLevel'))
virtual_js='''
const elements={consoleBox:document.querySelector('#console')};
const CONSOLE_ROW_HEIGHT=24;
let consoleWindow={serverId:'',lines:[],start:-1,end:-1,signature:''};
let consoleStickToBottom=false,consolePause=false,query='';
const consoleQuery=()=>query,formatConsoleLine=line=>String(line);
const rows=Array.from({length:600},(_,i)=>'INFO message '+i);
renderConsoleLines(rows,{id:1});const box=elements.consoleBox;
const first=box.querySelectorAll('.console-log-row').length;
box.scrollTop=24*300;drawConsoleWindow();
const middle=box.querySelector('.console-log-row').textContent;
const count=box.querySelectorAll('.console-log-row').length;
consoleStickToBottom=true;renderConsoleLines([...rows.slice(1),'ERROR newest'],{id:1});
const newest=box.querySelector('.console-log-row:last-of-type')?.textContent||'';
const bottom=box.scrollHeight-box.clientHeight-box.scrollTop;
query='newest';renderConsoleLines([...rows.slice(1),'ERROR newest'],{id:1});
const result={first,middle,count,bottom,filtered:box.querySelectorAll('.console-log-row').length,filteredText:box.textContent};
document.querySelector('#result').textContent=JSON.stringify(result);
'''
html='<!doctype html><style>'+css+'</style><div id="console" class="console-box" style="height:360px"></div><pre id="result"></pre><script>'+virtual_functions+'\n'+virtual_js+'</script>'
with tempfile.TemporaryDirectory(prefix='nexus-console-') as tmp:
    f=Path(tmp)/'index.html';f.write_text(html)
    completed=subprocess.run([browser,'--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--window-size=1280,900','--dump-dom',f.as_uri()],capture_output=True,text=True,timeout=45,check=True)
    match=re.search(r'<pre id="result">(.*?)</pre>',completed.stdout,re.S);assert match and match.group(1)
    data=json.loads(unescape(match.group(1)));print(json.dumps(data,indent=2))
    assert data['first']<45 and data['count']<45 and '292' in data['middle'] and abs(data['bottom'])<2 and data['filtered']==1 and 'ERROR newest' in data['filteredText']

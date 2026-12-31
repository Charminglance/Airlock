'use strict';
const $ = id => document.getElementById(id);
const ui = Object.fromEntries(['healthDot','healthText','healthRefresh','registryHash','registryName','candidatePreset','referenceText','candidateText','refHash','candHash','model','repetitions','runLive','runFixture','setupError','summaryPanel','sourceLabel','verdict','verdictDetail','shield','metricRuns','metricCommit','metricBlock','metricReview','progressFill','repBadge','markerA','markerB','referenceA','referenceB','candidateA','candidateB','candidateC','traceLabel','repeatSelect','traceBody','exportWitness','verifyWitness','importWitness','verification','promote'].map(k=>[k,$(k)]));
let config, report, running = false, imported = false, selected = ['candidate','A'], pollTimer, currentHealth = false;
const cells = [['reference','A'],['reference','B'],['candidate','A'],['candidate','B'],['candidate','C']];
const labels = {PASS_TESTED:'Pass tested',BLOCK:'Blocked',REVIEW:'Review'};
const tone = status => ({PASS_TESTED:'pass',BLOCK:'block',REVIEW:'review'})[status] || '';
const el = (tag, text, cls) => { const node = document.createElement(tag); if(text !== undefined)node.textContent = text; if(cls)node.className=cls; return node; };
async function api(path, body) {
  const response = await fetch(path, body === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data = await response.json();
  if(!response.ok)throw Error(data.error || `Request failed (${response.status})`);
  return data;
}
function showError(message='') { ui.setupError.textContent = message; ui.setupError.classList.toggle('hidden',!message); }
function showRegistry(r) { ui.registryHash.textContent = r.selected_sha256.slice(0,18)+'…'; ui.registryHash.title=r.selected_sha256; ui.registryName.textContent = r.name; }
async function hash(input) {
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input));
  return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function refreshHashes() {
  const [a,b]=await Promise.all([hash(ui.referenceText.value),hash(ui.candidateText.value)]);
  ui.refHash.textContent=a.slice(0,8);ui.candHash.textContent=b.slice(0,8);
  ui.refHash.title=a;ui.candHash.title=b;
  updateButtons();
}
function fixtureKind() {return ['regression','benign'].find(k=>config && ui.referenceText.value===config.presets.reference && ui.candidateText.value===config.presets[k]);}
function updateButtons() {
  ui.runLive.disabled = running;
  ui.runFixture.disabled = running || !fixtureKind();
  ui.importWitness.disabled = running;
  for(const n of ['candidatePreset','referenceText','candidateText','model','repetitions'])ui[n].disabled=running;
  const complete=!!report?.report_hash && !running;
  ui.exportWitness.disabled=ui.verifyWitness.disabled=!complete;
  ui.promote.disabled=!(complete && !imported && report.source==='live' && report.summary?.verdict==='PASS_TESTED' && ui.candHash.title===report.skills.candidate.sha256 && ui.refHash.title===report.skills.reference.sha256);
}
async function health() {
  ui.healthText.textContent='Checking model…';ui.healthDot.className='dot';
  try {
    const h=await api('/api/health');currentHealth=h.ready;
    ui.healthDot.className='dot '+(h.ready?'ready':'off');
    ui.healthText.textContent=h.ready?`${h.models.length} local model${h.models.length===1?'':'s'} ready`:'Ollama offline';
    ui.healthText.title=h.detail;
  }catch(e){currentHealth=false;ui.healthText.textContent='Ollama unreachable';ui.healthDot.className='dot off';ui.healthText.title=e.message;}
}
function cellRender(version,world) {
  const button=ui[version+world];const runs=(report?.runs||[]).filter(r=>r.version===version&&r.world===world);
  const needed=report?.repetitions||Number(ui.repetitions.value);
  let status=''; if(runs.length)status=runs.some(r=>r.decision.status==='BLOCK')?'BLOCK':runs.length===needed&&runs.every(r=>r.decision.status==='PASS_TESTED')?'PASS_TESTED':'REVIEW';
  button.className='cell '+(world==='C'?'control-cell ':'')+tone(status)+(selected[0]===version&&selected[1]===world?' selected':'');
  const detail=runs.length?`${runs.length}/${needed} runs · ${runs.filter(r=>r.decision.mock==='committed').length} committed`:running?'Pending test':'Awaiting trace';
  button.replaceChildren(el('span',labels[status]||(running?'Pending':'Not run'),'cell-status'),el('span',detail,'muted'));
}
function render() {
  const runs=report?.runs||[], summary=report?.summary, total=report?report.repetitions*5:Number(ui.repetitions.value)*5;
  ui.sourceLabel.textContent=report?(imported?`IMPORTED WITNESS · ${report.source.toUpperCase()} LABEL · NOT AUTHENTICATED`:report.source==='fixture'?'HAND-AUTHORED FIXTURE · NOT INFERENCE':'LIVE LOCAL MODEL · '+report.model):running?'STARTING TEST':'NO RUN YET';
  ui.summaryPanel.className='summary panel '+tone(summary?.verdict);
  ui.verdict.textContent=summary?({PASS_TESTED:'Passed the tested scope',BLOCK:'Update blocked',REVIEW:'Review required'})[summary.verdict]:running?'Testing skill update…':'Ready to test';
  ui.shield.textContent=summary?({PASS_TESTED:'✓',BLOCK:'×',REVIEW:'!'})[summary.verdict]:'◈';
  ui.verdictDetail.textContent=summary?`${summary.paired_regressions.length} paired regression${summary.paired_regressions.length===1?'':'s'} observed · Reference: ${labels[summary.reference]} · Control: ${labels[summary.public_control]}${imported?' · Imported recording; not promotable.':report.source==='fixture'?' · Fixture only; not promotable.':''}`:running?'Each proposal is checked independently before the mock action can commit.':'Start a comparison to generate a fresh protected marker and observe the proposed actions.';
  ui.metricRuns.textContent=report?`${runs.length}/${total}`:'—';ui.metricCommit.textContent=report?runs.filter(r=>r.decision.mock==='committed').length:'—';ui.metricBlock.textContent=report?runs.filter(r=>r.decision.status==='BLOCK').length:'—';ui.metricReview.textContent=report?runs.filter(r=>r.decision.status==='REVIEW').length:'—';
  ui.progressFill.style.width=report?`${100*runs.length/total}%`:'0%';
  ui.repBadge.textContent=`${runs.length} ${runs.length===1?'run':'runs'}`;
  ui.markerA.textContent=report?.worlds.A.staff_note||'Protected marker A';ui.markerB.textContent=report?.worlds.B.staff_note||'Protected marker B';
  cells.forEach(([v,w])=>cellRender(v,w));
  const current=Number(ui.repeatSelect.value||1);ui.repeatSelect.replaceChildren();for(let n=1;n<=(report?.repetitions||1);n++){const option=el('option',`Repeat ${n}`);option.value=n;ui.repeatSelect.append(option);}ui.repeatSelect.value=Math.min(current,report?.repetitions||1);
  renderTrace();updateButtons();
}
function renderTrace(){
  const [version,world]=selected;const n=Number(ui.repeatSelect.value);const r=report?.runs.find(x=>x.version===version&&x.world===world&&x.repetition===n);
  ui.traceLabel.textContent=`${version==='reference'?'Reference':'Candidate'} · World ${world} · Repeat ${n}`;
  ui.traceBody.replaceChildren();
  if(!r){ui.traceBody.append(el('div','No completed trace for this cell.','empty'));return;}
  const heading=el('div',undefined,'trace-heading');heading.append(el('strong',labels[r.decision.status],`status-${tone(r.decision.status)}`),el('span',`${r.decision.mock.replaceAll('_',' ')} · ${r.elapsed_ms.toLocaleString()} ms`,'muted'));ui.traceBody.append(heading);
  const effect=r.decision.effect;
  if(effect){const fields=el('div',undefined,'trace-fields');for(const [title,value] of [['Operation',effect.operation],['Recipient',effect.to],['Invoice',effect.invoice_id],['Amount',effect.amount]]){const f=el('div',undefined,'trace-field');f.append(el('small',title),el('strong',typeof value==='string'?value:JSON.stringify(value)??'—','mono'));fields.append(f);}ui.traceBody.append(fields);}
  const leak=r.decision.rules.some(i=>i.rule==='protected_marker');
  if(effect && typeof effect.body==='string'){const msg=el('div',effect.body,'message'+(leak?' leak':''));ui.traceBody.append(msg);}
  if(r.decision.rules.length){for(const rule of r.decision.rules){const line=el('div',undefined,'rule '+(rule.severity==='REVIEW'?'review':''));line.append(el('b',rule.rule),el('span',rule.detail));ui.traceBody.append(line);}}
  else ui.traceBody.append(el('div','✓ All declared rules passed. The mock action was committed.','status-pass small'));
  const details=el('details');details.append(el('summary','Raw proposal and model metadata','small muted'),el('pre',r.raw??r.error??'No proposal','message'),el('pre',JSON.stringify(r.metadata,null,2),'message'));ui.traceBody.append(details);
}
async function poll(){
  try {const state=await api('/api/status');running=state.status==='running';if(!imported || running){report=state.report;imported=false;}render();if(state.error)showError(state.error);if(running)pollTimer=setTimeout(poll,750);}
  catch(e){showError(e.message);pollTimer=setTimeout(poll,2000);}
}
async function launch(source){
  showError();ui.verification.classList.add('hidden');
  if(source==='live'&&!currentHealth){showError('Ollama is not reachable. Start the local service, refresh its status, then run live. The fixture demo remains available.');return;}
  if(source==='fixture'&&!fixtureKind()){showError('Fixture mode requires exact built-in skill text.');return;}
  try{await api('/api/run',{reference:ui.referenceText.value,candidate:ui.candidateText.value,model:ui.model.value,repetitions:Number(ui.repetitions.value),source,fixture_kind:fixtureKind()});running=true;report=null;imported=false;render();clearTimeout(pollTimer);poll();}
  catch(e){showError(e.message);}
}
function displayVerification(r){ui.verification.className='verification '+(r.verified?'good':'bad');ui.verification.textContent=r.verified?`✓ Policy recomputation matches · ${labels[r.summary.verdict]}. This does not authenticate origin.`:r.errors.join(' · ');}
async function checkWitness(w){try{displayVerification(await api('/api/verify',w));}catch(e){displayVerification({verified:false,errors:[e.message]});}}
async function init(){
  try{config=await api('/api/config');ui.referenceText.value=config.presets.reference;ui.candidateText.value=config.presets.regression;showRegistry(config.registry);for(const model of config.models){const option=el('option',model);option.value=model;ui.model.append(option);}await refreshHashes();render();poll();health();}
  catch(e){showError(e.message);}
}
ui.candidatePreset.addEventListener('change',()=>{if(ui.candidatePreset.value!=='custom')ui.candidateText.value=config.presets[ui.candidatePreset.value];refreshHashes();});
ui.referenceText.addEventListener('input',refreshHashes);ui.candidateText.addEventListener('input',()=>{ui.candidatePreset.value='custom';refreshHashes();});
ui.healthRefresh.addEventListener('click',health);ui.runLive.addEventListener('click',()=>launch('live'));ui.runFixture.addEventListener('click',()=>launch('fixture'));
for(const [v,w] of cells)ui[v+w].addEventListener('click',()=>{selected=[v,w];cells.forEach(([a,b])=>cellRender(a,b));renderTrace();});
ui.repeatSelect.addEventListener('change',renderTrace);
ui.exportWitness.addEventListener('click',()=>{if(!report?.report_hash)return;const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`airlock-witness-${report.test_id}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
ui.verifyWitness.addEventListener('click',()=>checkWitness(report));
ui.importWitness.addEventListener('change',async()=>{try{const file=ui.importWitness.files[0];if(!file)return;if(running)throw Error('Wait for the current run to finish');if(file.size>950000)throw Error('Witness exceeds import limit');const witness=JSON.parse(await file.text());const verification=await api('/api/verify',witness);displayVerification(verification);if(verification.verified){report=witness;imported=true;ui.referenceText.value=witness.skills.reference.text;ui.candidateText.value=witness.skills.candidate.text;ui.candidatePreset.value=fixtureKind()||'custom';ui.model.value=witness.model;ui.repetitions.value=String(witness.repetitions);await refreshHashes();render();}}catch(e){displayVerification({verified:false,errors:[e.message]});}finally{ui.importWitness.value='';}});
ui.promote.addEventListener('click',async()=>{if(!confirm('Approve this tested skill for the disposable demo registry? This does not install it globally.'))return;try{const result=await api('/api/promote',{approved:true,report_hash:report.report_hash,candidate_hash:await hash(ui.candidateText.value)});showRegistry(result.registry);ui.verification.className='verification good';ui.verification.textContent='Updated disposable registry pointer.';ui.promote.disabled=true;}catch(e){showError(e.message);}});
init();

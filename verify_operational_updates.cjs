const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),ts=require('typescript');
(async()=>{
 const root=path.resolve(process.argv[2]||'.');
 const data=n=>JSON.parse(fs.readFileSync(path.join(root,'src/assets/data',n+'.json'),'utf8'));
 function load(file){const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,experimentalDecorators:true}}).outputText;new Function('require','module','exports',code)(n=>n==='@angular/core'?{Injectable:()=>x=>x,Component:()=>x=>x,HostListener:()=>()=>{}}:{},m,m.exports);return m.exports;}
 const {AppComponent}=load('src/app/app.component.ts'),{SlaService}=load('src/app/services/sla.service.ts');
 const app=new AppComponent({},new SlaService(),{},{});
 app.config=data('config');app.servicos=data('servicos');app.supervisores=data('supervisores');app.colaboradores=data('colaboradores');app.slaProgramado=data('sla_malha_programada');app.slaManual=data('sla_malha_manual');app.cias={};
 for(const u of app.config.unidades)for(const file of u.arquivos)app.cias[file]=data(file.replace('.json',''));
 const routes=data('latam_rotas').rotas,keys=app.slaProgramado.chaves;
 const before=JSON.stringify({keys,routes});require(path.join(root,'apply_operational_updates.cjs')).applyOperationalUpdates(keys,routes);assert.equal(JSON.stringify({keys,routes}),before,'Atualização deve ser idempotente');
 for(const base of ['BEL','FLN','FOR','NVT','VIX'])for(const classification of base==='FOR'?['LATAM CARGO','TECA']:['LATAM CARGO']){
  app.selCiaId='latam';app.onCiaChange();app.selBaseVal=base;app.onBaseChange();app.inputBaseDestVal='GRU';app.onInputBaseDest();app.selClassifVal=classification;app.onClassifChange();app.inputNumberVal='1234';app.inputDataVal='2026-12-03';app.inputHoraVal='10:00';
  const expected=classification==='TECA'?'Inspeção Cargas':'Controle de Acesso Rampa 1';
  assert.deepEqual(app.availableServices.map(s=>s.label),[expected],base+'/'+classification);
  app.addServicoItem(expected,app.colaboradores[0]);const selected=app.selectedServices[0];
  assert.equal(selected.slaUpload,-240);assert.equal(selected.slaContratual,240);assert.equal(selected.manualInput,false);assert.equal(app.isAddRowValid,true,app.addRowHint);
  // TECA segue o supervisor e o setor da rota LATAM CARGO de FOR (vínculo de referência do ajuste).
  if(classification==='TECA'){const reference=routes.find(r=>r.base_atend==='FOR'&&r.classificacao==='LATAM CARGO');assert.ok(reference.responsavel);assert.equal(app.selSupervisorName,reference.responsavel);assert.equal(app.autoSetorText,reference.setor||app.supervisores.find(s=>s.responsavel===app.selSupervisorName).unidades.find(u=>u.unidade===app.currentCiaData.unidade).setor);}
 }
 // Other asterisk rules remain manual and inactive GIG/GOL MELI stays unavailable.
 const manual=Object.entries(keys).filter(([,rule])=>rule.manual_input);assert.equal(manual.length,19);
 assert.equal(data('gol_rotas').rotas.some(r=>r.base_atend==='GIG'&&r.classificacao==='GOL MELI'),false);
 console.log('OK: seis escopos fixos -240/240, TECA com apenas Inspeção Cargas e supervisor vinculado; 19 SLAs manuais preservados; GIG/GOL MELI inativo; atualização idempotente.');
})().catch(e=>{console.error(e);process.exitCode=1;});

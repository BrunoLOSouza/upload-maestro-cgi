const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const [modelPath, slaPath = modelPath] = process.argv.slice(2);
if (!modelPath) throw new Error('Informe o modelo consolidado ou os arquivos de modelo e SLA.');
const model = XLSX.readFile(modelPath);
const sla = XLSX.readFile(slaPath);
const out = path.join(__dirname, 'src/assets/data');
const save = (name, value) => fs.writeFileSync(path.join(out, name), JSON.stringify(value, null, 2) + '\n');
const headers = XLSX.utils.sheet_to_json(model.Sheets['UPLOAD MAESTRO'], {header: 1})[0];
const contractualHeaders = XLSX.utils.sheet_to_json(model.Sheets['SLA contratual'], {header: 1})[0];
if (!contractualHeaders || contractualHeaders[0] !== 'SLA CONTRATUAL') throw new Error('Cabeçalho SLA contratual inválido.');
if (new Set(headers).size !== headers.length || (headers.length - 15) % 2) throw new Error('Colunas de upload inválidas.');
const slaCols = ['TÍTULO', ...contractualHeaders.slice(1)];
save('colunas.json', {fixed_cols: headers.slice(0, 15), upload_cols: headers, sla_cols: slaCols});
const services = [];
for (let i = 15; i < headers.length; i += 2) services.push({label: headers[i], responsible_column: headers[i + 1]});
const baseRows = XLSX.utils.sheet_to_json(model.Sheets.BASE, {header: 1});
const baseHeader = baseRows.findIndex(row => row.includes('Unidade de Gestão') && row.includes('Responsável') && row.includes('APACS'));
if (baseHeader < 0) throw new Error('Cabeçalho BASE não encontrado.');
const base = XLSX.utils.sheet_to_json(model.Sheets.BASE, {range: baseHeader});
const supervisors = new Map();
// Contrato encerrado, conforme orientação operacional.
const excludedUnits = new Set(['AZUL Linhas Aéreas - Varredura BR']);
const units = [...new Set(base.map(r => r['Unidade de Gestão']).filter(label => label && !excludedUnits.has(label)))];
for (const row of base) {
  const name = row['Responsável'];
  if (!name) continue;
  if (!supervisors.has(name)) supervisors.set(name, {responsavel: name, unidades: []});
  const entries = supervisors.get(name).unidades;
  const unidade = row['Unidade de Gestão'], setor = row['Setor Responsável'];
  if (unidade && setor && !entries.some(e => e.unidade === unidade && e.setor === setor)) entries.push({unidade, setor});
}
// Vínculo adicional autorizado: preservar a grafia existente na planilha.
const bruna = supervisors.get('Bruna Rafaelle Da Silva');
const latamLabel = units.find(label => label === 'LATAM Linhas Aéreas - Varredura BR');
const brunaLatamSector = base.map(row => row['Setor Responsável'])
  .find(setor => setor === 'Operacional COPA Virtual Brasília');
if (!bruna || !latamLabel || !brunaLatamSector) throw new Error('Cadastro de referência do vínculo Bruna/LATAM ausente.');
if (!bruna.unidades.some(link => link.unidade === latamLabel))
  bruna.unidades.push({unidade: latamLabel, setor: brunaLatamSector});
save('supervisores.json', [...supervisors.values()]);
save('colaboradores.json', [...new Set(base.map(r => r.APACS).filter(Boolean))]);
// Matching is internal only: output labels always come unchanged from BASE.
const matchKey = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
// A aba pode vir como "CONSULTA - SLA E POSTOS" ou "CONSULTA - SLA E POSTOS SERVIÇO".
const rulesSheet = sla.Sheets[sla.SheetNames.find(name => name.startsWith('CONSULTA - SLA E POSTOS')) || sla.SheetNames[0]];
const rules = XLSX.utils.sheet_to_json(rulesSheet);
const slaHeaders = XLSX.utils.sheet_to_json(rulesSheet, {header: 1})[0];
if (!slaHeaders.includes('SLA + ou -') || !slaHeaders.includes('Obs')) throw new Error('Aba de consulta SLA inválida.');
// Postos ficam entre "SLA + ou -" e "Obs"; colunas informativas anteriores (ex.: Telefone) não são lidas.
const slaServiceHeaders = slaHeaders.slice(slaHeaders.indexOf('SLA + ou -') + 1, slaHeaders.indexOf('Obs'));
// The consultation and upload tabs name this same post differently. Keep the
// exact upload spelling and use an explicit source-column mapping internally.
const sourceService = label => label === 'Inspeção Bagagens' ? 'Inspeção de Bagagem' : label;
// Retain TPS 3 for operational validation even when the supplied upload template
// has no corresponding columns. Export stays blocked until its headers are mapped.
if (slaServiceHeaders.includes('TPS 3') && !services.some(service => service.label === 'TPS 3'))
  services.push({label:'TPS 3'});
save('servicos.json', services);
const config = JSON.parse(fs.readFileSync(path.join(out, 'config.json')));
const fixedReference = XLSX.utils.sheet_to_json(model.Sheets['UPLOAD MAESTRO'])[0];
for (const [column, field] of Object.entries({EMPRESA:'EMPRESA',EXECUTOR:'EXECUTOR','CATEGORIA ':'CATEGORIA',PRIORIDADE:'PRIORIDADE',DISCIPLINA:'DISCIPLINA','GRUPO DE SERVIÇO':'GRUPO_SERVICO',SERVIÇO:'SERVICO'})) {
  if (!fixedReference?.[column]) throw new Error(`Valor fixo ausente: ${column}`);
  config.campos_fixos[field] = fixedReference[column];
}
const newUnits = [];
const chaves = {};
const pending = [];
const supervisorPending = [];
// Resolve shortened consultation names only when all name tokens identify one BASE entry.
const nameTokens = name => matchKey(name).split(' ').filter(token => !['DA','DE','DO','DAS','DOS'].includes(token));
// Substituições operacionais autorizadas pelo usuário; manter o nome de cadastro da BASE.
const supervisorOverrides = new Map([
  [matchKey('Bruna Silva'), 'Bruna Rafaelle Da Silva'],
  [matchKey('Brenda Coelho'), 'ANDRESSA DOS SANTOS BARBOSA'],
  [matchKey('Marcio Drumond'), 'Janderson Henrique de Santana'],
  [matchKey('Ana Ferreira'), 'Janderson Henrique de Santana']
]);
// A consulta informa o setor de cada linha (unidade/base). Usa-se sempre a grafia oficial
// da BASE; diferenças de acento, espaço, maiúsculas ou até 2 letras são aceitas se houver um único setor.
const baseSectors = [...new Set(base.map(row => row['Setor Responsável']).filter(Boolean))];
const compactKey = s => matchKey(s || '').replace(/ /g, '');
const editDistance = (a, b) => {
  const d = Array.from({length: a.length + 1}, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] === b[j-1] ? 0 : 1));
  return d[a.length][b.length];
};
function officialSector(value) {
  if (!value) return null;
  const exact = baseSectors.filter(s => s === value || compactKey(s) === compactKey(value));
  if (exact.length) return exact.find(s => s === value) || exact[0];
  const close = baseSectors.filter(s => editDistance(compactKey(s), compactKey(value)) <= 2);
  return close.length === 1 ? close[0] : null;
}
// Pessoa indicada na consulta que consta na BASE apenas como colaborador (APACS): mantém a grafia da BASE.
const collaboratorName = new Map(base.map(row => row.APACS).filter(Boolean).map(name => [matchKey(name), name]));
function supervisorFor(rule, label, sourceRow) {
  const sourceName = rule['Responsável'];
  const tokens = nameTokens(sourceName || '');
  const override = supervisorOverrides.get(matchKey(sourceName || ''));
  const candidates = override ? [...supervisors.values()].filter(s => s.responsavel === override) :
    [...supervisors.values()].filter(s => tokens.length > 0 && tokens.every(t => nameTokens(s.responsavel).includes(t)));
  let candidate = candidates.length === 1 ? candidates[0] : null;
  const setor = override ? null : officialSector(rule['Setor Responsavel']);
  if (!candidate && !override && setor && collaboratorName.has(matchKey(sourceName || ''))) {
    const name = collaboratorName.get(matchKey(sourceName));
    if (!supervisors.has(name)) supervisors.set(name, {responsavel: name, unidades: []});
    candidate = supervisors.get(name);
  }
  // Responsável sem vínculo com esta unidade na BASE: o setor informado na consulta cria o vínculo.
  if (candidate && setor && !candidate.unidades.some(u => u.unidade === label && u.setor))
    candidate.unidades.push({unidade: label, setor});
  const link = candidate?.unidades.find(u => u.unidade === label && u.setor);
  if (!link) supervisorPending.push({source_row:sourceRow, unidade:label, base:rule.Base,
    responsavel_origem:sourceName, candidato:candidate?.responsavel || null,
    motivo:candidate ? 'Responsável sem setor vinculado a esta unidade na BASE.' : 'Nome sem correspondência única na BASE.'});
  return {responsavel:link ? candidate.responsavel : null, responsavel_origem:sourceName,
    ...(link && setor ? {setor} : {})};
}
for (const label of units) {
  const previous = config.unidades.find(u => matchKey(u.label) === matchKey(label));
  const id = previous?.id || matchKey(label).split(' ')[0].toLowerCase();
  const filename = id + '_rotas.json';
  const routes = [];
  for (const rule of rules.filter(r => matchKey(r['Unidade de gestão / Cliente'] || '') === matchKey(label) && r.Ativo === 'SIM')) {
    const base = rule.Base, classification = rule.Atendimento;
    const sourceRow = rules.indexOf(rule) + 2;
    for (const service of slaServiceHeaders) {
      const value = rule[service];
      if (service === 'Obs' || value === '' || value == null || services.some(s => sourceService(s.label) === service)) continue;
      pending.push({source_row: sourceRow, label, base, classification, service, value,
        reason: 'Posto presente no SLA, mas sem coluna correspondente no modelo de upload.'});
    }
    if (!routes.some(r => r.base_atend === base && r.classificacao === classification))
      routes.push({base_atend: base, classificacao: classification, ...supervisorFor(rule, label, sourceRow)});
    for (const service of services) {
      const value = rule[sourceService(service.label)];
      if (value === undefined || value === null || value === '') continue;
      const markedManual = typeof value === 'string' && value.includes('*');
      const fixedTps3 = service.label === 'TPS 3' && matchKey(label) === 'GOL LINHAS AEREAS - VARREDURA BR' &&
        base === 'GRU' && classification === 'INTERNACIONAL';
      const manual_input = markedManual && !fixedTps3;
      if (!markedManual && typeof value !== 'number') { pending.push({label, base, classification, service: service.label, value}); continue; }
      const minutes = Math.round(Math.abs(Number(String(value).replace('*', ''))));
      if (!Number.isFinite(minutes) || minutes <= 0) throw new Error(`SLA inválido na linha ${sourceRow}: ${service.label}`);
      const key = [label.trim().toUpperCase(), base, '*', classification, service.label].join('|');
      if (chaves[key]) throw new Error(`SLA duplicado: ${key}`);
      chaves[key] = {
        sla_upload: rule['SLA + ou -'] === '+' ? minutes : -minutes,
          sla_contratual: minutes, manual_input, observation: rule.Obs || '', source_row: sourceRow,
          ...(fixedTps3 ? {available_before:'12:00',source_manual_input:markedManual} : {})
      };
    }
  }
  if (matchKey(label) === 'LATAM LINHAS AEREAS - VARREDURA BR')
    require('./apply_operational_updates.cjs').applyOperationalUpdates(chaves, routes);
  save(filename, {rotas: routes, destino_tipo: 'input'});
  newUnits.push({id, label, arquivos: [filename]});
}
config.unidades = newUnits;
// Regravado após a consulta, que pode acrescentar vínculos unidade/setor.
save('supervisores.json', [...supervisors.values()]);
save('config.json', config);
save('sla_malha_programada.json', {chaves});
save('import_pending.json', pending);
save('supervisores_pendentes.json', supervisorPending);
console.log(JSON.stringify({units: units.length, supervisors: supervisors.size, services: services.length, rules: Object.keys(chaves).length, manual: Object.values(chaves).filter(r=>r.manual_input).length, pending}));

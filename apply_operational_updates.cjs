// Operational changes confirmed by the user on 03/12/2026 in the SLA screenshots.
// Keep the original upload labels and all unrelated workbook rules unchanged.
const fs = require('fs');
const path = require('path');
const unit = 'LATAM LINHAS AÉREAS - VARREDURA BR';
function applyOperationalUpdates(chaves, routes) {
  const reference = routes.find(route => route.base_atend === 'FOR' && route.classificacao === 'LATAM CARGO');
  if (!reference?.responsavel) throw new Error('Vínculo LATAM/FOR ausente para TECA.');
  if (!routes.some(route => route.base_atend === 'FOR' && route.classificacao === 'TECA'))
    routes.push({...reference, classificacao: 'TECA'});
  for (const base of ['BEL', 'FLN', 'FOR', 'NVT', 'VIX']) {
    const key = [unit, base, '*', 'LATAM CARGO', 'Controle de Acesso Rampa 1'].join('|');
    if (!chaves[key]) throw new Error(`SLA de referência ausente: ${key}`);
    chaves[key] = {...chaves[key], sla_upload: -240, sla_contratual: 240,
      manual_input: false, source_manual_input: true};
  }
  chaves[[unit, 'FOR', '*', 'TECA', 'Inspeção Cargas'].join('|')] = {
    sla_upload: -240, sla_contratual: 240, manual_input: false,
    source_manual_input: true, observation: '',
    source_reference: 'Atualização operacional confirmada por imagem em 03/12/2026'
  };
}
module.exports = {applyOperationalUpdates};
if (require.main === module) {
  const dir = path.join(__dirname, 'src/assets/data');
  const sla = JSON.parse(fs.readFileSync(path.join(dir, 'sla_malha_programada.json'), 'utf8'));
  const routes = JSON.parse(fs.readFileSync(path.join(dir, 'latam_rotas.json'), 'utf8'));
  applyOperationalUpdates(sla.chaves, routes.rotas);
  for (const [name, value] of [['sla_malha_programada.json', sla], ['latam_rotas.json', routes]])
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2) + '\n');
  console.log('LATAM/FOR/TECA incluído; cinco LATAM CARGO e TECA fixados em -240/240.');
}

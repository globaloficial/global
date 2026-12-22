const Vinculo = require('../src/models/Vinculo');

async function executar() {
  await Vinculo.init();
  await Vinculo.createIndexes();
  const indices = await Vinculo.collection.indexes();
  for (const rede of ['discord', 'fluxer']) {
    const antigo = indices.find(i => i.name === rede + '.id_1' && i.unique && !i.sparse);
    if (antigo && indices.some(i => i.name === 'conta_' + rede && i.unique && i.sparse)) {
      await Vinculo.collection.dropIndex(antigo.name);
    }
  }
}

module.exports = { executar };

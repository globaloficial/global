const test = require('node:test');
const assert = require('node:assert/strict');
require('./harness/falsos');


test('prévia separa menção do texto do link e mantém a menção do autor', () => {
  const { conteudoWebhookDoDestino } = require('../src/plataformas/discord/adaptador');
  const r = conteudoWebhookDoDestino(
    { content: 'oi' },
    { canalId: 'c1', msgId: 'm1' },
    { guildId: 'g1' },
    '<@1474392489652519770> o teu (link) texto',
    { plataforma: 'discord', autorId: '55' },
    'Teka'
  );
  assert.match(r, /Respondendo a \[Discord\] <@55> : <@1474392489652519770> \[o teu \(link\) texto\]\(<https:\/\/discord\.com\/channels\/g1\/c1\/m1>\)\noi/);
});

test('apenas apelido no respondendo', () => {
  const { limparPrevia } = require('../src/services/chat/retransmissao');
  assert.equal(limparPrevia('veja https://a.com/x'), 'veja (link)');
});

test('desconecta global e ponte quando o canal é deletado', async () => {
  const Guild = require('../src/models/Guild');
  await Guild.updateOne({ guildId: 'gx' }, { guildId: 'gx', canalId: 'cdel', plataforma: 'fluxer' }, { upsert: true });
  const { desconectarCanalRemovido } = require('../src/services/canaisRemovidos');
  const n = await desconectarCanalRemovido('cdel');
  assert.equal(n, 1);
  const g = await Guild.findOne({ guildId: 'gx' }).lean();
  assert.equal(g.canalId, null);
});

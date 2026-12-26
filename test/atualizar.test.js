const test = require('node:test');
const assert = require('node:assert/strict');
require('./harness/falsos');
const { criarGerenciadorWebhooks } = require('../src/services/webhooks');
const { textoDoBotParaDiscord } = require('../src/util/conversao');

test('verificarWebhook tenta de novo mesmo depois de ter desistido do canal', async () => {
  let permitido = false;
  const gerenciador = criarGerenciadorWebhooks({
    montar: () => ({ delete: async () => {} }),
    buscarCanal: async () => ({
      createWebhook: async () => {
        if (!permitido) throw new Error('Missing Permissions');
        return { id: '1', token: 'tk' };
      }
    })
  });
  const destino = { guildId: 'g-atualizar', canalId: 'c-atualizar' };

  assert.equal(await gerenciador.obterWebhook(destino), null);
  assert.equal((await gerenciador.verificarWebhook(destino)).ok, false);

  permitido = true;
  assert.equal((await gerenciador.verificarWebhook(destino)).ok, true);
});

test('textos do bot no Discord usam os emojis personalizados do Discord', () => {
  const texto = textoDoBotParaDiscord('<:errorwarningfill:1563362758655746048> Não consegui');
  assert.equal(texto, '<:errorwarningfill:1571357860049195170> Não consegui');
});

test('prévia do reply mostra só o começo da mensagem, sem a linha do servidor', () => {
  const { limparPrevia, encurtarPrevia } = require('../src/services/chat/retransmissao');
  assert.equal(limparPrevia('<@123>\ndune manda algo ai\n-# Servidor do xMqR'), 'dune manda algo ai');
  assert.equal(encurtarPrevia('muito engraçado kkkk e continua com bastante texto depois'), 'muito engraçado kkkk e...');
  assert.equal(limparPrevia('entra aqui https://discord.gg/kFGGsbpV9 agora'), 'entra aqui (link) agora');
  assert.equal(limparPrevia('<https://discord.gg/abc>'), '(link)');
  assert.equal(encurtarPrevia('curta'), 'curta');
});

test('atualizar responde com emoji e uma linha de dica para cada resultado', async (t) => {
  const { dados } = require('./harness/falsos');
  const webhooks = require('../src/services/webhooks');
  const comando = require('../src/commands/conexao/atualizar');
  const resultados = [
    [{ ok: true }, 'checkboxcirclefill'],
    [{ ok: false, limite: true }, 'errorwarningfill'],
    [{ ok: false, motivo: 'Sem acesso\nao canal' }, 'closecirclefill']
  ];
  t.mock.method(webhooks, 'verificarWebhook', async ({ canalId }) => resultados[Number(canalId)][0]);
  const respostas = [];
  for (const [i, [, emoji]] of resultados.entries()) {
    const canalId = String(i);
    dados.get('Guild').push({ guildId: 'teste', canalId, modoEnvio: 'webhook' });
    const message = {
      guildId: 'teste', channel: { id: canalId }, author: { id: 'adm' },
      podeGerenciarCanais: async () => true,
      reply: async (texto) => respostas.push(texto)
    };
    await comando.execute(message);
    assert.ok(respostas.at(-1).startsWith(`<:${emoji}:`));
    await comando.execute(message);
    assert.ok(respostas.at(-1).startsWith('<:closecirclefill:'));
  }
  for (const resposta of respostas) assert.match(resposta, /^[^\n]+\n-# [^\n]+$/);
});

test('apenas desenvolvedores podem atualizar sem Gerenciar canais', async t => {
  const { DONO_ID, MUBI_ID } = require('../src/config');
  const { dados } = require('./harness/falsos');
  const webhooks = require('../src/services/webhooks');
  const comando = require('../src/commands/conexao/atualizar');
  const verificar = t.mock.method(webhooks, 'verificarWebhook', async () => ({ ok: true }));
  for (const id of ['999', DONO_ID, MUBI_ID]) {
    const canalId = 'canal-' + id;
    dados.get('Guild').push({ guildId: 'dev', canalId, modoEnvio: 'webhook' });
    const texto = [];
    await comando.execute({ plataforma: 'fluxer', author: { id }, channel: { id: canalId }, guildId: 'dev',
      podeGerenciarCanais: async () => false, reply: async r => texto.push(r) });
    assert.match(texto[0], id === '999' ? /Gerenciar canais/ : /configurado/);
  }
  assert.equal(verificar.mock.callCount(), 2);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness/falsos');
const { CANAL_REPORTS } = require('../src/config');
const report = require('../src/commands/geral/report');

test('report responde em duas linhas e preserva os detalhes para a equipe', async () => {
  const api = H.criarApi();
  H.instalarApi(api);
  const enviadas = [];
  api.cliente.channels.fetch = async (id) => id === CANAL_REPORTS
    ? { send: async (dados) => enviadas.push(dados) }
    : { messages: { fetch: async () => ({ content: 'Texto original' }) } };
  const respostas = [];
  const mensagem = { author: { id: 'u1' }, reply: async (texto) => respostas.push(texto) };
  await report.execute(mensagem);
  assert.match(respostas[0], /report/);
  H.dados.get('MensagemGlobal').push({ grupoId: 'm1', msgId: 'm1', autorId: 'u2', canalId: 'c1', guildId: 'g1' });
  const resposta = { ...mensagem, messageReference: { messageId: 'm1' } };
  await report.execute(resposta, ['Spam']);
  await report.execute(resposta, ['Spam']);
  assert.equal(enviadas.length, 1);
  const campos = enviadas[0].embeds[0].data.fields;
  assert.equal(campos.find((c) => c.name === 'Motivo').value, 'Spam');
  assert.equal(campos.find((c) => c.name === 'Mensagem').value, 'Texto original');
  assert.match(respostas[1], /Denúncia enviada/);
  assert.match(respostas[2], /Aguarde/);
  for (const texto of respostas) assert.match(texto, /^<:[^\n]+\n-# [^\n]+$/);
});

test('denúncias no Discord e no Stoat buscam a mensagem na plataforma de origem', async () => {
  const { registrarPlataforma } = require('../src/plataformas');
  const api = H.criarApi();
  H.instalarApi(api);
  const enviadas = [];
  api.cliente.channels.fetch = async () => ({ send: async (dados) => enviadas.push(dados) });
  for (const plataforma of ['discord', 'stoat']) {
    registrarPlataforma({
      nome: plataforma,
      nomeServidor: () => 'Servidor ' + plataforma,
      buscarMensagem: async (_, id) => ({ content: 'Mensagem ' + id })
    });
    const id = 'origem-' + plataforma;
    H.dados.get('MensagemGlobal').push({ plataforma, grupoId: id, msgId: id, autorId: 'u2', canalId: 'c1', guildId: 'g1' });
    await report.execute({
      plataforma, author: { id: 'usuario-' + plataforma }, messageReference: { messageId: id },
      reply: async (texto) => assert.match(texto, /Denúncia enviada/)
    });
    const campos = enviadas.at(-1).embeds[0].data.fields;
    assert.equal(campos.find((c) => c.name === 'Mensagem').value, 'Mensagem ' + id);
  }
});

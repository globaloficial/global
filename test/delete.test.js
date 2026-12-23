const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness/falsos');
H.instalarApi(H.criarApi());
H.instalarApiDiscord(H.criarApiDiscord());
const { DONO_ID, MUBI_ID } = require('../src/config');
const { registrarPlataforma } = require('../src/plataformas');
const comando = require('../src/commands/conexao/deletar');

function preparar() {
  const removidas = [];
  const respostas = [];
  const docs = ['fluxer', 'fluxer', 'discord', 'stoat'].map((plataforma, i) => ({
    plataforma, canalId: 'c' + i, grupoId: '100', msgId: String(100 + i), guildId: 'g' + i
  }));
  H.dados.set('MensagemGlobal', [...docs, { ...docs[1], grupoId: '200', msgId: '201' }]);
  for (const nome of ['fluxer', 'discord', 'stoat']) {
    registrarPlataforma({ nome, async apagarCopia(c) { removidas.push(c.msgId); return 'apagada'; } });
  }
  const executar = (autor, ref, canal, plataforma = 'fluxer') => comando.execute({
    ...H.mensagemDe({ guildIdx: canal, autor, respondendo: ref }), plataforma, reply: texto => respostas.push(texto)
  });
  return { removidas, respostas, executar };
}

test('delete exige um dos dois IDs do Fluxer e uma resposta no mesmo canal', async () => {
  const { removidas, executar, respostas } = preparar();
  await executar('outro', '101', 1);
  await executar(DONO_ID, '101', 1, 'discord');
  await executar(MUBI_ID, '101', 1, 'stoat');
  assert.equal(respostas.length, 0);
  await executar(DONO_ID, null, 1);
  await executar(MUBI_ID, '100', 1);
  await executar(DONO_ID, '102', 2);
  assert.equal(respostas.length, 3);
  assert.deepEqual(removidas, []);
});

test('delete aceita original e cópia e preserva a origem e os outros grupos', async () => {
  for (const [autor, ref, canal] of [[DONO_ID, '100', 0], [MUBI_ID, '101', 1]]) {
    const { removidas, executar } = preparar();
    await executar(autor, ref, canal);
    assert.deepEqual(removidas.sort(), ['101', '102', '103']);
    assert.deepEqual(H.dados.get('MensagemGlobal').map(m => m.msgId), ['100', '201']);
  }
});

test('delete mantém o vínculo de uma cópia sem permissão para nova tentativa', async () => {
  const { executar, respostas } = preparar();
  registrarPlataforma({ nome: 'discord', async apagarCopia() { throw Object.assign(new Error('Sem acesso'), { status: 403 }); } });
  await executar(DONO_ID, '101', 1);
  assert.match(respostas[0], /pendentes: 1/);
  assert.deepEqual(H.dados.get('MensagemGlobal').map(m => m.msgId), ['100', '102', '201']);
});

test('delete aguarda a gravação de todas as cópias em uma entrega em andamento', async () => {
  const { retransmitirMensagemGlobal } = require('../src/services/chat/retransmissao');
  H.popularDestinos(3);
  const apagadas = [];
  const original = H.mensagemDe({ guildIdx: 1, autor: DONO_ID });
  let responder;
  const entregue = new Promise(resolve => { responder = resolve; });
  let liberar;
  const espera = new Promise(resolve => { liberar = resolve; });
  registrarPlataforma({
    nome: 'fluxer',
    enfileirar: (_, tarefa) => tarefa(),
    criarPreparo: () => ({}),
    async entregar(destino) {
      if (destino.guildId === 'g3') await espera;
      else setImmediate(responder);
      return { ...destino, msgId: 'msg-' + destino.guildId };
    },
    async apagarCopia(c) { apagadas.push(c.msgId); return 'apagada'; }
  });
  const envio = retransmitirMensagemGlobal(original);
  await Promise.race([entregue, envio]);
  const exclusao = comando.execute({
    ...H.mensagemDe({ guildIdx: 2, autor: MUBI_ID, respondendo: 'msg-g2' }), reply: () => {}
  });
  liberar();
  await Promise.all([envio, exclusao]);
  assert.deepEqual(apagadas.sort(), ['msg-g2', 'msg-g3']);
});

test('deletar permite ao dono da ponte apagar as cópias nas três plataformas', async () => {
  assert.equal(comando.name, 'deletar');
  assert.ok(comando.aliases.includes('delete'));
  for (const canal of [0, 1, 2, 3]) {
    const { removidas, executar } = preparar();
    const docs = H.dados.get('MensagemGlobal');
    const { plataforma, msgId, guildId } = docs[canal];
    for (const doc of docs.slice(0, 4)) doc.ponteId = 'PONTE';
    H.dados.set('Ponte', [{ codigo: 'PONTE', donoId: 'criador', donoGuildId: guildId, participantes: docs.slice(0, 4) }]);
    await executar('membro', msgId, canal, plataforma);
    await executar('criador', '201', 1);
    await executar('criador', msgId, canal + 1, plataforma);
    assert.deepEqual(removidas, []);
    await executar('criador', msgId, canal, plataforma);
    assert.deepEqual(removidas.sort(), ['101', '102', '103']);
    assert.deepEqual(H.dados.get('MensagemGlobal').map(d => d.msgId), ['100', '201']);
  }
});

test('deletar recusa mensagem de outra ponte, canal desvinculado e conta de outra plataforma', async () => {
  const { removidas, executar } = preparar();
  const docs = H.dados.get('MensagemGlobal');
  const ponte = { codigo: 'NOVA', donoId: 'criador', donoGuildId: 'g2', participantes: [docs[1], docs[2]] };
  H.dados.set('Ponte', [ponte]);
  docs[2].ponteId = 'ANTIGA';
  await executar('criador', '102', 2, 'discord');
  docs[1].ponteId = 'NOVA';
  await executar('criador', '101', 1);
  docs[2].ponteId = 'NOVA';
  ponte.participantes = [docs[1], { ...docs[2], canalId: 'outro' }];
  await executar('criador', '102', 2, 'discord');
  assert.deepEqual(removidas, []);
});

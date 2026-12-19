const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./harness/falsos');

H.instalarApi(H.criarApi());

const Guild = require('../src/models/Guild');
const Painel = require('../src/models/Painel');
const comando = require('../src/commands/conexao/automod');
const { tratarReacaoPainel } = require('../src/services/paineis');
const { montarDados } = require('../src/services/painelAutomodImagem');
const { PREFIXO } = require('../src/config');

function canalFalso() {
  const enviadas = [];
  const canal = {
    id: 'c1',
    name: 'chat-global',
    guild: { members: { get: () => ({ permissions: { has: () => true } }) } },
    enviadas,
    send: async (conteudo) => {
      const mensagem = {
        id: `p${enviadas.length + 1}`,
        conteudo,
        reacoes: [],
        apagada: false,
        channel: canal,
        react: async (emoji) => { mensagem.reacoes.push(emoji); },
        delete: async () => { mensagem.apagada = true; }
      };
      enviadas.push(mensagem);
      return mensagem;
    }
  };
  return canal;
}

function mensagemDe(autorId, canal) {
  const respostas = [];
  return {
    respostas,
    plataforma: 'fluxer',
    guildId: 'g1',
    guild: { id: 'g1', name: 'Servidor Um' },
    channel: canal,
    author: { id: autorId },
    podeGerenciarCanais: async () => autorId === 'admin',
    reply: async (conteudo) => { respostas.push(conteudo); return { id: 'r1' }; }
  };
}

test('o aviso de denúncia fica fora das opções de filtro', () => {
  const dados = montarDados({}, { guildId: 'g1', servidor: { name: 'Servidor Um' } });
  assert.deepEqual(dados.itens.map((item) => item.icone), ['privado', 'link']);
  assert.ok(dados.aviso.includes(`${PREFIXO}report`));
});

test('o painel usa o ícone do servidor pelo método ou pelo identificador do Fluxer', () => {
  const servidor = { id: 'g1', name: 'Servidor Um' };
  const icone = (dados) => montarDados({}, { guildId: 'g1', servidor: { ...servidor, ...dados } }).servidor.iconeUrl;
  assert.equal(icone({ iconURL: () => 'https://example.org/icone.png' }), 'https://example.org/icone.png');
  assert.equal(icone({ icon: 'abc' }), 'https://fluxerusercontent.com/icons/g1/abc.png?size=128');
  assert.equal(icone({}), null);
});

test('sem Gerenciar canais não abre o painel de filtros em imagem', async () => {
  const canal = canalFalso();
  const intruso = mensagemDe('999', canal);
  await comando.execute(intruso);
  assert.match(intruso.respostas[0], /Gerenciar Canais/);
  assert.equal(canal.enviadas.length, 0);
  assert.equal(intruso.respostas.length, 1);
});

test('painel de filtros abre com as reações atuais e alterna palavrões e links', async () => {
  await Guild.updateOne({ guildId: 'g1' }, { $set: { guildId: 'g1', canalId: 'c1', plataforma: 'fluxer' } }, { upsert: true });

  const canal = canalFalso();
  await comando.execute(mensagemDe('admin', canal));

  assert.equal(canal.enviadas.length, 1);
  const painel = canal.enviadas[0];
  assert.equal(painel.conteudo.files[0].data.subarray(0, 4).toString('hex'), '89504e47');
  assert.deepEqual(painel.reacoes, ['chatprivatefill:1571009637010907136', 'linkm:1583498974118027267']);

  const reagir = (mensagem, id, userId = 'admin') => tratarReacaoPainel({ userId, emoji: { id }, message: mensagem, messageId: mensagem.id, channel: canal });

  assert.equal(await reagir(painel, '1571009637010907136', '999'), false);
  assert.equal(await reagir(painel, '1571009637010907136'), true);
  assert.equal((await Guild.findOne({ guildId: 'g1' })).filtrarPalavroes, true);
  assert.equal(painel.apagada, true);
  assert.equal(canal.enviadas[1].reacoes.length, 2);
  assert.ok(await Painel.findOne({ messageId: 'p2' }));

  assert.equal(await reagir(canal.enviadas[1], '1583498974118027267'), true);
  assert.equal((await Guild.findOne({ guildId: 'g1' })).filtrarLinks, true);
});

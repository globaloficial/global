const { nomeDoServidor } = require('../plataformas');
const { criarPainel, nomeDoCanal, urlDoIcone, guildDoPainel } = require('./painelImagem');
const { EMOJI } = require('../util/respostas');
const { PREFIXO } = require('../config');

const ROTULO_PLATAFORMA = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };

const OPCOES = [
  {
    chave: 'palavroes',
    emoji: EMOJI.privado,
    alteracao: (config) => ({ filtrarPalavroes: config.filtrarPalavroes !== true })
  },
  {
    chave: 'links',
    emoji: '<:linkm:1583498974118027267>',
    alteracao: (config) => ({ filtrarLinks: !config.filtrarLinks })
  }
];

function emojisDoPainel() {
  return OPCOES.map((opcao) => opcao.emoji);
}

function montarDados(config, { guildId, plataforma = 'fluxer', servidor = null, canal = null }) {
  const palavroes = config.filtrarPalavroes === true;
  const links = Boolean(config.filtrarLinks);
  const conectado = Boolean(config.canalId);
  const guild = guildDoPainel(guildId, servidor);

  return {
    servidor: {
      nome: (guild && guild.name) || nomeDoServidor(guildId, plataforma) || 'Servidor',
      plataforma: ROTULO_PLATAFORMA[plataforma] || plataforma,
      iconeUrl: urlDoIcone(guild)
    },
    titulo: 'Filtros',
    compacto: true,
    subtitulo: config.ponteId ? `Ponte ${config.ponteId}` : 'Conexão global',
    tiles: [
      { valor: palavroes ? 'Ativo' : 'Liberado', rotulo: 'Palavrões', tom: palavroes ? 'ok' : 'mudo' },
      { valor: links ? 'Ativo' : 'Liberado', rotulo: 'Links', tom: links ? 'ok' : 'mudo' },
      { valor: `${(palavroes ? 1 : 0) + (links ? 1 : 0)} / 2`, rotulo: 'Filtros ligados', tom: 'ok' },
      {
        valor: !conectado ? 'Desconectada' : config.pausado ? 'Pausada' : 'Ativa',
        rotulo: 'Conexão',
        tom: !conectado ? 'erro' : config.pausado ? 'aviso' : 'ok'
      }
    ],
    rotuloCanal: config.ponteId ? `Canal da ponte ${config.ponteId}` : 'Canal da conexão global',
    canal: nomeDoCanal(config, canal),
    itens: [
      { icone: 'privado', titulo: 'Filtro de palavrões', descricao: 'Bloqueia palavrões e linguagem inapropriada.', tipo: 'interruptor', ligado: palavroes },
      { icone: 'link', titulo: 'Filtro de links', descricao: 'Bloqueia links de outros servidores.', tipo: 'interruptor', ligado: links }
    ],
    aviso: `O filtro falhou? Responda à mensagem com ${PREFIXO}report.`,
    rodape: plataforma === 'discord' ? 'Use os botões para alterar.' : 'Reaja com os ícones para alterar.'
  };
}

const { abrir: abrirPainelAutomodImagem, alterar: tratarReacaoAutomodImagem } =
  criarPainel('automodimagem', 'filtros.png', OPCOES, montarDados);

module.exports = { abrirPainelAutomodImagem, tratarReacaoAutomodImagem, montarDados, emojisDoPainel };

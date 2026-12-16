const { ehDev, PREFIXO, MODO_ENVIO } = require('../../config');
const { SEM_PERMISSAO, erro, semConexao } = require('../../util/respostas');
const { idDoServidor } = require('../../util/ids');
const { lerConfig } = require('../../services/configAlvo');
const { nomeDoServidor } = require('../../plataformas');
const { gerarPainelConfig } = require('../../util/render/painelConfig');
const { resolverPonte } = require('../conexao/config');
const { log, errMsg } = require('../../util/logger');

const ROTULO_PLATAFORMA = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };

function infoVisivel(config) {
  return !(config.ocultarServidor && config.ocultarPerfil);
}

function estadoDoWebhook(config, webhook) {
  if (config.plataforma === 'stoat') return { valor: 'Não usado', tom: 'mudo' };
  if (!webhook) return { valor: 'Desligado', tom: 'mudo' };
  if (config.webhookId && config.webhookCanalId === config.canalId) return { valor: 'Ativo', tom: 'ok' };
  return { valor: 'Pendente', tom: 'aviso' };
}

function montarDados(message, config, plataforma) {
  const webhook = (config.modoEnvio || MODO_ENVIO) === 'webhook';
  const conectado = Boolean(config.canalId);
  const privada = Boolean(config.ponteId);
  const nomeCanal = message.channel && String(message.channel.id) === String(config.canalId) && message.channel.name
    ? `#${message.channel.name}`
    : conectado ? 'Canal conectado' : 'Não conectado';
  const nomeServidorAtual = (message.guild && message.guild.name) || nomeDoServidor(config.guildId, plataforma) || 'Servidor';
  const estado = estadoDoWebhook(config, webhook);
  const filtrosLigados = (config.filtrarPalavroes === true ? 1 : 0) + (config.filtrarLinks ? 1 : 0);

  const tiles = [
    {
      valor: !conectado ? 'Desconectada' : config.pausado ? 'Pausada' : 'Ativa',
      rotulo: privada ? `Ponte ${config.ponteId}` : 'Conexão global',
      tom: !conectado ? 'erro' : config.pausado ? 'aviso' : 'ok'
    },
    { valor: webhook ? 'Webhook' : 'Embed', rotulo: 'Modo de envio', tom: 'ok' },
    { valor: estado.valor, rotulo: 'Estado do webhook', tom: estado.tom }
  ];
  tiles.push(privada
    ? { valor: infoVisivel(config) ? 'Visível' : 'Oculta', rotulo: 'Info das mensagens', tom: 'ok' }
    : { valor: `${filtrosLigados} / 2`, rotulo: 'Filtros ligados', tom: 'ok' });

  const linhas = [];
  if (!privada) {
    linhas.push(
      { titulo: 'Filtro de palavrões', descricao: 'Filtra palavrões e linguagem inapropriada. Desativado por padrão.', ligado: config.filtrarPalavroes === true },
      { titulo: 'Filtro de links', descricao: 'Filtra links de outros servidores, incluindo Fluxer, Discord e Stoat.', ligado: Boolean(config.filtrarLinks) }
    );
  }
  linhas.push(
    {
      titulo: 'Ícone do servidor',
      descricao: webhook ? 'Indisponível no modo webhook, troque para embed.' : 'Aparece no rodapé das mensagens em embed.',
      ligado: !webhook && Boolean(config.mostrarIcone),
      desativado: webhook
    },
    { titulo: 'Informações de mensagens', descricao: 'Nome do servidor e link do perfil abaixo de cada mensagem enviada daqui.', ligado: infoVisivel(config) },
    { titulo: 'Info. dos outros servidores', descricao: 'Nome do servidor e perfil nas mensagens que chegam neste canal.', ligado: !config.ocultarInfoRecebida }
  );

  return {
    servidor: { nome: nomeServidorAtual, plataforma: ROTULO_PLATAFORMA[plataforma] || plataforma },
    titulo: 'Configurações',
    subtitulo: privada ? `O estado da ponte ${config.ponteId} neste servidor.` : 'O estado do Global neste servidor.',
    tiles,
    campos: {
      rotuloCanal: privada ? `Canal da ponte ${config.ponteId}` : 'Canal da conexão global',
      canal: nomeCanal,
      modo: webhook ? 'Webhook' : 'Embed'
    },
    linhas,
    rodape: privada
      ? `Altere com ${PREFIXO}config. Para sair da ponte use ${PREFIXO}ponte.`
      : `Altere com ${PREFIXO}config e ${PREFIXO}automod. Pause com ${PREFIXO}pausar ou saia com ${PREFIXO}desconectar.`
  };
}

module.exports = {
  name: 'configurarglobal',
  aliases: [],
  description: 'Teste do painel de configurações em imagem (somente desenvolvedor).',

  async execute(message) {
    if (!ehDev(message.author.id)) {
      await message.reply(SEM_PERMISSAO.dono);
      return;
    }

    const guildId = idDoServidor(message);
    if (!guildId) return;

    const alvo = await resolverPonte(message, guildId);
    if (alvo.ambigua) {
      await message.reply(erro('Este servidor tem mais de uma ponte', `Use \`${PREFIXO}configurarglobal\` dentro do canal da ponte que você quer ver.`));
      return;
    }
    if (alvo.semConexao) {
      await message.reply(semConexao(PREFIXO));
      return;
    }

    try {
      const plataforma = message.plataforma || 'fluxer';
      const config = { plataforma, ...(await lerConfig(guildId, alvo.ponteId)), guildId, ponteId: alvo.ponteId };
      const imagem = await gerarPainelConfig(montarDados(message, config, plataforma));
      await message.reply({ files: [{ name: 'configuracoes.png', data: imagem }] });
    } catch (e) {
      log.error('CONFIG', `Falha ao gerar o painel em imagem: ${errMsg(e)}`, e);
      await message.reply(erro('Não consegui gerar a imagem', 'Tente de novo daqui a pouco.'));
    }
  }
};

const { PREFIXO, MODO_ENVIO } = require('../../config');
const Guild = require('../../models/Guild');
const { idDoServidor } = require('../../util/ids');
const { log, descreverContexto } = require('../../util/logger');
const { temPermissaoConfig } = require('../../services/permissoes');
const { abrirPainel } = require('../../services/paineis');
const { lerConfig, gravarConfig } = require('../../services/configAlvo');
const { pontePorCanal, pontesDoServidor } = require('../../services/pontes');
const { erro, semConexao, SEM_PERMISSAO } = require('../../util/respostas');

const LIGADO = '<:togglefill:1562606683371339783>';
const DESLIGADO = '<:toggleline:1562606683371339782>';
const INFO = '<:information2fill:1562606683371339784>';

function modoDoServidor(config) {
  return config.modoEnvio || MODO_ENVIO;
}

function estadoDoWebhook(config, plataforma) {
  if (plataforma === 'stoat') return `${INFO} **Webhook** · o Stoat não usa webhook, o Global envia direto no canal`;
  if (modoDoServidor(config) !== 'webhook') return `${DESLIGADO} **Webhook** · desligado, as mensagens chegam em embed`;
  const ativo = !!config.webhookId && config.webhookCanalId === config.canalId;
  return ativo
    ? `${LIGADO} **Webhook** · ativo neste canal`
    : `${DESLIGADO} **Webhook** · ainda não criado\n-# Ele é criado na primeira mensagem. O Global precisa da permissão **Gerenciar Webhooks** no canal.`;
}

function montarStatus(config) {
  const conexao = config.canalId
    ? `${INFO} ${config.ponteId ? `Ponte ${config.ponteId}` : 'Conexão global'}: <#${config.canalId}>${config.pausado ? ' (pausada)' : ''}`
    : `${INFO} Este servidor não está conectado, use \`${PREFIXO}conectar\`.`;

  return [
    '# Configurações do Global',
    '',
    conexao,
    '',
    config.canalId ? `${INFO} Modo de envio: **${modoDoServidor(config)}**` : null,
    config.canalId ? estadoDoWebhook(config, config.plataforma) : null,
    config.canalId ? '' : null,
    config.ponteId ? null : `${config.filtrarPalavroes === true ? LIGADO : DESLIGADO} **Filtro de palavrões**`,
    config.ponteId ? null : `${config.filtrarLinks ? LIGADO : DESLIGADO} **Filtro de links**`,
    `${config.ocultarServidor ? DESLIGADO : LIGADO} **Nome do servidor** nas mensagens`,
    `${config.ocultarPerfil ? DESLIGADO : LIGADO} **Link do perfil** nas mensagens`,
    `${config.ocultarInfoRecebida ? DESLIGADO : LIGADO} **Info dos outros servidores** nas mensagens que chegam aqui`,
    `-# Use ${PREFIXO}config modo embed|webhook para trocar como as mensagens chegam aqui.`,
    `-# Use ${PREFIXO}config servidor mostrar|ocultar, ${PREFIXO}config perfil mostrar|ocultar e ${PREFIXO}config recebidas mostrar|ocultar.`,
    config.ponteId ? null : `-# Altere os filtros com \`${PREFIXO}automod\` e pause com \`${PREFIXO}pausar\`.`
  ].filter((linha) => linha !== null).join('\n');
}

async function resolverPonte(message, guildId) {
  const canalId = String((message.channel && message.channel.id) || message.channelId || '');
  const doCanal = canalId ? await pontePorCanal(canalId) : null;
  if (doCanal) return { ponteId: doCanal.codigo };

  if (await Guild.exists({ guildId: String(guildId), canalId: { $ne: null } })) return { ponteId: null };

  const doServidor = await pontesDoServidor(guildId);
  if (doServidor.length === 1) return { ponteId: doServidor[0].codigo };
  if (doServidor.length > 1) return { ambigua: true };
  return { ponteId: null, semConexao: true };
}

module.exports = {
  resolverPonte,
  name: 'config',
  aliases: ['configurar', 'configurações'],
  description: 'Mostra o estado da conexão global e do webhook.',

  async execute(message, args = []) {
    const guildId = idDoServidor(message);
    if (!guildId) return;

    const alvo = await resolverPonte(message, guildId);
    if (alvo.ambigua) {
      await message.reply(erro('Este servidor tem mais de uma ponte', `Use \`${PREFIXO}config\` dentro do canal da ponte que você quer configurar.`));
      return;
    }
    const { ponteId } = alvo;

    if (args.length === 0) {
      if (!(await temPermissaoConfig(message))) {
        log.warn('CONFIG', `Permissão negada para ${descreverContexto(message)}`);
        await message.reply(SEM_PERMISSAO.painel);
        return;
      }
      if (alvo.semConexao) {
        await message.reply(semConexao(PREFIXO));
        return;
      }
      const aberto = await abrirPainel(message, 'config', guildId, ponteId);
      if (!aberto) {
        await message.reply(erro(
          'Não consegui abrir o painel',
          'Confira se eu tenho as permissões de **Enviar mensagens**, **Anexar arquivos**, **Adicionar reações** e **Gerenciar mensagens** neste canal.'
        ));
      }
      return;
    }

    if ((args[0] || '').toLowerCase() === 'modo' && ['embed', 'webhook'].includes((args[1] || '').toLowerCase())) {
      if (!(await temPermissaoConfig(message))) {
        await message.reply('<:closecirclefill:1562606683371339786> Você precisa da permissão **Gerenciar Canais** (ou ser o desenvolvedor do Global) para usar este comando.');
        return;
      }
      const modo = args[1].toLowerCase();
      await gravarConfig(guildId, ponteId, { modoEnvio: modo });
      log.ok('CONFIG', `modo de envio = ${modo} | ${descreverContexto(message)}`);
      await message.reply(`<:checkboxcirclefill:1562606683371339777> As mensagens do Global agora chegam aqui em **${modo}**.${modo === 'webhook' ? '\n-# O Global precisa da permissão **Gerenciar Webhooks** neste canal.' : ''}`);
      return;
    }

    const campo = { servidor: 'ocultarServidor', perfil: 'ocultarPerfil', recebidas: 'ocultarInfoRecebida' }[(args[0] || '').toLowerCase()];
    const acao = (args[1] || '').toLowerCase();
    const ocultar = ['ocultar', 'esconder', 'off'].includes(acao) ? true : ['mostrar', 'exibir', 'on'].includes(acao) ? false : null;

    if (!(await temPermissaoConfig(message))) {
      log.warn('CONFIG', `Permissão negada para ${descreverContexto(message)}`);
      await message.reply('<:closecirclefill:1562606683371339786> Você precisa da permissão **Gerenciar Canais** (ou ser o desenvolvedor do Global) para usar este comando.');
      return;
    }

    if (campo && ocultar !== null) {
      await gravarConfig(guildId, ponteId, { [campo]: ocultar });
      log.ok('CONFIG', `${campo} = ${ocultar} | ${descreverContexto(message)}`);
      await message.reply(`<:checkboxcirclefill:1562606683371339777> ${{ ocultarServidor: 'Nome do servidor', ocultarPerfil: 'Link do perfil', ocultarInfoRecebida: 'Info dos outros servidores' }[campo]} ${ocultar ? 'oculto' : 'visível'} ${campo === 'ocultarInfoRecebida' ? 'nas mensagens que chegam aqui' : 'nas mensagens enviadas daqui'}.`);
      return;
    }

    await message.reply(montarStatus(await lerConfig(guildId, ponteId)));
  }
};

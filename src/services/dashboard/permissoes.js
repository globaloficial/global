const { PermissionFlags } = require('@fluxerjs/core');
const { PermissionFlagsBits } = require('discord.js');
const Guild = require('../../models/Guild');
const pontes = require('../pontes');
const dados = require('../../plataformas/stoat/dados');
const api = require('../../plataformas/stoat/api');
const { calcularPermissoes } = require('../../plataformas/stoat/compat');

const bitsStoat = {
  ViewChannel: 20,
  ReadMessageHistory: 21,
  SendMessages: 22,
  ManageMessages: 23,
  ManageWebhooks: 24,
  EmbedLinks: 26,
  AttachFiles: 27,
  Masquerade: 28,
  AddReactions: 29,
  Connect: 30,
  Speak: 31,
  Listen: 36
};

const recursos = [
  ['ViewChannel', 'Ver canais', 'Encontrar o canal do chat e das pontes.'],
  ['ReadMessageHistory', 'Ler histórico de mensagens', 'Consultar respostas e recuperar painéis.'],
  ['SendMessages', 'Enviar mensagens', 'Responder a comandos e enviar mensagens do chat.'],
  ['EmbedLinks', 'Inserir links', 'Exibir mensagens no modo embed.'],
  ['AttachFiles', 'Anexar arquivos', 'Enviar imagens, arquivos e painéis.'],
  ['AddReactions', 'Adicionar reações', 'Usar os controles por reação e as enquetes.'],
  ['ManageMessages', 'Gerenciar mensagens', 'Remover mensagens bloqueadas pelos filtros.'],
  ['ManageWebhooks', 'Gerenciar webhooks', 'Criar e manter os webhooks que identificam os autores.'],
  ['Masquerade', 'Usar máscaras', 'Mostrar o nome e a foto do autor no Stoat.', 'stoat'],
  ['UseExternalEmojis', 'Usar emojis externos', 'Mostrar emojis do Global nas respostas.', 'discord fluxer'],
  ['CreatePublicThreads', 'Criar tópicos públicos', 'Criar cópias de tópicos em outros servidores.', 'discord'],
  ['SendMessagesInThreads', 'Enviar mensagens em tópicos', 'Repassar conversas dentro dos tópicos.', 'discord'],
  ['ManageThreads', 'Gerenciar tópicos', 'Sincronizar alterações nos tópicos espelhados.', 'discord'],
  ['Connect', 'Conectar', 'Entrar em canais de voz.'],
  ['Speak', 'Falar', 'Transmitir voz e música nas calls.'],
  [
    'MoveMembers',
    'Mover membros',
    'Permitir que a equipe desconecte participantes da Call Global.',
    'discord fluxer'
  ],
  ['Listen', 'Ouvir', 'Receber o áudio dos participantes.', 'stoat']
];

async function consultarBot(plataforma, guild) {
  if (plataforma === 'stoat') {
    const id = dados.meuId();
    if (!id) return null;
    const [servidor, membro] = await Promise.all([
      api.obterServidorApi(guild.id),
      api.obterMembroApi(guild.id, id)
    ]);
    if (!servidor || !membro || servidor.default_permissions == null) return null;
    return async (canalId) => {
      const canal = canalId ? await api.obterCanalApi(canalId) : null;
      if (canalId && canal?.server !== guild.id) return null;
      const bits = servidor.owner === id ? ~0n : calcularPermissoes(servidor, membro, canal);
      return (chave) => (bitsStoat[chave] == null ? null : Boolean(bits & (1n << BigInt(bitsStoat[chave]))));
    };
  }
  const discord = plataforma === 'discord';
  const flags = discord ? PermissionFlagsBits : PermissionFlags;
  const membro = discord
    ? await guild.members.fetchMe({ force: true })
    : await guild.fetchMember(guild.client.user.id);
  return async (canalId) => {
    let permissoes = membro.permissions;
    if (canalId) {
      const canal = discord
        ? guild.channels.cache.get(canalId) || (await guild.channels.fetch(canalId))
        : guild.channels.get(canalId) || (await guild.client.channels.fetch(canalId));
      if (!canal || String(canal.guildId ?? canal.guild?.id) !== String(guild.id)) return null;
      permissoes = discord ? canal.permissionsFor(membro) : membro.permissionsIn(canal);
    }
    return (chave) =>
      permissoes && flags[chave] != null
        ? permissoes.has(flags.Administrator) || permissoes.has(flags[chave])
        : null;
  };
}

async function verificar(plataforma, guild) {
  const guildId = String(guild.id);
  const [config, lista, consulta] = await Promise.all([
    Guild.findOne({ guildId }).lean(),
    pontes.pontesDoServidor(guildId),
    consultarBot(plataforma, guild).catch(() => null)
  ]);
  const canais = new Set();
  if (config?.canalId) canais.add(config.canalId);
  for (const ponte of lista) {
    for (const p of ponte.participantes) if (p.guildId === guildId && p.canalId) canais.add(p.canalId);
  }
  const locais = await Promise.all(
    [null, ...canais].map(async (canalId) => {
      const tem = consulta ? await consulta(canalId).catch(() => null) : null;
      const itens = recursos
        .filter(
          ([id, , , redes]) =>
            (!redes || redes.split(' ').includes(plataforma)) &&
            (!canalId || !['Connect', 'Speak', 'Listen', 'MoveMembers'].includes(id))
        )
        .map(([id, nome, uso]) => ({ id, nome, uso, estado: tem ? tem(id) : null }));
      return { canalId, itens };
    })
  );
  return { locais };
}
module.exports = { verificar };

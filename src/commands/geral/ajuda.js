const { PREFIXO } = require('../../config');
const { gerarAjuda } = require('../../util/render/ajuda');

const LINK = '[Ver todos os comandos](<https://globalbot.site/comandos>)';

function comandos(plataforma) {
  const discord = plataforma === 'discord';
  const prefixo = discord ? '/' : PREFIXO;
  return [
    {
      titulo: 'No chat',
      itens: [
        [`${prefixo}perfil`, 'Veja seu perfil ou o de outra pessoa.'],
        [`${PREFIXO}verreacao`, 'Responda à mensagem para ver quem reagiu.'],
        [`${PREFIXO}enquete`, 'Crie uma votação entre comunidades.'],
        discord
          ? ['/botinfo', 'Confira as estatísticas do Global.']
          : [`${PREFIXO}report`, 'Responda à mensagem para denunciá-la.']
      ]
    },
    {
      titulo: 'No servidor',
      itens: [
        [`${prefixo}conectar`, 'Conecte este canal ao chat global.'],
        [`${prefixo}config`, 'Ajuste como as mensagens aparecem.'],
        [`${prefixo}automod`, 'Configure os filtros de links e palavrões.'],
        [discord ? '/ponte' : `${PREFIXO}pontes`, 'Crie ou gerencie pontes privadas.']
      ]
    }
  ];
}

module.exports = {
  name: 'ajuda',
  aliases: ['help', 'comandos'],
  description: 'Mostra os comandos básicos do Global.',

  async execute(message) {
    const grupos = comandos(message.plataforma);
    const guia = message.plataforma === 'discord' ? '/ponte ajuda' : `${PREFIXO}ponte ajuda`;
    const rodape = `-# ${LINK} · Guia de pontes em \`${guia}\``;
    try {
      const data = gerarAjuda(grupos);
      await message.reply({ content: rodape, files: [{ name: 'ajuda.png', data }] });
    } catch {
      const texto = grupos.map(({ titulo, itens }) => [
        `**${titulo}**`,
        ...itens.map(([nome, descricao]) => `\`${nome}\` — ${descricao}`)
      ].join('\n')).join('\n\n');
      await message.reply(`${texto}\n\n${rodape}`);
    }
  }
};

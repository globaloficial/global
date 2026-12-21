const { imagem } = require('../../services/imagens');
const { PREFIXO } = require('../../config');
const { gerarAjuda } = require('../../util/render/ajuda');
const { enviarDica } = require('../../util/respostas');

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
        [`${PREFIXO}report`, 'Responda à mensagem para denunciá-la.']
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

function painel(grupos) {
  return imagem('ajuda', grupos, Infinity, () => gerarAjuda(grupos));
}

module.exports = {
  preparar: (plataforma) => painel(comandos(plataforma)),
  name: 'ajuda',
  aliases: ['help', 'comandos'],
  description: 'Mostra os comandos básicos do Global.',

  async execute(message) {
    const grupos = comandos(message.plataforma);
    try {
      const data = await painel(grupos);
      await message.reply({ files: [{ name: 'ajuda.png', data }] });
    } catch {
      const texto = grupos.map(({ titulo, itens }) => [
        `**${titulo}**`,
        ...itens.map(([nome, descricao]) => `\`${nome}\` — ${descricao}`)
      ].join('\n')).join('\n\n');
      await message.reply(texto);
    }
    const voz = message.plataforma === 'stoat' ? '' : 'Salas de voz em `' + (message.plataforma === 'discord' ? '/' : PREFIXO) + 'call ajuda`. ';
    await enviarDica(message, voz + 'Veja os comandos no [site do Global](<https://globalbot.site/comandos>).');
  }
};

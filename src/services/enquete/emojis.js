const LETRAS = ['circuleum', 'circulob', 'circuloc', 'circulod', 'circuloe'];

const IDS_FLUXER = ['1577430327280795648', '1577430334692130817', '1577430354627670016', '1577430365851615232', '1577430772397125633'];
const IDS_DISCORD = ['1577462001335140475', '1577461999154106439', '1577461996843171870', '1577462008297554111', '1577462006187819008'];
const IDS_STOAT = ['01M8SY1TXKCJJJSKXWPFQJ5WA1', '01M8SY223B6P19HWBTER4YZ2BX', '01M8SY2AT972XNPMD3P79ZRTWY', '01M8SY2KWMAW31H90AHB839SKZ', '01M8SY2W39TX79G4RTW3JFGFGE'];

const IDS_POR_PLATAFORMA = { fluxer: IDS_FLUXER, discord: IDS_DISCORD, stoat: IDS_STOAT };

const IDS_USUARIOS = { fluxer: '1571280987730477058', discord: '1577559805701267586', stoat: '01M8TM3Y5VYJXK2890D4SEQWXB' };
const USUARIOS = '<:groupfill:1571280987730477058>';
const TITULO = '<:chat1fill:1569877160041132032>';
const CORACAO = '<:heart2fill:1562975992086007808>';
const BARRA = '<:reply_l:1573758153441419265><:reply_r:1573758251432935424>';

function emojiDaOpcao(indice) {
  return `<:${LETRAS[indice]}:${IDS_FLUXER[indice]}>`;
}

function reacaoDaOpcao(plataforma, indice) {
  return plataforma === 'stoat' ? `:${IDS_STOAT[indice]}:` : emojiDaOpcao(indice);
}

function indiceDoEmoji(plataforma, emoji) {
  const id = typeof emoji === 'string' ? emoji : emoji && emoji.id;
  if (!id) return -1;
  const lista = IDS_POR_PLATAFORMA[plataforma] || IDS_FLUXER;
  return lista.indexOf(String(id));
}

function reacaoDosUsuarios(plataforma) {
  return plataforma === 'stoat' ? `:${IDS_USUARIOS.stoat}:` : USUARIOS;
}

function ehUsuarios(plataforma, emoji) {
  const id = typeof emoji === 'string' ? emoji : emoji && emoji.id;
  return Boolean(id) && String(id) === (IDS_USUARIOS[plataforma] || IDS_USUARIOS.fluxer);
}

module.exports = {
  LETRAS,
  IDS_DISCORD,
  IDS_USUARIOS,
  USUARIOS,
  TITULO,
  CORACAO,
  BARRA,
  emojiDaOpcao,
  reacaoDaOpcao,
  reacaoDosUsuarios,
  indiceDoEmoji,
  ehUsuarios
};

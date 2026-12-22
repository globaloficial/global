const { createCanvas, loadImage } = require('@napi-rs/canvas');

const TAMANHO = 48;
const miniaturas = new WeakMap();

const IDS = {
  stopfill: '01MAF98NM6C66P3V5V7NAGEJGZ',
  volumeupfill: '01MAF99K2Q06FWFGHYJER4BFXD',
  playfill: '01MAF9ABM4GCHF3STZTMA6WBBJ',
  pausefill: '01MAF9AX9NQ3GNJDAKZEZJG8F4',
  music2fill: '01MAF9B827TR0ZJRYTATA2VEM9',
  arrowrightsfill: '01MAF9CPDZJBBF6B2AN36PC686',
  arrowleftsfill: '01MAF9DQX48GJRD2JVVGGBNGF8',
  communityfill: '01MA5ZDQJXFD7RRR6AHRBME5GZ',
  infocardfill1: '01MA5ZCPSPG28J5VNDNXVVEF12',
  linkm: '01MA5ZD6M8KE84D4K79G3206KZ',
  imagecirclefill1: '01MA5ZC6XCNXSSZPP1BN4Y6T2K',
  otobank: '01M82FN14P00B0GBW71WAYCKJM',
  contribuidor: '01M82FQNW18D3GDBRRA29DMJ0T',
  verificado: '01M82FV2PNDP90NKG5D2RZD5FQ',
  staff: '01M82FVAGMHG55HVBD164KSSBK',
  parceiro: '01M82FVKGV6F6H3QWF28YTRKKA',
  developer: '01M82FW4Q60SC3DXA3V3MBXVNH',
  conversador: '01M82FWEK192XKG3E7WHHK1FY9',
  reply_r: '01M82FWRMZH6X1MVGPPJJF6TKY',
  reply_l: '01M82FX179V6KCQ37EVQ3AJG1G',
  externallinkfill: '01M82G3VBY97T957VWED3MW7ZA',
  chatprivatefill: '01M82G37W4YR142QR9Z01SQY4X',
  windowfill: '01M82G2MK97FMA8RSB3BVB9BHX',
  discussfill: '01M82G185M6J0XP8J81CZ318D7',
  terminalwindowfill: '01M82G0X3SB0M1Y7BMCDFV4WRV',
  heart2fill: '01M82G07X7NGDDWEXS1RVP2X8A',
  pingpongfill: '01M82FZ7QXYJK7NG267152W11J',
  imagefill: '01M82FYRWRFQN6QM3HXMWT0909',
  chat1fill: '01M82FXFKNT1JHN6DBH5RXNMMC',
  editfill: '01M82G464X31TGVHNWS5YW2PZW',
  brushaifill: '01M82G4M5RT0252P26MT9HPPRY',
  earthline1: '01M82G4ZWMSZS4D8EK9827SWXQ',
  earthline: '01M82G4ZWMSZS4D8EK9827SWXQ',
  checkboxfill: '01M82GA5K40WHPH03BZPD9V185',
  toggleline: '01M82GAM8BAE9WFGC2MSH8SHE4',
  togglefill: '01M82GAZXB7Q37B48TTRJ1P3DM',
  information2fill: '01M82GBT86BHY5416M1ZA9YS9Q',
  errorwarningfill: '01M82GC9G9V1PCJ9XG59768028',
  checkboxcirclefill: '01M82GD5929PMVM83NJ9M9JSBZ',
  closecirclefill: '01M82GCPKH9VGR4CC45JP6CFCX',
  restartfill: '01M8FMAMJ2MDY49SS1PKZTEPCA',
  groupfill: '01M8TM3Y5VYJXK2890D4SEQWXB',
  circuleum: '01M8SY1TXKCJJJSKXWPFQJ5WA1',
  circulob: '01M8SY223B6P19HWBTER4YZ2BX',
  circuloc: '01M8SY2AT972XNPMD3P79ZRTWY',
  circulod: '01M8SY2KWMAW31H90AHB839SKZ',
  circuloe: '01M8SY2W39TX79G4RTW3JFGFGE'
};

const PADRAO = /<a?:([\w~]+):\d+>/g;

function emojiDoStoat(nome) {
  return IDS[nome] ? `:${IDS[nome]}:` : '';
}

function emojisParaStoat(texto) {
  return String(texto || '').replace(PADRAO, (_, nome) => emojiDoStoat(nome));
}

async function miniatura(dados) {
  const tipo = dados.toString('latin1', 0, 12);
  if (!tipo.startsWith('\x89PNG\r\n\x1a\n') && !/^(?:GIF8[79]a|RIFF[\s\S]{4}WEBP|\xff\xd8\xff)/.test(tipo)) {
    throw new Error('Formato de emoji inválido');
  }
  const imagem = await loadImage(dados);
  const escala = TAMANHO / Math.max(imagem.width, imagem.height);
  const largura = imagem.width * escala;
  const altura = imagem.height * escala;
  const tela = createCanvas(TAMANHO, TAMANHO);
  const ctx = tela.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(imagem, (TAMANHO - largura) / 2, (TAMANHO - altura) / 2, largura, altura);
  return tela.encode('png');
}

function imagemDoEmoji(arquivo) {
  if (!miniaturas.has(arquivo)) miniaturas.set(arquivo, miniatura(arquivo.data));
  return miniaturas.get(arquivo);
}

module.exports = { imagemDoEmoji, IDS, emojiDoStoat, emojisParaStoat };

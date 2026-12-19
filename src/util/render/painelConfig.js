const { fotos, imagem } = require('../../services/imagens');
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const LARGURA = 1280;
const ALTURA = 720;
const ESCALA = 1.25;
const MARGEM = 48;
const LARGURA_UTIL = LARGURA - MARGEM * 2;

const COR = {
  azul: '#0330ef',
  fundo: '#FFFFFF',
  fundo2: '#f6f6f4',
  tinta: '#121315',
  mudo: '#5b5d62',
  apagado: '#a5a7ac',
  linha: 'rgba(0,0,0,0.12)',
  neutro: '#dcdcd8',
  aviso: '#b26a00',
  erro: '#c62828'
};

const ASSETS = path.join(__dirname, '..', '..', 'assets');
const ICONE_PATH = path.join(ASSETS, 'global-icon.png');
const ICONES_DIR = path.join(ASSETS, 'icons');
const NOMES_ICONES = ['chat', 'imagem', 'info', 'cartao', 'privado', 'link'];

GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'DMSans-Regular.ttf'), 'GlobalDMRegular');
GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'DMSans-Medium.ttf'), 'GlobalDMMedium');
GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'DMSans-SemiBold.ttf'), 'GlobalDMSemi');
GlobalFonts.registerFromPath(path.join(ASSETS, 'fonts', 'DMSans-Titulo.ttf'), 'GlobalDMTitulo');

const FONTE_REGULAR = 'GlobalDMRegular, sans-serif';
const FONTE_MEDIA = 'GlobalDMMedium, sans-serif';
const FONTE_SEMI = 'GlobalDMSemi, sans-serif';
const FONTE_TITULO = 'GlobalDMTitulo, sans-serif';

const TONS = { ok: COR.azul, aviso: COR.aviso, erro: COR.erro, mudo: COR.mudo };

function espacar(ctx, valor) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = valor;
}

function caminho(ctx, x, y, w, h, r) {
  const raio = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + raio, y);
  ctx.arcTo(x + w, y, x + w, y + h, raio);
  ctx.arcTo(x + w, y + h, x, y + h, raio);
  ctx.arcTo(x, y + h, x, y, raio);
  ctx.arcTo(x, y, x + w, y, raio);
  ctx.closePath();
}

function cortar(ctx, texto, larguraMax) {
  if (ctx.measureText(texto).width <= larguraMax) return texto;
  let corte = String(texto);
  while (corte.length > 1 && ctx.measureText(`${corte}…`).width > larguraMax) corte = corte.slice(0, -1);
  return `${corte.trimEnd()}…`;
}

function quebrar(ctx, texto, larguraMax, maxLinhas) {
  const palavras = String(texto || '').split(/\s+/).filter(Boolean);
  const linhas = [];
  let atual = '';
  for (const palavra of palavras) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (!atual || ctx.measureText(tentativa).width <= larguraMax) {
      atual = tentativa;
    } else {
      linhas.push(atual);
      atual = palavra;
    }
  }
  if (atual) linhas.push(atual);
  if (linhas.length <= maxLinhas) return linhas;
  return [...linhas.slice(0, maxLinhas - 1), cortar(ctx, linhas.slice(maxLinhas - 1).join(' '), larguraMax)];
}

function texto(ctx, valor, x, y, { fonte, cor, alinhar = 'left', espaco = '0px' }) {
  ctx.font = fonte;
  ctx.fillStyle = cor;
  ctx.textAlign = alinhar;
  ctx.textBaseline = 'alphabetic';
  espacar(ctx, espaco);
  ctx.fillText(valor, x, y);
  espacar(ctx, '0px');
}

const iconeGlobal = carregarIcone();
const iconesPainel = carregarIcones();

async function carregarIcone() {
  try {
    return await loadImage(ICONE_PATH);
  } catch {
    return null;
  }
}

function pintar(img, tamanho, cor) {
  const base = createCanvas(tamanho, tamanho);
  const ctx = base.getContext('2d');
  ctx.drawImage(img, 0, 0, tamanho, tamanho);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = cor;
  ctx.fillRect(0, 0, tamanho, tamanho);
  return base;
}

function interruptor(ctx, x, y, ligado, desativado) {
  const largura = 68;
  const altura = 40;
  ctx.save();
  if (desativado) ctx.globalAlpha = 0.45;
  caminho(ctx, x, y, largura, altura, altura / 2);
  ctx.fillStyle = ligado ? COR.azul : COR.neutro;
  ctx.fill();
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.2)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;
  ctx.beginPath();
  ctx.arc(ligado ? x + largura - altura / 2 : x + altura / 2, y + altura / 2, 16, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();
  ctx.restore();
}

function chevron(ctx, cx, cy, cor) {
  ctx.save();
  ctx.strokeStyle = cor;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 7, cy - 3.5);
  ctx.lineTo(cx, cy + 3.5);
  ctx.lineTo(cx + 7, cy - 3.5);
  ctx.stroke();
  ctx.restore();
}

const COLUNA_ESQUERDA = 456;
const X_DIREITA = MARGEM + COLUNA_ESQUERDA + 40;
const LARGURA_DIREITA = LARGURA - MARGEM - X_DIREITA;

function medir(ctx, fonte, valor) {
  ctx.font = fonte;
  return ctx.measureText(valor).width;
}

function logo(ctx, icone) {
  if (icone) ctx.drawImage(pintar(icone, 120, COR.azul), 26, 22, 30, 30);
}

async function carregarFoto(url, timeout = 3000) {
  if (!url) return null;
  return fotos(String(url), 60000, () => baixarFoto(url, timeout));
}

async function baixarFoto(url, timeout) {
  try {
    const resposta = await fetch(url, timeout ? { signal: AbortSignal.timeout(timeout) } : undefined);
    if (!resposta.ok || Number(resposta.headers?.get('content-length')) > 4194304) return null;
    const bytes = await resposta.arrayBuffer();
    if (bytes.byteLength > 4194304) return null;
    return await loadImage(Buffer.from(bytes));
  } catch {
    return null;
  }
}

async function carregarIcones() {
  const icones = {};
  for (const nome of NOMES_ICONES) {
    try {
      icones[nome] = await loadImage(path.join(ICONES_DIR, `${nome}.png`));
    } catch {
      icones[nome] = null;
    }
  }
  return icones;
}

function seletorServidor(ctx, servidor, foto, y) {
  const altura = 80;
  caminho(ctx, MARGEM, y, COLUNA_ESQUERDA, altura, 28);
  ctx.fillStyle = COR.fundo;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = COR.linha;
  ctx.stroke();

  const cx = MARGEM + 46;
  const cy = y + altura / 2;
  if (foto) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(foto, cx - 26, cy - 26, 52, 52);
    ctx.restore();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.fillStyle = COR.azul;
    ctx.fill();
    texto(ctx, (servidor.nome || '?').trim().charAt(0).toUpperCase() || '?', cx, cy + 9, {
      fonte: `26px ${FONTE_SEMI}`, cor: '#FFFFFF', alinhar: 'center'
    });
  }

  ctx.font = `25px ${FONTE_SEMI}`;
  texto(ctx, cortar(ctx, servidor.nome || 'Servidor', COLUNA_ESQUERDA - 150), MARGEM + 88, y + 38, {
    fonte: `25px ${FONTE_SEMI}`, cor: COR.tinta, espaco: '-0.4px'
  });
  texto(ctx, servidor.plataforma, MARGEM + 88, y + 62, { fonte: `19px ${FONTE_REGULAR}`, cor: COR.mudo });
  chevron(ctx, MARGEM + COLUNA_ESQUERDA - 38, y + altura / 2, COR.tinta);
  return y + altura;
}

function titulo(ctx, dados, y) {
  texto(ctx, dados.titulo, MARGEM, y + 46, { fonte: `58px ${FONTE_TITULO}`, cor: COR.tinta, espaco: '-2.9px' });
  texto(ctx, dados.subtitulo, MARGEM, y + 82, { fonte: `23px ${FONTE_REGULAR}`, cor: COR.mudo });
  return y + 96;
}

function blocos(ctx, tiles, y) {
  const espaco = 14;
  const largura = (COLUNA_ESQUERDA - espaco) / 2;
  const altura = 124;
  tiles.forEach((tile, i) => {
    const x = MARGEM + (i % 2) * (largura + espaco);
    const topo = y + Math.floor(i / 2) * (altura + espaco);
    caminho(ctx, x, topo, largura, altura, 30);
    ctx.fillStyle = COR.fundo2;
    ctx.fill();

    let tamanho = 40;
    while (tamanho > 24 && medir(ctx, `${tamanho}px ${FONTE_TITULO}`, tile.valor) > largura - 44) tamanho -= 2;
    texto(ctx, tile.valor, x + 24, topo + 64, { fonte: `${tamanho}px ${FONTE_TITULO}`, cor: TONS[tile.tom] || COR.azul, espaco: '-1.6px' });
    texto(ctx, tile.rotulo, x + 24, topo + 98, { fonte: `20px ${FONTE_REGULAR}`, cor: COR.mudo });
  });
  return y + Math.ceil(tiles.length / 2) * (altura + espaco) - espaco;
}

function seloValor(ctx, valor, xDireita, yCentro, cor) {
  const fonte = `23px ${FONTE_SEMI}`;
  const largura = medir(ctx, fonte, valor) + 42;
  const altura = 48;
  const x = xDireita - largura;
  caminho(ctx, x, yCentro - altura / 2, largura, altura, altura / 2);
  ctx.fillStyle = `${cor}14`;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = cor;
  ctx.stroke();
  texto(ctx, valor, x + largura / 2, yCentro + 8, { fonte, cor, alinhar: 'center' });
}

function larguraDoSelo(ctx, valor) {
  return medir(ctx, `23px ${FONTE_SEMI}`, valor) + 42;
}

function campoCanal(ctx, rotulo, valor, x, y, largura) {
  texto(ctx, rotulo, x, y + 16, { fonte: `18px ${FONTE_SEMI}`, cor: COR.mudo });
  const topo = y + 30;
  caminho(ctx, x, topo, largura, 60, 30);
  ctx.fillStyle = COR.fundo;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = COR.linha;
  ctx.stroke();
  ctx.font = `23px ${FONTE_REGULAR}`;
  texto(ctx, cortar(ctx, valor, largura - 90), x + 26, topo + 38, { fonte: `23px ${FONTE_REGULAR}`, cor: COR.tinta });
  chevron(ctx, x + largura - 34, topo + 30, COR.tinta);
  return topo + 60;
}

function linha(ctx, item, icones, x, y, largura, altura, primeira) {
  if (!primeira) {
    ctx.fillStyle = COR.linha;
    ctx.fillRect(x, y, largura, 1.5);
  }
  const centro = y + altura / 2;
  const icone = icones[item.icone];
  if (icone) ctx.drawImage(pintar(icone, 120, COR.azul), x, centro - 24, 48, 48);

  let controle = 0;
  if (item.tipo === 'interruptor') controle = 68;
  if (item.tipo === 'valor') controle = larguraDoSelo(ctx, item.valor);
  const xTexto = x + 74;
  const larguraTexto = largura - 74 - controle - 22;

  const fonteTitulo = `27px ${FONTE_SEMI}`;
  ctx.font = fonteTitulo;
  espacar(ctx, '-0.5px');
  const tituloCortado = cortar(ctx, item.titulo, larguraTexto);
  espacar(ctx, '0px');
  ctx.font = `20px ${FONTE_REGULAR}`;
  const descricao = quebrar(ctx, item.descricao, larguraTexto, 2);
  const blocoAltura = 27 + descricao.length * 25;
  const topo = centro - blocoAltura / 2 + 22;

  texto(ctx, tituloCortado, xTexto, topo, { fonte: fonteTitulo, cor: COR.tinta, espaco: '-0.5px' });
  descricao.forEach((l, i) => texto(ctx, l, xTexto, topo + 28 + i * 25, { fonte: `20px ${FONTE_REGULAR}`, cor: COR.mudo }));

  if (item.tipo === 'interruptor') interruptor(ctx, x + largura - 68, centro - 20, item.ligado, item.desativado);
  if (item.tipo === 'valor') seloValor(ctx, item.valor, x + largura, centro, TONS[item.tom] || COR.azul);
}

function cartaoOpcoes(ctx, dados, icones, topo, fim) {
  const padding = 28;
  const altura = fim - topo;
  caminho(ctx, X_DIREITA, topo, LARGURA_DIREITA, altura, 36);
  ctx.fillStyle = COR.fundo;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = COR.linha;
  ctx.stroke();

  const x = X_DIREITA + padding;
  const largura = LARGURA_DIREITA - padding * 2;
  const topoCanal = topo + (dados.compacto ? 64 : padding);
  const fimCampo = campoCanal(ctx, dados.rotuloCanal, dados.canal, x, topoCanal, largura);

  const restante = fim - padding - (fimCampo + 8);
  const alturaLinha = Math.min(112, restante / dados.itens.length);
  const inicio = fimCampo + 8 + (restante - alturaLinha * dados.itens.length) / 2;
  dados.itens.forEach((item, i) => {
    linha(ctx, item, icones, x, inicio + i * alturaLinha, largura, alturaLinha, i === 0);
  });
}

function gerarPainelConfig(dados, guildId = null) {
  const tipo = dados.compacto ? 'automod' : 'config';
  return imagem(tipo, [guildId, dados], 300000, () => desenharPainel(dados));
}

async function desenharPainel(dados) {
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);

  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);

  const [icone, foto, icones] = await Promise.all([iconeGlobal, carregarFoto(dados.servidor.iconeUrl), iconesPainel]);
  logo(ctx, icone);
  const topoServidor = 72;
  let y = seletorServidor(ctx, dados.servidor, foto, topoServidor) + 26;
  y = titulo(ctx, dados, y) + 18;
  const fimBlocos = blocos(ctx, dados.tiles, y);

  ctx.font = `20px ${FONTE_REGULAR}`;
  const rodape = quebrar(ctx, dados.rodape, COLUNA_ESQUERDA, 2);
  rodape.forEach((l, i) => texto(ctx, l, MARGEM, ALTURA - 40 - (rodape.length - 1 - i) * 26, { fonte: `20px ${FONTE_REGULAR}`, cor: COR.mudo }));

  if (dados.aviso) {
    texto(ctx, dados.aviso, X_DIREITA, ALTURA - 40, { fonte: `20px ${FONTE_REGULAR}`, cor: COR.mudo });
  }

  cartaoOpcoes(ctx, dados, icones, dados.compacto ? topoServidor : 40, dados.compacto ? fimBlocos : ALTURA - 40);

  return canvas.encode('png');
}

module.exports = {
  gerarPainelConfig, iconeGlobal, COR, LARGURA, ALTURA, ESCALA, FONTE_REGULAR, FONTE_MEDIA, FONTE_SEMI, FONTE_TITULO,
  seletorServidor, carregarFoto, caminho, texto, cortar, quebrar
};

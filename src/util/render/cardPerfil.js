const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { ROTULO_BADGE } = require('../../config');
const {
  COR, LARGURA, ALTURA, ESCALA, FONTE_REGULAR, FONTE_SEMI, FONTE_TITULO,
  caminho, texto, cortar, carregarFoto
} = require('./painelConfig');

const DESTAQUES = ['developer', 'staff', 'verified'];
const ORDEM = [...DESTAQUES, 'contributor', 'partner', 'active', 'otobank'];
const cacheBadges = new Map();

function iconeBadge(chave) {
  if (!cacheBadges.has(chave)) {
    const arquivo = path.join(__dirname, '../../assets/badges', chave === 'otobank' ? 'otobank.png' : `${chave}.webp`);
    cacheBadges.set(chave, loadImage(arquivo).catch(() => null));
  }
  return cacheBadges.get(chave);
}

ORDEM.forEach(iconeBadge);

function valor(ctx, nome, x, y, largura, tamanho, cor) {
  ctx.font = `${tamanho}px ${FONTE_TITULO}`;
  while (tamanho > 28 && ctx.measureText(nome).width > largura) {
    ctx.font = `${--tamanho}px ${FONTE_TITULO}`;
  }
  texto(ctx, cortar(ctx, nome, largura), x, y, { fonte: ctx.font, cor, espaco: '-1px' });
}

function desenharAvatar(ctx, foto, nome) {
  ctx.save();
  caminho(ctx, 48, 48, 144, 144, 72);
  ctx.clip();
  if (foto) {
    ctx.drawImage(foto, 48, 48, 144, 144);
  } else {
    ctx.fillStyle = COR.azul;
    ctx.fill();
    texto(ctx, Array.from(nome)[0].toUpperCase(), 120, 145,
      { fonte: `72px ${FONTE_SEMI}`, cor: COR.fundo, alinhar: 'center' });
  }
  ctx.restore();
}

function desenharBadges(ctx, badges, imagens) {
  const fonte = `22px ${FONTE_SEMI}`;
  ctx.font = fonte;
  const larguras = badges.map((chave, i) => Math.ceil(ctx.measureText(ROTULO_BADGE[chave]).width) + (imagens[i] ? 87 : 44));
  const duasLinhas = larguras.reduce((total, largura) => total + largura + 14, -14) > LARGURA - 96;
  let x = 48;
  let y = duasLinhas ? 531 : 559;
  badges.forEach((chave, i) => {
    const nome = ROTULO_BADGE[chave];
    const destaque = DESTAQUES.includes(chave);
    const largura = larguras[i];
    if (duasLinhas && !destaque && DESTAQUES.includes(badges[i - 1])) {
      x = 48;
      y += 78;
    }
    caminho(ctx, x, y, largura, 62, 31);
    if (destaque) {
      ctx.fillStyle = COR.azul;
      ctx.fill();
    } else {
      ctx.strokeStyle = COR.linha;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (imagens[i]) {
      ctx.save();
      if (chave === 'otobank') {
        caminho(ctx, x + 15, y + 12, 38, 38, 19);
        ctx.clip();
      }
      ctx.drawImage(imagens[i], x + 15, y + 12, 38, 38);
      ctx.restore();
    }
    texto(ctx, nome, x + (imagens[i] ? 65 : 22), y + 39, { fonte, cor: destaque ? COR.fundo : COR.tinta });
    x += largura + 14;
  });
}

async function gerarCardPerfil(dados) {
  const { username, displayName, avatar, mensagens = 0, contaCriada, servidor, servidorMensagens } = dados;
  const nome = displayName?.trim() || username || '?';
  const prioridade = [dados.destaque, ...(dados.ordem || ORDEM), ...ORDEM];
  const badges = [...new Set(prioridade)].filter(b => ORDEM.includes(b) && dados.badges?.includes(b))
    .sort((a, b) => Number(DESTAQUES.includes(b)) - Number(DESTAQUES.includes(a)));
  const [foto, imagens] = await Promise.all([
    carregarFoto(avatar, 3000),
    Promise.all(badges.map(iconeBadge))
  ]);
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  const legenda = { fonte: `25px ${FONTE_REGULAR}`, cor: COR.mudo };
  const data = new Date(contaCriada);
  const criacao = contaCriada && Number.isFinite(data.getTime())
    ? data.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
    : 'Indisponível';

  desenharAvatar(ctx, foto, nome);
  valor(ctx, nome, 224, 121, 680, 60, COR.tinta);
  ctx.font = legenda.fonte;
  texto(ctx, cortar(ctx, `@${username || nome}`, 680), 224, 164, legenda);
  texto(ctx, 'Conta criada em', 1232, 104, { ...legenda, alinhar: 'right' });
  texto(ctx, criacao, 1232, 149, { fonte: `30px ${FONTE_SEMI}`, cor: COR.tinta, alinhar: 'right' });

  ctx.fillStyle = COR.fundo2;
  caminho(ctx, 48, 238, 422, 176, 30);
  ctx.fill();
  caminho(ctx, 492, 238, 740, 176, 30);
  ctx.fill();
  texto(ctx, 'Total de mensagens', 80, 292, legenda);
  valor(ctx, mensagens.toLocaleString('pt-BR'), 80, 371, 358, 64, COR.azul);
  texto(ctx, 'Servidor mais ativo · últimos 7 dias', 524, 292, legenda);
  if (servidorMensagens != null) {
    const total = servidorMensagens.toLocaleString('pt-BR');
    texto(ctx, `${total} ${servidorMensagens === 1 ? 'mensagem' : 'mensagens'}`, 1200, 292,
      { fonte: `22px ${FONTE_SEMI}`, cor: COR.azul, alinhar: 'right' });
  }
  valor(ctx, servidor || 'Sem atividade recente', 524, 370, 676, 48, COR.tinta);

  texto(ctx, 'Badges', 48, 499, { fonte: `38px ${FONTE_TITULO}`, cor: COR.tinta, espaco: '-1px' });
  if (badges.length) {
    desenharBadges(ctx, badges, imagens);
  } else {
    caminho(ctx, 48, 531, 1184, 140, 26);
    ctx.strokeStyle = COR.linha;
    ctx.stroke();
    texto(ctx, 'Nenhuma badge ainda', 80, 590, { fonte: `26px ${FONTE_SEMI}`, cor: COR.tinta });
    texto(ctx, 'Converse no chat global para ganhar a badge Conversador.', 80, 631, legenda);
  }
  return canvas.encode('png');
}

module.exports = { gerarCardPerfil };

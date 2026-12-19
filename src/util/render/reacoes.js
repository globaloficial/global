const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
const {
  COR, LARGURA, ALTURA, ESCALA, FONTE_REGULAR, FONTE_SEMI, FONTE_TITULO,
  carregarFoto, caminho, texto, cortar
} = require('./painelConfig');

async function carregarEmojis(pessoas) {
  const imagens = new Map();
  if (GlobalFonts.has('Noto Color Emoji')) return imagens;
  const emojis = new Set(pessoas.flatMap((pessoa) => pessoa.emojis));
  await Promise.all([...emojis].map(async (emoji) => {
    const codigo = Array.from(emoji, (c) => c.codePointAt(0).toString(16)).join('_');
    const imagem = await carregarFoto(`https://fonts.gstatic.com/s/e/notoemoji/latest/${codigo}/512.webp`, 3000);
    if (imagem) imagens.set(emoji, imagem);
  }));
  if (imagens.size !== emojis.size) throw new Error('Emoji indisponível');
  return imagens;
}

function avatar(ctx, foto, nome, x, y, tamanho) {
  ctx.save();
  caminho(ctx, x, y, tamanho, tamanho, tamanho / 2);
  ctx.clip();
  if (foto) {
    ctx.drawImage(foto, x, y, tamanho, tamanho);
  } else {
    ctx.fillStyle = COR.azul;
    ctx.fill();
    texto(ctx, Array.from(nome)[0].toUpperCase(), x + tamanho / 2, y + tamanho * 0.67,
      { fonte: `${tamanho / 2}px ${FONTE_SEMI}`, cor: COR.fundo, alinhar: 'center' });
  }
  ctx.restore();
}

async function gerarReacoes({ pessoas, previa, total, pagina, paginas, comando }) {
  const [fotos, imagens] = await Promise.all([
    Promise.all(pessoas.map((p) => carregarFoto(p.avatar, 2500))),
    carregarEmojis(pessoas)
  ]);
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);
  const legenda = { fonte: `23px ${FONTE_REGULAR}`, cor: COR.mudo };
  const destaque = { fonte: `25px ${FONTE_SEMI}`, cor: COR.azul };
  texto(ctx, 'Reações', 48, 94, { fonte: `62px ${FONTE_TITULO}`, cor: COR.tinta, espaco: '-2px' });
  texto(ctx, `${total} ${total === 1 ? 'reação' : 'reações'}`, 1232, 86, { ...destaque, alinhar: 'right' });

  caminho(ctx, 48, 128, 1184, 100, 24);
  ctx.fillStyle = COR.fundo2;
  ctx.fill();
  ctx.font = destaque.fonte;
  texto(ctx, cortar(ctx, previa.nome, 1120), 76, 168, destaque);
  ctx.font = legenda.fonte;
  texto(ctx, cortar(ctx, previa.texto.replace(/\s+/g, ' '), 1120), 76, 204, legenda);

  const poucos = pessoas.length <= 2;
  const colunas = pessoas.length > 4 ? 2 : 1;
  const largura = colunas === 1 ? 1184 : 560;
  const altura = Math.min(148, 392 / Math.ceil(pessoas.length / colunas));
  const tamanho = colunas === 1 ? Math.min(90, altura - 26) : 64;
  pessoas.forEach((p, i) => {
    const x = 48 + (i % colunas) * 624;
    const y = 250 + Math.floor(i / colunas) * altura;
    const centro = y + altura / 2;
    const meio = (i + 0.5) * LARGURA / pessoas.length;
    if (poucos) {
      avatar(ctx, fotos[i], p.nome, meio - 78, 272, 156);
      ctx.font = `40px ${FONTE_SEMI}`;
      texto(ctx, cortar(ctx, p.nome, 540), meio, 487, { fonte: ctx.font, cor: COR.tinta, alinhar: 'center' });
      texto(ctx, p.rede, meio, 525, { ...legenda, alinhar: 'center' });
    } else {
      if (i >= colunas) {
        ctx.fillStyle = COR.linha;
        ctx.fillRect(x, y, largura, 1);
      }
      avatar(ctx, fotos[i], p.nome, x, centro - tamanho / 2, tamanho);
      const inicio = x + tamanho + 20;
      const fim = x + largura - p.emojis.length * 52;
      ctx.font = `${colunas === 1 ? 33 : 27}px ${FONTE_SEMI}`;
      texto(ctx, cortar(ctx, p.nome, fim - inicio - 16), inicio, centro - 3, { fonte: ctx.font, cor: COR.tinta });
      texto(ctx, p.rede, inicio, centro + 28, legenda);
    }
    const passo = poucos ? 80 : 52;
    const cy = poucos ? 598 : centro;
    const direita = poucos ? meio + p.emojis.length * passo / 2 : x + largura;
    p.emojis.forEach((emoji, j) => {
      const cx = direita - (p.emojis.length - j - 0.5) * passo;
      const raio = poucos ? 32 : 21;
      const imagem = imagens.get(emoji);
      if (imagem) ctx.drawImage(imagem, cx - raio, cy - raio, raio * 2, raio * 2);
      else texto(ctx, emoji, cx, cy + raio * 0.65, { fonte: `${poucos ? 54 : 36}px "Noto Color Emoji"`, cor: COR.tinta, alinhar: 'center' });
    });
  });
  if (paginas > 1) {
    const proxima = pagina === paginas ? 1 : pagina + 1;
    texto(ctx, `Responda à mensagem original com ${comando} ${proxima} para ver a página ${proxima}.`, 48, 690, legenda);
    texto(ctx, `${pagina} / ${paginas}`, 1232, 690, { ...destaque, alinhar: 'right' });
  }
  return canvas.toBuffer('image/png');
}

module.exports = { gerarReacoes };

const { createCanvas } = require('@napi-rs/canvas');
const {
  COR, LARGURA, ALTURA, ESCALA, FONTE_REGULAR, FONTE_SEMI, FONTE_TITULO,
  carregarFoto, caminho, texto, cortar, quebrar
} = require('./painelConfig');

const REDES = { fluxer: 'Fluxer', discord: 'Discord', stoat: 'Stoat' };

async function gerarEnquete(enquete, contagem, encerrada = false) {
  const { titulo, opcoes, criador, multipla, terminaEm, ultimoVoto } = enquete;
  const foto = await carregarFoto(ultimoVoto?.avatar, 2500);
  const canvas = createCanvas(LARGURA * ESCALA, ALTURA * ESCALA);
  const ctx = canvas.getContext('2d');
  ctx.scale(ESCALA, ESCALA);
  ctx.fillStyle = COR.fundo;
  ctx.fillRect(0, 0, LARGURA, ALTURA);

  function escrever(valor, x, y, tamanho, cor, fonte = FONTE_SEMI, alinhar = 'left', largura = 1184) {
    ctx.font = `${tamanho}px ${fonte}`;
    texto(ctx, cortar(ctx, valor, largura), x, y, { fonte: ctx.font, cor, alinhar });
  }

  function caixa(x, y, largura, altura, cor) {
    caminho(ctx, x, y, largura, altura, altura / 2);
    ctx.fillStyle = cor;
    ctx.fill();
  }

  const fim = new Date(terminaEm).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo'
  });
  caixa(48, 36, 166, 46, encerrada ? COR.tinta : COR.azul);
  escrever(encerrada ? 'Encerrada' : 'Enquete', 131, 67, 23, COR.fundo, FONTE_SEMI, 'center');
  escrever(`Por ${criador.nome || 'Usuário'} · ${REDES[criador.plataforma] || 'Fluxer'}`, 234, 67, 23, COR.mudo, FONTE_REGULAR, 'left', 570);
  escrever(`${encerrada ? 'Terminou' : 'Termina'} em ${fim} BRT`, 1232, 67, 23, COR.mudo, FONTE_REGULAR, 'right');

  ctx.textAlign = 'left';
  const pergunta = titulo.replace(/\s+/g, ' ').trim();
  let tamanho = 50;
  let linhas;
  do {
    ctx.font = `${tamanho}px ${FONTE_TITULO}`;
    linhas = quebrar(ctx, pergunta, 1184, 3);
    if (linhas.length <= 2 && linhas.every((l) => ctx.measureText(l).width <= 1184)) break;
    tamanho -= 2;
  } while (tamanho >= 20);
  linhas.slice(0, 2).forEach((linha, i) => {
    ctx.font = `${tamanho}px ${FONTE_TITULO}`;
    ctx.fillStyle = COR.tinta;
    ctx.fillText(linha, 48, 148 + i * 54, 1184);
  });

  const total = contagem.reduce((a, b) => a + b, 0);
  const topo = linhas.length === 1 ? 180 : 222;
  const espaco = (580 - topo) / opcoes.length;
  opcoes.forEach((opcao, i) => {
    const y = topo + espaco * (i + 0.5);
    const votos = contagem[i];
    const parte = total ? votos / total : 0;
    const letra = String.fromCharCode(65 + i);
    caixa(48, y - 24, 48, 48, COR.azul);
    escrever(letra, 72, y + 9, 25, COR.fundo, FONTE_SEMI, 'center');
    escrever(opcao, 116, y - 2, 26, COR.tinta, FONTE_SEMI, 'left', 848);
    caixa(116, y + 13, 848, 11, '#ebedf3');
    if (votos) caixa(116, y + 13, Math.max(4, 848 * parte), 11, COR.azul);
    escrever(`${votos} ${votos === 1 ? 'voto' : 'votos'}`, 1120, y + 8, 22, COR.mudo, FONTE_REGULAR, 'right', 146);
    escrever(`${Math.round(parte * 100)}%`, 1232, y + 9, 28, COR.azul, FONTE_SEMI, 'right');
  });

  ctx.fillStyle = COR.linha;
  ctx.fillRect(48, 598, 1184, 1);
  if (ultimoVoto) {
    const nome = ultimoVoto.nome?.trim() || 'Usuário';
    ctx.save();
    caminho(ctx, 48, 626, 66, 66, 33);
    ctx.clip();
    if (foto) ctx.drawImage(foto, 48, 626, 66, 66);
    else {
      ctx.fillStyle = COR.azul;
      ctx.fill();
      escrever(Array.from(nome)[0].toUpperCase(), 81, 670, 31, COR.fundo, FONTE_SEMI, 'center');
    }
    ctx.restore();
    escrever(`Último voto · ${REDES[ultimoVoto.plataforma] || 'Fluxer'}`, 132, 649, 21, COR.mudo, FONTE_REGULAR);
    escrever(`${nome} votou em ${String.fromCharCode(65 + ultimoVoto.opcao)} · ${opcoes[ultimoVoto.opcao]}`, 132, 682, 26, COR.tinta, FONTE_SEMI, 'left', 720);
  } else {
    escrever(encerrada ? 'Ninguém votou.' : 'Escolha a letra da sua opção para votar.', 48, 668, 25, COR.mudo);
  }
  escrever(`${total} ${total === 1 ? 'voto' : 'votos'}`, 1232, 651, 30, COR.tinta, FONTE_TITULO, 'right');
  escrever(multipla ? 'Múltipla escolha' : 'Escolha única', 1232, 683, 22, COR.mudo, FONTE_REGULAR, 'right');
  return canvas.toBuffer('image/png');
}

module.exports = { gerarEnquete };

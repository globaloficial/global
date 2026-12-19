const { ErroPainel } = require('./erros');

const campos = ['usuario', 'mensagem', 'servidor', 'perfil', 'plataforma', 'texto'];

function validarLayout(valor) {
  if (valor === null) return null;
  const ordem = valor?.ordem;
  const texto = valor?.texto ?? '';
  if (!Array.isArray(ordem) || !ordem.includes('usuario') || !ordem.includes('mensagem') ||
      new Set(ordem).size !== ordem.length || ordem.some(c => !campos.includes(c)) ||
      typeof texto !== 'string' || texto.length > 80 || /[\p{C}<>@[`\]*_|~\\]/u.test(texto) || /https?:|www\./i.test(texto)) {
    throw new ErroPainel(400, 'Mantenha o usuário e a mensagem. Use até 80 caracteres de texto simples.');
  }
  return { ordem, texto: texto.trim() };
}

function formatar(layout, info, conteudo, destino) {
  if (!layout) return { info, conteudo };
  const limpar = v => String(v || '').replace(/[@<>`*_[\]~|\\\r\n]/g, ' ');
  const valores = {
    usuario: '@' + limpar(info.username || info.nickname),
    mensagem: conteudo || '',
    servidor: !info.ocultarServidor && limpar(info.nomeServidor),
    perfil: !(destino === 'discord' && info.plataforma === 'discord') && !info.ocultarPerfil && info.perfilUrl && `[Ver perfil](<${info.perfilUrl}>)`,
    plataforma: info.rotuloOrigem,
    texto: layout.texto
  };
  const indice = layout.ordem.indexOf('mensagem');
  const linha = ordem => ordem.map(c => valores[c]).filter(Boolean).join(' · ');
  const antes = linha(layout.ordem.slice(0, indice));
  const depois = linha(layout.ordem.slice(indice + 1));
  const limite = 1850 - antes.length - depois.length;
  const corpo = valores.mensagem.length > limite ? valores.mensagem.slice(0, limite - 1) + '…' : valores.mensagem;
  return {
    info: {
      ...info, personalizado: true, ocultarServidor: true, ocultarPerfil: true, perfilIndisponivel: false,
      authorText: info.nickname + (info.rotuloBadge ? ' — ' + info.rotuloBadge : '')
    },
    conteudo: [antes, corpo, depois].filter(Boolean).join('\n')
  };
}

module.exports = { validarLayout, formatar };

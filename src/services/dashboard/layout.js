const { nomeServidor } = require('../chat/midia');
const { ErroPainel } = require('./erros');
const { autorPadrao, erroFormato, preencherFormato, modeloSalvo } = require('./linguagem');

function validarLayout(valor, ponte = false) {
  if (!valor || typeof valor !== 'object' || !('embed' in valor || 'webhook' in valor)) return validarModelo(valor, ponte);
  if (valor.embed != null) throw new ErroPainel(400, 'A personalização está disponível apenas para webhooks.');
  return validarModelo(valor.webhook ?? null, ponte);
}

function layoutPorModo(layout, modo) {
  if (!layout || modo !== 'webhook') return null;
  return 'webhook' in layout ? layout.webhook : layout;
}

function validarModelo(valor, ponte = false) {
  if (valor === null) return null;
  const erro = erroFormato(valor?.autor, valor?.corpo, ponte);
  if (erro) throw new ErroPainel(400, erro);
  return { autor: valor.autor.trim(), corpo: valor.corpo.trim() };
}

function identidade(info) {
  const limpar = v => String(v || '').replace(/[\p{C}[\]<>]/gu, '').trim();
  return {
    role: limpar(info.role),
    badge: info.rotuloBadge || '',
    plataform: info.rotuloOrigem,
    username: limpar(info.username) || 'Usuário',
    nickname: limpar(info.nickname) || limpar(info.username) || 'Usuário'
  };
}

function nomeAutor(info, limite = 256) {
  const modelo = info.modeloAutor || autorPadrao;
  const dados = identidade(info);
  const montar = () => preencherFormato(modelo, dados, () => '').replace(/ +/g, ' ');
  for (const chave of ['nickname', 'username', 'plataform', 'badge']) {
    const excesso = montar().length - limite;
    if (excesso <= 0) break;
    if (!modelo.includes('$' + chave) && !(chave === 'plataform' && modelo.includes('$platform'))) continue;
    const valor = String(dados[chave] || '');
    if (valor.length > 1) dados[chave] = valor.slice(0, Math.max(1, valor.length - excesso - 1)).replace(/[\uD800-\uDBFF]$/, '') + '…';
  }
  return montar().slice(0, limite).replace(/[\uD800-\uDBFF]$/, '');
}

function tituloEmbed(info, limite = 256) {
  const tag = String(info.discriminator || '');
  if (!/^[0-9]{4}$/.test(tag) || tag === '0000' || !info.username || info.username.endsWith('#' + tag)) {
    return nomeAutor(info, limite);
  }
  return nomeAutor({ ...info, username: info.username + '#' + tag }, limite);
}

function formatar(layout, origem, conteudo, destino) {
  const local = destino && origem.plataforma === destino;
  const info = local ? { ...origem, rotuloOrigem: null } : origem;
  if (local) info.authorText = nomeAutor(info);
  if (!layout) return { info, conteudo };
  const { autor, corpo } = modeloSalvo(layout);
  if (erroFormato(autor, corpo, true)) return { info, conteudo };
  const limpar = v => String(v || '').replace(/[@<>`*_[\]~|\\\p{C}]/gu, ' ');
  const dados = { ...identidade(info), servername: info.ocultarServidor ? '' : nomeServidor(info.nomeServidor) };
  const perfil = !info.ocultarPerfil && info.perfilUrl && !(destino === 'discord' && info.plataforma === 'discord');
  const valores = Object.fromEntries(Object.entries(dados).map(([k, v]) => [k, limpar(v)]));
  const modelo = preencherFormato(corpo, { ...valores, message: '\0' }, texto => perfil ? '[' + texto + '](<' + info.perfilUrl + '>)' : '');
  const limite = 1851 - modelo.length;
  const texto = conteudo || '';
  const personalizado = { ...info, modeloAutor: autor, ocultarServidor: true, ocultarPerfil: true, perfilIndisponivel: false };
  return {
    info: { ...personalizado, authorText: nomeAutor(personalizado) },
    conteudo: modelo.replace('\0', () => texto.length > limite ? texto.slice(0, limite - 1) + '…' : texto).trim()
  };
}

module.exports = { validarLayout, layoutPorModo, formatar, nomeAutor, tituloEmbed };

const { randomUUID, timingSafeEqual } = require('node:crypto');
const { redes, Rede, validar } = require('./redes');
const Ilha = 'Roblox';

function configurar(env) {
  const c = {};
  for (const nome of redes) {
    const [canal, minhaConta] = (env['ILHA_' + nome.toUpperCase()] || '').trim().split(':');
    c[nome] = {
      canal,
      minhaConta,
      tokenBot: env[nome === 'Fluxer' ? 'TOKEN' : nome.toUpperCase() + '_TOKEN']
    };
  }
  validar(c);
  return redes.map((n) => new Rede(n, c[n]));
}

async function permitido(r) {
  const Guild = require('../../models/Guild');
  const Ponte = require('../../models/Ponte');
  const Bloqueio = require('../../models/Bloqueio');
  const canal = r.c.canal;
  if ((await Guild.exists({ canalId: canal })) || (await Ponte.exists({ 'participantes.canalId': canal })))
    throw Error('Canal já conectado');
  if (
    await Bloqueio.exists({
      $or: [
        { tipo: 'usuario', id: r.c.minhaConta },
        { tipo: 'servidor', id: r.guild }
      ]
    })
  )
    throw Error('Bloqueado');
}
function filtrar(t, origem) {
  const { analisarConteudo } = require('../filtros/moderacao');
  const a = analisarConteudo(t);
  return a.link || a.palavra || require('../filtros/spam').verificarSpam('ilha:' + origem, t);
}
function valido(t) {
  return typeof t === 'string' && !!t.trim() && [...t].length <= 300 && !/[@\p{Cc}\p{Cf}]|<[:#]/u.test(t);
}
function erro(e) {
  return /^(HTTP [0-9]{3}|Canal restrito|Bloqueado|Canal já conectado|Use canal de texto|Pausa por limite)$/.test(
    e.message
  )
    ? e.message
    : 'Falha na API';
}

class Sessao {
  constructor(rs, autorizar = permitido, filtro = filtrar) {
    this.rs = rs;
    this.autor = null;
    this.contaSolo = '';
    this.selecionado = false;
    this.autorizar = autorizar;
    this.filtro = filtro;
    this.itens = [];
    this.fotos = 0;
    this.transferencia = null;
    this.vistos = new Set();
    this.avisos = {};
    this.ciclo = 0;
    this.ativa = true;
    this.inicial = new Set();
    this.resultados = new Map();
  }
  async autorSolo(http = fetch) {
    if (!this.selecionado || !this.contaSolo || this.autor) return;
    const conta = this.contaSolo;
    const perfil = await require('./retrato').retrato(conta, http);
    if (this.ativa && this.contaSolo === conta && this.selecionado) this.autor = perfil;
  }
  async checar(r) {
    if (!r.checado || Date.now() - r.checado > 4000) {
      await r.verificar();
      r.checado = Date.now();
    }
    await this.autorizar(r);
  }
  async ler() {
    const listas = await Promise.all(
      this.rs.map(async (r) => {
        try {
          await this.checar(r);
          const msgs = await r.listar();
          this.avisos[r.nome] = 'OK';
          return msgs;
        } catch (e) {
          this.avisos[r.nome] = erro(e);
          return null;
        }
      })
    );
    if (listas.includes(null)) return;
    for (const [i, r] of this.rs.entries()) {
      const n = r.nome;
      const msgs = listas[i];
      const pronto = this.inicial.has(n);
      this.inicial.add(n);
      for (const m of msgs.reverse()) {
        if (!m.meu) continue;
        const k = n + m.id;
        const item = this.itens.find((x) => x.origem === n && x.ids[n] === m.id);
        const pai = m.ref && this.itens.find((x) => x.ids[n] === m.ref && !x.apagado);
        const prefixo = m.texto.startsWith('!ilha ');
        const t = (prefixo ? m.texto.slice(6) : m.texto).trim();
        if (item) {
          if (!item.apagado && item.texto !== t) {
            if (!valido(t) || this.filtro(t, n)) item.apagado = true;
            else item.texto = t;
          }
        } else if (this.ativa && !this.vistos.has(k) && pronto && (prefixo || pai)) {
          if (valido(t) && !this.filtro(t, n)) this.criar(n, t, pai?.id, m.id);
        }
        this.vistos.add(k);
      }
      for (const x of this.itens) {
        if (x.apagado || x.origem !== n || msgs.some((m) => m.id === x.ids[n])) continue;
        if (!(await r.existe(x.ids[n]))) x.apagado = true;
      }
    }
    await this.sincronizar();
  }
  criar(origem, texto, pai, id) {
    if (this.itens.length >= 40) return;
    const x = {
      origem,
      autor: origem === Ilha ? this.autor : null,
      foto: null,
      tipoFoto: null,
      texto,
      pai: pai || '',
      id: String(this.itens.length + 1),
      ids: {},
      entregue: {},
      nonce: {},
      apagado: false
    };
    if (id) x.ids[origem] = id;
    this.itens.push(x);
    return x;
  }
  async sincronizar() {
    await Promise.all(
      this.rs.map(async (r) => {
        const n = r.nome;
        let saldo = 2;
        for (const x of this.itens) {
          if (!this.ativa || saldo === 0) return;
          if (x.origem === n) continue;
          const id = x.ids[n];
          if (x.apagado ? !id : x.entregue[n] === x.texto) continue;
          saldo--;
          try {
            if (x.apagado) {
              await r.apagar(id);
              delete x.ids[n];
            } else {
              const pai = this.itens.find((p) => p.id === x.pai && !p.apagado);
              const ref = pai?.ids[n];
              if (pai && !ref) continue;
              const corpo = '[Global • Teste | ' + x.origem + '] ' + x.texto;
              if (id) await r.editar(id, corpo);
              else {
                x.nonce[n] ??= randomUUID();
                if (x.origem === Ilha && x.autor) {
                  const mensagem = (pai ? '↪ #' + pai.id + ' · ' : '') + x.texto;
                  x.ids[n] = await require('./webhook').postar(r, x.autor, mensagem, x.nonce[n], x.foto);
                } else x.ids[n] = await r.publicar(corpo, ref, x.nonce[n], x.foto);
              }
              x.entregue[n] = x.texto;
              if (x.foto && redes.every((nome) => x.ids[nome])) x.foto = null;
            }
          } catch (e) {
            this.avisos[n] = erro(e);
            break;
          }
        }
      })
    );
  }
  estado() {
    return {
      redes: this.avisos,
      webhook: Boolean(this.autor),
      esperandoFoto: this.selecionado && !this.autor,
      perfis: Object.fromEntries(this.rs.filter((r) => r.perfil).map((r) => [r.nome, r.perfil])),
      itens: this.itens
        .filter((x) => !x.apagado)
        .slice(-20)
        .map((x) => ({
          id: x.id,
          origem: x.origem,
          texto: x.texto,
          foto: x.tipoFoto,
          pai: x.pai,
          entregas: redes.filter((n) => n === x.origem || x.entregue[n] === x.texto).length
        }))
    };
  }
  async agir(d) {
    if (this.transferencia?.ate < Date.now()) this.transferencia = null;
    if (d.acao === 'parte') return require('./captura').receber(this, d.foto);
    if (d.acao === 'ver') return this.estado();
    if (this.selecionado && !this.autor && d.acao === 'enviar') return { erro: 'Aguardando foto do perfil' };
    if (typeof d.uid !== 'string' || !/^[a-f0-9-]{36}$/i.test(d.uid)) return { erro: 'Pedido inválido' };
    if (this.resultados.has(d.uid)) return { ...this.estado(), fotoEnviada: this.resultados.get(d.uid) };
    let fotoEnviada = null;
    if (this.inicial.size !== 3 || redes.some((n) => this.avisos[n] !== 'OK'))
      return { erro: 'Aguarde as três redes' };
    await Promise.all(this.rs.map((r) => this.checar(r)));
    if (d.acao === 'apagar') {
      const x = this.itens.find((i) => i.id === d.id && i.origem === Ilha);
      if (!x) return { erro: 'Apague na origem' };
      x.apagado = true;
      x.foto = null;
    } else if (d.acao === 'enviar') {
      if (!valido(d.texto) || (!(d.foto && d.texto === 'Foto da ilha') && this.filtro(d.texto, Ilha)))
        return { erro: 'Filtro ativo ou texto inválido' };
      if (d.pai && !this.itens.some((i) => i.id === d.pai && !i.apagado))
        return { erro: 'Resposta inválida' };
      if (this.itens.length >= 40) return { erro: 'Limite de 40 por teste' };
      let anexo = null;
      if (d.foto) {
        if (this.fotos >= 10) return { erro: 'Limite de 10 fotos por sessão' };
        if (!this.autor) return { erro: 'Ative o perfil da ilha' };
        const fotos = require('./fotos');
        try {
          if (d.foto.tipo === 'png') anexo = await require('./captura').concluir(this, d.foto.ref);
          else if (d.foto.tipo === 'pixel') anexo = fotos.pixel(d.foto);
          else if (d.foto.tipo === 'captura') anexo = await fotos.original(d.foto.asset);
          else return { erro: 'Formato inválido' };
        } catch {
          return {
            erro:
              d.foto.tipo === 'captura'
                ? 'Roblox sem prévia. Aguarde ou escolha Pixel.'
                : 'Não foi possível ler a foto'
          };
        }
        if (!this.ativa) return { erro: 'Teste encerrado' };
        this.fotos++;
      }
      const item = this.criar(Ilha, d.texto.trim(), d.pai);
      if (anexo) {
        item.foto = anexo;
        fotoEnviada = item.id;
        item.tipoFoto = d.foto.tipo;
      }
    } else return { erro: 'Ação inválida' };
    this.resultados.set(d.uid, fotoEnviada);
    await this.sincronizar();
    return { ...this.estado(), fotoEnviada };
  }
}

let sala,
  ultimo = 0,
  ocupado = false,
  chave = '',
  expira = 0,
  pareando = false;
function parar() {
  if (sala) sala.ativa = false;
  sala = null;
  chave = '';
  expira = 0;
}
function comando(linha, env = process.env) {
  const [cmd, acao, discord, fluxer, stoat, titular] = linha.trim().split(/\s+/);
  if (cmd !== 'ilha') return;
  if (acao === 'perfil') {
    if (!sala || Date.now() >= expira) return 'Inicie o teste antes.';
    if (discord === 'off') {
      sala.selecionado = false;
      sala.contaSolo = '';
      sala.autor = null;
      for (const item of sala.itens) if (item.origem === Ilha) item.autor = null;
      return 'Mensagens pelo bot.';
    }
    const autor = require('./perfil').identidade([discord, fluxer, stoat]);
    if (!autor) return 'Use ilha perfil Apelido usuario URL_HTTPS';
    sala.selecionado = false;
    sala.contaSolo = '';
    sala.autor = autor;
    return 'Perfil de teste definido. Novos envios da ilha usarão webhook.';
  }
  if (acao === 'parar') {
    parar();
    return 'Teste encerrado. As mensagens enviadas permanecem nos canais.';
  }
  if (acao !== 'iniciar' || !stoat)
    return 'Use ilha iniciar Discord Fluxer Stoat, com canal:conta em cada rede.';
  try {
    if (titular && !/^[a-zA-Z0-9_]{3,20}$/.test(titular)) return 'Confira o nome da conta de teste.';
    const rs = configurar({ ...env, ILHA_DISCORD: discord, ILHA_FLUXER: fluxer, ILHA_STOAT: stoat });
    parar();
    for (const r of rs) r.perfis = true;
    sala = new Sessao(rs);
    sala.contaSolo = titular || '';
    chave = randomUUID();
    pareando = true;
    expira = Date.now() + 180000;
    return 'Código de uso único, válido por 3 minutos. Não compartilhe. ' + chave;
  } catch (e) {
    return 'Verifique os três pares de IDs e os tokens dos bots.';
  }
}
function iniciarConsole() {
  if (!process.stdin?.readable) return;
  const leitor = require('node:readline').createInterface({ input: process.stdin, terminal: false });
  leitor.on('line', (linha) => {
    const saida = comando(linha);
    if (saida) console.log('[ILHA] ' + saida);
  });
  leitor.on('error', () => parar());
}
async function rota(req, res) {
  function fim(status, d) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(d));
  }
  const atual = sala;
  if (Date.now() >= expira) parar();
  if (!chave || !atual) return fim(404, { erro: 'Teste desligado' });
  const a = Buffer.from(String(req.headers['x-ilha'] || ''));
  const b = Buffer.from(chave);
  if (req.method !== 'POST' || a.length !== b.length || !timingSafeEqual(a, b))
    return fim(403, { erro: 'Chave inválida' });
  if (ocupado || Date.now() - ultimo < 300) return fim(429, { erro: 'Aguarde um instante' });
  ocupado = true;
  ultimo = Date.now();
  try {
    let body = '';
    req.setEncoding('utf8');
    for await (const parte of req) {
      body += parte;
      if (body.length > 400000) return fim(413, { erro: 'Texto longo' });
    }
    const d = JSON.parse(body);
    if (atual !== sala) return fim(403, { erro: 'Teste encerrado' });
    if (pareando) {
      if (d.acao !== 'ver') return fim(403, { erro: 'Conecte a ilha' });
      if (d.solo === true && !atual.contaSolo)
        return fim(400, { erro: 'Adicione seu username ao fim de ilha iniciar' });
      if (d.solo === true) {
        atual.selecionado = true;
        atual.proximaFoto = 0;
      }
      chave = randomUUID();
      expira = Date.now() + 1800000;
      pareando = false;
      return fim(200, {
        sessao: chave,
        redes: {},
        itens: [],
        titular: atual.selecionado ? atual.contaSolo : '',
        esperandoFoto: atual.selecionado
      });
    }
    if (d.acao === 'parte') return fim(200, await atual.agir(d));
    if (atual.selecionado && !atual.autor && Date.now() >= atual.proximaFoto) {
      atual.proximaFoto = Date.now() + 15000;
      await atual.autorSolo().catch(() => {});
    }
    if (Date.now() - atual.ciclo > 4500) {
      await atual.ler();
      atual.ciclo = Date.now();
    }
    if (!atual.ativa) return fim(403, { erro: 'Teste encerrado' });
    return fim(200, await atual.agir(d));
  } catch (e) {
    return fim(503, { erro: erro(e) });
  } finally {
    ocupado = false;
  }
}
module.exports = { rota, Sessao, configurar, comando, iniciarConsole };

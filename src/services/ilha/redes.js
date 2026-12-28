const { randomUUID } = require('node:crypto');
const redes = ['Discord', 'Fluxer', 'Stoat'];
const bases = {
  Discord: 'https://discord.com/api/v10',
  Fluxer: 'https://api.fluxer.app/v1',
  Stoat: 'https://api.stoat.chat'
};
const valido = (r, x) =>
  typeof x === 'string' && (r === 'Stoat' ? /^[0-9A-HJKMNP-TV-Z]{26}$/.test(x) : /^\d{10,22}$/.test(x));
function validar(c) {
  for (const r of redes) {
    const v = c[r];
    if (!v || !valido(r, v.canal) || !valido(r, v.minhaConta) || v.canal === v.minhaConta)
      throw Error(r + ' • confira os IDs do canal e da sua conta.');
    if (typeof v.tokenBot !== 'string' || !/^\S{12,}$/.test(v.tokenBot))
      throw Error(r + ' • preencha tokenBot sem prefixo.');
  }
}
class Rede {
  constructor(nome, conf, http = fetch) {
    this.nome = nome;
    this.c = conf;
    this.http = http;
    this.s = nome === 'Stoat';
    this.perfis = false;
    this.canal = '/channels/' + conf.canal;
    this.msg = this.canal + '/messages';
    this.aguardar = 0;
    this.copias = new Map();
  }
  async req(path, method = 'GET', payload, idem, publico = false) {
    if (Date.now() < this.aguardar) throw Error('Pausa por limite');
    const headers = publico
      ? {}
      : this.s
        ? { 'X-Bot-Token': this.c.tokenBot }
        : { Authorization: 'Bot ' + this.c.tokenBot };
    if (idem && this.s) headers['Idempotency-Key'] = idem;
    if (payload && !(payload instanceof FormData)) headers['Content-Type'] = 'application/json';
    const res = await this.http(bases[this.nome] + path, {
      method,
      headers,
      redirect: 'error',
      body: payload instanceof FormData ? payload : JSON.stringify(payload),
      signal: AbortSignal.timeout(5500)
    });
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after')) || 5;
      this.aguardar = Date.now() + Math.max(2, wait) * 1000;
    }
    if (!res.ok) {
      const e = Object.assign(Error('HTTP ' + res.status), { status: res.status });
      throw e;
    }
    return res.status === 204 ? null : JSON.parse(await res.text());
  }
  async verificar() {
    const canal = await this.req(this.canal);
    const guild = this.s ? canal.server : canal.guild_id;
    if (!valido(this.nome, guild) || (this.s ? canal.channel_type !== 'TextChannel' : canal.type !== 0))
      throw Error('Use canal de texto');
    const servidor = await this.req((this.s ? '/servers/' : '/guilds/') + guild);
    if (canal.nsfw || canal.nsfw_override || servidor.nsfw || [1, 3].includes(servidor.nsfw_level))
      throw Error('Canal restrito');
    this.guild = guild;
  }
  async listar() {
    const res = await this.req(this.msg + '?limit=50');
    const dados = Array.isArray(res) ? res : res?.messages;
    if (!Array.isArray(dados)) throw Error('Histórico inválido');
    const mensagens = dados.map((m) => this.normalizar(m)).filter((m) => m.id);
    const propria = mensagens.find((m) => m.meu);
    if (propria && this.perfis && Date.now() > (this.proximaFoto || 0)) {
      this.proximaFoto = Date.now() + 60000;
      const raw = dados.find((m) => (m._id || m.id) === propria.id);
      const p = await require('./perfil')
        .perfil(this, raw)
        .catch(() => null);
      if (p) this.perfil = p;
    }
    return mensagens;
  }
  normalizar(m) {
    const id = this.s ? m._id : m.id;
    const autor = this.s ? m.author : m.author?.id;
    const ref = this.s ? m.replies?.[0] : m.message_reference?.message_id;
    return {
      id: valido(this.nome, id) ? id : null,
      meu: autor === this.c.minhaConta && !m.webhook_id && !m.webhook && !m.author?.bot && !m.masquerade,
      ref: typeof ref === 'string' ? ref : ref?.id,
      texto: typeof m.content === 'string' ? m.content : ''
    };
  }
  async existe(id) {
    try {
      await this.req(this.msg + '/' + id);
      return true;
    } catch (e) {
      if (e.status === 404) return false;
      throw e;
    }
  }
  async publicar(content, ref, nonce = randomUUID(), foto = null) {
    const dados = { content };
    if (this.s) {
      if (ref) dados.replies = [{ id: ref, mention: false }];
    } else {
      dados.nonce = nonce.replaceAll('-', '').slice(0, 24);
      if (this.nome === 'Discord') dados.enforce_nonce = true;
      dados.allowed_mentions = { parse: [], replied_user: false };
      if (ref) dados.message_reference = { message_id: ref, channel_id: this.c.canal };
    }
    const m = await this.req(
      this.msg,
      'POST',
      foto ? await require('./fotos').anexar(this, dados, foto) : dados,
      nonce
    );
    const id = this.s ? m?._id : m?.id;
    if (!valido(this.nome, id)) throw Error('Sem confirmação');
    return id;
  }
  async editar(id, content) {
    await this.req(
      this.msg + '/' + id,
      'PATCH',
      this.s ? { content } : { content, allowed_mentions: { parse: [], replied_user: false } }
    );
  }
  async apagar(id) {
    try {
      const path = this.copias.get(id);
      await this.req(path || this.msg + '/' + id, 'DELETE', undefined, undefined, Boolean(path));
      this.copias.delete(id);
    } catch (e) {
      if (e.status !== 404) throw e;
    }
  }
}
module.exports = { redes, Rede, validar };

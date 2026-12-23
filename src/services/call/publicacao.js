const { painelDiscord, painelFluxer, atividade, organizar, controles, reacaoDe } = require('./painel');
const { gerarPainelCall } = require('../../util/render/painelCall');
const { editarMensagem } = require('../entrega/transporte');
const { reagir } = require('../controlePainel');
const { canalPainel, destino } = require('./presenca');

function ausente(e) {
  return e?.status === 404 || e?.statusCode === 404 || [10008, 'UNKNOWN_MESSAGE'].includes(e?.code);
}

async function buscar(canal, local, campo) {
  if (!local[campo]) return null;
  try {
    return await canal.messages.fetch(local[campo]);
  } catch (e) {
    if (!ausente(e)) throw e;
    return null;
  }
}

function mensagemSegura(content) {
  return { content, allowedMentions: { parse: [] } };
}

class Publicacao {
  mensagem = null;
  imagem = null;
  assinatura = '';
  ultimaFala = '';
  proxima = 0;
  tentativa = 0;
  recriacoes = [];
  emojis = [];

  async recuperar(local) {
    const canal = await canalPainel(local);
    this.mensagem ||= await buscar(canal, local, 'mensagemId');
    this.imagem ||= await buscar(canal, local, 'imagemId');
  }

  async apagar() {
    await Promise.all([this.mensagem, this.imagem].filter(Boolean).map(m => m.delete().catch(() => {})));
  }

  apagada(local, id) {
    if (id !== local.mensagemId && id !== local.imagemId) return;
    if (id === local.mensagemId) this.mensagem = null;
    if (id === local.imagemId) this.imagem = null;
    this.assinatura = '';
    this.recriacoes = this.recriacoes.filter(t => Date.now() - t < 60000);
    this.recriacoes.push(Date.now());
    this.tentativa = Date.now() + 1500;
  }

  fila = Promise.resolve();

  atualizar(call, local, final = false) {
    const tarefa = this.fila.then(() => this.publicar(call, local, final));
    this.fila = tarefa.catch(() => {});
    return tarefa;
  }

  async publicar(call, local, final) {
    if (!final && (this.recriacoes.length > 3 || Date.now() < this.tentativa)) return;
    const assinatura = JSON.stringify([call.status, call.volume, call.musica, call.botsAtivos, call.dono.id, local.pagina,
      call.servidores.map(s => [s.chave, s.participantes.map(p => [p.id, p.nome, p.mudo])])]);
    const redesenhar = final || this.assinatura !== assinatura || Date.now() >= this.proxima;
    const fala = atividade(call.servidores);
    if (!redesenhar && this.ultimaFala === fala) return;
    this.tentativa = Date.now() + 1800;
    const canal = await canalPainel(local);
    if (!canal) return;
    const discord = local.plataforma === 'discord';
    const msg = this.mensagem || await buscar(canal, local, 'mensagemId');
    if (final && !msg) return;
    const { pagina, arquivo } = redesenhar || !msg
      ? await gerarPainelCall(call, local.pagina)
      : { pagina: organizar(call.servidores, local.pagina), arquivo: null };
    try {
      if (discord) {
        if ('isVoice' in canal) return;
        const payload = painelDiscord(call, pagina, arquivo, arquivo ? undefined : msg.attachments?.first()?.url);
        if (!arquivo) delete payload.files;
        this.mensagem = msg ? await msg.edit(arquivo ? { ...payload, attachments: [] } : payload) : await canal.send(payload);
        local.mensagemId = this.mensagem.id;
      } else {
        if (!('isVoice' in canal)) return;
        const painel = painelFluxer(call, pagina, arquivo);
        if (arquivo) {
          this.imagem ||= await buscar(canal, local, 'imagemId');
          const recriar = !this.imagem;
          if (local.plataforma === 'stoat') {
            this.imagem = await require('../../plataformas/stoat/voz').imagem(destino(local), this.imagem, painel.imagem);
          } else if (this.imagem) {
            await editarMensagem(destino(local), this.imagem.id, { content: painel.imagem.content, allowed_mentions: { parse: [] }, attachments: [{ id: 0, filename: 'call.png' }] }, painel.imagem.files);
          } else if (!final) {
            this.imagem = await canal.send(painel.imagem);
          }
          if (this.imagem) {
            local.imagemId = this.imagem.id;
            if (msg && recriar) {
              this.mensagem = null;
              local.mensagemId = null;
              await msg.delete().catch(() => {});
            }
          }
        }
        const texto = painel.mensagem || mensagemSegura('-# Conexão encerrada.');
        this.mensagem = msg && local.mensagemId ? msg : await canal.send(texto);
        const nova = this.mensagem.id !== local.mensagemId;
        local.mensagemId = this.mensagem.id;
        if (!nova && (redesenhar || fala !== this.ultimaFala || final || !this.assinatura)) await this.mensagem.edit(texto);
        if (nova) this.emojis = [];
        else if (!this.assinatura) {
          const anteriores = new Set(Object.keys(controles).map(a => reacaoDe(a, local.plataforma)));
          anteriores.add('❓');
          anteriores.add('⚙');
          anteriores.add('⚙️');
          if (local.plataforma === 'stoat') {
            for (const emoji of ['⏹', '⏸', '▶', '➡']) {
              anteriores.add(emoji);
              anteriores.add(emoji + '\uFE0F');
            }
          }
          this.emojis = [...anteriores].filter(e => this.mensagem.reactions?.cache?.get(e)?.me);
        }
        const emojis = painel.reacoes.map(r => reacaoDe(r.acao, local.plataforma));
        for (const emoji of this.emojis) {
          if (!emojis.includes(emoji)) await this.mensagem.removeReaction(emoji).catch(() => {});
        }
        const faltam = emojis.filter(e => !this.emojis.includes(e));
        const falhas = await reagir(local.plataforma, destino(local), local.mensagemId, faltam, e => this.mensagem.react(e));
        if (!falhas) this.emojis = emojis;
      }
    } catch (e) {
      if (ausente(e)) {
        this.mensagem = this.imagem = null;
        this.assinatura = '';
      }
      throw e;
    }
    this.ultimaFala = fala;
    if (arquivo) {
      this.assinatura = assinatura;
      this.proxima = Date.now() + 30000;
    }
  }
}

module.exports = { Publicacao, mensagemSegura };

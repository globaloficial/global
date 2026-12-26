const { conta } = require('./auxiliares');
const { fork } = require('node:child_process');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { log } = require('../../util/logger');

function sinalFluxer(local, canal, connectionId) {
  conta(local)?.sendToGateway(0, {
    op: 4,
    d: {
      guild_id: local.guildId, channel_id: canal, self_deaf: false, self_mute: false,
      mutation_id: randomUUID(), ...(connectionId ? { connection_id: connectionId } : {})
    }
  });
}

class Voz {
  canais = new Map();
  falando = new Set();
  filho = null;
  assinatura = '';
  reinicio = 0;

  iniciar() {
    if (this.filho || Date.now() < this.reinicio) return;
    const filho = fork(join(__dirname, 'audio/processo.js'), [], {
      execArgv: [], env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production' },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc']
    });
    this.filho = filho;
    filho.on('message', msg => {
      if (this.filho !== filho) return;
      const { chave, tipo, dados } = Object(msg);
      if (tipo === 'qualidade') {
        log.warn('CALL', 'Último minuto de áudio | interrupções de bots=' + dados.interrupcoes +
          ' | descartes de bots=' + dados.entrada + ' | descartes LiveKit=' + dados.saida +
          ' | atraso máximo do processo=' + dados.maiorAtraso + 'ms | Discord recebido=' +
          Math.round(dados.discord.amostras / 48) + 'ms | pacotes=' + dados.discord.pacotes +
          ' | cadência=' + Math.round(dados.discord.cadencia / 48) + 'ms | lacunas RTP=' + dados.discord.perdidos +
          ' | sem sequência=' + dados.discord.semRtp +
          ' | erros de recepção=' + dados.discord.erros + ' | compensação Opus=' +
          Math.round(dados.discord.compensadas / 48) + 'ms | ajuste de ritmo=' + Math.round(dados.estendidas / 48) + 'ms');
        return;
      }
      if (tipo === 'fala') {
        this.falando = new Set(dados);
        return;
      }
      const c = this.canais.get(chave);
      if (!c || c.falhou) return;
      try {
        if (tipo === 'entrar') sinalFluxer(c.local, c.local.canalId, null);
        if (tipo === 'gateway' && !c.adaptador?.sendPayload(dados)) c.falhou = true;
        if (tipo === 'incompativel') {
          this.configurar([], 0, 0);
          this.remover(chave);
          this.canais.set(chave, { local: c.local, espera: Infinity, incompativel: true });
          log.warn('CALL', 'Canal Fluxer com E2EE incompatível em ' + chave);
          return;
        }
        if (tipo === 'pronto') {
          c.pronto = true;
          c.tentativas = 0;
        }
        if (tipo === 'aguardando') {
          c.pronto = false;
          c.limite = Date.now() + 25000;
        }
        if (tipo === 'falha') c.falhou = true;
        if (c.falhou || tipo === 'aguardando') this.configurar([], 0, 0);
      } catch {
        c.falhou = true;
      }
    });
    const caiu = () => {
      if (this.filho !== filho) return;
      log.warn('CALL', 'O processo de voz parou. Nova tentativa em 15 segundos.');
      this.reinicio = Date.now() + 15000;
      this.fechar();
    };
    filho.once('error', caiu);
    filho.once('exit', caiu);
  }

  enviar(chave, tipo, dados) {
    const filho = this.filho;
    if (filho?.connected) filho.send({ chave, tipo, dados }, erro => {
      if (erro && this.filho === filho) filho.kill();
    });
  }

  abrir(local, tentativas) {
    const { chave, plataforma, guildId, canalId } = local;
    const c = { local, tentativas, limite: Date.now() + 30000, pronto: false, falhou: false, adaptador: null };
    this.canais.set(chave, c);
    if (local.vozId && !conta(local)) { c.falhou = true; return; }
    if (plataforma === 'discord') {
      const guild = conta(local)?.guilds.cache.get(guildId);
      if (!guild) { c.falhou = true; return; }
      c.adaptador = guild.voiceAdapterCreator({
        onVoiceServerUpdate: dados => this.enviar(chave, 'servidor', dados),
        onVoiceStateUpdate: dados => {
          if (dados.channel_id !== canalId) {
            this.configurar([], 0, 0);
            c.falhou = true;
            return;
          }
          this.enviar(chave, 'estado', dados);
        },
        destroy: () => { c.falhou = true; }
      });
    }
    this.enviar(chave, 'abrir', { chave, plataforma, guildId, canalId });
    if (plataforma === 'stoat') {
      require('../../plataformas/stoat/voz').credenciais(canalId).then(dados => {
        if (this.canais.get(chave) === c && !c.falhou) this.enviar(chave, 'servidor', dados);
      }).catch(() => { c.falhou = true; });
    }
  }

  estadoFluxer(dados, vozId = '') {
    const canal = this.canais.get('fluxer:' + dados.guild_id);
    if (!canal || (canal.local.vozId || '') !== vozId || dados.user_id !== conta(canal.local)?.user?.id || canal.espera || !canal.pronto) return;
    if (dados.connection_id && canal.conexao && dados.connection_id !== canal.conexao) return;
    if (dados.channel_id !== canal.local.canalId) {
      this.configurar([], 0, 0);
      canal.falhou = true;
    }
  }

  servidorFluxer(dados, vozId = '') {
    for (const [chave, c] of this.canais) {
      if ((c.local.vozId || '') !== vozId || c.local.plataforma !== 'fluxer' || c.espera || c.falhou) continue;
      if (dados.guild_id && dados.guild_id !== c.local.guildId) continue;
      if (dados.channel_id && dados.channel_id !== c.local.canalId) continue;
      if (!dados.guild_id && !dados.channel_id) continue;
      if (dados.connection_id && c.conexao === dados.connection_id && c.pronto) return;
      c.conexao = dados.connection_id;
      this.enviar(chave, 'servidor', dados);
      return;
    }
  }

  remover(chave) {
    const c = this.canais.get(chave);
    if (!c) return;
    this.canais.delete(chave);
    if (c.espera) return;
    this.enviar(chave, 'fechar', null);
    try {
      if (c.adaptador) {
        c.adaptador.sendPayload({ op: 4, d: { guild_id: c.local.guildId, channel_id: null, self_deaf: false, self_mute: false } });
        c.adaptador.destroy();
      } else if (c.local.plataforma === 'fluxer') sinalFluxer(c.local, null, c.conexao);
    } catch {
      log.warn('CALL', 'Gateway indisponível ao sair da voz.');
    }
  }

  configurar(canais, volume, musica) {
    const dados = { canais, volume, musica };
    const assinatura = JSON.stringify(dados);
    if (!this.filho || this.assinatura === assinatura) return;
    this.assinatura = assinatura;
    this.enviar('', 'configurar', dados);
    if (!canais.length) this.falando.clear();
  }

  sincronizar(locais) {
    this.iniciar();
    if (!this.filho) return false;
    this.enviar('', 'pulso', null);
    for (const chave of this.canais.keys()) if (!locais.some(s => s.chave === chave)) this.remover(chave);
    for (const local of locais) {
      const c = this.canais.get(local.chave);
      if (!c || (c.espera && c.espera <= Date.now())) this.abrir(local, c?.tentativas || 0);
      else if (!c.espera && (c.falhou || (!c.pronto && Date.now() > c.limite))) {
        this.remover(local.chave);
        const espera = Date.now() + Math.min(60000, 3000 * 2 ** c.tentativas);
        this.canais.set(local.chave, { espera, local, tentativas: c.tentativas + 1 });
        log.warn('CALL', 'Tentando reconectar em ' + local.chave);
      }
    }
    return locais.every(s => this.canais.get(s.chave)?.pronto);
  }

  fechar() {
    for (const chave of this.canais.keys()) this.remover(chave);
    const filho = this.filho;
    this.filho = null;
    this.assinatura = '';
    this.falando.clear();
    if (filho && !filho.killed) filho.kill();
  }
}

module.exports = { Voz };

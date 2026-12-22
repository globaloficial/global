const api = require('./api');
const dados = require('./dados');
const Topico = require('../../models/Topico');

const ENVIAR = 1 << 22;

function titulo(nome) {
  const partes = nome.split(' | ');
  const autor = partes.length > 1 ? ' | ' + partes.pop() : '';
  const sufixo = Array.from(autor).slice(0, 22);
  return [...Array.from(partes.join(' | ')).slice(0, 32 - sufixo.length), ...sufixo].join('');
}

function publico(canal) {
  return canal?.channel_type === 'TextChannel' && !canal.nsfw &&
    !canal.default_permissions?.d && !canal.default_permissions?.a &&
    !Object.keys(canal.role_permissions || {}).length;
}

async function criar(destino, nome, grupoId, ponteId) {
  if (!dados.meuId()) return;
  const { canalId: canalPaiId, guildId, plataforma } = destino;
  const pai = await dados.obterCanal(canalPaiId);
  if (!publico(pai) || pai.server !== guildId || (await dados.obterServidor(guildId)).nsfw) return;
  const descricao = 'Global · ' + grupoId;
  const c = await api.requisitar('POST', '/servers/' + guildId + '/channels', {
    corpo: { type: 'Text', name: titulo(nome), description: descricao }
  });
  try {
    await Topico.create({ plataforma, guildId, canalPaiId, canalId: c._id, grupoId, ponteId });
    dados.guardarCanal(c);
  } catch (e) {
    await api.requisitar('DELETE', '/channels/' + c._id);
    throw e;
  }
}

async function abrir(copia) {
  const { canalId, guildId, grupoId } = copia;
  const canal = await api.obterCanalApi(canalId);
  if (canal.server !== guildId || canal.description !== 'Global · ' + grupoId || canal.nsfw) return null;
  const rota = '/channels/' + canalId;
  return {
    delete: () => api.requisitar('DELETE', rota),
    async edit(alteracoes) {
      if (alteracoes.name) await api.requisitar('PATCH', rota, { corpo: { name: titulo(alteracoes.name) } });
      if ('archived' in alteracoes || 'locked' in alteracoes) {
        const origem = await Topico.findOne({ grupoId, canalId: grupoId.split(':')[1] }).lean();
        if (!origem) return;
        const bloqueio = origem.arquivado || origem.bloqueado;
        const regra = canal.default_permissions || {};
        const deny = BigInt(regra.d || 0);
        const enviar = BigInt(ENVIAR);
        await api.requisitar('PUT', rota + '/permissions/default', {
          corpo: { permissions: { allow: regra.a || 0, deny: Number(bloqueio ? deny | enviar : deny & ~enviar) } }
        });
      }
    }
  };
}

async function vinculo(canal) {
  if (!canal?.description?.startsWith('Global · ')) return null;
  const copia = await Topico.findOne({ plataforma: 'stoat', canalId: canal._id, guildId: canal.server }).lean();
  if (!copia || canal.description !== 'Global · ' + copia.grupoId) return null;
  if (!publico(await dados.obterCanal(copia.canalPaiId))) return null;
  return { id: canal._id, type: 11, parentId: copia.canalPaiId };
}

module.exports = { criar, abrir, vinculo, titulo, publico };

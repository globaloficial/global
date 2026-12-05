function ehSnowflake(valor) {
  return typeof valor === 'string' && /^\d{15,25}$/.test(valor);
}

function ehUlid(valor) {
  return typeof valor === 'string' && /^[0-9A-HJKMNP-TV-Z]{26}$/.test(valor);
}

function ehIdDeEntidade(valor) {
  return ehSnowflake(valor) || ehUlid(valor);
}

function extrairId(token) {
  if (!token) return null;
  const m = token.match(/^<@!?(\d{15,25}|[0-9A-HJKMNP-TV-Z]{26})>$/);
  if (m) return m[1];
  return ehSnowflake(token) || /^[0-9A-HJKMNP-TV-Z]{26}$/.test(token) ? token : null;
}

function idDoServidor(message) {
  return message.guildId || (message.guild ? message.guild.id : null);
}

module.exports = { ehSnowflake, ehUlid, ehIdDeEntidade, extrairId, idDoServidor };

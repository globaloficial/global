<div align="center">

<img src=".github/assets/readme/hero.png?v=7d5b71d" alt="Mensagens do Fluxer, do Discord e do Stoat chegando ao mesmo tempo em notebook, computador, celular e tablet" width="860">

<br>
<br>

[![Site](https://img.shields.io/badge/site-globalbot.site-0330ef?style=flat-square&labelColor=0B0B0B)](https://globalbot.site)
[![Node.js](https://img.shields.io/badge/Node.js-22.12%2B-0330ef?style=flat-square&labelColor=0B0B0B&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![MongoDB](https://img.shields.io/badge/MongoDB-0330ef?style=flat-square&labelColor=0B0B0B&logo=mongodb&logoColor=white)](https://www.mongodb.com)
[![Licença](https://img.shields.io/badge/licen%C3%A7a-PolyForm%20Noncommercial-0330ef?style=flat-square&labelColor=0B0B0B)](LICENSE)

</div>

---

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/t-sobre.png?v=7d5b71d"><img src=".github/assets/readme/t-sobre-light.png?v=7d5b71d" alt="Sobre o Global" height="60"></picture>

<br>

O Global junta comunidades do <a href="https://fluxer.app">Fluxer</a>, do Discord e do Stoat num mesmo chat.<br>
Cada servidor escolhe um canal, e o que é escrito ali aparece nos canais dos outros.<br>
Editar, apagar e responder também funciona entre os servidores.

<br>

<sub>Este repositório é o bot. O site fica em <a href="https://github.com/globaloficial/global_site">globaloficial/global_site</a>.</sub>

</div>

---

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/t-funciona.png?v=7d5b71d"><img src=".github/assets/readme/t-funciona-light.png?v=7d5b71d" alt="Como funciona" height="60"></picture>

<br>

| Etapa | O que acontece |
| :---: | --- |
| **1** | Alguém escreve no canal global do servidor |
| **2** | A mensagem passa pelos filtros: links, convites, spam, palavras e NSFW |
| **3** | O vínculo é guardado no MongoDB, para sincronizar edições e exclusões |
| **4** | Emojis e menções são convertidos para a plataforma de destino |
| **5** | Cada plataforma tem a sua fila, com limite de requisições |
| **6** | O bot envia com o nome e o avatar de quem escreveu |

<sub>O Global precisa de <b>Gerenciar Webhooks</b> no canal conectado. Sem isso, a mensagem não chega e o bot avisa no canal.</sub>

</div>

---

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/t-pontes.png?v=7d5b71d"><img src=".github/assets/readme/t-pontes-light.png?v=7d5b71d" alt="Pontes privadas" height="60"></picture>

<br>

Quem não quer usar o chat global pode ligar canais de servidores amigos, entre Fluxer, Discord e Stoat.<br>
As mensagens ficam só dentro da ponte.

<br>

| Comando | O que faz |
| --- | --- |
| `g.ponte criar [nome]` | Cria a ponte com o canal atual e gera um código |
| `g.ponte entrar <código>` | Liga o canal atual a uma ponte |
| `g.ponte listar` | Mostra as pontes do servidor |
| `g.ponte sair` | Tira o canal atual da ponte |
| `g.ponte remover <código> <id>` | O dono tira outro servidor da ponte |
| `g.ponte encerrar <código>` | O dono apaga a ponte |

<sub>Até 10 servidores por ponte. Um canal não pode estar no chat global e em uma ponte ao mesmo tempo.</sub>

## Salas de voz em beta

Entre em um canal de voz do Discord ou do Fluxer, use `g.call criar` e indique o canal. Passe o código do painel a quem vai conectar o outro servidor com `g.call entrar <código>`. Qualquer membro com acesso ao canal pode conectar o servidor. Quem está nele pode ouvir a sala.

Para compartilhar voz, nome e avatar, clique em **Permitir em todas** no Discord ou use a reação de confirmação no Fluxer. A escolha fica salva por conta de cada plataforma e inclui chamadas futuras e novos servidores, mesmo depois de reiniciar o Global. Sem essa escolha, você pode ouvir. Para parar em todas as salas, use **Revogar**, a reação de fechar ou `g.call revogar` mesmo fora da call.

- `g.call info` abre o painel. O dono controla a pausa, os volumes e o encerramento por botões e formulários no Discord ou por reações e respostas no Fluxer.
- `g.call listar` mostra os servidores. Veja como transferir a sala, remover ou bloquear servidores em `g.call gerenciar`. Administradores podem desconectar o próprio servidor com `g.call sair`.
- O Global retransmite o áudio de todos os outros bots de voz, inclusive bots que não tocam música. O dono pode desligar esse áudio na sala com `g.call musica off` e religar com `g.call musica on`. O volume dos bots é independente do volume das pessoas.
- O beta aceita três salas simultâneas, uma por servidor, até cinco servidores por sala e 20 pessoas. Acima disso o áudio pausa. Após cinco minutos sem pessoas, a sala é encerrada.

O Global precisa ver o canal, conectar, falar, enviar mensagens e anexos e ler o histórico. No Fluxer, permita adicionar reações e gerenciar mensagens para limpar os controles. Use uma instância do bot com MongoDB, suporte a processos filhos, módulos nativos e tráfego de voz. A reinicialização tenta recuperar os painéis e as configurações. A ponte transmite áudio, sem vídeo ou compartilhamento de tela. Canais do Fluxer que exigem chave E2EE são incompatíveis.

Antes de liberar, teste em dois servidores privados o áudio nos dois sentidos, a revogação, a pausa, a exclusão do painel e a recuperação após reiniciar o bot.

</div>

---

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/t-comandos.png?v=7d5b71d"><img src=".github/assets/readme/t-comandos-light.png?v=7d5b71d" alt="Comandos" height="60"></picture>

<br>

No Discord os comandos também existem como slash. É preciso ter a permissão <b>Gerenciar Canais</b>.

<br>

| Comando | O que faz |
| --- | --- |
| `g.conectar` · `g.desconectar` | Define ou remove o canal do chat global |
| `g.pausar` · `g.retomar` | Pausa e retoma a conexão |
| `g.config` | Mostra o estado da conexão, do webhook e dos filtros |
| `g.automod` | Ajusta os filtros automáticos |
| `g.ponte` | Cria e gerencia pontes privadas |
| `g.perfil` | Perfil do usuário e suas badges |
| `g.report` | Envia uma mensagem para a moderação |
| `g.botinfo` · `g.ping` · `g.ajuda` | Informações, latência e lista de comandos |

</div>

---

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/t-instalacao.png?v=7d5b71d"><img src=".github/assets/readme/t-instalacao-light.png?v=7d5b71d" alt="Instalação" height="60"></picture>

<br>

Requer Node.js 22.12+ ou Bun, um MongoDB em execução e o token de um bot do Fluxer.

</div>

```sh
git clone https://github.com/globaloficial/global
cd global
bun install
cp .env.example .env
```

<div align="center">

| Variável | Obrigatória | Padrão |
| --- | :---: | --- |
| `TOKEN` | Sim | nenhum |
| `MONGODB_URI` | Não | `mongodb://127.0.0.1:27017/global` |
| `DISCORD_TOKEN` | Não | vazio, e a ponte com o Discord fica desligada |
| `STOAT_TOKEN` | Não | vazio, e a ponte com o Stoat fica desligada |
| `LOGS_WEBHOOK_URL` | Não | vazio, e os logs do Global em webhook ficam desligados |
| `NSFW_URL` | Não | `http://localhost:3000` |
| `NSFW_API_KEY` | Não | vazio |
| `ENTREGA_CONCORRENCIA` | Não | `10` |
| `ENTREGA_REQS_POR_SEGUNDO` | Não | `35` |
| `DISCORD_CONCORRENCIA` | Não | `10` |
| `DISCORD_REQS_POR_SEGUNDO` | Não | `30` |

</div>

> Se o serviço NSFW estiver fora do ar, as mídias são bloqueadas. Ajuste o `NSFW_URL` ou deixe o serviço rodando.

Para o Discord, ative a **Message Content Intent** no [Developer Portal](https://discord.com/developers/applications). O bot também precisa de **Gerenciar Webhooks** e **Gerenciar Mensagens** nos canais conectados.

Para o Stoat, crie um bot nas configurações da sua conta e coloque o token em `STOAT_TOKEN`. O bot precisa das permissões de enviar mensagens, inserir embeds, enviar arquivos, reagir, gerenciar mensagens e **Masquerade** nos canais conectados.

---

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/t-execucao.png?v=7d5b71d"><img src=".github/assets/readme/t-execucao-light.png?v=7d5b71d" alt="Execução" height="60"></picture>

</div>

```sh
bun index.js
```

Com Node.js, passe o arquivo de ambiente explicitamente:

```sh
node --env-file=.env index.js
```

---

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/t-desenvolvimento.png?v=7d5b71d"><img src=".github/assets/readme/t-desenvolvimento-light.png?v=7d5b71d" alt="Desenvolvimento" height="60"></picture>

</div>

```sh
bun run lint
bun run typecheck
bun run test
```

---

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/t-estrutura.png?v=7d5b71d"><img src=".github/assets/readme/t-estrutura-light.png?v=7d5b71d" alt="Estrutura" height="60"></picture>

</div>

```
global/
├── index.js
├── migrations/
├── listas/
├── src/
│   ├── commands/        conexao, geral, staff e dono
│   ├── events/          eventos do Fluxer
│   ├── plataformas/     adaptadores do Fluxer, do Discord e do Stoat
│   ├── services/        filtros, retransmissão, sincronização, pontes e entrega
│   ├── models/          Guild, MensagemGlobal, Ponte e outros
│   ├── handlers/        carregamento e execução de comandos
│   └── util/
└── test/
```

---

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/t-adicionar.png?v=7d5b71d"><img src=".github/assets/readme/t-adicionar-light.png?v=7d5b71d" alt="Adicione ao seu servidor" height="60"></picture>

<br>

<a href="https://fluxer.com/oauth2/authorize?client_id=1562253521942745089&scope=bot&permissions=4503600164629568"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/c-fluxer.png?v=7d5b71d"><img src=".github/assets/readme/c-fluxer-light.png?v=7d5b71d" alt="Adicionar o Global ao Fluxer" width="280"></picture></a>&nbsp;&nbsp;
<a href="https://discord.com/oauth2/authorize?client_id=1570965038087413971&permissions=2252764571102209&integration_type=0&scope=applications.commands+bot"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/c-discord.png?v=7d5b71d"><img src=".github/assets/readme/c-discord-light.png?v=7d5b71d" alt="Adicionar o Global ao Discord" width="280"></picture></a>&nbsp;&nbsp;
<a href="https://stoat.chat/bot/01M7ZPBRQA2YZXZMYHFF1D65P6"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/c-stoat.png?v=7d5b71d"><img src=".github/assets/readme/c-stoat-light.png?v=7d5b71d" alt="Adicionar o Global ao Stoat" width="280"></picture></a>

</div>

---

<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/readme/t-licenca.png?v=7d5b71d"><img src=".github/assets/readme/t-licenca-light.png?v=7d5b71d" alt="Privacidade e licença" height="60"></picture>

<br>

A política de privacidade está em <a href="PRIVACIDADE.md">PRIVACIDADE.md</a>.<br>
Distribuído sob a <a href="LICENSE">PolyForm Noncommercial 1.0.0</a>.

<br>

[![Criado por](https://img.shields.io/badge/criado%20por-xMqR-0330ef?style=flat-square&labelColor=0B0B0B)](https://github.com/xMqRs)
[![Apoio](https://img.shields.io/badge/apoio-Joao-0330ef?style=flat-square&labelColor=0B0B0B)](https://github.com/j6aoo)

</div>

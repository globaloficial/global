# Política de Privacidade do Global

Última atualização: 21 de dezembro de 2026.

O Global é um bot do [Fluxer](https://fluxer.app) criado para o público brasileiro. Ele conecta comunidades em um chat global: o que alguém escreve no canal conectado de um servidor é retransmitido para os canais conectados dos outros servidores.

## Quem opera o bot

- Operador: xMqR, responsável pelo projeto Global-APP.
- Contato para qualquer assunto desta política: contato.xmqr@gmail.com
- Código aberto: https://github.com/Global-APP/global

## O que o bot coleta e por quanto tempo

| Dado | Para que serve | Por quanto tempo |
| --- | --- | --- |
| Mensagens enviadas no canal global: texto, anexos, figurinhas, nome, avatar, ID do autor, nome e ícone do servidor | Retransmitir mensagens e moderar o chat público | Para moderação, o Global guarda por até 7 dias o texto e os links das mensagens públicas, o horário, a plataforma, os dados do autor e do servidor e o tipo de anexo. Só a equipe acessa o histórico. Os arquivos e as mensagens de pontes privadas ficam de fora. As cópias nos canais seguem as regras de cada servidor e plataforma. |
| Vínculo entre original e cópias: IDs da mensagem, do canal, do servidor e do autor, e a hora | Sincronizar edição, exclusão e resposta, e permitir denúncias | 7 dias, depois apagado automaticamente |
| Perfil do usuário: ID, selos (badges), selo escolhido e se é da equipe | Mostrar selos e o perfil | Até o usuário pedir a exclusão |
| Configuração do servidor: ID do servidor, ID do canal conectado, pausa, filtros, cor, ícone, modo de envio, dados do webhook e identificadores do painel de configuração | Fazer o chat global funcionar naquele servidor | Até a exclusão ser pedida pelo servidor |
| Bloqueios: ID do usuário ou do servidor, motivo, quem bloqueou e quando | Moderação do chat global | Até o bloqueio ser removido ou a exclusão ser pedida |
| Salas de voz, código, início, canais, servidores, IDs de painéis, dados do dono, volumes, bloqueios e opção de áudio dos bots | Manter a sala e recuperar a conexão após reinícios | Até o encerramento da sala |
| Registros (logs) do bot: nome de usuário, ID, nome e ID do servidor, IDs de canal, comandos usados, erros e horários. Os logs não guardam o texto das mensagens | Corrigir erros e investigar abusos | 30 dias, depois apagados automaticamente |
| Denúncias feitas com `g.report`: conteúdo da mensagem denunciada, link da mídia, motivo, ID de quem denunciou e do denunciado | Moderação | Ficam no canal privado da equipe e são apagadas em até 90 dias |

O bot lê os comandos (prefixo `g.`) e as mensagens do canal conectado. Na DM do Stoat, o Global identifica o comando g.vincular e envia um código de uso único. O código fica em memória por até três minutos. O vínculo guarda IDs, nomes e preferências de badges até a desvinculação. O perfil público do Stoat exibe nome, avatar, nome de usuário com a tag de quatro dígitos, mês e ano de criação da conta e total de mensagens enviadas pelo Stoat no Global. Ele não lista contas vinculadas ou servidores.

## Salas de voz

Ao conectar um canal ou entrar em uma chamada conectada, o Global avisa no chat quais servidores fazem parte da sala. A voz dos participantes é retransmitida automaticamente depois do aviso, inclusive para servidores que entrarem durante a conversa. Quem já está no canal também participa. Para apenas ouvir, mantenha o microfone silenciado. Para deixar de participar, saia do canal.

O painel fica no canal em que a sala foi criada ou conectada. Quem tem acesso a esse canal pode ver o código da sala, nome, avatar, servidor e indicação de fala dos participantes. Quando um membro pede uma cópia, o Global tenta removê-la após um minuto. O painel principal acompanha a chamada.

O Global processa o áudio em memória para retransmissão em tempo real, sem gravar as conversas. O áudio de todos os outros bots no canal, inclusive de bots que não tocam música, é retransmitido automaticamente. O dono pode desligá-lo para a sala em **Gerenciar** no painel. Avisos, mensagens e imagens do painel ficam sujeitos às regras das plataformas e dos servidores.

## Arquivos, imagens e figurinhas

Como as mensagens são entregues por webhook, o bot baixa os anexos temporariamente na memória (até 4 arquivos de 8 MB) e os reenvia. Os arquivos não são gravados em disco nem no banco de dados. O que não couber nesse limite é enviado como link.

## Verificação de conteúdo impróprio (NSFW)

Toda imagem, vídeo e figurinha enviada no chat global é verificada antes de ser retransmitida. Para isso, o bot envia o **endereço (URL) da mídia** para um serviço externo de verificação, operado por Mubi, em `nsfw.mubilop.com`. O serviço acessa a mídia, analisa e devolve uma pontuação. Nenhum texto de mensagem, nome ou ID de usuário é enviado a esse serviço. O serviço não salva mídias.

Mídias consideradas impróprias são bloqueadas e não são retransmitidas.

## Conteúdo adulto e menores de idade

O chat global é compartilhado entre comunidades que podem ter menores de idade. Por isso:

- Canais e servidores marcados como 18+ no Fluxer não podem ser conectados ao chat global, e as mensagens enviadas deles não são retransmitidas.
- O filtro de palavras vem ligado por padrão nos servidores conectados.
- Mídia sexual ou imprópria é bloqueada em toda a rede, independentemente da configuração do servidor.

## Com quem compartilhamos

- Nas salas de voz do Discord, Fluxer e Stoat, compartilhamos os dados descritos acima com os servidores da sala.
- No chat global do Fluxer, Discord ou Stoat, compartilhamos as mensagens do chat global, com nome, avatar e nome/ícone do servidor de origem, como o próprio chat já exige.
- Com o serviço de verificação NSFW descrito acima.
- Não vendemos dados e não os usamos para publicidade.
- O banco de dados do bot fica em um servidor controlado pelo operador.

## Seus direitos e como pedir a exclusão

Você pode pedir acesso, correção ou exclusão dos dados que o Global guarda sobre você ou sobre o seu servidor, conforme a Lei Geral de Proteção de Dados (LGPD). Escreva para o contato acima informando o seu ID de usuário ou o ID do servidor. Respondemos em até 15 dias.

Para parar de ser retransmitido, o servidor pode usar `g.desconectar`. Mensagens já enviadas continuam nos servidores de destino, e a exclusão delas depende dos moderadores desses servidores.

## Mudanças

Podemos atualizar esta política. A data no topo mostra a última versão, e o histórico fica no repositório do projeto.

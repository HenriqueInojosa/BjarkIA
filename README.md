# Bjarki IA 🏝️

O Bjarki é um bonequinho 3D que vive numa ilha. A ideia do projeto é que, com o tempo, uma IA (o Claude) decida sozinha o que ele constrói, e a ilha vá crescendo.

## O que tem aqui

```
public/
  index.html      → a ilha do Bjarki (página principal do site) + painel "Cérebro do Bjarki"
  bjarki_3d.html  → o Bjarki sozinho, para ver o personagem de perto
  bjarki.js       → o modelo 3D e as animações do Bjarki (usado pelas duas páginas)
cerebro/
  servidor.py     → o cérebro: servidor local que pergunta ao Claude o que o Bjarki faz
  requirements.txt→ bibliotecas Python que o cérebro usa
  memoria.json    → (criado sozinho) diário, resumo, objetivo, objetos e onde cada coisa está. Fica só no seu PC
.env.example      → modelo do arquivo .env (onde fica a sua chave da API)
firebase.json     → configuração do Firebase Hosting (diz que o site está na pasta public/)
.gitignore        → arquivos que o Git deve ignorar (inclusive o .env com a chave da API)
```

## Ver no seu computador

Abra `public/index.html` no navegador (dois cliques no arquivo). Se algo não carregar, rode um servidorzinho local:

```powershell
npx serve public
```

e abra o endereço que aparecer (normalmente http://localhost:3000).

## Testar o cérebro (Claude decidindo o que o Bjarki faz) no seu PC

Aqui o Bjarki deixa de sortear e passa a **pensar com o Claude**: ele recebe o mapa da ilha e a memória dele,
inventa um objetivo e devolve um plano de 1 a 5 passos (andar, falar, fazer cara, gesto, **inventar qualquer objeto
juntando peças** e **agir com os objetos**: pegar, guardar, entrar, navegar, usar). Veja "Liberdade de criar e de agir"
mais abaixo. Tudo no PowerShell, dentro da pasta do projeto.

### Passo 1: instalar o Python (só uma vez)

1. Baixe o Python 3 em https://www.python.org/downloads/ e instale.
   **Importante:** na primeira tela, marque a caixinha **"Add python.exe to PATH"**.
2. Feche e abra o PowerShell de novo e confira:
   ```powershell
   python --version
   ```
   Deve aparecer algo como `Python 3.13.x`.

### Passo 2: instalar as bibliotecas do cérebro (só uma vez)

```powershell
python -m pip install -r cerebro\requirements.txt
```

### Passo 3: testar SEM gastar nada (modo ensaio)

```powershell
python cerebro\servidor.py --ensaio
```

O navegador abre sozinho em http://localhost:8000. No canto aparece o painel **Cérebro do Bjarki** escrito
"modo ensaio (grátis)": ele segue um roteiro de teste (cria uma vara, um suporte, um barco e vai pescar), sem chamar a API.
Para desligar o servidor, clique no PowerShell e aperte **Ctrl+C**.

### Passo 4: criar a chave da API (só uma vez)

1. Entre em https://console.anthropic.com e crie sua conta.
2. Em **Billing**, coloque créditos (o mínimo, uns US$ 5, já dá para testar bastante).
3. Em **API Keys**, clique em **Create Key**, dê um nome (ex.: `bjarki-local`) e copie a chave (começa com `sk-ant-`).
   Ela só aparece uma vez.
4. Na pasta do projeto, crie o arquivo `.env` copiando o modelo:
   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```
   No Bloco de Notas, troque `cole-sua-chave-aqui` pela sua chave e salve.
   **Nunca** cole a chave no chat, no código ou no GitHub. O `.env` já está no `.gitignore`.

### Passo 5: ligar o cérebro de verdade

```powershell
python cerebro\servidor.py
```

Agora o Claude decide. No painel você vê o que ele está **pensando**, o **objetivo** dele, o **diário** e quanto já
gastou. Pela caixinha **"Falar com o Bjarki..."** você conversa com ele (ele responde, mas continua livre).
O botão **Cérebro IA** liga e desliga (desligado = volta para o sorteio, sem gastar).

A memória fica em `cerebro\memoria.json`. Para ele "nascer de novo", apague esse arquivo.

### Liberdade de criar e de agir

Não existe nada pronto no código: nem "barco", nem "pescar". O Bjarki tem só **peças** e **verbos**, e combina do jeito dele.

**Peças** (para montar qualquer objeto):

| Forma | Para que serve |
|---|---|
| `bloco`, `cilindro`, `cone`, `piramide`, `esfera`, `capsula` | formas simples, esticadas pelo tamanho |
| `torus` | anel ou roda (molinete, pneu, argola) |
| `torno` | gira um perfil, como um vaso no torno (garrafa, sino, corpo de peixe) |
| `extrusao` | um contorno 2D com espessura (casco de barco, telhado, bandeira, rabo de peixe) |
| `tubo` | um cano que faz curvas passando por pontos (vara, linha de pesca, corrimão, alça) |

Cada peça também tem **acabamento** (fosco, brilhante, metal, vidro, luz), pode **girar/balançar/pulsar/flutuar**
e pode aparecer só num **estado** do objeto (a chama só quando a fogueira está "acesa").

**Objetos** têm nome, para que servem, tipo (`fixo`, `carregavel`, `veiculo_terra`, `barco`) e **lugares**: pontos onde
dá para **guardar** uma coisa (gancho do suporte, dentro da caixa), **sentar** (banco do barco) ou **ficar em pé**.

**Verbos**: `pegar`, `colocar` (num lugar), `largar`, `entrar`, `sair`, `mover` (o veículo em que ele está) e `usar`
(um movimento como lançar, puxar, bater... tentando alguma coisa; se for difícil, o mundo sorteia se deu certo, e o
resultado pode mudar o estado do objeto ou criar um objeto novo, como um peixe). Assim, "pescar" vira:
`pegar(vara)` → `entrar(barco, banco)` → `mover(mar)` → `usar(vara, lançar)` → ganhou um peixe.

**Memória compacta**: o Claude não recebe as peças dos objetos (só nome, tipo, onde está e os lugares), e quando o
diário passa de 24 anotações ele mesmo escreve um **resumo** e as antigas são apagadas. Onde cada coisa está fica
salvo em `cerebro\memoria.json`, então ao reabrir a ilha está tudo no mesmo lugar (até a vara no gancho).

O **modo ensaio** (`python cerebro\servidor.py --ensaio`) agora mostra tudo isso de graça: ele cria um suporte de varas,
uma caixa de peixes, uma vara, um barquinho, sai para pescar e guarda o peixe na caixa. O ensaio usa outra memória
(`cerebro\memoria_ensaio.json`), que começa do zero toda vez, para não bagunçar a ilha de verdade.

### Quanto custa

Cada "pensamento" (um plano de 1 a 5 passos, que dura mais ou menos 1 a 2 minutos na tela) gasta mais ou menos
(uns 6 a 8 mil tokens de entrada e 2 a 4 mil de saída; quando ele cria um objeto grande, a saída fica maior):

| Modelo (no `.env`) | Por pensamento | 1 hora com a ilha aberta (~30 pensamentos) |
|---|---|---|
| `claude-opus-5-5` (padrão) | ~US$ 0,06 a 0,12 | ~US$ 1,80 a 3,60 (a trava para em US$ 1,00) |
| `claude-sonnet-5-5` | ~US$ 0,03 a 0,06 | ~US$ 0,90 a 1,80 |
| `claude-haiku-5-5` | ~US$ 0,002 a 0,003 | ~US$ 0,06 a 0,09 |

Se você testar uns 15 minutos por dia (~10 pensamentos), dá uns **US$ 0,90 por mês com o Haiku** ou **US$ 18 a 36 com o Opus**.
Travas de segurança: o servidor para depois de `LIMITE_PENSAMENTOS` (30 por padrão) ou de gastar `LIMITE_DOLARES`
(US$ 1,00 por padrão), o que vier primeiro, cada vez que você liga. Ele só pensa com a aba da ilha **visível**, e desliga
sozinho se der erro. O gasto real aparece no painel e no PowerShell.

## Colocar na internet (Firebase Hosting)

```powershell
npm install -g firebase-tools
firebase login
firebase use --add      # escolha o seu projeto do Firebase
firebase deploy --only hosting
```

O link do site aparece no final, algo como `https://SEU-PROJETO.web.app`.

## Segurança

A chave da API do Claude **nunca** entra neste repositório nem no site. Ela vai ficar num arquivo `.env` (que o Git ignora) ou nos segredos do servidor.

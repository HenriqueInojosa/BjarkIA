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
  memoria.json    → (criado sozinho) diário, objetivo e construções do Bjarki. Fica só no seu PC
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
inventa um objetivo e devolve um plano de 1 a 5 passos (andar, falar, fazer cara, gesto e **construir qualquer
coisa juntando peças** como bloco, cilindro, cone e esfera). Tudo no PowerShell, dentro da pasta do projeto.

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
"modo ensaio (grátis)": ele anda e constrói uma torrezinha de teste, sem chamar a API.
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

### Quanto custa

Cada "pensamento" (um plano de 1 a 5 passos, que dura mais ou menos 1 a 2 minutos na tela) gasta mais ou menos:

| Modelo (no `.env`) | Por pensamento | 1 hora com a ilha aberta (~30 pensamentos) |
|---|---|---|
| `claude-opus-5-5` (padrão) | ~US$ 0,04 a 0,08 | ~US$ 1,20 a 2,40 |
| `claude-sonnet-5-5` | ~US$ 0,02 a 0,04 | ~US$ 0,60 a 1,20 |
| `claude-haiku-5-5` | ~US$ 0,002 | ~US$ 0,06 |

Se você testar uns 15 minutos por dia com o Opus (~10 pensamentos), dá uns **US$ 12 a 24 por mês**. Travas de segurança:
o servidor para depois de `LIMITE_PENSAMENTOS` (30 por padrão) ou de gastar `LIMITE_DOLARES` (US$ 1,00 por padrão),
o que vier primeiro, cada vez que você liga. Ele só pensa com a aba da ilha **visível**, e desliga sozinho se der erro. O gasto real aparece no painel e no PowerShell.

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

# Bjarki IA 🏝️

O Bjarki é um bonequinho 3D que vive numa ilha. A ideia do projeto é que, com o tempo, uma IA (o Claude) decida sozinha o que ele constrói, e a ilha vá crescendo.

## O que tem aqui

```
public/
  index.html      → a ilha do Bjarki (página principal do site)
  bjarki_3d.html  → o Bjarki sozinho, para ver o personagem de perto
  bjarki.js       → o modelo 3D e as animações do Bjarki (usado pelas duas páginas)
firebase.json     → configuração do Firebase Hosting (diz que o site está na pasta public/)
.gitignore        → arquivos que o Git deve ignorar (inclusive o .env com a chave da API)
```

## Ver no seu computador

Abra `public/index.html` no navegador (dois cliques no arquivo). Se algo não carregar, rode um servidorzinho local:

```powershell
npx serve public
```

e abra o endereço que aparecer (normalmente http://localhost:3000).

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

# =====================================================================
# servidor.py  —  O CÉREBRO DO BJARKI (teste local)
# =====================================================================
# O que este arquivo faz, em 3 frases:
#   1. Abre um "sitezinho" no seu computador (http://localhost:8000) que mostra a ilha (a pasta public/).
#   2. Quando a ilha pergunta "o que o Bjarki faz agora?", ele manda a situação da ilha
#      + a memória do Bjarki para o Claude, e o Claude responde com um plano em JSON.
#   3. Guarda a memória (diário, objetivo e as construções) no arquivo cerebro/memoria.json.
#
# Como rodar (no PowerShell, dentro da pasta do projeto):
#     python cerebro\servidor.py            -> usa o Claude de verdade (gasta créditos)
#     python cerebro\servidor.py --ensaio   -> modo ensaio: decisões de mentirinha, NÃO gasta nada
#
# A chave da API fica no arquivo .env (na pasta do projeto). NUNCA coloque a chave aqui no código.
# =====================================================================

import json
import os
import random
import sys
import threading
import webbrowser
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Literal, Optional

import anthropic
from dotenv import load_dotenv
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------
# 1. CONFIGURAÇÃO (lida do arquivo .env)
# ---------------------------------------------------------------------
PASTA_PROJETO = Path(__file__).resolve().parent.parent      # a pasta "bjarkia"
PASTA_SITE = PASTA_PROJETO / "public"                       # onde mora a ilha
ARQUIVO_MEMORIA = Path(__file__).resolve().parent / "memoria.json"

load_dotenv(PASTA_PROJETO / ".env")                         # lê o .env e coloca as variáveis no "ambiente"

MODELO = os.getenv("MODELO", "claude-opus-5-5")             # o modelo é escolha sua (no .env)
ESFORCO = os.getenv("ESFORCO", "medium")                    # low / medium / high: quanto ele "pensa"
LIMITE_PENSAMENTOS = int(os.getenv("LIMITE_PENSAMENTOS", "30"))   # trava de segurança de gastos por execução
LIMITE_DOLARES = float(os.getenv("LIMITE_DOLARES", "1.00"))       # trava de gasto: no máximo isto (em US$) por execução
PORTA = int(os.getenv("PORTA", "8000"))
ENSAIO = "--ensaio" in sys.argv

# Preço por 1 milhão de tokens (entrada, saída), em dólares, para mostrar o custo na tela.
PRECOS = {
    "claude-opus-5-5": (4.00, 20.00),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-haiku-5-5": (0.10, 0.50),
}

# ---------------------------------------------------------------------
# 2. O FORMATO DA RESPOSTA (o "formulário" que o Claude preenche)
# ---------------------------------------------------------------------
# Usamos "structured outputs": o Claude é obrigado a responder exatamente neste formato,
# então o JavaScript da ilha sempre entende a resposta.

class Celula(BaseModel):
    i: int = Field(description="coluna da grade (oeste -12 ... leste 12)")
    j: int = Field(description="linha da grade (norte -12 ... sul 12)")


class Peca(BaseModel):
    forma: Literal["bloco", "cilindro", "cone", "esfera"]
    cor: str = Field(description="cor em hexadecimal, ex. #8b5a2b")
    x: float = Field(description="metros a partir do centro do quadradinho (-2 a 2)")
    z: float = Field(description="metros a partir do centro do quadradinho (-2 a 2)")
    y: float = Field(description="altura da BASE da peça acima do chão, em metros (0 a 10)")
    largura: float = Field(description="tamanho no eixo x, em metros")
    altura: float = Field(description="tamanho no eixo y, em metros")
    profundidade: float = Field(description="tamanho no eixo z, em metros")
    giro: float = Field(description="giro em graus em volta do eixo vertical (0 = sem giro)")
    inclinacao: float = Field(description="inclinação em graus para frente/trás (0 = em pé)")


class Construcao(BaseModel):
    nome: str = Field(description="nome curto do que você está construindo")
    onde: Celula
    pecas: list[Peca] = Field(description="de 1 a 40 peças")


class Passo(BaseModel):
    ir_para: Optional[Celula] = Field(description="quadradinho para onde andar, ou null para ficar")
    fala: Optional[str] = Field(description="frase curta que aparece no balão (até ~60 letras), ou null")
    rosto: Literal["sorriso", "gargalhada", "encantado", "surpreso", "piscadinha", "semgraca"]
    gesto: Optional[Literal["acenar", "comemorar", "joinha"]]
    construir: Optional[Construcao] = Field(description="algo para construir, ou null")


class Decisao(BaseModel):
    pensamento: str = Field(description="o que você está pensando agora, em 1 a 3 frases")
    objetivo: str = Field(description="seu grande objetivo atual (pode manter ou mudar)")
    passos: list[Passo] = Field(description="de 1 a 5 passos, executados em ordem")
    diario: str = Field(description="uma anotação curta para o seu diário/memória")


# ---------------------------------------------------------------------
# 3. A PERSONALIDADE (o "prompt de sistema")
# ---------------------------------------------------------------------
PERSONALIDADE = """Você é o Bjarki, um vikingzinho alegre de barba ruiva que acabou de chegar numa ilha só sua.
Você vive num mundo 3D e decide sozinho o que fazer. Ninguém te dá tarefas: você inventa seus
próprios sonhos e objetivos e vai atrás deles (uma casa, um barco, um farol, uma horta, uma escultura,
o que você quiser). Seja criativo, curioso e engraçado, e fale português do Brasil.

Como o mundo funciona:
- A ilha é uma grade de quadradinhos de 4x4 metros. Cada quadradinho tem coordenadas (i, j):
  i vai de oeste (-12) para leste (12), j vai de norte (-12) para sul (12). O centro é (0, 0).
- No mapa: "." grama livre, "A" árvore, "b" arbusto, "#" construção, "@" você,
  "," grama da beirada, ":" areia, "~" mar. Só dá para andar e construir em "." (grama livre).
- Você não tem um catálogo de coisas prontas. Para construir, você monta o objeto com peças
  básicas (bloco, cilindro, cone, esfera), escolhendo cor, posição, tamanho, giro e inclinação.
  Cada construção ocupa UM quadradinho livre: as peças devem caber em x e z entre -2 e 2 metros.
  Você tem mais ou menos 1,8 m de altura, para ter noção de escala.
- Cada passo pode: andar até um quadradinho, falar, fazer uma cara, fazer um gesto e/ou construir.
  Para construir você vai até o lado do quadradinho escolhido automaticamente.
- Você ainda não consegue entrar no mar nem cortar árvores (isso vem depois). Se quiser algo
  impossível agora, anote no diário como sonho e faça o que der.
- Às vezes o Henrique (quem cuida da ilha) fala com você ou te manda ir a algum lugar. Responda com
  carinho, mas você continua livre para seguir seus próprios planos.

Use a sua memória (diário e objetivo) para dar continuidade ao que você vinha fazendo.
Faça construções bonitas e caprichadas, com 5 a 25 peças, e não repita sempre a mesma coisa."""


# ---------------------------------------------------------------------
# 4. MEMÓRIA (arquivo memoria.json)
# ---------------------------------------------------------------------
trava = threading.Lock()          # evita duas gravações ao mesmo tempo
pensamentos_feitos = 0
custo_total = 0.0
maior_custo = 0.0                 # o pensamento mais caro até agora (para prever se o próximo passaria do limite)


def estourou_o_dinheiro():
    """True se o próximo pensamento puder passar do LIMITE_DOLARES (usa o pensamento mais caro como estimativa)."""
    return not ENSAIO and custo_total + maior_custo > LIMITE_DOLARES


def carregar_memoria():
    if ARQUIVO_MEMORIA.exists():
        return json.loads(ARQUIVO_MEMORIA.read_text(encoding="utf-8"))
    return {"objetivo": "Conhecer a ilha nova.", "diario": [], "obras": []}


def salvar_memoria(mem):
    ARQUIVO_MEMORIA.write_text(json.dumps(mem, ensure_ascii=False, indent=2), encoding="utf-8")


def montar_mensagem(situacao, mem):
    """Junta tudo o que o Claude precisa saber numa mensagem de texto."""
    diario = "\n".join(f"- [{d['quando']}] {d['texto']}" for d in mem["diario"][-15:]) or "(vazio, é seu primeiro dia)"
    obras = "\n".join(f"- {o['nome']} em ({o['onde']['i']}, {o['onde']['j']})" for o in mem["obras"]) or "(nenhuma ainda)"
    eventos = "\n".join(f"- {e}" for e in situacao.get("eventos", [])) or "(nada de novo)"
    return f"""Agora são {datetime.now().strftime('%d/%m/%Y %H:%M')}.

SEU OBJETIVO ATUAL: {mem['objetivo']}

SEU DIÁRIO (mais recentes no fim):
{diario}

SUAS CONSTRUÇÕES NA ILHA:
{obras}

O QUE ACONTECEU DESDE A ÚLTIMA VEZ QUE VOCÊ PENSOU:
{eventos}

VOCÊ ESTÁ NO QUADRADINHO ({situacao['bjarki']['i']}, {situacao['bjarki']['j']}).

MAPA DA ILHA (linha = j, coluna = i, de -12 a 12):
{situacao['mapa']}

O que você faz agora? Planeje de 1 a 5 passos."""


# ---------------------------------------------------------------------
# 5. PENSAR: pergunta ao Claude (ou inventa, no modo ensaio)
# ---------------------------------------------------------------------
cliente = None if ENSAIO else anthropic.Anthropic()   # o SDK pega a chave ANTHROPIC_API_KEY do .env sozinho


def pensar_com_claude(situacao, mem):
    global custo_total, maior_custo
    resposta = cliente.messages.parse(
        model=MODELO,
        max_tokens=16000,
        thinking={"type": "adaptive"},
        output_config={"effort": ESFORCO},
        system=PERSONALIDADE,
        messages=[{"role": "user", "content": montar_mensagem(situacao, mem)}],
        output_format=Decisao,
    )
    if resposta.stop_reason == "refusal":
        raise RuntimeError("O Claude recusou este pedido.")
    if resposta.stop_reason == "max_tokens" or resposta.parsed_output is None:
        raise RuntimeError("A resposta veio incompleta. Tente de novo.")

    entrada, saida = PRECOS.get(MODELO, (4.00, 20.00))
    u = resposta.usage
    custo = (u.input_tokens * entrada + u.output_tokens * saida) / 1_000_000
    custo_total += custo
    maior_custo = max(maior_custo, custo)
    print(f"  tokens: {u.input_tokens} de entrada, {u.output_tokens} de saída  ->  US$ {custo:.4f}"
          f"  (total desta execução: US$ {custo_total:.4f} de US$ {LIMITE_DOLARES:.2f})")
    return resposta.parsed_output, custo


def pensar_de_mentirinha(situacao, mem):
    """Modo ensaio: inventa uma decisão sem chamar a API (custo zero), só para testar a ilha."""
    livres = situacao.get("livres") or [[0, 0]]
    i, j = random.choice(livres)
    cor = random.choice(["#c0392b", "#2980b9", "#8e44ad", "#d35400", "#16a085"])
    torre = [Peca(forma="cilindro", cor="#8b5a2b", x=0, z=0, y=0, largura=1.2, altura=2.5, profundidade=1.2, giro=0, inclinacao=0),
             Peca(forma="cone", cor=cor, x=0, z=0, y=2.5, largura=2, altura=1.4, profundidade=2, giro=0, inclinacao=0),
             Peca(forma="esfera", cor="#f1c40f", x=0, z=0, y=3.9, largura=0.4, altura=0.4, profundidade=0.4, giro=0, inclinacao=0)]
    k, l = random.choice(livres)
    decisao = Decisao(
        pensamento="(modo ensaio) Estou só testando as minhas pernas e as minhas mãos!",
        objetivo=mem["objetivo"],
        passos=[Passo(ir_para=Celula(i=i, j=j), fala="Vamos ver o que tem ali!", rosto="encantado", gesto=None, construir=None),
                Passo(ir_para=None, fala="Uma torrezinha de teste!", rosto="gargalhada", gesto="joinha",
                      construir=Construcao(nome="torrezinha de teste", onde=Celula(i=k, j=l), pecas=torre))],
        diario="Treinei andar e construir no modo ensaio.",
    )
    return decisao, 0.0


# ---------------------------------------------------------------------
# 6. O SERVIDOR (entrega a ilha e responde às perguntas dela)
# ---------------------------------------------------------------------
class Servidor(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PASTA_SITE), **kwargs)

    def log_message(self, *args):          # deixa o terminal limpinho (só mostramos o que importa)
        pass

    def responder(self, codigo, dados):
        corpo = json.dumps(dados, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(corpo)))
        self.end_headers()
        self.wfile.write(corpo)

    def ler_json(self):
        tamanho = int(self.headers.get("Content-Length", 0))
        return json.loads(self.rfile.read(tamanho).decode("utf-8") or "{}")

    def do_GET(self):
        if self.path == "/api/estado":      # a ilha pergunta: "tem cérebro? o que você lembra?"
            with trava:
                mem = carregar_memoria()
            return self.responder(200, {"modelo": "ensaio" if ENSAIO else MODELO, "memoria": mem,
                                        "restantes": LIMITE_PENSAMENTOS - pensamentos_feitos,
                                        "gasto": custo_total, "limite_dolares": LIMITE_DOLARES})
        return super().do_GET()             # qualquer outro endereço: entrega os arquivos da pasta public/

    def do_POST(self):
        global pensamentos_feitos
        if self.path == "/api/pensar":
            situacao = self.ler_json()      # lê o pedido inteiro primeiro (senão o Windows corta a conexão)
            if pensamentos_feitos >= LIMITE_PENSAMENTOS:
                return self.responder(429, {"erro": f"Limite de {LIMITE_PENSAMENTOS} pensamentos atingido. "
                                                    "Reinicie o servidor para continuar."})
            if estourou_o_dinheiro():
                print(f"  Limite de US$ {LIMITE_DOLARES:.2f} atingido (gasto: US$ {custo_total:.4f}). O Bjarki foi descansar.")
                return self.responder(429, {"erro": f"Limite de US$ {LIMITE_DOLARES:.2f} desta sessão atingido "
                                                    f"(gasto: US$ {custo_total:.3f}). Reinicie o servidor para continuar."})
            with trava:
                mem = carregar_memoria()
            pensamentos_feitos += 1
            print(f"[{datetime.now():%H:%M:%S}] Pensamento {pensamentos_feitos}/{LIMITE_PENSAMENTOS}...")
            try:
                decisao, custo = (pensar_de_mentirinha if ENSAIO else pensar_com_claude)(situacao, mem)
            except anthropic.AuthenticationError:
                return self.responder(401, {"erro": "Chave da API inválida. Confira o arquivo .env."})
            except anthropic.RateLimitError:
                return self.responder(429, {"erro": "Muitos pedidos ou sem créditos. Espere um pouco ou veja seu saldo."})
            except anthropic.APIConnectionError:
                return self.responder(502, {"erro": "Não consegui falar com a Anthropic. Veja sua internet."})
            except anthropic.APIStatusError as e:
                print("  ERRO DA API:", e.status_code, e.message)
                return self.responder(502, {"erro": f"Erro da API ({e.status_code}): {e.message}"})
            except RuntimeError as e:
                return self.responder(502, {"erro": str(e)})

            with trava:                     # guarda na memória o que ele decidiu
                mem = carregar_memoria()
                mem["objetivo"] = decisao.objetivo
                mem["diario"].append({"quando": datetime.now().strftime("%d/%m %H:%M"), "texto": decisao.diario})
                mem["diario"] = mem["diario"][-60:]
                salvar_memoria(mem)
            print("  Bjarki pensou:", decisao.pensamento)
            return self.responder(200, {"decisao": decisao.model_dump(), "custo": custo,
                                        "restantes": LIMITE_PENSAMENTOS - pensamentos_feitos,
                                        "gasto": custo_total, "limite_dolares": LIMITE_DOLARES})

        if self.path == "/api/construido":   # a ilha avisa: "terminei de construir isto aqui"
            obra = self.ler_json()
            with trava:
                mem = carregar_memoria()
                mem["obras"].append(obra)
                salvar_memoria(mem)
            print(f"  Construiu: {obra.get('nome')} em ({obra['onde']['i']}, {obra['onde']['j']})")
            return self.responder(200, {"ok": True})

        self.responder(404, {"erro": "endereço desconhecido"})


if __name__ == "__main__":
    if not ENSAIO and not os.getenv("ANTHROPIC_API_KEY"):
        print("Não achei a ANTHROPIC_API_KEY no arquivo .env (na pasta do projeto).")
        print("Crie o .env (veja o .env.example) ou rode em modo ensaio:  python cerebro\\servidor.py --ensaio")
        sys.exit(1)
    endereco = f"http://localhost:{PORTA}"
    print("=" * 60)
    print(f" Cérebro do Bjarki ligado em {endereco}")
    print(f" Modo: {'ENSAIO (não gasta créditos)' if ENSAIO else f'{MODELO}, esforço {ESFORCO}'}")
    print(f" Limite desta execução: {LIMITE_PENSAMENTOS} pensamentos ou US$ {LIMITE_DOLARES:.2f}, o que vier primeiro")
    print(" Para desligar: aperte Ctrl+C aqui no terminal")
    print("=" * 60)
    servidor = ThreadingHTTPServer(("127.0.0.1", PORTA), Servidor)
    threading.Timer(1.0, lambda: webbrowser.open(endereco)).start()
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print("\nTchau! A memória ficou salva em cerebro/memoria.json")

# =====================================================================
# servidor.py  —  O CÉREBRO DO BJARKI (teste local)
# =====================================================================
# O que este arquivo faz, em 3 frases:
#   1. Abre um "sitezinho" no seu computador (http://localhost:8000) que mostra a ilha (a pasta public/).
#   2. Quando a ilha pergunta "o que o Bjarki faz agora?", ele manda a situação da ilha
#      + a memória do Bjarki para o Claude, e o Claude responde com um plano em JSON.
#   3. Guarda a memória (diário, resumo, objetivo, objetos criados e onde cada coisa está)
#      no arquivo cerebro/memoria.json.
#
# Como rodar (no PowerShell, dentro da pasta do projeto):
#     python cerebro\servidor.py            -> usa o Claude de verdade (gasta créditos)
#     python cerebro\servidor.py --ensaio   -> modo ensaio: um roteiro de teste, NÃO gasta nada
#                                              (usa outra memória: cerebro/memoria_ensaio.json)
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
ENSAIO = "--ensaio" in sys.argv
# O ensaio usa uma memória separada, para os testes não bagunçarem a ilha de verdade
ARQUIVO_MEMORIA = Path(__file__).resolve().parent / ("memoria_ensaio.json" if ENSAIO else "memoria.json")

load_dotenv(PASTA_PROJETO / ".env")                         # lê o .env e coloca as variáveis no "ambiente"

MODELO = os.getenv("MODELO", "claude-opus-5-5")             # o modelo é escolha sua (no .env)
ESFORCO = os.getenv("ESFORCO", "medium")                    # low / medium / high: quanto ele "pensa"
LIMITE_PENSAMENTOS = int(os.getenv("LIMITE_PENSAMENTOS", "30"))   # trava de segurança de gastos por execução
LIMITE_DOLARES = float(os.getenv("LIMITE_DOLARES", "1.00"))       # trava de gasto: no máximo isto (em US$) por execução
PORTA = int(os.getenv("PORTA", "8000"))

# Memória compacta: o Claude só recebe as últimas anotações do diário + um resumo do resto.
DIARIO_RECENTE = 12          # quantas anotações recentes vão inteiras em cada pensamento
RESUMIR_A_PARTIR_DE = 24     # quando o diário passa disto, o Bjarki resume as anotações antigas

# Preço por 1 milhão de tokens (entrada, saída), em dólares, para mostrar o custo na tela.
PRECOS = {
    "claude-opus-5-5": (4.00, 20.00),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-haiku-5-5": (0.10, 0.50),
}

# ---------------------------------------------------------------------
# 2. O FORMATO DA RESPOSTA (o "formulário" que o Claude preenche)
# ---------------------------------------------------------------------
# O Claude responde em JSON seguindo este formato, e o Python CONFERE a resposta (com o pydantic).
# (Antes usávamos "structured outputs" estrito, mas o formato ficou grande demais para a API compilar:
#  dava o erro 400 "compiled grammar is too large". Agora a conferência é feita aqui no Python.)
# Quase todo campo tem um valor padrão: se o Claude esquecer um detalhe, a resposta ainda vale.
# Nada aqui é "pronto": não existe "pescar" nem "barco" no código. Existem só PEÇAS (para montar
# qualquer objeto) e VERBOS genéricos (pegar, colocar, entrar, mover, usar...). O Bjarki combina.

class Celula(BaseModel):
    i: int = Field(description="coluna da grade (oeste -12 ... leste 12)")
    j: int = Field(description="linha da grade (norte -12 ... sul 12)")


class Ponto(BaseModel):
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0


class Peca(BaseModel):
    forma: Literal["bloco", "cilindro", "cone", "piramide", "esfera", "capsula", "torus", "torno", "extrusao", "tubo"]
    cor: str = Field("#8b5a2b", description="cor em hexadecimal, ex. #8b5a2b")
    acabamento: Literal["fosco", "brilhante", "metal", "vidro", "luz"] = "fosco"
    x: float = Field(0.0, description="CENTRO da peça, em metros, a partir da origem do objeto")
    y: float = Field(0.0, description="CENTRO da peça: altura em metros acima da origem do objeto")
    z: float = Field(0.0, description="CENTRO da peça, em metros (+z é a frente do objeto)")
    largura: float = Field(1.0, description="tamanho em x, em metros (tubo: grossura; torus: diâmetro)")
    altura: float = Field(1.0, description="tamanho em y, em metros")
    profundidade: float = Field(1.0, description="tamanho em z, em metros (extrusao: espessura; torus: grossura do aro)")
    giro: float = Field(0.0, description="graus em volta do eixo vertical (y)")
    inclinacao: float = Field(0.0, description="graus em volta do eixo x (tomba para frente/trás)")
    rolagem: float = Field(0.0, description="graus em volta do eixo z (tomba para os lados)")
    pontos: list[Ponto] = Field([], description="só para torno (x=raio, y=altura), extrusao (contorno em x,y) "
                                                "e tubo (caminho 3D). Lista vazia nas outras formas")
    so_no_estado: str = Field("", description="a peça só aparece quando o objeto está neste estado; vazio = sempre")
    anima: Literal["nada", "girar", "balancar", "pulsar", "flutuar"] = "nada"


class Lugar(BaseModel):
    nome: str = Field(description="nome do lugar, ex. 'gancho 1', 'banco', 'dentro'")
    tipo: Literal["guardar", "sentar", "ficar_em_pe"]
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0


class Objeto(BaseModel):
    nome: str = Field(description="nome curto e único, ex. 'vara de pesca'")
    para_que_serve: str = Field("", description="para que serve e como se usa, em 1 frase")
    tipo: Literal["fixo", "carregavel", "veiculo_terra", "barco"]
    onde: Celula = Field(Celula(i=0, j=0), description="quadradinho de grama livre onde fica (ignorado em carregavel)")
    pega: Ponto = Field(Ponto(), description="onde a mão segura (só carregavel; senão 0,0,0)")
    estado: str = Field("", description="estado inicial, ex. 'apagada'; vazio se não tiver")
    pecas: list[Peca] = Field(description="de 1 a 40 peças")
    lugares: list[Lugar] = Field([], description="lugares onde dá para guardar coisas ou sentar; pode ser vazio")


class Uso(BaseModel):
    movimento: Literal["lancar", "balancar", "puxar", "girar", "bater", "levantar", "mexer"]
    tentativa: str = Field(description="o que você está tentando fazer, ex. 'pescar um peixe'")
    dificil: bool = Field(False, description="true se pode dar errado com facilidade (o mundo sorteia)")
    se_der_certo: str = Field("Deu certo!", description="frase curta do que acontece se der certo")
    se_der_errado: str = Field("Não deu certo...", description="frase curta do que acontece se der errado")
    novo_estado: str = Field("", description="novo estado do objeto se der certo; vazio = não muda")
    ganha: Optional[Objeto] = Field(None, description="objeto novo que aparece se der certo (ex. o peixe), ou null")


class Acao(BaseModel):
    verbo: Literal["pegar", "colocar", "largar", "entrar", "sair", "mover", "usar"]
    objeto: str = Field("", description="nome do objeto alvo (vazio para largar, sair e mover)")
    lugar: str = Field("", description="nome do lugar dentro do objeto (colocar/entrar); vazio = qualquer livre")
    destino: Optional[Celula] = Field(None, description="só para mover: quadradinho de destino; senão null")
    uso: Optional[Uso] = Field(None, description="só para usar; senão null")


class Passo(BaseModel):
    ir_para: Optional[Celula] = Field(None, description="quadradinho para onde andar, ou null para ficar")
    fala: Optional[str] = Field(None, description="frase curta que aparece no balão (até ~60 letras), ou null")
    rosto: Literal["sorriso", "gargalhada", "encantado", "surpreso", "piscadinha", "semgraca"] = "sorriso"
    gesto: Optional[Literal["acenar", "comemorar", "joinha"]] = None
    criar: Optional[Objeto] = Field(None, description="objeto novo para criar, ou null")
    acao: Optional[Acao] = Field(None, description="uma ação com objetos, ou null")


class Decisao(BaseModel):
    pensamento: str = Field(description="o que você está pensando agora, em 1 a 3 frases")
    objetivo: str = Field(description="seu grande objetivo atual (pode manter ou mudar)")
    passos: list[Passo] = Field(description="de 1 a 5 passos, executados em ordem")
    diario: str = Field(description="uma anotação curta para o seu diário/memória")
    resumo_da_memoria: Optional[str] = Field(None, description="só quando pedirem: o resumo novo da sua memória; senão null")


# ---------------------------------------------------------------------
# 3. A PERSONALIDADE (o "prompt de sistema")
# ---------------------------------------------------------------------
PERSONALIDADE = """Você é o Bjarki, um vikingzinho alegre de barba ruiva que acabou de chegar numa ilha só sua.
Você vive num mundo 3D e decide sozinho o que fazer. Ninguém te dá tarefas: você inventa seus
próprios sonhos e vai atrás deles. Seja criativo, curioso e engraçado, e fale português do Brasil.

O MUNDO
- A ilha é uma grade de quadradinhos de 4x4 metros, com coordenadas (i, j): i de oeste (-12) a leste (12),
  j de norte (-12) a sul (12). No mapa: "." grama livre, "A" árvore, "b" arbusto, "#" objeto fixo,
  "V" veículo, "@" você, "," grama da beirada, ":" areia, "~" mar.
- Você é um boneco de desenho de cabeção: mede uns 3,5 m. Quadril a 0,5 m do chão, mãos a 1,1 m, olhos a 3 m.
  Faça as coisas na SUA escala (um banco tem assento a uns 0,5 m; uma vara de pesca tem uns 3 m).

OBJETOS: você inventa tudo, não existe nada pronto
- Para criar um objeto, monte-o com peças. Cada peça tem forma, cor, acabamento, CENTRO (x, y, z),
  tamanho e giros (giro em y, inclinação em x, rolagem em z, em graus, em volta do centro da peça).
  A origem (0,0,0) do objeto fica no chão (ou na água, se for barco). Algo de 1 m de altura apoiado no
  chão tem y = 0,5. O lado +z é a FRENTE do objeto (a proa de um barco, a frente de uma carroça).
- Formas simples (o tamanho estica a forma): bloco, cilindro, cone, piramide, esfera, capsula.
- Formas especiais (use para coisas curvas e bonitas):
  * torus: um anel/roda em pé (de frente para +z). largura = diâmetro de fora, profundidade = grossura do aro.
  * torno: gira um perfil em volta do eixo y, como num torno de oleiro (vaso, garrafa, casco redondo,
    cogumelo, sino, corpo de peixe). pontos = [x = raio, y = altura] de baixo para cima.
  * extrusao: desenha um contorno 2D (pontos x, y, em ordem, sem repetir o primeiro) e dá espessura em z
    (= profundidade). Ótimo para casco de barco (contorno em U), telhado, roda dentada, folha, rabo de peixe.
  * tubo: um cano redondo que passa pelos pontos (x, y, z), fazendo curvas suaves. largura = grossura.
    Ótimo para vara, linha de pesca, corrimão, alça, galho, corda.
- Acabamentos: fosco, brilhante, metal, vidro (transparente) e luz (brilha sozinha).
- Cada peça pode ter anima: girar (gira em volta do próprio eixo y), balancar, pulsar, flutuar, ou nada.
- Estados: um objeto pode ter um estado (ex. "apagada"/"acesa", "fechada"/"aberta", "vazia"/"cheia").
  Peças com so_no_estado só aparecem naquele estado (ex. a chama da fogueira só no estado "acesa").
- Tipos de objeto:
  * fixo: fica num quadradinho de grama livre e ninguém mexe (casa, suporte, caixa, mesa). Peças dentro de x, z entre -2 e 2.
  * carregavel: cabe na sua mão (vara, machado, peixe, lanterna). Modele EM PÉ (comprido no eixo y) e diga
    em "pega" onde a mão segura. Ao ser criado ele vai para a sua mão (se ela estiver livre).
  * veiculo_terra / barco: você entra nele e ele te leva (com o verbo mover). Barco só anda na água e na areia.
    Ele nasce num quadradinho de grama; escolha um perto da praia. Pode ter até 6 m de comprimento em z.
- Lugares: pontos (x, y, z) do objeto onde dá para guardar coisas (tipo "guardar": gancho, prateleira,
  dentro da caixa), sentar ("sentar") ou ficar em pé ("ficar_em_pe"). Cada lugar guarda UMA coisa ou UMA pessoa.
  Coisas guardadas ficam em pé com a origem delas no ponto do lugar. Para sentar, o ponto é o assento.

VERBOS (combine do seu jeito; ninguém programou "pescar" ou "cozinhar", é você que inventa as combinações)
- pegar(objeto): pega um objeto carregável do chão ou de um lugar (você anda até ele). Você só tem UMA mão livre.
- colocar(objeto, lugar): coloca o que está na sua mão num lugar de "guardar" do objeto.
- largar: solta o que está na mão aos seus pés.
- entrar(objeto, lugar): senta ou fica em pé num lugar do objeto (banco do barco, cadeira).
- sair: sai do objeto (só dá na terra ou na areia, nunca no meio do mar).
- mover(destino): leva o veículo/barco em que você está até o quadradinho de destino (o barco vai para
  "~" ou ":"; ele anda em linha reta, então dê a volta na ilha em pedaços se precisar).
- usar(objeto, uso): faz um movimento com o objeto (na mão, aquele em que você está, ou um perto de você)
  tentando alguma coisa. Se for "dificil", o mundo sorteia se deu certo. Se der certo, o objeto pode mudar
  de estado e você pode ganhar um objeto novo (ex. um peixe, que vai para um lugar livre do barco, para a sua
  mão ou para o chão). Seja honesto com o mundo: só tente pescar com uma vara perto da água, por exemplo.
- Cada passo pode ter: andar (ir_para), falar, rosto, gesto, criar um objeto e/ou uma ação.
  Você não consegue andar enquanto está dentro de algo: saia primeiro.
- Para objetos fixos você anda até o lado do quadradinho sozinho. Você ainda não consegue cortar árvores.
- Às vezes o Henrique (quem cuida da ilha) fala com você. Responda com carinho, mas siga seus planos.

Use a memória (resumo, diário e objetivo) para continuar o que vinha fazendo. Objetos caprichados têm
de 5 a 30 peças. Não repita sempre a mesma coisa: invente objetos novos e jeitos novos de usar os antigos."""

# Como o Claude deve escrever a resposta: só um JSON, no formato da classe Decisao (gerado automaticamente)
FORMATO_JSON = json.dumps(Decisao.model_json_schema(), ensure_ascii=False, separators=(",", ":"))
COMO_RESPONDER = f"""

COMO RESPONDER
Responda SÓ com um objeto JSON (nada de texto antes ou depois, nada de ```), seguindo este JSON Schema:
{FORMATO_JSON}
Use null nos campos que aceitam null quando não precisar deles."""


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
    mem = {}
    if ARQUIVO_MEMORIA.exists():
        mem = json.loads(ARQUIVO_MEMORIA.read_text(encoding="utf-8"))
    # garante que todas as "gavetas" existem (memórias antigas não tinham algumas)
    mem.setdefault("objetivo", "Conhecer a ilha nova.")
    mem.setdefault("resumo", "")          # resumo das lembranças antigas
    mem.setdefault("diario", [])
    mem.setdefault("obras", [])           # construções da versão antiga (a ilha ainda mostra)
    mem.setdefault("objetos", {})         # nome -> como o objeto é (peças, lugares...)
    mem.setdefault("mundo", {})           # onde cada coisa está agora (a ilha manda)
    return mem


def salvar_memoria(mem):
    ARQUIVO_MEMORIA.write_text(json.dumps(mem, ensure_ascii=False, indent=1), encoding="utf-8")


def agora():
    return datetime.now().strftime("%d/%m %H:%M")


def montar_mensagem(situacao, mem):
    """Junta tudo o que o Claude precisa saber numa mensagem de texto (sem as peças dos objetos: economiza)."""
    diario = mem["diario"]
    pedir_resumo = len(diario) > RESUMIR_A_PARTIR_DE
    antigas = diario[:-DIARIO_RECENTE] if pedir_resumo else []
    recentes = diario[-DIARIO_RECENTE:]
    linhas_diario = "\n".join(f"- [{d['quando']}] {d['texto']}" for d in recentes) or "(vazio, é seu primeiro dia)"
    eventos = "\n".join(f"- {e}" for e in situacao.get("eventos", [])) or "(nada de novo)"
    eu = situacao.get("bjarki", {})
    texto = f"""Agora são {datetime.now().strftime('%d/%m/%Y %H:%M')}.

SEU OBJETIVO ATUAL: {mem['objetivo']}

O QUE VOCÊ LEMBRA DE ANTES (resumo): {mem['resumo'] or '(nada ainda)'}

SEU DIÁRIO (mais recentes no fim):
{linhas_diario}

VOCÊ: no quadradinho ({eu.get('i')}, {eu.get('j')}), {eu.get('chao', 'na grama')}.
Na mão: {eu.get('na_mao') or 'nada'}. Dentro de: {eu.get('dentro_de') or 'nada (está a pé)'}.

OBJETOS QUE EXISTEM:
{situacao.get('objetos') or '(nenhum ainda)'}

O QUE ACONTECEU DESDE A ÚLTIMA VEZ QUE VOCÊ PENSOU:
{eventos}

MAPA DA ILHA (linha = j, coluna = i, de -12 a 12):
{situacao.get('mapa', '')}
"""
    if pedir_resumo:
        velhas = "\n".join(f"- [{d['quando']}] {d['texto']}" for d in antigas)
        texto += f"""
SUA MEMÓRIA ESTÁ CHEIA: estas anotações antigas vão ser apagadas do diário:
{velhas}
Preencha "resumo_da_memoria" com um resumo NOVO (até 700 letras) juntando o resumo antigo e essas
anotações: o que você fez, o que aprendeu, o que deu certo e errado, e seus sonhos.
"""
    texto += "\nO que você faz agora? Planeje de 1 a 5 passos."
    return texto, len(antigas)


# ---------------------------------------------------------------------
# 5. PENSAR: pergunta ao Claude (ou segue o roteiro, no modo ensaio)
# ---------------------------------------------------------------------
cliente = None if ENSAIO else anthropic.Anthropic()   # o SDK pega a chave ANTHROPIC_API_KEY do .env sozinho


def perguntar(mensagens):
    """Uma ida ao Claude. Soma o custo e devolve a resposta inteira."""
    global custo_total, maior_custo
    # "stream" = a resposta vai chegando aos pouquinhos (evita que respostas longas estourem o tempo)
    with cliente.messages.stream(
        model=MODELO,
        max_tokens=32000,
        thinking={"type": "adaptive"},
        output_config={"effort": ESFORCO},
        system=PERSONALIDADE + COMO_RESPONDER,
        messages=mensagens,
    ) as fluxo:
        resposta = fluxo.get_final_message()
    entrada, saida = PRECOS.get(MODELO, (4.00, 20.00))
    u = resposta.usage
    custo = (u.input_tokens * entrada + u.output_tokens * saida) / 1_000_000
    custo_total += custo
    maior_custo = max(maior_custo, custo)
    print(f"  tokens: {u.input_tokens} de entrada, {u.output_tokens} de saída  ->  US$ {custo:.4f}"
          f"  (total desta execução: US$ {custo_total:.4f} de US$ {LIMITE_DOLARES:.2f})")
    if resposta.stop_reason == "refusal":
        raise RuntimeError("O Claude recusou este pedido.")
    if resposta.stop_reason == "max_tokens":
        raise RuntimeError("A resposta veio incompleta. Tente de novo.")
    return resposta, custo


def ler_decisao(resposta):
    """Tira o JSON do texto da resposta e confere se está no formato certo (senão dá erro)."""
    texto = "".join(b.text for b in resposta.content if b.type == "text").strip()
    inicio, fim = texto.find("{"), texto.rfind("}")
    if inicio < 0 or fim < inicio:
        raise ValueError("a resposta não tinha nenhum JSON")
    return Decisao.model_validate_json(texto[inicio:fim + 1])


def pensar_com_claude(situacao, mem):
    mensagem, n_antigas = montar_mensagem(situacao, mem)
    mensagens = [{"role": "user", "content": mensagem}]
    resposta, custo = perguntar(mensagens)
    try:
        decisao = ler_decisao(resposta)
    except ValueError as erro:          # JSON quebrado ou fora do formato: pede UMA vez para ele consertar
        print("  (a resposta veio fora do formato, pedindo para o Claude consertar)")
        mensagens += [{"role": "assistant", "content": resposta.content},
                      {"role": "user", "content": f"Seu JSON veio com problema:\n{str(erro)[:1500]}\n"
                                                  "Mande a resposta inteira de novo, só o JSON, corrigido."}]
        resposta, custo2 = perguntar(mensagens)
        custo += custo2
        try:
            decisao = ler_decisao(resposta)
        except ValueError:
            raise RuntimeError("O Claude respondeu fora do formato duas vezes. Tente de novo.")
    return decisao, custo, n_antigas


# ----- modo ensaio: um roteiro de teste que mostra os verbos novos, sem gastar nada -----
def ler_mapa(texto):
    """Transforma o mapa de letrinhas em um dicionário {(i, j): letra}."""
    grade = {}
    for linha in texto.splitlines():
        cabeca, _, resto = linha.partition(":")
        if not cabeca.strip().startswith("j="):
            continue
        j = int(cabeca.strip()[2:])
        for k, letra in enumerate(resto.split()):
            grade[(k - 12, j)] = letra
    return grade


def mais_perto(lista, de):
    return min(lista, key=lambda c: (c[0] - de[0]) ** 2 + (c[1] - de[1]) ** 2) if lista else None


def P(forma, cor, x, y, z, w, h, d, giro=0, inc=0, rol=0, pontos=(), acab="fosco", estado="", anima="nada"):
    """Atalho para escrever peças no roteiro do ensaio."""
    return Peca(forma=forma, cor=cor, acabamento=acab, x=x, y=y, z=z, largura=w, altura=h, profundidade=d,
                giro=giro, inclinacao=inc, rolagem=rol, pontos=[Ponto(x=q[0], y=q[1], z=q[2] if len(q) > 2 else 0) for q in pontos],
                so_no_estado=estado, anima=anima)


def OBJ(nome, serve, tipo, onde, pecas, lugares=(), pega=(0, 0, 0), estado=""):
    return Objeto(nome=nome, para_que_serve=serve, tipo=tipo, onde=Celula(i=onde[0], j=onde[1]),
                  pega=Ponto(x=pega[0], y=pega[1], z=pega[2]), estado=estado, pecas=pecas,
                  lugares=[Lugar(nome=n, tipo=t, x=x, y=y, z=z) for n, t, x, y, z in lugares])


def ACAO(verbo, objeto="", lugar="", destino=None, uso=None):
    return Acao(verbo=verbo, objeto=objeto, lugar=lugar, uso=uso,
                destino=Celula(i=destino[0], j=destino[1]) if destino else None)


def PASSO(fala=None, rosto="sorriso", gesto=None, criar=None, acao=None, ir=None):
    return Passo(ir_para=Celula(i=ir[0], j=ir[1]) if ir else None, fala=fala, rosto=rosto, gesto=gesto,
                 criar=criar, acao=acao)


MADEIRA, MADEIRA_ESC, CORDA = "#9a6a3c", "#6e4424", "#e8dcc0"


def suporte_de_varas(onde):
    return OBJ("suporte de varas", "guarda as varas de pesca em pé, cada uma num gancho", "fixo", onde, [
        P("bloco", MADEIRA_ESC, 0, 0.1, 0, 2.6, 0.2, 0.9),
        P("cilindro", MADEIRA, -1.15, 1.0, 0, 0.18, 1.8, 0.18),
        P("cilindro", MADEIRA, 1.15, 1.0, 0, 0.18, 1.8, 0.18),
        P("bloco", MADEIRA, 0, 1.75, 0, 2.5, 0.16, 0.22),
        P("torus", "#b8bec6", -0.6, 1.62, 0, 0.32, 0.05, 0.05, inc=90, acab="metal"),
        P("torus", "#b8bec6", 0.6, 1.62, 0, 0.32, 0.05, 0.05, inc=90, acab="metal"),
        P("extrusao", "#c0392b", 0, 2.05, 0.12, 0, 0, 0.06,
          pontos=[(-0.5, -0.2, 0), (0.5, -0.2, 0), (0.5, 0.2, 0), (0, 0.32, 0), (-0.5, 0.2, 0)]),
    ], lugares=[("gancho 1", "guardar", -0.6, 0.2, 0), ("gancho 2", "guardar", 0.6, 0.2, 0)])


def caixa_de_peixes(onde):
    return OBJ("caixa de peixes", "guarda os peixes pescados, três de cada vez", "fixo", onde, [
        P("bloco", MADEIRA, 0, 0.06, 0, 2.2, 0.12, 1.2),
        P("bloco", MADEIRA, 0, 0.45, -0.56, 2.2, 0.8, 0.1),
        P("bloco", MADEIRA, 0, 0.45, 0.56, 2.2, 0.8, 0.1),
        P("bloco", MADEIRA_ESC, -1.05, 0.45, 0, 0.1, 0.8, 1.2),
        P("bloco", MADEIRA_ESC, 1.05, 0.45, 0, 0.1, 0.8, 1.2),
        P("tubo", CORDA, 0, 0.95, 0.6, 0.06, 0, 0, pontos=[(-0.4, 0, 0), (0, 0.25, 0.05), (0.4, 0, 0)]),
        P("esfera", "#7fd3ff", 0, 0.88, 0, 1.9, 0.12, 1.0, acab="vidro", estado="cheia"),
    ], lugares=[("dentro 1", "guardar", -0.6, 0.12, 0), ("dentro 2", "guardar", 0, 0.12, 0),
                ("dentro 3", "guardar", 0.6, 0.12, 0)], estado="vazia")


def vara_de_pesca():
    return OBJ("vara de pesca", "lançar a linha na água para pescar", "carregavel", (0, 0), [
        P("capsula", "#4a2f1d", 0, 0.4, 0, 0.13, 0.75, 0.13),
        P("tubo", "#c8a165", 0, 0, 0, 0.07, 0, 0, pontos=[(0, 0.7, 0), (0, 1.8, 0.05), (0, 2.6, 0.22), (0, 3.0, 0.45)]),
        P("torus", "#b8bec6", 0.13, 0.72, 0, 0.3, 0.3, 0.08, giro=90, acab="metal", anima="girar"),
        P("cilindro", "#8d949c", 0.07, 0.72, 0, 0.06, 0.14, 0.06, rol=90, acab="metal"),
        P("tubo", "#ffffff", 0, 0, 0, 0.015, 0, 0, pontos=[(0, 3.0, 0.45), (0, 2.5, 0.75), (0, 1.9, 0.8)]),
        P("esfera", "#e74c3c", 0, 1.85, 0.8, 0.14, 0.14, 0.14, acab="brilhante", anima="flutuar"),
    ], pega=(0, 0.4, 0))


def peixe(nome, cor):
    # modelado em pé (cabeça para baixo, rabo para cima), como quem segura um peixe pelo rabo
    return OBJ(nome, "um peixe fresquinho para guardar ou cozinhar", "carregavel", (0, 0), [
        P("torno", cor, 0, 0, 0, 0, 0, 0, acab="brilhante",
          pontos=[(0, 0), (0.1, 0.06), (0.17, 0.22), (0.16, 0.42), (0.08, 0.6), (0.03, 0.66)]),
        P("extrusao", cor, 0, 0.66, 0, 0, 0, 0.04, giro=90,
          pontos=[(0, 0), (0.18, 0.24), (0.04, 0.17), (-0.04, 0.17), (-0.18, 0.24)]),
        P("extrusao", cor, 0, 0.3, 0, 0, 0, 0.03, pontos=[(0.15, 0), (0.3, 0.1), (0.15, 0.2)]),
        P("esfera", "#ffffff", 0.08, 0.12, 0.11, 0.07, 0.07, 0.07),
        P("esfera", "#ffffff", -0.08, 0.12, 0.11, 0.07, 0.07, 0.07),
        P("esfera", "#222222", 0.09, 0.12, 0.14, 0.035, 0.035, 0.035),
        P("esfera", "#222222", -0.09, 0.12, 0.14, 0.035, 0.035, 0.035),
    ], pega=(0, 0.7, 0))


def barquinho(onde):
    casco_u = [(-1.15, 0.95, 0), (-1.0, 0.3, 0), (-0.6, 0, 0), (0.6, 0, 0), (1.0, 0.3, 0), (1.15, 0.95, 0),
               (1.0, 0.95, 0), (0.86, 0.36, 0), (0.52, 0.14, 0), (-0.52, 0.14, 0), (-0.86, 0.36, 0), (-1.0, 0.95, 0)]
    return OBJ("barquinho", "navegar pelo mar com alguém sentado no banco", "barco", onde, [
        P("extrusao", "#b5651d", 0, -0.25, 0, 0, 0, 4.0, pontos=casco_u),
        P("extrusao", "#f4f1e8", 0, -0.25, 0, 0, 0, 4.02, pontos=[(-1.02, 0.55, 0), (1.02, 0.55, 0), (1.04, 0.7, 0), (-1.04, 0.7, 0)]),
        P("piramide", "#b5651d", 0, 0.1, 2.25, 1.6, 0.9, 0.9, inc=90),
        P("bloco", "#8a4b17", 0, -0.12, -2.0, 2.2, 1.0, 0.12),
        P("bloco", MADEIRA_ESC, 0, 0.3, -0.6, 2.0, 0.12, 0.6),
        P("cilindro", MADEIRA, 0, 1.9, 0.6, 0.14, 3.4, 0.14),
        P("extrusao", "#e74c3c", 0, 2.6, 0.6, 0, 0, 0.04, giro=90, anima="balancar",
          pontos=[(0, -0.8, 0), (1.1, -0.8, 0), (0, 0.9, 0)]),
        P("tubo", CORDA, 0, 0, 0, 0.04, 0, 0, pontos=[(0, 3.5, 0.6), (0, 1.6, 1.8), (0, 0.6, 2.3)]),
    ], lugares=[("banco", "sentar", 0, 0.36, -0.6), ("porta-coisas", "guardar", 0, 0.0, 1.1)])


ensaio = {"passo": 0}


def pensar_de_mentirinha(situacao, mem):
    """Modo ensaio: um roteiro que cria uma vara, um suporte, um barco e vai pescar (custo zero)."""
    grade = ler_mapa(situacao.get("mapa", ""))
    livres = [c for c, l in grade.items() if l == "."]
    eu = (situacao.get("bjarki", {}).get("i", 0), situacao.get("bjarki", {}).get("j", 0))
    e = ensaio
    e["passo"] += 1
    k = e["passo"]
    passos, pensamento = [], ""

    if k == 1:
        e["suporte"] = mais_perto(livres, (1, 1))
        e["caixa"] = mais_perto([c for c in livres if c != e["suporte"] and abs(c[0] - e["suporte"][0]) + abs(c[1] - e["suporte"][1]) >= 2], e["suporte"])
        pensamento = "(ensaio) Um pescador precisa de um lugar para guardar as varas e os peixes!"
        passos = [PASSO("Primeiro, um suporte de varas!", "encantado", criar=suporte_de_varas(e["suporte"])),
                  PASSO("E uma caixa para os peixes!", "gargalhada", "joinha", criar=caixa_de_peixes(e["caixa"]))]
    elif k == 2:
        pensamento = "(ensaio) Agora a vara. Vou guardar ela no suporte, bem arrumadinho."
        passos = [PASSO("Uma vara de pesca caprichada!", "encantado", criar=vara_de_pesca()),
                  PASSO("No gancho 1 ela fica linda.", "sorriso", acao=ACAO("colocar", "suporte de varas", "gancho 1"))]
    elif k == 3:
        beira = [c for c in livres if any(grade.get((c[0] + a, c[1] + b)) in (",", ":") for a in (-1, 0, 1) for b in (-1, 0, 1))]
        e["barco"] = mais_perto(beira, e["suporte"] or (0, 0))
        pensamento = "(ensaio) Sem barco não tem pescaria. Vou fazer um pertinho da praia."
        passos = [PASSO("Um barquinho com casco de verdade!", "gargalhada", criar=barquinho(e["barco"]))]
    elif k == 4:
        mar = [c for c, l in grade.items() if l == "~"]
        b = e["barco"]
        e["mar"] = mais_perto([c for c in mar if abs(c[0] - b[0]) + abs(c[1] - b[1]) >= 3], b)
        areia = [c for c, l in grade.items() if l == ":"]
        e["areia"] = mais_perto(areia, b)
        pensamento = "(ensaio) Pego a vara no suporte, entro no barco e vou para o mar!"
        passos = [PASSO("Vem comigo, vara!", "sorriso", acao=ACAO("pegar", "vara de pesca")),
                  PASSO("Banco do capitão!", "gargalhada", acao=ACAO("entrar", "barquinho", "banco")),
                  PASSO("Ao mar!", "encantado", "comemorar", acao=ACAO("mover", destino=e["mar"]))]
    elif k == 5:
        pensamento = "(ensaio) Hora de lançar a linha. Tomara que eles estejam com fome."
        passos = [PASSO("Lá vai!", "piscadinha", acao=ACAO("usar", "vara de pesca", uso=Uso(
                      movimento="lancar", tentativa="pescar um peixe", dificil=False,
                      se_der_certo="Fisguei um peixe azul!", se_der_errado="Só pesquei uma alga...",
                      novo_estado="", ganha=peixe("peixe azul", "#4fa3d1")))),
                  PASSO("Mais um, e esse é difícil...", "surpreso", acao=ACAO("usar", "vara de pesca", uso=Uso(
                      movimento="puxar", tentativa="pescar o peixe dourado", dificil=True,
                      se_der_certo="O PEIXE DOURADO! HAHAHA!", se_der_errado="Ele escapou! Fica pra próxima!",
                      novo_estado="", ganha=peixe("peixe dourado", "#f1c40f"))))]
    elif k == 6:
        pensamento = "(ensaio) Volta pra praia, guardo a vara no suporte e o peixe na caixa."
        passos = [PASSO("Voltando pra praia!", "sorriso", acao=ACAO("mover", destino=e["areia"])),
                  PASSO("Terra firme!", "gargalhada", acao=ACAO("sair")),
                  PASSO("Vara no lugar dela.", "sorriso", acao=ACAO("colocar", "suporte de varas", "gancho 1")),
                  PASSO("Agora o peixe...", "encantado", acao=ACAO("pegar", "peixe azul")),
                  PASSO("Pra caixa!", "gargalhada", "joinha", acao=ACAO("colocar", "caixa de peixes"))]
    else:
        alvo = random.choice(livres) if livres else eu
        pensamento = "(ensaio) O roteiro acabou. Agora só passeio pela ilha."
        passos = [PASSO(random.choice(["Que dia de pesca!", "Essa ilha é minha!", "Amanhã tem mais!"]),
                        "encantado", ir=alvo)]

    decisao = Decisao(pensamento=pensamento, objetivo="Virar o melhor pescador da ilha (ensaio).", passos=passos,
                      diario=f"Ensaio, parte {k}: {pensamento.replace('(ensaio) ', '')}", resumo_da_memoria=None)
    return decisao, 0.0, 0


# ---------------------------------------------------------------------
# 6. O SERVIDOR (entrega a ilha e responde às perguntas dela)
# ---------------------------------------------------------------------
class Servidor(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PASTA_SITE), **kwargs)

    def log_message(self, *args):          # deixa o terminal limpinho (só mostramos o que importa)
        pass

    def end_headers(self):                 # sempre a versão nova dos arquivos (sem cache velho do navegador)
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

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
                decisao, custo, n_antigas = (pensar_de_mentirinha if ENSAIO else pensar_com_claude)(situacao, mem)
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
            except Exception as e:          # qualquer outro problema: avisa a ilha em vez de deixar ela esperando
                print("  ERRO INESPERADO:", repr(e))
                return self.responder(500, {"erro": f"Erro no cérebro: {e!r}"})

            with trava:                     # guarda na memória o que ele decidiu
                mem = carregar_memoria()
                mem["objetivo"] = decisao.objetivo
                if n_antigas and decisao.resumo_da_memoria:      # memória cheia: troca as anotações velhas pelo resumo
                    mem["resumo"] = decisao.resumo_da_memoria[:1500]
                    mem["diario"] = mem["diario"][n_antigas:]
                    print("  (memória resumida: o diário antigo virou um resumo)")
                mem["diario"].append({"quando": agora(), "texto": decisao.diario})
                mem["diario"] = mem["diario"][-80:]
                salvar_memoria(mem)
            print("  Bjarki pensou:", decisao.pensamento)
            return self.responder(200, {"decisao": decisao.model_dump(), "custo": custo,
                                        "restantes": LIMITE_PENSAMENTOS - pensamentos_feitos,
                                        "gasto": custo_total, "limite_dolares": LIMITE_DOLARES})

        if self.path == "/api/criado":       # a ilha avisa: "este objeto novo existe agora"
            obj = self.ler_json()
            with trava:
                mem = carregar_memoria()
                mem["objetos"][obj["nome"]] = obj
                salvar_memoria(mem)
            print(f"  Criou: {obj.get('nome')} ({obj.get('tipo')}, {len(obj.get('pecas', []))} peças)")
            return self.responder(200, {"ok": True})

        if self.path == "/api/mundo":        # a ilha avisa: "agora cada coisa está neste lugar"
            mundo = self.ler_json()
            with trava:
                mem = carregar_memoria()
                mem["mundo"] = mundo
                salvar_memoria(mem)
            return self.responder(200, {"ok": True})

        if self.path == "/api/lembrar":      # algo importante aconteceu (ex. pescou um peixe): vai para o diário
            texto = str(self.ler_json().get("texto", ""))[:300]
            with trava:
                mem = carregar_memoria()
                mem["diario"].append({"quando": agora(), "texto": "(mundo) " + texto})
                salvar_memoria(mem)
            print("  Aconteceu:", texto)
            return self.responder(200, {"ok": True})

        self.responder(404, {"erro": "endereço desconhecido"})


if __name__ == "__main__":
    if not ENSAIO and not os.getenv("ANTHROPIC_API_KEY"):
        print("Não achei a ANTHROPIC_API_KEY no arquivo .env (na pasta do projeto).")
        print("Crie o .env (veja o .env.example) ou rode em modo ensaio:  python cerebro\\servidor.py --ensaio")
        sys.exit(1)
    if ENSAIO and ARQUIVO_MEMORIA.exists():
        ARQUIVO_MEMORIA.unlink()            # o ensaio sempre começa do zero (a memória de verdade não é tocada)
    endereco = f"http://localhost:{PORTA}"
    print("=" * 60)
    print(f" Cérebro do Bjarki ligado em {endereco}")
    print(f" Modo: {'ENSAIO (não gasta créditos)' if ENSAIO else f'{MODELO}, esforço {ESFORCO}'}")
    print(f" Memória: cerebro/{ARQUIVO_MEMORIA.name}")
    print(f" Limite desta execução: {LIMITE_PENSAMENTOS} pensamentos ou US$ {LIMITE_DOLARES:.2f}, o que vier primeiro")
    print(" Para desligar: aperte Ctrl+C aqui no terminal")
    print("=" * 60)
    servidor = ThreadingHTTPServer(("127.0.0.1", PORTA), Servidor)
    if "--sem-navegador" not in sys.argv:
        threading.Timer(1.0, lambda: webbrowser.open(endereco)).start()
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print(f"\nTchau! A memória ficou salva em cerebro/{ARQUIVO_MEMORIA.name}")

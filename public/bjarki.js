// =====================================================================
// bjarki.js  —  O PERSONAGEM BJARKI EM 3D
// =====================================================================
// Este arquivo tem SÓ o Bjarki (corpo, roupa, rosto, poses e animação).
// Ele não abre sozinho: as páginas .html (bjarki_3d.html e ilha.html)
// carregam ele com  <script src="bjarki.js"></script>  e depois chamam:
//
//     const bjarki = Bjarki.criarBjarki(renderer);
//     scene.add(bjarki.grupo);
//     ... e a cada quadro:  bjarki.atualizar(dt, tempo, { andando: true/false });
//
// Assim, qualquer melhoria no Bjarki aparece nas duas páginas de uma vez.
// =====================================================================
(function () {
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const suave = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
THREE.ColorManagement.legacyMode = false;            // cores fiéis aos códigos #hex

function criarBjarki(renderer) {
  let faseAndar = 0;                                  // em que ponto do passo ele está
  // =====================================================================
  // 2. MATERIAIS (estilo desenho animado = "toon")
  // =====================================================================
  const rampa = new THREE.DataTexture(new Uint8Array([120, 195, 255]), 3, 1, THREE.RedFormat);
  rampa.minFilter = rampa.magFilter = THREE.NearestFilter;
  rampa.needsUpdate = true;
  const mat = (cor, extra = {}) => new THREE.MeshToonMaterial({ color: cor, gradientMap: rampa, ...extra });
  const C = {
    pele: mat(0xf1a97c), peleEsc: mat(0xdf8d68), labio: mat(0x6e1a1f), lingua: mat(0xee7b78), dente: mat(0xffffff),
    olho: mat(0x3b2416), barba1: mat(0xe8822c), barba2: mat(0xf2923a), barba3: mat(0xdd7826),
    roupa: mat(0x2c3758), roupaEsc: mat(0x222b47), pelo1: mat(0xf6f0e4), pelo2: mat(0xe9dfcc), pelo3: mat(0xfffaf1),
    couro: mat(0x744528), couroEsc: mat(0x55311c), prata: mat(0xc9ccd0), prataEsc: mat(0x8f959c),
    branco: mat(0xffffff), iris: mat(0x7fb6e0), suor: mat(0xa8dcff),
    faixa: mat(0x9a8458), joia: mat(0x3fbf9f), bota: mat(0x6b4129), corda: mat(0xd9d4c6)
  };
  const PELOS = [C.pelo1, C.pelo2, C.pelo3], BARBAS = [C.barba1, C.barba2, C.barba3];
  const bochechaMat = new THREE.MeshBasicMaterial({ color: 0xff8f86, transparent: true, opacity: 0.5, depthWrite: false });

  // Contorno escuro de desenho: uma cópia "inflada" de cada peça, vista por dentro
  const contornoMat = new THREE.ShaderMaterial({
    uniforms: { cor: { value: new THREE.Color(0x3a2518) }, esp: { value: 0.0021 } },
    vertexShader: 'uniform float esp; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0);' +
      ' vec3 n = normalize(normalMatrix * normal); mv.xyz += n * esp * (-mv.z); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 cor; void main(){ gl_FragColor = vec4(cor, 1.0); }',
    side: THREE.BackSide
  });

  const contornoDe = cor => { const m = contornoMat.clone(); m.uniforms = { cor: { value: new THREE.Color(cor) }, esp: { value: 0.0019 } }; return m; };
  const contornoPelo = contornoDe(0xa8977c), contornoCabelo = contornoDe(0xa9501a);

  // Junta as normais de vértices repetidos na "costura" da geometria (evita riscos no contorno)
  function suavizar(geo) {
    geo.computeVertexNormals();
    const p = geo.attributes.position, n = geo.attributes.normal, mapa = new Map();
    for (let i = 0; i < p.count; i++) {
      const k = p.getX(i).toFixed(4) + ',' + p.getY(i).toFixed(4) + ',' + p.getZ(i).toFixed(4);
      if (!mapa.has(k)) mapa.set(k, []);
      mapa.get(k).push(i);
    }
    const s = V();
    for (const lista of mapa.values()) {
      if (lista.length < 2) continue;
      s.set(0, 0, 0);
      for (const i of lista) s.x += n.getX(i), s.y += n.getY(i), s.z += n.getZ(i);
      s.normalize();
      for (const i of lista) n.setXYZ(i, s.x, s.y, s.z);
    }
    return geo;
  }

  // Ajudante: cria uma peça, posiciona e coloca dentro de um "pai"
  function peca(geo, material, pai, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    pai.add(m);
    return m;
  }
  const esfera = (r, a = 24, b = 18) => suavizar(new THREE.SphereGeometry(r, a, b));

  // "Gota": a forma básica de cada tufo de pelo e de barba (redonda em cima, pontuda embaixo)
  const GOTA = (() => {
    const g = new THREE.SphereGeometry(1, 16, 12), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y < 0) { const f = -y; x *= 1 - 0.35 * f; z *= 1 - 0.35 * f; y *= 1.45; }
      p.setXYZ(i, x, y, z);
    }
    return suavizar(g);
  })();
  // Coloca um tufo: "dir" = para onde a ponta aponta; "frente" = para onde a face larga olha
  function tufo(pai, pos, dir, frente, larg, comp, esp, material) {
    const Y = dir.clone().normalize().negate();
    const Z = frente.clone().sub(Y.clone().multiplyScalar(frente.dot(Y))).normalize();
    const X = V().crossVectors(Y, Z);
    const m = peca(GOTA, material, pai);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    m.scale.set(larg / 2, comp / 2.45, esp / 2);
    m.position.copy(pos);
    return m;
  }

  // =====================================================================
  // 3. TEXTURAS PINTADAS À MÃO (com o "canvas" do navegador)
  // =====================================================================
  const PRATA = '#dcd8cc', AZUL = '#2c3758';
  function texturaDe(c) {
    const t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }
  function triangulo(g, x1, y1, x2, y2, x3, y3) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineTo(x3, y3); g.closePath(); }

  // --- Túnica: a textura que "embrulha" o corpo inteiro ---
  const Y_BAIXO = 0.40, Y_ALTO = 2.12;
  const tunicaCanvas = document.createElement('canvas');
  tunicaCanvas.width = 2048; tunicaCanvas.height = 512;
  {
    const g = tunicaCanvas.getContext('2d');
    const U = 2048 / (Math.PI * 2);
    const X = a => 1024 + a * U;                                 // ângulo ao redor do corpo -> pixel
    const Y = y => (Y_ALTO - y) / (Y_ALTO - Y_BAIXO) * 512;       // altura -> pixel
    g.fillStyle = AZUL; g.fillRect(0, 0, 2048, 512);
    g.fillStyle = '#26304e'; g.fillRect(0, Y(0.95), 2048, 512);   // saia um pouco mais escura
    // costuras da saia
    g.strokeStyle = '#1c2440'; g.lineWidth = 5;
    for (const a of [-2.3, -1.45, 1.45, 2.3]) { g.beginPath(); g.moveTo(X(a), Y(0.92)); g.lineTo(X(a), Y(0.42)); g.stroke(); }
    // barra da saia com dentinhos de triângulo
    g.fillStyle = '#1f2843'; g.fillRect(0, Y(0.56), 2048, Y(0.40) - Y(0.56));
    g.strokeStyle = PRATA; g.lineWidth = 4;
    g.beginPath(); g.moveTo(0, Y(0.56)); g.lineTo(2048, Y(0.56)); g.stroke();
    for (let x = 0; x < 2048; x += 40) { triangulo(g, x, Y(0.43), x + 20, Y(0.53), x + 40, Y(0.43)); g.stroke(); }
    // triângulos grandes no peito (como na referência), um de cada lado
    for (const s of [-1, 1]) {
      const a = s * 0.62;
      g.lineWidth = 9; g.strokeStyle = PRATA; g.lineJoin = 'miter';
      triangulo(g, X(a - 0.26), Y(1.52), X(a + 0.26), Y(1.52), X(a), Y(1.14)); g.stroke();
      g.fillStyle = '#36446f';
      triangulo(g, X(a - 0.12), Y(1.44), X(a + 0.12), Y(1.44), X(a), Y(1.27)); g.fill();
    }
    // triângulo central atrás da barba
    g.lineWidth = 9;
    triangulo(g, X(-0.3), Y(1.62), X(0.3), Y(1.62), X(0), Y(1.16)); g.stroke();
    // faixa de couro diagonal (do ombro até o quadril), com costura
    g.lineCap = 'round';
    g.strokeStyle = '#6f4226'; g.lineWidth = 34;
    g.beginPath(); g.moveTo(X(0.95), Y(2.0)); g.lineTo(X(-1.25), Y(1.0)); g.stroke();
    g.strokeStyle = '#c69a6a'; g.lineWidth = 3; g.setLineDash([9, 7]);
    for (const d of [-11, 11]) { g.beginPath(); g.moveTo(X(0.95), Y(2.0) + d); g.lineTo(X(-1.25), Y(1.0) + d); g.stroke(); }
    g.setLineDash([]);
    // pata de urso prateada nas costas (ele vira urso!)
    for (const cx of [0, 2048]) {
      const cy = Y(0.72);
      g.fillStyle = PRATA;
      g.beginPath(); g.ellipse(cx, cy + 10, 46, 36, 0, 0, Math.PI * 2); g.fill();
      for (let i = 0; i < 4; i++) {
        const ang = -Math.PI / 2 + (i - 1.5) * 0.55;
        g.beginPath(); g.arc(cx + Math.cos(ang) * 62, cy + 6 + Math.sin(ang) * 58, 15, 0, Math.PI * 2); g.fill();
      }
    }
  }

  // --- Tabardo: o painel da frente, com moldura de couro e divisas prateadas ---
  const tabardoCanvas = document.createElement('canvas');
  tabardoCanvas.width = 340; tabardoCanvas.height = 600;
  {
    const g = tabardoCanvas.getContext('2d');
    g.fillStyle = '#744528'; g.fillRect(0, 0, 340, 600);                      // moldura de couro
    g.strokeStyle = '#c99c6b'; g.lineWidth = 3; g.setLineDash([10, 8]);
    g.strokeRect(11, 11, 318, 578); g.setLineDash([]);                       // costura
    g.fillStyle = '#243052'; g.fillRect(24, 24, 292, 552);                    // tecido azul
    g.strokeStyle = PRATA; g.lineWidth = 4; g.strokeRect(38, 38, 264, 524);   // filete prateado
    g.fillStyle = PRATA;
    for (const cx of [118, 170, 222]) { triangulo(g, cx - 18, 60, cx + 18, 60, cx, 88); g.fill(); }
    // losango
    g.lineWidth = 6;
    g.beginPath(); g.moveTo(170, 112); g.lineTo(196, 150); g.lineTo(170, 188); g.lineTo(144, 150); g.closePath(); g.stroke();
    g.beginPath(); g.arc(170, 150, 9, 0, Math.PI * 2); g.fill();
    // três divisas (chevrons) apontando para baixo
    g.lineWidth = 14; g.lineJoin = 'miter';
    for (let k = 0; k < 3; k++) {
      const y = 220 + k * 72;
      g.beginPath(); g.moveTo(66, y); g.lineTo(170, y + 112); g.lineTo(274, y); g.stroke();
    }
    // dentinhos na barra
    for (let x = 44; x < 296; x += 36) { triangulo(g, x, 552, x + 18, 520, x + 36, 552); g.fill(); }
  }

  // =====================================================================
  // 4. O BJARKI
  // =====================================================================
  const bjarki = new THREE.Group();
  const corpoTodo = new THREE.Group();     // tudo que pula e balança junto
  bjarki.add(corpoTodo);
  const tronco = new THREE.Group();        // o tronco é um pouco achatado na frente/atrás
  tronco.scale.set(1, 1, 0.9);
  corpoTodo.add(tronco);

  // --- 4.1 Corpo: um "vaso" girado (torno) a partir de um perfil ---
  const PERFIL = [[1.04, 0.42], [1.1, 0.5], [1.09, 0.7], [1.05, 0.93], [1.08, 1.1], [1.15, 1.35],
    [1.12, 1.6], [1.0, 1.8], [0.78, 1.96], [0.5, 2.06], [0.22, 2.11]];
  const amostras = new THREE.SplineCurve(PERFIL.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(140);
  function raioEm(y) {                     // raio do corpo numa altura y
    y = Math.min(2.11, Math.max(0.42, y));
    for (let i = 1; i < amostras.length; i++) {
      const a = amostras[i - 1], b = amostras[i];
      if (y <= b.y) return a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y || 1);
    }
    return amostras[amostras.length - 1].x;
  }
  const pontoNoCorpo = (a, y, folga = 0) => { const r = raioEm(y) + folga; return V(Math.sin(a) * r, y, Math.cos(a) * r); };
  {
    const pts = [new THREE.Vector2(0, Y_BAIXO), new THREE.Vector2(0.96, Y_BAIXO), ...amostras, new THREE.Vector2(0, Y_ALTO)];
    const geo = new THREE.LatheGeometry(pts, 72, Math.PI);
    const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setY(i, (p.getY(i) - Y_BAIXO) / (Y_ALTO - Y_BAIXO));
    suavizar(geo);
    peca(geo, new THREE.MeshToonMaterial({ map: texturaDe(tunicaCanvas), gradientMap: rampa }), tronco);
  }

  // --- 4.2 Cinto de couro, fivela-medalhão, nó de pano e bolsinha ---
  function anelNoCorpo(y1, y2, saliencia, material) {
    const ym = (y1 + y2) / 2;
    const pts = [[raioEm(y1) - 0.01, y1], [raioEm(y1) + saliencia * 0.7, y1 + 0.015], [raioEm(ym) + saliencia, ym],
      [raioEm(y2) + saliencia * 0.7, y2 - 0.015], [raioEm(y2) - 0.01, y2]].map(([r, y]) => new THREE.Vector2(r, y));
    return peca(suavizar(new THREE.LatheGeometry(pts, 72)), material, tronco);
  }
  anelNoCorpo(0.9, 1.07, 0.055, C.couro);
  function medalhao(pai, raio) {           // disco prateado com raios, como os da roupa dele
    const m = new THREE.Group();
    pai.add(m);
    peca(suavizar(new THREE.CylinderGeometry(raio, raio, 0.04, 28)), C.prataEsc, m).rotation.x = Math.PI / 2;
    peca(suavizar(new THREE.TorusGeometry(raio, raio * 0.17, 8, 28)), C.prata, m, 0, 0, 0.02);
    for (let i = 0; i < 6; i++) {
      const r = peca(suavizar(new THREE.CylinderGeometry(raio * 0.07, raio * 0.07, raio * 1.7, 6)), C.prata, m, 0, 0, 0.025);
      r.rotation.z = i * Math.PI / 6;
    }
    peca(esfera(raio * 0.28, 12, 8), C.prata, m, 0, 0, 0.04);
    return m;
  }
  const fivela = medalhao(tronco, 0.12);
  fivela.position.copy(pontoNoCorpo(0, 0.985, 0.075));
  { // nó de pano (faixa) do lado direito dele
    const a = -0.75, p = pontoNoCorpo(a, 0.98, 0.09), fora = V(Math.sin(a), 0, Math.cos(a));
    peca(esfera(0.1), C.faixa, tronco, p.x, p.y, p.z).scale.set(1.15, 0.9, 0.75);
    tufo(tronco, p.clone().add(V(0.03, -0.06, 0)), V(0.15, -1, 0).add(fora.clone().multiplyScalar(0.12)), fora, 0.12, 0.42, 0.05, C.faixa);
    tufo(tronco, p.clone().add(V(-0.04, -0.06, 0)), V(-0.2, -1, 0).add(fora.clone().multiplyScalar(0.12)), fora, 0.11, 0.34, 0.05, C.faixa);
  }
  { // bolsinha de couro do lado esquerdo
    const a = 0.8, p = pontoNoCorpo(a, 0.78, 0.06);
    const b = new THREE.Group(); b.position.copy(p); b.rotation.y = a; tronco.add(b);
    peca(esfera(1), C.couro, b).scale.set(0.15, 0.13, 0.08);
    peca(esfera(1), C.couroEsc, b, 0, 0.07, 0.015).scale.set(0.155, 0.065, 0.08);
    peca(esfera(0.025, 10, 8), C.prata, b, 0, 0.04, 0.09);
  }

  // --- 4.3 Tabardo: uma superfície que acompanha a curva da saia ---
  const tabardo = new THREE.Group();
  const TAB = { a: 0.27, topo: 1.0, base: 0.06 };
  tabardo.position.copy(pontoNoCorpo(0, TAB.topo, 0.03));
  tronco.add(tabardo);
  {
    const cols = 12, lins = 24, pos = [], uvs = [], idx = [];
    const borda = { esq: [], dir: [], baixo: [] };
    for (let j = 0; j <= lins; j++) {
      const t = j / lins, y = TAB.topo + (TAB.base - TAB.topo) * t;
      for (let i = 0; i <= cols; i++) {
        const s = i / cols * 2 - 1, a = s * TAB.a;
        const p = pontoNoCorpo(a, Math.max(y, 0.5), 0.03 + t * 0.035).setY(y).sub(tabardo.position);
        pos.push(p.x, p.y, p.z); uvs.push(i / cols, 1 - t);
        if (i === 0) borda.esq.push(p); if (i === cols) borda.dir.push(p); if (j === lins) borda.baixo.push(p);
      }
    }
    for (let j = 0; j < lins; j++) for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i, b = a + cols + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx); geo.computeVertexNormals();
    const m = peca(geo, new THREE.MeshToonMaterial({ map: texturaDe(tabardoCanvas), gradientMap: rampa, side: THREE.DoubleSide }), tabardo);
    m.userData.semContorno = true;
    // bainha de couro em volta (dá espessura e acabamento)
    const caminho = [...borda.esq, ...borda.baixo.slice(1, -1), ...borda.dir.reverse()];
    peca(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(caminho, false, 'centripetal'), 120, 0.024, 8, false), C.couroEsc, tabardo);
  }

  // --- 4.4 Pelo branco nas laterais da saia ---
  for (const s of [-1, 1]) {
    const a = s * 1.05;
    for (let k = 0; k < 4; k++) {
      const y = 0.9 - k * 0.135, fora = V(Math.sin(a), 0, Math.cos(a));
      tufo(tronco, pontoNoCorpo(a, y, 0.01), V(0, -1, 0).add(fora.clone().multiplyScalar(0.25)), fora,
        0.3, 0.34, 0.16, [C.pelo1, C.pelo2, C.pelo3][k % 3]);
    }
  }

  // --- 4.5 Manto de pele: anéis de tufos em volta do pescoço + golas compridas ---
  {
    const base = [[0.42, 2.22], [0.5, 2.05], [0.9, 1.84], [1.12, 1.76], [1.2, 1.86], [1.08, 2.05], [0.8, 2.2], [0.42, 2.22]]
      .map(([r, y]) => new THREE.Vector2(r, y));
    peca(suavizar(new THREE.LatheGeometry(base, 48)), C.pelo2, tronco);
    const aneis = [ // [altura, raio, quantidade, largura, comprimento, quanto aponta para baixo]
      [2.2, 0.66, 14, 0.3, 0.36, 0.55], [2.06, 0.94, 18, 0.36, 0.44, 0.7], [1.88, 1.15, 22, 0.4, 0.5, 0.9]];
    const cores = [C.pelo1, C.pelo2, C.pelo3];
    aneis.forEach(([y, r, n, larg, comp, baixo], ai) => {
      for (let i = 0; i < n; i++) {
        const a = (i + (ai % 2) * 0.5) / n * Math.PI * 2;
        const fora = V(Math.sin(a), 0, Math.cos(a));
        if (ai === 2 && Math.abs(Math.cos(a)) > 0.93) continue;  // abre espaço para a barba na frente
        tufo(tronco, V(fora.x * r, y, fora.z * r), fora.clone().add(V(0, -baixo, 0)), fora.clone().add(V(0, 0.6, 0)),
          larg, comp, 0.2, cores[(i + ai) % 3]);
      }
    });
    // Golas compridas de pele descendo pelo peito, com anel de couro (igual à referência)
    for (const s of [-1, 1]) {
      const a = s * 0.5;
      const fora = V(Math.sin(a), 0, Math.cos(a));
      [[1.92, 0.3, 0.42], [1.74, 0.3, 0.44], [1.56, 0.28, 0.42]].forEach(([y, larg, comp], k) => {
        tufo(tronco, pontoNoCorpo(a, y, 0.1), V(0, -1, 0.12), fora, larg * 1.2, comp, 0.2, cores[(k + 1) % 3]);
      });
      const anel = pontoNoCorpo(a, 1.44, 0.11);
      const aro = peca(suavizar(new THREE.TorusGeometry(0.1, 0.045, 8, 20)), C.couro, tronco, anel.x, anel.y, anel.z);
      aro.rotation.x = Math.PI / 2; aro.scale.set(1.1, 0.8, 1);
      tufo(tronco, anel.clone().add(V(0, -0.04, 0)), V(0, -1, 0.1), fora, 0.28, 0.4, 0.18, C.pelo3);
      if (s < 0) { // pedrinha verde-turquesa no anel
        const j = peca(new THREE.OctahedronGeometry(0.07), C.joia, tronco, anel.x, anel.y, anel.z + 0.12);
        j.scale.set(0.8, 1.1, 0.6); j.userData.semContorno = true;
      }
    }
    // Medalhões nos ombros, cada um com uma pena pendurada
    for (const s of [-1, 1]) {
      const a = s * 0.92, p = V(Math.sin(a) * 1.0, 2.0, Math.cos(a) * 1.0);
      const m = medalhao(tronco, 0.13);
      m.position.copy(p);
      m.lookAt(p.clone().add(V(Math.sin(a), 0.7, Math.cos(a))));
      tufo(tronco, p.clone().add(V(0, -0.2, 0.06)), V(0, -1, 0.15), V(Math.sin(a), 0, Math.cos(a)), 0.1, 0.36, 0.06, C.couro);
    }
  }

  // --- 4.6 Pernas: calça bufante, punho de pelo, bota amarrada com corda ---
  // Cada perna é um grupo que gira no quadril (y = 0.5): é assim que ele anda.
  const PERNAS = [];
  for (const s of [-1, 1]) {
    const perna = new THREE.Group();
    perna.position.set(s * 0.48, 0.5, 0);
    corpoTodo.add(perna);
    PERNAS.push({ s, perna });
    peca(esfera(0.3), C.roupa, perna, 0, -0.08, 0).scale.set(1, 0.9, 1);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2, fora = V(Math.sin(a), 0, Math.cos(a));
      tufo(perna, V(fora.x * 0.27, -0.2, fora.z * 0.27), V(0, -1, 0).add(fora.clone().multiplyScalar(0.5)), fora,
        0.22, 0.24, 0.14, [C.pelo1, C.pelo2, C.pelo3][i % 3]);
    }
    peca(suavizar(new THREE.CylinderGeometry(0.22, 0.24, 0.22, 20)), C.roupaEsc, perna, 0, -0.35, 0);
    for (const y of [0.1, 0.17, 0.24]) {
      const c = peca(suavizar(new THREE.TorusGeometry(0.235, 0.03, 8, 24)), C.corda, perna, 0, y - 0.5, 0);
      c.rotation.x = Math.PI / 2; c.rotation.y = s * 0.12;
    }
    peca(esfera(0.3), C.bota, perna, 0, -0.42, 0.1).scale.set(0.95, 0.42, 1.3);
  }

  // --- 4.7 Cabeça ---
  const cabeca = new THREE.Group();
  cabeca.position.set(0, 2.85, 0.05);
  corpoTodo.add(cabeca);
  peca(esfera(0.9, 32, 24), C.pele, cabeca);
  function orientar(obj, frente, cima) {   // vira um objeto: eixo Z para "frente", Y para "cima"
    const Z = frente.clone().normalize();
    const Y = cima.clone().sub(Z.clone().multiplyScalar(cima.dot(Z))).normalize();
    obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V().crossVectors(Y, Z), Y, Z));
  }
  const naEsfera = (az, el, r) => V(Math.cos(el) * Math.sin(az) * r, Math.sin(el) * r, Math.cos(el) * Math.cos(az) * r);

  const OLHOS = [], SOBRANCELHAS = [], BOCHECHAS = [];
  for (const s of [-1, 1]) {
    // orelhas
    peca(esfera(0.19), C.pele, cabeca, s * 0.86, 0.04, -0.05).scale.set(0.55, 1, 0.85);
    peca(esfera(0.1), C.peleEsc, cabeca, s * 0.93, 0.04, -0.01).scale.set(0.4, 1, 0.75);
    // Olhos: três "versões" de cada olho, e a expressão escolhe qual aparece
    const grupoOlho = new THREE.Group();
    grupoOlho.position.set(s * 0.32, 0.17, 0.81);
    orientar(grupoOlho, naEsfera(s * 0.36, 0.19, 1), V(0, 1, 0));
    cabeca.add(grupoOlho);
    //  (1) fechado de felicidade (^ ^)
    const fechado = peca(suavizar(new THREE.TorusGeometry(0.11, 0.03, 10, 24, Math.PI)), C.olho, grupoOlho, 0, 0, 0.02);
    //  (2) aberto: branco, íris azul-clara (ele tem olhos claros), pupila e brilhinhos
    const aberto = new THREE.Group(); grupoOlho.add(aberto);
    peca(esfera(1), C.branco, aberto).scale.set(0.12, 0.15, 0.06);
    peca(esfera(1), C.iris, aberto, 0, -0.012, 0.03).scale.set(0.085, 0.11, 0.045);
    peca(esfera(1), C.olho, aberto, 0, -0.012, 0.05).scale.set(0.046, 0.062, 0.034);
    peca(esfera(0.028, 10, 8), C.branco, aberto, 0.03, 0.035, 0.08).userData.semContorno = true;
    const brilho = peca(esfera(0.018, 10, 8), C.branco, aberto, -0.028, -0.05, 0.075);
    brilho.userData.semContorno = true;
    //  (3) "> <" de vergonha
    const vergonha = new THREE.Group(); grupoOlho.add(vergonha);
    for (const k of [-1, 1]) {
      const dx = s * 0.11, dy = k * 0.06;
      const tr = peca(suavizar(new THREE.CapsuleGeometry(0.027, 0.07, 4, 8)), C.olho, vergonha, -s * 0.05 + dx / 2, dy / 2, 0.03);
      tr.rotation.z = Math.atan2(-dx, dy);
    }
    OLHOS.push({ s, fechado, aberto, brilho, vergonha });
    // ruguinhas de riso no canto do olho
    const rug = peca(suavizar(new THREE.CapsuleGeometry(0.014, 0.07, 4, 8)), C.peleEsc, cabeca, s * 0.5, 0.13, 0.71);
    rug.rotation.set(0, s * 0.6, s * 1.1);
    // bochechas coradas
    const b = peca(new THREE.CircleGeometry(0.13, 24), bochechaMat, cabeca, s * 0.5, 0.0, 0.72);
    b.rotation.y = s * 0.62; b.castShadow = false; b.userData.semContorno = true;
    BOCHECHAS.push(b);
    // sobrancelhas grossas (tufinhos) levantadas de alegria
    const sob = peca(esfera(1), C.barba3, cabeca);
    sob.position.copy(naEsfera(s * 0.33, 0.37, 0.9));
    orientar(sob, naEsfera(s * 0.33, 0.37, 1), V(-s * 0.3, 1, 0));
    sob.scale.set(0.15, 0.05, 0.055);
    SOBRANCELHAS.push({ s, sob, pos0: sob.position.clone(), q0: sob.quaternion.clone() });
  }
  // gotinha de suor (para quando ele fica sem graça)
  const suor = tufo(cabeca, V(0.6, 0.36, 0.7), V(0.15, 1, 0), V(0.6, 0.1, 0.8), 0.13, 0.22, 0.09, C.suor);
  suor.visible = false;
  const suorBase = suor.position.clone();
  peca(esfera(0.15), C.peleEsc, cabeca, 0, 0.0, 0.91).scale.set(1.15, 0.95, 1);   // nariz

  // Boca aberta numa gargalhada
  const boca = new THREE.Group();
  boca.position.set(0, -0.37, 0.73);
  cabeca.add(boca);
  peca(esfera(1), C.labio, boca).scale.set(0.3, 0.22, 0.2);
  const dentes = peca(suavizar(new THREE.CapsuleGeometry(0.045, 0.28, 4, 12)), C.dente, boca, 0, 0.12, 0.13);
  dentes.rotation.z = Math.PI / 2;
  peca(esfera(0.13), C.lingua, boca, 0, -0.1, 0.1).scale.set(1.25, 0.55, 1);

  // Bocas fechadas (sorrindo sem abrir a boca): linhas curvas desenhadas na pele
  const bocaFechada = new THREE.Group();
  bocaFechada.position.set(0, -0.37, 0.835);
  orientar(bocaFechada, naEsfera(0, -0.42, 1), V(0, 1, 0));
  cabeca.add(bocaFechada);
  const LABIO = mat(0x7a2a22);
  function linhaCurva(pontos, grossura = 0.026) {   // um "risco" grosso e arredondado seguindo pontos
    const curva = new THREE.CatmullRomCurve3(pontos.map(([x, y]) => V(x, y, -x * x * 0.7)));
    const g = new THREE.Group();
    peca(new THREE.TubeGeometry(curva, 40, grossura, 8, false), LABIO, g);
    for (const u of [0, 1]) { const p = curva.getPoint(u); peca(esfera(grossura, 10, 8), LABIO, g, p.x, p.y, p.z); }
    return g;
  }
  const arco = (cx, cy, r, de, ate, n = 14) => Array.from({ length: n + 1 }, (_, i) => {
    const a = de + (ate - de) * i / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });
  const BOCAS = {
    sorriso: linhaCurva(arco(0, 0.16, 0.2, -Math.PI / 2 - 0.8, -Math.PI / 2 + 0.8)),                // ‿ sorriso largo
    canto: linhaCurva([...arco(0.02, 0.15, 0.18, -Math.PI / 2 - 0.75, -Math.PI / 2 + 0.55), [0.16, 0.05]]), // sorrisinho de lado
    onda: linhaCurva(Array.from({ length: 17 }, (_, i) => { const x = -0.15 + i * 0.3 / 16; return [x, Math.sin(x / 0.15 * Math.PI * 1.5) * 0.025]; })), // ~ sem graça
    gato: linhaCurva([...arco(-0.065, 0.035, 0.065, Math.PI, 2 * Math.PI, 10), ...arco(0.065, 0.035, 0.065, Math.PI, 2 * Math.PI, 10).slice(1)])  // ω
  };
  for (const b of Object.values(BOCAS)) { bocaFechada.add(b); b.visible = false; }

  // Ajudante: "esculpe" uma casca em volta da cabeça. Para cada direção d, a função diz
  // o raio, um deslocamento extra e a cor. A casca serve de base para os tufos e mechas,
  // então nada fica flutuando: tudo nasce grudado nela.
  function esculpir(funcao) {
    const geo = new THREE.SphereGeometry(1, 128, 88);
    const p = geo.attributes.position, cores = [], d = V();
    for (let i = 0; i < p.count; i++) {
      d.fromBufferAttribute(p, i).normalize();
      const r = funcao(d);
      p.setXYZ(i, d.x * r.R + r.dx, d.y * r.R + r.dy, d.z * r.R + r.dz);
      cores.push(r.cor.r, r.cor.g, r.cor.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cores, 3));
    const m = peca(suavizar(geo), mat(0xffffff, { vertexColors: true }), cabeca);
    m.userData.familia = 'cabelo';
    return m;
  }
  const pontoDaCasca = (funcao, d) => { const r = funcao(d); return d.clone().multiplyScalar(r.R).add(V(r.dx, r.dy, r.dz)); };
  let semente = 11;
  const sorte = () => (semente = (semente * 16807) % 2147483647) / 2147483647;   // "aleatório" que sai sempre igual
  const BOLA = esfera(1, 18, 14);

  // Barba: base que segue o maxilar + bolinhas fofas por cima (o estilo de "nuvem" da primeira versão)
  {
    const corBase = new THREE.Color(0xdd7826);
    const barbaF = d => {
      const az = Math.atan2(d.x, d.z), cz = Math.cos(az);
      const limite = 0.3 - 0.62 * Math.pow(Math.max(cz, 0), 0.8);      // segue a linha do maxilar
      let m = 1 - suave(limite - 0.06, limite + 0.04, d.y);
      m *= suave(0.0, 0.25, cz);                                         // nada de barba na nuca
      const e = Math.pow(d.x / 0.34, 2) + Math.pow((d.y + 0.41) / 0.2, 2); // buraco da boca
      if (d.z > 0.4) m *= suave(0.75, 1.1, e);
      const baixo = suave(-0.3, -0.95, d.y);
      const R = 0.865 + m * (0.04 + 0.08 * baixo);
      const dy = -m * 0.22 * Math.pow(baixo, 1.2) * (0.3 + 0.7 * cz);
      return { R, dx: -d.x * m * baixo * 0.2, dy, dz: m * baixo * 0.08, m, baixo, e, az, cor: corBase };
    };
    esculpir(barbaF);
    const B = [C.barba1, C.barba2];
    for (let el = 0.3; el > -1.45; el -= 0.2) {
      for (let az = -1.5; az <= 1.5; az += 0.24) {
        const a = az + (sorte() - 0.5) * 0.08, d = naEsfera(a, el + (sorte() - 0.5) * 0.06, 1);
        const r = barbaF(d);
        if (r.m < 0.75 || (d.z > 0.4 && r.e < 1.45)) continue;
        const raio = 0.15 + 0.1 * r.baixo + sorte() * 0.03;
        const p = pontoDaCasca(barbaF, d).add(d.clone().multiplyScalar(-raio * 0.35));
        const bola = peca(BOLA, B[Math.floor(sorte() * 2)], cabeca, p.x, p.y, p.z);
        bola.scale.set(raio * 1.15, raio * 1.05, raio * 0.85);
        orientar(bola, d, V(0, 1, 0));
        bola.userData.familia = 'cabelo';
      }
    }
    // bigodão: dois tufos fofos saindo de baixo do nariz
    for (const s of [-1, 1]) {
      const b = tufo(cabeca, V(s * 0.15, -0.16, 0.88), V(s, -0.55, 0.3), V(0, 0.3, 1), 0.27, 0.46, 0.19, C.barba2);
      b.userData.familia = 'cabelo';
    }
  }

  // Cabelo: base fina + mechas grandes deitadas, penteadas para trás (raiz redonda na testa, ponta lá atrás)
  {
    const corBase = new THREE.Color(0xdd7826), corClara = new THREE.Color(0xf2923a);
    const cabeloF = d => {
      const az = Math.atan2(d.x, d.z), cz = Math.cos(az);
      let limite = cz >= 0 ? 0.36 + 0.26 * cz * cz : 0.36 + 0.86 * cz;  // linha do cabelo
      if (cz < 0) limite += 0.1 * Math.abs(Math.sin(az * 7)) * -cz;      // pontinhas na nuca
      const tem = suave(limite - 0.02, limite + 0.07, d.y);
      const volume = 0.015 + 0.03 * Math.max(0, -cz) + 0.08 * suave(0.4, 0.95, d.y);
      const fio = Math.pow(Math.abs(Math.sin(az * 9)), 0.6) * Math.max(0, -cz);   // fios descendo na nuca
      const cor = corBase.clone().lerp(corClara, fio * 0.6);
      return { R: 0.875 + tem * (0.03 + volume + 0.025 * fio), dx: 0, dy: 0, dz: 0, tem, limite, cor };
    };
    esculpir(cabeloF);
    const nuca = V(0, -0.55, -1).normalize();               // para onde as mechas "escorrem"
    const H = [C.barba1, C.barba2];
    const mechas = [];
    for (let el = 1.45; el > -0.75; el -= 0.24) {
      const passo = 0.3 / Math.max(0.3, Math.cos(el));
      for (let az = -Math.PI; az < Math.PI; az += passo) {
        const d = naEsfera(az + (sorte() - 0.5) * passo * 0.5, el + (sorte() - 0.5) * 0.05, 1);
        const r = cabeloF(d);
        if (r.tem < 0.85 || d.y < r.limite + 0.06 || (d.z < -0.3 && d.y < 0.8)) continue;   // atrás fica liso
        mechas.push(d);
      }
    }
    for (const d of mechas) {
      let dir = nuca.clone().sub(d.clone().multiplyScalar(nuca.dot(d)));
      if (dir.length() < 0.05) dir = V(0, -1, 0);
      const p = pontoDaCasca(cabeloF, d).add(d.clone().multiplyScalar(-0.02));
      const frente = d.y > 0.5 && d.z > 0.2;                // as da frente formam um topete um pouco maior
      const m = tufo(cabeca, p, dir, d, frente ? 0.44 : 0.36 + sorte() * 0.05, frente ? 0.82 : 0.72 + sorte() * 0.1, 0.15,
        H[Math.floor(sorte() * H.length)]);
      m.userData.familia = 'cabelo';
    }
  }

  // --- 4.8 Braços e mãos (posicionados por "cinemática inversa": dizemos onde a mão vai e o cotovelo se ajeita) ---
  const A_SUP = 0.62, B_INF = 0.6, BAIXO = V(0, -1, 0);
  function criarBraco(s) {
    const b = { s, ombro: V(s * 1.08, 1.7, 0.02) };
    b.sup = new THREE.Group(); corpoTodo.add(b.sup);
    peca(suavizar(new THREE.CapsuleGeometry(0.21, A_SUP - 0.1, 6, 18)), C.roupa, b.sup, 0, -A_SUP / 2, 0);
    b.inf = new THREE.Group(); corpoTodo.add(b.inf);
    peca(esfera(0.2), C.roupa, b.inf);
    peca(suavizar(new THREE.CapsuleGeometry(0.19, B_INF - 0.14, 6, 18)), C.roupa, b.inf, 0, -B_INF / 2, 0);
    for (let i = 0; i < 9; i++) {                            // punho de pelo no antebraço
      const a = i / 9 * Math.PI * 2, fora = V(Math.cos(a), 0, Math.sin(a));
      tufo(b.inf, V(fora.x * 0.17, -0.1, fora.z * 0.17), V(0, -1, 0).add(fora.clone().multiplyScalar(0.35)), fora,
        0.19, 0.2, 0.11, [C.pelo1, C.pelo2, C.pelo3][i % 3]);
    }
    peca(suavizar(new THREE.CylinderGeometry(0.205, 0.2, 0.17, 20)), C.couro, b.inf, 0, -B_INF + 0.13, 0);  // bracelete
    for (const y of [-B_INF + 0.05, -B_INF + 0.21]) {
      const aro = peca(suavizar(new THREE.TorusGeometry(0.205, 0.022, 8, 24)), C.couroEsc, b.inf, 0, y, 0);
      aro.rotation.x = Math.PI / 2;
    }
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * Math.PI * 2 + 0.4;
      peca(esfera(0.03, 10, 8), C.prata, b.inf, Math.cos(a) * 0.215, -B_INF + 0.13, Math.sin(a) * 0.215);
    }
    // Mão: palma com luva sem dedos, 4 dedos com 2 juntas e o polegar
    b.mao = new THREE.Group(); b.mao.scale.setScalar(1.3); corpoTodo.add(b.mao);
    peca(esfera(1), C.roupaEsc, b.mao, 0, -0.13, 0).scale.set(0.155, 0.14, 0.095);
    b.dedos = [];
    for (let i = 0; i < 4; i++) {
      const base = new THREE.Group(); base.position.set(-0.105 + i * 0.07, -0.23, 0); b.mao.add(base);
      const escala = i === 0 || i === 3 ? 0.88 : 1;
      peca(suavizar(new THREE.CapsuleGeometry(0.047, 0.04, 4, 10)), C.pele, base, 0, -0.055 * escala, 0).scale.setScalar(escala);
      const ponta = new THREE.Group(); ponta.position.set(0, -0.11 * escala, 0); base.add(ponta);
      peca(suavizar(new THREE.CapsuleGeometry(0.044, 0.02, 4, 10)), C.pele, ponta, 0, -0.045 * escala, 0).scale.setScalar(escala);
      b.dedos.push({ base, ponta, i });
    }
    b.polegar = new THREE.Group(); b.polegar.position.set(s * 0.11, -0.1, 0.04); b.mao.add(b.polegar);
    peca(suavizar(new THREE.CapsuleGeometry(0.052, 0.05, 4, 10)), C.pele, b.polegar, 0, -0.065, 0);
    const pontaPol = new THREE.Group(); pontaPol.position.set(0, -0.13, 0); b.polegar.add(pontaPol);
    peca(suavizar(new THREE.CapsuleGeometry(0.048, 0.02, 4, 10)), C.pele, pontaPol, 0, -0.04, 0);
    // estado atual (vai sendo "puxado" suavemente para a pose desejada)
    b.W = V(); b.P = V(); b.q = new THREE.Quaternion(); b.curva = 0.5; b.abre = 0; b.dirPol = V(s, -0.5, 0.3).normalize();
    b.iniciado = false;
    return b;
  }
  const bracos = [criarBraco(-1), criarBraco(1)];

  // Contorno de desenho em todas as peças do Bjarki
  {
    const lista = [];
    bjarki.traverse(o => { if (o.isMesh && !o.userData.semContorno) lista.push(o); });
    for (const o of lista) {
      const fam = o.userData.familia || (PELOS.includes(o.material) ? 'pelo' : BARBAS.includes(o.material) ? 'cabelo' : '');
      const c = new THREE.Mesh(o.geometry, fam === 'pelo' ? contornoPelo : fam === 'cabelo' ? contornoCabelo : contornoMat);
      c.userData.semContorno = true; c.raycast = () => {};
      o.add(c);
    }
  }

  // =====================================================================
  // 5. POSES
  // =====================================================================
  // Para cada mão: W = onde fica o pulso, P = para onde o cotovelo aponta,
  // f = para onde os dedos apontam, n = para onde a palma olha,
  // curva = 0 (mão aberta) a 1 (punho fechado), pol = direção do polegar (no espaço da mão)
  function pose(nome, s, t) {
    if (nome === 'joinha') return { W: V(s * 0.98, 1.28, 0.98), P: V(s, -0.9, -0.2), f: V(-s * 0.12, 0.12, 1), n: V(-s, 0, 0),
      curva: 1, pol: V(s, 0.08, 0.05), abre: 0 };
    if (nome === 'acenar' && s < 0) {
      const w = Math.sin(t * 9);
      return { W: V(s * 1.42 + s * 0.05 * w, 2.5, 0.42), P: V(s, -0.7, -0.2), f: V(s * 0.12 + 0.35 * w, 1, 0.12), n: V(0, 0, 1),
        curva: 0.12, pol: V(s * 0.8, -0.5, 0.25), abre: 1 };
    }
    if (nome === 'comemorar') return { W: V(s * 1.36, 2.45, 0.34), P: V(s, -0.6, -0.4), f: V(s * 0.45, 1, 0.1), n: V(0, 0, 1),
      curva: 0.1, pol: V(s * 0.8, -0.5, 0.25), abre: 1 };
    if (nome === 'cocar' && s < 0) {          // coçando a barba, sem graça
      const c = Math.sin(t * 14) * 0.03;
      return { W: V(s * 0.62, 1.66 + c, 1.0), P: V(s, -1, -0.1), f: V(-s * 0.35, 1, 0.25), n: V(-s * 0.55, 0, -0.8),
        curva: 0.55, pol: V(s * 0.6, -0.6, 0.4), abre: 0.1 };
    }
    if (nome === 'andar') {                   // braços balançando ao contrário das pernas
      const vai = s * Math.sin(faseAndar);
      return { W: V(s * 1.36, 1.1 + Math.abs(vai) * 0.08, vai * 0.42), P: V(s * 0.6, 0, -1), f: V(0, -1, 0.15 + vai * 0.4), n: V(-s, 0, 0),
        curva: 0.65, pol: V(-s * 0.3, -0.6, 0.7), abre: 0 };
    }
    // padrão: mãos apoiadas no cinto, como na imagem da taverna
    return { W: V(s * 0.8, 1.12, 0.82), P: V(s, -0.1, -0.8), f: V(-s * 0.5, -0.8, 0.38), n: V(-s * 0.55, 0, -0.84),
      curva: 0.35, pol: V(s * 0.3, -0.75, 0.55), abre: 0.2 };
  }

  function ik(S, W, P) {                    // calcula o cotovelo (triângulo ombro-cotovelo-pulso)
    const d = W.clone().sub(S);
    const L = Math.min(Math.max(d.length(), 0.2), A_SUP + B_INF - 0.02);
    const dir = d.normalize();
    const x = (A_SUP * A_SUP - B_INF * B_INF + L * L) / (2 * L);
    const h = Math.sqrt(Math.max(0, A_SUP * A_SUP - x * x));
    const pp = P.clone().sub(dir.clone().multiplyScalar(P.dot(dir))).normalize();
    const E = S.clone().addScaledVector(dir, x).addScaledVector(pp, h);
    return { E, W: S.clone().addScaledVector(dir, L) };
  }
  const mTemp = new THREE.Matrix4();
  function quaternionDaMao(f, n) {
    const Y = f.clone().normalize().negate();
    const Z = n.clone().sub(Y.clone().multiplyScalar(n.dot(Y))).normalize();
    const X = V().crossVectors(Y, Z);
    return new THREE.Quaternion().setFromRotationMatrix(mTemp.makeBasis(X, Y, Z));
  }
  function atualizarBraco(b, alvo, k) {
    const q = quaternionDaMao(alvo.f, alvo.n);
    if (!b.iniciado) { b.W.copy(alvo.W); b.P.copy(alvo.P); b.q.copy(q); b.iniciado = true; }
    b.W.lerp(alvo.W, k); b.P.lerp(alvo.P, k); b.q.slerp(q, k);
    b.curva += (alvo.curva - b.curva) * k; b.abre += (alvo.abre - b.abre) * k;
    b.dirPol.lerp(alvo.pol.clone().normalize(), k).normalize();
    const { E, W } = ik(b.ombro, b.W, b.P);
    b.sup.position.copy(b.ombro); b.sup.quaternion.setFromUnitVectors(BAIXO, E.clone().sub(b.ombro).normalize());
    b.inf.position.copy(E); b.inf.quaternion.setFromUnitVectors(BAIXO, W.clone().sub(E).normalize());
    b.mao.position.copy(W); b.mao.quaternion.copy(b.q);
    for (const d of b.dedos) {
      d.base.rotation.set(-b.curva * 1.55, 0, (d.i - 1.5) * 0.13 * b.abre);
      d.ponta.rotation.x = -b.curva * 1.4;
    }
    b.polegar.quaternion.setFromUnitVectors(BAIXO, b.dirPol);
  }

  // =====================================================================
  // 5b. EXPRESSÕES DO ROSTO
  // =====================================================================
  // olhos: [olho direito, olho esquerdo] -> 'fechado', 'aberto', 'brilho' ou 'vergonha'
  // boca: [largura, altura]; riso: quanto ele chacoalha rindo (0 a 1)
  // sob: quanto cada sobrancelha sobe; giro: inclinação das sobrancelhas
  const EXPR = {
    gargalhada: { olhos: ['fechado', 'fechado'], boca: [1, 1], riso: 1, sob: [0, 0], giro: [0, 0], cora: 0.5, fala: 'HAHAHA!' },
    sorriso: { olhos: ['fechado', 'fechado'], fechada: 'sorriso', boca: [0.8, 0.42], riso: 0.15, sob: [0.01, 0.01], giro: [0, 0], cora: 0.45, fala: 'Que dia bonito!' },
    piscadinha: { olhos: ['aberto', 'fechado'], fechada: 'canto', boca: [0.85, 0.55], riso: 0.2, sob: [0.035, -0.02], giro: [0.15, -0.15], cora: 0.45,
      fala: 'Fica entre nós, hein?' },
    surpreso: { olhos: ['aberto', 'aberto'], boca: [0.42, 0.62], riso: 0, sob: [0.05, 0.05], giro: [0.1, 0.1], cora: 0.25, dentes: false,
      fala: 'Ôôô! Sério?!' },
    semgraca: { olhos: ['vergonha', 'vergonha'], fechada: 'onda', boca: [0.62, 0.34], riso: 0.05, sob: [0.02, 0.02], giro: [-0.35, -0.35], cora: 0.85,
      suor: true, pose: 'cocar', fala: 'Acho que... comecei mal.' },
    encantado: { olhos: ['brilho', 'brilho'], fechada: 'gato', boca: [0.78, 0.7], riso: 0.3, sob: [0.03, 0.03], giro: [0.12, 0.12], cora: 0.9,
      fala: 'Agora eu tenho uma irmã?!' }
  };
  let rosto = 'gargalhada';
  const qGiro = new THREE.Quaternion(), EIXO_Z = V(0, 0, 1);
  function aplicarRosto(t) {
    const e = EXPR[rosto];
    OLHOS.forEach((o, i) => {
      const tipo = e.olhos[i];
      o.fechado.visible = tipo === 'fechado';
      o.aberto.visible = tipo === 'aberto' || tipo === 'brilho';
      o.brilho.visible = tipo === 'brilho';
      o.vergonha.visible = tipo === 'vergonha';
      const piscando = (t + i * 0.02) % 3.7 < 0.12 && tipo === 'aberto' && rosto !== 'surpreso';
      o.aberto.scale.set(tipo === 'brilho' ? 1.12 : 1, piscando ? 0.12 : tipo === 'brilho' ? 1.12 : rosto === 'surpreso' ? 1.15 : 1, 1);
    });
    SOBRANCELHAS.forEach((b, i) => {
      b.sob.position.copy(b.pos0).add(V(0, e.sob[i], 0));
      b.sob.quaternion.copy(b.q0).multiply(qGiro.setFromAxisAngle(EIXO_Z, e.giro[i] * b.s));
    });
    bochechaMat.opacity = e.cora;
    BOCHECHAS.forEach(b => b.scale.setScalar(0.8 + e.cora * 0.4));
    dentes.visible = e.dentes !== false;
    boca.visible = !e.fechada;                       // boca aberta ou...
    for (const [nome, b] of Object.entries(BOCAS)) b.visible = e.fechada === nome;   // ...um dos sorrisos fechados
    bocaFechada.scale.setScalar(1 + Math.abs(Math.sin(t * 6)) * 0.04 * e.riso);
    suor.visible = !!e.suor;
    suor.position.copy(suorBase).add(V(0, -((t * 0.25) % 0.12), 0));
  }

  // =====================================================================
  // 6. ESTADO E ANIMAÇÃO DE CADA QUADRO
  // =====================================================================
  let acao = 'cinto', fimAcao = 0, agora = 0, anda = 0, senta = 0;
  const PERNA_AMPLITUDE = 0.55;

  // --- Segurar coisas na mão direita (s = +1) e fazer movimentos de "usar" ---
  // O objeto segurado vira "filho" do corpo e, a cada quadro, é colocado com a "pega" dentro do punho.
  let segurado = null, uso = null, inclAtual = 0.75, giroAtual = 0;
  const pegaSeg = V(), qObj = new THREE.Quaternion(), qGiroObj = new THREE.Quaternion(), EIXO_X = V(1, 0, 0), EIXO_Y = V(0, 1, 0);
  const MAO_SEGURA = bracos[1];
  // Para cada movimento: onde fica o pulso (W) e quanto o objeto inclina para frente (incl, em radianos), com p de 0 a 1
  function movimentoDaMao(t) {
    const p = uso ? Math.min(1, (t - uso.ini) / uso.dur) : 0, nome = uso ? uso.mov : '';
    let W = V(0.95, 1.25, 0.8), incl = 0.75, giro = 0;
    if (nome === 'lancar') {
      const f = suave(0.3, 0.5, p);
      W = V(0.95, 2.2, 0.1).lerp(V(0.95, 1.55, 1.1), f); incl = -0.35 + 1.6 * f;
    } else if (nome === 'puxar') {
      const f = suave(0.15, 0.6, p) * (1 - suave(0.8, 1, p));
      W = V(0.95, 1.45, 1.0).lerp(V(0.95, 2.0, 0.3), f); incl = 1.15 - 0.95 * f + Math.sin(t * 20) * 0.05 * f;
    } else if (nome === 'balancar') { incl = 0.75 + 0.6 * Math.sin(t * 8); W = V(0.95, 1.35, 0.85 + 0.1 * Math.sin(t * 8)); }
    else if (nome === 'bater') { const f = (p * 3) % 1; incl = f < 0.6 ? -0.4 : 1.5; W = f < 0.6 ? V(0.95, 2.1, 0.5) : V(0.95, 1.3, 1.1); }
    else if (nome === 'levantar') { const f = suave(0, 0.3, p); W = W.lerp(V(0.95, 2.6, 0.4), f); incl = 0.75 * (1 - f); }
    else if (nome === 'girar') { giro = p * Math.PI * 4; incl = 1.0; W = V(0.95, 1.35, 0.95); }
    else if (nome === 'mexer') { W = V(0.95 + 0.18 * Math.cos(t * 7), 1.3, 0.85 + 0.18 * Math.sin(t * 7)); incl = 1.1; }
    return { W, incl, giro };
  }
  function poseSegurando(t) {
    const m = movimentoDaMao(t);
    return { pose: { W: m.W, P: V(1, -0.9, -0.2), f: V(-0.12, 0.12, 1), n: V(-1, 0, 0), curva: 1, pol: V(1, 0.08, 0.05), abre: 0 },
      incl: m.incl, giro: m.giro };
  }

  function atualizar(dt, t, opcoes = {}) {
    agora = t;
    if (acao !== 'cinto' && t > fimAcao) acao = 'cinto';
    const e = EXPR[rosto];

    // "anda" vai de 0 (parado) a 1 (andando) suavemente, para não dar trancos
    const querAndar = opcoes.andando && acao === 'cinto' ? 1 : 0;
    anda += (querAndar - anda) * (1 - Math.pow(0.002, dt));
    faseAndar += dt * 7 * anda;
    senta += ((opcoes.sentado ? 1 : 0) - senta) * (1 - Math.pow(0.002, dt));
    for (const { s, perna } of PERNAS) perna.rotation.x = s * Math.sin(faseAndar) * PERNA_AMPLITUDE * anda - 1.45 * senta;
    if (uso && t > uso.ini + uso.dur) uso = null;

    // Gargalhada em "ondas": de vez em quando ele chacoalha de rir
    const riso = suave(0, 0.3, Math.sin(t * 0.9)) * e.riso * (1 - anda * 0.7);
    let pulo = (Math.abs(Math.sin(t * 3)) * 0.05 + riso * Math.abs(Math.sin(t * 13)) * 0.035) * (1 - anda)
      + Math.abs(Math.sin(faseAndar)) * 0.09 * anda;
    if (acao === 'comemorar') pulo = Math.abs(Math.sin((fimAcao - t) / 1.8 * Math.PI * 2)) * 0.9;
    corpoTodo.position.y = pulo;
    corpoTodo.rotation.z = Math.sin(t * 1.5) * 0.04 * (1 - anda) + Math.sin(faseAndar) * 0.06 * anda;
    corpoTodo.rotation.x = 0.06 * anda;                  // inclina um pouquinho para frente ao andar
    cabeca.rotation.z = Math.sin(t * 1.5 + 0.6) * 0.08 * (1 - anda) - Math.sin(faseAndar) * 0.04 * anda;
    cabeca.rotation.x = -0.06 - riso * 0.1 + Math.sin(t * 6) * 0.025 * (1 - anda) - 0.05 * anda;
    const kb = 1 - Math.pow(0.001, dt);
    boca.scale.x += (e.boca[0] - boca.scale.x) * kb;
    boca.scale.y += (e.boca[1] * (0.92 + Math.abs(Math.sin(t * (riso > 0.5 ? 13 : 6))) * 0.3 * Math.max(e.riso, 0.2)) - boca.scale.y) * kb;
    aplicarRosto(t);
    tabardo.rotation.x = -0.02 - (acao === 'comemorar' ? 0.12 * Math.abs(Math.sin(t * 7))
      : 0.02 * Math.abs(Math.sin(t * 6)) * (1 - anda) + 0.1 * Math.abs(Math.sin(faseAndar)) * anda);

    const k = 1 - Math.pow(0.0008, dt);
    let poseAtual = acao;
    if (acao === 'cinto') poseAtual = anda > 0.5 ? 'andar' : (e.pose || 'cinto');
    for (const b of bracos) {
      // a mão direita segura o objeto (ou faz o movimento de "usar") quando não está acenando/comemorando
      if (b === MAO_SEGURA && (segurado || uso) && (acao === 'cinto' || uso)) {
        const ps = poseSegurando(t);
        atualizarBraco(b, ps.pose, k);
        inclAtual += (ps.incl - inclAtual) * Math.min(1, k * 1.5);
        giroAtual = ps.giro;
      } else atualizarBraco(b, pose(poseAtual, b.s, t), k);
    }
    if (segurado) {                          // põe a "pega" do objeto dentro do punho, inclinado para frente
      qObj.setFromAxisAngle(EIXO_X, inclAtual).multiply(qGiroObj.setFromAxisAngle(EIXO_Y, giroAtual));
      segurado.quaternion.copy(qObj);
      const punho = V(0, -0.15, 0.02).applyQuaternion(MAO_SEGURA.mao.quaternion).multiplyScalar(1.3).add(MAO_SEGURA.mao.position);
      segurado.position.copy(punho).sub(pegaSeg.clone().applyQuaternion(qObj));
    }
  }

  return {
    grupo: bjarki,                  // coloque isto na cena: scene.add(bjarki.grupo)
    cabeca,                         // útil para posicionar o balão de fala
    EXPR,                           // lista de expressões (cada uma com sua fala)
    atualizar,
    fazer(nome, duracao) { acao = nome; fimAcao = agora + duracao; },   // 'joinha', 'acenar', 'comemorar'
    // segurar(objeto3D, pega): põe um objeto na mão direita; segurar(null) solta (quem chamou decide onde ele vai)
    segurar(obj, pega) {
      segurado = obj || null;
      if (obj) { pegaSeg.copy(pega || V()); corpoTodo.add(obj); inclAtual = 0.75; }
    },
    // usar('lancar' | 'puxar' | 'balancar' | 'bater' | 'levantar' | 'girar' | 'mexer', segundos)
    usar(mov, duracao) { uso = { mov, ini: agora, dur: duracao }; acao = 'cinto'; },
    get segurando() { return segurado; },
    get acao() { return acao; },
    get rosto() { return rosto; },
    set rosto(nome) { if (EXPR[nome]) rosto = nome; }
  };
}

// =====================================================================
// CÂMERA ORBITAL FEITA À MÃO (arrastar, rodinha, pinça) — usada pelas duas páginas
// =====================================================================
function controleOrbital(canvas, camera, op) {
  const c = { teta: op.teta, fi: op.fi, dist: op.dist, alvo: op.alvo || V(), segurando: false };
  const ponteiros = new Map();
  let arrasto = 0, pinca = 0;
  const limitar = d => Math.min(op.distMax, Math.max(op.distMin, d));
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY }); arrasto = 0; c.segurando = true; });
  canvas.addEventListener('pointermove', e => {
    const p = ponteiros.get(e.pointerId); if (!p) return;
    if (ponteiros.size === 1) {
      c.teta -= (e.clientX - p.x) * 0.008;
      c.fi = Math.min(op.fiMax || 1.65, Math.max(0.35, c.fi - (e.clientY - p.y) * 0.006));
      arrasto += Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y);
    }
    p.x = e.clientX; p.y = e.clientY;
    if (ponteiros.size === 2) {
      const [a, b] = [...ponteiros.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinca) c.dist = limitar(c.dist * pinca / d);
      pinca = d; arrasto = 99;
    }
  });
  const soltar = e => {
    if (ponteiros.size === 1 && arrasto < 6 && op.aoClicar) {
      const r = canvas.getBoundingClientRect();
      op.aoClicar(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1));
    }
    ponteiros.delete(e.pointerId); pinca = 0; c.segurando = ponteiros.size > 0;
  };
  canvas.addEventListener('pointerup', soltar);
  canvas.addEventListener('pointercancel', e => { ponteiros.delete(e.pointerId); pinca = 0; c.segurando = ponteiros.size > 0; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); c.dist = limitar(c.dist * (1 + e.deltaY * 0.001)); }, { passive: false });
  c.posicionar = () => {
    camera.position.set(c.alvo.x + c.dist * Math.sin(c.fi) * Math.sin(c.teta), c.alvo.y + c.dist * Math.cos(c.fi),
      c.alvo.z + c.dist * Math.sin(c.fi) * Math.cos(c.teta));
    camera.lookAt(c.alvo);
  };
  return c;
}

window.Bjarki = { criarBjarki, controleOrbital, V, suave };
})();

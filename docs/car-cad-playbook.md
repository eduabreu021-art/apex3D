# Playbook de Modelagem Procedural de Carros (`carCadBuilder3d.ts`)

Conhecimento reutilizável consolidado no refino do carro #1 (`GL GT1 1993` / `CHAMPS-53`, cortes S2-C.39 a S2-C.46) para aplicar nos demais carros sem repetir erros nem retrabalho. Leia sob demanda apenas ao modelar, auditar ou refinar veículos.

## 1. Travas Estruturais e Orçamento por Carro Herói

- **Draw calls:** `heroDrawCalls <= 12`. Detalhes novos (pedestais, aletas, frisos, limpadores, shut-lines, tampinha do tanque) entram nos grupos existentes (`cad_paintBody`, `cad_saiaAndTrim`, `cad_glassAndLenses`, `cad_frontOpticsAndBadges`) com `0` draw calls extras.
- **Buffers e render:** `Uint16Array` (`maxVerts <= 65.535`; referência medida S2-C.40..C.42: `14.837–14.961` verts / `35.800–37.936` tris), normais `Float32`, `FrontSide` CCW, `receiveShadow = 0`, `ptLights = 0`, `lineSegs = 0`.
- **Topologia `cad_paintBody`:** `nonManifold = 0`, `degenTris = 0`, `box2Gt90 = 0`, frestas `> 0.1 mm = 0` e T-junctions `> 0.1 mm = 0` em todas as costuras (Box 1, Box 2, capô↔chanfro↔para-lama, header roll↔teto/para-brisa, porta↔lateral traseira, farol↔pisca).
- **Normais de ombro:** `SHOULDER_V_SEGS = 10` + `slerpNormal` com passo angular `<= 14.0°` entre anéis.
- **Folgas anti z-fighting (sem `polygonOffset`):** `cad_saiaAndTrim.polygonOffset = false`. Peças externas sobrepostas (calha, alargadores/flares, maçaneta, pedestais) com folga `>= +3.0 mm` acima da chapa; forros/núcleos internos (ex.: `splitCInner`) recuados `>= 25 mm`.
- **Pintura limpa:** `paintMaterial.map = null` e `paintMaterial.normalMap = null` — toda leitura de volume vem da geometria e das normais contínuas.
- **Contato e dinâmica de roda:** `yHub = VISUAL_RW_M`, `tireMinYM = 0.000 m`, concentricidade `|archCenterY - yHub| = 0.0 mm`. `renderer3d.ts` (L2104, L2124, L3935–3939) lê `built.wheelRadius` e `wheelFootprints[i].radius` dinamicamente — alterar o raio da roda só em `carCadBuilder3d.ts` mantém rotação e sombra AO sincronizados.

## 2. Leis de Proporção (Anti-"Ônibus", "Parati", "Aquário" e "Capacete")

- **Largura real e H/W:** siga a largura de catálogo do blueprint (Gol real `1.601 m`; inflar para `~1.74 m` gera cara de van/ônibus). O teto precisa ficar **mais estreito que o capô** (`halfWRoof < HOOD_HALF_W` de frente) — *tumblehome* muito reto (`~12°`) cria efeito "capacete/cabeçudo".
- **Equilíbrio cintura × estufa × frente:** nunca baixe `evalBeltY` e suba o teto no mesmo corte sem comparar `yRoofEdge - yCowl` com a altura da frente (para-choque + faróis + capô). Se a estufa empatar com a frente inteira, o carro lê como cabeçudo.
- **Tamanho da roda/arco vs cofre do motor:**
  - Compare o diâmetro total do contorno preto `2 * (archRadiusM + trimWidth)` com o comprimento do capô `sNose - sCowl` (antes do ajuste, `754 mm` comiam ~68% do capô do Gol).
  - Confira o topo do flare (`yHub + archRadiusM + trimWidth`) contra `ySplit`, vinco lateral e altura dos faróis/ponta do capô. Se o flare passar acima dos faróis ou invadir `ySplit`, a roda engole o para-lama e parece não caber motor.
  - Valide os balanços `FO` e `RO` diretamente contra `carBlueprintsBR.ts` (no Gol, `FO` rodou `-82 mm` curto e `RO` `-47 mm` curto até a auditoria da S2-C.45).
- **Hatch 2 portas (Colunas A/B/C):**
  - `wPillarB` fina e escura em `cad_saiaAndTrim` (ref.: `56 mm`), nunca pilarão largo pintado dividindo a estufa.
  - Porta longa (`sDoorRear` recuado em direção ao arco traseiro, mantendo folga limpa até `sSkirtR` e o flare).
  - Borda traseira do *quarter glass* inclinada acompanhando a Coluna C (em vez de vertical em `~72°`). Ao inclinar `rearDloCCW` / `rearBayCCW`, atualize `cPillarMask` e `rearEdgeInset` usando a reta inclinada `sEdge(y)` em vez de testar `sOut` constante.
- **Aerofólio traseiro esportivo:** em carros com asa destacada da tampa, eleve a asa (`~+50 mm`) sobre 2–4 pedestais pretos finos dentro de `cad_saiaAndTrim` (`0` draw calls extras), deixando vão vazado visível. Engrosse a lâmina para cima (`py > 0`) para preservar o vão livre.

## 3. Tensão de Chapa Estampada (*Crown*, *Bow*, *Taper* e *Chin-Tuck*)

Mesmo carros "quadrados" dos anos 80/90 não têm retas de régua; toda chapa prensada leva uma barriga sutil para quebrar o reflexo sem perder a silhueta reta:

- **Teto (`evalRoofSurface` + `evalRoofEdgeAtS` sincronizados):**
  - *Camber* longitudinal (`crownZ`): `Math.sin(v * Math.PI) * 0.014` (`+14 mm` no meio; `4 mm` ainda lê reto de perfil).
  - *Crown* transversal (`crownX`): `(1 - tX^2) * 0.025` (`+25 mm` no centro).
  - *Bow* em planta na borda frontal: `~-0.010 m` no centro (zerando em `|tX| = 1` para preservar solda em calhas/longarinas), casando com o *bow* do topo do para-brisa (`~9.9 mm`).
  - *Header roll* (teto↔para-brisa e teto↔vigia): `buildAnalyticMicroChamferStrip` com `vSegs >= 4` (em vez de `2`) e leve coroa frontal (`sin(v * PI) * 0.009`).
- **Afunilamento horizontal nos 4 cantos (*plan-view taper*):** mata a "caixa de sapato" vista de cima/3/4. Ref. hatch anos 90: `~-52 mm`/lado no nariz (rampa `400 mm` antes de `sNose`) e `~-44 mm`/lado na traseira (rampa `340 mm` antes de `sRearPanel`).
- **Frente com *bow* + sobrancelha sem degrau nos piscas:**
  - `bowFactor(x)` zerando exatamente em `|x| >= HOOD_HALF_W` no capô (`~-17..-18 mm` no centro).
  - `opticBow(x)` menor na grade e faróis (`~-11 mm` no centro), zerando exatamente em `|x| = xStart` (encontro com o pisca de canto). Resultado: sobrancelha sutil (`~6 mm` no centro) e `0.0 mm` de degrau no pisca.
- **Laterais e capô em carros retilíneos:** evite ondulações profundas (`+7 / -5 mm` gera reflexo "fofo"). Prefira lata tensa: concavidade `0 mm`, vinco lateral sutil (`~+2.5 mm`) com fade antes de piscas/lanternas e estritamente entre `ySplit` e `yBelt - 0.010`, e *power bulge* discreto no capô (`~+3.5 mm`, sem vale negativo). Sempre atualize `∂y/∂x` em `evalHoodFenderTopNormal` e `uSegs` do capô + chanfro frontal juntos.
- **Para-choques (*chin-tuck*):** evite paredão vertical até o chão (efeito ônibus). Aplique recuo progressivo (`insetFace`) abaixo da faixa da placa/milhas/filete (ex.: `0 -> 82 mm` dianteiro / `0 -> 68 mm` traseiro em `y = 0.165 m`). **Obrigatório:** somar o mesmo inset interpolado às aletas internas da boca (`finRings`) e recuar o `chin tray` / avental inferior atrás da base recuada.

## 4. Armadilhas e Bugs Silenciosos Já Flagrados em `carCadBuilder3d.ts`

1. **`smoothstep` invertido retorna `0` silenciosamente:** o helper (L271) usa `Math.max(1e-6, edge1 - edge0)`. Se `edge1 < edge0` (como `smoothstep(-1.52, -1.78, s)` no taper traseiro), retorna `0.000 m` sem erro. Para rampas decrescentes em `s`, use `1.0 - smoothstep(sMenor, sMaior, s)`.
2. **Código morto enganoso nos para-choques:** `buildTuckedBumperProfile` (L963–983) não tem chamadas ativas. A geometria real sai de `bmpFrontRings` / `bmpRearRings` + `buildSculptedBumperLoft` + `evalFrontBumperFace`.
3. **Literais `S/Z` desacoplados dos parâmetros-mãe:**
   - `sQuarterStart` desacoplado de `sDoorRear` (vincular `sQuarterStart = sDoorRear`).
   - `sHoodRear` desacoplado de `sCowl` e valor inicial duplicado em `evalHoodTopY` (em vez de ler `evalBeltY(sCowl)`).
   - `sFrontTaperStart` (`1.48`) e fade dianteiro do vinco BX (`1.620..1.780`) hardcoded em `evalSideX` (parametrizar como `sNose - offset`).
   - `zSideBadge` fixo em `s` podendo cair sobre a nova junta da porta.
   - Base dianteira dos vidros da porta (`doorDloCCW` / `doorBayCCW` / `beltSealPts`) e `yMirBelt` com literais `s`.
   - `headlightConesGeo` acoplado a `zFront = -L * 0.5` em vez de `zFrontBmpTip`.
4. **Literais `X` que quebram ao alterar `halfWDoor` / `HALF_W_KIT`:**
   - `xOutWell` (parametrizar `halfWDoor - 0.036`, senão a caixa de roda vaza pela lata).
   - `HOOD_HALF_W`, `FENDER_INNER_X`, `xCrease`, churrasqueira, grelha, cofre e anteparas.
   - Faixa frontal, grade, faróis e `xStart` dos piscas.
   - `frontFaceStationsX` e `rearFaceStationsX` (estações além de `±xC = ±(HALF_W_KIT - 0.060)` são descartadas silenciosamente), `chin trays`, boca, milhas, `rearExhaustPocket` + ponteiras/`exhaustAnchors`.
   - `xGlassBotHalf`, núcleo da tampa, `xSpoilerHalf` e pedestais internos, `xLanternInner`, `taillightAnchors`, badges traseiros e interior (painel, tampão, bancos, volante).
5. **Literais ao alterar `VISUAL_RW_M`:**
   - `rRim` é hardcoded (escalar proporcionalmente para manter o perfil real do pneu).
   - Pinça de freio (`rCalMid`, `calRadialHalf`) hardcoded pode vazar `meshOuterRing = 0.84 * rRim`; parametrizar em `rRim` (ex.: `rRim * 0.685` e `rRim * 0.115`).
   - Validar folga radial/lateral a `±28°` via `computeArchEnvelope` e manter `archCenterY + archRadiusM < ySplit`.
6. **Literais `Y` ao alterar `evalBeltY`:**
   - Maçaneta/fechadura da porta, base do vigia, dobra da tampa e aerofólio, lanternas (`yTailTop` / `yHatchSeamCenter`), recesso/moldura da placa, badges traseiros, fechadura da tampa e interior (cluster, volante, tampão, encostos de cabeça).
   - Costura lateral: `ySplit = 0.652` não desce abaixo da coroa do arco; `evalTailRows` amostra `evalSideX(sRearPanel, 0.612)` constante (manter vinco acima ou zerar antes de `sRearOpticCut`); para vincos estreitos, reduzir `epsY` em `evalBodySideNormal` (`0.010 -> 0.004 m`) e manter `SIDE_PANEL_V_SEGS` e `ySplit` idênticos nos 3 painéis laterais.

## 5. Receitas de Atlas Ótico e BRDF Mobile (Noite + Showroom)

- **Faróis dianteiros (Cibié/Arteb com profundidade):**
  - 2 camadas físicas (`0` draw call extra): caixa recuada (`depthM = 25 mm`) com refletor/máscara/cúpula H4 em `cad_frontOpticsAndBadges` + lente curva em `cad_glassAndLenses`.
  - Refletor `hlC` (512×256): alto contraste vertical (topo/base escuros `#283240 -> #475466`, faixa central cromada `#e6ecf2`, vinheta lateral e moldura preta interna 10–12 px).
  - Emissivo `hlEmC`: feixe elíptico horizontal difuso com corte superior suave (evitar disco circular duro no centro).
  - Lente `glC` + normal `flC`: estrias verticais na lente **inteira** (centro suave `~0.34`, bordas `~0.60`), borda translúcida (`alpha <= 0.52`; `0.85` lava a parábola).
  - Grade/frisos: evitar `0x121419` sobre fundo `0x060709` (some à noite); usar grafite acetinado `0x2a303a`, altura `>= 9 mm`, e emblema com borda contrastada (`alphaTest 0.22`).
- **Lanternas traseiras:** `rearLightMat` como `MeshStandardMaterial` sem `clearcoat` (evita estouro especular).
- **Kit inferior / saia-e-blusa (`cadIsLowerTrim = u < 0.28` em `cad_saiaAndTrim`):**
  - `0x2a2f37` com `envMap` efetivo `0.65` vira azul-marinho quase preto sob postes frios à noite.
  - Cinza-prata/chumbo médio neutro: `0x6f747b` (padrão) / `0x7c8187` (carro preto), `roughness 0.42–0.44`, `metalness 0.24–0.28`, `clearcoat 0.22–0.24`, `envMap` efetivo `~1.08–1.12` (lembrando que o base é `1.35 * uLowerTrimEnvScale`).
  - Confirmar que borrachão/retrovisor (`band = 'satin'`), filete (`'pinstripe'`), grade (`'grilleSlat'`) e nichos (`'deadMatte'`) ficam fora de `u < 0.28`.
- **Retrovisores:** evitar `deadMatte` ou cores `<= 0x101318`; usar `band = 'satin'` `>= 0x181c23` com projeção lateral legível de frente e por trás.
- **Vidros da cabine (`glassMaterial` + `applyGlassSpecularAA`):**
  - Evitar transparência tipo "aquário" (centro `0.62` vaza o cenário). Fechar para `opacity 0.84`, `cabinAlpha` em `[0.78, 0.94]`, tom automotivo `#081114`, `roughness/clearcoatRoughness 0.065` e Fresnel de céu `0.24` (zero `transmission`).

## 6. Ordem Padrão de Cortes para Qualquer Novo Carro

1. **Blueprint & Stance:** ler `L`, `WB`, `FO`, `RO`, `W`, `H`, `RW`, `rRim` em `carBlueprintsBR.ts`, travar `yHub = VISUAL_RW_M`, `tireMinYM = 0.000 m`, concentricidade `0.0 mm` e validar tamanho do contorno do arco vs capô/farol.
2. **Auditoria somente leitura (zero edição/build/tsx):** mapear todas as variáveis e literais `X/Y/S/Z` do checklist da Seção 4 antes de cortar.
3. **Silhueta & Taper:** cintura, teto (`halfWRoof < HOOD_HALF_W`), pilares A/B/C (*quarter glass* paralelo à Coluna C) e *plan-view taper* nos 4 cantos (sem `smoothstep` invertido).
4. **Tensão de chapa:** *crown/bow* no teto e *header roll*, *bow* frontal + sobrancelha sem degrau nos piscas, *chin-tuck* nos para-choques e vincos sutis.
5. **Acabamento de vitrine (`0` draw calls extras):** retrovisores salientes, *shut-lines* de porta/capô, tampinha do tanque, limpador traseiro, antena inclinada, atlas ótico (faróis/lanternas/neblinas), badges e calibração BRDF/vidros.
6. **Validação & Checkpoint:** `tsx` sobre `buildCadCar3D()` + `compile_applet` + `lint_applet` (`tsc --noEmit`) + inspeção visual no showroom **e** na pista noturna (frente, 3/4, perfil reto, traseira) antes de subir checkpoint no GitHub.

## 7. Pendências de Referência — Carro #1 (`GL GT1 1993`) após S2-C.46

- **Pendente de colagem:** relatório numérico verificado da `S2-C.46` (`VISUAL_RW_M`, `sNose`, `FO`, folgas de pinça/arco/ombro e `nonManifold = 0`).
- **Pendente para o corte `S2-C.47` (acabamento):** retrovisores salientes, risco vertical claro na saia atrás do arco dianteiro, *shut-lines* de porta e capô, tampinha do tanque, limpador traseiro, antena inclinada, faixa superior fumê das lanternas, reflexo acinzentado do vigia traseiro, leitura dos neblinas / opção de faróis de milha redondos e checagem da bitola visual vs canto do para-choque.

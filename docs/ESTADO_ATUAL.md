# ESTADO ATUAL — RIO 3D ARCADE RACING (Three.js / WebGL2)

- **Checkpoint estável:** S3-V5.1 (Orla: Postos/GMar/Quiosques/Lua/Carros validados)
- **Alvo:** Android 60–120 FPS (TBDR Adreno/Mali), <= 72 DCs ativos / <= 150 globais, uint32Count = 0

## Orçamento Medido (Orla s = 500 m)
- **DCs:** 70 ativos / 105 globais | **Uint32Array:** 0 | **zero aloc./frame**
- **rioOrlaPlinthsAndPlanters:** 51.372 verts / 26.466 tris (hasUv: true, Trim Sheet 1024×1024 + bump 0.032)
- **rioOrlaKiosks:** 15 inst. × 1.338 tris (3.004 verts, hasUv: true, yMin: 0.0, bump 0.035)
- **rioOrlaParkedCars:** 114 inst. × 812 tris (MeshStandardMaterial, sem clearcoat, mask vCarUv + gutter 6 px)
- **rioOrlaStreetSigns / rioOrlaIconicSignage:** 34 inst. (1K) / 27 inst. (1K), aniso 8, emissiveMap diferencial
- **rioSkyCloudDome (Lua):** uMoonTex 512×512 procedural, pico pré-AgX <= 0.85

## Iluminação & BRDF (r188)
- AgXToneMapping (exp 1.05), scene.environment = null, AmbientLight = 0
- HemisphereLight 0.39, DirectionalLight (luar) 0.66, FogExp2 0.00036 + heightFog 0.00175
- Lightmap 2D 1024×1024 RGBA8 (ch0 sódio, ch1 refletores, ch2 quiosques/Postos/GMar)

## Travas — Proibido Regredir
- Física arcade, chuva/poças, 44 bueiros, ciclovia cinza/faixa amarela, saia rente à areia.
- Ponte Canal Jardim de Alah [1028.07, 1050.07], Sela do Sumaré (<= 282 m).
- Dois Irmãos (expoente 0.86) + 420 luzes rioVidigalLights, 15 quiosques, 5 Postos, 3 GMar, COMLURB.

## Arquivos Principais & Próximo Passo
- rioWorld3d.ts (15.003L) | carCadBuilder3d.ts (10.333L) | rioTerrain3d.ts (6.250L) | engine.ts (5.255L) | renderer3d.ts (5.247L)
- rioSpline3d.ts (1.472L) | rioLightingSystem.ts (629L) | rioSceneConfig.ts (77L)
- **Próximo corte:** validar S3-V5.1 no Android → decidir entre passe visual da Orla (calçadão Ipanema, areia/espuma, fachadas) ou iniciar Av. Niemeyer em módulo separado (rioNiemeyer3d.ts).

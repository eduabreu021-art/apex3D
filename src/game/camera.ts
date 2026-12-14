export interface HelicopterCameraUpdateParams {
  speed: number;
  maxSpeed: number;
  playerX: number;
  playerY: number;
  canvasWidth: number;
  canvasHeight: number;
  policeActive: boolean;
  heatLevel?: number;
  isMenuAttract?: boolean;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function lerp(start: number, end: number, alpha: number): number {
  return start + (end - start) * clamp(alpha, 0, 1);
}

/**
 * Controlador unificado das Camadas 6, 7 e 8 — Câmera Aérea de Helicóptero:
 * - Camada 6: Zoom dinâmico suave com teto rígido de 8% (currentZoom >= 0.92)
 * - Camada 7: Atraso lateral com lerp (offsetX = (canvasWidth / 2 - cameraX) * 0.35, limitado a ±canvasWidth * 0.08)
 * - Camada 8: Holofote de helicóptero policial com varredura orgânica e cone de luz aditivo ('lighter')
 */
export class HelicopterCamera {
  public currentZoom = 1.0;
  public targetZoom = 1.0;
  public cameraX = 180;
  public offsetX = 0;

  public spotlightActive = false;
  public spotlightAngle = 0;
  public spotlightCenterX = 180;
  public spotlightCenterY = 260;

  private initialized = false;

  public reset(canvasWidth = 360, playerX?: number, playerY?: number): void {
    const startX = Number.isFinite(playerX) ? (playerX as number) : canvasWidth * 0.5;
    const startY = Number.isFinite(playerY) ? (playerY as number) : 340;
    this.currentZoom = 1.0;
    this.targetZoom = 1.0;
    this.cameraX = startX;
    this.offsetX = 0;
    this.spotlightActive = false;
    this.spotlightAngle = 0;
    this.spotlightCenterX = startX;
    this.spotlightCenterY = startY - 70;
    this.initialized = true;
  }

  public update(dt: number, params: HelicopterCameraUpdateParams): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
    const canvasW = Math.max(120, params.canvasWidth || 360);
    const px = Number.isFinite(params.playerX) ? params.playerX : canvasW * 0.5;
    const py = Number.isFinite(params.playerY) ? params.playerY : 340;

    if (!this.initialized) {
      this.reset(canvasW, px, py);
    }

    if (params.isMenuAttract) {
      this.targetZoom = 1.0;
      this.currentZoom = 1.0;
      this.cameraX = canvasW * 0.5;
      this.offsetX = 0;
      this.spotlightActive = false;
      return;
    }

    // ==========================================================================
    // CAMADA 6 — ZOOM DINÂMICO SUAVE (TETO 8%: currentZoom nunca menor que 0.92)
    // ==========================================================================
    const safeMaxSpeed = Math.max(1, params.maxSpeed || 320);
    const speedRatio = clamp((params.speed || 0) / safeMaxSpeed, 0, 1);
    this.targetZoom = clamp(1.0 - speedRatio * 0.08, 0.92, 1.0);
    const zoomAlpha = 1 - Math.exp(-3.5 * safeDt);
    this.currentZoom = clamp(lerp(this.currentZoom, this.targetZoom, zoomAlpha), 0.92, 1.0);

    // ==========================================================================
    // CAMADA 7 — ATRASO LATERAL DA CÂMERA (LERP)
    // ==========================================================================
    const lateralAlpha = 1 - Math.exp(-5.0 * safeDt);
    this.cameraX = lerp(this.cameraX, px, lateralAlpha);
    const maxOffsetX = canvasW * 0.08;
    const rawOffsetX = (canvasW * 0.5 - this.cameraX) * 0.35;
    this.offsetX = clamp(rawOffsetX, -maxOffsetX, maxOffsetX);

    // ==========================================================================
    // CAMADA 8 — HOLOFOTE DE HELICÓPTERO POLICIAL
    // ==========================================================================
    const heat = params.heatLevel ?? 0;
    const pursuitActive = Boolean(params.policeActive || heat >= 2);
    this.spotlightActive = pursuitActive;

    if (pursuitActive) {
      this.spotlightAngle += 1.4 * safeDt;
      const desiredSpotX = px + Math.sin(this.spotlightAngle) * 55;
      const spotLerpFactor = clamp(2.0 * safeDt, 0, 1);
      this.spotlightCenterX = lerp(this.spotlightCenterX, desiredSpotX, spotLerpFactor);
      this.spotlightCenterY = py - 70;
    } else {
      this.spotlightCenterX = px;
      this.spotlightCenterY = py - 70;
    }
  }

  /**
   * Renderiza a Camada 8 (Holofote de Helicóptero Policial) sobre o mundo (ANTES da HUD):
   * - Vinheta/overlay escuro sutil nas bordas (rgba(0, 0, 0, 0.22))
   * - Cone de luz circular com createRadialGradient(centerX, centerY, 0, centerX, centerY, 145)
   *   usando globalCompositeOperation = 'lighter' e restaurando para 'source-over' em seguida.
   */
  public renderPoliceSpotlight(
    ctx: CanvasRenderingContext2D,
    canvasWidth: number,
    canvasHeight: number
  ): void {
    if (!this.spotlightActive) return;

    const w = Math.max(1, canvasWidth);
    const h = Math.max(1, canvasHeight);
    const cx = Number.isFinite(this.spotlightCenterX) ? this.spotlightCenterX : w * 0.5;
    const cy = Number.isFinite(this.spotlightCenterY) ? this.spotlightCenterY : h * 0.5;
    const overscan = Math.ceil(w * 0.18);

    ctx.save();

    // 1. Vinheta/overlay escuro sutil nas bordas (rgba(0, 0, 0, 0.22))
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.fillRect(-overscan, -overscan, w + overscan * 2, h + overscan * 2);

    // 2. Cone de luz circular aditivo ('lighter')
    const prevComposite = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';

    const spotGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, 145);
    spotGrad.addColorStop(0.0, 'rgba(255, 255, 225, 0.24)');
    spotGrad.addColorStop(0.6, 'rgba(255, 255, 190, 0.08)');
    spotGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');

    ctx.fillStyle = spotGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, 145, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalCompositeOperation = prevComposite || 'source-over';
    ctx.restore();
  }
}

export const heliCamera = new HelicopterCamera();

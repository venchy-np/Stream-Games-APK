import type { Country } from './countries';

const INK = '#231927';

/**
 * Generates and caches crisp high-resolution 3/4-perspective illustrated air racer sprites.
 * Drawn at 2x base canvas dimensions (224x148) so both wide squadron views and tight
 * close-up leader/overtake shots stay razor-sharp with rich shading, radial engine cowling,
 * wing-root fillets, control surfaces, pilot goggles, and national markings.
 */
export class PlaneSpriteCache {
  private cache = new Map<string, HTMLCanvasElement>();

  getSprite(country: Country, crashed: boolean): HTMLCanvasElement {
    const key = `${country.code}:${crashed ? '1' : '0'}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    const canvas = this.buildSprite(country, crashed);
    this.cache.set(key, canvas);
    return canvas;
  }

  private buildSprite(country: Country, crashed: boolean): HTMLCanvasElement {
    // 2x oversampled sprite buffer (drawn in logical space ~112x74)
    const scaleFactor = 1.65;
    const w = Math.round(140 * scaleFactor);
    const h = Math.round(94 * scaleFactor);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return c;

    ctx.scale(scaleFactor, scaleFactor);
    ctx.translate(140 * 0.47, 94 * 0.54);

    const bodyColor = crashed ? '#594e58' : country.color;
    const stripeColor = crashed ? '#3b343c' : country.stripeColor;
    const warmRim = 'rgba(255, 246, 210, 0.52)';
    const shadowShade = 'rgba(22, 14, 30, 0.34)';

    // 1. Far wing (higher/farther in 3/4 aerial perspective)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-6, -8);
    ctx.lineTo(-26, -35);
    ctx.quadraticCurveTo(-16, -40, -2, -36);
    ctx.lineTo(17, -9);
    ctx.closePath();

    const farWingGrad = ctx.createLinearGradient(-22, -38, 12, -8);
    farWingGrad.addColorStop(0, crashed ? '#473f47' : bodyColor);
    farWingGrad.addColorStop(1, '#312338');
    ctx.fillStyle = farWingGrad;
    ctx.fill();
    ctx.fillStyle = shadowShade;
    ctx.fill();

    ctx.save();
    ctx.clip();
    // Far wing tip stripe & aileron line
    ctx.fillStyle = stripeColor;
    ctx.beginPath();
    ctx.moveTo(-22, -29);
    ctx.lineTo(-28, -36);
    ctx.lineTo(-1, -39);
    ctx.lineTo(3, -30);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    // 2. Fixed racing landing gear struts & teardrop wheel spats
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    // Tailwheel
    ctx.beginPath();
    ctx.moveTo(-38, 7);
    ctx.lineTo(-42, 16);
    ctx.stroke();
    ctx.fillStyle = '#251e28';
    ctx.beginPath();
    ctx.arc(-42, 17, 3.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Main wheel strut + streamlined aerodynamic spat
    ctx.beginPath();
    ctx.moveTo(11, 10);
    ctx.lineTo(15, 22);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(16, 10);
    ctx.lineTo(17, 21);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(16, 23, 7.6, 5.0, 0.08, 0, Math.PI * 2);
    ctx.fillStyle = bodyColor;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = stripeColor;
    ctx.fillRect(10, 22, 12, 2.2);
    ctx.beginPath();
    ctx.arc(16, 25.5, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = '#1f1924';
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 3. Far horizontal stabilizer
    ctx.save();
    ctx.fillStyle = stripeColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-34, -3);
    ctx.lineTo(-50, -11);
    ctx.lineTo(-41, -15);
    ctx.lineTo(-25, -5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 4. Vertical tail fin with crisp national band & rudder line
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-27, -3);
    ctx.lineTo(-45, -28);
    ctx.quadraticCurveTo(-36, -33, -25, -25);
    ctx.lineTo(-14, -5);
    ctx.closePath();
    ctx.fillStyle = bodyColor;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = stripeColor;
    ctx.fillRect(-48, -22, 36, 7.5);
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(-48, -14.5, 36, 3.5);
    ctx.fillStyle = warmRim;
    ctx.fillRect(-48, -32, 36, 4);
    ctx.strokeStyle = 'rgba(35, 25, 39, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-33, -29);
    ctx.lineTo(-29, -4);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    // 5. Sculpted radial-cowled fuselage
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-43, 1);
    ctx.quadraticCurveTo(-26, -13, 17, -14.5);
    ctx.quadraticCurveTo(37, -14.5, 42, -1);
    ctx.quadraticCurveTo(37, 14, 15, 14);
    ctx.quadraticCurveTo(-24, 12, -43, 4.5);
    ctx.closePath();

    const fuseGrad = ctx.createLinearGradient(0, -15, 0, 15);
    fuseGrad.addColorStop(0, bodyColor);
    fuseGrad.addColorStop(0.58, bodyColor);
    fuseGrad.addColorStop(1, '#201526');
    ctx.fillStyle = fuseGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    if (!crashed) {
      // Sunlit golden spine reflection
      ctx.fillStyle = warmRim;
      ctx.beginPath();
      ctx.ellipse(3, -11.5, 33, 4.2, -0.03, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dual racing flank cheatline (white pin + stripeColor)
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath();
    ctx.moveTo(-40, 0);
    ctx.lineTo(39, -2.5);
    ctx.lineTo(38, 6.5);
    ctx.lineTo(-41, 6);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = stripeColor;
    ctx.beginPath();
    ctx.moveTo(-40, 1.2);
    ctx.lineTo(39, -1);
    ctx.lineTo(37, 5);
    ctx.lineTo(-41, 5);
    ctx.closePath();
    ctx.fill();

    // Radial cowling accent ring & panel seams
    ctx.fillStyle = stripeColor;
    ctx.fillRect(28, -16, 15, 32);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(28, -15);
    ctx.quadraticCurveTo(31, 0, 28, 15);
    ctx.moveTo(10, -14);
    ctx.quadraticCurveTo(12, 0, 10, 14);
    ctx.stroke();

    // Cooling louvers on engine cowling
    ctx.strokeStyle = 'rgba(35, 25, 39, 0.55)';
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(22 + i * 2.2, -6);
      ctx.lineTo(22 + i * 2.2, 6);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();

    // Exhaust manifold stubs
    ctx.fillStyle = '#332934';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.1;
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(16 + i * 3.2, 4.2, 2.3, 3.8);
      ctx.strokeRect(16 + i * 3.2, 4.2, 2.3, 3.8);
    }

    // 6. Bubble canopy with pilot helmet, goggles & crisp sky glare
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(1, -11, 13.5, 7.8, -0.05, Math.PI, 0, false);
    ctx.closePath();
    const glassGrad = ctx.createLinearGradient(0, -19, 0, -10);
    glassGrad.addColorStop(0, '#d8f1ff');
    glassGrad.addColorStop(0.5, '#5386b4');
    glassGrad.addColorStop(1, '#1e2c40');
    ctx.fillStyle = glassGrad;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    ctx.stroke();

    // Pilot leather helmet + visor
    ctx.fillStyle = '#473432';
    ctx.beginPath();
    ctx.arc(-1, -12.8, 3.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(0.5, -14.2, 2.5, 1.8);

    // Glossy sky reflection streak
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.ellipse(5.5, -14.8, 4.8, 1.6, -0.22, 0, Math.PI * 2);
    ctx.fill();

    // Canopy ribs
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(4, -18.5);
    ctx.lineTo(3, -11);
    ctx.moveTo(-5, -17.5);
    ctx.lineTo(-5, -11);
    ctx.stroke();
    ctx.restore();

    // 7. Near horizontal tailplane
    ctx.save();
    ctx.fillStyle = bodyColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(-28, 2.5);
    ctx.lineTo(-46, 10.5);
    ctx.lineTo(-29, 11.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 8. Near swept wing (with wing-root fillet, aileron, leading-edge sheen & roundel)
    ctx.save();
    ctx.beginPath();
    if (crashed) {
      // Jagged torn wing profile when crashed
      ctx.moveTo(-6, 3);
      ctx.lineTo(-18, 19);
      ctx.lineTo(-11, 17);
      ctx.lineTo(-12, 24);
      ctx.lineTo(2, 23);
      ctx.lineTo(18, 4);
    } else {
      ctx.moveTo(-6, 3);
      ctx.lineTo(-25, 25);
      ctx.quadraticCurveTo(-15, 30, 1, 26);
      ctx.lineTo(18, 4);
    }
    ctx.closePath();

    const wingGrad = ctx.createLinearGradient(14, 3, -16, 28);
    wingGrad.addColorStop(0, crashed ? '#554d58' : bodyColor);
    wingGrad.addColorStop(1, crashed ? '#3b343d' : bodyColor);
    ctx.fillStyle = wingGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    // Wing tip accent band
    ctx.fillStyle = stripeColor;
    ctx.beginPath();
    ctx.moveTo(-24, 19);
    ctx.lineTo(6, 19);
    ctx.lineTo(2, 31);
    ctx.lineTo(-27, 31);
    ctx.closePath();
    ctx.fill();

    // Sunlit leading-edge highlight
    if (!crashed) {
      ctx.fillStyle = 'rgba(255, 250, 226, 0.42)';
      ctx.beginPath();
      ctx.moveTo(14, 3);
      ctx.lineTo(-3, 25);
      ctx.lineTo(2, 26);
      ctx.lineTo(19, 4);
      ctx.closePath();
      ctx.fill();
    }

    // Panel seam / flap line
    ctx.strokeStyle = 'rgba(35, 25, 39, 0.35)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-7, 6);
    ctx.lineTo(-21, 22);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    // 9. Nose radial air-intake lip & polished spinner cone
    ctx.save();
    ctx.fillStyle = '#201824';
    ctx.beginPath();
    ctx.ellipse(40.5, 0, 2.6, 8.2, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = stripeColor;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(39, -7.2);
    ctx.quadraticCurveTo(53, 0, 39, 7.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.beginPath();
    ctx.ellipse(44, -2.5, 3.0, 1.3, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 10. Scorch marks if crashed
    if (crashed) {
      ctx.fillStyle = 'rgba(24, 16, 24, 0.66)';
      ctx.beginPath();
      ctx.arc(10, -2, 8.5, 0, Math.PI * 2);
      ctx.arc(-8, 7, 7.5, 0, Math.PI * 2);
      ctx.fill();
    }

    return c;
  }
}

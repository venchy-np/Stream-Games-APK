import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

/**
 * Generates a bright sunlit sky texture with soft wispy cirrus/cumulus streaks
 * matching the reference image's vibrant cerulean sky.
 */
export function createSkyTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#1e73ff');
  grad.addColorStop(0.28, '#3890ff');
  grad.addColorStop(0.50, '#5baeff');
  grad.addColorStop(0.68, '#87c9ff');
  grad.addColorStop(0.84, '#b8e2ff');
  grad.addColorStop(1.0, '#8cc8ff');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Crisp sunlit atmospheric glow toward upper-right sky
  const sunGlow = ctx.createRadialGradient(780, 105, 10, 780, 105, 220);
  sunGlow.addColorStop(0, 'rgba(255, 253, 240, 0.42)');
  sunGlow.addColorStop(0.4, 'rgba(220, 242, 255, 0.14)');
  sunGlow.addColorStop(1, 'rgba(220, 242, 255, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, 1024, 512);

  // Seeded high-altitude soft cloud wisps on sky dome
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 42; i++) {
    const cx = rand() * 1024;
    const cy = 60 + rand() * 265;
    const rx = 28 + rand() * 78;
    const ry = 8 + rand() * 20;
    const blobs = 4 + Math.floor(rand() * 4);
    for (let b = 0; b < blobs; b++) {
      const bx = cx + (rand() - 0.5) * rx * 1.1;
      const by = cy + (rand() - 0.5) * ry * 0.9;
      const br = ry * (0.8 + rand() * 1.15);
      const g = ctx.createRadialGradient(bx, by - br * 0.2, br * 0.1, bx, by, br);
      const alpha = 0.18 + rand() * 0.26;
      g.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      g.addColorStop(0.55, `rgba(242, 249, 255, ${alpha * 0.55})`);
      g.addColorStop(1, 'rgba(230, 244, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a fluffy volumetric-looking white cumulus cloud sprite.
 */
export function createCloudTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  const puffs: Array<[number, number, number, number]> = [
    [128, 134, 64, 0.9],
    [82, 146, 48, 0.85],
    [176, 146, 50, 0.82],
    [104, 108, 46, 0.95],
    [148, 106, 44, 0.95],
    [128, 86, 38, 0.92],
    [60, 160, 32, 0.65],
    [198, 158, 34, 0.62],
  ];

  // Cool soft underside shadow tint first
  for (const [x, y, r, a] of puffs) {
    const g = ctx.createRadialGradient(x, y + r * 0.25, r * 0.1, x, y + r * 0.18, r * 1.15);
    g.addColorStop(0, `rgba(196, 224, 252, ${a * 0.55})`);
    g.addColorStop(1, 'rgba(196, 224, 252, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y + r * 0.18, r * 1.15, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp warm-white sunlit tops
  for (const [x, y, r, a] of puffs) {
    const g = ctx.createRadialGradient(x - r * 0.15, y - r * 0.2, r * 0.08, x, y, r);
    g.addColorStop(0, `rgba(255, 255, 255, ${a})`);
    g.addColorStop(0.55, `rgba(250, 253, 255, ${a * 0.72})`);
    g.addColorStop(1, 'rgba(240, 249, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a subtle Roblox-like smooth plastic / matte micro-grain bump texture
 * so platforms catch sunlight naturally without looking noisy or harsh.
 */
export function createPlasticBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  let seed = 42;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    const v = 120 + Math.floor(rand() * 16);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle beveled border frame highlight
  ctx.strokeStyle = '#9a9a9a';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 250);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a clean subtle architectural concrete texture for gray checkpoint
 * pedestals and the monolith window tower.
 */
export function createConcreteBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  let seed = 919;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    const s = 1 + Math.floor(rand() * 3);
    const v = 112 + Math.floor(rand() * 32);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, s, s);
  }

  // Very subtle architectural panel seam lines
  ctx.strokeStyle = '#6c6c6c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 128);
  ctx.lineTo(256, 128);
  ctx.moveTo(128, 0);
  ctx.lineTo(128, 256);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft radial contact shadow disc for crisp jump depth grounding.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  g.addColorStop(0.0, 'rgba(18, 24, 38, 0.62)');
  g.addColorStop(0.55, 'rgba(18, 24, 38, 0.28)');
  g.addColorStop(1.0, 'rgba(18, 24, 38, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a clean white-on-lime bounce pad surface texture with crisp concentric ring & chevrons.
 */
export function createBouncePadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#22dc64';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle inner bright panel
  ctx.fillStyle = '#36f078';
  ctx.fillRect(20, 20, 216, 216);

  // Outer crisp ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(128, 128, 82, 0, Math.PI * 2);
  ctx.stroke();

  // Stacked upward bounce chevrons
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const offset of [-18, 24]) {
    ctx.beginPath();
    ctx.moveTo(86, 134 + offset);
    ctx.lineTo(128, 94 + offset);
    ctx.lineTo(170, 134 + offset);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a clean expressive Roblox-inspired face texture for the blocky head.
 */
export function createAvatarFaceTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#f1c4a6';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle rosy cheeks
  ctx.fillStyle = 'rgba(235, 130, 120, 0.25)';
  ctx.beginPath();
  ctx.ellipse(68, 152, 22, 12, 0, 0, Math.PI * 2);
  ctx.ellipse(188, 152, 22, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Clean eyes with bright sparkle highlight
  ctx.fillStyle = '#1b1d22';
  ctx.beginPath();
  ctx.ellipse(90, 124, 13, 18, 0, 0, Math.PI * 2);
  ctx.ellipse(166, 124, 13, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(85, 117, 5, 0, Math.PI * 2);
  ctx.arc(161, 117, 5, 0, Math.PI * 2);
  ctx.fill();

  // Confident subtle smile
  ctx.strokeStyle = '#2c221d';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(128, 150, 28, 0.22 * Math.PI, 0.78 * Math.PI);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a luminous soft square glow sprite for checkpoint portal halos.
 */
export function createPortalGlowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  // Soft outer luminous halo
  const g = ctx.createRadialGradient(128, 128, 22, 128, 128, 124);
  g.addColorStop(0.0, 'rgba(255, 255, 255, 0.45)');
  g.addColorStop(0.42, 'rgba(215, 240, 255, 0.30)');
  g.addColorStop(0.75, 'rgba(180, 225, 255, 0.10)');
  g.addColorStop(1.0, 'rgba(180, 225, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pixel-art Minecraft-inspired TNT side texture (16x16 nearest-neighbor).
 */
export function createTntSideTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(16, 16);
  const reds = ['#d9241b', '#c41d15', '#ea382c', '#b51811'];
  for (let x = 0; x < 16; x++) {
    const col = reds[x % reds.length];
    ctx.fillStyle = col;
    ctx.fillRect(x, 0, 1, 16);
    // Slight dark top/bottom shading per stick
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(x, 0, 1, 1);
    ctx.fillRect(x, 15, 1, 1);
  }

  // Crisp white middle label band
  ctx.fillStyle = '#f3f4f6';
  ctx.fillRect(0, 5, 16, 6);
  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(0, 5, 16, 1);
  ctx.fillRect(0, 10, 16, 1);

  // Pixel letters "TNT"
  ctx.fillStyle = '#111827';
  // T (x=1..3)
  ctx.fillRect(1, 6, 3, 1);
  ctx.fillRect(2, 7, 1, 3);
  // N (x=6..9)
  ctx.fillRect(6, 6, 1, 4);
  ctx.fillRect(7, 7, 1, 1);
  ctx.fillRect(8, 8, 1, 1);
  ctx.fillRect(9, 6, 1, 4);
  // T (x=12..14)
  ctx.fillRect(12, 6, 3, 1);
  ctx.fillRect(13, 7, 1, 3);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pixel-art Minecraft-inspired TNT top/bottom cap texture with fuse pixel.
 */
export function createTntTopTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(16, 16);
  ctx.fillStyle = '#262930';
  ctx.fillRect(0, 0, 16, 16);

  // 4x4 grid of stick ends
  const stickCols = ['#b81c15', '#dc2626', '#991b1b', '#ef4444'];
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      ctx.fillStyle = stickCols[(gx + gy) % stickCols.length];
      ctx.fillRect(1 + gx * 4 - (gx > 0 ? 1 : 0), 1 + gy * 4 - (gy > 0 ? 1 : 0), 3, 3);
    }
  }

  // Center fuse & metal ring
  ctx.fillStyle = '#6b7280';
  ctx.fillRect(6, 6, 4, 4);
  ctx.fillStyle = '#f9fafb';
  ctx.fillRect(7, 7, 2, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Volcanic meteor rock texture with glowing molten magma veins.
 */
export function createMeteorTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#271a18';
  ctx.fillRect(0, 0, 128, 128);

  let seed = 9001;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 65; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#3a2520' : '#1b1110';
    ctx.fillRect(rand() * 116, rand() * 116, 8 + rand() * 14, 8 + rand() * 14);
  }

  // Glowing molten magma cracks
  ctx.strokeStyle = '#ff6a00';
  ctx.lineWidth = 3;
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    let x = rand() * 128;
    let y = rand() * 128;
    ctx.moveTo(x, y);
    for (let s = 0; s < 3; s++) {
      x += (rand() - 0.5) * 44;
      y += (rand() - 0.5) * 44;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp radiating sugar/chocolate-glaze fracture decal with delicate
 * branching cracks and subtle crystalline glints for smooth ASMR platform landings.
 */
export function createCrackleDecalTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  // Soft translucent ice-glaze center glow that gently fades before edges
  const glow = ctx.createRadialGradient(128, 128, 2, 128, 128, 108);
  glow.addColorStop(0.0, 'rgba(255, 255, 255, 0.56)');
  glow.addColorStop(0.28, 'rgba(224, 242, 254, 0.24)');
  glow.addColorStop(0.72, 'rgba(224, 242, 254, 0.05)');
  glow.addColorStop(1.0, 'rgba(224, 242, 254, 0.0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 256, 256);

  let seed = 7721;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 10 jagged radiating fracture ribs with delicate forked sub-cracks
  const mainCount = 10;
  for (let i = 0; i < mainCount; i++) {
    const baseAngle = (i / mainCount) * Math.PI * 2 + (rand() - 0.5) * 0.24;
    const totalLen = 68 + rand() * 44;
    const steps = 4;

    let cx = 128 + Math.cos(baseAngle) * 5;
    let cy = 128 + Math.sin(baseAngle) * 5;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.lineWidth = i % 2 === 0 ? 3.2 : 2.3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const jitterAngle = baseAngle + (rand() - 0.5) * 0.34;
      const stepDist = (totalLen / steps) * (0.82 + rand() * 0.34);
      const nx = cx + Math.cos(jitterAngle) * stepDist;
      const ny = cy + Math.sin(jitterAngle) * stepDist;
      ctx.lineTo(nx, ny);

      // Fork a crisp side crack at mid-steps
      if (s === 2 || (s === 3 && i % 2 === 0)) {
        const branchAngle = jitterAngle + (s % 2 === 0 ? 1 : -1) * (0.45 + rand() * 0.38);
        const branchLen = 16 + rand() * 20;
        const bx = nx + Math.cos(branchAngle) * branchLen;
        const by = ny + Math.sin(branchAngle) * branchLen;
        ctx.save();
        ctx.strokeStyle = `rgba(235, 248, 255, ${0.84 - t * 0.25})`;
        ctx.lineWidth = 1.65;
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.restore();
      }

      cx = nx;
      cy = ny;
    }
    ctx.stroke();
  }

  // Tiny crisp concentric hairline ring fracture + crystalline shard dots
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(128, 128, 34, 0, Math.PI * 2);
  ctx.stroke();

  for (let d = 0; d < 18; d++) {
    const a = rand() * Math.PI * 2;
    const r = 18 + rand() * 82;
    const px = 128 + Math.cos(a) * r;
    const py = 128 + Math.sin(a) * r;
    const sz = 1.5 + rand() * 2.4;
    ctx.fillStyle = `rgba(255, 255, 255, ${0.55 + rand() * 0.4})`;
    ctx.beginPath();
    ctx.arc(px, py, sz, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

import * as THREE from 'three';

export const MAX_RIBBON_POINTS = 32;

export interface RibbonSample {
  x: number;
  y: number;
  z: number;
  age: number;
}

export interface RibbonUpdateInput {
  x: number;
  y: number;
  z: number;
  emitting: boolean;
  maxAge: number;
  dt: number;
  cameraPos: THREE.Vector3;
}

/**
 * Computes pure tapered ribbon fade alpha for a sample along the trail.
 */
export function computeRibbonAlpha(
  normalizedIndex: number,
  age: number,
  maxAge: number,
): number {
  const t = Math.max(0, Math.min(1, normalizedIndex));
  const life = Math.max(0, 1 - age / Math.max(0.01, maxAge));
  return Math.pow(1 - t, 1.35) * life * 0.88;
}

/**
 * Smooth, zero-allocation 3D camera-facing white fading ribbon trail.
 */
export class RibbonTrail {
  public readonly mesh: THREE.Mesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly positions: Float32Array;
  private readonly alphas: Float32Array;
  private readonly sides: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly alphaAttr: THREE.BufferAttribute;
  private readonly samplePool: RibbonSample[];
  private headIdx = 0;
  private sampleCount = 0;

  private readonly _dir = new THREE.Vector3();
  private readonly _toCam = new THREE.Vector3();
  private readonly _side = new THREE.Vector3();

  constructor() {
    const vertCount = MAX_RIBBON_POINTS * 2;
    this.positions = new Float32Array(vertCount * 3);
    this.alphas = new Float32Array(vertCount);
    this.sides = new Float32Array(vertCount);

    this.samplePool = new Array<RibbonSample>(MAX_RIBBON_POINTS);
    for (let i = 0; i < MAX_RIBBON_POINTS; i++) {
      this.samplePool[i] = { x: 0, y: 0, z: 0, age: 0 };
      this.sides[i * 2] = -1;
      this.sides[i * 2 + 1] = 1;
    }

    const indexCount = (MAX_RIBBON_POINTS - 1) * 6;
    const indices = new Uint16Array(indexCount);
    for (let i = 0; i < MAX_RIBBON_POINTS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      const off = i * 6;
      indices[off] = a;
      indices[off + 1] = b;
      indices[off + 2] = c;
      indices[off + 3] = b;
      indices[off + 4] = d;
      indices[off + 5] = c;
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(this.alphas, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('aAlpha', this.alphaAttr);
    this.geometry.setAttribute('aSide', new THREE.BufferAttribute(this.sides, 1));
    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffffff) },
      },
      vertexShader: `
        attribute float aAlpha;
        attribute float aSide;
        varying float vAlpha;
        varying float vSide;
        void main() {
          vAlpha = aAlpha;
          vSide = aSide;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vAlpha;
        varying float vSide;
        void main() {
          float edgeFeather = 1.0 - pow(abs(vSide), 2.4);
          float alpha = clamp(vAlpha * edgeFeather, 0.0, 1.0);
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
  }

  reset(): void {
    this.headIdx = 0;
    this.sampleCount = 0;
    this.geometry.setDrawRange(0, 0);
    this.mesh.visible = false;
  }

  private sampleAt(logicalIdx: number): RibbonSample {
    const idx = (this.headIdx + logicalIdx) % MAX_RIBBON_POINTS;
    return this.samplePool[idx];
  }

  private pushHead(x: number, y: number, z: number): void {
    this.headIdx = (this.headIdx - 1 + MAX_RIBBON_POINTS) % MAX_RIBBON_POINTS;
    const slot = this.samplePool[this.headIdx];
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.age = 0;
    if (this.sampleCount < MAX_RIBBON_POINTS) {
      this.sampleCount += 1;
    }
  }

  update(input: RibbonUpdateInput): void {
    const { x, y, z, emitting, maxAge, dt, cameraPos } = input;

    // 1. Age existing points and drop expired tail samples in O(1)
    for (let i = 0; i < this.sampleCount; i++) {
      this.sampleAt(i).age += dt;
    }
    while (this.sampleCount > 0 && this.sampleAt(this.sampleCount - 1).age >= maxAge) {
      this.sampleCount -= 1;
    }

    // 2. Append or snap head sample while airborne/moving
    if (emitting) {
      if (this.sampleCount === 0) {
        this.headIdx = 0;
        this.sampleCount = 1;
        const slot = this.samplePool[0];
        slot.x = x;
        slot.y = y;
        slot.z = z;
        slot.age = 0;
      } else {
        const head = this.samplePool[this.headIdx];
        const dx = x - head.x;
        const dy = y - head.y;
        const dz = z - head.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > 6.5 * 6.5) {
          // Teleport/respawn guard: start fresh ribbon instead of stretching across map
          this.headIdx = 0;
          this.sampleCount = 1;
          const slot = this.samplePool[0];
          slot.x = x;
          slot.y = y;
          slot.z = z;
          slot.age = 0;
        } else if (distSq >= 0.14 * 0.14) {
          this.pushHead(x, y, z);
        } else {
          head.x = x;
          head.y = y;
          head.z = z;
          head.age = 0;
        }
      }
    }

    const count = this.sampleCount;
    if (count < 2) {
      if (this.mesh.visible) {
        this.geometry.setDrawRange(0, 0);
        this.mesh.visible = false;
      }
      return;
    }

    // 3. Build billboarded tapered white ribbon triangle strip
    for (let i = 0; i < count; i++) {
      const pt = this.sampleAt(i);
      const prev = this.sampleAt(i > 0 ? i - 1 : 0);
      const next = this.sampleAt(i + 1 < count ? i + 1 : count - 1);

      this._dir.set(prev.x - next.x, prev.y - next.y, prev.z - next.z);
      if (this._dir.lengthSq() < 1e-6) {
        this._dir.set(0, 0, -1);
      } else {
        this._dir.normalize();
      }

      this._toCam.set(cameraPos.x - pt.x, cameraPos.y - pt.y, cameraPos.z - pt.z);
      this._side.crossVectors(this._dir, this._toCam);
      if (this._side.lengthSq() < 1e-6) {
        this._side.set(1, 0, 0);
      } else {
        this._side.normalize();
      }

      const t = i / (count - 1);
      const life = Math.max(0, 1 - pt.age / maxAge);
      const halfW = 0.24 * (1 - t * 0.88) * (0.45 + 0.55 * life);
      const alpha = computeRibbonAlpha(t, pt.age, maxAge);

      const v0 = i * 2;
      const v1 = v0 + 1;
      const p0 = v0 * 3;
      const p1 = v1 * 3;

      this.positions[p0] = pt.x - this._side.x * halfW;
      this.positions[p0 + 1] = pt.y - this._side.y * halfW;
      this.positions[p0 + 2] = pt.z - this._side.z * halfW;

      this.positions[p1] = pt.x + this._side.x * halfW;
      this.positions[p1 + 1] = pt.y + this._side.y * halfW;
      this.positions[p1 + 2] = pt.z + this._side.z * halfW;

      this.alphas[v0] = alpha;
      this.alphas[v1] = alpha;
    }

    this.posAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
    this.geometry.setDrawRange(0, (count - 1) * 6);
    this.mesh.visible = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

// NEW (not in the original renderer): soft contact shadows under the players. The sun's shadow map
// gives each player a hard, directional shadow but nothing where the feet meet the grass, so players
// seem to float at broadcast distance. A dark radial blob on the pitch under every player (one
// instanced draw call) grounds them, like the ambient occlusion of a real lawn.

import * as THREE from 'three';

const MAX_SHADOWS = 48;
const TEXTURE_SIZE = 64;
/** height above the pitch (z up); polygon offset keeps it from z-fighting with the grass */
const LIFT = 0.012;

function BlobTexture(): THREE.DataTexture {
  const data = new Uint8Array(TEXTURE_SIZE * TEXTURE_SIZE * 4);
  for (let y = 0; y < TEXTURE_SIZE; y++) {
    for (let x = 0; x < TEXTURE_SIZE; x++) {
      const dx = (x + 0.5) / TEXTURE_SIZE - 0.5, dy = (y + 0.5) / TEXTURE_SIZE - 0.5;
      const r = Math.min(1, Math.hypot(dx, dy) * 2);
      // dense core under the feet, soft falloff to the rim
      const a = Math.pow(1 - r, 1.15) * (1 - r * r * r);
      const o = (y * TEXTURE_SIZE + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = Math.round(a * 255); // alphaMap reads green
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, TEXTURE_SIZE, TEXTURE_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export class ContactShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly texture: THREE.DataTexture;
  private readonly matrix = new THREE.Matrix4();
  private count = 0;

  constructor(opacity = 0.5) {
    this.texture = BlobTexture();
    const material = new THREE.MeshBasicMaterial({
      color: 0x000000,
      alphaMap: this.texture,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
      toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, MAX_SHADOWS);
    this.mesh.name = 'contact shadows';
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrixWorldAutoUpdate = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 1;
  }

  Begin(): void {
    this.count = 0;
  }

  /** a shadow of the given radius (m) centred on the pitch at (x, y) */
  Add(x: number, y: number, radius: number): void {
    if (this.count >= MAX_SHADOWS) return;
    this.matrix.makeScale(radius * 2, radius * 2, 1).setPosition(x, y, LIFT);
    this.mesh.setMatrixAt(this.count++, this.matrix);
  }

  End(): void {
    if (this.mesh.count === 0 && this.count === 0) return;
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  Dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.texture.dispose();
    this.mesh.dispose();
  }
}

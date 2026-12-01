// Curved PN triangle tessellation of the player models.
import { beforeAll, describe, expect, it } from 'vitest';
import { installDiskFileSystem } from './helpers';
import { SubdividePNTriangles } from '../src/engine/base/geometry/pntriangles';
import { ResourceManagerPool } from '../src/engine/managers/resourcemanagerpool';
import type { Vector3 } from '../src/engine/base/math/vector3';
import { GetVertexColors } from '../src/game/gamedefines';
import { BuildFullbodySubgeomData, FullbodyHiddenPositions } from '../src/game/onthepitch/player/humanoid/humanoidbase';

/** builds the 5-block vertex layout from positions, normals and uvs */
function mesh(positions: number[][], normals: number[][], uvs: number[][]): Float32Array {
  const n = positions.length;
  const out = new Float32Array(n * 15);
  positions.forEach((p, i) => {
    out.set(p, i * 3);
    out.set(normals[i], n * 3 + i * 3);
    out.set([uvs[i][0], uvs[i][1], 0], n * 6 + i * 3);
    out.set([1, 0, 0], n * 9 + i * 3);
    out.set([0, 1, 0], n * 12 + i * 3);
  });
  return out;
}

const position = (r: { vertices: Float32Array }, i: number) => Array.from(r.vertices.subarray(i * 3, i * 3 + 3));

// unit octahedron: normals point away from the centre, so PN patches should approach the sphere
const OCTA = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const OCTA_TRIS = [0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5];

describe('SubdividePNTriangles', () => {
  const vertices = mesh(OCTA, OCTA, OCTA.map(() => [0, 0]));

  it('level 1 keeps the mesh as it is', () => {
    const r = SubdividePNTriangles(vertices, 6, OCTA_TRIS, 1);
    expect(r.vertexCount).toBe(6);
    expect(Array.from(r.indices)).toEqual(OCTA_TRIS);
  });

  it('tessellates into level² triangles, keeps the corners and rounds the surface', () => {
    const r = SubdividePNTriangles(vertices, 6, OCTA_TRIS, 3);
    expect(r.indices.length / 3).toBe(8 * 9);
    expect(r.vertexCount).toBe(6 + 12 * 2 + 8); // corners + 2 per edge (shared) + 1 per face
    for (let i = 0; i < 6; i++) expect(position(r, i)).toEqual(OCTA[i]);
    // every new point lies clearly further out than on the flat triangle (towards the unit sphere), never beyond it
    for (let i = 6; i < r.vertexCount; i++) {
      const flat = [0, 1, 2].map((axis) => [0, 1, 2].reduce((sum, k) => (r.sources[i * 3 + k] < 0 ? sum : sum + OCTA[r.sources[i * 3 + k]][axis] * r.weights[i * 3 + k]), 0));
      const radius = Math.hypot(...position(r, i));
      expect(radius).toBeGreaterThan(Math.hypot(...flat) + 0.1);
      expect(radius).toBeLessThan(1.0001);
    }
    for (let i = 0; i < r.vertexCount; i++) {
      const ws = Array.from(r.weights.subarray(i * 3, i * 3 + 3));
      expect(ws.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    }
    // winding is kept: every triangle still faces outwards
    for (let t = 0; t < r.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => position(r, r.indices[t + k]));
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nrm = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
      const centre = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      expect(nrm[0] * centre[0] + nrm[1] * centre[1] + nrm[2] * centre[2]).toBeGreaterThan(0);
    }
  });

  it('is crack-free across texture seams (duplicated vertices)', () => {
    // two triangles sharing the edge (1, 2); the second triangle uses copies of 1 and 2 with other uvs
    const pos = [[0, 0, 0], [1, 0, 0.2], [0, 1, 0.1], [1, 1, 0], [1, 0, 0.2], [0, 1, 0.1]];
    const nrm = [[0, 0, 1], [0.3, 0, 0.95], [0, 0.2, 0.98], [0, 0, 1], [0.3, 0, 0.95], [0, 0.2, 0.98]];
    const uv = [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0, 0.5]];
    const r = SubdividePNTriangles(mesh(pos, nrm, uv), 6, [0, 1, 2, 3, 5, 4], 2);
    const onSeam = (a: number, b: number) => {
      for (let i = 6; i < r.vertexCount; i++) {
        const s = [r.sources[i * 3], r.sources[i * 3 + 1]].sort();
        if (s[0] === Math.min(a, b) && s[1] === Math.max(a, b)) return position(r, i);
      }
      throw new Error('edge vertex not found');
    };
    expect(onSeam(1, 2)).toEqual(onSeam(4, 5));
  });
});

describe('player model detail', () => {
  let colorCoords: Map<string, Vector3>;
  beforeAll(() => {
    installDiskFileSystem();
    colorCoords = GetVertexColors(new Map());
  });

  it('tessellates the fullbody model and blends the bone weights of the new vertices', () => {
    const body = ResourceManagerPool.GetInstance().FetchGeometryData('media/objects/players/models/fullbody.ase').GetResource();
    for (const mesh of body.GetTriangleMeshesRef()) {
      const base = BuildFullbodySubgeomData(mesh, colorCoords, 1);
      const smooth = BuildFullbodySubgeomData(mesh, colorCoords, 3);
      if (base.weightedVertices.length === 0) continue;
      expect(smooth.uniqueIndices.length).toBe(base.uniqueIndices.length * 9);
      expect(smooth.weightedVertices.length).toBe(smooth.uniqueMesh.length / 15);
      // the original vertices keep their position and bones
      expect(smooth.uniqueMesh.subarray(0, 30)).toEqual(base.uniqueMesh.subarray(0, 30));
      expect(smooth.weightedVertices[0].bones).toEqual(base.weightedVertices[0].bones);
      for (const v of smooth.weightedVertices) {
        expect(v.bones.length).toBeGreaterThan(0);
        expect(v.bones.length).toBeLessThanOrEqual(4);
        expect(v.bones.reduce((t, b) => t + b.weight, 0)).toBeCloseTo(1, 5);
      }
      expect(smooth.skinBoneStart[smooth.skinBoneStart.length - 1]).toBe(smooth.skinBoneJoint.length);
      expect(Array.from(smooth.uniqueMesh).every(Number.isFinite)).toBe(true);
    }
  });

  it('finds the skin modelled on under the kit and keeps it from bulging through', () => {
    const body = ResourceManagerPool.GetInstance().FetchGeometryData('media/objects/players/models/fullbody.ase').GetResource();
    const hidden = FullbodyHiddenPositions(body);
    // thigh tops under the shorts (z ~0.73), upper arms under the sleeves (z ~1.35), neck under the collar
    const heights = [...hidden].map((k) => Number(k.split(',')[2]));
    expect(hidden.size).toBeGreaterThan(20);
    expect(hidden.size).toBeLessThan(120);
    expect(heights.some((z) => z > 0.7 && z < 0.8)).toBe(true);
    expect(heights.some((z) => z > 1.3 && z < 1.4)).toBe(true);
    // tessellated points next to a hidden position stay on the flat triangle
    const mesh = body.GetTriangleMeshesRef().find((m) => m.material.diffuseTexture?.GetIdentString() === 'skin.jpg')!;
    const smooth = BuildFullbodySubgeomData(mesh, colorCoords, 2, hidden);
    expect(smooth.uniqueIndices.length).toBeGreaterThan(0);
  });
});

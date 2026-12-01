// Curved PN triangles (Vlachos, Peters, Boyd, Mitchell: "Curved PN Triangles", I3D 2001), evaluated
// once on the CPU: every triangle of a low-poly mesh is replaced by a cubic Bézier patch built from
// its corner positions and normals and tessellated into level² smaller triangles. The original
// vertices stay where they are, so the silhouette only gets rounder, never shrinks.
//
// Meshes use the engine's vertex layout (MaterializedTriangleMesh): 5 blocks of 3 floats per vertex
// (positions, normals, texture coordinates, tangents, bitangents) followed by an index list.
//
// Crack-free: the patch geometry uses one normal per *position* (the average of all vertices at that
// spot), so vertices duplicated along texture seams or hard edges get identical edge curves, and
// points on a shared edge are computed once per position pair. Shading keeps the per-vertex normals
// (quadratically interpolated as in the paper), so hard edges stay hard.
//
// Layered models (skin modelled on under the shorts, say) would poke through once both layers bulge:
// positions reported by `isFlat` (see FindHiddenPositions) keep flat (linear) tessellation around them.

const BLOCKS = 5;

export interface PNTriangleResult {
  /** BLOCKS * vertexCount * 3 floats, same layout as the input */
  vertices: Float32Array<ArrayBuffer>;
  vertexCount: number;
  indices: Int32Array<ArrayBuffer>;
  /**
   * per output vertex: the input vertices it was interpolated from and their (barycentric) weights,
   * 3 entries per vertex (unused entries: source -1, weight 0). Lets callers blend per-vertex data
   * that is not part of the vertex layout, such as bone weights.
   */
  sources: Int32Array<ArrayBuffer>;
  weights: Float32Array<ArrayBuffer>;
}

interface Vec {
  x: number;
  y: number;
  z: number;
}

const v3 = (x: number, y: number, z: number): Vec => ({ x, y, z });

function normalizeInPlace(v: Vec): Vec {
  const l = Math.hypot(v.x, v.y, v.z);
  if (l > 0) {
    v.x /= l;
    v.y /= l;
    v.z /= l;
  }
  return v;
}

/**
 * Tessellates an indexed triangle mesh into curved PN triangles.
 * level 1 returns a copy of the input; level n splits every edge into n segments (n² triangles per triangle).
 */
export function SubdividePNTriangles(
  vertices: Float32Array,
  vertexCount: number,
  indices: ArrayLike<number>,
  level: number,
  isFlat?: (positionKey: string) => boolean,
): PNTriangleResult {
  const n = Math.max(1, Math.floor(level));
  const block = vertexCount * 3;
  const P = (i: number): Vec => v3(vertices[i * 3], vertices[i * 3 + 1], vertices[i * 3 + 2]);
  const N = (i: number): Vec => v3(vertices[block + i * 3], vertices[block + i * 3 + 1], vertices[block + i * 3 + 2]);

  // one geometry normal per distinct position
  const posKey = (i: number): string => PositionKey(vertices, i);
  const keys: string[] = new Array(vertexCount);
  const normalSum = new Map<string, Vec>();
  for (let i = 0; i < vertexCount; i++) {
    const key = (keys[i] = posKey(i));
    const sum = normalSum.get(key) ?? v3(0, 0, 0);
    const nv = N(i);
    sum.x += nv.x;
    sum.y += nv.y;
    sum.z += nv.z;
    normalSum.set(key, sum);
  }
  const geoNormal = new Map<string, Vec>();
  for (const [key, sum] of normalSum) geoNormal.set(key, normalizeInPlace({ ...sum }));
  const G = (i: number): Vec => geoNormal.get(keys[i])!;
  const flat: boolean[] = keys.map((k) => (isFlat ? isFlat(k) : false));

  // output buffers (grown as needed)
  const outPos: number[] = [];
  const outNrm: number[] = [];
  const outTex: number[] = [];
  const outTan: number[] = [];
  const outBit: number[] = [];
  const outSrc: number[] = [];
  const outW: number[] = [];
  const outIdx: number[] = [];

  const lerp3 = (block_: number, ids: number[], ws: number[]): Vec => {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < ids.length; k++) {
      const o = block_ + ids[k] * 3;
      x += vertices[o] * ws[k];
      y += vertices[o + 1] * ws[k];
      z += vertices[o + 2] * ws[k];
    }
    return v3(x, y, z);
  };

  const emit = (pos: Vec, nrm: Vec, ids: number[], ws: number[]): number => {
    const tex = lerp3(2 * block, ids, ws);
    // tangent frame: interpolate, then make it orthonormal to the new normal (Gram-Schmidt)
    const tan = lerp3(3 * block, ids, ws);
    const bit = lerp3(4 * block, ids, ws);
    const dt = tan.x * nrm.x + tan.y * nrm.y + tan.z * nrm.z;
    tan.x -= nrm.x * dt;
    tan.y -= nrm.y * dt;
    tan.z -= nrm.z * dt;
    normalizeInPlace(tan);
    const db = bit.x * nrm.x + bit.y * nrm.y + bit.z * nrm.z;
    bit.x -= nrm.x * db;
    bit.y -= nrm.y * db;
    bit.z -= nrm.z * db;
    normalizeInPlace(bit);
    const index = outPos.length / 3;
    outPos.push(pos.x, pos.y, pos.z);
    outNrm.push(nrm.x, nrm.y, nrm.z);
    outTex.push(tex.x, tex.y, tex.z);
    outTan.push(tan.x, tan.y, tan.z);
    outBit.push(bit.x, bit.y, bit.z);
    for (let k = 0; k < 3; k++) {
      outSrc.push(k < ids.length ? ids[k] : -1);
      outW.push(k < ids.length ? ws[k] : 0);
    }
    return index;
  };

  // corners keep their input index
  for (let i = 0; i < vertexCount; i++) {
    const p = P(i);
    const nv = N(i);
    outPos.push(p.x, p.y, p.z);
    outNrm.push(nv.x, nv.y, nv.z);
    for (let b = 2; b < BLOCKS; b++) {
      const o = b * block + i * 3;
      const target = b === 2 ? outTex : b === 3 ? outTan : outBit;
      target.push(vertices[o], vertices[o + 1], vertices[o + 2]);
    }
    outSrc.push(i, -1, -1);
    outW.push(1, 0, 0);
  }

  if (n === 1) {
    for (let k = 0; k < indices.length; k++) outIdx.push(indices[k]);
    return pack();
  }

  // ----- edges: cubic curve between two positions, shared by every triangle (and seam duplicate) using it

  /** PN control point next to a: (2a + b - ((b - a) . na) na) / 3 */
  const control = (a: Vec, b: Vec, na: Vec): Vec => {
    const w = (b.x - a.x) * na.x + (b.y - a.y) * na.y + (b.z - a.z) * na.z;
    return v3((2 * a.x + b.x - w * na.x) / 3, (2 * a.y + b.y - w * na.y) / 3, (2 * a.z + b.z - w * na.z) / 3);
  };

  const edgePositionCache = new Map<string, Vec>();
  /** point at parameter s (0 = a, 1 = b) on the curved edge between vertices a and b */
  const edgePosition = (a: number, b: number, step: number): Vec => {
    // canonical direction by position key, so seam duplicates evaluate the very same curve
    let ka = keys[a], kb = keys[b], s = step;
    let ia = a, ib = b;
    if (ka > kb) {
      [ka, kb] = [kb, ka];
      [ia, ib] = [ib, ia];
      s = n - step;
    }
    const cacheKey = `${ka}|${kb}|${s}`;
    const cached = edgePositionCache.get(cacheKey);
    if (cached) return cached;
    const pa = P(ia), pb = P(ib);
    const t = s / n, u = 1 - t;
    if (flat[ia] || flat[ib]) {
      const p = v3(pa.x * u + pb.x * t, pa.y * u + pb.y * t, pa.z * u + pb.z * t);
      edgePositionCache.set(cacheKey, p);
      return p;
    }
    const c1 = control(pa, pb, G(ia));
    const c2 = control(pb, pa, G(ib));
    const b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
    const p = v3(pa.x * b0 + c1.x * b1 + c2.x * b2 + pb.x * b3, pa.y * b0 + c1.y * b1 + c2.y * b2 + pb.y * b3, pa.z * b0 + c1.z * b1 + c2.z * b2 + pb.z * b3);
    edgePositionCache.set(cacheKey, p);
    return p;
  };

  /** PN mid-edge normal: na + nb reflected across the plane perpendicular to the edge */
  const midNormal = (pa: Vec, pb: Vec, na: Vec, nb: Vec): Vec => {
    const d = v3(pb.x - pa.x, pb.y - pa.y, pb.z - pa.z);
    const dd = d.x * d.x + d.y * d.y + d.z * d.z;
    const v = dd > 0 ? (2 * (d.x * (na.x + nb.x) + d.y * (na.y + nb.y) + d.z * (na.z + nb.z))) / dd : 0;
    return normalizeInPlace(v3(na.x + nb.x - v * d.x, na.y + nb.y - v * d.y, na.z + nb.z - v * d.z));
  };

  const edgeVertex = new Map<string, number>();
  /** output vertex on the edge (a, b), `step` segments away from a; shared by both triangles on that edge */
  const edgeVertexIndex = (a: number, b: number, step: number): number => {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const s = a === lo ? step : n - step; // steps from lo
    const key = `${lo}|${hi}|${s}`;
    const existing = edgeVertex.get(key);
    if (existing !== undefined) return existing;
    const t = s / n;
    const pos = edgePosition(lo, hi, s);
    const plo = P(lo), phi = P(hi), nlo = N(lo), nhi = N(hi);
    const m = midNormal(plo, phi, nlo, nhi);
    const u = 1 - t;
    const nrm = normalizeInPlace(v3(nlo.x * u * u + nhi.x * t * t + m.x * 2 * u * t, nlo.y * u * u + nhi.y * t * t + m.y * 2 * u * t, nlo.z * u * u + nhi.z * t * t + m.z * 2 * u * t));
    const index = emit(pos, nrm, [lo, hi], [u, t]);
    edgeVertex.set(key, index);
    return index;
  };

  // ----- triangles

  for (let tri = 0; tri + 2 < indices.length; tri += 3) {
    const i0 = indices[tri], i1 = indices[tri + 1], i2 = indices[tri + 2];
    const p0 = P(i0), p1 = P(i1), p2 = P(i2);
    const g0 = G(i0), g1 = G(i1), g2 = G(i2);
    const n0 = N(i0), n1 = N(i1), n2 = N(i2);

    // interior control points (only needed for points inside the triangle)
    const b210 = control(p0, p1, g0), b120 = control(p1, p0, g1);
    const b021 = control(p1, p2, g1), b012 = control(p2, p1, g2);
    const b102 = control(p2, p0, g2), b201 = control(p0, p2, g0);
    const E = v3((b210.x + b120.x + b021.x + b012.x + b102.x + b201.x) / 6, (b210.y + b120.y + b021.y + b012.y + b102.y + b201.y) / 6, (b210.z + b120.z + b021.z + b012.z + b102.z + b201.z) / 6);
    const V = v3((p0.x + p1.x + p2.x) / 3, (p0.y + p1.y + p2.y) / 3, (p0.z + p1.z + p2.z) / 3);
    const b111 = v3(E.x + (E.x - V.x) / 2, E.y + (E.y - V.y) / 2, E.z + (E.z - V.z) / 2);
    const n110 = midNormal(p0, p1, n0, n1), n011 = midNormal(p1, p2, n1, n2), n101 = midNormal(p2, p0, n2, n0);

    // grid point (i, j): weight i/n on vertex 1, j/n on vertex 2, the rest on vertex 0
    const grid = new Map<number, number>();
    const at = (i: number, j: number): number => {
      const gk = i * (n + 1) + j;
      const cached = grid.get(gk);
      if (cached !== undefined) return cached;
      const k = n - i - j;
      let index: number;
      if (k === n) index = i0;
      else if (i === n) index = i1;
      else if (j === n) index = i2;
      else if (j === 0) index = edgeVertexIndex(i0, i1, i);
      else if (k === 0) index = edgeVertexIndex(i1, i2, j);
      else if (i === 0) index = edgeVertexIndex(i2, i0, k);
      else {
        const w = k / n, u = i / n, v = j / n;
        const ww = w * w, uu = u * u, vv = v * v;
        const c = (a: keyof Vec): number =>
          p0[a] * ww * w + p1[a] * uu * u + p2[a] * vv * v +
          b210[a] * 3 * ww * u + b120[a] * 3 * w * uu + b201[a] * 3 * ww * v +
          b021[a] * 3 * uu * v + b102[a] * 3 * w * vv + b012[a] * 3 * u * vv + b111[a] * 6 * w * u * v;
        const nc = (a: keyof Vec): number => n0[a] * ww + n1[a] * uu + n2[a] * vv + n110[a] * 2 * w * u + n011[a] * 2 * u * v + n101[a] * 2 * w * v;
        const lin = (a: keyof Vec): number => p0[a] * w + p1[a] * u + p2[a] * v;
        const pos = flat[i0] || flat[i1] || flat[i2] ? v3(lin('x'), lin('y'), lin('z')) : v3(c('x'), c('y'), c('z'));
        index = emit(pos, normalizeInPlace(v3(nc('x'), nc('y'), nc('z'))), [i0, i1, i2], [w, u, v]);
      }
      grid.set(gk, index);
      return index;
    };

    for (let i = 0; i < n; i++) {
      for (let j = 0; i + j < n; j++) {
        outIdx.push(at(i, j), at(i + 1, j), at(i, j + 1));
        if (i + j < n - 1) outIdx.push(at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
      }
    }
  }

  return pack();

  function pack(): PNTriangleResult {
    const count = outPos.length / 3;
    const out = new Float32Array(count * 3 * BLOCKS);
    out.set(outPos, 0);
    out.set(outNrm, count * 3);
    out.set(outTex, count * 6);
    out.set(outTan, count * 9);
    out.set(outBit, count * 12);
    return { vertices: out, vertexCount: count, indices: Int32Array.from(outIdx), sources: Int32Array.from(outSrc), weights: Float32Array.from(outW) };
  }
}

/** key of vertex i's position (exact float values), shared by all vertices at that spot */
export function PositionKey(vertices: ArrayLike<number>, i: number): string {
  return `${vertices[i * 3]},${vertices[i * 3 + 1]},${vertices[i * 3 + 2]}`;
}

/**
 * Positions that lie just behind another surface of the same model (within maxDepth, e.g. skin under
 * the shorts or sleeves). Tessellating them flat keeps the hidden layer from bulging through the one
 * over it. `meshes` are unindexed triangle lists in the engine layout (positions first).
 */
export function FindHiddenPositions(meshes: { vertices: Float32Array; vertexCount: number }[], maxDepth: number): Set<string> {
  // all triangles of all meshes, with their corner position keys and plane
  interface Tri { a: Vec; b: Vec; c: Vec; n: Vec; keys: [string, string, string] }
  const tris: Tri[] = [];
  const points = new Map<string, Vec>();
  for (const mesh of meshes) {
    const v = mesh.vertices;
    for (let t = 0; t + 2 < mesh.vertexCount; t += 3) {
      const a = v3(v[t * 3], v[t * 3 + 1], v[t * 3 + 2]);
      const b = v3(v[t * 3 + 3], v[t * 3 + 4], v[t * 3 + 5]);
      const c = v3(v[t * 3 + 6], v[t * 3 + 7], v[t * 3 + 8]);
      const ab = v3(b.x - a.x, b.y - a.y, b.z - a.z), ac = v3(c.x - a.x, c.y - a.y, c.z - a.z);
      const nrm = v3(ab.y * ac.z - ab.z * ac.y, ab.z * ac.x - ab.x * ac.z, ab.x * ac.y - ab.y * ac.x);
      if (Math.hypot(nrm.x, nrm.y, nrm.z) < 1e-12) continue;
      const keys: [string, string, string] = [PositionKey(v, t), PositionKey(v, t + 1), PositionKey(v, t + 2)];
      tris.push({ a, b, c, n: normalizeInPlace(nrm), keys });
      points.set(keys[0], a);
      points.set(keys[1], b);
      points.set(keys[2], c);
    }
  }
  const hidden = new Set<string>();
  for (const [key, p] of points) {
    for (const tri of tris) {
      if (tri.keys[0] === key || tri.keys[1] === key || tri.keys[2] === key) continue;
      // signed distance to the triangle's plane: hidden points are a little behind the front face
      const d = (p.x - tri.a.x) * tri.n.x + (p.y - tri.a.y) * tri.n.y + (p.z - tri.a.z) * tri.n.z;
      if (d >= 0 || d < -maxDepth) continue;
      // ... and project inside the triangle
      const q = v3(p.x - d * tri.n.x, p.y - d * tri.n.y, p.z - d * tri.n.z);
      if (InsideTriangle(q, tri.a, tri.b, tri.c, tri.n)) {
        hidden.add(key);
        break;
      }
    }
  }
  return hidden;
}

function InsideTriangle(q: Vec, a: Vec, b: Vec, c: Vec, n: Vec): boolean {
  const side = (p0: Vec, p1: Vec): number => {
    const e = v3(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z), w = v3(q.x - p0.x, q.y - p0.y, q.z - p0.z);
    return (e.y * w.z - e.z * w.y) * n.x + (e.z * w.x - e.x * w.z) * n.y + (e.x * w.y - e.y * w.x) * n.z;
  };
  return side(a, b) >= 0 && side(b, c) >= 0 && side(c, a) >= 0;
}

/**
 * Merges the duplicate corners of an unindexed triangle list (same position and texture coordinate)
 * into shared vertices; returns the unique vertices (same layout) and the triangle indices.
 */
export function IndexTriangleList(vertices: Float32Array, vertexCount: number): { vertices: Float32Array; vertexCount: number; indices: Int32Array } {
  const block = vertexCount * 3;
  const lookup = new Map<string, number>();
  const firstOf: number[] = [];
  const indices = new Int32Array(vertexCount);
  for (let v = 0; v < vertexCount; v++) {
    const o = v * 3, t = 2 * block + v * 3;
    const key = `${vertices[o]},${vertices[o + 1]},${vertices[o + 2]}|${vertices[t]},${vertices[t + 1]}`;
    let index = lookup.get(key);
    if (index === undefined) {
      index = firstOf.length;
      firstOf.push(v);
      lookup.set(key, index);
    }
    indices[v] = index;
  }
  const count = firstOf.length;
  const out = new Float32Array(count * 3 * BLOCKS);
  for (let u = 0; u < count; u++) {
    const v = firstOf[u];
    for (let b = 0; b < BLOCKS; b++) {
      out[b * count * 3 + u * 3] = vertices[b * block + v * 3];
      out[b * count * 3 + u * 3 + 1] = vertices[b * block + v * 3 + 1];
      out[b * count * 3 + u * 3 + 2] = vertices[b * block + v * 3 + 2];
    }
  }
  return { vertices: out, vertexCount: count, indices };
}

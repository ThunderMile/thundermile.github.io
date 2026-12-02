import { MathUtils, Vector3 } from "./engine.js";
import { groundHeight } from "./landscape.js";

// The original ground spans -20 to +20 on each horizontal axis. The slight
// inset also leaves room between the near clipping plane and the boundary.
const edge = 19.75;
const pivotEdge = 18.4;
const ceiling = 48;
const cellSize = 2.5;
const cells = 16;
const cell = value => MathUtils.clamp(Math.floor((value + 20) / cellSize), 0, cells - 1);

export function makeCameraBounds(cliffs) {
  // Index the actual transformed cliff triangles once. A height check then
  // visits only the triangles over the current point, including on steep ledges.
  const grid = Array.from({length: cells * cells}, () => []);
  for (const root of cliffs) {
    root.updateWorldMatrix(true, true);
    root.traverse(mesh => {
      if (!mesh.isMesh) return;
      const positions = mesh.geometry.attributes.position;
      const indices = mesh.geometry.index;
      const count = indices ? indices.count : positions.count;
      function vertex(i) {
        return new Vector3().fromBufferAttribute(positions, indices ? indices.getX(i) : i).applyMatrix4(mesh.matrixWorld);
      }
      for (let i = 0; i < count; i += 3) {
        const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
        const ab = b.clone().sub(a), ac = c.clone().sub(a);
        const det = ab.x * ac.z - ac.x * ab.z;
        if (Math.abs(det) < .00001) continue;
        const minX = Math.min(a.x,b.x,c.x), maxX = Math.max(a.x,b.x,c.x);
        const minZ = Math.min(a.z,b.z,c.z), maxZ = Math.max(a.z,b.z,c.z);
        if (minX > edge || maxX < -edge || minZ > edge || maxZ < -edge) continue;
        const triangle = {a,ab,ac,det};
        for (let iz = cell(minZ); iz <= cell(maxZ); iz++) {
          for (let ix = cell(minX); ix <= cell(maxX); ix++) grid[iz*cells+ix].push(triangle);
        }
      }
    });
  }

  function floor(x,z) {
    let surface = Math.max(.5, groundHeight(x,z));
    for (const {a,ab,ac,det} of grid[cell(z)*cells+cell(x)]) {
      const dx = x - a.x, dz = z - a.z;
      const u = (dx*ac.z-dz*ac.x)/det, v = (ab.x*dz-ab.z*dx)/det;
      if (u >= 0 && v >= 0 && u + v <= 1) surface = Math.max(surface, a.y + u*ab.y + v*ac.y);
    }
    return surface;
  }
  function containEye(eye) {
    eye.x = MathUtils.clamp(eye.x,-edge,edge);
    eye.z = MathUtils.clamp(eye.z,-edge,edge);
    eye.y = MathUtils.clamp(eye.y, floor(eye.x,eye.z)+.55, ceiling);
  }
  const offset = new Vector3();
  function containOrbit(camera, pivot) {
    offset.subVectors(camera.position,pivot);
    pivot.x = MathUtils.clamp(pivot.x,-pivotEdge,pivotEdge);
    pivot.z = MathUtils.clamp(pivot.z,-pivotEdge,pivotEdge);
    pivot.y = MathUtils.clamp(pivot.y,floor(pivot.x,pivot.z)+.65,ceiling-1);
    // Clip the orbit radius along the viewing ray so zooming against a boundary
    // keeps the selected subject centered.
    let scale = 1;
    for (const axis of ["x","z"]) {
      const delta = offset[axis];
      if (Math.abs(delta) > .00001) scale = Math.min(scale,(Math.sign(delta)*edge-pivot[axis])/delta);
    }
    // Stop the eye on the visible side of a steep bank or cliff. Raising the
    // camera straight to the summit at a rock face would cause a sudden jump.
    const safe = t => {
      const x=pivot.x+t*offset.x, z=pivot.z+t*offset.z;
      return pivot.y+t*offset.y >= floor(x,z)+.52;
    };
    const steps = Math.max(1,Math.ceil(scale*offset.length()/1.4));
    for (let step=1; step<=steps; step++) {
      const next=scale*step/steps;
      if (safe(next)) continue;
      let lo=scale*(step-1)/steps, hi=next;
      for (let i=0;i<6;i++) {
        const mid=(lo+hi)*.5;
        if (safe(mid)) lo=mid;
        else hi=mid;
      }
      scale=lo;
      break;
    }
    camera.position.copy(pivot).addScaledVector(offset,scale);
    containEye(camera.position);
    camera.lookAt(pivot);
  }
  return {containEye, containOrbit};
}

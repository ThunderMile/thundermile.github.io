import * as T from "./engine.js";

// The riverbed and the boat use the same centerline as the original scene.
export function riverZ(x) {
  return 5 * Math.sin(0.2 * x);
}

export function makeGround(grass) {
  const geometry = new T.PlaneGeometry(40, 40, 100, 100);
  geometry.rotateX(-Math.PI / 2);
  const points = geometry.attributes.position;
  const colors = new Float32Array(points.count * 3);
  const green = new T.Color(0x228b22);
  const earth = new T.Color(0x8b4513);
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i);
    const z = points.getZ(i);
    const distance = Math.abs(z - riverZ(x));
    let height, color;
    if (distance < 6) {
      const slope = 0.5 + 0.5 * Math.cos(Math.PI * distance / 6);
      height = slope < 0.05 ? 0 : -1.5 * slope;
      color = earth;
    } else if (Math.abs(x) > 19.5 || Math.abs(z) > 19.5) {
      height = -2;
      color = earth;
    } else {
      height = Math.max(0, 0.8 * Math.sin(0.2 * x) * Math.cos(0.2 * z) + 0.3 * Math.random());
      color = green;
    }
    points.setY(i, height);
    color.toArray(colors, i * 3);
  }
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  grass.wrapS = grass.wrapT = T.RepeatWrapping;
  const material = new T.ShaderMaterial({
    vertexColors: true, side: T.DoubleSide, uniforms: { grass: { value: grass } },
    vertexShader: `varying vec2 vUv; varying vec3 vColor;
      void main() { vUv = uv * 3.; vColor = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform sampler2D grass; varying vec2 vUv; varying vec3 vColor;
      void main() { gl_FragColor = vec4(vColor * texture2D(grass, vUv).rgb + .2, 1.); }`
  });
  const ground = new T.Mesh(geometry, material);
  ground.position.y = 1;
  return ground;
}

export function makeMist(texture, capacity) {
  const rest = new Float32Array(capacity * 3);
  const phases = new Float32Array(rest.length);
  for (let i = 0; i < capacity; i++) {
    rest.set([(Math.random() - 0.5) * 40, 4.1 + 10 * Math.random(), (Math.random() - 0.5) * 40], i * 3);
  }
  for (let i = 0; i < phases.length; i++) phases[i] = Math.random() * 2 * Math.PI;
  const geometry = new T.BufferGeometry();
  const position = new T.Float32BufferAttribute(rest, 3);
  geometry.setAttribute("position", position);
  const object = new T.Points(geometry, new T.PointsMaterial({
    map: texture, size: 8, opacity: 0.18, alphaTest: 0.005,
    transparent: true, depthWrite: false, blending: T.AdditiveBlending
  }));
  return {
    object,
    step(time) {
      for (let i = 0; i < geometry.drawRange.count * 3; i++) {
        position.array[i] = rest[i] + 0.5 * Math.sin(time * 0.5 + phases[i]);
      }
      position.needsUpdate = true;
    }
  };
}

export function makeCat() {
  const cat = new T.Group();
  const fur = new T.MeshStandardMaterial({ color: 0xaaaaaa });
  function part(shape, x, y, z) {
    const piece = new T.Mesh(shape, fur);
    piece.position.set(x, y, z);
    cat.add(piece);
    return piece;
  }
  part(new T.SphereGeometry(0.25, 16, 16), 0, 0.25, 0);
  part(new T.SphereGeometry(0.15, 16, 16), 0, 0.45, 0.18);
  for (const x of [-0.07, 0.07]) part(new T.ConeGeometry(0.05, 0.1, 8), x, 0.6, 0.22);
  part(new T.CylinderGeometry(0.025, 0.025, 0.25, 8), 0, 0.25, -0.22).rotation.x = Math.PI / 4;
  cat.position.set(8, 6.5, -10);
  return cat;
}

export function makeRod() {
  const group = new T.Group();
  const rod = new T.Mesh(new T.CylinderGeometry(0.03, 0.05, 1.2, 8), new T.MeshStandardMaterial({ color: 0x654321 }));
  rod.position.y = 0.6;
  rod.rotation.z = -Math.PI / 6;
  const line = new T.BufferGeometry().setFromPoints([new T.Vector3(0.3, 1.1, 0), new T.Vector3(1, -0.2, 0.2)]);
  group.add(rod, new T.Line(line, new T.LineBasicMaterial({ color: 0x222222 })));
  group.position.set(2.56, 0.5, -5);
  group.scale.setScalar(4);
  group.rotation.y = -Math.PI / 2;
  return group;
}

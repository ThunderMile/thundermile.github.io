import * as T from "./engine.js";
export function riverZ(x) {
  return 5 * Math.sin(0.2 * x);
}
export function bankDistance(x, z) {
  const offset = z - riverZ(x);
  // The wheel occupies a small inlet on the mill side of the channel.
  return Math.abs(offset) - (offset > 0 ? 1.85 * Math.exp(-.055 * (x + 6) ** 2) : 0);
}
export function millPath(x, z) {
  const pathX = 7.4 - .22 * (z + 5.5) + .3 * Math.sin(.72 * z);
  return (1 - T.MathUtils.smoothstep(Math.abs(x - pathX), .35, 1.15))
    * T.MathUtils.smoothstep(z, -7.5, -5.4) * (1 - T.MathUtils.smoothstep(z, -.7, .8));
}
export function groundHeight(x, z) {
  const bank = bankDistance(x, z);
  const slope = T.MathUtils.smoothstep(bank, 1.0, 6.8);
  const field = T.MathUtils.smoothstep(bank, 4.7, 9);
  const undulation = .26 * Math.sin(.3 * x + .18 * z) + .18 * Math.sin(.47 * z - .17 * x);
  const verge = T.MathUtils.smoothstep(Math.max(Math.abs(x),Math.abs(z)), 18, 37);
  const rise = verge * (1.6 + .9 * Math.sin(x*.23+z*.11) + .68 * Math.cos(z*.31-x*.08));
  return -.72 + 2.12 * slope + field * (rise + undulation + .07 * Math.sin(2.1 * x) * Math.cos(1.6 * z));
}
export function makeGround(grass, rock) {
  const geometry = new T.PlaneGeometry(64, 60, 152, 144);
  geometry.rotateX(-Math.PI / 2);
  const positions = geometry.attributes.position;
  const colors = new Float32Array(positions.count * 3);
  const sediment = new Float32Array(positions.count);
  const silt = new T.Color(0x79725a);
  const gravel = new T.Color(0xb4a086);
  const meadow = new T.Color(0xb9b69a);
  const color = new T.Color();
  for (let i = 0; i < positions.count; i++) {
    // Keep the dense grid around the mill and stretch its outer rows to the hills.
    const ox = positions.getX(i),
      oz = positions.getZ(i);
    const x = ox + Math.sign(ox) * 2 * Math.max(0, Math.abs(ox) - 20);
    const z = oz + Math.sign(oz) * 1.5 * Math.max(0, Math.abs(oz) - 20);
    positions.setX(i, x);
    positions.setZ(i, z);
    geometry.attributes.uv.setXY(i, x * .29, z * .29);
    const bank = bankDistance(x, z);
    positions.setY(i, groundHeight(x, z));
    color.copy(silt).lerp(gravel, T.MathUtils.smoothstep(bank, 2.2, 5.2));
    color.lerp(meadow, T.MathUtils.smoothstep(bank + .24 * Math.sin(x * 1.8), 4.7, 6.5));
    const path = millPath(x,z);
    color.lerp(gravel, path * .86);
    sediment[i] = Math.max(path, 1 - T.MathUtils.smoothstep(bank + .21 * Math.sin(x * 2.5), 4.6, 6.4));
    color.multiplyScalar(.92 + .08 * Math.sin(x * .8 + Math.cos(z * .6))).toArray(colors, i * 3);
  }
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("sediment", new T.Float32BufferAttribute(sediment, 1));
  geometry.computeVertexNormals();
  grass.wrapS = grass.wrapT = T.RepeatWrapping;
  grass.colorSpace = "srgb";
  const material = new T.MeshStandardMaterial({
    map: grass,
    vertexColors: true,
    roughness: .96
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.bankRock = {value: rock};
    shader.vertexShader = "attribute float sediment; varying float vSediment;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\nvSediment = sediment;");
    shader.fragmentShader = "uniform sampler2D bankRock; varying float vSediment;\n" + shader.fragmentShader.replace(
      "#include <map_fragment>", `
        // Crossfade differently oriented patches of the original grass photo
        // so that a repeating tuft doesn't march across the clearing in rows.
        float tuftMix = mistNoise(vMapUv*.64);
        vec2 turned = mat2(.8,.6,-.6,.8) * vMapUv * .71 + vec2(.31,.72);
        vec3 turf = mix(texture2D(map, vMapUv).rgb, texture2D(map, turned).rgb, smoothstep(.26,.74,tuftMix));
        float lightness = dot(turf, vec3(.27,.57,.16));
        turf = mix(vec3(lightness),turf,.73);
        turf *= mix(vec3(.81,.90,.73),vec3(1.16,1.06,.87),mistNoise(vMapUv*.33+7.2));
        vec3 gravel = texture2D(bankRock, vMapUv * 2.3).rgb;
        diffuseColor.rgb *= mix(turf,gravel, smoothstep(.06,.94,vSediment));
      `);
  };
  const ground = new T.Mesh(geometry,material);
  ground.receiveShadow = true;
  return ground;
}

// Bake stones and individual reed blades into one small mesh. All views see the
// same bank, and adding a clump costs no additional draw call.
export function makeRiverbank(rock) {
  let state = 5109;
  function random() {
    state = Math.imul(1664525, state) + 1013904223 >>> 0;
    return state / 4294967296;
  }
  const points = [], uvs = [],
    colors = [],
    indices = [];
  function vertex(x, y, z, color) {
    points.push(x, y, z);
    uvs.push(x * .62 + y * .21, z * .62 - y * .46);
    colors.push(color.r, color.g, color.b);
    return points.length / 3 - 1;
  }
  for (let i = 0; i < 160; i++) {
    const x = random() * 38 - 19,
      side = random() < .5 ? -1 : 1;
    const z = riverZ(x) + side * (3.7 + random() * 3.8);
    const y = groundHeight(x, z);
    const radius = .075 + random() ** 2 * .49;
    const tone = new T.Color().setHSL(.11 + random() * .06, .09, .48 + random() * .32);
    const elongation = .7 + random() * .85;
    const rings = [];
    for (let row = 0; row < 3; row++) {
      const ring = [];
      for (let k = 0; k < 7; k++) {
        const angle = 2 * Math.PI * k / 7 + .15 * row;
        const r = radius * (row === 2 ? .53 : 1) * (.86 + random() * .24);
        ring.push(vertex(x + elongation * Math.cos(angle) * r, y + radius * [-.45, .09, .42][row], z + .76 * Math.sin(angle) * r, tone));
      }
      rings.push(ring);
    }
    for (let k = 0; k < 7; k++) {
      const next = (k + 1) % 7;
      for (let j = 0; j < 2; j++) indices.push(rings[j][k], rings[j + 1][k], rings[j][next], rings[j][next], rings[j + 1][k], rings[j + 1][next]);
      if (k > 0 && k < 6) indices.push(rings[2][0], rings[2][k + 1], rings[2][k]);
    }
  }
  const rockCount = indices.length;
  const sedge = new T.Color(0x747c49), drySedge = new T.Color(0xafa169);
  for (let clump = 0; clump < 78; clump++) {
    const cx = -18 + 36 * random(),
      cz = riverZ(cx) + (random() < .5 ? -1 : 1) * (4.8 + 1.85 * random());
    for (let blade = 0; blade < 14; blade++) {
      const x = cx + (random() - .5) * .86,
        z = cz + (random() - .5) * .86,
        y = groundHeight(x, z) - .04;
      const angle = random() * 2 * Math.PI,
        dx = Math.cos(angle),
        dz = Math.sin(angle);
      const h = .26 + random() * .61,
        w = .024 + random() * .027;
      const color = sedge.clone().lerp(drySedge, random()*.42).multiplyScalar(.69+random()*.29);
      const tipColor = color.clone().lerp(drySedge, .29);
      const a = vertex(x + dz * w, y, z - dx * w, color),
        b = vertex(x - dz * w, y, z + dx * w, color);
      const c = vertex(x + .13 * dx + dz * w * .52, y + h * .65, z + .13 * dz - dx * w * .52, tipColor);
      const d = vertex(x + .13 * dx - dz * w * .52, y + h * .65, z + .13 * dz + dx * w * .52, tipColor);
      const tip = vertex(x + dx * h * .55, y + h, z + dz * h * .55, tipColor);
      indices.push(a, b, c, b, d, c, c, d, tip);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uvs,2));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.addGroup(0,rockCount,0);
  geometry.addGroup(rockCount,indices.length-rockCount,1);
  geometry.computeVertexNormals();
  const stone = new T.MeshStandardMaterial({map:rock, bumpMap:rock, bumpScale:.035, vertexColors:true, roughness:.84});
  const leaves = new T.MeshStandardMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    roughness: .91
  });
  const bank = new T.Mesh(geometry,[stone,leaves]);
  bank.receiveShadow = true;
  return bank;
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

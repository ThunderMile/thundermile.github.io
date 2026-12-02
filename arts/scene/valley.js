import * as T from "./engine.js";

// Close the back of the original open cliff mesh with a second rock face.
// Both surfaces share the model's rock photograph in world-space projection.
export function extendCliff(mountain) {
  let stone;
  mountain.traverse(node => {
    if (node.isMesh) stone = node.material;
  });
  stone.map.wrapS = stone.map.wrapT = T.RepeatWrapping;
  const originalHook = stone.onBeforeCompile.bind(stone);
  stone.customProgramCacheKey = () => "mill-cliff";
  stone.onBeforeCompile = shader => {
    originalHook(shader);
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `
      vec3 p=mistSurface;
      vec3 face=normalize(cross(dFdx(p),dFdy(p)));
      vec3 weight=pow(abs(face),vec3(3.));
      weight/=max(dot(weight,vec3(1.)),.001);
      vec3 stone=texture2D(map,p.zy*vec2(.13,.16)).rgb*weight.x
        +texture2D(map,p.xz*.14).rgb*weight.y+texture2D(map,p.xy*vec2(.13,.16)).rgb*weight.z;
      float grey=dot(stone,vec3(.29,.53,.18));
      stone=mix(stone, grey*vec3(.91,1.,1.01),.68);
      float ledge=smoothstep(.18,.8,face.y)*smoothstep(.26,.79,mistNoise(p.xz*.6));
      float damp=(1.-smoothstep(3.,11.,abs(p.z+3.)))*smoothstep(-21.,-8.,p.x);
      diffuseColor.rgb*=mix(stone,stone*vec3(.56,.77,.46),ledge*.83)*mix(1.,.65,damp);
    `);
  };
  const positions = [],
    indices = [];
  const columns = 60,
    rows = 9;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
    const z = -42 + 84 * i / columns,
      t = j / rows;
    const crown = 8 + 21 * Math.exp(-.002 * z * z) + 2.0 * Math.sin(.33 * z);
    const x = -19.6 - 5.5 * t + 1.6 * Math.sin(z * .36) + .55 * Math.cos(z * .78 + t * 9) + .65 * Math.sin(j * 1.7);
    positions.push(x, -1.3 + crown * t, z);
    if (j < rows && i < columns) {
      const a = j * (columns + 1) + i,
        b = a + columns + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const cliff = new T.Mesh(geometry, stone);
  cliff.castShadow = cliff.receiveShadow = true;
  return cliff;
}

// Low-poly wooded slopes close the horizon from both the shore and the boat.
export function makeValley() {
  const positions = [],
    colors = [],
    indices = [];
  function point(x, y, z, color) {
    positions.push(x, y, z);
    colors.push(color.r, color.g, color.b);
    return positions.length / 3 - 1;
  }
  let state = 429;
  function random() {
    state = Math.imul(1664525, state) + 1013904223 >>> 0;
    return state / 4294967296;
  }
  function height(a, layer) {
    return 3.8 + 3.2 * layer + 2.1 * Math.sin(3 * a + layer) + 1.3 * Math.cos(7 * a + layer * 2) + .6 * Math.sin(13 * a);
  }
  for (let layer = 0; layer < 3; layer++) {
    const radius = 43 + 23 * layer,
      sections = 112;
    const dark = new T.Color([0x48695c, 0x698477, 0x8ca3a0][layer]);
    const pale = new T.Color([0x7e9680, 0x92a79a, 0xa7bbba][layer]);
    const base = positions.length / 3;
    for (let i = 0; i <= sections; i++) {
      const a = 2 * Math.PI * i / sections,
        h = height(a, layer);
      const dx = Math.cos(a),
        dz = Math.sin(a),
        ridge = radius + 1.8 * Math.sin(5 * a);
      point((ridge - 18) * dx, -1, (ridge - 18) * dz, dark);
      point((ridge - 5) * dx, h * .7, (ridge - 5) * dz, dark.clone().lerp(pale, .34 + .15 * Math.cos(4 * a)));
      point(ridge * dx, h, ridge * dz, pale);
      if (i < sections) for (let k = 0; k < 2; k++) {
        const b = base + i * 3 + k;
        indices.push(b, b + 1, b + 3, b + 3, b + 1, b + 4);
      }
    }
    for (let i = 0; i < 460; i++) {
      const a = random() * 2 * Math.PI,
        setBack = random() * 5;
      const r = radius + 1.8 * Math.sin(5 * a) - setBack;
      const x = r * Math.cos(a),
        z = r * Math.sin(a),
        h = height(a, layer) * (1 - .06 * setBack) - .33;
      const tall = .82 + random() * 1.95,
        spread = tall * (.20 + .12 * random());
      const shade = dark.clone().lerp(pale, .35 + .28 * random());
      for (let tier = 0; tier < 3; tier++) {
        const tip = point(x, h + tall * (.62 + .19 * tier), z, shade);
        const ring = [];
        for (let side = 0; side < 5; side++) {
          const angle = side * 2 * Math.PI / 5 + a + tier;
          const extent = spread * (1 - .28 * tier) * (.82 + .26 * random());
          ring.push(point(x + extent * Math.cos(angle), h + tall * tier * .22, z + extent * Math.sin(angle), shade));
        }
        for (let side = 0; side < 5; side++) indices.push(tip, ring[(side + 1) % 5], ring[side]);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return new T.Mesh(geometry, new T.MeshBasicMaterial({
    vertexColors: true,
    side: T.DoubleSide
  }));
}

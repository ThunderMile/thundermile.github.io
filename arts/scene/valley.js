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
      stone=mix(stone,texture2D(map,vMapUv).rgb,.27);
      float grey=dot(stone,vec3(.29,.53,.18));
      stone=mix(stone, grey*vec3(.94,1.,1.01),.4);
      float ledge=smoothstep(.18,.8,face.y)*smoothstep(.26,.79,mistNoise(p.xz*.6));
      float damp=(1.-smoothstep(3.,11.,abs(p.z+3.)))*smoothstep(-21.,-8.,p.x);
      diffuseColor.rgb*=mix(stone,stone*vec3(.56,.77,.46),ledge*.83)*mix(1.,.65,damp);
    `);
  };
  const positions = [], uvs = [],
    indices = [];
  const columns = 60,
    rows = 9;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
    const z = -42 + 84 * i / columns,
      t = j / rows;
    const crown = 8 + 21 * Math.exp(-.002 * z * z) + 2.0 * Math.sin(.33 * z);
    const x = -19.6 - 5.5 * t + 1.6 * Math.sin(z * .36) + .55 * Math.cos(z * .78 + t * 9) + .65 * Math.sin(j * 1.7);
    positions.push(x, -1.3 + crown * t, z);
    uvs.push(z*.17,t*crown*.15);
    if (j < rows && i < columns) {
      const a = j * (columns + 1) + i,
        b = a + columns + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(uvs,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const cliff = new T.Mesh(geometry, stone);
  cliff.castShadow = cliff.receiveShadow = true;
  return cliff;
}

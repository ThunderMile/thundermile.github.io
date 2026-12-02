import * as T from "./engine.js";

// Integrate only the air between the viewer and each surface. Width gives
// the optical path in world units, so looking along the valley is hazier
// than looking up through the same shallow layer.
export const mistGLSL = `
  uniform float sceneTime;
  uniform float mistDensity;
  float mistHash(vec2 node) {
    vec3 v = fract(node.xyx * vec3(.1031,.1030,.0973));
    v += dot(v,v.yzx+33.33);
    return fract((v.x+v.y)*v.z);
  }
  float mistNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    // Neighbouring cells must hash each shared integer corner identically.
    vec4 h = vec4(mistHash(i),mistHash(i+vec2(1.,0.)),mistHash(i+vec2(0.,1.)),mistHash(i+1.));
    return mix(mix(h.x,h.y,f.x), mix(h.z,h.w,f.x), f.y);
  }
  float plume(vec3 eye, vec3 ray, float reach, vec3 center, vec3 radii) {
    vec3 origin = (eye - center) / radii;
    vec3 direction = ray / radii;
    float width = inversesqrt(max(dot(direction,direction), .00001));
    float along = -dot(origin, direction) * width * width;
    vec3 nearest = origin + along * direction;
    float radial = dot(nearest, nearest);
    if (radial > 5.0 || along + 2.0*width < 0.0 || along - 2.0*width > reach) return 0.0;
    float span = smoothstep(-1.7,1.7,(reach-along)/width) - smoothstep(-1.7,1.7,-along/width);
    vec3 p = eye + ray * clamp(along,0.0,reach);
    vec2 wind = vec2(p.x*.42 + p.z*.14 - sceneTime*.24, p.y*.62 - sceneTime*.13 + p.z*.21);
    float billows = .61 + .52*mistNoise(wind*.56) + .24*mistNoise(1.43*wind + vec2(3.6,sceneTime*.06));
    return width * span * exp(-1.4*radial) * billows;
  }
  vec3 riverAir(vec3 rgb, vec3 surface) {
    if (mistDensity <= 0.0) return rgb;
    vec3 path = surface - cameraPosition;
    float reach = max(length(path),.001);
    vec3 ray = path / reach;
    // The original 40 x 40 clearing sits inside a continuous bank of vapor.
    // Spray rises at the foot of the falls and drifts along the channel.
    float vapor = .030 * plume(cameraPosition,ray,reach,vec3(.5,4.,0.),vec3(31.,8.,29.));
    vapor += .096 * plume(cameraPosition,ray,reach,vec3(-4.4,4.5,-3.7),vec3(8.,6.6,6.9));
    return mix(rgb, vec3(.55,.63,.64), 1.0-exp(-vapor*mistDensity));
  }`;

// Sample the same photographic cube as the reflections. Its distant trees
// look through the full mist layer, including when seen from the rowboat.
export function makeMistySky(sky, air) {
  const material = new T.ShaderMaterial({
    uniforms: {...air, woodland: {value: sky}},
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec3 skyRay;
      void main() {
        vec3 eyeRay = vec3(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.);
        skyRay = eyeRay * mat3(viewMatrix);
        gl_Position = vec4(position.xy,1.,1.);
      }`,
    fragmentShader: `varying vec3 skyRay;
      uniform samplerCube woodland;
      ${mistGLSL}
      void main() {
        vec3 ray = normalize(skyRay);
        vec3 forest = textureCube(woodland, ray * vec3(-1.,1.,1.)).rgb;
        gl_FragColor = vec4(riverAir(forest, cameraPosition + ray * 200.), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const dome = new T.Mesh(new T.PlaneGeometry(2,2), material);
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  return dome;
}

export function mistOnSolid(material, uniforms) {
  const prepare = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "/river-mist";
  material.onBeforeCompile = (shader, renderer) => {
    prepare(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = "varying vec3 mistSurface;\n" + shader.vertexShader.replace(
      "#include <project_vertex>", "#include <project_vertex>\nmistSurface = (modelMatrix * vec4(transformed,1.)).xyz;");
    shader.fragmentShader = "varying vec3 mistSurface;\n" + mistGLSL + "\n" + shader.fragmentShader.replace(
      "#include <tonemapping_fragment>", "gl_FragColor.rgb = riverAir(gl_FragColor.rgb, mistSurface);\n#include <tonemapping_fragment>");
  };
}

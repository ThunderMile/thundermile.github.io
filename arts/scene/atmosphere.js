// Approximate the density along the eye-to-surface ray through two soft mist
// volumes. Clipping the integral at the surface keeps foreground objects clear.
export const mistGLSL = `
  uniform float sceneTime;
  uniform float mistDensity;
  float mistNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec4 h = fract(sin(dot(i, vec2(41.7, 113.5)) + vec4(0., 41.7, 113.5, 155.2)) * 4375.3);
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
    float billows = .32 + .60*mistNoise(wind) + .28*mistNoise(2.08*wind + vec2(3.6,sceneTime*.08));
    return span * exp(-1.4*radial) * billows;
  }
  vec3 riverAir(vec3 rgb, vec3 surface) {
    if (mistDensity <= 0.0) return rgb;
    vec3 path = surface - cameraPosition;
    float reach = max(length(path),.001);
    vec3 ray = path / reach;
    float vapor = .95 * plume(cameraPosition,ray,reach,vec3(-5.5,1.45,-4.2),vec3(3.3,2.0,2.75));
    vapor += .44 * plume(cameraPosition,ray,reach,vec3(-1.7,1.0,-2.0),vec3(5.4,1.05,2.5));
    return mix(rgb, vec3(.57,.71,.73), 1.0-exp(-vapor*mistDensity));
  }`;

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

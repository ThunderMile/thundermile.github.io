import * as T from "./engine.js";
import { mistGLSL } from "./atmosphere.js";
export function makeRiver(flowMap, normal, uniforms, resolution) {
  const shader = {
    ...T.Water.WaterShader,
    fragmentShader: `
      uniform sampler2D tReflectionMap, tRefractionMap, tNormalMap0, tFlowMap;
      uniform vec2 boatXZ, boatHeading;
      varying vec4 vCoord;
      varying vec2 vUv;
      varying vec3 vToEye;
      ${mistGLSL}
      void main() {
        vec3 world = cameraPosition - vToEye;
        vec2 p = world.xz;
        float center = 5.0*sin(.2*p.x);
        vec2 tangent = normalize(vec2(1.,cos(.2*p.x)));
        vec2 across = vec2(-tangent.y,tangent.x);
        float bank = abs(p.y-center) - step(center,p.y)*1.85*exp(-.055*(p.x+6.)*(p.x+6.));
        vec2 uv = vec2(p.x, p.y-center);
        vec2 variation = texture2D(tFlowMap,vUv).rg - .5;
        vec2 n1 = texture2D(tNormalMap0,uv * vec2(.16,.20) - vec2(sceneTime*.09,0.) + .05*variation).rg - .5;
        vec2 n2 = texture2D(tNormalMap0,uv.yx * vec2(.34,.29) - vec2(.013,.105)*sceneTime).gr - .5;
        vec2 slope = tangent*(n1.x + .36*n2.x) + across*(n1.y + .36*n2.y);
        vec2 screen = vCoord.xy / vCoord.w;
        vec2 distortion = clamp(slope*.034,vec2(-.021),vec2(.021));
        vec3 reflection = texture2D(tReflectionMap,clamp(vec2(1.-screen.x,screen.y)+distortion,.003,.997)).rgb;
        vec3 bottom = texture2D(tRefractionMap,clamp(screen+distortion,.003,.997)).rgb;
        float deep = 1.0-smoothstep(1.0,4.9,bank);
        vec3 body = mix(bottom, vec3(.039,.091,.071), .23+.52*deep);
        vec3 n = normalize(vec3(slope.x*.65,1.,slope.y*.65));
        float facing = clamp(dot(normalize(vToEye),n),0.,1.);
        vec3 color = mix(body,reflection,.13+.57*pow(1.-facing,3.));
        float glint = pow(max(dot(n,normalize(normalize(vToEye)+normalize(vec3(-.3,.65,.7)))),0.),75.);
        color += vec3(.78,.68,.47)*.31*glint;

        vec2 impact = (p-vec2(-5.4,-4.2))*vec2(.89,1.13);
        float radius = length(impact);
        float grain = mistNoise(p*2.1-vec2(sceneTime*.68,0.));
        float ripples = pow(.5+.5*cos(8.5*radius-sceneTime*3.8+2.7*grain),5.);
        float foam = exp(-radius*.53) * (.28+.65*ripples) * (.45+.55*grain);
        vec2 heading=boatHeading;
        vec2 trail=p-boatXZ;
        float aft=-dot(trail,heading);
        float lateral=abs(dot(trail,vec2(-heading.y,heading.x)));
        float wing=lateral-.23*aft-.75;
        float wake=exp(-wing*wing*9.) * smoothstep(.1,1.8,aft) * exp(-max(aft-1.5,0.)*.26);
        float shore=exp(-18.*pow(bank-4.12-.13*grain,2.)) * smoothstep(.45,.85,grain);
        color=mix(color,vec3(.72,.84,.79),clamp(foam+.24*wake*(.4+grain)+.23*shore,0.,.85));
        gl_FragColor=vec4(riverAir(color,world),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  };
  const river = new T.Water(new T.PlaneGeometry(112, 24), {
    shader,
    flowMap,
    normalMap0: normal,
    normalMap1: normal,
    textureWidth: resolution,
    textureHeight: resolution
  });
  Object.assign(river.material.uniforms, uniforms, {
    boatXZ: {
      value: new T.Vector2()
    },
    boatHeading: {
      value: new T.Vector2(1, 0)
    }
  });
  river.material.transparent = false;
  river.rotation.x = -Math.PI / 2;
  river.position.y = .5;
  return river;
}
export function waterfallMaterial(video, uniforms) {
  const film = new T.VideoTexture(video);
  film.flipY = false;
  return new T.ShaderMaterial({
    uniforms: {
      ...uniforms,
      film: {
        value: film
      }
    },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    // Both edge columns of the modeled strip sample the middle of the video.
    // Interpolate their side across the mesh to feather its actual silhouette.
    vertexShader: `varying vec2 vUv; varying vec3 world; varying float across;
      void main(){vUv=uv; across=step(.47,uv.x); world=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);}`,
    fragmentShader: `
      varying vec2 vUv; varying vec3 world; varying float across; uniform sampler2D film;
      ${mistGLSL}
      void main(){
        vec3 sampleColor=texture2D(film,vUv).rgb;
        float luma=dot(sampleColor,vec3(.299,.587,.114));
        float edge=smoothstep(.095,.44,luma);
        float threads=mistNoise(vec2(vUv.x*160.+.7*sin(vUv.y*19.+sceneTime), vUv.y*15.-sceneTime*1.9));
        float foot=smoothstep(.32,1.9,world.y+.28*threads);
        float fringe=mistNoise(vec2(across*33.,world.y*.7+sceneTime*1.7));
        float margin=min(across,1.-across);
        float curtain=smoothstep(.045,.26,margin+.068*(fringe-.5));
        float alpha=edge*(.62+.36*threads)*foot*curtain;
        if(alpha<.018) discard;
        vec3 color=mix(vec3(.15,.31,.34),vec3(.85,.92,.91),smoothstep(.18,1.,luma)*(.78+.22*threads));
        gl_FragColor=vec4(riverAir(color,world),alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
}

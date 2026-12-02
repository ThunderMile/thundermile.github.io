import * as T from "./engine.js";
import { makeCat, makeGround, makeMist, makeRod, riverZ } from "./landscape.js";

const canvas = document.querySelector("#landscape");
const status = document.querySelector("#scene-status");
const player = document.querySelector("#player");
const cameraChoice = document.querySelector("#camera");
const mistInput = document.querySelector("#mist");
const motion = document.querySelector("#scene-motion");
const expand = document.querySelector("#expand");
const directory = new URL("./", import.meta.url).href;

async function openScene() {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(46, 1, 0.08, 250);
  const orbit = new T.OrbitControls(camera, canvas);
  orbit.minDistance = 1;
  orbit.maxDistance = 72;
  orbit.maxPolarAngle = Math.PI * 0.49;
  scene.add(new T.AmbientLight(0xffffff, 0.5));
  for (const [color, intensity, x, y, z] of [
    [0xfff0c0, 0.75, 1, 1, -0.4], [0xc0f0ff, 0.75, -1, 1, -0.4], [0xffc0ff, 0.25, 0, -1, 0.1]
  ]) {
    const light = new T.DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    scene.add(light);
  }

  const images = new T.TextureLoader().setPath(directory);
  const models = new T.GLTFLoader().setPath(directory);
  async function place(file, x, y, z, size, rotation = 0) {
    const { scene: model } = await models.loadAsync(file + ".glb");
    // Keep the original Blender node transforms under the scene placement.
    const group = new T.Group();
    group.add(model);
    group.position.set(x, y, z);
    group.scale.setScalar(size);
    group.rotation.y = rotation;
    scene.add(group);
    return group;
  }
  const [sky, grass, mistMap, flowMap, normal, boat, wheel, falls] = await Promise.all([
    new T.CubeTextureLoader().setPath(directory).loadAsync(["px", "nx", "py", "ny", "pz", "nz"].map(face => face + ".webp")),
    ...["grass.webp", "mist.webp", "flow.webp", "water-normal.webp"].map(name => images.loadAsync(name)),
    place("boat", -3, 0.4, 0, 3), place("waterwheel", -6, 8.1, 6, 1),
    place("waterfall", -10, -9.2, -3, 10, -Math.PI / 12),
    place("mountain", -18, -5, 0, 5), place("struct", -8.5, 4.5, 7.5, 1.45, Math.PI / 6),
    place("hut", 8, 1.2, -10, 0.3)
  ]);
  scene.background = sky;
  const base = new T.Mesh(new T.BoxGeometry(40, 0.2, 40), new T.MeshStandardMaterial({ color: "darkgreen", roughness: 0.9 }));
  base.position.y = -0.1;
  scene.add(base);
  scene.add(makeGround(grass), makeCat(), makeRod());
  const water = new T.Water(new T.PlaneGeometry(40, 20), {
    scale: 2, textureWidth: 512, textureHeight: 512, flowSpeed: 0.03, reflectivity: 0.2,
    flowMap, normalMap0: normal, normalMap1: normal
  });
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.5;
  scene.add(water);
  const mist = makeMist(mistMap, Number(mistInput.max));
  function setMist() { mist.object.geometry.setDrawRange(0, mistInput.valueAsNumber); }
  setMist();
  mistInput.addEventListener("input", setMist);
  scene.add(mist.object);

  const video = document.createElement("video");
  video.muted = video.loop = video.playsInline = true;
  video.preload = "auto";
  video.src = directory + "waterfall.mp4";
  const film = new T.VideoTexture(video);
  film.flipY = false;
  const spray = new T.ShaderMaterial({
    uniforms: { film: { value: film } }, transparent: true,
    vertexShader: `varying vec2 vUv; void main(){vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);}`,
    fragmentShader: `uniform sampler2D film; varying vec2 vUv; void main(){
      vec3 rgb = texture2D(film, vUv).rgb; if(dot(rgb, vec3(.299,.587,.114)) < .3) discard;
      gl_FragColor = vec4(rgb, 1.); }`
  });
  falls.scale.y *= 1.31;
  falls.traverse(child => { if (child.isMesh) { child.material.dispose(); child.material = spray; } });

  let playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  let inView = true;
  let elapsed = 0;
  let previous = null;
  let frame = 0;
  let contextLost = false;
  function requestDraw() {
    if (!frame && !contextLost && inView && !document.hidden) frame = requestAnimationFrame(draw);
  }
  const boatOffset = new T.Vector3();
  function resetView() {
    orbit.enabled = cameraChoice.value !== "boat";
    if (cameraChoice.value === "wheel") {
      orbit.target.set(-7, 6, 6);
      camera.position.set(5, 11, 17);
    } else {
      orbit.target.set(-4, 4.4, 0.5);
      camera.position.set(20, 9.3, 14.5);
    }
    orbit.update();
    requestDraw();
  }
  function draw(now) {
    frame = 0;
    const delta = previous === null || !playing ? 0 : Math.min((now - previous) / 1000, 0.1);
    previous = now;
    elapsed += delta;
    const x = (15 + elapsed * 3) % 36 - 18;
    boat.position.set(x, 0.4, riverZ(x));
    boat.rotation.y = Math.PI / 2 - Math.atan2(riverZ(x + 0.1) - riverZ(x), 0.1);
    wheel.rotation.set(-Math.PI / 30, Math.PI / 5.3, 0);
    wheel.rotateX(-0.5 * elapsed);
    mist.step(elapsed);
    water.flowDelta = delta;
    if (cameraChoice.value === "boat") {
      boatOffset.set(0, 1.8, -0.8).applyQuaternion(boat.quaternion);
      camera.position.copy(boat.position).add(boatOffset);
      boatOffset.set(0, 1.6, 7).applyQuaternion(boat.quaternion);
      camera.lookAt(boatOffset.add(boat.position));
    } else {
      orbit.update();
    }
    renderer.render(scene, camera);
    if (playing) requestDraw();
  }
  function syncPlayback() {
    cancelAnimationFrame(frame);
    frame = 0;
    previous = null;
    motion.textContent = playing ? "Pause" : "Play";
    if (document.hidden || !inView || contextLost) { video.pause(); return; }
    if (playing) video.play().catch(error => {
      if (error.name === "NotAllowedError") { playing = false; syncPlayback(); }
    });
    else video.pause();
    requestDraw();
  }
  motion.addEventListener("click", () => { playing = !playing; syncPlayback(); });
  orbit.addEventListener("change", requestDraw);
  mistInput.addEventListener("input", requestDraw);
  video.addEventListener("loadeddata", requestDraw);
  cameraChoice.addEventListener("change", resetView);
  document.querySelector("#reset").addEventListener("click", () => { cameraChoice.value = "river"; resetView(); });
  canvas.addEventListener("keydown", event => {
    if (!orbit.enabled) return;
    const keys = ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "+", "=", "-"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const offset = camera.position.clone().sub(orbit.target);
    if (["+", "=", "-"].includes(event.key)) {
      offset.setLength(T.MathUtils.clamp(offset.length() * (event.key === "-" ? 1.15 : 1 / 1.15), 1, 72));
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      offset.y = T.MathUtils.clamp(offset.y + (event.key === "ArrowUp" ? 1 : -1), 0.2, 65);
    } else {
      offset.applyAxisAngle(new T.Vector3(0, 1, 0), event.key === "ArrowRight" ? 0.1 : -0.1);
    }
    camera.position.copy(orbit.target).add(offset);
    orbit.update();
  });
  if (document.fullscreenEnabled) {
    expand.hidden = false;
    expand.addEventListener("click", () => {
      const change = document.fullscreenElement ? document.exitFullscreen() : player.requestFullscreen();
      change.catch(() => canvas.focus());
    });
    document.addEventListener("fullscreenchange", () => {
      expand.textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
    });
  }
  function resize() {
    const { width, height } = canvas.getBoundingClientRect();
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    requestDraw();
  }
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; syncPlayback(); }).observe(player);
  document.addEventListener("visibilitychange", syncPlayback);
  video.addEventListener("error", () => { status.hidden = false; status.textContent = "The waterfall video could not be played."; });
  canvas.addEventListener("webglcontextlost", () => {
    contextLost = true;
    syncPlayback();
    player.querySelector(".scene-controls").hidden = true;
    status.hidden = false;
    status.textContent = "The 3D view was interrupted. Reload to reopen the scene.";
  });
  resetView();
  resize();
  syncPlayback();
  player.querySelector(".scene-controls").hidden = false;
  status.hidden = true;
}

openScene().catch(error => {
  console.error("Could not open the river landscape", error);
  status.textContent = "The scene needs WebGL 2 and its media files. Try reloading in a browser with graphics acceleration.";
});

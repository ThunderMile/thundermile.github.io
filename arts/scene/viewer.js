import * as T from "./engine.js";
import { makeCat, makeGround, makeRiverbank, makeRod, riverZ } from "./landscape.js";
import { makeMistySky, mistOnSolid } from "./atmosphere.js";
import { makeMeadow } from "./meadow.js";
import { makeRiver, waterfallMaterial } from "./water.js";
import { extendCliff } from "./valley.js";
import { makeCameraBounds } from "./camera-bounds.js";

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
  renderer.shadowMap.enabled = true;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(46, 1, 0.08, 250);
  const orbit = new T.OrbitControls(camera, canvas);
  orbit.minDistance = 1;
  orbit.maxDistance = 48;
  orbit.maxPolarAngle = Math.PI * 0.49;
  const narrowScreen = matchMedia("(max-width: 700px)").matches;
  scene.add(new T.AmbientLight(0xe3eaf0, .63));
  const sun = new T.DirectionalLight(0xffedcc, 1.9);
  sun.position.set(-3,24,21);
  sun.castShadow = true;
  const shadowSize = narrowScreen ? 512 : 1024;
  sun.shadow.mapSize.set(shadowSize,shadowSize);
  Object.assign(sun.shadow.camera,{left:-24,right:24,top:24,bottom:-24,near:.5,far:76});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = .045;
  sun.shadow.bias = -.00035;
  scene.add(sun);
  const skyLight = new T.DirectionalLight(0xc2d4df,.66);
  skyLight.position.set(-6,9,-7);
  scene.add(skyLight);
  const air = {sceneTime:{value:0},mistDensity:{value:0}};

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
  const [sky, grass, flowMap, normal, boat, wheel, falls, mountain] = await Promise.all([
    new T.CubeTextureLoader().setPath(directory).loadAsync(["px", "nx", "py", "ny", "pz", "nz"].map(face => face + ".webp")),
    ...["grass.webp", "flow.webp", "water-normal.webp"].map(name => images.loadAsync(name)),
    place("boat", -3, 0.4, 0, 3), place("waterwheel", -6, 6.25, 1.5, 1),
    place("waterfall", -10, -9.2, -3, 10, -Math.PI / 12),
    place("mountain", -18, -5, 0, 5), place("struct", -8.5, 2.65, 3, 1.45, Math.PI / 6),
    place("hut", 8, 1.44, -10, 0.3)
  ]);
  scene.environment = sky;
  scene.environmentIntensity = .65;
  let rock;
  mountain.traverse(node => { if (node.isMesh) rock = node.material.map; });
  const meadow = makeMeadow(narrowScreen);
  scene.add(makeGround(grass,rock), makeRiverbank(rock), meadow, makeCat(), makeRod());
  const materials = new Set();
  scene.traverse(object => {
    if (!object.isMesh) return;
    object.castShadow = object.parent !== meadow;
    object.receiveShadow = true;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    for (const mat of mats) materials.add(mat);
  });
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  for (const material of materials) {
    for (const map of [material.map, material.normalMap, material.roughnessMap]) {
      if (map) map.anisotropy = anisotropy;
    }
    mistOnSolid(material,air);
  }
  const cliff = extendCliff(mountain);
  scene.add(cliff, makeMistySky(sky,air));
  const bounds = makeCameraBounds([mountain,cliff]);
  const water = makeRiver(flowMap,normal,air,narrowScreen ? 256 : 512);
  scene.add(water);
  function setMist() { air.mistDensity.value = mistInput.valueAsNumber/100; }
  setMist();
  mistInput.addEventListener("input", setMist);

  const video = document.createElement("video");
  video.muted = video.loop = video.playsInline = true;
  video.preload = "auto";
  video.src = directory + "waterfall.mp4";
  const spray = waterfallMaterial(video,air);
  falls.scale.y *= 1.31;
  falls.traverse(child => {
    if (!child.isMesh) return;
    child.material.dispose();
    child.material = spray;
    child.castShadow = false;
    child.renderOrder = 2;
  });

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
      orbit.target.set(-6.5, 5.4, 2.0);
      camera.position.set(11.8, 10.0, -4.0);
    } else {
      orbit.target.set(-1.8, 4.0, -1.8);
      camera.position.set(19.2, 9.7, 15.0);
    }
    orbit.update();
    requestDraw();
  }
  function draw(now) {
    frame = 0;
    const delta = previous === null || !playing ? 0 : Math.min((now - previous) / 1000, 0.1);
    previous = now;
    elapsed += delta;
    // Follow the bend on a continuous loop so the ride can turn at either end.
    // Turn in the plunge pool, before the river runs under the cliff mesh.
    const phase = elapsed*.19-.75, x = 5+11.5*Math.sin(phase);
    const dx = 11.5*Math.cos(phase), dz = dx*Math.cos(.2*x)-1.3*Math.sin(phase);
    boat.position.set(x, 0.43 + .035*Math.sin(elapsed*2.1), riverZ(x)+1.3*Math.cos(phase));
    boat.rotation.y = Math.atan2(dx,dz);
    wheel.rotation.set(-Math.PI / 30, Math.PI / 5.3, 0);
    wheel.rotateX(-0.5 * elapsed);
    air.sceneTime.value = elapsed;
    water.material.uniforms.boatXZ.value.set(x,boat.position.z);
    water.material.uniforms.boatHeading.value.set(dx,dz).normalize();
    water.flowDelta = delta;
    if (cameraChoice.value === "boat") {
      boatOffset.set(0, 1.8, -0.8).applyQuaternion(boat.quaternion);
      camera.position.copy(boat.position).add(boatOffset);
      bounds.containEye(camera.position);
      boatOffset.set(0, 1.6, 7).applyQuaternion(boat.quaternion);
      camera.lookAt(boatOffset.add(boat.position));
    } else {
      orbit.update();
      bounds.containOrbit(camera,orbit.target);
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
      offset.setLength(T.MathUtils.clamp(offset.length() * (event.key === "-" ? 1.15 : 1 / 1.15), orbit.minDistance, orbit.maxDistance));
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
    camera.fov = T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(23))*Math.min(1.47,Math.max(1,1.78/camera.aspect))));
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

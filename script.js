import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/* ------------------------------------------------------------------ *
 *  CONFIG — one entry per exhibit. Positions are world-space spots   *
 *  along a single hallway (increasing X). Add a 4th entry + section  *
 *  in index.html/CSS if you add a 4th model later.                   *
 * ------------------------------------------------------------------ */
const EXHIBITS = [
  {
    name: 'bust',
    url: 'models/marble_bust_01_4k.gltf',
    position: new THREE.Vector3(0, 0, 0),
    scale: 1,
    // camera sits in front of + slightly above the piece, looking at it
    camPos: new THREE.Vector3(0, 1.5, 4.2),
    lookAt: new THREE.Vector3(0, 1.1, 0),
  },
  {
    name: 'cat',
    url: 'models/concrete_cat_statue_4k.gltf',
    position: new THREE.Vector3(9, 0, -0.5),
    scale: 1,
    camPos: new THREE.Vector3(9, 1.3, 3.8),
    lookAt: new THREE.Vector3(9, 0.9, -0.5),
  },
  {
    name: 'bull',
    url: 'models/bull_head_4k.gltf',
    position: new THREE.Vector3(18, 0.2, 0),
    scale: 1,
    camPos: new THREE.Vector3(18, 1.6, 4.2),
    lookAt: new THREE.Vector3(18, 1.2, 0),
  },
];

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ *
 *  SCENE / CAMERA / RENDERER                                         *
 * ------------------------------------------------------------------ */
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x0b0b0c, 10, 26);

const camera = new THREE.PerspectiveCamera(
  40,
  window.innerWidth / window.innerHeight,
  0.1,
  100
);
camera.position.copy(EXHIBITS[0].camPos);
camera.lookAt(EXHIBITS[0].lookAt);

/* ------------------------------------------------------------------ *
 *  LIGHTING — dim gallery ambient + one spotlight per pedestal        *
 * ------------------------------------------------------------------ */
scene.add(new THREE.AmbientLight(0x404050, 0.6));

const keyLight = new THREE.DirectionalLight(0xfff2e0, 0.8);
keyLight.position.set(-4, 8, 6);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
scene.add(keyLight);

const spotlights = EXHIBITS.map((exhibit) => {
  const spot = new THREE.SpotLight(0xfff1d6, 0, 12, Math.PI / 6, 0.4, 1.5);
  spot.position.set(exhibit.position.x, 5, exhibit.position.z + 1.5);
  spot.target.position.copy(exhibit.position);
  spot.castShadow = true;
  scene.add(spot, spot.target);
  return spot;
});

// simple stone-grey pedestals so each piece reads as "on display"
EXHIBITS.forEach((exhibit) => {
  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.65, 0.9, 24),
    new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.85, metalness: 0.05 })
  );
  pedestal.position.set(exhibit.position.x, -0.45, exhibit.position.z);
  pedestal.receiveShadow = true;
  pedestal.castShadow = true;
  scene.add(pedestal);
});

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 12),
  new THREE.MeshStandardMaterial({ color: 0x0f0f12, roughness: 1 })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.9;
floor.position.x = 9;
floor.receiveShadow = true;
scene.add(floor);

/* ------------------------------------------------------------------ *
 *  MODEL LOADING                                                     *
 * ------------------------------------------------------------------ */
const loaderEl = document.getElementById('loader');
const loaderFill = document.getElementById('loaderFill');
const loadingManager = new THREE.LoadingManager();
loadingManager.onProgress = (_url, loaded, total) => {
  loaderFill.style.width = `${Math.round((loaded / total) * 100)}%`;
};
loadingManager.onLoad = () => {
  loaderEl.classList.add('hidden');
};

const gltfLoader = new GLTFLoader(loadingManager);
const exhibitGroups = []; // { root, exhibit }

EXHIBITS.forEach((exhibit) => {
  const group = new THREE.Group();
  group.position.copy(exhibit.position);
  group.scale.setScalar(0.001); // start hidden/tiny, animated in on scroll
  scene.add(group);
  exhibitGroups.push({ group, exhibit });

  gltfLoader.load(
    exhibit.url,
    (gltf) => {
      const model = gltf.scene;
      model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.material) {
            child.material.transparent = true; // needed for fade-in opacity
          }
        }
      });

      // normalize each model to a consistent height so scale reads evenly
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      box.getSize(size);
      const targetHeight = 1.7;
      const scaleFactor = targetHeight / Math.max(size.y, 0.001);
      model.scale.setScalar(scaleFactor * exhibit.scale);

      // recenter horizontally, sit on pedestal top (y = 0 local)
      const centered = new THREE.Box3().setFromObject(model);
      const center = new THREE.Vector3();
      centered.getCenter(center);
      model.position.x -= center.x;
      model.position.z -= center.z;
      model.position.y -= centered.min.y;

      group.add(model);
    },
    undefined,
    (error) => {
      console.error(`Failed to load ${exhibit.url}:`, error);
    }
  );
});

/* ------------------------------------------------------------------ *
 *  SCROLL → CAMERA MAPPING                                           *
 * ------------------------------------------------------------------ */
const railFill = document.getElementById('railFill');
const railMarks = document.querySelectorAll('.rail-mark');

let scrollProgress = 0; // continuous 0..(EXHIBITS.length - 1)
let targetProgress = 0;

function getScrollProgress() {
  const scrollable = document.body.scrollHeight - window.innerHeight;
  const t = scrollable > 0 ? window.scrollY / scrollable : 0;
  return THREE.MathUtils.clamp(t, 0, 1) * (EXHIBITS.length - 1);
}

function onScroll() {
  targetProgress = getScrollProgress();

  const pct = (targetProgress / (EXHIBITS.length - 1)) * 100;
  railFill.style.height = `${pct}%`;

  const activeIndex = Math.round(targetProgress);
  railMarks.forEach((mark) => {
    mark.classList.toggle('active', Number(mark.dataset.index) === activeIndex);
  });
}
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

const tmpCamPos = new THREE.Vector3();
const tmpLookAt = new THREE.Vector3();

function updateCameraFromProgress(p) {
  const i = Math.floor(p);
  const nextI = Math.min(i + 1, EXHIBITS.length - 1);
  const frac = smoothstep(p - i);

  tmpCamPos.lerpVectors(EXHIBITS[i].camPos, EXHIBITS[nextI].camPos, frac);
  tmpLookAt.lerpVectors(EXHIBITS[i].lookAt, EXHIBITS[nextI].lookAt, frac);

  camera.position.copy(tmpCamPos);
  camera.lookAt(tmpLookAt);
}

function updateExhibitReveals(p) {
  exhibitGroups.forEach(({ group }, index) => {
    const distance = Math.abs(p - index);
    const visibility = THREE.MathUtils.clamp(1 - distance, 0, 1);
    const eased = smoothstep(visibility);

    const scale = THREE.MathUtils.lerp(0.4, 1, eased);
    group.scale.setScalar(Math.max(scale, 0.001));

    group.traverse((child) => {
      if (child.isMesh && child.material) {
        child.material.opacity = THREE.MathUtils.lerp(0.05, 1, eased);
      }
    });

    spotlights[index].intensity = THREE.MathUtils.lerp(0, 45, eased);
  });
}

/* ------------------------------------------------------------------ *
 *  RESIZE                                                            *
 * ------------------------------------------------------------------ */
function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', onResize);

/* ------------------------------------------------------------------ *
 *  RENDER LOOP                                                       *
 * ------------------------------------------------------------------ */
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();

  // damped follow so camera motion feels smooth even on fast scroll/trackpad
  scrollProgress = THREE.MathUtils.damp(scrollProgress, targetProgress, 6, delta);

  updateCameraFromProgress(scrollProgress);
  updateExhibitReveals(scrollProgress);

  if (!prefersReducedMotion) {
    exhibitGroups.forEach(({ group }) => {
      group.rotation.y += delta * 0.12;
    });
  }

  renderer.render(scene, camera);
}
animate();
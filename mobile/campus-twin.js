/* CampusPulse OS — Custom Architectural 3D Digital Twin of Rathinam Technical Campus */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const ZONE_CONFIGS = {
  'cse-ai-lab': {
    pos: [-6.0, 0, -6.5],
    focus: [-5.5, 2.5, -5.8],
    camOffset: [-3.5, 8.5, 13.5],
    labelY: 7.4,
    footprintRadius: 6.8,
  },
  'networking-lab': {
    pos: [5.8, 0, -8.8],
    focus: [5.8, 2.6, -8.6],
    camOffset: [2.5, 8.2, 13.5],
    labelY: 7.2,
    footprintRadius: 5.8,
  },
  'ece-embedded-lab': {
    pos: [16.5, 0, -1.5],
    focus: [16.5, 2.5, -1.5],
    camOffset: [-12.0, 8.2, 10.5],
    labelY: 7.0,
    footprintRadius: 6.4,
  },
  'main-auditorium': {
    pos: [-13.8, 0, 5.2],
    focus: [-13.5, 2.4, 5.2],
    camOffset: [10.5, 8.2, 11.5],
    labelY: 6.8,
    footprintRadius: 6.2,
  },
  'library-server-room': {
    pos: [-13.0, 0, -14.5],
    focus: [-13.0, 2.5, -14.5],
    camOffset: [7.5, 8.5, 12.5],
    labelY: 7.0,
    footprintRadius: 6.0,
  },
  'rathinam-innovation-hub': {
    pos: [14.8, 0, 9.5],
    focus: [14.8, 2.2, 9.5],
    camOffset: [-10.5, 7.8, 11.2],
    labelY: 6.6,
    footprintRadius: 5.8,
  },
};

const ASSET_PINS = {
  'QR-CSE-AI-12': { zoneId: 'cse-ai-lab', pos: [-8.2, 5.9, -4.6] },
  'QR-CSE-AI-08': { zoneId: 'cse-ai-lab', pos: [-2.8, 5.9, -6.6] },
  'QR-NET-RACK-B': { zoneId: 'networking-lab', pos: [5.8, 5.8, -7.8] },
  'QR-ECE-EMB-04': { zoneId: 'ece-embedded-lab', pos: [15.0, 5.5, -1.5] },
  'QR-AUD-AV-01': { zoneId: 'main-auditorium', pos: [-12.2, 5.4, 5.2] },
  'QR-LIB-SRV-01': { zoneId: 'library-server-room', pos: [-13.0, 5.6, -13.2] },
};

const HEALTH_PALETTE = {
  Green: { hex: 0x10b981, css: '#059669', darkCss: '#34d399' },
  Amber: { hex: 0xf59e0b, css: '#d97706', darkCss: '#fbbf24' },
  Red: { hex: 0xf43f5e, css: '#e11d48', darkCss: '#fb7185' },
};

const ASSET_PALETTE = {
  nominal: 0x06b6d4,
  fault: 0xf59e0b,
  breached: 0xf43f5e,
};

// ============================================================
// PROCEDURAL ARCHITECTURAL CANVAS TEXTURES
// ============================================================

function createSportsCourtTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Left half: Warm terracotta court (Image 1)
  ctx.fillStyle = '#cf6b42';
  ctx.fillRect(0, 0, 540, 512);

  // Subtle clay court texture speckles
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let i = 0; i < 650; i++) {
    ctx.fillRect((i * 73) % 540, (i * 137) % 512, 3, 2);
  }

  // Volleyball/Tennis outer lines
  ctx.strokeStyle = 'rgba(255,255,255,0.88)';
  ctx.lineWidth = 5;
  ctx.strokeRect(42, 48, 456, 416);
  ctx.beginPath();
  ctx.moveTo(270, 48);
  ctx.lineTo(270, 464);
  ctx.moveTo(156, 48);
  ctx.lineTo(156, 464);
  ctx.moveTo(384, 48);
  ctx.lineTo(384, 464);
  ctx.moveTo(42, 152);
  ctx.lineTo(498, 152);
  ctx.moveTo(42, 360);
  ctx.lineTo(498, 360);
  ctx.stroke();

  // Right half: Cream/sandstone apron + Sage-green basketball court (Image 1)
  ctx.fillStyle = '#e7dec5';
  ctx.fillRect(540, 0, 484, 512);

  ctx.fillStyle = '#5e827d';
  ctx.fillRect(584, 52, 396, 408);

  // Basketball court markings
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 5;
  ctx.strokeRect(584, 52, 396, 408);

  // Center line & circle
  ctx.beginPath();
  ctx.moveTo(782, 52);
  ctx.lineTo(782, 460);
  ctx.stroke();

  ctx.fillStyle = '#d9cfb2';
  ctx.beginPath();
  ctx.arc(782, 256, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Left & Right painted keys + 3-pt arcs
  ctx.fillStyle = '#e5dcc2';
  ctx.fillRect(584, 196, 86, 120);
  ctx.strokeRect(584, 196, 86, 120);
  ctx.beginPath();
  ctx.arc(624, 256, 118, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();

  ctx.fillRect(894, 196, 86, 120);
  ctx.strokeRect(894, 196, 86, 120);
  ctx.beginPath();
  ctx.arc(940, 256, 118, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createFacadeBayTexture({ wall = '#d9cbb8', frame = '#c0ae97', glass = '#1e3a4c', cols = 8, rows = 3, nightGlow = false }) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');

  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, 512, 256);

  const padX = 16;
  const padY = 18;
  const cellW = (512 - padX * 2) / cols;
  const cellH = (256 - padY * 2) / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = padX + col * cellW;
      const y = padY + r * cellH;
      // Recessed pilaster frame
      ctx.fillStyle = frame;
      ctx.fillRect(x + 4, y + 4, cellW - 8, cellH - 10);

      // Deeply recessed glass pane
      ctx.fillStyle = nightGlow && (r + col) % 3 !== 0 ? '#38bdf8' : glass;
      ctx.fillRect(x + 9, y + 9, cellW - 18, cellH - 20);

      // Subtle glass mullion & highlight
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(x + 11, y + 11, (cellW - 22) * 0.35, cellH - 24);
      ctx.fillStyle = 'rgba(15,23,42,0.45)';
      ctx.fillRect(x + cellW * 0.5 - 1, y + 9, 2, cellH - 20);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createCurvedGlassTexture(isDark = false) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  if (isDark) {
    grad.addColorStop(0, '#0c3b52');
    grad.addColorStop(0.5, '#0f5e78');
    grad.addColorStop(1, '#082f49');
  } else {
    grad.addColorStop(0, '#1c637a');
    grad.addColorStop(0.45, '#3b95ad');
    grad.addColorStop(0.75, '#195066');
    grad.addColorStop(1, '#2f7c94');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle sky reflection bands (matching Image 1 curved teal glass reflections)
  ctx.fillStyle = 'rgba(186, 230, 253, 0.22)';
  ctx.beginPath();
  ctx.moveTo(0, 20);
  ctx.lineTo(512, 70);
  ctx.lineTo(512, 128);
  ctx.lineTo(0, 66);
  ctx.closePath();
  ctx.fill();

  // Silver curtain-wall mullions
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 10; i++) {
    const x = (i / 10) * 512;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let j = 1; j < 4; j++) {
    const y = (j / 4) * 256;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Open outward-tilted blue vent panes (signature detail in Image 1!)
  for (let i = 1; i < 9; i += 2) {
    const x = (i / 10) * 512 + 5;
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(x, 140, 38, 34);
    ctx.fillStyle = 'rgba(147, 197, 253, 0.45)';
    ctx.fillRect(x + 2, 142, 34, 10);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createRathinamSignTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#141418';
  ctx.fillRect(0, 0, 512, 128);

  ctx.fillStyle = '#ef4444';
  ctx.fillRect(24, 24, 10, 80);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 42px Inter, system-ui, sans-serif';
  ctx.fillText('RATHINAM', 48, 66);

  ctx.fillStyle = '#38bdf8';
  ctx.font = '700 20px JetBrains Mono, monospace';
  ctx.fillText('CSE AI & ML RESEARCH WING', 48, 98);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStripedCurbTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#f8fafc' : '#1e293b';
    ctx.fillRect(i * 16, 0, 16, 32);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(8, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createZoneLabelSprite(title, subtitle, accentCss, isDark) {
  const c = document.createElement('canvas');
  c.width = 600;
  c.height = 144;
  const ctx = c.getContext('2d');

  ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.96)';
  ctx.strokeStyle = accentCss;
  ctx.lineWidth = 6;

  const x = 10, y = 10, w = 580, h = 124, r = 26;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
  ctx.font = title.length > 18 ? '800 28px Inter, system-ui, sans-serif' : '800 32px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 300, 58);

  ctx.fillStyle = accentCss;
  ctx.font = '700 22px JetBrains Mono, monospace';
  ctx.fillText(subtitle, 300, 102);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(5.8, 1.39, 1);
  return sprite;
}

function createSkyDomeShader() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x2563eb) },
      horizonColor: { value: new THREE.Color(0xbae6fd) },
      bottomColor: { value: new THREE.Color(0xdbeafe) },
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition).y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.55))
          : mix(horizonColor, bottomColor, clamp(-h * 3.0, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

// ============================================================
// MAIN ARCHITECTURAL 3D CAMPUS DIGITAL TWIN CLASS
// ============================================================

class CampusDigitalTwin {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.isDark = false;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;
    this.active = false;
    this.disposed = false;
    this.rafId = null;

    this.zonesData = [];
    this.assetsData = [];
    this.zoneObjects = new Map();
    this.assetObjects = new Map();
    this.interactiveMeshes = [];
    this.pulseRings = [];
    this.hoveredZoneId = null;
    this.hoveredAssetCode = null;
    this.selectedZoneId = null;
    this.tourActive = false;
    this.tourTimer = null;
    this.tourIndex = 0;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pointerDownPos = { x: 0, y: 0 };
    this.tween = null;

    this.initScene();
  }

  initScene() {
    const width = Math.max(1, this.container.clientWidth || 640);
    const height = Math.max(1, this.container.clientHeight || 420);
    const isCompact = width < 768;
    const lowEnd = (navigator.hardwareConcurrency || 8) <= 4;

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: !lowEnd,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch (err) {
      this.callbacks.onWebGLError?.(err);
      return;
    }

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCompact ? 1.5 : 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !lowEnd && !this.reducedMotion;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(isCompact ? 50 : 42, width / height, 0.2, 220);
    this.setDefaultCameraPosition(isCompact);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.reducedMotion;
    this.controls.dampingFactor = 0.065;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06;
    this.controls.minPolarAngle = 0.18;
    this.controls.minDistance = 9;
    this.controls.maxDistance = 54;
    this.controls.target.set(0.5, 1.8, -1.2);
    this.controls.update();

    this.buildSkyAndLights();
    this.buildCampusTerrainAndCourts();
    this.buildRathinamArchitecture();
    this.buildTropicalLandscape();
    this.buildAssetBeacons();
    this.applyTheme(this.isDark);

    this.bindEvents();
    this.active = true;
    this.animate();
  }

  setDefaultCameraPosition(isCompact) {
    // Iconic elevated 3/4 aerial perspective framing court, curved wing, and right blocks cleanly
    if (isCompact) {
      this.camera.position.set(-2.5, 21.0, 32.5);
    } else {
      this.camera.position.set(-2.5, 16.8, 28.2);
    }
  }

  buildSkyAndLights() {
    this.skyMat = createSkyDomeShader();
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(110, 32, 20), this.skyMat);
    this.scene.add(skyDome);

    this.hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x78716c, 0.95);
    this.scene.add(this.hemiLight);

    // Warm crisp directional sunlight casting architectural shadows across the courtyard
    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.85);
    this.sunLight.position.set(22, 32, 18);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 90;
    const d = 30;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);

    // Cool sky fill rim light
    this.fillLight = new THREE.DirectionalLight(0x7dd3fc, 0.55);
    this.fillLight.position.set(-20, 12, -16);
    this.scene.add(this.fillLight);
  }

  buildCampusTerrainAndCourts() {
    // Lush tropical lawn ground base
    this.terrainMat = new THREE.MeshStandardMaterial({ color: 0x3b6e4c, roughness: 0.92, metalness: 0.02 });
    const terrain = new THREE.Mesh(new THREE.BoxGeometry(62, 1.0, 48), this.terrainMat);
    terrain.position.set(0.5, -0.5, -1.5);
    terrain.receiveShadow = true;
    this.scene.add(terrain);

    // Paved Campus Courtyard & Asphalt Roads (Image 2 layout)
    this.roadMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 });
    const mainRoad = new THREE.Mesh(new THREE.BoxGeometry(50, 0.06, 4.2), this.roadMat);
    mainRoad.position.set(0.5, 0.03, 7.6);
    mainRoad.receiveShadow = true;
    this.scene.add(mainRoad);

    const sideRoadL = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.06, 26), this.roadMat);
    sideRoadL.position.set(-9.0, 0.03, -2.5);
    sideRoadL.receiveShadow = true;
    this.scene.add(sideRoadL);

    const sideRoadR = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.06, 24), this.roadMat);
    sideRoadR.position.set(11.4, 0.03, 0.5);
    sideRoadR.receiveShadow = true;
    this.scene.add(sideRoadR);

    // Concrete plaza pad under the central sports courts
    const plaza = new THREE.Mesh(
      new THREE.BoxGeometry(17.6, 0.1, 9.8),
      new THREE.MeshStandardMaterial({ color: 0xd6d3c9, roughness: 0.85 })
    );
    plaza.position.set(1.8, 0.05, 1.2);
    plaza.receiveShadow = true;
    this.scene.add(plaza);

    // Signature Terracotta + Sage-Green Sports Courts (Image 1 centerpiece!)
    const courtTex = createSportsCourtTexture();
    const courtMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(16.4, 8.4),
      new THREE.MeshStandardMaterial({ map: courtTex, roughness: 0.72, metalness: 0.04 })
    );
    courtMesh.rotation.x = -Math.PI / 2;
    courtMesh.position.set(1.8, 0.11, 1.2);
    courtMesh.receiveShadow = true;
    this.scene.add(courtMesh);

    // Black & white striped front curb (Image 1 bottom-left)
    const curbTex = createStripedCurbTexture();
    const curb = new THREE.Mesh(
      new THREE.BoxGeometry(17.8, 0.18, 0.35),
      new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.7 })
    );
    curb.position.set(1.8, 0.12, 5.75);
    curb.castShadow = true;
    this.scene.add(curb);

    // Volleyball/Tennis net + white posts on terracotta court
    const postMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.4, roughness: 0.4 });
    const post1 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 8), postMat);
    post1.position.set(-2.2, 0.65, -2.0);
    const post2 = post1.clone();
    post2.position.set(-2.2, 0.65, 4.4);
    const net = new THREE.Mesh(
      new THREE.PlaneGeometry(0.04, 6.4),
      new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.68, side: THREE.DoubleSide })
    );
    net.rotation.y = Math.PI / 2;
    net.scale.set(1, 0.55, 1);
    net.position.set(-2.2, 0.85, 1.2);
    // Use thin box for visible crisp white net mesh
    const netPlane = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.48, 6.4),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.75 })
    );
    netPlane.position.set(-2.2, 0.92, 1.2);
    this.scene.add(post1, post2, netPlane);

    // Coral-Red Cantilevered Basketball Hoop Stanchions (Image 1 right!)
    const hoopMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35, metalness: 0.45 });
    const boardMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.88, roughness: 0.2 });
    for (const [hx, dir] of [[3.2, 1], [9.6, -1]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.85, 10), hoopMat);
      pole.position.set(hx, 1.0, 1.2);
      pole.castShadow = true;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.09, 0.09), hoopMat);
      arm.position.set(hx + dir * 0.32, 1.88, 1.2);
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.65, 0.95), boardMat);
      board.position.set(hx + dir * 0.66, 1.88, 1.2);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 8, 16), hoopMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(hx + dir * 0.82, 1.66, 1.2);
      this.scene.add(pole, arm, board, rim);
    }

    // Perimeter railing separating court and curved glass walkway
    const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6, roughness: 0.4 });
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(16.8, 0.06, 0.06), railMat);
    topBar.position.set(1.8, 0.78, -3.15);
    this.scene.add(topBar);
    for (let rx = -6.4; rx <= 10.0; rx += 1.64) {
      const rPost = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.78, 6), railMat);
      rPost.position.set(rx, 0.39, -3.15);
      this.scene.add(rPost);
    }
  }

  registerZoneInteractive(mesh, zoneId) {
    mesh.userData = { type: 'zone', zoneId };
    this.interactiveMeshes.push(mesh);
  }

  addZoneStatusDecor(group, zoneId, cfg) {
    const statusMat = new THREE.MeshStandardMaterial({
      color: HEALTH_PALETTE.Green.hex,
      emissive: HEALTH_PALETTE.Green.hex,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.55, 16), statusMat);
    beacon.position.set(0, cfg.labelY - 1.55, 0);
    this.registerZoneInteractive(beacon, zoneId);
    group.add(beacon);

    // Compact rooftop halo ring around the building beacon (keeps sports court 100% clean)
    const ringGeo = new THREE.RingGeometry(0.62, 0.88, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: HEALTH_PALETTE.Green.hex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.0,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, cfg.labelY - 1.78, 0);
    group.add(ring);
    this.pulseRings.push({ ring, health: 'Green', phase: Math.random() * Math.PI * 2 });

    const sprite = createZoneLabelSprite(zoneId, 'Operational', HEALTH_PALETTE.Green.css, this.isDark);
    sprite.position.set(0, cfg.labelY, 0);
    group.add(sprite);

    return { statusMat, beacon, ring, ringMat, sprite };
  }

  buildRathinamArchitecture() {
    this.curvedGlassMat = new THREE.MeshStandardMaterial({
      map: createCurvedGlassTexture(this.isDark),
      roughness: 0.18,
      metalness: 0.65,
    });
    this.sandstoneBayMat = new THREE.MeshStandardMaterial({
      map: createFacadeBayTexture({ wall: '#d6c7b4', frame: '#beac96', glass: '#1f3648', cols: 8, rows: 3 }),
      roughness: 0.72,
    });
    this.whiteBayMat = new THREE.MeshStandardMaterial({
      map: createFacadeBayTexture({ wall: '#e8edf2', frame: '#cbd5e1', glass: '#1e293b', cols: 7, rows: 3 }),
      roughness: 0.65,
    });
    const whitePlasterMat = new THREE.MeshStandardMaterial({ color: 0xeaf0f6, roughness: 0.65 });
    const slateRoofMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.25 });
    const silverMetalMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.35, metalness: 0.72 });
    const charcoalFasciaMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.5 });

    // --------------------------------------------------------
    // 1. CSE AI LAB — Iconic Curved Glass Wing + V-Columns (Image 1 Left/Center)
    // --------------------------------------------------------
    {
      const zoneId = 'cse-ai-lab';
      const cfg = ZONE_CONFIGS[zoneId];
      const group = new THREE.Group();
      group.position.set(...cfg.pos);

      // Entrance dark portico + RATHINAM fascia on left end
      const portico = new THREE.Mesh(new THREE.BoxGeometry(3.8, 4.4, 4.2), charcoalFasciaMat);
      portico.position.set(-4.3, 2.2, 0.8);
      portico.castShadow = true;
      portico.receiveShadow = true;
      this.registerZoneInteractive(portico, zoneId);
      group.add(portico);

      // Rathinam signage panel mounted cleanly on the outer portico fascia header (clear of V-columns)
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(3.8, 0.92),
        new THREE.MeshBasicMaterial({ map: createRathinamSignTexture() })
      );
      sign.position.set(-4.3, 4.18, 3.98);
      group.add(sign);

      // Entrance steps & plinth
      const steps = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.28, 1.4), whitePlasterMat);
      steps.position.set(-4.3, 0.14, 3.3);
      steps.receiveShadow = true;
      group.add(steps);

      // Sweeping curved glass curtain wall + continuous smooth curved canopy
      const arcCount = 8;
      for (let i = 0; i < arcCount; i++) {
        const t = i / (arcCount - 1);
        const angle = -0.22 + t * 0.34;
        const bx = -1.7 + t * 7.6;
        const bz = -0.45 * Math.sin(t * Math.PI);

        const bay = new THREE.Mesh(new THREE.BoxGeometry(1.18, 4.1, 3.8), this.curvedGlassMat);
        bay.position.set(bx, 2.05, bz);
        bay.rotation.y = angle * 0.32;
        bay.castShadow = true;
        bay.receiveShadow = true;
        this.registerZoneInteractive(bay, zoneId);
        group.add(bay);
      }

      // Smooth continuous overhanging canopy roof over curved glass wing
      const mainCanopy = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.24, 5.2), silverMetalMat);
      mainCanopy.position.set(2.1, 4.46, 0.35);
      mainCanopy.castShadow = true;
      group.add(mainCanopy);

      // Portico canopy extension + white rooftop mechanical unit
      const porticoRoof = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.26, 5.4), silverMetalMat);
      porticoRoof.position.set(-4.3, 4.46, 1.25);
      porticoRoof.castShadow = true;
      group.add(porticoRoof);

      const roofCube = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 1.4), whitePlasterMat);
      roofCube.position.set(-4.5, 5.05, 0.9);
      roofCube.castShadow = true;
      group.add(roofCube);

      // Iconic V-shaped twin angled steel columns supporting the cantilevered roof (Image 1!)
      const addVColumnPair = (cx, cz) => {
        for (const tilt of [-0.14, 0.14]) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 4.5, 10), whitePlasterMat);
          col.position.set(cx + tilt * 1.9, 2.25, cz);
          col.rotation.z = -tilt;
          col.castShadow = true;
          group.add(col);
        }
      };
      addVColumnPair(-4.3, 3.6);
      addVColumnPair(-2.4, 2.8);
      addVColumnPair(5.1, 1.9);

      const decor = this.addZoneStatusDecor(group, zoneId, cfg);
      this.scene.add(group);
      this.zoneObjects.set(zoneId, { group, cfg, ...decor });
    }

    // --------------------------------------------------------
    // 2. NETWORKING LAB — Curved Adjoining White & Teal-Glass Wing (Image 1 Right)
    // --------------------------------------------------------
    {
      const zoneId = 'networking-lab';
      const cfg = ZONE_CONFIGS[zoneId];
      const group = new THREE.Group();
      group.position.set(...cfg.pos);

      // Lower 2-story dark teal glass wing
      const lowerGlass = new THREE.Mesh(new THREE.BoxGeometry(8.6, 2.7, 4.2), this.curvedGlassMat);
      lowerGlass.position.set(0, 1.35, 0);
      lowerGlass.castShadow = true;
      lowerGlass.receiveShadow = true;
      this.registerZoneInteractive(lowerGlass, zoneId);
      group.add(lowerGlass);

      // Upper cream-white story with clean parapet & window band (Image 1 top-right)
      const upperBlock = new THREE.Mesh(new THREE.BoxGeometry(8.8, 1.75, 4.4), this.whiteBayMat);
      upperBlock.position.set(0, 3.58, 0);
      upperBlock.castShadow = true;
      upperBlock.receiveShadow = true;
      this.registerZoneInteractive(upperBlock, zoneId);
      group.add(upperBlock);

      const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.24, 4.8), silverMetalMat);
      roofTrim.position.set(0, 4.55, 0);
      roofTrim.castShadow = true;
      group.add(roofTrim);

      // Twin slim rooftop network comms masts
      for (const mx of [-2.4, 2.4]) {
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 1.6, 8), silverMetalMat);
        mast.position.set(mx, 5.4, -0.5);
        group.add(mast);
      }

      const decor = this.addZoneStatusDecor(group, zoneId, cfg);
      this.scene.add(group);
      this.zoneObjects.set(zoneId, { group, cfg, ...decor });
    }

    // --------------------------------------------------------
    // 3. MAIN AUDITORIUM — L-Shaped Sandstone & White Block (Image 2 Foreground-Left)
    // --------------------------------------------------------
    {
      const zoneId = 'main-auditorium';
      const cfg = ZONE_CONFIGS[zoneId];
      const group = new THREE.Group();
      group.position.set(...cfg.pos);

      // Wing A (main hall)
      const wingA = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.8, 4.0), this.sandstoneBayMat);
      wingA.position.set(0, 1.9, -1.2);
      wingA.castShadow = true;
      wingA.receiveShadow = true;
      this.registerZoneInteractive(wingA, zoneId);
      group.add(wingA);

      // Wing B (perpendicular L-return)
      const wingB = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.8, 6.2), this.sandstoneBayMat);
      wingB.position.set(-1.7, 1.9, 2.0);
      wingB.castShadow = true;
      wingB.receiveShadow = true;
      this.registerZoneInteractive(wingB, zoneId);
      group.add(wingB);

      // Crisp white lower corner stair core (matching Image 2 bottom-left!)
      const cornerCore = new THREE.Mesh(new THREE.BoxGeometry(3.9, 1.8, 2.2), whitePlasterMat);
      cornerCore.position.set(-1.7, 0.9, 4.2);
      cornerCore.castShadow = true;
      group.add(cornerCore);

      // Dark-slate overhanging pitched roofs on both L-wings
      const roofA = new THREE.Mesh(new THREE.BoxGeometry(7.7, 0.35, 4.5), slateRoofMat);
      roofA.position.set(0, 3.98, -1.2);
      roofA.castShadow = true;
      const roofB = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.35, 6.7), slateRoofMat);
      roofB.position.set(-1.7, 3.98, 2.0);
      roofB.castShadow = true;
      group.add(roofA, roofB);

      const decor = this.addZoneStatusDecor(group, zoneId, cfg);
      this.scene.add(group);
      this.zoneObjects.set(zoneId, { group, cfg, ...decor });
    }

    // --------------------------------------------------------
    // 4. ECE EMBEDDED LAB — Long 4-Story Recessed-Bay Sandstone Block (Image 2 Center)
    // --------------------------------------------------------
    {
      const zoneId = 'ece-embedded-lab';
      const cfg = ZONE_CONFIGS[zoneId];
      const group = new THREE.Group();
      group.position.set(...cfg.pos);

      const mainBlock = new THREE.Mesh(new THREE.BoxGeometry(4.6, 4.2, 11.4), this.sandstoneBayMat);
      mainBlock.position.set(0, 2.1, 0);
      mainBlock.castShadow = true;
      mainBlock.receiveShadow = true;
      this.registerZoneInteractive(mainBlock, zoneId);
      group.add(mainBlock);

      // Crisp white front gable end-wall (signature detail of Image 2!)
      const endCore = new THREE.Mesh(new THREE.BoxGeometry(4.68, 2.0, 2.4), whitePlasterMat);
      endCore.position.set(0, 1.0, 4.55);
      endCore.castShadow = true;
      group.add(endCore);

      // Dark slate overhanging pitched roof
      const slateRoof = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.42, 12.0), slateRoofMat);
      slateRoof.position.set(0, 4.4, 0);
      slateRoof.castShadow = true;
      group.add(slateRoof);

      const decor = this.addZoneStatusDecor(group, zoneId, cfg);
      this.scene.add(group);
      this.zoneObjects.set(zoneId, { group, cfg, ...decor });
    }

    // --------------------------------------------------------
    // 5. LIBRARY SERVER ROOM — White & Slate Tech Block (Image 2 Back-Left)
    // --------------------------------------------------------
    {
      const zoneId = 'library-server-room';
      const cfg = ZONE_CONFIGS[zoneId];
      const group = new THREE.Group();
      group.position.set(...cfg.pos);

      const serverMain = new THREE.Mesh(new THREE.BoxGeometry(9.2, 3.8, 4.4), this.whiteBayMat);
      serverMain.position.set(0, 1.9, 0);
      serverMain.castShadow = true;
      serverMain.receiveShadow = true;
      this.registerZoneInteractive(serverMain, zoneId);
      group.add(serverMain);

      const serverRoof = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.35, 4.8), slateRoofMat);
      serverRoof.position.set(0, 3.98, 0);
      serverRoof.castShadow = true;
      group.add(serverRoof);

      // Rooftop precision HVAC chillers
      for (const hx of [-2.4, 0, 2.4]) {
        const hvac = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, 1.1), silverMetalMat);
        hvac.position.set(hx, 4.45, 0);
        hvac.castShadow = true;
        group.add(hvac);
      }

      const decor = this.addZoneStatusDecor(group, zoneId, cfg);
      this.scene.add(group);
      this.zoneObjects.set(zoneId, { group, cfg, ...decor });
    }

    // --------------------------------------------------------
    // 6. RATHINAM INNOVATION HUB — Sandstone Wing + Blue-Roof Pavilions (Image 2 Right)
    // --------------------------------------------------------
    {
      const zoneId = 'rathinam-innovation-hub';
      const cfg = ZONE_CONFIGS[zoneId];
      const group = new THREE.Group();
      group.position.set(...cfg.pos);

      const hubBlock = new THREE.Mesh(new THREE.BoxGeometry(7.6, 3.4, 4.2), this.sandstoneBayMat);
      hubBlock.position.set(0, 1.7, 0);
      hubBlock.castShadow = true;
      hubBlock.receiveShadow = true;
      this.registerZoneInteractive(hubBlock, zoneId);
      group.add(hubBlock);

      const hubRoof = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.34, 4.6), slateRoofMat);
      hubRoof.position.set(0, 3.56, 0);
      hubRoof.castShadow = true;
      group.add(hubRoof);

      // Iconic bright-blue utility/incubation pavilion roofs from Image 2 bottom-right!
      const blueRoofMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.45, metalness: 0.15 });
      const pav1 = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.4, 2.4), whitePlasterMat);
      pav1.position.set(-2.0, 0.7, 3.8);
      const pav1Roof = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.18, 2.7), blueRoofMat);
      pav1Roof.position.set(-2.0, 1.48, 3.8);
      pav1Roof.rotation.x = 0.08;
      pav1Roof.castShadow = true;

      const pav2 = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.2, 2.2), whitePlasterMat);
      pav2.position.set(1.8, 0.6, 3.9);
      const pav2Roof = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.18, 2.5), blueRoofMat);
      pav2Roof.position.set(1.8, 1.28, 3.9);
      pav2Roof.rotation.x = 0.08;
      pav2Roof.castShadow = true;

      group.add(pav1, pav1Roof, pav2, pav2Roof);

      const decor = this.addZoneStatusDecor(group, zoneId, cfg);
      this.scene.add(group);
      this.zoneObjects.set(zoneId, { group, cfg, ...decor });
    }
  }

  buildTropicalLandscape() {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78553a, roughness: 0.9 });
    const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x2f855a, roughness: 0.65, side: THREE.DoubleSide });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x276749, roughness: 0.8 });
    const lightCanopyMat = new THREE.MeshStandardMaterial({ color: 0x38a169, roughness: 0.75 });
    const flameLeafMat = new THREE.MeshStandardMaterial({ color: 0xd94626, roughness: 0.7 });

    const addPalmTree = (x, z, scale = 1.0) => {
      const palm = new THREE.Group();
      palm.position.set(x, 0, z);
      palm.scale.setScalar(scale);

      // Gently curved trunk
      const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 2.0, 7), trunkMat);
      seg1.position.y = 1.0;
      seg1.castShadow = true;
      const seg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 2.0, 7), trunkMat);
      seg2.position.set(0.12, 2.9, 0.05);
      seg2.rotation.z = -0.08;
      seg2.castShadow = true;
      palm.add(seg1, seg2);

      // Radiating arched palm fronds
      for (let i = 0; i < 7; i++) {
        const ang = (i / 7) * Math.PI * 2;
        const frond = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.2, 5), palmLeafMat);
        frond.position.set(0.2 + Math.cos(ang) * 0.85, 3.85, 0.05 + Math.sin(ang) * 0.85);
        frond.rotation.z = -Math.PI / 2.4;
        frond.rotation.y = -ang;
        frond.castShadow = true;
        palm.add(frond);
      }
      this.scene.add(palm);
    };

    const addShadeTree = (x, z, scale = 1.0, mat = canopyMat) => {
      const t = new THREE.Group();
      t.position.set(x, 0, z);
      t.scale.setScalar(scale);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.5, 7), trunkMat);
      trunk.position.y = 0.75;
      trunk.castShadow = true;
      const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 1), mat);
      c1.position.set(0, 2.1, 0);
      c1.castShadow = true;
      const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85, 1), lightCanopyMat);
      c2.position.set(0.6, 1.85, 0.35);
      c2.castShadow = true;
      t.add(trunk, c1, c2);
      this.scene.add(t);
    };

    // Palms framing the sports courtyard & curved wing (Image 1 right & horizon)
    addPalmTree(11.8, -4.4, 1.15);
    addPalmTree(12.6, -3.2, 0.95);
    addPalmTree(-11.8, 0.5, 1.05);
    addPalmTree(-17.8, 1.4, 1.0);
    addPalmTree(1.2, -13.2, 1.1);
    addPalmTree(-4.2, -14.2, 1.05);

    // Dense tropical shade & gulmohar flame trees (Image 2 foreground & courtyard)
    addShadeTree(-6.8, 6.2, 0.95, lightCanopyMat);
    addShadeTree(11.8, 5.2, 1.1, canopyMat);
    addShadeTree(10.5, 12.2, 1.05, flameLeafMat); // Vibrant red gulmohar accent from Image 2 bottom-right!
    addShadeTree(7.8, 12.6, 1.15, canopyMat);
    addShadeTree(-18.2, -5.5, 1.2, canopyMat);
    addShadeTree(-20.2, 9.8, 1.25, canopyMat);
    addShadeTree(20.5, -10.2, 1.3, lightCanopyMat);
    addShadeTree(21.0, 5.8, 1.15, canopyMat);

    // Distant tropical horizon treeline with palms + varied clusters
    for (let hx = -26; hx <= 26; hx += 4.5) {
      if (Math.abs(hx) % 9 < 4.5) {
        addPalmTree(hx, -20.8, 1.15);
      }
      const mound = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.75 + ((Math.abs(hx) * 7) % 10) * 0.08, 1),
        hx % 2 === 0 ? canopyMat : lightCanopyMat
      );
      mound.scale.set(1.3, 0.85, 1.0);
      mound.position.set(hx, 0.9, -22.0);
      this.scene.add(mound);
    }
  }

  buildAssetBeacons() {
    for (const [qrCode, meta] of Object.entries(ASSET_PINS)) {
      const [px, py, pz] = meta.pos;
      const pinGroup = new THREE.Group();
      pinGroup.position.set(px, py, pz);

      const pinMat = new THREE.MeshStandardMaterial({
        color: ASSET_PALETTE.nominal,
        emissive: ASSET_PALETTE.nominal,
        emissiveIntensity: 0.55,
        roughness: 0.2,
        metalness: 0.65,
      });
      const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), pinMat);
      diamond.userData = { type: 'asset', qrCode, zoneId: meta.zoneId };
      pinGroup.add(diamond);

      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.58, 0.04, 8, 24),
        new THREE.MeshBasicMaterial({ color: ASSET_PALETTE.nominal, transparent: true, opacity: 0.75 })
      );
      halo.rotation.x = Math.PI / 2;
      pinGroup.add(halo);

      this.scene.add(pinGroup);
      this.interactiveMeshes.push(diamond);
      this.assetObjects.set(qrCode, { group: pinGroup, mesh: diamond, mat: pinMat, halo, baseY: py, status: 'nominal' });
    }
  }

  syncState(twinState) {
    if (!twinState || this.disposed) return;
    this.zonesData = twinState.zones || [];
    this.assetsData = twinState.assets || [];

    for (const z of this.zonesData) {
      const obj = this.zoneObjects.get(z.zone_id);
      if (!obj) continue;
      const palette = HEALTH_PALETTE[z.health] || HEALTH_PALETTE.Green;
      obj.statusMat.color.setHex(palette.hex);
      obj.statusMat.emissive.setHex(palette.hex);
      obj.ringMat.color.setHex(palette.hex);
      obj.ringMat.opacity = z.health === 'Green' ? 0.0 : 0.7;

      const pulseObj = this.pulseRings.find((p) => p.ring === obj.ring);
      if (pulseObj) pulseObj.health = z.health;

      const sub =
        z.breached_tickets > 0
          ? `${z.active_tickets} Active • ${z.breached_tickets} BREACHED`
          : z.active_tickets > 0
          ? `${z.active_tickets} Active Ticket${z.active_tickets > 1 ? 's' : ''}`
          : 'Operational';
      const labelColor = this.isDark ? palette.darkCss : palette.css;
      const newSprite = createZoneLabelSprite(z.zone, sub, labelColor, this.isDark);
      newSprite.position.copy(obj.sprite.position);
      obj.group.remove(obj.sprite);
      obj.sprite.material.map?.dispose();
      obj.sprite.material.dispose();
      obj.sprite = newSprite;
      obj.group.add(newSprite);
    }

    for (const a of this.assetsData) {
      const obj = this.assetObjects.get(a.qr_code);
      if (!obj) continue;
      const col = ASSET_PALETTE[a.status] || ASSET_PALETTE.nominal;
      obj.status = a.status;
      obj.mat.color.setHex(col);
      obj.mat.emissive.setHex(col);
      obj.halo.material.color.setHex(col);
    }
  }

  applyTheme(isDark) {
    this.isDark = isDark;
    if (!this.scene) return;

    if (isDark) {
      this.skyMat.uniforms.topColor.value.setHex(0x020617);
      this.skyMat.uniforms.horizonColor.value.setHex(0x1e293b);
      this.skyMat.uniforms.bottomColor.value.setHex(0x0f172a);
      this.scene.fog = new THREE.FogExp2(0x0f172a, 0.011);
      this.sunLight.intensity = 1.05;
      this.sunLight.color.setHex(0xcbd5e1);
      this.hemiLight.intensity = 0.65;
      this.terrainMat.color.setHex(0x1e3a2f);
      this.roadMat.color.setHex(0x1e293b);
    } else {
      // Crisp Rathinam campus daylight sky matching the 2 reference photos!
      this.skyMat.uniforms.topColor.value.setHex(0x2563eb);
      this.skyMat.uniforms.horizonColor.value.setHex(0xbae6fd);
      this.skyMat.uniforms.bottomColor.value.setHex(0xe0f2fe);
      this.scene.fog = new THREE.FogExp2(0xbae6fd, 0.0075);
      this.sunLight.intensity = 1.85;
      this.sunLight.color.setHex(0xfffbeb);
      this.hemiLight.intensity = 0.95;
      this.terrainMat.color.setHex(0x3b6e4c);
      this.roadMat.color.setHex(0x475569);
    }

    if (this.curvedGlassMat) {
      const oldMap = this.curvedGlassMat.map;
      this.curvedGlassMat.map = createCurvedGlassTexture(isDark);
      this.curvedGlassMat.needsUpdate = true;
      oldMap?.dispose();
    }

    if (this.sandstoneBayMat) {
      const oldS = this.sandstoneBayMat.map;
      this.sandstoneBayMat.map = createFacadeBayTexture({
        wall: '#d6c7b4', frame: '#beac96', glass: '#1f3648', cols: 8, rows: 3, nightGlow: isDark,
      });
      this.sandstoneBayMat.needsUpdate = true;
      oldS?.dispose();
    }

    if (this.whiteBayMat) {
      const oldW = this.whiteBayMat.map;
      this.whiteBayMat.map = createFacadeBayTexture({
        wall: '#e8edf2', frame: '#cbd5e1', glass: '#1e293b', cols: 7, rows: 3, nightGlow: isDark,
      });
      this.whiteBayMat.needsUpdate = true;
      oldW?.dispose();
    }

    for (const [zoneId, obj] of this.zoneObjects.entries()) {
      const zData = this.zonesData.find((z) => z.zone_id === zoneId);
      if (zData) {
        const palette = HEALTH_PALETTE[zData.health] || HEALTH_PALETTE.Green;
        const sub =
          zData.breached_tickets > 0
            ? `${zData.active_tickets} Active • ${zData.breached_tickets} BREACHED`
            : zData.active_tickets > 0
            ? `${zData.active_tickets} Active Ticket${zData.active_tickets > 1 ? 's' : ''}`
            : 'Operational';
        const labelColor = isDark ? palette.darkCss : palette.css;
        const newSprite = createZoneLabelSprite(zData.zone, sub, labelColor, isDark);
        newSprite.position.copy(obj.sprite.position);
        obj.group.remove(obj.sprite);
        obj.sprite.material.map?.dispose();
        obj.sprite.material.dispose();
        obj.sprite = newSprite;
        obj.group.add(newSprite);
      }
    }
  }

  flyToZone(zoneId) {
    const cfg = ZONE_CONFIGS[zoneId];
    if (!cfg || !this.camera || !this.controls) return;
    this.selectedZoneId = zoneId;
    const [fx, fy, fz] = cfg.focus;
    const [ox, oy, oz] = cfg.camOffset;
    this.startCameraTween(new THREE.Vector3(fx + ox, oy, fz + oz), new THREE.Vector3(fx, fy, fz));
  }

  resetView() {
    this.selectedZoneId = null;
    this.stopTour();
    const isCompact = (this.container.clientWidth || 640) < 768;
    const targetPos = isCompact ? new THREE.Vector3(-2.5, 21.0, 32.5) : new THREE.Vector3(-2.5, 16.8, 28.2);
    const targetLook = new THREE.Vector3(0.5, 1.8, -1.2);
    this.startCameraTween(targetPos, targetLook);
  }

  startCameraTween(endPos, endLook) {
    if (this.reducedMotion) {
      this.camera.position.copy(endPos);
      this.controls.target.copy(endLook);
      this.controls.update();
      return;
    }
    this.tween = {
      startPos: this.camera.position.clone(),
      endPos,
      startLook: this.controls.target.clone(),
      endLook,
      startTime: performance.now(),
      duration: 820,
    };
  }

  toggleTour() {
    if (this.tourActive) {
      this.stopTour();
      return false;
    }
    const zoneIds = Array.from(this.zoneObjects.keys());
    if (!zoneIds.length) return false;
    this.tourActive = true;
    this.tourIndex = 0;

    const step = () => {
      if (!this.tourActive) return;
      const zid = zoneIds[this.tourIndex % zoneIds.length];
      this.flyToZone(zid);
      this.callbacks.onZoneSelected?.(zid);
      this.tourIndex += 1;
    };
    step();
    this.tourTimer = setInterval(step, 4500);
    return true;
  }

  stopTour() {
    this.tourActive = false;
    if (this.tourTimer) {
      clearInterval(this.tourTimer);
      this.tourTimer = null;
    }
    this.callbacks.onTourChange?.(false);
  }

  bindEvents() {
    const dom = this.renderer.domElement;

    this._onPointerDown = (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      if (this.tourActive) this.stopTour();
    };

    this._onPointerUp = (e) => {
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      if (Math.hypot(dx, dy) > 7) return;
      this.handleRaycastClick(e);
    };

    this._onPointerMove = (e) => {
      this.handleRaycastHover(e);
    };

    dom.addEventListener('pointerdown', this._onPointerDown);
    dom.addEventListener('pointerup', this._onPointerUp);
    dom.addEventListener('pointermove', this._onPointerMove);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
  }

  updatePointer(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  handleRaycastHover(e) {
    if (!this.active) return;
    this.updatePointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
    if (hits.length > 0) {
      this.renderer.domElement.style.cursor = 'pointer';
      const data = hits[0].object.userData;
      this.hoveredAssetCode = data.type === 'asset' ? data.qrCode : null;
      this.hoveredZoneId = data.zoneId || null;
    } else {
      this.renderer.domElement.style.cursor = 'grab';
      this.hoveredAssetCode = null;
      this.hoveredZoneId = null;
    }
  }

  handleRaycastClick(e) {
    if (!this.active) return;
    this.updatePointer(e);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
    if (!hits.length) return;
    const data = hits[0].object.userData;
    if (data.type === 'asset') {
      this.flyToZone(data.zoneId);
      this.callbacks.onAssetSelected?.(data.qrCode, data.zoneId);
    } else if (data.type === 'zone') {
      this.flyToZone(data.zoneId);
      this.callbacks.onZoneSelected?.(data.zoneId);
    }
  }

  resize() {
    if (!this.renderer || !this.camera || this.disposed) return;
    const width = Math.max(1, this.container.clientWidth || 640);
    const height = Math.max(1, this.container.clientHeight || 420);
    const isCompact = width < 768;
    this.camera.aspect = width / height;
    this.camera.fov = isCompact ? 50 : 42;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCompact ? 1.5 : 2));
    this.renderer.setSize(width, height);
  }

  setPaused(paused) {
    this.active = !paused;
    if (!paused && !this.rafId && !this.disposed) {
      this.resize();
      this.animate();
    }
  }

  animate() {
    if (this.disposed || !this.active) {
      this.rafId = null;
      return;
    }
    this.rafId = requestAnimationFrame(() => this.animate());
    const now = performance.now();

    if (this.tween) {
      const p = Math.min(1, (now - this.tween.startTime) / this.tween.duration);
      const ease = 1 - Math.pow(1 - p, 3);
      this.camera.position.lerpVectors(this.tween.startPos, this.tween.endPos, ease);
      this.controls.target.lerpVectors(this.tween.startLook, this.tween.endLook, ease);
      if (p >= 1) this.tween = null;
    }

    if (!this.reducedMotion) {
      const tSec = now * 0.001;
      for (const [qrCode, aObj] of this.assetObjects.entries()) {
        aObj.mesh.rotation.y = tSec * 1.4;
        const bob = aObj.status === 'nominal' ? 0.09 : 0.2;
        aObj.group.position.y = aObj.baseY + Math.sin(tSec * 2.6 + qrCode.length) * bob;
        const targetScale = this.hoveredAssetCode === qrCode ? 1.32 : 1.0;
        aObj.mesh.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.16);
      }

      for (const p of this.pulseRings) {
        if (p.health === 'Green') continue;
        const speed = p.health === 'Red' ? 2.4 : 1.5;
        const wave = (tSec * speed + p.phase) % 1;
        const scale = 1.0 + wave * 0.22;
        p.ring.scale.set(scale, scale, 1);
        p.ring.material.opacity = (1 - wave) * 0.68;
      }
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.active = false;
    this.stopTour();
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    if (this.renderer?.domElement) {
      this.renderer.domElement.removeEventListener('pointerdown', this._onPointerDown);
      this.renderer.domElement.removeEventListener('pointerup', this._onPointerUp);
      this.renderer.domElement.removeEventListener('pointermove', this._onPointerMove);
    }
    this.controls?.dispose();
    this.renderer?.dispose();
  }
}

let twinInstance = null;

export function mountCampusTwin(container, callbacks) {
  if (twinInstance) {
    twinInstance.dispose();
  }
  twinInstance = new CampusDigitalTwin(container, callbacks);
  return twinInstance;
}

export function getCampusTwin() {
  return twinInstance;
}

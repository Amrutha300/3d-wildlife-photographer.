import * as THREE from '../vendor/three.module.js';
import { BIOMES } from './config/biomes.js';
import { MISSIONS } from './config/missions.js';
import { TerrainBuilder } from './world/TerrainBuilder.js';
import { EnvironmentSystem } from './world/EnvironmentSystem.js';
import { PlayerController } from './entities/PlayerController.js';
import { AnimalManager } from './entities/AnimalManager.js';
import { PhotoSystem } from './systems/PhotoSystem.js';
import { MissionSystem } from './systems/MissionSystem.js';
import { AudioSystem } from './systems/AudioSystem.js';
import { UIManager } from './ui/UIManager.js';

class WildlifeGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      preserveDrawingBuffer: true, // Enables actual screenshot capture
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 320);

    this.audio = new AudioSystem();
    this.missions = new MissionSystem(this.audio);
    this.terrain = new TerrainBuilder();
    this.environment = new EnvironmentSystem(this.scene);
    this.player = new PlayerController(this.scene, this.camera, this.terrain, this.audio);
    this.animals = new AnimalManager(this.scene, this.terrain, this.audio);
    this.photoSystem = new PhotoSystem(
      this.renderer,
      this.scene,
      this.camera,
      this.animals,
      this.environment,
      this.missions,
      this.audio
    );

    this.worldGroup = null;
    this.gameState = 'MENU'; // MENU | PLAYING | PAUSED | VICTORY
    this.clock = new THREE.Clock();
    this.elapsed = 0;

    this.ui = new UIManager({
      getState: () => this.missions.state,
      getMissionProgress: (m) => this.missions.getMissionProgress(m),
      onStartGame: () => this.startGame(),
      onToggleCamera: (force) => this.toggleCameraMode(force),
      onCapturePhoto: () => this.takePhoto(),
      onAutofocus: () => this.photoSystem.triggerAutofocus(),
      onZoomDelta: (d) => this.photoSystem.adjustZoom(d),
      onTogglePause: (force) => this.togglePause(force),
      onReturnToMenu: () => this.returnToMenu(),
      onTravelBiome: (id) => this.loadBiome(id),
      onUnlockBiome: (id) => this.missions.unlockBiome(id),
      onBuyUpgrade: (id) => {
        const res = this.missions.buyUpgrade(id);
        this.applyPlayerUpgrades();
        return res;
      },
      onDeletePhoto: (id) => this.missions.deletePhoto(id),
      onCycleTime: () => {
        this.environment.advanceTime(0.14);
        this.ui.toast(`Time: ${this.environment.getTimeLabel()}`, 'info');
      },
      onCycleWeather: () => {
        const w = this.environment.cycleWeather();
        this.ui.toast(`Weather: ${this.ui.formatWeather(w)}`, 'info');
      },
      onUpdateSetting: (k, v) => this.updateSetting(k, v),
      onResetProgress: () => {
        this.missions.resetProgress();
        this.loadBiome('safari');
        this.ui.toast('Progress reset.', 'info');
      },
      onModalClosed: () => {
        this.ui.setScreenState(this.gameState, this.player.cameraMode, this.missions.state.settings);
      },
      onCloseVictory: () => {
        this.gameState = 'PLAYING';
        this.ui.setScreenState(this.gameState, this.player.cameraMode, this.missions.state.settings);
      },
    });

    this.applySettings();
    this.applyPlayerUpgrades();
    this.loadBiome(this.missions.state.currentBiome || 'safari');
    this.bindInputs();
    this.bindMobileControls();
    this.ui.setScreenState('MENU', false, this.missions.state.settings);

    window.addEventListener('resize', () => this.onResize());
    // Expose debug handle for automated verification
    window.__wildlifeGame = this;

    this.animate();
  }

  loadBiome(biomeId) {
    const biome = BIOMES[biomeId] || BIOMES.safari;
    this.missions.state.currentBiome = biome.id;
    this.missions.saveState();

    if (this.worldGroup) {
      this.scene.remove(this.worldGroup);
    }
    const seedMap = { safari: 1, jungle: 2, snow: 3, underwater: 4, sanctuary: 5 };
    this.worldGroup = this.terrain.buildBiomeWorld(biome, seedMap[biome.id] || 1);
    this.scene.add(this.worldGroup);

    this.environment.setBiome(biome);
    this.player.resetForBiome(biome);
    this.animals.spawnForBiome(biome);
    this.photoSystem.resetZoom();

    if (this.gameState === 'PLAYING') {
      this.audio.startSoundscape(biome.ambientProfile);
    }
    this.ui.toast(`Arrived at ${biome.name}`, 'info');
  }

  startGame() {
    this.audio.init();
    const biome = BIOMES[this.missions.state.currentBiome] || BIOMES.safari;
    this.audio.startSoundscape(biome.ambientProfile);
    this.gameState = 'PLAYING';
    this.ui.closeModal();
    this.ui.setScreenState(this.gameState, this.player.cameraMode, this.missions.state.settings);
  }

  returnToMenu() {
    this.player.setCameraMode(false);
    this.audio.stopSoundscape();
    this.gameState = 'MENU';
    this.ui.setScreenState('MENU', false, this.missions.state.settings);
  }

  togglePause(force) {
    if (this.gameState !== 'PLAYING' && this.gameState !== 'PAUSED') return;
    const nextPause = typeof force === 'boolean' ? force : this.gameState === 'PLAYING';
    this.gameState = nextPause ? 'PAUSED' : 'PLAYING';
    if (nextPause && document.pointerLockElement) {
      document.exitPointerLock();
    }
    this.ui.setScreenState(this.gameState, this.player.cameraMode, this.missions.state.settings);
  }

  toggleCameraMode(force) {
    if (this.gameState !== 'PLAYING') return;
    const next = typeof force === 'boolean' ? force : !this.player.cameraMode;
    this.player.setCameraMode(next);
    if (!next) this.photoSystem.resetZoom();
    this.ui.setScreenState(this.gameState, this.player.cameraMode, this.missions.state.settings);
  }

  takePhoto() {
    if (this.gameState !== 'PLAYING') return;
    if (!this.player.cameraMode) {
      this.toggleCameraMode(true);
    }
    const biome = BIOMES[this.missions.state.currentBiome] || BIOMES.safari;
    this.ui.triggerShutterFlash();
    const { record, events } = this.photoSystem.capturePhoto(biome);
    this.ui.showPhotoResult(record, events);

    if (events.victoryJustEarned) {
      setTimeout(() => {
        this.gameState = 'VICTORY';
        this.player.setCameraMode(false);
        this.ui.setScreenState('VICTORY', false, this.missions.state.settings);
        this.ui.showVictory(this.missions.state);
      }, 1400);
    }
  }

  applyPlayerUpgrades() {
    this.player.speedMultiplier = this.missions.getUpgradeValue('boots');
  }

  applySettings() {
    const s = this.missions.state.settings;
    this.audio.setSfxVolume(s.sfxVolume);
    this.audio.setMusicVolume(s.musicVolume);
    this.player.mouseSensitivity = 0.0026 * s.sensitivity;
    const isHigh = s.quality === 'high';
    this.renderer.setPixelRatio(isHigh ? Math.min(window.devicePixelRatio, 2) : 1);
    this.renderer.shadowMap.enabled = isHigh;
    this.ui.setScreenState(this.gameState, this.player.cameraMode, s);
  }

  updateSetting(key, val) {
    this.missions.state.settings[key] = val;
    this.missions.saveState();
    this.applySettings();
  }

  bindInputs() {
    window.addEventListener('keydown', (e) => {
      this.player.keys[e.code] = true;

      if (e.code === 'Escape') {
        if (this.ui.activeModal) this.ui.closeModal();
        else if (this.player.cameraMode) this.toggleCameraMode(false);
        else this.togglePause();
        return;
      }

      if (this.gameState !== 'PLAYING' || this.ui.activeModal) return;

      if (e.code === 'KeyC') {
        this.toggleCameraMode();
      } else if (e.code === 'KeyF' || e.code === 'KeyE') {
        this.takePhoto();
      } else if (e.code === 'KeyR') {
        this.photoSystem.triggerAutofocus();
      } else if (e.code === 'KeyG') {
        this.ui.openModal('gallery');
      } else if (e.code === 'KeyM') {
        this.ui.openModal('locations');
      }
    });

    window.addEventListener('keyup', (e) => {
      this.player.keys[e.code] = false;
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.gameState !== 'PLAYING' || this.ui.activeModal) return;
      this.audio.init();
      if (e.button === 2) {
        this.toggleCameraMode();
        return;
      }
      if (e.button === 0) {
        this.player.isPointerDragging = true;
        this.player.lastPointer = { x: e.clientX, y: e.clientY };
        this._dragDist = 0;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.player.isPointerDragging || this.gameState !== 'PLAYING') return;
      const dx = e.clientX - this.player.lastPointer.x;
      const dy = e.clientY - this.player.lastPointer.y;
      this._dragDist += Math.hypot(dx, dy);
      this.player.lastPointer = { x: e.clientX, y: e.clientY };

      const zoomDamp = this.player.cameraMode ? 1 / Math.sqrt(this.photoSystem.zoom) : 1;
      this.player.yaw -= dx * this.player.mouseSensitivity * zoomDamp;
      this.player.pitch = THREE.MathUtils.clamp(
        this.player.pitch - dy * this.player.mouseSensitivity * zoomDamp,
        -1.1,
        0.95
      );
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0 && this.player.isPointerDragging) {
        this.player.isPointerDragging = false;
        // Click without dragging in camera mode snaps a photo!
        if (this.gameState === 'PLAYING' && this.player.cameraMode && this._dragDist < 5) {
          this.takePhoto();
        }
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.gameState !== 'PLAYING') return;
        e.preventDefault();
        if (this.player.cameraMode) {
          this.photoSystem.adjustZoom(e.deltaY < 0 ? 0.65 : -0.65);
        } else {
          this.player.orbitDistance = THREE.MathUtils.clamp(
            this.player.orbitDistance + (e.deltaY > 0 ? 0.6 : -0.6),
            3.2,
            11
          );
        }
      },
      { passive: false }
    );
  }

  bindMobileControls() {
    const joyZone = document.getElementById('joystick-zone');
    const joyKnob = document.getElementById('joystick-knob');
    let joyTouchId = null;

    const updateJoy = (clientX, clientY) => {
      const rect = joyZone.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.42;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.player.joyInput = { x: dx / maxR, y: dy / maxR, active: true };
    };

    joyZone?.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        this.audio.init();
        const t = e.changedTouches[0];
        joyTouchId = t.identifier;
        updateJoy(t.clientX, t.clientY);
      },
      { passive: false }
    );

    joyZone?.addEventListener(
      'touchmove',
      (e) => {
        e.preventDefault();
        for (const t of e.changedTouches) {
          if (t.identifier === joyTouchId) updateJoy(t.clientX, t.clientY);
        }
      },
      { passive: false }
    );

    const endJoy = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyTouchId) {
          joyTouchId = null;
          joyKnob.style.transform = 'translate(0px, 0px)';
          this.player.joyInput = { x: 0, y: 0, active: false };
        }
      }
    };
    joyZone?.addEventListener('touchend', endJoy);
    joyZone?.addEventListener('touchcancel', endJoy);

    // Touch look on canvas
    let lookTouchId = null;
    let lastLook = { x: 0, y: 0 };
    this.canvas.addEventListener(
      'touchstart',
      (e) => {
        if (this.gameState !== 'PLAYING' || this.ui.activeModal) return;
        this.audio.init();
        const t = e.changedTouches[0];
        lookTouchId = t.identifier;
        lastLook = { x: t.clientX, y: t.clientY };
      },
      { passive: true }
    );

    this.canvas.addEventListener(
      'touchmove',
      (e) => {
        if (this.gameState !== 'PLAYING') return;
        for (const t of e.changedTouches) {
          if (t.identifier === lookTouchId) {
            const dx = t.clientX - lastLook.x;
            const dy = t.clientY - lastLook.y;
            lastLook = { x: t.clientX, y: t.clientY };
            this.player.yaw -= dx * 0.0045;
            this.player.pitch = THREE.MathUtils.clamp(this.player.pitch - dy * 0.0045, -1.0, 0.9);
          }
        }
      },
      { passive: true }
    );

    document.getElementById('mob-jump')?.addEventListener('click', () => this.player.jump());
    document.getElementById('mob-cam')?.addEventListener('click', () => this.toggleCameraMode());
    document.getElementById('mob-snap')?.addEventListener('click', () => this.takePhoto());
  }

  getActiveMission() {
    const biomeId = this.missions.state.currentBiome;
    const candidate =
      MISSIONS.find((m) => m.biome === biomeId && !this.missions.state.completedMissions.includes(m.id)) ||
      MISSIONS.find((m) => !this.missions.state.completedMissions.includes(m.id));
    if (!candidate) return null;
    return {
      mission: candidate,
      progress: this.missions.getMissionProgress(candidate),
    };
  }

  onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.ui.setScreenState(this.gameState, this.player.cameraMode, this.missions.state.settings);
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;

    if (this.gameState !== 'PAUSED') {
      this.terrain.update(dt, this.elapsed);
      this.environment.update(dt, this.player.position);

      const running = Boolean(
        this.player.keys['ShiftLeft'] || this.player.keys['ShiftRight']
      );
      this.player.update(dt, this.photoSystem.zoom, this.gameState);
      this.animals.update(dt, this.elapsed, this.player.position, running);

      if (this.gameState === 'PLAYING') {
        const vfInfo = this.photoSystem.update(dt, this.player.cameraMode);
        if (vfInfo) this.ui.updateViewfinder(vfInfo);

        const biome = BIOMES[this.missions.state.currentBiome] || BIOMES.safari;
        this.ui.updateHud(
          this.missions.state,
          biome,
          this.environment,
          this.player,
          this.animals.animals,
          this.getActiveMission()
        );
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new WildlifeGame();
});

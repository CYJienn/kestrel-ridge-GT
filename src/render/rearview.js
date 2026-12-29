// The rear view: what a driver sees in the mirror, drawn in a small window at the bottom of the screen while a key is held.
import * as THREE from 'three';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { WATER } from './water.js';
import { GT_SPEC as S } from '../sim/vehicle.js';

export class RearView {
  constructor(renderer, scene, quality) {
    this.renderer = renderer; this.scene = scene; this.cam = new THREE.PerspectiveCamera(27, 2.7, 0.1, 9000);
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: { low: 0, medium: 2, high: 4 }[quality] });
    this.out = new OutputPass(); this.out.renderToScreen = true; const m = this.out.material;
    m.vertexShader = m.vertexShader.replace('vUv = uv;', 'vUv = vec2(1. - uv.x, uv.y);'); // left stays left, as in a real mirror
  }

  /** Size and place in CSS pixels: centered, just above the lower edge, clear of the road ahead. */
  static frame(w, h) {
    const small = h < 520, W = Math.round(Math.min(w * (w < h ? 0.86 : small ? 0.34 : 0.32), 620)); return { w: W, h: Math.round(Math.min(W / 2.7, h * 0.24)), y: w < h ? Math.round(h * 0.3) : small ? 6 : 14 };
  }

  /** `car` is where the car is drawn: { pos, quat }. `hide` is what the mirror leaves out. */
  render({ pos, quat }, f, hide) {
    const R = this.renderer, C = this.cam, pr = R.getPixelRatio(), w = Math.max(4, Math.round(f.w * pr)), h = Math.max(4, Math.round(f.h * pr)); if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat), back = new THREE.Vector3(0, -0.035, -1).applyQuaternion(quat);
    C.position.set(0, 1.02 - S.cgH, -2.45).applyQuaternion(quat).add(pos); C.up.copy(up); C.lookAt(back.add(C.position)); C.aspect = f.w / f.h; C.updateProjectionMatrix(); C.updateMatrixWorld(true);
    const was = hide.map((o) => o.visible), auto = R.shadowMap.autoUpdate, on = WATER.uMirrorOn.value; hide.forEach((o) => (o.visible = false)); R.shadowMap.autoUpdate = false; WATER.uMirrorOn.value = 0; // the wet road mirrors the main view only
    R.setRenderTarget(this.rt); R.clear(); R.render(this.scene, C); hide.forEach((o, i) => (o.visible = was[i])); R.shadowMap.autoUpdate = auto; WATER.uMirrorOn.value = on;
    const x = Math.round((innerWidth - f.w) / 2); R.setRenderTarget(null); R.setViewport(x, f.y, f.w, f.h); R.setScissor(x, f.y, f.w, f.h); R.setScissorTest(true); this.out.render(R, null, this.rt); R.setScissorTest(false); R.setViewport(0, 0, innerWidth, innerHeight);
  }
}

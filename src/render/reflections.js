import * as THREE from 'three';

/** Live surroundings for car paint: a small cube map around the player, refreshed a few faces per frame. */
export class Reflections {
  constructor(renderer, scene, { size = 256, faces = 2 } = {}) {
    this.renderer = renderer; this.scene = scene; this.faces = faces; this.next = 0;
    this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.cube = new THREE.CubeCamera(0.4, 2500, this.rt); this.cube.coordinateSystem = renderer.coordinateSystem; this.cube.updateCoordinateSystem();
    this.pm = new THREE.PMREMGenerator(renderer); this.out = this.pm.fromCubemap(this.rt.texture);
  }
  get texture() { return this.out.texture; }

  /** `hide` lists objects to leave out of the reflections, `show` ones that appear only there. */
  update(pos, hide, show, sky, all = false) {
    const R = this.renderer, was = hide.map((o) => o.visible), auto = R.shadowMap.autoUpdate, target = R.getRenderTarget(), disc = sky.mat.uniforms.uDisc.value;
    hide.forEach((o) => (o.visible = false)); show.forEach((o) => (o.visible = true)); R.shadowMap.autoUpdate = false; sky.mat.uniforms.uDisc.value = 0;
    if (this.next === 0 || all) { this.cube.position.copy(pos); this.cube.position.y += 0.25; this.cube.updateMatrixWorld(true); }
    let n = all ? 6 : this.faces; if (all) this.next = 0;
    while (n-- > 0) {
      R.setRenderTarget(this.rt, this.next); R.render(this.scene, this.cube.children[this.next]);
      if (++this.next === 6) { this.next = 0; this.pm.fromCubemap(this.rt.texture, this.out); }
    }
    R.setRenderTarget(target); R.shadowMap.autoUpdate = auto; sky.mat.uniforms.uDisc.value = disc; hide.forEach((o, i) => (o.visible = was[i])); show.forEach((o) => (o.visible = false));
  }
}

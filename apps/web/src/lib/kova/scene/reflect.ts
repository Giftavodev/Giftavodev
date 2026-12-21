// 📖 Docs: obsidian/frontend/can-scene.md → "Floor reflection"

import * as THREE from "three";

/**
 * A true planar reflection in the lacquered floor (desktop tier): the hero
 * can and the pedestal, seen by a camera mirrored about the floor plane,
 * rendered small (a quarter of the drawing buffer per side) and sampled
 * through the cyc's floor shader with a widening blur and a fade away from
 * the contact (`stage.ts`, `uRefl*`). Subtle on purpose: a glossy floor, not
 * a mirror.
 *
 * Only objects on `REFLECT_LAYER` are drawn (the scene moves the layer to the
 * active can; the pedestal's meshes carry it). The mirrored camera's
 * projection is clipped obliquely at the floor plane (the classic
 * Lengyel trick, as in three's `Reflector`), so nothing under the floor —
 * the sunk part of the pedestal — leaks into the reflection.
 *
 * The phone tier keeps the cheap mirrored-geometry reflection of the
 * pedestal (`studio.ts`) and has no can reflection.
 */

export const REFLECT_LAYER = 2;
/** Reflection target size as a fraction of the drawing buffer. */
const SCALE = 0.25;

export interface FloorReflection {
  texture: THREE.Texture;
  /** World → reflection-texture uv (projective). */
  matrix: THREE.Matrix4;
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  setSize(bufferW: number, bufferH: number): void;
  calls(): number;
  dispose(): void;
}

export const createFloorReflection = (floorY: number): FloorReflection => {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
    stencilBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const mirror = new THREE.PerspectiveCamera();
  mirror.layers.set(REFLECT_LAYER);
  const normal = new THREE.Vector3(0, 1, 0);
  const planePoint = new THREE.Vector3(0, floorY, 0);
  const plane = new THREE.Plane();
  const clipPlane = new THREE.Vector4();
  const q = new THREE.Vector4();
  const camPos = new THREE.Vector3();
  const rot = new THREE.Matrix4();
  const view = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const bias = new THREE.Matrix4().set(
    0.5, 0, 0, 0.5,
    0, 0.5, 0, 0.5,
    0, 0, 0.5, 0.5,
    0, 0, 0, 1,
  );
  let lastCalls = 0;

  return {
    texture: target.texture,
    matrix,
    render(renderer, scene, camera) {
      camPos.setFromMatrixPosition(camera.matrixWorld);
      view.subVectors(planePoint, camPos);
      // The camera is always above the floor here; guard anyway.
      if (view.dot(normal) > 0) return;
      view.reflect(normal).negate().add(planePoint);
      rot.extractRotation(camera.matrixWorld);
      lookAt.set(0, 0, -1).applyMatrix4(rot).add(camPos);
      aim.subVectors(planePoint, lookAt).reflect(normal).negate().add(planePoint);
      mirror.position.copy(view);
      mirror.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
      mirror.lookAt(aim);
      mirror.far = camera.far;
      mirror.updateMatrixWorld();
      mirror.projectionMatrix.copy(camera.projectionMatrix);
      matrix.copy(bias).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
      // Oblique near plane = the floor: clip everything below it.
      plane.setFromNormalAndCoplanarPoint(normal, planePoint);
      plane.applyMatrix4(mirror.matrixWorldInverse);
      clipPlane.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const p = mirror.projectionMatrix.elements;
      q.x = (Math.sign(clipPlane.x) + p[8]) / p[0];
      q.y = (Math.sign(clipPlane.y) + p[9]) / p[5];
      q.z = -1;
      q.w = (1 + p[10]) / p[14];
      clipPlane.multiplyScalar(2 / clipPlane.dot(q));
      p[2] = clipPlane.x;
      p[6] = clipPlane.y;
      p[10] = clipPlane.z + 1;
      p[14] = clipPlane.w;

      const before = renderer.info.render.calls;
      const last = renderer.getRenderTarget();
      const bg = scene.background;
      scene.background = null;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, false);
      renderer.render(scene, mirror);
      renderer.setRenderTarget(last);
      renderer.setClearColor(0x000000, 1);
      scene.background = bg;
      lastCalls = renderer.info.render.calls - before;
    },
    setSize(bufferW, bufferH) {
      target.setSize(
        Math.max(1, Math.round(bufferW * SCALE)),
        Math.max(1, Math.round(bufferH * SCALE)),
      );
    },
    calls: () => lastCalls,
    dispose() {
      target.dispose();
    },
  };
};

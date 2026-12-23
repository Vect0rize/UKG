import * as THREE from 'three';
import type { HumanParticleData } from './humanGeometry';
import {
  simVertexShader,
  velocityFragmentShader,
  positionFragmentShader,
} from './DustShaders';

export class DustSimulation {
  readonly texSize: number;
  readonly count: number;

  private posTargets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private velTargets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private currentIdx = 0;

  private restTex: THREE.DataTexture;
  private normalTex: THREE.DataTexture;
  private weightsTex: THREE.DataTexture;

  private simScene: THREE.Scene;
  private simCamera: THREE.OrthographicCamera;
  private simMesh: THREE.Mesh;

  private velMaterial: THREE.ShaderMaterial;
  private posMaterial: THREE.ShaderMaterial;

  constructor(gl: THREE.WebGLRenderer, data: HumanParticleData) {
    this.texSize = data.texSize;
    this.count = data.count;

    // Choose FloatType if supported, otherwise HalfFloatType
    const isWebGL2 = gl.capabilities.isWebGL2;
    const hasFloatExt =
      isWebGL2 &&
      (gl.extensions.has('EXT_color_buffer_float') ||
        Boolean(gl.getContext().getExtension('EXT_color_buffer_float')));

    const type = hasFloatExt ? THREE.FloatType : THREE.HalfFloatType;

    const rtOptions: THREE.RenderTargetOptions = {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type,
      depthBuffer: false,
      stencilBuffer: false,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    };

    this.posTargets = [
      new THREE.WebGLRenderTarget(this.texSize, this.texSize, rtOptions),
      new THREE.WebGLRenderTarget(this.texSize, this.texSize, rtOptions),
    ];
    this.velTargets = [
      new THREE.WebGLRenderTarget(this.texSize, this.texSize, rtOptions),
      new THREE.WebGLRenderTarget(this.texSize, this.texSize, rtOptions),
    ];

    this.restTex = this.createDataTexture(data.restPositions);
    this.normalTex = this.createDataTexture(data.normals);
    this.weightsTex = this.createDataTexture(data.weights);

    // Initialize position & velocity FBOs with rest positions & zero velocity
    const zeroVel = new Float32Array(this.texSize * this.texSize * 4);
    const initPosTex = this.createDataTexture(data.restPositions);
    const initVelTex = this.createDataTexture(zeroVel);

    this.simScene = new THREE.Scene();
    this.simCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const quadGeo = new THREE.PlaneGeometry(2, 2);

    // Copy initial raw float data into ping-pong targets without clamping or color conversion
    const copyMat = new THREE.ShaderMaterial({
      vertexShader: simVertexShader,
      fragmentShader: `
        precision highp float;
        uniform sampler2D tInit;
        varying vec2 vUv;
        void main() {
          gl_FragColor = texture2D(tInit, vUv);
        }
      `,
      uniforms: { tInit: { value: initPosTex } },
      depthTest: false,
      depthWrite: false,
    });
    this.simMesh = new THREE.Mesh(quadGeo, copyMat);
    this.simScene.add(this.simMesh);

    const prevTarget = gl.getRenderTarget();
    gl.setRenderTarget(this.posTargets[0]);
    gl.render(this.simScene, this.simCamera);
    gl.setRenderTarget(this.posTargets[1]);
    gl.render(this.simScene, this.simCamera);

    copyMat.uniforms.tInit.value = initVelTex;
    gl.setRenderTarget(this.velTargets[0]);
    gl.render(this.simScene, this.simCamera);
    gl.setRenderTarget(this.velTargets[1]);
    gl.render(this.simScene, this.simCamera);

    gl.setRenderTarget(prevTarget);
    copyMat.dispose();
    initPosTex.dispose();
    initVelTex.dispose();

    // Simulation ShaderMaterials
    this.velMaterial = new THREE.ShaderMaterial({
      vertexShader: simVertexShader,
      fragmentShader: velocityFragmentShader,
      uniforms: {
        tPosition: { value: this.posTargets[0].texture },
        tVelocity: { value: this.velTargets[0].texture },
        tRest: { value: this.restTex },
        tNormal: { value: this.normalTex },
        tWeights: { value: this.weightsTex },
        uTime: { value: 0 },
        uDt: { value: 0.016 },
        uCursor3D: { value: new THREE.Vector3(0, 0, 10) },
        uCursorVel3D: { value: new THREE.Vector3() },
        uCursorSpeed: { value: 0 },
        uCursorActive: { value: 0 },
        uCursorStrength: { value: 1.0 },
        uForceMode: { value: 0.0 },
        uScatterPulse: { value: 0.0 },
        uHeadRot: { value: new THREE.Vector2() },
        uNeckRot: { value: new THREE.Vector2() },
        uTorsoRot: { value: new THREE.Vector2() },
      },
    });

    this.posMaterial = new THREE.ShaderMaterial({
      vertexShader: simVertexShader,
      fragmentShader: positionFragmentShader,
      uniforms: {
        tPosition: { value: this.posTargets[0].texture },
        tVelocity: { value: this.velTargets[1].texture },
        tRest: { value: this.restTex },
        tWeights: { value: this.weightsTex },
        uTime: { value: 0 },
        uDt: { value: 0.016 },
        uCursor3D: { value: new THREE.Vector3(0, 0, 10) },
        uCursorSpeed: { value: 0 },
        uCursorActive: { value: 0 },
        uCursorStrength: { value: 1.0 },
        uForceMode: { value: 0.0 },
        uScatterPulse: { value: 0.0 },
        uHeadRot: { value: new THREE.Vector2() },
        uNeckRot: { value: new THREE.Vector2() },
        uTorsoRot: { value: new THREE.Vector2() },
      },
    });
  }

  private createDataTexture(data: Float32Array): THREE.DataTexture {
    const tex = new THREE.DataTexture(
      data,
      this.texSize,
      this.texSize,
      THREE.RGBAFormat,
      THREE.FloatType
    );
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    return tex;
  }

  updateTargetData(data: HumanParticleData) {
    (this.restTex.image.data as Float32Array).set(data.restPositions);
    this.restTex.needsUpdate = true;
    (this.normalTex.image.data as Float32Array).set(data.normals);
    this.normalTex.needsUpdate = true;
    (this.weightsTex.image.data as Float32Array).set(data.weights);
    this.weightsTex.needsUpdate = true;
  }

  step(
    gl: THREE.WebGLRenderer,
    time: number,
    dt: number,
    cursor3D: THREE.Vector3,
    cursorVel3D: THREE.Vector3,
    cursorSpeed: number,
    cursorActive: number,
    cursorStrength: number,
    forceMode: number,
    scatterPulse: number,
    headRot: THREE.Vector2,
    neckRot: THREE.Vector2,
    torsoRot: THREE.Vector2
  ) {
    const readIdx = this.currentIdx;
    const writeIdx = 1 - this.currentIdx;

    const prevTarget = gl.getRenderTarget();

    // 1. Velocity pass
    const vu = this.velMaterial.uniforms;
    vu.tPosition.value = this.posTargets[readIdx].texture;
    vu.tVelocity.value = this.velTargets[readIdx].texture;
    vu.uTime.value = time;
    vu.uDt.value = dt;
    vu.uCursor3D.value.copy(cursor3D);
    vu.uCursorVel3D.value.copy(cursorVel3D);
    vu.uCursorSpeed.value = cursorSpeed;
    vu.uCursorActive.value = cursorActive;
    vu.uCursorStrength.value = cursorStrength;
    vu.uForceMode.value = forceMode;
    vu.uScatterPulse.value = scatterPulse;
    vu.uHeadRot.value.copy(headRot);
    vu.uNeckRot.value.copy(neckRot);
    vu.uTorsoRot.value.copy(torsoRot);

    this.simMesh.material = this.velMaterial;
    gl.setRenderTarget(this.velTargets[writeIdx]);
    gl.render(this.simScene, this.simCamera);

    // 2. Position pass
    const pu = this.posMaterial.uniforms;
    pu.tPosition.value = this.posTargets[readIdx].texture;
    pu.tVelocity.value = this.velTargets[writeIdx].texture;
    pu.uTime.value = time;
    pu.uDt.value = dt;
    pu.uCursor3D.value.copy(cursor3D);
    pu.uCursorSpeed.value = cursorSpeed;
    pu.uCursorActive.value = cursorActive;
    pu.uCursorStrength.value = cursorStrength;
    pu.uHeadRot.value.copy(headRot);
    pu.uNeckRot.value.copy(neckRot);
    pu.uTorsoRot.value.copy(torsoRot);

    this.simMesh.material = this.posMaterial;
    gl.setRenderTarget(this.posTargets[writeIdx]);
    gl.render(this.simScene, this.simCamera);

    gl.setRenderTarget(prevTarget);
    this.currentIdx = writeIdx;
  }

  get currentPositionTexture(): THREE.Texture {
    return this.posTargets[this.currentIdx].texture;
  }

  get currentVelocityTexture(): THREE.Texture {
    return this.velTargets[this.currentIdx].texture;
  }

  get normalTexture(): THREE.Texture {
    return this.normalTex;
  }

  get weightsTexture(): THREE.Texture {
    return this.weightsTex;
  }

  dispose() {
    this.posTargets[0].dispose();
    this.posTargets[1].dispose();
    this.velTargets[0].dispose();
    this.velTargets[1].dispose();
    this.restTex.dispose();
    this.normalTex.dispose();
    this.weightsTex.dispose();
    this.velMaterial.dispose();
    this.posMaterial.dispose();
    this.simMesh.geometry.dispose();
  }
}

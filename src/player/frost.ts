import gsap from "gsap";
import {
  Color,
  Mesh,
  PlaneGeometry,
  RepeatWrapping,
  ShaderMaterial,
  Vector2,
  type PerspectiveCamera,
  type Texture,
} from "three";

const DISTANCE = 0.5;
/** Half the size of the plane, large enough for the widest headset. */
const REACH = 1.4;
/** Where the edge of the view is taken to be in VR, which has no clear one. */
const VR_EDGE = 0.55;

/**
 * Ice that grows over the player's view from its edges, and melts again. Like
 * PlayerScreen it is part of the scene, so that it also works in VR.
 */
export class Frost {
  private readonly camera: PerspectiveCamera;
  private readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly uniforms = {
    map: { value: null as Texture | null },
    /** From 0, no ice, to 1, nothing but ice. */
    amount: { value: 0 },
    /** From the middle to the edges of the plane, and of the view. */
    plane: { value: new Vector2(REACH, REACH) },
    view: { value: new Vector2(1, 1) },
    thin: { value: new Color("#5f7c92") },
    thick: { value: new Color("#eaf6ff") },
  };

  constructor(camera: PerspectiveCamera) {
    this.camera = camera;
    this.mesh = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader,
        fragmentShader,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh.position.z = -DISTANCE;
    this.mesh.renderOrder = 1e5 - 1; // just below PlayerScreen
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    camera.add(this.mesh);
  }

  /** Made by tools/frost.mjs. Without it the ice has no crystals. */
  setPicture(texture: Texture): void {
    texture.wrapS = RepeatWrapping; // along the edge
    this.uniforms.map.value = texture;
  }

  /** Cover the whole view. */
  async grow(seconds: number): Promise<void> {
    await this.change(1, seconds, "power1.in");
  }

  async melt(seconds: number): Promise<void> {
    await this.change(0, seconds, "power1.out");
  }

  update(presenting: boolean): void {
    if (!this.mesh.visible) return;
    const { plane, view } = this.uniforms;
    if (presenting) {
      view.value.setScalar(VR_EDGE);
      plane.value.setScalar(REACH);
    } else {
      const halfHeight = DISTANCE * Math.tan((this.camera.fov * Math.PI) / 360);
      view.value.set(halfHeight * this.camera.aspect, halfHeight);
      plane.value.copy(view.value).multiplyScalar(1.02);
    }
  }

  private async change(amount: number, duration: number, ease: string): Promise<void> {
    this.mesh.visible = true;
    await gsap.to(this.uniforms.amount, {
      value: amount,
      duration,
      ease,
      overwrite: true,
    });
    this.mesh.visible = this.uniforms.amount.value > 0;
  }
}

const vertexShader = /* glsl */ `
  uniform vec2 plane;
  varying vec2 vPlace;
  void main() {
    vPlace = position.xy * plane;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vPlace, 0.0, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D map;
  uniform float amount;
  uniform vec2 view;
  uniform vec3 thin;
  uniform vec3 thick;
  varying vec2 vPlace;

  // The ice that grows from one edge: when it gets here, and its crystals. Both
  // measures are in halves of the view's shorter side.
  vec2 iceFrom(float along, float inwards, float fromCorner) {
    vec2 ice = sRGBTransferOETF(texture2D(map, vec2(along * 0.5, abs(inwards)))).rg;
    // Corners have two cold sides
    ice.r *= mix(0.55, 1.0, smoothstep(0.0, 1.0, fromCorner));
    // The picture ends in the middle. Outside the view, in VR, all is frozen.
    ice.r += max(inwards - 1.0, 0.0);
    return inwards < 0.0 ? vec2(0.0, ice.g) : ice;
  }

  void main() {
    float unit = min(view.x, view.y);
    vec2 place = vPlace / unit;
    vec2 low = (view + vPlace) / unit; // from the left and the bottom
    vec2 high = (view - vPlace) / unit; // from the right and the top
    vec2 near = min(low, high);
    // Where two sides meet, the ice that came first stays
    vec2 ice = iceFrom(place.x, low.y, near.x);
    vec2 other = iceFrom(0.7 - place.x, high.y, near.x);
    if (other.r < ice.r) ice = other;
    other = iceFrom(1.1 - place.y, low.x, near.y);
    if (other.r < ice.r) ice = other;
    other = iceFrom(1.6 + place.y, high.x, near.y);
    if (other.r < ice.r) ice = other;

    float age = amount * 1.55 - ice.r;
    float covered = smoothstep(0.0, 0.03, age);
    float solid = smoothstep(0.05, 0.5, age);
    gl_FragColor = vec4(
      mix(thin, thick, clamp(ice.g * 0.95 + solid * 0.3, 0.0, 1.0)),
      covered * mix(0.15 + 0.8 * ice.g, 1.0, solid)
    );
    #include <colorspace_fragment>
  }
`;

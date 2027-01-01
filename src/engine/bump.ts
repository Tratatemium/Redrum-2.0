/**
 * For shaders that work out a relief themselves. `bumped` tilts a normal by how much
 * the height of the surface, in metres, changes towards the next pixel on the screen.
 */
export const BUMP = `
  vec3 bumped(vec3 normal, vec2 change, float facing) {
    vec3 right = dFdx(-vViewPosition);
    vec3 up = dFdy(-vViewPosition);
    vec3 a = cross(up, normal);
    vec3 b = cross(normal, right);
    float area = dot(right, a) * facing;
    return normalize(abs(area) * normal - sign(area) * (change.x * a + change.y * b));
  }
  /** How the red channel of a picture changes towards the next pixel. */
  vec2 slope(sampler2D picture, vec2 place, float here) {
    return vec2(texture2D(picture, place + dFdx(place)).r - here,
      texture2D(picture, place + dFdy(place)).r - here);
  }`;

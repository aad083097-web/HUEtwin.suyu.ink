// Typical storeys are about three metres. Allow for the landing capsule's skin.
export function fallDamage(metres) {
  if (metres >= 8.7) return 100;
  if (metres >= 5.7) return 80;
  if (metres >= 2.7) return 30;
  return 0;
}

// Model dimensions in campus meters.
export const BICYCLE_WHEEL_RADIUS = .29 + .031;
export const BICYCLE_STEP_HEIGHT = 2 * BICYCLE_WHEEL_RADIUS;
export const REAR_AXLE_Z = .61;
export const FRONT_AXLE_Z = -.65;
export const BIKE_WHEELBASE = REAR_AXLE_Z - FRONT_AXLE_Z;
export const BIKE_SEAT_Z = .08;
export const BIKE_SEAT_Y = .963;
export const BIKE_SEAT_HEIGHT = .047;
export const BIKE_SEAT_TOP = BIKE_SEAT_Y + BIKE_SEAT_HEIGHT / 2;
export const CRANK_Y = .43;
export const CRANK_Z = -.01;
export const PEDAL_RADIUS = .145;
export const PEDAL_SIDE = .18;
export const PEDAL_THICKNESS = .032;
export const STEER_PIVOT_Z = -.47;
export const GRIP_SIDE = .255;
export const GRIP_Y = 1.09;
export const GRIP_Z = -.41;

export const BICYCLE_RIG = {
  radius: BICYCLE_WHEEL_RADIUS, front: FRONT_AXLE_Z, rear: REAR_AXLE_Z, steer: STEER_PIVOT_Z,
  seatY: BIKE_SEAT_TOP, seatZ: BIKE_SEAT_Z, gripX: GRIP_SIDE, gripY: GRIP_Y, gripZ: GRIP_Z,
};

export const SCOOTER_RIG = {
  radius: .231, front: -.604, rear: .555, steer: -.40,
  seatY: .854, seatZ: .34, gripX: .264, gripY: 1.184, gripZ: -.373,
  footX: .091, footY: .366, footZ: -.040,
};

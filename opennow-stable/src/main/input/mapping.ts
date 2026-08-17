export interface ControllerMapping {
  vendorId: number;
  productId: number;
  name: string;
  axes: AxisMapping[];
  buttons: ButtonMapping[];
  deadzone: number;
}

export interface AxisMapping {
  index: number;
  name: string;
  invert: boolean;
  deadzone: number;
  sensitivity: number;
  range: [number, number];
}

export interface ButtonMapping {
  index: number;
  name: string;
  remapTo?: number;
}

export interface CalibrationState {
  rawMin: [number, number, number, number];
  rawMax: [number, number, number, number];
  rawCenter: [number, number, number, number];
  completed: boolean;
}

export const DEFAULT_DEADZONE = 0.15;
export const DEFAULT_SENSITIVITY = 1.0;

const BUILT_IN_MAPPINGS: ControllerMapping[] = [
  {
    vendorId: 0x045e,
    productId: 0x028e,
    name: "Xbox 360 Controller",
    axes: [
      { index: 0, name: "Left Stick X", invert: false, deadzone: DEFAULT_DEADZONE, sensitivity: 1.0, range: [-32768, 32767] },
      { index: 1, name: "Left Stick Y", invert: true, deadzone: DEFAULT_DEADZONE, sensitivity: 1.0, range: [-32768, 32767] },
      { index: 2, name: "Right Stick X", invert: false, deadzone: DEFAULT_DEADZONE, sensitivity: 1.0, range: [-32768, 32767] },
      { index: 3, name: "Right Stick Y", invert: true, deadzone: DEFAULT_DEADZONE, sensitivity: 1.0, range: [-32768, 32767] },
      { index: 4, name: "Left Trigger", invert: false, deadzone: 0, sensitivity: 1.0, range: [0, 1023] },
      { index: 5, name: "Right Trigger", invert: false, deadzone: 0, sensitivity: 1.0, range: [0, 1023] },
    ],
    buttons: [
      { index: 0, name: "A" },
      { index: 1, name: "B" },
      { index: 2, name: "X" },
      { index: 3, name: "Y" },
      { index: 4, name: "LB" },
      { index: 5, name: "RB" },
      { index: 6, name: "Back" },
      { index: 7, name: "Start" },
      { index: 8, name: "Left Stick" },
      { index: 9, name: "Right Stick" },
    ],
    deadzone: DEFAULT_DEADZONE,
  },
  {
    vendorId: 0x054c,
    productId: 0x09cc,
    name: "DualShock 4",
    axes: [
      { index: 0, name: "Left Stick X", invert: false, deadzone: DEFAULT_DEADZONE, sensitivity: 1.0, range: [-32768, 32767] },
      { index: 1, name: "Left Stick Y", invert: true, deadzone: DEFAULT_DEADZONE, sensitivity: 1.0, range: [-32768, 32767] },
      { index: 2, name: "Right Stick X", invert: false, deadzone: DEFAULT_DEADZONE, sensitivity: 1.0, range: [-32768, 32767] },
      { index: 3, name: "Right Stick Y", invert: true, deadzone: DEFAULT_DEADZONE, sensitivity: 1.0, range: [-32768, 32767] },
      { index: 4, name: "L2", invert: false, deadzone: 0, sensitivity: 1.0, range: [0, 255] },
      { index: 5, name: "R2", invert: false, deadzone: 0, sensitivity: 1.0, range: [0, 255] },
    ],
    buttons: [
      { index: 0, name: "Cross" },
      { index: 1, name: "Circle" },
      { index: 2, name: "Square" },
      { index: 3, name: "Triangle" },
      { index: 4, name: "L1" },
      { index: 5, name: "R1" },
      { index: 6, name: "Share" },
      { index: 7, name: "Options" },
      { index: 8, name: "L3" },
      { index: 9, name: "R3" },
      { index: 10, name: "Touchpad" },
    ],
    deadzone: DEFAULT_DEADZONE,
  },
];

const userMappings = new Map<string, ControllerMapping>();

export function getMapping(vendorId: number, productId: number): ControllerMapping {
  const key = `${vendorId}:${productId}`;
  const user = userMappings.get(key);
  if (user) return user;

  return BUILT_IN_MAPPINGS.find(
    (m) => m.vendorId === vendorId && m.productId === productId,
  ) ?? {
    vendorId,
    productId,
    name: `Unknown (${vendorId.toString(16)}:${productId.toString(16)})`,
    axes: [],
    buttons: [],
    deadzone: DEFAULT_DEADZONE,
  };
}

export function setUserMapping(vendorId: number, productId: number, mapping: ControllerMapping): void {
  const key = `${vendorId}:${productId}`;
  userMappings.set(key, mapping);
}

export function removeUserMapping(vendorId: number, productId: number): void {
  const key = `${vendorId}:${productId}`;
  userMappings.delete(key);
}

export function applyDeadzone(value: number, deadzone: number): number {
  const abs = Math.abs(value);
  if (abs < deadzone) return 0;
  const mapped = (abs - deadzone) / (1 - deadzone);
  return Math.sign(value) * Math.min(1, Math.max(0, mapped));
}

export function applySensitivity(value: number, sensitivity: number): number {
  const sign = Math.sign(value);
  const abs = Math.abs(value);
  const powered = Math.pow(abs, 1 / Math.max(0.1, sensitivity));
  return sign * Math.min(1, powered);
}

export function normalizeAxisValue(raw: number, range: [number, number]): number {
  const [min, max] = range;
  const mid = (min + max) / 2;
  const half = (max - min) / 2;
  if (half === 0) return 0;
  return (raw - mid) / half;
}

export function processAxis(raw: number, mapping: AxisMapping): number {
  let value = normalizeAxisValue(raw, mapping.range);
  if (mapping.invert) value = -value;
  value = applyDeadzone(value, mapping.deadzone);
  value = applySensitivity(value, mapping.sensitivity);
  return value;
}

export function createCalibrationState(): CalibrationState {
  return {
    rawMin: [32767, 32767, 32767, 32767],
    rawMax: [-32768, -32768, -32768, -32768],
    rawCenter: [0, 0, 0, 0],
    completed: false,
  };
}

export function updateCalibration(
  state: CalibrationState,
  axisValues: [number, number, number, number],
): CalibrationState {
  return {
    rawMin: [
      Math.min(state.rawMin[0], axisValues[0]),
      Math.min(state.rawMin[1], axisValues[1]),
      Math.min(state.rawMin[2], axisValues[2]),
      Math.min(state.rawMin[3], axisValues[3]),
    ],
    rawMax: [
      Math.max(state.rawMax[0], axisValues[0]),
      Math.max(state.rawMax[1], axisValues[1]),
      Math.max(state.rawMax[2], axisValues[2]),
      Math.max(state.rawMax[3], axisValues[3]),
    ],
    rawCenter: axisValues,
    completed: state.completed,
  };
}

export function finalizeCalibration(state: CalibrationState): CalibrationState {
  return { ...state, completed: true };
}

export function mappingFromCalibration(
  vendorId: number,
  productId: number,
  name: string,
  cal: CalibrationState,
): ControllerMapping {
  const buildAxis = (index: number, axisName: string, invert: boolean): AxisMapping => ({
    index,
    name: axisName,
    invert,
    deadzone: DEFAULT_DEADZONE,
    sensitivity: 1.0,
    range: [cal.rawMin[index], cal.rawMax[index]],
  });

  return {
    vendorId,
    productId,
    name,
    axes: [
      buildAxis(0, "Left Stick X", false),
      buildAxis(1, "Left Stick Y", true),
      buildAxis(2, "Right Stick X", false),
      buildAxis(3, "Right Stick Y", true),
    ],
    buttons: [],
    deadzone: DEFAULT_DEADZONE,
  };
}

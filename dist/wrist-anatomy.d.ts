export type Quat = {
    x: number;
    y: number;
    z: number;
    w: number;
};
/** The three wrist joints, in chain order. Keys are the descriptor's shorts. */
export declare const WRIST_JOINTS: readonly ["forearm_yaw", "wrist_pitch", "wrist_roll"];
export type WristJoint = (typeof WRIST_JOINTS)[number];
/** Wrist angles in radians, keyed by joint short. */
export type WristAngles = Record<WristJoint, number>;
export declare const GRIP_TO_FOREARM: Quat;
export type WristDecomposition = {
    /** Joint angles, radians, relative to the reference orientation. */
    angles: WristAngles;
    /**
     * True when the decomposition passed within ~6° of the flexion pole, where
     * pronation and deviation are not separable. The caller should hold its last
     * good values for those two rather than trusting these.
     */
    gimbal: boolean;
};
/**
 * Decompose a hand orientation into the robot's three wrist angles.
 *
 * `hand` and `reference` are both grip-space orientations in the SAME parent
 * space (WebXR reference space). The result is the rotation from `reference` to
 * `hand`, expressed as the robot's Z-Y-X wrist chain.
 *
 * Pure: no state, no accumulation. Feeding the same pair always yields the same
 * angles, which is what makes this immune to the drift and ratchet failures of
 * the delta-integrating path it replaces.
 */
export declare function wristAngles(hand: Quat, reference: Quat): WristDecomposition;
/**
 * Compose absolute joint targets from a clutch anchor and a hand delta.
 *
 * `anchor` is the robot's MEASURED wrist angles at the moment the clutch
 * engaged. Anchoring rather than mapping absolutely is what stops the arm
 * lurching on the first frame — sendAction applies targets with no server-side
 * slew, so an unanchored first target would snap the wrist from wherever the
 * robot was to wherever the operator's hand happened to be. It also dissolves
 * the "controller held aloft is not the robot's zero" problem without any
 * hard-coded ready offset on either side: the correspondence is established
 * wherever the operator clutches.
 *
 * Anchoring costs nothing that matters here. The delta is recomputed from the
 * current quaternion every frame, never accumulated, so this is still absolute
 * control — the anchor is captured once, not integrated.
 */
export declare function wristTargets(anchor: WristAngles, delta: WristAngles, limits?: Partial<Record<WristJoint, readonly [number, number]>>): WristAngles;
export declare const HUMAN_ROM_RAD: WristAngles;
/** Per-axis amplification from human ROM to joint range. 1 = strict 1:1. */
export declare const WRIST_GAIN: WristAngles;
/**
 * Scale a decomposed hand delta by the per-axis ROM gain.
 *
 * Deliberately separate from wristTargets: composing an anchor with a delta is
 * kinematics and belongs to the robot, whereas how far a human gesture should
 * throw a joint is CONTROL POLICY and belongs to this client. Keeping them apart
 * means the gain can be retuned, or set to all-ones for a strict anatomical
 * mirror, without touching the geometry.
 */
export declare function applyRomGain(angles: WristAngles, gain?: WristAngles): WristAngles;
/** Zero angles — the identity decomposition, and the value at clutch engage. */
export declare function zeroWristAngles(): WristAngles;
//# sourceMappingURL=wrist-anatomy.d.ts.map
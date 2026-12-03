import { type ArmQ } from "./arm-kinematics";
import { WRIST_JOINTS, type WristAngles } from "./wrist-anatomy";
/** Row-major 3x3 rotation. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];
export declare function mul(a: Mat3, b: Mat3): Mat3;
export declare function transpose(a: Mat3): Mat3;
export declare function rx(t: number): Mat3;
export declare function ry(t: number): Mat3;
export declare function rz(t: number): Mat3;
export type Quat4 = [number, number, number, number];
/**
 * Rotation from `anchor` to `now` in the parent (VR reference) frame,
 * now * anchor^-1, on the quaternion hemisphere continuous with `prev`. The sign
 * choice matters only once gain != 1: q and -q are the same rotation, but scaled
 * they are not, and picking the shortest arc every frame would make a hand that
 * turns past 180 degrees from the clutch flip the magnified target.
 */
export declare function handDelta(now: Quat4, anchor: Quat4, prev: Quat4 | null): Quat4;
/** Same axis, angle multiplied by `gain`. The angle is read in [0, 2pi) without
 *  forcing w >= 0, so it stays continuous with handDelta's hemisphere. */
export declare function scaleRotation(q: Quat4, gain: number): Quat4;
/** WebXR quaternion [x, y, z, w] to a rotation matrix. */
export declare function quatToMat(q: readonly [number, number, number, number]): Mat3;
/**
 * The VR-reference-to-robot frame change at control yaw `yaw`. Same mapping as
 * armAbsolute: robot x = -(sin*vx + cos*vz), y = -(cos*vx - sin*vz), z = vy.
 * A proper rotation (det +1), so it conjugates rotations without mirroring.
 */
export declare function vrToRobot(yaw: number): Mat3;
/**
 * Rotation of the forearm_yaw joint's parent frame (elbow_pitch_link) in the
 * arm-mount frame, from the four proximal joints. Same chain arm-kinematics.ts
 * uses for the wrist point: Rz(pi) Ry(q1) Rx(q2 - sign*pi/2) Rz(q3) Ry(q4).
 * `sign` is arm-kinematics' sideSign (+1 left, -1 right).
 */
export declare function forearmRotation(q: ArmQ, sign: number): Mat3;
/** wrist_roll_link rotation in the arm-mount frame. The gripper is a fixed
 *  offset from this, which cancels out of every delta below. */
export declare function toolRotation(q: ArmQ, w: WristAngles, sign: number): Mat3;
type Limits = Partial<Record<(typeof WRIST_JOINTS)[number], readonly [number, number]>>;
export type WristSolution = {
    /** Joint targets to command: `free`, clamped to the limits. */
    angles: WristAngles;
    /** The continuous, UNCLAMPED solution. Feed this back as `prev` next frame. */
    free: WristAngles;
    /** True within ~6 deg of the flexion pole (diagnostic). */
    gimbal: boolean;
};
/**
 * The wrist joints that put the tool at `target`, given the forearm the arm is
 * in, found by damped least squares starting from `prev`.
 *
 * Two properties matter, both found in review (2026-11-02):
 *
 *  - CONTINUITY THROUGH THE POLE. A closed-form Z-Y-X split has to special-case
 *    the flexion pole, and freezing forearm_yaw there let the frozen value snap
 *    to the true one on the frame the wrist left the pole. Stepping from the
 *    previous solution follows the one continuous solution straight through it.
 *  - NO WRAP AT A LIMIT. `prev` is the UNCLAMPED solution, and only the output
 *    is clamped. Re-solving from a clamped value and re-wrapping to it let a
 *    joint pushed half a turn past its limit jump to the OPPOSITE limit. Now
 *    the joint holds at the limit and comes off it exactly when the hand
 *    returns, while the other joints keep their true values.
 */
export declare function solveWrist(forearm: Mat3, target: Mat3, prev: WristAngles, limits?: Limits): WristSolution;
/**
 * The tool orientation the hand is asking for: the anchored tool, rotated in the
 * robot frame by `delta` (handDelta, already scaled), with C taken at the
 * control yaw captured on the clutch edge.
 */
export declare function targetTool(anchorTool: Mat3, delta: Quat4, controlYaw: number): Mat3;
export {};
//# sourceMappingURL=wrist-ik.d.ts.map
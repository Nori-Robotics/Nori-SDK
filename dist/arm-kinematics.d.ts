export type Vec3 = [number, number, number];
export type ArmQ = [number, number, number, number];
export declare const UPPER_ARM_M = 0.18236;
export declare const FOREARM_M = 0.1612;
/** The four joints this solver places, in chain order. */
export declare const SOLVED_JOINTS: readonly ["shoulder_pitch", "shoulder_roll", "bicep_yaw", "elbow_pitch"];
/** +1 for the left arm, -1 for the right. The right mirrors in Y exactly. */
export declare function sideSign(side: string): number;
/**
 * Largest physical travel any joint must make between two configurations.
 *
 * NOT wrapped: shoulder_pitch and bicep_yaw are limited to exactly +/-pi, so a
 * joint cannot take the short way round. Measuring this with a wrap let a
 * 6.2 rad sweep through the continuity ceiling on hardware.
 */
export declare function jointDistance(a: readonly number[], b: readonly number[]): number;
/**
 * S, where the pitch and roll axes meet, in the arm-mount frame. Invariant in
 * q: the roll joint's origin sits ON the pitch axis, so q1 does not move it.
 */
export declare function shoulderPoint(sign?: number): Vec3;
/**
 * Elbow position for a wrist-point target and swivel, or null if out of reach.
 * The elbow lies on a circle about the shoulder->target axis; the swivel picks
 * a point on it. This is the arm's ONE redundant DOF.
 */
export declare function elbowPosition(target: Vec3, swivel: number, sign?: number): Vec3 | null;
/**
 * (q1, q2, q3, q4) placing the WRIST POINT at target, or null.
 *
 * Both halves have a mirror solution -- (q1+pi, -q2) and (q3+pi, -q4) reproduce
 * the same geometry -- giving four candidates. Most fall outside the URDF
 * limits; among the survivors the one NEAREST `seed` is returned, and that is
 * what makes consecutive calls continuous instead of hopping between mirror
 * configurations. Branch-hopping is exactly what KDL's random restarts did.
 */
export declare function solveWristPoint(target: Vec3, swivel?: number, seed?: ArmQ | null, sign?: number, limits?: readonly (readonly [number, number])[]): ArmQ | null;
export declare const MAX_JOINT_SPEED_RAD_S = 2;
/** Smoothed swivel state. Call solve() once per control tick. */
export declare class SwivelTracker {
    value: number;
    sign: number;
    /** Set when solve() refuses: the smallest joint jump any candidate needed. */
    blockedBy: number | null;
    constructor(initial?: number, sign?: number);
    reset(value?: number): void;
    /**
     * Best (joints, swivel) for this tick, or null if nothing solves. Tries the
     * rate-limited swivel first, then walks outward. The result is latched, so
     * the next tick starts where this one ended rather than snapping back to
     * `preferred` and re-hopping.
     */
    solve(target: Vec3, preferred: number, dt: number, seed?: ArmQ | null, limits?: readonly (readonly [number, number])[]): {
        q: ArmQ;
        swivel: number;
    } | null;
}
/** Elbow position for the first two joints. Independent of q3 -- the property
 *  that makes the shoulder effectively spherical. */
export declare function elbowPoint(q1: number, q2: number, sign?: number): Vec3;
/** Wrist-point position for the four solved joints. Independent of the three
 *  wrist joints, which is what lets the operator drive them freely. */
export declare function wristPoint(q1: number, q2: number, q3: number, q4: number, sign?: number): Vec3;
/** The swivel angle a configuration is already in. Seeding SwivelTracker with
 *  this keeps the elbow where it is instead of snapping to a nominal swivel the
 *  instant the operator squeezes the clutch. */
export declare function swivelOf(q: ArmQ, sign?: number): number;
export declare function dampedWristPointStep(seed: ArmQ, target: Vec3, maxStep: number, sign?: number, limits?: readonly (readonly [number, number])[]): ArmQ;
//# sourceMappingURL=arm-kinematics.d.ts.map
import type { RemoteTeleop, RobotDescriptor } from "./teleop";
/** Wrist offsets, degrees, for the LEFT arm. The right arm mirrors. */
export declare const READY_WRIST_DEG: {
    readonly forearm_yaw: -80;
    readonly wrist_roll: 80;
};
/**
 * Normalized [-100,100] value for a joint angle in radians, using the robot's
 * own calibrated bounds. Returns null when the descriptor cannot place it —
 * guessing a normalized target would command an arbitrary real angle.
 */
export declare function normalizeJoint(descriptor: RobotDescriptor | null | undefined, key: string, radians: number): number | null;
/**
 * Command both wrists to the ready offset. Returns the keys actually sent.
 *
 * No-ops when the robot is not armed (the gateway refuses with `not_armed`) or
 * when the descriptor lacks ranges_si, rather than sending a target derived
 * from a guessed range.
 */
export declare function sendReadyWrist(teleop: RemoteTeleop | null, descriptor: RobotDescriptor | null | undefined, arms?: readonly string[]): string[];
//# sourceMappingURL=vr-ready.d.ts.map
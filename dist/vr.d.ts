import type { ExternalJog, RobotDescriptor } from "./teleop";
import { type WristAngles } from "./wrist-anatomy";
import { type ArmQ } from "./arm-kinematics";
export interface VrControllerFrame {
    position: [number, number, number] | null;
    orientation?: [number, number, number, number] | null;
    trigger: number;
    squeeze: number;
    thumbstick: {
        x: number;
        y: number;
    };
}
export interface VrControls {
    leftLiftUp?: boolean;
    leftLiftDown?: boolean;
    rightLiftUp?: boolean;
    rightLiftDown?: boolean;
    estop?: boolean;
}
export interface VrFrame {
    left?: VrControllerFrame | null;
    right?: VrControllerFrame | null;
    controls?: VrControls;
}
export interface Steps {
    xy: number;
    taskDeg: number;
    wristDeg: number;
}
export interface VrMapResult {
    jog: ExternalJog | null;
    estop: boolean;
    action: Record<string, number>;
}
export interface VrTuning {
    sensitivity?: number;
    gripperOpenRate?: number;
    wristGain?: number;
}
export declare function resolveTuning(t?: VrTuning): Required<VrTuning>;
export declare class VrJogMapper {
    private readonly left;
    private readonly right;
    private estopPrev;
    private tuning;
    private gripperPos;
    private measured;
    private controlYaw;
    private cartesian;
    private descriptor;
    private frameDt;
    setDescriptor(descriptor: RobotDescriptor | null | undefined): void;
    private jointRadPerSec;
    private stepsFor;
    get isCartesian(): boolean;
    setControlYaw(yawRad: number): void;
    setTuning(t: VrTuning): void;
    setMeasured(left: {
        wrist: WristAngles;
        q: ArmQ;
    } | null, right: {
        wrist: WristAngles;
        q: ArmQ;
    } | null): void;
    private wristLimits;
    private armLimits;
    private wristActionFor;
    wristDiag(side: "left" | "right"): {
        hand: WristAngles;
        cmd: WristAngles;
        hold: string;
    };
    setGripperPos(left: number | null, right: number | null): void;
    wristProbe(): {
        left: [number, number, number];
        right: [number, number, number];
    };
    handProbe(): {
        left: [number, number, number];
        right: [number, number, number];
    };
    private trace;
    drainTrace(): string[];
    /** Which way each hand's next gripper squeeze moves the jaws (cartesian). */
    nextGripperDirs(): {
        left: "open" | "close";
        right: "open" | "close";
    };
    engagedArms(): {
        left: boolean;
        right: boolean;
    };
    reclutch(): void;
    map(frame: VrFrame, dtSeconds?: number): VrMapResult;
}
//# sourceMappingURL=vr.d.ts.map
import type { RobotDescriptor, WatchdogProfile } from "../teleop";
export interface MockSimOptions {
    /** Optional fixture identity/epoch; time still comes from handleFrame(nowMs). */
    recordingPrefix?: string;
    recordingEpochMs?: number;
    descriptor?: RobotDescriptor;
    watchdog?: WatchdogProfile;
    initialState?: Record<string, number>;
    protocolVersion?: number;
    seed?: number;
    jogUnitsPerS?: number;
    actionUnitsPerS?: number;
    capabilities?: string[];
    /**
     * Seconds a trip spends in `preparing` before it moves, as a robot whose navigation was
     * not running does (one to three minutes on hardware). Default 0: the trip goes from
     * `starting` to `navigating` on the next tick.
     */
    navigationPrepareS?: number;
    /** False: the robot has no readable saved map, and get_map is refused. Default true. */
    hasMap?: boolean;
}
type Frame = Record<string, unknown>;
export declare class MockDaemonSim {
    readonly descriptor: RobotDescriptor;
    readonly watchdog: WatchdogProfile;
    readonly protocolVersion: number;
    readonly capabilities: string[];
    armed: boolean | null;
    armRequested: boolean | null;
    readonly soundsPlayed: string[];
    soundDurationS: number;
    private st;
    private initial;
    private jog;
    private pending;
    private safety;
    private latchReason;
    private wdState;
    private lastControlMs;
    private lastTickMs;
    private moved;
    private rng;
    private readonly jogRate;
    private readonly actionRate;
    private readonly recordingPrefix;
    private readonly recordingEpochMs;
    private readonly idleCurrentMotor;
    constructor(opts?: MockSimOptions);
    ackFrame(): Frame;
    cameraLayoutFrame(): Frame | null;
    daemonStatusFrame(state?: "online" | "offline"): Frame;
    handleFrame(frame: Frame, nowMs: number): Frame[];
    private static readonly REQUEST_HISTORY;
    private static isUuid;
    private rememberReply;
    private navWaypoints;
    private navActive;
    private navLast;
    private readonly navPrepareMs;
    private readonly navHasMap;
    /**
     * False: the robot is not localized on its saved map (navigation is not running, or it
     * is mapping), so no map_pose frames are sent. Set it to rehearse a stale pose.
     */
    localized: boolean;
    private sensorPoseSent;
    private navGoalPose;
    private navPose;
    private navCache;
    private soundCache;
    private handlePlaySound;
    private navMapsSent;
    private readonly navMapSha;
    private sensorLidarHz;
    private sensorImuHz;
    private sensorLidarMaxPoints;
    private sensorPoseHz;
    private sensorLastLidarMs;
    private sensorLastImuMs;
    private sensorLastPoseMs;
    private sensorCache;
    private static readonly MAP_CHUNK;
    private static readonly PLACE_CLEARANCE_M;
    private static readonly PLACE_SNAP_M;
    private static mapCellAt;
    private static mapClearance;
    private placePose;
    private waypointFrame;
    private mapFrames;
    private static wrapYaw;
    private handleNavigation;
    private sensorStatus;
    private handleSensorStream;
    private sensorStamp;
    private lidarFrame;
    private imuFrame;
    private recSessionOpen;
    private recEpisode;
    private recKept;
    private recSeq;
    private recStereo;
    private recReviewRequired;
    private recPending;
    private recDecisions;
    private recReplies;
    private recTask;
    private recCollection;
    private recMetadata;
    /** Metadata-only mock results; no backend uploads or training data are created. */
    readonly keptRecordings: Array<{
        episode_id: string;
        collection_id: string;
        task: string;
        outcome: string;
        recorded_at: string;
    }>;
    private handleRecord;
    private handleRecordInner;
    private epId;
    private handleControl;
    private handlePose;
    private handleCommand;
    tick(nowMs: number): Frame[];
    private integrateJog;
    private slewActions;
    private telemetryFrame;
    state(): Record<string, number>;
    safetyState(): string;
    private actionStatus;
    private clampKey;
    private setJoint;
    private zeroVelocities;
    private noise;
}
export {};
//# sourceMappingURL=sim.d.ts.map
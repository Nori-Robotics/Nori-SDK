export interface SdpPayload {
    type: "offer" | "answer";
    sdp: string;
    session?: string;
}
export interface IcePayload {
    candidate: string;
    sdpMLineIndex: number | null;
    session?: string;
}
export interface RobotHerePayload {
    nonce?: string;
}
export interface NackPayload {
    reason?: "unauthorized" | "robot_held" | (string & {});
    holder?: "task" | "operator" | (string & {});
    tid?: string;
}
export type SignalingState = "open" | "error" | "timeout" | "closed";
export interface SignalingHandlers {
    onSdp: (payload: SdpPayload) => void;
    onIce: (payload: IcePayload) => void;
    onRobotHere: (payload: RobotHerePayload) => void;
    onNack?: (payload: NackPayload) => void;
    onOpen: () => void;
    onState?: (state: SignalingState) => void;
}
export interface ReadyTurn {
    urls: string[];
    username: string;
    credential: string;
}
export interface SignalingTransport {
    connect(handlers: SignalingHandlers): Promise<void>;
    sendReady(payload: {
        mac?: string;
        turn?: ReadyTurn;
        grant?: string;
    }): void;
    sendSdp(payload: SdpPayload): void;
    sendIce(payload: IcePayload): void;
    sendBye(session?: string): void;
    close(): Promise<void>;
    readonly room?: string;
}
//# sourceMappingURL=signaling.d.ts.map
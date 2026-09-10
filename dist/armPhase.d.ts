export declare const TRANSITIONAL: string[];
export declare const NOMINAL: string[];
export declare const isPreparing: (activation: string) => boolean;
export declare const isStuck: (activation: string) => boolean;
export declare function isSettled(target: boolean, armed: boolean, activation: string): boolean;
export declare function motorsLabel(o: {
    pendingTarget: boolean | null;
    armed: boolean;
    activation: string;
    enabled: boolean;
}): string;
//# sourceMappingURL=armPhase.d.ts.map
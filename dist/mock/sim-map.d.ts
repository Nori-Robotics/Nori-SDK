export declare const SIM_MAP_WIDTH = 80;
export declare const SIM_MAP_HEIGHT = 60;
export declare const SIM_MAP_RESOLUTION = 0.05;
export declare const SIM_MAP_ORIGIN: {
    x: number;
    y: number;
};
export declare const SIM_MAP_PNG_BYTES = 118;
export declare const SIM_MAP_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAFAAAAA8CAAAAADUTGJQAAAAPUlEQVR42u3VoQ0AIBAEwSudzkHgPkE9BDNbwNhNmo1SMnsBgcAvYClA4Dtw/wMIBAKBQBsFAoFA4OEVN1trrt9iARWNgwAAAABJRU5ErkJggg==";
/** The value of image pixel (column, row); row 0 is the top. Off the image: unknown. */
export declare function simMapCell(column: number, row: number): 0 | 128 | 255;
//# sourceMappingURL=sim-map.d.ts.map
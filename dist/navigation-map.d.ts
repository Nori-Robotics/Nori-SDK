export declare const MAP_OCCUPIED = 0;
export declare const MAP_UNKNOWN = 128;
export declare const MAP_FREE = 255;
/** A pose on the saved map: metres and radians in the map's frame. */
export interface MapPoint {
    x: number;
    y: number;
    yaw: number;
}
export interface NavigationMap {
    /** Fingerprint of this map; every NavigationStatus carries the active one. */
    mapSha256: string;
    width: number;
    height: number;
    /** Metres per pixel. */
    resolution: number;
    /** Map-frame position of the image's bottom-left corner. */
    origin: {
        x: number;
        y: number;
    };
    /** The PNG file's bytes. In a browser: `new Blob([map.png], {type: "image/png"})`. */
    png: Uint8Array;
}
/**
 * Where a map-frame point falls on the image, for DRAWING: fractional pixels from the
 * image's top-left corner (the canvas convention: +x right, +y DOWN). To ask which cell a
 * point is in, use mapToCell(): flooring this is wrong for a point exactly on a grid line.
 */
export declare function mapToPixel(map: Pick<NavigationMap, "height" | "resolution" | "origin">, x: number, y: number): {
    px: number;
    py: number;
};
/** The map-frame point under a fractional image pixel (the inverse of mapToPixel). */
export declare function pixelToMap(map: Pick<NavigationMap, "height" | "resolution" | "origin">, px: number, py: number): {
    x: number;
    y: number;
};
/**
 * The image cell a map-frame point is in, or null off the image.
 *
 * This is the ROBOT's rule: a point exactly on a grid line belongs to the cell above and to
 * the right of it, so the bottom and left edges of the map are on it and the top and right
 * edges are not. `row` counts from the top of the image, like a canvas.
 */
export declare function mapToCell(map: Pick<NavigationMap, "width" | "height" | "resolution" | "origin">, x: number, y: number): {
    column: number;
    row: number;
} | null;
/** True when a map-frame point lies on the image (by the robot's rule, mapToCell). */
export declare function mapContains(map: Pick<NavigationMap, "width" | "height" | "resolution" | "origin">, x: number, y: number): boolean;
/**
 * Rebuilds one map from its `navigation_map` chunks. The channel is reliable and ordered,
 * but nothing here depends on order: chunks may arrive in any order or twice.
 */
export declare class MapChunkAssembler {
    private parts;
    private total;
    private count;
    /** How many DIFFERENT chunks have arrived. A repeat does not raise it. */
    get received(): number;
    private meta;
    private bytes;
    /**
     * Feed one chunk. Returns the finished map once every chunk has arrived, `null` while
     * more are due, or an Error when the chunks cannot describe one map.
     */
    add(frame: Record<string, unknown>): NavigationMap | null | Error;
}
//# sourceMappingURL=navigation-map.d.ts.map
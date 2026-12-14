// NORI: Additive file (SDK v1 mock mode — docs/sdk_v1_finalization.md item 1).
// MockDaemonSim: a pure, deterministic emulation of the daemon+bridge WIRE BEHAVIOR — the
// frames a client sees, not the physics. It speaks the nori-protocol vocabulary (ack /
// telemetry / action_status, consuming control / command), integrates jog rates into a
// plausible joint state, honors ranges by clamping (the daemon's clamp-don't-reject rule),
// and emulates E-STOP latching and the per-connection watchdog so error paths are testable.
//
// Deliberately NOT kinematically accurate: cylindrical task-space dofs (x/y/pitch) nudge a
// fixed joint mapping so telemetry visibly responds — good enough for UI/3D/dev-loop work,
// never for training or motion validation. Time is caller-supplied (no Date.now/Math.random)
// so tests are reproducible; "randomness" is a seeded LCG.
//
// Environment: pure TS — no DOM, no WebRTC, no timers. Safe to import and unit-test in Node.
// The browser shell around it is mock/robot.ts.
import { SIM_MAP_HEIGHT, SIM_MAP_ORIGIN, SIM_MAP_PNG_BASE64, SIM_MAP_PNG_BYTES, SIM_MAP_RESOLUTION, SIM_MAP_WIDTH, simMapCell, } from "./sim-map";
// The SO101-shaped default: 2 arms x 6 joints, diff base, two lifts, four cameras — mirrors
// the nori-protocol ack golden fixture, extended to the full camera rig.
const ARM_JOINTS = ["shoulder_pan", "shoulder_lift", "elbow_flex", "wrist_flex", "wrist_roll", "gripper"];
function defaultDescriptor() {
    const joints = [];
    const ranges = {};
    for (const side of ["left", "right"]) {
        for (const j of ARM_JOINTS) {
            const key = `${side}_arm_${j}.pos`;
            joints.push(key);
            ranges[key] = j === "gripper" ? [0, 100] : [-100, 100];
        }
    }
    ranges["left_lift.pos"] = [0, 600];
    ranges["right_lift.pos"] = [0, 600];
    return {
        buses: ["bus1", "bus2"],
        joints,
        base: ["x.vel", "theta.vel"],
        aux: ["left_lift", "right_lift"],
        cameras: ["front", "left_wrist", "right_wrist", "overhead"],
        ranges,
    };
}
// Cylindrical task-space dofs the real daemon resolves through IK. The mock maps them onto
// single joints so motion is VISIBLE, with no claim of geometric truth.
const TASK_DOF_TO_JOINT = {
    x: "elbow_flex",
    y: "shoulder_lift",
    pitch: "wrist_flex",
    // Canonical angular-z verb (A3 vocabulary); alias of the deprecated shoulder_pan, which
    // already resolves directly as a joint name (the `key in this.st` branch above the map).
    yaw: "shoulder_pan",
};
export class MockDaemonSim {
    constructor(opts) {
        // Arming (command arm / disarm): null until a client uses it, then reported on
        // daemon_status like the A3 gateway.
        this.armed = null;
        this.armRequested = null;
        // play_sound: every clip URL the double was asked to play, and how long each "plays"
        // (it finishes at once: there is no speaker to wait on).
        this.soundsPlayed = [];
        this.soundDurationS = 1.0;
        this.st = {};
        this.initial = {};
        this.jog = null;
        this.pending = [];
        this.safety = "ok";
        this.latchReason = null;
        this.wdState = "ok"; // last tick's watchdog verdict (edge detect)
        this.lastControlMs = null;
        this.lastTickMs = null;
        this.moved = new Set(); // joints that moved last tick (drives fake currents)
        this.navWaypoints = new Map();
        // A trip's phases, as on the robot: `preparing` (getting ready; replaceable), `starting`
        // (the goal is on its way to Nav2; NOT replaceable, "try again in a moment"), then
        // `navigating` (replaceable).
        this.navActive = null;
        // How the last trip ended; what `status` reports while idle, as the robot does.
        this.navLast = null;
        /**
         * False: the robot is not localized on its saved map (navigation is not running, or it
         * is mapping), so no map_pose frames are sent. Set it to rehearse a stale pose.
         */
        this.localized = true;
        this.sensorPoseSent = false;
        this.navGoalPose = null;
        // Where the simulated robot stands on its saved map (sim-map.ts).
        this.navPose = { x: 0, y: 0, yaw: 0 };
        this.navCache = new Map();
        this.soundCache = new Map();
        this.navMapsSent = new Set();
        this.navMapSha = "a".repeat(64);
        this.sensorLidarHz = 0;
        this.sensorImuHz = 0;
        this.sensorLidarMaxPoints = 360;
        this.sensorPoseHz = 0;
        this.sensorLastLidarMs = null;
        this.sensorLastImuMs = null;
        this.sensorLastPoseMs = null;
        this.sensorCache = new Map();
        // W2.11 on-robot recorder emulation: the bridge relays {type:"record"} to the
        // always-on recorder and answers with a record_status (recorder.py _status shape).
        // Enough state to exercise the SDK's record()/onRecord path and a UI toggle.
        // Two-tier session/episode emulation (W2.11 one-bundle-per-session).
        this.recSessionOpen = false;
        this.recEpisode = null; // open episode id, or null
        this.recKept = 0; // episodes kept in the open session
        this.recSeq = 0;
        // Stereo-view enforcement (session-scoped): taken from `stereo: true` on
        // session_start (or on the episode_start that auto-opens a session after a
        // dropped session_start — same recovery as `task`), echoed in every
        // record_status while the session is open, cleared when it closes. A real
        // robot enforces one matched frame rate on the front + overhead cameras.
        this.recStereo = false;
        this.recReviewRequired = false;
        this.recPending = new Map();
        this.recDecisions = new Map();
        this.recReplies = new Map();
        this.recTask = "";
        this.recCollection = "";
        this.recMetadata = new Map();
        /** Metadata-only mock results; no backend uploads or training data are created. */
        this.keptRecordings = [];
        this.recordingPrefix = opts?.recordingPrefix ?? "mock-session";
        this.recordingEpochMs = opts?.recordingEpochMs ?? 0;
        this.descriptor = opts?.descriptor ?? defaultDescriptor();
        this.watchdog = opts?.watchdog ?? { t_warn_ms: 300, t_stop_ms: 1000 };
        this.protocolVersion = opts?.protocolVersion ?? 1;
        this.rng = (opts?.seed ?? 42) >>> 0 || 42;
        this.jogRate = opts?.jogUnitsPerS ?? 60;
        this.actionRate = opts?.actionUnitsPerS ?? 120;
        this.navPrepareMs = Math.max(0, (opts?.navigationPrepareS ?? 0) * 1000);
        this.navHasMap = opts?.hasMap ?? true;
        this.capabilities = opts?.capabilities ?? [
            "task_jog", "pose_targets", "record", "named_navigation", "sensor_streams",
            "navigation_map", "navigation_goal_pose", "play_sound",
        ];
        const joints = this.descriptor.joints ?? [];
        this.idleCurrentMotor = joints.length ? joints[joints.length - 1].replace(/\.pos$/, "") : null;
        for (const j of joints)
            this.st[j] = j.includes("gripper") ? 30 : 0;
        for (const b of this.descriptor.base ?? [])
            this.st[b] = 0;
        for (const a of this.descriptor.aux ?? [])
            this.st[`${a}.pos`] = 100;
        Object.assign(this.st, opts?.initialState);
        this.initial = { ...this.st };
    }
    // ---- frames the shell sends on channel open -------------------------------------------
    ackFrame() {
        return {
            type: "ack",
            accepted: true,
            protocol_version: this.protocolVersion,
            // Advisory label so logs name the double honestly (never branch on it).
            model: "SIM",
            // The TRUTHFUL set of optional verbs this double honours — advertise-and-serve, so
            // the ack can never over- or under-claim (handlePose is gated on this same list).
            // The default matches the fleet: the A3 gateway advertises pose_targets and serves
            // it, so a plain sim must too — omitting it made pose() throw here while working on
            // hardware, the exact more/less-capable-than-the-fleet lie a double must not tell.
            capabilities: [...this.capabilities],
            norm_mode: "range_m100_100",
            watchdog_profile: { ...this.watchdog },
            descriptor: JSON.parse(JSON.stringify(this.descriptor)),
            initial_state: { ...this.initial },
        };
    }
    cameraLayoutFrame() {
        const tiles = this.descriptor.cameras ?? [];
        if (tiles.length < 2)
            return null; // single-camera robots send no layout (matches the bridge)
        const cols = Math.ceil(Math.sqrt(tiles.length));
        return { type: "camera_layout", cols, rows: Math.ceil(tiles.length / cols), tiles: [...tiles] };
    }
    daemonStatusFrame(state = "online") {
        const frame = { type: "daemon_status", state };
        if (this.armRequested !== null)
            frame.arm_requested = this.armRequested;
        if (state === "online" && this.armed !== null)
            frame.armed = this.armed;
        return frame;
    }
    // ---- inbound --------------------------------------------------------------------------
    // Consume one client frame; returns frames to send back immediately (may be empty).
    handleFrame(frame, nowMs) {
        if (!frame || typeof frame !== "object")
            return [];
        const t = frame.type;
        if (t === "control")
            return this.handleControl(frame, nowMs);
        if (t === "command")
            return this.handleCommand(frame);
        if (t === "record")
            return this.handleRecord(frame, nowMs);
        if (t === "navigation")
            return this.handleNavigation(frame, nowMs);
        if (t === "sensor_stream")
            return this.handleSensorStream(frame);
        if (t === "play_sound")
            return this.handlePlaySound(frame);
        // call / video / link / unknown: a real robot ignores unknown vocabulary too.
        return [];
    }
    // The gateway DROPS a request whose id is not a UUID — silently, no reply. Enforced here
    // so code that mints its own ids fails against the double rather than on hardware.
    static isUuid(value) {
        return typeof value === "string" &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    }
    rememberReply(cache, requestId, reply) {
        cache.delete(requestId); // re-insert so Map order stays least-recent-first
        cache.set(requestId, reply);
        while (cache.size > MockDaemonSim.REQUEST_HISTORY) {
            const oldest = cache.keys().next();
            if (oldest.done)
                break;
            cache.delete(oldest.value);
        }
    }
    // Mirrors nori_gateway protocol.py _handle_play_sound: a non-UUID id is dropped, a retry
    // replays the remembered reply, "unavailable" when the capability is off, a missing url
    // is refused.
    handlePlaySound(frame) {
        const requestId = frame.request_id;
        if (!MockDaemonSim.isUuid(requestId))
            return [];
        const cached = this.soundCache.get(requestId);
        if (cached)
            return [cached];
        let reply;
        if (!this.capabilities.includes("play_sound")) {
            reply = { type: "sound_status", request_id: requestId, ok: false,
                error: "sound playback is unavailable", duration_s: 0 };
        }
        else if (typeof frame.url !== "string" || !frame.url) {
            reply = { type: "sound_status", request_id: requestId, ok: false,
                error: "play_sound requires a url", duration_s: 0 };
        }
        else {
            this.soundsPlayed.push(frame.url);
            reply = { type: "sound_status", request_id: requestId, ok: true, error: "",
                duration_s: this.soundDurationS };
        }
        this.rememberReply(this.soundCache, requestId, reply);
        return [reply];
    }
    static mapCellAt(x, y) {
        return {
            column: Math.floor((x - SIM_MAP_ORIGIN.x) / SIM_MAP_RESOLUTION),
            row: SIM_MAP_HEIGHT - 1 - Math.floor((y - SIM_MAP_ORIGIN.y) / SIM_MAP_RESOLUTION),
        };
    }
    // Metres from a cell's centre to the nearest occupied cell's edge (as the robot's
    // place_label measures it), capped at the clearance asked for.
    static mapClearance(column, row) {
        const reach = Math.ceil(MockDaemonSim.PLACE_CLEARANCE_M / SIM_MAP_RESOLUTION) + 1;
        let nearest = Infinity;
        for (let dr = -reach; dr <= reach; dr += 1) {
            for (let dc = -reach; dc <= reach; dc += 1) {
                if (simMapCell(column + dc, row + dr) !== 0)
                    continue;
                nearest = Math.min(nearest, Math.max(0, Math.hypot(dc, dr) - 0.5) * SIM_MAP_RESOLUTION);
            }
        }
        return nearest;
    }
    // The robot's placement rule: keep a pose on a free cell with 0.30 m clearance, else
    // move it to the nearest such cell within 0.30 m, else refuse.
    placePose(x, y) {
        const home = MockDaemonSim.mapCellAt(x, y);
        if (home.column < 0 || home.row < 0 ||
            home.column >= SIM_MAP_WIDTH || home.row >= SIM_MAP_HEIGHT) {
            return { error: "that point is outside the map" };
        }
        const fits = (column, row) => simMapCell(column, row) === 255 &&
            MockDaemonSim.mapClearance(column, row) >= MockDaemonSim.PLACE_CLEARANCE_M;
        if (fits(home.column, home.row))
            return { x, y };
        const cells = Math.ceil(MockDaemonSim.PLACE_SNAP_M / SIM_MAP_RESOLUTION);
        let best = null;
        for (let dr = -cells; dr <= cells; dr += 1) {
            for (let dc = -cells; dc <= cells; dc += 1) {
                const column = home.column + dc, row = home.row + dr;
                if (!fits(column, row))
                    continue;
                const cx = SIM_MAP_ORIGIN.x + (column + 0.5) * SIM_MAP_RESOLUTION;
                const cy = SIM_MAP_ORIGIN.y + (SIM_MAP_HEIGHT - 1 - row + 0.5) * SIM_MAP_RESOLUTION;
                const moved = Math.hypot(cx - x, cy - y);
                if (moved <= MockDaemonSim.PLACE_SNAP_M && (!best || moved < best.moved)) {
                    best = { x: cx, y: cy, moved };
                }
            }
        }
        if (!best) {
            return { error: "that point is too close to an obstacle or outside the mapped " +
                    "area; pick a spot in open space" };
        }
        return { x: best.x, y: best.y,
            note: `adjusted: moved ${best.moved.toFixed(2)} m to keep clear of obstacles` };
    }
    waypointFrame(waypoint) {
        return {
            name: waypoint.name, saved_at_unix: waypoint.savedAt,
            x: waypoint.x, y: waypoint.y, yaw: waypoint.yaw,
            source: waypoint.source, verified: waypoint.verified,
        };
    }
    mapFrames(requestId) {
        const frames = [];
        const total = Math.ceil(SIM_MAP_PNG_BASE64.length / MockDaemonSim.MAP_CHUNK);
        for (let i = 0; i < total; i += 1) {
            const frame = {
                type: "navigation_map", request_id: requestId, map_sha256: this.navMapSha,
                i, n: total,
                data: SIM_MAP_PNG_BASE64.slice(i * MockDaemonSim.MAP_CHUNK, (i + 1) * MockDaemonSim.MAP_CHUNK),
            };
            if (i === 0) {
                Object.assign(frame, {
                    format: "png", bytes: SIM_MAP_PNG_BYTES, width: SIM_MAP_WIDTH,
                    height: SIM_MAP_HEIGHT, resolution: SIM_MAP_RESOLUTION,
                    origin: { ...SIM_MAP_ORIGIN },
                });
            }
            frames.push(frame);
        }
        return frames;
    }
    static wrapYaw(yaw) {
        return Math.atan2(Math.sin(yaw), Math.cos(yaw));
    }
    handleNavigation(frame, nowMs) {
        if (!this.capabilities.includes("named_navigation"))
            return [];
        const requestId = frame.request_id;
        if (!MockDaemonSim.isUuid(requestId))
            return [];
        const cached = this.navCache.get(requestId);
        if (cached)
            return [{ ...cached }];
        if (this.navMapsSent.has(requestId))
            return []; // a map is answered once per id
        // The trip as it stands. `withError`: only a `status` request reports the last
        // trip's error; list and edit replies never inherit it.
        const base = (withError = false) => {
            const active = this.navActive;
            const last = this.navLast;
            return {
                type: "navigation_status",
                request_id: requestId,
                ok: true,
                state: active ? active.phase : last ? last.state : "idle",
                active: active !== null,
                ...(active ? { goal_id: active.goalId, ...(active.name ? { name: active.name } : {}) }
                    : last ? { goal_id: last.goalId, ...(last.name ? { name: last.name } : {}),
                        ...(withError && last.error ? { error: last.error } : {}) }
                        : {}),
                ...(this.navGoalPose ? { goal_pose: { ...this.navGoalPose } } : {}),
                map_sha256: this.navMapSha,
            };
        };
        const refuse = (error, more = {}) => ({ ...base(), ok: false, error, ...more });
        const action = frame.action;
        const mapVerb = action === "get_map" || action === "remember_waypoint_at" ||
            action === "move_waypoint" || action === "rename_waypoint";
        const key = (name) => name.toLocaleLowerCase();
        const name = String(frame.name ?? "").trim().replace(/\s+/g, " ");
        const expected = typeof frame.expected_saved_at_unix === "number"
            ? frame.expected_saved_at_unix : undefined;
        const sha = frame.map_sha256;
        // The gateway refuses a fingerprint that is not 64 hex characters; the navigation
        // manager refuses one that is not the active map.
        const badMap = (what) => typeof sha !== "string" || !/^[0-9a-f]{64}$/.test(sha)
            ? `navigation ${String(action)} requires the map_sha256 ${what}`
            : sha !== this.navMapSha
                ? "the robot's map has changed since this was placed; load the map again" : "";
        const headingThere = () => this.navActive !== null &&
            key(this.navActive.name) === key(name) && name !== "";
        const noPlace = () => `no place named '${name}' exists on the active map`;
        // A waypoint someone else changed since the client last saw it.
        const changed = (waypoint) => expected !== undefined && waypoint.savedAt !== expected
            ? `'${waypoint.name}' was changed by someone else; reload the places and try again`
            : "";
        let extra = [];
        let result = base();
        // A start the robot cannot carry out. From idle the trip is RECORDED as failed under
        // its goal id (and that is the reply); with a trip running, that trip is left alone
        // and the reply describes it.
        const failStart = (goalId, goalName, error) => {
            if (this.navActive)
                return refuse(error);
            this.navLast = { state: "failed", goalId, name: goalName, error };
            this.navGoalPose = null;
            return { ...base(), ok: false, error };
        };
        const begin = (goalId, goalName, goal, faceTravel, note) => {
            const old = this.navActive;
            if (old && old.phase === "starting") {
                // Its goal is on its way to Nav2: the robot will not replace it yet.
                result = refuse("the previous trip is just starting; try again in a moment");
                return;
            }
            if (old) {
                // The single client owns every trip here, so a new start replaces a running one,
                // as the robot does for the trip's owner: the old goal ends "canceled".
                extra = [{
                        type: "navigation_status", ok: true, state: "canceled", active: false,
                        goal_id: old.goalId, ...(old.name ? { name: old.name } : {}),
                        map_sha256: this.navMapSha, error: "replaced by a new goal",
                    }];
            }
            // A trip that replaces one already getting ready inherits the wait.
            const preparing = old?.phase === "preparing" ? old.readyAtMs
                : this.navPrepareMs > 0 ? nowMs + this.navPrepareMs : 0;
            this.navActive = {
                goalId, name: goalName, startedMs: nowMs, faceTravel,
                phase: preparing ? "preparing" : "starting", readyAtMs: preparing,
                from: { ...this.navPose }, goal,
            };
            this.navLast = null;
            // Without a heading the robot works one out only when the goal is sent: until
            // then the reported yaw is a placeholder.
            this.navGoalPose = { ...goal, ...(faceTravel ? { yaw: 0 } : {}) };
            result = { ...base(), ...(note ? { error: note } : {}) };
        };
        if ((mapVerb && !this.capabilities.includes("navigation_map")) ||
            (action === "start_pose" && !this.capabilities.includes("navigation_goal_pose"))) {
            result = refuse(`unknown navigation action ${String(action)}`);
        }
        else if (action === "get_map") {
            if (!this.navHasMap) {
                result = refuse("could not read active map");
            }
            else {
                this.navMapsSent.add(requestId);
                return this.mapFrames(requestId);
            }
        }
        else if (action === "list_waypoints") {
            result.waypoints = [...this.navWaypoints.values()]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((waypoint) => this.waypointFrame(waypoint));
        }
        else if (action === "remember_waypoint") {
            if (!name || this.navActive) {
                result = refuse(!name ? "waypoint name must not be empty"
                    : "cannot remember a waypoint while navigation is active");
            }
            else {
                const replaced = this.navWaypoints.has(key(name));
                this.navWaypoints.set(key(name), { name, savedAt: nowMs / 1000,
                    ...this.navPose, source: "driven", verified: true });
                result = { ...base(), name, replaced };
            }
        }
        else if (action === "remember_waypoint_at" || action === "move_waypoint") {
            const existing = this.navWaypoints.get(key(name));
            const posed = typeof frame.x === "number" && typeof frame.y === "number";
            const problem = typeof frame.name !== "string" ? `navigation ${action} requires a name`
                : !posed ? `navigation ${action} requires numeric x and y`
                    : typeof frame.yaw !== "number" ? `navigation ${action} requires a numeric yaw`
                        : badMap("the pose was placed on") ? badMap("the pose was placed on")
                            : !name ? "waypoint name must not be empty"
                                : headingThere() ? "the robot is on its way to that place; wait or cancel"
                                    : action === "move_waypoint" && !existing ? noPlace()
                                        : action === "move_waypoint" && existing && changed(existing) ? changed(existing)
                                            : "";
            const placed = !problem
                ? this.placePose(frame.x, frame.y) : null;
            if (problem || !placed || "error" in placed) {
                result = refuse(problem || (placed && "error" in placed ? placed.error : ""), { name });
            }
            else {
                const waypoint = {
                    name: action === "move_waypoint" ? existing.name : name,
                    savedAt: nowMs / 1000, x: placed.x, y: placed.y,
                    yaw: MockDaemonSim.wrapYaw(frame.yaw),
                    source: "placed", verified: false,
                };
                this.navWaypoints.set(key(name), waypoint);
                result = { ...base(), name: waypoint.name, waypoint: this.waypointFrame(waypoint),
                    ...(action === "remember_waypoint_at" ? { replaced: existing !== undefined } : {}),
                    ...(placed.note ? { error: placed.note } : {}) };
            }
        }
        else if (action === "rename_waypoint") {
            const existing = this.navWaypoints.get(key(name));
            const newName = typeof frame.new_name === "string"
                ? frame.new_name.trim().replace(/\s+/g, " ") : "";
            const clash = key(newName) !== key(name) ? this.navWaypoints.get(key(newName)) : undefined;
            const problem = typeof frame.name !== "string" ? "navigation rename_waypoint requires a name"
                : badMap("it was made on") ? badMap("it was made on")
                    : !newName ? "navigation rename_waypoint requires a new_name"
                        : headingThere() ? "the robot is on its way to that place; wait or cancel"
                            : !existing ? noPlace()
                                : changed(existing) ? changed(existing)
                                    : clash ? `a place named '${clash.name}' already exists on this map` : "";
            if (problem || !existing) {
                result = refuse(problem, { name });
            }
            else {
                const renamed = { ...existing, name: newName, savedAt: nowMs / 1000 };
                this.navWaypoints.delete(key(name));
                this.navWaypoints.set(key(newName), renamed);
                // `name` is the waypoint as it is now called.
                result = { ...base(), name: newName, waypoint: this.waypointFrame(renamed) };
            }
        }
        else if (action === "delete_waypoint") {
            const existing = this.navWaypoints.get(key(name));
            const problem = this.navActive ? "cannot delete a waypoint while navigation is active"
                : !existing ? noPlace()
                    : expected !== undefined && existing.savedAt !== expected
                        ? "waypoint changed after deletion was prepared; prepare it again" : "";
            const deleted = !problem && this.navWaypoints.delete(key(name));
            result = { ...base(), ok: deleted, name, deleted,
                ...(!deleted ? { error: problem } : {}) };
        }
        else if ((action === "start" || action === "start_pose") && this.safety === "latched") {
            // The robot refuses the goal outright while the software E-stop is latched.
            result = refuse("software E-stop is active", { state: "unavailable" });
        }
        else if (action === "start") {
            const goalId = String(frame.goal_id ?? "");
            const waypoint = this.navWaypoints.get(key(name));
            if (!MockDaemonSim.isUuid(goalId)) {
                result = refuse("navigation start requires a UUID goal_id");
            }
            else if (!waypoint) {
                result = failStart(goalId, name, noPlace());
            }
            else {
                begin(goalId, waypoint.name, { x: waypoint.x, y: waypoint.y, yaw: waypoint.yaw }, false);
            }
        }
        else if (action === "start_pose") {
            const goalId = String(frame.goal_id ?? "");
            const posed = typeof frame.x === "number" && typeof frame.y === "number";
            const malformed = !MockDaemonSim.isUuid(goalId)
                ? "navigation start_pose requires a UUID goal_id"
                : !posed ? "navigation start_pose requires numeric x and y"
                    : "yaw" in frame && typeof frame.yaw !== "number"
                        ? "navigation start_pose requires a numeric yaw"
                        : typeof sha !== "string" || !/^[0-9a-f]{64}$/.test(sha)
                            ? badMap("the pose was placed on") : "";
            if (malformed) {
                result = refuse(malformed); // the gateway's answer: no trip recorded
            }
            else if (badMap("")) {
                result = failStart(goalId, "", badMap(""));
            }
            else {
                const placed = this.placePose(frame.x, frame.y);
                if ("error" in placed) {
                    result = failStart(goalId, "", placed.error);
                }
                else {
                    const faceTravel = typeof frame.yaw !== "number";
                    begin(goalId, "", { x: placed.x, y: placed.y,
                        yaw: faceTravel ? 0 : MockDaemonSim.wrapYaw(frame.yaw) }, faceTravel, placed.note);
                }
            }
        }
        else if (action === "cancel") {
            const requestedGoal = String(frame.goal_id ?? "");
            if (this.navActive && (!requestedGoal || requestedGoal === this.navActive.goalId)) {
                this.navLast = { state: "canceled", goalId: this.navActive.goalId,
                    name: this.navActive.name };
                this.navActive = null;
                result = base();
            }
            else if (!this.navActive) {
                result = base(true); // nothing to cancel: ok, as on the robot
            }
            else {
                result = refuse("navigation goal_id does not match");
            }
        }
        else if (action === "status") {
            result = base(true);
        }
        else {
            result = refuse(`unknown navigation action ${String(action)}`);
        }
        this.rememberReply(this.navCache, requestId, result);
        return [...extra, { ...result }];
    }
    sensorStatus(requestId, ok = true, error) {
        return {
            type: "sensor_stream_status",
            request_id: requestId,
            ok,
            lidar_hz: this.sensorLidarHz,
            imu_hz: this.sensorImuHz,
            lidar_max_points: this.sensorLidarMaxPoints,
            lidar_available: true,
            imu_available: true,
            // True only once a pose has actually gone out: the reply that turns the stream on
            // always says false, as on the robot.
            ...(this.capabilities.includes("navigation_map")
                ? { pose_hz: this.sensorPoseHz,
                    pose_available: this.sensorPoseHz > 0 && this.sensorPoseSent && this.localized }
                : {}),
            ...(error ? { error } : {}),
        };
    }
    handleSensorStream(frame) {
        if (!this.capabilities.includes("sensor_streams"))
            return [];
        const requestId = frame.request_id;
        if (!MockDaemonSim.isUuid(requestId))
            return [];
        const cached = this.sensorCache.get(requestId);
        if (cached)
            return [{ ...cached }];
        let result;
        if (frame.action === "configure") {
            if (typeof frame.lidar_hz === "number")
                this.sensorLidarHz = frame.lidar_hz;
            if (typeof frame.imu_hz === "number")
                this.sensorImuHz = frame.imu_hz;
            if (typeof frame.lidar_max_points === "number")
                this.sensorLidarMaxPoints = frame.lidar_max_points;
            if (typeof frame.pose_hz === "number" && this.capabilities.includes("navigation_map")) {
                if (this.sensorPoseHz === 0 || frame.pose_hz === 0)
                    this.sensorPoseSent = false;
                this.sensorPoseHz = frame.pose_hz;
            }
            result = this.sensorStatus(requestId);
        }
        else if (frame.action === "status") {
            result = this.sensorStatus(requestId);
        }
        else {
            result = this.sensorStatus(requestId, false, `unknown sensor stream action ${String(frame.action)}`);
        }
        this.rememberReply(this.sensorCache, requestId, result);
        return [{ ...result }];
    }
    sensorStamp(nowMs) {
        const sec = Math.floor(nowMs / 1000);
        return { sec, nanosec: Math.floor((nowMs - sec * 1000) * 1000000) };
    }
    lidarFrame(nowMs) {
        const points = Math.min(360, this.sensorLidarMaxPoints);
        const increment = 2 * Math.PI / Math.max(1, points);
        return {
            type: "lidar_scan",
            stamp: this.sensorStamp(nowMs),
            frame_id: "laser",
            angle_min_rad: -Math.PI,
            angle_max_rad: -Math.PI + increment * Math.max(0, points - 1),
            angle_increment_rad: increment,
            time_increment_s: 0.1 / Math.max(1, points),
            scan_time_s: 0.1,
            range_min_m: 0.05,
            range_max_m: 12,
            source_points: 360,
            ranges_m: Array.from({ length: points }, (_, index) => Number((2 + 0.25 * Math.sin(index * increment)).toFixed(4))),
            intensities: Array.from({ length: points }, () => 10),
        };
    }
    imuFrame(nowMs) {
        return {
            type: "imu",
            stamp: this.sensorStamp(nowMs),
            frame_id: "imu_link",
            orientation_xyzw: [0, 0, 0, 1],
            orientation_covariance: Array.from({ length: 9 }, () => 0.01),
            angular_velocity_rad_s: [0, 0, 0],
            angular_velocity_covariance: Array.from({ length: 9 }, () => 0.01),
            linear_acceleration_m_s2: [0, 0, 9.81],
            linear_acceleration_covariance: Array.from({ length: 9 }, () => 0.04),
        };
    }
    handleRecord(frame, nowMs) {
        const id = typeof frame.request_id === "string" ? frame.request_id : "";
        if (id && this.recReplies.has(id))
            return this.recReplies.get(id);
        const replies = this.handleRecordInner(frame, nowMs).map((reply) => id ? { ...reply, request_id: id } : reply);
        if (id) {
            this.recReplies.set(id, replies);
            if (this.recReplies.size > 128)
                this.recReplies.delete(this.recReplies.keys().next().value);
        }
        return replies;
    }
    handleRecordInner(frame, nowMs) {
        const status = (ok, error) => {
            const s = {
                type: "record_status", ok, recording: this.recEpisode !== null,
                session_open: this.recSessionOpen, episode: this.recEpisode ?? undefined,
                episodes_kept: this.recKept, free_gb: 42.0, review_supported: true,
                episode_id: this.recEpisode ?? undefined,
                active_review_episode_id: this.recReviewRequired ? this.recEpisode ?? "" : "",
                pending_reviews: [...this.recPending].map(([episode_id, item]) => ({ episode_id, task: item.task })),
            };
            if (this.recStereo)
                s.stereo = true;
            if (error)
                s.error = error;
            return s;
        };
        const a = frame.action;
        if (a === "review_status") {
            if (this.recPending.size || this.recEpisode)
                this.recSessionOpen = true;
            return [status(true)];
        }
        if (a === "episode_keep" || a === "episode_reject") {
            const id = String(frame.episode_id ?? "");
            const decision = a === "episode_keep" ? "keep" : "reject";
            const prior = this.recDecisions.get(id);
            if (prior)
                return [status(prior === decision, prior === decision ? undefined : "episode already has a different review decision")];
            if (!this.recPending.has(id))
                return [status(false, "episode is not awaiting review")];
            this.recPending.delete(id);
            this.recDecisions.set(id, decision);
            if (decision === "keep") {
                this.recKept += 1;
                const metadata = this.recMetadata.get(id);
                if (metadata)
                    this.keptRecordings.push({ ...metadata });
            }
            this.recMetadata.delete(id);
            return [{ ...status(true), episode_id: id }];
        }
        // --- session/episode protocol ---
        if (a === "session_start" || a === "start") {
            if (this.recSessionOpen)
                return [status(false, "session already open")];
            this.recSessionOpen = true;
            this.recCollection = "";
            this.recKept = 0;
            this.recStereo = frame.stereo === true;
            if (a === "start") {
                this.recSeq += 1;
                this.recEpisode = this.epId();
            } // alias
            return [status(true)];
        }
        if (a === "episode_start") {
            const tags = Array.isArray(frame.tags) ? frame.tags.filter((tag) => typeof tag === "string" && tag.startsWith("nori:collection:")) : [];
            if (tags.length > 1)
                return [status(false, "only one recording collection tag is allowed")];
            const collection = tags[0]?.slice("nori:collection:".length) ?? "";
            if (tags.length && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(collection))
                return [status(false, "recording collection tag must contain a UUID")];
            if (collection && this.recCollection && collection !== this.recCollection)
                return [status(false, "episode collection does not match the open session")];
            // Resilience: auto-open a session if session_start was dropped (matches
            // recorder.py _episode_start).
            if (!this.recSessionOpen) {
                this.recSessionOpen = true;
                this.recKept = 0;
                this.recStereo = frame.stereo === true;
            }
            if (this.recEpisode !== null)
                return [status(false, "already recording an episode")];
            this.recSeq += 1;
            this.recEpisode = this.epId();
            this.recCollection = collection || this.recCollection;
            this.recReviewRequired = frame.review_required === true;
            this.recTask = String(frame.task ?? "");
            this.recMetadata.set(this.recEpisode, { episode_id: this.recEpisode, collection_id: this.recCollection,
                task: this.recTask, outcome: "success", recorded_at: new Date(this.recordingEpochMs + nowMs).toISOString() });
            return [status(true)];
        }
        if (a === "episode_stop") {
            if (this.recEpisode === null)
                return [status(false, "not recording an episode")];
            const outcome = String(frame.outcome ?? "success");
            if (!["success", "failure", "aborted"].includes(outcome))
                return [status(false, "unknown outcome")];
            const id = this.recEpisode;
            if (frame.episode_id && frame.episode_id !== id)
                return [status(false, "episode does not match active recording")];
            const metadata = this.recMetadata.get(id);
            if (metadata)
                metadata.outcome = outcome;
            if (this.recReviewRequired)
                this.recPending.set(id, { task: this.recTask });
            else {
                this.recKept += 1;
                if (metadata)
                    this.keptRecordings.push({ ...metadata });
                this.recMetadata.delete(id);
            }
            this.recEpisode = null;
            this.recReviewRequired = false;
            return [{ ...status(true), episode_id: id }];
        }
        if (a === "episode_discard") {
            if (!this.recSessionOpen)
                return [status(false, "no session open")];
            if (this.recEpisode !== null) {
                this.recMetadata.delete(this.recEpisode);
                this.recEpisode = null;
            }
            else if (this.recKept > 0)
                this.recKept -= 1; // drop just-stopped
            else
                return [status(false, "no episode to discard")];
            return [status(true)];
        }
        if (a === "session_end" || a === "stop") {
            if (!this.recSessionOpen)
                return [status(false, "no session open")];
            if (a === "stop" && this.recEpisode !== null) {
                this.recEpisode = null;
                this.recKept += 1;
            }
            this.recSessionOpen = false;
            this.recCollection = "";
            this.recEpisode = null;
            const closing = status(true);
            this.recStereo = false;
            return [closing];
        }
        if (a === "session_discard" || a === "discard" || a === "discard_last") {
            if (!this.recSessionOpen)
                return [status(false, "nothing to discard")];
            this.recSessionOpen = false;
            this.recCollection = "";
            this.recEpisode = null;
            this.recKept = 0;
            const closing = status(true);
            this.recStereo = false;
            return [closing];
        }
        if (a === "status")
            return [status(true)];
        return [status(false, `unknown action ${String(a)}`)];
    }
    epId() {
        return `${this.recordingPrefix}/episode-${String(this.recSeq).padStart(4, "0")}`;
    }
    handleControl(frame, nowMs) {
        this.lastControlMs = nowMs;
        const out = [];
        if (frame.jog && typeof frame.jog === "object")
            this.jog = frame.jog;
        if (frame.reset && typeof frame.reset === "object") {
            for (const [armKey, on] of Object.entries(frame.reset)) {
                if (!on)
                    continue;
                // Derived from the state this descriptor seeded, not a hardcoded joint list — a
                // custom-descriptor sim resets ALL of that arm's joints, exactly what it advertised.
                const targets = {};
                const prefix = `${armKey}_`;
                for (const key of Object.keys(this.initial)) {
                    if (key.startsWith(prefix) && key.endsWith(".pos"))
                        targets[key] = this.initial[key];
                }
                this.pending.push({ id: "", targets, clamped: false, announcedActive: true });
            }
        }
        if (frame.pose && typeof frame.pose === "object") {
            out.push(...this.handlePose(frame.pose, frame));
        }
        if (frame.action && typeof frame.action === "object") {
            const id = typeof frame.action_id === "string" ? frame.action_id : "";
            if (this.safety === "latched") {
                // The gateway's string (apply_action: "estop_latched"), NOT the telemetry safety
                // STATE "latched" — two vocabularies, and clients classify on this one.
                if (id)
                    out.push(this.actionStatus(id, "blocked", "estop_latched"));
                return out;
            }
            // Gateway-verbatim vocabulary (apply_action, nori_ws motion.py:305-337): the keymap is
            // the descriptor's joint list; unknown keys and non-numeric values collect; known keys
            // still apply (partial miss = accepted); a TOTAL miss with an action_id refuses with
            // ONE terminal frame. `.vel` keys are not in any keymap — the old instant-velocity
            // easter egg reported motion the gateway would have refused as unknown_joint.
            const vocab = new Set(this.descriptor.joints ?? []);
            const targets = {};
            const unknown = [];
            let clamped = false;
            for (const [key, v] of Object.entries(frame.action)) {
                if (typeof v !== "number" || !vocab.has(key)) {
                    unknown.push(String(key));
                    continue;
                }
                const c = this.clampKey(key, v);
                if (c !== v)
                    clamped = true;
                targets[key] = c;
            }
            if (id && !Object.keys(targets).length) {
                out.push(this.actionStatus(id, "blocked", unknown.length ? "unknown_joint:" + unknown.sort().join(",") : "empty_action"));
                return out;
            }
            this.pending.push({ id, targets, clamped, announcedActive: false });
            if (id)
                out.push(this.actionStatus(id, "accepted"));
        }
        return out;
    }
    // control.pose — served only when advertised (the ack's advertise-and-serve contract).
    // No IK here: the shape and lifecycle are gateway-verbatim (apply_pose, nori_ws
    // motion.py:340-420 — refusal order estop_latched -> empty_pose -> one_arm_per_pose ->
    // frame:<name> -> bad_pose), and an accepted pose teleports a plausible nudge on a joint
    // that arm actually HAS, then rides the normal accepted -> active -> done slew. Geometry
    // truth lives on the robot; this rehearses PROTOCOL flow only.
    handlePose(pose, frame) {
        if (!this.capabilities.includes("pose_targets"))
            return []; // unadvertised: dropped in silence
        const id = typeof frame.action_id === "string" ? frame.action_id : "";
        const refuse = (reason) => (id ? [this.actionStatus(id, "blocked", reason)] : []);
        if (this.safety === "latched")
            return refuse("estop_latched");
        // Sides = the arms this robot HAS that the payload addresses (gateway: self.arms).
        const armOf = (k) => k.slice(0, -"_arm".length);
        const hasArm = (side) => (this.descriptor.joints ?? []).some((j) => j.startsWith(`${side}_arm_`));
        const sides = Object.keys(pose).filter((k) => k.endsWith("_arm") && hasArm(armOf(k))).map(armOf);
        if (!sides.length)
            return refuse("empty_pose");
        if (sides.length > 1)
            return refuse("one_arm_per_pose");
        const side = sides[0];
        const target = pose[`${side}_arm`];
        if (!target || typeof target !== "object")
            return refuse("bad_pose");
        const frameName = String(target.frame ?? "");
        if (frameName !== "base_footprint")
            return refuse(`frame:${frameName || "missing"}`);
        const position = target.position_m;
        if (!Array.isArray(position) || position.length !== 3
            || !position.every((v) => typeof v === "number"))
            return refuse("bad_pose");
        const orientation = target.orientation_xyzw;
        if (orientation !== undefined && (!Array.isArray(orientation) || orientation.length !== 4
            || !orientation.every((v) => typeof v === "number")))
            return refuse("bad_pose");
        const jointKey = (this.descriptor.joints ?? []).find((j) => j.startsWith(`${side}_arm_`));
        this.pending.push({
            id,
            targets: { [jointKey]: this.clampKey(jointKey, (this.st[jointKey] ?? 0) - 5) },
            clamped: false,
            announcedActive: false,
        });
        return id ? [this.actionStatus(id, "accepted")] : [];
    }
    handleCommand(frame) {
        // Two wire shapes exist: {name:"estop"} (protocol fixture) and {estop:true} (SDK keyboard
        // path); accept both, like the daemon does. NOT "reset": the SDK's reset command travels as
        // a control frame's `reset` field (handleControl), never as a command — listing it here
        // implied an emulation that doesn't exist.
        const name = typeof frame.name === "string"
            ? frame.name
            : ["estop", "reset_latch", "arm", "disarm"].find((k) => frame[k] === true) ?? "";
        if (name === "arm" || name === "disarm") {
            // The gateway answers with daemon_status: the truthful armed state, never the button's.
            this.armRequested = name === "arm";
            this.armed = name === "arm";
            return [this.daemonStatusFrame("online")];
        }
        if (name === "estop") {
            this.safety = "latched";
            this.latchReason = "estop";
            this.jog = null;
            this.zeroVelocities();
            // Every open action ends NOW with the gateway's reason string (motion.py estop():
            // "estop_latched") — an operator who e-stops must not find lifecycle waits hanging.
            const out = this.pending
                .filter((p) => p.id)
                .map((p) => this.actionStatus(p.id, "blocked", "estop_latched"));
            this.pending = [];
            return out;
        }
        if (name === "reset_latch") {
            this.safety = "ok";
            this.latchReason = null;
        }
        return [];
    }
    // ---- time -----------------------------------------------------------------------------
    // Advance the sim to nowMs and return the frames due (one telemetry + any terminal
    // action_status). Call at your telemetry rate; dt is derived, so rate is caller's choice.
    tick(nowMs) {
        const dt = this.lastTickMs === null ? 0 : Math.max(0, (nowMs - this.lastTickMs) / 1000);
        this.lastTickMs = nowMs;
        const out = [];
        this.moved.clear();
        if (this.sensorLidarHz > 0 &&
            (this.sensorLastLidarMs === null ||
                nowMs - this.sensorLastLidarMs >= 1000 / this.sensorLidarHz)) {
            this.sensorLastLidarMs = nowMs;
            out.push(this.lidarFrame(nowMs));
        }
        if (this.sensorImuHz > 0 &&
            (this.sensorLastImuMs === null ||
                nowMs - this.sensorLastImuMs >= 1000 / this.sensorImuHz)) {
            this.sensorLastImuMs = nowMs;
            out.push(this.imuFrame(nowMs));
        }
        if (this.navActive && this.safety === "latched") {
            // Latching mid-trip cancels it, as the navigation manager does on the E-stop.
            const active = this.navActive;
            this.navLast = { state: "canceled", goalId: active.goalId, name: active.name,
                error: "software E-stop activated" };
            this.navActive = null;
            out.push({
                type: "navigation_status", ok: true, state: "canceled", active: false,
                goal_id: active.goalId, ...(active.name ? { name: active.name } : {}),
                map_sha256: this.navMapSha, error: "software E-stop activated",
            });
        }
        if (this.navActive) {
            const active = this.navActive;
            const common = () => ({
                type: "navigation_status", ok: true, goal_id: active.goalId,
                ...(active.name ? { name: active.name } : {}),
                goal_pose: { ...active.goal }, map_sha256: this.navMapSha,
            });
            if (active.phase === "preparing" && nowMs < active.readyAtMs) {
                out.push({ ...common(), goal_pose: { ...this.navGoalPose },
                    state: "preparing", active: true });
            }
            else {
                if (active.phase !== "navigating") {
                    // The goal goes to Nav2 now: the trip is timed and headed from here.
                    active.phase = "navigating";
                    active.startedMs = nowMs;
                    active.from = { ...this.navPose };
                    if (active.faceTravel) {
                        const dx = active.goal.x - active.from.x, dy = active.goal.y - active.from.y;
                        active.goal.yaw = Math.hypot(dx, dy) > 0.05 ? Math.atan2(dy, dx) : active.from.yaw;
                    }
                    this.navGoalPose = { ...active.goal };
                }
                const elapsed = Math.max(0, nowMs - active.startedMs);
                const remaining = Math.max(0, 1.5 - elapsed / 1000);
                const progress = 1 - remaining / 1.5;
                const span = Math.hypot(active.goal.x - active.from.x, active.goal.y - active.from.y);
                if (remaining === 0) {
                    this.navPose = { ...active.goal };
                    const waypoint = active.name
                        ? this.navWaypoints.get(active.name.toLocaleLowerCase()) : undefined;
                    if (waypoint)
                        waypoint.verified = true;
                    this.navLast = { state: "succeeded", goalId: active.goalId, name: active.name };
                    out.push({ ...common(), state: "succeeded", active: false,
                        distance_remaining_m: 0, estimated_time_remaining_s: 0,
                        number_of_recoveries: 0 });
                    this.navActive = null;
                }
                else {
                    this.navPose = {
                        x: active.from.x + (active.goal.x - active.from.x) * progress,
                        y: active.from.y + (active.goal.y - active.from.y) * progress,
                        yaw: span > 0.01
                            ? Math.atan2(active.goal.y - active.from.y, active.goal.x - active.from.x)
                            : active.goal.yaw,
                    };
                    out.push({ ...common(), state: "navigating", active: true,
                        distance_remaining_m: span * (1 - progress),
                        estimated_time_remaining_s: remaining, number_of_recoveries: 0 });
                }
            }
        }
        if (this.sensorPoseHz > 0 && this.localized &&
            (this.sensorLastPoseMs === null ||
                nowMs - this.sensorLastPoseMs >= 1000 / this.sensorPoseHz)) {
            this.sensorLastPoseMs = nowMs;
            this.sensorPoseSent = true;
            out.push({ type: "map_pose", stamp: this.sensorStamp(nowMs),
                map_sha256: this.navMapSha, ...this.navPose });
        }
        // Watchdog: arrival-keyed like the real one — armed by the first control frame, trips on
        // silence. On the TRANSITION to stop the gateway drops ALL intent and fails every open
        // action with timeout/"watchdog_stop" (motion.py _update_watchdog + _drop_all_intent): a
        // stale target must never resume on its own — the app re-commands after frames return.
        // This sim used to freeze-and-RESUME pending actions instead, which taught link-loss
        // recovery code the exact opposite of hardware behavior. Nothing latches (safe hold, not
        // an E-STOP): motion verbs work again the moment control frames resume.
        let wd = "ok";
        if (this.lastControlMs !== null) {
            const silence = nowMs - this.lastControlMs;
            if (silence > this.watchdog.t_stop_ms)
                wd = "stop";
            else if (silence > this.watchdog.t_warn_ms)
                wd = "warn";
        }
        if (wd === "stop" && this.wdState !== "stop") {
            this.jog = null;
            this.zeroVelocities();
            for (const p of this.pending) {
                if (p.id)
                    out.push(this.actionStatus(p.id, "timeout", "watchdog_stop"));
            }
            this.pending = [];
        }
        this.wdState = wd;
        if (this.safety !== "latched" && wd !== "stop" && dt > 0) {
            this.integrateJog(dt);
            out.push(...this.slewActions(dt));
        }
        out.push(this.telemetryFrame(nowMs, wd));
        return out;
    }
    integrateJog(dt) {
        if (!this.jog)
            return;
        for (const side of ["left_arm", "right_arm"]) {
            const arm = this.jog[side];
            if (!arm || typeof arm !== "object")
                continue;
            for (const [dof, rateU] of Object.entries(arm)) {
                const rate = typeof rateU === "number" ? Math.max(-1, Math.min(1, rateU)) : 0;
                if (!rate)
                    continue;
                const key = `${side}_${dof}.pos`;
                const mapped = key in this.st ? key : `${side}_${TASK_DOF_TO_JOINT[dof] ?? ""}.pos`;
                if (!(mapped in this.st))
                    continue;
                this.setJoint(mapped, this.st[mapped] + rate * this.jogRate * dt);
            }
        }
        // Base velocities are re-commanded by every jog frame, so an ABSENT base key means "no base
        // command" = stop — not "keep the last one". The SDK's keyboard path omits `base` entirely
        // once no base key is held (teleop.ts jogTick), so treating absence as latch made a released
        // key drive the base forever: the exact runaway the real daemon is built to prevent.
        const base = this.jog.base;
        const b = (base && typeof base === "object" ? base : {});
        if ("x.vel" in this.st)
            this.st["x.vel"] = typeof b.linear === "number" ? b.linear : 0;
        if ("theta.vel" in this.st)
            this.st["theta.vel"] = typeof b.angular === "number" ? b.angular : 0;
        if (this.st["x.vel"] || this.st["theta.vel"])
            this.moved.add("base");
        for (const lift of this.descriptor.aux ?? []) {
            const rate = this.jog[lift];
            if (typeof rate === "number" && rate) {
                this.setJoint(`${lift}.pos`, this.st[`${lift}.pos`] + Math.max(-1, Math.min(1, rate)) * 40 * dt);
            }
        }
    }
    slewActions(dt) {
        const out = [];
        const step = this.actionRate * dt;
        this.pending = this.pending.filter((p) => {
            let reached = true;
            for (const [key, target] of Object.entries(p.targets)) {
                const cur = this.st[key];
                const d = target - cur;
                if (Math.abs(d) <= step)
                    this.setJoint(key, target);
                else {
                    this.setJoint(key, cur + Math.sign(d) * step);
                    reached = false;
                }
            }
            if (!reached && p.id && !p.announcedActive) {
                p.announcedActive = true;
                out.push(this.actionStatus(p.id, "active"));
            }
            if (reached && p.id)
                out.push(this.actionStatus(p.id, p.clamped ? "clamped" : "done"));
            return !reached;
        });
        return out;
    }
    telemetryFrame(nowMs, wd) {
        var _a;
        const currents = {};
        for (const key of this.moved) {
            if (key === "base")
                continue;
            currents[key.replace(/\.pos$/, "")] = 60 + Math.floor(this.noise() * 80);
        }
        // One idle holding current so the field is never empty (real motors always draw something).
        // Keyed off a joint the DESCRIPTOR actually has — a hardcoded name invented a phantom
        // actuator on custom descriptors, which anything cross-checking currents against joints reads
        // as a real motor.
        if (this.idleCurrentMotor)
            currents[_a = this.idleCurrentMotor] ?? (currents[_a] = 20 + Math.floor(this.noise() * 20));
        return {
            type: "telemetry",
            ts_ns: Math.round(nowMs * 1e6),
            state: Object.fromEntries(Object.entries(this.st).map(([k, v]) => [k, Math.round(v * 100) / 100])),
            currents,
            loop_hz: Math.round((49.6 + this.noise() * 0.8) * 10) / 10,
            errors: 0,
            stalled: [],
            pi_temp_c: Math.round((54 + this.noise() * 4) * 10) / 10,
            throttle_flags: 0,
            status: {
                safety: this.safety,
                latch_reason: this.latchReason,
                // The spec's enum is lan | wan; a double must not send what no robot can.
                link: "lan",
                watchdog: wd,
                rtt_ms: 1.0,
            },
        };
    }
    // ---- introspection (tests, canvas renderer) --------------------------------------------
    state() {
        return { ...this.st };
    }
    safetyState() {
        return this.safety;
    }
    // ---- helpers ---------------------------------------------------------------------------
    actionStatus(id, state, reason) {
        const f = { type: "action_status", action_id: id, state, ts_ns: this.lastTickMs === null ? 0 : Math.round(this.lastTickMs * 1e6) };
        if (reason)
            f.reason = reason;
        return f;
    }
    clampKey(key, v) {
        const r = this.descriptor.ranges?.[key];
        return r ? Math.max(r[0], Math.min(r[1], v)) : v;
    }
    setJoint(key, v) {
        const nv = this.clampKey(key, v);
        if (nv !== this.st[key])
            this.moved.add(key);
        this.st[key] = nv;
    }
    zeroVelocities() {
        for (const b of this.descriptor.base ?? [])
            if (b in this.st)
                this.st[b] = 0;
    }
    // Deterministic [0,1) noise (LCG) — seeded, so identical runs produce identical telemetry.
    noise() {
        this.rng = (this.rng * 1664525 + 1013904223) >>> 0;
        return this.rng / 0x100000000;
    }
}
// The gateway remembers only the last REQUEST_HISTORY replies per session and evicts
// oldest-first (nori_gateway protocol.py NAVIGATION_REQUEST_HISTORY / SENSOR_REQUEST_HISTORY).
// Match it exactly: an unbounded cache here would make every retry look idempotent
// forever, hiding the real robot's behaviour when a retry lands after its reply was
// evicted (a re-sent delete_waypoint then genuinely re-runs and answers "not found").
MockDaemonSim.REQUEST_HISTORY = 256;
// The gateway sends the map 640 base64 characters a frame. The sim's room is tiny, so
// it uses a smaller slice to make a client rebuild it from several chunks, as a real
// map always is.
MockDaemonSim.MAP_CHUNK = 64;
MockDaemonSim.PLACE_CLEARANCE_M = 0.3;
MockDaemonSim.PLACE_SNAP_M = 0.3;
//# sourceMappingURL=sim.js.map
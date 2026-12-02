/* ==========================================================================
   BIKE MESSENGER — G0252
   Complete 4-Level 2D Arcade Racing & Urban Delivery Game
   ========================================================================== */

(function () {
  "use strict";

  const LOGICAL_WIDTH = 1280;
  const LOGICAL_HEIGHT = 720;
  const STORAGE_KEY = "bike_messenger_g0252_v2";

  /* ------------------------------------------------------------------------
     1. WEB AUDIO API SOUND SYNTHESIZER
     ------------------------------------------------------------------------ */
  class SoundManager {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.pedalTimer = 0;
    }

    init() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
    }

    playTone(freq, duration, type = "sine", volume = 0.12, slideTo = null, delay = 0) {
      if (this.muted) return;
      this.init();
      if (!this.ctx) return;

      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + duration);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playPedalTick(speedRatio) {
      if (this.muted || speedRatio < 0.15) return;
      this.playTone(130 + speedRatio * 90, 0.035, "triangle", 0.022, 80);
    }

    playPickup() {
      this.playTone(523.25, 0.09, "triangle", 0.14, 659.25, 0);
      this.playTone(783.99, 0.14, "triangle", 0.15, 1046.5, 0.08);
    }

    playDelivery(isBonus = false) {
      const notes = isBonus ? [587, 740, 880, 1175] : [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, idx) => {
        this.playTone(f, 0.13, "sine", 0.13, null, idx * 0.065);
      });
    }

    playError() {
      this.playTone(210, 0.13, "sawtooth", 0.11, 150, 0);
      this.playTone(170, 0.18, "sawtooth", 0.11, 120, 0.14);
    }

    playCollision() {
      this.playTone(155, 0.18, "sawtooth", 0.18, 42, 0);
      this.playTone(95, 0.22, "square", 0.12, 35, 0.02);
    }

    playBoost() {
      this.playTone(260, 0.18, "sawtooth", 0.08, 620, 0);
    }

    playSwitch() {
      this.playTone(420, 0.07, "square", 0.1, 680, 0);
      this.playTone(840, 0.1, "triangle", 0.1, null, 0.07);
    }

    playRecharge() {
      this.playTone(440, 0.1, "sine", 0.1, 880, 0);
      this.playTone(660, 0.12, "sine", 0.1, 1120, 0.08);
    }

    playLevelComplete() {
      [523, 659, 784, 1046, 1318].forEach((f, i) => {
        this.playTone(f, 0.18, "triangle", 0.14, null, i * 0.09);
      });
    }

    playGameOver() {
      [392, 349, 311, 247].forEach((f, i) => {
        this.playTone(f, 0.22, "sawtooth", 0.11, f * 0.85, i * 0.14);
      });
    }
  }

  /* ------------------------------------------------------------------------
     2. HELPER GEOMETRY & UTILITIES
     ------------------------------------------------------------------------ */
  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function dist(x1, y1, x2, y2) {
    return Math.hypot(x2 - x1, y2 - y1);
  }

  function normalizeAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function circleIntersectsRect(cx, cy, r, rect) {
    const closestX = clamp(cx, rect.x, rect.x + rect.w);
    const closestY = clamp(cy, rect.y, rect.y + rect.h);
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy < r * r;
  }

  function resolveCircleRect(entity, rect) {
    const closestX = clamp(entity.x, rect.x, rect.x + rect.w);
    const closestY = clamp(entity.y, rect.y, rect.y + rect.h);
    const dx = entity.x - closestX;
    const dy = entity.y - closestY;
    const distSq = dx * dx + dy * dy;
    const r = entity.radius;
    if (distSq >= r * r) return false;

    const d = Math.sqrt(distSq);
    if (d > 0.0001) {
      const overlap = r - d;
      entity.x += (dx / d) * overlap;
      entity.y += (dy / d) * overlap;
    } else {
      // Center is inside rect; push out along shortest axis
      const leftPen = entity.x - rect.x;
      const rightPen = rect.x + rect.w - entity.x;
      const topPen = entity.y - rect.y;
      const bottomPen = rect.y + rect.h - entity.y;
      const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
      if (minPen === leftPen) entity.x = rect.x - r;
      else if (minPen === rightPen) entity.x = rect.x + rect.w + r;
      else if (minPen === topPen) entity.y = rect.y - r;
      else entity.y = rect.y + rect.h + r;
    }
    return true;
  }

  function pointInRect(px, py, rect) {
    return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
  }

  function formatTime(seconds) {
    const s = Math.max(0, Math.ceil(seconds));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }

  /* ------------------------------------------------------------------------
     3. LEVEL DEFINITIONS (EXACTLY 4 DISTINCT LEVELS)
     ------------------------------------------------------------------------ */
  function createBlocksFromGrid(vRoads, hRoads, blockThemes) {
    // Outer boundary blocks around screen perimeter
    const blocks = [];
    const minX = vRoads[0].x;
    const maxX = vRoads[vRoads.length - 1].x + vRoads[vRoads.length - 1].w;
    const minY = hRoads[0].y;
    const maxY = hRoads[hRoads.length - 1].y + hRoads[hRoads.length - 1].h;

    blocks.push({ x: 0, y: 0, w: LOGICAL_WIDTH, h: minY, kind: "border" });
    blocks.push({ x: 0, y: maxY, w: LOGICAL_WIDTH, h: LOGICAL_HEIGHT - maxY, kind: "border" });
    blocks.push({ x: 0, y: minY, w: minX, h: maxY - minY, kind: "border" });
    blocks.push({ x: maxX, y: minY, w: LOGICAL_WIDTH - maxX, h: maxY - minY, kind: "border" });

    let idx = 0;
    for (let row = 0; row < hRoads.length - 1; row++) {
      const top = hRoads[row].y + hRoads[row].h;
      const bottom = hRoads[row + 1].y;
      for (let col = 0; col < vRoads.length - 1; col++) {
        const left = vRoads[col].x + vRoads[col].w;
        const right = vRoads[col + 1].x;
        const theme = blockThemes[idx % blockThemes.length];
        blocks.push({
          x: left,
          y: top,
          w: right - left,
          h: bottom - top,
          kind: theme.kind || "city",
          color: theme.color,
          label: theme.label || "",
        });
        idx++;
      }
    }
    return blocks;
  }

  function getLevelConfig(levelNum) {
    if (levelNum === 1) {
      const vRoads = [
        { x: 120, w: 88, cx: 164 },
        { x: 596, w: 88, cx: 640 },
        { x: 1072, w: 88, cx: 1116 },
      ];
      const hRoads = [
        { y: 90, h: 88, cy: 134 },
        { y: 310, h: 88, cy: 354 },
        { y: 530, h: 88, cy: 574 },
      ];
      const blocks = createBlocksFromGrid(vRoads, hRoads, [
        { kind: "park", color: "#1d4d3e", label: "OAK PARK" },
        { kind: "shops", color: "#3b4261", label: "BAKERY ROW" },
        { kind: "shops", color: "#4a3b5c", label: "BOOK QUARTER" },
        { kind: "park", color: "#215342", label: "HARBOR GREEN" },
      ]);

      return {
        id: 1,
        name: "City Delivery Training",
        difficulty: "Easy",
        timeLimit: 120,
        maxHits: 6,
        maxCarry: 2,
        orderedDeliveries: false,
        energyDrainRate: 0.4,
        energyAutoRegen: 4.5,
        limitedBoost: false,
        hasTutorial: true,
        spawn: { x: 164, y: 354, angle: 0 },
        vRoads,
        hRoads,
        blocks,
        packages: [
          {
            id: "PKG-A",
            code: "A",
            order: 1,
            color: "#ff6b35",
            pickupName: "Print Shop",
            destName: "City Bakery",
            px: 164,
            py: 134,
            dx: 1116,
            dy: 134,
          },
          {
            id: "PKG-B",
            code: "B",
            order: 2,
            color: "#00e5ff",
            pickupName: "Bookstore",
            destName: "Harbor Cafe",
            px: 640,
            py: 574,
            dx: 1116,
            dy: 574,
          },
        ],
        obstacles: [
          { x: 380, y: 118, w: 30, h: 30, kind: "cones" },
          { x: 870, y: 339, w: 32, h: 32, kind: "cones" },
          { x: 380, y: 558, w: 30, h: 30, kind: "cones" },
        ],
        barriers: [],
        switches: [],
        trafficLights: [],
        rechargePads: [{ x: 640, y: 354, label: "Water Station" }],
        traffic: [
          {
            waypoints: [
              { x: 184, y: 154 },
              { x: 1136, y: 154 },
              { x: 1136, y: 594 },
              { x: 184, y: 594 },
            ],
            speed: 115,
            color: "#38bdf8",
            kind: "sedan",
          },
          {
            waypoints: [
              { x: 1096, y: 554 },
              { x: 144, y: 554 },
              { x: 144, y: 114 },
              { x: 1096, y: 114 },
            ],
            speed: 105,
            color: "#facc15",
            kind: "taxi",
          },
        ],
        pedestrians: [
          { x1: 584, y1: 310, x2: 584, y2: 398, speed: 34 },
          { x1: 696, y1: 178, x2: 696, y2: 90, speed: 30 },
        ],
        movingHazards: [],
      };
    }

    if (levelNum === 2) {
      const vRoads = [
        { x: 90, w: 82, cx: 131 },
        { x: 415, w: 82, cx: 456 },
        { x: 783, w: 82, cx: 824 },
        { x: 1108, w: 82, cx: 1149 },
      ];
      const hRoads = [
        { y: 70, h: 82, cy: 111 },
        { y: 319, h: 82, cy: 360 },
        { y: 568, h: 82, cy: 609 },
      ];
      const blocks = createBlocksFromGrid(vRoads, hRoads, [
        { kind: "shops", color: "#3b3f5c", label: "ARCADE MALL" },
        { kind: "shops", color: "#4d3859", label: "FASHION PLAZA" },
        { kind: "park", color: "#1e4b3d", label: "MIDTOWN PARK" },
        { kind: "shops", color: "#2d455c", label: "TECH MART" },
        { kind: "shops", color: "#523c38", label: "FOOD BAZAAR" },
        { kind: "shops", color: "#334155", label: "STATION SHOPS" },
      ]);

      return {
        id: 2,
        name: "Traffic Rush",
        difficulty: "Medium",
        timeLimit: 105,
        maxHits: 5,
        maxCarry: 3,
        orderedDeliveries: false,
        energyDrainRate: 2.8,
        energyAutoRegen: 0.4,
        limitedBoost: false,
        hasTutorial: false,
        spawn: { x: 131, y: 360, angle: 0 },
        vRoads,
        hRoads,
        blocks,
        packages: [
          {
            id: "PKG-A",
            code: "A",
            order: 1,
            color: "#ff6b35",
            pickupName: "North Market",
            destName: "East Boutique",
            px: 131,
            py: 111,
            dx: 1149,
            dy: 111,
          },
          {
            id: "PKG-B",
            code: "B",
            order: 2,
            color: "#00e5ff",
            pickupName: "Plaza Kiosk",
            destName: "Tech Store",
            px: 456,
            py: 609,
            dx: 1149,
            dy: 609,
          },
          {
            id: "PKG-C",
            code: "C",
            order: 3,
            color: "#a855f7",
            pickupName: "Commerce Hub",
            destName: "Food Court",
            px: 824,
            py: 111,
            dx: 131,
            dy: 609,
          },
        ],
        obstacles: [
          { x: 278, y: 344, w: 30, h: 30, kind: "cones" },
          { x: 632, y: 95, w: 32, h: 32, kind: "cones" },
          { x: 980, y: 592, w: 32, h: 32, kind: "cones" },
        ],
        barriers: [
          { id: "B-MID", x: 626, y: 319, w: 28, h: 82, closed: true, label: "MIDTOWN GATE" },
          { id: "B-EAST", x: 974, y: 70, w: 28, h: 82, closed: true, label: "ARCADE SHORTCUT" },
          { id: "B-SOUTH", x: 626, y: 568, w: 28, h: 82, closed: false, label: "SOUTH GATE" },
        ],
        switches: [
          {
            id: "SW-1",
            x: 456,
            y: 360,
            active: false,
            label: "Midtown Gate & Signal",
            togglesBarriers: ["B-MID", "B-SOUTH"],
            flipsLights: ["TL-1"],
          },
          {
            id: "SW-2",
            x: 824,
            y: 360,
            active: false,
            label: "East Arcade Gate",
            togglesBarriers: ["B-EAST"],
            flipsLights: ["TL-2"],
          },
        ],
        trafficLights: [
          { id: "TL-1", x: 456, y: 111, timer: 0, cycle: 7.5, nsGreen: true },
          { id: "TL-2", x: 824, y: 609, timer: 3.5, cycle: 7.5, nsGreen: false },
        ],
        rechargePads: [
          { x: 295, y: 609, label: "Espresso Bar" },
          { x: 824, y: 609, label: "Bike Dock" },
        ],
        traffic: [
          {
            waypoints: [
              { x: 151, y: 131 },
              { x: 1169, y: 131 },
              { x: 1169, y: 629 },
              { x: 151, y: 629 },
            ],
            speed: 145,
            color: "#ef4444",
            kind: "sedan",
          },
          {
            waypoints: [
              { x: 1129, y: 589 },
              { x: 111, y: 589 },
              { x: 111, y: 91 },
              { x: 1129, y: 91 },
            ],
            speed: 140,
            color: "#facc15",
            kind: "taxi",
          },
          {
            waypoints: [
              { x: 476, y: 91 },
              { x: 476, y: 629 },
              { x: 436, y: 629 },
              { x: 436, y: 91 },
            ],
            speed: 125,
            color: "#38bdf8",
            kind: "van",
          },
          {
            waypoints: [
              { x: 844, y: 629 },
              { x: 844, y: 91 },
              { x: 804, y: 91 },
              { x: 804, y: 629 },
            ],
            speed: 132,
            color: "#22c55e",
            kind: "sedan",
          },
        ],
        pedestrians: [
          { x1: 405, y1: 319, x2: 405, y2: 401, speed: 40 },
          { x1: 773, y1: 152, x2: 773, y2: 70, speed: 44 },
          { x1: 1098, y1: 319, x2: 1098, y2: 401, speed: 42 },
          { x1: 175, y1: 568, x2: 175, y2: 650, speed: 38 },
        ],
        movingHazards: [],
      };
    }

    if (levelNum === 3) {
      const vRoads = [
        { x: 80, w: 74, cx: 117 },
        { x: 340, w: 58, cx: 369 },
        { x: 603, w: 74, cx: 640 },
        { x: 882, w: 58, cx: 911 },
        { x: 1126, w: 74, cx: 1163 },
      ];
      const hRoads = [
        { y: 64, h: 74, cy: 101 },
        { y: 230, h: 58, cy: 259 },
        { y: 395, h: 74, cy: 432 },
        { y: 576, h: 74, cy: 613 },
      ];
      const blocks = createBlocksFromGrid(vRoads, hRoads, [
        { kind: "office", color: "#2d3a54", label: "LAW TOWER" },
        { kind: "shops", color: "#433859", label: "ART GALLERY" },
        { kind: "office", color: "#29465b", label: "PRESS HUB" },
        { kind: "shops", color: "#4f3a3a", label: "MIDTOWN MALL" },
        { kind: "park", color: "#1b493b", label: "CIVIC PARK" },
        { kind: "office", color: "#334155", label: "METRO BANK" },
        { kind: "office", color: "#3b4261", label: "EXCHANGE" },
        { kind: "shops", color: "#473752", label: "GRAND THEATER" },
        { kind: "office", color: "#2f4858", label: "CITY COURT" },
        { kind: "shops", color: "#4a3b52", label: "TECH ARCADE" },
        { kind: "office", color: "#364156", label: "GRAND HOTEL" },
        { kind: "park", color: "#1d4d3e", label: "SOUTH PLAZA" },
      ]);

      return {
        id: 3,
        name: "Urban Route Challenge",
        difficulty: "Hard",
        timeLimit: 95,
        maxHits: 5,
        maxCarry: 3,
        orderedDeliveries: true,
        energyDrainRate: 3.4,
        energyAutoRegen: 0.15,
        limitedBoost: true,
        boostDrainRate: 36,
        hasTutorial: false,
        spawn: { x: 117, y: 432, angle: 0 },
        vRoads,
        hRoads,
        blocks,
        packages: [
          {
            id: "PKG-1",
            code: "1",
            order: 1,
            color: "#ff6b35",
            pickupName: "NW Dispatch",
            destName: "Law Tower",
            px: 117,
            py: 101,
            dx: 640,
            dy: 432,
          },
          {
            id: "PKG-2",
            code: "2",
            order: 2,
            color: "#00e5ff",
            pickupName: "South Alley",
            destName: "Press Hub",
            px: 369,
            py: 613,
            dx: 1163,
            dy: 101,
          },
          {
            id: "PKG-3",
            code: "3",
            order: 3,
            color: "#a855f7",
            pickupName: "East Alley",
            destName: "Metro Bank",
            px: 911,
            py: 259,
            dx: 117,
            dy: 613,
          },
          {
            id: "PKG-4",
            code: "4",
            order: 4,
            color: "#22c55e",
            pickupName: "Central Station",
            destName: "Grand Hotel",
            px: 640,
            py: 613,
            dx: 1163,
            dy: 613,
          },
        ],
        obstacles: [
          { x: 603, y: 162, w: 74, h: 42, kind: "closure", label: "ROAD CLOSED" },
          { x: 465, y: 395, w: 72, h: 74, kind: "closure", label: "ROADWORK" },
          { x: 882, y: 496, w: 58, h: 46, kind: "closure", label: "CLOSED" },
          { x: 240, y: 245, w: 28, h: 28, kind: "cones" },
          { x: 760, y: 416, w: 30, h: 30, kind: "cones" },
        ],
        barriers: [],
        switches: [],
        trafficLights: [
          { id: "TL-1", x: 640, y: 432, timer: 0, cycle: 6.5, nsGreen: true },
          { id: "TL-2", x: 369, y: 259, timer: 2.2, cycle: 6.5, nsGreen: false },
          { id: "TL-3", x: 911, y: 101, timer: 4.1, cycle: 6.5, nsGreen: true },
        ],
        rechargePads: [
          { x: 369, y: 101, label: "Boost & Energy Dock" },
          { x: 911, y: 432, label: "Boost & Energy Dock" },
        ],
        traffic: [
          {
            waypoints: [
              { x: 135, y: 119 },
              { x: 1181, y: 119 },
              { x: 1181, y: 631 },
              { x: 135, y: 631 },
            ],
            speed: 168,
            color: "#ef4444",
            kind: "sedan",
          },
          {
            waypoints: [
              { x: 1145, y: 595 },
              { x: 99, y: 595 },
              { x: 99, y: 83 },
              { x: 1145, y: 83 },
            ],
            speed: 162,
            color: "#facc15",
            kind: "taxi",
          },
          {
            waypoints: [
              { x: 382, y: 83 },
              { x: 382, y: 631 },
              { x: 356, y: 631 },
              { x: 356, y: 83 },
            ],
            speed: 148,
            color: "#38bdf8",
            kind: "van",
          },
          {
            waypoints: [
              { x: 658, y: 245 },
              { x: 658, y: 631 },
              { x: 622, y: 631 },
              { x: 622, y: 245 },
            ],
            speed: 156,
            color: "#22c55e",
            kind: "sedan",
          },
          {
            waypoints: [
              { x: 117, y: 272 },
              { x: 1163, y: 272 },
              { x: 1163, y: 246 },
              { x: 117, y: 246 },
            ],
            speed: 145,
            color: "#fb923c",
            kind: "van",
          },
        ],
        pedestrians: [
          { x1: 158, y1: 395, x2: 158, y2: 469, speed: 45 },
          { x1: 595, y1: 64, x2: 595, y2: 138, speed: 48 },
          { x1: 946, y1: 395, x2: 946, y2: 469, speed: 46 },
          { x1: 1118, y1: 230, x2: 1118, y2: 288, speed: 44 },
          { x1: 334, y1: 576, x2: 334, y2: 650, speed: 45 },
        ],
        movingHazards: [],
      };
    }

    // LEVEL 4 – ULTIMATE MESSENGER CHALLENGE (Very Hard)
    const vRoads = [
      { x: 72, w: 70, cx: 107 },
      { x: 328, w: 62, cx: 359 },
      { x: 605, w: 70, cx: 640 },
      { x: 890, w: 62, cx: 921 },
      { x: 1138, w: 70, cx: 1173 },
    ];
    const hRoads = [
      { y: 58, h: 70, cy: 93 },
      { y: 228, h: 62, cy: 259 },
      { y: 410, h: 62, cy: 441 },
      { y: 582, h: 70, cy: 617 },
    ];
    const blocks = createBlocksFromGrid(vRoads, hRoads, [
      { kind: "office", color: "#2b3954", label: "NEXUS HQ" },
      { kind: "office", color: "#3d3359", label: "STOCK EXCHANGE" },
      { kind: "office", color: "#24485c", label: "METRO HOSPITAL" },
      { kind: "shops", color: "#523544", label: "SKYLINE TOWER" },
      { kind: "park", color: "#184739", label: "CENTRAL GREEN" },
      { kind: "office", color: "#334155", label: "CIVIC CENTER" },
      { kind: "shops", color: "#4b3b34", label: "HARBOR MART" },
      { kind: "office", color: "#343b5c", label: "VIP PENTHOUSE" },
      { kind: "office", color: "#2c4654", label: "SW FREIGHT" },
      { kind: "shops", color: "#45344f", label: "HARBOR TERMINAL" },
      { kind: "office", color: "#384152", label: "SOUTH ARCADE" },
      { kind: "park", color: "#1c4b3c", label: "BAYSIDE PARK" },
    ]);

    return {
      id: 4,
      name: "Ultimate Messenger Challenge",
      difficulty: "Very Hard",
      timeLimit: 100,
      maxHits: 4,
      maxCarry: 3,
      orderedDeliveries: false,
      energyDrainRate: 3.9,
      energyAutoRegen: 0.0,
      limitedBoost: true,
      boostDrainRate: 38,
      hasTutorial: false,
      spawn: { x: 107, y: 441, angle: 0 },
      vRoads,
      hRoads,
      blocks,
      packages: [
        {
          id: "PKG-A",
          code: "A",
          order: 1,
          color: "#ff6b35",
          pickupName: "NW Terminal",
          destName: "Skyline Tower",
          px: 107,
          py: 93,
          dx: 1173,
          dy: 93,
        },
        {
          id: "PKG-B",
          code: "B",
          order: 2,
          color: "#00e5ff",
          pickupName: "SW Freight",
          destName: "Stock Exchange",
          px: 359,
          py: 617,
          dx: 921,
          dy: 93,
        },
        {
          id: "PKG-C",
          code: "C",
          order: 3,
          color: "#a855f7",
          pickupName: "Midtown Lab",
          destName: "Central Hospital",
          px: 640,
          py: 259,
          dx: 107,
          dy: 617,
        },
        {
          id: "PKG-D",
          code: "D",
          order: 4,
          color: "#22c55e",
          pickupName: "East Dock",
          destName: "Harbor Terminal",
          px: 1173,
          py: 441,
          dx: 640,
          dy: 617,
        },
        {
          id: "PKG-E",
          code: "E",
          order: 5,
          color: "#ec4899",
          pickupName: "South Arcade",
          destName: "Civic Center",
          px: 921,
          py: 441,
          dx: 359,
          dy: 259,
        },
        {
          id: "PKG-X",
          code: "★",
          order: 6,
          isBonus: true,
          color: "#facc15",
          pickupName: "VIP Vault (Bonus)",
          destName: "VIP Penthouse",
          px: 640,
          py: 93,
          dx: 1173,
          dy: 617,
        },
      ],
      obstacles: [
        { x: 215, y: 410, w: 54, h: 62, kind: "closure", label: "METRO DIG" },
        { x: 485, y: 242, w: 30, h: 30, kind: "cones" },
        { x: 775, y: 424, w: 30, h: 30, kind: "cones" },
      ],
      barriers: [
        { id: "B4-MID", x: 605, y: 336, w: 70, h: 28, closed: true, label: "EXPRESS GATE" },
        { id: "B4-EAST", x: 1030, y: 58, w: 28, h: 70, closed: true, label: "SKYBRIDGE" },
        { id: "B4-SOUTH", x: 765, y: 582, w: 28, h: 70, closed: true, label: "TUNNEL GATE" },
      ],
      switches: [
        {
          id: "SW-1",
          x: 359,
          y: 441,
          active: false,
          label: "Expressway & Signal",
          togglesBarriers: ["B4-MID"],
          flipsLights: ["TL-1", "TL-3"],
        },
        {
          id: "SW-2",
          x: 921,
          y: 259,
          active: false,
          label: "Skybridge & Tunnel",
          togglesBarriers: ["B4-EAST", "B4-SOUTH"],
          flipsLights: ["TL-2", "TL-4"],
        },
      ],
      trafficLights: [
        { id: "TL-1", x: 359, y: 259, timer: 0, cycle: 5.5, nsGreen: true },
        { id: "TL-2", x: 640, y: 441, timer: 2.0, cycle: 5.5, nsGreen: false },
        { id: "TL-3", x: 921, y: 93, timer: 3.5, cycle: 5.5, nsGreen: true },
        { id: "TL-4", x: 921, y: 617, timer: 1.0, cycle: 5.5, nsGreen: false },
      ],
      rechargePads: [
        { x: 235, y: 93, label: "Nitro & Energy Pod" },
        { x: 640, y: 441, label: "Central Energy Hub" },
        { x: 1173, y: 259, label: "East Charger" },
      ],
      traffic: [
        {
          waypoints: [
            { x: 124, y: 110 },
            { x: 1190, y: 110 },
            { x: 1190, y: 634 },
            { x: 124, y: 634 },
          ],
          speed: 185,
          color: "#ef4444",
          kind: "sedan",
        },
        {
          waypoints: [
            { x: 1156, y: 600 },
            { x: 90, y: 600 },
            { x: 90, y: 76 },
            { x: 1156, y: 76 },
          ],
          speed: 178,
          color: "#facc15",
          kind: "taxi",
        },
        {
          waypoints: [
            { x: 373, y: 76 },
            { x: 373, y: 634 },
            { x: 345, y: 634 },
            { x: 345, y: 76 },
          ],
          speed: 165,
          color: "#38bdf8",
          kind: "van",
        },
        {
          waypoints: [
            { x: 935, y: 634 },
            { x: 935, y: 76 },
            { x: 907, y: 76 },
            { x: 907, y: 634 },
          ],
          speed: 170,
          color: "#22c55e",
          kind: "sedan",
        },
        {
          waypoints: [
            { x: 107, y: 273 },
            { x: 1173, y: 273 },
            { x: 1173, y: 245 },
            { x: 107, y: 245 },
          ],
          speed: 162,
          color: "#fb923c",
          kind: "van",
        },
        {
          waypoints: [
            { x: 1173, y: 427 },
            { x: 345, y: 427 },
            { x: 345, y: 455 },
            { x: 1173, y: 455 },
          ],
          speed: 160,
          color: "#e879f9",
          kind: "sedan",
        },
      ],
      pedestrians: [
        { x1: 146, y1: 228, x2: 146, y2: 290, speed: 50 },
        { x1: 598, y1: 58, x2: 598, y2: 128, speed: 52 },
        { x1: 882, y1: 410, x2: 882, y2: 472, speed: 48 },
        { x1: 1130, y1: 228, x2: 1130, y2: 290, speed: 50 },
        { x1: 322, y1: 582, x2: 322, y2: 652, speed: 46 },
        { x1: 680, y1: 228, x2: 680, y2: 290, speed: 50 },
      ],
      movingHazards: [
        { x1: 420, y1: 93, x2: 585, y2: 93, speed: 95, r: 16, label: "SWEEPER" },
        { x1: 640, y1: 475, x2: 640, y2: 565, speed: 85, r: 16, label: "LOADER" },
      ],
    };
  }

  /* ------------------------------------------------------------------------
     4. MAIN GAME ENGINE
     ------------------------------------------------------------------------ */
  class BikeMessengerGame {
    constructor() {
      this.canvas = document.getElementById("game-canvas");
      this.ctx = this.canvas.getContext("2d");
      this.sound = new SoundManager();

      this.state = "MENU"; // MENU, LEVEL_SELECT, PLAYING, PAUSED, LEVEL_COMPLETE, GAME_OVER, GAME_WON
      this.prevModalReturn = "MENU";

      this.save = this.loadSave();
      this.sound.setMuted(this.save.muted);

      this.currentLevelId = 1;
      this.level = null;
      this.player = null;
      this.packages = [];
      this.traffic = [];
      this.pedestrians = [];
      this.movingHazards = [];
      this.barriers = [];
      this.switches = [];
      this.trafficLights = [];
      this.rechargePads = [];

      this.particles = [];
      this.skidMarks = [];
      this.floatingTexts = [];

      this.score = 0;
      this.efficiencyBonusTotal = 0;
      this.timeLeft = 0;
      this.hits = 0;
      this.elapsed = 0;
      this.tutorialStep = 0;
      this.tutorialTimer = 0;
      this.selectedMarker = null;
      this.activePrompt = null;
      this.exhaustedTimer = 0;
      this.campaignScores = { 1: 0, 2: 0, 3: 0, 4: 0 };

      this.keys = {};
      this.touch = {
        accel: false,
        brake: false,
        left: false,
        right: false,
        boost: false,
        ebrake: false,
      };

      this.lastTimestamp = 0;
      this.rafId = null;

      this.cacheDOM();
      this.bindEvents();
      this.refreshSaveUI();
      this.updateSoundButtons();
      this.showScreen("screen-menu");

      this.rafId = requestAnimationFrame((ts) => this.loop(ts));
    }

    /* ---------------- Persistence ---------------- */
    loadSave() {
      const defaults = {
        unlockedLevel: 1,
        bestScores: { 1: 0, 2: 0, 3: 0, 4: 0 },
        bestTotal: 0,
        muted: false,
      };
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return defaults;
        const parsed = JSON.parse(raw);
        return {
          unlockedLevel: clamp(Number(parsed.unlockedLevel) || 1, 1, 4),
          bestScores: Object.assign({}, defaults.bestScores, parsed.bestScores || {}),
          bestTotal: Number(parsed.bestTotal) || 0,
          muted: Boolean(parsed.muted),
        };
      } catch {
        return defaults;
      }
    }

    persistSave() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.save));
      } catch {
        // Ignore storage quota issues
      }
    }

    /* ---------------- DOM Caching & Events ---------------- */
    cacheDOM() {
      this.screens = {
        menu: document.getElementById("screen-menu"),
        levels: document.getElementById("screen-levels"),
        instructions: document.getElementById("screen-instructions"),
        credits: document.getElementById("screen-credits"),
        game: document.getElementById("screen-game"),
        pause: document.getElementById("screen-pause"),
        complete: document.getElementById("screen-level-complete"),
        gameover: document.getElementById("screen-gameover"),
        won: document.getElementById("screen-game-won"),
      };

      this.hud = {
        level: document.getElementById("hud-level"),
        score: document.getElementById("hud-score"),
        efficiency: document.getElementById("hud-efficiency"),
        timer: document.getElementById("hud-timer"),
        available: document.getElementById("hud-available"),
        collected: document.getElementById("hud-collected"),
        delivered: document.getElementById("hud-delivered"),
        speed: document.getElementById("hud-speed"),
        hits: document.getElementById("hud-hits"),
        energyPct: document.getElementById("hud-energy-pct"),
        energyFill: document.getElementById("hud-energy-fill"),
        progressPct: document.getElementById("hud-progress-pct"),
        progressFill: document.getElementById("hud-progress-fill"),
        destination: document.getElementById("hud-destination"),
        cargoTray: document.getElementById("hud-cargo-tray"),
        boostVal: document.getElementById("hud-boost-val"),
        tutorialBanner: document.getElementById("tutorial-banner"),
        tutorialText: document.getElementById("tutorial-text"),
        actionPrompt: document.getElementById("action-prompt"),
        tooltip: document.getElementById("marker-tooltip"),
        tooltipTitle: document.getElementById("tooltip-title"),
        tooltipBody: document.getElementById("tooltip-body"),
      };
    }

    bindEvents() {
      // Menu navigation
      document.getElementById("btn-play").addEventListener("click", () => {
        this.sound.init();
        this.startLevel(this.save.unlockedLevel);
      });
      document.getElementById("btn-level-select").addEventListener("click", () => {
        this.sound.init();
        this.refreshSaveUI();
        this.state = "LEVEL_SELECT";
        this.showScreen("screen-levels");
      });
      document.getElementById("btn-levels-back").addEventListener("click", () => {
        this.state = "MENU";
        this.showScreen("screen-menu");
      });
      document.getElementById("btn-instructions").addEventListener("click", () => {
        this.prevModalReturn = "MENU";
        this.showScreen("screen-instructions", true);
      });
      document.getElementById("btn-instructions-close").addEventListener("click", () => {
        this.screens.instructions.classList.remove("active");
      });
      document.getElementById("btn-credits").addEventListener("click", () => {
        this.showScreen("screen-credits", true);
      });
      document.getElementById("btn-credits-close").addEventListener("click", () => {
        this.screens.credits.classList.remove("active");
      });

      // Level select play buttons
      document.querySelectorAll(".btn-play-level").forEach((btn) => {
        btn.addEventListener("click", () => {
          const lvl = Number(btn.dataset.level);
          if (lvl <= this.save.unlockedLevel) {
            this.sound.init();
            this.startLevel(lvl);
          }
        });
      });

      // Sound toggles
      document.querySelectorAll(".sound-toggle").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.save.muted = !this.save.muted;
          this.sound.setMuted(this.save.muted);
          this.persistSave();
          this.updateSoundButtons();
        });
      });

      // Gameplay HUD buttons
      document.getElementById("btn-pause").addEventListener("click", () => this.togglePause());
      document.getElementById("btn-restart-hud").addEventListener("click", () => this.restartLevel());
      document.getElementById("btn-tooltip-close").addEventListener("click", () => {
        this.selectedMarker = null;
        this.hud.tooltip.classList.add("hidden");
      });

      // Pause overlay
      document.getElementById("btn-resume").addEventListener("click", () => this.togglePause());
      document.getElementById("btn-restart-pause").addEventListener("click", () => this.restartLevel());
      document.getElementById("btn-menu-pause").addEventListener("click", () => this.returnToMenu());

      // Level complete overlay
      document.getElementById("btn-next-level").addEventListener("click", () => {
        if (this.currentLevelId < 4) {
          this.startLevel(this.currentLevelId + 1);
        }
      });
      document.getElementById("btn-replay-level").addEventListener("click", () => this.restartLevel());
      document.getElementById("btn-menu-complete").addEventListener("click", () => this.returnToMenu());

      // Game Over overlay
      document.getElementById("btn-retry").addEventListener("click", () => this.restartLevel());
      document.getElementById("btn-levels-go").addEventListener("click", () => this.goToLevelSelect());
      document.getElementById("btn-menu-go").addEventListener("click", () => this.returnToMenu());

      // Game Won overlay
      document.getElementById("btn-play-again").addEventListener("click", () => this.startLevel(1));
      document.getElementById("btn-levels-won").addEventListener("click", () => this.goToLevelSelect());
      document.getElementById("btn-menu-won").addEventListener("click", () => this.returnToMenu());

      // Keyboard controls
      window.addEventListener("keydown", (e) => this.handleKeyDown(e));
      window.addEventListener("keyup", (e) => this.handleKeyUp(e));

      // Mouse click on canvas markers
      this.canvas.addEventListener("click", (e) => this.handleCanvasClick(e));

      // Mobile touch controls
      document.querySelectorAll("[data-control]").forEach((btn) => {
        const ctrl = btn.dataset.control;
        const press = (ev) => {
          ev.preventDefault();
          this.sound.init();
          this.touch[ctrl] = true;
          btn.classList.add("pressed");
        };
        const release = (ev) => {
          ev.preventDefault();
          this.touch[ctrl] = false;
          btn.classList.remove("pressed");
        };
        btn.addEventListener("pointerdown", press);
        btn.addEventListener("pointerup", release);
        btn.addEventListener("pointerleave", release);
        btn.addEventListener("pointercancel", release);
      });

      const mobileAct = document.getElementById("m-btn-action");
      mobileAct.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.sound.init();
        if (this.state === "PLAYING") this.triggerContextAction();
      });
    }

    handleKeyDown(e) {
      const code = e.code;
      if (
        ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(code) &&
        this.state === "PLAYING"
      ) {
        e.preventDefault();
      }

      if (code === "Escape") {
        if (this.state === "PLAYING" || this.state === "PAUSED") {
          this.togglePause();
        }
        return;
      }

      if (code === "KeyR" && !e.repeat && (this.state === "PLAYING" || this.state === "PAUSED")) {
        this.restartLevel();
        return;
      }

      if (code === "KeyE" && !e.repeat && this.state === "PLAYING") {
        this.triggerContextAction();
      }

      this.keys[code] = true;
    }

    handleKeyUp(e) {
      this.keys[e.code] = false;
    }

    handleCanvasClick(e) {
      if (this.state !== "PLAYING") return;
      const rect = this.canvas.getBoundingClientRect();
      const cx = ((e.clientX - rect.left) / rect.width) * LOGICAL_WIDTH;
      const cy = ((e.clientY - rect.top) / rect.height) * LOGICAL_HEIGHT;

      // Check pickup and destination markers
      for (const pkg of this.packages) {
        if (pkg.status === "AVAILABLE" && dist(cx, cy, pkg.px, pkg.py) <= 32) {
          this.inspectMarker(pkg, "PICKUP");
          return;
        }
        if (pkg.status !== "DELIVERED" && dist(cx, cy, pkg.dx, pkg.dy) <= 32) {
          this.inspectMarker(pkg, "DEST");
          return;
        }
      }

      // Check switches
      for (const sw of this.switches) {
        if (dist(cx, cy, sw.x, sw.y) <= 30) {
          this.selectedMarker = { x: sw.x, y: sw.y, color: "#facc15" };
          this.hud.tooltipTitle.textContent = `${sw.id} — Switch`;
          this.hud.tooltipBody.innerHTML = `Controls: <strong>${sw.label}</strong><br/>Status: <strong>${sw.active ? "ACTIVATED" : "DEFAULT"}</strong><br/>Ride here &amp; press <kbd>E</kbd> to toggle.`;
          this.hud.tooltip.classList.remove("hidden");
          return;
        }
      }

      this.selectedMarker = null;
      this.hud.tooltip.classList.add("hidden");
    }

    inspectMarker(pkg, kind) {
      const targetX = kind === "PICKUP" ? pkg.px : pkg.dx;
      const targetY = kind === "PICKUP" ? pkg.py : pkg.dy;
      this.selectedMarker = { x: targetX, y: targetY, color: pkg.color, pkg };
      this.hud.tooltipTitle.textContent = `${pkg.id} (${kind === "PICKUP" ? "Pickup" : "Destination"})`;
      this.hud.tooltipBody.innerHTML = `
        <div><strong>From:</strong> ${pkg.pickupName}</div>
        <div><strong>To:</strong> ${pkg.destName}</div>
        <div><strong>Status:</strong> ${pkg.status}${pkg.isBonus ? " ★ BONUS" : ""}</div>
        ${this.level.orderedDeliveries ? `<div><strong>Priority Order:</strong> #${pkg.order}</div>` : ""}
      `;
      this.hud.tooltip.classList.remove("hidden");
    }

    showScreen(screenId, overlayOnly = false) {
      if (!overlayOnly) {
        Object.values(this.screens).forEach((el) => el.classList.remove("active"));
      }
      const target = document.getElementById(screenId);
      if (target) target.classList.add("active");
    }

    updateSoundButtons() {
      document.querySelectorAll(".sound-icon").forEach((el) => {
        el.textContent = this.save.muted ? "🔇" : "🔊";
      });
    }

    refreshSaveUI() {
      const bestTotal = Math.max(
        this.save.bestTotal,
        this.save.bestScores[1] + this.save.bestScores[2] + this.save.bestScores[3] + this.save.bestScores[4]
      );
      document.getElementById("menu-best-score").textContent = bestTotal;

      for (let i = 1; i <= 4; i++) {
        const badge = document.getElementById(`l${i}-lock-badge`);
        const scoreEl = document.getElementById(`l${i}-best-score`);
        const card = document.querySelector(`.level-card[data-level="${i}"]`);
        const btn = document.querySelector(`.btn-play-level[data-level="${i}"]`);
        const unlocked = i <= this.save.unlockedLevel;

        scoreEl.textContent = this.save.bestScores[i] || 0;
        if (unlocked) {
          badge.textContent = "UNLOCKED";
          badge.className = "status-pill unlocked";
          card.classList.remove("is-locked");
          btn.disabled = false;
        } else {
          badge.textContent = "🔒 LOCKED";
          badge.className = "status-pill locked";
          card.classList.add("is-locked");
          btn.disabled = true;
        }
      }
    }

    returnToMenu() {
      this.state = "MENU";
      this.refreshSaveUI();
      this.showScreen("screen-menu");
    }

    goToLevelSelect() {
      this.state = "LEVEL_SELECT";
      this.refreshSaveUI();
      this.showScreen("screen-levels");
    }

    /* ---------------- Level Lifecycle ---------------- */
    startLevel(levelNum) {
      this.currentLevelId = clamp(levelNum, 1, 4);
      this.level = getLevelConfig(this.currentLevelId);

      this.player = {
        x: this.level.spawn.x,
        y: this.level.spawn.y,
        angle: this.level.spawn.angle,
        speed: 0,
        radius: 14,
        energy: 100,
        boostFuel: 100,
        invulnTimer: 0,
        pedalPhase: 0,
        boosting: false,
        braking: false,
        cargo: [],
      };

      this.packages = this.level.packages.map((p) => ({
        ...p,
        status: "AVAILABLE", // AVAILABLE, COLLECTED, DELIVERED
        pickupTime: 0,
        deliveryTime: 0,
        distanceAtPickup: 0,
      }));

      this.barriers = this.level.barriers.map((b) => ({ ...b }));
      this.switches = this.level.switches.map((s) => ({ ...s, cooldown: 0 }));
      this.trafficLights = this.level.trafficLights.map((tl) => ({ ...tl }));
      this.rechargePads = this.level.rechargePads.map((rp) => ({ ...rp, cooldown: 0 }));

      this.traffic = this.level.traffic.map((t, idx) => ({
        ...t,
        wpIndex: 1 % t.waypoints.length,
        x: t.waypoints[0].x,
        y: t.waypoints[0].y,
        angle: Math.atan2(t.waypoints[1].y - t.waypoints[0].y, t.waypoints[1].x - t.waypoints[0].x),
        w: t.kind === "van" ? 36 : 32,
        h: t.kind === "van" ? 20 : 18,
        stopped: false,
        seed: idx,
      }));

      this.pedestrians = this.level.pedestrians.map((p, idx) => ({
        ...p,
        t: (idx * 0.27) % 1,
        dir: 1,
        x: p.x1,
        y: p.y1,
        radius: 8,
        walkPhase: idx * 1.4,
      }));

      this.movingHazards = this.level.movingHazards.map((m, idx) => ({
        ...m,
        t: (idx * 0.4) % 1,
        dir: 1,
        x: m.x1,
        y: m.y1,
      }));

      this.particles = [];
      this.skidMarks = [];
      this.floatingTexts = [];

      this.score = 0;
      this.efficiencyBonusTotal = 0;
      this.timeLeft = this.level.timeLimit;
      this.hits = 0;
      this.elapsed = 0;
      this.distanceRidden = 0;
      this.exhaustedTimer = 0;
      this.selectedMarker = null;
      this.hud.tooltip.classList.add("hidden");

      this.tutorialStep = this.level.hasTutorial ? 1 : 0;
      this.tutorialTimer = 0;
      this.updateTutorialBanner();

      this.keys = {};
      Object.keys(this.touch).forEach((k) => (this.touch[k] = false));

      this.state = "PLAYING";
      this.showScreen("screen-game");
      this.updateHUD();
    }

    restartLevel() {
      this.startLevel(this.currentLevelId);
    }

    togglePause() {
      if (this.state === "PLAYING") {
        this.state = "PAUSED";
        document.getElementById("pause-level-label").textContent = `Level ${this.level.id} — ${this.level.name}`;
        this.screens.pause.classList.add("active");
      } else if (this.state === "PAUSED") {
        this.state = "PLAYING";
        this.screens.pause.classList.remove("active");
      }
    }

    /* ---------------- Tutorial System (Level 1) ---------------- */
    updateTutorialBanner() {
      if (!this.level || !this.level.hasTutorial || this.tutorialStep === 0) {
        this.hud.tutorialBanner.classList.add("hidden");
        return;
      }
      this.hud.tutorialBanner.classList.remove("hidden");
      const messages = {
        1: "Step 1/4: Press W / ↑ to accelerate and A / D (← / →) to steer your bike!",
        2: "Step 2/4: Try Shift for Speed Boost and Spacebar for Emergency Brake!",
        3: "Step 3/4: Ride onto a glowing Pickup circle (PKG-A or PKG-B) and press E to collect!",
        4: "Step 4/4: Follow the matching color & letter marker to its Destination and press E to deliver!",
        5: "Awesome! Deliver the remaining package before the timer runs out!",
      };
      this.hud.tutorialText.textContent = messages[this.tutorialStep] || "";
    }

    /* ---------------- Main Loop ---------------- */
    loop(ts) {
      if (!this.lastTimestamp) this.lastTimestamp = ts;
      const dt = Math.min(0.05, (ts - this.lastTimestamp) / 1000);
      this.lastTimestamp = ts;

      if (this.state === "PLAYING") {
        this.update(dt);
        this.render();
      } else if (this.state === "PAUSED") {
        this.render();
      }

      this.rafId = requestAnimationFrame((nextTs) => this.loop(nextTs));
    }

    /* ---------------- Update Logic ---------------- */
    update(dt) {
      this.elapsed += dt;
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.triggerGameOver("TIME EXPIRED", "The delivery deadline expired before all packages arrived.", "⏱");
        return;
      }

      this.updatePlayer(dt);
      this.updateTrafficLights(dt);
      this.updateTraffic(dt);
      this.updatePedestrians(dt);
      this.updateMovingHazards(dt);
      this.updateRechargePads(dt);
      this.updateEffects(dt);
      this.checkInteractions();
      this.updateTutorialProgress(dt);
      this.updateHUD();
    }

    updateTutorialProgress(dt) {
      if (!this.level.hasTutorial) return;
      this.tutorialTimer += dt;

      if (this.tutorialStep === 1 && this.distanceRidden > 110) {
        this.tutorialStep = 2;
        this.tutorialTimer = 0;
        this.updateTutorialBanner();
      } else if (
        this.tutorialStep === 2 &&
        (this.player.boosting || this.player.braking || this.tutorialTimer > 5)
      ) {
        this.tutorialStep = 3;
        this.updateTutorialBanner();
      } else if (this.tutorialStep === 3 && this.packages.some((p) => p.status !== "AVAILABLE")) {
        this.tutorialStep = 4;
        this.updateTutorialBanner();
      } else if (this.tutorialStep === 4 && this.packages.some((p) => p.status === "DELIVERED")) {
        this.tutorialStep = 5;
        this.updateTutorialBanner();
      }
    }

    isOnRoad(x, y) {
      for (const vr of this.level.vRoads) {
        if (x >= vr.x && x <= vr.x + vr.w) return true;
      }
      for (const hr of this.level.hRoads) {
        if (y >= hr.y && y <= hr.y + hr.h) return true;
      }
      return false;
    }

    updatePlayer(dt) {
      const p = this.player;
      if (p.invulnTimer > 0) p.invulnTimer -= dt;

      const accelInput = this.keys.KeyW || this.keys.ArrowUp || this.touch.accel;
      const brakeInput = this.keys.KeyS || this.keys.ArrowDown || this.touch.brake;
      const leftInput = this.keys.KeyA || this.keys.ArrowLeft || this.touch.left;
      const rightInput = this.keys.KeyD || this.keys.ArrowRight || this.touch.right;
      const ebrakeInput = this.keys.Space || this.touch.ebrake;
      const boostInput = this.keys.ShiftLeft || this.keys.ShiftRight || this.touch.boost;

      // Boost availability
      const canBoost =
        boostInput &&
        p.energy > 12 &&
        (!this.level.limitedBoost || p.boostFuel > 1) &&
        (accelInput || p.speed > 40);

      if (canBoost && !p.boosting) {
        this.sound.playBoost();
      }
      p.boosting = canBoost;
      p.braking = ebrakeInput || (brakeInput && p.speed > 10);

      const onRoad = this.isOnRoad(p.x, p.y);
      const surfaceMult = onRoad ? 1.0 : 0.84; // Sidewalk / off-road edge slightly slower
      const fatigueMult = p.energy < 15 ? 0.58 : 1.0;

      const baseMaxSpeed = 245 * surfaceMult * fatigueMult;
      const maxSpeed = p.boosting ? baseMaxSpeed * 1.56 : baseMaxSpeed;
      const accelForce = (p.boosting ? 560 : 350) * fatigueMult;

      // Steering
      const steerDir = (rightInput ? 1 : 0) - (leftInput ? 1 : 0);
      if (steerDir !== 0) {
        const speedTurnFactor = Math.abs(p.speed) < 25 ? 0.72 : 1.0;
        const turnRate = 3.55 * speedTurnFactor;
        const reverseSign = p.speed < -15 ? -1 : 1;
        p.angle = normalizeAngle(p.angle + steerDir * turnRate * reverseSign * dt);
      }

      // Acceleration / Braking
      if (ebrakeInput) {
        if (p.speed > 0) {
          p.speed = Math.max(0, p.speed - 920 * dt);
        } else {
          p.speed = Math.min(0, p.speed + 920 * dt);
        }
        if (Math.abs(p.speed) > 45 && Math.random() < 0.75) {
          this.skidMarks.push({ x: p.x, y: p.y, angle: p.angle, life: 1.6 });
        }
      } else if (accelInput) {
        p.speed += accelForce * dt;
        if (p.speed > maxSpeed) {
          p.speed = Math.max(maxSpeed, p.speed - 360 * dt);
        }
      } else if (brakeInput) {
        if (p.speed > 0) {
          p.speed = Math.max(0, p.speed - 520 * dt);
        } else {
          p.speed = Math.max(-95, p.speed - 210 * dt);
        }
      } else {
        // Natural rolling resistance
        const drag = 190 * dt;
        if (Math.abs(p.speed) <= drag) p.speed = 0;
        else p.speed -= Math.sign(p.speed) * drag;
      }

      // Energy & boost fuel management
      const speedRatio = Math.abs(p.speed) / 245;
      if (p.boosting) {
        p.energy -= (this.level.energyDrainRate * 3.4 + 7.5) * dt;
        if (this.level.limitedBoost) {
          p.boostFuel = Math.max(0, p.boostFuel - this.level.boostDrainRate * dt);
        }
        if (Math.random() < 0.85) {
          this.spawnParticle(
            p.x - Math.cos(p.angle) * 14,
            p.y - Math.sin(p.angle) * 14,
            -Math.cos(p.angle) * 70 + (Math.random() - 0.5) * 35,
            -Math.sin(p.angle) * 70 + (Math.random() - 0.5) * 35,
            "#00e5ff",
            0.35,
            4
          );
        }
      } else if (accelInput && Math.abs(p.speed) > 20) {
        p.energy -= this.level.energyDrainRate * (0.6 + speedRatio * 0.6) * dt;
      } else {
        p.energy += this.level.energyAutoRegen * dt;
      }
      p.energy = clamp(p.energy, 0, 100);

      // Check energy exhaustion lose condition (for Levels 2-4)
      if (p.energy <= 0 && this.level.id >= 2) {
        this.exhaustedTimer += dt;
        p.speed *= 0.88;
        if (this.exhaustedTimer >= 1.5) {
          this.triggerGameOver(
            "ENERGY EXHAUSTED",
            "Your messenger stamina hit 0% before completing the deliveries!",
            "⚡"
          );
          return;
        }
      } else {
        this.exhaustedTimer = 0;
      }

      // Move bicycle
      const moveDist = p.speed * dt;
      p.x += Math.cos(p.angle) * moveDist;
      p.y += Math.sin(p.angle) * moveDist;
      this.distanceRidden += Math.abs(moveDist);

      p.pedalPhase += Math.abs(moveDist) * 0.14;
      this.sound.pedalTimer -= dt;
      if (this.sound.pedalTimer <= 0 && Math.abs(p.speed) > 45) {
        this.sound.playPedalTick(speedRatio);
        this.sound.pedalTimer = clamp(0.28 - speedRatio * 0.15, 0.09, 0.28);
      }

      // Clamp to screen
      p.x = clamp(p.x, p.radius + 4, LOGICAL_WIDTH - p.radius - 4);
      p.y = clamp(p.y, p.radius + 4, LOGICAL_HEIGHT - p.radius - 4);

      // Resolve collisions with buildings, closures, and closed barriers
      let hitSolid = false;
      for (const blk of this.level.blocks) {
        if (resolveCircleRect(p, blk)) hitSolid = true;
      }
      for (const obs of this.level.obstacles) {
        if (resolveCircleRect(p, obs)) {
          hitSolid = true;
          if (obs.kind === "cones") {
            this.registerCollision(10, "Hit traffic cones!", obs.x + obs.w / 2, obs.y + obs.h / 2, false);
          }
        }
      }
      for (const bar of this.barriers) {
        if (bar.closed && resolveCircleRect(p, bar)) {
          hitSolid = true;
        }
      }

      if (hitSolid) {
        p.speed *= 0.45;
      }
    }

    updateTrafficLights(dt) {
      for (const tl of this.trafficLights) {
        tl.timer += dt;
        if (tl.timer >= tl.cycle) {
          tl.timer -= tl.cycle;
          tl.nsGreen = !tl.nsGreen;
        }
      }
    }

    updateTraffic(dt) {
      for (const car of this.traffic) {
        const target = car.waypoints[car.wpIndex];
        const dx = target.x - car.x;
        const dy = target.y - car.y;
        const d = Math.hypot(dx, dy);

        if (d < 6) {
          car.wpIndex = (car.wpIndex + 1) % car.waypoints.length;
          continue;
        }

        const desiredAngle = Math.atan2(dy, dx);
        const horizontal = Math.abs(Math.cos(desiredAngle)) > Math.abs(Math.sin(desiredAngle));

        // Check red light ahead
        let mustStop = false;
        for (const tl of this.trafficLights) {
          const distToLight = dist(car.x, car.y, tl.x, tl.y);
          if (distToLight > 26 && distToLight < 78) {
            const toLightDot = (tl.x - car.x) * Math.cos(desiredAngle) + (tl.y - car.y) * Math.sin(desiredAngle);
            if (toLightDot > 0) {
              const isGreen = horizontal ? !tl.nsGreen : tl.nsGreen;
              if (!isGreen) mustStop = true;
            }
          }
        }

        // Check closed barrier ahead
        for (const bar of this.barriers) {
          if (bar.closed) {
            const bx = bar.x + bar.w / 2;
            const by = bar.y + bar.h / 2;
            if (dist(car.x, car.y, bx, by) < 52) {
              const dot = (bx - car.x) * Math.cos(desiredAngle) + (by - car.y) * Math.sin(desiredAngle);
              if (dot > 0) mustStop = true;
            }
          }
        }

        car.stopped = mustStop;
        if (!mustStop) {
          car.angle = desiredAngle;
          const step = Math.min(d, car.speed * dt);
          car.x += (dx / d) * step;
          car.y += (dy / d) * step;
        }

        // Car-player collision
        const carRect = {
          x: car.x - car.w / 2,
          y: car.y - car.h / 2,
          w: car.w,
          h: car.h,
        };
        if (circleIntersectsRect(this.player.x, this.player.y, this.player.radius, carRect)) {
          this.registerCollision(45, "Traffic Crash!", car.x, car.y, true);
        }
      }
    }

    updatePedestrians(dt) {
      for (const ped of this.pedestrians) {
        const len = dist(ped.x1, ped.y1, ped.x2, ped.y2) || 1;
        ped.t += (ped.dir * ped.speed * dt) / len;
        if (ped.t >= 1) {
          ped.t = 1;
          ped.dir = -1;
        } else if (ped.t <= 0) {
          ped.t = 0;
          ped.dir = 1;
        }
        ped.x = ped.x1 + (ped.x2 - ped.x1) * ped.t;
        ped.y = ped.y1 + (ped.y2 - ped.y1) * ped.t;
        ped.walkPhase += dt * 7;

        if (dist(this.player.x, this.player.y, ped.x, ped.y) < this.player.radius + ped.radius) {
          this.registerCollision(60, "Pedestrian Hit!", ped.x, ped.y, true);
        }
      }
    }

    updateMovingHazards(dt) {
      for (const mh of this.movingHazards) {
        const len = dist(mh.x1, mh.y1, mh.x2, mh.y2) || 1;
        mh.t += (mh.dir * mh.speed * dt) / len;
        if (mh.t >= 1) {
          mh.t = 1;
          mh.dir = -1;
        } else if (mh.t <= 0) {
          mh.t = 0;
          mh.dir = 1;
        }
        mh.x = mh.x1 + (mh.x2 - mh.x1) * mh.t;
        mh.y = mh.y1 + (mh.y2 - mh.y1) * mh.t;

        if (dist(this.player.x, this.player.y, mh.x, mh.y) < this.player.radius + mh.r) {
          this.registerCollision(55, "Hazard Vehicle Hit!", mh.x, mh.y, true);
        }
      }
    }

    updateRechargePads(dt) {
      for (const rp of this.rechargePads) {
        if (rp.cooldown > 0) rp.cooldown -= dt;
        if (rp.cooldown <= 0 && dist(this.player.x, this.player.y, rp.x, rp.y) < 30) {
          if (this.player.energy < 99 || (this.level.limitedBoost && this.player.boostFuel < 99)) {
            this.player.energy = clamp(this.player.energy + 45, 0, 100);
            if (this.level.limitedBoost) {
              this.player.boostFuel = clamp(this.player.boostFuel + 30, 0, 100);
            }
            rp.cooldown = 7.0;
            this.sound.playRecharge();
            this.addFloatingText(rp.x, rp.y - 16, "+ENERGY RECHARGED!", "#22c55e");
            for (let i = 0; i < 12; i++) {
              const ang = (Math.PI * 2 * i) / 12;
              this.spawnParticle(rp.x, rp.y, Math.cos(ang) * 90, Math.sin(ang) * 90, "#4ade80", 0.5, 4);
            }
          }
        }
      }
    }

    registerCollision(penaltyPts, label, hitX, hitY, countHit = true) {
      if (this.player.invulnTimer > 0) return;

      this.player.invulnTimer = 1.15;
      this.score = Math.max(0, this.score - penaltyPts);
      this.player.energy = Math.max(0, this.player.energy - 14);

      // Knockback away from obstacle
      const awayAngle = Math.atan2(this.player.y - hitY, this.player.x - hitX);
      this.player.x += Math.cos(awayAngle) * 16;
      this.player.y += Math.sin(awayAngle) * 16;
      this.player.speed = -55;

      this.sound.playCollision();
      this.addFloatingText(this.player.x, this.player.y - 20, `${label} -${penaltyPts}`, "#ef4444");

      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 50 + Math.random() * 110;
        this.spawnParticle(this.player.x, this.player.y, Math.cos(a) * sp, Math.sin(a) * sp, "#f97316", 0.45, 4);
      }

      if (countHit) {
        this.hits += 1;
        if (this.hits >= this.level.maxHits) {
          this.triggerGameOver(
            "BIKE DISABLED",
            `Too many traffic collisions (${this.hits}/${this.level.maxHits}) wrecked your courier bike!`,
            "💥"
          );
        }
      }
    }

    /* ---------------- Interactions (Pickup, Deliver, Switches) ---------------- */
    checkInteractions() {
      const p = this.player;
      let prompt = null;

      // Switch cooldowns
      for (const sw of this.switches) {
        if (dist(p.x, p.y, sw.x, sw.y) < 42) {
          prompt = `Press [E] to toggle ${sw.label}`;
        }
      }

      // Pickups
      for (const pkg of this.packages) {
        if (pkg.status === "AVAILABLE" && dist(p.x, p.y, pkg.px, pkg.py) < 40) {
          if (p.cargo.length < this.level.maxCarry) {
            prompt = `Press [E] to pick up ${pkg.id} (→ ${pkg.destName})`;
          } else {
            prompt = `Cargo bag full (${this.level.maxCarry} max)! Deliver a package first.`;
          }
        }
      }

      // Destinations
      for (const pkg of this.packages) {
        if (pkg.status !== "DELIVERED" && dist(p.x, p.y, pkg.dx, pkg.dy) < 42) {
          if (p.cargo.includes(pkg.id)) {
            prompt = `Press [E] to DELIVER ${pkg.id} at ${pkg.destName}!`;
          } else if (p.cargo.length > 0) {
            prompt = `Zone [${pkg.code}] ${pkg.destName} — Wrong package in bag!`;
          }
        }
      }

      this.activePrompt = prompt;
      if (prompt) {
        this.hud.actionPrompt.textContent = prompt;
        this.hud.actionPrompt.classList.remove("hidden");
      } else {
        this.hud.actionPrompt.classList.add("hidden");
      }
    }

    triggerContextAction() {
      const p = this.player;

      // 1. Check delivery at destination first
      const nearDestPkg = this.packages.find(
        (pkg) => pkg.status !== "DELIVERED" && dist(p.x, p.y, pkg.dx, pkg.dy) < 46
      );
      if (nearDestPkg && p.cargo.length > 0) {
        if (p.cargo.includes(nearDestPkg.id)) {
          // Level 3 ordered check
          if (this.level.orderedDeliveries) {
            const nextOrder = this.packages.filter((x) => !x.isBonus && x.status !== "DELIVERED")
              .reduce((min, x) => Math.min(min, x.order), Infinity);
            if (nearDestPkg.order !== nextOrder) {
              this.score = Math.max(0, this.score - 50);
              this.sound.playError();
              this.addFloatingText(p.x, p.y - 24, `ORDER LOCKED! Deliver #${nextOrder} first! (-50)`, "#ef4444");
              return;
            }
          }

          // Successful delivery!
          nearDestPkg.status = "DELIVERED";
          nearDestPkg.deliveryTime = this.elapsed;
          p.cargo = p.cargo.filter((id) => id !== nearDestPkg.id);

          const deliveryDuration = Math.max(1, this.elapsed - nearDestPkg.pickupTime);
          const basePts = nearDestPkg.isBonus ? 500 : 250;
          const speedBonus = Math.round(clamp(180 - deliveryDuration * 4, 20, 180));

          const optimalDist = Math.abs(nearDestPkg.dx - nearDestPkg.px) + Math.abs(nearDestPkg.dy - nearDestPkg.py);
          const actualDist = Math.max(optimalDist, this.distanceRidden - nearDestPkg.distanceAtPickup);
          const effRatio = clamp(optimalDist / actualDist, 0.3, 1.15);
          const effBonus = Math.round(effRatio * 140);

          const totalEarned = basePts + speedBonus + effBonus;
          this.score += totalEarned;
          this.efficiencyBonusTotal += effBonus;
          p.energy = clamp(p.energy + 12, 0, 100); // Small stamina boost on dropoff

          this.sound.playDelivery(nearDestPkg.isBonus);
          this.addFloatingText(
            nearDestPkg.dx,
            nearDestPkg.dy - 22,
            `DELIVERED ${nearDestPkg.id}! +${totalEarned} (Eff +${effBonus})`,
            "#22c55e"
          );
          for (let i = 0; i < 20; i++) {
            const a = (Math.PI * 2 * i) / 20;
            this.spawnParticle(
              nearDestPkg.dx,
              nearDestPkg.dy,
              Math.cos(a) * 120,
              Math.sin(a) * 120,
              nearDestPkg.color,
              0.65,
              5
            );
          }

          this.checkLevelCompletion();
          return;
        } else {
          // Incorrect destination penalty!
          this.score = Math.max(0, this.score - 75);
          this.sound.playError();
          this.addFloatingText(p.x, p.y - 22, `WRONG DESTINATION! Needs ${nearDestPkg.id} (-75)`, "#ef4444");
          return;
        }
      }

      // 2. Check pickup point
      const nearPickupPkg = this.packages.find(
        (pkg) => pkg.status === "AVAILABLE" && dist(p.x, p.y, pkg.px, pkg.py) < 46
      );
      if (nearPickupPkg) {
        if (p.cargo.length >= this.level.maxCarry) {
          this.sound.playError();
          this.addFloatingText(p.x, p.y - 20, "BAG FULL! Deliver a package first", "#facc15");
          return;
        }
        nearPickupPkg.status = "COLLECTED";
        nearPickupPkg.pickupTime = this.elapsed;
        nearPickupPkg.distanceAtPickup = this.distanceRidden;
        p.cargo.push(nearPickupPkg.id);
        this.sound.playPickup();
        this.addFloatingText(
          nearPickupPkg.px,
          nearPickupPkg.py - 20,
          `COLLECTED ${nearPickupPkg.id} → ${nearPickupPkg.destName}`,
          nearPickupPkg.color
        );
        for (let i = 0; i < 14; i++) {
          const a = (Math.PI * 2 * i) / 14;
          this.spawnParticle(nearPickupPkg.px, nearPickupPkg.py, Math.cos(a) * 85, Math.sin(a) * 85, nearPickupPkg.color, 0.45, 4);
        }
        return;
      }

      // 3. Check environmental switch
      const nearSwitch = this.switches.find((sw) => dist(p.x, p.y, sw.x, sw.y) < 48);
      if (nearSwitch) {
        nearSwitch.active = !nearSwitch.active;
        for (const barId of nearSwitch.togglesBarriers) {
          const bar = this.barriers.find((b) => b.id === barId);
          if (bar) bar.closed = !bar.closed;
        }
        for (const tlId of nearSwitch.flipsLights || []) {
          const tl = this.trafficLights.find((t) => t.id === tlId);
          if (tl) {
            tl.nsGreen = !tl.nsGreen;
            tl.timer = 0;
          }
        }
        this.sound.playSwitch();
        this.addFloatingText(nearSwitch.x, nearSwitch.y - 22, `${nearSwitch.id} TOGGLED!`, "#facc15");
      }
    }

    checkLevelCompletion() {
      const corePackages = this.packages.filter((p) => !p.isBonus);
      const allCoreDelivered = corePackages.every((p) => p.status === "DELIVERED");
      if (!allCoreDelivered) return;

      const timeBonus = Math.round(this.timeLeft * 15);
      this.score += timeBonus;
      this.campaignScores[this.currentLevelId] = this.score;

      // Persist best score & unlock next level
      if (this.score > (this.save.bestScores[this.currentLevelId] || 0)) {
        this.save.bestScores[this.currentLevelId] = this.score;
      }
      if (this.currentLevelId < 4 && this.save.unlockedLevel < this.currentLevelId + 1) {
        this.save.unlockedLevel = this.currentLevelId + 1;
      }

      const campaignSum =
        this.campaignScores[1] + this.campaignScores[2] + this.campaignScores[3] + this.campaignScores[4];
      const bestSum =
        this.save.bestScores[1] + this.save.bestScores[2] + this.save.bestScores[3] + this.save.bestScores[4];
      this.save.bestTotal = Math.max(this.save.bestTotal, campaignSum, bestSum);
      this.persistSave();
      this.refreshSaveUI();

      this.sound.playLevelComplete();

      const deliveredCount = this.packages.filter((p) => p.status === "DELIVERED").length;
      if (this.currentLevelId < 4) {
        this.state = "LEVEL_COMPLETE";
        document.getElementById("complete-subtitle").textContent =
          `Level ${this.currentLevelId} (${this.level.name}) Cleared — Level ${this.currentLevelId + 1} Unlocked!`;
        document.getElementById("lc-score").textContent = this.score;
        document.getElementById("lc-time").textContent = `${Math.ceil(this.timeLeft)}s`;
        document.getElementById("lc-deliveries").textContent = `${deliveredCount} / ${this.packages.length}`;
        document.getElementById("lc-efficiency").textContent = `+${this.efficiencyBonusTotal}`;
        document.getElementById("lc-time-bonus").textContent = `+${timeBonus}`;
        document.getElementById("lc-best").textContent = this.save.bestScores[this.currentLevelId];
        this.screens.complete.classList.add("active");
      } else {
        // Final Victory! (Level 4 completed)
        this.state = "GAME_WON";
        const totalScore =
          (this.campaignScores[1] || this.save.bestScores[1]) +
          (this.campaignScores[2] || this.save.bestScores[2]) +
          (this.campaignScores[3] || this.save.bestScores[3]) +
          this.score;
        const rating = this.score >= 2600 ? "S-RANK LEGEND" : this.score >= 2000 ? "A-RANK ACE" : "B-RANK PRO";

        document.getElementById("gw-l4-score").textContent = this.score;
        document.getElementById("gw-total-score").textContent = totalScore;
        document.getElementById("gw-rating").textContent = rating;
        document.getElementById("gw-time").textContent = `${Math.ceil(this.timeLeft)}s`;
        document.getElementById("gw-efficiency").textContent = `+${this.efficiencyBonusTotal}`;
        document.getElementById("gw-best").textContent = this.save.bestTotal;
        this.screens.won.classList.add("active");
      }
    }

    triggerGameOver(title, reason, icon) {
      this.state = "GAME_OVER";
      this.sound.playGameOver();
      const deliveredCount = this.packages.filter((p) => p.status === "DELIVERED").length;
      const coreTotal = this.packages.filter((p) => !p.isBonus).length;

      document.getElementById("go-icon").textContent = icon;
      document.getElementById("go-title").textContent = title;
      document.getElementById("go-reason").textContent = reason;
      document.getElementById("go-score").textContent = this.score;
      document.getElementById("go-deliveries").textContent = `${deliveredCount} / ${coreTotal}`;
      document.getElementById("go-best").textContent = this.save.bestScores[this.currentLevelId] || 0;
      document.getElementById("go-hits").textContent = `${this.hits} / ${this.level.maxHits}`;
      this.screens.gameover.classList.add("active");
    }

    /* ---------------- Effects & Particles ---------------- */
    spawnParticle(x, y, vx, vy, color, life, size) {
      this.particles.push({ x, y, vx, vy, color, life, maxLife: life, size });
    }

    addFloatingText(x, y, text, color) {
      this.floatingTexts.push({ x, y, text, color, life: 1.7, maxLife: 1.7 });
    }

    updateEffects(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.life -= dt;
        if (pt.life <= 0) this.particles.splice(i, 1);
      }
      for (let i = this.skidMarks.length - 1; i >= 0; i--) {
        this.skidMarks[i].life -= dt;
        if (this.skidMarks[i].life <= 0) this.skidMarks.splice(i, 1);
      }
      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const ft = this.floatingTexts[i];
        ft.y -= 26 * dt;
        ft.life -= dt;
        if (ft.life <= 0) this.floatingTexts.splice(i, 1);
      }
    }

    /* ---------------- HUD Sync ---------------- */
    updateHUD() {
      const corePkgs = this.packages.filter((p) => !p.isBonus);
      const availCount = this.packages.filter((p) => p.status === "AVAILABLE").length;
      const heldCount = this.player.cargo.length;
      const deliveredCore = corePkgs.filter((p) => p.status === "DELIVERED").length;
      const progress = Math.round((deliveredCore / corePkgs.length) * 100);

      this.hud.level.textContent = `${this.currentLevelId} / 4`;
      this.hud.score.textContent = this.score;
      this.hud.efficiency.textContent = `+${this.efficiencyBonusTotal}`;
      this.hud.timer.textContent = formatTime(this.timeLeft);
      this.hud.timer.classList.toggle("timer-danger", this.timeLeft <= 20);

      this.hud.available.textContent = availCount;
      this.hud.collected.textContent = heldCount;
      this.hud.delivered.textContent = `${deliveredCore}/${corePkgs.length}`;

      const kmh = Math.round(Math.abs(this.player.speed) * 0.19);
      this.hud.speed.textContent = `${kmh} km/h`;
      this.hud.hits.textContent = `${this.hits}/${this.level.maxHits}`;

      const energyInt = Math.round(this.player.energy);
      this.hud.energyPct.textContent = `${energyInt}%`;
      this.hud.energyFill.style.width = `${energyInt}%`;
      this.hud.energyFill.classList.toggle("low", energyInt < 25);

      this.hud.progressPct.textContent = `${progress}%`;
      this.hud.progressFill.style.width = `${progress}%`;

      if (this.level.limitedBoost) {
        this.hud.boostVal.textContent = `${Math.round(this.player.boostFuel)}% TANK`;
      } else {
        this.hud.boostVal.textContent = "UNLIMITED (SHIFT)";
      }

      // Current destination text
      if (this.player.cargo.length > 0) {
        let activePkg = this.packages.find((p) => p.id === this.player.cargo[0]);
        if (this.level.orderedDeliveries) {
          const nextOrder = corePkgs
            .filter((x) => x.status !== "DELIVERED")
            .reduce((m, x) => Math.min(m, x.order), Infinity);
          const orderedHeld = this.packages.find((p) => p.order === nextOrder && this.player.cargo.includes(p.id));
          if (orderedHeld) activePkg = orderedHeld;
        }
        this.hud.destination.textContent = `[${activePkg.code}] ${activePkg.destName}`;
        this.hud.destination.style.borderColor = activePkg.color;
      } else {
        const nextAvail = this.packages.find((p) => p.status === "AVAILABLE");
        this.hud.destination.textContent = nextAvail
          ? `Pick up ${nextAvail.id} (${nextAvail.pickupName})`
          : "All picked up!";
        this.hud.destination.style.borderColor = "rgba(255, 107, 53, 0.45)";
      }

      // Cargo tray chips
      if (this.player.cargo.length === 0) {
        this.hud.cargoTray.innerHTML =
          '<span class="cargo-label">CARGO BAG:</span> <span class="cargo-empty">Empty — Ride to a glowing pickup marker</span>';
      } else {
        const chips = this.player.cargo
          .map((id) => {
            const pkg = this.packages.find((x) => x.id === id);
            return `<span class="cargo-chip" style="background:${pkg.color}33; border-color:${pkg.color}">📦 ${pkg.id} → ${pkg.destName}</span>`;
          })
          .join("");
        this.hud.cargoTray.innerHTML = `<span class="cargo-label">CARGO BAG (${this.player.cargo.length}/${this.level.maxCarry}):</span>${chips}`;
      }
    }

    /* ------------------------------------------------------------------------
       5. CANVAS 2D TOP-DOWN CITY RENDERER
       ------------------------------------------------------------------------ */
    render() {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

      // 1. Asphalt base
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

      this.drawRoadsAndMarkings(ctx);
      this.drawBlocksAndBuildings(ctx);
      this.drawSwitchCables(ctx);
      this.drawSkidMarks(ctx);
      this.drawRechargePads(ctx);
      this.drawObstaclesAndBarriers(ctx);
      this.drawSwitches(ctx);
      this.drawPackageMarkers(ctx);
      this.drawTrafficLights(ctx);
      this.drawTraffic(ctx);
      this.drawMovingHazards(ctx);
      this.drawPedestrians(ctx);
      this.drawPlayerBike(ctx);
      this.drawGuideArrow(ctx);
      this.drawSelectedMarkerHighlight(ctx);
      this.drawParticlesAndText(ctx);
    }

    drawRoadsAndMarkings(ctx) {
      // Road surfaces
      ctx.fillStyle = "#263246";
      for (const vr of this.level.vRoads) {
        ctx.fillRect(vr.x, 0, vr.w, LOGICAL_HEIGHT);
      }
      for (const hr of this.level.hRoads) {
        ctx.fillRect(0, hr.y, LOGICAL_WIDTH, hr.h);
      }

      // Dashed lane centerlines
      ctx.save();
      ctx.strokeStyle = "rgba(250, 204, 21, 0.55)";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([14, 14]);
      for (const vr of this.level.vRoads) {
        ctx.beginPath();
        ctx.moveTo(vr.cx, 0);
        ctx.lineTo(vr.cx, LOGICAL_HEIGHT);
        ctx.stroke();
      }
      for (const hr of this.level.hRoads) {
        ctx.beginPath();
        ctx.moveTo(0, hr.cy);
        ctx.lineTo(LOGICAL_WIDTH, hr.cy);
        ctx.stroke();
      }
      ctx.restore();

      // Crosswalks at intersections
      ctx.fillStyle = "rgba(241, 245, 249, 0.45)";
      for (const vr of this.level.vRoads) {
        for (const hr of this.level.hRoads) {
          for (let s = 6; s < vr.w - 6; s += 11) {
            ctx.fillRect(vr.x + s, hr.y - 6, 5, 5);
            ctx.fillRect(vr.x + s, hr.y + hr.h + 1, 5, 5);
          }
        }
      }
    }

    drawBlocksAndBuildings(ctx) {
      for (const blk of this.level.blocks) {
        // Sidewalk curb base
        ctx.fillStyle = "#475569";
        ctx.fillRect(blk.x, blk.y, blk.w, blk.h);

        ctx.strokeStyle = "#64748b";
        ctx.lineWidth = 2;
        ctx.strokeRect(blk.x + 1, blk.y + 1, blk.w - 2, blk.h - 2);

        if (blk.kind === "border") {
          // Outer city edge buildings / greenery
          ctx.fillStyle = "#0f172a";
          ctx.fillRect(blk.x + 6, blk.y + 6, Math.max(0, blk.w - 12), Math.max(0, blk.h - 12));
          continue;
        }

        const pad = 10;
        const bx = blk.x + pad;
        const by = blk.y + pad;
        const bw = blk.w - pad * 2;
        const bh = blk.h - pad * 2;
        if (bw <= 12 || bh <= 12) continue;

        if (blk.kind === "park") {
          ctx.fillStyle = blk.color || "#1d4d3e";
          ctx.fillRect(bx, by, bw, bh);
          // Park pathways & trees
          ctx.strokeStyle = "#94a3b8";
          ctx.lineWidth = 3;
          ctx.strokeRect(bx + 12, by + 12, bw - 24, bh - 24);
          const trees = [
            [bx + 24, by + 24],
            [bx + bw - 24, by + 24],
            [bx + 24, by + bh - 24],
            [bx + bw - 24, by + bh - 24],
          ];
          for (const [tx, ty] of trees) {
            ctx.fillStyle = "#166534";
            ctx.beginPath();
            ctx.arc(tx, ty, 13, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#22c55e";
            ctx.beginPath();
            ctx.arc(tx - 2, ty - 2, 8, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          // Multi-building rooftop block
          ctx.fillStyle = "rgba(0,0,0,0.35)";
          ctx.fillRect(bx + 5, by + 5, bw, bh);

          ctx.fillStyle = blk.color || "#334155";
          ctx.fillRect(bx, by, bw, bh);

          // Rooftop AC / Skylight details
          ctx.fillStyle = "rgba(15, 23, 42, 0.55)";
          ctx.fillRect(bx + 12, by + 12, Math.min(34, bw * 0.25), Math.min(22, bh * 0.28));
          ctx.fillStyle = "rgba(56, 189, 248, 0.25)";
          ctx.fillRect(bx + bw - 40, by + 14, 24, Math.max(12, bh - 28));

          ctx.strokeStyle = "rgba(255,255,255,0.14)";
          ctx.lineWidth = 2;
          ctx.strokeRect(bx, by, bw, bh);
        }

        if (blk.label) {
          ctx.fillStyle = "rgba(248, 250, 252, 0.72)";
          ctx.font = "700 11px Segoe UI, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(blk.label, bx + bw / 2, by + bh / 2 + 4);
        }
      }
    }

    drawSwitchCables(ctx) {
      for (const sw of this.switches) {
        ctx.save();
        ctx.strokeStyle = sw.active ? "rgba(34, 197, 94, 0.45)" : "rgba(250, 204, 21, 0.35)";
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 6]);
        for (const barId of sw.togglesBarriers) {
          const bar = this.barriers.find((b) => b.id === barId);
          if (bar) {
            ctx.beginPath();
            ctx.moveTo(sw.x, sw.y);
            ctx.lineTo(bar.x + bar.w / 2, bar.y + bar.h / 2);
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    drawSkidMarks(ctx) {
      for (const s of this.skidMarks) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.angle);
        ctx.fillStyle = `rgba(15, 23, 42, ${clamp(s.life / 1.6, 0, 0.7)})`;
        ctx.fillRect(-6, -2, 12, 4);
        ctx.restore();
      }
    }

    drawRechargePads(ctx) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 5);
      for (const rp of this.rechargePads) {
        const ready = rp.cooldown <= 0;
        ctx.save();
        ctx.fillStyle = ready ? `rgba(34, 197, 94, ${0.22 + pulse * 0.2})` : "rgba(100, 116, 139, 0.25)";
        ctx.strokeStyle = ready ? "#4ade80" : "#64748b";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = ready ? "#bbf7d0" : "#94a3b8";
        ctx.font = "800 16px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("⚡", rp.x, rp.y + 6);
        ctx.restore();
      }
    }

    drawObstaclesAndBarriers(ctx) {
      for (const obs of this.level.obstacles) {
        if (obs.kind === "closure") {
          ctx.fillStyle = "#7f1d1d";
          ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
          ctx.strokeStyle = "#facc15";
          ctx.lineWidth = 3;
          ctx.strokeRect(obs.x + 1, obs.y + 1, obs.w - 2, obs.h - 2);
          // Hazard stripes
          ctx.fillStyle = "#facc15";
          for (let sx = obs.x + 4; sx < obs.x + obs.w - 8; sx += 14) {
            ctx.fillRect(sx, obs.y + 5, 7, obs.h - 10);
          }
          ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
          const lbl = obs.label || "CLOSED";
          ctx.font = "800 8px sans-serif";
          const tw = Math.min(obs.w - 4, ctx.measureText(lbl).width + 8);
          ctx.fillRect(obs.x + obs.w / 2 - tw / 2, obs.y + obs.h / 2 - 7, tw, 14);
          ctx.fillStyle = "#fef08a";
          ctx.textAlign = "center";
          ctx.fillText(lbl, obs.x + obs.w / 2, obs.y + obs.h / 2 + 3);
        } else {
          // Traffic cones
          ctx.fillStyle = "rgba(249, 115, 22, 0.22)";
          ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
          const cx = obs.x + obs.w / 2;
          const cy = obs.y + obs.h / 2;
          ctx.fillStyle = "#f97316";
          ctx.beginPath();
          ctx.arc(cx - 5, cy - 4, 6, 0, Math.PI * 2);
          ctx.arc(cx + 6, cy + 5, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#fff";
          ctx.beginPath();
          ctx.arc(cx - 5, cy - 4, 2.5, 0, Math.PI * 2);
          ctx.arc(cx + 6, cy + 5, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (const bar of this.barriers) {
        ctx.save();
        if (bar.closed) {
          ctx.fillStyle = "#dc2626";
          ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
          ctx.strokeStyle = "#fef08a";
          ctx.lineWidth = 2.5;
          ctx.strokeRect(bar.x, bar.y, bar.w, bar.h);
          ctx.fillStyle = "#fff";
          ctx.font = "800 9px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("GATE", bar.x + bar.w / 2, bar.y + bar.h / 2 + 3);
        } else {
          ctx.strokeStyle = "rgba(34, 197, 94, 0.7)";
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.strokeRect(bar.x, bar.y, bar.w, bar.h);
          ctx.fillStyle = "rgba(34, 197, 94, 0.16)";
          ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
        }
        ctx.restore();
      }
    }

    drawSwitches(ctx) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 6);
      for (const sw of this.switches) {
        ctx.save();
        ctx.fillStyle = sw.active ? "rgba(34, 197, 94, 0.24)" : `rgba(250, 204, 21, ${0.18 + pulse * 0.18})`;
        ctx.strokeStyle = sw.active ? "#22c55e" : "#facc15";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#0f172a";
        ctx.fillRect(sw.x - 10, sw.y - 10, 20, 20);
        ctx.fillStyle = sw.active ? "#4ade80" : "#facc15";
        ctx.font = "800 10px monospace";
        ctx.textAlign = "center";
        ctx.fillText("SW", sw.x, sw.y + 3);
        ctx.restore();
      }
    }

    drawPackageMarkers(ctx) {
      const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 6);
      const nextOrder = this.level.orderedDeliveries
        ? this.packages.filter((p) => !p.isBonus && p.status !== "DELIVERED").reduce((m, p) => Math.min(m, p.order), Infinity)
        : null;

      for (const pkg of this.packages) {
        // Pickup Marker
        if (pkg.status === "AVAILABLE") {
          ctx.save();
          ctx.strokeStyle = pkg.color;
          ctx.lineWidth = 3;
          ctx.fillStyle = `${pkg.color}33`;
          ctx.beginPath();
          ctx.arc(pkg.px, pkg.py, 22 + pulse * 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Box icon
          ctx.fillStyle = pkg.color;
          ctx.fillRect(pkg.px - 9, pkg.py - 9, 18, 18);
          ctx.fillStyle = "#0f172a";
          ctx.font = "900 11px monospace";
          ctx.textAlign = "center";
          ctx.fillText(pkg.code, pkg.px, pkg.py + 4);

          ctx.fillStyle = "#f8fafc";
          ctx.font = "700 10px Segoe UI, sans-serif";
          ctx.fillText(`PICK ${pkg.code}`, pkg.px, pkg.py - 28);
          ctx.restore();
        }

        // Destination Marker
        if (pkg.status !== "DELIVERED") {
          const isHeld = pkg.status === "COLLECTED";
          const isOrderActive = !this.level.orderedDeliveries || pkg.order === nextOrder;
          ctx.save();
          ctx.strokeStyle = pkg.color;
          ctx.lineWidth = isHeld ? 4 : 2;
          if (!isHeld) ctx.setLineDash([5, 4]);
          ctx.fillStyle = isHeld ? `${pkg.color}44` : `${pkg.color}16`;

          const rad = isHeld ? 25 + pulse * 5 : 20;
          ctx.beginPath();
          ctx.arc(pkg.dx, pkg.dy, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.fillStyle = "#fff";
          ctx.font = "900 12px monospace";
          ctx.textAlign = "center";
          ctx.fillText(pkg.code, pkg.dx, pkg.dy + 4);

          ctx.fillStyle = isHeld && isOrderActive ? "#fef08a" : "#cbd5e1";
          ctx.font = "700 10px Segoe UI, sans-serif";
          ctx.fillText(`DROP ${pkg.code}`, pkg.dx, pkg.dy - 28);
          ctx.restore();
        }
      }
    }

    drawTrafficLights(ctx) {
      for (const tl of this.trafficLights) {
        // Position traffic signal box cleanly on the NE corner curb of the intersection
        const sx = tl.x + 29;
        const sy = tl.y - 29;

        ctx.save();
        ctx.fillStyle = "#0f172a";
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(sx - 13, sy - 13, 26, 26, 6);
        ctx.fill();
        ctx.stroke();

        // N/S indicator (top/bottom)
        ctx.fillStyle = tl.nsGreen ? "#22c55e" : "#ef4444";
        ctx.beginPath();
        ctx.arc(sx, sy - 7, 3.8, 0, Math.PI * 2);
        ctx.arc(sx, sy + 7, 3.8, 0, Math.PI * 2);
        ctx.fill();

        // E/W indicator (left/right)
        ctx.fillStyle = !tl.nsGreen ? "#22c55e" : "#ef4444";
        ctx.beginPath();
        ctx.arc(sx - 7, sy, 3.8, 0, Math.PI * 2);
        ctx.arc(sx + 7, sy, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    drawTraffic(ctx) {
      for (const car of this.traffic) {
        ctx.save();
        ctx.translate(car.x, car.y);
        ctx.rotate(car.angle);

        // Shadow
        ctx.fillStyle = "rgba(0,0,0,0.4)";
        ctx.fillRect(-car.w / 2 + 2, -car.h / 2 + 3, car.w, car.h);

        // Car body
        ctx.fillStyle = car.color;
        ctx.beginPath();
        ctx.roundRect(-car.w / 2, -car.h / 2, car.w, car.h, 5);
        ctx.fill();

        // Windshield
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(car.w * 0.08, -car.h / 2 + 3, car.w * 0.25, car.h - 6);

        // Headlights / Brake lights
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(car.w / 2 - 3, -car.h / 2 + 2, 3, 4);
        ctx.fillRect(car.w / 2 - 3, car.h / 2 - 6, 3, 4);
        if (car.stopped) {
          ctx.fillStyle = "#ef4444";
          ctx.fillRect(-car.w / 2, -car.h / 2 + 2, 3, 4);
          ctx.fillRect(-car.w / 2, car.h / 2 - 6, 3, 4);
        }
        ctx.restore();
      }
    }

    drawMovingHazards(ctx) {
      for (const mh of this.movingHazards) {
        ctx.save();
        ctx.translate(mh.x, mh.y);
        ctx.fillStyle = "#facc15";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, mh.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.rotate(this.elapsed * 4);
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-mh.r + 3, 0);
        ctx.lineTo(mh.r - 3, 0);
        ctx.moveTo(0, -mh.r + 3);
        ctx.lineTo(0, mh.r - 3);
        ctx.stroke();
        ctx.restore();
      }
    }

    drawPedestrians(ctx) {
      for (const ped of this.pedestrians) {
        const swing = Math.sin(ped.walkPhase) * 3;
        ctx.save();
        ctx.translate(ped.x, ped.y);
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.beginPath();
        ctx.arc(1, 2, 7, 0, Math.PI * 2);
        ctx.fill();

        // Shoulders & head
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath();
        ctx.ellipse(0, swing * 0.3, 7, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fde68a";
        ctx.beginPath();
        ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    drawPlayerBike(ctx) {
      const p = this.player;
      if (p.invulnTimer > 0 && Math.floor(p.invulnTimer * 12) % 2 === 0) {
        return; // Invulnerability blink
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);

      // Boost aura
      if (p.boosting) {
        ctx.fillStyle = "rgba(0, 229, 255, 0.28)";
        ctx.beginPath();
        ctx.ellipse(-6, 0, 24, 13, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Shadow
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.beginPath();
      ctx.ellipse(0, 3, 17, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Wheels
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(6, -2.5, 10, 5);
      ctx.fillRect(-16, -2.5, 10, 5);

      // Frame
      ctx.strokeStyle = "#ff6b35";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-11, 0);
      ctx.lineTo(10, 0);
      ctx.stroke();

      // Handlebars
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(7, -8);
      ctx.lineTo(7, 8);
      ctx.stroke();

      // Animated pedaling feet
      const legOffset = Math.sin(p.pedalPhase) * 4.5;
      ctx.fillStyle = "#facc15";
      ctx.fillRect(-2 + legOffset, -7, 5, 3);
      ctx.fillRect(-2 - legOffset, 4, 5, 3);

      // Courier backpack showing carried color
      if (p.cargo.length > 0) {
        const firstPkg = this.packages.find((x) => x.id === p.cargo[0]);
        ctx.fillStyle = firstPkg ? firstPkg.color : "#facc15";
        ctx.fillRect(-11, -6, 9, 12);
      }

      // Rider torso & helmet
      ctx.fillStyle = "#0ea5e9";
      ctx.beginPath();
      ctx.ellipse(-2, 0, 6, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.arc(1, 0, 5, 0, Math.PI * 2);
      ctx.fill();

      // Headlight beam
      ctx.fillStyle = "rgba(254, 240, 138, 0.16)";
      ctx.beginPath();
      ctx.moveTo(13, -2);
      ctx.lineTo(44, -14);
      ctx.lineTo(44, 14);
      ctx.lineTo(13, 2);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }

    drawGuideArrow(ctx) {
      // Point toward active held package destination, or nearest pickup
      let target = null;
      if (this.player.cargo.length > 0) {
        let pkg = this.packages.find((x) => x.id === this.player.cargo[0]);
        if (this.level.orderedDeliveries) {
          const nextOrder = this.packages
            .filter((x) => !x.isBonus && x.status !== "DELIVERED")
            .reduce((m, x) => Math.min(m, x.order), Infinity);
          const orderedHeld = this.packages.find((x) => x.order === nextOrder && this.player.cargo.includes(x.id));
          if (orderedHeld) pkg = orderedHeld;
        }
        if (pkg) target = { x: pkg.dx, y: pkg.dy, color: pkg.color };
      } else {
        const avail = this.packages.filter((x) => x.status === "AVAILABLE");
        if (avail.length > 0) {
          avail.sort(
            (a, b) =>
              dist(this.player.x, this.player.y, a.px, a.py) -
              dist(this.player.x, this.player.y, b.px, b.py)
          );
          target = { x: avail[0].px, y: avail[0].py, color: avail[0].color };
        }
      }

      if (!target) return;
      const d = dist(this.player.x, this.player.y, target.x, target.y);
      if (d < 52) return;

      const ang = Math.atan2(target.y - this.player.y, target.x - this.player.x);
      const ax = this.player.x + Math.cos(ang) * 32;
      const ay = this.player.y + Math.sin(ang) * 32;

      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      ctx.fillStyle = target.color;
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-5, -5);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-5, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    drawSelectedMarkerHighlight(ctx) {
      if (!this.selectedMarker) return;
      const m = this.selectedMarker;
      ctx.save();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(m.x, m.y, 34, 0, Math.PI * 2);
      ctx.stroke();

      if (m.pkg) {
        ctx.strokeStyle = m.pkg.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(m.pkg.px, m.pkg.py);
        ctx.lineTo(m.pkg.dx, m.pkg.dy);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawParticlesAndText(ctx) {
      for (const pt of this.particles) {
        ctx.save();
        ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      for (const ft of this.floatingTexts) {
        ctx.save();
        ctx.globalAlpha = clamp(ft.life / ft.maxLife, 0, 1);
        ctx.font = "800 13px Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#090e1a";
        ctx.strokeText(ft.text, ft.x, ft.y);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
        ctx.restore();
      }
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    window.__bikeMessengerGame = new BikeMessengerGame();
  });
})();

import * as d3 from "d3";

export function groupCohesionForce(strength: number, colStrength: number, repelStrength: number, legacy: boolean) {
  let nodes: any[];
  function force(alpha: number) {
    const groups = new Map<string, any[]>();
    nodes.forEach((node: any) => {
      if (!node._debug) node._debug = {};
      node._debug.edgePush = [0, 0];
      node._debug.groupPush = [0, 0];
      node._debug.crossFile = [0, 0];
      const file = node.data?.file;
      const folder = node.data?.folder || "";
      if (!file) return;
      const key = folder ? `${folder}/${file}` : file;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(node);
    });

    if (legacy) {
      const groupBounds = new Map<string, { cx: number; cy: number; radius: number }>();
      groups.forEach((groupNodes, key) => {
        const cx = groupNodes.reduce((s, n) => s + n.x, 0) / groupNodes.length;
        const cy = groupNodes.reduce((s, n) => s + n.y, 0) / groupNodes.length;
        const maxDist = Math.max(...groupNodes.map((n: any) => Math.sqrt((n.x - cx) ** 2 + (n.y - cy) ** 2))) || 1;
        const groupRadius = maxDist + 15;
        groupBounds.set(key, { cx, cy, radius: groupRadius });
        groupNodes.forEach((node: any) => {
          const dx = node.x - cx;
          const dy = node.y - cy;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const boundary = groupRadius - 15;
          if (dist > boundary) {
            const overlap = dist - boundary;
            node.vx -= (dx / dist) * overlap * strength * alpha;
            node.vy -= (dy / dist) * overlap * strength * alpha;
          }
        });
      });
      const keys = Array.from(groupBounds.keys());
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
          const a = groupBounds.get(keys[i])!;
          const b = groupBounds.get(keys[j])!;
          const dx = b.cx - a.cx;
          const dy = b.cy - a.cy;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const minDist = a.radius + b.radius;
          if (dist < minDist) {
            const overlap = minDist - dist;
            const pushX = (dx / dist) * overlap * strength * alpha;
            const pushY = (dy / dist) * overlap * strength * alpha;
            const groupA = groups.get(keys[i])!;
            const groupB = groups.get(keys[j])!;
            groupA.forEach((n: any) => { n.vx -= pushX; n.vy -= pushY; });
            groupB.forEach((n: any) => { n.vx += pushX; n.vy += pushY; });
          }
        }
      }
      return;
    }

    const groupHulls = new Map<string, [number, number][]>();
    const groupCircles = new Map<string, { cx: number; cy: number; radius: number }>();
    const edgePadding = 15;
    groups.forEach((groupNodes, key) => {
      const cx = groupNodes.reduce((s, n) => s + n.x, 0) / groupNodes.length;
      const cy = groupNodes.reduce((s, n) => s + n.y, 0) / groupNodes.length;

      if (groupNodes.length >= 3) {
        const pts: [number, number][] = groupNodes.map((n: any) => [n.x, n.y]);
        const hull = d3.polygonHull(pts) as [number, number][] | null;
        if (hull && hull.length >= 3) {
          // Expand hull outward by 15px with rounded corners matching visual
          const r = 15;
          const arcSegs = 4;  // vertices per arc (excluding endpoints)
          // Precompute outward perp for each edge
          const perps: [number, number][] = [];
          const n = hull.length;
          for (let i = 0; i < n; i++) {
            const curr = hull[i];
            const next = hull[(i + 1) % n];
            const ex = next[0] - curr[0], ey = next[1] - curr[1];
            const len = Math.sqrt(ex * ex + ey * ey) || 1;
            let px = -ey / len, py = ex / len;
            const cx = (curr[0] + next[0]) / 2, cy = (curr[1] + next[1]) / 2;
            if (px * cx + py * cy > 0) { px = -px; py = -py; }
            perps.push([px, py]);
          }
          const offsetHull: [number, number][] = [];
          for (let i = 0; i < n; i++) {
            const curr = hull[i];
            const p_in = perps[(i - 1 + n) % n];   // perp of edge (i-1→i)
            const p_out = perps[i];                  // perp of edge (i→i+1)
            // End of straight offset edge (i-1→i) = start of arc
            offsetHull.push([curr[0] + p_in[0] * r, curr[1] + p_in[1] * r]);
            // Arc vertices around curr connecting p_in to p_out
            const sa = Math.atan2(p_in[1], p_in[0]);
            let ea = Math.atan2(p_out[1], p_out[0]);
            const cross = p_in[0] * p_out[1] - p_in[1] * p_out[0];
            if (cross < 0) { if (ea < sa) ea += 2 * Math.PI; }
            else { if (ea > sa) ea -= 2 * Math.PI; }
            for (let k = 1; k <= arcSegs; k++) {
              const a = sa + (ea - sa) * k / (arcSegs + 1);
              offsetHull.push([curr[0] + Math.cos(a) * r, curr[1] + Math.sin(a) * r]);
            }
            // End of arc = start of next straight offset edge
            offsetHull.push([curr[0] + p_out[0] * r, curr[1] + p_out[1] * r]);
          }
          groupHulls.set(key, offsetHull);
          groupNodes.forEach((node: any) => {
            let minDist = Infinity;
            let pushDir: [number, number] = [0, 0];
            for (let i = 0; i < offsetHull.length; i++) {
              const j = (i + 1) % offsetHull.length;
              const ax = offsetHull[i][0], ay = offsetHull[i][1];
              const bx = offsetHull[j][0], by = offsetHull[j][1];
              const ex2 = bx - ax, ey2 = by - ay;
              const eLen = Math.sqrt(ex2 * ex2 + ey2 * ey2);
              if (eLen < 1e-10) continue;
              const t = Math.max(0, Math.min(1, ((node.x - ax) * ex2 + (node.y - ay) * ey2) / (eLen * eLen)));
              const ppx = ax + ex2 * t, ppy = ay + ey2 * t;
              const ddx = node.x - ppx, ddy = node.y - ppy;
              const d = Math.sqrt(ddx * ddx + ddy * ddy);
              if (d < minDist) {
                minDist = d;
                let nx2 = -ey2 / eLen, ny2 = ex2 / eLen;
                if (nx2 * (cx - ax) + ny2 * (cy - ay) < 0) { nx2 = -nx2; ny2 = -ny2; }
                pushDir = [nx2, ny2];
              }
            }
            if (minDist < edgePadding) {
              const overlap = edgePadding - minDist;
              const cdx = cx - node.x, cdy = cy - node.y;
              const cDist = Math.sqrt(cdx * cdx + cdy * cdy) || 1;
              const bw = Math.min(cDist / edgePadding, 1);
              const dx2 = (1 - bw) * pushDir[0] + bw * (cdx / cDist);
              const dy2 = (1 - bw) * pushDir[1] + bw * (cdy / cDist);
              const dl = Math.sqrt(dx2 * dx2 + dy2 * dy2) || 1;
              const fx = (dx2 / dl) * overlap * strength * alpha;
              const fy = (dy2 / dl) * overlap * strength * alpha;
              node.vx += fx;
              node.vy += fy;
              node._debug.edgePush = [node._debug.edgePush[0] + fx, node._debug.edgePush[1] + fy];
            }
          });
          return;
        }
      }

      if (groupNodes.length === 2) {
        const p1 = groupNodes[0], p2 = groupNodes[1];
        const zoneSize = 10;
        // Capsule hull with rounded ends matching visible polygon
        const ex = p2.x - p1.x, ey = p2.y - p1.y;
        const len = Math.sqrt(ex * ex + ey * ey) || 1;
        const ux = ex / len, uy = ey / len;
        const vx = -uy, vy = ux;
        const r = 15;
        const capPts: [number, number][] = [];
        capPts.push([p1.x + r * vx, p1.y + r * vy]);                      // top of p1
        capPts.push([p2.x + r * vx, p2.y + r * vy]);                      // top of p2
        for (let i = 1; i < 4; i++) {                                     // right end cap intermediates
          const a = Math.PI / 2 - (Math.PI * i) / 4;
          capPts.push([p2.x + r * (Math.cos(a) * ux + Math.sin(a) * vx), p2.y + r * (Math.cos(a) * uy + Math.sin(a) * vy)]);
        }
        capPts.push([p2.x - r * vx, p2.y - r * vy]);                      // bottom of p2
        capPts.push([p1.x - r * vx, p1.y - r * vy]);                      // bottom of p1
        for (let i = 1; i < 4; i++) {                                     // left end cap intermediates (use -ux for outward)
          const a = -Math.PI / 2 + (Math.PI * i) / 4;
          capPts.push([p1.x + r * (-Math.cos(a) * ux + Math.sin(a) * vx), p1.y + r * (-Math.cos(a) * uy + Math.sin(a) * vy)]);
        }
        groupHulls.set(key, capPts);
        // Intra-group: individual zones + spring
        groupNodes.forEach((node) => {
          const zh: [number, number][] = [
            [node.x - zoneSize, node.y - zoneSize],
            [node.x + zoneSize, node.y - zoneSize],
            [node.x + zoneSize, node.y + zoneSize],
            [node.x - zoneSize, node.y + zoneSize],
          ];
          let minDist = Infinity;
          let pushDir: [number, number] = [0, 0];
          for (let i = 0; i < zh.length; i++) {
            const j = (i + 1) % zh.length;
            const ax = zh[i][0], ay = zh[i][1];
            const bx = zh[j][0], by = zh[j][1];
            const ex2 = bx - ax, ey2 = by - ay;
            const eLen = Math.sqrt(ex2 * ex2 + ey2 * ey2);
            if (eLen < 1e-10) continue;
            const t = Math.max(0, Math.min(1, ((node.x - ax) * ex2 + (node.y - ay) * ey2) / (eLen * eLen)));
            const ppx = ax + ex2 * t, ppy = ay + ey2 * t;
            const ddx = node.x - ppx, ddy = node.y - ppy;
            const d = Math.sqrt(ddx * ddx + ddy * ddy);
            if (d < minDist) {
              minDist = d;
              let nx2 = -ey2 / eLen, ny2 = ex2 / eLen;
              if (nx2 * (cx - ax) + ny2 * (cy - ay) < 0) { nx2 = -nx2; ny2 = -ny2; }
              pushDir = [nx2, ny2];
            }
          }
          if (minDist < zoneSize) {
            const overlap = zoneSize - minDist;
            const cdx = cx - node.x, cdy = cy - node.y;
            const cDist = Math.sqrt(cdx * cdx + cdy * cdy) || 1;
            const bw = Math.min(cDist / zoneSize, 1);
            const dx2 = (1 - bw) * pushDir[0] + bw * (cdx / cDist);
            const dy2 = (1 - bw) * pushDir[1] + bw * (cdy / cDist);
            const dl = Math.sqrt(dx2 * dx2 + dy2 * dy2) || 1;
            const fx = (dx2 / dl) * overlap * strength * alpha;
            const fy = (dy2 / dl) * overlap * strength * alpha;
            node.vx += fx;
            node.vy += fy;
            node._debug.edgePush = [node._debug.edgePush[0] + fx, node._debug.edgePush[1] + fy];
          }
        });
        const ex2 = p2.x - p1.x, ey2 = p2.y - p1.y;
        const dist = Math.sqrt(ex2 * ex2 + ey2 * ey2) || 1;
        const f = (dist - 25) * 0.05 * alpha;
        p1.vx += (ex2 / dist) * f;
        p1.vy += (ey2 / dist) * f;
        p2.vx -= (ex2 / dist) * f;
        p2.vy -= (ey2 / dist) * f;
        return;
      }

      // 1 node: true circle (radius 15)
      groupCircles.set(key, { cx, cy, radius: 15 });

      groupNodes.forEach((node: any) => {
        const dx = node.x - cx;
        const dy = node.y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        if (dist > 15) {
          const overlap = dist - 15;
          const fx = -(dx / dist) * overlap * strength * alpha;
          const fy = -(dy / dist) * overlap * strength * alpha;
          node.vx += fx;
          node.vy += fy;
          node._debug.edgePush = [node._debug.edgePush[0] + fx, node._debug.edgePush[1] + fy];
        }
      });
    });

    // Polygon-polygon contact collision via SAT
    const satContact = (aPts: [number, number][], bPts: [number, number][], pad = 0) => {
      const axes: [number, number][] = [];
      for (const verts of [aPts, bPts]) {
        for (let i = 0; i < verts.length; i++) {
          const j = (i + 1) % verts.length;
          const ex = verts[j][0] - verts[i][0];
          const ey = verts[j][1] - verts[i][1];
          const len = Math.sqrt(ex * ex + ey * ey);
          if (len < 1e-10) continue;
          axes.push([-ey / len, ex / len]);
        }
      }
      let bestAxis: [number, number] = [0, 1];
      let minOverlap = Infinity;
      let pushPositive = false;
      for (const axis of axes) {
        let minA = Infinity, maxA = -Infinity;
        let minB = Infinity, maxB = -Infinity;
        for (const v of aPts) {
          const p = v[0] * axis[0] + v[1] * axis[1];
          if (p < minA) minA = p;
          if (p > maxA) maxA = p;
        }
        for (const v of bPts) {
          const p = v[0] * axis[0] + v[1] * axis[1];
          if (p < minB) minB = p;
          if (p > maxB) maxB = p;
        }
        const gap = Math.max(minB - maxA, minA - maxB);
        if (gap > 0) return null;
        const t1 = maxA - minB;
        const t2 = maxB - minA;
        const overlap = t1 < t2 ? t1 : t2;
        if (overlap < minOverlap) {
          minOverlap = overlap;
          bestAxis = axis;
          pushPositive = t2 < t1;
        }
      }
      const normal: [number, number] = pushPositive ? bestAxis : [-bestAxis[0], -bestAxis[1]];
      return { normal, depth: minOverlap + pad };
    };

    const applyPush = (groupA: any[], groupB: any[], nx: number, ny: number, depth: number) => {
      const k = colStrength * alpha * 1;
      const px = nx * depth * k;
      const py = ny * depth * k;
      groupA.forEach((n: any) => {
        n.vx += px; n.vy += py;
        n._debug.groupPush = [n._debug.groupPush[0] + px, n._debug.groupPush[1] + py];
      });
      groupB.forEach((n: any) => {
        n.vx -= px; n.vy -= py;
        n._debug.groupPush = [n._debug.groupPush[0] - px, n._debug.groupPush[1] - py];
      });
    };

    const hullKeys = Array.from(groupHulls.keys());
    const circleKeys = Array.from(groupCircles.keys());

    // hull vs hull (SAT)
    for (let i = 0; i < hullKeys.length; i++) {
      for (let j = i + 1; j < hullKeys.length; j++) {
        const result = satContact(groupHulls.get(hullKeys[i])!, groupHulls.get(hullKeys[j])!, 10);
        if (result) {
          applyPush(
            groups.get(hullKeys[i])!,
            groups.get(hullKeys[j])!,
            result.normal[0], result.normal[1], result.depth,
          );
        }
      }
    }

    // hull vs circle
    for (const hKey of hullKeys) {
      const hull = groupHulls.get(hKey)!;
      for (const cKey of circleKeys) {
        const circ = groupCircles.get(cKey)!;
        let minDistSq = Infinity;
        let closestX = 0, closestY = 0;
        for (let i = 0; i < hull.length; i++) {
          const j = (i + 1) % hull.length;
          const ax = hull[i][0], ay = hull[i][1];
          const bx = hull[j][0], by = hull[j][1];
          const ex = bx - ax, ey = by - ay;
          const elen2 = ex * ex + ey * ey;
          if (elen2 < 1e-10) continue;
          const t = Math.max(0, Math.min(1, ((circ.cx - ax) * ex + (circ.cy - ay) * ey) / elen2));
          const ppx = ax + ex * t, ppy = ay + ey * t;
          const ddx = circ.cx - ppx, ddy = circ.cy - ppy;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 < minDistSq) {
            minDistSq = d2;
            closestX = ppx; closestY = ppy;
          }
        }
        const dist = Math.sqrt(minDistSq);
        if (dist < circ.radius) {
          const overlap = circ.radius - dist;
          const nx = dist > 0.01 ? (circ.cx - closestX) / dist : 0;
          const ny = dist > 0.01 ? (circ.cy - closestY) / dist : 1;
          applyPush(groups.get(cKey)!, groups.get(hKey)!, nx, ny, overlap);
        }
      }
    }

    // circle vs circle
    for (let i = 0; i < circleKeys.length; i++) {
      for (let j = i + 1; j < circleKeys.length; j++) {
        const a = groupCircles.get(circleKeys[i])!;
        const b = groupCircles.get(circleKeys[j])!;
        const dx = b.cx - a.cx;
        const dy = b.cy - a.cy;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        if (dist < a.radius + b.radius) {
          const overlap = a.radius + b.radius - dist;
          const nx = dx / dist, ny = dy / dist;
          applyPush(groups.get(circleKeys[i])!, groups.get(circleKeys[j])!, -nx, -ny, overlap);
        }
      }
    }

    // Inter-group node repulsion (all nodes repel nodes in other groups)
    if (repelStrength > 0 && nodes.length < 400) {
      const nodeList = Array.from(groups.values()).flat();
      for (let i = 0; i < nodeList.length; i++) {
        const a = nodeList[i];
        const aKey = (a.data?.folder || "") + "/" + (a.data?.file || "");
        for (let j = i + 1; j < nodeList.length; j++) {
          const b = nodeList[j];
          const bKey = (b.data?.folder || "") + "/" + (b.data?.file || "");
          if (aKey === bKey) continue;
          const dx = a.x - b.x, dy = a.y - b.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const f = repelStrength / (dist * dist);
          const fx = (dx / dist) * f * alpha;
          const fy = (dy / dist) * f * alpha;
          a.vx += fx; a.vy += fy;
          b.vx -= fx; b.vy -= fy;
        }
      }
    }
  }
  force.initialize = (n: any[]) => { nodes = n; };
  return force;
}

export function crossFileEdgeForce(edges: any[], strength: number, legacy: boolean) {
  let nodeMap: Map<string, any>;
  function force(alpha: number) {
    if (legacy) {
      edges.forEach((edge: any) => {
        const source = typeof edge.source === "string" ? nodeMap.get(edge.source) : edge.source;
        const target = typeof edge.target === "string" ? nodeMap.get(edge.target) : edge.target;
        if (!source || !target) return;
        const sourceFile = source.data?.file;
        const sourceFolder = source.data?.folder || "";
        const targetFile = target.data?.file;
        const targetFolder = target.data?.folder || "";
        if (!sourceFile || !targetFile) return;
        const sourceKey = sourceFolder ? `${sourceFolder}/${sourceFile}` : sourceFile;
        const targetKey = targetFolder ? `${targetFolder}/${targetFile}` : targetFile;
        if (sourceKey === targetKey) return;
        const dx = target.x - source.x;
        const dy = target.y - source.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = (dist - 30) * strength * alpha;
        const sfx = (dx / dist) * f;
        const sfy = (dy / dist) * f;
        source.vx += sfx;
        source.vy += sfy;
        target.vx -= sfx;
        target.vy -= sfy;
      });
      return;
    }

    const groups = new Map<string, { nodes: any[]; fx: number; fy: number }>();
    nodeMap.forEach((node) => {
      const file = node.data?.file;
      const folder = node.data?.folder || "";
      if (!file) return;
      const key = folder ? `${folder}/${file}` : file;
      if (!groups.has(key)) groups.set(key, { nodes: [], fx: 0, fy: 0 });
      groups.get(key)!.nodes.push(node);
    });

    edges.forEach((edge: any) => {
      const source = typeof edge.source === "string" ? nodeMap.get(edge.source) : edge.source;
      const target = typeof edge.target === "string" ? nodeMap.get(edge.target) : edge.target;
      if (!source || !target) return;

      const sourceFile = source.data?.file;
      const sourceFolder = source.data?.folder || "";
      const targetFile = target.data?.file;
      const targetFolder = target.data?.folder || "";
      if (!sourceFile || !targetFile) return;

      const sourceKey = sourceFolder ? `${sourceFolder}/${sourceFile}` : sourceFile;
      const targetKey = targetFolder ? `${targetFolder}/${targetFile}` : targetFile;
      if (sourceKey === targetKey || !groups.has(sourceKey) || !groups.has(targetKey)) return;

      const dx = target.x - source.x;
      const dy = target.y - source.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (dist - 30) * strength * alpha;
      const sfx = (dx / dist) * f;
      const sfy = (dy / dist) * f;

      groups.get(sourceKey)!.fx += sfx;
      groups.get(sourceKey)!.fy += sfy;
      groups.get(targetKey)!.fx -= sfx;
      groups.get(targetKey)!.fy -= sfy;
    });

    groups.forEach((g) => {
      if (g.nodes.length === 0 || (Math.abs(g.fx) < 1e-10 && Math.abs(g.fy) < 1e-10)) return;
      const n = g.nodes.length;
      g.nodes.forEach((node: any) => {
        node.vx += g.fx / n;
        node.vy += g.fy / n;
        node._debug.crossFile = [node._debug.crossFile[0] + g.fx / n, node._debug.crossFile[1] + g.fy / n];
      });
    });
  }
  force.initialize = (n: any[]) => {
    nodeMap = new Map();
    n.forEach((node: any) => nodeMap.set(node.id, node));
  };
  return force;
}

export function twoLevelLayoutForce(edges: any[], params: { groupStrength: number; crossFileStrength: number; collisionStrength: number; repelStrength: number }, gridSnapSpacing = 0) {
  let nodes: any[];
  let groupInfo: Map<string, { cx: number; cy: number; radius: number; members: any[] }> | null = null;

  function getGroupKey(node: any): string {
    const file = node.data?.file;
    const folder = node.data?.folder || "";
    return file ? (folder ? `${folder}/${file}` : file) : "";
  }

  function force(alpha: number) {
    if (!groupInfo) return;
    if (gridSnapSpacing > 0) return;

    const nodeMap = new Map(nodes.map((n: any) => [n.id, n]));

    // --- 1. Update group centroids from current symbol positions ---
    groupInfo.forEach(g => {
      if (g.members.length === 0) return;
      g.cx = g.members.reduce((s: number, n: any) => s + n.x, 0) / g.members.length;
      g.cy = g.members.reduce((s: number, n: any) => s + n.y, 0) / g.members.length;
    });

    // --- 2. Cross-file edge forces (group-to-group spring) ---
    if (params.crossFileStrength > 0 && gridSnapSpacing === 0) {
      const groupSpringForces = new Map<string, { fx: number; fy: number }>();
      edges.forEach((e: any) => {
        const sourceId = typeof e.source === 'string' ? e.source : e.source.id;
        const targetId = typeof e.target === 'string' ? e.target : e.target.id;
        const sn = nodeMap.get(sourceId);
        const tn = nodeMap.get(targetId);
        if (!sn || !tn) return;
        const sk = getGroupKey(sn);
        const tk = getGroupKey(tn);
        if (!sk || !tk || sk === tk) return;
        const sg = groupInfo!.get(sk);
        const tg = groupInfo!.get(tk);
        if (!sg || !tg) return;
        const dx = tg.cx - sg.cx;
        const dy = tg.cy - sg.cy;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const ideal = sg.radius + tg.radius + 10;
        const k = (dist - ideal) * 0.03 * params.crossFileStrength * alpha;
        const pfx = (dx / dist) * k;
        const pfy = (dy / dist) * k;
        if (!groupSpringForces.has(sk)) groupSpringForces.set(sk, { fx: 0, fy: 0 });
        if (!groupSpringForces.has(tk)) groupSpringForces.set(tk, { fx: 0, fy: 0 });
        const sf = groupSpringForces.get(sk)!;
        const tf = groupSpringForces.get(tk)!;
        sf.fx += pfx; sf.fy += pfy;
        tf.fx -= pfx; tf.fy -= pfy;
      });
      groupSpringForces.forEach((f, key) => {
        const g = groupInfo!.get(key);
        if (!g || g.members.length === 0) return;
        g.members.forEach((n: any) => {
          n.vx += f.fx / g.members.length;
          n.vy += f.fy / g.members.length;
        });
      });
    }

    // --- 3. Group separation (container packing) ---
    const groups = Array.from(groupInfo.values());
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i], b = groups[j];
        const dx = b.cx - a.cx;
        const dy = b.cy - a.cy;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const minDist = a.radius + b.radius + 10;
        if (dist < minDist) {
          const overlap = minDist - dist;
          const k = params.collisionStrength * alpha * 0.5;
          const px = (dx / dist) * overlap * k;
          const py = (dy / dist) * overlap * k;
          a.members.forEach((n: any) => { n.vx -= px / a.members.length; n.vy -= py / a.members.length; });
          b.members.forEach((n: any) => { n.vx += px / b.members.length; n.vy += py / b.members.length; });
        }
      }
    }

    // --- 4. Boundary enforcement + gentle centering (skipped when grid snap active) ---
    if (gridSnapSpacing === 0) {
      groupInfo.forEach(g => {
        const gk = params.groupStrength * alpha;
        g.members.forEach((n: any) => {
          const dx = n.x - g.cx;
          const dy = n.y - g.cy;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          if (dist > g.radius) {
            const overlap = dist - g.radius;
            const f = overlap * 0.3 * gk;
            n.vx -= (dx / dist) * f;
            n.vy -= (dy / dist) * f;
          }
          n.vx -= dx * 0.002 * alpha;
          n.vy -= dy * 0.002 * alpha;
        });
      });
    }

    // --- 5. Intra-group node collision (skipped when grid snap active — grid handles spacing) ---
    if (gridSnapSpacing === 0) {
      groupInfo.forEach(g => {
        for (let i = 0; i < g.members.length; i++) {
          for (let j = i + 1; j < g.members.length; j++) {
            const a = g.members[i], b = g.members[j];
            const dx = a.x - b.x;
            const dy = a.y - b.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            const minDist = 15;
            if (dist < minDist) {
              const f = (minDist - dist) * 0.08 * alpha;
              a.vx += (dx / dist) * f;
              a.vy += (dy / dist) * f;
              b.vx -= (dx / dist) * f;
              b.vy -= (dy / dist) * f;
            }
          }
        }
      });
    }

    // --- 6. Intra-file edge springs (skipped when grid snap active) ---
    if (gridSnapSpacing === 0) {
      edges.forEach((e: any) => {
        const source = typeof e.source === 'string' ? nodeMap.get(e.source) : e.source;
        const target = typeof e.target === 'string' ? nodeMap.get(e.target) : e.target;
        if (!source || !target) return;
        const sk = getGroupKey(source);
        const tk = getGroupKey(target);
        if (sk !== tk || !sk) return;
        const dx = target.x - source.x;
        const dy = target.y - source.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = (dist - 25) * 0.03 * alpha;
        source.vx += (dx / dist) * f;
        source.vy += (dy / dist) * f;
        target.vx -= (dx / dist) * f;
        target.vy -= (dy / dist) * f;
      });
    }

    // --- 7. Inter-group symbol repulsion ---
    if (params.repelStrength > 0 && nodes.length < 400) {
      const allMembers = Array.from(groupInfo.values()).flatMap(g => g.members);
      const scale = gridSnapSpacing > 0 ? 0.3 : 1;
      for (let i = 0; i < allMembers.length; i++) {
        const a = allMembers[i];
        const aKey = getGroupKey(a);
        for (let j = i + 1; j < allMembers.length; j++) {
          const b = allMembers[j];
          if (getGroupKey(b) === aKey) continue;
          const dx = a.x - b.x, dy = a.y - b.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const f = params.repelStrength / (dist * dist) * scale;
          a.vx += (dx / dist) * f * alpha;
          a.vy += (dy / dist) * f * alpha;
          b.vx -= (dx / dist) * f * alpha;
          b.vy -= (dy / dist) * f * alpha;
        }
      }
    }
  }

  force.initialize = (n: any[]) => {
    nodes = n;
    const groups = new Map<string, any[]>();
    nodes.forEach((n: any) => {
      const key = getGroupKey(n);
      if (key) {
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(n);
      }
    });

    const rootData: any = { id: "root", children: [] };
    groups.forEach((members, key) => {
      rootData.children.push({ id: key, value: members.length });
    });

    if (rootData.children.length === 0) {
      groupInfo = new Map();
      return;
    }

    try {
      const root = d3.hierarchy(rootData).sum(d => d.value);
      const packSize = 400;
      d3.pack<any>().size([packSize, packSize]).padding(15)(root);

      groupInfo = new Map();
      root.children?.forEach((child: any) => {
        const key = child.data.id;
        const members = groups.get(key) || [];
        const minR = gridSnapSpacing > 0 ? Math.sqrt(members.length * gridSnapSpacing * gridSnapSpacing / Math.PI) + gridSnapSpacing : 0;
        const r = Math.max(child.r - 5, 15, minR);
        const cx = (child.x ?? 0) - packSize / 2;
        const cy = (child.y ?? 0) - packSize / 2;
        groupInfo!.set(key, { cx, cy, radius: r, members });
        if (gridSnapSpacing > 0) {
          const usedSlots = new Set<string>();
          const candidates: [number, number][] = [];
          const searchR = r + gridSnapSpacing;
          const minX = Math.floor((cx - searchR) / gridSnapSpacing) * gridSnapSpacing;
          const maxX = Math.ceil((cx + searchR) / gridSnapSpacing) * gridSnapSpacing;
          const minY = Math.floor((cy - searchR) / gridSnapSpacing) * gridSnapSpacing;
          const maxY = Math.ceil((cy + searchR) / gridSnapSpacing) * gridSnapSpacing;
          for (let x = minX; x <= maxX; x += gridSnapSpacing) {
            for (let y = minY; y <= maxY; y += gridSnapSpacing) {
              candidates.push([x, y]);
            }
          }
          candidates.sort((a, b) => (a[0] - cx) ** 2 + (a[1] - cy) ** 2 - (b[0] - cx) ** 2 - (b[1] - cy) ** 2);
          members.forEach((n: any) => {
            const slot = candidates.find(([x, y]) => !usedSlots.has(`${x},${y}`));
            if (slot) {
              usedSlots.add(`${slot[0]},${slot[1]}`);
              n.x = slot[0]; n.y = slot[1];
            } else {
              n.x = cx; n.y = cy;
            }
            n.vx = 0;
            n.vy = 0;
          });
        } else {
          members.forEach((n: any) => {
            const angle = Math.random() * 2 * Math.PI;
            const dist = Math.random() * r * 0.7;
            n.x = cx + Math.cos(angle) * dist;
            n.y = cy + Math.sin(angle) * dist;
            n.vx = 0;
            n.vy = 0;
          });
        }
      });
    } catch {
      groupInfo = new Map();
      groups.forEach((members, key) => {
        const minR = gridSnapSpacing > 0 ? Math.sqrt(members.length * gridSnapSpacing * gridSnapSpacing / Math.PI) + gridSnapSpacing : 0;
        const r = Math.max(15, 5 + members.length * 5, minR);
        const gcx = 0; const gcy = 0;
        groupInfo!.set(key, { cx: gcx, cy: gcy, radius: r, members });
        if (gridSnapSpacing > 0) {
          const usedSlots = new Set<string>();
          const candidates: [number, number][] = [];
          const searchR = r + gridSnapSpacing;
          const minX = Math.floor((gcx - searchR) / gridSnapSpacing) * gridSnapSpacing;
          const maxX = Math.ceil((gcx + searchR) / gridSnapSpacing) * gridSnapSpacing;
          const minY = Math.floor((gcy - searchR) / gridSnapSpacing) * gridSnapSpacing;
          const maxY = Math.ceil((gcy + searchR) / gridSnapSpacing) * gridSnapSpacing;
          for (let x = minX; x <= maxX; x += gridSnapSpacing) {
            for (let y = minY; y <= maxY; y += gridSnapSpacing) {
              candidates.push([x, y]);
            }
          }
          candidates.sort((a, b) => (a[0] - gcx) ** 2 + (a[1] - gcy) ** 2 - (b[0] - gcx) ** 2 - (b[1] - gcy) ** 2);
          members.forEach((n: any) => {
            const slot = candidates.find(([x, y]) => !usedSlots.has(`${x},${y}`));
            if (slot) {
              usedSlots.add(`${slot[0]},${slot[1]}`);
              n.x = slot[0]; n.y = slot[1];
            } else {
              n.x = gcx; n.y = gcy;
            }
            n.vx = 0; n.vy = 0;
          });
        } else {
          members.forEach((n: any) => {
            const angle = Math.random() * 2 * Math.PI;
            const dist = Math.random() * r * 0.7;
            n.x = Math.cos(angle) * dist;
            n.y = Math.sin(angle) * dist;
            n.vx = 0; n.vy = 0;
          });
        }
      });
    }
  };

  return force;
}

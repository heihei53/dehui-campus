/* ===== 德惠实小正门：校名石碑 + 伸缩门 + 右侧门卫室/门廊 =====
 * 参考 campus-work/reference-gate-guard 的航拍与晴天近景：
 * 左侧灰色折面校名墙、金色竖排校名；中间银白伸缩门；右侧白砖蓝裙门卫室、
 * 圆柱门廊、人行小门、公告栏与监控。仅依赖 window.__campus，不使用全局 THREE。
 * 旧版简化门岗在脚本启动时按世界坐标隐藏；z37 同步在 index.html 中校正伸缩门碰撞。
 */
(function () {
  'use strict';
  if (window.__dhSchoolGateLoaded) return;
  var VERSION = '20261226z37-gate-collider-south-door';
  window.__dhSchoolGateLoaded = VERSION;
  window.__dhSchoolGateErrors = [];

  var GATE_Z = 64.05;
  var root = null;
  var snowMat = null;
  var snowCaps = [];

  function boot() {
    var C = window.__campus;
    if (!C || !C.scene || !C.camera) return false;
    var scene = C.scene;

    var T = {};
    var refMap = null;
    scene.traverse(function (o) {
      if (o.isGroup && !T.Group) T.Group = o.constructor;
      if (!o.isMesh) return;
      if (!T.Mesh) T.Mesh = o.constructor;
      if (o.geometry) {
        var gt = o.geometry.type;
        if (gt && !T[gt]) T[gt] = o.geometry.constructor;
      }
      var mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      mats.forEach(function (m) {
        if (!m) return;
        if (!T[m.type]) T[m.type] = m.constructor;
        if (m.map && !refMap) refMap = m.map;
      });
    });

    if (!T.Mesh || !T.Group || !T.BoxGeometry || !T.CylinderGeometry ||
        !T.PlaneGeometry || !T.MeshStandardMaterial) {
      return false;
    }

    if (refMap && refMap.constructor) T.CanvasTexture = refMap.constructor;
    var COLOR_SPACE = refMap && refMap.colorSpace ? refMap.colorSpace : '';
    var ANISO = 4;
    try { ANISO = C.renderer.capabilities.getMaxAnisotropy(); } catch (e) {}

    function canvasTexture(w, h, draw) {
      var cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      var g = cv.getContext('2d');
      draw(g, w, h);
      var tex = new T.CanvasTexture(cv);
      tex.anisotropy = ANISO;
      if (COLOR_SPACE) tex.colorSpace = COLOR_SPACE;
      tex.needsUpdate = true;
      return tex;
    }

    function std(color, extra) {
      var opt = { color: color, roughness: .86, metalness: 0 };
      if (extra) Object.keys(extra).forEach(function (k) { opt[k] = extra[k]; });
      return new T.MeshStandardMaterial(opt);
    }

    function repeatTexture(base, rx, ry) {
      var tex = base.clone();
      tex.needsUpdate = true;
      tex.wrapS = 1000;
      tex.wrapT = 1000;
      tex.repeat.set(rx, ry);
      tex.anisotropy = ANISO;
      if (COLOR_SPACE) tex.colorSpace = COLOR_SPACE;
      return tex;
    }

    function tileTexture() {
      return canvasTexture(256, 256, function (g, w, h) {
        g.fillStyle = '#eef1ec';
        g.fillRect(0, 0, w, h);
        for (var i = 0; i < 1500; i++) {
          g.fillStyle = Math.random() > .5 ? 'rgba(255,255,255,.055)' : 'rgba(70,88,96,.045)';
          g.fillRect(Math.random() * w, Math.random() * h, 1.4, 1.4);
        }
        g.strokeStyle = 'rgba(91,108,116,.42)';
        g.lineWidth = 2;
        for (var x = 0; x <= w; x += 32) {
          g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
        }
        for (var y = 0; y <= h; y += 32) {
          g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
        }
        g.strokeStyle = 'rgba(255,255,255,.5)';
        g.lineWidth = 1;
        for (x = 2; x <= w; x += 32) {
          g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
        }
        for (y = 2; y <= h; y += 32) {
          g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
        }
      });
    }

    function stoneTexture() {
      return canvasTexture(512, 512, function (g, w, h) {
        g.fillStyle = '#aaa79f';
        g.fillRect(0, 0, w, h);
        for (var i = 0; i < 5200; i++) {
          var a = Math.random() * .07;
          g.fillStyle = Math.random() > .5 ? 'rgba(255,255,245,' + a + ')' : 'rgba(45,43,40,' + a + ')';
          var s = 1 + Math.random() * 2.2;
          g.fillRect(Math.random() * w, Math.random() * h, s, s);
        }
        g.strokeStyle = 'rgba(55,54,52,.34)';
        g.lineWidth = 3;
        for (var y = 0; y <= h; y += 128) {
          g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
        }
        for (var row = 0; row < 4; row++) {
          var offset = row % 2 ? 128 : 0;
          for (var x = -offset; x <= w; x += 256) {
            g.beginPath(); g.moveTo(x, row * 128); g.lineTo(x, row * 128 + 128); g.stroke();
          }
        }
        g.strokeStyle = 'rgba(255,255,255,.18)';
        g.lineWidth = 1;
        for (y = 3; y <= h; y += 128) {
          g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
        }
      });
    }

    function verticalNameTexture() {
      return canvasTexture(256, 1024, function (g, w, h) {
        g.clearRect(0, 0, w, h);
        var chars = '德惠市实验小学'.split('');
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = '900 116px KaiTi, STKaiti, SimKai, serif';
        g.lineJoin = 'round';
        var grad = g.createLinearGradient(0, 70, 0, h - 70);
        grad.addColorStop(0, '#fff0b8');
        grad.addColorStop(.48, '#e8c568');
        grad.addColorStop(1, '#a97827');
        for (var i = 0; i < chars.length; i++) {
          var y = 112 + i * 132;
          g.lineWidth = 10;
          g.strokeStyle = 'rgba(54,36,12,.72)';
          g.strokeText(chars[i], w / 2 + 3, y + 4);
          g.fillStyle = grad;
          g.fillText(chars[i], w / 2, y);
          g.fillStyle = 'rgba(255,248,205,.32)';
          g.fillText(chars[i], w / 2 - 2, y - 3);
        }
      });
    }

    function policeSignTexture() {
      return canvasTexture(1024, 256, function (g, w, h) {
        g.fillStyle = '#123a78';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(255,255,255,.88)';
        g.lineWidth = 12;
        g.strokeRect(10, 10, w - 20, h - 20);

        g.beginPath();
        g.arc(126, 128, 66, 0, Math.PI * 2);
        g.fillStyle = '#d8b65a';
        g.fill();
        g.beginPath();
        g.arc(126, 128, 52, 0, Math.PI * 2);
        g.fillStyle = '#173f82';
        g.fill();
        g.fillStyle = '#f4d77d';
        g.font = '900 58px "Microsoft YaHei", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('警', 126, 132);

        g.textAlign = 'left';
        g.font = '900 112px "Microsoft YaHei", "PingFang SC", sans-serif';
        g.fillStyle = '#ffffff';
        g.fillText('校园警务室', 230, 137);
      });
    }

    function verticalPlaqueTexture(text) {
      return canvasTexture(160, 560, function (g, w, h) {
        g.fillStyle = '#123a78';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(255,255,255,.8)';
        g.lineWidth = 8;
        g.strokeRect(8, 8, w - 16, h - 16);
        var chars = text.split('');
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = '900 72px "Microsoft YaHei", sans-serif';
        g.fillStyle = '#fff';
        chars.forEach(function (ch, i) {
          g.fillText(ch, w / 2, 105 + i * 105);
        });
      });
    }

    function noticeTexture() {
      return canvasTexture(512, 340, function (g, w, h) {
        g.fillStyle = '#f5f7ef';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#176a9b';
        g.fillRect(0, 0, w, 72);
        g.fillStyle = '#fff';
        g.font = '900 42px "Microsoft YaHei", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('入校登记', w / 2, 38);
        var colors = ['#62b66f', '#58a7dc', '#f0c85b', '#e47c6b'];
        for (var i = 0; i < 4; i++) {
          g.fillStyle = colors[i];
          g.fillRect(34, 104 + i * 52, 72, 34);
          g.fillStyle = 'rgba(40,55,65,.55)';
          g.fillRect(126, 112 + i * 52, 330 - (i % 2) * 70, 12);
          g.fillRect(126, 132 + i * 52, 250 - (i % 3) * 40, 9);
        }
      });
    }

    var baseTile = tileTexture();
    var baseStone = stoneTexture();
    var nameTex = verticalNameTexture();
    var policeTex = policeSignTexture();
    var plaqueTex = verticalPlaqueTexture('门卫室');
    var noticeTex = noticeTexture();

    var matStone = std('#ffffff', { map: repeatTexture(baseStone, 4, 1), roughness: .96 });
    var matStoneTall = std('#ffffff', { map: repeatTexture(baseStone, 1.2, 3.2), roughness: .96 });
    var matStoneDark = std('#686762', { roughness: .94 });
    var matTile = std('#eef1ec', { map: repeatTexture(baseTile, 4, 2), roughness: .82 });
    var matTileColumn = std('#eef1ec', { map: repeatTexture(baseTile, 2.2, 3.2), roughness: .82 });
    var matBlue = std('#123a78', { roughness: .72 });
    var matBlueDark = std('#0b2856', { roughness: .78 });
    var matRoof = std('#263746', { roughness: .88 });
    var matFascia = std('#777b7d', { roughness: .72 });
    var matCeiling = std('#e9ece8', { roughness: .82 });
    var matMetal = std('#d5dcdf', { roughness: .34, metalness: .62 });
    var matMetalDark = std('#505960', { roughness: .42, metalness: .48 });
    var matFrame = std('#f4f7f4', { roughness: .48, metalness: .08 });
    var matGlass = new T.MeshStandardMaterial({
      color: '#416b80', roughness: .16, metalness: .18,
      emissive: '#102b3a', emissiveIntensity: .48
    });
    var matDoor = std('#66747a', { roughness: .38, metalness: .22 });
    var matPave = std('#c7c4ba', { roughness: .96 });
    var matBlack = std('#15191c', { roughness: .6, metalness: .25 });
    var matRed = std('#e34b35', { roughness: .5, emissive: '#5a0904', emissiveIntensity: .35 });
    var matLamp = new T.MeshStandardMaterial({
      color: '#fff1bf', roughness: .35, emissive: '#ffd27a', emissiveIntensity: .75
    });

    function signMaterial(tex) {
      return new T.MeshStandardMaterial({
        map: tex,
        transparent: true,
        alphaTest: .02,
        roughness: .58,
        metalness: 0,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: .16
      });
    }
    var matName = signMaterial(nameTex);
    var matPolice = signMaterial(policeTex);
    var matPlaque = signMaterial(plaqueTex);
    var matNotice = signMaterial(noticeTex);

    snowMat = new T.MeshStandardMaterial({
      color: '#f5f9ff', roughness: .98, transparent: true, opacity: 0, depthWrite: false
    });

    root = new T.Group();
    root.name = 'dh-school-gate-20261224a';
    root.userData.__dhSchoolGateRoot = VERSION;
    scene.add(root);

    function box(w, h, d, mat, x, y, z, parent) {
      var m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
      m.position.set(x || 0, y || 0, z || 0);
      m.castShadow = true;
      m.receiveShadow = true;
      (parent || root).add(m);
      return m;
    }

    function cyl(rt, rb, h, seg, mat, x, y, z, parent) {
      var m = new T.Mesh(new T.CylinderGeometry(rt, rb, h, seg || 16), mat);
      m.position.set(x || 0, y || 0, z || 0);
      m.castShadow = true;
      m.receiveShadow = true;
      (parent || root).add(m);
      return m;
    }

    function plane(w, h, mat, x, y, z, parent, ry) {
      var m = new T.Mesh(new T.PlaneGeometry(w, h), mat);
      m.position.set(x || 0, y || 0, z || 0);
      m.rotation.y = ry || 0;
      m.receiveShadow = true;
      (parent || root).add(m);
      return m;
    }

    function snowBox(w, h, d, x, y, z, parent) {
      var m = box(w, h, d, snowMat, x, y, z, parent);
      m.castShadow = false;
      m.receiveShadow = false;
      snowCaps.push(m);
      return m;
    }

    // 顶边可带高差的石墙：local X 从 -L/2 到 +L/2，底部保持水平。
    function slopeWallGeometry(length, hLeft, hRight, depth) {
      var x0 = -length / 2, x1 = length / 2;
      var z0 = -depth / 2, z1 = depth / 2;
      var positions = [], uvs = [];
      function v(x, y, z, u, vv) {
        positions.push(x, y, z);
        uvs.push(u, vv);
      }
      function quad(a, b, c, d, uv) {
        v(a[0], a[1], a[2], uv[0][0], uv[0][1]);
        v(b[0], b[1], b[2], uv[1][0], uv[1][1]);
        v(c[0], c[1], c[2], uv[2][0], uv[2][1]);
        v(a[0], a[1], a[2], uv[0][0], uv[0][1]);
        v(c[0], c[1], c[2], uv[2][0], uv[2][1]);
        v(d[0], d[1], d[2], uv[3][0], uv[3][1]);
      }
      var uvBottom = [[0, 0], [1, 0], [1, 1], [0, 1]];
      quad([x0, 0, z1], [x1, 0, z1], [x1, hRight, z1], [x0, hLeft, z1],
        [[0, 0], [1, 0], [1, hRight / 2.4], [0, hLeft / 2.4]]);
      quad([x0, 0, z0], [x0, hLeft, z0], [x1, hRight, z0], [x1, 0, z0],
        [[0, 0], [0, hLeft / 2.4], [1, hRight / 2.4], [1, 0]]);
      quad([x1, 0, z1], [x1, 0, z0], [x1, hRight, z0], [x1, hRight, z1], uvBottom);
      quad([x0, 0, z0], [x0, 0, z1], [x0, hLeft, z1], [x0, hLeft, z0], uvBottom);
      quad([x0, hLeft, z1], [x1, hRight, z1], [x1, hRight, z0], [x0, hLeft, z0], uvBottom);
      quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], uvBottom);

      var GeoCtor = Object.getPrototypeOf(Object.getPrototypeOf(new T.BoxGeometry(1, 1, 1))).constructor;
      var UvAttr = new T.BoxGeometry(1, 1, 1).attributes.uv.constructor;
      var g = new GeoCtor();
      g.setAttribute('position', new UvAttr(new Float32Array(positions), 3));
      g.setAttribute('uv', new UvAttr(new Float32Array(uvs), 2));
      g.computeVertexNormals();
      return g;
    }

    function slopedWall(length, hLeft, hRight, depth, parent) {
      var group = new T.Group();
      (parent || root).add(group);

      var body = new T.Mesh(slopeWallGeometry(length, hLeft, hRight, depth), matStone);
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      box(length + .15, .34, depth + .12, matStoneDark, 0, .17, 0, group);
      var rise = hRight - hLeft;
      var topAngle = Math.atan2(rise, length);
      var slopeLength = Math.sqrt(length * length + rise * rise);
      var topY = (hLeft + hRight) / 2 + .08;
      var cap = box(slopeLength + .24, .22, depth + .16, matStoneDark, 0, topY, 0, group);
      cap.rotation.z = topAngle;
      var snow = box(slopeLength + .16, .06, depth + .10, snowMat, 0, topY + .17, 0, group);
      snow.rotation.z = topAngle;
      snow.castShadow = false;
      snow.receiveShadow = false;
      snowCaps.push(snow);
      return group;
    }

    // ---------- 左侧校名石碑：拉直长墙 + 靠门高碑 ----------
    // 墙身与西侧围墙保持同一直线，只保留墙顶高差，不再做平面折角连接。
    var LEFT_WALL_ANGLE = 0;
    var leftWallPivot = new T.Group();
    leftWallPivot.position.set(-13.05, 0, 64.00);
    leftWallPivot.rotation.y = LEFT_WALL_ANGLE;
    root.add(leftWallPivot);

    // 墙顶从左端低处向靠门高碑处抬起，参考实拍的斜向墙顶线。
    var WALL_H_LEFT = 1.35, WALL_H_RIGHT = 3.05;
    // z37：斜墙只接到高碑西侧面，避免压顶插入碑面和竖排校名。
    var WALL_RIGHT_X = -14.47;
    var WALL_LEFT_X = -30.00;
    var WALL_LEN = WALL_RIGHT_X - WALL_LEFT_X;
    var mainSlopedWall = slopedWall(WALL_LEN, WALL_H_LEFT, WALL_H_RIGHT, .9, leftWallPivot);
    mainSlopedWall.position.set((WALL_LEFT_X + WALL_RIGHT_X) / 2 - (-13.05), 0, .02);

    box(2.72, 5.18, 1.08, matStoneTall, -13.05, 2.59, 64.00);
    box(3.02, .24, 1.25, matStoneDark, -13.05, 5.30, 64.00);
    box(2.96, .38, 1.22, matStoneDark, -13.05, .19, 64.00);
    plane(1.28, 4.58, matName, -13.05, 2.86, 64.555);
    snowBox(2.9, .07, 1.16, -13.05, 5.45, 64.00);

    // ---------- 右侧抬高平台 ----------
    box(8.9, .16, 2.35, matPave, 18.0, .08, 63.18);
    box(8.9, .12, .28, matStoneDark, 18.0, .10, 64.38);

    // ---------- 门卫室主体 ----------
    var houseX = 20.15, houseZ = 61.25, houseW = 7.55, houseD = 5.35, houseH = 3.18;
    var frontZ = houseZ + houseD / 2;
    box(houseW, houseH, houseD, matTile, houseX, houseH / 2, houseZ);
    box(houseW + .12, .52, houseD + .12, matBlue, houseX, .26, houseZ);
    box(houseW + .10, .12, houseD + .10, matBlue, houseX, 2.50, houseZ);
    box(houseW + .28, .20, houseD + .28, matFascia, houseX, houseH + .08, houseZ);

    // 低模四坡瓦顶
    var roofGeo = new T.CylinderGeometry(.08, 1, .72, 4, 1);
    var roof = new T.Mesh(roofGeo, matRoof);
    roof.position.set(houseX, houseH + .50, houseZ);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set((houseW + .72) / Math.SQRT2, 1, (houseD + .72) / Math.SQRT2);
    roof.castShadow = true;
    roof.receiveShadow = true;
    root.add(roof);

    // 窗
    box(2.72, 1.42, .10, matFrame, 18.25, 1.78, frontZ + .055);
    box(2.42, 1.14, .12, matGlass, 18.25, 1.78, frontZ + .105);
    [17.45, 18.25, 19.05].forEach(function (x) {
      box(.055, 1.16, .14, matFrame, x, 1.78, frontZ + .17);
    });
    box(2.44, .055, .14, matFrame, 18.25, 1.78, frontZ + .17);

    // z37：门卫室门移到朝南的西端立面（世界 -X），位于门廊下方、人行小门内侧。
    var southFaceX = houseX - houseW / 2;
    var southDoorZ = frontZ - .82;
    box(.10, 2.34, 1.28, matFrame, southFaceX - .055, 1.17, southDoorZ);
    box(.13, 2.14, 1.06, matDoor, southFaceX - .115, 1.08, southDoorZ);
    box(.08, .08, .08, matMetal, southFaceX - .20, 1.10, southDoorZ + .39);
    var southDoorAwning = box(.78, .12, 1.55, matBlue, southFaceX - .34, 2.48, southDoorZ);
    southDoorAwning.rotation.z = .20;
    box(.46, .08, 1.34, matStoneDark, southFaceX - .20, .04, southDoorZ);

    // 标牌与竖牌
    plane(4.95, .62, matPolice, 19.72, 2.88, frontZ + .18);
    plane(.42, 1.48, matPlaque, 16.62, 1.63, frontZ + .18);

    // ---------- 门廊、圆柱、监控、灯 ----------
    var canopyX = 13.95, canopyZ = 62.55;
    box(6.35, .30, 2.95, matFascia, canopyX, 3.55, canopyZ);
    box(6.12, .08, 2.72, matCeiling, canopyX, 3.36, canopyZ);
    box(6.42, .16, .18, matBlueDark, canopyX, 3.55, canopyZ + 1.49);

    var colX = 11.28, colZ = 63.28;
    cyl(.62, .68, .34, 24, matStoneDark, colX, .17, colZ);
    cyl(.48, .52, 3.05, 24, matTileColumn, colX, 1.83, colZ);
    cyl(.60, .56, .22, 24, matFascia, colX, 3.43, colZ);

    cyl(.18, .18, .08, 20, matLamp, 13.55, 3.29, 62.55);
    box(.22, .16, .32, matFrame, 12.18, 3.25, 63.62);
    var lens = cyl(.075, .075, .09, 14, matBlack, 12.18, 3.25, 63.84);
    lens.rotation.x = Math.PI / 2;

    // 人行小门
    var pedX0 = 11.92, pedX1 = 15.92, pedW = pedX1 - pedX0;
    box(.10, 1.82, .10, matMetalDark, pedX0, .91, GATE_Z + .10);
    box(.10, 1.82, .10, matMetalDark, pedX1, .91, GATE_Z + .10);
    box(pedW, .08, .08, matMetal, (pedX0 + pedX1) / 2, 1.72, GATE_Z + .10);
    box(pedW, .07, .07, matMetal, (pedX0 + pedX1) / 2, .30, GATE_Z + .10);
    for (var px = pedX0 + .28; px < pedX1; px += .31) {
      box(.045, 1.42, .045, matMetal, px, 1.0, GATE_Z + .10);
    }
    box(1.58, 1.02, .08, matBlueDark, 14.05, 1.25, GATE_Z + .16);
    plane(1.46, .92, matNotice, 14.05, 1.25, GATE_Z + .215);

    snowBox(6.05, .07, 2.72, canopyX, 3.74, canopyZ);
    snowBox(houseW + .1, .07, houseD + .1, houseX, houseH + .22, houseZ);

    // ---------- 不锈钢伸缩门（向左收拢，开约一小半） ----------
    var gateX0 = -10.72;
    var gateX1 = 10.42;
    var gateW = gateX1 - gateX0;
    var gateOpenScale = .60;
    var cells = 28;
    var cellW = gateW / cells;
    var gateH = 1.34;
    var gateY = .92;

    var gateLeaf = new T.Group();
    gateLeaf.position.set(gateX0, 0, GATE_Z + .12);
    gateLeaf.scale.x = gateOpenScale;
    root.add(gateLeaf);

    var postGeo = new T.BoxGeometry(.075, 1.58, .075);
    var barGeo = new T.BoxGeometry(.052, 1, .052);
    var wheelGeo = new T.CylinderGeometry(.115, .115, .08, 14);

    function gateMesh(geo, mat, x, y, z) {
      var m = new T.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      gateLeaf.add(m);
      return m;
    }

    for (var i = 0; i <= cells; i++) {
      var gx = i * cellW;
      gateMesh(postGeo, matMetal, gx, .86, 0);
      if (i % 3 === 0 || i === cells) {
        var wh = gateMesh(wheelGeo, matBlack, gx, .12, 0);
        wh.rotation.z = Math.PI / 2;
      }
    }

    var diagLen = Math.sqrt(cellW * cellW + gateH * gateH);
    var diagAng = Math.atan2(gateH, cellW);
    for (i = 0; i < cells; i++) {
      var xm = (i + .5) * cellW;
      var b1 = gateMesh(barGeo, matMetal, xm, gateY, -.04);
      b1.scale.y = diagLen;
      b1.rotation.z = diagAng;
      var b2 = gateMesh(barGeo, matMetal, xm, gateY, .05);
      b2.scale.y = diagLen;
      b2.rotation.z = -diagAng;
    }
    box(gateW, .06, .08, matMetal, gateW / 2, 1.62, 0, gateLeaf);
    box(gateW, .055, .08, matMetal, gateW / 2, .27, 0, gateLeaf);

    // 电机箱位于活动门端；门叶压缩后随右端移动，但箱体本身不做横向压缩。
    var motorX = gateX0 + gateW * gateOpenScale + .40;
    box(.78, 1.34, .66, matMetalDark, motorX, .72, GATE_Z + .12);
    box(.86, .20, .72, matBlue, motorX, .12, GATE_Z + .12);
    box(.56, .12, .04, matBlack, motorX, 1.18, GATE_Z + .47);
    var lamp = cyl(.09, .09, .08, 14, matRed, motorX, 1.47, GATE_Z + .12);
    lamp.rotation.x = 0;

    // 左端收口柱（与石碑相接）
    box(.52, 2.15, .58, matStoneDark, -11.18, 1.08, GATE_Z + .08);
    box(.62, .18, .68, matFascia, -11.18, 2.24, GATE_Z + .08);

    // 右侧门房整体略向校外抬到旧围墙外，避免旧长墙穿过正面。
    var RIGHT_FRONT_SHIFT = .55;
    root.children.forEach(function (m) {
      if (m && m.position && m.position.x >= 11.2 && m.position.z < 65.2) {
        m.position.z += RIGHT_FRONT_SHIFT;
      }
    });

    // 雪量跟随天气系统（只处理水平压顶；门栏不积雪）
    try {
      setInterval(function () {
        var w = C.weather;
        var cover = w && typeof w.cover === 'number' ? w.cover : 0;
        if (snowMat) snowMat.opacity = Math.max(0, Math.min(1, cover)) * .92;
      }, 500);
    } catch (e) {}

    window.__dhSchoolGate = {
      version: VERSION,
      root: root,
      snowCaps: snowCaps
    };
    return true;
  }

  // 旧版校门只隐藏中央相关体块，保留两侧围墙和所有碰撞盒。
  function hideOldGateOnce() {
    var C = window.__campus;
    if (!C || !C.scene) return;
    var scene = C.scene;
    scene.updateMatrixWorld(true);

    function meshBox(o) {
      if (!o.isMesh || !o.geometry) return null;
      try { o.geometry.computeBoundingBox(); } catch (e) { return null; }
      var b = o.geometry.boundingBox;
      if (!b) return null;
      var e = o.matrixWorld.elements;
      var mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      var xs = [b.min.x, b.max.x], ys = [b.min.y, b.max.y], zs = [b.min.z, b.max.z];
      for (var xi = 0; xi < 2; xi++) {
        for (var yi = 0; yi < 2; yi++) {
          for (var zi = 0; zi < 2; zi++) {
            var x = xs[xi], y = ys[yi], z = zs[zi];
            var wx = e[0] * x + e[4] * y + e[8] * z + e[12];
            var wy = e[1] * x + e[5] * y + e[9] * z + e[13];
            var wz = e[2] * x + e[6] * y + e[10] * z + e[14];
            if (wx < mn[0]) mn[0] = wx; if (wx > mx[0]) mx[0] = wx;
            if (wy < mn[1]) mn[1] = wy; if (wy > mx[1]) mx[1] = wy;
            if (wz < mn[2]) mn[2] = wz; if (wz > mx[2]) mx[2] = wz;
          }
        }
      }
      return { mn: mn, mx: mx };
    }

    // 两侧 89m 长围墙不能整体隐藏：东侧开人行口，西侧在校名墙西端裁齐。
    var PED_CUT_X1 = 16.42;
    var WEST_KEEP_X1 = -30.0;
    function cutLongBoundaryWall(o, b) {
      if (!o.isMesh || !o.geometry || o.geometry.type !== 'BoxGeometry') return false;
      if (Array.isArray(o.material) || !o.material) return false;
      var minX = b.mn[0], maxX = b.mx[0];
      var minZ = b.mn[2], maxZ = b.mx[2];
      var h = b.mx[1] - b.mn[1], d = maxZ - minZ;
      var cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
      if (maxX - minX < 40 || d > 1.2 || cz < 63.2 || cz > 64.8) return false;

      var cutX0 = null, cutX1 = null, retainW = 0, centerX = 0, mark = '';
      if (cx > 0 && minX >= 5 && maxX >= 80 && minX <= 12.0 && maxX > PED_CUT_X1 + 2) {
        cutX0 = PED_CUT_X1;
        retainW = maxX - cutX0;
        centerX = (cutX0 + maxX) / 2;
        mark = '__dhPedWallRightReplacement';
      } else if (cx < 0 && maxX <= -5 && minX <= -80 && maxX > WEST_KEEP_X1 - 2) {
        cutX1 = WEST_KEEP_X1;
        retainW = cutX1 - minX;
        centerX = (minX + cutX1) / 2;
        mark = '__dhWestWallLeftReplacement';
      } else {
        return false;
      }
      if (o.userData.__dhLongWallCut) return true;

      var mat = o.material;
      if (mat.map) {
        mat = mat.clone();
        mat.map = mat.map.clone();
        mat.map.needsUpdate = true;
        if (mat.map.repeat) {
          mat.map.repeat.set(mat.map.repeat.x * retainW / (maxX - minX), mat.map.repeat.y);
        }
      }
      var piece = new o.constructor(
        new o.geometry.constructor(retainW, h, d),
        mat
      );
      piece.position.set(centerX, (b.mn[1] + b.mx[1]) / 2, cz);
      piece.quaternion.copy(o.quaternion);
      piece.castShadow = o.castShadow;
      piece.receiveShadow = o.receiveShadow;
      piece.userData.__dhSchoolGateNew = true;
      piece.userData[mark] = VERSION;
      (root || scene).add(piece);

      o.visible = false;
      o.userData.__dhLongWallCut = VERSION;
      o.userData.__dhOldGateHiddenBySchoolGate = VERSION;
      return true;
    }

    var zones = [
      { x0: -30.5, x1: -11.0, z0: 61.4, z1: 65.0, y0: .2, y1: 5.2 },  // 旧校名墙及门前围墙
      { x0: -11.4, x1: 11.4, z0: 63.15, z1: 65.0, y0: .2, y1: 5.2 },  // 旧门柱/伸缩门
      { x0: 10.8, x1: 24.6, z0: 58.0, z1: 65.0, y0: .2, y1: 4.6 }     // 旧门卫室、人行门和门廊段
    ];

    scene.traverse(function (o) {
      if (!o.isMesh || !o.visible) return;
      if (o.userData && o.userData.__dhSchoolGateNew) return;
      var b = meshBox(o);
      if (!b || b.mx[1] < .25 || b.mn[1] > 6.2) return;
      if (cutLongBoundaryWall(o, b)) return;
      for (var i = 0; i < zones.length; i++) {
        var z = zones[i];
        var cx = (b.mn[0] + b.mx[0]) / 2;
        var cz = (b.mn[2] + b.mx[2]) / 2;
        var hit = cx >= z.x0 && cx <= z.x1 &&
                  cz >= z.z0 && cz <= z.z1 &&
                  b.mx[1] >= z.y0 && b.mn[1] <= z.y1;
        if (hit) {
          o.visible = false;
          o.userData.__dhOldGateHiddenBySchoolGate = VERSION;
          break;
        }
      }
    });
  }

  var hideTries = 0;
  var hideTimer = setInterval(function () {
    var C = window.__campus;
    if (C && C.scene) {
      try { hideOldGateOnce(); } catch (e) {}
      clearInterval(hideTimer);
    } else if (++hideTries > 100) {
      clearInterval(hideTimer);
    }
  }, 60);

  var tries = 0;
  var timer = setInterval(function () {
    var ok = false;
    try { ok = boot(); } catch (e) {
      window.__dhSchoolGateErrors.push(String(e && e.stack || e));
      console.error('[school-gate] boot error', e);
    }
    if (ok || ++tries > 120) clearInterval(timer);
  }, 80);
})();

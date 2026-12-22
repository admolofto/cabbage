import {
  BoxGeometry,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Line,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Plane,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  Sphere,
  Vector2,
  Vector3,
  type Material,
  type Ray,
} from 'three';
import type { Board, Box, FaceIndex } from '../core/board';
import { ownerId } from '../core/cabinet';
import { findMaterial, type Material as BoardMaterial } from '../core/materials';
import { toMm } from '../core/units';
import type { Vec3L } from '../core/vec';
import { firstSurfaceHit } from '../inference/inference';
import type { ToolPreview } from '../tools/tool';
import { UP } from './camera-math';

/** Scene units are millimeters. Document lengths are converted on the way in. */

const COLORS = {
  board: '#ead9b4',
  boardSelected: '#c3dafa',
  banding: '#8f6b3e',
  bandingSelected: '#6f9bd8',
  boardEdge: '#3a3226',
  highlight: '#1c64d1',
  /** Parts picked out from the cut list: a warm color nothing else in the view uses. */
  part: '#f2a33a',
  partEdge: '#d9480f',
  preview: '#1c64d1',
  grid: '#3b5145',
  shadow: '#14281e',
  axisX: '#c4513a',
  axisY: '#4f8f3a',
  axisZ: '#3b76b8',
} as const;

/** The way to the sun: over the left shoulder of someone standing in front of the cabinets. */
const SUN = new Vector3(-0.62, -1, 1.45).normalize();
const SHADOW_MAP_SIZE = 2048;

/** What the view frames when the model is empty: about a sheet of plywood around the origin. */
const EMPTY_BOUNDS = new Sphere(new Vector3(450, 300, 250), 900);

const GRID_VERTEX_SHADER = /* glsl */ `
  varying vec2 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xy;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const GRID_FRAGMENT_SHADER = /* glsl */ `
  uniform float uMinor;
  uniform float uMajor;
  uniform vec3 uColor;
  uniform vec2 uCenter;
  uniform float uRadius;
  varying vec2 vWorld;

  // One set of grid lines, about a pixel wide, that fades out where the lines
  // would crowd together instead of turning into a shimmer.
  float gridLayer(float spacing) {
    vec2 cell = vWorld / spacing;
    vec2 cellsPerPixel = max(fwidth(cell), vec2(1e-6));
    vec2 distanceInPixels = abs(fract(cell - 0.5) - 0.5) / cellsPerPixel;
    float line = 1.0 - min(min(distanceInPixels.x, distanceInPixels.y), 1.0);
    float crowding = max(cellsPerPixel.x, cellsPerPixel.y);
    return line * (1.0 - smoothstep(0.06, 0.24, crowding));
  }

  void main() {
    float minor = gridLayer(uMinor) * 0.1;
    float major = gridLayer(uMajor) * 0.19;
    float falloff = 1.0 - smoothstep(uRadius * 0.3, uRadius, distance(vWorld, uCenter));
    float alpha = max(minor, major) * falloff;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function createGrid(): Mesh<PlaneGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    vertexShader: GRID_VERTEX_SHADER,
    fragmentShader: GRID_FRAGMENT_SHADER,
    uniforms: {
      uMinor: { value: 25.4 },
      uMajor: { value: 304.8 },
      uColor: { value: new Color(COLORS.grid) },
      uCenter: { value: new Vector2() },
      uRadius: { value: 10_000 },
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const grid = new Mesh(new PlaneGeometry(2, 2), material);
  grid.renderOrder = 1;
  grid.frustumCulled = false;
  return grid;
}

interface AxisLine {
  line: Line;
  direction: Vector3;
}

function createAxisLine(direction: Vector3, color: string, opacity: number): AxisLine {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
  const material = new LineBasicMaterial({ color, transparent: opacity < 1, opacity });
  const line = new Line(geometry, material);
  line.renderOrder = 2;
  line.frustumCulled = false;
  return { line, direction };
}

/**
 * Colored axes through the origin: X red, Y green, Z blue. The negative halves
 * of X and Y are drawn fainter. Z has no negative half, because it would only
 * ever show through the floor.
 */
function createAxes(): AxisLine[] {
  return [
    createAxisLine(new Vector3(1, 0, 0), COLORS.axisX, 1),
    createAxisLine(new Vector3(-1, 0, 0), COLORS.axisX, 0.3),
    createAxisLine(new Vector3(0, 1, 0), COLORS.axisY, 1),
    createAxisLine(new Vector3(0, -1, 0), COLORS.axisY, 0.3),
    createAxisLine(new Vector3(0, 0, 1), COLORS.axisZ, 1),
  ];
}

function toScene(point: Vec3L): [number, number, number] {
  return [toMm(point[0]), toMm(point[1]), toMm(point[2])];
}

/** Moves and stretches a unit cube, centered on the origin, to fill a box. */
function fitToBox(object: Mesh | LineSegments, box: Box): void {
  const [x, y, z] = toScene(box.min);
  const [sx, sy, sz] = toScene(box.size);
  object.position.set(x + sx / 2, y + sy / 2, z + sz / 2);
  object.scale.set(sx, sy, sz);
}

interface BoardView {
  /** The box the meshes were last fitted to: the board itself, or where a tool is showing it for now. */
  shown: Box;
  mesh: Mesh;
  outline: LineSegments;
  /** What the faces were last painted for, so they are repainted only when it changes. */
  painted: string;
}

/** The faces of a unit cube in the order its geometry lists them: +X, -X, +Y, -Y, +Z, -Z. */
const CUBE_FACE_ORDER: readonly FaceIndex[] = [1, 0, 3, 2, 5, 4];

type BoardLook = 'plain' | 'hovered' | 'selected' | 'part';

export class ViewportScene {
  readonly scene = new Scene();
  /** Smallest sphere around everything that counts as the model. Used to frame views. */
  readonly modelBounds = EMPTY_BOUNDS.clone();

  private readonly grid = createGrid();
  private readonly axes = createAxes();
  private readonly floor = new Plane(UP.clone(), 0);
  private readonly sun = new DirectionalLight('#fffaf0', 1.75);
  /** The floor itself is never drawn, only the shadows that land on it. */
  private readonly shade = new Mesh(
    new PlaneGeometry(2, 2),
    new ShadowMaterial({ color: COLORS.shadow, opacity: 0.17, depthWrite: false }),
  );
  /** True when something that casts a shadow moved, came, or went since the shadows were last worked out. */
  private shadowsStale = true;

  // Every board is the same unit cube, stretched. Faces sit a hair behind their
  // own outlines so edges always draw crisply.
  private readonly cube = new BoxGeometry(1, 1, 1);
  private readonly cubeEdges = new EdgesGeometry(this.cube);
  /** Face materials by color, made as they are first needed. */
  private readonly faceMaterials = new Map<string, MeshLambertMaterial>();
  private readonly edgeMaterials: Record<BoardLook, LineBasicMaterial>;
  private readonly model = new Group();
  private readonly views = new Map<string, BoardView>();
  private boards: readonly Board[] = [];

  private readonly previewOutline: LineLoop;
  private readonly previewFill: Mesh;
  private readonly ghostFaces: MeshLambertMaterial;
  private readonly ghostLines: LineBasicMaterial;
  private readonly ghosts: { mesh: Mesh; outline: LineSegments }[] = [];

  constructor() {
    const { scene } = this;

    scene.add(new HemisphereLight('#ffffff', '#d2d0c2', 2.1));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
    this.sun.shadow.radius = 3;
    scene.add(this.sun, this.sun.target);
    this.shade.receiveShadow = true;
    // Drawn before the grid, so the lines stay crisp across a shadow.
    this.shade.renderOrder = -1;
    scene.add(this.shade);

    scene.add(this.grid);
    for (const axis of this.axes) scene.add(axis.line);

    this.edgeMaterials = {
      plain: new LineBasicMaterial({ color: COLORS.boardEdge }),
      hovered: new LineBasicMaterial({ color: COLORS.highlight }),
      selected: new LineBasicMaterial({ color: COLORS.highlight }),
      // Drawn through everything in front, so a part inside a cabinet still shows where it is.
      part: new LineBasicMaterial({ color: COLORS.partEdge, depthTest: false, transparent: true }),
    };
    scene.add(this.model);

    // What a tool is about to make is drawn over everything, so it is never hidden behind a board.
    const overlayLine = new LineBasicMaterial({ color: COLORS.preview, depthTest: false, transparent: true });
    const outlineGeometry = new BufferGeometry();
    outlineGeometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3));
    this.previewOutline = new LineLoop(outlineGeometry, overlayLine);

    const fillGeometry = new BufferGeometry();
    fillGeometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(12), 3));
    fillGeometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.previewFill = new Mesh(
      fillGeometry,
      new MeshBasicMaterial({
        color: COLORS.preview,
        transparent: true,
        opacity: 0.14,
        side: DoubleSide,
        depthTest: false,
        depthWrite: false,
      }),
    );

    this.ghostFaces = new MeshLambertMaterial({
      color: COLORS.board,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    this.ghostLines = overlayLine;

    for (const object of [this.previewFill, this.previewOutline]) {
      object.visible = false;
      object.frustumCulled = false;
      object.renderOrder = 10;
      scene.add(object);
    }
  }

  /**
   * Brings the drawn boards in line with the model, and marks the hovered and
   * selected ones. A tool in the middle of an edit can show boards somewhere
   * other than where the model has them, through `overrides`.
   */
  setBoards(
    boards: readonly Board[],
    materials: readonly BoardMaterial[],
    selection: ReadonlySet<string>,
    hovered: string | null,
    overrides: ReadonlyMap<string, Box>,
    highlighted: ReadonlySet<string> = new Set(),
  ): void {
    if (boards !== this.boards) {
      this.boards = boards;
      const ids = new Set(boards.map((board) => board.id));
      for (const [id, view] of this.views) {
        if (ids.has(id)) continue;
        this.model.remove(view.mesh, view.outline);
        this.views.delete(id);
      }
      this.updateBounds();
      this.shadowsStale = true;
    }

    for (const board of boards) {
      const shown = overrides.get(board.id) ?? board;
      let view = this.views.get(board.id);
      if (!view) {
        const mesh = new Mesh(this.cube, this.faceMaterial(COLORS.board));
        const outline = new LineSegments(this.cubeEdges, this.edgeMaterials.plain);
        mesh.castShadow = mesh.receiveShadow = true;
        view = { shown, mesh, outline, painted: '' };
        this.views.set(board.id, view);
        this.model.add(mesh, outline);
      } else if (view.shown === shown) {
        continue;
      }
      view.shown = shown;
      this.shadowsStale = true;
      fitToBox(view.mesh, shown);
      fitToBox(view.outline, shown);
    }

    for (const board of boards) {
      const view = this.views.get(board.id)!;
      // A board in a cabinet is selected and hovered along with its cabinet.
      const id = ownerId(board.id);
      const look: BoardLook = highlighted.has(board.id)
        ? 'part'
        : selection.has(id)
          ? 'selected'
          : id === hovered
            ? 'hovered'
            : 'plain';
      const selected = look === 'selected' || look === 'part';
      const color =
        look === 'part'
          ? COLORS.part
          : selected
            ? COLORS.boardSelected
            : findMaterial(materials, board.materialId).color;
      const banding = board.banding ?? [];
      const painted = `${color}|${selected}|${banding.join('')}`;
      if (painted !== view.painted) {
        view.painted = painted;
        const face = this.faceMaterial(color);
        // Banded edges are painted darker, so it shows at a glance which ones they are.
        const band = this.faceMaterial(
          look === 'part' ? COLORS.partEdge : selected ? COLORS.bandingSelected : COLORS.banding,
        );
        view.mesh.material =
          banding.length === 0 ? face : CUBE_FACE_ORDER.map((index) => (banding.includes(index) ? band : face));
      }
      view.outline.material = this.edgeMaterials[look];
      // Highlighted outlines draw last so a neighbor's plain edge never covers them.
      view.outline.renderOrder = look === 'plain' ? 0 : look === 'part' ? 5 : 3;
    }
  }

  /**
   * Aims the sun at the model when something in it has moved, and reports
   * whether the shadows have to be drawn again. Turning the view alone never
   * needs it, so orbiting a large model costs nothing extra.
   */
  updateShadows(): boolean {
    if (!this.shadowsStale) return false;
    this.shadowsStale = false;
    const { center } = this.modelBounds;
    // Room around the model, for a board that is being carried away from it.
    const radius = this.modelBounds.radius * 1.5;
    const { sun, shade } = this;
    sun.target.position.copy(center);
    sun.position.copy(center).addScaledVector(SUN, radius * 2);
    const { camera } = sun.shadow;
    camera.left = camera.bottom = -radius;
    camera.right = camera.top = radius;
    camera.near = radius * 0.5;
    camera.far = radius * 8;
    camera.updateProjectionMatrix();
    // Pushed in by about a texel, so a flat face does not speckle itself with shadow.
    sun.shadow.normalBias = ((radius * 2) / SHADOW_MAP_SIZE) * 1.6;
    // A shadow reaches as far across the floor as the model is high, and the sun is steeper than that.
    shade.position.set(center.x, center.y, 0);
    shade.scale.setScalar(radius * 4 + Math.abs(center.z) * 2);
    return true;
  }

  private faceMaterial(color: string): MeshLambertMaterial {
    let material = this.faceMaterials.get(color);
    if (!material) {
      material = new MeshLambertMaterial({ color, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      this.faceMaterials.set(color, material);
    }
    return material;
  }

  /** Draws what the active tool is in the middle of making. */
  setPreview(preview: ToolPreview): void {
    const { outline, boxes } = preview;
    this.previewOutline.visible = this.previewFill.visible = outline !== null && outline.length === 4;
    if (outline && outline.length === 4) {
      for (const object of [this.previewOutline, this.previewFill]) {
        const position = object.geometry.getAttribute('position');
        outline.forEach((point, index) => position.setXYZ(index, ...toScene(point)));
        position.needsUpdate = true;
      }
    }

    // Boards about to be created are see-through, and there are as many as the tool asks for.
    while (this.ghosts.length < boxes.length) {
      const mesh = new Mesh(this.cube, this.ghostFaces);
      const edges = new LineSegments(this.cubeEdges, this.ghostLines);
      mesh.renderOrder = 9;
      edges.renderOrder = 10;
      mesh.frustumCulled = edges.frustumCulled = false;
      this.scene.add(mesh, edges);
      this.ghosts.push({ mesh, outline: edges });
    }
    this.ghosts.forEach((ghost, index) => {
      const box = boxes[index];
      ghost.mesh.visible = ghost.outline.visible = box !== undefined;
      if (box) {
        fitToBox(ghost.mesh, box);
        fitToBox(ghost.outline, box);
      }
    });
  }

  /**
   * Finds what a ray lands on: a board if it hits one, otherwise the floor.
   * Floor hits far beyond the model are ignored, because near the horizon a
   * tiny cursor movement would otherwise jump the point by a huge distance.
   */
  pick(ray: Ray, maxFloorDistance: number): Vector3 | null {
    const hit = firstSurfaceHit(this.boards, ray);
    if (hit) return ray.at(hit.distance, new Vector3());
    const floorPoint = this.pickFloor(ray);
    if (floorPoint && floorPoint.distanceTo(ray.origin) <= maxFloorDistance) return floorPoint;
    return null;
  }

  pickFloor(ray: Ray): Vector3 | null {
    return ray.intersectPlane(this.floor, new Vector3());
  }

  /** Sets the grid spacing in millimeters and keeps the drawn patch of floor centered under the view. */
  setGrid(minor: number, major: number, center: Vector3, radius: number): void {
    const { uniforms } = this.grid.material;
    uniforms.uMinor!.value = minor;
    uniforms.uMajor!.value = major;
    (uniforms.uCenter!.value as Vector2).set(center.x, center.y);
    uniforms.uRadius!.value = radius;
    this.grid.position.set(center.x, center.y, 0);
    this.grid.scale.set(radius, radius, 1);
  }

  /**
   * Trims each axis to the part in front of the camera, out to `reach`.
   *
   * A line that runs from in front of the camera to far behind it is left to
   * the graphics driver to clip, and some drivers drop the whole line instead.
   * Trimming here keeps the axes visible from every angle.
   */
  updateAxes(cameraPosition: Vector3, viewDirection: Vector3, near: number, reach: number): void {
    // Depth of the origin in front of the camera, measured past the near plane.
    const originDepth = -cameraPosition.dot(viewDirection) - near * 1.5;
    for (const { line, direction } of this.axes) {
      const depthPerUnit = direction.dot(viewDirection);
      let start = 0;
      let end = reach;
      if (depthPerUnit > 1e-9) {
        start = Math.max(start, -originDepth / depthPerUnit);
      } else if (depthPerUnit < -1e-9) {
        end = Math.min(end, -originDepth / depthPerUnit);
      } else if (originDepth < 0) {
        end = start;
      }
      line.visible = end > start;
      if (!line.visible) continue;
      const position = line.geometry.getAttribute('position');
      position.setXYZ(0, direction.x * start, direction.y * start, direction.z * start);
      position.setXYZ(1, direction.x * end, direction.y * end, direction.z * end);
      position.needsUpdate = true;
    }
  }

  dispose(): void {
    const geometries = new Set<BufferGeometry>();
    const materials = new Set<Material>();
    this.scene.traverse((object) => {
      if (object instanceof Mesh || object instanceof Line) {
        geometries.add(object.geometry as BufferGeometry);
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          materials.add(material);
        }
      }
    });
    for (const material of [...this.faceMaterials.values(), ...Object.values(this.edgeMaterials)]) {
      materials.add(material);
    }
    geometries.add(this.cube).add(this.cubeEdges);
    this.sun.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  }

  private updateBounds(): void {
    if (this.boards.length === 0) {
      this.modelBounds.copy(EMPTY_BOUNDS);
      return;
    }
    const points: Vector3[] = [];
    for (const board of this.boards) {
      const [x, y, z] = toScene(board.min);
      const [sx, sy, sz] = toScene(board.size);
      points.push(new Vector3(x, y, z), new Vector3(x + sx, y + sy, z + sz));
    }
    // The sphere around the box that holds every board.
    const low = points[0]!.clone();
    const high = points[0]!.clone();
    for (const point of points) {
      low.min(point);
      high.max(point);
    }
    this.modelBounds.center.copy(low).add(high).multiplyScalar(0.5);
    this.modelBounds.radius = Math.max(low.distanceTo(high) / 2, 150);
  }
}

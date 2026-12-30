import * as THREE from 'three';

/**
 * The string under a balloon. It cannot be pointed at: a ray counts as touching a line from a whole meter away, and
 * balloons hang 0.9 apart, so each string took the clicks meant for its neighbors (Matt, 2026-12-30: "balloon hit
 * detection from clicks of a mouse is too large, and overlapping other baloons").
 */
export function balloonString(): THREE.Line {
  const points = [[0, -0.43], [0.04, -0.65], [-0.03, -0.85]].map(([x, y]) => new THREE.Vector3(x, y, 0));
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: '#b5d7d6' }));
  line.raycast = () => {}; return line;
}

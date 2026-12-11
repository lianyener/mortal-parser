// Helper: 銀行家捨入法 (四捨六入五成雙)
export function bankersRound(num) {
  const m = num % 1;
  if (m === 0.5 || m === -0.5) {
    const floorStr = Math.floor(num);
    return floorStr % 2 === 0 ? floorStr : floorStr + 1;
  }
  return Math.round(num);
}

// Helper: 泛用型曲線解析器
export function evaluateCurve(curve, time) {
  if (!curve || curve.length === 0) return 0;
  if (time <= curve[0].time) return curve[0].value;
  if (time >= curve[curve.length - 1].time) return curve[curve.length - 1].value;

  for (let i = 0; i < curve.length - 1; i++) {
    let k0 = curve[i];
    let k1 = curve[i + 1];

    if (time >= k0.time && time < k1.time) {
      if (k0.outTangent === 'Infinity' || k1.inTangent === 'Infinity') {
        return k0.value;
      }

      let dt = k1.time - k0.time;
      let t_norm = (time - k0.time) / dt;

      let t2 = t_norm * t_norm;
      let t3 = t2 * t_norm;

      let m0 = k0.outTangent * dt;
      let m1 = k1.inTangent * dt;

      let h00 = 2 * t3 - 3 * t2 + 1;
      let h10 = t3 - 2 * t2 + t_norm;
      let h01 = -2 * t3 + 3 * t2;
      let h11 = t3 - t2;

      return h00 * k0.value + h10 * m0 + h01 * k1.value + h11 * m1;
    }
  }
  return 0;
}

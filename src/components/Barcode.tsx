import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

// Code 128 (subset B) patterns
const PATTERNS = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213','221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211','212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331','231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214','112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141','214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112',
];

export function Code128({ value, height = 56, className }: { value: string; height?: number; className?: string }) {
  const codes = [104];
  for (const ch of value) codes.push(Math.max(0, Math.min(94, ch.charCodeAt(0) - 32)));
  const checksum = codes.reduce((acc, c, i) => acc + c * (i === 0 ? 1 : i), 0) % 103;
  codes.push(checksum, 106);
  const bars: { x: number; w: number }[] = [];
  let x = 10;
  for (const c of codes) {
    const p = PATTERNS[c];
    for (let i = 0; i < p.length; i++) {
      const w = Number(p[i]);
      if (i % 2 === 0) bars.push({ x, w });
      x += w;
    }
  }
  const width = x + 10;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={className} preserveAspectRatio="none" role="img" aria-label={value}>
      <rect width={width} height={height} fill="#fff" />
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={0} width={b.w} height={height} fill="#000" />
      ))}
    </svg>
  );
}

export function QR({ value, size = 96, className }: { value: string; size?: number; className?: string }) {
  const [src, setSrc] = useState<string>('');
  useEffect(() => {
    QRCode.toDataURL(value, { margin: 0, width: size * 2, errorCorrectionLevel: 'M' }).then(setSrc).catch(() => {});
  }, [value, size]);
  return src ? <img src={src} width={size} height={size} className={className} alt="QR" /> : <div style={{ width: size, height: size }} className="bg-slate-100" />;
}

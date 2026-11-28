import { useId } from 'react';

export type ProductArtKind = 'keyboard' | 'mouse' | 'audio' | 'webcam' | 'hub';

export interface ProductArtProps {
  kind: ProductArtKind;
  color?: string;
  className?: string;
}

const finishes: Record<ProductArtKind, string> = {
  keyboard: '#dddcd0',
  mouse: '#294f45',
  audio: '#284b42',
  webcam: '#414b48',
  hub: '#b4b9b2',
};

function ArtDefs({ id, color }: { id: string; color: string }) {
  return (
    <defs>
      <linearGradient id={`${id}-case`} x1="0" y1="0" x2="0.7" y2="1">
        <stop stopColor={color} />
        <stop offset="1" stopColor={color} />
      </linearGradient>
      <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="#fff" stopOpacity="0.3" />
        <stop offset="0.5" stopColor="#fff" stopOpacity="0.03" />
        <stop offset="1" stopColor="#0e2820" stopOpacity="0.15" />
      </linearGradient>
      <linearGradient id={`${id}-key`} x1="0" y1="0" x2="0" y2="1">
        <stop stopColor="#faf9f1" />
        <stop offset="1" stopColor="#e5e4da" />
      </linearGradient>
      <radialGradient id={`${id}-lens`} cx="35%" cy="28%" r="76%">
        <stop stopColor="#71948b" />
        <stop offset="0.4" stopColor="#264b47" />
        <stop offset="0.72" stopColor="#122d2b" />
        <stop offset="1" stopColor="#091714" />
      </radialGradient>
      <filter id={`${id}-shadow`} x="-40%" y="-40%" width="180%" height="200%">
        <feDropShadow dx="0" dy="10" stdDeviation="8" floodColor="#152a21" floodOpacity="0.16" />
      </filter>
      <filter id={`${id}-blur`} x="-50%" y="-150%" width="200%" height="400%">
        <feGaussianBlur stdDeviation="7" />
      </filter>
    </defs>
  );
}

const rows = [
  ['esc', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '−', 'del'],
  ['tab', 'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', '[', ']'],
  ['cap', 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', ';', "'", '↵'],
  ['⇧', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', ',', '.', '/', '↑', 'fn'],
];

function KeyboardBody({ id }: { id: string }) {
  return (
    <g>
      <rect x="0" y="8" width="230" height="105" rx="11" fill="#818b80" />
      <rect width="230" height="105" rx="11" fill={`url(#${id}-case)`} />
      <rect width="230" height="105" rx="11" fill={`url(#${id}-shine)`} />
      <rect x="7" y="8" width="216" height="89" rx="7" fill="#788176" fillOpacity="0.2" />
      {rows.map((row, ri) => row.map((key, ki) => {
        const accent = (ri === 0 && ki === 0) || (ri === 2 && ki === 12);
        const x = 12 + ki * 16;
        const y = 13 + ri * 16;
        return (
          <g key={`${ri}-${ki}`}>
            <rect x={x} y={y + 2} width="14" height="13" rx="2.5" fill={accent ? '#214438' : '#aeb2a6'} />
            <rect x={x} y={y} width="14" height="12" rx="2.5" fill={accent ? '#365d4d' : `url(#${id}-key)`} />
            <path d={`M${x + 3} ${y + 2}h8`} stroke="#fff" strokeOpacity="0.36" strokeWidth="0.7" />
            <text x={x + 7} y={y + 7.8} textAnchor="middle" fontSize={key.length > 1 ? '3.2' : '4.5'} fontWeight="500" fontFamily="Arial, sans-serif" fill={accent ? '#e1eacb' : '#586056'}>{key}</text>
          </g>
        );
      }))}
      {[12, 30, 48, 148, 166, 184, 202].map((x, i) => (
        <g key={x}>
          <rect x={x} y="79" width="16" height="14" rx="2.5" fill="#aeb2a6" />
          <rect x={x} y="77" width="16" height="13" rx="2.5" fill={i > 4 ? '#c4d3ad' : `url(#${id}-key)`} />
          <text x={x + 8} y="85" textAnchor="middle" fontSize="3.5" fontFamily="Arial, sans-serif" fill="#596451">{['ctrl', '◇', 'alt', 'alt', 'fn', '←', '→'][i]}</text>
        </g>
      ))}
      <rect x="67" y="79" width="78" height="14" rx="3" fill="#aeb2a6" />
      <rect x="67" y="77" width="78" height="13" rx="3" fill={`url(#${id}-key)`} />
      <path d="M75 80h61" stroke="#fff" strokeOpacity="0.6" />
      <circle cx="217" cy="5.5" r="1.1" fill="#527b40" />
      <path d="M15 107h198" stroke="#c0c7b9" strokeOpacity="0.55" strokeWidth="1" />
    </g>
  );
}

function MouseBody({ id }: { id: string }) {
  const outline = 'M56 1C26 1 8 22 5 52L1 102C-2 134 18 155 56 157C94 155 114 134 111 102L107 52C104 22 86 1 56 1Z';
  return (
    <g>
      <path d={outline} transform="translate(0 4)" fill="#162d27" />
      <path d={outline} fill={`url(#${id}-case)`} />
      <path d={outline} fill={`url(#${id}-shine)`} />
      <path d="M56 3v59M7 64c19 8 79 8 98 0" fill="none" stroke="#102d24" strokeOpacity="0.65" strokeWidth="1.3" />
      <path d="M20 22C10 38 9 54 9 64" stroke="#e5ede1" strokeOpacity="0.3" fill="none" strokeWidth="1.1" />
      <rect x="49" y="18" width="14" height="31" rx="7" fill="#102d25" />
      <rect x="52" y="20" width="8" height="26" rx="4" fill="#b7c7a9" />
      {[25, 29, 33, 37, 41].map(y => <path key={y} d={`M53 ${y}h6`} stroke="#54715a" strokeWidth="0.8" />)}
      <path d="M4 77l-1 19" stroke="#8aa58b" strokeWidth="3" strokeLinecap="round" />
      <path d="M3 102l1 15" stroke="#8aa58b" strokeWidth="3" strokeLinecap="round" />
      <path d="M46 119h13v6H49v7h10" stroke="#d6e0c4" strokeOpacity="0.5" fill="none" strokeWidth="2.2" strokeLinecap="round" />
    </g>
  );
}

function AudioBody({ id }: { id: string }) {
  return (
    <g>
      <path d="M24 109V76C24 38 43 11 80 11S136 38 136 76v33" fill="none" stroke="#172d25" strokeWidth="20" strokeLinecap="round" />
      <path d="M24 99V76C24 39 44 12 80 12s56 27 56 64v23" fill="none" stroke={`url(#${id}-case)`} strokeWidth="15" strokeLinecap="round" />
      <path d="M25 70C27 36 47 17 80 17s53 19 55 53" fill="none" stroke="#9fae99" strokeOpacity="0.55" strokeWidth="1.5" />
      <path d="M24 73v38M136 73v38" stroke="#bec4b5" strokeWidth="5" />
      <path d="M24 82v24M136 82v24" stroke="#7f8f7d" strokeWidth="1.5" />
      <g transform="rotate(8 29 134)">
        <rect x="11" y="96" width="43" height="83" rx="20" fill="#10271f" />
        <rect x="6" y="93" width="36" height="83" rx="18" fill={`url(#${id}-case)`} />
        <rect x="6" y="93" width="36" height="83" rx="18" fill={`url(#${id}-shine)`} />
        <path d="M14 106v57" stroke="#e3ead6" strokeOpacity="0.16" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="18" y="153" width="8" height="2" rx="1" fill="#c4d6b7" fillOpacity="0.6" />
      </g>
      <g transform="rotate(-8 131 134)">
        <rect x="106" y="96" width="43" height="83" rx="20" fill="#10271f" />
        <rect x="118" y="93" width="36" height="83" rx="18" fill={`url(#${id}-case)`} />
        <rect x="118" y="93" width="36" height="83" rx="18" fill={`url(#${id}-shine)`} />
        <path d="M146 107v54" stroke="#e3ead6" strokeOpacity="0.16" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="136" cy="133" r="9" fill="none" stroke="#cad7bb" strokeOpacity="0.32" />
        <path d="M133 130h6v3h-4v4h4" stroke="#cad7bb" strokeOpacity="0.65" strokeWidth="1.3" fill="none" />
      </g>
    </g>
  );
}

function WebcamBody({ id }: { id: string }) {
  return (
    <g>
      <ellipse cx="84" cy="117" rx="56" ry="8" fill="#18352a" fillOpacity="0.1" />
      <path d="M54 58h60l13 49H41Z" fill="#59645b" />
      <path d="M54 58h60l-8 31H62Z" fill="#263b31" />
      <rect x="36" y="102" width="96" height="11" rx="5" fill="#253b31" />
      <rect x="36" y="102" width="96" height="4" rx="2" fill="#879187" />
      <rect x="0" y="7" width="168" height="60" rx="28" fill="#1d3029" />
      <rect width="168" height="60" rx="28" fill={`url(#${id}-case)`} />
      <rect width="168" height="60" rx="28" fill={`url(#${id}-shine)`} />
      <path d="M27 4h114" stroke="#d9e3d2" strokeOpacity="0.3" strokeLinecap="round" />
      <circle cx="84" cy="30" r="26" fill="#182d26" />
      <circle cx="84" cy="30" r="21" fill="#52675c" />
      <circle cx="84" cy="30" r="17.5" fill={`url(#${id}-lens)`} />
      <circle cx="84" cy="30" r="10" fill="#102725" />
      <circle cx="79" cy="25" r="4.5" fill="#bdcfd7" fillOpacity="0.55" />
      <circle cx="90" cy="36" r="2" fill="#719ca2" fillOpacity="0.6" />
      {[19, 24, 29, 34].map(x => <circle key={x} cx={x} cy="30" r="1" fill="#172d25" />)}
      <circle cx="140" cy="30" r="2" fill="#d7e7b6" />
      <path d="M70 -1h28" stroke="#95a98b" strokeWidth="4" strokeLinecap="round" />
    </g>
  );
}

function HubBody({ id }: { id: string }) {
  return (
    <g>
      <path d="M4 35C-36 36-32-14 0-16h37" fill="none" stroke="#657469" strokeWidth="7" strokeLinecap="round" />
      <path d="M4 33C-32 34-28-14 0-14h37" fill="none" stroke="#b2bbad" strokeWidth="2" strokeLinecap="round" />
      <rect x="28" y="-23" width="29" height="17" rx="4" fill="#3b4d42" />
      <rect x="53" y="-21" width="12" height="13" rx="3" fill="#c4c9bd" />
      <rect x="60" y="-18" width="3" height="7" rx="1" fill="#627060" />
      <rect x="0" y="9" width="220" height="70" rx="14" fill="#7c887b" />
      <rect width="220" height="70" rx="14" fill={`url(#${id}-case)`} />
      <rect width="220" height="70" rx="14" fill={`url(#${id}-shine)`} />
      <path d="M16 4h187" stroke="#eef1e8" strokeOpacity="0.55" strokeWidth="1.2" strokeLinecap="round" />
      {[22, 64, 106].map(x => (
        <g key={x}>
          <rect x={x} y="51" width="29" height="13" rx="2" fill="#4e6152" />
          <rect x={x + 2} y="53" width="25" height="9" rx="1" fill="#192d23" />
          <rect x={x + 4} y="57" width="21" height="3" rx="0.5" fill="#b1c7a2" />
        </g>
      ))}
      <rect x="156" y="53" width="23" height="9" rx="4.5" fill="#304935" />
      <rect x="159" y="56" width="17" height="2.5" rx="1" fill="#9aab8c" />
      <rect x="190" y="52" width="13" height="10" rx="2" fill="#304935" />
      <text x="22" y="27" fontSize="7.5" letterSpacing="1.5" fontFamily="Arial, sans-serif" fill="#3c5142" fillOpacity="0.7">GÓC MÁY</text>
      <circle cx="199" cy="24" r="2" fill="#eff6d8" />
    </g>
  );
}

const bodies = {
  keyboard: KeyboardBody,
  mouse: MouseBody,
  audio: AudioBody,
  webcam: WebcamBody,
  hub: HubBody,
};

const placements: Record<ProductArtKind, string> = {
  keyboard: 'translate(42 68) rotate(-10 115 55)',
  mouse: 'translate(104 29) rotate(13 56 78)',
  audio: 'translate(80 17) rotate(-7 80 95)',
  webcam: 'translate(76 57) rotate(-6 84 55)',
  hub: 'translate(57 80) rotate(-11 110 35) scale(.94)',
};

export function ProductArt({ kind, color, className }: ProductArtProps) {
  const id = `pa-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const Body = bodies[kind];
  return (
    <svg className={className} viewBox="0 0 320 220" width="100%" height="100%" aria-hidden="true" focusable="false">
      <ArtDefs id={id} color={color ?? finishes[kind]} />
      <ellipse cx="161" cy="191" rx={kind === 'keyboard' || kind === 'hub' ? 100 : 57} ry="7" fill="#1b382a" fillOpacity="0.1" filter={`url(#${id}-blur)`} />
      <g transform={placements[kind]} filter={`url(#${id}-shadow)`}><Body id={id} /></g>
    </svg>
  );
}

export function DeskScene({ className }: { className?: string }) {
  const id = `desk-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg className={className} viewBox="0 0 570 360" width="100%" height="100%" aria-hidden="true" focusable="false">
      <ArtDefs id={`${id}-kb`} color="#d9d8cb" />
      <ArtDefs id={`${id}-hp`} color="#34584b" />
      <ArtDefs id={`${id}-ms`} color="#d5dfbc" />
      <defs>
        <linearGradient id={`${id}-floor`} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#efeee2" /><stop offset="1" stopColor="#d5d6c2" />
        </linearGradient>
      </defs>
      <circle cx="393" cy="152" r="145" fill="#e6e9d7" />
      <circle cx="413" cy="149" r="110" fill="none" stroke="#ced7bd" strokeWidth="1" />
      <path d="M60 240 338 153 542 252 260 341Z" fill="#9ba78b" fillOpacity="0.14" />
      <path d="M60 226 338 139 542 238 260 327Z" fill={`url(#${id}-floor)`} />
      <path d="m60 226 200 101v14L60 240Z" fill="#d1d4c2" />
      <path d="m260 327 282-89v14l-282 89Z" fill="#bdc5ae" />
      <g transform="translate(376 44) rotate(14 80 95) scale(.91)" filter={`url(#${id}-hp-shadow)`}>
        <AudioBody id={`${id}-hp`} />
      </g>
      <g transform="translate(66 150) rotate(-14 115 55) scale(1.36)" filter={`url(#${id}-kb-shadow)`}>
        <KeyboardBody id={`${id}-kb`} />
      </g>
      <g transform="translate(421 222) rotate(16 39 54) scale(.65)" filter={`url(#${id}-ms-shadow)`}>
        <MouseBody id={`${id}-ms`} />
      </g>
      <g transform="translate(67 54)">
        <circle r="28" fill="#d7e9a5" />
        <path d="M0-15c1 11 4 14 15 15C4 1 1 4 0 15-1 4-4 1-15 0-4-1-1-4 0-15Z" fill="#365443" />
      </g>
      <circle cx="285" cy="66" r="4" fill="#638064" fillOpacity="0.6" />
      <circle cx="529" cy="181" r="3" fill="#638064" fillOpacity="0.55" />
      <path d="m44 132 7-2m-5-3 2 8" stroke="#7b9372" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

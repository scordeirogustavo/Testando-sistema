/**
 * Logo oficial do Disponzo: letra "D" desenhada em linha contínua
 * (preta, ou branca sobre fundo escuro) com um pequeno detalhe de
 * engrenagem verde no canto inferior direito — disponibilidade +
 * manutenção, sem poluir a marca.
 */
export interface DisponzoLogoProps {
  /** Altura/largura do símbolo em px (o nome acompanha proporcionalmente). */
  size?: number;
  /** Versão branca do "D", para fundos escuros. A engrenagem continua verde. */
  white?: boolean;
  /** Mostra o nome "Disponzo" ao lado do símbolo. */
  withName?: boolean;
  className?: string;
}

export function DisponzoLogo({
  size = 40,
  white = false,
  withName = false,
  className = '',
}: DisponzoLogoProps) {
  const stroke = white ? '#ffffff' : '#0f172a';
  const gear = '#16a34a';

  const symbol = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label="Disponzo"
      className="shrink-0"
    >
      {/* D em linha contínua: sobe pela haste, contorna a barriga e fecha na base */}
      <path
        d="M20 54 V10 H33 C46.5 10 55 19.5 55 32 C55 44.5 46.5 54 33 54 H20"
        stroke={stroke}
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Detalhe de engrenagem verde no canto inferior direito */}
      <g transform="translate(50 50)">
        {Array.from({ length: 8 }).map((_, i) => (
          <rect
            key={i}
            x="-1.6"
            y="-9.5"
            width="3.2"
            height="4.5"
            rx="1"
            fill={gear}
            transform={`rotate(${i * 45})`}
          />
        ))}
        <circle r="6" fill="none" stroke={gear} strokeWidth="3.4" />
        <circle r="1.8" fill={gear} />
      </g>
    </svg>
  );

  if (!withName) {
    return <span className={`inline-flex ${className}`}>{symbol}</span>;
  }

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      {symbol}
      <span
        className="font-display font-bold leading-none tracking-tight"
        style={{
          fontSize: Math.round(size * 0.62),
          color: white ? '#ffffff' : '#0f172a',
        }}
      >
        Disponzo
      </span>
    </span>
  );
}

export default DisponzoLogo;

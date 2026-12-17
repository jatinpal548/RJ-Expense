import Image from 'next/image';

/** Official RJ Power Solutions symbol (leaf, sun and solar panel) — used where space is small. */
export const BrandMark = ({ size = 40, className }: { size?: number; className?: string }) => (
  <Image src="/brand/mark.png" alt="RJ Power Solutions" width={size} height={Math.round(size * 0.843)} className={className} priority />
);

/** Full official logo with wordmark — for login, language and loading screens. */
export const BrandLogo = ({ width = 200, className }: { width?: number; className?: string }) => (
  <Image src="/brand/logo.png" alt="RJ Power Solutions" width={width} height={Math.round(width * 0.9286)} className={className} priority />
);

/** Developer attribution — quiet footer line; the RJ Power Solutions logo stays the primary identity. */
export const Attribution = ({ className = '' }: { className?: string }) => (
  <p className={`text-center text-[13px] leading-5 tracking-[0.01em] text-faint ${className}`}>
    Developed &amp; Managed by <span className="font-semibold text-muted">The3rdFloor Co.</span>
  </p>
);

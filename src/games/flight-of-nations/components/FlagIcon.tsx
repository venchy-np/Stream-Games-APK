import { getFlagSrc } from '../flags';

interface FlagIconProps {
  code: string;
  alt?: string;
  className?: string;
}

export function FlagIcon({ code, alt = '', className = 'h-3.5 w-5' }: FlagIconProps) {
  return (
    <img
      src={getFlagSrc(code)}
      alt={alt || code.toUpperCase()}
      draggable={false}
      className={`inline-block shrink-0 rounded-[2px] object-cover ring-1 ring-black/40 ${className}`}
    />
  );
}

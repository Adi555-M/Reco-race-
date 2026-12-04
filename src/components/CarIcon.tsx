import { CAR_COLORS } from '../shared/types.ts';
import type { CarType } from '../shared/types.ts';

interface CarIconProps {
  colorId: string;
  carType?: CarType;
  className?: string;
}

export function CarIcon({ colorId, carType = 'sport', className = 'w-10 h-6' }: CarIconProps) {
  const palette = CAR_COLORS.find((c) => c.id === colorId) ?? CAR_COLORS[0];

  if (carType === 'open') {
    return (
      <svg viewBox="0 0 44 26" className={className} aria-hidden="true">
        {/* Tires */}
        <rect x="6" y="1" width="9" height="4" rx="1.5" fill="#0F172A" />
        <rect x="27" y="1" width="9" height="4" rx="1.5" fill="#0F172A" />
        <rect x="6" y="21" width="9" height="4" rx="1.5" fill="#0F172A" />
        <rect x="27" y="21" width="9" height="4" rx="1.5" fill="#0F172A" />
        {/* Roadster body */}
        <rect x="3" y="4" width="38" height="18" rx="6" fill={palette.hex} stroke={palette.darkHex} strokeWidth="2" />
        {/* Open-top interior tub */}
        <rect x="11" y="6.5" width="16" height="13" rx="3" fill="#1E293B" />
        {/* Two racing seats */}
        <rect x="12.5" y="7.5" width="7" height="4.5" rx="1.5" fill="#475569" />
        <rect x="12.5" y="14" width="7" height="4.5" rx="1.5" fill="#475569" />
        {/* Driver helmet in left seat */}
        <circle cx="17.5" cy="9.8" r="2.7" fill="#F8FAFC" stroke="#0F172A" strokeWidth="1" />
        {/* Twin roll hoops */}
        <rect x="10.5" y="7.5" width="1.8" height="4.5" rx="0.9" fill="#E2E8F0" />
        <rect x="10.5" y="14" width="1.8" height="4.5" rx="0.9" fill="#E2E8F0" />
        {/* Low wrap-around windshield */}
        <rect x="24.5" y="7" width="3.5" height="12" rx="1.2" fill="#BAE6FD" />
        {/* Headlights */}
        <rect x="38" y="6.5" width="2.5" height="4" rx="1" fill="#FEF08A" />
        <rect x="38" y="15.5" width="2.5" height="4" rx="1" fill="#FEF08A" />
      </svg>
    );
  }

  if (carType === 'muscle') {
    return (
      <svg viewBox="0 0 44 26" className={className} aria-hidden="true">
        {/* Wide tires */}
        <rect x="5" y="0.5" width="10" height="4.5" rx="1.2" fill="#0F172A" />
        <rect x="27" y="0.5" width="10" height="4.5" rx="1.2" fill="#0F172A" />
        <rect x="5" y="21" width="10" height="4.5" rx="1.2" fill="#0F172A" />
        <rect x="27" y="21" width="10" height="4.5" rx="1.2" fill="#0F172A" />
        {/* Squared muscle chassis */}
        <rect x="2" y="3.5" width="40" height="19" rx="3" fill={palette.hex} stroke={palette.darkHex} strokeWidth="2" />
        {/* Dual racing stripes */}
        <rect x="3" y="9.5" width="38" height="2.2" fill="rgba(255,255,255,0.75)" />
        <rect x="3" y="14.3" width="38" height="2.2" fill="rgba(255,255,255,0.75)" />
        {/* Cabin */}
        <rect x="12" y="6.5" width="15" height="13" rx="2" fill="#0F172A" />
        <rect x="21.5" y="7.5" width="4.5" height="11" rx="0.8" fill="#BAE6FD" />
        {/* Rear wing */}
        <rect x="2.5" y="5" width="2.5" height="16" rx="0.8" fill={palette.darkHex} />
        {/* Headlights */}
        <rect x="39" y="6" width="2.5" height="4" rx="0.8" fill="#FEF08A" />
        <rect x="39" y="16" width="2.5" height="4" rx="0.8" fill="#FEF08A" />
      </svg>
    );
  }

  if (carType === 'buggy') {
    return (
      <svg viewBox="0 0 44 26" className={className} aria-hidden="true">
        {/* Chunky off-road wheels protruding outward */}
        <rect x="4" y="0.5" width="11" height="5.5" rx="2" fill="#0F172A" />
        <rect x="27" y="0.5" width="11" height="5.5" rx="2" fill="#0F172A" />
        <rect x="4" y="20" width="11" height="5.5" rx="2" fill="#0F172A" />
        <rect x="27" y="20" width="11" height="5.5" rx="2" fill="#0F172A" />
        {/* Tapered buggy hull */}
        <rect x="6" y="5" width="33" height="16" rx="5" fill={palette.hex} stroke={palette.darkHex} strokeWidth="2" />
        {/* Exposed roll cage */}
        <rect x="13" y="6.5" width="16" height="13" rx="3" fill="#1E293B" stroke="#E2E8F0" strokeWidth="1.6" />
        <line x1="13" y1="13" x2="29" y2="13" stroke="#E2E8F0" strokeWidth="1.4" />
        {/* Roof light bar */}
        <rect x="26" y="7.5" width="2.5" height="11" rx="1" fill="#FDE047" />
        {/* Rear spare tire */}
        <rect x="3.5" y="9" width="3.5" height="8" rx="1.2" fill="#0F172A" />
        {/* Headlights */}
        <rect x="37" y="7" width="2.5" height="4" rx="1" fill="#FEF08A" />
        <rect x="37" y="15" width="2.5" height="4" rx="1" fill="#FEF08A" />
      </svg>
    );
  }

  // Default: sport (GT Coupe)
  return (
    <svg viewBox="0 0 44 26" className={className} aria-hidden="true">
      <rect x="6" y="1" width="9" height="4" rx="1.5" fill="#0F172A" />
      <rect x="27" y="1" width="9" height="4" rx="1.5" fill="#0F172A" />
      <rect x="6" y="21" width="9" height="4" rx="1.5" fill="#0F172A" />
      <rect x="27" y="21" width="9" height="4" rx="1.5" fill="#0F172A" />
      <rect x="3" y="4" width="38" height="18" rx="5" fill={palette.hex} stroke={palette.darkHex} strokeWidth="2" />
      <rect x="13" y="6.5" width="16" height="13" rx="2.5" fill="#0F172A" />
      <rect x="23" y="7.5" width="5" height="11" rx="1" fill="#BAE6FD" />
      <rect x="38" y="6.5" width="2.5" height="4" rx="1" fill="#FEF08A" />
      <rect x="38" y="15.5" width="2.5" height="4" rx="1" fill="#FEF08A" />
    </svg>
  );
}

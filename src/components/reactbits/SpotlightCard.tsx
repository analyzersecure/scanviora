/**
 * Scanviora AI adaptation of the React Bits SpotlightCard interaction.
 * Reference: https://reactbits.dev/components/spotlight-card
 * Motion is intentionally CSS-driven here; no DOM rerender on pointer movement.
 */
import { useRef } from "react";
import type { CSSProperties, HTMLAttributes, PointerEvent } from "react";
import "./SpotlightCard.css";

type SpotlightCSS = CSSProperties & {
  "--rb-pointer-x"?: string;
  "--rb-pointer-y"?: string;
  "--rb-spotlight"?: string;
};

interface SpotlightCardProps extends HTMLAttributes<HTMLDivElement> {
  spotlightColor?: string;
}

export default function SpotlightCard({
  children,
  className = "",
  spotlightColor = "rgba(105, 142, 255, 0.22)",
  onPointerMove,
  style,
  ...rest
}: SpotlightCardProps) {
  const ref = useRef<HTMLDivElement>(null);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const card = ref.current;
    if (card && event.pointerType !== "touch") {
      const bounds = card.getBoundingClientRect();
      card.style.setProperty("--rb-pointer-x", `${event.clientX - bounds.left}px`);
      card.style.setProperty("--rb-pointer-y", `${event.clientY - bounds.top}px`);
    }
    onPointerMove?.(event);
  };

  const visual: SpotlightCSS = {
    ...style,
    "--rb-spotlight": spotlightColor,
  };

  return (
    <div
      {...rest}
      ref={ref}
      onPointerMove={move}
      className={`rb-spotlight-card ${className}`.trim()}
      style={visual}
    >
      {children}
    </div>
  );
}

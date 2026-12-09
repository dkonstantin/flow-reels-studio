import React from "react";
import { Img, staticFile, useCurrentFrame } from "remotion";
import { C } from "../theme";
import envelopeData from "../mouth_envelope.json";

/**
 * Alexeev Avatar: Perfectly centered 2D character portrait with real-time audio-synced lipsync.
 */
export const Avatar: React.FC<{ size?: number; ring?: boolean; talking?: boolean }> = ({
  size = 64,
  ring = true,
  talking = true
}) => {
  const frame = useCurrentFrame();
  const mouthVal = talking ? (envelopeData.mouth[frame] ?? 0) : 0;
  const lvl = Math.min(8, Math.max(0, Math.round(mouthVal * 8)));

  return (
    <div style={{
      width: size,
      height: size,
      borderRadius: "50%",
      overflow: "hidden",
      boxShadow: ring ? `0 0 0 3px #fff, 0 4px 14px rgba(0,0,0,.18)` : undefined,
      background: C.accentSoft || "#fff0ee",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      position: "relative"
    }}>
      <Img
        src={staticFile(`avatar_mouth_${lvl}.png`)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block"
        }}
      />
    </div>
  );
};
